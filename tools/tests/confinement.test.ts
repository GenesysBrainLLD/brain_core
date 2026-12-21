// The tests stay on the machine (tools/tests/confinement.ts), the confinement held in this process: installed here over a floor
// (tools/tests/testing/floor.ts), which sees every call the confinement lets through and lets none off the machine, so that each
// refusal is shown to be the confinement's -- nothing of it reached the floor -- beside the calls it admits, which the floor sees,
// in the same run; and so that a mutation of the confinement that lets a call through meets the floor, never the network. The
// lessons: one table, tools/tests/confinement.json, which the Python twin reads too (tools/tests/confinement_test.py); the calls
// admitted, through every module that connects or looks up; the calls refused, ERR_OFF_THE_MACHINE, the floor seeing none, each but
// http2's before the event loop turned, where an admitted round trip comes after a turn; a host a lookup of the call's own answers
// off the machine, refused before anything is sent; and the environments node --test, every gate of the CI and a process a test
// starts are given, and the lines tools/ci evaluates. What the runner, the CI and a test start, and the workers, are
// tools/tests/confinementRun.test.ts's.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import dns from 'node:dns';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import net from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';
import postgres from 'postgres';
import { testAuthority } from '../../packages/masker-wire/src/testing/certificates.ts';
import { maintenanceUrl } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import {
    OFF_THE_MACHINE, OffTheMachine, PRELOAD_OPTION, PROXY_VARIABLE, childEnvironment, confine, onTheMachine, scrubbed, shellLines,
} from './confinement.ts';
import { FLOOR_REACHED, installFloor } from './testing/floor.ts';

type Table = {
    readonly hosts: readonly { readonly host: string; readonly machine: boolean; readonly why: string }[];
    readonly variables: readonly { readonly name: string; readonly removed: boolean }[];
};
const TABLE = JSON.parse(readFileSync(join(import.meta.dirname, 'confinement.json'), 'utf8')) as Table;

// A socket's path, short enough for a Unix socket's bound (103 bytes on macOS), in a directory of this file's own.
const SCRATCH = mkdtempSync(join(realpathSync(tmpdir()), 'confinement-'));
const SOCKET = join(SCRATCH, 'loopback.sock');
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

/** A name of the test's own, which no resolver is asked: a lookup the test hands its connection answers for it. */
const OWN = 'own.example.invalid';

/** A connection's lookup of the test's own, answering `address` alone, as net asks it -- one address, or all of them. */
function answering(...addresses: readonly string[]): net.LookupFunction {
    return ((_: string, options: { all?: boolean }, done: (...answer: unknown[]) => void) => process.nextTick(() => (options?.all
        ? done(null, addresses.map((address) => ({ address, family: net.isIPv6(address) ? 6 : 4 })))
        : done(null, addresses[0], net.isIPv6(addresses[0]!) ? 6 : 4)))) as unknown as net.LookupFunction;
}

/** Whether the machine's loopback has its IPv6 address: a kernel with IPv6 off has none to serve on. */
const IPV6 = Object.values(networkInterfaces()).flat().some((i) => i?.address === '::1');
const LOOPBACK = ['127.0.0.1', 'localhost', ...(IPV6 ? ['::1'] : [])];

// The floor first, then the confinement over it, as the preload installs it: every call meets the confinement first.
const floor = installFloor([...LOOPBACK, SOCKET, OWN]);
confine();

type Outcome = { readonly code: string; readonly atOnce: boolean };

/** What a probe's failure carries -- fetch's in its cause --, or 'ok'. */
function codeOf(error: unknown): string {
    const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
    return String(e?.code ?? e?.cause?.code ?? error);
}

/**
 * A probe started, its outcome, and whether that came before the event loop turned: before an immediate set just after the
 * start had run, as a refusal given on the next tick does, where a round trip on the loopback takes more than one turn.
 */
async function attempt(start: () => Promise<unknown>): Promise<Outcome> {
    let turned = false;
    const pending = start();
    setImmediate(() => {
        turned = true;
    });
    try {
        await pending;
        return { code: 'ok', atOnce: !turned };
    } catch (error) {
        return { code: codeOf(error), atOnce: !turned };
    }
}

const opened = (socket: net.Socket, ready: 'connect' | 'secureConnect'): Promise<void> => new Promise((resolve, reject) => {
    socket.once(ready, () => {
        socket.destroy();
        resolve();
    });
    socket.once('error', reject);
});

