// The edge in the masker: a listener of its own in the masker's process for a client that does not seal -- a curl, a hosted MCP's host --, TLS
// ending here, never in the core, its certificate the edge's name's (WebPKI's), TLS 1.2 at the least. It shares the masker's custody, its model's
// turns, its NER, its clocks and its logger, and asks the core on the internal channel (core.ts). It serves the operations its served document
// holds alone: the ingest, a job's state, the Spaces, the search, the identities' list, the document itself with its ETag, the hosted MCP's
// Protected Resource Metadata (RFC 9728) and the hosted MCP; anything else 404, 405 with Allow, OPTIONS 204. A connection: an address's at most
// CONNECTIONS_PER_ADDRESS, its first request due within FIRST_REQUEST_MS. Before the body, in order: two Host or Authorization fields 400; the
// limits per address and in total, failing closed; the route, the MCP's Origin and the query; the credential's form, then GB-End-User, a key's
// alone, 400 (request.ts); the media; the operation's key. Then the body, bounded, its structure counted, and the work (work.ts), where the core
// decides whether the credential is live; a client that sends Expect: 100-continue is invited there and no sooner. A deadline on the injected
// timer, a search for an answer the answer's, 503 past it; a 401 its challenge; at /mcp a refusal JSON-RPC's; the request's id on every answer,
// and in a refusal at /mcp, whose host shows nobody a header; one line, which that id leads to, no bearer, address or content.

