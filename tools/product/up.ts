// The product turned on for development, in the foreground (./tools/up): `up.ts <folder> [<settings' file>]`, the command's own process, and
// its keeper (keeper.ts, keep), which outlives it. The keeper: in the folder, at the first run, TEST material (testing/material.ts), and on the
// server DATABASE_URL names a database of its own (database.ts); at the next, both found. It starts, each a process of its own: where the
// environment and its file name no identity provider, or no model, the suites' doubles of them (testing/doubles.ts); the API, so that a setting
// of theirs that is wrong is told before the rest is waited for; the NER's runtime and the identity judge's, each where its interpreter and its
// weights are given (GB_NER_PYTHON and GB_NER_WEIGHTS, GB_JUDGE_PYTHON and GB_JUDGE_WEIGHTS), unless the environment names its socket; the
// masker with its edge; the worker. Their lines go out on its stdout, each behind its process's name; its own, behind `up:`, say what a `gb`
// profile needs, and no secret. TOLD TO STOP by SIGTERM, SIGINT or SIGHUP, by its stdin's end -- the command's signal, or its end however it
// came --, or one of them gone, it lets go of their signs of life (Life), and each ends after those that ask it: the core's two, then the
// masker, then what it asks, the keeper there or not; its exit 0 told, 1 failed.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, appendFileSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { CORE_SETTINGS, IDENTITY_SETTINGS, MODEL_NAMES, SETTING_NAMES, StartRefused, ZONE, readEnvironmentFile } from '../../services/core/src/process/names.ts';
import { MASKER_SECRETS_FILE_ENV } from '../../services/masker/src/custody/types.ts';
import type { MASKER_ENV as MaskerEnv } from '../../services/masker/src/server/compose.ts';
import { RUNTIME_READY_MS, identityOnceReady } from '../../services/masker/src/server/runtimeIdentity.ts';
import { invokedAsScript } from '../script.ts';
import type { EnsuredDatabase } from './database.ts';

const REPO = join(import.meta.dirname, '..', '..');
const at = (...path: string[]) => join(REPO, ...path);

/** The core's public origin, what a client signs: no proxy stands before it here, and a profile connects to the port. */
const PUBLIC_ORIGIN = 'https://api.genesysbrain.localhost';
/** The ports of a folder are drawn below the ones a system gives its own connections from. */
const PORTS = Object.freeze({ least: 20_000, most: 32_000 });
/** A folder's permissions by which its group or others may put another's file in the place of one of its own. */
const WRITTEN_BY_OTHERS = 0o022;
/** The longest path a Unix socket binds on every platform this runs on (services/masker/src/server/compose.ts). */
const SOCKET_PATH_MAX_BYTES = 103;
/**
 * How long a process may take to end once told, the core's 27 s among them: past three of it -- the core's end, then the masker's, then what
 * the masker asks --, what is left is killed.
 */
const END_MS = 30_000;

/**
 * Preloaded into a process of the product's: a signal a terminal sends to every process of its group at once, its Ctrl-C or its hang-up, is
 * the command's to answer, which ends them in their turn -- but for the core's on a Ctrl-C, their own signal, as they end first.
 */
const notHearing = (...signals: readonly string[]) => ['--import', `data:text/javascript,${encodeURIComponent(signals.map((signal) => `process.on('${signal}', () => {});`).join(''))}`];

/**
 * Preloaded into the core's two and the masker, each of which ends with its sign of life (Life): its stdin's end -- every process that
 * holds it gone, the keeper among them, however each went -- is its end, as SIGTERM is.
 */
const endingWithItsLife = ['--import', `data:text/javascript,${encodeURIComponent("process.stdin.on('end', () => process.kill(process.pid, 'SIGTERM')).resume();")}`];

/**
 * A model's runtime's own sign of life, which a Python process does not hear: a node of its own above the runtime, its stdin's end passed on
 * as SIGTERM, a terminal's Ctrl-C and hang-up left to the command, and its end the runtime's, by its signal or its code.
 */
const RUNTIME_LIFE = [
    "const [command, ...args] = process.argv.slice(1);",
    "const runtime = require('node:child_process').spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'] });",
    "for (const signal of ['SIGINT', 'SIGHUP']) process.on(signal, () => {});",
    "const told = () => runtime.kill('SIGTERM');",
    "process.stdin.on('end', told).on('error', told).resume();",
    "runtime.on('error', () => { process.exitCode = 1; process.stdin.destroy(); });",
    "runtime.on('exit', (code, signal) => { process.exitCode = code ?? 1; process.stdin.destroy(); if (signal !== null) process.kill(process.pid, signal); });",
].join('\n');

