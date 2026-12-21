// The tests stay on the machine: no process the test runner or the CI starts opens a connection off it, nor hands a proxy a suite's
// traffic, the TEST authorization among it, which no check of an address in a client sees. THE MACHINE: a pipe or a Unix socket;
// localhost, in any case of ASCII, a final dot allowed; 127.0.0.0/8, 0.0.0.0, ::1, ::, ::ffff:127.0.0.0/104 and ::ffff:0.0.0.0, in any
// form, none with a zone; anything else refused before it is resolved. The Python twin (confinement.py) holds the same rule, one table
// of cases for both (confinement.json). THE SCRUB: every variable whose name ends in _proxy, in any case, removed; NODE_OPTIONS the
// preload alone, a child's own after it. The preload goes by --require, which reaches a worker running a CommonJS string where --import
// does not, and on command lines too, for VS Code's Electron reads no NODE_OPTIONS. NOT COVERED: another language's process, its
// environment alone scrubbed, Python's but through its twin; one the runner or the CI does not start; a native addon; a proxy handed a
// child but by its environment, or an agent's own; under Electron, one a shell or tools/node starts; the system's answer for localhost;
// a dgram.Socket its own constructor makes; a reverse lookup of the machine's own address the hosts file lacks; ChildProcess's own spawn.

import childProcess from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import workerThreads, { type WorkerOptions } from 'node:worker_threads';
import { invokedAsScript } from '../script.ts';

/** The code of every refusal. */
export const OFF_THE_MACHINE = 'ERR_OFF_THE_MACHINE';

/** What the confinement refused: the guard's own error, never the network's, since nothing was looked up or sent. */
export class OffTheMachine extends Error {
    readonly code = OFF_THE_MACHINE;
    /** The name, the address or the servers refused. */
    readonly target: string;

    constructor(what: string, target: string) {
        super(`${what} ${target}: refused before any lookup or connection, since a test stays on the machine -- its names, its addresses `
            + 'and a Unix socket alone (tools/tests/confinement.ts)');
        this.name = 'OffTheMachine';
        this.target = target;
    }
}

/** The module every Node process of a run preloads, which installs the confinement. */
export const PRELOAD = join(import.meta.dirname, 'preload.ts');

/** The preload on a command line: one argument, so that it is found by one comparison and never handed twice. */
export const PRELOAD_ARGUMENT = `--require=${PRELOAD}`;

/** The preload in NODE_OPTIONS, quoted as Node reads that variable, so that a path with a space stays one option (measured). */
export const PRELOAD_OPTION = `--require="${PRELOAD.replace(/["\\]/g, '\\$&')}"`;

/** The machine's name, as a resolver takes it: ASCII alone, so that no letter of another script folds into it. */
const NAME = /^localhost\.?$/i;

/** The machine's addresses: net.BlockList reads every form of an IPv6 address, and an IPv4-mapped one, alike (measured). */
const ADDRESSES = new net.BlockList();
ADDRESSES.addSubnet('127.0.0.0', 8, 'ipv4');
ADDRESSES.addAddress('0.0.0.0', 'ipv4');
ADDRESSES.addAddress('::1', 'ipv6');
ADDRESSES.addAddress('::', 'ipv6');
ADDRESSES.addSubnet('::ffff:127.0.0.0', 104, 'ipv6');
ADDRESSES.addAddress('::ffff:0.0.0.0', 'ipv6');

/** Whether `host`, a name or an address, is the machine's: the rule above, which tools/tests/confinement.json holds case by case. */
export function onTheMachine(host: string): boolean {
    if (NAME.test(host)) return true;
    const family = net.isIP(host);
    // A zone names an interface, and an address with one is none of the machine's forms.
    return family !== 0 && !host.includes('%') && ADDRESSES.check(host, family === 4 ? 'ipv4' : 'ipv6');
}

/** A variable that brings a proxy in: its name ends in _proxy, in any case. */
export const PROXY_VARIABLE = /_proxy$/i;

function withoutProxies(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    return Object.fromEntries(Object.entries(env).filter(([name]) => !PROXY_VARIABLE.test(name)));
}

/** The environment node --test runs in, and every gate of the CI: no proxy, and NODE_OPTIONS the preload alone. */
export function scrubbed(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    return { ...withoutProxies(env), NODE_OPTIONS: PRELOAD_OPTION };
}

