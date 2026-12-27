// The real NER behind the port: a client of the masker's NER runtime (services/masker/ner-runtime/server.py), a local process that holds
// the pinned model and answers over a Unix socket or the loopback interface, never over a network. The hop costs under two milliseconds
// against the model's 70 to 200 for a window of 500 to 2,000 characters, and the runtime keeps the library the model was published with.
// It fails closed: a refusal, a timeout and an unavailable runtime are three rejections the pipeline tells apart, and an answer is trusted
// only whole -- the identity masked_by records, the configuration the pinned one (services/masker/src/ner/model.ts), every span inside its
// text, its reading one the manifest names at or past that reading's threshold, its surface what the mapped offsets cover --: a model that
// answered something else found nothing reliable, and an empty list in its place would let a datum through.

import http from 'node:http';
import { isReading, TAG_TYPE, type Reading } from '../categories.ts';
import { NER_CONFIGURATION, NER_MODEL, READING_THRESHOLD, saysItsLabel } from './model.ts';
import { NerRefused, NerTimedOut, NerUnavailable, type NerIdentity, type NerPort, type NerSpan } from './port.ts';

/** Where the runtime listens: its Unix socket, or a port of the loopback interface. */
export type NerEndpoint = { readonly socketPath: string } | { readonly port: number };

export type NerConfig = {
    readonly endpoint: NerEndpoint;
    /** The runtime as it reports itself (gliner2, torch, transformers, tokenizers, device, threads): what masked_by records of where it
     * ran. The configuration of the manifest it loaded is checked apart, against the pinned one. */
    readonly runtime: string;
    /** The bound of one request to the runtime, in milliseconds. A call of many texts is several requests; its signal starts none past its end. */
    readonly timeoutMs: number;
};

/**
 * The largest answer read, a bound on a runtime gone wrong: of one text, one reading's spans do not overlap (the library decodes each label
 * greedily, the runtime keeps one of two labels of a reading over one stretch), so at most maxChars spans of 48 bytes of offsets, reading
 * and score at most, their surfaces maxChars units of 6 JSON bytes at most (a \uXXXX escape); maxTexts texts; a megabyte for the identity.
 */
export const MAX_ANSWER_BYTES = NER_MODEL.limits.maxTexts * READING_THRESHOLD.size * NER_MODEL.limits.maxChars * (6 + 48) + 1024 * 1024;

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

type Answer = { readonly status: number; readonly body: string };

class Aborted extends Error {}

/**
 * One request to the runtime, bounded by its own timeout alone. The call's signal does not cut it: the runtime reads a text under its lock to
 * the end whatever its client does (server.py, Runtime.run), so a request in flight is let end and its answer dropped by the caller, and the
 * runtime's turn (services/masker/src/calls/turns.ts) is given back when the runtime is no longer reading for it, the call's at its own end.
 */
function post(endpoint: NerEndpoint, path: string, payload: string, timeoutMs: number): Promise<Answer> {
    return new Promise((resolve, reject) => {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), timeoutMs);
        let settled = false;
        const finish = (fn: () => void) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            fn();
        };
        const data = Buffer.from(payload, 'utf8');
        const where = 'socketPath' in endpoint ? { socketPath: endpoint.socketPath } : { host: '127.0.0.1', port: endpoint.port };
        const request = http.request({
            ...where, path, method: 'POST', signal: stop.signal, agent: false,
            headers: { 'content-type': 'application/json', 'content-length': data.length },
        }, (response) => {
            const chunks: Buffer[] = [];
            let size = 0;
            response.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > MAX_ANSWER_BYTES) {
                    request.destroy();
                    finish(() => reject(new NerUnavailable()));
                    return;
                }
                chunks.push(chunk);
            });
            response.on('end', () => finish(() => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })));
            response.on('error', () => finish(() => reject(stop.signal.aborted ? new Aborted() : new NerUnavailable())));
        });
        request.on('error', () => finish(() => reject(stop.signal.aborted ? new Aborted() : new NerUnavailable())));
        request.end(data);
    });
}

/** The UTF-16 offset of every code point boundary of a text: offsets[k] is where code point k starts, offsets[n] its end. */
function codePointOffsets(text: string): number[] {
    const offsets = [0];
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) i++;
        }
        offsets.push(i + 1);
    }
    return offsets;
}