const answered = (request: (done: (res: http.IncomingMessage) => void) => http.ClientRequest): Promise<number> => new Promise((resolve, reject) => {
    request((res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
    }).once('error', reject);
});

const fetched = async (url: string): Promise<number> => (await fetch(url)).status;

/** An http2 session to `authority`, and one request of `path` on it: the status the server answered. */
const asked2 = (authority: string, path: string): Promise<number> => new Promise((resolve, reject) => {
    const session = http2.connect(authority);
    session.once('error', reject);
    const request = session.request({ ':path': path });
    request.once('error', reject);
    request.once('response', (headers) => {
        request.resume();
        request.once('end', () => {
            session.close();
            resolve(Number(headers[':status']));
        });
    });
    request.end();
});

/** An http2 session to `authority`, refused: the events it announces, in order, until its error, which it rejects with. */
const refused2 = (authority: string): Promise<string[]> => new Promise((_, reject) => {
    const events: string[] = [];
    const session = http2.connect(authority);
    session.once('connect', () => events.push('connect'));
    session.once('error', (error: Error) => reject(Object.assign(error, { events: [...events, 'error'] })));
});

function sent(address: string, port: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const socket = dgram.createSocket(net.isIPv6(address) ? 'udp6' : 'udp4');
        socket.send('TEST', port, address, (error) => {
            socket.close();
            if (error) reject(error);
            else resolve();
        });
    });
}

function joined(address: string, port: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const socket = dgram.createSocket('udp4');
        socket.connect(port, address, (error?: Error) => {
            socket.close();
            if (error) reject(error);
            else resolve();
        });
    });
}

/**
 * A datagram sent, or a datagram socket connected, to `address` by a socket that brings a lookup of its own, which answers `answer`
 * whatever it is asked, as Node asks it (address, family, done) -- the address the socket binds to first among them, whose
 * failure the socket gives as its 'error'.
 */
function throughItsLookup(how: 'send' | 'connect', address: string, answer: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const family = net.isIPv6(answer) ? 6 : 4;
        const lookup = (_: string, __: unknown, done: (error: Error | null, address: string, family: number) => void) => process.nextTick(done, null, answer, family);
        const socket = dgram.createSocket({ type: family === 6 ? 'udp6' : 'udp4', lookup: lookup as unknown as dgram.SocketOptions['lookup'] });
        let settled = false;
        const ended = (error?: Error | null) => {
            if (settled) return;
            settled = true;
            socket.close();
            if (error) reject(error);
            else resolve();
        };
        socket.once('error', ended);
        if (how === 'send') socket.send('TEST', 9, address, ended);
        else socket.connect(9, address, ended);
    });
}

const byCallback = (call: (done: (error: Error | null) => void) => void): Promise<void> =>
    new Promise((resolve, reject) => call((error) => (error ? reject(error) : resolve())));

/** A resolver of its own, its servers `servers`: no query here is sent to the system's. */
function resolver(servers: readonly string[]): dns.Resolver {
    const r = new dns.Resolver();
    r.setServers([...servers]);
    return r;
}

type Servers = {
    readonly http4: number; readonly http6: number | null; readonly h2: number; readonly tls: number; readonly udp: number;
    readonly ca: string; readonly served: string[]; close(): Promise<void>;
};

/**
 * The lessons' servers on the loopback, each recording what it served: HTTP on 127.0.0.1, [::1] and a Unix socket, http2 on
 * 127.0.0.1, TLS, UDP.
 */
async function servers(): Promise<Servers> {
    const served: string[] = [];
    const handler = (req: http.IncomingMessage, res: http.ServerResponse): void => {
        served.push(String(req.url));
        res.end('TEST');
    };
    const authority = testAuthority('TEST confinement authority');
    const made: { close(done: () => void): unknown }[] = [];
    const listen = async (server: net.Server, ...at: unknown[]): Promise<number> => {
        made.push(server);
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            (server.listen as (...args: unknown[]) => void)(...at, resolve);
        });
        const address = server.address();
        return typeof address === 'object' && address !== null ? address.port : 0;
    };
    const http4 = await listen(http.createServer(handler), 0, '127.0.0.1');
    const http6 = IPV6 ? await listen(http.createServer(handler), 0, '::1') : null;
    const h2 = await listen(http2.createServer((req, res) => {
        served.push(String(req.url));
        res.end('TEST');
    }) as unknown as net.Server, 0, '127.0.0.1');
    const secure = await listen(https.createServer(authority.issue('TEST loopback'), handler), 0, '127.0.0.1');
    await listen(http.createServer(handler), SOCKET);
    const udp = dgram.createSocket('udp4');
    udp.on('message', (message) => served.push(`udp ${message.toString('utf8')}`));
    await new Promise<void>((resolve) => udp.bind(0, '127.0.0.1', resolve));
    made.push({ close: (done) => udp.close(done) });
    return {
        http4, http6, h2, tls: secure, udp: udp.address().port, ca: authority.ca, served,
        close: async () => {
            await Promise.all(made.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
        },
    };
}

