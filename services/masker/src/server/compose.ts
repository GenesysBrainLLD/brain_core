// The masker's process, composed from its environment: what main.ts runs and a suite can read, with the two things only a process owns,
// its signals and its exit code. Its configuration: the secret store's file (MASKER_SECRETS_FILE_ENV), the anchor the release compiles,
// the TLS material, the NER's socket and the runtime it reports itself as, the judge's socket and its fingerprint, the chat model's
// settings and its key's file (model/chat.ts), and the edge's names, all of them or none; its files judged, and its chains checked, as
// the core's start judges its own (packages/masker-wire, settingFiles.ts). A start refused is one closed line and a non-zero exit, never a
// stack; no line, no answer and no exit says a key, a path's bytes or an error's text. The NER and the judge are reached on a Unix socket
// alone: an adapter writes clear text before anything identifies the peer, so the path's directory is the guard, which the start checks
// (checkedRuntimeSocket) before it hands each adapter the resolved path; the deploy keeps the runtimes' and the masker's users and those
// folders. Each adapter's loopback mode is its own lesson's alone (services/masker/src/ner/adapter.test.ts and judge/adapter.test.ts).
import { lstat, readFile, realpath } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { compileAnchor, type AnchorSpec } from '../../../../packages/anchor/src/index.ts';
import { code } from '../../../../packages/kernel-contract/src/index.ts';
import { createLineWriter, type LineSink } from '../../../../packages/line-writer/src/index.ts';
import { SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { SettingRefused, heldToItsHandshake, secretFileLine, settingFileText, tlsIdentity } from '../../../../packages/masker-wire/src/settingFiles.ts';
import { fileSecretStoreFromEnvironment, SecretsRefused } from '../custody/secretStore.ts';
import { MaskerKeyUncertified } from '../custody/start.ts';
import { MASKER_SECRET_PREFIX, MASKER_SECRETS_FILE_ENV } from '../custody/types.ts';
import { MASKER_EVENTS, type StartRefusal } from '../log/events.ts';
import { createJudge } from '../judge/adapter.ts';
import { createNer } from '../ner/adapter.ts';
import { CHAT_SETTING_NAMES, CHAT_SETTING_REASONS, ChatSettingsRefused, chatModel, readChatSettings } from '../model/chat.ts';
import { RELEASE_SETTING_NAMES, ReleaseSettingsRefused, readRelease } from '../model/release.ts';
import { ProcessZoneRefused, startMaskerServer, type MaskerTls, type StartedMasker } from './server.ts';
import { RUNTIME_ENV } from './runtimeIdentity.ts';
import { SYSTEM_SCHEDULER, SYSTEM_TIMER } from './scheduler.ts';
import { createEdgeCore } from '../edge/core.ts';
import type { EdgeOptions } from '../edge/server.ts';

/** The names of the masker's process's configuration; a secret's name starts with MASKER_SECRET_PREFIX, which no file of the core may name (tools/custody/). */
export const MASKER_ENV = Object.freeze({
    anchorFile: 'GENESYSBRAIN_MASKER_ANCHOR_FILE',
    tlsCertFile: 'GENESYSBRAIN_MASKER_TLS_CERT_FILE',
    tlsKeyFile: `${MASKER_SECRET_PREFIX}_TLS_KEY_FILE`,
    tlsCaFile: 'GENESYSBRAIN_MASKER_TLS_CA_FILE',
    nerSocket: RUNTIME_ENV.nerSocket,
    nerRuntime: RUNTIME_ENV.nerRuntime,
    judgeSocket: RUNTIME_ENV.judgeSocket,
    judgeRuntime: RUNTIME_ENV.judgeRuntime,
    /** The chat model's key, a secret's file of one line: the provider's key the completion's calls carry, the masker's own setting. */
    modelKeyFile: `${MASKER_SECRET_PREFIX}_MODEL_KEY_FILE`,
    /** The release's key, a secret's file of one line, where a release's destination is configured (model/release.ts): the chat model's, or another. */
    releaseKeyFile: `${MASKER_SECRET_PREFIX}_RELEASE_KEY_FILE`,
    port: 'GENESYSBRAIN_MASKER_PORT',
    host: 'GENESYSBRAIN_MASKER_HOST',
    // The edge (services/masker/src/edge/), all of its names or none: its port and host, its certificate and its key, its
    // public origin, the authorization server's issuer its Protected Resource Metadata names, and the core's internal origin it asks.
    edgePort: 'GENESYSBRAIN_MASKER_EDGE_PORT',
    edgeHost: 'GENESYSBRAIN_MASKER_EDGE_HOST',
    edgeTlsCertFile: 'GENESYSBRAIN_MASKER_EDGE_TLS_CERT_FILE',
    edgeTlsKeyFile: `${MASKER_SECRET_PREFIX}_EDGE_TLS_KEY_FILE`,
    edgeOrigin: 'GENESYSBRAIN_MASKER_EDGE_ORIGIN',
    edgeIssuer: 'GENESYSBRAIN_MASKER_EDGE_ISSUER',
    coreOrigin: 'GENESYSBRAIN_MASKER_CORE_ORIGIN',
} as const);

/** The edge's own names, each required where one is given: the host defaults as the channel's does. */
const EDGE_NAMES = [MASKER_ENV.edgePort, MASKER_ENV.edgeTlsCertFile, MASKER_ENV.edgeTlsKeyFile, MASKER_ENV.edgeOrigin, MASKER_ENV.edgeIssuer, MASKER_ENV.coreOrigin] as const;

/** Where the edge's served document and the MCP view are, emitted beside the code the release ships (packages/surface/emitted/). */
const EDGE_SERVED_DOCUMENT = new URL('../../../../packages/surface/emitted/openapi-edge-served.json', import.meta.url);
const MCP_VIEW = new URL('../../../../packages/surface/emitted/mcp.json', import.meta.url);

/** The bound of one request to the NER's runtime: a call's own end is its budget, past which no request starts (services/masker/src/ner/adapter.ts). */
const NER_REQUEST_TIMEOUT_MS = 20_000;
/** The bound of one request to the judge's runtime: a proposal generates for seconds, and the runtime queues the requests that wait for it. */
const JUDGE_REQUEST_TIMEOUT_MS = 60_000;
/** A judge's fingerprint: the sha256 of its configuration, its runtime and its machine (services/masker/judge-runtime/server.py). */
const FINGERPRINT = /^[0-9a-f]{64}$/;
/** The longest path a Unix socket binds on every platform this runs on (macOS's sun_path, 104 bytes with its NUL). */
const SOCKET_PATH_MAX_BYTES = 103;
const PORT = /^[0-9]{1,5}$/;

/** A start this module refuses, by the code a line holds. */
export class StartRefused extends Error {
    readonly refusal: StartRefusal;
    constructor(refusal: StartRefusal) {
        super(refusal);
        this.name = 'StartRefused';
        this.refusal = refusal;
    }
}

/** The edge's configuration: its listener, its certificate's files, its names and the core's origin. */
export type EdgeConfig = {
    readonly port: number;
    readonly host: string;
    readonly tlsCertFile: string;
    readonly tlsKeyFile: string;
    readonly publicOrigin: string;
    readonly issuer: string;
    readonly coreOrigin: string;
};

export type MaskerConfig = {
    readonly anchorFile: string;
    readonly tlsCertFile: string;
    readonly tlsKeyFile: string;
    readonly tlsCaFile: string;
    readonly nerSocket: string;
    readonly nerRuntime: string;
    readonly judgeSocket: string;
    /** The fingerprint the judge's runtime answers under: every answer is held to it. */
    readonly judgeRuntime: string;
    /** The chat model's key's file. */
    readonly modelKeyFile: string;
    readonly port: number;
    readonly host: string;
    /** The edge's, when its names are given: none, and the masker serves the internal channel alone. */
    readonly edge: EdgeConfig | null;
};

/** An origin of https alone, canonical: its scheme, its host and its port, nothing after them. */
function httpsOrigin(value: string): string {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new StartRefused('configuration');
    }
    if (url.protocol !== 'https:' || url.origin !== value) throw new StartRefused('configuration');
    return value;
}

