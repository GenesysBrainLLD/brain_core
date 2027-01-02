// The edge whole: the core's harness, its composition's internal listener on mTLS (services/core/src/http/application.ts); the masker's
// real server with its edge listener, on the NER's double unless a suite brings its own port; the masker's client of the core under a
// certificate of the harness's authority; an HTTPS client of the edge that trusts a TEST authority and resolves edge.suite.example to
// 127.0.0.1, and a curl beside it, its bearer in a header file. One clock, the harness's. The edge's served document and the MCP's view are
// the committed emissions; the credentials are written by hand (services/core/src/repositories/testing/edgeCredentials.ts); the core's
// channel to the masker, an answer's completions', a session's sealed tool's and the worker's, the masker's certificates the core's; the
// masker's chat model's double, a lesson's script. Counted: every call the masker makes to the core, its path and its bytes as they leave (edge/core.ts,
// observe), and the core's answer to it as it comes (answered); the core's calls of the masker; every statement on the core's log. Every
// refusal of the edge's is held to its declaration. TEST MATERIAL ONLY: every key, certificate and bearer is made here.

import type { ReleasePort } from '../../../services/masker/src/model/port.ts';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect as connectTls } from 'node:tls';
import { mintTestAnchor } from '../../../packages/anchor/src/testing/testAnchor.ts';
import { envelopeProof, generateReplyKey, openReply, requestProof, sealEnvelope, type KeyHeld } from '../../../packages/client/src/index.ts';
import { SERVICE_IDENTITY, inClientForm, toolOperationId, type OpenedToolName } from '../../../packages/masker-wire/src/index.ts';
import { ENVELOPE_SKEW_SECONDS } from '../../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../packages/seal/src/testing/ids.ts';
import { keyPem, testIdentity } from '../../../packages/masker-wire/src/testing/certificates.ts';
import { describe, PROBLEMS, problemOf, SURFACE, type ProblemCode } from '../../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../../../services/core/src/bearer/bearerSecret.ts';
import { HARNESS_START_MS, ORIGIN, rows, startHarness, type Harness } from '../../../services/core/src/http/testing/harness.ts';
import { createMaskerChannel, MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../../../services/core/src/masker/channel.ts';
import { insertEpochWrap, insertRootWrap } from '../../../services/core/src/repositories/enclaveWraps.ts';
import { insertEdgeChild, insertEdgeMcpToken, insertRefreshFamily } from '../../../services/core/src/repositories/testing/edgeCredentials.ts';
import { manualScheduler, storeOf, testMaterial, DAY_S, type Material } from '../../../services/masker/src/custody/testing/material.ts';
import { rotateEpochByHand } from '../../../services/masker/src/custody/testing/rotation.ts';
import type { MintedWrap } from '../../../services/masker/src/custody/types.ts';
import { createEdgeCore, type CoreAnswer, type EdgeCore, type EdgeEnqueue, type ObservedCall } from '../../../services/masker/src/edge/core.ts';
import type { EdgeLimitValues } from '../../../services/masker/src/edge/limits.ts';
import { judgeDouble } from '../../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble, type NerDoubleCall, type NerDoubleOptions } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import type { NerPort } from '../../../services/masker/src/ner/port.ts';
import type { DeadlineTimer } from '../../../services/masker/src/server/scheduler.ts';
import { startMaskerServer, type StartedMasker } from '../../../services/masker/src/server/server.ts';
import { chatOn } from '../../../services/masker/src/model/chat.ts';
import type {
    CompletionRequest, ComputeRequest, EdgeAdmitAnswer, EdgeAdmitRequest, EdgeCredentialAnswer, EdgeEnqueued, EdgeSearchAdmitAnswer, EdgeSearchAdmitRequest, EdgeSearchAnswer, EdgeSearchRequest,
} from '../../../packages/masker-wire/src/index.ts';
import type { EmbeddingTransport } from '../../../services/core/src/embedding/transport.ts';
import type { Random } from '../../../services/masker/src/codec/gbc1.ts';
import type { JudgePort } from '../../../services/masker/src/judge/port.ts';
import { tlsRelay } from '../../sealed/testing/relays.ts';
import type { WorldRelays } from '../../sealed/testing/twoWorlds.ts';
import { startWorldWorker, type WorldWorker, type WorldWorkerOptions } from '../../sealed/testing/worker.ts';
import { holdsNeedle } from '../../sealed/testing/needles.ts';
import { certifiedKey } from '../../sealed/testing/world.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt, type Outcome } from '../../../packages/model-client/src/testing/transport.ts';

export const PROJECT = projectIdOf('prj');
export const SPACE = spaceIdOf('default');
/** A second project, of another owner's making, its Space named as the first's. */
export const OTHER = projectIdOf('other');
export const SUBJECT = 'member';
/** The edge's name in the suites: a TEST authority's leaf for it, which the edge's client trusts and resolves to 127.0.0.1. */
export const EDGE_HOST = 'edge.suite.example';
export const EDGE_ORIGIN = `https://${EDGE_HOST}`;
/** The authorization server the Protected Resource Metadata names: the core's configured origin in the suites. */
export const ISSUER = 'https://api.suite.example';

/** A new memory id of a client's form. */
export const newMemoryId = (): string => inClientForm(randomBytes(16).toString('hex'));

/** An edge credential's bearer as a suite makes one: gbe_ and 43 base64url characters, the first four TEST. */
export const edgeBearer = (): string => `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;

/** The emissions the masker's edge reads, committed: its served document and the MCP's view, as its composition reads them. */
const EMITTED = join(import.meta.dirname, '..', '..', '..', 'packages', 'surface', 'emitted');
export const edgeServedDocument = (): Uint8Array => readFileSync(join(EMITTED, 'openapi-edge-served.json'));
export const mcpViewDocument = (): Uint8Array => readFileSync(join(EMITTED, 'mcp.json'));

/** The codes each edge operation of the declaration declares, the edge's common ones among them. */
function declaredCodes(): ReadonlyMap<string, ReadonlySet<string>> {
    const declaration = describe(SURFACE) as unknown as { readonly operations: Array<Record<string, unknown>>; readonly components: { readonly responses: Record<string, Record<string, unknown>> } };
    const common = (declaration.components.responses.EdgeProblem?.['x-gb-errors'] ?? []) as string[];
    return new Map(declaration.operations.filter((o) => o['x-gb-plane'] === 'edge').map((o) => [String(o.operationId), new Set([...(o['x-gb-errors'] as string[]), ...common])]));
}

/**
 * Where `needle` is, in any of its forms -- as written and lowercased, each read whole, hex, base64, base64url (holdsNeedle) --: each
 * table of the core's that holds it, the core's lines and its answers, and each of `others` by its name.
 */
export async function holdingIn(h: Pick<Harness, 'lines' | 'answered'> & { readonly scratch: Pick<Harness['scratch'], 'sql'> }, needle: string, others: Readonly<Record<string, string>> = {}): Promise<string[]> {
    const found: string[] = [];
    const holds = (text: string) => holdsNeedle(text, needle);
    const tables = await h.scratch.sql<Array<{ tablename: string }>>`SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'core' ORDER BY tablename`;
    for (const { tablename } of tables) {
        const rowsOf = await h.scratch.sql.unsafe(`SELECT pg_catalog.to_jsonb(t)::text AS row FROM core.${tablename} t`);
        for (const row of rowsOf) if (holds(String(row.row).toLowerCase()) || holds(String(row.row))) found.push(`core.${tablename}`);
    }
    if (holds(JSON.stringify(h.lines))) found.push('the core\'s lines');
    if (holds(JSON.stringify(h.answered))) found.push('the core\'s answers');
    for (const [where, text] of Object.entries(others)) if (holds(text)) found.push(where);
    return [...new Set(found)];
}

/** A timer a suite fires: what the masker arms for a call's, a request's and the core client's deadlines; each arming's milliseconds, in order. */
export type WorldTimer = DeadlineTimer & { readonly armed: () => number; readonly arms: number[]; fireAll(): number };

function worldTimer(): WorldTimer {
    const armed = new Map<object, () => void>();
    const arms: number[] = [];
    const timer = ((ms: number, fire: () => void) => {
        const key = {};
        armed.set(key, fire);
        arms.push(ms);
        return () => { armed.delete(key); };
    }) as WorldTimer;
    (timer as { armed: () => number }).armed = () => armed.size;
    (timer as { arms: number[] }).arms = arms;
    timer.fireAll = () => {
        const firing = [...armed.values()];
        armed.clear();
        for (const fire of firing) fire();
        return firing.length;
    };
    return timer;
}

/** What a suite does to the masker's calls on their way: an ingest's admission answered in the core's place, a credential's read's answer or an admission's changed, a rotation before the enqueue, its answer changed or lost, a ticket, a search or its answer changed. */
export type EdgeHooks = {
    inPlaceOfAdmit?: (request: EdgeAdmitRequest) => CoreAnswer<EdgeAdmitAnswer> | null;
    afterCredential?: (answer: CoreAnswer<EdgeCredentialAnswer>) => Promise<CoreAnswer<EdgeCredentialAnswer>> | CoreAnswer<EdgeCredentialAnswer>;
    afterAdmit?: (answer: CoreAnswer<EdgeAdmitAnswer>, request: EdgeAdmitRequest) => Promise<CoreAnswer<EdgeAdmitAnswer>> | CoreAnswer<EdgeAdmitAnswer>;
    beforeEnqueue?: (request: EdgeEnqueue) => Promise<EdgeEnqueue> | EdgeEnqueue;
    afterEnqueue?: (answer: CoreAnswer<EdgeEnqueued>) => Promise<CoreAnswer<EdgeEnqueued>> | CoreAnswer<EdgeEnqueued>;
    afterAdmitSearch?: (answer: CoreAnswer<EdgeSearchAdmitAnswer>, request: EdgeSearchAdmitRequest) => Promise<CoreAnswer<EdgeSearchAdmitAnswer>> | CoreAnswer<EdgeSearchAdmitAnswer>;
    beforeSearch?: (request: { readonly ticket: string; readonly body: EdgeSearchRequest }) => { readonly ticket: string; readonly body: EdgeSearchRequest };
    afterSearch?: (answer: CoreAnswer<EdgeSearchAnswer>) => Promise<CoreAnswer<EdgeSearchAnswer>> | CoreAnswer<EdgeSearchAnswer>;
};

export type EdgeReply = { readonly status: number; readonly headers: Readonly<Record<string, string | string[] | undefined>>; readonly text: string; readonly body: unknown };

/** The core's calls of the masker on its channel, an answer's: each completion, computation and release as asked, its budget, and what came of it. */
export type CoreMaskerCall = {
    readonly name: 'completion' | 'compute' | 'releaseAdmit' | 'release';
    readonly request: CompletionRequest | ComputeRequest;
    readonly budgetMs: number | undefined;
    outcome: 'answered' | string;
};

export type EdgeWorld = {
    readonly h: Harness;
    readonly masker: StartedMasker;
    /**
     * The chat model's double the masker's completions call, an answer's and its agent's: its calls, the lesson's script that answers them,
     * and what the lesson does while the model runs, awaited before each call is answered.
     */
    readonly model: { readonly attempts: Attempt[]; script: ((attempt: Attempt) => Outcome | undefined) | null; during: (() => Promise<void>) | null };
    /** The core's completions and computations, in order: the request, its budget and its outcome, a refusal by its code. */
    readonly coreCalls: CoreMaskerCall[];
    readonly material: Material;
    readonly ner: NerPort & { readonly calls: NerDoubleCall[] };
    readonly timer: WorldTimer;
    readonly hooks: EdgeHooks;
    /** Every call the masker made to the core, as it left: its path, its headers and its bytes. */
    readonly calls: ObservedCall[];
    /** Every answer of the core's to those calls, as it came: its path, its status and its bytes. */
    readonly answers: Array<{ readonly path: string; readonly status: number; readonly body: Buffer }>;
    /** The relays a world keeps the exchanges of, where a lesson asked for them: between the core and the masker, and between the edge and the core. */
    readonly relays: WorldRelays | null;
    readonly maskerLines: string[];
    readonly edgePort: number;
    /** The TEST authority that signs the edge's certificate: what a suite's own client of the edge trusts. */
    readonly edgeCa: string;
    /** A request to the edge, by its name over TLS: its answer whole, a refusal held to the declaration of `operationId` when given. */
    request(method: string, path: string, init?: { readonly bearer?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: unknown; readonly rawBody?: string | Buffer; readonly operationId?: string; readonly edgePort?: number }): Promise<EdgeReply>;
    /**
     * Another masker of the same core, beside the world's or in its place once it is closed: on the world's secrets unless given others, and on its models,
     * its clock, its hooks and its lines. Its edge's port, where `request` is told to go, and its end.
     */
    another(secrets?: string): Promise<{ readonly edgePort: number; close(): Promise<void> }>;
    /** A request as bytes, for what Node's client would not send: two Host fields, two Authorization fields. */
    raw(bytes: Buffer): Promise<{ readonly statusLine: string; readonly head: string; readonly text: string }>;
    /**
     * A request's head sent alone on a TLS socket of its own, `expect: 100-continue` among its fields, as a client that waits to be invited:
     * its body sent once the edge answers 100 Continue, never before. The interim answers' status lines, whether the body was sent, and the
     * final answer's status line, fields and text, read as they come.
     */
    continued(head: readonly string[], body: Buffer): Promise<{ readonly interim: readonly string[]; readonly sent: boolean; readonly statusLine: string; readonly fields: readonly string[]; readonly text: string }>;
    /** The same request by curl, its bearer in a header file of the suite's folder. */
    curl(method: string, path: string, init: { readonly bearer: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: unknown }): Promise<{ readonly status: number; readonly text: string; readonly argv: readonly string[] }>;
    /** A session's child for `subject` under a bound session the exchange minted: its bearer, its mother's and its mother's id. */
    child(subject?: string, over?: { readonly expiresAt?: Date }): Promise<{ readonly bearer: string; readonly mother: string; readonly motherId: string }>;
    /** An MCP host's credential for `subject`, its family open, its client the suites' unless given. */
    mcpToken(subject?: string, over?: { readonly clientId?: string }): Promise<{ readonly bearer: string; readonly family: string }>;
    /**
     * An MCP host's app as its administrator registers it: an mcp_client of `clientId` in the suite's project, its limit a minute or none, its
     * level of the clear on request and its host unverified unless given; its id.
     */
    hostApp(clientId: string, requestsPerMinute: number | null, over?: { readonly clear?: 'on_request' | 'forbidden'; readonly approval?: 'approved' | 'unverified' }): Promise<string>;
    /** The Space rotated by hand on the real tables, which no route of the product rotates: a new key's wrap, the old one retired, the epoch moved. */
    rotate(): Promise<number>;
    /** Every place the core keeps or says something with `needle` in it, and the calls the masker made to it. */
    holding(needle: string): Promise<string[]>;
    /** The Space's epoch key's wrap in service, as the masker minted it: what a suite opens the Space's key with, to read a family's dictionary. */
    epochWrap(): MintedWrap;
    /** The statements the core's log holds since `h.log.clear()`, the driver's own read of the types aside. */
    statements(): string[];
    /** The ingest's worker, on a channel of the core's to the masker: what commits the stages of a write the edge enqueued. */
    worker(t: TestContext, overrides?: WorldWorkerOptions): Promise<WorldWorker>;
    /** An opened tool called by a session at the core's sealed route, sealed to the masker and signed with its key: its reply opened, its data. */
    tool(asker: { readonly bearer: string; readonly key: KeyHeld }, name: OpenedToolName, payload: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>>;
    /** A conversation of the Space made by a session at the core's route, on its request proof, 201 asserted: its id. */
    conversation(asker: { readonly bearer: string; readonly key: KeyHeld }, choices?: { readonly private?: boolean }): Promise<string>;
    /** A turn of a conversation said by a session at the core's sealed door, sealed to the masker, answered 200 asserted: its reply opened. */
    chatted(asker: { readonly bearer: string; readonly key: KeyHeld }, conversationId: string, text: string, over?: { readonly message?: string; readonly idempotencyKey?: string }): Promise<Record<string, unknown>>;
};

/** Sends one request over TLS to the edge, by its name. */
export function sendTo(port: number, ca: string, method: string, path: string, headers: Readonly<Record<string, string>>, body: Buffer | undefined): Promise<EdgeReply> {
    return new Promise((resolve, reject) => {
        const request = https.request({
            host: EDGE_HOST, port, path, method, ca, agent: false, servername: EDGE_HOST,
            lookup: ((_host: string, options: { readonly all?: boolean }, callback: (...args: unknown[]) => void) => (options?.all === true ? callback(null, [{ address: '127.0.0.1', family: 4 }]) : callback(null, '127.0.0.1', 4))) as never,
            headers: { ...headers, ...(body === undefined ? {} : { 'content-length': String(body.length) }) },
        }, (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('error', reject);
            response.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                let parsed: unknown = text;
                try {
                    parsed = text === '' ? undefined : JSON.parse(text);
                } catch {
                    // kept as text
                }
                resolve({ status: response.statusCode ?? 0, headers: response.headers, text, body: parsed });
            });
        });
        request.on('error', reject);
        request.end(body);
    });
}

/**
 * The world, on the NER's double unless `ner` names another port; the step's judge the masker's double, the search's vectors the harness's
 * and the masker's draws the platform's unless given; the masker's durations -- its lines', a slice's model time -- on the harness's clock
 * where asked, the machine's unless.
 */
export async function edgeWorld(t: TestContext, options: {
    readonly double?: NerDoubleOptions; readonly ner?: NerPort; readonly turns?: { readonly atOnce: number; readonly waiting: number }; readonly limits?: EdgeLimitValues;
    readonly mcpOrigins?: readonly string[]; readonly connectionsPerAddress?: number; readonly judge?: JudgePort; readonly embeddings?: EmbeddingTransport; readonly random?: Random;
    readonly harnessDurations?: boolean;
    /** Relays that keep every exchange as written, between the core and the masker both ways: none unless asked. */
    readonly relays?: boolean;
    /** The release's destination the masker shows a search's marked names to (services/masker/src/model/port.ts): none configured unless given. */
    readonly release?: ReleasePort;
} = {}): Promise<EdgeWorld> {
    // The core's channel to the masker, its server's once started: an answer's completions and computations, each recorded.
    let channelOfCore: MaskerChannel | null = null;
    const coreCalls: CoreMaskerCall[] = [];
    const reached = (): MaskerChannel => { if (channelOfCore === null) throw new MaskerUnavailable(); return channelOfCore; };
    const recorded = async <T>(name: CoreMaskerCall['name'], request: CoreMaskerCall['request'], budgetMs: number | undefined, call: () => Promise<T>): Promise<T> => {
        const entry: CoreMaskerCall = { name, request, budgetMs, outcome: 'pending' };
        coreCalls.push(entry);
        try {
            const answer = await call();
            entry.outcome = 'answered';
            return answer;
        } catch (error) {
            entry.outcome = error instanceof MaskerRefused ? error.refusal : (error as Error).name;
            throw error;
        }
    };
    const toMasker: MaskerChannel = {
        ingestMask: (...args) => reached().ingestMask(...args),
        ingestFingerprint: (...args) => reached().ingestFingerprint(...args),
        epochReseal: (...args) => reached().epochReseal(...args),
        keyMint: (...args) => reached().keyMint(...args),
        questionMask: (...args) => reached().questionMask(...args),
        turnMask: (...args) => reached().turnMask(...args),
        turnFingerprint: (...args) => reached().turnFingerprint(...args),
        toolMask: (...args) => reached().toolMask(...args),
        planCompute: (...args) => reached().planCompute(...args),
        replyRender: (...args) => reached().replyRender(...args),
        erasureKeepPart: (...args) => reached().erasureKeepPart(...args),
        erasureKeep: (...args) => reached().erasureKeep(...args),
        erasureHandles: (...args) => reached().erasureHandles(...args),
        erasureRewrite: (...args) => reached().erasureRewrite(...args),
        erasureOthers: (...args) => reached().erasureOthers(...args),
        erasureReseal: (...args) => reached().erasureReseal(...args),
        erasureForget: (...args) => reached().erasureForget(...args),
        identityStep: (...args) => reached().identityStep(...args),
        identityStage: (...args) => reached().identityStage(...args),
        identityClasses: (...args) => reached().identityClasses(...args),
        identityArchives: (...args) => reached().identityArchives(...args),
        identityUnlinked: (...args) => reached().identityUnlinked(...args),
        identityRuntime: (...args) => reached().identityRuntime(...args),
        identityList: (...args) => reached().identityList(...args),
        places: () => reached().places(),
        derivedMask: (...args) => reached().derivedMask(...args),
        typeMask: (...args) => reached().typeMask(...args),
        completion: (request, signal, traceId, budgetMs) => recorded('completion', request, budgetMs, () => reached().completion(request, signal, traceId, budgetMs)),
        compute: (request, signal, traceId, budgetMs) => recorded('compute', request, budgetMs, () => reached().compute(request, signal, traceId, budgetMs)),
        releaseAdmit: (request, signal, traceId, budgetMs) => recorded('releaseAdmit', request, budgetMs, () => reached().releaseAdmit(request, signal, traceId, budgetMs)),
        release: (request, signal, traceId, budgetMs) => recorded('release', request, budgetMs, () => reached().release(request, signal, traceId, budgetMs)),
    };
    // The masker's chat model's double, each call answered by the lesson's script once what the lesson does while it runs is done; none
    // scripted, refused, so that a call no lesson expects fails it.
    const scripted = providerDouble((attempt) => model.script?.(attempt));
    const double: typeof scripted = {
        ...scripted,
        async chat(request, options) {
            if (model.during !== null) await model.during();
            return scripted.chat(request, options);
        },
    };
    const model: EdgeWorld['model'] = { attempts: scripted.attempts, script: null, during: null };
    // The masker's material before the core, whose sealed routes serve its certificates: a session's sealed call is the masker's to open.
    const anchor = mintTestAnchor();
    const startedAt = Math.floor(HARNESS_START_MS / 1000);
    const material = testMaterial(anchor, { terms: (key) => (key.state === 'in_service' ? { nbf: startedAt - DAY_S, exp: startedAt + 90 * DAY_S } : null) });
    const h = await startHarness({
        relay: { holding: 'cancel' }, masker: toMasker, maskerCertificates: { certificates: material.document.certificates },
        ...(options.embeddings === undefined ? {} : { embeddings: options.embeddings }),
    });
    const closers: Array<() => Promise<unknown>> = [() => h.close()];
    const folder = mkdtempSync(join(tmpdir(), 'gb-edge-world-'));
    closers.push(async () => rmSync(folder, { recursive: true, force: true }));
    t.after(async () => { for (const close of closers.reverse()) await close(); });
    const w = rows(h);
    await w.project(PROJECT, 'owner');
    await w.space(PROJECT, SPACE);
    await w.member(PROJECT, SPACE, SUBJECT);
    await w.project(OTHER, 'owner');
    await w.space(OTHER, SPACE);
    const ner = nerDouble(options.double ?? {});
    const port = options.ner ?? ner;
    const timer = worldTimer();
    const maskerLines: string[] = [];
    const maskerTls = { ...h.authority.issue(SERVICE_IDENTITY.masker), ca: h.authority.ca };
    const calls: ObservedCall[] = [];
    const hooks: EdgeHooks = {};
    // The channel: the composition's internal listener, on mTLS under the harness's authority.
    const answers: EdgeWorld['answers'] = [];
    const coreRelay = options.relays === true ? await tlsRelay(Number(new URL(h.service.url).port), {
        as: { ...h.authority.issue(SERVICE_IDENTITY.core), ca: h.authority.ca }, to: maskerTls, name: SERVICE_IDENTITY.core,
    }) : null;
    if (coreRelay !== null) closers.push(() => coreRelay.close());
    const real = createEdgeCore({ origin: coreRelay?.origin ?? h.service.url, tls: maskerTls, timer, observe: (call) => calls.push(call), answered: (answer) => answers.push(answer) });
    const core: EdgeCore = {
        async admit(request, signal) {
            const answer = hooks.inPlaceOfAdmit?.(request) ?? await real.admit(request, signal);
            return hooks.afterAdmit === undefined ? answer : hooks.afterAdmit(answer, request);
        },
        readJob: (request, signal) => real.readJob(request, signal),
        async enqueue(request, signal) {
            const answer = await real.enqueue(hooks.beforeEnqueue === undefined ? request : await hooks.beforeEnqueue(request), signal);
            return hooks.afterEnqueue === undefined ? answer : hooks.afterEnqueue(answer);
        },
        async checkCredential(request, signal) {
            const answer = await real.checkCredential(request, signal);
            return hooks.afterCredential === undefined ? answer : hooks.afterCredential(answer);
        },
        listSpaces: (request, signal) => real.listSpaces(request, signal),
        async admitSearch(request, signal) {
            const answer = await real.admitSearch(request, signal);
            return hooks.afterAdmitSearch === undefined ? answer : hooks.afterAdmitSearch(answer, request);
        },
        async search(request, signal) {
            const answer = await real.search(hooks.beforeSearch === undefined ? request : hooks.beforeSearch(request), signal);
            return hooks.afterSearch === undefined ? answer : hooks.afterSearch(answer);
        },
        listIdentities: (request, signal) => real.listIdentities(request, signal),
    };
    const edgeAuthority = testIdentity({ commonName: 'TEST edge authority' });
    const edgeLeaf = testIdentity({ commonName: EDGE_HOST, issuer: edgeAuthority, dnsName: EDGE_HOST });
    const maskerOn = async (secrets: string): Promise<StartedMasker> => {
        const started = await startMaskerServer({
            store: storeOf(secrets), anchor: anchor.spec, clock: h.clock.now, scheduler: manualScheduler(), ner: port, judge: options.judge ?? judgeDouble(), port: 0, timer,
            chat: chatOn(double, TEST_LINEUP, CACHE_ON_NO_FAST),
            ...(options.release === undefined ? {} : { release: options.release }),
            ...(options.turns === undefined ? {} : { turns: options.turns }),
            ...(options.random === undefined ? {} : { random: options.random }),
            ...(options.harnessDurations === true ? { since: h.clock.now } : {}),
            tls: maskerTls, sink: { write: (text: string) => { maskerLines.push(text); } },
            edge: {
                tls: { key: keyPem(edgeLeaf), cert: edgeLeaf.certificate }, port: 0, publicOrigin: EDGE_ORIGIN, issuer: ISSUER, servedDocument: edgeServedDocument(),
                mcpView: mcpViewDocument(), core,
                ...(options.mcpOrigins === undefined ? {} : { mcpOrigins: options.mcpOrigins }),
                ...(options.limits === undefined ? {} : { limits: options.limits }),
                ...(options.connectionsPerAddress === undefined ? {} : { connectionsPerAddress: options.connectionsPerAddress }),
            },
        });
        closers.push(async () => {
            const closing = started.close();
            timer.fireAll();
            await closing;
        });
        return started;
    };
    const masker = await maskerOn(material.text);
    // A masker releases nothing of an envelope issued before its start and the skew, nor of an edge's request taken before them
    // (services/masker/src/calls/release.ts): where it releases, the world's requests come past them, as a masker in service takes them.
    if (options.release !== undefined) h.clock.advance(ENVELOPE_SKEW_SECONDS * 1000);
    // The wraps, minted by the masker and stored by the core, which opens neither.
    const root = masker.custody.mintWorkspaceRoot(PROJECT);
    await insertRootWrap(h.database.db, { projectId: PROJECT, generation: root.counter, keyId: root.kid, ciphertext: root.blob });
    let epochWrap: MintedWrap = masker.custody.mintSpaceEpochKey(PROJECT, SPACE);
    await insertEpochWrap(h.database.db, { projectId: PROJECT, clusterId: SPACE, epoch: epochWrap.counter, keyId: epochWrap.kid, ciphertext: epochWrap.blob });
    const otherRoot = masker.custody.mintWorkspaceRoot(OTHER);
    await insertRootWrap(h.database.db, { projectId: OTHER, generation: otherRoot.counter, keyId: otherRoot.kid, ciphertext: otherRoot.blob });
    const otherEpoch = masker.custody.mintSpaceEpochKey(OTHER, SPACE);
    await insertEpochWrap(h.database.db, { projectId: OTHER, clusterId: SPACE, epoch: otherEpoch.counter, keyId: otherEpoch.kid, ciphertext: otherEpoch.blob });
    const wrapKey = material.wrapKeys[0]!;
    const edgePort = masker.edge?.port ?? 0;
    const declared = declaredCodes();

    /**
     * Every answer held to its request's id, whatever was asked: one of the id's form, which leads to one line of the masker's, the answer's. At
     * /mcp a refusal says it too, whose host shows nobody a header: held to the same id, and given back without it, so that a lesson compares
     * what was refused and not which request it was.
     */
    const named = (reply: EdgeReply, path: string): EdgeReply => {
        const requestId = String(reply.headers['gb-request-id']);
        assert.match(requestId, /^req_[0-9a-f]{24}$/, `${path}: ${reply.status}`);
        assert.equal(maskerLines.filter((line) => line.includes('"masker_edge_answered"') && line.includes(`trace":"${requestId.slice(4)}`)).length, 1, `${path}: one line under ${requestId}`);
        const { error, result } = (reply.body ?? {}) as { readonly error?: { readonly data: Record<string, unknown> }; readonly result?: { readonly isError?: unknown; readonly content: ReadonlyArray<{ readonly text: string }> } };
        if (!path.startsWith('/mcp') || (error === undefined && result?.isError !== true)) return reply;
        const unnamed = (said: Record<string, unknown>) => {
            const { requestId: id, ...rest } = said;
            assert.equal(id, requestId, `the refusal's own request: ${reply.text}`);
            return rest;
        };
        return { ...reply, body: { ...reply.body as object, ...(error === undefined ? { result: { ...result, content: result!.content.map((part) => ({ ...part, text: JSON.stringify(unnamed(JSON.parse(part.text) as Record<string, unknown>)) })) } }
            : { error: { ...error, data: unnamed(error.data) } }) } };
    };
    const request: EdgeWorld['request'] = async (method, path, init = {}) => {
        const body = init.rawBody !== undefined ? Buffer.from(init.rawBody) : init.body === undefined ? undefined : Buffer.from(JSON.stringify(init.body), 'utf8');
        const headers = {
            ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
            ...(init.bearer === undefined ? {} : { authorization: `Bearer ${init.bearer}` }),
            ...init.headers,
        };
        const reply = named(await sendTo(init.edgePort ?? edgePort, edgeAuthority.certificate, method, path, headers, body), path);
        if (reply.status >= 400 && init.operationId !== undefined) {
            assert.equal(reply.headers['content-type'], 'application/problem+json', reply.text);
            const answered = reply.body as { readonly code?: string };
            assert.ok(Object.hasOwn(PROBLEMS, answered.code ?? ''), `a code of the table: ${reply.text}`);
            const known = problemOf(answered.code as ProblemCode);
            for (const member of ['type', 'title', 'status', 'action', 'retryable', 'nextStep'] as const) assert.equal((answered as Record<string, unknown>)[member], known[member], `${member} of ${answered.code}`);
            assert.equal(reply.status, known.status, `the status of ${answered.code}`);
            assert.ok(declared.get(init.operationId)?.has(answered.code as string), `${init.operationId} declares ${answered.code}`);
        }
        return reply;
    };
    const raw: EdgeWorld['raw'] = (bytes) => new Promise((resolve, reject) => {
        // Written, not ended: the request says connection: close, and the server closes once it has answered, its work done.
        const socket = connectTls({ host: '127.0.0.1', port: edgePort, servername: EDGE_HOST, ca: edgeAuthority.certificate }, () => socket.write(bytes));
        let out = '';
        socket.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        socket.on('error', reject);
        socket.on('close', () => resolve({ statusLine: out.split('\r\n')[0] ?? '', head: (out.split('\r\n\r\n')[0] ?? '').replaceAll('\r', ''), text: out.split('\r\n\r\n').slice(1).join('\r\n\r\n') }));
    });
    const continued: EdgeWorld['continued'] = (head, body) => new Promise((resolve, reject) => {
        const socket = connectTls({ host: '127.0.0.1', port: edgePort, servername: EDGE_HOST, ca: edgeAuthority.certificate }, () => socket.write([...head, '', ''].join('\r\n')));
        closers.push(async () => { socket.destroy(); });
        const interim: string[] = [];
        let read = Buffer.alloc(0);
        let sent = false;
        let answered = false;
        // Each answer's head as it comes: an interim one recorded, the body sent at 100 Continue alone; the final one read to its length.
        socket.on('data', (chunk: Buffer) => {
            read = Buffer.concat([read, chunk]);
            for (let end = read.indexOf('\r\n\r\n'); end >= 0 && !answered; end = read.indexOf('\r\n\r\n')) {
                const [statusLine = '', ...fields] = read.subarray(0, end).toString('latin1').split('\r\n');
                const status = Number(statusLine.split(' ')[1]);
                if (status >= 100 && status < 200) {
                    interim.push(statusLine);
                    read = read.subarray(end + 4);
                    if (status === 100 && !sent) {
                        sent = true;
                        socket.write(body);
                    }
                    continue;
                }
                const length = Number(fields.find((field) => /^content-length:/i.test(field))?.split(':')[1] ?? '0');
                if (read.length < end + 4 + length) return;
                answered = true;
                resolve({ interim, sent, statusLine, fields, text: read.subarray(end + 4, end + 4 + length).toString('utf8') });
                socket.destroy();
            }
        });
        socket.on('error', (error) => { if (!answered) reject(error); });
        socket.on('close', () => { if (!answered) reject(new Error(`the connection closed before an answer: ${read.toString('latin1').slice(0, 200)}`)); });
    });
    let curls = 0;
    const curl: EdgeWorld['curl'] = (method, path, init) => new Promise((resolve, reject) => {
        curls += 1;
        const caFile = join(folder, 'ca.pem');
        const headerFile = join(folder, `headers-${curls}`);
        const bodyFile = join(folder, `body-${curls}`);
        writeFileSync(caFile, edgeAuthority.certificate);
        // The bearer in a header file, 0600, never in the arguments a process listing shows.
        writeFileSync(headerFile, [`Authorization: Bearer ${init.bearer}`, ...Object.entries(init.headers ?? {}).map(([name, value]) => `${name}: ${value}`), ''].join('\n'), { mode: 0o600 });
        const argv = ['-sS', '--resolve', `${EDGE_HOST}:${edgePort}:127.0.0.1`, '--cacert', caFile, '-H', `@${headerFile}`, '-X', method,
            ...(init.body === undefined ? [] : ['-H', 'content-type: application/json', '--data-binary', `@${bodyFile}`]), '-w', '\n%{http_code}', `${EDGE_ORIGIN}:${edgePort}${path}`];
        if (init.body !== undefined) writeFileSync(bodyFile, JSON.stringify(init.body));
        const child = spawn('curl', argv, { env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'] });
        closers.push(async () => { child.kill('SIGKILL'); });
        child.stdin.on('error', () => undefined);
        child.stdin.end();
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.on('error', reject);
        child.on('close', () => {
            const cut = out.lastIndexOf('\n');
            resolve({ status: Number(out.slice(cut + 1)), text: out.slice(0, cut), argv });
        });
    });
    const another: EdgeWorld['another'] = async (secrets = material.text) => {
        const started = await maskerOn(secrets);
        return { edgePort: started.edge?.port ?? 0, close: () => started.close() };
    };
    const child: EdgeWorld['child'] = async (subject = SUBJECT, over = {}) => {
        const { bearer: mother } = await h.signIn(subject);
        const [{ session_id: motherId }] = await h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
        const bearer = edgeBearer();
        await insertEdgeChild(h.database.db, motherId, { tokenHash: bearerSecretHash(bearer), subject, createdAt: new Date(h.clock.now()), expiresAt: over.expiresAt ?? new Date(h.clock.now() + 900_000) });
        return { bearer, mother, motherId };
    };
    const mcpToken: EdgeWorld['mcpToken'] = async (subject = SUBJECT, over = {}) => {
        const now = new Date(h.clock.now());
        const family = await insertRefreshFamily(h.database.db, { subject, createdAt: now, expiresAt: new Date(h.clock.now() + 7 * 86_400_000), ...(over.clientId === undefined ? {} : { clientId: over.clientId }) });
        const bearer = edgeBearer();
        await insertEdgeMcpToken(h.database.db, family, { tokenHash: bearerSecretHash(bearer), subject, createdAt: now, expiresAt: new Date(h.clock.now() + 900_000) });
        return { bearer, family };
    };
    let apps = 0;
    const hostApp: EdgeWorld['hostApp'] = async (clientId, requestsPerMinute, over = {}) => {
        apps += 1;
        const appId = `app_${randomBytes(12).toString('hex')}`;
        await h.scratch.sql`INSERT INTO core.apps (app_id, project_id, name, kind, mcp_client_id, requests_per_minute, clear_policy, clear_approval, created_by, idempotency_key_digest,
            request_fingerprint) VALUES
            (${appId}, ${PROJECT}, ${`TEST host ${apps}`}, 'mcp_client', ${clientId}, ${requestsPerMinute}, ${over.clear ?? 'on_request'}, ${over.approval ?? 'unverified'}, 'owner',
             ${createHash('sha256').update(`TEST op ${appId}`).digest('hex')}, ${createHash('sha256').update(`TEST request ${appId}`).digest('hex')})`;
        return appId;
    };
    const rotate: EdgeWorld['rotate'] = async () => {
        const { current, retired } = rotateEpochByHand(wrapKey, epochWrap);
        await h.scratch.sql.begin(async (q) => {
            await q`UPDATE core.enclave_wraps SET purpose = ${retired.purpose}, ciphertext = ${Buffer.from(retired.blob)} WHERE project_id = ${PROJECT} AND scope = ${SPACE} AND counter = ${retired.counter} AND key_id = ${retired.kid}`;
            await q`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext) VALUES (${PROJECT}, ${current.purpose}, ${SPACE}, ${SPACE}, ${current.counter}, ${current.kid}, ${Buffer.from(current.blob)})`;
            await q`UPDATE core.clusters SET current_epoch = ${current.counter} WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
        });
        epochWrap = current;
        return current.counter;
    };
    const holding: EdgeWorld['holding'] = (needle) => holdingIn(h, needle, {
        'the masker\'s lines': maskerLines.join(''),
        'the calls to the core': calls.map((call) => `${call.body.toString('utf8')}${JSON.stringify(call.headers)}`).join(''),
        'the core\'s answers to the masker': answers.map((answer) => answer.body.toString('utf8')).join(''),
    });
    const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
    const maskerRelay = coreRelay === null ? null : await tlsRelay(masker.port, {
        as: { ...h.authority.issue(SERVICE_IDENTITY.masker), ca: h.authority.ca }, to: { ...h.authority.issue(SERVICE_IDENTITY.core), ca: h.authority.ca }, name: SERVICE_IDENTITY.masker,
    });
    if (maskerRelay !== null) closers.push(() => maskerRelay.close());
    const channel = createMaskerChannel({ origin: maskerRelay?.origin ?? `https://127.0.0.1:${masker.port}`, tls: { ...h.authority.issue(SERVICE_IDENTITY.core), ca: h.authority.ca } });
    channelOfCore = channel;
    const worker: EdgeWorld['worker'] = (test, overrides = {}) => startWorldWorker(test, { h, channel, closers }, overrides);
    const ingress = certifiedKey(anchor, material.document.certificates, 'ingress-p256', startedAt);
    const tool: EdgeWorld['tool'] = async (asker, name, payload) => {
        const replyKey = await generateReplyKey();
        const target = `/v1/projects/${PROJECT}/tools/${name.replaceAll('_', '-')}`;
        const envelope = await sealEnvelope({
            ingressKey: ingress, workspace: PROJECT, spaces: [SPACE], bearer: asker.bearer, operation: name, consent: { mode: 'masked' }, iat: Math.floor(h.clock.now() / 1000),
            payload: JSON.stringify({ spaces: [SPACE], ...payload }), idempotencyKey: undefined, replyKey: replyKey.publicJwk,
        });
        const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
        const response = await fetch(`${h.server.url}${target}`, {
            method: 'POST', headers: { 'content-type': 'application/jose', authorization: `Bearer ${asker.bearer}`, 'gb-envelope-proof': proof }, body: envelope,
        });
        const text = await response.text();
        assert.equal(response.status, 200, text);
        const opened = await openReply(text, { replyKey, operationId: toolOperationId(name), proof });
        assert.ok(opened.ok, JSON.stringify(opened));
        return (JSON.parse(new TextDecoder().decode(opened.plaintext)) as { readonly data: Readonly<Record<string, unknown>> }).data;
    };
    const conversations = `/v1/projects/${PROJECT}/spaces/${SPACE}/conversations`;
    const conversation: EdgeWorld['conversation'] = async (asker, choices = {}) => {
        const body = JSON.stringify(choices);
        const headers = { 'content-type': 'application/json', 'idempotency-key': randomUUID() };
        const proof = await requestProof(asker.key, { method: 'POST', origin: ORIGIN, target: conversations, iat: Math.floor(h.clock.now() / 1000), bearer: asker.bearer, body, headers });
        const response = await fetch(`${h.server.url}${conversations}`, { method: 'POST', headers: { ...headers, authorization: `Bearer ${asker.bearer}`, 'gb-request-proof': proof }, body });
        const text = await response.text();
        assert.equal(response.status, 201, text);
        return (JSON.parse(text) as { readonly conversationId: string }).conversationId;
    };
    const chatted: EdgeWorld['chatted'] = async (asker, conversationId, text, over = {}) => {
        const replyKey = await generateReplyKey();
        const target = `${conversations}/${conversationId}/messages`;
        const idempotencyKey = over.idempotencyKey ?? randomUUID();
        const envelope = await sealEnvelope({
            ingressKey: ingress, workspace: PROJECT, spaces: [SPACE], bearer: asker.bearer, operation: 'chat', consent: { mode: 'masked' }, iat: Math.floor(h.clock.now() / 1000),
            payload: JSON.stringify({ text }), idempotencyKey, replyKey: replyKey.publicJwk,
            conversation: { conv: conversationId, csp: SPACE, msg: over.message ?? inClientForm(randomBytes(16).toString('hex')), want: 'answer' },
        });
        const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
        const response = await fetch(`${h.server.url}${target}`, {
            method: 'POST', headers: { 'content-type': 'application/jose', authorization: `Bearer ${asker.bearer}`, 'idempotency-key': idempotencyKey, 'gb-envelope-proof': proof }, body: envelope,
        });
        const reply = await response.text();
        assert.equal(response.status, 200, reply);
        const opened = await openReply(reply, { replyKey, operationId: 'sendMessage', proof });
        assert.ok(opened.ok, JSON.stringify(opened));
        return JSON.parse(new TextDecoder().decode(opened.plaintext)) as Record<string, unknown>;
    };
    return {
        h, masker, model, coreCalls, material, ner, timer, hooks, calls, answers, relays: maskerRelay === null || coreRelay === null ? null : { masker: maskerRelay, door: null, core: coreRelay }, maskerLines, edgePort, edgeCa: edgeAuthority.certificate, request, another, raw, continued, curl, child, mcpToken, hostApp,
        rotate, holding, statements, epochWrap: () => epochWrap, worker, tool, conversation, chatted,
    };
}