test('one table: each host of tools/tests/confinement.json is the machine\'s or not as it says, and each variable removed or kept, by the rule and the scrub the Python twin is held to by the same file', () => {
    assert.ok(TABLE.hosts.filter((c) => c.machine).length >= 15 && TABLE.hosts.filter((c) => !c.machine).length >= 30, 'both verdicts, many of each');
    for (const c of TABLE.hosts) assert.equal(onTheMachine(c.host), c.machine, `${JSON.stringify(c.host)}: ${c.why}`);
    const environment = Object.fromEntries(TABLE.variables.map((v) => [v.name, 'TEST']));
    const runner = scrubbed(environment);
    const child = childEnvironment(environment);
    for (const v of TABLE.variables) {
        assert.equal(PROXY_VARIABLE.test(v.name), v.removed, v.name);
        assert.equal(v.name in runner, !v.removed, `${v.name}, node --test's`);
        assert.equal(v.name in child, !v.removed, `${v.name}, a child's`);
    }
});

test('admitted: a server on 127.0.0.1, on [::1] and by localhost, through net, tls, http, https, fetch and dgram, a Unix socket, a name of the test\'s own its lookup answers with the loopback, a lookup of localhost and a query of c-ares through servers on the loopback, each through the floor', async (t) => {
    if (!IPV6) t.diagnostic('this machine\'s loopback has no IPv6 address (os.networkInterfaces): there is no server on [::1] to ask');
    const at = await servers();
    try {
        const trusted = { ca: at.ca, checkServerIdentity: () => undefined };
        // Each probe: what it starts, what the floor sees of it, and its outcome -- served, or stopped by the floor, which lets no
        // query of c-ares and no reverse lookup through: the confinement admitted it either way.
        const probes: [string, string, string, () => Promise<unknown>][] = [
            ['net, 127.0.0.1', '127.0.0.1', 'ok', () => opened(net.connect(at.http4, '127.0.0.1'), 'connect')],
            ['net, localhost', 'localhost', 'ok', () => opened(net.connect({ host: 'localhost', port: at.http4, family: 4 }), 'connect')],
            ['net, a Unix socket', SOCKET, 'ok', () => opened(net.connect(SOCKET), 'connect')],
            ['tls, 127.0.0.1', '127.0.0.1', 'ok', () => opened(tls.connect({ host: '127.0.0.1', port: at.tls, ...trusted }), 'secureConnect')],
            ['http, 127.0.0.1', '127.0.0.1', 'ok', () => answered((done) => http.get(`http://127.0.0.1:${at.http4}/http`, done))],
            ['http, localhost', 'localhost', 'ok', () => answered((done) => http.get({ host: 'localhost', port: at.http4, path: '/http-localhost', family: 4 }, done))],
            ['http, a Unix socket', SOCKET, 'ok', () => answered((done) => http.get({ socketPath: SOCKET, path: '/http-socket' }, done))],
            ['http, a name of the test\'s own, its lookup answering 127.0.0.1', OWN, 'ok',
                () => answered((done) => http.get({ host: OWN, port: at.http4, path: '/own', lookup: answering('127.0.0.1') }, done))],
            ['https, a name of the test\'s own, its lookup answering 127.0.0.1', OWN, 'ok',
                () => answered((done) => https.get({ host: OWN, port: at.tls, path: '/own-https', lookup: answering('127.0.0.1'), ...trusted }, done))],
            ['https, 127.0.0.1', '127.0.0.1', 'ok', () => answered((done) => https.get({ host: '127.0.0.1', port: at.tls, path: '/https', ...trusted }, done))],
            ['http2, 127.0.0.1', '127.0.0.1', 'ok', () => asked2(`http://127.0.0.1:${at.h2}`, '/http2')],
            ['fetch, 127.0.0.1', '127.0.0.1', 'ok', () => fetched(`http://127.0.0.1:${at.http4}/fetch`)],
            ['fetch, localhost', 'localhost', 'ok', () => fetched(`http://localhost:${at.http4}/fetch-localhost`)],
            ['dgram, 127.0.0.1', '127.0.0.1', 'ok', () => sent('127.0.0.1', at.udp)],
            ['dgram connect, 127.0.0.1', '127.0.0.1', 'ok', () => joined('127.0.0.1', at.udp)],
            ['dns lookup, localhost', 'localhost', 'ok', () => byCallback((done) => dns.lookup('localhost', done))],
            ['dns promises lookup, localhost', 'localhost', 'ok', () => dns.promises.lookup('localhost')],
            ['dns lookupService, 127.0.0.1', '127.0.0.1', FLOOR_REACHED, () => byCallback((done) => dns.lookupService('127.0.0.1', 80, done))],
            ['dns resolve4, localhost, through servers on the loopback', 'localhost', FLOOR_REACHED,
                () => byCallback((done) => resolver(['127.0.0.1:53535']).resolve4('localhost', done))],
            ['dns reverse, 127.0.0.1, through servers on the loopback', '127.0.0.1', FLOOR_REACHED,
                () => byCallback((done) => resolver(['[::1]:53535']).reverse('127.0.0.1', done))],
            ...(at.http6 === null ? [] : [
                ['net, [::1]', '::1', 'ok', () => opened(net.connect(at.http6!, '::1'), 'connect')],
                ['http, [::1]', '::1', 'ok', () => answered((done) => http.get(`http://[::1]:${at.http6}/http6`, done))],
                ['fetch, [::1]', '::1', 'ok', () => fetched(`http://[::1]:${at.http6}/fetch6`)],
            ] as [string, string, string, () => Promise<unknown>][]),
        ];
        floor.take();
        for (const [name, target, expected, start] of probes) {
            const outcome = await attempt(start);
            assert.equal(outcome.code, expected, name);
            // The probe sees a turn of the event loop when there was one: a request a server answered, or a handshake, is a round
            // trip, which takes more than one; a connection alone may be made within the first.
            if (/^(tls|https?|http2|fetch),/.test(name)) assert.equal(outcome.atOnce, false, `${name}: answered before the loop turned`);
            assert.ok(floor.take().some((r) => r.target === target), `${name}: the floor saw ${target}`);
        }
        for (const path of ['/http', '/http-localhost', '/http-socket', '/own', '/own-https', '/https', '/http2', '/fetch', '/fetch-localhost', 'udp TEST',
            ...(at.http6 === null ? [] : ['/http6', '/fetch6'])]) {
            assert.ok(at.served.includes(path), `${path} served`);
        }
    } finally {
        await at.close();
    }
});

