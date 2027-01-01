// The HTTP boundary on its own, with a surface and routes of this suite's and no database: the routes the declaration's alone, a handler
// without its operation or an operation without its handler refused at construction; the route matched by its method and its path's
// template, OPTIONS and HEAD, the path's parameters and the query held to their declared schemas whole, one the boundary cannot hold
// refused at construction; the body read, bounded and parsed, text no row can hold refused, the boundary's own answers, each a problem of
// the table -- an Expect other than 100-continue's 417 among them --, and a route's refusal that is not one answered 500; a connection's
// requests in turn, none reaching a route behind an answer that closes it; a request's deadline -- from its arrival, its body's receipt
// included -- and its client's departure ending what the route started, the grace after which the boundary answers alone, Node's own
// bounds as the server holds them, the start refused outside UTC; and the central logger's line of each request the listener is handed, its
// own trace id and its duration on the clock it is given, no text of the request in it, none with no logger. The deadline is fired by this
// suite, never by a clock; Node's bounds are Node's clock, and one test waits on it, bounded.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { connect } from 'node:net';
import { pathToFileURL } from 'node:url';
import { STATEMENT_POLICY } from '../../../../packages/db/src/index.ts';
import { TRACE_ID } from '../../../../packages/kernel-contract/src/index.ts';
import type { Json } from '../../../../packages/surface/src/index.ts';
import { requestIdOf } from '../../../../packages/line-writer/src/index.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { OUTCOME_IDS } from '../log/events.ts';
import { refusedBearer } from './answers.ts';
import { problem } from './problem.ts';
import { manualTimer } from './testing/harness.ts';
import { checkRefusal, refusal } from './testing/refusals.ts';
import { PROBLEMS, type ProblemCode } from '../../../../packages/surface/src/index.ts';
import { syntheticSurface, type SyntheticParameter } from './testing/syntheticSurface.ts';
import { ANSWER_REQUEST_MS } from '../../../../packages/masker-wire/src/index.ts';
import {
    DEADLINE_GRACE_MS, DeadlineExceeded, LONGEST_DEADLINE_MS, MAX_QUERY_BYTES, ProcessZoneRefused, REQUEST_DEADLINE_MS, RequestAbandoned, SERVER_BOUNDS,
    createRequestListener, startHttpServer, type Answered, type Handler, type RouteRequest, type StartedServer,
} from './server.ts';

const timer = manualTimer();
const answered: Answered[] = [];
const seen: RouteRequest[] = [];
const seeing: Array<(request: RouteRequest) => void> = [];
let release: (() => void) | null = null;
/** The items the route of DELETE /items/{itemId} took away, in order. */
const gone: string[] = [];
/** What lets the route of GET /holds answer. */
let letGo: (() => void) | null = null;
/** Who waits for the route of GET /holds to be called. */
const holding: Array<(request: RouteRequest) => void> = [];
/** The next request the route of GET /holds is called with: asked before the request is sent. */
const nextHeld = () => new Promise<RouteRequest>((resolve) => { holding.push(resolve); });
let server: StartedServer;

/** A request a route of this suite was called with, kept, and handed to whoever waits for the next. */
function see(request: RouteRequest): void {
    seen.push(request);
    for (const resolve of seeing.splice(0)) resolve(request);
}

/** The next request a route of this suite is called with: asked before the request is sent. */
const nextSeen = () => new Promise<RouteRequest>((resolve) => { seeing.push(resolve); });

/** Resolves when `signal` aborts, at once when it has. */
const abortOf = (signal: AbortSignal) => new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
});

/** A structure no body of this suite's routes passes, for a route whose test is about something else. */
const ROOMY = { depth: 64, values: 1_024, keys: 1_024 };

/** An item's id, as this suite's surface holds a path's parameter to it. */
const ITEM_ID = '^item_[a-z0-9]{4}$';

/**
 * This suite's surface: its routes' operations, each its method and its path's template, the item's path parameter and
 * query held to their patterns, the fields an item answers, a page's query held to schemas of each type the boundary
 * holds; and one planned, which is not served.
 */
const surface = syntheticSurface([
    { operationId: 'echo', method: 'POST', path: '/echo' },
    { operationId: 'echoGone', method: 'DELETE', path: '/echo' },
    { operationId: 'waits', method: 'POST', path: '/waits' },
    { operationId: 'ignores', method: 'POST', path: '/ignores' },
    { operationId: 'throws', method: 'POST', path: '/throws' },
    { operationId: 'deep', method: 'POST', path: '/deep' },
    { operationId: 'budget', method: 'POST', path: '/budget' },
    { operationId: 'session', method: 'POST', path: '/session' },
    { operationId: 'legacy', method: 'POST', path: '/legacy' },
    {
        operationId: 'item', method: 'GET', path: '/items/{itemId}', fields: ['name', 'size', 'colour'],
        parameters: [{ name: 'itemId', in: 'path', pattern: ITEM_ID }, { name: 'limit', in: 'query', pattern: '^[0-9]{1,3}$' }, { name: 'fields', in: 'query', pattern: '^[A-Za-z][A-Za-z0-9]*(,[A-Za-z][A-Za-z0-9]*)*$' }],
    },
    { operationId: 'itemGone', method: 'DELETE', path: '/items/{itemId}', parameters: [{ name: 'itemId', in: 'path', pattern: ITEM_ID }] },
    { operationId: 'itemsMine', method: 'GET', path: '/items/mine' },
    {
        operationId: 'page', method: 'GET', path: '/pages',
        parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
            { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0 } },
            { name: 'dryRun', in: 'query', schema: { type: 'boolean', default: false } },
            { name: 'cursor', in: 'query', schema: { type: 'string', maxLength: 8, description: 'Opaque.' } },
        ],
    },
    { operationId: 'closes', method: 'GET', path: '/closes' },
    { operationId: 'closesSpelled', method: 'GET', path: '/closes/spelled' },
    { operationId: 'keepsTwice', method: 'GET', path: '/keeps/twice' },
    { operationId: 'keepsUnwritten', method: 'GET', path: '/keeps/unwritten' },
    { operationId: 'holds', method: 'GET', path: '/holds' },
    { operationId: 'later', method: 'POST', path: '/later', stability: 'planned' },
]);

/**
 * Handlers of this suite: one that echoes, one that waits on its signal, one that ignores it, one that throws, one that bounds its body's
 * structure tightly, one that reads a session, refusing a request with no bearer of a session's shape before its body is read, one that
 * answers refusals of no problem of the table, an item's, which echoes what the boundary handed it of its path and its query, and a page's.
 */
const handlers: Record<string, Handler> = {
    echo: { bodyLimitBytes: 64, bodyStructure: ROOMY, async handle(request) { see(request); return { status: 200, body: { body: request.body ?? null }, outcome: { echoed: true } }; } },
    echoGone: { bodyLimitBytes: 0, async handle() { return { status: 204 }; } },
    waits: {
        bodyLimitBytes: 0,
        handle: (request) => new Promise((resolve) => {
            see(request);
            request.signal.addEventListener('abort', () => resolve({ status: 200, body: { ended: String(request.signal.reason?.name) } }), { once: true });
        }),
    },
    ignores: { bodyLimitBytes: 0, handle: () => new Promise((resolve) => { release = () => resolve({ status: 200, body: { late: true } }); }) },
    throws: { bodyLimitBytes: 0, async handle() { throw new RangeError('a route defect, with a secret in its message'); } },
    // A structure past any its bytes allow: what is tested here is the walk of what the parse made.
    deep: {
        bodyLimitBytes: 4 * 1024 * 1024, bodyStructure: { depth: 4_194_304, values: 4_194_304, keys: 4_194_304 },
        async handle(request) { return { status: 200, body: { read: Array.isArray(request.body) } }; },
    },
    budget: { bodyLimitBytes: 64 * 1024, bodyStructure: { depth: 4, values: 100, keys: 10 }, async handle(request) { see(request); return { status: 200, body: { reached: true } }; } },
    session: {
        bodyLimitBytes: 1_024, bodyStructure: ROOMY, refuseUnread: refusedBearer,
        async handle(request) { see(request); return { status: 200, body: { reached: true } }; },
    },
    legacy: {
        bodyLimitBytes: 0,
        async handle(request) {
            const kind = request.headers['x-kind'];
            if (kind === 'error') return { status: 400, body: { error: 'invalid_body' } };
            if (kind === 'unknown') return { status: 400, body: { ...refusal('invalid_request'), code: 'made_up' } };
            if (kind === 'status') return { status: 404, body: refusal('invalid_request') };
            if (kind === 'member') return { status: 400, body: { ...refusal('invalid_request'), error: 'invalid_body' } };
            if (kind === 'bytes') return { status: 400, body: refusal('invalid_request'), bytes: Buffer.from('{"error":"invalid_body"}') };
            // A body whose members are the table's and whose JSON is another: what is written is held to the table.
            if (kind === 'tojson') return { status: 400, body: Object.assign(Object.create({ toJSON: () => ({ error: 'invalid_body' }) }), refusal('invalid_request')) };
            // Members the Problem names, of another type than it declares.
            if (kind === 'issues') return { status: 400, body: { ...refusal('invalid_request'), issues: 'the body is not valid' } };
            if (kind === 'detail') return { status: 400, body: { ...refusal('invalid_request'), detail: { error: 'invalid_body' } } };
            // A problem of the table saying another code's step, or none.
            if (kind === 'step') return { status: 400, body: { ...refusal('invalid_request'), nextStep: PROBLEMS.not_found.nextStep } };
            if (kind === 'stepless') return { status: 400, body: Object.fromEntries(Object.entries(refusal('invalid_request')).filter(([name]) => name !== 'nextStep')) };
            // A body read twice would be two: its title, or its code, another at the second reading. What is written is
            // what was read once, and held.
            if (kind === 'getter' || kind === 'proxy') {
                let reads = 0;
                const changing = (honest: unknown, after: unknown) => () => (reads++ === 0 ? honest : after);
                const base = refusal('invalid_request') as Record<string, unknown>;
                if (kind === 'getter') return { status: 400, body: Object.defineProperty({ ...base }, 'title', { enumerable: true, get: changing(base.title, 'gbs_SECRET') }) };
                return { status: 400, body: new Proxy({ ...base }, { get: (target, name) => (name === 'code' ? changing(base.code, 'made_up')() : target[name as string]) }) };
            }
            return { status: 400, body: refusal('invalid_request') };
        },
    },
    item: { bodyLimitBytes: 0, async handle(request) { see(request); return { status: 200, body: { params: request.params, query: request.query, fields: request.fields } }; } },
    page: { bodyLimitBytes: 0, async handle(request) { see(request); return { status: 200, body: { query: request.query } }; } },
    // Its effect, an item gone, is what a request read behind an answer that closes its connection must never make.
    itemGone: { bodyLimitBytes: 0, async handle(request) { gone.push(request.params.itemId); return { status: 204 }; } },
    itemsMine: { bodyLimitBytes: 0, async handle() { return { status: 200, body: { mine: true } }; } },
    // A route whose own answer closes its connection, with no body to let go.
    closes: { bodyLimitBytes: 0, async handle(request) { see(request); return { status: 200, headers: { connection: 'close' }, body: { closes: true } }; } },
    // The same, the field spelled as Node reads it too: any case, close among other tokens.
    closesSpelled: { bodyLimitBytes: 0, async handle() { return { status: 200, headers: { Connection: 'Keep-Alive, CLOSE' }, body: { closes: true } }; } },
    // A Connection field given twice, the last keep-alive, which is the one Node writes: the connection is kept.
    keepsTwice: { bodyLimitBytes: 0, async handle() { return { status: 200, headers: { connection: 'close', Connection: 'keep-alive' }, body: { kept: true } }; } },
    // A Connection field Node refuses to write: the boundary answers 500, with no close, and the connection is kept.
    keepsUnwritten: { bodyLimitBytes: 0, async handle() { return { status: 200, headers: { connection: 'close\n' }, body: { kept: true } }; } },
    // A route that answers once the test lets it.
    holds: {
        bodyLimitBytes: 0,
        handle: (request) => new Promise((resolve) => {
            see(request);
            letGo = () => resolve({ status: 200, body: { held: true } });
            for (const told of holding.splice(0)) told(request);
        }),
    },
};

before(async () => {
    process.env.TZ = 'UTC';
    server = await startHttpServer(createRequestListener({ plane: 'core', surface, handlers, timer, onAnswered: (a) => answered.push(a) }), { port: 0 });
});
// The deadline, then its grace, fired for whatever is still in flight -- a test that ran out of time with a request open
// included --, so that the boundary answers it and the server can close.
after(async () => { timer.fireAll(); timer.fireAll(); release?.(); letGo?.(); await server?.close(); });

/**
 * A request through fetch, ended when its test is: a request nobody answers holds no test, and no close, past its bound.
 * A refusal's media type is held to problem+json here, for every test.
 */
async function call(t: TestContext, method: string, path: string, init: { headers?: Record<string, string>; body?: string | Buffer } = {}) {
    const response = await fetch(`${server.url}${path}`, { method, ...init, signal: t.signal });
    const text = await response.text();
    if (response.status >= 400 && text !== '') assert.equal(response.headers.get('content-type'), 'application/problem+json', `${method} ${path}`);
    return { status: response.status, headers: response.headers, body: text === '' ? undefined : JSON.parse(text) as unknown };
}