/**
 * A sign of life: two Unix sockets joined. `heard` is the stdin of the process it keeps, which reads its end once every holder of `held`
 * has let it go or gone, however it went: the keeper until its end, and the processes that ask the one it keeps, so that each ends after them.
 */
type Life = { readonly held: Socket; readonly heard: Socket };

/** What the doubles are ordered: which of them, the ports the identity provider's two servers take, and the folder of their material. */
export type Order = { readonly identity: { readonly port: number; readonly frontPort: number } | null; readonly models: boolean; readonly material: string };

/**
 * What the doubles say once up: the core's environment; the release's destination where they stand for the models, its settings and its
 * key's file, the masker's alone; and what a profile of the CLI's names of the provider.
 */
export type DoublesUp = {
    readonly environment: Readonly<Record<string, string>>;
    readonly release: { readonly settings: Readonly<Record<string, string>>; readonly keyFile: string } | null;
    readonly profile: { readonly issuer: string; readonly clientId: string } | null;
};

/** What ends the command with a line of its own, and no stack. */
class UpRefused extends Error {}

type Started = { readonly name: string; readonly child: ChildProcess & { readonly stdout: Readable; readonly stderr: Readable }; readonly ended: Promise<string>; came: boolean; readonly step: boolean };

/** An argument as a shell takes it whole. */
const inShell = (text: string): string => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll('\'', '\'\\\'\'')}'`);

const say = (line: string) => { process.stdout.write(`up: ${line}\n`); };

/** The environment a process of the product's is given: this one's, none of the settings, and its own over it. */
export function environmentOf(own: Readonly<Record<string, string | undefined>>): NodeJS.ProcessEnv {
    const kept = Object.entries(process.env).filter(([name]) => !/^(GENESYSBRAIN_(CORE|MASKER|OIDC|MODEL|EMBEDDING|RELEASE|UP)_|OPENAI_|DATABASE_URL$|PG)/.test(name));
    return { ...Object.fromEntries(kept), ...own, [ZONE]: 'UTC' };
}

/** The settings the environment names of those the core reads: handed to it as they are, an empty one too, which says nothing of the file's. */
const namedSettings = () => Object.fromEntries(SETTING_NAMES.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]));
/** Those of these settings the environment gives a value. */
const named = (of: readonly string[]): readonly string[] => of.filter((name) => (process.env[name] ?? '') !== '');
/** The identity provider's: the port's, and the sign-in's. */
const IDENTITY = [...Object.values(IDENTITY_SETTINGS), CORE_SETTINGS.identityClientSecretFile, CORE_SETTINGS.identityAuthorizationUri, CORE_SETTINGS.identityUserStateUriTemplate];

/** The processes started, each ended in its turn; the first that ends untold ends the command. */
class Processes {
    readonly #started: Started[] = [];
    /** What this keeper holds of the signs of life, let go of at its end: each process's stdin it pipes, and its share of each Life. */
    readonly #held: Array<{ destroy(): unknown }> = [];
    readonly #gone: (why: string) => void;
    readonly #kept: (pid: number) => void;
    #ending = false;
    constructor(gone: (why: string) => void, kept: (pid: number) => void) {
        this.#gone = gone;
        this.#kept = kept;
    }

    /**
     * A process started, a step of one run or a process of the product's; its stdin a sign of life it is given, or a pipe this keeper holds,
     * and after its stderr the signs it holds of those it asks. None once the end has begun.
     */
    #spawned(name: string, command: readonly string[], env: NodeJS.ProcessEnv, step: boolean, [stdin = 'pipe', ...holds]: ReadonlyArray<'pipe' | Socket> = []): Started {
        if (this.#ending) throw new UpRefused('told to stop');
        const child = spawn(command[0] as string, command.slice(1), { cwd: REPO, env, stdio: [stdin, 'pipe', 'pipe', ...holds] }) as Started['child'];
        // A process that has gone takes nothing of its stdin: what it says of that is its end's.
        child.stdin?.on('error', () => {});
        if (child.stdin !== null) this.#held.push(child.stdin);
        const ended = new Promise<string>((resolve) => {
            child.once('error', (error) => resolve((error as NodeJS.ErrnoException).code ?? 'not started'));
            child.once('close', (code, signal) => resolve(signal ?? `exit ${code}`));
        });
        const started = { name, child, ended, came: false, step };
        this.#started.push(started);
        if (child.pid !== undefined) this.#kept(child.pid);
        return started;
    }

