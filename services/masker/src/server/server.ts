// The masker's server: the internal channel's calls on node:https with mutual TLS, over a custody loaded from its secret store. It owns
// no table and reaches no database: what it needs arrives in the call. No framework: node:https does all of it, and the masker reaches no
// package. THE CHANNEL: TLS 1.3 at least, the authority that signs the core, and a peer that is the core (SERVICE_IDENTITY.core), asked as
// its connection is made and again of each request. A CALL is a POST of JSON on one of the channel's paths (packages/masker-wire), bounded
// in its body, its structure and its time (serve), and answered on a line (answered); the model's turns are taken by class, the interactive
// first (calls/turns.ts), a completion's wait for the chat model holding none. THE START is refused out of UTC or where a key in service
// has no valid certificate (startMaskerServer); WHILE IT RUNS the keys' sweep, the sessions' and the certificates' checks go on the injected
// scheduler; the edge, when given one, shares its custody, its model's turns, its NER, its clocks and its logger, and closes with it.

import https from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TLSSocket } from 'node:tls';
import type { AnchorSpec } from '../../../../packages/anchor/src/index.ts';
import { AGENT_STEP_MS, BUDGET_HEADER, BUDGET_MS, FULL_BUDGET_HEADER, MASKER_CALL_MAX_BYTES, MASKER_PATHS, MASKER_REFUSAL_STATUS, PLACES_HEADER, SERVICE_IDENTITY, TRACE_HEADER, placesOf, type IdentityStepCounts, type MaskerRefusal, type ToolMaskCounts } from '../../../../packages/masker-wire/src/index.ts';
import { ReleaseLedger } from '../calls/release.ts';
import type { ReleasePort } from '../model/port.ts';
import { completion, type CompletionCounts } from '../calls/completion.ts';
import { compute, type ComputeCounts } from '../calls/compute.ts';
import { planCompute } from '../calls/planCompute.ts';
import { replyRender, type ReplyRenderCounts } from '../calls/replyRender.ts';
import { release, releaseAdmit, type ReleaseCounts } from '../calls/releaseCall.ts';
import { derivedMask, type DerivedMaskCounts } from '../calls/derivedMask.ts';
import { typeMask, type TypeMaskCounts } from '../calls/typeMask.ts';
import { epochReseal } from '../calls/epochReseal.ts';
import {
    erasureForget, erasureHandles, erasureKeep, erasureKeepPart, erasureOthers, erasureReseal, erasureRewrite, type ErasureForgetCounts, type ErasureHandlesCounts, type ErasureKeepCounts,
    type ErasureResealCounts, type ErasureRewriteCounts,
} from '../calls/erasure.ts';
import { ingestFingerprint } from '../calls/ingestFingerprint.ts';
import { ingestMask, type IngestMaskCounts } from '../calls/ingestMask.ts';
import { keyMint } from '../calls/keyMint.ts';
import { questionMask, type QuestionMaskCounts } from '../calls/questionMask.ts';
import { turnMask, type TurnMaskCounts } from '../calls/turnMask.ts';
import { turnFingerprint } from '../calls/turnFingerprint.ts';
import { toolMask } from '../calls/toolMask.ts';
import { placeLogged } from '../../../../packages/surface/src/payloadForms.ts';
import { MalformedCall, MaskerRefused, refused } from '../calls/refusal.ts';
import { structureWithin } from '../calls/structure.ts';
import { SESSION_SWEEP_EVERY_MS, createSessions } from '../calls/sessions.ts';
import { atItsEnd, callTime, createRuntimeGate, createTurns, gatedPort } from '../calls/turns.ts';
import { systemRandom, type Random } from '../codec/gbc1.ts';
import type { Clock, Scheduler } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import type { SecretStore } from '../custody/secretStore.ts';
import { MaskerKeyUncertified, startCustody } from '../custody/start.ts';
import type { LineSink, Refusals } from '../../../../packages/line-writer/src/index.ts';
import type { JudgePort } from '../judge/port.ts';
import type { ChatPort } from '../model/port.ts';
import { type CallFailure, type CallName } from '../log/events.ts';
import { createMaskerLogger } from '../log/maskerLogger.ts';
import { NER_MODEL } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { identityArchivesCall } from '../calls/identityArchives.ts';
import { identityList } from '../calls/identityList.ts';
import { identityUnlinkedCall } from '../calls/identityUnlinked.ts';
import { identityRuntimeCall } from '../calls/identityRuntime.ts';
import { identityClassesCall } from '../calls/identityClasses.ts';
import { createStaging } from '../calls/identityStage.ts';
import { createBooks } from '../calls/erasureBook.ts';
import { identityStepCall } from '../calls/identityStep.ts';
import {
    readCompletion, readCompute, readDerivedMask, readTypeMask, readEpochReseal, readErasureForget, readErasureHandles, readErasureKeep, readErasureKeepPart, readErasureOthers, readErasureReseal, readErasureRewrite, readIdentityArchives,
    readIdentityClasses, readIdentityList, readIdentityRuntime, readIdentityStage, readIdentityStep, readIdentityUnlinked, readIngestFingerprint, readIngestMask, readKeyMint, readPlanCompute,
    readQuestionMask, readRelease, readReplyRender, readToolMask, readTurnFingerprint, readTurnMask,
} from './readers.ts';
import { startEdgeServer, type EdgeOptions, type StartedEdge } from '../edge/server.ts';
import { SYSTEM_TIMER, type DeadlineTimer } from './scheduler.ts';