/**
 * The process's configuration from its environment: every member named, or a refusal; each name read once, where its value is taken, the
 * edge's host whether an edge is given or not, as the channel's. The secret store's own name is read by the store.
 */
export function readMaskerConfig(environment: Readonly<Record<string, string | undefined>>): MaskerConfig {
    const read = new Map<string, string | undefined>();
    const valueOf = (name: string): string | undefined => (read.has(name) ? read.get(name) : read.set(name, environment[name]).get(name));
    const required = (name: string): string => {
        const value = valueOf(name);
        if (typeof value !== 'string' || value === '') throw new StartRefused('configuration');
        return value;
    };
    const port = required(MASKER_ENV.port);
    const judgeRuntime = required(MASKER_ENV.judgeRuntime);
    if (!FINGERPRINT.test(judgeRuntime)) throw new StartRefused('configuration');
    if (!PORT.test(port) || Number(port) > 65_535) throw new StartRefused('configuration');
    const given = EDGE_NAMES.filter((name) => valueOf(name) !== undefined);
    const edgeHost = valueOf(MASKER_ENV.edgeHost) ?? '127.0.0.1';
    if (given.length > 0 && given.length < EDGE_NAMES.length) throw new StartRefused('configuration');
    let edge: EdgeConfig | null = null;
    if (given.length > 0) {
        const edgePort = required(MASKER_ENV.edgePort);
        if (!PORT.test(edgePort) || Number(edgePort) > 65_535) throw new StartRefused('configuration');
        edge = {
            port: Number(edgePort), host: edgeHost, tlsCertFile: required(MASKER_ENV.edgeTlsCertFile),
            tlsKeyFile: required(MASKER_ENV.edgeTlsKeyFile), publicOrigin: httpsOrigin(required(MASKER_ENV.edgeOrigin)), issuer: httpsOrigin(required(MASKER_ENV.edgeIssuer)),
            coreOrigin: httpsOrigin(required(MASKER_ENV.coreOrigin)),
        };
    }
    return {
        anchorFile: required(MASKER_ENV.anchorFile),
        tlsCertFile: required(MASKER_ENV.tlsCertFile),
        tlsKeyFile: required(MASKER_ENV.tlsKeyFile),
        tlsCaFile: required(MASKER_ENV.tlsCaFile),
        nerSocket: required(MASKER_ENV.nerSocket),
        nerRuntime: required(MASKER_ENV.nerRuntime),
        judgeSocket: required(MASKER_ENV.judgeSocket),
        judgeRuntime,
        modelKeyFile: required(MASKER_ENV.modelKeyFile),
        port: Number(port),
        host: valueOf(MASKER_ENV.host) ?? '127.0.0.1',
        edge,
    };
}

