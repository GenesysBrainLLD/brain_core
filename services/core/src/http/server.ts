// The HTTP boundary: Node's own server, and what every route shares. A listener serves one plane of the surface (packages/surface),
// the declaration's operations projected on the units built, a handler for each by operationId, refused at construction where the
// two differ. A route is handed its request's headers as Node parsed them, its path's and its query's parameters held to their
// grammar, its body read, bounded, its structure counted on its bytes and parsed, text no row can hold refused before any statement,
// and a signal that aborts at the request's deadline or when its client goes away, at which everything it started lets go
// (packages/db/src/index.ts, `forRequest`). The boundary answers itself, each a problem of the table (packages/surface/src/problems.ts):
// no Host, an Expect it does not read, no route or method, a parameter outside its grammar, a body refused unread, past its bound or
// its structure, not JSON or not storable, a deadline passed, a route's throw. A connection's requests reach their routes one at a
// time, none behind an answer that closes it; every answer is no-store and nosniff, and with the central logger each request has one
// line, its trace id its own. The server starts in UTC alone, as the masker's does: one deploy's zone is one rule.

import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import { Server as NetServer, isIPv6, type Socket } from 'node:net';
import type { TLSSocket } from 'node:tls';
import type { PoolState } from '../../../../packages/db/src/index.ts';
import type { LogSeverity } from '../../../../packages/kernel-contract/src/index.ts';
import { ANSWER_REQUEST_MS } from '../../../../packages/masker-wire/src/index.ts';
import { Problem, problemOf, PROBLEMS, unknownParameter, type DeclarationDocument, type Json, type ProblemCode } from '../../../../packages/surface/src/index.ts';
import { resolverOf, validate, type Resolver } from '../../../../packages/surface/src/jsonSchema.ts';
import { USER_AGENT, clientNamed } from '../../../../packages/surface/src/userAgent.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import { requestLines, type CoreLogger, type RequestLines } from '../log/coreLogger.ts';
import { OUTCOME_IDS } from '../log/events.ts';
import { answerOutcome, poolFields } from '../log/fields.ts';
import { REQUEST_ID_HEADER, answerUnread, mintTraceId, requestIdOf, type UnreadConnection } from '../../../../packages/line-writer/src/index.ts';
import { structureOver, type StructureBudget } from './bodyStructure.ts';
import { invalidRequest, problem, type ParameterIssue } from './problem.ts';
import { servedDeclaration } from './surface.ts';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

/** What a route is handed. */
export type RouteRequest = {
    /** The request's method, as it came; HEAD for a GET's route asked HEAD. */
    readonly method: string;
    /**
     * The request target as received, its query and its slashes as the client sent them: what a proof's `htu` is compared
     * with, never the path the boundary took a trailing slash off to match a route.
     */
    readonly target: string;
    /** As Node parsed them: names in lower case, a header sent twice joined with ', '. */
    readonly headers: IncomingHttpHeaders;
    /** The path's parameters, by name, each within its grammar. */
    readonly params: Readonly<Record<string, string>>;
    /** The query's parameters the operation declares, by name, each once and within its grammar. */
    readonly query: Readonly<Record<string, string>>;
    /** The fields `?fields=` asked for, among the operation's own (x-gb-fields); null when the request asked for none. */
    readonly fields: readonly string[] | null;
    /** The JSON body, parsed; undefined when the route reads none, none was sent, or the route reads its body as bytes (Handler.media). */
    readonly body: unknown;
    /** The body's bytes as they came, what a proof's `bh` and a sealed route read; undefined when the route reads none or none was sent. */
    readonly bytes?: Uint8Array;
    /** The service identity of the peer, its client certificate's common name, verified by the listener's TLS: null on any other connection. */
    readonly peer: string | null;
    /** The address of the connection's peer, as its socket has it: what a limit per address keys on (the authorization endpoint's); null for none. */
    readonly address: string | null;
    /** Aborted when the request's deadline passes or its client goes away: whatever the route starts ends with it. */
    readonly signal: AbortSignal;
    /** The milliseconds left before the request's deadline, on the boundary's clock: what a route gives a call it makes on the request's time. */
    readonly timeLeft: () => number;
    /** The milliseconds the request was given from its turn: its deadline, its route's own once moved (extendDeadline). */
    readonly timeGiven?: () => number;
    /**
     * Moves the request's deadline, once, to its route's own from the request's turn (Handler.extendedDeadlineMs), never nearer than the
     * boundary's: false where the route declares none, the deadline has passed, or it was moved already. The boundary hands it to every route.
     */
    readonly extendDeadline?: () => boolean;
    /** Told the id of the key the request calls with, once its route found the key holding and the request its holder's: its answer's line names it. */
    readonly calledWith?: (keyId: string) => void;
    /** The request's own lines beside its answer's, its trace id on each (THE LINE); absent when the listener writes none. */
    readonly lines?: RequestLines;
    /** Its trace id, for the internal channel alone, so that the masker's lines of a request carry it; absent when the listener writes none. */
    readonly traceId?: string;
};

/**
 * What a route answers: a status, its headers, and a body the boundary writes as JSON -- a problem for a refusal --, or bytes it writes as
 * they are, none for 204; and its outcome, which never reaches the wire, where every refusal of one kind is one answer (a 401 is a 401,
 * whatever ended the session): why a request was refused, the code a failure was reduced to, what its log line holds (log/fields.ts).
 */
export type RouteAnswer = {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: unknown;
    /** A JSON document emitted once, written as its bytes: the description the core serves. */
    readonly bytes?: Uint8Array;
    /** `text/html`, for `bytes` that are a page the operation declares at this status (the consent page); JSON unless given. */
    readonly media?: 'text/html';
    readonly outcome?: Readonly<Record<string, unknown>>;
};

/**
 * What the boundary hands `onAnswered` of each request it answered: a suite's record of the answers. The central logger's
 * line is the boundary's own (BoundaryLog).
 */
export type Answered = {
    readonly method: string;
    readonly path: string | null;
    readonly status: number;
    readonly outcome?: Readonly<Record<string, unknown>>;
};

/** What serves one operation: its bounds on a body, what it refuses from its headers, and its work. */
export type Handler = {
    /** The largest body the route reads, in bytes of UTF-8; 0 for a route that reads none. */
    readonly bodyLimitBytes: number;
    /**
     * The media type of a body the route reads other than JSON: `application/jose`, a sealed route's envelope, read as bytes and never
     * parsed; or `application/x-www-form-urlencoded`, a form, parsed by the boundary into its fields, each once, where the operation's
     * declaration takes one (refused at construction otherwise). Unset, the route reads JSON in UTF-8, parsed by the boundary.
     */
    readonly media?: 'application/jose' | 'application/x-www-form-urlencoded';
    /**
     * The most structure its body may hold, counted before it is parsed (bodyStructure.ts). A route that reads a body
     * declares one, or the boundary refuses it.
     */
    readonly bodyStructure?: StructureBudget;
    /** What the route refuses from its headers and its channel's peer alone, before its body is read; null to read it. Sends nothing anywhere. */
    refuseUnread?(headers: IncomingHttpHeaders, peer: string | null): RouteAnswer | null;
    /**
     * The deadline a request of the route may be given, from its turn, once the route has read what it asks (RouteRequest.extendDeadline):
     * whole milliseconds, at most LONGEST_DEADLINE_MS, refused at construction otherwise. None, and every request keeps the boundary's.
     */
    readonly extendedDeadlineMs?: number;
    handle(request: RouteRequest): Promise<RouteAnswer>;
};

/** Arms a timer that calls `fire` after `ms`, and returns what disarms it: setTimeout's, unless a test drives its own. */
export type DeadlineTimer = (ms: number, fire: () => void) => () => void;

export const SYSTEM_TIMER: DeadlineTimer = (ms, fire) => {
    const timer = setTimeout(fire, ms);
    return () => clearTimeout(timer);
};

/** The lingering close's timer, unless a test drives its own: one that holds no process open past its servers. */
const LINGER_TIMER: DeadlineTimer = (ms, fire) => {
    const timer = setTimeout(fire, ms);
    timer.unref();
    return () => clearTimeout(timer);
};

/** What a request's signal aborts with when its deadline passes. */
export class DeadlineExceeded extends Error {
    readonly deadlineMs: number;
    constructor(deadlineMs: number) {
        super(`the request's deadline of ${deadlineMs} ms passed`);
        this.name = 'DeadlineExceeded';
        this.deadlineMs = deadlineMs;
    }
}