test('admitted: a statement on the suites\' Postgres, at the address they are given (DATABASE_URL, or the pinned one), through the floor', async () => {
    const url = new URL(maintenanceUrl());
    floor.take();
    const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
    try {
        const [row] = await sql<{ one: number }[]>`select 1 as one`;
        assert.equal(row?.one, 1, 'a statement on the suites\' Postgres');
    } finally {
        await sql.end();
    }
    assert.ok(floor.take().some((r) => r.target === url.hostname), `the floor saw the suites' Postgres, at ${url.hostname}`);
});

test('refused, the guard\'s and not the network\'s: a name off the machine and an address, through net, tls, http, https, http2, fetch, dgram and dns each, an address beside a lookup of the call\'s own, a query of c-ares through servers off the machine, and a name a lookup of the call\'s own answers with an address off it, the machine\'s name among them -- ERR_OFF_THE_MACHINE, nothing of them reaching the floor', async () => {
    const queryOf = (servers: readonly string[]) => {
        const r = new dns.promises.Resolver();
        r.setServers([...servers]);
        return r;
    };
    const probes: [string, () => Promise<unknown>][] = [
        ['net, a name', () => opened(net.connect({ host: 'example.invalid', port: 9 }), 'connect')],
        ['net, an address', () => opened(net.connect(9, '192.0.2.1'), 'connect')],
        ['net, an address IPv4-mapped', () => opened(net.connect({ host: '::ffff:192.0.2.1', port: 9 }), 'connect')],
        ['net, a socket made first', () => opened(new net.Socket().connect(9, 'example.invalid'), 'connect')],
        ['net, an address beside a lookup of its own, which Node never asks', () => opened(net.connect({ host: '192.0.2.1', port: 9, lookup: answering('127.0.0.1') }), 'connect')],
        ['tls, a name', () => opened(tls.connect({ host: 'example.invalid', port: 443 }), 'secureConnect')],
        ['tls, an address', () => opened(tls.connect({ host: '192.0.2.1', port: 443 }), 'secureConnect')],
        ['http, a name', () => answered((done) => http.get('http://example.invalid/', done))],
        ['http, an address', () => answered((done) => http.get('http://192.0.2.1/', done))],
        ['https, a name', () => answered((done) => https.get('https://example.invalid/', done))],
        ['https, an address', () => answered((done) => https.get('https://192.0.2.1/', done))],
        ['fetch, a name', () => fetched('http://example.invalid/')],
        ['fetch, an address', () => fetched('https://192.0.2.1/')],
        ['fetch, an IPv6 address', () => fetched('http://[2001:db8::1]/')],
        ['dgram, a name', () => sent('example.invalid', 9)],
        ['dgram, an address', () => sent('192.0.2.1', 9)],
        ['dgram connect, an address', () => joined('192.0.2.1', 9)],
        ['dns lookup, a name', () => byCallback((done) => dns.lookup('example.invalid', done))],
        ['dns lookup, an address', () => byCallback((done) => dns.lookup('192.0.2.1', done))],
        ['dns promises lookup, a name', () => dns.promises.lookup('example.invalid')],
        ['dns lookupService, an address', () => byCallback((done) => dns.lookupService('192.0.2.1', 80, done))],
        ['dns promises lookupService, an address', () => dns.promises.lookupService('192.0.2.1', 80)],
        ['dns resolve, a name', () => byCallback((done) => dns.resolve('example.invalid', 'MX', done))],
        ['dns reverse, an address', () => byCallback((done) => dns.reverse('192.0.2.1', done))],
        ['dns promises resolveTxt, a name', () => dns.promises.resolveTxt('example.invalid')],
        ['dns resolve4, a name, through servers on the loopback', () => byCallback((done) => resolver(['127.0.0.1:53535']).resolve4('example.invalid', done))],
        ['dns resolve4, localhost, through servers off the machine', () => byCallback((done) => resolver(['192.0.2.53']).resolve4('localhost', done))],
        ['dns promises Resolver resolveAny, a name, through servers on the loopback', () => queryOf(['127.0.0.1:53535']).resolveAny('example.invalid')],
        ['dns promises Resolver resolve6, localhost, through servers off the machine', () => queryOf(['[2001:db8::53]:53']).resolve6('localhost')],
    ];
    floor.take();
    for (const [name, start] of probes) {
        const outcome = await attempt(start);
        assert.deepEqual(outcome, { code: OFF_THE_MACHINE, atOnce: true }, name);
        assert.deepEqual(floor.take(), [], `${name}: nothing of it reached the floor`);
    }
    // An http2 session: the same refusal, through the socket it connects by; over TCP the session wraps that socket, finding no
    // handle of Node's under it, and announces its 'connect' first (tools/tests/confinement.ts).
    for (const [name, authority, events] of [
        ['http2 over TCP, a name', 'http://example.invalid', ['connect', 'error']], ['http2 over TCP, an address', 'http://192.0.2.1', ['connect', 'error']],
        ['http2 over TLS, a name', 'https://example.invalid', ['error']], ['http2 over TLS, an address', 'https://192.0.2.1', ['error']],
    ] as const) {
        const error = await refused2(authority).then(() => null, (e: Error & { events?: string[] }) => e);
        assert.deepEqual([codeOf(error), error?.events], [OFF_THE_MACHINE, events], name);
        assert.deepEqual(floor.take(), [], `${name}: nothing of it reached the floor`);
    }
    // A name a lookup of the call's own answers with an address off the machine: the connection is let through to its lookup,
    // which only the answer can refuse, and refused there, before any connection: the floor saw the call, and no answer of it.
    // The test's own name, and the machine's, given or not, alike: Node asks the lookup of each.
    const held: [string, string, () => Promise<unknown>][] = [
        ...([['its lookup answering 192.0.2.1', ['192.0.2.1']], ['its lookup answering 127.0.0.1 and 192.0.2.1', ['127.0.0.1', '192.0.2.1']]] as const)
            .map(([name, answer]): [string, string, () => Promise<unknown>] => [`a name of the test's own, ${name}`, OWN,
                () => opened(net.connect({ host: OWN, port: 9, lookup: answering(...answer) }), 'connect')]),
        ['localhost, its lookup answering 192.0.2.1', 'localhost', () => opened(net.connect({ host: 'localhost', port: 9, lookup: answering('192.0.2.1') }), 'connect')],
        ['no host, its lookup answering 192.0.2.1', 'localhost', () => opened(net.connect({ port: 9, lookup: answering('192.0.2.1') }), 'connect')],
        ['http, localhost, its lookup answering 192.0.2.1', 'localhost',
            () => answered((done) => http.get({ host: 'localhost', port: 9, path: '/', lookup: answering('192.0.2.1') }, done))],
    ];
    // A datagram socket's own lookup, which Node asks of every address, the machine's own among them: its answer an address of the
    // loopback's own interface with a zone, off the machine by the rule and kept on it, so that nothing would leave were it let
    // through. The floor sees the call, made to the machine's own, and no datagram.
    const datagrams: [string, string, () => Promise<unknown>, string][] = IPV6 ? [
        ['dgram, ::1, its socket\'s lookup answering fe80::1%lo0', '::1', () => throughItsLookup('send', '::1', 'fe80::1%lo0'), 'a datagram'],
        ['dgram connect, localhost, its socket\'s lookup answering fe80::1%lo0', 'localhost', () => throughItsLookup('connect', 'localhost', 'fe80::1%lo0'), 'a datagram socket\'s connect'],
    ] : [];
    for (const [name, target, start, call] of datagrams) {
        const outcome = await attempt(start);
        // @lesson -- red with a datagram socket's own lookup let through: a send to the machine's own address goes where it answers.
        assert.equal(outcome.code, OFF_THE_MACHINE, name);
        assert.deepEqual(floor.take(), [{ call, target }], `${name}: no datagram of it reaching the floor`);
    }
    for (const [name, target, start] of held) {
        const outcome = await attempt(start);
        assert.deepEqual(outcome, { code: OFF_THE_MACHINE, atOnce: true }, name);
        assert.deepEqual(floor.take(), [{ call: 'a connection', target }], `${name}: no answer of it reached the floor`);
    }
    // The error is the guard's own, the one a caller meets.
    const error = await new Promise((resolve) => net.connect(9, '192.0.2.1').once('error', resolve));
    assert.ok(error instanceof OffTheMachine, 'an OffTheMachine');
    const cause = await fetch('http://example.invalid/').then(() => null, (e: Error) => e.cause);
    assert.ok(cause instanceof OffTheMachine && cause.target === 'example.invalid', 'fetch\'s cause, the guard\'s, naming the host');
    // The floor is there, in this lesson too: what the confinement admits reaches it.
    await byCallback((done) => dns.lookup('localhost', done));
    assert.deepEqual(floor.take().map((r) => r.target), ['localhost'], 'a lookup of localhost reached the floor');
});

