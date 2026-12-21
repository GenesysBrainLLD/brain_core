// The names the rehearsal reaches at addresses it is given (GENESYSBRAIN_REHEARSAL_HOSTS), as curl's
// --resolve gives them without a port: an installation whose names no DNS holds yet -- test names, a new installation before its names
// are published, a second one beside another on one host -- is rehearsed from a machine whose resolver does not know them, its hosts file
// as it is. Node's two lookups answer exactly those names at their addresses, in any case of their letters, and the system's resolver every other:
// in the run's own process, where its doors and the issuer's sign-ins call (installed.ts), and in every Node child it starts, whose preload
// this module is (rehearsal.ts). A connection made by such a name still names it, its TLS server name and its certificate's check among it.
// The Python door answers the names its own way (python.py).

import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import { isIP } from 'node:net';
import { promisify } from 'node:util';

/** The setting's name, among the rehearsal's (environment.ts, SETTINGS). */
export const HOSTS_SETTING = 'GENESYSBRAIN_REHEARSAL_HOSTS';

/** Each name given, in lower case, and the address it is reached at. */
export type Hosts = ReadonlyMap<string, string>;

/** This module as a Node child's preload, in its NODE_OPTIONS: quoted as Node reads that variable, so that a path with a space stays one option. */
export const PRELOAD_OPTION = `--import="${import.meta.filename.replace(/["\\]/g, '\\$&')}"`;

/** A name in lower case, its ASCII letters alone: no letter of another script folds into a name given. */
const lowered = (name: string): string => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

/** A label of a DNS name: letters, digits and hyphens, a hyphen at neither end, 63 at the most. */
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** A DNS name in lower case: its labels between dots, 253 characters at the most, and no address. */
const isName = (name: string): boolean => name.length <= 253 && name.split('.').every((label) => LABEL.test(label)) && isIP(name) === 0;

/**
 * The names `value` gives, `name=address[,name=address]...`, each in lower case and at its address; or what it requires where it is of
 * another form, never what it held, and no name then. Unset or empty, it gives none.
 */
export function hostsOf(value: string | undefined): { readonly hosts: Hosts; readonly problem: string | null } {
    const hosts = new Map<string, string>();
    const refused = (problem: string) => ({ hosts: new Map<string, string>(), problem });
    for (const pair of value === undefined || value === '' ? [] : value.split(',')) {
        const [given = '', ...after] = pair.split('=');
        const [name, address] = [lowered(given), after.join('=')];
        if (!isName(name)) return refused('name=address pairs, separated by commas, each name a DNS one -- letters, digits and hyphens between dots --, are required');
        if (isIP(address) === 0) return refused('name=address pairs, separated by commas, each address an IPv4 or IPv6 one, are required');
        if (hosts.has(name)) return refused('each name once');
        hosts.set(name, address);
    }
    return { hosts, problem: null };
}

/**
 * What a Node child of the run's is given in its environment beside its own, to reach the names as the run does: this module as its
 * preload, and the names, written as the setting writes them. Nothing where none is given, its environment then what it was.
 */
export function preloadOf(hosts: Hosts): Readonly<Record<string, string>> {
    return hosts.size === 0 ? {} : { NODE_OPTIONS: PRELOAD_OPTION, [HOSTS_SETTING]: [...hosts].map(([name, address]) => `${name}=${address}`).join(',') };
}

type Answer = { readonly address: string; readonly family: number };

/** The family a lookup's options ask, as Node reads them -- a number, or an object's family, its number or its name --, 0 for any. */
function familyOf(options: unknown): number {
    const family = typeof options === 'object' && options !== null ? (options as { readonly family?: unknown }).family : options;
    return family === 'IPv4' ? 4 : family === 'IPv6' ? 6 : typeof family === 'number' ? family : 0;
}

/** Whether a lookup's options ask every address, an array of them, as a connection that tries each family in turn asks. */
const allOf = (options: unknown): boolean => typeof options === 'object' && options !== null && (options as { readonly all?: unknown }).all === true;

/** A name with no address of the family asked, as Node says it of one the system holds none of that family for: getaddrinfo's ENOTFOUND. */
const notFound = (name: string): NodeJS.ErrnoException => Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND', syscall: 'getaddrinfo', hostname: name });

/**
 * Node's lookups, which net, tls, http, https and fetch connect through, answering each name of `hosts` at its address in any case of its
 * letters: one address, or all in an array, of the family asked (the options' family and `all` alone read), none of another. Every other
 * name, and a call whose name or callback Node refuses, goes to the lookup that stood before. None given, nothing changes.
 */
export function resolving(hosts: Hosts): void {
    if (hosts.size === 0) return;
    const answersOf = (name: unknown, options: unknown): Answer[] | null => {
        const address = typeof name === 'string' ? hosts.get(lowered(name)) : undefined;
        if (address === undefined) return null;
        const family = familyOf(options);
        return family === 0 || family === isIP(address) ? [{ address, family: isIP(address) }] : [];
    };
    const before = dns.lookup;
    const lookup = function (this: unknown, ...args: unknown[]): unknown {
        const [name, options, callback] = args;
        const [asked, done] = typeof options === 'function' ? [undefined, options] : [options, callback];
        const answers = typeof done === 'function' ? answersOf(name, asked) : null;
        if (answers === null || typeof done !== 'function') return Reflect.apply(before, this, args);
        const [first] = answers;
        if (first === undefined) process.nextTick(done, notFound(name as string));
        else if (allOf(asked)) process.nextTick(done, null, answers);
        else process.nextTick(done, null, first.address, first.family);
        return {};
    };
    // What util.promisify reads of Node's own, the names of its answer's two values, so that a lookup promisified answers as Node's does.
    for (const symbol of Object.getOwnPropertySymbols(before).filter((held) => held !== promisify.custom)) {
        Object.defineProperty(lookup, symbol, Object.getOwnPropertyDescriptor(before, symbol)!);
    }
    const beforePromised = dns.promises.lookup;
    const promised = function (this: unknown, ...args: unknown[]): Promise<unknown> {
        const [name, options] = args;
        const answers = answersOf(name, options);
        if (answers === null) return Reflect.apply(beforePromised, this, args) as Promise<unknown>;
        const [first] = answers;
        if (first === undefined) return Promise.reject(notFound(name as string));
        return Promise.resolve(allOf(options) ? answers : first);
    };
    dns.lookup = lookup as typeof dns.lookup;
    dns.promises.lookup = promised as typeof dns.promises.lookup;
    // An import by name, `import { lookup } from 'node:dns'`, given them as the module's own property is.
    syncBuiltinESMExports();
}

// The preload of a Node child of the run's, which its NODE_OPTIONS names: the names of its environment answered so before any module of
// the child's own runs. A process that imports this module and was not started with it, the run's own among them, is left as it is.
if (process.env.NODE_OPTIONS?.includes(PRELOAD_OPTION) === true) {
    const { hosts, problem } = hostsOf(process.env[HOSTS_SETTING]);
    if (problem !== null) throw new Error(`${HOSTS_SETTING}: ${problem}`);
    resolving(hosts);
}
