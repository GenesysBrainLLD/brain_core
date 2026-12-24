// TEST MATERIAL ONLY. The product as processes, for the lessons of the command that turns it on (tools/product/up.test.ts, up.refused.test.ts,
// up.ends.test.ts): ./tools/up as a person types it, on a folder of a suite's own and a database of its own on the server the suites share,
// the NER and the judge each its double on a socket, unless a run starts the two itself; what a run wrote, how it and its processes ended,
// and what is left of it: a port, a process, a session, a file.

import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DELIVERED_ROLES, clusterLock, createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../../services/core/src/repositories/testing/scratchDatabase.ts';
import { judgeDouble } from '../../../services/masker/src/judge/testing/judgeDouble.ts';
import type { NerPort } from '../../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import { MASKER_ENV } from '../../../services/masker/src/server/compose.ts';
import { REPO } from '../../clients/testing/world.ts';
import { within } from '../../tests/testing/within.ts';
import { DATABASE_NAME_VARIABLE } from '../database.ts';
import { judgeOnSocket } from './judgeSocket.ts';
import { nerOnSocket } from './nerSocket.ts';
import { takeDown } from './productDatabase.ts';

/** The bound of a lesson that turns the product on. */
export const WAITS = { timeout: 120_000 };
/** The names the NER's double reads. */
export const NAMES = ['Zorabel Nuvvik', 'Orsolya Thrennick'];

/** How a run ended: its exit code, or the signal that ended it. */
export type Ending = { readonly code: number | null; readonly signal: string | null };

export type Up = {
    readonly pid: number;
    /** All it wrote, on both streams. */
    readonly text: () => string;
    /** The first line of its stdout that matches, at once when one has come. */
    until(pattern: RegExp): Promise<RegExpExecArray>;
    /** Its exit, its pipes perhaps still open: a process it started that outlives it holds them. */
    readonly exited: Promise<Ending>;
    /** Its exit, and its pipes closed: all it wrote, read. */
    readonly ended: Promise<Ending>;
    /** Its stdout's reader gone. */
    unread(): void;
    /**
     * Once it has exited, which of `pids`, processes it started, are left, then whether its pipes are still open, each awaited in turn within
     * ENDS_WITHIN_MS in all, since nothing of the run waits for them; at the bound what is left is ended, each process killed, each pipe closed.
     */
    remains(pids: readonly number[]): Promise<{ readonly alive: number[]; readonly open: boolean }>;
};

/** A command as the product printed it, run by a shell to its end: its exit code and what it wrote. */
export const inShell = (line: string): Promise<{ readonly code: number | null; readonly text: string }> => new Promise((resolve) => {
    const child = spawn('sh', ['-c', line], { stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => { text += chunk.toString('utf8'); });
    child.on('close', (code) => resolve({ code, text }));
});

/** The processes under one, by their pids. */
export function under(pid: number): number[] {
    const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number) as [number, number]);
    const children = rows.filter(([, parent]) => parent === pid).map(([child]) => child);
    return children.flatMap((child) => [child, ...under(child)]);
}
export const alive = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};
/** A process killed, if it is still there: one that ended since it was looked at is gone all the same. */
export const end = (pid: number): void => {
    try {
        process.kill(pid, 'SIGKILL');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
};
export const listens = (port: number): Promise<boolean> => new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
});

/** A run's keeper, the one process the command starts (keeper.ts). */
export const keeperOf = (run: Up): number => Number(execFileSync('pgrep', ['-P', String(run.pid), '-f', 'keeper.ts'], { encoding: 'utf8' }).trim());

/** The line the doubles end with. */
export const DOUBLES_STOPPED = '"message":"doubles_stopped"';

/**
 * The ends a run's lines say, in their order: the core's two, then the masker, then each of `after` -- what the masker asks, a process's
 * name and what its line says --, after the masker.
 */
export function endedInTheirOrder(run: Up, after: ReadonlyArray<readonly [string, string]>): void {
    const at = ([name, said]: readonly [string, string]) => run.text().search(new RegExp(`^${name} .*${said}`, 'm'));
    const core = [['api', '"message":"core_stopped"'], ['worker', '"message":"core_stopped"']] as const;
    const masker = at(['masker', '"message":"masker_stopped"']);
    assert.ok(core.every((end) => at(end) !== -1 && at(end) < masker) && after.every((end) => at(end) > masker), run.text());
}