    /** Starts a process and resolves with the first line of its stdout `ready` takes; its lines go out, but for the one `ready` took if it keeps it. */
    start<T>(name: string, command: readonly string[], env: NodeJS.ProcessEnv, ready: (line: string) => T | undefined, keeps = false, stdio: ReadonlyArray<'pipe' | Socket> = []): Promise<T> {
        const started = this.#spawned(name, command, env, false, stdio);
        started.child.stderr.on('data', (chunk: Buffer) => { process.stderr.write(chunk); });
        return new Promise<T>((resolve, reject) => {
            createInterface({ input: started.child.stdout }).on('line', (line) => {
                const taken = started.came ? undefined : ready(line);
                if (taken !== undefined) {
                    started.came = true;
                    resolve(taken);
                }
                if (taken === undefined || !keeps) process.stdout.write(`${name} ${line}\n`);
            });
            void started.ended.then((how) => {
                if (!started.came) reject(new UpRefused(`${name} ended as it started: ${how}`));
                else if (!this.#ending) this.#gone(`${name} ended: ${how}`);
            });
        });
    }

    /** Says that a process whose lines do not tell it has come. */
    came(name: string): void {
        for (const started of this.#started) if (started.name === name) started.came = true;
    }

    /** Runs a process to its end, and resolves with what it wrote; one that fails is refused by what it said on its stderr. */
    async run(name: string, command: readonly string[], env: NodeJS.ProcessEnv): Promise<string> {
        const { child, ended } = this.#spawned(name, command, env, true);
        let [out, err] = ['', ''];
        child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
        const how = await ended;
        if (how !== 'exit 0') throw new UpRefused(err.trim() || `${name} ended: ${how}`);
        return out;
    }

    /** A sign of life (Life), through a listener in a folder of its own, gone once the two ends are joined; this keeper holding its share. */
    async life(): Promise<Life> {
        const place = mkdtempSync(join(tmpdir(), 'gb-up-'));
        const server = createServer({ allowHalfOpen: true });
        try {
            await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(join(place, 's'), resolve); });
            const accepted = new Promise<Socket>((resolve) => { server.once('connection', resolve); });
            const held = connect({ path: join(place, 's'), allowHalfOpen: true });
            await new Promise<void>((resolve, reject) => { held.once('error', reject).once('connect', resolve); });
            const heard = await accepted;
            // Never ended, only let go of: an end would end it for every holder at once.
            for (const end of [held, heard]) this.#held.push(end.on('error', () => {}));
            return { held, heard };
        } finally {
            server.close();
            rmSync(place, { recursive: true, force: true });
        }
    }

