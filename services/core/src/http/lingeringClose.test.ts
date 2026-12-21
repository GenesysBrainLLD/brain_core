// The lingering close (services/core/src/http/server.ts, lingeringClose; RFC 9112, 9.6): a connection the boundary closes after an answer
// it made before a body was read is half-closed, what its client still sends read and discarded within LINGER_MAX_BYTES and LINGER_MS,
// then closed. Held here on a boundary of this suite's own, no database:
//   - a client that sends its body whole at once, without waiting, reads the answer whole -- for a path no route has, a route's refusal
//     from its headers, and a body declared past the route's bound, whose close is Node's own after an answer that says close --, 40
//     clients of a mebibyte each, every one, and the server's end comes after the answer;
//   - a client that keeps sending past LINGER_MAX_BYTES once its answer is out is cut off there, its answer read first;
//   - a client that sends nothing more and keeps its side open is closed when LINGER_MS pass, on this suite's timer.
//
// @lesson -- red with the boundary destroying such a connection once its answer is out: a client still sending loses it to a reset.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { refusedBearer } from './answers.ts';
import { manualTimer } from './testing/harness.ts';
import { syntheticSurface } from './testing/syntheticSurface.ts';
import { LINGER_MAX_BYTES, LINGER_MS, createRequestListener, startHttpServer, type Handler, type StartedServer } from './server.ts';

const ROOMY = { depth: 64, values: 1_024, keys: 1_024 };
const surface = syntheticSurface([
    { operationId: 'echo', method: 'POST', path: '/echo' },
    { operationId: 'session', method: 'POST', path: '/session' },
]);
const handlers: Record<string, Handler> = {
    echo: { bodyLimitBytes: 64, bodyStructure: ROOMY, async handle() { return { status: 200, body: { reached: true } }; } },
    session: { bodyLimitBytes: 1_024, bodyStructure: ROOMY, refuseUnread: refusedBearer, async handle() { return { status: 200, body: { reached: true } }; } },
};
/** The lingering close's timer: armed by the boundary, fired by this suite alone, never by a clock. */
const linger = manualTimer();
/** Each linger the boundary armed, in order: how long it asked for, and what fires it. */
const lingers: Array<{ readonly ms: number; readonly fire: () => void }> = [];
/** Who waits for the next linger to be armed. */
const arming: Array<() => void> = [];
const nextLinger = () => new Promise<void>((resolve) => { arming.push(resolve); });
/** How many lingers were disarmed -- their connection closed before their end --, and who waits for a count. */
let disarmed = 0;
const disarming: Array<{ readonly count: number; readonly told: () => void }> = [];
const disarmedAt = (count: number) => new Promise<void>((resolve) => {
    if (disarmed >= count) resolve(); else disarming.push({ count, told: resolve });
});
let server: StartedServer;

before(async () => {
    process.env.TZ = 'UTC';
    const lingerTimer = (ms: number, fire: () => void) => {
        lingers.push({ ms, fire });
        const disarm = linger(ms, fire);
        for (const told of arming.splice(0)) told();
        let once = false;
        return () => {
            disarm();
            if (once) return;
            once = true;
            disarmed++;
            for (const waiting of disarming.filter(({ count }) => disarmed >= count)) waiting.told();
        };
    };
    server = await startHttpServer(createRequestListener({ plane: 'core', surface, handlers, timer: manualTimer(), lingerTimer }), { port: 0 });
});
after(async () => { linger.fireAll(); await server?.close(); });

/** A test that waits on a connection fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 60_000 };

type Exchange = { readonly answer: string; readonly answered: boolean; readonly error: string | null; readonly serverEnded: boolean };

/**
 * A raw client of this suite's server, its side kept open after the server's end (allowHalfOpen): it writes `head`, then
 * `body` at once without waiting, reading as it goes, and ends its side once the body is written when `ends`; what it read,
 * whether that holds a whole answer, the error the socket met, and whether the server's end came.
 */
function exchange(t: TestContext, head: string, body: Buffer, options: { readonly ends?: boolean; readonly opened?: (socket: ReturnType<typeof connect>) => void } = {}): Promise<Exchange> {
    const { port } = new URL(server.url);
    return new Promise((resolve, reject) => {
        let answer = '';
        let error: string | null = null;
        let serverEnded = false;
        const socket = connect({ port: Number(port), host: '127.0.0.1', allowHalfOpen: true }, () => {
            socket.write(head);
            if (options.ends === false) socket.write(body); else socket.end(body);
            options.opened?.(socket);
        });
        socket.on('data', (d) => { answer += d.toString('latin1'); });
        socket.on('end', () => { serverEnded = true; });
        socket.on('error', (e: NodeJS.ErrnoException) => { error = e.code ?? 'error'; });
        socket.on('close', () => resolve({ answer, answered: /^HTTP\/1\.1 [0-9]{3} [^\r]*\r\n[\s\S]*\r\n\r\n\{[\s\S]*\}$/.test(answer), error, serverEnded }));
        t.signal.addEventListener('abort', () => { socket.destroy(); reject(new Error('the test ran out of time')); }, { once: true });
    });
}

