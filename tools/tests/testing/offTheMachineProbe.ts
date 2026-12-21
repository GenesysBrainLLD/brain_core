// TEST FIXTURE. What a process or a worker a run starts finds of the confinement (tools/tests/confinement.ts), each probe floored
// so that, confined or not, nothing of it leaves the machine: an address off the machine is connected to from an address the
// machine does not hold, so that a connection the confinement let through fails at its bind, before any packet is sent; a name
// off it is connected to with dns.lookup, which net reads at each connection (measured), replaced by the probe with a lookup that
// keeps what it is asked and answers no address, so that a connection the confinement let through looks nothing up; and a
// proxy, where one reaches the probe, is a sentinel on the loopback that forwards nothing off it. Each floor is shown to be there
// in the same run by a target the confinement admits, which meets it. tools/tests/confinementRun.test.ts runs it through tools/tests/testing/confinedStarts.ts: as a process
// it prints its report, as a worker it posts it.

import dns from 'node:dns';
import http from 'node:http';
import net from 'node:net';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { invokedAsScript } from '../../script.ts';
import { PRELOAD_ARGUMENT, PRELOAD_OPTION, PROXY_VARIABLE } from '../confinement.ts';

/** What the probe found: of the confinement, each refusal's code, and of each floor, what met it. */
export type ProbeReport = {
    /** Whether NODE_OPTIONS, and the command line, name the preload. */
    readonly nodeOptions: boolean;
    readonly execArgv: boolean;
    /** The variables that bring a proxy in, by name, that it was given. */
    readonly proxies: readonly string[];
    /** A connection to 192.0.2.1 from 192.0.2.77, which the machine does not hold: its code. */
    readonly address: string;
    /** A connection to example.invalid: its code, and what the floor of a lookup was asked. */
    readonly name: string;
    readonly lookups: readonly string[];
    /** The floors, met by targets the confinement admits: the bind's failure, and the floor of a lookup asked, for localhost. */
    readonly addressFloor: string;
    readonly nameFloor: string;
    readonly floorLookups: readonly string[];
    /** A name of the probe's own, through a lookup of its own answering 192.0.2.1, and answering 127.0.0.1: each from 192.0.2.77. */
    readonly ownAddress: string;
    readonly ownFloor: string;
    /** With a proxy's variables given: http to example.invalid, the floor of a lookup asked, and fetch to the double on the loopback. */
    readonly proxied?: { readonly http: string; readonly lookups: readonly string[]; readonly fetch: string };
};

const NOT_HELD = '192.0.2.77';
const STOPPED = 'TEST_PROBE_LOOKUP';

/** What the floor of a lookup was asked, since it was last read. */
const asked: string[] = [];

/** The floor of a lookup: dns.lookup, which net reads at each connection, replaced by one that keeps what it is asked and answers no address. */
function floorTheLookup(): void {
    (dns as { lookup: unknown }).lookup = (hostname: unknown, ...rest: unknown[]): void => {
        asked.push(String(hostname));
        process.nextTick(rest.at(-1) as (error: Error) => void, Object.assign(new Error('the probe\'s floor of a lookup, which looks nothing up'), { code: STOPPED }));
    };
}

/** A lookup of the probe's own that answers `address` for any name, as net asks it: one address, or all of them. */
function answering(address: string): net.LookupFunction {
    return ((_: string, options: { all?: boolean }, done: (...answer: unknown[]) => void) => process.nextTick(() => (options?.all
        ? done(null, [{ address, family: 4 }]) : done(null, address, 4)))) as unknown as net.LookupFunction;
}

/** A connection's outcome: 'connected', or its error's code. */
const connecting = (options: net.NetConnectOpts): Promise<string> => new Promise((resolve) => {
    const socket = net.connect(options);
    socket.once('connect', () => {
        socket.destroy();
        resolve('connected');
    });
    socket.once('error', (error: NodeJS.ErrnoException) => resolve(String(error.code)));
});

export async function probe(double: number | null): Promise<ProbeReport> {
    floorTheLookup();
    const name = await connecting({ host: 'example.invalid', port: 9 });
    const lookups = asked.splice(0);
    const nameFloor = await connecting({ host: 'localhost', port: 9 });
    const floorLookups = asked.splice(0);
    const report: ProbeReport = {
        nodeOptions: (process.env.NODE_OPTIONS ?? '').includes(PRELOAD_OPTION),
        execArgv: process.execArgv.includes(PRELOAD_ARGUMENT),
        proxies: Object.keys(process.env).filter((name) => PROXY_VARIABLE.test(name)).sort(),
        address: await connecting({ host: '192.0.2.1', port: 9, localAddress: NOT_HELD }),
        name,
        lookups,
        addressFloor: await connecting({ host: '127.0.0.1', port: 9, localAddress: NOT_HELD }),
        nameFloor,
        floorLookups,
        ownAddress: await connecting({ host: 'own.example.invalid', port: 9, localAddress: NOT_HELD, lookup: answering('192.0.2.1') }),
        ownFloor: await connecting({ host: 'own.example.invalid', port: 9, localAddress: NOT_HELD, lookup: answering('127.0.0.1') }),
    };
    if (double === null) return report;
    const viaHttp = await new Promise<string>((resolve) => {
        http.get({ host: 'example.invalid', port: 80, path: '/' }, (res) => {
            res.resume();
            resolve(`status ${res.statusCode}`);
        }).once('error', (error: NodeJS.ErrnoException) => resolve(String(error.code)));
    });
    const viaFetch = await fetch(`http://127.0.0.1:${double}/proxied`).then((res) => `status ${res.status}`,
        (error: Error & { cause?: { code?: string } }) => String(error.cause?.code ?? error.message));
    return { ...report, proxied: { http: viaHttp, lookups: asked.splice(0), fetch: viaFetch } };
}

// As a process (../../script.ts): the double's port, if any, its argument, the report on stdout. As a worker, which imports it:
// its data, the report posted.
if (isMainThread && invokedAsScript(import.meta.filename)) {
    const given = process.argv[2];
    process.stdout.write(`${JSON.stringify(await probe(given === undefined ? null : Number(given)))}\n`);
} else if (!isMainThread) {
    parentPort?.postMessage(await probe((workerData as { double?: number } | null)?.double ?? null));
}
