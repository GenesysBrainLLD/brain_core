// The names the rehearsal reaches at addresses it is given (hosts.ts): Node's two lookups in this process, told the names, answering each
// at its address -- one or all, of the family asked and none of another, in any case of its ASCII letters, promisified and imported by
// name as Node's own, null options and a family's name read as Node reads them --, and every other name, and a name that is no string,
// asked of the lookup before them as it was asked; a name of 253 characters taken and one of 254 refused; a request by a name given
// reaching a server of the lesson's on the loopback, under the name's TLS name and a certificate for it; a Node child started with the
// environment the run gives its own, which looks the name up so and reaches the server by it, where a run given none gives its children
// today's environment, no variable more; and an ill-formed setting refused by its name in a child the module is the preload of, and left
// alone in a process that only imports it. Under the tests' guard a connection to a name not the machine's is refused before any lookup
// unless it brings one of its own (tools/tests/confinement.ts): each request here brings dns.lookup as it stands, the lookup Node's net
// asks where a request brings none.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import dns, { lookup as importedLookup } from 'node:dns';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createPlainServer, get as plainGet, type ClientRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createSecureServer, get as secureGet, type RequestOptions } from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { promisify } from 'node:util';
import { testAuthority } from '../../packages/masker-wire/src/testing/certificates.ts';
import { ran } from './children.ts';
import { HOSTS_SETTING, PRELOAD_OPTION, hostsOf, preloadOf, resolving } from './hosts.ts';
import { SESSION_BUS } from './rehearsal.ts';
import { acting } from './testing/acting.ts';

/** The bus of the user's session as `held` gives it, whatever this machine's is, put back as the lesson ends. */
function sessionBus(t: TestContext, held: Readonly<Record<string, string>>): void {
    for (const name of SESSION_BUS) {
        const kept = process.env[name];
        t.after(() => { if (kept === undefined) delete process.env[name]; else process.env[name] = kept; });
        delete process.env[name];
    }
    Object.assign(process.env, held);
}

/** Node's lookups as they stand, put back as the lesson ends, and the module's imports by name with them. */
function lookupsKept(t: TestContext): void {
    const kept = [dns.lookup, dns.promises.lookup] as const;
    t.after(() => {
        [dns.lookup, dns.promises.lookup] = kept;
        syncBuiltinESMExports();
    });
}

/** What a server of the lesson's answers: the host a request named, and the TLS server name it came under, null over plain http. */
function heard(request: IncomingMessage, response: ServerResponse): void {
    response.end(JSON.stringify({ host: request.headers.host, name: (request.socket as TLSSocket & { servername?: string }).servername ?? null }));
}

/** A server of the lesson's listening on the loopback, closed as the lesson ends: its port. */
async function listening(t: TestContext, server: Server): Promise<number> {
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => { server.close(() => resolve()); });
    });
    return (server.address() as AddressInfo).port;
}

/** A GET by `get`, on a connection of its own, no agent's kept one: the JSON it was answered. */
const answered = (get: (options: RequestOptions, done: (response: IncomingMessage) => void) => ClientRequest, options: RequestOptions): Promise<unknown> => new Promise((resolve, reject) => {
    get({ path: '/', agent: false, ...options }, (response) => {
        let text = '';
        response.setEncoding('utf8').on('data', (chunk: string) => { text += chunk; }).on('end', () => resolve(JSON.parse(text)));
    }).on('error', reject);
});

/** A Node child's own script: every address of the name looked up, then a GET by the name to the server's port, both on its stdout. */
const childScript = (port: number): string => `import dns from 'node:dns';
import { get } from 'node:https';
const looked = await dns.promises.lookup('core.example.invalid', { all: true });
const answer = await new Promise((resolve, reject) => get({ host: 'core.example.invalid', port: ${port}, path: '/', agent: false, lookup: dns.lookup }, (response) => {
    let text = '';
    response.setEncoding('utf8').on('data', (chunk) => { text += chunk; }).on('end', () => resolve(JSON.parse(text)));
}).on('error', reject));
process.stdout.write(JSON.stringify({ looked, answer }));
`;

/** A Node child's own script: whether each of Node's two lookups is, after it imports the module, the one it was before, on its stdout. */
const importingScript = `import dns from 'node:dns';
const before = [dns.lookup, dns.promises.lookup];
await import(${JSON.stringify(new URL('./hosts.ts', import.meta.url).href)});
process.stdout.write(JSON.stringify([dns.lookup === before[0], dns.promises.lookup === before[1]]));
`;