const post = (path: string, length: number, headers = '') => `POST ${path} HTTP/1.1\r\nHost: suite\r\nContent-Type: application/json\r\nContent-Length: ${length}\r\n${headers}\r\n`;
const MEBIBYTE = Buffer.alloc(1024 * 1024, 0x61);

test('a client still sending its body reads the answer the boundary made before reading it, whole, and the connection ends after it: 40 clients of a mebibyte, for each such answer', WAITS, async (t) => {
    const cases: Array<[string, string, number]> = [
        ['a path no route has', post('/nowhere', MEBIBYTE.length), 404],
        ['a route\'s refusal from its headers, no bearer', post('/session', MEBIBYTE.length), 401],
        ['a body declared past the route\'s bound, which Node closes after the answer that says close', post('/echo', MEBIBYTE.length), 413],
    ];
    for (const [what, head, status] of cases) {
        const outcomes: string[] = [];
        for (let i = 0; i < 40; i++) {
            const got = await exchange(t, head, MEBIBYTE);
            outcomes.push(got.answered && got.error === null && got.serverEnded && got.answer.startsWith(`HTTP/1.1 ${status} `) ? 'read' : `${got.answered ? 'answered' : 'lost'} ${got.error ?? ''}`);
        }
        assert.deepEqual(outcomes.filter((o) => o !== 'read'), [], `${what}: every client reads its ${status} whole, with no reset`);
    }
    // No linger was fired: every connection the boundary closed closes when its client ends its side, its linger disarmed.
    assert.equal(lingers.length, 120, 'a linger for each connection the boundary closed');
    assert.ok(lingers.every(({ ms }) => ms === LINGER_MS), 'every linger the boundary arms is LINGER_MS');
    await disarmedAt(120);
});

test('a client that keeps sending past LINGER_MAX_BYTES once its answer is out is cut off there, its answer read first', WAITS, async (t) => {
    // The client writes until the boundary cuts it, whatever share of its body the boundary read before its answer was out: the
    // bound counts from the lingering close's start, and only the bytes past it cut, the linger's timer never fired here.
    const chunk = Buffer.alloc(1024 * 1024, 0x61);
    const keepsSending = (socket: ReturnType<typeof connect>) => {
        const more = () => { while (!socket.destroyed && socket.write(chunk)); };
        socket.on('drain', more);
        more();
    };
    const got = await exchange(t, post('/nowhere', 1024 ** 4), Buffer.alloc(0), { ends: false, opened: keepsSending });
    assert.ok(got.answered && got.answer.startsWith('HTTP/1.1 404 '), 'the answer, read before the cut');
    assert.ok(got.error === 'ECONNRESET' || got.error === 'EPIPE', `the connection cut while the client still sent: ${String(got.error)}`);
    // The control, in the same run: a body just within the bound is read to its end, and the client ends its side.
    const within = Buffer.alloc(LINGER_MAX_BYTES - 1024, 0x61);
    const control = await exchange(t, post('/nowhere', within.length), within);
    assert.deepEqual([control.answered, control.error, control.serverEnded], [true, null, true]);
});

test('a client that sends nothing more and keeps its side open is closed when LINGER_MS pass, on the linger\'s timer: not before', WAITS, async (t) => {
    let socketOf: ReturnType<typeof connect> | null = null;
    const armed = nextLinger();
    const pending = exchange(t, post('/nowhere', 1024), Buffer.alloc(16, 0x61), { ends: false, opened: (socket) => { socketOf = socket; } });
    await armed;
    const mine = lingers.at(-1);
    assert.ok(mine !== undefined && mine.ms === LINGER_MS, 'the linger armed once the answer is out');
    // Before the timer fires the connection is open: what the client sends is still read, and nothing closes it.
    assert.ok(socketOf !== null);
    const open = socketOf as ReturnType<typeof connect>;
    assert.equal(open.write(Buffer.alloc(64, 0x61)), true);
    assert.equal(open.destroyed, false);
    mine.fire();
    const got = await pending;
    assert.ok(got.answered && got.answer.startsWith('HTTP/1.1 404 '), 'the answer read before the close');
});