/** The environment of a process a test starts: no proxy, and NODE_OPTIONS the preload first, then the test's own options. */
export function childEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const own = env.NODE_OPTIONS?.trim() ?? '';
    return { ...withoutProxies(env), NODE_OPTIONS: own.includes(PRELOAD_OPTION) ? own : `${PRELOAD_OPTION} ${own}`.trim() };
}

type Args = readonly unknown[];
type Callable = (this: unknown, ...args: unknown[]) => unknown;

/**
 * Where Socket.prototype.connect is sent by its arguments, as Node reads them (lib/net.js, normalizeArgs and lookupAndConnect):
 * null for a pipe or a Unix socket, else the host, localhost where none is given; net.connect hands them on normalized, an array
 * of the options and the callback. A host that is no string is handed to Node, which refuses it before any lookup.
 */
export function socketHost(args: Args): string | null {
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    if (first !== null && typeof first === 'object') {
        const { path, host } = first as { path?: unknown; host?: unknown };
        if (path) return null;
        return typeof host === 'string' && host !== '' ? host : 'localhost';
    }
    if (typeof first === 'string' && !(Number(first) >= 0)) return null;
    return typeof args[1] === 'string' && args[1] !== '' ? args[1] : 'localhost';
}

/**
 * The address a datagram is sent to, as Node reads send's arguments (lib/dgram.js): (msg, offset, length, port, address,
 * callback) when a port follows the length, else (msg, port, address, callback). Null when none is named: the loopback, by
 * Node's default.
 */
export function datagramAddress(args: Args): string | null {
    const [, , length, port, address] = args;
    const named = address || (port && typeof port !== 'function') ? address : length;
    return typeof named === 'string' && named !== '' ? named : null;
}

/** The host of a resolver's server, as getServers() writes one: an IPv4 address or [IPv6], each with a port where it has one. */
function serverHost(server: string): string {
    if (server.startsWith('[')) return server.slice(1, server.indexOf(']'));
    return server.split(':').length === 2 ? server.slice(0, server.indexOf(':')) : server;
}

/**
 * Replaces the function `object[name]` by `around`, which is given the original and the call. The original's own symbols are
 * kept on the replacement -- what util.promisify reads of dns.lookup is one --, but its promisified form, which `promised` makes
 * of the replacement where it is given. A property that is not a function is left as it is.
 */
function replace(object: object, name: string, around: (original: Callable, self: unknown, args: unknown[]) => unknown,
    promised?: (replacement: Callable) => unknown): void {
    const host = object as Record<string, unknown>;
    const original = host[name];
    if (typeof original !== 'function') return;
    const replacement = function (this: unknown, ...args: unknown[]): unknown {
        return around(original as Callable, this, args);
    };
    for (const symbol of Object.getOwnPropertySymbols(original)) {
        if (symbol === promisify.custom && promised !== undefined) continue;
        Object.defineProperty(replacement, symbol, Object.getOwnPropertyDescriptor(original, symbol)!);
    }
    if (promised !== undefined) Object.defineProperty(replacement, promisify.custom, { value: promised(replacement) });
    host[name] = replacement;
}

/** Replaces `object[name]` by a call `refuse` refuses when `off` names what it would reach off the machine, handed on when null. */
function confineCall(object: object, name: string, off: (self: unknown, args: Args) => string | null,
    refuse: (self: unknown, args: Args, target: string) => unknown): void {
    replace(object, name, (original, self, args) => {
        const target = off(self, args);
        return target === null ? Reflect.apply(original, self, args) : refuse(self, args, target);
    });
}

/**
 * A lookup a call brings of its own, held to the machine: its answer let through where each address is the machine's, refused before
 * anything is sent where one is not, `what` the refusal's words; net's may answer every address at once, dgram's one. It looks nothing
 * up off the machine but through dns, confined too: so a test may name a host of its own, the edge's TLS name resolved to the loopback.
 */
function answeredOnTheMachine(lookup: Callable, what: string): Callable {
    return function (this: unknown, name: unknown, options: unknown, done: unknown): unknown {
        return Reflect.apply(lookup, this, [name, options, (error: unknown, ...answer: unknown[]) => {
            if (error) return (done as Callable)(error);
            // One address, or all of them, as net asks: { all: true } when it tries each family in turn.
            const addresses = Array.isArray(answer[0]) ? (answer[0] as { address?: unknown }[]).map((a) => a?.address) : [answer[0]];
            const away = addresses.find((address) => typeof address !== 'string' || !onTheMachine(address));
            if (away !== undefined) return (done as Callable)(new OffTheMachine(what, `${String(name)}, which its own lookup answered with ${String(away)}`));
            return (done as Callable)(null, ...answer);
        }]);
    };
}

