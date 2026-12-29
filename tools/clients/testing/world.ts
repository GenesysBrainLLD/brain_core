// The clients' world: the CLI as a process of its own, each SDK and the local MCP against the real core and its tables -- the
// composition's public listener through the harness (services/core/src/http/testing/harness.ts), its relay and statement log
// counting; the masker's real server on mTLS in this process, its certificates the core's; the ingest's worker; the chat model's
// double the masker's completions call, on a lesson's script; and the identity provider's front (provider.ts). One clock, the harness's:
// the CLI's instant (GB_NOW) and the SDKs' function. A world that asks for the edge gets the masker's edge listener on 127.0.0.1
// under a TEST authority of its own, and the MCP hosts' documents on an HTTPS server the suite resolves (metadataServer.ts).
// The CLI's home is the world's own -- its XDG folders, the working folder of its manifest, a keychain made for the suite on macOS
// and never the login keychain, the browser's cookie jar -- so that no proof reads or writes the machine's own (cliHome).
// TEST MATERIAL ONLY: every key, certificate, password and keychain is made by a call, held in the suite's folder and memory, and
// deleted at its end.

import type { TestContext } from 'node:test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AnchorSpec } from '../../../packages/anchor/src/index.ts';
import { mintTestAnchor, type TestAnchor } from '../../../packages/anchor/src/testing/testAnchor.ts';
import { SERVICE_IDENTITY } from '../../../packages/masker-wire/src/index.ts';
import { keyPem, testAuthority, testIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';
import { ENVELOPE_SKEW_SECONDS } from '../../../packages/seal/src/index.ts';
import { GenesysBrain, type ClientOptions, type Credential } from '../../../packages/sdk/src/index.ts';
import { HARNESS_START_MS, ORIGIN, startHarness, type Harness } from '../../../services/core/src/http/testing/harness.ts';
import { createMaskerChannel, MaskerUnavailable, type MaskerChannel } from '../../../services/core/src/masker/channel.ts';
import { createMetadataFetch } from '../../../services/core/src/oauth/clientMetadata.ts';
import { metadataWorld, type MetadataWorld } from '../../../services/core/src/oauth/testing/metadataServer.ts';
import { DAY_S, manualScheduler, storeOf, testMaterial, type Material, type MaterialOptions } from '../../../services/masker/src/custody/testing/material.ts';
import { judgeDouble } from '../../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble, type NerDoubleOptions } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import type { NerPort } from '../../../services/masker/src/ner/port.ts';
import type { ChatPort, ReleasePort } from '../../../services/masker/src/model/port.ts';
import { createEdgeCore } from '../../../services/masker/src/edge/core.ts';
import { SYSTEM_TIMER } from '../../../services/masker/src/server/scheduler.ts';
import { startMaskerServer, type StartedMasker } from '../../../services/masker/src/server/server.ts';
import { chatOn } from '../../../services/masker/src/model/chat.ts';
import { closedPort } from '../../creation/testing/world.ts';
import { EDGE_HOST, EDGE_ORIGIN, ISSUER, edgeServedDocument, mcpViewDocument } from '../../edge/testing/world.ts';
import type { EmbeddingTransport } from '../../../services/core/src/embedding/transport.ts';
import type { Random } from '../../../services/masker/src/codec/gbc1.ts';
import type { JudgePort } from '../../../services/masker/src/judge/port.ts';
import { httpRelay, tlsRelay } from '../../sealed/testing/relays.ts';
import type { WorldRelays } from '../../sealed/testing/twoWorlds.ts';
import { startWorldWorker, type WorldWorker, type WorldWorkerOptions } from '../../sealed/testing/worker.ts';
import { CLI_CLIENT_ID, providerFront, type ProviderFront } from './provider.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../../packages/model-client/src/testing/transport.ts';

/** The repository the world's module is in. */
export const REPO = join(import.meta.dirname, '..', '..', '..');

/** The CLI's entry, as an agent's process runs it. */
export const GB_ENTRY = join(REPO, 'apps', 'cli', 'src', 'gb.ts');

/** The person of the world, who signs in at the provider. */
export const PERSON = 'person';

/** A run of the CLI: its exit status, and what it wrote on each stream. */
export type CliRun = { readonly status: number | null; readonly signal: string | null; readonly stdout: string; readonly stderr: string };

export type GbOptions = {
    /** The working folder: the world's own unless given. */
    readonly cwd?: string;
    /** Variables over the world's, a name set to null removed. */
    readonly env?: Readonly<Record<string, string | null>>;
    /** What the CLI reads on its stdin: nothing unless given. */
    readonly stdin?: string;
    /** Run under a pseudo-terminal, as an agent's host often runs a command: the CLI's stdout and stderr a terminal. */
    readonly terminal?: boolean;
};

export type StartedCli = {
    readonly child: ChildProcess;
    readonly done: Promise<CliRun>;
    stderrMatching(pattern: RegExp): Promise<void>;
};

/** The CLI's home: HOME, the XDG folders below it, the working folder, the keychain on macOS; and what runs the CLI in it. */
export type CliHome = {
    readonly home: string;
    readonly workdir: string;
    readonly configHome: string;
    readonly stateHome: string;
    /** The keychain made for the suite on macOS, or null where the CLI has no keychain the suite can make. */
    readonly keychain: string | null;
    /** The browser's log: a line for each page it visited, none while no browser opened. */
    readonly browserLog: string;
    /** The CLI run once, to its end. */
    gb(args: readonly string[], options?: GbOptions): Promise<CliRun>;
    /**
     * The CLI started, its stdin left open for the suite to write or close: the process, its run at its end, and a wait for a line of its
     * stderr -- the event a suite acts on, never a clock.
     */
    start(args: readonly string[], options?: Omit<GbOptions, 'stdin' | 'terminal'>): StartedCli;
    /** The environment a run of the CLI gets: the suite's, the home and the clock, the browser's. */
    env(over?: Readonly<Record<string, string | null>>): Record<string, string>;
};

export type ClientsWorld = CliHome & {
    readonly h: Harness;
    readonly masker: StartedMasker;
    readonly anchor: TestAnchor;
    readonly material: Material;
    /** The channel the composition is handed: what a runner of the core's a suite starts calls the masker by. */
    readonly channel: MaskerChannel;
    /** That channel's calls, counted by their name. */
    readonly calls: {
        mask: number; fingerprint: number; reseal: number; mint: number; derived: number; typed: number; completion: number; question: number; turn: number; compute: number; tool: number; plan: number; render: number;
        admit: number; release: number; list: number;
    };
    /** The chat model's double the masker's completions call, a search's answer's and its agent's: its calls, and the lesson's script; none scripted, refused. */
    readonly model: { readonly attempts: Attempt[]; script: ((attempt: Attempt) => Outcome | undefined) | null };
    /** A masker no one answers for, while true. */
    down: boolean;
    /**
     * What a lesson runs at a point inside a request: once the masker answered a question, before the core goes on to the search's
     * statement; when the chat model is called, before its double answers -- the points a level, a page or a credential changes at --; and
     * before the masker reads a list's call, which the core has read already: where the clock goes on between the two.
     */
    readonly hooks: { onQuestion?: () => Promise<void>; duringModel?: () => Promise<void>; beforeList?: () => void };
    /** Each masking from the `from`th on waits for `until` before the masker reads it: an event of the suite's, never a timer. */
    holdMasking(from: number, until: Promise<unknown>): void;
    readonly provider: ProviderFront;
    /** The person's TEST password at the provider. */
    readonly password: string;
    readonly anchorFile: string;
    /** The URL the world's profile and SDK connect to: the harness's public listener. */
    readonly connect: string;
    /** The edge, on a world that asks for it: the port its listener is on, its TEST authority's certificate a client trusts, the MCP hosts' documents; null on any other world. */
    readonly edge: { readonly port: number; readonly ca: string; readonly hosts: MetadataWorld } | null;
    /** Every line the masker wrote. */
    readonly maskerLines: readonly string[];
    /** The relays a world keeps the exchanges of, where a lesson asked for them: between the core and the masker, before the core's listener. */
    readonly relays: WorldRelays | null;
    /** The arguments of `gb profile add` that make the world's profile. */
    profileArgs(name?: string): string[];
    /** The TypeScript SDK on this world: its endpoint, its connection, its clock and its anchor. */
    sdk(credential?: Credential | null, over?: Partial<ClientOptions>): GenesysBrain;
    worker(t: TestContext, overrides?: WorldWorkerOptions): Promise<WorldWorker>;
};

export type ClientsWorldOptions = {
    /** The masker's material: its certificates' terms, its environment; valid around the harness's instant unless given. */
    readonly material?: MaterialOptions;
    /** The anchor the masker's certificates are signed under and the CLI's profile names: a new one unless given (another world's, for a run that carries a state). */
    readonly anchor?: TestAnchor;
    /** The version of the ingress key's certificate, its min_ver the same: 1 unless given. */
    readonly ingressVersion?: number;
    /**
     * The anchor the CLI's profile names, the masker's unless given: one of the same roots with floors, say, which the masker is not
     * given.
     */
    readonly profileAnchor?: AnchorSpec;
    readonly double?: NerDoubleOptions;
    /** The NER the masker runs on: the double unless given (the real model's run gives the runtime's adapter). */
    readonly ner?: NerPort;
    /** The masker's edge beside its channel, and the MCP hosts' documents. */
    readonly edge?: boolean;
    /** The completion's chat model, the step's judge, the search's vectors and the masker's draws: the doubles' and the platform's unless given. */
    readonly chat?: ChatPort;
    readonly judge?: JudgePort;
    readonly embeddings?: EmbeddingTransport;
    readonly random?: Random;
    /** A new project's id and a new Space's, as the creation mints them: its own unless given. */
    readonly mintProjectId?: () => string;
    readonly mintSpaceId?: () => string;
    /** The masker's durations -- its lines', a slice's model time -- on the harness's clock, which steps two worlds alike; the machine's unless. */
    readonly harnessDurations?: boolean;
    /** Relays that keep every exchange as written, between the core and the masker and before the listener the clients connect to: none unless asked. */
    readonly relays?: boolean;
    /** A text of the core's statements its database relay holds, while a lesson asks it to (heldRelay.ts, holdingText): none unless given. */
    readonly holdingText?: string;
    /** The release's destination a search's marked names are shown to (services/masker/src/model/port.ts): none, every mark refused. */
    readonly release?: ReleasePort;
    /** The account service's address the core's description tells the clients: none unless given. */
    readonly accountsPublicUrl?: string;
    /** False for a world of no keychain on macOS too, its secrets in files alone. */
    readonly keychain?: false;
};

/** Whether this machine has a keychain a suite can make: macOS's `security`. */
export const KEYCHAIN_HERE = process.platform === 'darwin';

function makeKeychain(path: string, password: string): void {
    for (const args of [['create-keychain', '-p', password, path], ['set-keychain-settings', path], ['unlock-keychain', '-p', password, path]]) {
        const run = spawnSync('security', args, { encoding: 'utf8' });
        if (run.status !== 0) throw new Error(`security ${args[0]} failed: ${run.stderr}`);
    }
}

/** A home for the CLI and its person, who logs in with `password`, taken away with its keychain by `close`; its clock the machine's unless `now` gives one, the CLI's GB_NOW. */
export function cliHome(t: Pick<TestContext, 'after'>, options: { readonly person: string; readonly password: string; readonly now?: () => number; readonly keychain?: false }): CliHome & { readonly close: () => Promise<void> } {
    // Its real path: macOS's temporary folder is a link (/var to /private/var), and the CLI says where a secret went at its real path.
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-clients-')));
    chmodSync(home, 0o700);
    const close = async () => {
        if (KEYCHAIN_HERE) spawnSync('security', ['delete-keychain', join(home, 'suite.keychain-db')], { encoding: 'utf8' });
        rmSync(home, { recursive: true, force: true });
    };
    const configHome = join(home, '.config');
    const stateHome = join(home, '.local', 'state');
    const workdir = join(home, 'work');
    for (const dir of [configHome, stateHome, workdir]) mkdirSync(dir, { recursive: true });
    const keychain = KEYCHAIN_HERE && options.keychain !== false ? join(home, 'suite.keychain-db') : null;
    if (keychain !== null) makeKeychain(keychain, `TEST${randomBytes(12).toString('hex')}`);
    const browserLog = join(home, 'browser.log');
    const browser = join(home, 'browser');
    writeFileSync(browser, `#!/bin/sh\nexec "${process.execPath}" "${join(REPO, 'tools', 'clients', 'testing', 'browser.ts')}" "$@"\n`, { mode: 0o700 });

    const env = (over: Readonly<Record<string, string | null>> = {}): Record<string, string> => {
        const out: Record<string, string> = {};
        for (const [name, value] of Object.entries(process.env)) {
            if (value !== undefined && !/^GB_/.test(name) && name !== 'BROWSER') out[name] = value;
        }
        Object.assign(out, {
            HOME: home, XDG_CONFIG_HOME: configHome, XDG_STATE_HOME: stateHome, TZ: 'UTC', BROWSER: browser, ...(options.now === undefined ? {} : { GB_NOW: String(options.now()) }),
            GB_TEST_BROWSER_JAR: join(home, 'browser.jar'), GB_TEST_BROWSER_LOG: browserLog, GB_TEST_BROWSER_USER: options.person, GB_TEST_BROWSER_PASSWORD: options.password,
        });
        for (const [name, value] of Object.entries(over)) {
            if (value === null) delete out[name];
            else out[name] = value;
        }
        return out;
    };

    const gb = (args: readonly string[], given: GbOptions = {}): Promise<CliRun> => new Promise((resolve, reject) => {
        const command = [process.execPath, GB_ENTRY, ...args];
        // Under a terminal, as macOS's script(1) and util-linux's give one: the CLI's stdout and stderr a pseudo-terminal's, both on
        // script's stdout. Its stdin is /dev/null: script asks its stdin for a terminal's settings, which the socket Node pipes a child's
        // stdin through does not have (tcgetattr: Operation not supported on socket).
        const terminal = { cwd: given.cwd ?? workdir, env: env(given.env), stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'] };
        const spawned = given.terminal === true
            ? (process.platform === 'darwin' ? spawn('script', ['-q', '/dev/null', ...command], terminal)
                : spawn('script', ['-q', '-e', '-c', command.map((part) => `'${part.replaceAll("'", "'\\''")}'`).join(' '), '/dev/null'], terminal))
            : spawn(command[0]!, command.slice(1), { cwd: given.cwd ?? workdir, env: env(given.env), stdio: ['pipe', 'pipe', 'pipe'] });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        spawned.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
        spawned.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
        spawned.on('error', reject);
        spawned.on('close', (status, signal) => {
            resolve({ status, signal, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') });
        });
        t.after(() => { if (spawned.exitCode === null && spawned.signalCode === null) spawned.kill('SIGKILL'); });
        spawned.stdin?.end(given.stdin ?? '');
    });

    const start = (args: readonly string[], given: Omit<GbOptions, 'stdin' | 'terminal'> = {}): StartedCli => {
        const child = spawn(process.execPath, [GB_ENTRY, ...args], { cwd: given.cwd ?? workdir, env: env(given.env), stdio: ['pipe', 'pipe', 'pipe'] });
        t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
        const stdout: Buffer[] = [];
        let stderr = '';
        const waiting: Array<{ readonly pattern: RegExp; readonly resolve: () => void }> = [];
        child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString('utf8');
            for (const wait of waiting.splice(0)) {
                if (wait.pattern.test(stderr)) wait.resolve();
                else waiting.push(wait);
            }
        });
        const done = new Promise<CliRun>((resolve, reject) => {
            child.on('error', reject);
            child.on('close', (status, signal) => resolve({ status, signal, stdout: Buffer.concat(stdout).toString('utf8'), stderr }));
        });
        return {
            child, done,
            stderrMatching: (pattern) => new Promise<void>((resolve, reject) => {
                if (pattern.test(stderr)) { resolve(); return; }
                waiting.push({ pattern, resolve });
                void done.then((run) => reject(new Error(`the CLI ended before its stderr matched ${String(pattern)}:\n${run.stdout}\n${run.stderr}`)));
            }),
        };
    };
    return { home, workdir, configHome, stateHome, keychain, browserLog, gb, start, env, close };
}

/** The world: the harness, the masker, the provider's front and the CLI's home, each closed and removed at the test's end. */
export async function clientsWorld(t: TestContext, options: ClientsWorldOptions = {}): Promise<ClientsWorld> {
    const startedAt = Math.floor(HARNESS_START_MS / 1000);
    const anchor = options.anchor ?? mintTestAnchor();
    const ingress = options.ingressVersion ?? 1;
    const material = testMaterial(anchor, {
        terms: (key) => (key.state !== 'in_service' ? null
            : { nbf: startedAt - DAY_S, exp: startedAt + 90 * DAY_S, ...(key.use === 'ingress-p256' ? { ver: ingress, minVer: ingress } : {}) }),
        ...options.material,
    });
    let real: MaskerChannel | null = null;
    let nowhere: MaskerChannel | null = null;
    const calls = { mask: 0, fingerprint: 0, reseal: 0, mint: 0, derived: 0, typed: 0, completion: 0, question: 0, turn: 0, turnFingerprint: 0, compute: 0, tool: 0, plan: 0, render: 0, admit: 0,
        release: 0, list: 0 };
    const state = { down: false };
    const hooks: ClientsWorld['hooks'] = {};
    const holds: Array<{ readonly from: number; readonly until: Promise<unknown> }> = [];
    const route = (): MaskerChannel => {
        const channel = state.down ? nowhere : real;
        if (channel === null) throw new MaskerUnavailable();
        return channel;
    };
    const channel: MaskerChannel = {
        ingestMask: async (request, signal, traceId, budgetMs, fullMs) => {
            calls.mask += 1;
            const n = calls.mask;
            for (const hold of holds) if (n >= hold.from) await hold.until;
            return route().ingestMask(request, signal, traceId, budgetMs, fullMs);
        },
        ingestFingerprint: (request, signal, traceId, budgetMs) => { calls.fingerprint += 1; return route().ingestFingerprint(request, signal, traceId, budgetMs); },
        epochReseal: (request, signal, traceId, budgetMs) => { calls.reseal += 1; return route().epochReseal(request, signal, traceId, budgetMs); },
        keyMint: (request, signal, traceId, budgetMs) => { calls.mint += 1; return route().keyMint(request, signal, traceId, budgetMs); },
        derivedMask: (request, signal, traceId, budgetMs) => { calls.derived += 1; return route().derivedMask(request, signal, traceId, budgetMs); },
        typeMask: (request, signal, traceId, budgetMs) => { calls.typed += 1; return route().typeMask(request, signal, traceId, budgetMs); },
        completion: (request, signal, traceId, budgetMs) => { calls.completion += 1; return route().completion(request, signal, traceId, budgetMs); },
        questionMask: async (request, signal, traceId, budgetMs) => {
            calls.question += 1;
            const answered = await route().questionMask(request, signal, traceId, budgetMs);
            await hooks.onQuestion?.();
            return answered;
        },
        turnMask: (request, signal, traceId, budgetMs) => { calls.turn += 1; return route().turnMask(request, signal, traceId, budgetMs); },
        turnFingerprint: (request, signal, traceId, budgetMs) => { calls.turnFingerprint += 1; return route().turnFingerprint(request, signal, traceId, budgetMs); },
        compute: (request, signal, traceId, budgetMs) => { calls.compute += 1; return route().compute(request, signal, traceId, budgetMs); },
        toolMask: (request, signal, traceId, budgetMs) => { calls.tool += 1; return route().toolMask(request, signal, traceId, budgetMs); },
        planCompute: (request, signal, traceId, budgetMs) => { calls.plan += 1; return route().planCompute(request, signal, traceId, budgetMs); },
        replyRender: (request, signal, traceId, budgetMs) => { calls.render += 1; return route().replyRender(request, signal, traceId, budgetMs); },
        releaseAdmit: (request, signal, traceId, budgetMs) => { calls.admit += 1; return route().releaseAdmit(request, signal, traceId, budgetMs); },
        release: (request, signal, traceId, budgetMs) => { calls.release += 1; return route().release(request, signal, traceId, budgetMs); },
        erasureKeepPart: (request, signal, traceId, budgetMs) => route().erasureKeepPart(request, signal, traceId, budgetMs),
        erasureKeep: (request, signal, traceId, budgetMs) => route().erasureKeep(request, signal, traceId, budgetMs),
        erasureHandles: (request, signal, traceId, budgetMs) => route().erasureHandles(request, signal, traceId, budgetMs),
        erasureRewrite: (request, signal, traceId, budgetMs) => route().erasureRewrite(request, signal, traceId, budgetMs),
        erasureOthers: (request, signal, traceId, budgetMs) => route().erasureOthers(request, signal, traceId, budgetMs),
        erasureReseal: (request, signal, traceId, budgetMs) => route().erasureReseal(request, signal, traceId, budgetMs),
        erasureForget: (request, signal, traceId, budgetMs) => route().erasureForget(request, signal, traceId, budgetMs),
        identityStep: (request, signal, traceId, budgetMs) => route().identityStep(request, signal, traceId, budgetMs),
        identityStage: (request, signal, traceId, budgetMs) => route().identityStage(request, signal, traceId, budgetMs),
        identityClasses: (request, signal, traceId, budgetMs) => route().identityClasses(request, signal, traceId, budgetMs),
        identityArchives: (request, signal, traceId, budgetMs) => route().identityArchives(request, signal, traceId, budgetMs),
        identityUnlinked: (request, signal, traceId, budgetMs) => route().identityUnlinked(request, signal, traceId, budgetMs),
        identityRuntime: (request, signal, traceId, budgetMs) => route().identityRuntime(request, signal, traceId, budgetMs),
        identityList: (request, signal, traceId, budgetMs) => { calls.list += 1; hooks.beforeList?.(); return route().identityList(request, signal, traceId, budgetMs); },
        places: () => route().places(),
    };
    const hosts = options.edge === true ? await metadataWorld() : null;
    const closers: Array<() => Promise<unknown>> = hosts === null ? [] : [() => hosts.close()];
    t.after(async () => { for (const close of closers.reverse()) await close(); });
    const double = providerDouble((attempt) => model.script?.(attempt));
    const model: ClientsWorld['model'] = { attempts: double.attempts, script: null };
    const chat = { chat: async (request: Parameters<typeof double.chat>[0], options: Parameters<typeof double.chat>[1]) => {
        await hooks.duringModel?.();
        return double.chat(request, options);
    } };
    const h = await startHarness({
        relay: options.holdingText === undefined ? {} : { holding: 'cancel', holdingText: options.holdingText }, masker: channel, maskerCertificates: { certificates: material.document.certificates },
        ...(hosts === null ? {} : { authorizationServer: { fetchMetadata: createMetadataFetch({ resolver: hosts.resolver, connector: hosts.connector }) } }),
        ...(options.embeddings === undefined ? {} : { embeddings: options.embeddings }), ...(options.accountsPublicUrl === undefined ? {} : { accountsPublicUrl: options.accountsPublicUrl }),
        ...(options.mintProjectId === undefined ? {} : { mintProjectId: options.mintProjectId }), ...(options.mintSpaceId === undefined ? {} : { mintSpaceId: options.mintSpaceId }),
    });
    closers.push(() => h.close());
    const authority = testAuthority();
    const maskerLines: string[] = [];
    const edgeAuthority = hosts === null ? null : testIdentity({ commonName: 'TEST edge authority' });
    const edgeLeaf = edgeAuthority === null ? null : testIdentity({ commonName: EDGE_HOST, issuer: edgeAuthority, dnsName: EDGE_HOST });
    const masker = await startMaskerServer({
        store: storeOf(material.text), anchor: anchor.spec, clock: h.clock.now, scheduler: manualScheduler(), port: 0,
        ner: options.ner ?? nerDouble(options.double ?? {}), judge: options.judge ?? judgeDouble(), chat: options.chat ?? chatOn(chat, TEST_LINEUP, CACHE_ON_NO_FAST),
        ...(options.random === undefined ? {} : { random: options.random }), ...(options.harnessDurations === true ? { since: h.clock.now } : {}),
        ...(options.release === undefined ? {} : { release: options.release }),
        tls: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, sink: { write: (text: string) => { maskerLines.push(text); } },
        ...(edgeLeaf === null ? {} : {
            edge: {
                tls: { key: keyPem(edgeLeaf), cert: edgeLeaf.certificate }, port: 0, publicOrigin: EDGE_ORIGIN, issuer: ISSUER,
                servedDocument: edgeServedDocument(), mcpView: mcpViewDocument(),
                core: createEdgeCore({ origin: h.service.url, tls: { ...h.authority.issue(SERVICE_IDENTITY.masker), ca: h.authority.ca }, timer: SYSTEM_TIMER }),
            },
        }),
    });
    closers.push(() => masker.close());
    // A masker releases nothing of an envelope issued before its start and the skew, nor of an edge's request taken before them
    // (services/masker/src/calls/release.ts): where it releases, the world's requests come past them, as a masker in service takes them.
    if (options.release !== undefined) h.clock.advance(ENVELOPE_SKEW_SECONDS * 1000);
    const edge = hosts === null || edgeAuthority === null ? null : { port: masker.edge?.port ?? 0, ca: edgeAuthority.certificate, hosts };
    const tls = { ...authority.issue(SERVICE_IDENTITY.core), ca: authority.ca };
    const toMasker = options.relays === true ? await tlsRelay(masker.port, { as: { ...authority.issue(SERVICE_IDENTITY.masker), ca: authority.ca }, to: tls, name: SERVICE_IDENTITY.masker }) : null;
    if (toMasker !== null) closers.push(() => toMasker.close());
    real = createMaskerChannel({ origin: toMasker?.origin ?? `https://127.0.0.1:${masker.port}`, tls });
    // A masker no one answers for: a port of 127.0.0.1 the suite held and let go, nothing listening on it.
    nowhere = createMaskerChannel({ origin: `https://127.0.0.1:${await closedPort()}`, tls });
    const door = toMasker === null ? null : await httpRelay(h.server.url);
    if (door !== null) closers.push(() => door.close());
    const connect = door?.origin ?? h.server.url;
    const password = `TEST${randomBytes(12).toString('hex')}`;
    const provider = await providerFront(h.idp, { subject: PERSON, password });
    closers.push(() => provider.close());

    const { close, ...cli } = cliHome(t, { person: PERSON, password, now: () => h.clock.now(), ...(options.keychain === undefined ? {} : { keychain: options.keychain }) });
    closers.push(close);
    const { home, keychain } = cli;
    const anchorFile = join(home, 'anchor.json');
    writeFileSync(anchorFile, JSON.stringify(options.profileAnchor ?? anchor.spec), { mode: 0o600 });
    const world: ClientsWorld = {
        ...cli, h, masker, anchor, material, channel, calls, model, provider, password, anchorFile, connect, edge, maskerLines, relays: toMasker === null ? null : { masker: toMasker, door, core: null }, hooks,
        get down() { return state.down; },
        set down(value) { state.down = value; },
        holdMasking: (from, until) => { holds.push({ from, until }); },
        profileArgs: (name = 'default') => [
            'profile', 'add', name, '--endpoint', ORIGIN, '--environment', 'dev', '--issuer', provider.url, '--client-id', CLI_CLIENT_ID, '--anchor', anchorFile,
            '--connect', connect, ...(keychain === null ? [] : ['--keychain', keychain]),
        ],
        sdk: (credential = null, over = {}) => new GenesysBrain({
            endpoint: ORIGIN, connect, now: h.clock.now, environment: 'dev', anchor: anchor.spec, credential, ...over,
        }),
        worker: (test, overrides = {}) => startWorldWorker(test, { h, channel, closers }, overrides),
    };
    return world;
}
