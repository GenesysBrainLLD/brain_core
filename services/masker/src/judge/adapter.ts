// The judge behind the port: a client of the judge's runtime (services/masker/judge-runtime/server.py), a local process that holds the
// pinned model and answers over a Unix socket or the loopback interface, never over a network. An answer is trusted only whole -- every
// member of its type and its range, and computed under the fingerprint configured -- since a score is stamped with the fingerprint it
// came under, and one of another runtime would carry this one's. A refusal, a timeout and an unavailable runtime are three rejections.
//
// The masker holds no copy of the runtime's manifest but its bound on a text, which the proposer's question keeps within and a lesson
// holds to the manifest (identity/proposals.ts); a text past its limit is the runtime's to refuse: its 413 is the refusal.

import http from 'node:http';
import { JudgeRefused, JudgeTimedOut, JudgeUnavailable, type JudgeIdentity, type JudgeMachine, type JudgePort, type JudgeProposal, type JudgeScore } from './port.ts';

/** Where the runtime listens: its Unix socket, or a port of the loopback interface. */
export type JudgeEndpoint = { readonly socketPath: string } | { readonly port: number };

export type JudgeConfig = {
    readonly endpoint: JudgeEndpoint;
    /** The fingerprint every answer must come under: another is another judge, whose scores are not this one's. */
    readonly fingerprint: string;
    /** The bound of one request to the runtime, in milliseconds. */
    readonly timeoutMs: number;
};

/** The largest answer read, a bound on a runtime gone wrong: an identity is a few kilobytes, and a reply of bounded tokens far less than this. */
export const MAX_ANSWER_BYTES = 1024 * 1024;

const HEX64 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const IDENTITY_KEYS = ['model', 'revision', 'configuration', 'runtime', 'machine', 'fingerprint', 'threshold', 'instructions'] as const;
const MACHINE_KEYS = ['machine', 'system', 'processor', 'accelerator', 'driver'] as const;

type Answer = { readonly status: number; readonly body: string };

class Aborted extends Error {}

/** The header that tells the runtime how long the request may run: past it, the runtime ends the request's work as it does at its client's leaving. */
export const DEADLINE_HEADER = 'x-deadline-ms';

/**
 * One request to the runtime, cut at its bound or at the call's abort, whichever comes first: the connection closed, which the runtime reads
 * as its client gone and ends the request's work for, a pass in flight with it (server.py), and its deadline sent beside it.
 */
function ask(endpoint: JudgeEndpoint, path: string, payload: string | null, timeoutMs: number, signal: AbortSignal): Promise<Answer> {
    return new Promise((resolve, reject) => {
        const cut = new AbortController();
        const stop = cut.signal;
        const end = () => cut.abort();
        const timer = setTimeout(end, timeoutMs);
        signal.addEventListener('abort', end, { once: true });
        let settled = false;
        const finish = (fn: () => void) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', end);
            fn();
        };
        const data = payload === null ? null : Buffer.from(payload, 'utf8');
        const where = 'socketPath' in endpoint ? { socketPath: endpoint.socketPath } : { host: '127.0.0.1', port: endpoint.port };
        const request = http.request({
            ...where, path, method: data === null ? 'GET' : 'POST', signal: stop, agent: false,
            headers: { [DEADLINE_HEADER]: String(timeoutMs), ...(data === null ? {} : { 'content-type': 'application/json', 'content-length': data.length }) },
        }, (response) => {
            const chunks: Buffer[] = [];
            let size = 0;
            response.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > MAX_ANSWER_BYTES) {
                    request.destroy();
                    finish(() => reject(new JudgeUnavailable()));
                    return;
                }
                chunks.push(chunk);
            });
            response.on('end', () => finish(() => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })));
            response.on('error', () => finish(() => reject(stop.aborted ? new Aborted() : new JudgeUnavailable())));
        });
        request.on('error', () => finish(() => reject(stop.aborted ? new Aborted() : new JudgeUnavailable())));
        request.end(data ?? undefined);
    });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const holdsExactly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k));
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isProbability = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
/** A fingerprint of its form, 64 hex digits, and the one configured. */
const isTheFingerprint = (value: unknown, fingerprint: string): boolean => typeof value === 'string' && HEX64.test(value) && value === fingerprint;