const json = { 'content-type': 'application/json' };

/** A test that waits on the server fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 20_000 };

/** `promise`, or a rejection once the test runs out of time. */
function bounded<T>(t: TestContext, promise: Promise<T>, what: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const ended = () => reject(new Error(`the test ran out of time waiting for ${what}`));
        if (t.signal.aborted) ended();
        t.signal.addEventListener('abort', ended, { once: true });
        promise.then(resolve, reject).finally(() => t.signal.removeEventListener('abort', ended));
    });
}

/**
 * Resolves once `holds` holds, polled every 5 ms; rejects once the test runs out of time, and the polling stops then: a
 * poll that went on past its test would keep the file's process alive, so that a regression it waited for would hang the run
 * instead of failing it.
 */
function polled(t: TestContext, holds: () => boolean, what: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const check = () => {
            if (holds()) resolve();
            else if (t.signal.aborted) reject(new Error(`the test ran out of time waiting for ${what}`));
            else setTimeout(check, 5);
        };
        check();
    });
}

/** What a raw connection to `url` reads once it has written `bytes`, until the server closes it. */
function rawExchange(url: string, bytes: string): { readonly closed: Promise<string>; readonly socket: ReturnType<typeof connect> } {
    const { hostname, port } = new URL(url);
    let out = '';
    const socket = connect(Number(port), hostname, () => socket.write(bytes));
    socket.on('data', (d) => { out += d.toString('latin1'); });
    const closed = new Promise<string>((resolve) => { socket.on('close', () => resolve(out)); socket.on('error', () => {}); });
    return { closed, socket };
}

test('a route is matched by its method and its path, a trailing slash aside; any other path is 404, another method 405 with Allow, each a problem', WAITS, async (t: TestContext) => {
    assert.deepEqual(await call(t, 'POST', '/echo', { headers: json, body: '{"a":1}' }).then((r) => [r.status, r.body]), [200, { body: { a: 1 } }]);
    assert.equal((await call(t, 'POST', '/echo/', { headers: json, body: '{}' })).status, 200);
    assert.equal((await call(t, 'DELETE', '/echo')).status, 204);
    const missing = await call(t, 'POST', '/nowhere');
    assert.deepEqual([missing.status, missing.body], [404, refusal('not_found')]);
    const other = await call(t, 'PUT', '/echo');
    assert.deepEqual([other.status, other.body, other.headers.get('allow')], [405, refusal('method_not_allowed'), 'POST, DELETE, OPTIONS']);
    assert.equal((await call(t, 'POST', '/ECHO', { headers: json, body: '{}' })).status, 404, 'the path is matched as written');
    assert.equal((await call(t, 'POST', '/later')).status, 404, 'a planned operation is not served');
});

test('the boundary serves its surface\'s operations alone: a handler with no operation served, an operation served with no handler, and a planned operation\'s handler are refused at construction', () => {
    const handle = async () => ({ status: 204 });
    assert.throws(() => createRequestListener({ plane: 'core', surface, handlers: { ...handlers, stray: { bodyLimitBytes: 0, handle } } }),
        /a handler for stray, which the core plane does not serve/);
    assert.throws(() => createRequestListener({ plane: 'core', surface, handlers: { ...handlers, later: { bodyLimitBytes: 0, handle } } }),
        /a handler for later, which the core plane does not serve/, 'a planned operation is not served, and takes no handler');
    const { budget: _left, ...without } = handlers;
    assert.throws(() => createRequestListener({ plane: 'core', surface, handlers: without }), /budget is served on the core plane and has no handler/);
    assert.throws(() => createRequestListener({ plane: 'internal', surface, handlers }), /a handler for echo, which the internal plane does not serve/,
        'a plane serves its own operations alone');
    assert.doesNotThrow(() => createRequestListener({ plane: 'internal', surface, handlers: {} }), 'a plane with no operation, and no handler');
    // Two templates that take the same paths: the second would never be reached.
    const twins = syntheticSurface([
        { operationId: 'byName', method: 'GET', path: '/things/{name}', parameters: [{ name: 'name', in: 'path', pattern: '^[a-z]+$' }] },
        { operationId: 'byNumber', method: 'GET', path: '/things/{number}', parameters: [{ name: 'number', in: 'path', pattern: '^[0-9]+$' }] },
    ]);
    assert.throws(() => createRequestListener({ plane: 'core', surface: twins, handlers: { byName: { bodyLimitBytes: 0, handle }, byNumber: { bodyLimitBytes: 0, handle } } }),
        /two routes for GET \/things\/\{\}: the second would never be reached/);
    const braced = syntheticSurface([{ operationId: 'braced', method: 'GET', path: '/things/{thing_id}', parameters: [{ name: 'thing_id', in: 'path' }] }]);
    assert.throws(() => createRequestListener({ plane: 'core', surface: braced, handlers: { braced: { bodyLimitBytes: 0, handle } } }),
        /the path's segment \{thing_id\} is neither a literal nor a parameter's name/);
});

test('OPTIONS on a route\'s path is 204 with Allow before any body or route; HEAD is the GET of its path, its body left out, and 405 where no GET is', WAITS, async (t: TestContext) => {
    const before = seen.length;
    for (const [path, allow] of [['/items/item_abcd', 'GET, HEAD, DELETE, OPTIONS'], ['/echo', 'POST, DELETE, OPTIONS'], ['/items/mine', 'GET, HEAD, OPTIONS']] as const) {
        const options = await call(t, 'OPTIONS', path);
        assert.deepEqual([options.status, options.body, options.headers.get('allow')], [204, undefined, allow], path);
    }
    assert.equal((await call(t, 'OPTIONS', '/nowhere')).status, 404, 'a path no route has, whatever the method');
    assert.equal(seen.length, before, 'no route called');
    // HEAD: the GET's route, its status and headers, and no body (RFC 9110, 9.3.2).
    const get = await call(t, 'GET', '/items/item_ab12?limit=2');
    const head = await fetch(`${server.url}/items/item_ab12?limit=2`, { method: 'HEAD', signal: t.signal });
    assert.deepEqual([head.status, head.headers.get('content-type'), head.headers.get('content-length'), await head.text()],
        [200, get.headers.get('content-type'), get.headers.get('content-length'), '']);
    assert.deepEqual(seen.at(-1)?.params, { itemId: 'item_ab12' }, 'the GET\'s handler, its parameters read');
    const refused = await fetch(`${server.url}/items/BAD`, { method: 'HEAD', signal: t.signal });
    assert.deepEqual([refused.status, refused.headers.get('content-type'), await refused.text()], [400, 'application/problem+json', ''], 'a refusal, its body left out');
    const none = await fetch(`${server.url}/echo`, { method: 'HEAD', signal: t.signal });
    assert.deepEqual([none.status, none.headers.get('allow')], [405, 'POST, DELETE, OPTIONS'], 'no GET, so no HEAD');
});