/**
 * A call's deadline at the most, from its headers: the core's own request runs 20 s, so an answer later than that has no one to read it, and each call is
 * given its own budget, less (BUDGET_HEADER); a completion's is the agent's step's, AGENT_STEP_MS. Provisional, to the final benchmark.
 */
export const CALL_DEADLINE_MS = 20_000;
/** The longest deadline a call is given, every bound of a connection past it. */
const LONGEST_DEADLINE_MS = Math.max(CALL_DEADLINE_MS, AGENT_STEP_MS);
/**
 * The masking calls that hold the model's turn at once, and those that wait for it (calls/turns.ts): the runtime reads one text at a time, so a second
 * call at once would only share its time, each slower. Provisional, to the final benchmark.
 */
export const MASKING_AT_ONCE = 1;
export const MASKING_WAITING = 8;
/**
 * The interactive calls -- a question, an agent's search of an answer -- that hold a turn of their class at once, and those that wait for one: apart
 * from the ingest's, so that they never wait for an ingest's call, only for the runtime's request in flight (calls/turns.ts). Provisional.
 */
export const QUESTION_AT_ONCE = 1;
export const QUESTION_WAITING = 8;
/** How often the certificates are checked again: a check costs 0.6 ms, and a validity is days. */
export const CERTIFICATE_CHECK_EVERY_MS = 60_000;
/** How long a stop waits for the calls in flight before it closes their connections: past a call's longest deadline. */
const STOP_GRACE_MS = LONGEST_DEADLINE_MS + 1_000;

/** How deep a call's JSON nests, and how many lists and objects it holds: a wrap is a level, the core's list of known identities the most. */
const CALL_MAX_DEPTH = 8;
/**
 * How deep a release's JSON nests: its read ledger's units stated twice, each value's line, ten levels down -- the body, the release,
 * the ledger, its reads, a read, its units' record, the units, a unit, its values, a line (packages/masker-wire, ledger.ts).
 */
const RELEASE_MAX_DEPTH = 10;
const CALL_MAX_CONTAINERS = (1 << 20) + 256;

/** Node's bounds on a connection, here rather than left to its defaults (services/core/src/http/server.ts, SERVER_BOUNDS, for the same reasons). */
const BOUNDS = Object.freeze({
    headersTimeoutMs: 10_000, requestTimeoutMs: 10_000 + LONGEST_DEADLINE_MS, checkIntervalMs: 1_000, keepAliveTimeoutMs: 5_000,
    socketIdleTimeoutMs: 10_000 + LONGEST_DEADLINE_MS, maxHeaderBytes: 16 * 1024, maxConnections: 1024,
});

/** The names a process's zone has when it is UTC, as Intl reports them (services/core/src/http/server.ts holds the same list for its own). */
const UTC_ZONES: ReadonlySet<string> = new Set(['UTC', 'Etc/UTC', 'Etc/UCT', 'UCT', 'Etc/Universal', 'Universal', 'Etc/Zulu', 'Zulu', 'Etc/GMT', 'GMT', 'Etc/GMT0', 'GMT0', 'Etc/Greenwich', 'Greenwich']);

/** The server is refused a start in another zone than UTC. */
export class ProcessZoneRefused extends Error {
    constructor() {
        super('the process runs in another zone than UTC: set TZ=UTC');
        this.name = 'ProcessZoneRefused';
    }
}

export const processZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export type MaskerTls = { readonly key: string | Uint8Array; readonly cert: string | Uint8Array; readonly ca: string | Uint8Array };

export type MaskerServerOptions = {
    readonly store: SecretStore;
    readonly anchor: AnchorSpec;
    /** Milliseconds since the Unix epoch: the certificates, the cache and the envelope's expiry read it. */
    readonly clock: Clock;
    readonly scheduler: Scheduler;
    readonly ner: NerPort;
    /** The identity judge, held beside the NER: the model that reads two names of a project as one entity or two. */
    readonly judge: JudgePort;
    /** The chat model of a search's answer, reached by its completion alone, for masked prompts (model/chat.ts). */
    readonly chat: ChatPort;
    /** The release's destination, where one is configured (model/release.ts): a search's marked names shown to it at the last step alone. */
    readonly release?: ReleasePort;
    readonly tls: MaskerTls;
    /** Where its lines go: process.stdout unless given. Each line's timestamp is `clock`'s. */
    readonly sink?: LineSink;
    /** Where keys, nonces and namespaces come from: the platform's CSPRNG unless a suite fixes them. */
    readonly random?: Random;
    readonly port: number;
    /** 127.0.0.1 unless given. */
    readonly host?: string;
    /** SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: DeadlineTimer;
    readonly deadlineMs?: number;
    /** MASKING_AT_ONCE and MASKING_WAITING unless a suite asks for others. */
    readonly turns?: { readonly atOnce: number; readonly waiting: number };
    /** QUESTION_AT_ONCE and QUESTION_WAITING unless a suite asks for others. */
    readonly questionTurns?: { readonly atOnce: number; readonly waiting: number };
    readonly bodyLimitBytes?: number;
    /** Milliseconds that only go forward, a call's duration: `performance.now` unless given. */
    readonly since?: () => number;
    /** The process's zone: processZone unless a suite asks for another. */
    readonly zone?: () => string;
    /**
     * The edge (services/masker/src/edge/): a listener of its own in this process, sharing this server's custody, model's turns, NER,
     * clocks and logger. None, and the masker serves the internal channel alone.
     */
    readonly edge?: EdgeOptions;
};