function confineSockets(): void {
    replace(net.Socket.prototype, 'connect', (original, self, args) => {
        const host = socketHost(args);
        if (host === null) return Reflect.apply(original, self, args);
        // net.connect hands its options and callback on normalized, an array; a call of the socket's own, as given.
        const [options, callback] = (Array.isArray(args[0]) ? args[0] : args) as unknown[];
        const lookup = options !== null && typeof options === 'object' ? (options as { lookup?: unknown }).lookup : undefined;
        // Node asks the call's own lookup of any name, localhost and none given among them, and of no address, which it connects
        // to as it is (lib/net.js, lookupAndConnect): so the lookup is held whatever the name, and an address checked itself.
        if (typeof lookup === 'function' && net.isIP(host) === 0) {
            const held = { ...(options as object), lookup: answeredOnTheMachine(lookup as Callable, 'a connection to') };
            return Reflect.apply(original, self, typeof callback === 'function' ? [held, callback] : [held]);
        }
        if (onTheMachine(host)) return Reflect.apply(original, self, args);
        // As Node fails a connection whose lookup failed (lib/net.js, lookupAndConnect): connecting, then destroyed with the
        // error on the next tick, so that a write made at once waits for it and what listens hears the error first.
        (self as { connecting: boolean }).connecting = true;
        const refusal = new OffTheMachine('a connection to', host);
        process.nextTick(() => (self as net.Socket).destroy(refusal));
        return self;
    });
}

/** A datagram socket's refusal, as Node gives its failed lookup (lib/dgram.js): to the callback, else as its 'error'. */
function refuseDatagram(self: unknown, args: Args, refusal: OffTheMachine): undefined {
    const callback = [...args].reverse().find((a) => typeof a === 'function') as ((error: Error) => void) | undefined;
    process.nextTick(() => (callback ? callback(refusal) : (self as dgram.Socket).emit('error', refusal)));
    return undefined;
}

/** Whether a datagram socket is connected: its connect named the peer, checked then. */
function connected(socket: dgram.Socket): boolean {
    try {
        socket.remoteAddress();
        return true;
    } catch {
        return false;
    }
}

function confineDatagrams(): void {
    // A socket's own lookup, which Node asks of every address the socket sends to or connects to, an address and the machine's own
    // among them, and sends where it answers (lib/dgram.js, lookup4 and lookup6): held as a connection's is.
    replace(dgram, 'createSocket', (original, self, args) => {
        const [options, ...rest] = args;
        const lookup = options !== null && typeof options === 'object' ? (options as { lookup?: unknown }).lookup : undefined;
        if (typeof lookup !== 'function') return Reflect.apply(original, self, args);
        return Reflect.apply(original, self, [{ ...(options as object), lookup: answeredOnTheMachine(lookup as Callable, 'a datagram to') }, ...rest]);
    });
    confineCall(dgram.Socket.prototype, 'send', (self, args) => {
        const address = connected(self as dgram.Socket) ? null : datagramAddress(args);
        return address === null || onTheMachine(address) ? null : address;
    }, (self, args, address) => refuseDatagram(self, args, new OffTheMachine('a datagram to', address)));
    confineCall(dgram.Socket.prototype, 'connect', (_, args) => {
        const address = args[1];
        return typeof address !== 'string' || address === '' || onTheMachine(address) ? null : address;
    }, (self, args, address) => refuseDatagram(self, args, new OffTheMachine('a datagram socket connected to', address)));
}

/** What a call of dns names, its first argument, when it is off the machine; null when it is the machine's, or none Node takes. */
function namedOff(args: Args): string | null {
    const [named] = args;
    return typeof named === 'string' && named !== '' && !onTheMachine(named) ? named : null;
}

/** What a query of c-ares would reach off the machine: a server it is sent to, whatever it asks for, or the name it asks for. */
function queryOff(servers: readonly string[], args: Args): string | null {
    const away = servers.filter((server) => !onTheMachine(serverHost(server)));
    if (away.length === 0) return namedOff(args);
    return `${typeof args[0] === 'string' ? args[0] : 'a name'} through the servers ${away.join(', ')}`;
}

type Resolving = { getServers(): string[] };