/** A lookup's error as a lesson compares it: its code, its call, the name it was asked and its message. */
const failure = (error: NodeJS.ErrnoException & { readonly hostname?: string }): unknown => [error.code, error.syscall, error.hostname, error.message];

/** What dns.lookup answers, called with `args` and a callback of the lesson's: the values after the callback's error, or the error. */
const lookedUp = (...args: unknown[]): Promise<unknown> => new Promise((resolve) => {
    Reflect.apply(dns.lookup, undefined, [...args, (error: Parameters<typeof failure>[0] | null, ...answer: unknown[]) => resolve(error === null ? answer : failure(error))]);
});

/** What dns.promises.lookup answers, called with `args`: what it resolves to, or the error it rejects with. */
const promisedUp = (...args: unknown[]): Promise<unknown> => (Reflect.apply(dns.promises.lookup, dns.promises, args) as Promise<unknown>).then((answer) => answer, failure);

test("Node's lookups answer each name given at its address, one or all, of the family asked and none of another, in any case; every other name goes to the lookup before them as it was asked", async (t) => {
    lookupsKept(t);
    // The lookups before, stood in for: each keeps what it was asked, and answers an address no name given is at.
    const asked: unknown[][] = [];
    dns.lookup = ((...args: unknown[]) => { asked.push(args.slice(0, -1)); process.nextTick(args.at(-1) as () => void, null, '127.0.0.9', 4); return {}; }) as unknown as typeof dns.lookup;
    dns.promises.lookup = (async (...args: unknown[]) => { asked.push(args); return { address: '127.0.0.9', family: 4 }; }) as unknown as typeof dns.promises.lookup;
    resolving(hostsOf('core.example.invalid=192.0.2.10,keycloak.example.invalid=2001:db8::1').hosts);
    const looked = (...args: unknown[]): Promise<unknown> => new Promise((resolve) => {
        Reflect.apply(dns.lookup, undefined, [...args, (error: (NodeJS.ErrnoException & { hostname?: string }) | null, ...answer: unknown[]) => resolve(error === null ? answer : [error.code, error.syscall, error.hostname, error.message])]);
    });
    const none = (name: string) => ['ENOTFOUND', 'getaddrinfo', name, `getaddrinfo ENOTFOUND ${name}`];
    for (const [args, answer] of [
        [['core.example.invalid'], ['192.0.2.10', 4]], [['CORE.Example.INVALID', {}], ['192.0.2.10', 4]], [['core.example.invalid', 4], ['192.0.2.10', 4]],
        [['core.example.invalid', { family: 'IPv4', hints: dns.ADDRCONFIG }], ['192.0.2.10', 4]], [['core.example.invalid', { all: true }], [[{ address: '192.0.2.10', family: 4 }]]],
        [['core.example.invalid', 6], none('core.example.invalid')], [['core.example.invalid', { family: 'IPv6', all: true }], none('core.example.invalid')],
        [['keycloak.example.invalid', { all: true, family: 0 }], [[{ address: '2001:db8::1', family: 6 }]]], [['keycloak.example.invalid', { family: 6 }], ['2001:db8::1', 6]],
        [['keycloak.example.invalid', { family: 4 }], none('keycloak.example.invalid')],
    ] as const) assert.deepEqual(await looked(...args), answer, JSON.stringify(args));
    assert.deepEqual(await dns.promises.lookup('Core.Example.Invalid'), { address: '192.0.2.10', family: 4 });
    assert.deepEqual(await dns.promises.lookup('keycloak.example.invalid', { all: true }), [{ address: '2001:db8::1', family: 6 }]);
    await assert.rejects(dns.promises.lookup('keycloak.example.invalid', 4), { code: 'ENOTFOUND', syscall: 'getaddrinfo', hostname: 'keycloak.example.invalid' });
    assert.deepEqual(asked, [], 'no name given is asked of the lookups before');
    const others = ['sub.core.example.invalid', 'core.example.invalid.', 'core.example.invalidx', 'Keycloak.example.invalid', 'localhost'];
    for (const name of others) {
        assert.deepEqual(await looked(name, { all: true, hints: 0 }), ['127.0.0.9', 4], name);
        assert.deepEqual(await dns.promises.lookup(name, 6), { address: '127.0.0.9', family: 4 }, name);
    }
    assert.deepEqual(asked, others.flatMap((name) => [[name, { all: true, hints: 0 }], [name, 6]]), 'each asked as it was asked');
});