/** What a request's signal aborts with when its client goes away before it is answered. */
export class RequestAbandoned extends Error {
    constructor() {
        super('the client went away before it was answered');
        this.name = 'RequestAbandoned';
    }
}

/**
 * Each request's deadline, from its turn, its headers read -- the moment it arrives, or, read behind another on its connection, the moment
 * that one's answer is out --: it bounds the receipt of its body and its route's work. Provisional, the final benchmark's to measure.
 */
export const REQUEST_DEADLINE_MS = 20_000;

/** How long after the deadline the boundary waits for a route that has not ended, before it answers alone. */
export const DEADLINE_GRACE_MS = 1_000;

/**
 * A request's whole life at the boundary: its deadline, then the grace the boundary waits for its route. Past it none of its
 * statements runs, each ended with its signal -- one whose cancel and whose connection's close never reach the server aside, which runs
 * to its own bound. One a route gives a longer deadline of its own lives longer (LONGEST_DEADLINE_MS).
 */
export const REQUEST_LIFE_MS = REQUEST_DEADLINE_MS + DEADLINE_GRACE_MS;

/** An admission ticket's life from its admission (admissionTicket.ts): the masking's time and the call's after it, provisional. */
export const TICKET_LIFETIME_SECONDS = 300;

/** The longest deadline a route may give a request of its own (Handler.extendedDeadlineMs): a search's or a chat turn's that asks for an answer or its reason. */
export const LONGEST_DEADLINE_MS = ANSWER_REQUEST_MS;

/** The seconds a 503 asks a client to wait before it asks again. Provisional, as the deadline is. */
export const RETRY_AFTER_SECONDS = 5;

/** The longest query a request may carry, in bytes as it came: a route declares a few short parameters. Provisional. */
export const MAX_QUERY_BYTES = 2_048;

/**
 * The lingering close's bounds (RFC 9112, 9.6): how long a connection the boundary closes is read for after its answer is out, and how many
 * bytes of what its client still sends, past which it is destroyed. 16 MiB is past every route's bound, the sealed ingest's the largest
 * (sealedIngestRoute.ts): a body its route's bound refused is read on this far and no further. Provisional, to the final benchmark.
 */
export const LINGER_MS = 5_000;
export const LINGER_MAX_BYTES = 16 * 1024 * 1024;

/** The plane a listener serves: the core's public operations, or its internal ones. */
export type ListenerPlane = 'core' | 'internal';

export type BoundaryOptions = {
    /** The plane this listener serves. */
    readonly plane: ListenerPlane;
    /** A handler for each operation the plane serves, by operationId: no more, no fewer. */
    readonly handlers: Readonly<Record<string, Handler>>;
    /** The declaration projected on the units built, in its JSON form: the surface's own unless a suite gives another. */
    readonly surface?: DeclarationDocument;
    /** REQUEST_DEADLINE_MS unless given. */
    readonly deadlineMs?: number;
    /** DEADLINE_GRACE_MS unless given. */
    readonly graceMs?: number;
    /** SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: DeadlineTimer;
    /** The lingering close's timer, apart from the deadline's: an unref'd SYSTEM_TIMER unless a test drives its own. */
    readonly lingerTimer?: DeadlineTimer;
    /** Milliseconds that only go forward, on which a route's time left is read: `performance.now` unless given; a suite hands its own beside its timer. */
    readonly clock?: () => number;
    /** Told of each answer once it is written; what it throws is its own. */
    readonly onAnswered?: (answered: Answered) => void;
    /** The central logger and what its lines read beside the request: none, and the listener writes no line. */
    readonly log?: BoundaryLog;
};

/** THE LINE: what the listener writes each request's line with, its answer's outcome on it. */
export type BoundaryLog = {
    readonly logger: CoreLogger;
    /** Milliseconds that only go forward, a request's duration: `performance.now` unless given. */
    readonly clock?: () => number;
    /** The pool's connections, read at each answer for its line: none unless given. */
    readonly pool?: () => PoolState;
};

/** An answer's line's severity: ERROR for a failure of the service's, WARNING for a refusal, INFO otherwise. */
export function answerSeverity(status: number): LogSeverity {
    return status >= 500 ? 'ERROR' : status >= 400 ? 'WARNING' : 'INFO';
}

/** The answer for a request whose deadline passed before its route answered. */
export const DEADLINE_ANSWER: RouteAnswer = Object.freeze(problem('deadline_exceeded', {}, { 'retry-after': String(RETRY_AFTER_SECONDS) }));

/** The answer for a request whose deadline passed before its body had arrived: its client's slowness, its connection closed. */
export const RECEIPT_TIMEOUT_ANSWER: RouteAnswer = Object.freeze(problem('request_timeout', {}, { connection: 'close' }));

/**
 * The path a request names, its query left out and one trailing slash taken off, so that a route answers its path with one or without; null
 * for a target that names no path of this server's -- one that is no absolute path, or that opens with two slashes, which a URL parser
 * would read as a host.
 */