export type StopReason = 'terminated' | 'certificates_failed';

export type StartedMasker = {
    readonly url: string;
    readonly port: number;
    /** The custody started, for a suite's mints: the keys never leave it but as wraps. */
    readonly custody: Custody;
    /** The identity judge the server was handed, the one its process composed. */
    readonly judge: JudgePort;
    /** Resolves with why the server stopped, once its listener has closed and its calls in flight are out. */
    readonly stopped: Promise<StopReason>;
    /** What its lines refused so far: a trace id out of its grammar is counted here, and written nowhere. */
    readonly refusals: () => Refusals;
    /** The edge's listener, when the server was given one. */
    readonly edge: StartedEdge | null;
    /** Stops taking calls, and resolves once those in flight have been answered. */
    close(): Promise<void>;
};

/** What a call's line counts: an ingest's masking, a derived text's, a question's, a tool's call's, a computation's plan, a step of an erasure, an identity step's slice, a completion. */
type CallCounts = IngestMaskCounts | DerivedMaskCounts | TypeMaskCounts | QuestionMaskCounts | TurnMaskCounts | ComputeCounts | ToolMaskCounts | ErasureKeepCounts | ErasureHandlesCounts | ErasureRewriteCounts
    | ErasureResealCounts | ErasureForgetCounts | ReplyRenderCounts | IdentityStepCounts | CompletionCounts | ReleaseCounts | { readonly released: number }
    | { readonly links: number } | { readonly rows: number } | { readonly parts: number } | { readonly asks: number };

/** The call of a path, its deadline where it is not the server's, and what reads its body and runs it within its budget: what the answer's counts are read from, a line's. */
type Answered = { readonly answer: unknown; readonly counts?: CallCounts };
/**
 * A call's route: its run, handed the answer to give where its deadline passes first, once its work has one (releaseCall.ts, release), or the
 * refusal, a page's call's at its end (calls/turns.ts, atItsEnd); the instant its budget ends, on `since`, and the budget its route gives a
 * full call, its own deadline where its caller names none (FULL_BUDGET_HEADER).
 */
type Route = {
    /** The call, its deadline where it is its own, and how deep its body may nest where deeper than any other call's. */
    readonly call: CallName; readonly deadlineMs?: number; readonly depth?: number;
    run(body: unknown, signal: AbortSignal, budgetMs: number, lastWord: (word: Answered | LastRefusal) => void, endsAt: number, fullMs: number): Promise<Answered> | Answered;
};
/** The refusal a call names for its deadline passed. */
type LastRefusal = { readonly refusal: MaskerRefusal };

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** A connection's peer, as its TLS verified it: the common name of its certificate when it names one, whose text nothing writes. */
function peerName(socket: TLSSocket): string | null {
    if (socket.authorized !== true) return null;
    const name = socket.getPeerCertificate().subject?.CN;
    return typeof name === 'string' ? name : null;
}

const isCore = (socket: TLSSocket) => peerName(socket) === SERVICE_IDENTITY.core;