import { createHash } from 'node:crypto';
import https from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ANSWER_REQUEST_MS, JOB_FIELDS_MAX_CHARACTERS, JOB_ID } from '../../../../packages/masker-wire/src/index.ts';
import { MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../../../packages/seal/src/index.ts';
import { readMessage } from '../../../../packages/surface/src/mcp.ts';
import { EDGE_CODES, unknownParameter } from '../../../../packages/surface/src/problems.ts';
import { answerUnread, mintTraceId, requestIdOf, type UnreadConnection } from '../../../../packages/line-writer/src/index.ts';
import type { IngestCallDeps } from '../calls/ingestMask.ts';
import type { QuestionCallDeps } from '../calls/questionMask.ts';
import { structureWithin } from '../calls/structure.ts';
import { PAYLOAD_MAX_CONTAINERS, PAYLOAD_MAX_DEPTH } from '../envelope/payload.ts';
import type { EdgeRoute } from '../log/events.ts';
import type { MaskerLogger } from '../log/maskerLogger.ts';
import type { DeadlineTimer } from '../server/scheduler.ts';
import { DEADLINE_PASSED, EDGE_RETRY_AFTER_SECONDS, invalidRequest, problem, unavailable, write, type EdgeAnswer } from './answers.ts';
import type { EdgeCore } from './core.ts';
import { createEdgeLimits, EDGE_LIMITS, type EdgeLimitValues } from './limits.ts';
import { idempotencyKeyOf, namesEndUser, pageOf, presentedCredential, readEdgeIdentityList, readEdgeIngest, readEdgeSearch, refusedMedia, repeatedField } from './request.ts';
import { createHostedMcp, rpcNamed, rpcRefusal } from './mcp/server.ts';
import { edgeIdentities, edgeIngest, edgeJob, edgeSearch, edgeSpaces, type EdgeClock, type EdgeWork } from './work.ts';

/** A request's deadline at the edge: its admission, its masking's turn and work, its enqueue. Provisional, to the final benchmark. */
export const EDGE_DEADLINE_MS = 25_000;
/**
 * A search's for an answer or its reason, from its arrival, once its body says so (work.ts, lengthen): the rows' deadline, and the answer's at
 * the core past it (ANSWER_REQUEST_MS). Provisional, to the final benchmark.
 */
export const EDGE_ANSWER_DEADLINE_MS = EDGE_DEADLINE_MS + ANSWER_REQUEST_MS;
/**
 * The most bytes of a body the edge reads: a content of MAX_CONTENT_UNITS in UTF-8 at three bytes a unit, its escapes, a page's members
 * and the rest, with room. Provisional.
 */
export const EDGE_BODY_MAX_BYTES = 256 * 1024;
const STOP_GRACE_MS = EDGE_ANSWER_DEADLINE_MS + 1_000;
/**
 * Node's bounds on a connection of the public's, from its request's head on, as the internal listener sets its own (server/server.ts, BOUNDS):
 * past the longest deadline a request may be given, an answer's, so that Node never cuts a connection whose request still works.
 */
const BOUNDS = Object.freeze({ headersTimeoutMs: 10_000, requestTimeoutMs: 10_000 + EDGE_ANSWER_DEADLINE_MS, keepAliveTimeoutMs: 5_000, maxHeaderBytes: 16 * 1024, maxConnections: 1024 });
/** The edge's own bounds on a connection before its first request: from its accept, the handshake in it. Provisional, to the final benchmark. */
export const FIRST_REQUEST_MS = 10_000;
/** The connections an address holds at once, of the listener's 1,024. Provisional. */
export const CONNECTIONS_PER_ADDRESS = 64;

/** The edge's configuration: its listener, its names, what it serves, and its client of the core. */
export type EdgeOptions = {
    /** The edge's certificate and key, in PEM: its name's, WebPKI's in a deploy. */
    readonly tls: { readonly key: string | Uint8Array; readonly cert: string | Uint8Array };
    readonly port: number;
    /** 127.0.0.1 unless given. */
    readonly host?: string;
    /** The edge's public origin, https://edge.<domain>: the hosted MCP's resource is its /mcp. */
    readonly publicOrigin: string;
    /** The authorization server's issuer, the core's https://api.<domain>, which the Protected Resource Metadata names. */
    readonly issuer: string;
    /** The edge's served document, its bytes as emitted. */
    readonly servedDocument: Uint8Array;
    /** The MCP view, its bytes as emitted (packages/surface/emitted/mcp.json): the hosted MCP's tools, those of operations served. */
    readonly mcpView: Uint8Array;
    /** The Origins the hosted MCP takes from a browser's host: none at launch. */
    readonly mcpOrigins?: readonly string[];
    readonly core: EdgeCore;
    readonly limits?: EdgeLimitValues;
    readonly deadlineMs?: number;
    /** A search's for an answer or its reason: EDGE_ANSWER_DEADLINE_MS unless given. */
    readonly answerDeadlineMs?: number;
    readonly bodyLimitBytes?: number;
    readonly connectionsPerAddress?: number;
};

/** What the edge shares with the masker's server: the ingest's and the question's masking deps, its timers, its clocks and its logger. */
export type EdgeShared = {
    readonly deps: IngestCallDeps;
    readonly question: QuestionCallDeps;
    readonly timer: DeadlineTimer;
    readonly since: () => number;
    readonly logger: MaskerLogger;
};

export type StartedEdge = { readonly url: string; readonly port: number; close(): Promise<void> };

/** A connection as the listener hands it at its accept, before TLS: what the edge reads of it and does to it. */
type Accepted = { readonly remoteAddress?: string | undefined; readonly remotePort?: number | undefined; destroy(): void; once(event: 'close', listener: () => void): unknown };

/** A route of the edge: the operation it serves, its method, its path's segments, a parameter's its name. */
type RouteSpec = { readonly route: EdgeRoute; readonly operationId: string; readonly method: 'GET' | 'POST'; readonly segments: readonly string[] };

/** The hosted MCP's path, its route's one segment. */
const MCP_PATH = '/mcp';

/** Whether a path is the hosted MCP's route or one under it, where a host reads every answer as JSON-RPC's. */
const underMcp = (path: string): boolean => path === MCP_PATH || path.startsWith(`${MCP_PATH}/`);

/**
 * A request's target, read once: its path and its query; `own`, a refusal of the edge's own as its route answers one; `identify`, what
 * the hosted MCP tells the request's id, as its host wrote it, once it read it; and its clock, an ingest's (work.ts, EdgeClock).
 */
type Target = {
    readonly path: string;
    readonly query: string | undefined;
    readonly own: (answered: EdgeAnswer) => EdgeAnswer;
    readonly identify: (id: unknown) => void;
    readonly clock: EdgeClock;
};

const ROUTES: readonly RouteSpec[] = [
    { route: 'edge_ingest', operationId: 'edgeIngestMemory', method: 'POST', segments: ['v1', 'projects', ':projectId', 'spaces', ':spaceId', 'memories'] },
    { route: 'edge_job', operationId: 'edgeGetJob', method: 'GET', segments: ['v1', 'projects', ':projectId', 'jobs', ':jobId'] },
    { route: 'edge_spaces', operationId: 'edgeListSpaces', method: 'GET', segments: ['v1', 'projects', ':projectId', 'spaces'] },
    { route: 'edge_search', operationId: 'edgeSearch', method: 'POST', segments: ['v1', 'projects', ':projectId', 'search'] },
    { route: 'edge_identities', operationId: 'edgeListIdentities', method: 'POST', segments: ['v1', 'projects', ':projectId', 'identity-lists'] },
    { route: 'edge_surface', operationId: 'getEdgeSurface', method: 'GET', segments: ['v1', 'openapi.json'] },
    { route: 'edge_resource_metadata', operationId: 'getProtectedResourceMetadata', method: 'GET', segments: ['.well-known', 'oauth-protected-resource', 'mcp'] },
    // The hosted MCP's endpoint, no operation of its own: served with the metadata that says how to be authorized there.
    { route: 'edge_mcp', operationId: 'getProtectedResourceMetadata', method: 'POST', segments: [MCP_PATH.slice(1)] },
];

/** Each path parameter's grammar: a project's and a Space's the form the server mints them in (packages/seal), a job's the channel's. */
const GRAMMARS: Readonly<Record<string, RegExp>> = { projectId: MINTED_PROJECT_ID, spaceId: MINTED_SPACE_ID, jobId: JOB_ID };

/** A list of names `?fields=` takes. */
const FIELDS_LIST = /^[A-Za-z][A-Za-z0-9]*(,[A-Za-z][A-Za-z0-9]*)*$/;

/** The query's parameters a route takes, each once: a job's fields, a list's page; none on any other route. */
const QUERY_NAMES: Readonly<Partial<Record<EdgeRoute, ReadonlySet<string>>>> = Object.freeze({ edge_job: new Set(['fields']), edge_identities: new Set(['limit', 'cursor']) });

/** The operations the served document holds, by operationId: each its declared codes and its fields. */
function servedOperations(document: Uint8Array): ReadonlyMap<string, { readonly errors: ReadonlySet<string>; readonly fields: readonly string[] }> {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(document)) as { readonly paths?: Record<string, Record<string, Record<string, unknown>>> };
    const out = new Map<string, { readonly errors: ReadonlySet<string>; readonly fields: readonly string[] }>();
    for (const methods of Object.values(parsed.paths ?? {})) {
        for (const operation of Object.values(methods)) {
            if (typeof operation?.operationId !== 'string') continue;
            const errors = Array.isArray(operation['x-gb-errors']) ? operation['x-gb-errors'].map(String) : [];
            const fields = Array.isArray(operation['x-gb-fields']) ? operation['x-gb-fields'].map(String) : [];
            out.set(operation.operationId, { errors: new Set([...errors, ...EDGE_CODES]), fields });
        }
    }
    return out;
}