const WRITTEN_BY_OTHERS = 0o022;
const STICKY = 0o1000;

/** Why a runtime's socket is refused, by the runtime it is the NER's or the judge's. */
export type RuntimeSocketRefusal = Extract<StartRefusal, 'ner_socket_refused' | 'judge_socket_refused'>;

/**
 * The socket's path with its folder resolved, StartRefused with `refusal` otherwise: the path absolute and short enough to bind; its folder this user's,
 * which no group or other user writes; each parent up to the root this user's or the system's and written by nobody else, a sticky one aside, since from
 * a parent another user writes the folder can be moved and another put in its place; a socket there this user's; lstat on the resolved path, a link where it leads.
 */
export async function checkedRuntimeSocket(path: string, uid: number, refusal: RuntimeSocketRefusal): Promise<string> {
    if (!path.startsWith('/') || path.endsWith('/') || path.includes('\0') || Buffer.byteLength(path, 'utf8') > SOCKET_PATH_MAX_BYTES) throw new StartRefused(refusal);
    const cut = path.lastIndexOf('/');
    let folder: string;
    try {
        folder = await realpath(path.slice(0, cut) || '/');
    } catch {
        throw new StartRefused(refusal);
    }
    const resolved = `${folder === '/' ? '' : folder}${path.slice(cut)}`;
    if (Buffer.byteLength(resolved, 'utf8') > SOCKET_PATH_MAX_BYTES) throw new StartRefused(refusal);
    const held = async (at: string): Promise<Stats> => {
        try {
            return await lstat(at);
        } catch {
            throw new StartRefused(refusal);
        }
    };
    const own = await held(folder);
    if (!own.isDirectory() || own.uid !== uid || (own.mode & WRITTEN_BY_OTHERS) !== 0) throw new StartRefused(refusal);
    for (let at = folder; at !== '/';) {
        at = at.slice(0, at.lastIndexOf('/')) || '/';
        const parent = await held(at);
        if ((parent.uid !== uid && parent.uid !== 0) || ((parent.mode & WRITTEN_BY_OTHERS) !== 0 && (parent.mode & STICKY) === 0)) throw new StartRefused(refusal);
    }
    let socket: Stats | null = null;
    try {
        socket = await lstat(resolved);
    } catch {
        // Not there yet: the runtime makes it.
    }
    if (socket !== null && (!socket.isSocket() || socket.uid !== uid)) throw new StartRefused(refusal);
    return resolved;
}