// @lesson -- red with the boundary's own answers before a body is read -- the query's 400, OPTIONS -- keeping their connection
// and reading a body of 10 MiB to its end, where the route's refusal from its headers closes it.
test('every answer the boundary makes before a body is read lets that body go: past its route\'s bound, or past none where no route reads one, the connection closes once the answer is out', WAITS, async (t: TestContext) => {
    const before = seen.length;
    for (const [what, head, status] of [
        ['a query the route does not declare, its body past the route\'s bound', 'POST /echo?x=1 HTTP/1.1', '400'],
        ['OPTIONS with a body', 'OPTIONS /echo HTTP/1.1', '204'],
        ['another method with a body', 'PUT /echo HTTP/1.1', '405'],
        ['a path no route has, with a body', 'POST /nowhere HTTP/1.1', '404'],
    ] as const) {
        // The body declared and never sent whole: an answer that waited for it, or a connection that read on, never closes.
        const exchange = rawExchange(server.url, `${head}\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100000\r\n\r\n{`);
        t.after(() => exchange.socket.destroy());
        const out = await bounded(t, exchange.closed, `${what}: the connection closed`);
        assert.deepEqual(statusLines(out), [status], what);
        assert.match(out, /\r\nconnection: close\r\n/i, what);
    }
    // The control: within the route's bound, the body discarded and the connection reads its next request.
    const within = rawExchange(server.url, 'POST /echo?x=1 HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}'
        + 'DELETE /echo HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    assert.deepEqual(statusLines(await bounded(t, within.closed, 'the connection closed by its last request')), ['400', '204']);
    assert.equal(seen.length, before, 'no route called');
});

// @lesson -- red with a route that reads no body reading one whole all the same on a connection kept -- GET /v1/openapi.json
// reading 10 MiB, then answering the request after it --; and with a close that keeps the next request's answer off the wire
// but not its route, which the status lines alone do not show: the routes called are counted.
test('a route that reads no body lets one go as the boundary\'s own answers do: a body sent whole, by its length or in chunks, closes the connection once the answer is out, and the request read behind it reaches no route', WAITS, async (t: TestContext) => {
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    for (const [what, framing, body] of [
        ['a body by its length', 'Content-Length: 5', 'hello'],
        ['a body in chunks', 'Transfer-Encoding: chunked', '5\r\nhello\r\n0\r\n\r\n'],
    ] as const) {
        const [seenBefore, goneBefore, answeredBefore] = [seen.length, gone.length, answered.length];
        const exchange = rawExchange(server.url, `GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\n${framing}\r\n\r\n${body}${next}`);
        t.after(() => exchange.socket.destroy());
        const out = await bounded(t, exchange.closed, `${what}: the connection closed`);
        assert.deepEqual(statusLines(out), ['200'], `${what}: answered, the connection closed`);
        assert.deepEqual([seen.length - seenBefore, gone.length - goneBefore], [1, 0], `${what}: the first request's route called, the second's not`);
        assert.deepEqual(answered.slice(answeredBefore).map((a) => `${a.method} ${a.status}`), ['GET 200'], `${what}: the second request answered by none`);
    }
    // The control: an empty body, and the connection serves its next request, its route called and its effect made.
    const [seenBefore, goneBefore] = [seen.length, gone.length];
    const kept = rawExchange(server.url, `GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n${next}`);
    assert.deepEqual(statusLines(await bounded(t, kept.closed, 'the connection closed by its last request')), ['200', '204']);
    assert.deepEqual([seen.length - seenBefore, gone.length - goneBefore], [1, 1], 'both routes called');
});

// @lesson -- red with an answer that closes its connection keeping the answer of the request read behind it off the wire, its
// route run all the same.
test('no request read behind an answer that closes its connection reaches a route, nor is answered: each such answer of the boundary\'s, its body framed by its length and in chunks; the same answer that keeps the connection serves the next', WAITS, async (t: TestContext) => {
    const sized = (n: number) => `Content-Length: ${n}\r\n\r\n${'0'.repeat(n)}`;
    const chunked = (n: number) => `Transfer-Encoding: chunked\r\n\r\n${n.toString(16)}\r\n${'0'.repeat(n)}\r\n0\r\n\r\n`;
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    // What answers, its status, a body that closes the connection in each framing, and one that keeps it.
    const cases: ReadonlyArray<readonly [string, string, string, readonly string[], string]> = [
        ['a path no route has', 'POST /nowhere HTTP/1.1', '404', [sized(5), chunked(5)], sized(0)],
        ['OPTIONS', 'OPTIONS /echo HTTP/1.1', '204', [sized(5), chunked(5)], sized(0)],
        ['another method', 'PUT /echo HTTP/1.1', '405', [sized(5), chunked(5)], sized(0)],
        ['a query the route does not declare', 'POST /echo?x=1 HTTP/1.1\r\nContent-Type: application/json', '400', [sized(65), chunked(65)], sized(2)],
        ['a route\'s refusal from its headers', 'POST /session HTTP/1.1\r\nContent-Type: application/json', '401', [sized(1_025), chunked(2_000)], sized(7)],
        ['a body past the route\'s bound', 'POST /echo HTTP/1.1\r\nContent-Type: application/json', '413', [sized(65), chunked(65)], ''],
        ['an expectation the server does not meet', 'GET /items/item_ab12 HTTP/1.1\r\nExpect: unsupported', '417', [sized(5), chunked(5)], sized(0)],
    ];
    for (const [what, head, status, closing, keeping] of cases) {
        for (const body of closing) {
            const framing = body.startsWith('Transfer-Encoding') ? 'in chunks' : 'by its length';
            const [goneBefore, answeredBefore] = [gone.length, answered.length];
            const exchange = rawExchange(server.url, `${head}\r\nHost: x\r\n${body}${next}`);
            t.after(() => exchange.socket.destroy());
            const out = await bounded(t, exchange.closed, `${what}, ${framing}: the connection closed`);
            assert.deepEqual(statusLines(out), [status], `${what}, ${framing}: one answer`);
            assert.equal(gone.length - goneBefore, 0, `${what}, ${framing}: the request behind reached no route`);
            assert.deepEqual(answered.slice(answeredBefore).map((a) => a.status), [Number(status)], `${what}, ${framing}: the request behind answered by none`);
        }
        if (keeping === '') continue;
        // The control: the same answer, its body within its bound, keeps the connection, and the next request is served.
        const goneBefore = gone.length;
        const kept = rawExchange(server.url, `${head}\r\nHost: x\r\n${keeping}${next}`);
        t.after(() => kept.socket.destroy());
        assert.deepEqual(statusLines(await bounded(t, kept.closed, `${what}, kept: the connection closed by its last request`)), [status, '204'], `${what}, kept`);
        assert.equal(gone.length - goneBefore, 1, `${what}, kept: the request behind served`);
    }
});

// @lesson -- red with a request read behind another reaching its route before that one is answered: Node hands the listener a
// request read behind one with no body at once, and an answer that closes the connection then comes too late for its route.
test('a connection\'s requests reach their routes in turn: one read behind another waits until that one is answered, and none reaches a route behind a route\'s own answer that closes the connection', WAITS, async (t: TestContext) => {
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    // In turn: the first held, the second neither called nor answered; the first let go, the second served after it.
    t.after(() => letGo?.());
    const [goneBefore, answeredBefore] = [gone.length, answered.length];
    const held = nextSeen();
    const exchange = rawExchange(server.url, `GET /holds HTTP/1.1\r\nHost: x\r\n\r\n${next}`);
    t.after(() => exchange.socket.destroy());
    await bounded(t, held, 'the first route called');
    // One turn of the loop past the request's arrival: a route Node had handed the second request to would have been called.
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([gone.length - goneBefore, answered.length - answeredBefore], [0, 0], 'the second request waits for the first\'s answer');
    letGo?.();
    assert.deepEqual(statusLines(await bounded(t, exchange.closed, 'the connection closed by its last request')), ['200', '204']);
    assert.equal(gone.length - goneBefore, 1, 'served once the first was answered');
    // A route's own answer that closes the connection, and no body: the request behind reaches no route, nor is answered.
    const [goneThen, answeredThen] = [gone.length, answered.length];
    const closing = rawExchange(server.url, `GET /closes HTTP/1.1\r\nHost: x\r\n\r\n${next}`);
    t.after(() => closing.socket.destroy());
    const out = await bounded(t, closing.closed, 'the closing route\'s connection closed');
    assert.deepEqual(statusLines(out), ['200']);
    assert.match(out, /\r\nconnection: close\r\n/i);
    assert.deepEqual([gone.length - goneThen, answered.slice(answeredThen).map((a) => `${a.method} ${a.path}`)], [0, ['GET /closes']]);
    // The same answer with its field spelled as Node reads it too -- Connection, in any case, close among its tokens.
    const [goneSpelled, answeredSpelled] = [gone.length, answered.length];
    const spelled = rawExchange(server.url, `GET /closes/spelled HTTP/1.1\r\nHost: x\r\n\r\n${next}`);
    t.after(() => spelled.socket.destroy());
    assert.deepEqual(statusLines(await bounded(t, spelled.closed, 'the spelled close\'s connection closed')), ['200']);
    assert.deepEqual([gone.length - goneSpelled, answered.slice(answeredSpelled).map((a) => `${a.method} ${a.path}`)], [0, ['GET /closes/spelled']]);
});

// @lesson -- red with a close read off the answer's headers alone: an answer with no body to an HTTP/1.0 request kept alive --
// OPTIONS's 204, a route's 204 -- carries no length, and Node closes the connection once it is out, its own Connection: close
// written, the request read behind it reaching its route.
test('no request read behind an answer Node closes the connection after reaches a route: one with no body to an HTTP/1.0 request kept alive; with a length, over HTTP/1.1, or with chunks the request accepts, the next is served', WAITS, async (t: TestContext) => {
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    for (const [what, first] of [
        ['OPTIONS', 'OPTIONS /items/item_ab12 HTTP/1.0\r\nConnection: keep-alive\r\n\r\n'],
        ['a route\'s 204', 'DELETE /echo HTTP/1.0\r\nConnection: keep-alive\r\n\r\n'],
    ] as const) {
        const [goneBefore, answeredBefore] = [gone.length, answered.length];
        const exchange = rawExchange(server.url, first + next);
        t.after(() => exchange.socket.destroy());
        const out = await bounded(t, exchange.closed, `${what}: the connection closed`);
        assert.deepEqual(statusLines(out), ['204'], `${what}: one answer`);
        assert.match(out, /\r\nconnection: close\r\n/i, `${what}: Node's own close`);
        assert.equal(gone.length - goneBefore, 0, `${what}: the request behind reached no route`);
        assert.equal(answered.length - answeredBefore, 1, `${what}: the request behind answered by none`);
    }
    // The controls: a body, its length given; the same OPTIONS over HTTP/1.1; and over HTTP/1.0 when the request accepts
    // chunks -- each answer keeps the connection, and the request behind is served.
    for (const [what, first, status] of [
        ['a body, its length given', 'GET /items/item_ab12 HTTP/1.0\r\nConnection: keep-alive\r\n\r\n', '200'],
        ['HTTP/1.1', 'OPTIONS /items/item_ab12 HTTP/1.1\r\nHost: x\r\n\r\n', '204'],
        ['chunks accepted', 'OPTIONS /items/item_ab12 HTTP/1.0\r\nConnection: keep-alive\r\nTE: chunked\r\n\r\n', '204'],
    ] as const) {
        const goneBefore = gone.length;
        const kept = rawExchange(server.url, first + next);
        t.after(() => kept.socket.destroy());
        assert.deepEqual(statusLines(await bounded(t, kept.closed, `${what}: the connection closed by its last request`)), [status, '204'], what);
        assert.equal(gone.length - goneBefore, 1, `${what}: the request behind served`);
    }
});

// @lesson -- red with a close read off an answer's headers before they are written, where Node reads them otherwise -- a field
// given twice, the last of which keeps the connection, and a value Node refuses to write, answered 500 with no close --: each
// holds the request behind on an open connection, neither served nor answered.
test('what closes a connection is what Node made of the answer, never a reading of its headers: a Connection field written keep-alive, or one Node refuses, keeps the connection, and the request behind is served', WAITS, async (t: TestContext) => {
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    for (const [path, status] of [['/keeps/twice', '200'], ['/keeps/unwritten', '500']] as const) {
        const goneBefore = gone.length;
        const kept = rawExchange(server.url, `GET ${path} HTTP/1.1\r\nHost: x\r\n\r\n${next}`);
        t.after(() => kept.socket.destroy());
        const out = await bounded(t, kept.closed, `${path}: the connection closed by its last request`);
        assert.deepEqual(statusLines(out), [status, '204'], path);
        assert.equal(gone.length - goneBefore, 1, `${path}: the request behind served`);
    }
});

// @lesson -- red with a request waiting its turn whose client goes away reaching its route once its turn comes, its signal made
// after the client has gone and never aborted.
test('a request whose client goes away while it waits its turn reaches no route', WAITS, async (t: TestContext) => {
    t.after(() => letGo?.());
    const goneBefore = gone.length;
    const held = nextHeld();
    const exchange = rawExchange(server.url, 'GET /holds HTTP/1.1\r\nHost: x\r\n\r\nDELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\n\r\n');
    const first = await bounded(t, held, 'the first route called');
    exchange.socket.destroy();
    await bounded(t, abortOf(first.signal), 'the boundary to see the client gone');
    letGo?.();
    // One turn of the loop past the first answer: the second, had it its turn, would have been called.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(gone.length - goneBefore, 0, 'the request that waited reached no route');
});

// @lesson -- red with a state that forgets the requests still waiting once the first has its answer: a request sent later runs
// before them.
test('a request sent later on a connection waits for every request read before it, not only for the one answered first', WAITS, async (t: TestContext) => {
    // A server of this test's own, as Node's server is made, its requests counted as Node hands them to the listener: the
    // test knows when the one it sends later has arrived.
    const handed: Array<() => void> = [];
    let count = 0;
    const own = http.createServer(createRequestListener({ plane: 'core', surface, handlers, timer, onAnswered: (a) => answered.push(a) }));
    own.prependListener('request', () => {
        count += 1;
        for (const each of handed.splice(0)) each();
    });
    await new Promise<void>((resolve) => own.listen(0, '127.0.0.1', () => resolve()));
    // The held route let go first, whatever the test met: a route left waiting keeps its deadline armed for the tests after.
    t.after(() => new Promise<void>((resolve) => {
        letGo?.();
        own.closeAllConnections();
        own.close(() => resolve());
    }));
    const nth = (n: number) => new Promise<void>((resolve) => { const check = () => (count >= n ? resolve() : handed.push(check)); check(); });
    const [goneBefore, answeredBefore] = [gone.length, answered.length];
    const held = nextHeld();
    const exchange = rawExchange(`http://127.0.0.1:${(own.address() as { port: number }).port}`,
        'GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\n\r\nGET /holds HTTP/1.1\r\nHost: x\r\n\r\nGET /items/mine HTTP/1.1\r\nHost: x\r\n\r\n');
    t.after(() => exchange.socket.destroy());
    // The first answered, the second held, the third waiting for it: then a fourth, sent now.
    await bounded(t, held, 'the second route called');
    exchange.socket.write('DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    await bounded(t, nth(4), 'the fourth request handed to the listener');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([gone.length - goneBefore, answered.slice(answeredBefore).map((a) => `${a.method} ${a.path}`)], [0, ['GET /items/item_ab12']], 'the fourth waits');
    letGo?.();
    assert.deepEqual(statusLines(await bounded(t, exchange.closed, 'the connection closed by its last request')), ['200', '200', '200', '204']);
    assert.equal(gone.length - goneBefore, 1, 'served in its turn');
});

// @lesson -- red with a boundary that stops counting a body's bytes once its answer is out: a body sent after its answer, and the
// request behind it served.
test('a body that comes after its answer still closes the connection, and the request behind it reaches no route; an empty one leaves it open', WAITS, async (t: TestContext) => {
    const open = (head: string) => {
        const { hostname, port } = new URL(server.url);
        let text = '';
        const socket = connect(Number(port), hostname, () => socket.write(head));
        t.after(() => socket.destroy());
        socket.on('data', (d) => { text += d.toString('latin1'); });
        socket.on('error', () => {});
        const closed = new Promise<void>((resolve) => { socket.on('close', () => resolve()); });
        return { socket, closed, out: () => text };
    };
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    // In chunks, sent once the answer has come: the route reads no body, so any body past none closes.
    const goneBefore = gone.length;
    const late = open('GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n');
    await polled(t, () => /\r\n\r\n\{"params"/.test(late.out()), 'the answer, before the body');
    late.socket.write(`5\r\nhello\r\n0\r\n\r\n${next}`);
    await bounded(t, late.closed, 'the connection closed');
    assert.deepEqual(statusLines(late.out()), ['200']);
    assert.equal(gone.length - goneBefore, 0, 'the request behind reached no route');
    // The control: no body, and the request sent once the answer has come is served.
    const empty = open('GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n');
    await polled(t, () => /\r\n\r\n\{"params"/.test(empty.out()), 'the answer');
    empty.socket.write(next);
    await bounded(t, empty.closed, 'the connection closed by its last request');
    assert.deepEqual(statusLines(empty.out()), ['200', '204']);
    assert.equal(gone.length - goneBefore, 1, 'served');
});

// @lesson -- red with Node answering an HTTP/1.1 request with no Host itself, 400 and Connection: close, the listener never told:
// the request read behind it has no turn before it, and reaches its route.
test('an HTTP/1.1 request with no Host is 400 invalid_request, a problem of the table, its connection closed, and no request read behind it reaches a route; HTTP/1.0 asks for none', WAITS, async (t: TestContext) => {
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    const [goneBefore, seenBefore, answeredBefore] = [gone.length, seen.length, answered.length];
    const exchange = rawExchange(server.url, `GET /items/item_ab12 HTTP/1.1\r\n\r\n${next}`);
    t.after(() => exchange.socket.destroy());
    const out = await bounded(t, exchange.closed, 'the connection closed');
    const [head, body] = out.split('\r\n\r\n');
    assert.deepEqual(statusLines(out), ['400']);
    assert.match(head, /\r\ncontent-type: application\/problem\+json\r\n/i);
    assert.match(head, /\r\nconnection: close\r\n/i);
    assert.deepEqual(JSON.parse(body), refusal('invalid_request', { issues: [{ in: 'header', name: 'host', code: 'no_host' }] }));
    assert.deepEqual([seen.length - seenBefore, gone.length - goneBefore], [0, 0], 'no route reached, the request behind\'s neither');
    assert.deepEqual(answered.slice(answeredBefore).map((a) => `${a.method} ${a.status}`), ['GET 400'], 'the request behind answered by none');
    // The controls: with its Host, the first served and the request behind too; HTTP/1.0 with no Host, served.
    const hosted = rawExchange(server.url, `GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\n\r\n${next}`);
    t.after(() => hosted.socket.destroy());
    assert.deepEqual(statusLines(await bounded(t, hosted.closed, 'the connection closed by its last request')), ['200', '204']);
    assert.equal(gone.length - goneBefore, 1, 'the request behind served');
    const older = rawExchange(server.url, 'GET /items/item_ab12 HTTP/1.0\r\n\r\n');
    t.after(() => older.socket.destroy());
    assert.match(await bounded(t, older.closed, 'the HTTP/1.0 answer'), /^HTTP\/1\.1 200 /);
});

// @lesson -- red with the two checks swapped, the expectation before the Host: a request with no Host and an unmet Expect
// answered 417 on a connection kept, and the request read behind it served; and red with a client with no Host that waits,
// Node's own answer off, asked for its body -- 100 Continue before the 400 -- where Node refuses it unasked.
test('a request with no Host is refused before anything else: before its expectation the server does not meet, and before the 100 Continue it waits for', WAITS, async (t: TestContext) => {
    const next = 'DELETE /items/item_ab12 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n';
    for (const expectation of ['unsupported', '100-continue']) {
        const [goneBefore, answeredBefore] = [gone.length, answered.length];
        const exchange = rawExchange(server.url, `GET /items/item_ab12 HTTP/1.1\r\nExpect: ${expectation}\r\nContent-Length: 0\r\n\r\n${next}`);
        t.after(() => exchange.socket.destroy());
        const out = await bounded(t, exchange.closed, `${expectation}: the connection closed`);
        assert.deepEqual(statusLines(out), ['400'], `${expectation}: the 400 alone`);
        assert.deepEqual(JSON.parse(out.split('\r\n\r\n')[1]), refusal('invalid_request', { issues: [{ in: 'header', name: 'host', code: 'no_host' }] }), expectation);
        assert.equal(gone.length - goneBefore, 0, `${expectation}: the request behind reached no route`);
        assert.deepEqual(answered.slice(answeredBefore).map((a) => a.status), [400], `${expectation}: the request behind answered by none`);
    }
    // The control, with its Host: the 100 Continue, then its route's answer (the 417 test asks the same of a request alone).
    const goneBefore = gone.length;
    const asked = rawExchange(server.url, `GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\nExpect: 100-continue\r\nContent-Length: 0\r\n\r\n${next}`);
    t.after(() => asked.socket.destroy());
    assert.deepEqual(statusLines(await bounded(t, asked.closed, 'the connection closed by its last request')), ['100', '200', '204']);
    assert.equal(gone.length - goneBefore, 1, 'the request behind served');
});

test('a path\'s parameter is decoded and held to its grammar, and a template\'s literal segment wins over a parameter; one outside it is 400, an issue of the path', WAITS, async (t: TestContext) => {
    const read = await call(t, 'GET', '/items/item_ab12');
    assert.deepEqual([read.status, read.body], [200, { params: { itemId: 'item_ab12' }, query: {}, fields: null }]);
    assert.deepEqual((await call(t, 'GET', '/items/item%5Fab12')).body, { params: { itemId: 'item_ab12' }, query: {}, fields: null }, 'decoded, then held');
    assert.deepEqual((await call(t, 'GET', '/items/mine')).body, { mine: true }, 'the literal segment');
    const before = seen.length;
    for (const path of ['/items/item_AB12', '/items/item_ab123', '/items/%E0%A4%A', '/items/item_ab1%00']) {
        const reply = await call(t, 'GET', path);
        assert.deepEqual([reply.status, reply.body], [400, refusal('invalid_request', { issues: [{ in: 'path', name: 'itemId', code: 'malformed_parameter' }] })], path);
    }
    assert.equal((await call(t, 'GET', '/items/')).status, 404, 'an empty segment is no parameter');
    assert.equal(seen.length, before, 'the route never called');
});

test('the query: its parameters the operation\'s, each once and within its grammar, within its bound; fields among the operation\'s own', WAITS, async (t: TestContext) => {
    const read = await call(t, 'GET', '/items/item_ab12?limit=20&fields=size,name,size');
    assert.deepEqual(read.body, { params: { itemId: 'item_ab12' }, query: { limit: '20', fields: 'size,name,size' }, fields: ['size', 'name'] });
    const before = seen.length;
    const refused = async (query: string) => {
        const reply = await call(t, 'GET', `/items/item_ab12?${query}`);
        assert.equal(reply.status, 400, query);
        return (reply.body as { issues: unknown[] }).issues;
    };
    const unknown = (position: number) => ({ in: 'query', name: '', code: 'unknown_parameter', position, message: `the query's pair at place ${position}, from 0, names no parameter of the operation` }) as const;
    // A name the operation does not declare is the request's text, whatever its shape -- ours, a credential pasted in the wrong place, any
    // script --: named by its pair's place alone.
    assert.deepEqual(await refused('limit=20&page=2'), [unknown(1)]);
    for (const query of [`gbs_${'A'.repeat(43)}=1`, 'eyJhbGciOiJSUzI1NiJ9.e30.c2ln=1', `${'n'.repeat(33)}=1`, 'p%C3%A1ge=1', 'x=1']) {
        assert.deepEqual(await refused(query), [unknown(0)], query);
    }
    assert.deepEqual(await refused('limit=20&limit=21'), [{ in: 'query', name: 'limit', code: 'repeated_parameter' }]);
    assert.deepEqual(await refused('limit=twenty'), [{ in: 'query', name: 'limit', code: 'malformed_parameter' }]);
    assert.deepEqual(await refused('fields=name,price'), [{ in: 'query', name: 'fields', code: 'unknown_field' }]);
    assert.deepEqual(await refused('fields=name,,size'), [{ in: 'query', name: 'fields', code: 'malformed_parameter' }]);
    assert.deepEqual(await refused(`limit=1&x=${'a'.repeat(MAX_QUERY_BYTES)}`), [{ in: 'query', name: '', code: 'query_too_long' }]);
    assert.deepEqual(await refused('page=1&limit=x&limit=2'), [unknown(0), { in: 'query', name: 'limit', code: 'malformed_parameter' }], 'every issue, in the order met');
    assert.deepEqual((await call(t, 'POST', '/echo?limit=1', { headers: json, body: '{}' })).body,
        refusal('invalid_request', { issues: [unknown(0)] }), 'a route that declares no query takes none, a name another route declares among them');
    assert.equal(seen.length, before, 'the route never called');
});

// @lesson -- red with a parameter's grammar compiled from its schema's pattern alone: the page's ?limit, an integer 1 to 100, and
// the dry run's ?dryRun, a boolean, held nowhere -- ?limit=0 reading a false last page, ?limit=abc answered 500, ?limit=101 taken,
// and ?dryRun=1 writing.
test('a query\'s parameter is held to its declared schema whole -- an integer\'s decimal digits within its bounds, a boolean\'s true or false, a string\'s length in characters --; one outside it is 400, an issue of the query, before the route', WAITS, async (t: TestContext) => {
    const read = await call(t, 'GET', '/pages?limit=1&offset=0&dryRun=false&cursor=abcdefgh');
    assert.deepEqual([read.status, read.body], [200, { query: { limit: '1', offset: '0', dryRun: 'false', cursor: 'abcdefgh' } }]);
    // Each bound taken; the largest integer a number holds exactly; a length in characters, as JSON Schema counts it: eight
    // emoji are sixteen units of UTF-16.
    for (const query of ['', 'limit=100', 'offset=9007199254740991', 'dryRun=true', 'cursor=', `cursor=${encodeURIComponent('\u{1F600}'.repeat(8))}`]) {
        const reply = await call(t, 'GET', `/pages?${query}`);
        assert.equal(reply.status, 200, query);
    }
    const before = seen.length;
    const refused = async (name: string, value: string) => {
        const reply = await call(t, 'GET', `/pages?${name}=${encodeURIComponent(value)}`);
        assert.deepEqual([reply.status, reply.body], [400, refusal('invalid_request', { issues: [{ in: 'query', name, code: 'malformed_parameter' }] })], `${name}=${value}`);
    };
    // Outside its bounds; no integer; an integer in another form than its decimal digits; one past what a number holds exactly.
    for (const limit of ['0', '-1', '101', 'abc', '1.5', '', ' 1', '+1', '01', '1e1', '0x1', '-0', '1,2']) await refused('limit', limit);
    for (const offset of ['-1', '9007199254740992', '9007199254740993', '1'.repeat(400)]) await refused('offset', offset);
    for (const dryRun of ['1', '0', 'TRUE', 'True', 'yes', 'no', '', 'true ']) await refused('dryRun', dryRun);
    for (const cursor of ['abcdefghi', '\u{1F600}'.repeat(9)]) await refused('cursor', cursor);
    assert.equal(seen.length, before, 'the route never called');
});

test('a path\'s or a query\'s parameter whose declared schema the boundary cannot hold is refused at construction, and so is a query\'s parameter declared required: none is served unchecked', () => {
    const handle = async () => ({ status: 204 });
    const listener = (parameters: readonly SyntheticParameter[], path = '/ones') => () => createRequestListener({
        plane: 'core', handlers: { one: { bodyLimitBytes: 0, handle } }, surface: syntheticSurface([{ operationId: 'one', method: 'GET', path, parameters }]),
    });
    const query = (schema: Json, required?: boolean) => listener([{ name: 'q', in: 'query', schema, ...(required === undefined ? {} : { required }) }]);
    // A type it does not hold; a keyword it does not read, of the type or of another; one it reads, of a value it cannot.
    const refused: Array<[Json, RegExp]> = [
        [{}, /one: the query parameter q is of type none, which the boundary does not hold/],
        [{ type: 'number' }, /is of type number,/],
        [{ type: 'array', items: { type: 'string' } }, /is of type array,/],
        [{ type: ['string', 'null'] }, /is of type \["string","null"\],/],
        [{ type: 'string', enum: ['a'] }, /one: the query parameter q declares enum, which the boundary does not hold of a string$/],
        [{ type: 'string', format: 'date-time' }, /declares format,/],
        [{ type: 'integer', exclusiveMinimum: 0 }, /declares exclusiveMinimum,/],
        [{ type: 'integer', multipleOf: 5 }, /declares multipleOf,/],
        [{ type: 'integer', pattern: '^1$' }, /declares pattern, which the boundary does not hold of an integer$/],
        [{ type: 'boolean', const: true }, /declares const,/],
        [{ type: 'string', pattern: 1 }, /one: the query parameter q declares pattern 1, which the boundary cannot hold$/],
        [{ type: 'string', maxLength: -1 }, /declares maxLength -1,/],
        [{ type: 'string', minLength: 1.5 }, /declares minLength 1.5,/],
        [{ type: 'integer', minimum: '1' }, /declares minimum "1",/],
    ];
    for (const [schema, why] of refused) assert.throws(query(schema), why, JSON.stringify(schema));
    assert.throws(query({ type: 'string' }, true), /one: the query parameter q is required, which the boundary does not hold/);
    assert.throws(listener([{ name: 'oneId', in: 'path', schema: { type: 'string', format: 'uuid' } }], '/ones/{oneId}'), /one: the path parameter oneId declares format,/,
        'a path\'s parameter as well');
    // What it holds, with what says nothing of a value, it takes; and a header's is its route's to read.
    const held: Json[] = [{ type: 'string' }, { type: 'string', pattern: '^a+$', minLength: 1, maxLength: 2, title: 'A', description: 'As.' },
        { type: 'integer' }, { type: 'integer', minimum: 1, maximum: 100, default: 25 }, { type: 'boolean', default: false, examples: [true] }];
    for (const schema of held) assert.doesNotThrow(query(schema), JSON.stringify(schema));
    assert.doesNotThrow(listener([{ name: 'X-Count', in: 'header', schema: { type: 'number', multipleOf: 2 } }]));
});

test('a refusal a route answers that is no problem of the table is the boundary\'s 500: a bare { error }, a code out of the table, another status, a member the Problem does not name or of another type, bytes beside a problem, a body whose JSON is another', WAITS, async (t: TestContext) => {
    for (const kind of ['error', 'unknown', 'status', 'member', 'bytes', 'tojson', 'issues', 'detail']) {
        const reply = await call(t, 'POST', '/legacy', { headers: { 'x-kind': kind } });
        assert.deepEqual([reply.status, reply.body], [500, refusal('internal')], kind);
        assert.equal(answered.at(-1)?.outcome?.failure, 'not_a_problem', kind);
    }
    // A body another at its second reading: what is written is the reading that was held to the table, and nothing else.
    for (const kind of ['getter', 'proxy']) {
        const reply = await call(t, 'POST', '/legacy', { headers: { 'x-kind': kind } });
        assert.deepEqual([reply.status, reply.body], [400, refusal('invalid_request')], kind);
    }
    const control = await call(t, 'POST', '/legacy');
    assert.deepEqual([control.status, control.body], [400, refusal('invalid_request')], 'the control: a problem of the table, as it is');
});

// @lesson -- red with problems on the wire carrying no step (packages/surface/src/problems.ts, problemOf): a caller of the REST surface with
// no client read a refusal's code, its action and whether to ask again, and what to do next nowhere.
test('@lesson every refusal of the core carries its code\'s step, read by its code from the table: each code\'s body as its one maker makes it, the boundary\'s own and a route\'s on the wire; a route\'s saying another code\'s step, or none, is the boundary\'s 500, and the suites\' check refuses it', WAITS, async (t: TestContext) => {
    for (const code of Object.keys(PROBLEMS) as ProblemCode[]) assert.equal(problem(code).body.nextStep, PROBLEMS[code].nextStep, code);
    const unrouted = await call(t, 'GET', '/TEST-no-route');
    assert.deepEqual([unrouted.status, (unrouted.body as { nextStep?: unknown }).nextStep], [404, PROBLEMS.not_found.nextStep], 'the boundary\'s own');
    const routed = await call(t, 'POST', '/legacy');
    assert.deepEqual([routed.status, (routed.body as { nextStep?: unknown }).nextStep], [400, PROBLEMS.invalid_request.nextStep], 'a route\'s');
    for (const kind of ['step', 'stepless']) {
        const reply = await call(t, 'POST', '/legacy', { headers: { 'x-kind': kind } });
        assert.deepEqual([reply.status, reply.body], [500, refusal('internal')], kind);
        assert.equal(answered.at(-1)?.outcome?.failure, 'not_a_problem', kind);
    }
    const checked = (body: Record<string, unknown>) => () => checkRefusal('GET', '/v1/openapi.json', 404, 'application/problem+json', body);
    assert.doesNotThrow(checked(refusal('not_found')), 'the control');
    assert.throws(checked({ ...refusal('not_found'), nextStep: PROBLEMS.internal.nextStep }), /nextStep/u);
});

test('a target opening with two slashes names no path of this server\'s, though a URL parser would read the rest as one', WAITS, async (t: TestContext) => {
    const raw = await new Promise<string>((resolve, reject) => {
        const { hostname, port } = new URL(server.url);
        const socket = connect(Number(port), hostname, () => socket.end('POST //evil.example/echo HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'));
        let out = '';
        socket.on('data', (d) => { out += d.toString('latin1'); });
        socket.on('error', reject);
        socket.on('close', () => resolve(out.split('\r\n')[0]));
    });
    assert.match(raw, /^HTTP\/1\.1 404 /);
});

test('the body: JSON in UTF-8, within the route\'s bound; past it 413, of another type 415, malformed or not UTF-8 400, empty none', WAITS, async (t: TestContext) => {
    assert.equal((await call(t, 'POST', '/echo', { headers: json, body: 'x'.repeat(65) })).status, 413, 'by its Content-Length');
    // Without a Content-Length, sent in chunks: counted as it arrives.
    const chunked = await fetch(`${server.url}/echo`, {
        method: 'POST', headers: json, duplex: 'half', signal: t.signal,
        body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('[' + '1,'.repeat(40))); c.enqueue(new TextEncoder().encode('1]')); c.close(); } }),
    } as RequestInit);
    assert.equal(chunked.status, 413);
    assert.equal((await call(t, 'POST', '/echo', { headers: { 'content-type': 'text/plain' }, body: 'hello' })).status, 415);
    assert.equal((await call(t, 'POST', '/echo', { headers: { 'content-type': 'application/json; charset=latin1' }, body: '{}' })).status, 415);
    assert.equal((await call(t, 'POST', '/echo', { headers: { 'content-type': 'application/json; charset=UTF-8' }, body: '{}' })).status, 200);
    assert.deepEqual((await call(t, 'POST', '/echo', { headers: json, body: '{"a":' })).body, refusal('malformed_body'));
    assert.deepEqual((await call(t, 'POST', '/echo', { headers: json, body: Buffer.from([0x7b, 0x22, 0xc3, 0x22, 0x3a, 0x31, 0x7d]) })).body, refusal('malformed_body'), 'not UTF-8');
    assert.deepEqual((await call(t, 'POST', '/echo')).body, { body: null }, 'an empty body is none, whatever its type');
});