/** A body as far as the deadline lets it arrive: its bytes, null past its bound, and 'gone' when the connection went. */
function readBody(req: IncomingMessage, limit: number): Promise<Uint8Array | null | 'gone'> {
    return new Promise((resolve) => {
        const declared = req.headers['content-length'];
        if (declared !== undefined && Number(declared) > limit) {
            req.resume();
            resolve(null);
            return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let over = false;
        req.on('data', (chunk: Buffer) => {
            if (over) return;
            size += chunk.length;
            if (size > limit) {
                over = true;
                chunks.length = 0;
                resolve(null);
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
        req.on('error', () => resolve('gone'));
        req.on('close', () => { if (!req.complete) resolve('gone'); });
    });
}

function isJson(contentType: string | undefined): boolean {
    if (contentType === undefined) return false;
    const [type, ...parameters] = contentType.split(';').map((part) => part.trim().toLowerCase());
    return type === 'application/json' && parameters.every((parameter) => !parameter.startsWith('charset=') || parameter === 'charset=utf-8');
}

/** A body's JSON, within its structure's bound, or a MalformedCall. */
function jsonOf(bytes: Uint8Array, depth: number): unknown {
    if (!structureWithin(bytes, depth, CALL_MAX_CONTAINERS)) throw new MalformedCall();
    try {
        return JSON.parse(strict.decode(bytes));
    } catch {
        throw new MalformedCall();
    }
}

function write(res: ServerResponse, status: number, body: Buffer | undefined, close = false): void {
    if (res.headersSent || res.destroyed) return;
    res.statusCode = status;
    res.setHeader('cache-control', 'no-store');
    if (close) res.setHeader('connection', 'close');
    if (body === undefined) {
        res.setHeader('content-length', '0');
        res.end();
        return;
    }
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('content-length', String(body.length));
    res.end(body);
}

const jsonBytes = (value: unknown): Buffer => Buffer.from(JSON.stringify(value), 'utf8');

/**
 * Starts the masker's server, its calls taken once its listener is up, or refuses: ProcessZoneRefused out of UTC, as the core's server (the
 * detectors read no clock, and one deploy's zone is one rule); MaskerKeyUncertified, a key in service with no valid certificate, or
 * SecretsRefused or SettingRefused, a store it cannot read (custody/start.ts), each its caller's to report (compose.ts); an error of its listener.
 */
export async function startMaskerServer(options: MaskerServerOptions): Promise<StartedMasker> {
    if (!UTC_ZONES.has((options.zone ?? processZone)())) throw new ProcessZoneRefused();
    const random = options.random ?? systemRandom;
    const custody = await startCustody({ store: options.store, anchor: options.anchor, clock: options.clock, random });
    const { clock } = options;
    // The model, one request at a time through the gate (calls/turns.ts): the ingest's texts one a request, a question's together.
    const gate = createRuntimeGate();
    const ner = gatedPort(options.ner, gate, 'ingest', 1);
    const questionNer = gatedPort(options.ner, gate, 'interactive', NER_MODEL.limits.maxTexts);
    const logger = createMaskerLogger({ now: clock, ...(options.sink === undefined ? {} : { sink: options.sink }) });
    const timer = options.timer ?? SYSTEM_TIMER;
    const since = options.since ?? (() => performance.now());
    const deadlineMs = options.deadlineMs ?? CALL_DEADLINE_MS;
    const bodyLimitBytes = options.bodyLimitBytes ?? MASKER_CALL_MAX_BYTES;
    const turns = createTurns(options.turns?.atOnce ?? MASKING_AT_ONCE, options.turns?.waiting ?? MASKING_WAITING);
    const questionTurns = createTurns(options.questionTurns?.atOnce ?? QUESTION_AT_ONCE, options.questionTurns?.waiting ?? QUESTION_WAITING);
    // The documents' sessions (calls/sessions.ts): one table, read in the model's turn, by the envelope's calls and the edge's writes alike.
    const sessions = createSessions(clock);
    // The requests whose marked names a release showed, each until its end, and this process's start: a request whose envelope was issued
    // before it and the skew, a process before may have released, and none releases it here (calls/release.ts).
    const releases = new ReleaseLedger(clock());
    // The parts of the identity step's slices, held for their calls (calls/identityStage.ts); what an erasure's operations' parts found (calls/erasureBook.ts).
    const staging = createStaging(since);
    const books = createBooks(since);

    const routes: ReadonlyMap<string, Route> = new Map<string, Route>([
        [MASKER_PATHS.ingestMask, { call: 'ingest_mask', run: (body, signal, budgetMs, lastWord, endsAt, fullMs) => {
            // A page's call: its requests paced by its time against its route's full budget; at its end, its work not done, the refusal its waits name.
            const time = callTime(since, endsAt, budgetMs, fullMs);
            signal.addEventListener('abort', () => lastWord({ refusal: atItsEnd(time) }), { once: true });
            return ingestMask(readIngestMask(body), { custody, clock, ner, random, turns, sessions, time }, signal);
        } }],
        [MASKER_PATHS.ingestFingerprint, { call: 'ingest_fingerprint', run: (body) => ({ answer: ingestFingerprint(readIngestFingerprint(body), { custody, clock }) }) }],
        [MASKER_PATHS.epochReseal, { call: 'epoch_reseal', run: (body) => ({ answer: epochReseal(readEpochReseal(body), { custody, random }) }) }],
        [MASKER_PATHS.keyMint, { call: 'key_mint', run: (body) => ({ answer: keyMint(readKeyMint(body), { custody }) }) }],
        [MASKER_PATHS.derivedMask, { call: 'derived_mask', run: (body, signal) => derivedMask(readDerivedMask(body), { custody, clock, ner, random, turns, sessions }, signal) }],
        // A type's declaration is an administrator's, rare: its texts read on the ingest's turn, as a derived text's.
        [MASKER_PATHS.typeMask, { call: 'type_mask', run: (body, signal) => typeMask(readTypeMask(body), { custody, clock, ner, random, turns, sessions }, signal) }],
        // A completion is interactive: its masking takes the question's turn, its wait for the chat model none, as the identity step's judge.
        [MASKER_PATHS.completion, { call: 'completion', deadlineMs: AGENT_STEP_MS, run: (body, signal, budgetMs) => completion(readCompletion(body),
            { custody, clock, ner: questionNer, random, turns: questionTurns, chat: options.chat, release: options.release ?? null, releases }, signal, budgetMs) }],
        // A release's admission reads no text and calls no model; a release calls the destination once, its wait in no turn, as a completion's.
        [MASKER_PATHS.releaseAdmit, { call: 'release_admit', run: (body) => releaseAdmit(readCompletion(body),
            { custody, clock, ner: questionNer, random, turns: questionTurns, chat: options.chat, release: options.release ?? null, releases }) }],
        [MASKER_PATHS.release, { call: 'release', deadlineMs: AGENT_STEP_MS, depth: RELEASE_MAX_DEPTH, run: (body, signal, budgetMs, lastWord) => release(readRelease(body),
            { custody, clock, ner: questionNer, random, turns: questionTurns, chat: options.chat, release: options.release ?? null, releases }, signal, budgetMs, lastWord) }],
        [MASKER_PATHS.questionMask, { call: 'question_mask', run: (body, signal) => questionMask(readQuestionMask(body),
            { custody, clock, ner: questionNer, random, turns: questionTurns, releasing: options.release !== undefined }, signal) }],
        // A turn is a question's kind of work, interactive, its one detection serving its write and its question.
        [MASKER_PATHS.turnMask, { call: 'turn_mask', run: (body, signal) => turnMask(readTurnMask(body),
            { custody, clock, ner: questionNer, random, turns: questionTurns, releasing: options.release !== undefined }, signal) }],
        // A turn asked again reads no text: an admission and K_idem, no model, no turn, as an ingest's fingerprint.
        [MASKER_PATHS.turnFingerprint, { call: 'turn_fingerprint', run: (body) => ({ answer: turnFingerprint(readTurnFingerprint(body), { custody, clock }) }) }],
        // An opened tool's call is a question's kind of work: interactive, its texts masked as questions are.
        [MASKER_PATHS.toolMask, { call: 'tool_mask', run: (body, signal) => toolMask(readToolMask(body), { custody, clock, ner: questionNer, random, turns: questionTurns }, signal) }],
        // A computation reads no text: no model, no turn, as a fingerprint.
        [MASKER_PATHS.compute, { call: 'compute', run: (body) => compute(readCompute(body), { custody, clock, random }) }],
        // A plan's computation reads no text either: one call for the steps of an opened `private` call that depend on a value.
        [MASKER_PATHS.planCompute, { call: 'plan_compute', run: (body) => planCompute(readPlanCompute(body), { custody, clock, random }) }],
        // A rendering reads no text either: its values are opened from what the core read, and sealed for the reply key.
        [MASKER_PATHS.replyRender, { call: 'reply_render', run: (body) => replyRender(readReplyRender(body), { custody, clock, releases }) }],
        // A person's erasure asks no model, nor does a Space's purge for one to come: no turn, as a reseal takes none; a keeping's reading of the
        // administrators' texts yields to the questions as a rewrite's does. A part answers how many of its operation's parts are held, no more.
        [MASKER_PATHS.erasureKeepPart, { call: 'erasure_keep_part', run: async (body, signal) => {
            const held = await erasureKeepPart(readErasureKeepPart(body), { custody, random, books, clock: since, yieldToQuestions: (bound) => questionTurns.quiet(bound) }, signal);
            return { answer: { held }, counts: { parts: held } };
        } }],
        [MASKER_PATHS.erasureKeep, { call: 'erasure_keep', run: (body) => erasureKeep(readErasureKeep(body), { books }) }],
        [MASKER_PATHS.erasureHandles, { call: 'erasure_handles', run: (body) => erasureHandles(readErasureHandles(body), { custody }) }],
        // Its rewriting yields to the questions as an identity step's work does: no request waits on an erasure that reads a project.
        [MASKER_PATHS.erasureRewrite, { call: 'erasure_rewrite', run: (body, signal) => erasureRewrite(readErasureRewrite(body),
            { custody, books, clock: since, yieldToQuestions: (bound) => questionTurns.quiet(bound) }, signal) }],
        [MASKER_PATHS.erasureOthers, { call: 'erasure_others', run: async (body, signal) => {
            const held = await erasureOthers(readErasureOthers(body), { custody, books, clock: since, yieldToQuestions: (bound) => questionTurns.quiet(bound) }, signal);
            return { answer: { held }, counts: { parts: held } };
        } }],
        [MASKER_PATHS.erasureReseal, { call: 'erasure_reseal', run: (body) => erasureReseal(readErasureReseal(body), { custody, random }) }],
        [MASKER_PATHS.erasureForget, { call: 'erasure_forget', run: async (body) => {
            const call = readErasureForget(body);
            // The parts of a slice of her project held for its call go with the sessions: masked passages and sealed material of hers among
            // them; a slice of it in flight is aborted and its end waited for, so that her erasure ends after it, nothing it read held past it.
            // Her project's books go too, what their operations held with them: one in flight is begun again by its core.
            staging.forget(call.workspace);
            books.forget(call.workspace);
            await staging.ended(call.workspace);
            return erasureForget(call, { sessions });
        } }],
        // A part of a slice's inputs or of an operation's identities, held for its call: no model, no turn, no key opened.
        [MASKER_PATHS.identityStage, { call: 'identity_stage', run: (body) => {
            const held = staging.stage(readIdentityStage(body));
            return { answer: { held }, counts: { parts: held } };
        } }],
        // The identity step takes the judge, never the NER, and yields between two of its passes while a question holds or waits for its turn.
        // A person's erasure of its workspace aborts it, its pass in flight with it, and it answers nothing of what it read.
        [MASKER_PATHS.identityStep, { call: 'identity_step', run: async (body, signal) => {
            const { call, forgotten, done } = staging.take(readIdentityStep(body));
            try {
                const answer = await identityStepCall(call, { custody, random, clock: since, judge: options.judge, yieldToQuestions: (bound) => questionTurns.quiet(bound) },
                    AbortSignal.any([signal, forgotten]));
                if (forgotten.aborted) refused('step_parts_missing');
                return { answer, counts: answer.counts };
            } catch (error) {
                if (forgotten.aborted) refused('step_parts_missing');
                throw error;
            } finally {
                done();
            }
        } }],
        // An operation is an administrator's request: its closures take turns of the event loop, and wait for no question to end. Its
        // identities past what its call carries were sent in parts before it, under a lease of its own, and stand before the call's own.
        [MASKER_PATHS.identityClasses, { call: 'identity_classes', run: async (body, signal) => {
            const { staged, ...read } = readIdentityClasses(body);
            const call = staged === null ? read : { ...read, identities: [...staging.takeIdentities(read.workspace, staged), ...read.identities] };
            const answer = await identityClassesCall(call, { custody, random, clock: since, yieldToQuestions: async () => {} }, signal);
            return { answer, counts: { links: answer.links.length, parts: staged?.parts ?? 0 } };
        } }],
        [MASKER_PATHS.identityArchives, { call: 'identity_archives', run: (body) => {
            const answer = identityArchivesCall(readIdentityArchives(body), { custody });
            return { answer, counts: { rows: answer.keys.length + answer.judgments.length + answer.proposals.length } };
        } }],
        [MASKER_PATHS.identityUnlinked, { call: 'identity_unlinked', run: (body) => {
            const answer = identityUnlinkedCall(readIdentityUnlinked(body), { custody });
            return { answer, counts: { rows: answer.unlinked.length } };
        } }],
        // An administrator's list asks no model: its forms are opened from what the core read, and sealed for the reply key its body names.
        [MASKER_PATHS.identityList, { call: 'identity_list', run: (body) => identityList(readIdentityList(body), { custody, clock }) }],
        // The judge's fingerprint, its health's: no text, no key and no turn.
        [MASKER_PATHS.identityRuntime, { call: 'identity_runtime', run: async (body, signal) => {
            readIdentityRuntime(body);
            return { answer: await identityRuntimeCall(options.judge, signal) };
        } }],
    ]);

    let stopping: StopReason | null = null;
    let tellStopped: (why: StopReason) => void = () => {};
    const stopped = new Promise<StopReason>((resolve) => { tellStopped = resolve; });
    const started = since();

    /** A line of this request: its trace id when the core sent one, the writer's to hold to its grammar. */
    const line = (req: IncomingMessage, severity: 'INFO' | 'WARNING' | 'ERROR', event: 'masker_call_answered' | 'masker_call_unanswered', fields: object) => {
        const trace = req.headers[TRACE_HEADER];
        // A header sent twice is two values: no grammar takes them, and the writer refuses what it is handed.
        const traceId = Array.isArray(trace) ? trace.join(', ') : trace;
        if (traceId === undefined) logger.process(severity, event, fields);
        else logger.request(traceId, severity, event, fields);
    };

    /**
     * A call's answer and its line: 200 and the call's JSON; a refusal of the closed set at 422, `{ refusal }`, never a word of content; else
     * an empty answer of the channel's own status, which the core reads as the channel failing -- 400 a body or a budget no call reads, 404,
     * 405, 413, 415, 500 a throw whose error is never written out, 503 once the server has stopped.
     */
    const answered = (req: IncomingMessage, res: ServerResponse, call: CallName, arrived: number, status: number, outcome: { readonly refusal?: string; readonly place?: string; readonly failure?: CallFailure; readonly counts?: CallCounts; readonly budgetMs?: number }, body?: Buffer, close = false) => {
        if (!res.headersSent) res.setHeader(PLACES_HEADER, String(turns.places));
        write(res, status, body, close);
        line(req, status >= 500 ? 'ERROR' : status >= 400 ? 'WARNING' : 'INFO', 'masker_call_answered', {
            call, status, durationMs: since() - arrived,
            ...(outcome.budgetMs === undefined ? {} : { budgetMs: outcome.budgetMs }),
            ...(outcome.refusal === undefined ? {} : { refusal: outcome.refusal }),
            ...(outcome.place === undefined ? {} : { place: outcome.place }),
            ...(outcome.failure === undefined ? {} : { failure: outcome.failure }),
            ...outcome.counts,
        });
    };

    /**
     * One call: its body bounded and its structure counted before it is parsed (calls/structure.ts); its time the budget the core gives it,
     * never past the server's deadline, armed on the injected timer once its headers are read, the wait for the model's turn the budget's too.
     * At its end it is answered at once, deadline_passed or the refusal its work names (calls/turns.ts, atItsEnd); its signal ends its waits.
     */
    async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const arrived = since();
        const route = routes.get(req.url ?? '');
        const call = route?.call ?? 'no_route';
        const fail = (status: number, failure: CallFailure, close = false) => answered(req, res, call, arrived, status, { failure }, undefined, close);
        if (!isCore(req.socket as TLSSocket)) {
            // The connection's own event closed it: this is the second asking, for a request the first let through in no order of Node's we rest on.
            req.socket.destroy();
            return;
        }
        if (stopping !== null) {
            req.resume();
            return fail(503, 'stopped', true);
        }
        if (route === undefined) {
            req.resume();
            return fail(404, 'not_found', true);
        }
        if (req.method !== 'POST') {
            req.resume();
            res.setHeader('allow', 'POST');
            return fail(405, 'method_not_allowed', true);
        }
        if (!isJson(req.headers['content-type'])) {
            req.resume();
            return fail(415, 'unsupported_media_type', true);
        }
        // The budget the core gives the call and the one its route gives a full call: absent, the server's own deadline; of no grammar, a call
        // no call reads.
        const given = req.headers[BUDGET_HEADER];
        const full = req.headers[FULL_BUDGET_HEADER];
        if ([given, full].some((value) => value !== undefined && (typeof value !== 'string' || !BUDGET_MS.test(value)))) {
            req.resume();
            return fail(400, 'malformed_call', true);
        }
        const routeDeadlineMs = route.deadlineMs ?? deadlineMs;
        const budgetMs = Math.min(routeDeadlineMs, given === undefined ? routeDeadlineMs : Number(given));
        const fullMs = Math.max(budgetMs, Math.min(routeDeadlineMs, full === undefined ? routeDeadlineMs : Number(full)));
        const endsAt = since() + budgetMs;
        const abort = new AbortController();
        let deadlinePassed = false;
        let tellDeadline: () => void = () => {};
        const deadline = new Promise<'deadline'>((resolve) => { tellDeadline = () => resolve('deadline'); });
        const disarm = timer(budgetMs, () => {
            deadlinePassed = true;
            abort.abort();
            tellDeadline();
        });
        let clientGone = false;
        // The answer its work names for a deadline passed once it has one, a release's once its names were sent, never the deadline's refusal;
        // or the refusal its work names for it, a page's call's at its end.
        let lastWord: Answered | LastRefusal | null = null;
        // A call its client left: its line, and a release's tags, destination and model where the names were sent, the core holding no record of it.
        const unanswered = () => {
            const word = lastWord as Answered | LastRefusal | null;
            const counts = (word === null || 'refusal' in word ? {} : word.counts ?? {}) as { readonly released?: number; readonly releasedTags?: string; readonly destination?: string; readonly model?: string };
            const release = counts.released === undefined ? {} : { released: counts.released, releasedTags: counts.releasedTags, destination: counts.destination, model: counts.model };
            line(req, 'INFO', 'masker_call_unanswered', { call, durationMs: since() - arrived, ...release });
        };
        const gone = () => {
            if (res.writableEnded) return;
            clientGone = true;
            abort.abort();
        };
        res.once('close', gone);
        const late = (close = false) => answered(req, res, call, arrived, MASKER_REFUSAL_STATUS, { refusal: 'deadline_passed', budgetMs }, jsonBytes({ refusal: 'deadline_passed' }), close);
        try {
            const bytes = await Promise.race([readBody(req, bodyLimitBytes), new Promise<'gone'>((resolve) => { abort.signal.addEventListener('abort', () => resolve('gone'), { once: true }); })]);
            if (bytes === null) return fail(413, 'body_too_large', true);
            if (bytes === 'gone') {
                // Its budget run out with its body still coming: the deadline's answer, its connection closed once it is out.
                if (deadlinePassed && !clientGone) return late(true);
                return unanswered();
            }
            // The work runs to its own end, which a masking's turn of the model waits for; the answer is the deadline's the moment the budget runs out.
            const work = Promise.resolve().then(() => route.run(jsonOf(bytes, route.depth ?? CALL_MAX_DEPTH), abort.signal, budgetMs, (word) => { lastWord = word; }, endsAt, fullMs));
            const settled = await Promise.race([work.then((done) => ({ done }), (error: unknown) => ({ error })), deadline]);
            if (clientGone) return unanswered();
            if (settled === 'deadline') {
                const word = lastWord as Answered | LastRefusal | null;
                if (word === null) return late();
                if ('refusal' in word) return answered(req, res, call, arrived, MASKER_REFUSAL_STATUS, { refusal: word.refusal, budgetMs }, jsonBytes({ refusal: word.refusal }));
                return answered(req, res, call, arrived, 200, { ...(word.counts === undefined ? {} : { counts: word.counts }), budgetMs }, jsonBytes(word.answer));
            }
            if ('error' in settled) throw settled.error;
            const { answer, counts } = settled.done;
            const body = jsonBytes(answer);
            // A text whose masked form is past the wire's bound, a tag being longer than a short word: a refusal that lasts, never a failure to try again.
            if (body.length > bodyLimitBytes) return answered(req, res, call, arrived, MASKER_REFUSAL_STATUS, { refusal: 'answer_too_large', budgetMs }, jsonBytes({ refusal: 'answer_too_large' }));
            answered(req, res, call, arrived, 200, { ...(counts === undefined ? {} : { counts }), budgetMs }, body);
        } catch (error) {
            if (clientGone) return unanswered();
            if (error instanceof MaskerRefused) {
                // The place of a payload off its form; a record's is a field of its type's, which the core's answer says and no line.
                const place = placesOf(error.code, error.issues)?.[0];
                return answered(req, res, call, arrived, MASKER_REFUSAL_STATUS, {
                    refusal: error.code, budgetMs, ...(place === undefined ? {} : { place: placeLogged(place) }), ...(error.asks === null ? {} : { counts: { asks: error.asks } }),
                },
                    jsonBytes({ refusal: error.code, ...(error.asks === null ? {} : { asks: error.asks }), ...(error.issues === null ? {} : { issues: error.issues }) }));
            }
            if (error instanceof MalformedCall) return fail(400, 'malformed_call');
            fail(500, 'internal');
        } finally {
            disarm();
            res.off('close', gone);
        }
    }

    const server = https.createServer({
        key: options.tls.key as string, cert: options.tls.cert as string, ca: options.tls.ca as string, requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.3',
        insecureHTTPParser: false, requireHostHeader: false, headersTimeout: BOUNDS.headersTimeoutMs, requestTimeout: BOUNDS.requestTimeoutMs,
        connectionsCheckingInterval: BOUNDS.checkIntervalMs, keepAliveTimeout: BOUNDS.keepAliveTimeoutMs, maxHeaderSize: BOUNDS.maxHeaderBytes,
    }, (req, res) => {
        serve(req, res).catch(() => write(res, 500, undefined, true));
    });
    server.setTimeout(BOUNDS.socketIdleTimeoutMs);
    server.maxConnections = BOUNDS.maxConnections;
    let peersRefused = 0;
    const peerRefused = (why: 'handshake' | 'not_the_core') => {
        peersRefused += 1;
        logger.process('WARNING', 'masker_peer_refused', { why, peers: peersRefused });
    };
    // What the handshake refused: no certificate, or one of another authority. Its error's text is the peer's and goes nowhere.
    server.on('tlsClientError', () => peerRefused('handshake'));
    // A peer of the authority that is not the core is closed as its connection is made, before a byte of a call is read, on a line that names
    // no certificate's text; serve asks again of each request, so that nothing past a connection's first event rests on its order.
    server.on('secureConnection', (socket: TLSSocket) => {
        if (isCore(socket)) return;
        peerRefused('not_the_core');
        socket.destroy();
    });

    // The keys' sweep, its counts the custody's hook.
    const sweep = custody.startSweeper(options.scheduler, undefined, (dropped) => {
        const { opened, cached } = custody.counts();
        logger.process('INFO', 'masker_keys_swept', { dropped, opened, cached });
    });
    // The documents' sessions idle past their bound end on the schedule too, whatever calls come (calls/sessions.ts).
    const sessionSweep = options.scheduler.repeat(SESSION_SWEEP_EVERY_MS, () => sessions.sweep());

    const closed = () => new Promise<void>((resolve) => {
        const disarm = timer(STOP_GRACE_MS, () => server.closeAllConnections());
        server.close(() => {
            disarm();
            resolve();
        });
        server.closeIdleConnections();
    });

    let closing: Promise<void> | null = null;
    const stop = (why: StopReason): Promise<void> => {
        if (closing !== null) return closing;
        stopping = why;
        check.cancel();
        sweep.stop();
        sessionSweep.cancel();
        closing = closed().then(() => {
            logger.process(why === 'terminated' ? 'NOTICE' : 'CRITICAL', 'masker_stopped', { why, durationMs: since() - started });
            tellStopped(why);
        });
        return closing;
    };

    // A certificate that expires, or that a floor leaves behind, says so on a closed line: the server takes no call from there on, its listener
    // closes and `stopped` resolves, so that a masker that cannot show a valid certificate for a key it holds does not go on. Restarting
    // within the validity window would need a deploy that restarts.
    const check = options.scheduler.repeat(CERTIFICATE_CHECK_EVERY_MS, () => {
        try {
            custody.checkCertificates();
        } catch (error) {
            const uncertified = error instanceof MaskerKeyUncertified ? { use: error.use, ...(error.kid === null ? {} : { kid: error.kid }), reason: error.reason } : {};
            logger.process('ALERT', 'masker_certificates_failed', uncertified);
            void stop('certificates_failed');
        }
    });

    const host = options.host ?? '127.0.0.1';
    try {
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(options.port, host, () => {
                server.off('error', reject);
                resolve();
            });
        });
    } catch (error) {
        check.cancel();
        sweep.stop();
        sessionSweep.cancel();
        throw error;
    }
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : options.port;
    logger.process('INFO', 'masker_started', { env: custody.env, port });
    let edge: StartedEdge | null = null;
    if (options.edge !== undefined) {
        try {
            edge = await startEdgeServer(options.edge, {
                deps: { custody, clock, ner, random, turns, sessions },
                question: { custody, clock, ner: questionNer, random, turns: questionTurns, releasing: options.release !== undefined, releases },
                timer, since, logger,
            });
        } catch (error) {
            await stop('terminated');
            throw error;
        }
    }
    const edgeStarted = edge;
    // A server that stops on its own, its certificates failed, stops its edge with it.
    void stopped.then(() => edgeStarted?.close());
    return {
        url: `https://${host}:${port}`, port, custody, judge: options.judge, stopped, refusals: () => logger.refusals(), edge,
        close: async () => {
            await Promise.all([stop('terminated'), edgeStarted?.close()]);
        },
    };
}