function pathOf(url: string | undefined): string | null {
    const raw = url ?? '';
    const end = raw.search(/[?#]/);
    const pathname = end === -1 ? raw : raw.slice(0, end);
    if (!pathname.startsWith('/') || pathname.startsWith('//')) return null;
    return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

/** The query a request carries, as it came: what follows the first '?', up to a '#'. */
function queryOf(url: string | undefined): string {
    const raw = url ?? '';
    const start = raw.indexOf('?');
    if (start === -1) return '';
    const end = raw.indexOf('#', start);
    return end === -1 ? raw.slice(start + 1) : raw.slice(start + 1, end);
}

/** What a path's or a query's parameter is held to: whether a value, decoded as the request carries it, is within its declared schema. */
type Grammar = { readonly test: (value: string) => boolean };

/** A segment of a path's template: a literal, or a parameter with its grammar. */
type Segment = { readonly literal: string } | { readonly param: string; readonly grammar: Grammar };

/** A query's parameter an operation declares, with its grammar. */
type QueryParameter = { readonly grammar: Grammar };

/** A route the boundary serves: an operation of the plane, its template compiled, and its handler. */
type CompiledRoute = {
    readonly operationId: string;
    readonly method: HttpMethod;
    readonly template: string;
    readonly segments: readonly Segment[];
    readonly query: ReadonlyMap<string, QueryParameter>;
    /** The fields `?fields=` may name, x-gb-fields; null when the operation declares none. */
    readonly fields: ReadonlySet<string> | null;
    /** The statuses whose refusals the operation declares in OAuth's own form, each with its schema; none for a problem's operation. */
    readonly refusalForms: ReadonlyMap<number, Json>;
    /** Whether the operation is an endpoint of OAuth's (its 400 in OAuth's form): a query's parameter it does not declare is ignored. */
    readonly oauth: boolean;
    /** The statuses at which the operation declares an HTML page. */
    readonly pages: ReadonlySet<number>;
    readonly handler: Handler;
};

type JsonObject = { [key: string]: Json };
const isObject = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What a parameter's schema may say that holds a value to nothing: annotations, which no grammar reads. */
const ANNOTATIONS: ReadonlySet<string> = new Set(['title', 'description', 'default', 'examples', 'deprecated']);

/** The types a grammar holds a value to, each with the keywords it reads. */
const HELD: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
    string: new Set(['pattern', 'minLength', 'maxLength']),
    integer: new Set(['minimum', 'maximum']),
    boolean: new Set<string>(),
});

/** An integer as a path or a query writes one: its decimal digits, a minus sign before a negative's alone, no leading zero. */
const DECIMAL_INTEGER = /^(?:0|-?[1-9][0-9]*)$/;

/** A string's length as JSON Schema counts it: its characters, a code point each, where UTF-16 counts a surrogate pair twice. */
function characters(value: string): number {
    let count = 0;
    for (let at = 0; at < value.length; at += (value.codePointAt(at) as number) > 0xffff ? 2 : 1) count += 1;
    return count;
}

/**
 * The grammar of the parameter `where` names: its declared schema whole, read on the value's text as the path or the query carries it -- a string's
 * pattern and length in characters; an integer's decimal digits, a safe integer within its bounds; a boolean's true or false. A schema that says
 * anything else of a value, another type or a keyword no grammar here holds, is refused at construction, so that nothing declared goes unheld.
 */
function grammarOf(where: string, schema: JsonObject): Grammar {
    const type = schema.type;
    const reads = typeof type === 'string' && Object.hasOwn(HELD, type) ? HELD[type] : undefined;
    if (reads === undefined) {
        throw new TypeError(`${where} is of type ${type === undefined ? 'none' : typeof type === 'string' ? type : JSON.stringify(type)}, which the boundary does not hold: a string, an integer or a boolean`);
    }
    for (const keyword of Object.keys(schema)) {
        if (keyword !== 'type' && !ANNOTATIONS.has(keyword) && !reads.has(keyword)) {
            throw new TypeError(`${where} declares ${keyword}, which the boundary does not hold of ${type === 'integer' ? 'an' : 'a'} ${type}`);
        }
    }
    /** The number a keyword declares, `absent` when it declares none: one it cannot hold is refused. */
    const declared = (keyword: string, holds: (value: number) => boolean, absent: number): number => {
        const value = schema[keyword];
        if (value === undefined) return absent;
        if (typeof value !== 'number' || !holds(value)) throw new TypeError(`${where} declares ${keyword} ${JSON.stringify(value)}, which the boundary cannot hold`);
        return value;
    };
    if (type === 'boolean') return { test: (value) => value === 'true' || value === 'false' };
    if (type === 'integer') {
        const minimum = declared('minimum', Number.isFinite, -Infinity);
        const maximum = declared('maximum', Number.isFinite, Infinity);
        return {
            test: (value) => {
                if (!DECIMAL_INTEGER.test(value)) return false;
                const integer = Number(value);
                return Number.isSafeInteger(integer) && integer >= minimum && integer <= maximum;
            },
        };
    }
    if (schema.pattern !== undefined && typeof schema.pattern !== 'string') throw new TypeError(`${where} declares pattern ${JSON.stringify(schema.pattern)}, which the boundary cannot hold`);
    const pattern = typeof schema.pattern === 'string' ? new RegExp(schema.pattern, 'u') : null;
    const length = (value: number) => Number.isSafeInteger(value) && value >= 0;
    const minLength = declared('minLength', length, 0);
    const maxLength = declared('maxLength', length, Infinity);
    // A length is counted only where one is declared: a path's ids declare a pattern alone, and pay for no count.
    const counted = schema.minLength !== undefined || schema.maxLength !== undefined;
    return {
        test: (value) => {
            if (pattern !== null && !pattern.test(value)) return false;
            if (!counted) return true;
            const count = characters(value);
            return count >= minLength && count <= maxLength;
        },
    };
}

/**
 * The parameters of an operation the boundary reads, their `$ref`s followed: the path's and the query's, each with its
 * name, where it is, and its grammar; a header's is its route's to read. A query's parameter declared required is refused:
 * the boundary holds a value to its grammar when it comes, never its presence.
 */
function parametersOf(surface: DeclarationDocument, operation: JsonObject): Array<{ name: string; in: 'path' | 'query'; grammar: Grammar }> {
    const components = isObject(surface.components) && isObject(surface.components.parameters) ? surface.components.parameters : {};
    const out: Array<{ name: string; in: 'path' | 'query'; grammar: Grammar }> = [];
    for (const raw of Array.isArray(operation.parameters) ? operation.parameters : []) {
        const parameter = isObject(raw) && typeof raw.$ref === 'string' ? components[raw.$ref.slice('#/components/parameters/'.length)] : raw;
        if (!isObject(parameter)) throw new TypeError(`${String(operation.operationId)}: a parameter its declaration does not hold`);
        const place = parameter.in;
        if (place !== 'path' && place !== 'query') continue;
        const name = String(parameter.name);
        const where = `${String(operation.operationId)}: the ${place} parameter ${name}`;
        if (place === 'query' && parameter.required === true) throw new TypeError(`${where} is required, which the boundary does not hold: a query's parameter is optional`);
        out.push({ name, in: place, grammar: grammarOf(where, isObject(parameter.schema) ? parameter.schema : {}) });
    }
    return out;
}

/** A form's media type, as a declaration names it and a handler reads it. */
const FORM = 'application/x-www-form-urlencoded';

/** OAuth's own form of a refusal (packages/surface/src/schemas/oauth.ts, OAuthError): what an OAuth endpoint declares at its 400. */
const OAUTH_ERROR = '#/components/schemas/OAuthError';

/** The boundary's own refusal in OAuth's form: OAuth's invalid_request, the problem's title its description. */
const oauthRefusalOf = (title: string): Json => ({ error: 'invalid_request', error_description: title });

/**
 * What an operation declares of its answers that is not the problem's: the statuses whose refusals are in a form of their own, each
 * with its schema, which must hold the boundary's own refusal in OAuth's form; whether its 400 is OAuth's, an OAuth endpoint; and the
 * statuses of its HTML pages. Refused at construction when a form cannot hold the boundary's own refusals.
 */
function answersOf(operation: JsonObject, resolve: Resolver): { readonly refusalForms: Map<number, Json>; readonly oauth: boolean; readonly pages: Set<number> } {
    const refusalForms = new Map<number, Json>();
    const pages = new Set<number>();
    let oauth = false;
    const responses = isObject(operation.responses) ? operation.responses : {};
    for (const [status, declared] of Object.entries(responses)) {
        if (!/^[1-5][0-9][0-9]$/.test(status) || !isObject(declared) || !isObject(declared.content)) continue;
        if (Object.hasOwn(declared.content, 'text/html')) pages.add(Number(status));
        const json = declared.content['application/json'];
        if (Number(status) < 400 || !isObject(json) || json.schema === undefined) continue;
        if (validate(oauthRefusalOf('The request is invalid'), json.schema, resolve).length > 0) {
            throw new TypeError(`${String(operation.operationId)}: its refusals at ${status} are of a form that cannot hold the boundary's own, OAuth's invalid_request`);
        }
        refusalForms.set(Number(status), json.schema);
        if (status === '400' && isObject(json.schema) && json.schema.$ref === OAUTH_ERROR) oauth = true;
    }
    return { refusalForms, oauth, pages };
}

/** The routes of `plane`, each operation's with its handler; a handler or an operation without the other refused. */
function compiledRoutes(surface: DeclarationDocument, plane: ListenerPlane, handlers: Readonly<Record<string, Handler>>): CompiledRoute[] {
    const resolve = resolverOf(surface as unknown as Json);
    const operations = (Array.isArray(surface.operations) ? surface.operations : []).filter(isObject)
        .filter((operation) => operation['x-gb-plane'] === plane && operation['x-gb-stability'] !== 'planned');
    const served = new Set(operations.map((operation) => String(operation.operationId)));
    for (const operationId of Object.keys(handlers)) {
        if (!served.has(operationId)) throw new TypeError(`a handler for ${operationId}, which the ${plane} plane does not serve: the boundary serves the declaration's operations alone`);
    }
    const routes: CompiledRoute[] = [];
    for (const operation of operations) {
        const operationId = String(operation.operationId);
        const handler = handlers[operationId];
        if (handler === undefined) throw new TypeError(`${operationId} is served on the ${plane} plane and has no handler`);
        const extended = handler.extendedDeadlineMs;
        if (extended !== undefined && (!Number.isSafeInteger(extended) || extended < 1 || extended > LONGEST_DEADLINE_MS)) {
            throw new TypeError(`${operationId} extends its deadline to ${extended} ms: whole milliseconds, at most ${LONGEST_DEADLINE_MS}`);
        }
        const method = String(operation.method).toUpperCase();
        if (!METHODS.has(method)) throw new TypeError(`${operationId}: the method ${method} is not one the boundary serves`);
        // Every route that reads a body bounds its structure: the parse of one that does not would make whatever its bytes hold.
        if (handler.bodyLimitBytes > 0 && handler.media === undefined && handler.bodyStructure === undefined) throw new TypeError(`${method} ${String(operation.path)} reads a body and bounds no structure`);
        // A form is read where the declaration takes one, and only there: never by a route's own say.
        const takesForm = isObject(operation.requestBody) && isObject(operation.requestBody.content) && Object.hasOwn(operation.requestBody.content, FORM);
        if (takesForm !== (handler.media === FORM)) throw new TypeError(`${operationId}: a form is read where its declaration takes one, and only there`);
        const parameters = parametersOf(surface, operation);
        const template = String(operation.path);
        const segments: Segment[] = template.split('/').slice(1).map((part) => {
            const named = /^\{([A-Za-z]+)\}$/.exec(part);
            if (named === null && /[{}]/.test(part)) throw new TypeError(`${operationId}: the path's segment ${part} is neither a literal nor a parameter's name`);
            if (named === null) return { literal: part };
            const declared = parameters.find((p) => p.in === 'path' && p.name === named[1]);
            if (declared === undefined) throw new TypeError(`${operationId}: the path's parameter ${named[1]} is not declared`);
            return { param: named[1], grammar: declared.grammar };
        });
        const query = new Map(parameters.filter((p) => p.in === 'query').map((p) => [p.name, { grammar: p.grammar }]));
        const fields = Array.isArray(operation['x-gb-fields']) ? new Set(operation['x-gb-fields'].map(String)) : null;
        routes.push({ operationId, method: method as HttpMethod, template, segments, query, fields, ...answersOf(operation, resolve), handler });
    }
    // Two routes of one method whose templates take the same paths -- a parameter for a parameter, whatever their names
    // and grammars -- would leave the second unreached: refused, as two routes of one template are.
    const shapes = new Set<string>();
    for (const route of routes) {
        const shape = `${route.method} /${route.segments.map((segment) => ('literal' in segment ? segment.literal : '{}')).join('/')}`;
        if (shapes.has(shape)) throw new TypeError(`two routes for ${shape}: the second would never be reached`);
        shapes.add(shape);
    }
    return routes;
}

/** The routes whose template the path's segments fit, the ones with the most literal segments first. */
function matching(routes: readonly CompiledRoute[], path: string): CompiledRoute[] {
    const parts = path.split('/').slice(1);
    const fit = routes.filter((route) => route.segments.length === parts.length
        && route.segments.every((segment, i) => ('literal' in segment ? segment.literal === parts[i] : parts[i].length > 0)));
    const literals = (route: CompiledRoute) => route.segments.filter((segment) => 'literal' in segment).length;
    const best = Math.max(0, ...fit.map(literals));
    return fit.filter((route) => literals(route) === best);
}

/** The path's parameters, each decoded and within its grammar, or the issues that refuse them. */
function paramsOf(route: CompiledRoute, path: string): { params: Record<string, string>; issues: ParameterIssue[] } {
    const parts = path.split('/').slice(1);
    const params: Record<string, string> = {};
    const issues: ParameterIssue[] = [];
    route.segments.forEach((segment, i) => {
        if ('literal' in segment) return;
        let value: string;
        try {
            value = decodeURIComponent(parts[i]);
        } catch {
            issues.push({ in: 'path', name: segment.param, code: 'malformed_parameter' });
            return;
        }
        if (!segment.grammar.test(value)) issues.push({ in: 'path', name: segment.param, code: 'malformed_parameter' });
        else params[segment.param] = value;
    });
    return { params, issues };
}

/** The query's parameters, each the operation's, once and within its grammar, and `fields` among the operation's own. */
function queryParams(route: CompiledRoute, raw: string): { query: Record<string, string>; fields: string[] | null; issues: ParameterIssue[] } {
    const query: Record<string, string> = {};
    const issues: ParameterIssue[] = [];
    if (Buffer.byteLength(raw, 'utf8') > MAX_QUERY_BYTES) return { query, fields: null, issues: [{ in: 'query', name: '', code: 'query_too_long' }] };
    let position = -1;
    for (const [name, value] of new URLSearchParams(raw)) {
        position += 1;
        const declared = route.query.get(name);
        // An OAuth endpoint ignores what it does not recognize (RFC 6749, 3.1).
        if (declared === undefined && route.oauth) continue;
        // A name the operation does not declare is named by its pair's place alone, never as written: it is the request's text.
        if (declared === undefined) issues.push({ in: 'query', name: '', code: 'unknown_parameter', position, message: unknownParameter(position) });
        else if (Object.hasOwn(query, name)) issues.push({ in: 'query', name, code: 'repeated_parameter' });
        else if (!declared.grammar.test(value)) issues.push({ in: 'query', name, code: 'malformed_parameter' });
        else query[name] = value;
    }
    let fields: string[] | null = null;
    if (Object.hasOwn(query, 'fields')) {
        fields = [...new Set(query.fields.split(','))];
        if (fields.some((field) => route.fields === null || !route.fields.has(field))) issues.push({ in: 'query', name: 'fields', code: 'unknown_field' });
    }
    return { query, fields, issues };
}

/**
 * Whether any string in a parsed JSON value, a key or a value, holds text no row can hold. Walked with a stack of its own, never by
 * recursion: JSON.parse takes a value nested millions deep, and a recursive walk overflows the call stack on a few kilobytes of brackets.
 */
export function holdsUnstorableText(value: unknown): boolean {
    const pending: unknown[] = [value];
    while (pending.length > 0) {
        const next = pending.pop();
        if (typeof next === 'string') {
            if (holdsUnstorableCharacter(next)) return true;
        } else if (Array.isArray(next)) {
            for (const inner of next) pending.push(inner);
        } else if (next !== null && typeof next === 'object') {
            for (const [key, inner] of Object.entries(next)) {
                if (holdsUnstorableCharacter(key)) return true;
                pending.push(inner);
            }
        }
    }
    return false;
}

/** Whether a header value holds text no row can hold: Node's parser refuses a NUL before this, and the check stays. */
function headersHoldUnstorableText(headers: IncomingHttpHeaders): boolean {
    return Object.entries(headers).some(([name, value]) => holdsUnstorableCharacter(name)
        || (Array.isArray(value) ? value.some(holdsUnstorableCharacter) : typeof value === 'string' && holdsUnstorableCharacter(value)));
}

/** A body's media type is JSON, in UTF-8: `application/json`, its charset UTF-8 or none named. */
function isJsonInUtf8(contentType: string | undefined): boolean {
    if (contentType === undefined) return false;
    const [type, ...parameters] = contentType.split(';').map((part) => part.trim().toLowerCase());
    if (type !== 'application/json') return false;
    return parameters.every((parameter) => !parameter.startsWith('charset=') || parameter === 'charset=utf-8' || parameter === 'charset="utf-8"');
}

type Read = { readonly ok: true; readonly body: unknown; readonly bytes?: Uint8Array } | { readonly ok: false; readonly answer: RouteAnswer };

/** A body's media type is a compact JOSE serialization: `application/jose`, no parameter. */
function isJose(contentType: string | undefined): boolean {
    return contentType !== undefined && contentType.trim().toLowerCase() === 'application/jose';
}

/** A body's media type is a form in UTF-8: `application/x-www-form-urlencoded`, its charset UTF-8 or none named. */
function isFormInUtf8(contentType: string | undefined): boolean {
    if (contentType === undefined) return false;
    const [type, ...parameters] = contentType.split(';').map((part) => part.trim().toLowerCase());
    return type === FORM && parameters.every((parameter) => !parameter.startsWith('charset=') || parameter === 'charset=utf-8' || parameter === 'charset="utf-8"');
}

/**
 * A whole body read as a form (HTML's URL-encoded form, as OAuth's requests send one): its fields, each once -- a field sent twice is
 * refused, as OAuth refuses a parameter included more than once --, each name and value decoded, every one a row can hold; none sent,
 * no field. A null-prototype record, so that no field's name reaches an object's own members.
 */
function formParsed(req: IncomingMessage, bytes: Buffer): Read {
    if (bytes.length === 0) return { ok: true, body: Object.freeze(Object.create(null) as Record<string, string>) };
    if (!isFormInUtf8(req.headers['content-type'])) return { ok: false, answer: problem('unsupported_media_type') };
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return { ok: false, answer: problem('malformed_body') };
    }
    const fields = Object.create(null) as Record<string, string>;
    for (const pair of text.split('&')) {
        if (pair === '') continue;
        const at = pair.indexOf('=');
        let name: string;
        let value: string;
        try {
            name = decodeURIComponent((at === -1 ? pair : pair.slice(0, at)).replaceAll('+', ' '));
            value = at === -1 ? '' : decodeURIComponent(pair.slice(at + 1).replaceAll('+', ' '));
        } catch {
            return { ok: false, answer: problem('malformed_body') };
        }
        if (holdsUnstorableCharacter(name) || holdsUnstorableCharacter(value)) return { ok: false, answer: problem('unstorable_text') };
        if (Object.hasOwn(fields, name)) return { ok: false, answer: invalidRequest([{ path: '', code: 'repeated_parameter' }]) };
        fields[name] = value;
    }
    return { ok: true, body: Object.freeze(fields), bytes };
}