test('a route that reads a body bounds its structure, or the listener refuses it at its construction', () => {
    const handle = async () => ({ status: 204 });
    const x = syntheticSurface([{ operationId: 'x', method: 'POST', path: '/x' }]);
    assert.throws(() => createRequestListener({ plane: 'core', surface: x, handlers: { x: { bodyLimitBytes: 10, handle } } }), /POST \/x reads a body and bounds no structure/);
    assert.doesNotThrow(() => createRequestListener({ plane: 'core', surface: x, handlers: { x: { bodyLimitBytes: 0, handle } } }), 'one that reads none');
});

// @lesson -- red with every body within its route's bytes parsed before anything can refuse it: a parse within 10 MB exhausts a
// heap of 256 MiB before any credential is read.
test('a body past its route\'s structure is 400 body_too_complex, counted on its bytes before they are decoded or parsed, at the first bound it passes; one within it is read', WAITS, async (t: TestContext) => {
    const before = seen.length;
    const cases: Array<[string, string | Buffer, string]> = [
        ['five deep', '[[[[[1]]]]]', 'depth'],
        ['a hundred and one values', `[${Array.from({ length: 100 }, () => '0').join(',')}]`, 'values'],
        ['eleven keys', `{${Array.from({ length: 11 }, (_, i) => `"k${i}":0`).join(',')}}`, 'keys'],
        // Malformed, or not UTF-8: counted all the same, and refused for its structure before it is decoded or parsed.
        ['five deep and never closed', '[[[[[', 'depth'],
        ['five deep and not UTF-8', Buffer.concat([Buffer.from('[[[[["'), Buffer.from([0xc3]), Buffer.from('"]]]]]')]), 'depth'],
    ];
    for (const [what, body, bound] of cases) {
        const reply = await call(t, 'POST', '/budget', { headers: json, body });
        assert.deepEqual([reply.status, reply.body], [400, refusal('body_too_complex')], what);
        assert.deepEqual(answered.at(-1)?.outcome, { refusal: 'body_too_complex', bound }, what);
    }
    assert.equal(seen.length, before, 'the route never called');
    // Within it, at each bound: read; and what a string holds counts nothing.
    for (const body of ['[[[[1]]]]', `[${Array.from({ length: 99 }, () => '0').join(',')}]`, `{${Array.from({ length: 10 }, (_, i) => `"k${i}":0`).join(',')}}`,
        JSON.stringify(['[[[[[[[[', ',,,,::::{{{{', '\\"[[[[', '\u00e9[\u{1F600}[']), JSON.stringify({ 'a"[b': ':[,', '\\': '\\\\"' })]) {
        const reply = await call(t, 'POST', '/budget', { headers: json, body });
        assert.deepEqual([reply.status, reply.body], [200, { reached: true }], body);
    }
    // Not UTF-8 within the structure: refused by its decoding, whatever its count.
    assert.deepEqual((await call(t, 'POST', '/budget', { headers: json, body: Buffer.from([0x5b, 0x22, 0xc3, 0x22, 0x5d]) })).body, refusal('malformed_body'));
});