/** The channel's TLS identity, judged as the core's is (packages/masker-wire, tlsIdentity): its certificate the masker's own. */
function readTls(config: MaskerConfig): MaskerTls {
    return tlsIdentity({
        cert: { setting: MASKER_ENV.tlsCertFile, path: config.tlsCertFile }, key: { setting: MASKER_ENV.tlsKeyFile, path: config.tlsKeyFile },
        ca: { setting: MASKER_ENV.tlsCaFile, path: config.tlsCaFile },
    }, SERVICE_IDENTITY.masker);
}

/** The edge's composition: its identity, its clients' roots their own, its leaf its origin's host's; its served document; and its client of the core on the channel's identity. */
async function composeEdge(config: EdgeConfig, channel: MaskerTls): Promise<EdgeOptions> {
    const tls = tlsIdentity({ cert: { setting: MASKER_ENV.edgeTlsCertFile, path: config.tlsCertFile }, key: { setting: MASKER_ENV.edgeTlsKeyFile, path: config.tlsKeyFile } },
        new URL(config.publicOrigin).hostname);
    await heldToItsHandshake(tls, MASKER_ENV.edgeTlsCertFile);
    let servedDocument: Uint8Array;
    let mcpView: Uint8Array;
    try {
        [servedDocument, mcpView] = await Promise.all([readFile(EDGE_SERVED_DOCUMENT), readFile(MCP_VIEW)]);
    } catch {
        throw new StartRefused('edge_documents_unreadable');
    }
    return {
        tls, port: config.port, host: config.host, publicOrigin: config.publicOrigin, issuer: config.issuer, servedDocument, mcpView,
        core: createEdgeCore({ origin: config.coreOrigin, tls: channel, timer: SYSTEM_TIMER }),
    };
}

/**
 * The anchor the release compiles, from its file, judged as every file a setting names: public, and held here to what compiling it reads;
 * refused by its file and why, a file absent or of no file unreadable, one of no anchor malformed.
 */
async function readAnchor(path: string): Promise<AnchorSpec> {
    const text = settingFileText(MASKER_ENV.anchorFile, path, 'public');
    if (text === null) throw new SettingRefused(MASKER_ENV.anchorFile, 'unreadable');
    try {
        const anchor = JSON.parse(text) as AnchorSpec;
        compileAnchor(anchor);
        return anchor;
    } catch {
        throw new SettingRefused(MASKER_ENV.anchorFile, 'malformed');
    }
}

/** The code a refused start's line names a file by, by the setting that names it. */
const FILE_REFUSALS: Readonly<Record<string, StartRefusal>> = Object.freeze({
    [MASKER_SECRETS_FILE_ENV]: 'secrets_file_refused', [MASKER_ENV.tlsCertFile]: 'tls_cert_refused', [MASKER_ENV.tlsKeyFile]: 'tls_key_refused',
    [MASKER_ENV.tlsCaFile]: 'tls_ca_refused', [MASKER_ENV.edgeTlsCertFile]: 'edge_tls_cert_refused', [MASKER_ENV.edgeTlsKeyFile]: 'edge_tls_key_refused',
    [MASKER_ENV.anchorFile]: 'anchor_refused', [MASKER_ENV.modelKeyFile]: 'model_key_refused', [MASKER_ENV.releaseKeyFile]: 'release_key_refused',
});

/**
 * The masker's events, its start's refusal naming a model's setting and the client's reason: the chat model's lists, which no module of
 * the masker reaches but this composition (masker-composes-its-chat-model). A refused start's line is written of them.
 */
const START_EVENTS = Object.freeze({
    ...MASKER_EVENTS,
    masker_start_refused: Object.freeze({
        ...MASKER_EVENTS.masker_start_refused, setting: code([...CHAT_SETTING_NAMES, ...RELEASE_SETTING_NAMES, MASKER_ENV.releaseKeyFile]),
        reason: code([...MASKER_EVENTS.masker_start_refused.reason.codes, ...CHAT_SETTING_REASONS]),
    }),
});