/** A body past its route's bound: answered at once, and the connection closed once the answer is out. */
const TOO_LARGE = problem('body_too_large', {}, { connection: 'close' });

/** An HTTP/1.1 request with no Host: 400, as RFC 9112 (3.2) has every server answer it, and the connection closed, as Node's own 400 closes it. */
const NO_HOST: RouteAnswer = Object.freeze({ ...invalidRequest([{ in: 'header', name: 'host', code: 'no_host' }]), headers: { connection: 'close' } });

/** Whether `req` is an HTTP/1.1 request with no Host, which the listener refuses before anything else. */
function hostless(req: IncomingMessage): boolean {
    return req.httpVersionMajor === 1 && req.httpVersionMinor === 1 && req.headers.host === undefined;
}

/**
 * The request's body, read up to the route's bound and parsed, or the boundary's answer. Read by its events: a loop over the stream that stops
 * early destroys the socket, and the answer with it. Nothing a listener does may throw out of it: a throw in a stream's listener is no
 * request's, and ends the process; so each rejects the read, and the request is answered 500.
 */
function readBody(req: IncomingMessage, res: ServerResponse, route: Handler): Promise<Read> {
    if (route.bodyLimitBytes === 0) {
        // A route that reads no body: what is sent of one is let go as it comes, and the connection closes once the answer is out, as for an
        // answer given before the body, so that no body is read whole on a connection kept open.
        if (discarded(req, res, 0)) res.setHeader('connection', 'close');
        return Promise.resolve({ ok: true, body: undefined });
    }
    const declared = req.headers['content-length'];
    if (declared !== undefined && Number(declared) > route.bodyLimitBytes) {
        lingerBounded(req);
        return Promise.resolve({ ok: false, answer: TOO_LARGE });
    }
    return new Promise<Read>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let over = false;
        req.on('data', (chunk: Buffer) => {
            try {
                if (over) {
                    if (lingerOver(req.socket)) req.socket.destroy();
                    return;
                }
                size += chunk.length;
                if (size > route.bodyLimitBytes) {
                    over = true;
                    chunks.length = 0;
                    resolve({ ok: false, answer: TOO_LARGE });
                    return;
                }
                chunks.push(chunk);
            } catch (error) {
                reject(error);
            }
        });
        req.on('error', () => resolve({ ok: false, answer: problem('malformed_body') }));
        req.on('end', () => {
            try {
                if (over) return;
                const bytes = Buffer.concat(chunks);
                if (route.media === undefined) resolve(parsed(req, bytes, route.bodyStructure));
                else if (route.media === FORM) resolve(formParsed(req, bytes));
                else if (bytes.length === 0) resolve({ ok: true, body: undefined });
                else resolve(isJose(req.headers['content-type']) ? { ok: true, body: undefined, bytes } : { ok: false, answer: problem('unsupported_media_type') });
            } catch (error) {
                reject(error);
            }
        });
    });
}