test('the environments: node --test and every gate are given no proxy and NODE_OPTIONS the preload alone; a process a test starts no proxy and the preload first, its own options after, never twice; and the lines tools/ci evaluates say the same', () => {
    const shell = { PATH: '/usr/bin:/bin', HTTPS_PROXY: 'http://127.0.0.1:9', no_proxy: '', NODE_USE_ENV_PROXY: '1', NODE_OPTIONS: '--use-env-proxy --require=/TEST/elsewhere.js' };
    assert.deepEqual(scrubbed(shell), { PATH: '/usr/bin:/bin', NODE_OPTIONS: PRELOAD_OPTION }, 'node --test\'s: a developer\'s options not handed on');
    const child = childEnvironment(shell);
    assert.deepEqual(child, { PATH: '/usr/bin:/bin', NODE_OPTIONS: `${PRELOAD_OPTION} --use-env-proxy --require=/TEST/elsewhere.js` }, 'a child\'s: its own options after the preload');
    assert.deepEqual(childEnvironment(child), child, 'handed on again, the preload once');
    assert.deepEqual(childEnvironment({}), { NODE_OPTIONS: PRELOAD_OPTION }, 'an environment written from nothing');
    assert.equal(shellLines({ ...shell, 'TEST-a_proxy': 'x' }),
        `unset HTTPS_PROXY\nunset NODE_USE_ENV_PROXY\nunset no_proxy\nexport NODE_OPTIONS='${PRELOAD_OPTION}'\n`, 'a name no shell holds is left: none can be set by one');
    assert.equal(shellLines({ PATH: '/usr/bin' }), `export NODE_OPTIONS='${PRELOAD_OPTION}'\n`, 'nothing to unset');
});