/** The status of every answer a raw exchange read, in order: an answer's status line follows the body before it, no line break between. */
const statusLines = (out: string) => [...out.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((match) => match[1]);

test('a route that refuses from its headers alone answers before its body is read: the body neither waited for, buffered nor parsed, and the connection reads its next request where that body ends', WAITS, async (t: TestContext) => {
    const before = seen.length;
    // The body never comes whole: the 401 does not wait for it, and comes before the deadline, which this suite never fires.
    const waiting = rawExchange(server.url, 'POST /session HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n[[[[');
    t.after(() => waiting.socket.destroy());
    let first = '';
    waiting.socket.on('data', (d) => { first += d.toString('latin1'); });
    await polled(t, () => /\r\n\r\n/.test(first), 'the 401 before the body');
    assert.match(first, /^HTTP\/1\.1 401 /);
    waiting.socket.destroy();
    // A body that holds, to the byte, another request -- one this server would answer 405 --, then a request of the
    // connection's own: the parser reads the body as the first's, by its length, and the second where it ends.
    const smuggled = 'GET /echo HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n';
    const pipelined = rawExchange(server.url, [
        `POST /session HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${smuggled.length}\r\n\r\n${smuggled}`,
        'DELETE /echo HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n',
    ].join(''));
    assert.deepEqual(statusLines(await bounded(t, pipelined.closed, 'the pipelined answers')), ['401', '204'], 'the body\'s request never answered');
    assert.equal(seen.length, before, 'the route never called');
    // The control: a bearer of a session's shape, and the body is read and handed to the route.
    const shaped = await call(t, 'POST', '/session', { headers: { ...json, authorization: `Bearer gbs_${'A'.repeat(43)}` }, body: '{"a":1}' });
    assert.deepEqual([shaped.status, shaped.body], [200, { reached: true }]);
    assert.deepEqual(seen.at(-1)?.body, { a: 1 });
});

// @lesson -- red with the close of a chunked body past the bound taken out: Node's keep-alive closes the connection some 6 s later,
// which a test waiting 20 s for the close cannot tell from 7 ms. On a server whose own bounds outlast the test, only the route's
// bound closes the connection in time.
test('a body unread for its refusal closes its connection when it passes the route\'s bound -- declared past it, once the answer is out; sent in chunks, as it passes it --, and one within the bound leaves the connection to its next request', WAITS, async (t) => {
    // Node's keep-alive, its socket's idleness and a request's receipt, each past the test's own bound.
    const lasting = await startHttpServer(createRequestListener({ plane: 'core', surface, handlers, timer }), {
        port: 0, bounds: { keepAliveTimeoutMs: 600_000, socketIdleTimeoutMs: 600_000, headersTimeoutMs: 600_000, requestTimeoutMs: 600_000 + REQUEST_DEADLINE_MS },
    });
    const sockets: Array<ReturnType<typeof rawExchange>['socket']> = [];
    t.after(async () => {
        for (const socket of sockets) socket.destroy();
        await lasting.close();
    });
    const exchange = (bytes: string) => {
        const opened = rawExchange(lasting.url, bytes);
        sockets.push(opened.socket);
        return opened;
    };
    const before = seen.length;
    // Declared past the bound: answered, and its connection closed once the answer is out.
    const declared = exchange('POST /session HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1025\r\n\r\n{');
    const closedOut = await bounded(t, declared.closed, 'the declared connection closed');
    assert.deepEqual(statusLines(closedOut), ['401']);
    assert.match(closedOut, /\r\nconnection: close\r\n/i);
    // Sent in chunks past the bound, never ended: the connection closed as the body passes the bound.
    const chunked = exchange(`POST /session HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n${(2_000).toString(16)}\r\n${'0'.repeat(2_000)}\r\n`);
    assert.deepEqual(statusLines(await bounded(t, chunked.closed, 'the chunked connection closed at the bound')), ['401']);
    // The control: in chunks within the bound, ended, then a request of the connection's own -- the body discarded, the
    // next request answered on a connection nothing else closed.
    const within = exchange(`POST /session HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n${(1_000).toString(16)}\r\n${'0'.repeat(1_000)}\r\n0\r\n\r\n`
        + 'DELETE /echo HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    assert.deepEqual(statusLines(await bounded(t, within.closed, 'the connection closed by its last request')), ['401', '204']);
    assert.equal(seen.length, before, 'the route never called');
});

// @lesson -- red with a client that expects 100-continue refused without its body asked for: Node closes the connection with the
// body still coming from a client that does not wait, and 22 to 28 of 40 such clients read no answer. So the body its 401
// refuses is asked for all the same, and discarded as it comes.
test('a client that waits to be asked for its body is asked, as Node asks every one: refused, its body discarded as it comes, its answer read, and the connection reads its next request', WAITS, async (t: TestContext) => {
    const before = seen.length;
    const { hostname, port } = new URL(server.url);
    let out = '';
    const socket = connect(Number(port), hostname, () => socket.write(
        'POST /session HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 7\r\nExpect: 100-continue\r\n\r\n'));
    t.after(() => socket.destroy());
    socket.on('data', (d) => { out += d.toString('latin1'); });
    socket.on('error', () => {});
    // No bearer of a session's shape: asked for its body all the same, and the 401 written before it comes.
    await polled(t, () => /^HTTP\/1\.1 100 Continue\r\n\r\nHTTP\/1\.1 401 /.test(out), 'the 100, then the 401');
    // The body comes, then a request of the connection's own: the body discarded, the next request answered.
    socket.write('{"a":1}DELETE /echo HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    await bounded(t, new Promise<void>((resolve) => { socket.on('close', () => resolve()); }), 'the connection closed by its last request');
    assert.deepEqual(statusLines(out), ['100', '401', '204']);
    assert.equal(seen.length, before, 'the route never called');
});

// @lesson -- red with an Expect other than 100-continue answered by Node itself, 417 and bare -- no problem, no code, neither
// no-store nor nosniff --, the listener never told, past the table every refusal is of.
test('an Expect other than 100-continue is 417 expectation_failed, a problem of the table, before any route, whatever the path; 100-continue is asked for, and served', WAITS, async (t: TestContext) => {
    const before = seen.length;
    for (const [path, expectation] of [['/items/item_ab12', 'unsupported'], ['/nowhere', 'unsupported'], ['/echo', 'x-made-up=1'], ['/items/item_ab12', '100-continued']]) {
        const exchange = rawExchange(server.url, `GET ${path} HTTP/1.1\r\nHost: x\r\nExpect: ${expectation}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
        t.after(() => exchange.socket.destroy());
        const out = await bounded(t, exchange.closed, `${path}, ${expectation}: the answer`);
        const [head, body] = out.split('\r\n\r\n');
        assert.deepEqual(statusLines(out), ['417'], `${path}, ${expectation}`);
        assert.match(head, /\r\ncontent-type: application\/problem\+json\r\n/i);
        assert.match(head, /\r\ncache-control: no-store\r\n/i);
        assert.match(head, /\r\nx-content-type-options: nosniff\r\n/i);
        assert.deepEqual(JSON.parse(body), refusal('expectation_failed'), `${path}, ${expectation}`);
        assert.deepEqual(answered.at(-1), { method: 'GET', path, status: 417 });
    }
    // OPTIONS and HEAD as well: the expectation is answered before the method is looked at.
    for (const method of ['OPTIONS', 'HEAD']) {
        const exchange = rawExchange(server.url, `${method} /items/item_ab12 HTTP/1.1\r\nHost: x\r\nExpect: unsupported\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
        t.after(() => exchange.socket.destroy());
        const out = await bounded(t, exchange.closed, `${method}: the answer`);
        assert.deepEqual(statusLines(out), ['417'], method);
        assert.match(out, /\r\ncontent-type: application\/problem\+json\r\n/i, method);
        if (method === 'OPTIONS') assert.deepEqual(JSON.parse(out.split('\r\n\r\n')[1]), refusal('expectation_failed'));
    }
    assert.equal(seen.length, before, 'no route called');
    // The control: the same request expecting 100-continue is asked for its body, and served by its route.
    const asked = rawExchange(server.url, 'GET /items/item_ab12 HTTP/1.1\r\nHost: x\r\nExpect: 100-continue\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    t.after(() => asked.socket.destroy());
    assert.deepEqual(statusLines(await bounded(t, asked.closed, '100-continue: the answers')), ['100', '200']);
    assert.equal(seen.length, before + 1, 'its route called');
});

test('text no row can hold, anywhere in the body, a key or a value, is 400 before the route is called', WAITS, async (t: TestContext) => {
    const before = seen.length;
    const NUL = String.fromCharCode(0);
    for (const body of [JSON.stringify({ a: `x${NUL}` }), JSON.stringify({ [`k${NUL}`]: 1 }), JSON.stringify([{ deep: ['\ud800'] }])]) {
        const reply = await call(t, 'POST', '/echo', { headers: json, body });
        assert.deepEqual([reply.status, reply.body], [400, refusal('unstorable_text')], body);
    }
    assert.equal(seen.length, before, 'the route never saw them');
});

// @lesson -- red with a recursive walk of the body: it overflows the call stack at 7 kB of brackets, in a stream's listener, and
// the throw ends the process before any credential is read.
test('a body nested a million deep is walked to its bottom, a NUL there refused, and the process answers the next request', WAITS, async (t: TestContext) => {
    const depth = 1_000_000;
    const nested = (inner: string) => '['.repeat(depth) + inner + ']'.repeat(depth);
    const deep = await call(t, 'POST', '/deep', { headers: json, body: nested('"plain"') });
    assert.deepEqual([deep.status, deep.body], [200, { read: true }]);
    const NUL = String.fromCharCode(0);
    const refused = await call(t, 'POST', '/deep', { headers: json, body: nested(JSON.stringify(`x${NUL}`)) });
    assert.deepEqual([refused.status, refused.body], [400, refusal('unstorable_text')]);
    const keyed = await call(t, 'POST', '/deep', { headers: json, body: '{"a":'.repeat(200_000) + `{${JSON.stringify(`k${NUL}`)}:1}` + '}'.repeat(200_000) });
    assert.deepEqual([keyed.status, keyed.body], [400, refusal('unstorable_text')], 'a key at the bottom of objects');
    assert.equal((await call(t, 'POST', '/echo', { headers: json, body: '{}' })).status, 200);
});

test('every answer the listener writes is no-store and nosniff; a JSON body says so, and a refusal\'s is application/problem+json', WAITS, async (t: TestContext) => {
    for (const reply of [await call(t, 'POST', '/echo', { headers: json, body: '{}' }), await call(t, 'POST', '/nowhere'), await call(t, 'DELETE', '/echo'), await call(t, 'OPTIONS', '/echo')]) {
        assert.equal(reply.headers.get('cache-control'), 'no-store');
        assert.equal(reply.headers.get('x-content-type-options'), 'nosniff');
    }
    assert.equal((await call(t, 'POST', '/echo', { headers: json, body: '{}' })).headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal((await call(t, 'POST', '/nowhere')).headers.get('content-type'), 'application/problem+json');
});

test('the deadline: armed when the request arrives, it aborts the route\'s signal with DeadlineExceeded, and the answer is the deadline\'s 503 whatever the route made of it', WAITS, async (t: TestContext) => {
    const called = nextSeen();
    const pending = call(t, 'POST', '/waits');
    const { signal } = await bounded(t, called, 'the route to be called');
    await bounded(t, timer.whenArmed(), 'the deadline to be armed');
    assert.equal(signal?.aborted, false);
    timer.fireAll();
    const reply = await bounded(t, pending, 'the answer');
    assert.deepEqual([reply.status, reply.body, reply.headers.get('retry-after')], [503, refusal('deadline_exceeded'), '5']);
    assert.ok(signal?.reason instanceof DeadlineExceeded);
    assert.deepEqual(answered.at(-1), { method: 'POST', path: '/waits', status: 503, outcome: { deadline: 'passed' } });
    assert.equal(timer.armed(), 0, 'nothing left armed once answered');
});

// @lesson -- red with the deadline armed once the body has been read, so that a body that never finishes arms nothing: a request
// with a deadline of 20 ms has no answer 104 ms later, and only Node's 300 s would end it.
test('a body that has not arrived by the deadline is 408, its connection closed, and the route never called', { timeout: 20_000 }, async (t) => {
    const before = seen.length;
    const armed = timer.armed();
    const exchange = rawExchange(server.url, 'POST /echo HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 40\r\n\r\n{"a":');
    try {
        // Turned on the boundary's word, and stopped with the test: a turn left looping past it would keep the file alive.
        await bounded(t, (async () => {
            while (timer.armed() === armed && !t.signal.aborted) await timer.whenArmed().then(() => new Promise((r) => setImmediate(r)));
        })(), 'the request\'s deadline');
        assert.equal(timer.fireAll(), 1, 'the deadline, armed while the body was coming');
        const out = await bounded(t, exchange.closed, 'the server to close the connection');
        assert.match(out, /^HTTP\/1\.1 408 /);
        assert.match(out, /\r\nconnection: close\r\n/i);
        assert.deepEqual(JSON.parse(out.split('\r\n\r\n')[1]), refusal('request_timeout'));
        assert.match(out, /\r\ncontent-type: application\/problem\+json\r\n/i);
        assert.equal(seen.length, before, 'the route was never called');
        assert.deepEqual(answered.at(-1), { method: 'POST', path: '/echo', status: 408, outcome: { deadline: 'body_not_received' } });
        assert.equal(timer.armed(), armed, 'nothing left armed once answered');
    } finally {
        exchange.socket.destroy();
    }
});

test('the server runs under bounds of its own, set and not left to Node\'s defaults; past one, Node answers itself and closes', { timeout: 20_000 }, async (t) => {
    assert.deepEqual(server.bounds, SERVER_BOUNDS);
    assert.ok(SERVER_BOUNDS.requestTimeoutMs >= SERVER_BOUNDS.headersTimeoutMs + REQUEST_DEADLINE_MS, 'the deadline answers a body\'s receipt first');
    assert.ok(SERVER_BOUNDS.socketIdleTimeoutMs > REQUEST_DEADLINE_MS + 1_000, 'a socket silent while its route works is not cut');
    // Node's own clock, with short bounds: half a request's headers, then nothing.
    const short = await startHttpServer(createRequestListener({ plane: 'core', surface, handlers, timer }), { port: 0, bounds: { headersTimeoutMs: 100, requestTimeoutMs: 200, checkIntervalMs: 20 } });
    try {
        const exchange = rawExchange(short.url, 'POST /echo HTTP/1.1\r\nHost: x\r\n');
        const out = await bounded(t, exchange.closed, 'Node to close a connection whose headers never came');
        assert.match(out, /^HTTP\/1\.1 408 /);
    } finally {
        await short.close();
    }
});

test('a route that does not end at its deadline: the boundary answers alone once the grace is over, and the route\'s late answer is dropped', WAITS, async (t: TestContext) => {
    const pending = call(t, 'POST', '/ignores');
    await bounded(t, timer.whenArmed(), 'the deadline to be armed');
    assert.equal(timer.fireAll(), 1, 'the deadline');
    assert.equal(timer.fireAll(), 1, 'its grace');
    const reply = await bounded(t, pending, 'the answer');
    assert.deepEqual([reply.status, reply.body], [503, refusal('deadline_exceeded')]);
    assert.deepEqual(answered.at(-1)?.outcome, { deadline: 'route_did_not_end' });
    release?.();
});

test('a route that throws is 500 with nothing of its error on the wire; its outcome names the error\'s kind alone', WAITS, async (t: TestContext) => {
    const reply = await call(t, 'POST', '/throws');
    assert.deepEqual([reply.status, reply.body], [500, refusal('internal')]);
    assert.deepEqual(answered.at(-1)?.outcome, { thrown: 'RangeError' });
});

test('a client that goes away before its answer ends what its route started: the signal aborts with RequestAbandoned', WAITS, async (t: TestContext) => {
    const called = nextSeen();
    const { hostname, port } = new URL(server.url);
    const socket = connect(Number(port), hostname, () => socket.write('POST /waits HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n'));
    const { signal } = await bounded(t, called, 'the route to be called');
    socket.destroy();
    await bounded(t, abortOf(signal), 'the route\'s signal to abort');
    assert.ok(signal.reason instanceof RequestAbandoned);
    timer.fireAll();
});

test('a statement\'s bound on the server is the request\'s deadline: a statement starts after its request\'s body was read, so the bound never ends one first', () => {
    assert.equal(STATEMENT_POLICY.statementTimeoutMs, REQUEST_DEADLINE_MS);
});

test('the server starts in a process whose zone is UTC and refuses any other, before it listens', () => {
    const module = pathToFileURL(new URL('./server.ts', import.meta.url).pathname).href;
    const script = `import { startHttpServer, createRequestListener } from ${JSON.stringify(module)};
        const surface = { operations: [], components: { schemas: { Problem: { properties: {} } } } };
        try { const s = await startHttpServer(createRequestListener({ plane: 'core', surface, handlers: {} }), { port: 0 }); await s.close(); console.log('started'); }
        catch (e) { console.log(e.name + ': ' + e.zone); }`;
    const env = (tz: string) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('NODE_'))), TZ: tz });
    const flags = ['--disable-warning=ExperimentalWarning', '--input-type=module', '--eval', script];
    for (const [tz, expected] of [['UTC', 'started'], ['Etc/UTC', 'started'], ['Europe/Rome', 'ProcessZoneRefused: Europe/Rome'], ['America/New_York', 'ProcessZoneRefused: America/New_York']] as const) {
        const run = spawnSync(process.execPath, flags, { encoding: 'utf8', env: env(tz), timeout: 60_000 });
        assert.equal(run.stdout.trim(), expected, `${tz}: ${run.stderr}`);
    }
    assert.equal(new ProcessZoneRefused('Europe/Rome').name, 'ProcessZoneRefused');
});

// ------------------------------------------------------------------------------------------------ the central logger

/** One word of a query, in lower case: what a check of a code's shape alone would let through. */
const QUERY = 'merger';
const JOB = `job_${'ab'.repeat(16)}`;
const KEY = `key_${'cd'.repeat(12)}`;

/** A listener of operations the core declares, with a logger on a sink this suite reads and a clock it moves. */
async function loggedServer(t: TestContext) {
    let instant = 1_000;
    const clock = () => instant;
    const lines: Array<Record<string, unknown>> = [];
    const waiting: Array<() => void> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); for (const resolve of waiting.splice(0)) resolve(); } }, now: () => 1_761_739_200_000 });
    const linesSurface = syntheticSurface([
        { operationId: 'getJob', method: 'GET', path: '/lines/ok' },
        { operationId: 'createSession', method: 'POST', path: '/lines/body' },
        { operationId: 'deleteCurrentSession', method: 'POST', path: '/lines/waits' },
        { operationId: 'getCurrentCredential', method: 'GET', path: '/lines/throws' },
        { operationId: 'getSurface', method: 'GET', path: '/lines/text' },
        { operationId: 'listApps', method: 'GET', path: '/lines/closes' },
        { operationId: 'listSpaces', method: 'GET', path: '/lines/told' },
    ]);
    // What the route of /lines/told answers with: the key it found, where a key calls, and its outcome.
    const told: { key: string | null; outcome: Readonly<Record<string, unknown>> } = { key: null, outcome: {} };
    const waitsCalled: Array<(request: RouteRequest) => void> = [];
    const linesHandlers: Record<string, Handler> = {
        getJob: { bodyLimitBytes: 0, async handle() { instant += 7; return { status: 200, body: { ok: true }, outcome: { jobId: JOB, state: 'queued' } }; } },
        createSession: { bodyLimitBytes: 64, bodyStructure: ROOMY, async handle() { return { status: 200, body: { read: true } }; } },
        deleteCurrentSession: {
            bodyLimitBytes: 0,
            handle: (request) => new Promise((resolve) => {
                for (const told of waitsCalled.splice(0)) told(request);
                request.signal.addEventListener('abort', () => { instant += 3; resolve({ status: 200, body: { ended: true }, outcome: { revoked: false } }); }, { once: true });
            }),
        },
        getCurrentCredential: { bodyLimitBytes: 0, async handle() { throw new RangeError(`a defect, with ${QUERY} in its message`); } },
        getSurface: { bodyLimitBytes: 0, async handle() { return { status: 200, body: {}, outcome: { refusal: QUERY, [QUERY]: true, kind: 'session' } }; } },
        listApps: { bodyLimitBytes: 0, async handle() { return { status: 200, headers: { connection: 'close' }, body: { closes: true } }; } },
        listSpaces: { bodyLimitBytes: 0, async handle({ calledWith }) { if (told.key !== null) calledWith?.(told.key); return { status: 200, body: { told: true }, outcome: told.outcome }; } },
    };
    const own = await startHttpServer(createRequestListener({ plane: 'core', surface: linesSurface, handlers: linesHandlers, timer, log: { logger, clock } }), { port: 0 });
    t.after(() => own.close());
    const next = (count: number) => bounded(t, (async () => { while (lines.length < count) await new Promise<void>((resolve) => { waiting.push(resolve); }); })(), `line ${count}`);
    const waitsCall = () => new Promise<RouteRequest>((resolve) => { waitsCalled.push(resolve); });
    return { url: own.url, lines, logger, next, waitsCall, told };
}

