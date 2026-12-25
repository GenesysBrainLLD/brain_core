// The masker's client of the core: the edge's calls on the core's internal listener, mTLS, TLS 1.3, the masker's
// certificate (MaskerTls, the one its own listener presents) and the core's checked by its common name on every call -- at the handshake,
// by SNI and checkServerIdentity, and again on the answer's socket --, as the core's channel to the masker checks the masker's
// (services/core/src/masker/channel.ts), here in reverse. One connection a call, agent: false; a deadline a call, on the injected timer.
// What a call comes to: the wire's value (packages/masker-wire/src/edge.ts); a refusal of the core's, its problem's code and the extras the
// edge passes on, never its body; or CoreUnavailable for anything else -- no answer, a certificate of another service, an answer of no
// shape, a request Node will not send -- which the edge answers 503 unavailable. What it sends: digests, the scope, the masked texts and
// the tickets; never a bearer, of which the core is handed the digest alone; and nothing here logs. A search for an answer or its reason
// waits for the answer's deadline at the core beside a call's own.

import type { ClientRequest } from 'node:http';
import https from 'node:https';
import type { TLSSocket } from 'node:tls';
import {
    ADMISSION_TICKET_HEADER, ANSWER_REQUEST_MS, EDGE_CORE_PATHS, SEARCH_MOST_SPACES, SERVICE_IDENTITY, isEdgeAdmitAnswer, isEdgeCredentialAnswer, isEdgeEnqueued,
    isEdgeIdentityListAnswer, isEdgeJobAnswer, isEdgeSearchAdmitAnswer, isEdgeSearchAnswer, isEdgeSpacesAnswer, type EdgeAdmitAnswer, type EdgeAdmitRequest,
    type EdgeCredentialAnswer, type EdgeCredentialRequest, type EdgeEnqueued, type EdgeIdentityListAnswer, type EdgeIdentityListRequest, type EdgeJobAnswer,
    type EdgeJobRequest, type EdgeSearchAdmitAnswer, type EdgeSearchAdmitRequest, type EdgeSearchAnswer, type EdgeSearchRequest, type EdgeSpacesAnswer, type EdgeSpacesRequest,
} from '../../../../packages/masker-wire/src/index.ts';
import type { DeadlineTimer } from '../server/scheduler.ts';
import { CORE_DETAILS } from '../../../../packages/surface/src/problems.ts';

/**
 * The most bytes of a core's answer the edge reads: a search's in clear is the largest, its rows' writings each at its pieces' bound, over
 * an admission's known names and wraps. Provisional, to the final benchmark.
 */
const ANSWER_MAX_BYTES = 32 * 1024 * 1024;
/** A call's deadline, at the most: one statement at the core. Provisional, to the final benchmark. */
export const CORE_CALL_DEADLINE_MS = 10_000;
/** The search's call for an answer or its reason: a call's own, and the answer's deadline at the core past it (ANSWER_REQUEST_MS). */
export const CORE_ANSWER_CALL_DEADLINE_MS = CORE_CALL_DEADLINE_MS + ANSWER_REQUEST_MS;

/** The core could not be asked, or answered nothing of the wire's; `sent`, whether the call may have reached it, their connection once made. */
export class CoreUnavailable extends Error {
    readonly sent: boolean;
    constructor(sent = true) {
        super('the core is unavailable');
        this.name = 'CoreUnavailable';
        this.sent = sent;
    }
}

/** What the core refused: its status, its problem's code, and the extras the edge passes on: a version open, the positions of the Spaces a read gate refused. */
export type CoreRefusal = {
    readonly status: number; readonly code: string; readonly openVersion?: string; readonly spacePositions?: readonly number[]; readonly issues?: readonly CoreIssue[];
    /** What to do next where a model did not answer or was refused, as the core wrote it: one of the surface's texts (CORE_DETAILS), never another. */
    readonly detail?: string;
};

/** An issue of the core's the edge passes on: a page declaring otherwise than its version, by its place, with the core's next step. */
export type CoreIssue = { readonly path: string; readonly code: 'writing_mismatch'; readonly message: string };

export type CoreAnswer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: CoreRefusal };

/** The enqueue: the admission's ticket, whose claims name the operation's key by its SHA-256 alone, the scope, and the masked body (maskedIngestBody). */
export type EdgeEnqueue = { readonly ticket: string; readonly projectId: string; readonly spaceId: string; readonly body: Readonly<Record<string, unknown>> };

/** The search: the admission's ticket, and the request it names, the masked question with what the client asked beside it. */
export type EdgeSearchCall = { readonly ticket: string; readonly body: EdgeSearchRequest };

