// TEST FIXTURE. A process of a run, confined by the preload it was started with, that starts the probe
// (tools/tests/testing/offTheMachineProbe.ts) every way a test may: by child_process's spawn, spawnSync, execFile, execFileSync,
// exec, execSync and fork, and through a shell, each with an environment written from nothing; once with a proxy's variables
// it gives the process, toward a sentinel; and in a worker, from a file, from a string of CommonJS and from one of an ES module,
// with an execArgv of its own, and with an environment of its own that holds a proxy's variables, toward the sentinel. It prints
// one report by way. tools/tests/confinementRun.test.ts starts it twice: confined through NODE_OPTIONS alone, and through its
// command line alone, as a runtime that reads no NODE_OPTIONS leaves it.
//   node --require=<tools/tests/preload.ts> tools/tests/testing/confinedStarts.ts <the sentinel's URL> <the double's port>

import { exec, execFile, execFileSync, execSync, fork, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { ProbeReport } from './offTheMachineProbe.ts';

const [sentinel, double] = process.argv.slice(2) as [string, string];
const PROBE = join(import.meta.dirname, 'offTheMachineProbe.ts');
const PROBE_URL = pathToFileURL(PROBE).href;
const NODE = process.execPath;
/** An environment written from nothing: whatever the confinement gives a process, it gives it from this. */
const NOTHING = {};
const quoted = (text: string): string => `'${text.replaceAll('\'', '\'\\\'\'')}'`;
const COMMAND = `${quoted(NODE)} ${quoted(PROBE)}`;

const report = (out: string): ProbeReport => JSON.parse(out.trim().split('\n').at(-1) ?? 'null') as ProbeReport;

function collected(child: ChildProcess): Promise<ProbeReport> {
    let out = '';
    child.stdout?.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8');
    });
    return new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', () => resolve(report(out)));
    });
}

/**
 * A worker's report, once the worker has ended on its own: one terminated the moment it posts, while its module's top-level await is
 * still settling, may abort the whole process, V8's "Check failed: (location_) != nullptr" in its async module's evaluation, the
 * preload given or not (measured).
 */
function inWorker(make: () => Worker): Promise<ProbeReport> {
    return new Promise((resolve, reject) => {
        const worker = make();
        let posted: ProbeReport | undefined;
        worker.once('message', (message: ProbeReport) => {
            posted = message;
        });
        worker.once('error', reject);
        worker.once('exit', (code) => {
            if (posted !== undefined && code === 0) resolve(posted);
            else reject(new Error(`the worker ended with ${code}, ${posted === undefined ? 'no report' : 'its report'} posted`));
        });
    });
}

const piped = ['ignore', 'pipe', 'inherit'] as const;
/** The variables a proxy is brought in by, toward the sentinel. */
const PROXIED = {
    HTTP_PROXY: sentinel, HTTPS_PROXY: sentinel, ALL_PROXY: sentinel, http_proxy: sentinel, https_proxy: sentinel, all_proxy: sentinel,
    NO_PROXY: '', no_proxy: '', NODE_USE_ENV_PROXY: '1', NODE_OPTIONS: '--use-env-proxy',
};
const reports: Record<string, ProbeReport> = {
    spawn: await collected(spawn(NODE, [PROBE], { env: NOTHING, stdio: [...piped] })),
    spawnSync: report(spawnSync(NODE, [PROBE], { env: NOTHING, encoding: 'utf8' }).stdout),
    execFile: await new Promise((resolve, reject) => {
        execFile(NODE, [PROBE], { env: NOTHING }, (error, out) => (error ? reject(error) : resolve(report(out))));
    }),
    execFileSync: report(execFileSync(NODE, [PROBE], { env: NOTHING, encoding: 'utf8' })),
    exec: await new Promise((resolve, reject) => {
        exec(COMMAND, { env: NOTHING }, (error, out) => (error ? reject(error) : resolve(report(out))));
    }),
    execSync: report(execSync(COMMAND, { env: NOTHING, encoding: 'utf8' })),
    fork: await collected(fork(PROBE, [], { env: NOTHING, silent: true })),
    shell: await collected(spawn('/bin/sh', ['-c', `exec ${COMMAND}`], { env: NOTHING, stdio: [...piped] })),
    // The variables a proxy is brought in by, given by the test itself, toward the sentinel: a fetch to the double and a request of
    // http, each as the proxy would take them.
    proxied: await collected(spawn(NODE, [PROBE, double], { stdio: [...piped], env: PROXIED })),
    workerFile: await inWorker(() => new Worker(new URL(PROBE_URL))),
    workerCommonJs: await inWorker(() => new Worker(`import(${JSON.stringify(PROBE_URL)});`, { eval: true })),
    workerModule: await inWorker(() => new Worker(`import ${JSON.stringify(PROBE_URL)};`, { eval: true })),
    workerOwnExecArgv: await inWorker(() => new Worker(new URL(PROBE_URL), { execArgv: [] })),
    // The same variables in a worker's environment of its own, which its fetch and http read.
    workerProxied: await inWorker(() => new Worker(new URL(PROBE_URL), { env: PROXIED, workerData: { double: Number(double) } })),
};
process.stdout.write(`${JSON.stringify(reports)}\n`);