    /**
     * Ends all of them: lets go of what it holds of their signs of life, so that the core's two are told at once and each other process
     * once all its holders have ended -- the masker after the core's two, the runtimes and the doubles after the masker --; a step
     * told by SIGTERM; each waited for, what is left past the bound killed.
     */
    async end(): Promise<void> {
        this.#ending = true;
        for (const held of this.#held.splice(0)) held.destroy();
        for (const { child, step } of this.#started) if (step) child.kill('SIGTERM');
        const late = setTimeout(() => { for (const { child } of this.#started) child.kill('SIGKILL'); }, 3 * END_MS);
        await Promise.all(this.#started.map(({ ended }) => ended));
        clearTimeout(late);
    }
}

/** The start's line of a process of the product's, by its event, its fields read. */
const event = (message: string) => (line: string): Record<string, unknown> | undefined => {
    if (!line.includes(`"message":"${message}"`)) return undefined;
    return JSON.parse(line) as Record<string, unknown>;
};

const portFree = (port: number): Promise<boolean> => new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
});

const PORT_NAMES = ['public', 'internal', 'masker', 'edge', 'provider', 'front'] as const;
type Ports = Record<typeof PORT_NAMES[number], number>;

/** The folder's ports: those it kept, each drawn again where another process holds it. */
async function portsOf(folder: string): Promise<Ports> {
    const file = join(folder, 'ports.json');
    let kept: Partial<Record<string, unknown>> | null = null;
    try {
        kept = JSON.parse(readFileSync(file, 'utf8')) as typeof kept;
    } catch {
        // none kept, or not whole: each drawn
    }
    const ports: Partial<Ports> = {};
    for (const name of PORT_NAMES) {
        let port = Number(kept?.[name] ?? 0);
        while (!(port >= PORTS.least && port < PORTS.most) || Object.values(ports).includes(port) || !await portFree(port)) port = PORTS.least + Math.floor(Math.random() * (PORTS.most - PORTS.least));
        ports[name] = port;
    }
    writeFileSync(`${file}.making`, `${JSON.stringify(ports)}\n`, { mode: 0o600 });
    renameSync(`${file}.making`, file);
    return ports as Ports;
}

/** The folders of the models' runtimes the command starts. */
const RUNTIME_NAMES = ['ner', 'judge'] as const;
type RuntimeName = typeof RUNTIME_NAMES[number];

/** Where the folder's own runtime of a model listens, the runtime's own lock beside it. */
const socketOf = (folder: string, name: RuntimeName) => join(folder, name, 's');

/**
 * The models' runtimes the masker asks, each started by the command or taken from the environment: what a line and a refusal call it, its
 * directory, its interpreter's and its weights' variables, the masker's names of its socket and of what it answers under -- the member of its
 * identity that holds it --, and how its weights are brought.
 */
const runtimesOf = (MASKER_ENV: typeof MaskerEnv) => ({
    ner: {
        name: 'ner', called: 'NER', directory: 'ner-runtime', python: 'GB_NER_PYTHON', weights: 'GB_NER_WEIGHTS', socket: MASKER_ENV.nerSocket,
        answers: MASKER_ENV.nerRuntime, member: 'runtime', fetch: './tools/node tools/gold/weights.ts fetch <folder>', device: 'GB_NER_DEVICE',
    },
    judge: {
        name: 'judge', called: 'judge', directory: 'judge-runtime', python: 'GB_JUDGE_PYTHON', weights: 'GB_JUDGE_WEIGHTS', socket: MASKER_ENV.judgeSocket,
        answers: MASKER_ENV.judgeRuntime, member: 'fingerprint', fetch: './tools/node tools/gold/weights.ts fetch <folder> services/masker/judge-runtime/model.json', device: null,
    },
} as const);
type Runtime = ReturnType<typeof runtimesOf>[RuntimeName];

/** A runtime of the environment's: its socket, and what it answers under. */
type RuntimeAt = { readonly socket: string; readonly answers: string };

/** A model's runtime a run's environment gives: its socket and what it answers under, or the interpreter and the weights to start one with; refused with neither. */
function runtimeGiven(folder: string, runtime: Runtime): RuntimeAt | { readonly python: string; readonly weights: string } {
    const socket = process.env[runtime.socket] ?? '';
    const answers = process.env[runtime.answers] ?? '';
    if (socket !== '' && answers !== '') return { socket, answers };
    const python = process.env[runtime.python] ?? '';
    const weights = process.env[runtime.weights] ?? '';
    if (python === '' || weights === '') throw new UpRefused(`no ${runtime.called}: give ${runtime.python}, its runtime's interpreter, and ${runtime.weights}, its weights' folder, or ${runtime.socket} and ${runtime.answers}`);
    if (!existsSync(python)) throw new UpRefused(`${runtime.python} names no file: ${python}`);
    const { files } = JSON.parse(readFileSync(at('services', 'masker', runtime.directory, 'model.json'), 'utf8')) as { readonly files: ReadonlyArray<{ readonly path: string }> };
    const lacking = files.find((file) => !existsSync(join(weights, file.path)));
    if (lacking !== undefined) throw new UpRefused(`${runtime.weights} lacks ${lacking.path}: ${runtime.fetch} brings the weights`);
    if (Buffer.byteLength(socketOf(folder, runtime.name)) > SOCKET_PATH_MAX_BYTES) {
        throw new UpRefused(`the folder's path is too long for the ${runtime.called}'s socket: ${SOCKET_PATH_MAX_BYTES - `/${runtime.name}/s`.length} bytes at most`);
    }
    return { python, weights };
}

/** A model's runtime started on the folder's socket, offline, under its sign of life (RUNTIME_LIFE), and waited for: its socket and what it answers under. */
async function startRuntime(processes: Processes, folder: string, runtime: Runtime, { python, weights }: { readonly python: string; readonly weights: string }, life: Life): Promise<RuntimeAt> {
    const socket = socketOf(folder, runtime.name);
    mkdirSync(join(folder, runtime.name), { recursive: true, mode: 0o700 });
    rmSync(socket, { force: true });
    const command = ['sh', '-c', 'trap "" INT HUP; exec "$@"', 'sh', 'sh', at('services', 'masker', runtime.directory, 'start.sh'), '--model-dir', weights, '--uds', socket];
    const gone = processes.start<string>(runtime.name, [process.execPath, '-e', RUNTIME_LIFE, ...command], {
        PATH: '/usr/bin:/bin', HOME: process.env.HOME ?? '/', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', HF_HOME: join(folder, runtime.name, 'hf'),
        TOKENIZERS_PARALLELISM: 'false', PYTHONDONTWRITEBYTECODE: '1', [runtime.python]: python,
        // The NER's device where the environment names one, cuda on an NVIDIA GPU (its start.sh); the judge's backend is its environment's.
        ...(runtime.device === null || process.env[runtime.device] === undefined ? {} : { [runtime.device]: process.env[runtime.device] }),
        ...(process.env.ELECTRON_RUN_AS_NODE === undefined ? {} : { ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE }),
    }, () => undefined, false, [life.heard]);
    life.heard.destroy();
    // What it waits for is the runtime's process: gone, it holds nothing.
    const ready = identityOnceReady(socket, runtime.member, RUNTIME_READY_MS).then((answered) => {
        if (answered === null) throw new UpRefused(`the ${runtime.called}'s runtime did not become ready: its interpreter is not its lock's environment, or its weights did not load`);
        return answered;
    });
    const answers = await Promise.race([ready, gone]);
    processes.came(runtime.name);
    return { socket, answers };
}

/** Turns the product on in `folder`. */
async function up(folder: string, settingsFile: string, processes: Processes): Promise<void> {
    const node = (...argv: string[]) => [process.execPath, ...argv];
    const material = (...path: string[]) => join(folder, 'material', ...path);
    // Loaded here, where a run that is refused before has not waited for it.
    const { MASKER_ENV } = await import('../../services/masker/src/server/compose.ts');
    const { CHAT_SETTING_NAMES } = await import('../../services/masker/src/model/chat.ts');
    const { RELEASE_SETTING_NAMES } = await import('../../services/masker/src/model/release.ts');
    const runtimes = runtimesOf(MASKER_ENV);
    const given = { ner: runtimeGiven(folder, runtimes.ner), judge: runtimeGiven(folder, runtimes.judge) };
    // Made at a folder's first run.
    if (!existsSync(material())) await processes.run('material', node(at('tools', 'product', 'testing', 'material.ts'), folder), environmentOf({}));
    const databaseUrlFile = join(folder, 'database-url');
    const server = Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(GENESYSBRAIN_UP_|DATABASE_URL$|PG)/.test(name)));
    const database = JSON.parse(await processes.run('database', node(at('tools', 'product', 'database.ts'), folder, databaseUrlFile), environmentOf({ PGCONNECT_TIMEOUT: '10', ...server }))) as EnsuredDatabase;
    say(`the database ${database.name} on ${database.server}, ${database.how === 'gone' ? 'made: the one this folder had is gone' : database.how}`);
    const ports = await portsOf(folder);

    const releaseNames = [...RELEASE_SETTING_NAMES, MASKER_ENV.releaseKeyFile];
    const [identity, models, release] = [named(IDENTITY), named([...new Set([...MODEL_NAMES, ...CHAT_SETTING_NAMES]), CORE_SETTINGS.modelKeyFile]), named(releaseNames)];
    const yours = (of: readonly string[]) => `yours, as ${of.join(', ')} says; none set, a double`;
    say(`the identity provider: ${identity.length === 0 ? 'its double' : yours(identity)}`);
    say(`the models: ${models.length === 0 ? 'their double, its answers canned' : yours(models)}`);
    const releasing = release.length > 0 ? `yours, as ${release.join(', ')} says` : models.length === 0 ? 'its double, at the models\' address and on their key' : 'none, a search\'s mark refused';
    say(`the release's destination: ${releasing}`);
    const order: Order = { identity: identity.length > 0 ? null : { port: ports.provider, frontPort: ports.front }, models: models.length === 0, material: material() };
    // The signs of life, each made before the processes that hold it: the masker's, which the core's two hold; the runtimes' and the doubles',
    // which the masker holds, and the core's two the doubles'.
    const lives = {
        masker: await processes.life(), ner: 'socket' in given.ner ? null : await processes.life(), judge: 'socket' in given.judge ? null : await processes.life(),
        doubles: order.identity !== null || order.models ? await processes.life() : null,
    };
    let doubles: DoublesUp = { environment: {}, release: null, profile: null };
    if (lives.doubles !== null) {
        const started = processes.start('doubles', node(...notHearing('SIGINT', 'SIGHUP'), at('tools', 'product', 'testing', 'doubles.ts'), JSON.stringify(order)), environmentOf({}), (line) => JSON.parse(line) as DoublesUp, true, [lives.doubles.heard]);
        lives.doubles.heard.destroy();
        doubles = await started;
    }

    const edgeOrigin = `https://localhost:${ports.edge}`;
    const core = environmentOf({
        ...namedSettings(), ...doubles.environment,
        [CORE_SETTINGS.databaseUrlFile]: databaseUrlFile, [CORE_SETTINGS.maskerOrigin]: `https://127.0.0.1:${ports.masker}`,
        [CORE_SETTINGS.tlsCertFile]: material('channel', 'core.pem'), [CORE_SETTINGS.tlsKeyFile]: material('channel', 'core.key'), [CORE_SETTINGS.tlsCaFile]: material('channel', 'ca.pem'),
        [CORE_SETTINGS.publicPort]: String(ports.public), [CORE_SETTINGS.internalPort]: String(ports.internal), [CORE_SETTINGS.publicOrigins]: PUBLIC_ORIGIN,
        [CORE_SETTINGS.maskerCertificatesFile]: material('core', 'masker-certificates.json'), [CORE_SETTINGS.ticketKeyFile]: material('core', 'ticket-key'),
        [CORE_SETTINGS.ownerKeyFile]: material('core', 'owner-key'), [CORE_SETTINGS.authorizationIssuer]: PUBLIC_ORIGIN, [CORE_SETTINGS.authorizationResource]: `${edgeOrigin}/mcp`,
    });
    // The release's destination, the masker's alone: the one the environment and its file name, else the doubles' where they stand for the models.
    const released: Readonly<Record<string, string | undefined>> = release.length > 0
        ? Object.fromEntries(releaseNames.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]))
        : doubles.release === null ? {} : { ...doubles.release.settings, [MASKER_ENV.releaseKeyFile]: doubles.release.keyFile };
    const holding = (...of: ReadonlyArray<Life | null>) => of.filter((life) => life !== null).map(({ held }) => held);
    const main = (name: string) => processes.start(name, node(...notHearing('SIGHUP'), ...endingWithItsLife, at('services', 'core', 'src', 'process', `${name}Main.ts`), ...(existsSync(settingsFile) ? [settingsFile] : [])),
        core, event('core_started'), false, ['pipe', ...holding(lives.masker, lives.doubles)]);
    await main('api');
    // The two runtimes load their weights at once.
    const ready = (name: RuntimeName): Promise<RuntimeAt> => {
        const of = given[name];
        if ('socket' in of) return Promise.resolve(of);
        say(`the ${runtimes[name].called}'s runtime loads its weights`);
        return startRuntime(processes, folder, runtimes[name], of, lives[name] as Life);
    };
    const [ner, judge] = await Promise.all([ready('ner'), ready('judge')]);
    // The masker's chat model, for a search's answer: its settings as the core's are given, the environment's or the doubles', its key the core's
    // file; and the release's destination.
    const stated: Readonly<Record<string, string | undefined>> = { ...process.env, ...doubles.environment };
    const chat = Object.fromEntries(CHAT_SETTING_NAMES.filter((name) => stated[name] !== undefined).map((name) => [name, stated[name]]));
    const masker = processes.start('masker', node(...notHearing('SIGINT', 'SIGHUP'), ...endingWithItsLife, at('services', 'masker', 'src', 'server', 'main.ts')), environmentOf({
        ...chat, ...released, [MASKER_ENV.modelKeyFile]: core[CORE_SETTINGS.modelKeyFile],
        [MASKER_SECRETS_FILE_ENV]: material('masker', 'test-secrets.json'), [MASKER_ENV.anchorFile]: material('masker', 'test-anchor.json'),
        [MASKER_ENV.tlsCertFile]: material('channel', 'masker.pem'), [MASKER_ENV.tlsKeyFile]: material('channel', 'masker.key'), [MASKER_ENV.tlsCaFile]: material('channel', 'ca.pem'),
        [MASKER_ENV.nerSocket]: ner.socket, [MASKER_ENV.nerRuntime]: ner.answers, [MASKER_ENV.judgeSocket]: judge.socket, [MASKER_ENV.judgeRuntime]: judge.answers,
        [MASKER_ENV.port]: String(ports.masker), [MASKER_ENV.edgePort]: String(ports.edge),
        [MASKER_ENV.edgeTlsCertFile]: material('localhost', 'edge.pem'), [MASKER_ENV.edgeTlsKeyFile]: material('localhost', 'edge.key'), [MASKER_ENV.edgeOrigin]: edgeOrigin,
        [MASKER_ENV.edgeIssuer]: PUBLIC_ORIGIN, [MASKER_ENV.coreOrigin]: `https://127.0.0.1:${ports.internal}`,
    }), event('masker_edge_started'), false, [lives.masker.heard, ...holding(lives.ner, lives.judge, lives.doubles)]);
    lives.masker.heard.destroy();
    await masker;
    await main('worker');