/** How long a lesson waits for a run's processes to end where nothing of the run waits for them: its command killed, or its keeper. */
export const ENDS_WITHIN_MS = 15_000;

/** When each of `pids` is gone, in milliseconds from the call, looked at every 5 ms until all are or `bound` passes. */
export async function goneAt(pids: readonly number[], bound: number): Promise<Map<number, number>> {
    const gone = new Map<number, number>();
    for (const since = performance.now(); gone.size < pids.length && performance.now() - since < bound;) {
        for (const pid of pids) if (!gone.has(pid) && !alive(pid)) gone.set(pid, performance.now() - since);
        await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
    return gone;
}

/** Every file under a folder, by its path in it, in their order; one that is no file, a lock or a socket, is said to be none. */
export const filesUnder = (folder: string, at = ''): string[] => readdirSync(join(folder, at), { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesUnder(folder, join(at, entry.name)) : [entry.isFile() ? join(at, entry.name) : `${join(at, entry.name)}, no file`])).sort();

/** Every secret of the folder, and of the server's: none is said. */
export function secretsOf(folder: string): string[] {
    const read = (...path: string[]) => readFileSync(join(folder, ...path), 'utf8').trim();
    const walk = (value: unknown): string[] => (value !== null && typeof value === 'object'
        ? Object.entries(value).flatMap(([name, inner]) => (typeof inner === 'string' && (name === 'd' || name === 'key') ? [inner] : walk(inner))) : []);
    const keys = ['core', 'masker'].map((name) => read('material', 'channel', `${name}.key`)).concat(['edge', 'provider'].map((name) => read('material', 'localhost', `${name}.key`)));
    return [
        new URL(read('database-url')).password, read('material', 'core', 'ticket-key'), read('material', 'core', 'identity-client-secret'), read('material', 'core', 'models-key'),
        (JSON.parse(read('material', 'provider', 'person.json')) as { readonly password: string }).password,
        ...walk(JSON.parse(read('material', 'masker', 'test-secrets.json'))), ...walk(JSON.parse(read('material', 'recovery', 'test-recovery-key.json'))),
        ...keys.map((pem) => pem.split('\n')[1] as string),
    ];
}

/** What the folder keeps of its own beside the material, as any run that ended leaves it: no lock, no socket. */
export const KEPT = ['database', 'database-url', 'ports.json'];

/**
 * An interpreter for a model's runtime as its start runs one (services/masker/ner-runtime/start.sh, services/masker/judge-runtime/start.sh):
 * handed what the real runtime is -- isolated, its server and its manifest, the weights the command was given, the folder's socket --, and
 * refusing anything else as the runtime's start fails; its double, on that socket, left there at its end with the lock beside it, its end said in a line.
 */
function interpreter({ root, folder }: { readonly root: string; readonly folder: string }, runtime: 'ner' | 'judge', weights: string): string {
    const module = (...path: string[]) => JSON.stringify(join(REPO, ...path));
    const of = (name: string) => join(REPO, 'services', 'masker', `${runtime}-runtime`, name);
    // The NER's start names its device, the CPU where the environment names none.
    const device = runtime === 'ner' ? ['--device', 'cpu'] : [];
    const given = ['-I', of('server.py'), '--manifest', of('model.json'), ...device, '--model-dir', weights, '--uds', join(folder, runtime, 's')];
    const script = join(root, runtime === 'ner' ? 'runtime.ts' : 'judge.ts');
    const serve = runtime === 'ner'
        ? [`import { nerDouble } from ${module('services', 'masker', 'src', 'ner', 'testing', 'nerDouble.ts')};`,
            `import { nerOnSocket } from ${module('tools', 'product', 'testing', 'nerSocket.ts')};`,
            `const serve = (socket) => nerOnSocket(socket, nerDouble({ names: ${JSON.stringify(NAMES.map((surface) => ({ surface, category: 'person' })))} }));`]
        : [`import { judgeDouble } from ${module('services', 'masker', 'src', 'judge', 'testing', 'judgeDouble.ts')};`,
            `import { judgeOnSocket } from ${module('tools', 'product', 'testing', 'judgeSocket.ts')};`,
            'const serve = (socket) => judgeOnSocket(socket, judgeDouble());'];
    writeFileSync(script, `import { writeFileSync } from 'node:fs';
${serve.join('\n')}
const given = ${JSON.stringify(given)};
if (JSON.stringify(process.argv.slice(2)) !== JSON.stringify(given)) {
    process.stderr.write('${runtime}: not the runtime\\'s arguments\\n');
    process.exit(2);
}
const socket = given.at(-1);
writeFileSync(socket + '.lock', '');
await serve(socket);
for (const signal of ['SIGINT', 'SIGHUP']) process.on(signal, () => {});
process.on('SIGTERM', () => { process.stdout.write('TEST the runtime ended\\n', () => process.exit(0)); });
`);
    const path = join(root, `${runtime}-interpreter`);
    writeFileSync(path, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o700 });
    return path;
}