/**
 * The runtime's identity, field for field, and the configuration of the manifest it loaded: a runtime started with
 * another manifest -- another label, another threshold -- may report the pinned identity, and the identity alone
 * would stamp its spans as the pinned masker's.
 */
function sameIdentity(reported: unknown, expected: NerIdentity): boolean {
    if (typeof reported !== 'object' || reported === null) return false;
    const r = reported as Record<string, unknown>;
    return Object.keys(r).length === 6 && r.model === expected.model && r.revision === expected.revision
        && r.threshold === expected.threshold && r.labels === expected.labels && r.runtime === expected.runtime
        && r.configuration === NER_CONFIGURATION;
}

/** A reading the manifest asks the model for: a span of any other is the runtime gone wrong. */
function isAskedReading(value: unknown): value is Reading {
    return typeof value === 'string' && READING_THRESHOLD.has(value) && isReading(value);
}

/** One text's spans as the runtime gave them, mapped to UTF-16 and checked whole, but the values that say their own label (model.ts); null if any is wrong. */
function readSpans(text: string, raw: unknown): NerSpan[] | null {
    if (!Array.isArray(raw)) return null;
    const offsets = codePointOffsets(text);
    const points = offsets.length - 1;
    const spans: NerSpan[] = [];
    for (const item of raw) {
        if (!Array.isArray(item) || item.length !== 5) return null;
        const [start, end, reading, score, surface] = item as unknown[];
        if (!Number.isInteger(start) || !Number.isInteger(end) || !isAskedReading(reading)) return null;
        if (typeof score !== 'number' || !(score >= READING_THRESHOLD.get(reading)! && score <= 1) || typeof surface !== 'string') return null;
        const s = start as number;
        const e = end as number;
        if (!(s >= 0 && s < e && e <= points)) return null;
        const u16Start = offsets[s];
        const u16End = offsets[e];
        if (text.slice(u16Start, u16End) !== surface) return null;
        if (saysItsLabel(reading, surface)) continue;
        spans.push({ start: u16Start, end: u16End, type: TAG_TYPE[reading], category: reading, score });
    }
    return spans;
}

export function createNer(config: NerConfig): NerPort {
    const identity: NerIdentity = {
        model: NER_MODEL.model,
        revision: NER_MODEL.revision,
        threshold: NER_MODEL.threshold,
        labels: NER_MODEL.labelsVersion,
        runtime: config.runtime,
    };
    const { maxChars, maxTexts } = NER_MODEL.limits;

    async function detect(texts: readonly string[], signal: AbortSignal): Promise<NerSpan[][]> {
        if (signal.aborted) throw new NerTimedOut();
        if (texts.some((t) => t.length > maxChars || LONE_SURROGATE.test(t))) throw new NerRefused();
        const out: NerSpan[][] = [];
        for (let from = 0; from < texts.length; from += maxTexts) {
            // No request starts past the call's end, and the one in flight when it came is read no further.
            if (signal.aborted) throw new NerTimedOut();
            const part = texts.slice(from, from + maxTexts);
            let answer: Answer;
            try {
                answer = await post(config.endpoint, '/v1/detect', JSON.stringify({ texts: part }), config.timeoutMs);
            } catch (error) {
                if (error instanceof Aborted) throw new NerTimedOut();
                throw error;
            }
            if (signal.aborted) throw new NerTimedOut();
            // Every request is within the pinned limits and every form the runtime refuses is refused above, so a 413 is a
            // runtime with other limits, another runtime: unavailable, never a refusal of the text.
            if (answer.status !== 200) throw new NerUnavailable();
            let body: unknown;
            try {
                body = JSON.parse(answer.body);
            } catch {
                throw new NerUnavailable();
            }
            if (typeof body !== 'object' || body === null) throw new NerUnavailable();
            const b = body as Record<string, unknown>;
            const items = b.spans;
            if (!sameIdentity(b.identity, identity) || !Array.isArray(items) || items.length !== part.length) throw new NerUnavailable();
            for (let i = 0; i < part.length; i++) {
                const spans = readSpans(part[i], items[i]);
                if (spans === null) throw new NerUnavailable();
                out.push(spans);
            }
        }
        return out;
    }

    return { identity, maxChars, detect };
}