function confineLookups(): void {
    // A call of the callbacks' module that has no callback is handed to Node, which throws it before any lookup (validateFunction);
    // a refusal goes to the callback, last of its arguments, on the next tick, or rejects the promise.
    const ways = [
        { module: dns, Resolver: dns.Resolver, off: (target: string | null, args: Args) => (typeof args.at(-1) === 'function' ? target : null),
            refuse: (args: Args, refusal: OffTheMachine) => { process.nextTick(args.at(-1) as (error: Error) => void, refusal); } },
        { module: dns.promises, Resolver: dns.promises.Resolver, off: (target: string | null) => target,
            refuse: (_: Args, refusal: OffTheMachine) => Promise.reject(refusal) },
    ];
    // A query of c-ares: every method the Resolvers' prototype holds of its own, each resolve and reverse. On the module and its
    // promises they are bound to the default resolver, whose servers getServers() gives.
    const queries = Object.getOwnPropertyNames(dns.Resolver.prototype).filter((name) => name !== 'constructor');
    for (const { module, Resolver, off, refuse } of ways) {
        for (const name of ['lookup', 'lookupService']) {
            confineCall(module, name, (_, args) => off(namedOff(args), args), (_, args, target) => refuse(args, new OffTheMachine('a lookup of', target)));
        }
        for (const name of queries) {
            confineCall(module, name, (_, args) => off(queryOff((module as Resolving).getServers(), args), args),
                (_, args, target) => refuse(args, new OffTheMachine('a DNS query of', target)));
            confineCall(Resolver.prototype, name, (self, args) => off(queryOff((self as Resolving).getServers(), args), args),
                (_, args, target) => refuse(args, new OffTheMachine('a DNS query of', target)));
        }
    }
}

/** The options of a process a test starts, confined: its environment, the one it was given or this process's, scrubbed. */
function confinedOptions(options: unknown): Record<string, unknown> {
    const given = (options ?? {}) as Record<string, unknown>;
    return { ...given, env: childEnvironment((given.env as NodeJS.ProcessEnv | undefined) ?? process.env) };
}

/** A process of this runtime, not through a shell, is given the preload on its command line too: Electron reads no NODE_OPTIONS. */
function withPreload(file: unknown, args: readonly unknown[], options: Record<string, unknown>): unknown[] {
    return file === process.execPath && !options.shell && !args.includes(PRELOAD_ARGUMENT) ? [PRELOAD_ARGUMENT, ...args] : [...args];
}

/** Whether `value` is an options argument as Node takes one: an object, or nothing. */
const optional = (value: unknown): boolean => value == null || typeof value === 'object';

/** The arguments and the options of spawn(file, args?, options?) and of fork's, as Node tells them apart; null where Node throws. */
function argumentsAndOptions(a: unknown, b: unknown): [unknown[], unknown] | null {
    if (Array.isArray(a)) return optional(b) ? [a, b] : null;
    if (a == null) return optional(b) ? [[], b] : null;
    return typeof a === 'object' ? [[], a] : null;
}

/** util.promisify's form of exec and execFile, made of `start` as Node makes it (lib/child_process.js, customPromiseExecFunction). */
function promisedExec(start: Callable): unknown {
    return (...args: unknown[]) => {
        let child: unknown;
        const promise = new Promise((resolve, reject) => {
            child = Reflect.apply(start, undefined, [...args, (error: (Error & { stdout?: unknown; stderr?: unknown }) | null, stdout: unknown, stderr: unknown) => {
                if (error !== null) reject(Object.assign(error, { stdout, stderr }));
                else resolve({ stdout, stderr });
            }]);
        });
        return Object.assign(promise, { child });
    };
}

