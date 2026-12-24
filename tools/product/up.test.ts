// The product as processes: turned on by the command a person types, ./tools/up, in an empty folder on an empty database, and driven from
// outside alone -- `gb` signs in, makes a project, a Space and a key, ingests a document and waits for its stages, searches with an answer,
// a name marked for the release's destination too, and calls a tool; the edge and the hosted MCP answer a search, the MCP's host authorized
// through the authorization server --; what comes back masked, the document's names nowhere in the database or in a line, no secret in what
// the command wrote. Told to stop, or killed, it answers what is in flight and leaves the folder and its database; turned on again, it finds
// them. And what it refuses, what it gives each process, and how it ends what it started where one of it goes. The NER and the judge are
// each its double on a socket (testing/nerSocket.ts, testing/judgeSocket.ts), the rest of what is not ours the command's own doubles, and
// the web the MCP's host is on the preload's (testing/publicWeb.ts). Needs a server: DATABASE_URL, or the pinned one (tools/db-up).
// TEST MATERIAL ONLY.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CHAT_PURPOSES, MODEL_SETTINGS, RELEASE_SETTINGS } from '../../packages/model-client/src/index.ts';
import { EVERY_MODEL } from '../../packages/model-client/src/testing/models.ts';
import { chatAnswer, embeddingsAnswer, openaiDouble } from '../../packages/model-client/src/testing/openaiDouble.ts';
import { vectorOf } from '../../services/core/src/embedding/testing/transport.ts';
import { GLOBAL_ADDRESS, HOST, metadataWorld, type MetadataWorld } from '../../services/core/src/oauth/testing/metadataServer.ts';
import { CORE_SETTINGS, IDENTITY_SETTINGS } from '../../services/core/src/process/names.ts';
import { DELIVERED_ROLES, clusterLock, createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { provisionDev } from '../../services/masker/src/custody/testing/provision.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import type { NerPort } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { MASKER_ENV } from '../../services/masker/src/server/compose.ts';
import { REPO, cliHome } from '../clients/testing/world.ts';
import { ok, personMakesAgent } from '../clients/testing/person.ts';
import { holdingIn } from '../edge/testing/world.ts';
import { DATABASE_NAME_VARIABLE, DatabaseRefused, ensureDatabase } from './database.ts';
import { environmentOf } from './up.ts';
import { judgeOnSocket } from './testing/judgeSocket.ts';
import { renewMaterial } from './testing/material.ts';
import { nerOnSocket } from './testing/nerSocket.ts';
import { PUBLIC_WEB, type PublicWeb } from './testing/publicWeb.ts';
import { asked, hostToken } from './testing/hostToken.ts';
import { takeDown } from './testing/productDatabase.ts';
import { directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { ENVELOPE_SKEW_SECONDS } from '../../packages/seal/src/index.ts';
import { within } from '../tests/testing/within.ts';

const WAITS = { timeout: 120_000 };
const NAMES = ['Zorabel Nuvvik', 'Orsolya Thrennick'];
const AMOUNT = 'USD 1,250.75';
const CONTENT = `${NAMES[0]} signed the lease of the TEST depot for ${AMOUNT}, and ${NAMES[1]} keeps its keys.`;
const QUESTION = 'Who signed the lease of the TEST depot?';
const MASKED = /^\[PERSON_[0-9a-f]{16}\] signed the lease of the TEST depot for \[AMOUNT_[0-9a-f]{16}_1\], and \[PERSON_[0-9a-f]{16}\] keeps its keys\.$/u;

/** How a run ended: its exit code, or the signal that ended it. */
type Ending = { readonly code: number | null; readonly signal: string | null };

type Up = {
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

/**
 * An interpreter for a model's runtime as its start runs one (services/masker/ner-runtime/start.sh, services/masker/judge-runtime/start.sh):
 * handed what the real runtime is -- isolated, its server and its manifest, the weights the command was given, the folder's socket --, and
 * refusing anything else as the runtime's start fails; its double, on that socket, left there at its end with the lock beside it, its end said in a line.
 */
function interpreter(runtime: 'ner' | 'judge', weights: string): string {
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

/** The environment of a run that starts both runtimes itself, each on its interpreter for the lessons and its weights' empty files. */
const ownRuntimes = (): Readonly<Record<string, string>> => ({
    [MASKER_ENV.nerSocket]: '', GB_NER_PYTHON: interpreter('ner', join(root, 'weights')), GB_NER_WEIGHTS: join(root, 'weights'),
    [MASKER_ENV.judgeSocket]: '', GB_JUDGE_PYTHON: interpreter('judge', join(root, 'judge-weights')), GB_JUDGE_WEIGHTS: join(root, 'judge-weights'),
});

/** A command as the product printed it, run by a shell to its end: its exit code and what it wrote. */
const inShell = (line: string): Promise<{ readonly code: number | null; readonly text: string }> => new Promise((resolve) => {
    const child = spawn('sh', ['-c', line], { stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => { text += chunk.toString('utf8'); });
    child.on('close', (code) => resolve({ code, text }));
});

/** The processes under one, by their pids. */
function under(pid: number): number[] {
    const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number) as [number, number]);
    const children = rows.filter(([, parent]) => parent === pid).map(([child]) => child);
    return children.flatMap((child) => [child, ...under(child)]);
}
const alive = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};
/** A process killed, if it is still there: one that ended since it was looked at is gone all the same. */
const end = (pid: number): void => {
    try {
        process.kill(pid, 'SIGKILL');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
};
const listens = (port: number): Promise<boolean> => new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
});

/** A run's keeper, the one process the command starts (keeper.ts). */
const keeperOf = (run: Up): number => Number(execFileSync('pgrep', ['-P', String(run.pid), '-f', 'keeper.ts'], { encoding: 'utf8' }).trim());

/** The line the doubles end with. */
const DOUBLES_STOPPED = '"message":"doubles_stopped"';

/**
 * The ends a run's lines say, in their order: the core's two, then the masker, then each of `after` -- what the masker asks, a process's
 * name and what its line says --, after the masker.
 */
function endedInTheirOrder(run: Up, after: ReadonlyArray<readonly [string, string]>): void {
    const at = ([name, said]: readonly [string, string]) => run.text().search(new RegExp(`^${name} .*${said}`, 'm'));
    const core = [['api', '"message":"core_stopped"'], ['worker', '"message":"core_stopped"']] as const;
    const masker = at(['masker', '"message":"masker_stopped"']);
    assert.ok(core.every((end) => at(end) !== -1 && at(end) < masker) && after.every((end) => at(end) > masker), run.text());
}

/** A process of a run by what its command holds, among those `under` it gave. */
const processWith = (pids: readonly number[], holds: string): number => {
    const found = pids.filter((pid) => execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes(holds));
    assert.equal(found.length, 1, holds);
    return found[0]!;
};

/** How long a lesson waits for a run's processes to end where nothing of the run waits for them: its command killed, or its keeper. */
const ENDS_WITHIN_MS = 15_000;

/** When each of `pids` is gone, in milliseconds from the call, looked at every 5 ms until all are or `bound` passes. */
async function goneAt(pids: readonly number[], bound: number): Promise<Map<number, number>> {
    const gone = new Map<number, number>();
    for (const since = performance.now(); gone.size < pids.length && performance.now() - since < bound;) {
        for (const pid of pids) if (!gone.has(pid) && !alive(pid)) gone.set(pid, performance.now() - since);
        await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
    return gone;
}

/** The NER's double, what it is asked held while `holding` is: `asked` once one waits, until it is let go. */
const held = { holding: false, asked: () => {}, go: [] as Array<() => void> };
const ner = (): NerPort => {
    const double = nerDouble({ names: NAMES.map((surface) => ({ surface, category: 'person' as const })) });
    return { ...double, async detect(texts, signal) {
        if (held.holding) await new Promise<void>((resolve) => { held.go.push(resolve); held.asked(); });
        return double.detect(texts, signal);
    } };
};
/**
 * A relay to the API: every byte both ways as it comes but a search's, its head asked to expect 100-continue and its body sent but its last
 * byte, held until `release`. `held` resolves once the API answers 100 Continue -- the request taken, among what it has in flight, its
 * masker's call not yet made --, an interim answer the relay keeps to itself; once released, every byte goes as it comes.
 */
async function searchHeldBefore(t: TestContext, port: number): Promise<{ readonly origin: string; readonly held: Promise<void>; release(): void }> {
    let taken = () => {};
    const held = new Promise<void>((resolve) => { taken = resolve; });
    let released = false;
    const passes: Array<() => void> = [];
    const relay = createServer((client) => {
        const api = connect(port, '127.0.0.1');
        client.on('error', () => api.destroy()).on('close', () => api.end());
        api.on('error', () => client.destroy()).on('end', () => client.end());
        let pending = Buffer.alloc(0);
        let last: Buffer | null = null;
        let interim: Buffer | null = null;
        api.on('data', (chunk: Buffer) => {
            if (interim === null) return void client.write(chunk);
            interim = Buffer.concat([interim, chunk]);
            const end = interim.indexOf('\r\n\r\n');
            if (end === -1) return;
            const rest = interim.subarray(/^HTTP\/1\.1 100 /.test(interim.toString('latin1')) ? end + 4 : 0);
            interim = null;
            taken();
            client.write(rest);
        });
        const pass = () => {
            for (;;) {
                if (released) {
                    api.write(Buffer.concat([last ?? Buffer.alloc(0), pending]));
                    [last, pending] = [null, Buffer.alloc(0)];
                    return;
                }
                const end = pending.indexOf('\r\n\r\n');
                if (last !== null || end === -1) return;
                const head = pending.subarray(0, end + 4).toString('latin1');
                const length = Number(/^content-length: *(\d+)\r?$/im.exec(head)?.[1] ?? 0);
                if (pending.length < end + 4 + length) return;
                const body = pending.subarray(end + 4, end + 4 + length);
                pending = pending.subarray(end + 4 + length);
                if (!/^POST \S+\/search HTTP\/1\.1\r\n/.test(head) || length === 0) {
                    api.write(Buffer.concat([Buffer.from(head, 'latin1'), body]));
                    continue;
                }
                interim = Buffer.alloc(0);
                api.write(Buffer.concat([Buffer.from(`${head.slice(0, -2)}expect: 100-continue\r\n\r\n`, 'latin1'), body.subarray(0, -1)]));
                last = body.subarray(-1);
            }
        };
        passes.push(pass);
        client.on('data', (chunk: Buffer) => { pending = Buffer.concat([pending, chunk]); pass(); });
    });
    await new Promise<void>((resolve) => { relay.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { relay.close(() => resolve()); }));
    return { origin: `http://127.0.0.1:${(relay.address() as { port: number }).port}`, held, release: () => { released = true; for (const pass of passes) pass(); } };
}

const filesUnder = (folder: string, at = ''): string[] => readdirSync(join(folder, at), { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesUnder(folder, join(at, entry.name)) : [entry.isFile() ? join(at, entry.name) : `${join(at, entry.name)}, no file`])).sort();


/** Every secret of the folder, and of the server's: none is said. */
function secretsOf(folder: string): string[] {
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

let scratch: ScratchDatabase;
let rolesHeld: (() => Promise<void>) | undefined;
let root = '';
let folder = '';
let settings = '';
let environment: Readonly<Record<string, string>> = {};
const closers: Array<() => Promise<unknown>> = [];
let hosts: MetadataWorld;

before(async () => {
    rolesHeld = await clusterLock(DELIVERED_ROLES, 'beside');
    scratch = await createScratchDatabase({ install: false });
    root = realpathSync(mkdtempSync(join(tmpdir(), 'gb-up-')));
    chmodSync(root, 0o700);
    mkdirSync(join(root, 'ner'), { mode: 0o700 });
    mkdirSync(join(root, 'judge'), { mode: 0o700 });
    folder = join(root, 'a product');
    settings = join(root, 'settings');
    writeFileSync(settings, '', { mode: 0o600 });
    for (const [runtime, weights] of [['ner-runtime', 'weights'], ['judge-runtime', 'judge-weights']] as const) {
        for (const { path } of (JSON.parse(readFileSync(join(REPO, 'services', 'masker', runtime, 'model.json'), 'utf8')) as { readonly files: ReadonlyArray<{ readonly path: string }> }).files) {
            mkdirSync(dirname(join(root, weights, path)), { recursive: true });
            writeFileSync(join(root, weights, path), '');
        }
    }
    const runtime = await nerOnSocket(join(root, 'ner', 's'), ner());
    const judge = await judgeOnSocket(join(root, 'judge', 's'), judgeDouble());
    hosts = await metadataWorld();
    closers.push(() => runtime.close(), () => judge.close(), () => hosts.close());
    const web: PublicWeb = { host: HOST, address: GLOBAL_ADDRESS, port: hosts.port, authority: hosts.authority };
    environment = {
        DATABASE_URL: maintenanceUrl(), [DATABASE_NAME_VARIABLE]: scratch.name, [MASKER_ENV.nerSocket]: join(root, 'ner', 's'), [MASKER_ENV.nerRuntime]: runtime.runtime,
        [MASKER_ENV.judgeSocket]: join(root, 'judge', 's'), [MASKER_ENV.judgeRuntime]: judge.fingerprint, TZ: 'Europe/Rome',
        [PUBLIC_WEB]: JSON.stringify(web), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${join(import.meta.dirname, 'testing', 'publicWeb.ts')}`.trim(),
    };
});
after(async () => {
    for (const close of closers) await close();
    if (scratch !== undefined) await takeDown(scratch);
    await rolesHeld?.();
    rmSync(root, { recursive: true, force: true });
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

/** What the folder keeps of its own beside the material, as any run that ended leaves it: no lock, no socket. */
const KEPT = ['database', 'database-url', 'ports.json'];
const kept = () => filesUnder(folder).filter((file) => !file.startsWith('material/'));

test('the product, turned on by ./tools/up in an empty folder on an empty database and driven from outside: gb signs in, makes a project, a Space and a key, ingests a document, searches with an answer, a name marked shown to the release\'s destination, calls a tool; the edge and the hosted MCP answer a search; what comes back is masked, the names nowhere in the database or a line; told to stop, what is in flight answered and nothing left but the folder and its database; turned on again, both found, the models the settings\' file\'s; one of its processes gone, the others ended; killed, a search in flight, its keeper ending what it started in their order, the search answered, nothing left', WAITS, async (t) => {
    // A name with nothing after it names nothing: the doubles stand for both.
    const up = turnedOn(t, { ...environment, [CORE_SETTINGS.modelKeyFile]: '', [IDENTITY_SETTINGS.issuer]: '' });
    await up.until(new RegExp(`^up: the database ${scratch.name} on ${new URL(maintenanceUrl()).host}, made$`, 'm'));
    await up.until(/^up: the identity provider: its double\nup: the models: their double, its answers canned\nup: the release's destination: its double, at the models' address and on their key$/m);
    const [, profileLine] = await up.until(/^gb (profile add .+)$/m) as unknown as [string, string];
    const [, edgeOrigin, authorityFile] = await up.until(/^up: the edge: (\S+), under the authority (.+)$/m) as unknown as [string, string, string];
    const authority = readFileSync(authorityFile, 'utf8');
    const person = JSON.parse(readFileSync((await up.until(/^up: the person who signs in: (.+)$/m))[1] as string, 'utf8')) as { readonly subject: string; readonly password: string };
    const processes = under(up.pid);
    assert.equal(processes.length, 5, 'its keeper, the doubles, the masker, the API and the worker');
    const marked = readFileSync(join(folder, 'running'), 'utf8').trim().split('\n').map(Number);
    assert.deepEqual([marked[0], processes.filter((pid) => !marked.includes(pid))], [up.pid, []], 'its mark: what a run after it is killed looks for');

    // The profile is the line the command printed, as a shell takes it, named after the folder; the CLI's home the suite's own.
    const words = execFileSync('sh', ['-c', `printf '%s\\n' ${profileLine}`], { encoding: 'utf8' }).trim().split('\n');
    assert.match(words.slice(0, 3).join(' '), /^profile add a-product-[0-9a-f]{6}$/);
    const cli = cliHome(t, { person: person.subject, password: person.password });
    t.after(cli.close);
    const profileArgs = () => [...words, ...(cli.keychain === null ? [] : ['--keychain', cli.keychain])];
    const { projectId, spaceId, agent } = await personMakesAgent({ ...cli, profileArgs }, { operations: ['ingest', 'search'] });
    const printed: string[] = [];
    const gb = async <T>(args: readonly string[], stdin?: string, env: { readonly env?: Record<string, string> } = agent): Promise<T> => {
        const run = await cli.gb(args, { ...env, ...(stdin === undefined ? {} : { stdin }) });
        printed.push(run.stdout, run.stderr);
        return ok<T>(run, `gb ${args.slice(0, 2).join(' ')}`);
    };
    // A document of one page, published to the Space, so that the person's session and the MCP's host read what the agent's key wrote; each
    // stage's attempt succeeds, each call at its purpose's model, the double answering no other (testing/doubles.ts).
    const document = join(cli.workdir, 'lease.txt');
    writeFileSync(document, CONTENT);
    await gb(['memories', 'ingest', '--file', document, '--publish', '--wait']);
    const [attempt] = await up.until(/^worker .*"message":"job_attempt_ended".*("state":"(?!succeeded")|"stage":3,.*"state":"succeeded").*$/m);
    assert.match(attempt, /"stage":3,.*"state":"succeeded"/, 'an attempt that did not succeed');

    type Found = { readonly data: ReadonlyArray<{ readonly text: string; readonly brief: { readonly title: string } | null }>; readonly presentation: { readonly effective: string }; readonly answer?: { readonly text: string; readonly stated: boolean } };
    const found = await gb<Found>(['search', '--file', '-', '--want', 'answer'], QUESTION);
    assert.deepEqual([found.data.length, found.presentation.effective, found.answer?.stated, found.data[0]?.brief?.title], [1, 'masked', true, 'A meeting'], JSON.stringify(found));
    assert.match(found.data[0]!.text, MASKED);
    assert.equal(found.answer?.text, found.data[0]!.text, 'the answer, of the row it rests on');
    const entity = await gb<{ readonly data: { readonly tag: string; readonly passages: ReadonlyArray<{ readonly text: string }> } }>(['tools', 'entity', '--file', '-'], JSON.stringify({ tag: NAMES[0], list: 'passages' }));
    assert.ok(found.data[0]!.text.startsWith(entity.data.tag), 'the name asked, by its tag');
    assert.deepEqual(entity.data.passages.map(({ text }) => text), [found.data[0]!.text], JSON.stringify(entity));

    // The edge, on a token of the person's session, as a curl sends it.
    const header = join(cli.home, 'edge.header');
    await gb(['auth', 'edge-token', '--out', header], undefined, cli.keychain === null ? { env: { GB_CREDENTIALS: join(cli.home, 'session.env') } } : {});
    const bearer = /^Authorization: (Bearer gbe_\S+)\n$/.exec(readFileSync(header, 'utf8'))![1] as string;
    const atEdge = await asked(`${edgeOrigin}/v1/projects/${projectId}/search`, { method: 'POST', ca: authority, headers: { authorization: bearer, 'content-type': 'application/json' }, body: JSON.stringify({ spaces: [spaceId], question: QUESTION, want: 'answer' }) });
    assert.equal(atEdge.status, 200, atEdge.text);
    assert.deepEqual((JSON.parse(atEdge.text) as Found).data.map(({ text }) => text), [found.data[0]!.text]);
    assert.equal((JSON.parse(atEdge.text) as Found).answer?.text, found.data[0]!.text);

    // The hosted MCP: the host found its authorization server by the edge's metadata, and the person approves it there.
    const api = words.at(-1) as string;
    const authorized = await hostToken({ api, edgeOrigin, authority }, hosts, '/client.json', person);
    const called = await asked(authorized.resource, {
        method: 'POST', ca: authority,
        headers: {
            authorization: `Bearer ${authorized.token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_search',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
            name: 'genesysbrain_search', arguments: { projectId, spaces: [spaceId], question: QUESTION },
            _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} },
        } }),
    });
    const { result } = JSON.parse(called.text) as { readonly result: { readonly isError?: boolean; readonly structuredContent: Found } };
    assert.deepEqual([called.status, result.isError, result.structuredContent.data.map(({ text }) => text)], [200, undefined, [found.data[0]!.text]], called.text);

    // No name came back, none is in the database or in a line; and no secret of the folder's in what the command wrote.
    const came = [...printed, atEdge.text, called.text].join('\n');
    const stored = { scratch, lines: [], answered: [] };
    for (const name of [...NAMES.flatMap((whole) => [whole, ...whole.split(' ')]), '1,250.75']) {
        assert.ok(!came.toLowerCase().includes(name.toLowerCase()), `${name} came back`);
        assert.deepEqual(await holdingIn(stored, name, { 'the command\'s lines': up.text() }), [], name);
    }
    assert.ok((await holdingIn(stored, projectId)).includes('core.passages'), 'the control: the project, where it goes');
    for (const secret of secretsOf(folder)) assert.ok(secret.length >= 8 && !up.text().includes(secret), 'a secret in a line');

    // Asked in clear through the CLI -- rows, an answer, its reason, a plan --: the agent reads each value beside its tag, rendered by the
    // masker's process and sealed for the request's reply key, and still none is in the database or in a line of any process.
    type Rendered = Found & { readonly data: ReadonlyArray<{ readonly values?: ReadonlyArray<{ readonly value?: string }> }>; readonly answer?: { readonly values?: ReadonlyArray<{ readonly value?: string }> } };
    const read: string[] = [];
    const inClear = async <T>(args: readonly string[], stdin?: string): Promise<T> => {
        const run = await cli.gb([...args, '--consent', 'clear'], { ...agent, ...(stdin === undefined ? {} : { stdin }) });
        read.push(run.stdout);
        return ok<T>(run, `gb ${args.slice(0, 2).join(' ')} --consent clear`);
    };
    const values = [NAMES[0], AMOUNT, NAMES[1]];
    for (const want of ['rows', 'answer', 'reason'] as const) {
        const rendered = await inClear<Rendered>(['search', '--file', '-', '--want', want], QUESTION);
        assert.deepEqual([rendered.presentation.effective, rendered.data[0]?.values?.map((v) => v.value)], ['app_encrypted.v1', values], `${want}: ${JSON.stringify(rendered)}`);
        if (want !== 'rows') assert.deepEqual(rendered.answer?.values?.map((v) => v.value), values, want);
    }
    // A name marked for the answer's model, its family's release switched on by the project's administrator: the masker, handed the doubles'
    // destination, at the models' address and on their key, shows the name to it alone, and the reader reads what it wrote, the name in clear
    // and beside each tag it was shown masked its value, the masker's line naming the destination.
    ok(await cli.gb(['--admin', 'policy', 'set', '--release', '{"PERSON":"on_request"}']), 'gb --admin policy set --release');
    // A release shows a name only for an envelope its masker's process admits: issued, in whole seconds, past the instant its start line
    // says and the skew (services/masker/src/calls/release.ts, ReleaseLedger). The ask is sent once that second has come.
    const [started] = await up.until(/^masker \{.*"message":"masker_started".*$/m);
    const { seconds, nanos } = (JSON.parse(started.slice('masker '.length)) as { readonly timestamp: { readonly seconds: number; readonly nanos: number } }).timestamp;
    const admittedFrom = Math.ceil(seconds + nanos / 1e9 + ENVELOPE_SKEW_SECONDS) * 1000;
    if (Date.now() < admittedFrom) await new Promise((resolve) => { setTimeout(resolve, admittedFrom - Date.now()); });
    const released = await inClear<Rendered & { readonly answer?: { readonly from?: string } }>(['search', '--file', '-', '--want', 'answer', '--clear', NAMES[0]!], QUESTION);
    assert.deepEqual([released.answer?.text.startsWith(`${NAMES[0]} signed the lease`), released.answer?.from, released.answer?.values?.map((v) => v.value)],
        [true, 'memory', values.slice(1)], JSON.stringify(released));
    await up.until(/^masker (?=.*"message":"masker_call_answered")(?=.*"destination":"test-release").*$/m);
    const lease = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(found.data[0]!.text)![0];
    const plan = join(cli.workdir, 'plan.json');
    writeFileSync(plan, JSON.stringify({ steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: lease }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }] }));
    const computed = await inClear<{ readonly data: { readonly values?: ReadonlyArray<{ readonly value?: string }> } }>(['tools', 'private', '--file', plan]);
    assert.deepEqual(computed.data.values?.map((v) => v.value), ['1250.75 USD (1 of 1 rows)', '1250.75 USD'], JSON.stringify(computed));
    assert.ok(read.join('\n').includes(NAMES[0]!), 'the control: the agent reads the clear it asked for');
    for (const value of [...NAMES.flatMap((whole) => [whole, ...whole.split(' ')]), '1,250.75', '1250.75']) {
        assert.deepEqual(await holdingIn(stored, value, { 'the command\'s lines': up.text() }), [], `${value}, asked in clear`);
    }

    // A second run on the folder is refused while the first holds it, whatever number the system gave each process, and takes nothing of it away.
    appendFileSync(join(folder, 'running'), `${process.pid}\n`);
    const beside = turnedOn(t, environment);
    assert.deepEqual([(await beside.ended).code, beside.text()], [1, `up: the folder is another run's, process ${up.pid}'s\n`]);
    // Its certificates' term, and the command that renews them as it is printed: refused while the product is on, nothing changed.
    const [, renewal] = await up.until(/^up: the masker's certificates hold until \d{4}-\d\d-\d\d at [\d:]{8} UTC, and the product stops then: before that day, stop it, with Ctrl-C, and run (.+)$/m) as unknown as [string, string];
    const certified = readFileSync(join(folder, 'material', 'masker', 'test-secrets.json'), 'utf8');
    assert.deepEqual([await inShell(renewal), readFileSync(join(folder, 'material', 'masker', 'test-secrets.json'), 'utf8')], [{ code: 1, text: `renew-certificates: the folder is another run's, process ${up.pid}'s: stop it, with Ctrl-C in its terminal, and run this again\n` }, certified]);

    // Told to stop by a terminal's Ctrl-C, which every process of its group hears, twice, a search in flight, its question at the NER,
    // and another whose body's last byte a relay holds, its masker's call not yet made: no connection taken more, both answered -- the
    // masker there for the second's call, which it makes once told --; the core's two ended before the masker; the processes gone, the
    // ports let go, no session on the database, no socket and no file but its own.
    const atNer = new Promise<void>((resolve) => { Object.assign(held, { holding: true, asked: resolve }); });
    const flying = gb<Found>(['search', '--file', '-', '--want', 'answer'], QUESTION);
    await atNer;
    const port = Number(new URL(api).port);
    const relay = await searchHeldBefore(t, port);
    const profileTo = async (origin: string) => ok(await cli.gb([...words.slice(0, -1), origin, '--force', ...(cli.keychain === null ? [] : ['--keychain', cli.keychain])]), 'gb profile add --force');
    await profileTo(relay.origin);
    const late = cli.gb(['search', '--file', '-', '--want', 'answer'], { ...agent, stdin: QUESTION });
    await relay.held;
    // And its hang-up, which it sends to all of them too.
    for (const signal of ['SIGHUP', 'SIGINT', 'SIGINT'] as const) for (const pid of [up.pid, ...processes]) process.kill(pid, signal);
    while (await listens(port)) await new Promise((resolve) => { setTimeout(resolve, 10); });
    held.holding = false;
    for (const go of held.go.splice(0)) go();
    relay.release();
    assert.equal((await flying).answer?.text, found.data[0]!.text);
    assert.equal(ok<Found>(await late, 'the search its relay held').answer?.text, found.data[0]!.text);
    const stopped = await up.ended;
    assert.deepEqual([stopped.code, stopped.signal], [0, null], up.text());
    endedInTheirOrder(up, [['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([processes.filter(alive), await listening(), kept()], [[], [], KEPT]);
    await sessionsGone(t);
    await profileTo(api);

    // Turned on again, after a run that left its mark, its processes gone and their numbers another's, both runtimes its own to start and the models the settings'
    // file's, a model of its own for each purpose: the material and the database found, what was written there, the question's vector and its answer asked of the models
    // named, each of its own.
    const reached: string[] = [];
    const named = await openaiDouble(({ path, body }) => {
        reached.push(`${path} ${(body as { readonly model: string }).model}`);
        return path.endsWith('/embeddings')
            ? embeddingsAnswer((body as { readonly input: readonly string[]; readonly dimensions: number }).input.map((text) => vectorOf(text, (body as { readonly dimensions: number }).dimensions)))
            : chatAnswer(JSON.stringify(directWritten('The models the file names.', [1])));
    });
    t.after(() => named.close());
    const material = filesUnder(join(folder, 'material'));
    writeFileSync(join(folder, 'running'), `${up.pid}\n1\n`);
    const ownModels = Object.fromEntries(CHAT_PURPOSES.map((purpose) => [MODEL_SETTINGS[purpose], `TEST-the-file-s-${purpose}`]));
    const keyFile = join(root, 'models-key');
    writeFileSync(keyFile, 'TEST-key-of-the-file\n', { mode: 0o600 });
    writeFileSync(settings, Object.entries({ ...EVERY_MODEL, ...ownModels, [MODEL_SETTINGS.baseUrl]: named.url, [CORE_SETTINGS.modelKeyFile]: keyFile }).map(([name, value]) => `${name}=${value}\n`).join(''), { mode: 0o600 });
    const again = turnedOn(t, { ...environment, [DATABASE_NAME_VARIABLE]: 'none_but_the_folder_s', ...ownRuntimes() });
    await again.until(new RegExp(`^up: the database ${scratch.name} on \\S+, found$`, 'm'));
    await again.until(/^up: the models: yours, as .*OPENAI_API_KEY_FILE.* says; none set, a double$/m);
    assert.equal((await again.until(/^gb (profile add .+)$/m))[1], profileLine, 'the same profile');
    const second = await gb<Found>(['search', '--file', '-', '--want', 'answer'], QUESTION);
    assert.deepEqual([second.data.map(({ text }) => text), second.answer?.text], [[found.data[0]!.text], 'The models the file names.']);
    assert.deepEqual(reached, [`/v1/embeddings ${EVERY_MODEL[MODEL_SETTINGS.embeddingModel]}`, '/v1/chat/completions TEST-the-file-s-answer'], 'each call at its own model');
    const others = under(again.pid);
    assert.equal(others.length, 9, 'its keeper, the identity provider\'s double, the NER\'s runtime and the judge\'s, each with its sign of life, the masker, the API and the worker');
    assert.ok(existsSync(join(folder, 'ner', 's')) && existsSync(join(folder, 'judge', 's')), 'the runtimes\' sockets, the folder\'s own');
    // One of them gone, a request held by the API: the command ends the core's two at once -- the worker ended while the API answers
    // what it holds --, then the others, says which and exits 1.
    const holding = connect(Number(new URL(api).port), '127.0.0.1');
    let answer = '';
    holding.on('data', (chunk: Buffer) => { answer += chunk.toString('latin1'); });
    const closed = new Promise<void>((resolve) => { holding.on('close', () => resolve()); });
    await new Promise<void>((resolve) => { holding.once('connect', () => resolve()); });
    holding.write('POST /v1/sessions HTTP/1.1\r\nHost: api\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{');
    process.kill(processWith(others, 'runtime.ts'), 'SIGKILL');
    await again.until(/^worker .*"message":"core_stopped"/m);
    assert.ok(!/^api .*"message":"core_stopped"/m.test(again.text()), 'the worker ended while the API answers what it holds');
    holding.write('}');
    await closed;
    assert.match(answer, /^HTTP\/1\.1 400 /);
    assert.equal((await again.ended).code, 1);
    assert.match(again.text(), /^up: ner ended: SIGKILL$/m);
    assert.deepEqual([others.filter(alive), await listening(), kept(), filesUnder(join(folder, 'material'))], [[], [], KEPT, material]);
    await sessionsGone(t);
    assert.ok(!again.text().includes('TEST-key-of-the-file'));

    // Killed itself, a search in flight whose body's last byte a relay holds, its masker's call not yet made, both runtimes its own: its
    // keeper, which outlives it, ends what it started as told -- the core's two first, the search answered, then the masker, the runtimes
    // and the doubles, each saying so --, and nothing is left, with no signal but the one that killed it.
    const killed = turnedOn(t, { ...environment, [DATABASE_NAME_VARIABLE]: 'none_but_the_folder_s', ...ownRuntimes() });
    assert.equal((await killed.until(/^gb (profile add .+)$/m))[1], profileLine, 'the same profile');
    await killed.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    const left = under(killed.pid);
    assert.equal(left.length, 9, 'its keeper, the identity provider\'s double, the NER\'s runtime and the judge\'s, each with its sign of life, the masker, the API and the worker');
    t.after(() => { for (const pid of left.filter(alive)) end(pid); });
    const keeper = keeperOf(killed);
    const inFlight = await searchHeldBefore(t, port);
    await profileTo(inFlight.origin);
    const killedSearch = cli.gb(['search', '--file', '-', '--want', 'answer'], { ...agent, stdin: QUESTION });
    await inFlight.held;
    process.kill(killed.pid, 'SIGKILL');
    assert.deepEqual(await killed.exited, { code: null, signal: 'SIGKILL' });
    for (const until = performance.now() + ENDS_WITHIN_MS; await listens(port) && performance.now() < until;) await new Promise((resolve) => { setTimeout(resolve, 10); });
    // A run beside it while its keeper ends what it started: refused, the run named as ending, nothing of it taken away.
    const besideTheEnd = turnedOn(t, environment);
    assert.deepEqual([(await besideTheEnd.ended).code, besideTheEnd.text()], [1, `up: the folder's run is ending, its keeper process ${keeper}'s: run again once it has\n`]);
    inFlight.release();
    assert.equal(ok<Found>(await killedSearch, 'the search in flight as the command was killed').answer?.text, 'The models the file names.');
    // Nothing waits for the keeper once the command is killed: it may still be ending as its last line comes, so each process is awaited,
    // then the pipes it holds.
    assert.deepEqual(await killed.remains(left), { alive: [], open: false }, 'none of its processes left, and no pipe of its held open');
    endedInTheirOrder(killed, [['ner', 'TEST the runtime ended'], ['judge', 'TEST the runtime ended'], ['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([await listening(), kept()], [[], KEPT]);
    await sessionsGone(t);

    await profileTo(api);
});

test('what the command refuses, in the folder the walk left: no folder; its settings\' file within others\' reach; its material gone, or a file of it, no key made beside its database; its certificates ended, or not its anchor\'s, each with the command that renews them; an environment that names its identity provider in part, refused by the API by the setting missing; no NER or no judge, or one that ends as it starts; a server of no password, or whose service\'s role is another\'s; a database of another schema. And told to stop as it starts, or its stdout\'s reader gone; killed at rest, its keeper killed, or both. Each ends with nothing of it left', WAITS, async (t) => {
    const quiet = async (what: string, run: Up, code: number, said: RegExp) => {
        const ended = await run.ended;
        assert.deepEqual([ended.code, ended.signal], [code, null], `${what}: ${run.text()}`);
        assert.match(run.text(), said, what);
        assert.deepEqual([await listening(), kept()], [[], KEPT], what);
        await sessionsGone(t);
        for (const secret of secretsOf(folder)) assert.ok(!run.text().includes(secret), what);
    };
    await Promise.all([[], [''], ['--settings'], [folder, '--settings'], [folder, '--settings', ''], [folder, 'more', settings], [folder, '--settings', settings, 'more']]
        .map((argv) => quiet(argv.join(' '), turnedOn(t, environment, argv), 2, /^usage: tools\/up <folder> \[--settings <file>\]\n$/)));
    // Its file names the models still: no double is started of what is named, in whole or in part, and nothing is asked of what the folder
    // holds for one.
    const doubles = ['provider/person.json', 'core/models-key'].map((file) => join(folder, 'material', file));
    for (const file of doubles) renameSync(file, `${file}.away`);
    const inPart = turnedOn(t, { ...environment, [IDENTITY_SETTINGS.issuer]: 'https://issuer.example' });
    await inPart.ended;
    for (const file of doubles) renameSync(`${file}.away`, file);
    await quiet('the identity provider named in part', inPart, 1,
        new RegExp(`^api .*"message":"core_start_refused".*"setting":"${IDENTITY_SETTINGS.audience}","reason":"missing"[^]*^up: api ended as it started: exit 1$`, 'm'));
    const ner = { ...environment, [MASKER_ENV.nerSocket]: '' };
    const weights = join(root, 'weights');
    for (const [what, given, said] of [
        ['a NER that ends as it starts', { GB_NER_PYTHON: '/usr/bin/false', GB_NER_WEIGHTS: weights }, /^up: ner ended as it started: exit 1$/m],
        ['no NER', {}, /^up: no NER: give GB_NER_PYTHON/],
        ['no interpreter there', { GB_NER_PYTHON: join(root, 'none'), GB_NER_WEIGHTS: weights }, /^up: GB_NER_PYTHON names no file: /],
        ['no weights there', { GB_NER_PYTHON: '/usr/bin/false', GB_NER_WEIGHTS: root }, /^up: GB_NER_WEIGHTS lacks config\.json: /],
    ] as const) await quiet(what, turnedOn(t, { ...ner, ...given }), 1, said);
    const judge = { ...environment, [MASKER_ENV.judgeSocket]: '' };
    const judgeWeights = join(root, 'judge-weights');
    for (const [what, given, said] of [
        ['a judge that ends as it starts', { GB_JUDGE_PYTHON: '/usr/bin/false', GB_JUDGE_WEIGHTS: judgeWeights }, /^up: judge ended as it started: exit 1$/m],
        ['no judge', {}, /^up: no judge: give GB_JUDGE_PYTHON, its runtime's interpreter, and GB_JUDGE_WEIGHTS, its weights' folder, or GENESYSBRAIN_MASKER_JUDGE_SOCKET and GENESYSBRAIN_MASKER_JUDGE_RUNTIME$/m],
        ['no interpreter of the judge\'s there', { GB_JUDGE_PYTHON: join(root, 'none'), GB_JUDGE_WEIGHTS: judgeWeights }, /^up: GB_JUDGE_PYTHON names no file: /],
        ['no weights of the judge\'s there', { GB_JUDGE_PYTHON: '/usr/bin/false', GB_JUDGE_WEIGHTS: root },
            /^up: GB_JUDGE_WEIGHTS lacks \.gitattributes: \.\/tools\/node tools\/gold\/weights\.ts fetch <folder> services\/masker\/judge-runtime\/model\.json brings the weights$/m],
    ] as const) await quiet(what, turnedOn(t, { ...judge, ...given }), 1, said);
    chmodSync(settings, 0o644);
    await quiet('a settings\' file within others\' reach', turnedOn(t, environment), 1, /^up: \S+\/settings is within another user's reach: chmod 600 it, as its owner\n$/);
    rmSync(settings);
    await quiet('no settings\' file where it is named', turnedOn(t, environment), 1, /^up: \S+\/settings cannot be read\n$/);
    writeFileSync(settings, '', { mode: 0o600 });
    symlinkSync(REPO, join(root, 'a-link'));
    await quiet('a folder of the repository\'s', turnedOn(t, environment, [join(root, 'a-link', '..a-folder')]), 1, /^up: the folder is in the repository, /);
    assert.ok(!existsSync(join(REPO, '..a-folder')));
    await quiet('a file for a folder', turnedOn(t, environment, [settings]), 1, /^up: the folder cannot be made, or written in: EEXIST\n$/);
    const open = join(root, 'open');
    mkdirSync(open);
    chmodSync(open, 0o770);
    await quiet('a folder others may write in', turnedOn(t, environment, [open]), 1, /^up: others may write in the folder, where its keys are: chmod 700 \S+\n$/);

    // Its material gone, or a file of it: refused by the file and what to do, no key made in its place, and nothing started.
    const [material, away] = [join(folder, 'material'), join(root, 'away')];
    const lacks = (file: string) => `up: the folder's material is not as ./tools/up made it: ${join(material, file)} is not there. Its keys alone open what the folder's database holds, so none are made anew: put ${material} back from the `
        + 'latest copy of the folder and, where you have gone back to an earlier release since that copy, make its core/ticket-key anew, as docs/guide/install-mac.md says; a new installation takes another folder\n';
    renameSync(material, away);
    const emptied = turnedOn(t, environment);
    assert.deepEqual([(await emptied.ended).code, emptied.text(), existsSync(material), kept()], [1, lacks('masker/test-secrets.json'), false, KEPT]);
    renameSync(away, material);
    for (const file of ['core/owner-key', 'provider/person.json', 'core/models-key']) {
        renameSync(join(material, file), away);
        const short = turnedOn(t, environment);
        const { code } = await short.ended;
        const text = short.text();
        renameSync(away, join(material, file));
        assert.deepEqual([code, text.replace(/^up: the (database|identity provider|models|release's destination)[ :].*\n/gm, ''), existsSync(join(material, file))], [1, lacks(file), true]);
    }
    // Its certificates ended: refused before anything is started, by the day and the command that renews them, which gives them their term.
    const now = () => Math.floor(Date.now() / 1000);
    renewMaterial(folder, now() - 91 * 86_400);
    const over = turnedOn(t, environment);
    assert.equal((await over.ended).code, 1);
    const [, renewal] = /^up: the masker's certificates ended on \d{4}-\d\d-\d\d at [\d:]{8} UTC, and nothing starts on them; all that the folder and its database hold is there: run (.+), then start it again\n$/.exec(over.text()) as unknown as [string, string];
    assert.equal((await inShell(renewal)).code, 0, over.text());
    // An anchor of another folder's, which the masker refuses: what it says is told with what to do of it.
    const anchor = join(material, 'masker', 'test-anchor.json');
    const own = readFileSync(anchor);
    writeFileSync(anchor, JSON.stringify(provisionDev({ now: now() }).anchor));
    await quiet('another\'s anchor', turnedOn(t, environment), 1, new RegExp(`^masker .*"refusal":"masker_key_uncertified".*"reason":"anchor_root_unknown"[^]*^up: masker ended as it started: exit 1; the masker's certificates are not those of its keys and its anchor \\(anchor_root_unknown\\): run ${renewal.replaceAll('.', '\\.')}, then start it again$`, 'm'));
    writeFileSync(anchor, own);

    // A run that was killed left a process of its own: named, and what the folder holds of it left as it is, until it is gone.
    const left = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1_000)', 'services/core/src/process/']);
    t.after(() => { left.kill('SIGKILL'); });
    const mark = `${process.pid + 1_000_000}\n1\n${left.pid}\n`;
    writeFileSync(join(folder, 'running'), mark);
    const after = turnedOn(t, environment);
    assert.deepEqual([(await after.ended).code, after.text(), readFileSync(join(folder, 'running'), 'utf8')], [1, `up: a run of the folder was killed, and left its processes: kill ${left.pid}\n`, mark]);
    rmSync(join(folder, 'running'));
    mkdirSync(join(folder, 'running'));
    const unread = turnedOn(t, environment);
    assert.deepEqual([(await unread.ended).code, unread.text()], [1, `up: the folder's mark cannot be made or read: remove '${join(folder, 'running')}'\n`]);
    rmSync(join(folder, 'running'), { recursive: true });

    // Told to stop as it starts, the port it kept another's by now: it drew another.
    const ports = () => JSON.parse(readFileSync(join(folder, 'ports.json'), 'utf8')) as Record<string, number>;
    const before = ports();
    const taken = createServer();
    await new Promise<void>((resolve) => { taken.listen(before.public, '127.0.0.1', resolve); });
    const starting = turnedOn(t, environment);
    await starting.until(/^up: the database /m);
    process.kill(starting.pid, 'SIGHUP');
    await starting.ended;
    await new Promise((resolve) => { taken.close(resolve); });
    await quiet('told to stop as it starts', starting, 0, /^up: the database /m);
    assert.deepEqual([ports().public === before.public, ports().edge === before.edge], [false, true]);
    // Its stdout's reader gone, and a run that was cut short as it wrote its ports.
    writeFileSync(join(folder, 'ports.json'), '{"public":');
    const gone = turnedOn(t, environment);
    gone.unread();
    await gone.ended;
    await quiet('its stdout\'s reader gone', gone, 1, /^up: its stdout's reader has gone$/m);

    // Killed itself at rest: its keeper ends what it started as told, in their order, each saying so, and nothing is left, with no signal
    // but the one that killed it.
    const killed = turnedOn(t, environment);
    await killed.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    const resting = under(killed.pid);
    process.kill(killed.pid, 'SIGKILL');
    assert.deepEqual(await killed.exited, { code: null, signal: 'SIGKILL' });
    assert.deepEqual([resting.length, await killed.remains(resting)], [5, { alive: [], open: false }], 'its keeper, the doubles, the masker, the API and the worker: none left, and no pipe held open');
    endedInTheirOrder(killed, [['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([await listening(), kept()], [[], KEPT], 'no port');
    await sessionsGone(t);
    // Told by a terminal's Ctrl-C, which every process of its group hears, both runtimes its own, which leave a Ctrl-C to the command as the
    // masker does: each ends after those that ask it, the runtimes after the masker, each saying so, and nothing is left.
    const ctrlC = turnedOn(t, { ...environment, ...ownRuntimes() });
    await ctrlC.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    const group = under(ctrlC.pid);
    for (const pid of [ctrlC.pid, ...group]) process.kill(pid, 'SIGINT');
    assert.deepEqual(await ctrlC.ended, { code: 0, signal: null }, ctrlC.text());
    endedInTheirOrder(ctrlC, [['ner', 'TEST the runtime ended'], ['judge', 'TEST the runtime ended'], ['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([group.length, group.filter(alive), await listening(), kept()], [9, [], [], KEPT]);
    await sessionsGone(t);
    // Its keeper killed: what it started ends by its signs of life, the command says so and exits 1, and nothing is left of it but its
    // mark, which the next run finds stale and takes.
    const keeperKilled = turnedOn(t, environment);
    await keeperKilled.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    const orphans = under(keeperKilled.pid);
    t.after(() => { for (const pid of orphans.filter(alive)) end(pid); });
    process.kill(keeperOf(keeperKilled), 'SIGKILL');
    assert.equal((await keeperKilled.ended).code, 1);
    assert.match(keeperKilled.text(), /^up: the keeper ended: SIGKILL$/m);
    for (const until = Date.now() + ENDS_WITHIN_MS; (orphans.some(alive) || (await listening()).length > 0) && Date.now() < until;) await new Promise((resolve) => { setTimeout(resolve, 20); });
    assert.deepEqual([orphans.length, orphans.filter(alive), await listening()], [5, [], []], 'its keeper, the doubles, the masker, the API and the worker: none left, no port');
    await sessionsGone(t);
    // The command and its keeper killed at once: no process of theirs left to read a line or end another, each ends by its sign of life all
    // the same, and nothing is left of them but the mark, which the next run takes.
    const bothKilled = turnedOn(t, environment);
    await bothKilled.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    const theirs = under(bothKilled.pid);
    t.after(() => { for (const pid of theirs.filter(alive)) end(pid); });
    for (const pid of [keeperOf(bothKilled), bothKilled.pid]) process.kill(pid, 'SIGKILL');
    await goneAt(theirs, ENDS_WITHIN_MS);
    for (const until = Date.now() + ENDS_WITHIN_MS; (await listening()).length > 0 && Date.now() < until;) await new Promise((resolve) => { setTimeout(resolve, 20); });
    assert.deepEqual([theirs.length, theirs.filter(alive), await listening()], [5, [], []], 'its keeper, the doubles, the masker, the API and the worker: none left, no port');
    await sessionsGone(t);

    // A server that takes the connection and says nothing: told to stop, it waits for none of it.
    const silent = createServer((socket) => { closers.push(async () => { socket.destroy(); }); });
    await new Promise<void>((resolve) => { silent.listen(0, '127.0.0.1', resolve); });
    const asked = new Promise<void>((resolve) => { silent.once('connection', () => resolve()); });
    const waits = turnedOn(t, { ...environment, DATABASE_URL: `postgresql://postgres:TEST@127.0.0.1:${(silent.address() as { readonly port: number }).port}/postgres` });
    await asked;
    process.kill(waits.pid, 'SIGTERM');
    assert.deepEqual([(await waits.ended).code, waits.text(), kept()], [0, '', KEPT]);
    silent.close();

    // Another folder, of a first run cut short: a name that is no database's, then a path no socket takes.
    const at = (name: string) => [join(root, name), '--settings', settings];
    mkdirSync(join(root, 'other', 'material.making'), { recursive: true });
    await Promise.all(([
        ['a name that is no database\'s', at('other'), { [DATABASE_NAME_VARIABLE]: 'No-Name' }, /^up: the database's name is lower case letters/],
        ['a path too long', at('x'.repeat(100)), { [MASKER_ENV.nerSocket]: '', GB_NER_PYTHON: '/usr/bin/false', GB_NER_WEIGHTS: weights }, /^up: the folder's path is too long for the NER's socket: 97 bytes at most$/m],
        ['a path too long for the judge\'s socket', at('y'.repeat(100)), { [MASKER_ENV.judgeSocket]: '', GB_JUDGE_PYTHON: '/usr/bin/false', GB_JUDGE_WEIGHTS: judgeWeights },
            /^up: the folder's path is too long for the judge's socket: 95 bytes at most$/m],
    ] as const).map(([what, argv, given, said]) => quiet(what, turnedOn(t, { ...environment, ...given }, argv), 1, said)));
    assert.deepEqual(readdirSync(join(root, 'other')).sort(), ['database', 'material']);

    // What the server refuses it, asked as the command asks: its address, its password, which the service's role's is derived from, its client;
    // a role that takes another password, left as it is; another schema.
    const refuses = async (what: string, given: Readonly<Record<string, string>>, said: RegExp) => {
        const kept = { ...process.env };
        Object.assign(process.env, given);
        try {
            await assert.rejects(ensureDatabase(folder, join(folder, 'database-url')), (error: unknown) => error instanceof DatabaseRefused && said.test(error.message), what);
        } finally {
            for (const name of Object.keys(given)) delete process.env[name];
            Object.assign(process.env, kept);
        }
    };
    const server = new URL(maintenanceUrl());
    server.password = '';
    await refuses('no address', { DATABASE_URL: 'nowhere' }, /^DATABASE_URL is no postgresql:\/\/ URL$/);
    await refuses('another\'s address', { DATABASE_URL: server.toString().replace(/^[a-z]+:/, 'https:') }, /^DATABASE_URL is no postgresql:\/\/ URL$/);
    await refuses('no password', { DATABASE_URL: server.toString() }, /^DATABASE_URL names no password/);
    server.password = '';
    for (const written of ['%', 'TEST%00']) await refuses('a password no URL holds', { DATABASE_URL: server.toString().replace('@', `:${written}@`) }, /^DATABASE_URL's password is not as a URL writes one$/);
    const rolePassword = async () => (await scratch.sql<Array<{ rolpassword: string }>>`SELECT rolpassword FROM pg_catalog.pg_authid WHERE rolname = 'svc_core'`)[0]!.rolpassword;
    const whole = await rolePassword();
    const another = `${scratch.name.slice(0, -8)}${'0'.repeat(8)}`;
    await scratch.sql.begin(async (tx) => {
        await tx.unsafe(`CREATE ROLE "${another}" SUPERUSER LOGIN PASSWORD 'TEST${another}'`);
        await tx.unsafe(`CREATE SCHEMA "${another}" AUTHORIZATION "${another}"`);
    });
    Object.assign(server, { username: another, password: `TEST${another}` });
    await refuses('another\'s role', { DATABASE_URL: server.toString() }, /^the server's role svc_core takes another password than this command gives it/);
    assert.equal(await rolePassword(), whole);
    await scratch.sql.unsafe(`DROP OWNED BY "${another}"; DROP ROLE "${another}"`);
    await scratch.sql.unsafe(`COMMENT ON DATABASE "${scratch.name}" IS 'another schema'`);
    await refuses('another schema', {}, /^the database \S+ holds a schema no step of this tree leads from/);
    // The folder's database gone: its name another of the lesson's, made again, so that the delivered roles never stand without what
    // depends on them, which a suite beside this one would take for another's (scratchDatabase.ts).
    const elsewhere = `${scratch.name.slice(0, -8)}${'1'.repeat(8)}`;
    t.after(() => scratch.sql.unsafe(`DROP DATABASE IF EXISTS "${elsewhere}" WITH (FORCE)`));
    writeFileSync(join(folder, 'database'), `${elsewhere}\n`);
    assert.equal((await ensureDatabase(folder, join(folder, 'database-url'))).how, 'gone');
});

test('the environment the command gives a process of the product\'s holds none of the release\'s settings and its key\'s file, which it hands the masker alone, as that process\'s own', () => {
    const names = [...Object.values(RELEASE_SETTINGS), MASKER_ENV.releaseKeyFile];
    const kept = { ...process.env };
    Object.assign(process.env, Object.fromEntries(names.map((name) => [name, 'TEST of the environment'])));
    try {
        assert.deepEqual(names.filter((name) => name in environmentOf({})), [], 'none of the environment\'s');
        assert.deepEqual(names.map((name) => environmentOf({ [name]: 'TEST its own' })[name]), names.map(() => 'TEST its own'), 'a process\'s own');
    } finally {
        for (const name of names) delete process.env[name];
        Object.assign(process.env, kept);
    }
});