test("a name given is answered by a lookup promisified and by one imported by name as by Node's own; localhost at the addresses the system resolves for it", async (t) => {
    lookupsKept(t);
    const before = await dns.promises.lookup('localhost', { all: true });
    resolving(hostsOf('core.example.invalid=192.0.2.10').hosts);
    assert.deepEqual(await promisify(dns.lookup)('core.example.invalid'), { address: '192.0.2.10', family: 4 }, 'both values, by their names');
    assert.equal(importedLookup, dns.lookup);
    assert.deepEqual(await dns.promises.lookup('localhost', { all: true }), before);
});

test("a request by a name given reaches a server of the lesson's on the loopback, over https under the name's TLS name and a certificate for it alone, and over http", async (t) => {
    lookupsKept(t);
    const authority = testAuthority();
    const secure = await listening(t, createSecureServer(authority.issue('core.example.invalid'), heard));
    const plain = await listening(t, createPlainServer(heard));
    resolving(hostsOf('core.example.invalid=127.0.0.1').hosts);
    const by = { host: 'core.example.invalid', lookup: dns.lookup };
    assert.deepEqual(await answered(secureGet, { ...by, port: secure, ca: authority.ca }), { host: `core.example.invalid:${secure}`, name: 'core.example.invalid' });
    assert.deepEqual(await answered(plainGet, { ...by, port: plain }), { host: `core.example.invalid:${plain}`, name: null });
});

test("a Node child started with the environment the run gives its own looks a name given up at its address and reaches the server by it; a run given none gives its children today's environment, no variable more", async (t) => {
    const folder = mkdtempSync(join(tmpdir(), 'rehearsal-hosts-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const authority = testAuthority();
    const caFile = join(folder, 'ca.pem');
    writeFileSync(caFile, authority.ca);
    const port = await listening(t, createSecureServer(authority.issue('core.example.invalid'), heard));
    const path = process.env.PATH ?? '/usr/bin:/bin';
    sessionBus(t, {});
    const given = acting(t, {}, {}, { caFile, hosts: hostsOf('Core.Example.Invalid=127.0.0.1').hosts });
    const env = given.r.cli.env();
    assert.deepEqual(env, {
        PATH: path, HOME: join(given.work, 'home'), TZ: 'UTC', LANG: 'C.UTF-8', BROWSER: '/b', NODE_EXTRA_CA_CERTS: caFile, NODE_OPTIONS: PRELOAD_OPTION, [HOSTS_SETTING]: 'core.example.invalid=127.0.0.1',
    });
    const child = await ran('a child of the run', process.execPath, ['--input-type=module', '-e', childScript(port)], { env, ms: 60_000 });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), { looked: [{ address: '127.0.0.1', family: 4 }], answer: { host: `core.example.invalid:${port}`, name: 'core.example.invalid' } });
    for (const held of [null, caFile]) {
        const none = acting(t, {}, {}, { caFile: held, hosts: new Map() });
        assert.deepEqual(none.r.cli.env(), { PATH: path, HOME: join(none.work, 'home'), TZ: 'UTC', LANG: 'C.UTF-8', BROWSER: '/b', ...(held === null ? {} : { NODE_EXTRA_CA_CERTS: held }) });
    }
});

// @lesson -- red with the bus left out: on Linux the CLI then has no keychain to keep its session in, and the run fails at the step that keeps one.
test("the CLI is given the bus of its user's session where the run has one, which a Linux system's keychain answers on", (t) => {
    const [address, runtime] = [{ DBUS_SESSION_BUS_ADDRESS: 'unix:path=/TEST/bus' }, { XDG_RUNTIME_DIR: '/TEST/runtime' }];
    const cases: ReadonlyArray<Readonly<Record<string, string>>> = [{ ...address, ...runtime }, address, {}];
    for (const held of cases) {
        sessionBus(t, held);
        const env = acting(t).r.cli.env();
        assert.deepEqual(Object.fromEntries(SESSION_BUS.flatMap((name) => (name in env ? [[name, env[name]]] : []))), held);
    }
});

test('@lesson a name of 253 characters, each of its labels within its 63, is taken, and one of 254 refused as no DNS name', () => {
    const named = (last: number): string => [...['a', 'b', 'c'].map((letter) => letter.repeat(63)), 'd'.repeat(last)].join('.');
    assert.deepEqual([named(61).length, named(62).length], [253, 254]);
    assert.deepEqual(hostsOf(`${named(61)}=192.0.2.10`), { hosts: new Map([[named(61), '192.0.2.10']]), problem: null });
    const refused = hostsOf(`${named(62)}=192.0.2.10`);
    assert.deepEqual(refused.hosts, new Map());
    assert.match(refused.problem ?? '', /each name a DNS one/);
});