/**
 * A whole body, as the route reads it: JSON in UTF-8, within its structure's budget, counted on its bytes before they
 * are decoded or parsed, every string a row can hold.
 */
function parsed(req: IncomingMessage, bytes: Buffer, budget: StructureBudget | undefined): Read {
    if (bytes.length === 0) return { ok: true, body: undefined };
    if (!isJsonInUtf8(req.headers['content-type'])) return { ok: false, answer: problem('unsupported_media_type') };
    const over = budget === undefined ? null : structureOver(bytes, budget);
    if (over !== null) return { ok: false, answer: { ...problem('body_too_complex'), outcome: { refusal: 'body_too_complex', bound: over } } };
    let text: string;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return { ok: false, answer: problem('malformed_body') };
    }
    let body: unknown;
    try {
        body = JSON.parse(text);
    } catch {
        return { ok: false, answer: problem('malformed_body') };
    }
    if (holdsUnstorableText(body)) return { ok: false, answer: problem('unstorable_text') };
    return { ok: true, body, bytes };
}

/** The common name of the client certificate the listener's TLS verified on this connection, or null: none asked, none given, none verified. */
function peerService(socket: Socket): string | null {
    const tls = socket as Partial<TLSSocket>;
    if (tls.encrypted !== true || tls.authorized !== true) return null;
    const name = tls.getPeerCertificate?.().subject?.CN;
    return typeof name === 'string' && name !== '' ? name : null;
}

/** ONE CONNECTION, ITS REQUESTS IN TURN: what the boundary knows of one connection across its requests. */
type Connection = {
    /** The last request read on it, until its answer is out and its body read or let go; null once they are. */
    last: Promise<void> | null;
    /** The lingering close's timer, its listener's. */
    readonly lingerTimer: DeadlineTimer;
    /** The bytes read on the connection when its lingering close began; null until it begins. */
    lingeringFrom: number | null;
};

const CONNECTIONS = new WeakMap<Socket, Connection>();

/**
 * The boundary's state of the connection `socket` is, made at its first request. Node's own close of the connection after an
 * answer that says close -- its `destroySoon`, which ends the socket and destroys it once the answer is written, whatever the
 * client still sends -- is the lingering close here, as the boundary's own is.
 */
function connectionOf(socket: Socket, lingerTimer: DeadlineTimer): Connection {
    let connection = CONNECTIONS.get(socket);
    if (connection === undefined) {
        connection = { last: null, lingerTimer, lingeringFrom: null };
        CONNECTIONS.set(socket, connection);
        socket.destroySoon = () => lingeringClose(socket);
    }
    return connection;
}

/**
 * The lingering close of RFC 9112 (9.6), once a connection's last answer is out: the connection half-closed after it, and what the client still
 * sends read and discarded -- by the requests' readers, each of which holds it to LINGER_MAX_BYTES (lingerOver) -- until the client ends its side
 * or LINGER_MS pass, then destroyed. Destroyed with bytes unread, it would be reset under a client still sending its body, the answer lost.
 */
function lingeringClose(socket: Socket): void {
    const connection = CONNECTIONS.get(socket);
    if (socket.destroyed || connection === undefined || connection.lingeringFrom !== null) {
        if (connection === undefined) socket.destroy();
        return;
    }
    connection.lingeringFrom = socket.bytesRead;
    const gone = () => socket.destroy();
    const disarm = connection.lingerTimer(LINGER_MS, gone);
    socket.once('close', disarm);
    socket.once('end', gone);
    socket.end();
}

/** Whether a connection closing the lingering way has read past LINGER_MAX_BYTES since its close began. */
function lingerOver(socket: Socket): boolean {
    const from = CONNECTIONS.get(socket)?.lingeringFrom ?? null;
    return from !== null && socket.bytesRead - from > LINGER_MAX_BYTES;
}

/** A body let go as it comes, held to the lingering close's bound once that close has begun. */
function lingerBounded(req: IncomingMessage): void {
    req.on('data', () => {
        if (lingerOver(req.socket)) req.socket.destroy();
    });
    req.resume();
}

/**
 * Resolves once the answer written to `res` is out -- its `finish`, which Node emits after its own listener of it, where
 * Node ends the connection when it has decided to close it -- or once the connection has gone.
 */
function answerOut(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const socket = req.socket;
    return new Promise((resolve) => {
        if (socket.destroyed) {
            resolve();
            return;
        }
        const out = () => {
            res.off('finish', out);
            socket.off('close', out);
            resolve();
        };
        res.once('finish', out);
        socket.once('close', out);
    });
}

/** Resolves once `req`'s body has been read whole or let go, or its connection has gone: what follows it on the wire is past it. */
function bodySettled(req: IncomingMessage): Promise<void> {
    return new Promise((resolve) => {
        if (req.readableEnded || req.destroyed) {
            resolve();
            return;
        }
        req.once('end', () => resolve());
        req.once('close', () => resolve());
    });
}

/** The requests Node hands `checkExpectation`: an Expect it does not read as 100-continue, which the listener answers 417. */
const UNMET_EXPECTATIONS = new WeakSet<IncomingMessage>();

/**
 * A body past `limit` is not read: a length declared past it closes the connection once the answer is out, and so do
 * bytes past it as they come -- the lingering way, what still comes read and discarded within its bounds (lingeringClose).
 * True when the declared length closes it, for the answer to say so.
 */