/** The edge's calls to the core. */
export type EdgeCore = {
    admit(request: EdgeAdmitRequest, signal: AbortSignal): Promise<CoreAnswer<EdgeAdmitAnswer>>;
    readJob(request: EdgeJobRequest, signal: AbortSignal): Promise<CoreAnswer<EdgeJobAnswer>>;
    enqueue(request: EdgeEnqueue, signal: AbortSignal): Promise<CoreAnswer<EdgeEnqueued>>;
    checkCredential(request: EdgeCredentialRequest, signal: AbortSignal): Promise<CoreAnswer<EdgeCredentialAnswer>>;
    listSpaces(request: EdgeSpacesRequest, signal: AbortSignal): Promise<CoreAnswer<EdgeSpacesAnswer>>;
    admitSearch(request: EdgeSearchAdmitRequest, signal: AbortSignal): Promise<CoreAnswer<EdgeSearchAdmitAnswer>>;
    search(request: EdgeSearchCall, signal: AbortSignal): Promise<CoreAnswer<EdgeSearchAnswer>>;
    listIdentities(request: EdgeIdentityListRequest, signal: AbortSignal): Promise<CoreAnswer<EdgeIdentityListAnswer>>;
};

/** A call as it leaves: its path, its headers and its bytes, for a suite that counts and reads what the core is handed. */
export type ObservedCall = { readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body: Buffer };

export type EdgeCoreOptions = {
    /** The core's internal origin: `https://host:port`. */
    readonly origin: string;
    /** The masker's certificate and key, and the authority that signs the core's. */
    readonly tls: { readonly key: string | Uint8Array; readonly cert: string | Uint8Array; readonly ca: string | Uint8Array };
    readonly timer: DeadlineTimer;
    readonly deadlineMs?: number;
    /** The search's call for an answer or its reason: CORE_ANSWER_CALL_DEADLINE_MS unless given. */
    readonly answerDeadlineMs?: number;
    /** Told of each call before it is sent: a suite's, never the product's. */
    readonly observe?: (call: ObservedCall) => void;
    /** Told of each answer's bytes as they came, before they are read: a suite's, never the product's. */
    readonly answered?: (answer: { readonly path: string; readonly status: number; readonly body: Buffer }) => void;
};

const VERSION_ID = /^[a-f0-9]{32}$/;

/** The positions a refusal names, in the Spaces a search named: whole numbers under the most it names, ascending, each once; none of another shape. */
const positionsOf = (value: unknown): readonly number[] | null => (Array.isArray(value) && value.length >= 1
    && value.every((at, i) => Number.isSafeInteger(at) && at >= 0 && at < SEARCH_MOST_SPACES && (i === 0 || at > value[i - 1])) ? value as number[] : null);

/** Where a page's declaration differs from its version's, the core's places of it: an issue of another place is none the edge passes on. */
const WRITING_PLACES: ReadonlySet<unknown> = new Set(['/speaker', '/source', '/provenance/sourceDoc']);

/** The one issue of a declaration otherwise than its version's, by its place and with a message of an issue's bound; null for any other. */
const issuesOf = (value: unknown): readonly CoreIssue[] | null => (Array.isArray(value) && value.length === 1 && value.every((issue: unknown) => {
    const { path, code, message } = (issue ?? {}) as { readonly path?: unknown; readonly code?: unknown; readonly message?: unknown };
    return WRITING_PLACES.has(path) && code === 'writing_mismatch' && typeof message === 'string' && message.length > 0 && message.length <= 200;
}) ? value as CoreIssue[] : null);

/** A refusal's code and the extras the edge passes on, off a problem's body; null for a body that is none. */
function refusalOf(status: number, parsed: unknown): CoreRefusal | null {
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const { code, openVersion, spacePositions, issues, detail } = parsed as { readonly code?: unknown; readonly openVersion?: unknown; readonly spacePositions?: unknown; readonly issues?: unknown; readonly detail?: unknown };
    if (typeof code !== 'string' || !/^[a-z][a-z0-9_]*$/.test(code)) return null;
    const positions = positionsOf(spacePositions);
    const passed = code === 'invalid_request' ? issuesOf(issues) : null;
    return {
        status, code, ...(typeof openVersion === 'string' && VERSION_ID.test(openVersion) ? { openVersion } : {}), ...(positions === null ? {} : { spacePositions: positions }),
        ...(passed === null ? {} : { issues: passed }), ...(typeof detail === 'string' && CORE_DETAILS.includes(detail) ? { detail } : {}),
    };
}