    say('the product is on; in another terminal, its own profile of gb, then gb auth login:');
    const { issuer, clientId } = doubles.profile ?? { issuer: process.env[IDENTITY_SETTINGS.issuer] ?? '', clientId: '<the CLI\'s client at the provider>' };
    // Named after the folder, and one of no other folder's of that name.
    const profile = `${basename(folder).replace(/[^A-Za-z0-9_-]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 50) || 'up'}-${createHash('sha256').update(folder).digest('hex').slice(0, 6)}`;
    process.stdout.write(`${['gb', 'profile', 'add', profile, '--endpoint', PUBLIC_ORIGIN, '--environment', 'dev', '--issuer', issuer, '--client-id', clientId,
        '--anchor', material('masker', 'test-anchor.json'), '--connect', `http://127.0.0.1:${ports.public}`].map(inShell).join(' ')}\n`);
    if (doubles.profile !== null) say(`the person who signs in: ${material('provider', 'person.json')}`);
    say(`the edge: ${edgeOrigin}, under the authority ${material('localhost', 'ca.pem')}`);
    say('Ctrl-C ends all of it; the next run finds it');
}

/** A path as it is once its links are followed, what of it is not there yet left as it is written. */
function followed(path: string): string {
    try {
        return realpathSync(path);
    } catch {
        return dirname(path) === path ? path : join(followed(dirname(path)), basename(path));
    }
}

/** What a process that a run starts, or a run itself, is told by in a list of processes, whatever the checkout's path and the locale. */
const OURS = /tools\/product\/|services\/core\/src\/process\/|services\/masker\//;

/** The processes a folder's mark names that are still there, and ours: a number the system has given another since is not. */
function stillThere(marked: string): readonly number[] {
    const pids = new Set(marked.split('\n').map(Number));
    const { error, stdout } = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 << 20 });
    if (error !== undefined) throw new UpRefused('no ps to tell whether another run holds the folder: remove its file named running if none does');
    return stdout.split('\n').filter((line) => OURS.test(line)).map((line) => Number.parseInt(line, 10)).filter((pid) => pids.has(pid));
}