/** A line's fields, its trace id and its timestamp aside. */
const fieldsOf = (line: Record<string, unknown>) => {
    const { 'logging.googleapis.com/trace': trace, timestamp, ...rest } = line;
    void trace; void timestamp;
    return rest;
};

test('each request the listener is handed has one line, its trace id minted at its arrival and its own: never read from a header, and on the wire as the answer\'s request\'s id alone', WAITS, async (t: TestContext) => {
    const { url, lines, next } = await loggedServer(t);
    const sent = 'f'.repeat(32);
    const headers = { 'x-trace-id': sent, traceparent: `00-${sent}-${'1'.repeat(16)}-01`, 'x-cloud-trace-context': `${sent}/1;o=1` };
    const replies = [];
    for (const path of ['/lines/ok', '/lines/ok', '/lines/nowhere']) {
        const response = await fetch(`${url}${path}`, { headers, signal: t.signal });
        replies.push({ headers: [...response.headers].map(([name, value]) => `${name}: ${value}`).join('\n'), body: await response.text() });
    }
    await next(3);
    assert.equal(lines.length, 3, 'one line a request');
    const traces = lines.map((line) => line['logging.googleapis.com/trace'] as string);
    assert.ok(traces.every((trace) => TRACE_ID.test(trace)), traces.join(' '));
    assert.ok(!traces.includes(sent), 'none read from a header');
    assert.equal(new Set(traces).size, 3, 'each its own');
    for (const [at, reply] of replies.entries()) {
        assert.ok(reply.headers.split('\n').includes(`gb-request-id: ${requestIdOf(traces[at]!)}`), `the id of its own line: ${reply.headers}`);
        for (const trace of traces) assert.ok(!reply.headers.includes(trace) && !reply.body.includes(trace.slice(0, 24)), 'the trace whole nowhere, and nothing of it in the body');
    }
    assert.ok(replies.every((reply) => !/trace/i.test(reply.headers)), 'no header of a trace');
});