test('@lesson both lookups take null options as Node does, as none: a name given is answered at its address, of either family', async (t) => {
    lookupsKept(t);
    resolving(hostsOf('core.example.invalid=192.0.2.10,keycloak.example.invalid=2001:db8::1').hosts);
    for (const [name, address, family] of [['core.example.invalid', '192.0.2.10', 4], ['keycloak.example.invalid', '2001:db8::1', 6]] as const) {
        assert.deepEqual(await lookedUp(name, null), [address, family], name);
        assert.deepEqual(await promisedUp(name, null), { address, family }, name);
    }
});

test("@lesson both lookups take a family by its name as Node does, as its number: 'IPv4' answers a name given an IPv4 address and finds none given an IPv6 one, as 4 does, and 'IPv6' the other way round", async (t) => {
    lookupsKept(t);
    resolving(hostsOf('core.example.invalid=192.0.2.10,keycloak.example.invalid=2001:db8::1').hosts);
    const none = (name: string) => ['ENOTFOUND', 'getaddrinfo', name, `getaddrinfo ENOTFOUND ${name}`];
    for (const [name, family, answer, promised] of [
        ['core.example.invalid', 'IPv4', ['192.0.2.10', 4], { address: '192.0.2.10', family: 4 }],
        ['keycloak.example.invalid', 'IPv4', none('keycloak.example.invalid'), none('keycloak.example.invalid')],
        ['core.example.invalid', 'IPv6', none('core.example.invalid'), none('core.example.invalid')],
        ['keycloak.example.invalid', 'IPv6', ['2001:db8::1', 6], { address: '2001:db8::1', family: 6 }],
    ] as const) {
        assert.deepEqual(await lookedUp(name, { family }), answer, `${name}, ${family}`);
        assert.deepEqual(await promisedUp(name, { family }), promised, `${name}, ${family}`);
        assert.deepEqual(await lookedUp(name, { family: family === 'IPv4' ? 4 : 6 }), answer, `${name}, as by its number`);
    }
});

test('@lesson a call whose name is no string goes to the lookup before, which throws it at once as Node does, in both lookups', async (t) => {
    lookupsKept(t);
    resolving(hostsOf('core.example.invalid=192.0.2.10').hosts);
    // A String object of a name given is no string either: Node refuses it, and so it is refused here, never answered.
    const refused = { name: 'TypeError', code: 'ERR_INVALID_ARG_TYPE', message: /^The "hostname" argument must be of type string\./ };
    const called: unknown[] = [];
    for (const name of [42, new String('core.example.invalid')]) {
        for (const options of [[], [{}], [4]]) {
            const what = `${typeof name}, ${JSON.stringify(options)}`;
            assert.throws(() => Reflect.apply(dns.lookup, undefined, [name, ...options, (...answer: unknown[]) => called.push(answer)]), refused, what);
            assert.throws(() => Reflect.apply(dns.promises.lookup, dns.promises, [name, ...options]), refused, what);
        }
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(called, [], 'no callback is called');
});

test('@lesson a process that imports the module, not started with it as its preload, is left as it is: its setting ill-formed, it neither throws nor answers any name, both lookups the ones they were', async () => {
    const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', [HOSTS_SETTING]: 'core.example.invalid=TEST-address' };
    const child = await ran('a process that imports the module', process.execPath, ['--input-type=module', '-e', importingScript], { env, ms: 60_000 });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), [true, true]);
});

test('@lesson a Node child started with the module as its preload and an ill-formed setting ends before any script of its own, its error naming the setting and what it requires, never what it held', async () => {
    const held = 'core.example.invalid=TEST-address';
    const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', ...preloadOf(hostsOf('core.example.invalid=127.0.0.1').hosts), [HOSTS_SETTING]: held };
    const child = await ran('a child of the run', process.execPath, ['-e', 'process.stdout.write("ran")'], { env, ms: 60_000 });
    assert.notEqual(child.status, 0);
    assert.equal(child.stdout, '', 'its own script never ran');
    assert.ok(child.stderr.includes(`${HOSTS_SETTING}: ${hostsOf(held).problem}`), child.stderr);
    assert.ok(!child.stderr.includes('TEST-address'), child.stderr);
});