/** The client on mTLS, one connection a call. */
export function createEdgeCore(options: EdgeCoreOptions): EdgeCore {
    const { hostname, port } = new URL(options.origin);
    const deadlineMs = options.deadlineMs ?? CORE_CALL_DEADLINE_MS;
    const answerDeadlineMs = options.answerDeadlineMs ?? CORE_ANSWER_CALL_DEADLINE_MS;
    const call = <T>(path: string, body: unknown, extra: Readonly<Record<string, string>>, shaped: (value: unknown) => value is T, signal: AbortSignal, ms = deadlineMs) => new Promise<CoreAnswer<T>>((resolve, reject) => {
        const payload = Buffer.from(JSON.stringify(body), 'utf8');
        const headers = { 'content-type': 'application/json', 'content-length': String(payload.length), ...extra };
        options.observe?.({ path, headers, body: payload });
        let settled = false;
        let sent = false;
        let request: ClientRequest | null = null;
        const unavailable = () => {
            if (settled) return;
            settled = true;
            disarm();
            reject(new CoreUnavailable(sent));
        };
        const disarm = options.timer(ms, () => {
            request?.destroy();
            unavailable();
        });
        try {
            request = https.request({
                hostname, port: Number(port), path, method: 'POST', agent: false, signal, key: options.tls.key as string, cert: options.tls.cert as string, ca: options.tls.ca as string,
                rejectUnauthorized: true, minVersion: 'TLSv1.3', servername: SERVICE_IDENTITY.core,
                checkServerIdentity: (_host, certificate) => (certificate.subject?.CN === SERVICE_IDENTITY.core ? undefined : new Error('another service')),
                headers,
            }, (response) => {
                const peer = (response.socket as TLSSocket).getPeerCertificate?.().subject?.CN;
                const chunks: Buffer[] = [];
                let size = 0;
                response.on('data', (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > ANSWER_MAX_BYTES) {
                        request?.destroy();
                        unavailable();
                        return;
                    }
                    chunks.push(chunk);
                });
                response.on('error', unavailable);
                response.on('end', () => {
                    if (settled) return;
                    const bytes = Buffer.concat(chunks);
                    options.answered?.({ path, status: response.statusCode ?? 0, body: bytes });
                    let parsed: unknown;
                    try {
                        parsed = JSON.parse(bytes.toString('utf8'));
                    } catch {
                        unavailable();
                        return;
                    }
                    if (peer !== SERVICE_IDENTITY.core) return unavailable();
                    const status = response.statusCode ?? 0;
                    if (status === 200 || status === 202) {
                        if (!shaped(parsed)) return unavailable();
                        settled = true;
                        disarm();
                        return resolve({ ok: true, value: parsed });
                    }
                    const refusal = status >= 400 && status < 600 ? refusalOf(status, parsed) : null;
                    if (refusal === null) return unavailable();
                    settled = true;
                    disarm();
                    resolve({ ok: false, refusal });
                });
            });
        } catch {
            // A header Node will not send -- a character outside Latin-1 --, thrown before the request leaves: no answer of the core's.
            unavailable();
            return;
        }
        // Nothing of the call leaves before its connection's handshake ends, the core's certificate taken.
        request.once('socket', (socket) => { socket.once('secureConnect', () => { sent = true; }); });
        request.on('error', unavailable);
        request.end(payload);
    });
    return Object.freeze({
        admit: (request, signal) => call(EDGE_CORE_PATHS.admission, request, {}, isEdgeAdmitAnswer, signal),
        readJob: (request, signal) => call(EDGE_CORE_PATHS.job, request, {}, isEdgeJobAnswer, signal),
        enqueue: (request, signal) => call(EDGE_CORE_PATHS.ingest, request.body, {
            [ADMISSION_TICKET_HEADER]: request.ticket, 'x-memory-project-id': request.projectId, 'x-memory-cluster-id': request.spaceId,
        }, isEdgeEnqueued, signal),
        checkCredential: (request, signal) => call(EDGE_CORE_PATHS.credential, request, {}, isEdgeCredentialAnswer, signal),
        listSpaces: (request, signal) => call(EDGE_CORE_PATHS.spaces, request, {}, isEdgeSpacesAnswer, signal),
        admitSearch: (request, signal) => call(EDGE_CORE_PATHS.searchAdmission, request, {}, isEdgeSearchAdmitAnswer, signal),
        search: (request, signal) => call(EDGE_CORE_PATHS.search, request.body, { [ADMISSION_TICKET_HEADER]: request.ticket },
            (body: unknown): body is EdgeSearchAnswer => isEdgeSearchAnswer(body, request.body.clear !== null), signal,
            request.body.want === 'rows' ? deadlineMs : answerDeadlineMs),
        listIdentities: (request, signal) => call(EDGE_CORE_PATHS.identityList, request, {},
            (body: unknown): body is EdgeIdentityListAnswer => isEdgeIdentityListAnswer(body, request.pairs), signal),
    });
}