/**
 * A body as far as its bound: its bytes, null past it, 'gone' when the connection went. A client that waits to be invited (Expect:
 * 100-continue) is invited here, once a body declared past the bound is refused: the one place the edge first reads a body.
 */
function readBody(req: IncomingMessage, limit: number, invite: () => void): Promise<Buffer | null | 'gone'> {
    return new Promise((resolve) => {
        const declared = req.headers['content-length'];
        if (declared !== undefined && Number(declared) > limit) {
            req.resume();
            resolve(null);
            return;
        }
        invite();
        const chunks: Buffer[] = [];
        let size = 0;
        let over = false;
        req.on('data', (chunk: Buffer) => {
            if (over) return;
            size += chunk.length;
            if (size > limit) {
                over = true;
                chunks.length = 0;
                resolve(null);
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
        req.on('error', () => resolve('gone'));
        req.on('close', () => { if (!req.complete) resolve('gone'); });
    });
}

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Starts the edge's listener. */
export async function startEdgeServer(options: EdgeOptions, shared: EdgeShared): Promise<StartedEdge> {
    const { core } = options;
    const { deps, question, timer, since, logger } = shared;
    const served = servedOperations(options.servedDocument);
    const deadlineMs = options.deadlineMs ?? EDGE_DEADLINE_MS;
    const answerDeadlineMs = options.answerDeadlineMs ?? EDGE_ANSWER_DEADLINE_MS;
    const bodyLimitBytes = options.bodyLimitBytes ?? EDGE_BODY_MAX_BYTES;
    const limits = createEdgeLimits(deps.clock, options.limits ?? EDGE_LIMITS);
    const declaredOf = (operationId: string) => served.get(operationId)?.errors ?? new Set<string>();
    const work: EdgeWork = {
        core, deps, question, limits,
        declared: {
            ingest: declaredOf('edgeIngestMemory'), job: declaredOf('edgeGetJob'), search: declaredOf('edgeSearch'), spaces: declaredOf('edgeListSpaces'),
            identities: declaredOf('edgeListIdentities'),
        },
        searchFields: new Set(served.get('edgeSearch')?.fields ?? []), jobFields: new Set(served.get('edgeGetJob')?.fields ?? []),
    };
    // A strong ETag of the bytes served: the document's SHA-256, its first 128 bits, in base64url.
    const etag = `"${createHash('sha256').update(options.servedDocument).digest('base64url').slice(0, 22)}"`;
    const resourceMetadata = Buffer.from(JSON.stringify({ resource: `${options.publicOrigin}/mcp`, authorization_servers: [options.issuer], bearer_methods_supported: ['header'] }), 'utf8');
    const routes = ROUTES.filter((spec) => served.has(spec.operationId));
    const version = (JSON.parse(Buffer.from(options.servedDocument).toString('utf8')) as { readonly info?: { readonly version?: unknown } }).info?.version;
    const mcp = createHostedMcp({
        view: options.mcpView, served: new Set(served.keys()), work, publicOrigin: options.publicOrigin, origins: options.mcpOrigins ?? [], version: typeof version === 'string' ? version : '',
    });
    let stopping = false;
    const connectionsPerAddress = options.connectionsPerAddress ?? CONNECTIONS_PER_ADDRESS;
    /** The connections held, by their address and port, the TLS socket's as its TCP socket's: each its first request's deadline. */
    const held = new Map<string, { readonly socket: Accepted; served: boolean; readonly disarm: () => void }>();
    const perAddress = new Map<string, number>();
    const connectionOf = (socket: { readonly remoteAddress?: string | undefined; readonly remotePort?: number | undefined }) => `${socket.remoteAddress ?? ''} ${socket.remotePort ?? 0}`;

    /** A body within the edge's bounds as `read` reads its text, its client invited to send it when it waits to be, or the refusal. */
    const bodyAs = async <T>(read: (text: string) => T, req: IncomingMessage, invite: () => void): Promise<{ readonly ok: true; readonly value: T } | { readonly ok: false; readonly answer: EdgeAnswer }> => {
        const bytes = await readBody(req, bodyLimitBytes, invite);
        if (bytes === 'gone') return { ok: false, answer: problem('internal') };
        if (bytes === null) return { ok: false, answer: { ...problem('body_too_large'), headers: { connection: 'close' } } };
        if (!structureWithin(bytes, PAYLOAD_MAX_DEPTH, PAYLOAD_MAX_CONTAINERS)) return { ok: false, answer: problem('body_too_complex') };
        try {
            return { ok: true, value: read(strict.decode(bytes)) };
        } catch {
            return { ok: false, answer: problem('malformed_body') };
        }
    };
    const jsonBody = (req: IncomingMessage, invite: () => void) => bodyAs((text): unknown => JSON.parse(text), req, invite);

    /** The route a path names, its parameters within their grammars; or why none answers. */
    const routeOf = (path: string): { readonly spec: RouteSpec; readonly params: Readonly<Record<string, string>> } | { readonly answer: EdgeAnswer } | null => {
        const segments = path.split('/').slice(1);
        for (const spec of routes) {
            if (spec.segments.length !== segments.length) continue;
            const params: Record<string, string> = {};
            let fits = true;
            for (const [at, segment] of spec.segments.entries()) {
                const given = segments[at] as string;
                if (!segment.startsWith(':')) {
                    if (segment !== given) fits = false;
                    continue;
                }
                if (given === '') fits = false;
                params[segment.slice(1)] = given;
            }
            if (!fits) continue;
            for (const [name, value] of Object.entries(params)) {
                let decoded: string | null;
                try {
                    decoded = decodeURIComponent(value);
                } catch {
                    decoded = null;
                }
                if (decoded === null || !(GRAMMARS[name] as RegExp).test(decoded)) return { answer: invalidRequest([{ in: 'path', name, code: 'malformed_parameter' }]) };
                params[name] = decoded;
            }
            return { spec, params };
        }
        return null;
    };

    /** The routes of a path, by their methods: what a 405 and OPTIONS answer in Allow. */
    const allowOf = (path: string) => [...new Set(routes.filter((spec) => {
        const segments = path.split('/').slice(1);
        return spec.segments.length === segments.length && spec.segments.every((segment, at) => segment.startsWith(':') || segment === segments[at]);
    }).flatMap((spec) => (spec.method === 'GET' ? ['GET', 'HEAD'] : [spec.method])))];

    async function answer(req: IncomingMessage, signal: AbortSignal, invite: () => void, lengthen: () => void, at: Target): Promise<{ readonly answer: EdgeAnswer; readonly route: EdgeRoute; readonly coreCalls: number }> {
        const { path, query, own } = at;
        const none = (answered: EdgeAnswer, route: EdgeRoute = 'no_route') => ({ answer: own(answered), route, coreCalls: 0 });
        if (stopping) return none({ ...unavailable(), headers: { 'retry-after': String(EDGE_RETRY_AFTER_SECONDS), connection: 'close' } });
        const repeated = repeatedField(req);
        if (repeated !== null) return none(repeated);
        const limited = limits.beforeAdmission(req.socket.remoteAddress ?? '');
        if (!limited.ok) return none(limited.why === 'rate' ? problem('rate_limited', {}, { 'retry-after': String(limited.retryAfterSeconds) }) : unavailable());
        const allow = allowOf(path);
        if (allow.length === 0) return none(problem('not_found'));
        // The hosted MCP's Origin on every method of its route, OPTIONS's and a 405's too: the transport's guard on every request.
        const foreign = path === MCP_PATH ? mcp.refusedOrigin(req.headers) : null;
        if (foreign !== null) return none(foreign, 'edge_mcp');
        if (req.method === 'OPTIONS') return none({ status: 204, headers: { allow: [...allow, 'OPTIONS'].join(', ') } });
        const method = req.method === 'HEAD' ? 'GET' : req.method;
        if (!allow.includes(method ?? '')) return none(problem('method_not_allowed', {}, { allow: [...allow, 'OPTIONS'].join(', ') }));
        const found = routeOf(path);
        if (found === null) return none(problem('not_found'));
        if ('answer' in found) return none(found.answer);
        const { spec, params } = found;
        const spent = (answered: EdgeAnswer, coreCalls = 0) => ({ answer: own(answered), route: spec.route, coreCalls });
        const search = new URLSearchParams(query ?? '');
        const names = [...search.keys()];
        // The first name the route does not declare, by its pair's place alone, never as written: it is the request's text.
        const unknown = names.findIndex((name) => QUERY_NAMES[spec.route]?.has(name) !== true);
        if (unknown !== -1) return spent(invalidRequest([{ in: 'query', name: '', code: 'unknown_parameter', position: unknown, message: unknownParameter(unknown) }]));
        const twice = names.find((name, at) => names.indexOf(name) !== at);
        if (twice !== undefined) return spent(invalidRequest([{ in: 'query', name: twice, code: 'repeated_parameter' }]));
        if (spec.route === 'edge_surface') {
            if (req.headers['if-none-match'] === etag) return spent({ status: 304, headers: { etag } });
            return spent({ status: 200, headers: { etag }, bytes: options.servedDocument });
        }
        if (spec.route === 'edge_resource_metadata') return spent({ status: 200, bytes: resourceMetadata });
        if (spec.route === 'edge_mcp') {
            // The hosted MCP's answers as it wrote them: its 401 is its authorization's, the challenge its next step.
            const served = await mcp.serve({ headers: req.headers, body: () => bodyAs(readMessage, req, invite), lengthen, identify: at.identify, clock: at.clock }, signal);
            return { answer: served.answer, route: spec.route, coreCalls: served.coreCalls };
        }
        const credential = presentedCredential(req.headers, 'Bearer');
        if (!credential.ok) return spent(credential.answer);
        if (namesEndUser(req.headers)) return spent(invalidRequest([{ in: 'header', name: 'gb-end-user', code: 'end_user_of_a_key' }]));
        if (spec.route === 'edge_job') {
            const fields = search.get('fields');
            // Its length held before it is read or split, as the core's boundary holds the parameter's declared grammar.
            if (fields !== null && fields.length > JOB_FIELDS_MAX_CHARACTERS) return spent(invalidRequest([{ in: 'query', name: 'fields', code: 'malformed_parameter' }]));
            if (fields !== null && !FIELDS_LIST.test(fields)) return spent(invalidRequest([{ in: 'query', name: 'fields', code: 'unknown_field' }]));
            const read = await edgeJob(work, {
                digest: credential.digest, audience: 'edge-rest', projectId: params.projectId as string, jobId: params.jobId as string, fields: fields === null ? null : fields.split(','),
            }, signal);
            return spent(read.answer, read.coreCalls);
        }
        if (spec.route === 'edge_spaces') {
            const read = await edgeSpaces(work, { digest: credential.digest, audience: 'edge-rest', projectId: params.projectId as string }, signal);
            return spent(read.answer, read.coreCalls);
        }
        const media = refusedMedia(req.headers['content-type']);
        if (media !== null) return spent(media);
        if (spec.route === 'edge_search') {
            const body = await jsonBody(req, invite);
            if (!body.ok) return spent(body.answer);
            const read = readEdgeSearch(body.value);
            if (!read.ok) return spent(read.answer);
            const searched = await edgeSearch(work, {
                digest: credential.digest, audience: 'edge-rest', projectId: params.projectId as string, consent: read.consent, payload: read.payload, lengthen,
            }, signal);
            return spent(searched.answer, searched.coreCalls);
        }
        if (spec.route === 'edge_identities') {
            const page = pageOf(search);
            if (!page.ok) return spent(page.answer);
            const body = await jsonBody(req, invite);
            if (!body.ok) return spent(body.answer);
            const read = readEdgeIdentityList(body.value);
            if (!read.ok) return spent(read.answer);
            const listed = await edgeIdentities(work, {
                digest: credential.digest, projectId: params.projectId as string, limit: page.limit, cursor: page.cursor, consent: read.consent, pairs: read.pairs,
            }, signal);
            return spent(listed.answer, listed.coreCalls);
        }
        const key = idempotencyKeyOf(req.headers);
        if (!key.ok) return spent(key.answer);
        const body = await jsonBody(req, invite);
        if (!body.ok) return spent(body.answer);
        const read = readEdgeIngest(body.value);
        if (!read.ok) return spent(read.answer);
        const worked = await edgeIngest(work, {
            digest: credential.digest, audience: 'edge-rest', projectId: params.projectId as string, spaceId: params.spaceId as string, idempotencyKey: key.key, payload: read.payload,
            clock: at.clock,
        }, signal);
        return spent(worked.answer, worked.coreCalls);
    }

    /** Each request's trace by its answer, for as long as Node holds it: what an answer of Node's own to it is named by. */
    const traces = new WeakMap<ServerResponse, string>();

    /** A request answered: `waits`, a client that sent Expect: 100-continue and waits to be invited to send its body. */
    const handle = (req: IncomingMessage, res: ServerResponse, waits: boolean): void => {
        // The request's trace, which its lines are written under and its answer's id leads to.
        const traceId = mintTraceId();
        const requestId = requestIdOf(traceId);
        traces.set(res, traceId);
        const arrived = since();
        const connection = held.get(connectionOf(req.socket));
        if (connection !== undefined && !connection.served) {
            connection.served = true;
            connection.disarm();
        }
        const abort = new AbortController();
        let answered = false;
        // The invitation, 100 Continue, once and before any answer: written where the body is first read (readBody), so that a refusal
        // before the body is answered before the client is invited to send it, and Node, a final answer out with no invitation, keeps no
        // connection that may still carry the body.
        let invited = !waits;
        const invite = () => {
            if (invited || answered) return;
            invited = true;
            res.writeContinue();
        };
        const respond = (outcome: { readonly answer: EdgeAnswer; readonly route: EdgeRoute; readonly coreCalls: number }) => {
            if (answered) return;
            answered = true;
            disarm();
            const head = req.method === 'HEAD';
            if (!req.complete) req.resume();
            const { status, released, refusal } = outcome.answer;
            write(res, rpcNamed(outcome.answer, requestId), requestId, head);
            // A request released to be rendered in clear whose answer never reached its client, its connection gone before or after the
            // answer was written: its audit line, which stays, named.
            if (released !== undefined) {
                const undelivered = () => {
                    if (!res.writableFinished) logger.request(traceId, 'ERROR', 'masker_edge_undelivered', { route: outcome.route, released, durationMs: since() - arrived } as never);
                };
                if (res.closed) undelivered();
                else res.once('close', undelivered);
            }
            const failed = status >= 500 || refusal !== undefined;
            logger.request(traceId, status >= 500 ? 'ERROR' : status >= 400 ? 'WARNING' : 'INFO', 'masker_edge_answered', {
                route: outcome.route, status, coreCalls: outcome.coreCalls, durationMs: since() - arrived,
                ...(outcome.answer.problem === undefined ? {} : { problem: outcome.answer.problem }),
                ...(outcome.answer.place === undefined ? {} : { place: outcome.answer.place }),
                ...(refusal === undefined ? {} : { refusal }),
                ...(released === undefined || !failed ? {} : { released }),
            } as never);
        };
        // At the hosted MCP's route and under it, a refusal of the edge's own is JSON-RPC's error, as the hosted MCP's own are, naming the
        // request's id once the hosted MCP read it (mcp/server.ts, rpcRefusal); on any other route, the problem.
        const [path = '', query] = (req.url ?? '').split('?', 2) as [string, string | undefined];
        const atMcp = underMcp(path);
        let id: unknown;
        const own = (answered: EdgeAnswer) => (atMcp ? rpcRefusal(answered, id) : answered);
        // The request's deadline: its work's signal aborted, and the 503 at once, or the answer its work names for it there.
        let word: EdgeAnswer | null = null;
        const passed = () => {
            abort.abort();
            respond({ answer: own(word ?? DEADLINE_PASSED), route: 'no_route', coreCalls: 0 });
        };
        let disarm = timer(deadlineMs, passed);
        // Once, to an answer's deadline from the request's arrival: the timer armed again for what is left of it.
        let lengthened = false;
        const lengthen = () => {
            if (lengthened || answered) return;
            lengthened = true;
            disarm();
            disarm = timer(Math.max(1, answerDeadlineMs - (since() - arrived)), passed);
        };
        res.once('close', () => { if (!res.writableEnded) abort.abort(); });
        const clock: EdgeClock = { now: since, endsAt: arrived + deadlineMs, lastWord: (answered) => { word = answered; }, fullMs: deadlineMs };
        answer(req, abort.signal, invite, lengthen, { path, query, own, identify: (read) => { id = read; }, clock })
            .then(respond, () => respond({ answer: own(problem('internal')), route: 'no_route', coreCalls: 0 }));
    };

    const server = https.createServer({
        key: options.tls.key as string, cert: options.tls.cert as string, minVersion: 'TLSv1.2', requestCert: false,
        insecureHTTPParser: false, requireHostHeader: false, headersTimeout: BOUNDS.headersTimeoutMs, requestTimeout: BOUNDS.requestTimeoutMs,
        keepAliveTimeout: BOUNDS.keepAliveTimeoutMs, maxHeaderSize: BOUNDS.maxHeaderBytes,
    }, (req, res) => handle(req, res, false));
    server.maxConnections = BOUNDS.maxConnections;
    // Expect: 100-continue, the same handling as any request's: with this listener Node writes no 100 Continue of its own at the head,
    // and the edge invites the body where it reads it.
    server.on('checkContinue', (req: IncomingMessage, res: ServerResponse) => handle(req, res, true));
    server.on('connection', (socket: Accepted) => {
        const address = socket.remoteAddress ?? '';
        const count = perAddress.get(address) ?? 0;
        if (stopping || count >= connectionsPerAddress) {
            socket.destroy();
            return;
        }
        perAddress.set(address, count + 1);
        const key = connectionOf(socket);
        const connection = { socket, served: false, disarm: timer(FIRST_REQUEST_MS, () => socket.destroy()) };
        held.set(key, connection);
        socket.once('close', () => {
            connection.disarm();
            if (held.get(key) === connection) held.delete(key);
            const left = (perAddress.get(address) ?? 1) - 1;
            if (left > 0) perAddress.set(address, left);
            else perAddress.delete(address);
        });
    });
    // An Expect this server does not meet: the table's 417, where Node would answer one of its own. And what Node's parser refuses, answered as
    // Node answers it. Neither is a request the edge handles: an id and a line of its own all the same.
    const turnedAway = (traceId: string, status: number, refused?: EdgeAnswer): void => {
        logger.request(traceId, 'WARNING', 'masker_edge_answered', { route: 'no_route', status, coreCalls: 0, ...(refused?.problem === undefined ? {} : { problem: refused.problem }) } as never);
    };
    server.on('checkExpectation', (req: IncomingMessage, res: ServerResponse) => {
        const traceId = mintTraceId();
        const refused = problem('expectation_failed');
        write(res, rpcNamed(underMcp((req.url ?? '').split('?', 1)[0] ?? '') ? rpcRefusal(refused) : refused, requestIdOf(traceId)), requestIdOf(traceId));
        turnedAway(traceId, refused.status, refused);
    });
    server.on('clientError', (error: Error, connection: UnreadConnection) => answerUnread(error, connection, (res) => traces.get(res), turnedAway));
    const host = options.host ?? '127.0.0.1';
    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(options.port, host, () => {
            server.off('error', reject);
            resolve();
        });
    });
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : options.port;
    logger.process('INFO', 'masker_edge_started', { port });
    let closing: Promise<void> | null = null;
    return {
        url: `https://${host}:${port}`,
        port,
        close: () => {
            closing ??= new Promise<void>((resolve) => {
                stopping = true;
                // A connection with no request yet has nothing to finish, in its handshake or past it: closed at once.
                for (const connection of held.values()) if (!connection.served) connection.socket.destroy();
                const disarm = timer(STOP_GRACE_MS, () => {
                    server.closeAllConnections();
                    for (const connection of held.values()) connection.socket.destroy();
                });
                server.close(() => {
                    disarm();
                    resolve();
                });
                server.closeIdleConnections();
            });
            return closing;
        },
    };
}