/** The runtime's identity read whole, or null where any member is not of its form. */
function readIdentity(raw: unknown, fingerprint: string): JudgeIdentity | null {
    if (!isRecord(raw) || !holdsExactly(raw, IDENTITY_KEYS)) return null;
    const { model, revision, configuration, runtime, machine, threshold, instructions } = raw;
    if (typeof model !== 'string' || typeof revision !== 'string' || !COMMIT.test(revision) || typeof runtime !== 'string') return null;
    if (typeof configuration !== 'string' || !HEX64.test(configuration) || !isTheFingerprint(raw.fingerprint, fingerprint)) return null;
    if (typeof threshold !== 'number' || !(threshold >= 0 && threshold <= 1)) return null;
    if (!isRecord(machine) || !holdsExactly(machine, MACHINE_KEYS) || !MACHINE_KEYS.every((k) => typeof machine[k] === 'string')) return null;
    if (!isRecord(instructions) || !holdsExactly(instructions, ['judge', 'propose'])) return null;
    const { judge, propose } = instructions;
    if (typeof judge !== 'string' || typeof propose !== 'string') return null;
    return { model, revision, configuration, runtime, machine: { ...machine } as JudgeMachine, fingerprint, threshold, instructions: { judge, propose } };
}

function readScore(raw: unknown, fingerprint: string): (JudgeScore & { readonly fingerprint: string }) | null {
    if (!isRecord(raw) || !holdsExactly(raw, ['fingerprint', 'score', 'pa', 'pb', 'tokens']) || !isTheFingerprint(raw.fingerprint, fingerprint)) return null;
    const { score, pa, pb, tokens } = raw;
    if (typeof score !== 'number' || !(score >= 0 && score <= 1) || !isProbability(pa) || !isProbability(pb) || !isCount(tokens)) return null;
    return { fingerprint, score, pa, pb, tokens };
}

function readProposal(raw: unknown, fingerprint: string): (JudgeProposal & { readonly fingerprint: string }) | null {
    if (!isRecord(raw) || !holdsExactly(raw, ['fingerprint', 'reply', 'tokens']) || !isTheFingerprint(raw.fingerprint, fingerprint)) return null;
    const { reply, tokens } = raw;
    if (typeof reply !== 'string' || !isCount(tokens)) return null;
    return { fingerprint, reply, tokens };
}

export function createJudge(config: JudgeConfig): JudgePort {
    /** The runtime's answer to one request, as JSON: a 413 of a text is its refusal, any other status but 200 the runtime unavailable. */
    async function answer(path: string, payload: string | null, signal: AbortSignal): Promise<unknown> {
        if (signal.aborted) throw new JudgeTimedOut();
        let answered: Answer;
        try {
            answered = await ask(config.endpoint, path, payload, config.timeoutMs, signal);
        } catch (error) {
            if (error instanceof Aborted) throw new JudgeTimedOut();
            throw error;
        }
        if (signal.aborted) throw new JudgeTimedOut();
        if (answered.status === 413 && payload !== null) throw new JudgeRefused();
        if (answered.status !== 200) throw new JudgeUnavailable();
        try {
            return JSON.parse(answered.body);
        } catch {
            throw new JudgeUnavailable();
        }
    }

    /** What a read makes of the answer, or JudgeUnavailable where it makes nothing. */
    const whole = <T>(read: T | null): T => {
        if (read === null) throw new JudgeUnavailable();
        return read;
    };

    return {
        async identity(signal) {
            const body = await answer('/health', null, signal);
            return whole(isRecord(body) && holdsExactly(body, ['status', 'identity']) && body.status === 'ok' ? readIdentity(body.identity, config.fingerprint) : null);
        },
        async score(text, signal) {
            return whole(readScore(await answer('/v1/score', JSON.stringify({ text }), signal), config.fingerprint));
        },
        async propose(text, signal) {
            return whole(readProposal(await answer('/v1/propose', JSON.stringify({ text }), signal), config.fingerprint));
        },
    };
}