export type UpWorld = Awaited<ReturnType<typeof upWorld>>;

/**
 * A suite's world: its folder, which no run has made yet, its settings' file, empty, its database, with nothing installed, and the NER's
 * double, `ner` where it is given. One that cannot be made whole lets go of what it had taken, so that its suite ends at once.
 */
export async function upWorld(ner: NerPort = nerDouble({ names: NAMES.map((surface) => ({ surface, category: 'person' as const })) })) {
    const closers: Array<() => unknown> = [];
    const close = async (): Promise<void> => { for (const closer of closers.splice(0).reverse()) await closer(); };
    try {
        return await made(ner, closers, close);
    } catch (error) {
        await close();
        throw error;
    }
}

async function made(ner: NerPort, closers: Array<() => unknown>, close: () => Promise<void>) {
    closers.push(await clusterLock(DELIVERED_ROLES, 'beside'));
    const scratch: ScratchDatabase = await createScratchDatabase({ install: false });
    closers.push(() => takeDown(scratch));
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'gb-up-')));
    closers.push(() => rmSync(root, { recursive: true, force: true }));
    chmodSync(root, 0o700);
    mkdirSync(join(root, 'ner'), { mode: 0o700 });
    mkdirSync(join(root, 'judge'), { mode: 0o700 });
    const folder = join(root, 'a product');
    const settings = join(root, 'settings');
    writeFileSync(settings, '', { mode: 0o600 });
    for (const [runtime, weights] of [['ner-runtime', 'weights'], ['judge-runtime', 'judge-weights']] as const) {
        for (const { path } of (JSON.parse(readFileSync(join(REPO, 'services', 'masker', runtime, 'model.json'), 'utf8')) as { readonly files: ReadonlyArray<{ readonly path: string }> }).files) {
            mkdirSync(dirname(join(root, weights, path)), { recursive: true });
            writeFileSync(join(root, weights, path), '');
        }
    }
    const runtime = await nerOnSocket(join(root, 'ner', 's'), ner);
    closers.push(() => runtime.close());
    const judge = await judgeOnSocket(join(root, 'judge', 's'), judgeDouble());
    closers.push(() => judge.close());
    /** The environment of a run, but what the suite's own process has. */
    const environment: Readonly<Record<string, string>> = {
        DATABASE_URL: maintenanceUrl(), [DATABASE_NAME_VARIABLE]: scratch.name, [MASKER_ENV.nerSocket]: join(root, 'ner', 's'), [MASKER_ENV.nerRuntime]: runtime.runtime,
        [MASKER_ENV.judgeSocket]: join(root, 'judge', 's'), [MASKER_ENV.judgeRuntime]: judge.fingerprint, TZ: 'Europe/Rome',
    };

    /** The command, in the lesson's folder unless told another's arguments, until its test ends: told to stop then, and at the bound ended with what it started. */
    function turnedOn(t: TestContext, given: Readonly<Record<string, string>>, argv: readonly string[] = [folder, '--settings', settings]): Up {
        const inherited = Object.entries(process.env).filter(([name]) => !/^(OPENAI_|GENESYSBRAIN_(CORE|MASKER|OIDC|MODEL|EMBEDDING|RELEASE)_|GB_NER_|GB_JUDGE_)/.test(name));
        const child = spawn(join(REPO, 'tools', 'up'), [...argv], { env: { ...Object.fromEntries(inherited), ...given }, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        const waiting: Array<() => void> = [];
        const tell = () => { for (const look of waiting.splice(0)) look(); };
        child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); tell(); });
        child.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
        const exited = new Promise<Ending>((resolve) => { child.on('exit', (code, signal) => { resolve({ code, signal }); }); });
        const ended = new Promise<Ending>((resolve) => { child.on('close', (code, signal) => { resolve({ code, signal }); tell(); }); });
        const close = () => { child.stdout.destroy(); child.stderr.destroy(); };
        t.after(async () => {
            const running = child.exitCode === null && child.signalCode === null;
            const started = running ? under(child.pid as number) : [];
            if (running) child.kill('SIGTERM');
            if (await within(ended.then(() => true), ENDS_WITHIN_MS, false)) return;
            for (const pid of [child.pid as number, ...started].filter(alive)) end(pid);
            close();
            await ended;
        });
        return {
            pid: child.pid as number,
            text: () => `${out}${err}`,
            until: (pattern) => new Promise((resolve, reject) => {
                const look = () => {
                    const found = pattern.exec(out);
                    if (found !== null) resolve(found);
                    else if (child.exitCode !== null || t.signal.aborted) reject(new Error(`no ${String(pattern)}:\n${out}\n${err}`));
                    else waiting.push(look);
                };
                t.signal.addEventListener('abort', look, { once: true });
                look();
            }),
            exited,
            ended,
            unread: () => { child.stdout.destroy(); },
            remains: async (pids) => {
                const since = performance.now();
                await goneAt(pids, ENDS_WITHIN_MS);
                const open = !await within(ended.then(() => true), Math.max(0, ENDS_WITHIN_MS - (performance.now() - since)), false);
                const living = pids.filter(alive);
                for (const pid of living) end(pid);
                if (open) {
                    close();
                    await ended;
                }
                return { alive: living, open };
            },
        };
    }

    /** The environment of a run that starts both runtimes itself, each on its interpreter for the lessons and its weights' empty files. */
    const ownRuntimes = (): Readonly<Record<string, string>> => ({
        [MASKER_ENV.nerSocket]: '', GB_NER_PYTHON: interpreter({ root, folder }, 'ner', join(root, 'weights')), GB_NER_WEIGHTS: join(root, 'weights'),
        [MASKER_ENV.judgeSocket]: '', GB_JUDGE_PYTHON: interpreter({ root, folder }, 'judge', join(root, 'judge-weights')), GB_JUDGE_WEIGHTS: join(root, 'judge-weights'),
    });

    /** Resolves once the core's role holds no session on the database: a backend takes its own moment to go once its connection has closed. */
    const sessionsGone = async (t: TestContext): Promise<void> => {
        const held = async () => (await scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_catalog.pg_stat_activity WHERE datname = ${scratch.name} AND usename = 'svc_core'`)[0]!.n;
        while (await held() > 0) {
            if (t.signal.aborted) throw new Error('a session of the core\'s is left on the database');
            await new Promise((resolve) => { setTimeout(resolve, 20); });
        }
    };

    /** The ports the folder keeps that something listens on. */
    const listening = async (): Promise<number[]> => {
        const ports = Object.values(JSON.parse(readFileSync(join(folder, 'ports.json'), 'utf8')) as Record<string, number>);
        return (await Promise.all(ports.map(async (port) => [port, await listens(port)] as const))).filter(([, on]) => on).map(([port]) => port);
    };

    /** What the folder keeps of its own beside the material (KEPT). */
    const kept = () => filesUnder(folder).filter((file) => !file.startsWith('material/'));

    /** A run that ended by itself, with a code, saying this and no secret, and left nothing but what the folder keeps. */
    const quiet = async (t: TestContext, what: string, run: Up, code: number, said: RegExp): Promise<void> => {
        const ended = await run.ended;
        assert.deepEqual([ended.code, ended.signal], [code, null], `${what}: ${run.text()}`);
        assert.match(run.text(), said, what);
        assert.deepEqual([await listening(), kept()], [[], KEPT], what);
        await sessionsGone(t);
        for (const secret of secretsOf(folder)) assert.ok(!run.text().includes(secret), what);
    };

    return { root, folder, settings, environment, scratch, turnedOn, ownRuntimes, sessionsGone, listening, kept, quiet, close };
}