function discarded(req: IncomingMessage, res: ServerResponse, limit: number): boolean {
    let closing = false;
    const close = () => {
        if (closing) return;
        closing = true;
        if (res.writableFinished) lingeringClose(req.socket); else res.once('finish', () => lingeringClose(req.socket));
    };
    const declared = req.headers['content-length'];
    const past = declared !== undefined && Number(declared) > limit;
    let size = 0;
    req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) close();
        if (lingerOver(req.socket)) req.socket.destroy();
    });
    req.resume();
    if (past) close();
    return past;
}

/**
 * The answer to a request answered before its body was read, its body let go: discarded as it comes, so that Node's parser, which frames it,
 * reads the next request where it ends; one past `limit` -- the route's bound, 0 where no route reads one -- closes the connection once the answer
 * is out. Every answer made before a body is read goes through here, a route's or the boundary's own: none reads one past its route's bound.
 */
function discardedFor(req: IncomingMessage, res: ServerResponse, limit: number, answer: RouteAnswer): RouteAnswer {
    return discarded(req, res, limit) ? { ...answer, headers: { ...answer.headers, connection: 'close' } } : answer;
}

/** Resolves 'ended' when `signal` aborts, at once when it has. */
function endOf(signal: AbortSignal): Promise<'ended'> {
    return new Promise((resolve) => {
        if (signal.aborted) resolve('ended');
        else signal.addEventListener('abort', () => resolve('ended'), { once: true });
    });
}

/**
 * Whether a refusal's body, as it will be written, is a problem of the table, as every refusal of this service is: a code
 * the table holds, answered at its status, with the table's members for it, and no member the Problem schema does not
 * name -- never an `error`.
 */
function isTableProblem(status: number, body: unknown, members: ReadonlySet<string>): boolean {
    if (!isObject(body) || typeof body.code !== 'string' || !Object.prototype.hasOwnProperty.call(PROBLEMS, body.code)) return false;
    const known = problemOf(body.code as ProblemCode);
    return status === known.status && body.status === known.status && body.type === known.type && body.title === known.title
        && body.action === known.action && body.retryable === known.retryable && body.nextStep === known.nextStep
        && Object.keys(body).every((member) => members.has(member));
}

/**
 * A refusal as it is written: its body serialized once, held as those bytes to the table and to the declared Problem schema, its members' types
 * with their names, and written as those bytes, for a body's own toJSON, or bytes beside it, would write another than was checked; or, when it
 * is no problem of the table, the boundary's 500, its outcome saying so.
 */
function asWritten(refusal: RouteAnswer, members: ReadonlySet<string>): { readonly answer: RouteAnswer; readonly code: ProblemCode } {
    let text: string | undefined;
    try {
        text = refusal.bytes === undefined && refusal.body !== undefined ? JSON.stringify(refusal.body) : undefined;
    } catch {
        text = undefined;
    }
    const written = text === undefined ? undefined : JSON.parse(text) as unknown;
    if (text === undefined || !Problem.safeParse(written).success || !isTableProblem(refusal.status, written, members)) {
        return { answer: { ...problem('internal'), outcome: { failure: 'not_a_problem', status: refusal.status } }, code: 'internal' };
    }
    const answer = { status: refusal.status, ...(refusal.headers === undefined ? {} : { headers: refusal.headers }), bytes: Buffer.from(text, 'utf8'),
        ...(refusal.outcome === undefined ? {} : { outcome: refusal.outcome }) };
    return { answer, code: (written as { code: ProblemCode }).code };
}

/**
 * A refusal on an operation that declares its refusals of this status in a form of its own, OAuth's, as it is written: the boundary's
 * own refusal, a problem of the table, in that form, OAuth's invalid_request with the problem's title; a route's, its body serialized
 * once and held to the declared schema as those bytes; or, when it is neither, the boundary's 500, its outcome saying so.
 */
function inForm(refusal: RouteAnswer, schema: Json, resolve: Resolver, members: ReadonlySet<string>): { readonly answer: RouteAnswer; readonly code: ProblemCode | null; readonly inForm: boolean } {
    let text: string | undefined;
    try {
        text = refusal.bytes === undefined && refusal.body !== undefined ? JSON.stringify(refusal.body) : undefined;
    } catch {
        text = undefined;
    }
    const written = text === undefined ? undefined : JSON.parse(text) as Json;
    const kept = { ...(refusal.headers === undefined ? {} : { headers: refusal.headers }), ...(refusal.outcome === undefined ? {} : { outcome: refusal.outcome }) };
    if (written !== undefined && Problem.safeParse(written).success && isTableProblem(refusal.status, written, members)) {
        const own = oauthRefusalOf((written as { title: string }).title);
        return { answer: { status: refusal.status, ...kept, bytes: Buffer.from(JSON.stringify(own), 'utf8') }, code: (written as { code: ProblemCode }).code, inForm: true };
    }
    if (text === undefined || written === undefined || validate(written, schema, resolve).length > 0) {
        return { answer: { ...problem('internal'), outcome: { failure: 'not_a_problem', status: refusal.status } }, code: 'internal', inForm: false };
    }
    return { answer: { status: refusal.status, ...kept, bytes: Buffer.from(text, 'utf8') }, code: null, inForm: true };
}

/** What a page the boundary writes may load and who may frame it: nothing, and no one (the consent page's; frame-ancestors, CSP Level 2). */
export const PAGE_POLICY = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/** The members of a problem, as the surface's Problem schema names them. */
function problemMembers(surface: DeclarationDocument): ReadonlySet<string> {
    const schemas = isObject(surface.components) && isObject(surface.components.schemas) ? surface.components.schemas : {};
    const schema = schemas.Problem;
    if (!isObject(schema) || !isObject(schema.properties)) throw new TypeError('the surface declares no Problem');
    return new Set(Object.keys(schema.properties));
}

/** What an answer's bytes are written as: JSON, a problem, or a page. */
type Written = 'json' | 'problem' | 'page';

/**
 * Writes an answer -- JSON, a problem for a refusal, a page, or its bytes --, its request's id, no-store and nosniff, a page with PAGE_POLICY
 * and X-Frame-Options DENY; nothing once the client has gone, or once an answer was. True when it wrote this one.
 */