/** What a refused start's line holds: closed codes and a kid, never an error's text; a file refused, by its code and the judgment's reason. */
export function refusalFields(error: unknown): { readonly refusal: StartRefusal; readonly use?: string; readonly kid?: string; readonly setting?: string; readonly reason?: string } {
    if (error instanceof StartRefused) return { refusal: error.refusal };
    if (error instanceof ChatSettingsRefused) return error.key ? { refusal: 'model_key_refused', reason: error.reason } : { refusal: 'model_settings', setting: error.setting, reason: error.reason };
    if (error instanceof ReleaseSettingsRefused) return { refusal: 'release_settings', setting: error.setting, reason: error.reason };
    if (error instanceof SettingRefused) return { refusal: FILE_REFUSALS[error.setting] ?? 'internal', reason: error.reason };
    if (error instanceof MaskerKeyUncertified) return { refusal: 'masker_key_uncertified', use: error.use, ...(error.kid === null ? {} : { kid: error.kid }), reason: error.reason };
    if (error instanceof SecretsRefused) return { refusal: error.code };
    if (error instanceof ProcessZoneRefused) return { refusal: 'process_zone' };
    if ((error as NodeJS.ErrnoException | null)?.code === 'EADDRINUSE' || (error as NodeJS.ErrnoException | null)?.code === 'EACCES') return { refusal: 'listen_failed' };
    return { refusal: 'internal' };
}

export type MaskerProcess = {
    readonly environment: Readonly<Record<string, string | undefined>>;
    readonly uid: number;
    /** process.stdout unless given. */
    readonly sink?: LineSink;
    /** Told once the server is up, with what stops it: main.ts hands it SIGTERM and SIGINT. */
    readonly started: (server: StartedMasker) => void;
};

/** Runs the masker until it stops, and says the exit code: 0 told to stop, 1 refused or past a certificate's failure. */
export async function runMasker(process_: MaskerProcess): Promise<number> {
    const sinkOption = process_.sink === undefined ? {} : { sink: process_.sink };
    try {
        const config = readMaskerConfig(process_.environment);
        const socketPath = await checkedRuntimeSocket(config.nerSocket, process_.uid, 'ner_socket_refused');
        const judgeSocket = await checkedRuntimeSocket(config.judgeSocket, process_.uid, 'judge_socket_refused');
        const tls = readTls(config);
        await heldToItsHandshake(tls, MASKER_ENV.tlsCertFile);
        const edge = config.edge === null ? null : await composeEdge(config.edge, tls);
        const anchor = await readAnchor(config.anchorFile);
        const chat = chatModel(readChatSettings(process_.environment, secretFileLine(MASKER_ENV.modelKeyFile, config.modelKeyFile)));
        // The release's destination, where its settings configure one: none, a search's mark is refused by name (calls/mark.ts).
        const releaseKeyFile = process_.environment[MASKER_ENV.releaseKeyFile];
        const release = readRelease(process_.environment, releaseKeyFile === undefined || releaseKeyFile === '' ? null : secretFileLine(MASKER_ENV.releaseKeyFile, releaseKeyFile),
            MASKER_ENV.releaseKeyFile);
        const server = await startMaskerServer({
            store: fileSecretStoreFromEnvironment(process_.environment),
            anchor,
            clock: Date.now,
            scheduler: SYSTEM_SCHEDULER,
            ner: createNer({ endpoint: { socketPath }, runtime: config.nerRuntime, timeoutMs: NER_REQUEST_TIMEOUT_MS }),
            judge: createJudge({ endpoint: { socketPath: judgeSocket }, fingerprint: config.judgeRuntime, timeoutMs: JUDGE_REQUEST_TIMEOUT_MS }),
            chat,
            ...(release === null ? {} : { release }),
            tls,
            port: config.port,
            host: config.host,
            ...(edge === null ? {} : { edge }),
            ...sinkOption,
        });
        process_.started(server);
        return (await server.stopped) === 'terminated' ? 0 : 1;
    } catch (error) {
        createLineWriter({ events: START_EVENTS, ...sinkOption }).process('CRITICAL', 'masker_start_refused', refusalFields(error) as never);
        return 1;
    }
}
