// TEST FIXTURE. The floor beneath a confinement a lesson installs (tools/tests/confinement.test.ts): where a connection, a
// datagram or a lookup would be made, every call the confinement above let through is seen, and none reaches the network but
// one to the lesson's own loopback. So a refusal is shown to be the confinement's, before any lookup or connection -- the floor
// saw nothing of it --, against the calls it admits, which the floor sees, in the same run; and a confinement that let
// something through, as a mutation of it would, meets the floor, which stops it, so that no lesson ever looks a name up or sends
// a packet off the machine.
// Written apart from the confinement's code on purpose, and smaller: a mutation of the confinement must not be a mutation of
// its floor. It lets through a connection or a datagram to an address the lesson names (`through`), a Unix socket the lesson
// names, and a lookup of localhost, which a connection to localhost makes; every query of c-ares and every reverse lookup it
// stops, seen. A call it stops fails as Node fails one whose lookup failed, its code FLOOR_REACHED.

import dgram from 'node:dgram';
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';

export const FLOOR_REACHED = 'FLOOR_REACHED';

/** A call that reached the floor: which, and what it would reach. */
export type Reached = { readonly call: string; readonly target: string };

export type Floor = {
    /** Every call that reached the floor since the last take(), in order; taking them empties the list. */
    take(): Reached[];
};

type Callable = (this: unknown, ...args: unknown[]) => unknown;

const stopped = (call: string, target: string): Error =>
    Object.assign(new Error(`${call} of ${target} reached the floor beneath the confinement, and was stopped there`), { code: FLOOR_REACHED });

/**
 * Installs the floor over what this process has now: below a confinement installed after it. `through` names the addresses, the
 * names and the socket paths it lets reach the network; anything else it stops. A connection by a name it lets through that brings
 * a lookup of its own has that lookup's answers held to `through` as well, each answer let through seen.
 */
export function installFloor(through: readonly string[]): Floor {
    const seen: Reached[] = [];
    const lets = new Set(through);
    const wrap = (object: object, name: string, at: (self: unknown, args: unknown[]) => { target: string; passes: boolean },
        stop: (self: unknown, args: unknown[], error: Error) => unknown, call = name): void => {
        const host = object as Record<string, unknown>;
        const original = host[name] as Callable | undefined;
        if (typeof original !== 'function') return;
        const floored = function (this: unknown, ...args: unknown[]): unknown {
            const { target, passes } = at(this, args);
            seen.push({ call, target });
            return passes ? Reflect.apply(original, this, args) : stop(this, args, stopped(call, target));
        };
        for (const symbol of Object.getOwnPropertySymbols(original)) {
            Object.defineProperty(floored, symbol, Object.getOwnPropertyDescriptor(original, symbol)!);
        }
        host[name] = floored;
    };
    const lastCallback = (args: unknown[]): ((error: Error) => void) | undefined =>
        [...args].reverse().find((a) => typeof a === 'function') as ((error: Error) => void) | undefined;

    // A connection: its options' path or host, or its port and host, as Node's own forms give them; options that name no host
    // are localhost's, as Node reads them.
    wrap(net.Socket.prototype, 'connect', (_, args) => {
        const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
        const object = first !== null && typeof first === 'object';
        const options = (object ? first : {}) as { path?: unknown; host?: unknown };
        const target = typeof options.path === 'string' && options.path !== '' ? options.path
            : typeof options.host === 'string' && options.host !== '' ? options.host : typeof args[1] === 'string' ? args[1]
                : object ? 'localhost' : String(first);
        return { target, passes: lets.has(target) };
    }, (self, _, error) => {
        process.nextTick(() => (self as net.Socket).destroy(error));
        return self;
    }, 'a connection');
    // Over it, a lookup the connection brings of its own held to `through`: each answer seen, one off the list stopped.
    const named = net.Socket.prototype.connect as unknown as Callable;
    (net.Socket.prototype as unknown as { connect: Callable }).connect = function (this: unknown, ...args: unknown[]): unknown {
        const [options, callback] = (Array.isArray(args[0]) ? args[0] : args) as unknown[];
        const lookup = options !== null && typeof options === 'object' ? (options as { lookup?: unknown }).lookup : undefined;
        if (typeof lookup !== 'function') return Reflect.apply(named, this, args);
        const held = (hostname: unknown, given: unknown, done: Callable): unknown => Reflect.apply(lookup as Callable, undefined, [hostname, given,
            (error: unknown, ...answer: unknown[]) => {
                if (error) return done(error);
                const addresses = Array.isArray(answer[0]) ? (answer[0] as { address?: unknown }[]).map((a) => String(a?.address)) : [String(answer[0])];
                for (const address of addresses) seen.push({ call: 'an answer', target: address });
                const away = addresses.find((address) => !lets.has(address));
                return away === undefined ? done(null, ...answer) : done(stopped('an answer', away));
            }]);
        return Reflect.apply(named, this, [{ ...(options as object), lookup: held }, ...(typeof callback === 'function' ? [callback] : [])]);
    };
    // A datagram: its address, the fifth argument or the third, as send's two forms place it.
    wrap(dgram.Socket.prototype, 'send', (_, args) => {
        const target = String(typeof args[4] === 'string' ? args[4] : args[2]);
        return { target, passes: lets.has(target) };
    }, (self, args, error) => {
        const callback = lastCallback(args);
        process.nextTick(() => (callback ? callback(error) : (self as dgram.Socket).emit('error', error)));
    }, 'a datagram');
    wrap(dgram.Socket.prototype, 'connect', (_, args) => ({ target: String(args[1]), passes: lets.has(String(args[1])) }), (self, args, error) => {
        const callback = lastCallback(args);
        process.nextTick(() => (callback ? callback(error) : (self as dgram.Socket).emit('error', error)));
    }, 'a datagram socket\'s connect');
    // A lookup of localhost through, which a connection to localhost makes, and of an address let through, which a server's
    // listen makes of its own and Node answers without the system; every reverse lookup and every query of c-ares stopped.
    const looked = (args: unknown[]): { target: string; passes: boolean } =>
        ({ target: String(args[0]), passes: args[0] === 'localhost' || lets.has(String(args[0])) });
    const byCallback = (_: unknown, args: unknown[], error: Error): undefined => {
        process.nextTick(lastCallback(args) as (error: Error) => void, error);
        return undefined;
    };
    const byPromise = (_: unknown, __: unknown[], error: Error): Promise<never> => Promise.reject(error);
    const queries = Object.getOwnPropertyNames(dns.Resolver.prototype).filter((name) => name !== 'constructor');
    for (const [module, Resolver, stop] of [[dns, dns.Resolver, byCallback], [dns.promises, dns.promises.Resolver, byPromise]] as const) {
        wrap(module, 'lookup', (_, args) => looked(args), stop, 'a lookup');
        wrap(module, 'lookupService', (_, args) => ({ target: String(args[0]), passes: false }), stop, 'a reverse lookup');
        for (const name of queries) {
            wrap(module, name, (_, args) => ({ target: String(args[0]), passes: false }), stop, `a query, ${name}`);
            wrap(Resolver.prototype, name, (_, args) => ({ target: String(args[0]), passes: false }), stop, `a query, ${name}`);
        }
    }
    syncBuiltinESMExports();
    return { take: () => seen.splice(0, seen.length) };
}