/**
 * The folder, made for its owner alone, held by one run at a time: its mark names the run -- the command's own process, which a person
 * ends it by --, then its keeper, then each process the keeper started.
 */
function held(path: string): { readonly folder: string; readonly started: (pid: number) => void; free(): void } {
    const within = relative(REPO, followed(resolve(path)));
    if (within !== '..' && !within.startsWith(`..${sep}`)) throw new UpRefused('the folder is in the repository, whose gates and commits would take its TEST keys: give one elsewhere');
    let folder: string;
    try {
        mkdirSync(path, { recursive: true, mode: 0o700 });
        folder = realpathSync(path);
        accessSync(folder, constants.W_OK | constants.X_OK);
    } catch (error) {
        throw new UpRefused(`the folder cannot be made, or written in: ${(error as NodeJS.ErrnoException).code}`);
    }
    if ((statSync(folder).mode & WRITTEN_BY_OTHERS) !== 0) throw new UpRefused(`others may write in the folder, where its keys are: chmod 700 ${inShell(folder)}`);
    const mark = join(folder, 'running');
    // A mark of a run that is gone is taken away, and the folder asked for again; one that comes back each time is none this makes.
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            writeFileSync(mark, `${process.ppid}\n${process.pid}\n`, { flag: 'wx', mode: 0o600 });
            return {
                folder, started: (pid) => appendFileSync(mark, `${pid}\n`),
                free: () => { for (const each of [...RUNTIME_NAMES.flatMap((name) => [socketOf(folder, name), `${socketOf(folder, name)}.lock`]), mark]) rmSync(each, { force: true }); },
            };
        } catch {
            // there already, or not to be made: read below
        }
        let marked = '';
        try {
            marked = readFileSync(mark, 'utf8');
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') break;
        }
        const there = stillThere(marked);
        const [run, keeper] = marked.split('\n').map((line) => Number.parseInt(line, 10));
        if (there.includes(run as number)) throw new UpRefused(`the folder is another run's, process ${run}'s`);
        if (there.includes(keeper as number)) throw new UpRefused(`the folder's run is ending, its keeper process ${keeper}'s: run again once it has`);
        if (there.length > 0) throw new UpRefused(`a run of the folder was killed, and left its processes: kill ${there.join(' ')}`);
        rmSync(mark, { force: true });
    }
    throw new UpRefused(`the folder's mark cannot be made or read: remove ${inShell(mark)}`);
}