// @lesson -- red with an answer written with no id (server.ts, write), a refusal of Node's own left to Node (startHttpServer, clientError), or
// its line left out: a client reports a refusal, and nobody finds which request it was.
test('@lesson every answer of the door carries its request\'s id, a success, a refusal and what Node\'s parser refuses alike, each leading to one line of its own status; a request a route has whose connection breaks is answered under its own id, and given no second line', WAITS, async (t: TestContext) => {
    const { url, lines, next, waitsCall } = await loggedServer(t);
    const line = (id: string | undefined) => lines.filter((one) => id !== undefined && /^req_[0-9a-f]{24}$/.test(id) && String(one['logging.googleapis.com/trace']).startsWith(id.slice(4)));
    const post = (fields: readonly string[], body = '') => `POST /lines/body HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Type: application/json\r\n${fields.map((field) => `${field}\r\n`).join('')}\r\n${body}`;
    const get = (path: string, method = 'GET', fields = '') => `${method} ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${fields}\r\n`;
    let count = 0;
    for (const [what, bytes, status] of [
        ['a success', get('/lines/ok'), 200], ['its HEAD', get('/lines/ok', 'HEAD'), 200], ['OPTIONS', get('/lines/ok', 'OPTIONS'), 204], ['no route', get('/lines/nowhere'), 404],
        ['another method', get('/lines/ok', 'PUT'), 405], ['a query no route declares', get('/lines/ok?x=1'), 400], ['an expectation unmet', get('/lines/ok', 'GET', 'Expect: 200-ok\r\n'), 417],
        ['no Host', 'GET /lines/ok HTTP/1.1\r\nConnection: close\r\n\r\n', 400], ['a body too long', post(['Content-Length: 65'], 'x'.repeat(65)), 413], ['a body of no form', post(['Content-Length: 5'], '{"a":'), 400],
        ['a route that throws', get('/lines/throws'), 500],
        ['a head of no form', 'NO HTTP AT ALL\r\n\r\n', 400], ['a header of no form', get('/lines/ok', 'GET', 'X-A: \u0007\r\n'), 400], ['a head past its bound', get('/lines/ok', 'GET', `X-A: ${'a'.repeat(SERVER_BOUNDS.maxHeaderBytes)}\r\n`), 431],
    ] as const) {
        const out = await bounded(t, rawExchange(url, bytes).closed, what);
        assert.deepEqual(statusLines(out), [String(status)], `${what}: ${out}`);
        const ids = [...out.matchAll(/^gb-request-id: (.*)\r$/gimu)].map((found) => found[1]);
        await next(++count);
        assert.deepEqual([ids.length, line(ids[0]).map((one) => one.status)], [1, [status]], `${what}: one id, and one line by it: ${out}`);
    }
    assert.equal(lines.length, count, 'a line a request, and no more');
    // A body that breaks off with its client still reading, and a request of no form behind one whose route works: each written under the id of the request that a route has.
    const broken = rawExchange(url, post(['Content-Length: 40'], '{"a":'));
    broken.socket.once('connect', () => broken.socket.end());
    const behind = waitsCall().then(() => pipelined.socket.write('NO HTTP AT ALL\r\n\r\n'));
    const pipelined = rawExchange(url, 'POST /lines/waits HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n');
    const outs = [await bounded(t, broken.closed, 'the broken body'), await bounded(t, pipelined.closed, 'the request behind')];
    await behind;
    await next(count + 2);
    for (const out of outs) {
        const id = /^gb-request-id: (.*)\r$/imu.exec(out)?.[1];
        assert.deepEqual([statusLines(out), line(id).length], [['400'], 1], out);
        assert.notEqual(line(id)[0]!.operation, 'no_route', 'the line of the request its route has');
    }
    assert.equal(lines.length, count + 2);
});

test('an answer\'s line: its status, its duration from its arrival to its reply\'s write on the clock it is given, its operation or no_route, its plane, its method, that a socket took it, the problem a refusal is and the outcome reduced, at the severity of its status', WAITS, async (t: TestContext) => {
    const { url, lines, next, logger } = await loggedServer(t);
    await fetch(`${url}/lines/ok`, { signal: t.signal }).then((r) => r.text());
    await fetch(`${url}/lines/nowhere`, { signal: t.signal }).then((r) => r.text());
    await fetch(`${url}/lines/ok`, { method: 'DELETE', signal: t.signal }).then((r) => r.text());
    await fetch(`${url}/lines/throws`, { signal: t.signal }).then((r) => r.text());
    await fetch(`${url}/lines/body`, { method: 'POST', headers: json, body: '{"a":', signal: t.signal }).then((r) => r.text());
    await next(5);
    assert.deepEqual(lines.map(fieldsOf), [
        { severity: 'INFO', message: 'http_answered', plane: 'core', operation: 'getJob', method: 'GET', status: 200, durationMs: 7, written: true, outcome: { jobId: JOB, state: 'queued' } },
        { severity: 'WARNING', message: 'http_answered', plane: 'core', operation: 'no_route', method: 'GET', status: 404, durationMs: 0, written: true, problem: 'not_found' },
        { severity: 'WARNING', message: 'http_answered', plane: 'core', operation: 'no_route', method: 'DELETE', status: 405, durationMs: 0, written: true, problem: 'method_not_allowed' },
        { severity: 'ERROR', message: 'http_answered', plane: 'core', operation: 'getCurrentCredential', method: 'GET', status: 500, durationMs: 0, written: true, problem: 'internal', outcome: { thrown: 'RangeError' } },
        { severity: 'WARNING', message: 'http_answered', plane: 'core', operation: 'createSession', method: 'POST', status: 400, durationMs: 0, written: true, problem: 'malformed_body' },
    ]);
    assert.deepEqual(lines[0].timestamp, { seconds: 1_761_739_200, nanos: 0 }, 'the timestamp, the epoch clock the logger is given');
    assert.ok(lines.every((line) => !JSON.stringify(line).includes(QUERY)), 'nothing of the error\'s message');
    assert.equal(logger.refusals().total, 0);
});

// @lesson -- red with a line that keeps a request's User-Agent as it came, whole or in part (server.ts, logged), or takes for a client's own one
// that is not to its last character (packages/surface/src/userAgent.ts, clientNamed): whoever sends a request writes what they like in the log.
test('@lesson the client a request\'s User-Agent names is on its line by its code and its release\'s numbers, beside the key its route told; of a header of any other form -- none, two, 8 KB of one, a control character, a person\'s name, another product, a client\'s name with what is no release -- nothing is, not a part of it, and the answer is the same', WAITS, async (t: TestContext) => {
    const { url, lines, logger, told } = await loggedServer(t);
    const PERSON = 'Zorabel Nuvvik';
    /** A request to `path` with those User-Agent fields, byte for byte: what it was answered, its Date and its id aside. */
    const asked = async (path: string, sent: readonly string[]) => {
        const fields = sent.map((value) => `User-Agent: ${value}\r\n`).join('');
        return (await bounded(t, rawExchange(url, `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n${fields}\r\n`).closed, 'the answer')).replace(/^(?:Date|gb-request-id): .*\r\n/gimu, '');
    };
    const line = { severity: 'INFO', message: 'http_answered', plane: 'core', operation: 'listSpaces', method: 'GET', status: 200, durationMs: 0, written: true, outcome: { rows: 2 } };
    told.outcome = line.outcome;
    const plain = await asked('/lines/told', []);
    assert.deepEqual(statusLines(plain), ['200']);
    // A client's own, each name of the set, and a tree's between two releases.
    for (const [sent, caller] of [
        ['genesysbrain-typescript/1.0.1', { client: 'genesysbrain-typescript', release: { major: 1, minor: 0, patch: 1 } }],
        ['genesysbrain-python/1.12.40', { client: 'genesysbrain-python', release: { major: 1, minor: 12, patch: 40 } }],
        ['gb/2.0.0-dev', { client: 'gb', release: { major: 2, minor: 0, patch: 0, dev: true } }],
    ] as const) {
        assert.equal(await asked('/lines/told', [sent]), plain, sent);
        assert.deepEqual(fieldsOf(lines.at(-1)!), { ...line, caller }, sent);
    }
    // The key, told by the route: beside the client, and alone where the request says nothing of itself, as a client of 1.0.0's.
    told.key = KEY;
    await asked('/lines/told', ['gb/1.0.1']);
    assert.deepEqual(lines.at(-1)!.caller, { client: 'gb', release: { major: 1, minor: 0, patch: 1 }, key: KEY });
    await asked('/lines/told', []);
    assert.deepEqual(lines.at(-1)!.caller, { key: KEY });
    told.key = null;
    // Every other form: the line of a request that says nothing of itself, and its answer.
    const own = 'gb/1.0.1';
    const others: ReadonlyArray<readonly [string, readonly string[]]> = [
        ['none', []], ['an empty one', ['']], ['two', [own, own]], ['two, the second a person\'s name', [own, PERSON]], ['8 KB', [`${own} ${PERSON} `.repeat(400).slice(0, 8_192)]],
        ['8 KB of digits', [`gb/1.0.${'1'.repeat(8_185)}`]], ['a tab', [`${own}\t${PERSON}`]], ['bytes past ASCII', [`${own}\u00a0\u009b31m`]], ['a person\'s name', [PERSON]],
        ['a person\'s name as a product', ['Zorabel/1.0.1']], ['another product', ['curl/8.7.1']], ['a runtime', ['node']], ['a browser', ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)']],
        ['our name alone', ['gb']], ['our name and no release', ['gb/']], ['a word for a release', [`gb/${PERSON}`]], ['two numbers', ['gb/1.0']], ['four numbers', ['gb/1.0.1.2']],
        ['a number written otherwise', ['gb/01.0.1']], ['a number past any release', ['gb/1.0.100000']], ['another stage', ['gb/1.0.1-rc1']], ['the Python package\'s own form', ['genesysbrain-python/1.0.1.dev0']],
        ['a comment after it', [`${own} (${PERSON})`]], ['a product before it', [`x ${own}`]], ['two in one', [`${own}, ${own}`]], ['another case', ['GB/1.0.1']], ['a prefix of a name', ['genesysbrain/1.0.1']],
    ];
    for (const [what, sent] of others) {
        const before = lines.length;
        assert.equal(await asked('/lines/told', sent), plain, `${what}: the answer`);
        assert.equal(lines.length, before + 1, what);
        assert.deepEqual(fieldsOf(lines.at(-1)!), line, `${what}: the line`);
    }
    // A control character no header may hold: refused by Node before the listener, as any header's, and its line says nothing of it.
    for (const character of ['\u0000', '\u0007', '\u001b', '\u007f']) {
        const before = lines.length;
        assert.equal(await asked('/lines/told', [`${own}${character}${PERSON}`]), 'HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n', JSON.stringify(character));
        assert.deepEqual(lines.slice(before).map(fieldsOf), [{ severity: 'WARNING', message: 'http_answered', plane: 'core', operation: 'no_route', status: 400, written: true }], JSON.stringify(character));
    }
    assert.ok(![PERSON, 'Zorabel', 'curl', 'Mozilla', 'node', '31m', 'rc1'].some((word) => JSON.stringify(lines).includes(word)), 'no word of a header on any line');
    assert.equal(logger.refusals().total, 0, 'nothing handed to the line that it refuses');
});