function confineChildren(): void {
    // Each function by its own arguments, as Node normalizes them (lib/child_process.js); a call Node would refuse is handed to it
    // as it is, and it throws before any process starts.
    const confineStart = (name: string, confined: (args: unknown[]) => unknown[] | null, promised?: (replacement: Callable) => unknown): void => {
        replace(childProcess, name, (original, self, args) => Reflect.apply(original, self, confined(args) ?? args), promised);
    };
    // spawn(file, args?, options?) and its synchronous twin.
    const spawned = ([file, a, b]: unknown[]): unknown[] | null => {
        const given = argumentsAndOptions(a, b);
        if (given === null) return null;
        const confined = confinedOptions(given[1]);
        return [file, withPreload(file, given[0], confined), confined];
    };
    confineStart('spawn', spawned);
    confineStart('spawnSync', spawned);
    // execFile(file, args?, options?, callback?) and execFileSync(file, args?, options?), as normalizeExecFileArgs reads them.
    const filed = ([file, a, b, c]: unknown[]): unknown[] | null => {
        let [args, options, callback] = [a, b, c];
        if (Array.isArray(args) || args == null) {
            // as given
        } else if (typeof args === 'object') {
            [args, options, callback] = [undefined, args, options];
        } else if (typeof args === 'function') {
            [args, options, callback] = [undefined, undefined, args];
        } else {
            return null;
        }
        if (typeof options === 'function') [options, callback] = [undefined, options];
        if (!optional(options)) return null;
        const confined = confinedOptions(options);
        return [file, withPreload(file, (args ?? []) as unknown[], confined), confined, callback];
    };
    confineStart('execFile', filed, promisedExec);
    confineStart('execFileSync', (args) => filed(args)?.slice(0, 3) ?? null);
    // exec(command, options?, callback?) and execSync(command, options?): a shell's, whose command line is its own.
    confineStart('exec', ([command, a, b]) => {
        const [options, callback] = typeof a === 'function' ? [undefined, a] : [a, b];
        return optional(options) ? [command, confinedOptions(options), callback] : null;
    }, promisedExec);
    confineStart('execSync', ([command, options]) => (optional(options) ? [command, confinedOptions(options)] : null));
    // fork(modulePath, args?, options?): a process of this runtime, whose options to it are execArgv, this process's unless given.
    confineStart('fork', ([modulePath, a, b]) => {
        const given = argumentsAndOptions(a, b);
        if (given === null) return null;
        const confined = confinedOptions(given[1]);
        const execArgv = (confined.execArgv ?? process.execArgv) as string[];
        if (!execArgv.includes(PRELOAD_ARGUMENT)) confined.execArgv = [PRELOAD_ARGUMENT, ...execArgv];
        return [modulePath, given[0], confined];
    });
}

function confineWorkers(): void {
    const threads = workerThreads as { Worker: typeof workerThreads.Worker };
    const Original = threads.Worker;
    threads.Worker = class Worker extends Original {
        constructor(filename: string | URL, options?: WorkerOptions) {
            const execArgv = options?.execArgv;
            const preloaded = execArgv === undefined || execArgv.includes(PRELOAD_ARGUMENT);
            // An environment of its own is the worker's process.env, which its fetch and http read a proxy from, and the one Node
            // reads the worker's NODE_OPTIONS from, its preload among them (measured): so it is given the scrub and the preload, as
            // a process's is. SHARE_ENV, and none given, are this process's, confined already.
            const env = options?.env;
            const own = env !== null && typeof env === 'object';
            super(filename, preloaded && !own ? options : {
                ...options,
                ...(preloaded ? {} : { execArgv: [PRELOAD_ARGUMENT, ...execArgv] }),
                ...(own ? { env: childEnvironment(env as NodeJS.ProcessEnv) } : {}),
            });
        }
    };
}

/** Installs the confinement in this process: what tools/tests/preload.ts runs, first, in every Node process of a run. */
export function confine(): void {
    confineSockets();
    confineDatagrams();
    confineLookups();
    confineChildren();
    confineWorkers();
    // A builtin's named exports are bindings an ES module reads apart from its object: synced, so that `import { lookup }` and
    // `import { spawn }` are the confined ones.
    syncBuiltinESMExports();
}

/**
 * The lines tools/ci evaluates, so that every gate and the tests run under the scrub and the preload, from this one source: each
 * variable that brings a proxy in unset, and NODE_OPTIONS the preload alone. A name no shell can hold as a variable cannot be
 * unset by one, and no tool reads a proxy by such a name.
 */
export function shellLines(env: NodeJS.ProcessEnv): string {
    const quote = (text: string): string => `'${text.replaceAll('\'', '\'\\\'\'')}'`;
    const unset = Object.keys(env).filter((name) => PROXY_VARIABLE.test(name) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)).sort();
    return [...unset.map((name) => `unset ${name}`), `export NODE_OPTIONS=${quote(PRELOAD_OPTION)}`, ''].join('\n');
}

// Run as a script, not when imported (../script.ts): `sh` prints the lines tools/ci evaluates.
if (invokedAsScript(import.meta.filename)) {
    if (process.argv[2] === 'sh' && process.argv.length === 3) {
        process.stdout.write(shellLines(process.env));
    } else {
        process.stderr.write('usage: tools/tests/confinement.ts sh\n');
        process.exitCode = 64;
    }
}