/** The settings' file read into this process's environment, as the core's processes read it. */
function readSettings(file: string, isNamed: boolean): void {
    try {
        readEnvironmentFile(file, isNamed);
    } catch (error) {
        if (!(error instanceof StartRefused)) throw error;
        const why = { exposed: 'is within another user\'s reach: chmod 600 it, as its owner', linked: 'is a link: name the file itself' } as const;
        throw new UpRefused(`${file} ${why[error.reason as keyof typeof why] ?? 'cannot be read'}`);
    }
}

/** The keeper's run (keeper.ts): the folder held, the product turned on, and all it started ended in their order once told; its exit code. */
export async function keep(path: string, settings: string | undefined): Promise<number> {
    const told = new AbortController();
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => told.abort(signal));
    // Its stdin, the command's process's alone: its end is a signal that process passes on, or that process gone, however it went.
    process.stdin.on('end', () => told.abort('stdin')).on('error', () => told.abort('stdin')).resume();
    // A reader that has gone takes no line: what was started is ended all the same.
    process.stdout.on('error', () => told.abort('stdout'));
    process.stderr.on('error', () => {});
    const whenTold = new Promise<null>((resolve) => { told.signal.addEventListener('abort', () => resolve(null), { once: true }); });
    // Absolute: the processes it starts read it too, from a folder of their own.
    const settingsFile = settings === undefined ? at('.env') : resolve(settings);
    let gone: (why: string) => void = () => {};
    const untold = new Promise<string>((resolve) => { gone = resolve; });
    let started: (pid: number) => void = () => {};
    const processes = new Processes((why) => gone(why), (pid) => started(pid));
    let free = () => {};
    let failed: string | null = null;
    try {
        const own = held(path);
        ({ free, started } = own);
        readSettings(settingsFile, settings !== undefined);
        // Told while what it starts is not ready, it waits for none of it: the end takes what there is.
        failed = await Promise.race([whenTold, untold, up(own.folder, settingsFile, processes).then(() => new Promise<never>(() => {}))]);
    } catch (error) {
        if (!told.signal.aborted) failed = error instanceof UpRefused ? error.message : (error as Error).stack ?? String(error);
    }
    await processes.end();
    free();
    process.stdin.destroy();
    if (failed === null && told.signal.reason !== 'stdout') return 0;
    process.stderr.write(`up: ${failed ?? 'its stdout\'s reader has gone'}\n`);
    return 1;
}

/**
 * The command's own process: its keeper (keeper.ts) started with this process's stdout and stderr, and a stdin this process alone holds,
 * whose end tells the keeper to stop -- a signal of the person's ends it here, and so does this process's end, however it comes. Its exit
 * is the keeper's; the keeper ended by a signal, what it started ends by its signs of life, in the same order, and the exit is 1.
 */
async function command(argv: readonly string[]): Promise<number> {
    const keeper = spawn(process.execPath, [join(import.meta.dirname, 'keeper.ts'), ...argv], { stdio: ['pipe', 'inherit', 'inherit'] });
    keeper.stdin.on('error', () => {});
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => { keeper.stdin.end(); });
    const [code, signal] = await new Promise<readonly [number | null, string | null]>((resolve) => {
        keeper.once('error', () => resolve([1, null]));
        keeper.once('exit', (exit, by) => resolve([exit, by]));
    });
    keeper.stdin.destroy();
    if (signal === null) return code ?? 1;
    process.stderr.write(`up: the keeper ended: ${signal}\n`);
    return 1;
}

if (invokedAsScript(import.meta.filename)) process.exitCode = await command(process.argv.slice(2));