// @lesson -- red with a client named where no key calls beside an id of the outcome's (server.ts, logged; log/events.ts, OUTCOME_IDS): the job a
// person wrote, the key made, the session minted or the audit line, whose row in the database says whose it is, says which client that person uses.
test('@lesson where no key calls, a line whose outcome names something by its id names no client, each id an outcome may hold in turn; beside a key, or an outcome of no id, it names the client', WAITS, async (t: TestContext) => {
    const { url, lines, logger, told } = await loggedServer(t);
    const own = { client: 'gb', release: { major: 1, minor: 0, patch: 1 } };
    const callerOf = async (key: string | null, outcome: Readonly<Record<string, unknown>>): Promise<unknown> => {
        Object.assign(told, { key, outcome });
        await fetch(`${url}/lines/told`, { headers: { 'user-agent': 'gb/1.0.1' }, signal: t.signal }).then((r) => r.text());
        const { caller, outcome: written } = lines.at(-1)!;
        assert.deepEqual(written, outcome, 'the outcome is on the line as ever');
        return caller;
    };
    const uuid = randomUUID();
    const ids: Readonly<Record<string, string>> = { jobId: JOB, documentId: `doc_${'ef'.repeat(16)}`, keyId: `key_${'12'.repeat(12)}`, minted: uuid, released: uuid };
    assert.deepEqual([...OUTCOME_IDS].sort(), Object.keys(ids).sort(), 'every id an outcome may hold');
    for (const [name, value] of Object.entries(ids)) {
        assert.equal(await callerOf(null, { [name]: value, rows: 1 }), undefined, name);
        assert.deepEqual(await callerOf(KEY, { [name]: value, rows: 1 }), { ...own, key: KEY }, `${name}, a key calling`);
    }
    assert.deepEqual(await callerOf(null, { rows: 1, state: 'queued' }), own, 'the control: no id');
    assert.equal(logger.refusals().total, 0);
});

test('a request with no answer has its line all the same: its client gone during its body, or read behind an answer that closed its connection', WAITS, async (t: TestContext) => {
    const { url, lines, next } = await loggedServer(t);
    const armed = timer.armed();
    const gone = rawExchange(url, 'POST /lines/body HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 40\r\n\r\n{"a":');
    await bounded(t, (async () => {
        while (timer.armed() === armed && !t.signal.aborted) await timer.whenArmed().then(() => new Promise((r) => setImmediate(r)));
    })(), 'the request\'s deadline, armed at its turn');
    gone.socket.destroy();
    await next(1);
    assert.deepEqual(fieldsOf(lines[0]), { severity: 'NOTICE', message: 'http_unanswered', plane: 'core', operation: 'createSession', method: 'POST', why: 'client_gone', durationMs: 0 });
    assert.ok(TRACE_ID.test(lines[0]['logging.googleapis.com/trace'] as string));
    // A route's answer that closes the connection, and a request read behind it: answered by none, and its line says why.
    const behind = rawExchange(url, 'GET /lines/closes HTTP/1.1\r\nHost: x\r\n\r\nGET /lines/ok HTTP/1.1\r\nHost: x\r\n\r\n');
    assert.deepEqual(statusLines(await bounded(t, behind.closed, 'the connection to close')), ['200']);
    await next(3);
    assert.deepEqual(lines.slice(1).map(fieldsOf), [
        { severity: 'INFO', message: 'http_answered', plane: 'core', operation: 'listApps', method: 'GET', status: 200, durationMs: 0, written: true },
        { severity: 'NOTICE', message: 'http_unanswered', plane: 'core', operation: 'no_route', method: 'GET', why: 'connection_closed', durationMs: 0 },
    ]);
});

test('a client gone while its route works: the route\'s answer has its line, which says that no socket took it', WAITS, async (t: TestContext) => {
    const { url, lines, next, waitsCall } = await loggedServer(t);
    const { hostname, port } = new URL(url);
    const called = waitsCall();
    const socket = connect(Number(port), hostname, () => socket.write('POST /lines/waits HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n'));
    await bounded(t, called, 'the route to be called');
    socket.destroy();
    await next(1);
    assert.deepEqual(fieldsOf(lines[0]), {
        severity: 'INFO', message: 'http_answered', plane: 'core', operation: 'deleteCurrentSession', method: 'POST', status: 200, durationMs: 3, written: false, outcome: { revoked: false },
    });
});

test('a request\'s or a row\'s text in a route\'s outcome reaches no line: a code outside its set is UNLISTED, a name the line does not hold is left out, each counted', WAITS, async (t: TestContext) => {
    const { url, lines, next, logger } = await loggedServer(t);
    await fetch(`${url}/lines/text`, { headers: { 'x-end-user-id': QUERY, 'x-memory-project-id': QUERY }, signal: t.signal }).then((r) => r.text());
    await next(1);
    assert.ok(!JSON.stringify(lines).includes(QUERY), JSON.stringify(lines));
    assert.deepEqual(fieldsOf(lines[0]), {
        severity: 'INFO', message: 'http_answered', plane: 'core', operation: 'getSurface', method: 'GET', status: 200, durationMs: 0, written: true,
        outcome: { refusal: 'unlisted', kind: 'session' }, refused: 2,
    });
    assert.deepEqual([...logger.refusals().byPath], [['http_answered.outcome.unlisted', 1], ['http_answered.outcome.refusal', 1]]);
});

test('a listener given no logger writes no line; given one on the process\'s stdout, it writes its line there, and nothing else', () => {
    const server = pathToFileURL(new URL('./server.ts', import.meta.url).pathname).href;
    const logger = pathToFileURL(new URL('../log/coreLogger.ts', import.meta.url).pathname).href;
    const script = (logged: boolean) => `import { startHttpServer, createRequestListener } from ${JSON.stringify(server)};
        import { createCoreLogger } from ${JSON.stringify(logger)};
        const surface = { operations: [{ operationId: 'getSurface', method: 'get', path: '/x', 'x-gb-plane': 'core', 'x-gb-stability': 'preview', parameters: [] }],
            components: { schemas: { Problem: { properties: {} } } } };
        const handlers = { getSurface: { bodyLimitBytes: 0, async handle() { return { status: 200, body: {}, outcome: { described: true } }; } } };
        const s = await startHttpServer(createRequestListener({ plane: 'core', surface, handlers, ${logged ? 'log: { logger: createCoreLogger() }' : ''} }), { port: 0 });
        const r = await fetch(s.url + '/x'); await r.text(); await s.close(); process.stdout.write('answered ' + r.status + '\\n');`;
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('NODE_'))), TZ: 'UTC' };
    const run = (logged: boolean) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '--eval', script(logged)], { encoding: 'utf8', env, timeout: 60_000 });
    const silent = run(false);
    assert.equal(silent.stdout, 'answered 200\n', silent.stderr);
    assert.equal(silent.stderr, '');
    const logged = run(true);
    const [line, last, ...rest] = logged.stdout.split('\n');
    assert.deepEqual([last, rest], ['answered 200', ['']], logged.stderr);
    assert.deepEqual(fieldsOf(JSON.parse(line) as Record<string, unknown>), {
        severity: 'INFO', message: 'http_answered', plane: 'core', operation: 'getSurface', method: 'GET', status: 200,
        durationMs: (JSON.parse(line) as { durationMs: number }).durationMs, written: true, outcome: { described: true },
    });
});

/** A timer the suite fires that keeps the milliseconds each arming asked, in order, and what is armed now. */
function recordingTimer() {
    const asked: number[] = [];
    const armed = new Map<number, () => void>();
    let next = 0;
    const timer = (ms: number, fire: () => void) => {
        asked.push(ms);
        const id = next++;
        armed.set(id, fire);
        return () => { armed.delete(id); };
    };
    const fireAll = () => { const firing = [...armed.values()]; armed.clear(); for (const fire of firing) fire(); return firing.length; };
    return { timer, asked, armed: () => armed.size, fireAll };
}

// @lesson -- an answer's agent works for longer than a search's rows: held to the boundary's REQUEST_DEADLINE_MS, its socket's idle bound
// under it, an answer's request would be cut at that deadline, or its silent socket destroyed, before its route could reply.
test('@lesson a route extends its request\'s deadline once, after it read what the request asks, to the bound it declares from the request\'s turn: the timer armed again for what is left, a second extension refused, the deadline\'s answer past it', WAITS, async (t: TestContext) => {
    const recorded = recordingTimer();
    let instant = 0;
    const clock = () => instant;
    const seenHere: Array<{ first: boolean | undefined; second: boolean | undefined; left: number }> = [];
    const extending: Handler = {
        bodyLimitBytes: 0, extendedDeadlineMs: 50_000,
        handle: (request) => new Promise((resolve) => {
            instant += 4_000;
            const first = request.extendDeadline?.();
            const second = request.extendDeadline?.();
            seenHere.push({ first, second, left: request.timeLeft() });
            request.signal.addEventListener('abort', () => resolve({ status: 200, body: { ended: String(request.signal.reason?.name) } }), { once: true });
        }),
    };
    const plain: Handler = {
        bodyLimitBytes: 0,
        handle: async (request) => ({ status: 200, body: { extended: request.extendDeadline?.() ?? null, left: request.timeLeft() } }),
    };
    const own = syntheticSurface([{ operationId: 'extends', method: 'POST', path: '/extends' }, { operationId: 'plain', method: 'POST', path: '/plain' }]);
    const told: Answered[] = [];
    const local = await startHttpServer(createRequestListener({ plane: 'core', surface: own, handlers: { extends: extending, plain }, timer: recorded.timer, clock,
        onAnswered: (a) => told.push(a) }), { port: 0 });
    try {
        const pending = fetch(`${local.url}/extends`, { method: 'POST', signal: t.signal });
        await polled(t, () => seenHere.length === 1, 'the route to extend');
        assert.deepEqual(seenHere[0], { first: true, second: false, left: 46_000 }, 'from the turn: 50 s less the 4 s spent');
        assert.deepEqual(recorded.asked, [REQUEST_DEADLINE_MS, 46_000], 'the boundary\'s deadline armed at the turn, then what is left of the route\'s');
        assert.equal(recorded.armed(), 1, 'the first disarmed');
        assert.equal(recorded.fireAll(), 1);
        const reply = await pending;
        assert.deepEqual([reply.status, await reply.json()], [503, refusal('deadline_exceeded')]);
        assert.deepEqual(told.at(-1)?.outcome, { deadline: 'passed' });
        // A route that declares no bound extends nothing: false, the boundary's deadline kept.
        const kept = await fetch(`${local.url}/plain`, { method: 'POST', signal: t.signal });
        assert.deepEqual(await kept.json(), { extended: false, left: REQUEST_DEADLINE_MS });
    } finally {
        recorded.fireAll();
        recorded.fireAll();
        await local.close();
    }
});

test('a route\'s bound is held at construction: whole milliseconds, at most LONGEST_DEADLINE_MS; one under the boundary\'s own deadline moves nothing nearer', WAITS, async (t: TestContext) => {
    const own = syntheticSurface([{ operationId: 'extends', method: 'POST', path: '/extends' }]);
    const handle = async (request: RouteRequest) => ({ status: 200, body: { extended: request.extendDeadline?.() ?? null, left: request.timeLeft() } });
    for (const bound of [0, -1, 1.5, LONGEST_DEADLINE_MS + 1, Number.NaN]) {
        assert.throws(() => createRequestListener({ plane: 'core', surface: own, handlers: { extends: { bodyLimitBytes: 0, extendedDeadlineMs: bound, handle } }, timer }),
            /extends its deadline/u, String(bound));
    }
    const nearer = await startHttpServer(createRequestListener({ plane: 'core', surface: own, timer, clock: () => 0,
        handlers: { extends: { bodyLimitBytes: 0, extendedDeadlineMs: 5_000, handle } } }), { port: 0 });
    try {
        const reply = await fetch(`${nearer.url}/extends`, { method: 'POST', signal: t.signal });
        assert.deepEqual(await reply.json(), { extended: true, left: REQUEST_DEADLINE_MS });
    } finally {
        await nearer.close();
    }
    assert.equal(LONGEST_DEADLINE_MS, ANSWER_REQUEST_MS);
});

// @lesson -- Node 24's socket timeout destroys a socket silent past it, whatever a route still works on (its requestTimeout does not, once a
// request's body is read): a bound under an answer's deadline cut the answer's connection before its reply.
test('@lesson Node\'s bounds sit past the longest deadline a route may give its request and its grace: the socket\'s silence, a whole request\'s receipt', () => {
    assert.ok(SERVER_BOUNDS.socketIdleTimeoutMs > LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS, 'a socket silent while an answer works is not cut');
    assert.ok(SERVER_BOUNDS.requestTimeoutMs >= SERVER_BOUNDS.headersTimeoutMs + LONGEST_DEADLINE_MS, 'a request read behind an answer is not cut by Node');
});