function write(res: ServerResponse, reply: RouteAnswer, as: Written, requestId: string): boolean {
    if (res.headersSent || res.destroyed) return false;
    const body = reply.status === 204 ? null
        : reply.bytes !== undefined ? (Buffer.isBuffer(reply.bytes) ? reply.bytes : Buffer.from(reply.bytes))
            : reply.body === undefined ? null : Buffer.from(JSON.stringify(reply.body), 'utf8');
    res.statusCode = reply.status;
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    for (const [name, value] of Object.entries(reply.headers ?? {})) res.setHeader(name, value);
    res.setHeader(REQUEST_ID_HEADER, requestId);
    if (body === null) {
        res.end();
        return true;
    }
    if (as === 'page') {
        res.setHeader('content-security-policy', PAGE_POLICY);
        res.setHeader('x-frame-options', 'DENY');
        res.setHeader('referrer-policy', 'no-referrer');
    }
    res.setHeader('content-type', as === 'problem' ? 'application/problem+json' : as === 'page' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('content-length', String(body.length));
    res.end(body);
    return true;
}

/** The listener Node's server calls, and what answers a request that Node's parser refused before any listener had it (answerUnread). */
export type RequestListener = ((req: IncomingMessage, res: ServerResponse) => void) & { readonly unread: (error: Error, connection: UnreadConnection) => void };

/** The listener Node's server calls: the plane's routes, each request's deadline, the boundary's own answers. */
export function createRequestListener(options: BoundaryOptions): RequestListener {
    const deadlineMs = options.deadlineMs ?? REQUEST_DEADLINE_MS;
    const graceMs = options.graceMs ?? DEADLINE_GRACE_MS;
    const timer = options.timer ?? SYSTEM_TIMER;
    const lingerTimer = options.lingerTimer ?? LINGER_TIMER;
    for (const ms of [deadlineMs, graceMs]) {
        if (!Number.isSafeInteger(ms) || ms < 1) throw new TypeError(`a deadline and its grace are whole numbers of milliseconds, at least one: ${ms}`);
    }
    const surface = options.surface ?? servedDeclaration();
    const routes = compiledRoutes(surface, options.plane, options.handlers);
    const members = problemMembers(surface);
    const resolve = resolverOf(surface as unknown as Json);
    const { log, plane } = options;
    const deadlineClock = options.clock ?? (() => performance.now());
    const clock = log?.clock ?? deadlineClock;

    const told = (req: IncomingMessage, path: string | null, reply: RouteAnswer) => {
        try {
            options.onAnswered?.({ method: req.method ?? '', path, status: reply.status, ...(reply.outcome ? { outcome: reply.outcome } : {}) });
        } catch {
            // its own
        }
    };

    // Each request's trace by its answer, for as long as Node holds it: what an answer of Node's own to it is named by.
    const traces = new WeakMap<ServerResponse, string>();
    // A request Node's own server refused: its id and its line, as any answer's, though no route and no method were read.
    const unread: RequestListener['unread'] = (error, connection) => answerUnread(error, connection, (res) => traces.get(res), (traceId, status) => {
        log?.logger.request(traceId, answerSeverity(status), 'http_answered', { plane, operation: 'no_route', status, written: true });
    });

    return Object.assign((req: IncomingMessage, res: ServerResponse) => {
        // The request's own, at its arrival: its trace id, which its answer names it by, and the instant its line's duration runs from.
        const traceId = mintTraceId();
        traces.set(res, traceId);
        const arrived = log === undefined ? 0 : clock();
        let operation = 'no_route';
        // The key it calls with, once its route told it: beside the client its User-Agent names, who called (log/events.ts, CALLER).
        let key: string | null = null;
        const unanswered = (why: 'connection_closed' | 'client_gone') => {
            if (log === undefined) return;
            try {
                log.logger.request(traceId, 'NOTICE', 'http_unanswered', { plane, operation, method: req.method ?? '', why, durationMs: clock() - arrived });
            } catch {
                // a clock that threw: no line
            }
        };
        const logged = (reply: RouteAnswer, code: ProblemCode | null, wrote: boolean) => {
            if (log === undefined) return;
            try {
                // No client where no key calls and the outcome names something by its id, which leads to the person who called.
                const personal = key === null && OUTCOME_IDS.some((name) => reply.outcome?.[name] !== undefined);
                const named = personal ? null : clientNamed(req.headersDistinct[USER_AGENT]);
                log.logger.request(traceId, answerSeverity(reply.status), 'http_answered', {
                    plane, operation, method: req.method ?? '', status: reply.status, durationMs: clock() - arrived, written: wrote,
                    ...(named === null && key === null ? {} : { caller: { ...named, ...(key === null ? {} : { key }) } }),
                    ...(code === null ? {} : { problem: code }),
                    ...(reply.outcome === undefined ? {} : { outcome: answerOutcome(reply.outcome) }),
                    ...(log.pool === undefined ? {} : { pool: poolFields(log.pool()) }),
                });
            } catch {
                // a clock, an outcome or a pool that threw: no line, and never a second answer
            }
        };
        const connection = connectionOf(req.socket, lingerTimer);
        // The request read before this one on its connection, while its answer is not yet out or its body is still coming.
        const before = connection.last;
        let done: () => void = () => {};
        const turn: Promise<void> = Promise.all([new Promise<void>((resolve) => { done = resolve; }), bodySettled(req)]).then(() => {
            if (connection.last === turn) connection.last = null;
        });
        connection.last = turn;
        let path: string | null = null;
        // The route the request reached, once it has: whose declaration says what its refusals and its pages are.
        let routed: CompiledRoute | null = null;
        // This request's answer out, once one is written: the request behind waits for it, and reads what Node made of the connection.
        let out: Promise<void> = Promise.resolve();
        const reply = (answered: RouteAnswer) => {
            // A refusal is a problem of the table, or in the form its operation declares at its status, or the boundary's defect: a
            // route that answered another is answered 500. A page is written where its operation declares one, and nowhere else.
            const form = answered.status >= 400 ? routed?.refusalForms.get(answered.status) : undefined;
            const refusal = answered.status < 400 ? null : form === undefined ? { ...asWritten(answered, members), inForm: false } : inForm(answered, form, resolve, members);
            let written = refusal === null ? answered : refusal.answer;
            let as: Written = refusal === null ? 'json' : refusal.inForm ? 'json' : 'problem';
            if (written.media === 'text/html') {
                as = routed?.pages.has(written.status) === true ? 'page' : 'problem';
                if (as === 'problem') written = { ...problem('internal'), outcome: { failure: 'undeclared_answer', status: written.status } };
            }
            const wrote = write(res, written, as, requestIdOf(traceId));
            if (wrote) out = answerOut(req, res);
            told(req, path, written);
            logged(written, refusal === null ? null : refusal.code, wrote);
        };
        void (async () => {
            if (before !== null) await before;
            // Read behind an answer that closed the connection -- the boundary's close or Node's, each made by the time
            // that answer is out --, or its client gone while it waited: no route, and no answer, since none could be
            // written; its body goes with the connection.
            if (!req.socket.writable) {
                lingerBounded(req);
                unanswered('connection_closed');
                return;
            }
            path = pathOf(req.url);
            if (hostless(req)) return reply(discardedFor(req, res, 0, NO_HOST));
            if (UNMET_EXPECTATIONS.has(req)) return reply(discardedFor(req, res, 0, problem('expectation_failed')));
            const candidates = path === null ? [] : matching(routes, path);
            if (candidates.length === 0) return reply(discardedFor(req, res, 0, problem('not_found')));
            const methods = [...new Set(candidates.map((route) => route.method))];
            // HEAD is a GET's, its body left out by Node (RFC 9110, 9.3.2): every route GET serves answers it.
            const allow = [...methods.flatMap((method) => (method === 'GET' ? ['GET', 'HEAD'] : [method])), 'OPTIONS'].join(', ');
            if (req.method === 'OPTIONS') return reply(discardedFor(req, res, 0, { status: 204, headers: { allow } }));
            const route = candidates.find((candidate) => candidate.method === (req.method === 'HEAD' ? 'GET' : req.method));
            if (route === undefined) return reply(discardedFor(req, res, 0, problem('method_not_allowed', {}, { allow })));
            operation = route.operationId;
            routed = route;
            const { handler } = route;
            if (headersHoldUnstorableText(req.headers)) return reply(discardedFor(req, res, handler.bodyLimitBytes, problem('unstorable_text')));
            const target = paramsOf(route, path as string);
            const asked = queryParams(route, queryOf(req.url));
            const issues = [...target.issues, ...asked.issues];
            if (issues.length > 0) return reply(discardedFor(req, res, handler.bodyLimitBytes, invalidRequest(issues)));
            const unread = handler.refuseUnread?.(req.headers, peerService(req.socket)) ?? null;
            if (unread !== null) return reply(discardedFor(req, res, handler.bodyLimitBytes, unread));
            // The request's deadline runs from here, its turn, its headers read: it bounds the receipt of its body and its route's work.
            const request = new AbortController();
            const turnAt = deadlineClock();
            let deadline = deadlineMs;
            const timeLeft = () => deadline - (deadlineClock() - turnAt);
            let deadlinePassed = false;
            const abandoned = () => { if (!res.writableEnded) request.abort(new RequestAbandoned()); };
            res.once('close', abandoned);
            let graceOver: () => void = () => {};
            const grace = new Promise<'grace'>((resolve) => { graceOver = () => resolve('grace'); });
            let disarmGrace = () => {};
            const passed = () => {
                deadlinePassed = true;
                request.abort(new DeadlineExceeded(deadline));
                disarmGrace = timer(graceMs, graceOver);
            };
            let disarm = timer(deadlineMs, passed);
            // Once, to the route's own deadline from the turn: the timer armed again for what is left of it, never nearer than the boundary's.
            let extended = false;
            const extendDeadline = () => {
                if (extended || deadlinePassed || handler.extendedDeadlineMs === undefined) return false;
                extended = true;
                if (handler.extendedDeadlineMs <= deadline) return true;
                disarm();
                deadline = handler.extendedDeadlineMs;
                disarm = timer(Math.max(1, Math.ceil(timeLeft())), passed);
                return true;
            };
            try {
                const read = await Promise.race([readBody(req, res, handler), endOf(request.signal)]);
                if (read === 'ended') {
                    // Nothing of the route has run. Its client gone, there is no one to answer; past the deadline, the
                    // answer is 408 and the connection is closed once it is out, whatever of the body is still coming.
                    if (!deadlinePassed) return unanswered('client_gone');
                    res.once('finish', () => req.socket.destroy());
                    return reply({ ...RECEIPT_TIMEOUT_ANSWER, outcome: { deadline: 'body_not_received' } });
                }
                if (!read.ok) return reply(read.answer);
                const handled = handler.handle({
                    method: req.method ?? '', target: req.url ?? '', headers: req.headers, params: target.params, query: asked.query, fields: asked.fields, body: read.body,
                    ...(read.bytes === undefined ? {} : { bytes: read.bytes }), peer: peerService(req.socket), address: req.socket.remoteAddress ?? null, signal: request.signal, timeLeft,
                    timeGiven: () => deadline, extendDeadline,
                    ...(log === undefined ? {} : { calledWith: (keyId: string) => { key = keyId; }, lines: requestLines(log.logger, traceId), traceId }),
                });
                handled.catch(() => {});
                const settled = await Promise.race([handled.then((answer) => ({ answer }), (error: unknown) => ({ error })), grace]);
                // Once the deadline has passed, the answer is the deadline's, whatever the route made of its ended work; its line keeps how
                // the statement its end left came to end (`settled`), where the route said.
                const ended = settled !== 'grace' && 'answer' in settled ? settled.answer.outcome?.settled : undefined;
                if (deadlinePassed || settled === 'grace') {
                    return reply({ ...DEADLINE_ANSWER, outcome: { deadline: settled === 'grace' ? 'route_did_not_end' : 'passed', ...(ended === undefined ? {} : { settled: ended }) } });
                }
                if ('error' in settled) return reply({ ...problem('internal'), outcome: { thrown: (settled.error as Error | null)?.name ?? typeof settled.error } });
                return reply(settled.answer);
            } finally {
                disarm();
                disarmGrace();
                res.off('close', abandoned);
            }
        })().catch(() => reply(problem('internal'))).then(() => out).finally(done);
    }, { unread });
}

/** The names a process's zone has when it is UTC, as Intl reports them. */
const UTC_ZONES = new Set(['UTC', 'Etc/UTC', 'Etc/UCT', 'UCT', 'Etc/Universal', 'Universal', 'Etc/Zulu', 'Zulu', 'Etc/GMT', 'GMT', 'Etc/GMT0', 'GMT0', 'Etc/Greenwich', 'Greenwich']);

/** The server is refused a start in another zone than UTC. */
export class ProcessZoneRefused extends Error {
    readonly zone: string;
    constructor(zone: string) {
        super(`the process runs in ${zone}: this server runs in UTC alone, set TZ=UTC (services/core/src/http/server.ts says why)`);
        this.name = 'ProcessZoneRefused';
        this.zone = zone;
    }
}

/** The process's zone, as Intl reports it. */
export function processZone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Whether the process runs in UTC, as every process of the core must. */
export const inUtc = (): boolean => UTC_ZONES.has(processZone());

/**
 * Node's own bounds on a connection and on a request's receipt, set here rather than left to Node's defaults (Node 24): 60 s for a request's
 * headers, 300 s for a whole request, checked every 30 s, and none on a socket that goes silent or on the connections held at once.
 * Provisional, as the deadline is.
 */
export type ServerBounds = {
    /** The longest a request's headers take to arrive, from its connection's opening or the answer before; Node answers 408. */
    readonly headersTimeoutMs: number;
    /**
     * The longest a whole request takes to arrive, headers and body: Node's 408, behind the request's deadline, which answers first, and past
     * the longest a route may give one (LONGEST_DEADLINE_MS), so that Node never cuts a connection whose earlier request's answer still works.
     */
    readonly requestTimeoutMs: number;
    /** How often Node checks the two above: how late its 408 can come. */
    readonly checkIntervalMs: number;
    /** How long a connection stays open after an answer for its client's next request; the deploy raises it above its load balancer's. */
    readonly keepAliveTimeoutMs: number;
    /**
     * The longest a socket goes without a byte either way -- an answer its client does not read, say -- before the server
     * destroys it: past the longest deadline a request may be given and its grace, which leave a socket silent while its route works.
     */
    readonly socketIdleTimeoutMs: number;
    /** The most bytes of a request's headers; Node answers 431 past them. */
    readonly maxHeaderBytes: number;
    /** The most connections the server holds at once; Node closes a new one past them, at once. */
    readonly maxConnections: number;
};

export const SERVER_BOUNDS: ServerBounds = Object.freeze({
    headersTimeoutMs: 10_000,
    requestTimeoutMs: 10_000 + LONGEST_DEADLINE_MS,
    checkIntervalMs: 1_000,
    keepAliveTimeoutMs: 5_000,
    socketIdleTimeoutMs: 10_000 + LONGEST_DEADLINE_MS,
    maxHeaderBytes: 16 * 1024,
    maxConnections: 1024,
});

export type StartOptions = {
    readonly port: number;
    /** 127.0.0.1 unless given. */
    readonly host?: string;
    /** SERVER_BOUNDS unless a field is given. */
    readonly bounds?: Partial<ServerBounds>;
    /**
     * TLS, for a listener of the internal plane: its certificate and key, in PEM, and the authority its peers' certificates
     * are verified against. A connection with no certificate that authority signed is refused by the handshake (mTLS).
     */
    readonly tls?: { readonly key: string | Buffer; readonly cert: string | Buffer; readonly ca: string | Buffer };
};

export type StartedServer = {
    /** `http://host:port`, `https://` with TLS, the port the server took when 0 was asked. */
    readonly url: string;
    /** The bounds the server runs under, as Node holds them. */
    readonly bounds: ServerBounds;
    /** Stops listening at once, its connections left to their answers: Node's own close cuts one whose answer is ended and not yet out. */
    stop(): void;
    /** Stops taking requests and resolves once the ones in flight have been answered. */
    close(): Promise<void>;
};

/** Starts the server on `listener`, in a process whose zone is UTC, or refuses with ProcessZoneRefused. */
export async function startHttpServer(listener: RequestListener | ((req: IncomingMessage, res: ServerResponse) => void), options: StartOptions): Promise<StartedServer> {
    if (!inUtc()) throw new ProcessZoneRefused(processZone());
    const bounds = { ...SERVER_BOUNDS, ...options.bounds };
    const nodeOptions = {
        insecureHTTPParser: false,
        // A request with no Host is the listener's to refuse: Node's own 400 closes the connection without telling it.
        requireHostHeader: false,
        headersTimeout: bounds.headersTimeoutMs,
        requestTimeout: bounds.requestTimeoutMs,
        connectionsCheckingInterval: bounds.checkIntervalMs,
        keepAliveTimeout: bounds.keepAliveTimeoutMs,
        maxHeaderSize: bounds.maxHeaderBytes,
    };
    const server = options.tls === undefined ? http.createServer(nodeOptions, listener)
        : https.createServer({ ...nodeOptions, key: options.tls.key, cert: options.tls.cert, ca: options.tls.ca, requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.3' }, listener);
    // An Expect Node does not read as 100-continue, which it would answer 417 itself, bare: the listener answers it, from the table.
    server.on('checkExpectation', (req: IncomingMessage, res: ServerResponse) => {
        UNMET_EXPECTATIONS.add(req);
        listener(req, res);
    });
    // 100-continue: asked for its body, as Node asks it, before the listener sees it -- unless it has no Host, which the listener refuses
    // first, its body not asked for.
    server.on('checkContinue', (req: IncomingMessage, res: ServerResponse) => {
        if (!hostless(req)) res.writeContinue();
        listener(req, res);
    });
    // What Node's parser refuses, which no listener of a request is told of: answered as Node answers it, with its id and its line.
    if ('unread' in listener) server.on('clientError', listener.unread);
    server.setTimeout(bounds.socketIdleTimeoutMs);
    server.maxConnections = bounds.maxConnections;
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
    return {
        url: `${options.tls === undefined ? 'http' : 'https'}://${isIPv6(host) ? `[${host}]` : host}:${port}`,
        bounds: Object.freeze({
            headersTimeoutMs: server.headersTimeout,
            requestTimeoutMs: server.requestTimeout,
            checkIntervalMs: bounds.checkIntervalMs,
            keepAliveTimeoutMs: server.keepAliveTimeout,
            socketIdleTimeoutMs: server.timeout,
            maxHeaderBytes: bounds.maxHeaderBytes,
            maxConnections: server.maxConnections ?? Number.POSITIVE_INFINITY,
        }),
        stop() {
            NetServer.prototype.close.call(server);
        },
        close: () => new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeIdleConnections();
        }),
    };
}
