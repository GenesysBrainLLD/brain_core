// The ingest's worker against a live Postgres (services/core/src/worker/ingestWorker.ts), the models and the embedding through their
// transports' doubles and the masker's derived masking through its own: every write is a page of a version of a document, held for
// its version's stages, each a job the worker claims (the ingest by document). Each lesson holds one rule of the worker's: a
// stage woken by the queue's notification, its end in its transaction; the project read at its start; a refusal that lasts never
// tried again, a failure that may clear tried again after its pause until its attempts are spent, a refusal for a while waited for
// uncounted within its horizon; a lease past its end taken back; the job's deadline ending its calls; a commit whose answer was lost
// never followed by a second; a worker closing, which hands its jobs back; a key's write held at each stage's commit; a stage that
// writes nothing, ended under the write gate and its fence; and the central logger's lines. The time is the suite's -- a clock it sets
// and a timer it fires, never a sleep --, each wait bounded by its test. Needs a server: DATABASE_URL, or the pinned one
// (tools/db-up), as the suites of the repositories.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits, waitsOf } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { TOKEN_ADMITTED_AGAIN_SECONDS_MAX } from '../../../../packages/auth-server/src/index.ts';
import { connectDatabase, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS } from '../http/server.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { embeddingDouble, vectorOf, type EmbeddingAttempt, type EmbeddingOutcome } from '../embedding/testing/transport.ts';
import type { EmbeddingCallOptions, EmbeddingTransport } from '../embedding/transport.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { PART_RECORDS, RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { PART_LEAD_MS } from '../ingest/document/sectionParts.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { passagesAsked } from '../ingest/document/testing/doubles.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { StageStoreFailure, stagedJob } from '../repositories/documentStages.ts';
import { STAGE_RECORD, stageAnswer } from '../ingest/document/testing/stageAnswers.ts';
import {
    claimIngestJobsCounting, holdsIngestJob, INGEST_JOBS_CHANNEL, nextIngestJobDue, readIngestJobUnderApiKey, recoverIngestJobStages, type ClaimedStageJob,
} from '../repositories/ingestJobs.ts';
import {
    derivedMaskAsSent, enqueueIngestJob, enqueueIngestJobUnderApiKey, firstStageOf, NO_RESEAL, resealingMasker, rotatedByHand, stagesMasker, type NewIngestJob,
    UNBOUNDED_PLACES,
} from '../repositories/testing/maskedJob.ts';
import { ACCOUNTS_AT_ONCE } from '../repositories/accountSweep.ts';
import { inTransaction } from '../repositories/postgresError.ts';
import { eraseDocument, erasePerson } from '../repositories/storeErasure.ts';
import { WRITER_PARTS, readWriterLeft, writerOf } from '../repositories/writerRows.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { insertFlow, insertRefreshFamily } from '../repositories/testing/edgeCredentials.ts';
import { answersHeld, answersHeldWithin, held } from '../repositories/testing/held.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { heldRelay } from '../repositories/testing/heldRelay.ts';
import { statementLog } from '../repositories/testing/statementLog.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { MaskerRefused } from '../masker/channel.ts';
import { INGEST_JOB_ATTEMPTS, OAUTH_CODE_LIFETIME_SECONDS } from '../schema/index.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';
import { CHAT_PURPOSES, MODEL_SETTINGS, ModelClient, lineupOf, ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelCallTimedOut, readModelSettings, type EmbeddingsAnswer, type EmbeddingsRequest, requestsOf, type JsonRequests } from '../../../../packages/model-client/src/index.ts';
import { EVERY_MODEL } from '../../../../packages/model-client/src/testing/models.ts';
import { chatAnswer, openaiDouble, openaiError } from '../../../../packages/model-client/src/testing/openaiDouble.ts';
import type { Answer } from '../../../../packages/model-client/src/testing/server.ts';
import {
    ACCOUNT_SWEEP_LOTS, createIngestWorker, INGEST_JOB_DEADLINE_MS, INGEST_JOB_DEFERRAL_LEAST_MS, INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS, INGEST_JOB_DEFERRAL_PAUSE_MS, INGEST_JOB_LEASE_MARGIN_MS,
    INGEST_JOB_DOUBTFUL_DEFERRALS, INGEST_JOB_RETRY_PAUSES_MS, INGEST_JOB_WAIT_HORIZON_LONGEST_MS, INGEST_JOB_WAIT_HORIZON_MS, INGEST_QUEUE_BATCH, INGEST_QUEUE_RETRY_PAUSE_MS, INGEST_QUEUE_SWEEP_INTERVAL_MS, INGEST_WORKER_RELEASE_MS, lasting,
    pauseMs, timeLeftMs, type IngestWorker, type IngestWorkerOptions,
    type JobEnded, type WorkerTimer,
} from './ingestWorker.ts';
import { EMBEDDING_BATCH_TEXTS, EMBEDDING_CONCURRENCY, TextEmbeddingFailed } from '../embedding/factEmbedder.ts';
import { DOUBLE_USAGE, providerDouble, type Outcome, CACHE_ON_NO_FAST, TEST_LINEUP, type Attempt } from '../../../../packages/model-client/src/testing/transport.ts';
import { CORE_PURPOSES } from '../model/ports.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';
import { renderRecords, type DerivedMaskRequest, type TypedField } from '../../../../packages/masker-wire/src/index.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });

function url(): string {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    return u.toString();
}

/** A test that waits on the server or on the worker fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 20_000 };

const T0 = Date.parse('2026-10-20T10:00:00.000Z');
const PERSON = '[PERSON_0123456789abcdef]';

/** The callers of a first stage's passages' vectors and of a third stage's records' vectors (ingestWorker.ts, attempt). */
const PASSAGES = 'PassageEmbedding_';
const RECORDS = 'RecordEmbedding_';

/** A timer the suite fires: each armed timer kept with its delay until the suite fires it or the worker disarms it. */
type ManualTimer = WorkerTimer & {
    /** Fires every timer armed for at most `ms`, in the order armed; how many. */
    fireUpTo(ms: number): number;
    /** The delays of the timers armed and not disarmed. */
    armed(): number[];
    /** The timers armed and not disarmed, each with the order it was armed in: one armed again is another. */
    pending(): Array<{ readonly id: number; readonly ms: number }>;
    /** How many timers were ever armed. */
    armings(): number;
};

function manualTimer(): ManualTimer {
    const timers = new Map<number, { readonly ms: number; readonly fire: () => void }>();
    let next = 0;
    const timer = ((ms: number, fire: () => void) => {
        const id = next++;
        timers.set(id, { ms, fire });
        return () => { timers.delete(id); };
    }) as ManualTimer;
    timer.fireUpTo = (ms: number) => {
        const firing = [...timers.entries()].filter(([, armed]) => armed.ms <= ms);
        for (const [id] of firing) timers.delete(id);
        for (const [, armed] of firing) armed.fire();
        return firing.length;
    };
    timer.armed = () => [...timers.values()].map((armed) => armed.ms);
    timer.pending = () => [...timers.entries()].map(([id, armed]) => ({ id, ms: armed.ms }));
    timer.armings = () => next;
    return timer;
}

let counter = 0;
const hex32 = (n: number) => n.toString(16).padStart(32, '0');

/** A fresh project with its owner and a Space. */
async function project(): Promise<{ projectId: string; clusterId: string; incarnationId: string; owner: string }> {
    const n = ++counter;
    const projectId = `prj_w${n}`;
    const owner = `owner-w${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnationId }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name)
        VALUES (${projectId}, ${owner}, ${`Project ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'Default Space')`;
    return { projectId, clusterId: 'default', incarnationId, owner };
}

/**
 * A write of the project's Space for its owner, the text route's body as the admission parsed it: its page held, its version -- of one
 * page, complete at once -- its first stage queued beside it.
 */
function job(p: { projectId: string; clusterId: string; incarnationId: string; owner: string }, memory: number, content = `Met ${PERSON} yesterday.`): NewIngestJob {
    const n = ++counter;
    return {
        jobId: `job_${hex32(n)}`,
        projectId: p.projectId,
        clusterId: p.clusterId,
        memoryId: hex32(memory),
        subject: p.owner,
        projectIncarnationId: p.incarnationId,
        request: { source: { type: 'text', content, memoryId: hex32(memory), entityAnchors: [PERSON], epoch: 0 } },
        ...operationOf(n),
    };
}

/** An operation of a job the suite writes: a key's digest and a fingerprint of its own, as the route records them. */
function operationOf(n: number): { readonly idempotencyKeyDigest: string; readonly requestFingerprint: string } {
    return { idempotencyKeyDigest: createHash('sha256').update(`key ${n}`).digest('hex'), requestFingerprint: createHash('sha256').update(`request ${n}`).digest('hex') };
}

/** A content of `n` paragraphs, each a passage of its own (services/core/src/ingest/document/cut.ts): a version whose vectors take more than one request. */
const paragraphs = (n: number, word = 'Paragraph'): string => Array.from({ length: n }, (_, i) => `${word} ${i} of ${PERSON}.`).join('\n\n');

/** The first stage's job of a write's version: the job a worker claims for it (maskedJob.ts, firstStageOf). */
const stageOf = (j: Pick<NewIngestJob, 'jobId'>): Promise<string> => firstStageOf(s.db, j.jobId);

/** The stages' jobs of a write's version enqueued so far, in their order. */
async function stagesOf(j: Pick<NewIngestJob, 'jobId'>): Promise<string[]> {
    const [page] = await s.sql<Array<{ document_id: string; document_version: number }>>`SELECT document_id, document_version FROM core.ingest_jobs WHERE job_id = ${j.jobId}`;
    const stages = await s.sql<Array<{ job_id: string }>>`SELECT job_id FROM core.ingest_jobs
        WHERE kind = 'stage' AND document_id = ${page!.document_id} AND document_version = ${page!.document_version} ORDER BY stage`;
    return stages.map((row) => row.job_id);
}

/** The model's answers: a version's later stages answered as the suites answer them (stageAnswers.ts), the brief's call by `brief` where it answers one. */
function answering(brief?: (request: Attempt) => Outcome | undefined) {
    return providerDouble((sent) => (sent.caller.startsWith(BRIEF_CALLER) ? brief?.(sent) : undefined) ?? stageAnswer(sent.caller));
}

/** The vectors' answers: every request embedded, but a first stage's passages', which `passages` answers. */
const embeddingsOf = (passages: (request: EmbeddingAttempt) => EmbeddingOutcome) =>
    embeddingDouble((sent) => (sent.caller.startsWith(PASSAGES) ? passages(sent) : { embed: true }));

/**
 * A worker on its own client, its endings told to the suite; its masker the stages' (stagesMasker), its models the stages' answers; the
 * client as `wrap` hands it on when given, closed with the worker.
 */
async function worker(t: TestContext, given: Partial<IngestWorkerOptions> & { readonly models?: IngestWorkerOptions['models']; readonly wrap?: (database: DatabaseHandle) => DatabaseHandle } = {}) {
    const { wrap, ...options } = given;
    const database = connectDatabase(url(), { max: 4 });
    const endings: JobEnded[] = [];
    const waiting: Array<{ readonly n: number; readonly resolve: () => void }> = [];
    const timer = manualTimer();
    // The worker's clock, and its timer's, which goes forward with it and never back.
    let nowMs = T0;
    let timerMs = 0;
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } }, now: () => nowMs });
    const w = createIngestWorker({ changeOwners: TEST_CHANGE_OWNERS,
        database: wrap === undefined ? database : wrap(database),
        masker: stagesMasker(),
        models: options.models ?? { transport: answering(), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST },
        embeddings: options.embeddings ?? { transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' },
        now: () => nowMs,
        timer,
        timerNow: () => timerMs,
        logger,
        onEnded: (ended) => {
            endings.push(ended);
            for (const each of waiting.splice(0)) {
                if (endings.length >= each.n) each.resolve();
                else waiting.push(each);
            }
        },
        ...options,
    });
    t.after(async () => {
        // The drain's timer is the suite's: fired while the worker closes, so that a job still running is ended.
        let closed = false;
        const closing = w.close({ drainMs: 1 }).catch(() => {}).finally(() => { closed = true; });
        for (let tick = 0; !closed && tick < 400; tick++) {
            timer.fireUpTo(Number.POSITIVE_INFINITY);
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        if (closed) await closing;
        await database.close();
    });
    /** Resolves once `n` attempts in all have ended; bounded by the test. */
    const ended = (n: number) => new Promise<void>((resolve, reject) => {
        if (endings.length >= n) return resolve();
        waiting.push({ n, resolve });
        t.signal.addEventListener('abort', () => reject(new Error(`the test ran out of time waiting for ${n} endings, ${endings.length} told`)), { once: true });
    });
    return {
        worker: w as IngestWorker,
        database: database as DatabaseHandle,
        timer,
        endings,
        /** The lines the worker's logger wrote, parsed, in order, and the logger's refusals. */
        lines,
        logger,
        /** The worker's clock at T0 + `ms`, its timer's gone forward as far. */
        setNow: (ms: number) => { timerMs += Math.max(0, T0 + ms - nowMs); nowMs = T0 + ms; },
        /** The worker's clock set back `ms`, as a clock stepped back is; its timer's where it was. */
        setBack: (ms: number) => { nowMs -= ms; },
        /** Both clocks `ms` forward. */
        advance: (ms: number) => { nowMs += ms; timerMs += ms; },
        ended,
        /** Resolves once `n` attempts in all have ended and freed their places: an attempt frees its place in the turn its end is told. */
        freed: async (n: number) => {
            await ended(n);
            await new Promise<void>((resolve) => { setImmediate(resolve); });
        },
    };
}

/** Empties the queue: the suite's tests share one database, and a job one test leaves queued would be run by another's worker. */
async function emptyQueue(): Promise<void> {
    await s.sql`DELETE FROM core.ingest_jobs`;
}

/** The records of a project's versions, as the suite reads them. */
async function rowsOf(projectId: string): Promise<Array<{ memory_id: string; extracted_fields: unknown; owner_kind: string; owner_id: string; document_id: string }>> {
    return s.sql`SELECT memory_id, extracted_fields, owner_kind, owner_id, document_id FROM core.memories WHERE project_id = ${projectId} ORDER BY memory_id`;
}

/** The passages of a project's versions, as the suite reads them. */
async function passagesOf(projectId: string): Promise<Array<{ document_id: string; ordinal: number; text: string; tags: string[]; embedding: string }>> {
    return s.sql`SELECT p.document_id, p.ordinal, p.text, p.tags, l.embedding::text AS embedding FROM core.passages p
        LEFT JOIN core.passage_lexicon l USING (project_id, document_id, ordinal) WHERE p.project_id = ${projectId} ORDER BY p.document_id, p.ordinal`;
}

async function jobRow(jobId: string) {
    const [row] = await s.sql<Array<{ state: string; attempts: number; deferrals: number; busy_deferrals: number; request: unknown; outcome: unknown; available_at: Date }>>`
        SELECT state, attempts, deferrals, busy_deferrals, request, outcome, available_at FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return row;
}

/** Resolves once `holds` holds, polled on the event loop; bounded by the test. */
async function until(t: TestContext, holds: () => boolean | Promise<boolean>, what: string): Promise<void> {
    while (!(await holds())) {
        if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** The model calls a transport was sent of a stage's caller, by its prefix. */
const callsOf = (transport: { readonly attempts: ReadonlyArray<{ readonly caller: string }> }, caller: string) =>
    transport.attempts.filter((a) => a.caller.startsWith(caller)).length;

/** The vectors' requests of a first stage's passages an embedding double was sent. */
const passageRequests = (embeddings: { readonly requests: ReadonlyArray<{ readonly caller: string }> }) =>
    embeddings.requests.filter((r) => r.caller.startsWith(PASSAGES)).length;

/** A request's vectors as the embedding double gives them: one of each text. */
const embedded = (request: EmbeddingsRequest): EmbeddingsAnswer => ({
    vectors: request.input.map((text) => vectorOf(text, request.dimensions)), usage: { ...DOUBLE_USAGE, output: 0 },
});

/**
 * A vectors' seam whose first stages' requests wait for the suite, each recorded as it arrives with its texts and its signal, rejected as
 * the client rejects when its signal aborts; every other request embedded at once.
 */
function heldEmbeddings() {
    const calls: Array<{ readonly texts: readonly string[]; readonly signal: AbortSignal | undefined; resolve(answer: EmbeddingsAnswer): void; reject(error: unknown): void; readonly request: EmbeddingsRequest }> = [];
    const waiting: Array<{ readonly n: number; readonly resolve: () => void }> = [];
    const transport: EmbeddingTransport = {
        embeddings(request: EmbeddingsRequest, options: EmbeddingCallOptions) {
            if (!options.caller.startsWith(PASSAGES)) return Promise.resolve(embedded(request));
            return new Promise<EmbeddingsAnswer>((resolve, reject) => {
                calls.push({ texts: [...request.input], signal: options.signal, resolve, reject, request });
                options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
                for (const each of waiting.splice(0)) {
                    if (calls.length >= each.n) each.resolve();
                    else waiting.push(each);
                }
            });
        },
    };
    return { transport, calls, arrived: (n: number) => new Promise<void>((resolve) => { if (calls.length >= n) resolve(); else waiting.push({ n, resolve }); }) };
}

/**
 * A vectors' seam whose first stages' requests of a write wait, by the word its content names (`as WORD yesterday`), until the suite opens
 * that word's gate; `answer` given, what an opened request is answered with, the vectors otherwise. Every other request embedded at once.
 */
function gatedEmbeddings(answer?: (word: string) => EmbeddingOutcome | undefined) {
    const gates = new Map<string, { opened: Promise<void>; open: () => void; arrived: number }>();
    const gateOf = (word: string) => {
        let gate = gates.get(word);
        if (gate === undefined) {
            let open!: () => void;
            const opened = new Promise<void>((resolve) => { open = resolve; });
            gate = { opened, open, arrived: 0 };
            gates.set(word, gate);
        }
        return gate;
    };
    const base = embeddingDouble();
    const answered = embeddingDouble((sent) => answer?.(/as (\w+) yesterday/.exec(sent.texts.join('\n'))?.[1] ?? '') ?? { embed: true });
    const transport: EmbeddingTransport = {
        async embeddings(request: EmbeddingsRequest, options: EmbeddingCallOptions) {
            const word = /as (\w+) yesterday/.exec(request.input.join('\n'))?.[1];
            if (word === undefined || !options.caller.startsWith(PASSAGES)) return base.embeddings(request, options);
            const gate = gateOf(word);
            gate.arrived += 1;
            await gate.opened;
            return answered.embeddings(request, options);
        },
    };
    return { transport, gateOf, openAll: () => { for (const gate of gates.values()) gate.open(); } };
}

test('a write\'s first stage is woken by its notification and written: its passage committed and its end written in the stage\'s transaction, each later stage woken by the one before it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await worker(t);
    await w.worker.start();
    // The worker idle before the write comes: its two passes of the start -- its listening in force, then the start's own
    // -- each ended by arming its timer, and no timer fires in this test, so only the notifications bring it the stages.
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    const j = job(p, 1);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(3);
    const stages = await stagesOf(j);
    assert.deepEqual(w.endings, stages.map((jobId) => ({ jobId, attempt: 1, state: 'succeeded', outcome: { written: 1 } })), 'its passage, its brief, its record');
    assert.deepEqual((await passagesOf(p.projectId)).map((r) => [r.text, r.tags]), [[`Met ${PERSON} yesterday.`, [PERSON]]]);
    const rows = await rowsOf(p.projectId);
    assert.deepEqual(rows.map((r) => [r.extracted_fields, r.owner_kind, r.owner_id]), [[{ name: 'the meeting', date: '2024-03-01' }, 'subject', p.owner]]);
    for (const stage of stages) assert.deepEqual([(await jobRow(stage)).state, (await jobRow(stage)).outcome], ['succeeded', { written: 1 }]);
    const page = await jobRow(j.jobId);
    assert.deepEqual([page.state, page.outcome, page.request], ['succeeded', { written: 1 }, null], 'the page ended by its first stage, the content dropped with it');
    assert.deepEqual(w.timer.armed().filter((ms) => ms < 1_000), [], 'no timer stood for the queue');
    // The lines: the listening in force, then each attempt's end -- its job, its document, version and stage, what it came to, its
    // outcome, the pool -- with no trace id, and nothing of the write's content, its project or its subject.
    const [{ document_id: documentId }] = await s.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.ingest_jobs WHERE job_id = ${j.jobId}`;
    assert.deepEqual(w.lines.map(({ timestamp, ...line }) => { void timestamp; return line; }), [
        { severity: 'INFO', message: 'queue_listening', resumed: false },
        ...stages.map((jobId, i) => ({
            severity: 'INFO', message: 'job_attempt_ended', jobId, documentId, version: 1, stage: i + 1, attempt: 1, state: 'succeeded', durationMs: 0, outcome: { written: 1 },
            pool: (w.lines[i + 1] as { pool: unknown }).pool,
        })),
    ]);
    assert.deepEqual(Object.keys((w.lines[1] as { pool: object }).pool), ['held', 'idle', 'waiting', 'letGo']);
    assert.ok(!['Met', PERSON, p.projectId, p.owner].some((text) => JSON.stringify(w.lines).includes(text)), JSON.stringify(w.lines));
    assert.equal(w.logger.refusals().total, 0);
});

test('the embedder\'s hook has its line: a passage\'s vector kept though its text was cut to what one input holds', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    // A table of one passage (cut.ts, TABLE_UNITS) past what one input holds (EMBEDDING_INPUT_BYTES), its text two bytes a character.
    const table = Array.from({ length: 70 }, (_, i) => `Строка ${i} | значение номер ${i} длинное описание без имени | ещё одно значение`).join('\n');
    const w = await worker(t);
    await w.worker.start();
    const j = job(p, 3, `Met ${PERSON} yesterday.\n\n${table}`);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(1);
    assert.deepEqual([w.endings[0]?.jobId, w.endings[0]?.state], [await stageOf(j), 'succeeded']);
    assert.ok(Buffer.byteLength(table) > 8_192 && [...table].length <= 6_000, 'a table of one passage past one input');
    const said = w.lines.filter((line) => line.message === 'embedding_truncated')
        .map(({ timestamp, ...line }) => { void timestamp; return line; });
    assert.deepEqual([...new Set(said.map((line) => JSON.stringify(line)))], [JSON.stringify({ severity: 'NOTICE', message: 'embedding_truncated', purpose: 'document' })]);
    assert.equal(w.logger.refusals().total, 0);
});

test('an attempt\'s line says how long it ran, on the timer\'s own clock, from its claim to its end', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    let advance: (ms: number) => void = () => {};
    const embeddings = embeddingsOf(() => { advance(40); return { embed: true }; });
    const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    advance = w.advance;
    await w.worker.start();
    const j = job(p, 2);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(1);
    const line = w.lines.find((one) => one.message === 'job_attempt_ended');
    assert.deepEqual([line?.jobId, line?.state, line?.durationMs], [await stageOf(j), 'succeeded', 40]);
});

// A third stage whose model answers records that cite no passage of their section: each dropped, never written, and counted
// (records.ts) where the version shows it -- the stage's job's outcome, which its client reads through the job's route, and its
// attempt's line --, beside the records it wrote.
// @lesson -- red when the sections' counts are computed and thrown away (stageThree.ts): the stage's job then ends { written: 1 },
// and its line the same, where { written: 1, recordsDropped: 2 } is asserted.
test('a third stage\'s records that cite no passage of their section are dropped and counted: its job\'s outcome and its attempt\'s line say how many', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = providerDouble((sent) => (sent.caller.startsWith(RECORDS_CALLER)
        ? { text: JSON.stringify({ records: [STAGE_RECORD, { ...STAGE_RECORD, passage: 7 }, { ...STAGE_RECORD, passage: 9 }], passages: [] }) }
        : stageAnswer(sent.caller)));
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await w.worker.start();
    const j = job(p, 48);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(3);
    const [, , records] = await stagesOf(j);
    assert.equal((await rowsOf(p.projectId)).length, 1, 'the control: the record on the version\'s passage written, the two others not');
    const row = await jobRow(records!);
    assert.deepEqual([row.state, row.outcome], ['succeeded', { written: 1, recordsDropped: 2 }], 'its job: the record written, the two dropped');
    const line = w.lines.find((one) => one.message === 'job_attempt_ended' && one.jobId === records);
    assert.deepEqual([line?.state, line?.outcome], ['succeeded', { written: 1, recordsDropped: 2 }], 'its line the same');
    assert.equal(w.logger.refusals().total, 0, 'a line the logger took whole');
});

test('a stage whose project is gone, or another incarnation, is abandoned when it starts, no vector or model asked; one whose project takes no writes is the kernel\'s to refuse, at its commit', WAITS, async (t) => {
    await emptyQueue();
    const gone = await project();
    const replaced = await project();
    const suspended = await project();
    const jobs = [job(gone, 2), job(replaced, 3), job(suspended, 4)];
    for (const j of jobs) await enqueueIngestJob(s.db, j, new Date(T0));
    const stages = await Promise.all(jobs.map(stageOf));
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${gone.projectId}`;
    await s.sql`UPDATE core.projects SET incarnation_id = gen_random_uuid() WHERE project_id = ${replaced.projectId}`;
    await s.sql`UPDATE core.projects SET status = 'suspended' WHERE project_id = ${suspended.projectId}`;
    const transport = answering();
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    await w.ended(3);
    const reasons = new Map(w.endings.map((e) => [e.jobId, [e.state, e.outcome]]));
    assert.deepEqual(reasons.get(stages[0]!), ['abandoned', { reason: 'project_gone' }]);
    assert.deepEqual(reasons.get(stages[1]!), ['abandoned', { reason: 'project_replaced' }]);
    // Whether a project takes writes is decided once, by the kernel, at the commit: its refusal lasts.
    assert.deepEqual(reasons.get(stages[2]!), ['refused', { reason: 'project_not_active' }]);
    assert.equal(embeddings.requests.length, 1, 'the suspended project\'s passages\' vectors, paid before the refusal');
    assert.ok(embeddings.requests.every((r) => r.caller === `${PASSAGES}${suspended.projectId}`), `no vector asked for the other two: ${embeddings.requests.map((r) => r.caller)}`);
    assert.equal(transport.attempts.length, 0, 'no model asked: no stage of theirs came after the first');
    for (const [i, state] of ['abandoned', 'abandoned', 'refused'].entries()) {
        const row = await jobRow(stages[i]!);
        assert.deepEqual([row.state, row.attempts], [state, 1], 'never tried again');
    }
});

// @lesson -- red with the claim reading no Space's mark (repositories/ingestJobs.ts, claimIngestJobsCounting, space_live_now; ingestWorker.ts,
// attempt): a stage of a Space marked deleted ran, its passages' vectors asked with the deleted Space's text, before its commit refused it.
test('a stage of a Space marked deleted since its write is refused when it starts, space_not_found, no vector or model asked, never tried again', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const jobs = [job(p, 5), job(p, 6)];
    for (const j of jobs) await enqueueIngestJob(s.db, j, new Date(T0));
    const stages = await Promise.all(jobs.map(stageOf));
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${p.projectId} AND cluster_id = ${p.clusterId}`;
    const transport = answering();
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    await w.ended(2);
    const reasons = new Map(w.endings.map((e) => [e.jobId, [e.state, e.outcome]]));
    for (const stage of stages) assert.deepEqual(reasons.get(stage!), ['refused', { reason: 'space_not_found' }]);
    assert.deepEqual([embeddings.requests.length, transport.attempts.length], [0, 0], 'no vector and no model asked');
    for (const stage of stages) {
        const row = await jobRow(stage!);
        assert.deepEqual([row.state, row.attempts], ['refused', 1], 'never tried again');
    }
});

test('a quota refuses the call for a while: the stage goes back, its attempt not counted, available once the answer\'s wait has passed, and runs then', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    let quota = true;
    const embeddings = embeddingsOf(() => (quota ? { defer: 120_000 } : { embed: true }));
    const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const j = job(p, 41);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state: 'deferred', outcome: { failure: 'ModelCallDeferred', code: 'insufficient_quota' } });
    // @lesson -- the quota's refusal counted as an attempt: three quotas in a row end the job, its attempts spent on a wait.
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime()], ['queued', 0, 1, T0 + 120_000], 'back in the queue, uncounted, at the answer\'s wait');
    const line = w.lines.find((one) => one.message === 'job_attempt_ended');
    assert.deepEqual([line?.severity, line?.state], ['NOTICE', 'deferred']);
    // Not before its wait; then claimed again, the same attempt's number, and answered.
    quota = false;
    w.setNow(119_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(w.endings.length, 1, 'not before the wait');
    w.setNow(120_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await w.ended(2);
    assert.deepEqual([w.endings[1]?.jobId, w.endings[1]?.attempt, w.endings[1]?.state], [stage, 1, 'succeeded']);
});

// @lesson -- the deferral's floor removed: a quota whose answer said retry-after 0 puts the job back available in the same
// instant, for the next pass to claim at once and meet the quota again.
test('a quota whose answer said to wait nothing is waited INGEST_JOB_DEFERRAL_LEAST_MS, the least a deferral waits', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await worker(t, { embeddings: { transport: embeddingsOf(() => ({ defer: 0 })), embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const j = job(p, 46);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(1);
    assert.equal(w.endings[0]?.state, 'deferred');
    const row = await jobRow(await stageOf(j));
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime()], ['queued', 0, 1, T0 + INGEST_JOB_DEFERRAL_LEAST_MS]);
    assert.equal(INGEST_JOB_DEFERRAL_LEAST_MS, 1_000);
});

// @lesson -- red with the turn's pointer left out of the worker's claims (ingestWorker.ts, pass, turnAfter): each claim walks from the first
// project again, and the first's queue is served whole before the second's first job.
test('the worker carries its turn from one claim to the next: one place, two projects of three writes each, the second project\'s first stage the second job it runs', WAITS, async (t) => {
    await emptyQueue();
    const [p, q] = [await project(), await project()];
    for (const [i, each] of [p, q].entries()) for (let k = 0; k < 3; k += 1) await enqueueIngestJob(s.db, job(each, 4_800 + 10 * i + k), new Date(T0));
    const w = await worker(t, { concurrency: 1 });
    await w.worker.start();
    await w.ended(2);
    const projectOf = async (jobId: string) => (await s.sql<Array<{ project_id: string }>>`SELECT project_id FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]?.project_id;
    const served = [await projectOf(w.endings[0]!.jobId), await projectOf(w.endings[1]!.jobId)];
    assert.deepEqual([...served].sort(), [p.projectId, q.projectId].sort(), 'one of each project');
});

// @lesson -- red with a busy masker's refusal retried as any other failure, put off as a quota is, or at a pause that does not grow (ingestWorker.ts,
// failed, maskerBusy, pauseMs): its jobs' attempts spent, each failed once refused INGEST_JOB_ATTEMPTS times; or each put off minutes while the
// masker gives its turns back in seconds; or a masker that stays full has each stage's paid model calls asked again every second.
test('a busy masker defers its jobs from a retry\'s first pause, doubled at each deferral, their attempts not counted: refused busy more times than a job has attempts, its stage runs once the masker is free', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const masker = stagesMasker();
    let busy = INGEST_JOB_ATTEMPTS + 1;
    const w = await worker(t, { masker: { ...masker, async derivedMask(request) {
        if (busy === 0) return masker.derivedMask(request);
        busy -= 1;
        throw new MaskerRefused('masker_busy');
    } } });
    await w.worker.start();
    await enqueueIngestJob(s.db, job(p, 4700), new Date(T0));
    await w.ended(2);
    assert.deepEqual(w.endings.map((e) => e.state), ['succeeded', 'deferred'], 'its first stage, then its second refused busy');
    const second = w.endings[1]!.jobId;
    let at = 0;
    for (let refusal = 1; refusal <= INGEST_JOB_ATTEMPTS + 1; refusal += 1) {
        // A retry's first pause, a second, as the masker's turns come back when its calls end, doubled at each deferral before.
        const pause = INGEST_JOB_RETRY_PAUSES_MS[0]! * 2 ** (refusal - 1);
        const row = await jobRow(second);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime() - T0 - at], ['queued', 0, refusal, pause], `refusal ${refusal}: uncounted, after its pause`);
        assert.deepEqual(w.endings.at(-1), { jobId: second, attempt: 1, state: 'deferred', outcome: { failure: 'MaskerRefused' } });
        at += pause;
        w.setNow(at);
        await endedFiring(t, w, refusal + 2);
    }
    assert.deepEqual([w.endings[INGEST_JOB_ATTEMPTS + 2]?.jobId, w.endings[INGEST_JOB_ATTEMPTS + 2]?.attempt, w.endings[INGEST_JOB_ATTEMPTS + 2]?.state], [second, 1, 'succeeded'],
        'run at its first attempt once the masker is free');
    // While the masker stays full, longer each time, a quota's longest at most.
    assert.deepEqual([0, 11, 12, 40].map((n) => pauseMs(INGEST_JOB_RETRY_PAUSES_MS[0]!, n)), [INGEST_JOB_RETRY_PAUSES_MS[0], 2_048_000, INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS,
        INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS]);
});

// A stage's second attempts, in order: refused busy by its masker four times, its brief's call then deferred by a quota that said no wait, then busy
// once more, then served. @lesson -- red with the two pauses doubled on one count (ingestWorker.ts, pauseMs's callers; repositories/ingestJobs.ts,
// busy_deferrals): the quota put off an hour after the masker's four refusals, not five minutes, and the masker's next pause lengthened by the quota.
test('a busy masker\'s deferrals and a quota\'s each double on their own count: four busy, then a quota with no wait, five minutes; then busy again, its fifth pause', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const masker = stagesMasker();
    let briefs = 0;
    let maskings = 0;
    const w = await worker(t, {
        models: { transport: answering(() => { briefs += 1; return briefs === 5 ? { defer: null } : undefined; }), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST },
        masker: { ...masker, async derivedMask(request) {
            maskings += 1;
            if (maskings <= 5) throw new MaskerRefused('masker_busy');
            return masker.derivedMask(request);
        } },
    });
    await w.worker.start();
    await enqueueIngestJob(s.db, job(p, 4720), new Date(T0));
    await w.ended(2);
    const second = w.endings[1]!.jobId;
    const busy = (n: number) => ({ outcome: { failure: 'MaskerRefused' }, pause: INGEST_JOB_RETRY_PAUSES_MS[0]! * 2 ** n });
    const steps = [busy(0), busy(1), busy(2), busy(3), { outcome: QUOTA, pause: INGEST_JOB_DEFERRAL_PAUSE_MS }, busy(4)];
    let at = 0;
    for (const [n, step] of steps.entries()) {
        const row = await jobRow(second);
        const busied = steps.slice(0, n + 1).filter((one) => one.outcome !== QUOTA).length;
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.busy_deferrals, row.available_at.getTime() - T0 - at], ['queued', 0, n + 1, busied, step.pause],
            `deferral ${n + 1}: after its own kind's pause`);
        assert.deepEqual(w.endings.at(-1), { jobId: second, attempt: 1, state: 'deferred', outcome: step.outcome });
        at += step.pause;
        w.setNow(at);
        await endedFiring(t, w, n + 3);
    }
    assert.deepEqual([w.endings[steps.length + 1]?.jobId, w.endings[steps.length + 1]?.state], [second, 'succeeded'], 'run once the masker is free');
});

/**
 * A masker of `places()` places whose derived maskings are held until the lesson lets each go, in their order: how many it holds now and held at
 * once at the most, and the later stages the queue's rows hold running, which a lesson reads while they are held.
 */
function placesMasker(places: () => number | null) {
    const masker = stagesMasker();
    const held: Array<() => void> = [];
    let most = 0;
    return {
        held, most: () => most,
        channel: { ...masker, places, async derivedMask(request: DerivedMaskRequest) {
            await new Promise<void>((resolve) => { held.push(resolve); most = Math.max(most, held.length); });
            return masker.derivedMask(request);
        } },
        laterRunning: async () => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'stage' AND stage >= 2 AND state = 'running'`)[0]!.n,
    };
}

// @lesson -- red with the worker's claim of later stages held to its own places alone (ingestWorker.ts, pass, the masker's places): its twenty
// places claim every later stage due, each pays its model's calls, and the masker, past its places, refuses busy those it then masks.
test('the worker claims no more later stages at once than the places the masker declared, each holding one from its claim to its end: the others\' model calls wait in the queue, unpaid', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const masker = placesMasker(() => 2);
    const w = await worker(t, { masker: masker.channel, models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    for (let k = 0; k < 5; k += 1) await enqueueIngestJob(s.db, job(p, 5_100 + k), new Date(T0));
    await w.worker.start();
    await until(t, () => masker.held.length === 2, 'two maskings held');
    await until(t, async () => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE kind = 'stage' AND stage = 2 AND state = 'queued'`).length === 3, 'the first stages done');
    assert.deepEqual([await masker.laterRunning(), callsOf(transport, BRIEF_CALLER)], [2, 2], 'two later stages running, their briefs paid; three queued, theirs not');
    while (w.endings.filter((e) => e.state === 'succeeded').length < 15) {
        masker.held.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 5));
        assert.ok(await masker.laterRunning() <= 2, 'never more than its places');
    }
    assert.deepEqual([masker.most(), callsOf(transport, BRIEF_CALLER), w.endings.every((e) => e.state === 'succeeded')], [2, 5, true], 'each brief paid once, no refusal');
});

// @lesson -- red with a masker that declared no places read as none to hold to (ingestWorker.ts, pass, one before any declaration): the worker's
// places claim every later stage due before the masker said how many it serves.
test('before the masker declares its places the worker claims one later stage at a time; a masker whose places shrink is held to them as its calls end', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    let places: number | null = null;
    const masker = placesMasker(() => places);
    const w = await worker(t, { masker: masker.channel });
    for (let k = 0; k < 4; k += 1) await enqueueIngestJob(s.db, job(p, 5_200 + k), new Date(T0));
    await w.worker.start();
    await until(t, () => masker.held.length === 1, 'one masking held');
    await until(t, async () => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE kind = 'stage' AND stage = 2 AND state = 'queued'`).length === 3, 'the first stages done');
    assert.equal(await masker.laterRunning(), 1, 'none declared: one');
    places = 3;
    masker.held.shift()!();
    await until(t, () => masker.held.length === 3, 'three maskings held once three are declared');
    places = 1;
    for (let released = 0; released < 2; released += 1) {
        masker.held.shift()!();
        await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal(masker.held.length, 2 - released, 'none claimed while those in flight fill its fewer places');
    }
    masker.held.shift()!();
    await until(t, () => masker.held.length === 1, 'one claimed once its one place is free');
    while (w.endings.filter((e) => e.state === 'succeeded').length < 12) {
        masker.held.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 5));
        assert.ok(await masker.laterRunning() <= 1, 'never more than its one place');
    }
});

// @lesson -- red with a first stage held to the masker's places (ingestWorker.ts, pass, a later stage's place): its passages' vectors take no turn of
// the masker's, and a masker of one place would run the worker's first stages one at a time.
test('a first stage holds no place of the masker\'s: three first stages run at once beside a masker of one place', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const inner = embeddingDouble();
    const held: Array<() => void> = [];
    const embeddings = { ...inner, async embeddings(...args: Parameters<typeof inner.embeddings>) {
        if (args[1].caller.startsWith(PASSAGES)) await new Promise<void>((resolve) => { held.push(resolve); });
        return inner.embeddings(...args);
    } };
    const w = await worker(t, { masker: { ...stagesMasker(), places: () => 1 }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    for (let k = 0; k < 3; k += 1) await enqueueIngestJob(s.db, job(p, 5_300 + k), new Date(T0));
    await w.worker.start();
    await until(t, () => held.length === 3, 'three first stages\' vectors asked at once');
    for (const go of held.splice(0)) go();
    await until(t, () => w.endings.filter((e) => e.state === 'succeeded').length >= 3, 'the first stages done');
});

// @lesson -- red with a first stage in flight counted among the masker's places (ingestWorker.ts, start, masking): it would take the masker's one place,
// and a later stage due would wait for a first stage's end, the masker idle.
test('a first stage in flight holds no place of the masker\'s: a later stage takes its one place while another write\'s first stage still asks for its vectors', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const masker = placesMasker(() => 1);
    const inner = embeddingDouble();
    const vectors: Array<() => void> = [];
    const embeddings = { ...inner, async embeddings(...args: Parameters<typeof inner.embeddings>) {
        if (args[1].caller.startsWith(PASSAGES)) await new Promise<void>((resolve) => { vectors.push(resolve); });
        return inner.embeddings(...args);
    } };
    const w = await worker(t, { masker: masker.channel, concurrency: 3, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await enqueueIngestJob(s.db, job(p, 5_900), new Date(T0));
    await w.worker.start();
    await until(t, () => vectors.length === 1, 'the first write\'s first stage asking for its vectors');
    await enqueueIngestJob(s.db, job(p, 5_901), new Date(T0));
    await until(t, () => vectors.length === 2, 'the second write\'s first stage asking for its vectors');
    vectors.splice(1, 1)[0]!();
    await until(t, () => masker.held.length === 1, 'the second write\'s later stage holding the masker\'s place');
    assert.equal(vectors.length, 1, 'the first write\'s first stage still in flight');
    vectors.shift()!();
    while (w.endings.filter((e) => e.state === 'succeeded').length < 6) {
        masker.held.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await w.worker.close({ drainMs: 1 });
});

/** A declared type of `p`'s catalog, and a typed write of one record of it, the text route's body as the admission parsed it: no model and no masker in its later stages. */
async function typedJob(p: { projectId: string; clusterId: string; incarnationId: string; owner: string }, memory: number): Promise<NewIngestJob> {
    const typeId = `typ_${hex32(memory).slice(8)}`;
    const fields: readonly TypedField[] = [{ name: 'berth', type: 'string', required: true }, { name: 'status', type: 'string', required: true }];
    await s.sql`INSERT INTO core.record_types (project_id, type_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES (${p.projectId}, ${typeId}, ${`survey_${memory}`}, 1, 'declared', 'An item of a survey.',
            ${s.sql.json(fields.map((f) => ({ name: f.name, type: f.type, required: f.required, description: `The ${f.name}.` })))}, ${s.sql.json(['berth'])}, 'state',
            ${s.sql.json([['berth']])})`;
    const records = [{ berth: 'Berth 1', status: 'open' }];
    const rendered = renderRecords(`survey_${memory}`, records, fields);
    const plain = job(p, memory, rendered.text);
    return { ...plain, request: { ...plain.request, typed: { type: { id: typeId, version: 1 }, records, at: rendered.starts, macs: records.map(() => 'm'.repeat(43)) } } };
}

// @lesson -- red with a typed write's later stages left out of the masker's places (ingestWorker.ts, pass, a later stage's place), as asking it nothing:
// a typed write's third stage in flight would leave the place free, and another write's later stage would be claimed beside it.
test('a typed write\'s later stage holds a place of the masker\'s as any later stage: with one place, another write\'s later stage waits for its end', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const masker = placesMasker(() => 1);
    const inner = embeddingDouble();
    const records: Array<() => void> = [];
    const embeddings = { ...inner, async embeddings(...args: Parameters<typeof inner.embeddings>) {
        if (args[1].caller.startsWith('RecordEmbedding') && records.length === 0) await new Promise<void>((resolve) => { records.push(resolve); });
        return inner.embeddings(...args);
    } };
    const w = await worker(t, { masker: masker.channel, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await enqueueIngestJob(s.db, await typedJob(p, 6_000), new Date(T0));
    await w.worker.start();
    await until(t, () => records.length === 1, 'the typed write\'s third stage asking for its records\' vectors');
    const other = job(p, 6_001);
    await enqueueIngestJob(s.db, other, new Date(T0));
    // The other write's own second stage, by its page's document: queued once its first stage is done.
    await until(t, async () => (await s.sql`SELECT 1 FROM core.ingest_jobs AS q WHERE q.kind = 'stage' AND q.stage = 2 AND q.state = 'queued'
        AND q.document_id = (SELECT j.document_id FROM core.ingest_jobs AS j WHERE j.job_id = ${other.jobId})`).length === 1, 'the other write\'s first stage done');
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual([await masker.laterRunning(), masker.held.length], [1, 0], 'the typed write\'s third stage holds the one place: the other\'s later stage queued');
    records[0]!();
    await until(t, () => masker.held.length === 1, 'the other write\'s later stage claimed once the place is free');
    while (w.endings.filter((e) => e.state === 'succeeded').length < 6) {
        masker.held.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await w.worker.close({ drainMs: 1 });
});

// @lesson -- red with no claim while later stages hold every place the masker declared, or the one before it declared any (ingestWorker.ts, pass, first
// stages alone past the places): a masker that hangs, or a worker that starts while it does, keeps every project's first stage waiting for its deadline.
for (const declared of [1, null]) {
    test(`later stages holding ${declared === null ? 'the one place before the masker declared any' : 'every place the masker declared'}, the worker still claims and runs first stages; their later stages wait for a place`, WAITS, async (t) => {
        await emptyQueue();
        const p = await project();
        const masker = placesMasker(() => declared);
        const w = await worker(t, { masker: masker.channel });
        await enqueueIngestJob(s.db, job(p, declared === null ? 5_500 : 5_400), new Date(T0));
        await w.worker.start();
        await until(t, () => masker.held.length === 1, 'a later stage holding the place, its masking held');
        for (let k = 1; k <= 3; k += 1) await enqueueIngestJob(s.db, job(p, (declared === null ? 5_500 : 5_400) + k), new Date(T0));
        await until(t, async () => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE kind = 'stage' AND stage = 2 AND state = 'queued'`).length === 3,
            'the three first stages run past the place held, their second stages waiting');
        assert.deepEqual([masker.held.length, await masker.laterRunning()], [1, 1], 'no later stage past the place');
        // A later stage waiting for the masker's place is no job another transaction holds: no pause armed to look again for it.
        assert.ok(!w.timer.armed().some((ms) => ms <= INGEST_QUEUE_RETRY_PAUSE_MS), `armed ${JSON.stringify(w.timer.armed())}`);
        while (w.endings.filter((e) => e.state === 'succeeded').length < 12) {
            masker.held.shift()?.();
            await new Promise((resolve) => setTimeout(resolve, 5));
            assert.ok(await masker.laterRunning() <= 1, 'never more than its one place');
        }
        await w.worker.close({ drainMs: 1 });
    });
}

// @lesson -- red with later stages claimed to the worker's whole room where the masker declares as many places or more (ingestWorker.ts, pass, the
// place kept for first stages): a masker that hangs then holds every place of the worker's, and a project's first stage waits for a later one's deadline.
test('a masker declaring more places than the worker has: later stages hold all of the worker\'s places but one, where a first stage that comes still runs', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const masker = placesMasker(() => 5);
    const w = await worker(t, { masker: masker.channel, concurrency: 3 });
    const queuedLater = async () => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE kind = 'stage' AND stage = 2 AND state = 'queued'`).length;
    for (let k = 0; k < 3; k += 1) await enqueueIngestJob(s.db, job(p, 5_600 + k), new Date(T0));
    await w.worker.start();
    await until(t, async () => masker.held.length === 2 && await queuedLater() === 1, 'two later stages holding their maskings, the third\'s waiting');
    await enqueueIngestJob(s.db, job(p, 5_603), new Date(T0));
    await until(t, async () => await queuedLater() === 2, 'the fourth\'s first stage run in the place kept');
    assert.deepEqual([masker.held.length, masker.most(), await masker.laterRunning()], [2, 2, 2], 'no later stage in the place kept');
    while (w.endings.filter((e) => e.state === 'succeeded').length < 12) {
        masker.held.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 5));
        assert.ok(await masker.laterRunning() <= 2, 'never in the place kept');
    }
    await w.worker.close({ drainMs: 1 });
});

/** Fresh projects in the order of their ids, which is the turn's. */
async function projectsInTurn(n: number): Promise<Array<Awaited<ReturnType<typeof project>>>> {
    const made = [];
    for (let k = 0; k < n; k += 1) made.push(await project());
    return made.sort((one, other) => (one.projectId < other.projectId ? -1 : 1));
}

/** The projects of the jobs of `stages` in the order the worker ended them. */
async function projectsEnded(w: { readonly endings: readonly JobEnded[] }, stages: 'first' | 'later'): Promise<string[]> {
    const rows = await s.sql<Array<{ job_id: string; project_id: string }>>`SELECT job_id, project_id FROM core.ingest_jobs
        WHERE kind = 'stage' AND ${stages === 'first' ? s.sql`stage = 1` : s.sql`stage >= 2`}`;
    const projectOf = new Map(rows.map((row) => [row.job_id, row.project_id]));
    return w.endings.filter((e) => projectOf.has(e.jobId)).map((e) => projectOf.get(e.jobId)!);
}

// @lesson -- red with one turn for both kinds of claim (ingestWorker.ts, pass, turnAfter): a claim of first stages that walks no project sends the
// turn back to the first project, whose later stages then all pass before another project's.
test('a claim of first stages alone leaves the later stages\' turn where it was: a masker of one place, a project of four writes before a project of one, the second\'s two later stages among the first four', WAITS, async (t) => {
    await emptyQueue();
    const [p, q] = await projectsInTurn(2);
    const masker = placesMasker(() => 1);
    const w = await worker(t, { masker: masker.channel, concurrency: 3 });
    for (let k = 0; k < 4; k += 1) await enqueueIngestJob(s.db, job(p!, 5_700 + k), new Date(T0));
    await enqueueIngestJob(s.db, job(q!, 5_710), new Date(T0));
    await w.worker.start();
    await until(t, async () => masker.held.length === 1 && (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE kind = 'stage' AND stage = 1 AND state <> 'succeeded'`).length === 0,
        'every first stage done, a later stage holding the place');
    while (w.endings.filter((e) => e.state === 'succeeded').length < 15) {
        masker.held.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const later = await projectsEnded(w, 'later');
    assert.equal(later.slice(0, 4).filter((id) => id === q!.projectId).length, 2, `the later stages' projects in their order: ${later.join(' ')}`);
    await w.worker.close({ drainMs: 1 });
});

// @lesson -- red with a claim of first stages alone walking from the turn of every stage (ingestWorker.ts, pass, turnAfter): while a later stage holds the
// masker's place, that turn stands still, and each such claim serves the project after it first, all its first stages before another project's one.
test('while a later stage holds the masker\'s one place, the claims of first stages alone keep a turn of their own: a project of one write has its first stage run second, behind a project of four', WAITS, async (t) => {
    await emptyQueue();
    const [a, b, c] = await projectsInTurn(3);
    const masker = placesMasker(() => 1);
    const inner = embeddingDouble();
    const vectors: Array<() => void> = [];
    const embeddings = { ...inner, async embeddings(...args: Parameters<typeof inner.embeddings>) {
        if (args[1].caller.startsWith(PASSAGES)) await new Promise<void>((resolve) => { vectors.push(resolve); });
        return inner.embeddings(...args);
    } };
    const w = await worker(t, { masker: masker.channel, concurrency: 2, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await enqueueIngestJob(s.db, job(c!, 5_800), new Date(T0));
    await w.worker.start();
    await until(t, () => { vectors.shift()?.(); return masker.held.length === 1; }, 'the last project\'s later stage holding the place');
    for (let k = 0; k < 4; k += 1) await enqueueIngestJob(s.db, job(a!, 5_801 + k), new Date(T0));
    await enqueueIngestJob(s.db, job(b!, 5_810), new Date(T0));
    // One first stage at a time, in the one place the later stage leaves, each let go once it asks for its vectors.
    await until(t, async () => { vectors.shift()?.(); return (await projectsEnded(w, 'first')).length === 6; }, 'the six first stages done');
    const first = (await projectsEnded(w, 'first')).slice(1);
    assert.deepEqual(first.slice(0, 2), [a!.projectId, b!.projectId], `the first stages' projects in their order: ${first.join(' ')}`);
    while (w.endings.filter((e) => e.state === 'succeeded').length < 18) {
        masker.held.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await w.worker.close({ drainMs: 1 });
});

// @lesson -- red where a quota the job's deadline overtakes is read as the deadline's: the attempt counts, and on the job's last
// one the job fails for good, its quota lost. Read as the quota's, an attempt that meets a quota and then its deadline goes back
// uncounted, and the horizon bounds how long its deadlines may be spent as a quota's wait.
test('a quota a stage\'s request met before the job\'s deadline overtook its other request is the attempt\'s: the stage deferred, its attempt not counted, at the quota\'s wait', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    // A version of 129 passages, its vectors in two requests: the first, of 128 texts, meets a quota; then the job's deadline ends the second.
    let deadline: () => void = () => {};
    const embeddings = embeddingsOf((sent) => {
        if (sent.texts.length < EMBEDDING_BATCH_TEXTS) return { hang: 'until-aborted' };
        setImmediate(() => setImmediate(deadline));
        return { defer: 120_000 };
    });
    const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' }, jobDeadlineMs: 5 });
    deadline = () => { w.timer.fireUpTo(5); };
    await w.worker.start();
    const j = job(p, 47, paragraphs(EMBEDDING_BATCH_TEXTS + 1));
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await w.ended(1);
    // The quota came first, and the deadline ended the wait for the other request: the quota decides, as one met alone would.
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state: 'deferred', outcome: { failure: 'ModelCallDeferred', code: 'insufficient_quota' } });
    assert.deepEqual(embeddings.requests.filter((r) => r.caller.startsWith(PASSAGES)).map((r) => r.texts.length), [EMBEDDING_BATCH_TEXTS, 1], 'the passages in two requests');
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime()], ['queued', 0, 1, T0 + 120_000]);
});

// @lesson -- red where the queue ignores a retry's wait: a 429 whose retry-after passes what the client waits inside one call ends
// the call, its wait handed back, and the queue claims the job again a second and three seconds after, each attempt meeting the
// same limit, then fails it for good.
test('a retry whose answer said to wait longer than the client waits leaves the stage available at that wait: the passages\' vectors\', its attempt counted; the brief\'s, whose call the provider never took, not', WAITS, async (t) => {
    for (const [where, memory, at, state, attempts] of [['the brief', 48, 1, 'deferred', 0], ['the vectors', 49, 0, 'retried', 1]] as const) {
        await emptyQueue();
        const p = await project();
        let limited = true;
        const models = answering(() => (where === 'the brief' && limited ? { limited: 120_000 } : undefined));
        const embeddings = embeddingsOf(() => (where === 'the vectors' && limited ? { limited: 120_000 } : { embed: true }));
        const w = await worker(t, { models: { transport: models, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
        await w.worker.start();
        const j = job(p, memory);
        await enqueueIngestJob(s.db, j, new Date(T0));
        // The stage that meets the limit: the first, of the vectors; the second, of the brief, once the first has committed.
        await w.ended(at + 1);
        const stage = (await stagesOf(j))[at]!;
        assert.deepEqual(w.endings[at], { jobId: stage, attempt: 1, state, outcome: { failure: 'ModelCallRetryable', code: 'rate_limit_exceeded' } }, where);
        const row = await jobRow(stage);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime()], ['queued', attempts, 1 - attempts, T0 + 120_000], `${where}: at the answer's wait`);
        // Not a millisecond before its wait: the pass then claims nothing and arms the timer for the millisecond left.
        await until(t, () => w.timer.armed().includes(120_000), `${where}: a timer armed for the answer's wait`);
        w.setNow(119_999);
        w.timer.fireUpTo(120_000);
        await until(t, () => w.timer.armed().includes(1), `${where}: nothing claimed a millisecond before the wait`);
        assert.equal(w.endings.length, at + 1, `${where}: not before the wait`);
        // At its wait, its next attempt, answered.
        limited = false;
        w.setNow(120_000);
        w.timer.fireUpTo(1);
        await w.ended(at + 2);
        assert.deepEqual([w.endings[at + 1]?.jobId, w.endings[at + 1]?.attempt, w.endings[at + 1]?.state], [stage, attempts + 1, 'succeeded'], where);
        await w.worker.close({ drainMs: 1 });
    }
});

// @lesson -- red where an embeddings request's refusals are read as a lasting refusal alone: a quota becomes a vector missing, and
// the job is tried again with its attempt counted.
// @lesson -- red where a stage's end leaves out the page its client polls: the stage fails for good and the page stays held, queued
// to its client for good.
test('an embeddings request that did not answer reaches the queue as a model call does: a quota defers the stage, uncounted, at the answer\'s wait, its page held for it; a stop and a configuration refusal fail it at its first attempt, and its page with it', WAITS, async (t) => {
    const cases = [
        [{ defer: 120_000 }, 'deferred', { failure: 'ModelCallDeferred', code: 'insufficient_quota' }, ['queued', 0, 1], 52],
        [{ stop: '403: the tenant is being erased' }, 'failed', { failure: 'ModelCallStopped', code: 'tenant_offboarded' }, ['failed', 1, 0], 53],
        [{ misconfigured: '401: the key refused' }, 'failed', { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' }, ['failed', 1, 0], 54],
    ] as const;
    for (const [outcome, state, failure, counts, memory] of cases) {
        await emptyQueue();
        const p = await project();
        const w = await worker(t, { embeddings: { transport: embeddingsOf(() => outcome), embeddingModelName: 'text-embedding-3-large' } });
        await w.worker.start();
        const j = job(p, memory);
        await enqueueIngestJob(s.db, j, new Date(T0));
        const stage = await stageOf(j);
        await w.ended(1);
        assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state, outcome: failure }, state);
        const row = await jobRow(stage);
        assert.deepEqual([row.state, row.attempts, row.deferrals], counts, state);
        if (state === 'deferred') assert.equal(row.available_at.getTime(), T0 + 120_000, 'at the answer\'s wait');
        const page = await jobRow(j.jobId);
        assert.deepEqual([page.state, page.outcome], state === 'deferred' ? ['held', null] : ['failed', failure], `${state}: the page its client polls`);
        await w.worker.close({ drainMs: 1 });
    }
});

// @lesson -- red where the first failure in time decides: a family's larger request meets a 503 and its other a stop or a quota,
// the retry ends first, and the job is tried again with its attempt counted, where the stop fails it and the quota defers it.
test('a stage whose requests fail differently ends as the most binding of them says: a retry beside a stop fails the stage at its first attempt, beside a quota defers it uncounted at the quota\'s wait', WAITS, async (t) => {
    // A version of 129 passages, its vectors in two requests: the one of 128 texts meets a 503, the one of 1 the stop or the quota.
    const cases = [
        [{ stop: '403: the tenant is being erased' }, 'failed', { failure: 'ModelCallStopped', code: 'tenant_offboarded' }, ['failed', 1, 0], 55],
        [{ defer: 120_000 }, 'deferred', { failure: 'ModelCallDeferred', code: 'insufficient_quota' }, ['queued', 0, 1], 56],
    ] as const;
    for (const [outcome, state, failure, counts, memory] of cases) {
        await emptyQueue();
        const p = await project();
        const embeddings = embeddingsOf((sent): EmbeddingOutcome => (sent.texts.length === EMBEDDING_BATCH_TEXTS ? { fail: '503' } : outcome));
        const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
        await w.worker.start();
        const j = job(p, memory, paragraphs(EMBEDDING_BATCH_TEXTS + 1));
        await enqueueIngestJob(s.db, j, new Date(T0));
        const stage = await stageOf(j);
        await w.ended(1);
        assert.deepEqual(embeddings.requests.filter((r) => r.caller.startsWith(PASSAGES)).map((r) => r.texts.length), [EMBEDDING_BATCH_TEXTS, 1], 'the passages in two requests');
        assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state, outcome: failure }, state);
        const row = await jobRow(stage);
        assert.deepEqual([row.state, row.attempts, row.deferrals], counts, state);
        if (state === 'deferred') assert.equal(row.available_at.getTime(), T0 + 120_000, 'at the quota\'s wait');
        await w.worker.close({ drainMs: 1 });
    }
});

test('every model call and every embedding request of a version\'s stages carries its project: its id and the incarnation it was admitted under', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const j = job(p, 44);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(3);
    assert.deepEqual(w.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded']);
    const expected = { id: p.projectId, incarnation: p.incarnationId };
    // @lesson -- the project not bound: a gateway in front of the model meets calls of no tenant.
    assert.ok(transport.attempts.length === 3 && transport.attempts.every((a) => JSON.stringify(a.project) === JSON.stringify(expected)), JSON.stringify(transport.attempts.map((a) => a.project)));
    assert.ok(embeddings.requests.length === 2 && embeddings.requests.every((r) => JSON.stringify(r.project) === JSON.stringify(expected)));
    assert.deepEqual(transport.attempts.map((a) => a.purpose), ['brief', 'schema', 'extraction'], 'the brief\'s, the schema step\'s, the records\'');
    assert.deepEqual(embeddings.requests.map((r) => [r.caller.replace(/_prj_w\d+$/, '_'), r.purpose]), [[PASSAGES, 'embedding'], [RECORDS, 'embedding']]);
});

// @lesson -- red with a stage's call held to its own budget (ingestWorker.ts, attempt, `generating`): a brief that takes three
// minutes on a slower model cut at its budget, tried again and cut again, every attempt of the job alike, never written; red with a part's of
// the records given all that is left: one that is cut leaves its halves no time.
test('the calls of a brief and of a schema step may take what their attempt has left, though their own budgets are shorter; a part\'s of the records, two thirds of what is left before the time its records are written in', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, jobDeadlineMs: 900_000 });
    await w.worker.start();
    await enqueueIngestJob(s.db, job(p, 45), new Date(T0));
    await w.ended(3);
    assert.deepEqual(w.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded']);
    assert.deepEqual(transport.attempts.map((a) => [a.purpose, a.timeoutMs]), [['brief', 900_000], ['schema', 900_000], ['extraction', 510_000]],
        'the attempt\'s whole time, its clock not moved, not 120 and 180 seconds of their own; of the records, two thirds of its first 85%');
});

// @lesson -- red with the time an attempt has left handed on as the clock reads it (ingestWorker.ts, attempt, `generating`): a budget of a
// fraction of a millisecond, which the client reads as none (packages/model-client, its budget a whole number) and cuts at its 60 seconds.
test('the time a stage\'s call is given of its attempt is a whole number of milliseconds on a clock that counts fractions', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const reads = { n: 0 };
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, jobDeadlineMs: 900_000, timerNow: () => (reads.n += 1) * 0.25 });
    await w.worker.start();
    await enqueueIngestJob(s.db, job(p, 46), new Date(T0));
    await w.ended(3);
    const given = transport.attempts.map((a) => a.timeoutMs);
    const most = [900_000, 900_000, 510_000];
    assert.ok(given.length === 3 && given.every((ms, k) => ms !== null && Number.isSafeInteger(ms) && ms > most[k]! - 1_000 && ms < most[k]!), JSON.stringify(given));
});

// @lesson -- red with what an attempt has left rounded rather than cut (ingestWorker.ts, timeLeftMs): a call handed up to half a millisecond
// more than its attempt has left, past its deadline.
test('@lesson what an attempt has left is cut to whole milliseconds, never rounded up past what is left, whatever the clock\'s fraction', () => {
    assert.deepEqual([timeLeftMs(10, 0.25), timeLeftMs(10, 0.5), timeLeftMs(10, 0.75), timeLeftMs(900_000.25, 0.75), timeLeftMs(7, 7)], [9, 9, 9, 899_999, 0]);
    let rounded = 0;
    for (let i = 0; i < 1_024; i++) {
        const endsAt = 1_000 + i / 16;
        const now = ((i * 37) % 128) / 128;
        const ms = timeLeftMs(endsAt, now);
        assert.ok(Number.isSafeInteger(ms) && ms <= endsAt - now && ms > endsAt - now - 1, `${endsAt} at ${now}: ${ms}`);
        if (Math.round(endsAt - now) !== ms) rounded += 1;
    }
    assert.ok(rounded > 256, `the control: ${rounded} of the cases a rounding tells apart`);
});

/** A type a third stage's schema step creates (schemaStep.ts), invented. */
const SITE_VISIT = Object.freeze({
    name: 'site_visit', standard: null, description: 'TEST A visit of a site by its inspector.',
    fields: [{ name: 'inspector', type: 'string', description: 'TEST who inspected the site' }], succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
});

// A version's stages, its third creating a type: each request of vectors under the caller of what it embeds -- the first stage's passages
// and the third stage's records --, none of the second stage's, and none of a type's, whose guard reads its contract, never its vector.
// @lesson -- a type's descriptor embedded where no reader reads its vector, one request a stage that creates a type paid for nothing.
test('each stage\'s vectors are asked for under the caller of what they are of: a first stage\'s passages, then a third stage\'s records, none of the type it creates; a second stage asks for none', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const record = {
        type: 'site_visit', fields: { inspector: 'TEST the inspector' }, participants: [], statement: 'TEST The site was visited.', evidence: '', passage: 1,
        event: { from: null, to: null, label: null }, attribution: [],
    };
    const transport = providerDouble((sent) => (sent.caller.startsWith(SCHEMA_CALLER) ? { text: JSON.stringify({ use: [], create: [SITE_VISIT] }) }
        : sent.caller.startsWith(RECORDS_CALLER) ? { text: JSON.stringify({ records: [record], passages: [] }) } : stageAnswer(sent.caller)));
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const j = job(p, 45);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(3);
    assert.deepEqual(w.endings.map((e) => [e.state, e.outcome]), [['succeeded', { written: 1 }], ['succeeded', { written: 1 }], ['succeeded', { written: 1 }]]);
    const [{ types }] = await s.sql<Array<{ types: number }>>`SELECT count(*)::int AS types FROM core.record_types WHERE project_id = ${p.projectId} AND type_name = 'site_visit'`;
    assert.equal(types, 1, 'the control: the third stage created its type');
    assert.deepEqual(embeddings.requests.map((r) => r.caller.replace(/_prj_w\d+$/, '_')), [PASSAGES, RECORDS],
        'the passages\' and the records\', each under its own caller, none of the type\'s');
});

test('a refusal that lasts is never tried again: the provider refusing the brief\'s call fails its stage at its first attempt', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering(() => ({ refuse: '403: credentials refused' }));
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await w.worker.start();
    const j = job(p, 5);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(2);
    const [, brief] = await stagesOf(j);
    assert.deepEqual(w.endings[1], { jobId: brief, attempt: 1, state: 'failed', outcome: { failure: 'ModelCallRefused' } });
    const line = w.lines.find((one) => one.message === 'job_attempt_ended' && one.jobId === brief);
    assert.deepEqual([line?.severity, line?.state, line?.outcome], ['ERROR', 'failed', { failure: 'ModelCallRefused', codeClass: 'none', transient: false, provider: { outcome: 'refused', status: 400 } }]);
    assert.ok(!JSON.stringify(w.lines).includes('credentials refused'), 'nothing of the provider\'s text');
    const row = await jobRow(brief!);
    assert.deepEqual([row.state, row.attempts, row.request], ['failed', 1, null]);
    // Whatever falls due later, the stage is not claimed again.
    w.setNow(10 * 60_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await until(t, async () => (await claimIngestJobsCounting(s.db, new Date(T0 + 20 * 60_000), 10, new Date(T0 + 30 * 60_000))).jobs.length === 0, 'an empty claim');
    assert.equal(callsOf(transport, BRIEF_CALLER), 1, 'one call of the brief in all');
});

/**
 * A worker whose models are the product's own client, on a double of the provider over the loopback that answers each call by its answer's schema, by `script`; a
 * call is one request unless `attempts` says more. The clock a request's time is read on stands, so that a machine that stalls makes no connection's drop late.
 */
async function onAProvider(t: TestContext, script: (schema: string, prompt: string) => Answer, attempts = 1) {
    // Once a test: two mocks of one method are put back in the order they were made, which leaves the first where the clock was.
    if ((performance.now as { readonly mock?: unknown }).mock === undefined) t.mock.method(performance, 'now', () => 0);
    const double = await openaiDouble(({ body }) => {
        const asked = body as { readonly response_format: { readonly json_schema: { readonly name: string } }; readonly messages: ReadonlyArray<{ readonly content: string | ReadonlyArray<{ readonly text: string }> }> };
        const prompt = asked.messages.map(({ content }) => (typeof content === 'string' ? content : content.map((part) => part.text).join(''))).join('\n');
        return script(asked.response_format.json_schema.name, prompt);
    });
    t.after(() => double.close());
    const settings = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: PROVIDER_KEY, [MODEL_SETTINGS.attempts]: String(attempts) }, { purposes: CHAT_PURPOSES, dimensions: EMBEDDING_DIMENSIONS });
    return { double, w: await worker(t, { models: { transport: new ModelClient({ settings }), lineup: lineupOf(settings), requests: requestsOf(settings) } }) };
}
const PROVIDER_KEY = 'sk-TEST-key-0123456789abcdefghijklmnopqrstuvwxyz';
/** Words of the provider's own, in the message of each refusal a lesson has it give. */
const ITS_WORDS = 'TEST quillfeather says no';
/** What a version's later stages are answered with, by the schema of the answer asked for. */
const stageAnswerTo = (schema: string): Answer => chatAnswer(stageAnswer(schema === 'document_brief' ? BRIEF_CALLER : schema === 'document_types' ? SCHEMA_CALLER : RECORDS_CALLER)!.text);

// @lesson -- red with the line silent on it (ingestWorker.ts, `alone`; fields.ts, providerFields): whoever runs the installation reads `unlisted` where the
// key was refused; red with the provider's code written as it came: a word of the provider's own choosing on the line.
test('@lesson each refusal of the provider\'s ends its attempt as it did, and the attempt\'s line says it by its outcome, its status and its code, one of a closed set, and no word of the provider\'s is on any line or in the job', WAITS, async (t) => {
    const refused = (status: number, code: string | null) => openaiError(status, 'invalid_request_error', code, ITS_WORDS);
    const cases: ReadonlyArray<readonly [string, Answer, string, string, { readonly outcome: string; readonly status?: number; readonly code?: string }]> = [
        ['a key', refused(401, 'invalid_api_key'), 'failed', 'ModelCallMisconfigured', { outcome: 'configuration', status: 401, code: 'invalid_api_key' }],
        ['a scope', refused(403, 'missing_scope'), 'failed', 'ModelCallMisconfigured', { outcome: 'configuration', status: 403, code: 'missing_scope' }],
        ['a quota', refused(429, 'insufficient_quota'), 'deferred', 'ModelCallDeferred', { outcome: 'deferred', status: 429, code: 'insufficient_quota' }],
        ['a model not served', refused(404, 'model_not_found'), 'failed', 'ModelNotServed', { outcome: 'refused', status: 404, code: 'model_not_found' }],
        ['a text refused', refused(400, 'content_filter'), 'failed', 'ModelCallRefused', { outcome: 'refused', status: 400, code: 'content_filter' }],
        ['a code of its own', refused(400, 'its_own_code'), 'failed', 'ModelCallRefused', { outcome: 'refused', status: 400, code: 'unlisted' }],
        ['a rate', refused(429, 'rate_limit_exceeded'), 'deferred', 'ModelCallRetryable', { outcome: 'retry', status: 429, code: 'rate_limit_exceeded' }],
        ['a 500', refused(500, null), 'deferred', 'ModelCallRetryable', { outcome: 'retry', status: 500 }],
        ['a 503', refused(503, null), 'deferred', 'ModelCallRetryable', { outcome: 'retry', status: 503 }],
        ['a connection dropped at once', { drop: true }, 'deferred', 'ModelCallRetryable', { outcome: 'retry' }],
        ['a call cut', refused(504, null), 'retried', 'ModelCallRetryable', { outcome: 'retry', status: 504 }],
    ];
    for (const [what, answer, state, failure, provider] of cases) {
        await emptyQueue();
        const { w } = await onAProvider(t, (schema) => (schema === 'document_brief' ? answer : stageAnswerTo(schema)));
        const j = job(await project(), 300 + cases.findIndex(([name]) => name === what));
        await w.worker.start();
        await enqueueIngestJob(s.db, j, new Date(T0));
        await w.ended(2);
        const line = w.lines.find((one) => one.message === 'job_attempt_ended' && one.stage === 2) as { readonly outcome: Record<string, unknown> };
        assert.deepEqual([w.endings[1]!.state, (w.endings[1]!.outcome as { failure?: string } | undefined)?.failure, line.outcome.provider], [state, failure, provider], what);
        const [, brief] = await stagesOf(j);
        const row = await jobRow(brief!);
        assert.deepEqual([row.state, row.attempts, row.deferrals], state === 'failed' ? ['failed', 1, 0] : state === 'retried' ? ['queued', 1, 0] : ['queued', 0, 1], `${what}: its row`);
        const held = JSON.stringify([w.lines, w.endings, row]);
        assert.ok(!held.includes('quillfeather') && !held.includes(PROVIDER_KEY), `${what}: no word of the provider's, nor the key`);
        assert.ok(!JSON.stringify(w.lines).includes('its_own_code'), `${what}: a code of its own on no line, only in the job its writer reads`);
        assert.ok(!Object.hasOwn(w.endings[1]!.outcome ?? {}, 'provider'), `${what}: the line's alone, never the job's outcome`);
        await w.worker.close({ drainMs: 0 });
    }
});

// @lesson -- red with what was left unread kept to the document's row (ingestWorker.ts, `alone`): the line of a version short of a part says `succeeded` and no
// more; red with a part's refusal told to the attempt (`generating`, callerGoesOn): the document has no record at all.
test('@lesson a third stage one of whose parts the provider refuses for good writes the others\' records, and its line says how many sections it read in part and why; the job\'s outcome says what it said', WAITS, async (t) => {
    await emptyQueue();
    // A section of a fact a line, more than one answer holds: read whole for its first records, then the one part it leaves.
    const content = Array.from({ length: PART_RECORDS + 5 }, (_, k) => `The entry ${k + 1} of ${PERSON}.`).join('\n');
    const { w, double } = await onAProvider(t, (schema, prompt) => {
        if (schema !== 'document_records') return stageAnswerTo(schema);
        if (prompt.includes('<part>')) return openaiError(400, 'invalid_request_error', 'content_filter', ITS_WORDS);
        return chatAnswer(JSON.stringify({ passages: [], records: Array.from({ length: PART_RECORDS }, (_, k) => ({ ...STAGE_RECORD, statement: `The entry ${k + 1}.`, evidence: `The entry ${k + 1} of ${PERSON}.` })) }));
    });
    const p = await project();
    await w.worker.start();
    await enqueueIngestJob(s.db, job(p, 330, content), new Date(T0));
    await w.ended(3);
    const line = w.lines.find((one) => one.message === 'job_attempt_ended' && one.stage === 3) as { readonly state: string; readonly severity: string; readonly outcome: Record<string, unknown> };
    assert.deepEqual([line.state, line.severity, line.outcome], ['succeeded', 'INFO', { written: PART_RECORDS, provider: { outcome: 'refused', status: 400, code: 'content_filter' }, sections: 1, unread: 0, inPart: 1 }]);
    assert.deepEqual(w.endings[2]!.outcome, { written: PART_RECORDS }, 'the job\'s, as at any stage');
    assert.equal((await rowsOf(p.projectId)).length, PART_RECORDS);
    assert.equal(double.requests.length, 4, 'the brief, the types, the section, and its part once: a part refused for good is not asked again');
});

test('a body the contract refuses when its version\'s first stage runs ends the stage refused, by its issues\' paths alone, never tried again, no vector or model asked', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    // A body the contract refuses, held as one admitted under another contract would be: a lookup pair's component.
    const queued = job(p, 20);
    const source = queued.request.source as Record<string, unknown>;
    const j = { ...queued, request: { source: { ...source, mentionLookupV1: [{ key: `ml1_${'a'.repeat(64)}`, id: PERSON.slice('[PERSON_'.length, -1), component: 'middle', version: 1 }] } } };
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await w.ended(1);
    const [ended] = w.endings;
    assert.deepEqual([ended?.jobId, ended?.state], [stage, 'refused']);
    // Its issues by their paths alone: the contract's messages hold no value a client sent (schemaIssueList,
    // packages/surface/src/problems.ts), and the outcome keeps no message whatever.
    assert.deepEqual(ended!.outcome, { reason: 'invalid_request', paths: ['/source/mentionLookupV1/0/component'] });
    // Its line counts the paths and names none: a pointer into a client's body is the body's.
    const line = w.lines.find((one) => one.message === 'job_attempt_ended');
    assert.deepEqual([line?.severity, line?.state, line?.outcome], ['NOTICE', 'refused', { reason: 'invalid_request', paths: 1 }]);
    assert.ok(!JSON.stringify(w.lines).includes('mentionLookupV1'));
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts], ['refused', 1]);
    assert.deepEqual(row.outcome, ended!.outcome);
    assert.deepEqual([transport.attempts.length, embeddings.requests.length], [0, 0], 'no vector or model asked');
});

test('the commit\'s refusal is the stage\'s end with its reason, never tried again: a subject who may no longer write, the work before it paid', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    // Admitted for a subject who held the Space then, and holds nothing of it now.
    const j = { ...job(p, 19), subject: `former-${p.owner}` };
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await w.ended(1);
    assert.deepEqual(w.endings, [{ jobId: stage, attempt: 1, state: 'refused', outcome: { reason: 'not_a_member' } }]);
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts, row.outcome], ['refused', 1, { reason: 'not_a_member' }]);
    assert.deepEqual([(await passagesOf(p.projectId)).length, (await rowsOf(p.projectId)).length], [0, 0], 'nothing written');
    // What the refusal came after: its passages' vectors, paid; no model, no stage after it.
    assert.deepEqual([transport.attempts.length, embeddings.requests.length], [0, 1]);
});

// @lesson -- red where a refused attempt's line holds the memory's id, which the client mints -- 128 bits of its choosing, a TEST
// secret's sixteen bytes here, in an id's grammar. A line holds the ids the server mints alone
// (services/core/src/log/events.ts, LINE_IDS): the attempt is found by its job's id and its refusal's code.
test('a refused attempt is found by its job\'s id and its refusal\'s code: the memory\'s id the client minted is in no line', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await worker(t);
    await w.worker.start();
    const chosen = Buffer.from('TEST SECRET 1234').toString('hex');
    const base = { ...job(p, 29), subject: `former-${p.owner}` };
    const source = (base.request as { readonly source: Record<string, unknown> }).source;
    const j = { ...base, memoryId: chosen, request: { source: { ...source, memoryId: chosen } } };
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state: 'refused', outcome: { reason: 'not_a_member' } });
    const line = w.lines.find((one) => one.message === 'job_attempt_ended' && one.state === 'refused');
    assert.ok(line !== undefined, 'the refused attempt has its line');
    assert.equal(line.jobId, stage);
    assert.deepEqual(line.outcome, { reason: 'not_a_member' });
    assert.ok(!JSON.stringify(w.lines).includes(chosen), JSON.stringify(w.lines));
    assert.notEqual((await s.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.ingest_jobs WHERE job_id = ${stage}`)[0]?.memory_id, chosen,
        'the stage\'s own family the core\'s, of its document and its version');
    assert.equal(w.logger.refusals().total, 0);
});

// @lesson -- red where an entity anchor has no bound of length: with every row of a family carrying the request's whole list, 512
// anchors of 4.5 kB make a 500-fact family's statement 1.16 GB, which the store's guard refuses only after the extraction is paid.
// The contract holds an anchor to 256 characters, and the first stage reads a page's request again by it: a page held with a
// longer anchor, by any path past the route, is refused there, no vector or model paid for.
test('a write whose request holds an anchor past its 256 characters, as one held before the bound would, is refused at its first stage\'s reading of it: no vector or model asked, never tried again', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const queued = job(p, 81);
    const long = `[ORG_${'a'.repeat(251)}]`;
    assert.equal(long.length, 257);
    const j = { ...queued, request: { source: { ...(queued.request.source as Record<string, unknown>), entityAnchors: [PERSON, long] } } };
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await w.ended(1);
    const [ended] = w.endings;
    assert.deepEqual([ended?.jobId, ended?.state, ended?.outcome], [stage, 'refused', { reason: 'invalid_request', paths: ['/source/entityAnchors/1'] }]);
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts, row.outcome], ['refused', 1, ended!.outcome]);
    // Never tried again: past every pause a retry would take, the stage's one attempt, and no vector or model asked.
    w.setNow(20 * 60_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await until(t, async () => (await claimIngestJobsCounting(s.db, new Date(T0 + 20 * 60_000), 10, new Date(T0 + 30 * 60_000))).jobs.length === 0, 'an empty claim');
    assert.equal(w.endings.length, 1);
    assert.deepEqual([transport.attempts.length, embeddings.requests.length], [0, 0], 'no vector or model asked');
});

// @lesson -- red where the suite waits without firing a timer armed at a millisecond: a pass still in flight when the suite moves
// the clock and fires the pause arms the timer at a millisecond, for the instant it reads as due, past by the time it arms; a wake
// puts no timer off, so that arming, the earliest, holds every later one back, and the test waits for the next pause to its bound,
// 56 runs in 720 under load. Time fires a timer so armed at once; the suite fires it as it waits.
test('a failure that may clear is tried again after its pause, until the stage\'s attempts are spent', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const embeddings = embeddingDouble(() => ({ fail: '503: unavailable' }));
    const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const j = job(p, 7);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    const waitFor = (holds: () => boolean, what: string) => until(t, () => { w.timer.fireUpTo(1); return holds(); }, what);
    let now = 0;
    for (let attempt = 1; attempt <= INGEST_JOB_ATTEMPTS; attempt++) {
        await waitFor(() => w.endings.length >= attempt, `the end of attempt ${attempt}`);
        const ended = w.endings[attempt - 1];
        // The failure the embeddings' client handed back, not a vector missing: the queue reads its outcome and its wait.
        if (attempt < INGEST_JOB_ATTEMPTS) {
            assert.deepEqual(ended, { jobId: stage, attempt, state: 'retried', outcome: { failure: 'ModelCallRetryable' } });
            const pause = INGEST_JOB_RETRY_PAUSES_MS[attempt - 1];
            const row = await jobRow(stage);
            assert.equal(row.state, 'queued');
            assert.equal(row.available_at.getTime(), T0 + now + pause, 'available after its pause');
            // The worker wakes itself for it, at its instant: nothing is claimed before.
            await waitFor(() => w.timer.armed().includes(pause), `a timer armed for the pause of ${pause} ms`);
            now += pause;
            w.setNow(now);
            w.timer.fireUpTo(pause);
        } else {
            assert.deepEqual(ended, { jobId: stage, attempt, state: 'failed', outcome: { failure: 'ModelCallRetryable' } });
        }
    }
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts], ['failed', INGEST_JOB_ATTEMPTS]);
});

test('a stage whose worker died is taken back once its lease has ended, its attempt counted, and run to its end', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 8);
    await enqueueIngestJob(s.db, j, new Date(T0));
    // A worker that died holding it: claimed, never finished.
    const [dead] = (await claimIngestJobsCounting(s.db, new Date(T0), 1, new Date(T0 + 60_000))).jobs;
    assert.equal(dead!.jobId, await stageOf(j));
    const w = await worker(t);
    await w.worker.start();
    await until(t, () => w.timer.armed().includes(60_000), 'a timer armed for the lease\'s end');
    assert.equal(w.endings.length, 0, 'not taken while its lease holds');
    w.setNow(60_000);
    w.timer.fireUpTo(60_000);
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: dead!.jobId, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
    assert.equal((await jobRow(dead!.jobId)).attempts, 2);
});

// ------------------------------------------------------------------------------------------------- a first stage ended without its commit

/** A job as its client reads it, through the job's route under the key that wrote it (ingestJobs.ts, readIngestJobUnderApiKey). */
async function readUnderKey(p: { projectId: string }, key: WrittenKey, jobId: string): Promise<{ readonly state: string; readonly outcome: unknown }> {
    const read = await readIngestJobUnderApiKey(s.db, { projectId: p.projectId, jobId }, key.proof(T0));
    assert.ok(read.key !== null && read.job !== null, `no job ${jobId} under its key: ${JSON.stringify(read)}`);
    return { state: read.job.state, outcome: read.job.outcome };
}

/** The namespace a page's write was reserved under at its receipt, read while the page is held, and whether it is reserved now. */
async function namespaceOfPage(jobId: string): Promise<{ readonly ns: string; reserved(): Promise<boolean> }> {
    const [row] = await s.sql<Array<{ project_id: string; tier3_ns: string }>>`SELECT project_id, tier3_ns FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    const { project_id: projectId, tier3_ns: ns } = row!;
    return { ns, reserved: async () => (await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${projectId} AND ns = ${ns}`).length === 1 };
}

// A write whose version's only first stage fails for good -- its passages' vectors refused for good, the tenant being erased -- is
// failed with it: the page its version held, the job its client was answered 202 with and polls, ends as the stage ended, its content
// dropped and its write's namespace retired, which no version will take and no row names. Read through the job's route, under the key
// that wrote it. @lesson -- a page no first stage will read any more is ended with its stage, never answered queued for good.
test('a write whose version\'s only first stage fails for good is failed with it, as its client reads its job through the route: its content dropped, its write\'s namespace retired', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const { key, appId } = await keyOf(p);
    const pageJob = await enqueuedWithKey(p, 91, key, appId);
    const write = await namespaceOfPage(pageJob);
    const stage = await stageOf({ jobId: pageJob });
    assert.deepEqual(await readUnderKey(p, key, pageJob), { state: 'queued', outcome: null }, 'the control: its page held, queued to its client');
    const w = await worker(t, { embeddings: { transport: embeddingsOf(() => ({ stop: '403: the tenant is being erased' })), embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    await w.ended(1);
    const failure = { failure: 'ModelCallStopped', code: 'tenant_offboarded' };
    assert.deepEqual(w.endings, [{ jobId: stage, attempt: 1, state: 'failed', outcome: failure }], 'the control: its version\'s first stage failed for good');
    assert.deepEqual(await readUnderKey(p, key, pageJob), { state: 'failed', outcome: failure }, 'its page, as its client reads it');
    assert.equal((await jobRow(pageJob)).request, null, 'its content dropped');
    assert.equal(await write.reserved(), false, 'its write\'s namespace retired: no row names it');
});

// A first stage whose workers died holding it, attempt after attempt: the recovery takes back its first two leases, and fails it once its
// lease ends on its last attempt, lease_expired -- and with it the page its version held, as its client reads it, its write's namespace
// retired. The worker's own recovery, at that lease's end. @lesson -- the recovery fails the stage alone, and its page stays held,
// queued to its client for good.
test('a first stage whose lease ends on its last attempt is failed by the recovery, and the page its version held with it, lease_expired, as its client reads it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const { key, appId } = await keyOf(p);
    const pageJob = await enqueuedWithKey(p, 92, key, appId);
    const write = await namespaceOfPage(pageJob);
    const stage = await stageOf({ jobId: pageJob });
    for (let attempt = 1; attempt < INGEST_JOB_ATTEMPTS; attempt++) {
        const [dead] = (await claimIngestJobsCounting(s.db, new Date(T0 + (attempt - 1) * 10), 1, new Date(T0 + attempt * 10))).jobs;
        assert.deepEqual([dead?.jobId, dead?.attempt], [stage, attempt]);
        assert.deepEqual(await recoverIngestJobStages(s.db, new Date(T0 + attempt * 10), 10), { requeued: 1, failed: 0, firstStagesFailed: [] }, `attempt ${attempt} taken back`);
    }
    const last = (INGEST_JOB_ATTEMPTS - 1) * 10;
    const [dead] = (await claimIngestJobsCounting(s.db, new Date(T0 + last), 1, new Date(T0 + 60_000))).jobs;
    assert.deepEqual([dead?.jobId, dead?.attempt], [stage, INGEST_JOB_ATTEMPTS], 'the control: its last attempt claimed, by a worker that dies');
    const w = await worker(t);
    w.setNow(last);
    await w.worker.start();
    await until(t, () => w.timer.armed().includes(60_000 - last), 'a timer armed for the lease\'s end');
    w.setNow(60_000);
    w.timer.fireUpTo(60_000);
    await until(t, async () => (await jobRow(stage)).state !== 'running', 'the recovery at the lease\'s end');
    assert.deepEqual([(await jobRow(stage)).state, (await jobRow(stage)).outcome], ['failed', { failure: 'lease_expired' }], 'the control: the stage failed by the recovery');
    assert.equal(w.endings.length, 0, 'no attempt of the worker\'s');
    assert.deepEqual(await readUnderKey(p, key, pageJob), { state: 'failed', outcome: { failure: 'lease_expired' } }, 'its page, as its client reads it');
    assert.equal(await write.reserved(), false, 'its write\'s namespace retired: no row names it');
});

// A memory written, then written again by the same key: two versions of its document, each a first stage of its own held at its
// passages' vectors. One fails for good while the other is still to run: the page both would read stays held for the other; the other
// failing for good too, each page ends as its own version's stage ended. In both orders. @lesson -- a page is ended once no first
// stage still to run will read it, whichever version's stage fails first and whether or not its own version is still the newest.
for (const first of ['older', 'newer'] as const) {
    test(`a memory's two versions, the ${first} one's first stage failing for good first, then the other's: each page ends as its own version's stage did, none held for a stage no longer to run`, WAITS, async (t) => {
        await emptyQueue();
        const p = await project();
        const { key, appId } = await keyOf(p);
        const gated = gatedEmbeddings((word) => (word === 'ALPHA' ? { stop: '403: the tenant is being erased' } : word === 'BETA' ? { misconfigured: '401: the key refused' } : undefined));
        const older = await enqueuedWithKey(p, 93, key, appId, `Met ${PERSON} as ALPHA yesterday.`);
        const newer = await enqueuedWithKey(p, 93, key, appId, `Met ${PERSON} as BETA yesterday.`);
        const stages = [await stageOf({ jobId: older }), await stageOf({ jobId: newer })] as const;
        assert.notEqual(stages[0], stages[1], 'the control: two versions of one document, each its own first stage');
        const writes = [await namespaceOfPage(older), await namespaceOfPage(newer)];
        const w = await worker(t, { embeddings: { transport: gated.transport, embeddingModelName: 'text-embedding-3-large' } });
        await w.worker.start();
        await until(t, () => gated.gateOf('ALPHA').arrived === 1 && gated.gateOf('BETA').arrived === 1, 'both first stages at their vectors');
        const stop = { failure: 'ModelCallStopped', code: 'tenant_offboarded' };
        const misconfigured = { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' };
        const [one, other] = first === 'older' ? [{ word: 'ALPHA', stage: stages[0], failure: stop }, { word: 'BETA', stage: stages[1], failure: misconfigured }]
            : [{ word: 'BETA', stage: stages[1], failure: misconfigured }, { word: 'ALPHA', stage: stages[0], failure: stop }];
        gated.gateOf(one.word).open();
        await w.ended(1);
        assert.deepEqual(w.endings, [{ jobId: one.stage, attempt: 1, state: 'failed', outcome: one.failure }], `the control: the ${first} version's first stage failed for good`);
        // The older write is read by the stage still to run, its own version's or the newer one's: held for it.
        assert.deepEqual(await readUnderKey(p, key, older), { state: 'queued', outcome: null }, 'the older write, held for the stage still to run');
        if (first === 'newer') assert.deepEqual(await readUnderKey(p, key, newer), { state: 'failed', outcome: misconfigured }, 'the newer write, which no stage left reads');
        gated.gateOf(other.word).open();
        await w.ended(2);
        assert.deepEqual(w.endings[1], { jobId: other.stage, attempt: 1, state: 'failed', outcome: other.failure });
        assert.deepEqual([await readUnderKey(p, key, older), await readUnderKey(p, key, newer)], [{ state: 'failed', outcome: stop }, { state: 'failed', outcome: misconfigured }],
            'each page as its own version\'s stage ended, as its client reads it');
        assert.deepEqual([await writes[0]!.reserved(), await writes[1]!.reserved()], [false, false], 'each write\'s namespace retired');
    });
}

/** First stages of documents that do not exist, written by hand with a ticket each: running under a dead lease, or finished, as the queue's own rows would be. */
const handWrittenStages = (p: { projectId: string; clusterId: string; owner: string; incarnationId: string }) => ({
    running: (prefix: string, n: number, leaseEndsAt: number) => s.sql`
        INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, project_incarnation_id, state, attempts,
                                      available_at, lease_id, lease_expires_at, enqueued_at, idempotency_key_digest, request_fingerprint, kind, document_id, document_version, stage, receipt_ticket)
        SELECT 'job_' || md5(${prefix} || i), ${p.projectId}, ${p.clusterId}, md5(${prefix} || i), 'subject', ${p.owner}, 'subject', ${p.owner}, ${p.incarnationId}::uuid,
               'running', 1, ${new Date(T0).toISOString()}::timestamptz, gen_random_uuid(), ${new Date(leaseEndsAt).toISOString()}::timestamptz, ${new Date(T0).toISOString()}::timestamptz,
               encode(sha256(convert_to(${prefix} || ' key ' || i, 'UTF8')), 'hex'), encode(sha256(convert_to(${prefix} || ' request ' || i, 'UTF8')), 'hex'),
               'stage', 'doc_' || md5(${prefix} || ' doc ' || i), 1, 1, i
        FROM generate_series(1, ${n}::int) AS i`,
    /** `n` stages finished at `at`, the last of them at `last`. */
    finished: (prefix: string, n: number, at: number, last: number) => s.sql`
        INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, project_incarnation_id, state, attempts,
                                      available_at, enqueued_at, finished_at, outcome, idempotency_key_digest, request_fingerprint, kind, document_id, document_version, stage, receipt_ticket)
        SELECT 'job_' || md5(${prefix} || i), ${p.projectId}, ${p.clusterId}, md5(${prefix} || i), 'subject', ${p.owner}, 'subject', ${p.owner}, ${p.incarnationId}::uuid,
               'succeeded', 1, at, at, at, '{"written":1}'::jsonb,
               encode(sha256(convert_to(${prefix} || ' key ' || i, 'UTF8')), 'hex'), encode(sha256(convert_to(${prefix} || ' request ' || i, 'UTF8')), 'hex'),
               'stage', 'doc_' || md5(${prefix} || ' doc ' || i), 1, 1, i
        FROM generate_series(1, ${n}::int) AS i,
             LATERAL (SELECT CASE WHEN i = ${n}::int THEN ${new Date(last).toISOString()}::timestamptz ELSE ${new Date(at).toISOString()}::timestamptz END AS at) AS finished`,
});

test('a worker whose places are all taken still recovers at the sweep\'s interval: every lease past its end taken back, every job past its retention deleted, a batch at a time', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    // Dead workers' stages, claimed and never finished, their leases ended; and stages finished two days ago -- each more than two
    // of the recovery's batches -- beside one finished within its retention, the control.
    const written = handWrittenStages(p);
    await written.running('dead', 2_500, T0 + 60_000);
    await written.finished('old', 2_501, T0 - 2 * 86_400_000, T0);
    const embeddings = embeddingsOf(() => ({ hang: 'until-aborted' }));
    const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' }, concurrency: 1, sweepIntervalMs: 300_000 });
    const busy = job(p, 15);
    await enqueueIngestJob(s.db, busy, new Date(T0));
    await w.worker.start();
    await until(t, () => passageRequests(embeddings) === 1, 'the worker\'s one place taken');
    // Its one place taken, the worker claims nothing more; its recovery still comes, at the sweep's interval.
    await until(t, () => w.timer.armed().includes(300_000), 'a timer armed for the recovery');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    const counts = async () => (await s.sql<Array<{ state: string; n: number }>>`
        SELECT state, count(*)::int AS n FROM core.ingest_jobs GROUP BY state ORDER BY state`).map((r) => [r.state, r.n]);
    await until(t, async () => (await counts()).some(([state, n]) => state === 'queued' && n === 2_500), 'the dead workers\' stages taken back');
    await until(t, async () => (await counts()).find(([state]) => state === 'succeeded')?.[1] === 1, 'the jobs past their retention deleted');
    assert.deepEqual(await counts(), [['held', 1], ['queued', 2_500], ['running', 1], ['succeeded', 1]], 'the busy stage running, its page held; the control kept');
    assert.deepEqual([w.endings, passageRequests(embeddings)], [[], 1], 'the stages taken back wait for a place: the busy stage, still running, holds it');
});

// @lesson -- red where the sweep cuts on its own clock with no margin: a job's end is on the clock of the worker that ends it, so a
// sweeper ten minutes ahead deletes the row, and its operation's key, ten minutes short of the 24 h, and a retry then is a second job.
test('a finished job is kept its retention and the lease\'s margin, what two workers\' clocks may differ by: kept a millisecond within them, swept a millisecond past', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    // The sweep at the first recovery, an interval from the start: a job ended a millisecond within its retention and the
    // margin, and one a millisecond past them -- so that half the margin, or the retention alone, deletes the first.
    const recovery = T0 + 300_000;
    for (const [name, finishedAt] of [['within', recovery - 86_400_000 - 120_000 + 1], ['past', recovery - 86_400_000 - 120_000 - 1]] as const) {
        const id = createHash('md5').update(`margin ${name}`).digest('hex');
        const instant = new Date(finishedAt).toISOString();
        await s.sql`
            INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, project_incarnation_id, state, attempts,
                                          available_at, enqueued_at, finished_at, outcome, idempotency_key_digest, request_fingerprint)
            VALUES (${`job_${id}`}, ${p.projectId}, ${p.clusterId}, ${id}, 'subject', ${p.owner}, 'subject', ${p.owner}, ${p.incarnationId}::uuid, 'succeeded', 1,
                    ${instant}::timestamptz, ${instant}::timestamptz, ${instant}::timestamptz, '{"written":1}'::jsonb,
                    ${createHash('sha256').update(`key ${name}`).digest('hex')}, ${createHash('sha256').update(`request ${name}`).digest('hex')})`;
    }
    const kept = async () => (await s.sql<Array<{ job_id: string }>>`SELECT job_id FROM core.ingest_jobs ORDER BY finished_at DESC`).map((r) => r.job_id);
    const w = await worker(t);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    const jobOf = (name: string) => `job_${createHash('md5').update(`margin ${name}`).digest('hex')}`;
    await until(t, async () => !(await kept()).includes(jobOf('past')), 'the sweep of the job past the margin');
    assert.deepEqual(await kept(), [jobOf('within')], 'kept within the margin, swept past it');
});

test('a sweep that fails has its line, its code\'s class and never its message, and the next recovery\'s sweep deletes what it left', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const id = createHash('md5').update('a sweep refused').digest('hex');
    const instant = new Date(T0 - 2 * 86_400_000).toISOString();
    await s.sql`
        INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, project_incarnation_id, state, attempts,
                                      available_at, enqueued_at, finished_at, outcome, idempotency_key_digest, request_fingerprint)
        VALUES (${`job_${id}`}, ${p.projectId}, ${p.clusterId}, ${id}, 'subject', ${p.owner}, 'subject', ${p.owner}, ${p.incarnationId}::uuid, 'succeeded', 1,
                ${instant}::timestamptz, ${instant}::timestamptz, ${instant}::timestamptz, '{"written":1}'::jsonb,
                ${createHash('sha256').update('key swept').digest('hex')}, ${createHash('sha256').update('request swept').digest('hex')})`;
    await s.sql`CREATE FUNCTION public.suite_refuses_sweeps() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a sweep the suite refuses, merger'; END $$`;
    await s.sql`CREATE TRIGGER suite_refuses_sweeps BEFORE DELETE ON core.ingest_jobs FOR EACH ROW EXECUTE FUNCTION public.suite_refuses_sweeps()`;
    const letSweepsThrough = async () => {
        await s.sql`DROP TRIGGER IF EXISTS suite_refuses_sweeps ON core.ingest_jobs`;
        await s.sql`DROP FUNCTION IF EXISTS public.suite_refuses_sweeps()`;
    };
    t.after(letSweepsThrough);
    const w = await worker(t);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await until(t, () => w.lines.some((line) => line.message === 'queue_sweep_failed'), 'the sweep\'s failure');
    // The pass after the recovery arms the timer for the next one: it is fired once armed, never before.
    await until(t, () => w.timer.armed().length === 1, 'the next recovery armed');
    const failed = w.lines.filter((line) => line.message === 'queue_sweep_failed').map(({ timestamp, ...line }) => { void timestamp; return line; });
    assert.deepEqual(failed[0], { severity: 'WARNING', message: 'queue_sweep_failed', failure: failed[0].failure, codeClass: 'P0', transient: false });
    assert.ok(['PostgresError', 'Error'].includes(failed[0].failure as string), String(failed[0].failure));
    assert.ok(!JSON.stringify(w.lines).includes('merger'), 'nothing of the error\'s message');
    // Let through: the next recovery's sweep deletes the job.
    await letSweepsThrough();
    w.setNow(600_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await until(t, async () => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${`job_${id}`}`).length === 0, 'the job swept');
});

// @lesson -- red with the audit log's sweep taken out of the worker's recovery (ingestWorker.ts, recover): its lines past their life kept for
// ever, where an act lives a year unless it changes the policy or removes an app. The lines are written on the server's clock, which their
// life is stamped on.
test('the worker\'s recovery sweeps the audit log: a line past its life deleted, one within it and a change of the policy kept; a sweep that fails has its line, and the next deletes what it left', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const line = (path: string, agoS: number, end: string) => s.sql`
        INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path, before_state, after_state, occurred_at, expires_at)
        VALUES (${p.projectId}, 'subject', ${p.owner}, ${end === 'never' ? 'exit_switch_changed' : 'project_updated'}, 'probe', ${path},
            ${end === 'never' ? 'on_request' : null}, ${end === 'never' ? 'forbidden' : null}, pg_catalog.now() - pg_catalog.make_interval(secs => ${agoS}),
            CASE WHEN ${end === 'never'} THEN 'infinity'::pg_catalog.timestamptz ELSE pg_catalog.now() + ${end === 'never' ? '0 days' : end}::pg_catalog.interval END)`;
    await line('past', 400 * 86_400, '-35 days');
    await line('within', 300 * 86_400, '65 days');
    await line('policy', 800 * 86_400, 'never');
    const kept = async () => (await s.sql<Array<{ path: string }>>`SELECT target_doc_path AS path FROM core.audit_logs WHERE project_id = ${p.projectId} ORDER BY target_doc_path`)
        .map((row) => row.path);
    await s.sql`CREATE FUNCTION public.suite_refuses_audit_sweeps() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a sweep the suite refuses, merger'; END $$`;
    await s.sql`CREATE TRIGGER suite_refuses_audit_sweeps BEFORE DELETE ON core.audit_logs FOR EACH ROW EXECUTE FUNCTION public.suite_refuses_audit_sweeps()`;
    const letSweepsThrough = async () => {
        await s.sql`DROP TRIGGER IF EXISTS suite_refuses_audit_sweeps ON core.audit_logs`;
        await s.sql`DROP FUNCTION IF EXISTS public.suite_refuses_audit_sweeps()`;
    };
    t.after(letSweepsThrough);
    const w = await worker(t);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await until(t, () => w.lines.some((l) => l.message === 'audit_sweep_failed'), 'the sweep\'s failure');
    await until(t, () => w.timer.armed().length === 1, 'the next recovery armed');
    const failed = w.lines.filter((l) => l.message === 'audit_sweep_failed').map(({ timestamp, ...l }) => { void timestamp; return l; });
    assert.deepEqual(failed[0], { severity: 'WARNING', message: 'audit_sweep_failed', failure: failed[0].failure, codeClass: 'P0', transient: false });
    assert.ok(!JSON.stringify(w.lines).includes('merger'), 'nothing of the error\'s message');
    assert.deepEqual(await kept(), ['past', 'policy', 'within'], 'nothing swept');
    await letSweepsThrough();
    w.setNow(600_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await until(t, async () => !(await kept()).includes('past'), 'the line past its life swept');
    assert.deepEqual(await kept(), ['policy', 'within'], 'the line within its life and the change of the policy kept');
});

// @lesson -- red with the tombstones' sweep taken out of the worker's recovery (ingestWorker.ts, recover): a deleted document's tombstone kept
// for ever. Its age is on the server's clock, which stamped it.
test('the worker\'s recovery sweeps the tombstones past their keep, and keeps one within it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const [past, within] = [`doc_${hex32(++counter)}`, `doc_${hex32(++counter)}`];
    for (const [id, days] of [[past, 31], [within, 29]] as const) {
        await s.sql`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, version, stage, change, changes, source, speaker, version_at,
            changed_at) VALUES (${p.projectId}, ${p.clusterId}, ${id}, 'subject', ${p.owner}, 1, 3, 'deleted', 4, 'document', 'person', now(), now() - make_interval(days => ${days}::int))`;
    }
    const kept = async () => (await s.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.document_changes WHERE project_id = ${p.projectId}`).map((r) => r.id);
    const w = await worker(t);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await until(t, async () => !(await kept()).includes(past), 'the tombstone past its keep swept');
    assert.deepEqual(await kept(), [within]);
});

/** The flows of no one the suite writes past every reading, two days before its start; and how many of the sign-ins' rows are there. */
const flowsPast = (n: number) => s.sql`INSERT INTO core.oauth_authorizations (state_hash, client_id, client_name, redirect_uri, redirect_class, resource, scope, code_challenge,
        provider_code_verifier, provider_nonce, created_at, expires_at, logout_order)
    SELECT encode(sha256(convert_to('past-' || i, 'UTF8')), 'hex'), 'https://h.example/c.json', 'TEST', 'https://h.example/back', 'https', 'https://e.example/mcp', 'genesysbrain', repeat('a', 43),
        repeat('v', 43), repeat('n', 43), ${new Date(T0 - 2 * 86_400_000 - 60_000)}, ${new Date(T0 - 2 * 86_400_000)}, 0 FROM generate_series(1, ${n}::int) AS i`;
const signInRows = async () => (await s.sql<Array<{ n: number[] }>>`SELECT ARRAY[(SELECT count(*)::int FROM core.oauth_authorizations), (SELECT count(*)::int FROM core.oauth_refresh_tokens),
    (SELECT count(*)::int FROM core.oauth_refresh_families)] AS n`)[0]!.n;

// @lesson -- red with the sign-ins' sweep taken out of the worker's recovery (ingestWorker.ts, recover): a row or more a sign-in, kept for ever; red with the recovery
// stopping at a lot that fills no batch, where a family waits for the lot after its tokens'; and red with the server's clock read for the replicas', who stamped the rows.
test('the worker\'s recovery sweeps the sign-ins\' rows until a lot takes nothing, past a batch and a family after its tokens, and keeps a flow in flight; a sweep that fails has its line, and the next deletes what it left', WAITS, async (t) => {
    await emptyQueue();
    await flowsPast(INGEST_QUEUE_BATCH + 1);
    const past = new Date(T0 - 2 * 86_400_000);
    const family = await insertRefreshFamily(s.db, { subject: 'TEST-swept', createdAt: new Date(past.getTime() - 86_400_000), expiresAt: past });
    await s.sql`INSERT INTO core.oauth_refresh_tokens (refresh_token_hash, refresh_family_id, created_at)
        SELECT encode(sha256(convert_to('past-' || i, 'UTF8')), 'hex'), ${family}, ${past} FROM generate_series(1, ${INGEST_QUEUE_BATCH + 1}::int) AS i`;
    await insertFlow(s.db, { subject: null, expiresAt: new Date(T0 + 601_000) });
    await s.sql`CREATE FUNCTION public.suite_refuses_sign_in_sweeps() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a sweep the suite refuses, merger'; END $$`;
    await s.sql`CREATE TRIGGER suite_refuses_sign_in_sweeps BEFORE DELETE ON core.oauth_authorizations FOR EACH ROW EXECUTE FUNCTION public.suite_refuses_sign_in_sweeps()`;
    const letSweepsThrough = async () => {
        await s.sql`DROP TRIGGER IF EXISTS suite_refuses_sign_in_sweeps ON core.oauth_authorizations`;
        await s.sql`DROP FUNCTION IF EXISTS public.suite_refuses_sign_in_sweeps()`;
    };
    t.after(letSweepsThrough);
    const w = await worker(t);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await until(t, () => w.timer.armed().length === 1, 'the next recovery armed');
    const failed = w.lines.filter((l) => l.message === 'sign_in_sweep_failed').map(({ timestamp, ...l }) => { void timestamp; return l; });
    assert.deepEqual(failed, [{ severity: 'WARNING', message: 'sign_in_sweep_failed', failure: failed[0]?.failure, codeClass: 'P0', transient: false }]);
    assert.ok(!JSON.stringify(w.lines).includes('merger'), 'nothing of the error\'s message');
    assert.deepEqual(await signInRows(), [INGEST_QUEUE_BATCH + 2, INGEST_QUEUE_BATCH + 1, 1], 'nothing swept');
    await letSweepsThrough();
    const armings = w.timer.armings();
    w.setNow(600_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await until(t, () => w.timer.armings() > armings, 'the recovery done, the next armed');
    assert.deepEqual(await signInRows(), [1, 0, 0], 'the flow in flight alone, on the clock its row was stamped with');
    await s.sql`DELETE FROM core.oauth_authorizations`;
});

// @lesson -- red with the sweep told of no request's life, of none of the longest one's or of no margin between two clocks (ingestWorker.ts, recover, its readers): a row went
// under a request a replica behind the worker had let in at its last instant.
test('the worker\'s recovery keeps a flow and a session a request\'s life, the longest one\'s, and what two clocks may differ by past their other readers: there a millisecond within them, gone at their end', WAITS, async (t) => {
    await emptyQueue();
    const recovery = T0 + 300_000;
    const kept = {
        flow: recovery - OAUTH_CODE_LIFETIME_SECONDS * 1_000 - REQUEST_LIFE_MS - INGEST_JOB_LEASE_MARGIN_MS,
        session: recovery - TOKEN_ADMITTED_AGAIN_SECONDS_MAX * 1_000 - LONGEST_DEADLINE_MS - DEADLINE_GRACE_MS - INGEST_JOB_LEASE_MARGIN_MS,
    };
    const session = (ends: number) => new PostgresSessionStore(s.db).forSubject('TEST-swept', 'mint', (tx) => tx.insert({
        use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(mintBearerSecret()), createdAt: new Date(ends - 60_000), expiresAt: new Date(ends),
    }));
    const within = [await insertFlow(s.db, { subject: null, expiresAt: new Date(kept.flow + 1) }), await session(kept.session + 1)];
    await insertFlow(s.db, { subject: null, expiresAt: new Date(kept.flow) });
    await session(kept.session);
    const w = await worker(t);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await until(t, () => w.timer.armed().length === 1, 'the recovery done, the next armed');
    const left = await s.sql<Array<{ id: string }>>`SELECT authorization_id::text AS id FROM core.oauth_authorizations UNION ALL SELECT session_id::text FROM core.authentication_sessions`;
    assert.deepEqual(left.map((row) => row.id).sort(), within.sort());
    await s.sql`DELETE FROM core.oauth_authorizations; DELETE FROM core.authentication_sessions`.simple();
});

// @lesson -- red with the worker's end not read between two lots (ingestWorker.ts, recover): a worker told to close goes on deleting for as long as rows are left.
test('a worker that closes while its recovery sweeps the sign-ins ends the sweep at the lot in flight', WAITS, async (t) => {
    await emptyQueue();
    await flowsPast(3 * INGEST_QUEUE_BATCH);
    let lots = 0;
    let closing: Promise<void> | null = null;
    const told = async () => { lots += 1; closing ??= w.worker.close({ drainMs: 1 }); };
    const w = await worker(t, { wrap: (database) => ({ ...database, db: answersHeld(database.db, 'core.oauth_authorizations', told) }) });
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await until(t, () => closing !== null, 'the first lot, the worker told to close as it answers');
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await closing;
    // The client ended once what it was sent is answered: a lot sent after the first is counted.
    await w.database.close();
    assert.deepEqual([lots, (await signInRows())[0]], [1, 2 * INGEST_QUEUE_BATCH], 'one lot, and the rest left to the next worker\'s recovery');
    await s.sql`DELETE FROM core.oauth_authorizations`;
});

/** The accounts whose subject starts so, in their order; and one no row names, written as a right whose project was purged since leaves it. */
const accountsOf = async (prefix: string) => (await s.sql<Array<{ subject: string }>>`SELECT subject FROM core.users WHERE starts_with(subject, ${prefix}) ORDER BY subject`).map((u) => u.subject);
const nobody = (subject: string) => s.sql`INSERT INTO core.users (subject) VALUES (${subject})`;
/** `n` accounts, each a member's, before every other of the suite in their order, until the lesson's end: the first `n` a sweep reads, none of them its to delete. */
async function members(t: TestContext, n: number): Promise<void> {
    const { projectId, clusterId, owner } = await project();
    t.after(async () => {
        await s.sql`DELETE FROM core.cluster_members WHERE project_id = ${projectId}`;
        await s.sql`DELETE FROM core.users WHERE starts_with(subject, 'a-')`;
    });
    await s.sql`INSERT INTO core.users (subject) SELECT 'a-' || lpad(i::text, 6, '0') FROM generate_series(1, ${n}::int) AS i`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) SELECT ${projectId}, ${clusterId}, 'a-' || lpad(i::text, 6, '0'), ${owner} FROM generate_series(1, ${n}::int) AS i`;
}
/** Each call fires `w`'s next recovery, an interval past the last, and resolves once it is done and the one after it armed. */
async function recoveriesOf(t: TestContext, w: Awaited<ReturnType<typeof worker>>): Promise<() => Promise<void>> {
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    let interval = 0;
    return async () => {
        const armings = w.timer.armings();
        w.setNow(++interval * 300_000);
        w.timer.fireUpTo(Number.POSITIVE_INFINITY);
        await until(t, () => w.timer.armings() > armings, 'the recovery done, the next armed');
    };
}

// @lesson -- red with the accounts' sweep taken out of the worker's recovery (ingestWorker.ts, recover): the row of a person whose every right went with its projects kept for
// ever. Red without its own try: its failure, which nothing awaits, would end the process.
test('the worker\'s recovery sweeps the accounts no row names, and keeps one a row names; a sweep that fails has its line, and the next deletes what it left', WAITS, async (t) => {
    await emptyQueue();
    const { owner } = await project();
    await nobody('swept-nobody');
    await s.sql`CREATE FUNCTION public.suite_refuses_account_sweeps() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a sweep the suite refuses, merger'; END $$`;
    await s.sql`CREATE TRIGGER suite_refuses_account_sweeps BEFORE DELETE ON core.users FOR EACH ROW EXECUTE FUNCTION public.suite_refuses_account_sweeps()`;
    const letSweepsThrough = async () => {
        await s.sql`DROP TRIGGER IF EXISTS suite_refuses_account_sweeps ON core.users`;
        await s.sql`DROP FUNCTION IF EXISTS public.suite_refuses_account_sweeps()`;
    };
    t.after(letSweepsThrough);
    const w = await worker(t);
    const recovery = await recoveriesOf(t, w);
    await recovery();
    const failed = w.lines.filter((l) => l.message === 'account_sweep_failed').map(({ timestamp, ...l }) => { void timestamp; return l; });
    assert.deepEqual(failed, [{ severity: 'WARNING', message: 'account_sweep_failed', failure: failed[0]?.failure, codeClass: 'P0', transient: false }]);
    assert.ok(!JSON.stringify(w.lines).includes('merger'), 'nothing of the error\'s message');
    assert.deepEqual(await accountsOf('swept-'), ['swept-nobody'], 'nothing swept');
    await letSweepsThrough();
    await recovery();
    assert.deepEqual([await accountsOf('swept-'), await accountsOf(owner)], [[], [owner]]);
});

// @lesson -- red with a table found held taken for a failure, which a right given at any recovery would log; with its lot tried again at once, read each time for as long as the
// right stays open; and with its place not kept (ingestWorker.ts, recover, held).
test('a recovery that finds a right being given leaves the accounts\' lot to the next, read once and no line written; the next starts there', WAITS, async (t) => {
    await emptyQueue();
    await members(t, INGEST_QUEUE_BATCH);
    await nobody('swept-held');
    let lots = 0;
    const w = await worker(t, { wrap: (database) => ({ ...database, db: answersHeldWithin(database.db, 'SELECT a.subject', async () => { lots += 1; }) }) });
    const recovery = await recoveriesOf(t, w);
    const letGo = await held(t, s.sql, (q) => q`INSERT INTO core.users (subject) VALUES ('given-meanwhile')`);
    await recovery();
    assert.deepEqual([lots, await accountsOf('swept-'), w.lines.filter((l) => l.severity !== 'INFO')], [2, ['swept-held'], []], 'the first lot free of any, the second\'s table held');
    await letGo();
    await recovery();
    assert.deepEqual([lots, await accountsOf('swept-')], [3, []]);
});

// @lesson -- red with the sweep's place not kept from one recovery to the next (ingestWorker.ts, accountsAfter): each read the same first accounts, and those past them never.
// Red with the bound on a recovery's lots taken off (ACCOUNT_SWEEP_LOTS): one recovery read the table whole, whatever its size.
test('the accounts\' sweep reads ACCOUNT_SWEEP_LOTS lots a recovery, each recovery going on from the last one\'s end, and from the first account again once past the last', WAITS, async (t) => {
    await emptyQueue();
    const full = ACCOUNT_SWEEP_LOTS * INGEST_QUEUE_BATCH;
    await members(t, full);
    await nobody('z-tail');
    const recovery = await recoveriesOf(t, await worker(t));
    const unnamed = async () => [...await accountsOf('a-000000'), ...await accountsOf('z-')];
    await recovery();
    assert.deepEqual(await unnamed(), ['z-tail'], 'a recovery\'s lots are all before it');
    await nobody('a-000000');
    await recovery();
    assert.deepEqual(await unnamed(), ['a-000000'], 'the second goes on from there, to the last account');
    await recovery();
    assert.deepEqual([await unnamed(), (await accountsOf('a-')).length], [[], full], 'the third starts from the first, each member\'s kept');
});

// @lesson -- red with the worker's end not read between two lots (ingestWorker.ts, recover, closing): a worker told to close went on for as long as its recovery had lots.
test('a worker that closes while its recovery sweeps the accounts ends the sweep at the lot in flight', WAITS, async (t) => {
    await emptyQueue();
    await s.sql`INSERT INTO core.users (subject) SELECT 'a-' || lpad(n::text, 6, '0') FROM generate_series(1, ${INGEST_QUEUE_BATCH + 1}::int) AS n`;
    let lots = 0;
    let closing: Promise<void> | null = null;
    const told = async () => { lots += 1; closing ??= w.worker.close({ drainMs: 1 }); };
    const w = await worker(t, { wrap: (database) => ({ ...database, db: answersHeldWithin(database.db, 'SELECT a.subject', told) }) });
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await until(t, () => closing !== null, 'the first lot, the worker told to close as it answers');
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await closing;
    // The client ended once what it was sent is answered: a lot sent after the first is counted.
    await w.database.close();
    assert.deepEqual([lots, (await accountsOf('a-')).length], [1, INGEST_QUEUE_BATCH + 1 - ACCOUNTS_AT_ONCE], 'one lot, whole, and the rest left to the next worker\'s recovery');
    assert.deepEqual(w.lines.filter((l) => l.severity !== 'INFO'), [], 'an end, not a failure');
    await s.sql`DELETE FROM core.users WHERE starts_with(subject, 'a-')`;
});

// A page of a version of two pages held, its second never sent: the worker's recovery ends it, once its document is quiet past the horizon
// the worker is given, before its sweep -- failed, version_incomplete, its request dropped. @lesson -- red with the horizon's end taken out
// of the worker's recovery (ingestWorker.ts, recover): the recovery's sweep done, the page held, its request kept.
test('the worker\'s recovery ends a held page past its document\'s horizon: failed, version_incomplete, its request dropped', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const held = { ...job(p, 4770, 'TEST Page one of two.'), page: { sourceDoc: `pdf_${'4e'.repeat(8)}`, pageNumber: 1, version: { id: '4e'.repeat(16), pages: '1-2' } } };
    await enqueueIngestJob(s.db, held, new Date(T0));
    // A job finished two days before, which the recovery's sweep deletes after its end of held pages: the recovery done, told.
    const id = createHash('md5').update('a recovery told').digest('hex');
    const instant = new Date(T0 - 2 * 86_400_000).toISOString();
    await s.sql`
        INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind, actor_id, owner_kind, owner_id, project_incarnation_id, state, attempts,
                                      available_at, enqueued_at, finished_at, outcome, idempotency_key_digest, request_fingerprint)
        VALUES (${`job_${id}`}, ${p.projectId}, ${p.clusterId}, ${id}, 'subject', ${p.owner}, 'subject', ${p.owner}, ${p.incarnationId}::uuid, 'succeeded', 1,
                ${instant}::timestamptz, ${instant}::timestamptz, ${instant}::timestamptz, '{"written":1}'::jsonb,
                ${createHash('sha256').update('key told').digest('hex')}, ${createHash('sha256').update('request told').digest('hex')})`;
    const w = await worker(t, { heldPageHorizonMs: 1_000 });
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    assert.equal((await jobRow(held.jobId))!.state, 'held', 'the control: held before the recovery');
    w.setNow(1_001);
    w.timer.fireUpTo(300_000);
    await until(t, async () => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${`job_${id}`}`).length === 0, 'the recovery\'s sweep');
    const row = await jobRow(held.jobId);
    assert.deepEqual([row!.state, row!.outcome, row!.request], ['failed', { failure: 'version_incomplete' }, null]);
});

// ------------------------------------------------------------------------------------------- the brief of a page that others follow

/** A page of the document `sourceDoc` sent alone: a version of its own, complete at once; `follows` where its sender said that others come after it. */
const aPage = (p: Parameters<typeof job>[0], memory: number, sourceDoc: string, pageNumber: number, follows: boolean, content?: string) =>
    ({ ...job(p, memory, content), page: { sourceDoc, pageNumber, version: null, closes: null, follows } });

/** The brief's job of a page's version: its state, its counts, its instant from T0, whether it has waited for a provider, and its outcome. */
async function briefOf(j: Pick<NewIngestJob, 'jobId'>) {
    const jobId = (await stagesOf(j))[1]!;
    const [row] = await s.sql<Array<{ state: string; attempts: number; deferrals: number; available_at: Date; waited: boolean; outcome: unknown }>>`
        SELECT state, attempts, deferrals, available_at, waiting_since IS NOT NULL AS waited, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { jobId, state: row!.state, attempts: row!.attempts, deferrals: row!.deferrals, at: row!.available_at.getTime() - T0, waited: row!.waited, outcome: row!.outcome };
}

/** A page received at T0 + `at`, the worker's clock there too, and its version committed: its brief. */
async function committedAt(t: TestContext, w: { setNow(ms: number): void }, page: NewIngestJob, at: number) {
    w.setNow(at);
    await enqueueIngestJob(s.db, page, new Date(T0 + at));
    await until(t, async () => (await stagesOf(page)).length >= 2, `the version of the page received at ${at} committed`);
    return briefOf(page);
}

/** A queued job's instant moved to T0 + `at` by hand, and the worker woken to read it: a job queued for later, whatever for. */
const queuedFor = (jobId: string, at: number) => s.sql`
    WITH moved AS (UPDATE core.ingest_jobs SET available_at = ${new Date(T0 + at).toISOString()}::timestamptz WHERE job_id = ${jobId} RETURNING 1)
    SELECT pg_notify('core_ingest_jobs', '') FROM moved`;

/** The worker of these lessons, its models' answers with it, started `at` ms after T0 on both its clocks, and idle. */
async function briefWorker(t: TestContext, given: Partial<IngestWorkerOptions> = {}, at = 0) {
    const models = answering();
    const w = await worker(t, { models: { transport: models, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, ...given });
    w.setNow(at);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    return { ...w, models, briefs: () => callsOf(models, BRIEF_CALLER) };
}

/** A stage finished two days ago, past its retention, which the next recovery's sweep deletes; and how many such are there. */
const pastRetention = (p: Parameters<typeof handWrittenStages>[0]) => ({
    write: (prefix: string) => handWrittenStages(p).finished(prefix, 1, T0 - 2 * 86_400_000, T0 - 2 * 86_400_000),
    left: async () => (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE finished_at < ${new Date(T0 - 86_400_000).toISOString()}::timestamptz`).length,
});

// @lesson -- red with the brief due at its first stage's commit whatever its page said (stageOne.ts, follows; documentStages.ts, enqueueNext): begun for a version that the next
// page replaces a moment later. Red with the wait counted as a provider's (waiting_since stamped as it is queued): its week began five minutes early. And red with the timer's
// firing for it bringing the recovery (ingestWorker.ts, armAt, passAlone): the worker's sweeps came with each brief that had waited.
test('@lesson the brief of a page that others follow is queued for five minutes later: no attempt, no deferral and no provider\'s wait counted, begun at its instant and not a millisecond before, by a pass with no recovery', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t);
    const page = aPage(p, 4800, `pdf_${'48'.repeat(8)}`, 1, true);
    const { jobId: brief, ...waiting } = await committedAt(t, w, page, 0);
    assert.deepEqual(waiting, { state: 'queued', attempts: 0, deferrals: 0, at: 300_000, waited: false, outcome: null });
    await w.ended(1);
    // Its instant brought before the worker's first recovery, so that the two firings are told apart.
    await queuedFor(brief, 10_000);
    await until(t, () => w.timer.armed().includes(10_000), 'a timer armed for the brief');
    const past = pastRetention(p);
    await past.write('past');
    w.setNow(9_999);
    w.timer.fireUpTo(10_000);
    await until(t, () => w.timer.armed().includes(1), 'nothing claimed a millisecond before');
    assert.deepEqual([w.endings.length, w.briefs()], [1, 0]);
    w.setNow(10_000);
    w.timer.fireUpTo(1);
    await w.ended(3);
    assert.deepEqual(w.endings.slice(1).map(({ jobId, attempt, state }) => [jobId === brief, attempt, state]), [[true, 1, 'succeeded'], [false, 1, 'succeeded']], 'its brief, then its records at once');
    assert.deepEqual([w.briefs(), await past.left()], [1, 1], 'no recovery came with the brief');
    // The recovery at its own deadline, an interval past the start: a pass alone that a wake left armed fires first, for it looks at the queue and no more.
    await until(t, () => { w.timer.fireUpTo(10_000); return w.timer.armed().includes(290_000); }, 'the timer armed for the recovery');
    assert.equal(await past.left(), 1);
    w.setNow(300_000);
    w.timer.fireUpTo(290_000);
    await until(t, async () => await past.left() === 0, 'the recovery\'s sweep');
});

// @lesson -- red with the brief that waited left where it was at the next version's commit (documentStages.ts, enqueueNext, brief_ended): a document had as many waiting as its
// pages, each to wake the worker for a version gone. Red with the last page's brief put off as the others' are (stageOne.ts, follows).
test('@lesson the pages of one sending have one brief, due as the last one\'s version is committed: each page\'s commit ends the brief that waited for it, as its own attempt would have, no model called', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t);
    const sourceDoc = `pdf_${'49'.repeat(8)}`;
    const waiting = async () => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE stage = 2 AND state = 'queued'`)[0]!.n;
    const pages: NewIngestJob[] = [];
    for (const n of [1, 2, 3, 4]) {
        const page = aPage(p, 4810 + n, sourceDoc, n, true);
        pages.push(page);
        assert.equal((await committedAt(t, w, page, n * 4_000)).at, n * 4_000 + 300_000);
        assert.equal(await waiting(), 1, `one brief waits after page ${n}`);
    }
    const last = aPage(p, 4815, sourceDoc, 5, false);
    assert.equal((await committedAt(t, w, last, 20_000)).at, 20_000);
    // Five first stages, one brief and one version's records: no attempt of another brief.
    await w.ended(7);
    assert.deepEqual([w.endings.length, w.briefs(), await waiting()], [7, 1, 0]);
    for (const page of pages) {
        const { state, attempts, deferrals, waited, outcome } = await briefOf(page);
        assert.deepEqual([state, attempts, deferrals, waited, outcome], ['succeeded', 1, 0, false, { written: 0, unchanged: 'older_version' }]);
    }
    assert.deepEqual((await briefOf(last)).outcome, { written: 1 });
});

// @lesson -- red with the brief's state, its attempts or its deferrals not asked by a next version's commit (documentStages.ts, enqueueNext, brief_ended): a brief under way was ended
// beneath its attempt, its lease left on a finished row; one put back after a provider's answer was ended before the claim that every other brief of a version gone is ended by.
test('@lesson the next page\'s commit ends a brief that waited for it and no other: one under way, or put back after a failure or a refusal, is left to its own attempt', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t);
    const later = new Date(T0 + 86_400_000).toISOString();
    for (const [n, [what, left]] of ([
        ['under way', { state: 'running', attempts: 1, deferrals: 0 }], ['put back after a failure', { state: 'queued', attempts: 1, deferrals: 0 }],
        ['put back after a refusal', { state: 'queued', attempts: 0, deferrals: 1 }],
    ] as const).entries()) {
        const sourceDoc = `pdf_${(0xa0 + n).toString(16).repeat(8)}`;
        const first = aPage(p, 4820 + 2 * n, sourceDoc, 1, true);
        const { jobId } = await committedAt(t, w, first, 0);
        await s.sql`UPDATE core.ingest_jobs SET state = ${left.state}, attempts = ${left.attempts}, deferrals = ${left.deferrals}, available_at = ${later}::timestamptz,
            lease_id = CASE WHEN ${left.state === 'running'} THEN gen_random_uuid() END, lease_expires_at = CASE WHEN ${left.state === 'running'} THEN ${later}::timestamptz END WHERE job_id = ${jobId}`;
        await committedAt(t, w, aPage(p, 4821 + 2 * n, sourceDoc, 2, false), 0);
        const { state, attempts, deferrals, outcome } = await briefOf(first);
        assert.deepEqual({ state, attempts, deferrals, outcome }, { ...left, outcome: null }, what);
    }
});

// @lesson -- red with a brief already due ended by a next version's commit (documentStages.ts, enqueueNext, brief_ended, the instant not asked): with every place taken the briefs of
// pages of which nothing is said were ended with no attempt, and no line of the worker's.
test('@lesson a brief that is due and waits for a place is no brief that waits for a next page: of pages of which nothing is said, each one\'s ends by its own attempt, the newest\'s alone asking the model', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t, { concurrency: 1 });
    const sourceDoc = `pdf_${'a5'.repeat(8)}`;
    const [first, second] = [aPage(p, 4828, sourceDoc, 1, false), aPage(p, 4829, sourceDoc, 2, false)];
    // One place: the second page's first stage, due before the first one's brief, commits while that brief waits for the place.
    await s.db.transaction(async (tx) => {
        await enqueueIngestJob(tx, first, new Date(T0 - 2));
        await enqueueIngestJob(tx, second, new Date(T0 - 1));
    });
    await until(t, async () => (await stagesOf(second)).length === 3 && (await briefOf(second)).state === 'succeeded' && (await briefOf(first)).state === 'succeeded', 'both briefs ended');
    const { jobId: brief, ...ended } = await briefOf(first);
    assert.deepEqual(ended, { state: 'succeeded', attempts: 1, deferrals: 0, at: 0, waited: false, outcome: { written: 0, unchanged: 'older_version' } });
    assert.deepEqual([w.endings.filter((one) => one.jobId === brief).map((one) => one.state), w.briefs()], [['succeeded'], 1], 'its own attempt, told; one call');
});

// @lesson -- red with the word of any page read as its version's (stageOne.ts, follows, the version compared): a last page whose version committed before that of the page before
// it, and took that page in, had its brief five minutes on.
test('@lesson a page of an earlier version said that others follow it: of the version that takes it in, the last page\'s, it says nothing, and its brief is due at once', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t);
    const sourceDoc = `pdf_${'4a'.repeat(8)}`;
    const [before, last] = [aPage(p, 4831, sourceDoc, 1, true), aPage(p, 4832, sourceDoc, 2, false)];
    // The first page's first stage is due a second after the last page's, which commits first.
    await s.db.transaction(async (tx) => {
        await enqueueIngestJob(tx, before, new Date(T0 + 1_000));
        await enqueueIngestJob(tx, last, new Date(T0));
    });
    await w.ended(3);
    assert.deepEqual([(await jobRow(before.jobId))!.outcome, (await briefOf(last)).at, (await briefOf(last)).outcome], [{ written: 1 }, 0, { written: 1 }]);
});

// The version a reader goes on reading has its brief whatever became of the page after it.
// @lesson -- red with a next page received, not committed, ending the brief that waited (documentStages.ts, enqueueNext): the version read had none.
test('@lesson where the next page\'s first stage fails for good the brief of the version read is begun once its five minutes have passed', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    let refused = false;
    const embeddings = embeddingsOf(() => (refused ? { misconfigured: '401: the key refused' } : { embed: true }));
    const w = await briefWorker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    const sourceDoc = `pdf_${'51'.repeat(8)}`;
    const read = aPage(p, 4840, sourceDoc, 1, true);
    await committedAt(t, w, read, 0);
    refused = true;
    await enqueueIngestJob(s.db, aPage(p, 4841, sourceDoc, 2, true, `Met ${PERSON} again, as never before.`), new Date(T0));
    await w.ended(2);
    assert.equal(w.endings[1]!.state, 'failed', 'the control');
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await w.ended(4);
    assert.deepEqual([(await briefOf(read)).outcome, w.briefs()], [{ written: 1 }, 1]);
});

// @lesson -- red with the wait kept in the worker's memory: one that ended took it with it, and the brief waited for another page. And red with a worker's start not taken as its
// last recovery (ingestWorker.ts, start, recoveredOn): started long after its clock did, it brought a recovery and its sweeps with the brief.
test('@lesson a worker that ends while a brief waits leaves it to the next, which begins it at its instant, by a pass with no recovery', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t);
    const page = aPage(p, 4870, `pdf_${'56'.repeat(8)}`, 1, true);
    const waiting = await committedAt(t, w, page, 0);
    await w.ended(1);
    await w.worker.close({ drainMs: 1 });
    assert.deepEqual(await briefOf(page), waiting, 'as it waited');
    const past = pastRetention(p);
    await past.write('before the next worker');
    const next = await briefWorker(t, {}, 290_000);
    assert.ok(next.timer.armed().includes(10_000), JSON.stringify(next.timer.armed()));
    next.setNow(300_000);
    next.timer.fireUpTo(10_000);
    await next.ended(2);
    assert.deepEqual([(await briefOf(page)).outcome, next.briefs(), w.briefs(), await past.left()], [{ written: 1 }, 1, 0, 1]);
});

// @lesson -- red with a pass alone at every firing for a job queued for later (ingestWorker.ts, armAt, recoveredOn): the worker's clock set back puts the recovery's deadline ten
// minutes further off, and each brief that waited brings the timer's firing forward, so that no recovery came while the pages did.
test('@lesson briefs that waited one after another keep no recovery away: the worker\'s clock set back, the first firing past an interval of the timer\'s own clock brings it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t);
    w.setBack(600_000);
    const past = pastRetention(p);
    await past.write('past');
    // The timer's own clock at each firing: 110, 220 and 330 seconds.
    for (const n of [1, 2, 3]) {
        w.advance(100_000);
        const page = aPage(p, 4920 + n, `pdf_${`6${n}`.repeat(8)}`, 1, true);
        await enqueueIngestJob(s.db, page, new Date(T0 - 600_000 + n * 110_000 - 10_000));
        await w.ended(3 * n - 2);
        await queuedFor((await briefOf(page)).jobId, -600_000 + n * 110_000);
        await until(t, () => w.timer.armed().some((delay) => delay <= 10_000), 'a timer armed for the brief');
        w.advance(10_000);
        w.timer.fireUpTo(10_000);
        await w.ended(3 * n);
        if (n < 3) assert.equal(await past.left(), 1, `none at ${n * 110} seconds`);
    }
    await until(t, async () => await past.left() === 0, 'the recovery\'s sweep');
});

test('a document deleted while its brief waits: at its instant the brief finds none, and ends with no model called', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await briefWorker(t);
    const page = aPage(p, 4875, `pdf_${'58'.repeat(8)}`, 1, true);
    await committedAt(t, w, page, 0);
    await w.ended(1);
    await s.sql`DELETE FROM core.documents WHERE project_id = ${p.projectId}`;
    w.setNow(300_000);
    w.timer.fireUpTo(300_000);
    await w.ended(2);
    assert.deepEqual([(await briefOf(page)).outcome, w.briefs()], [{ written: 0, unchanged: 'older_version' }, 0]);
});

// @lesson -- red with the next instant due read from a later clock than the claim's (ingestWorker.ts, arm, claimed): a brief that fell due between the two was
// neither claimed nor waited for, and stood until the next write or the recovery, five minutes on.
test('@lesson a brief that falls due while a claim runs is found by the read after it, not left to the recovery', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    let nowMs = T0;
    let step = 0;
    const w = await worker(t, { now: () => { nowMs += step; return nowMs; } });
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    const page = aPage(p, 4880, `pdf_${'57'.repeat(8)}`, 1, true);
    await enqueueIngestJob(s.db, page, new Date(T0));
    await w.ended(1);
    await queuedFor((await briefOf(page)).jobId, 10_000);
    await until(t, () => w.timer.armed().includes(10_000), 'a timer armed for the brief');
    // A clock that moves a millisecond at every reading: the pass claims just before the instant, and arms just after it.
    nowMs = T0 + 9_998;
    step = 1;
    w.timer.fireUpTo(10_000);
    await until(t, () => w.timer.armed().includes(1) || w.endings.length > 1, 'the timer armed for the brief at once, or a wake\'s pass that claimed it');
    nowMs = Math.max(nowMs, T0 + 10_000);
    step = 0;
    w.timer.fireUpTo(1);
    await w.ended(3);
});

test('the listening in force has its line, the first and each one after its connection was lost, which says so', WAITS, async (t) => {
    await emptyQueue();
    const fires: Array<() => void> = [];
    const listened = connectDatabase(url(), { max: 4, timer: (_ms, fire) => { fires.push(fire); return () => {}; } });
    t.after(() => listened.close());
    const w = await worker(t, { database: listened });
    await w.worker.start();
    const listenings = () => w.lines.filter((line) => line.message === 'queue_listening').map((line) => [line.severity, line.resumed]);
    assert.deepEqual(listenings(), [['INFO', false]]);
    // Its connection ended by the server: the listening listens again after its pause, which the suite fires.
    await s.sql`WITH chosen AS MATERIALIZED (SELECT pid FROM pg_stat_activity WHERE datname = ${s.name} AND query LIKE 'LISTEN %')
                SELECT pid FROM chosen WHERE pg_terminate_backend(pid)`;
    await until(t, () => { for (const fire of fires.splice(0)) fire(); return listenings().length === 2; }, 'the listening in force again');
    assert.deepEqual(listenings(), [['INFO', false], ['NOTICE', true]]);
});

/**
 * The row of `jobId` held FOR UPDATE by a transaction of the suite's until `end` is called: rolled back, as another worker's claim that
 * failed lets go of one, notifying nothing; or committed with a notification of the queue's channel, as a writer that enqueues notifies
 * at its commit. Ended with its test.
 */
async function rowHolding(t: TestContext, jobId: string) {
    let end!: (how: 'commit' | 'rollback') => void;
    const ended = new Promise<'commit' | 'rollback'>((resolve) => { end = resolve; });
    t.signal.addEventListener('abort', () => end('rollback'), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${jobId} FOR UPDATE`;
        taken();
        if (await ended === 'rollback') throw new RolledBack();
        await tx`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '')`;
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    t.after(() => { end('rollback'); return holder; });
    await lockTaken;
    return { end: async (how: 'commit' | 'rollback') => { end(how); await holder; } };
}

/** Thrown by a transaction of the suite's that rolls back on purpose, as another worker's claim that failed does. */
class RolledBack extends Error {}

test('a lease past its end that another transaction holds is due once, and then no more: the next recovery takes the stage back', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 22);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    // A worker that died holding it, and its row held by a transaction in flight -- a commit, a project's deletion.
    await claimIngestJobsCounting(s.db, new Date(T0), 1, new Date(T0 + 60_000));
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${stage} FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    try {
        const w = await worker(t);
        w.setNow(120_000);
        await w.worker.start();
        await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
        // Before any recovery the lease past its end is due, once: its recovery passes over the row the transaction holds.
        assert.deepEqual(w.timer.armed(), [1]);
        w.timer.fireUpTo(1);
        await until(t, () => w.timer.armings() === 3, 'the timer armed again after the recovery');
        assert.deepEqual(w.timer.armed(), [300_000], 'the sweep\'s interval, never an instant already past');
        release();
        await holder;
        w.timer.fireUpTo(300_000);
        await w.ended(1);
        assert.deepEqual(w.endings[0], { jobId: stage, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
    } finally {
        release();
        await holder;
    }
});

// @lesson -- red where every pass arms the timer from the present: a worker that other families' jobs wake every four minutes
// puts its recovery off for 29 minutes, and with it a lease the recovery passes over while a transaction holds its row -- for as
// long as the traffic lasts.
test('the recovery comes at its deadline, an interval past the last one, whatever wakes the worker meanwhile: the lease it passed over taken back then, and the jobs past their retention deleted', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const dead = job(p, 30);
    await enqueueIngestJob(s.db, dead, new Date(T0));
    const deadStage = await stageOf(dead);
    // A worker that died holding it, its lease ending a second from now.
    await claimIngestJobsCounting(s.db, new Date(T0), 1, new Date(T0 + 1_000));
    const finished = async () => (await s.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE state = 'succeeded' AND finished_at < ${new Date(T0 + 1).toISOString()}::timestamptz`)[0].n;
    // The dead stage's row held by a transaction in flight -- a commit whose COMMIT the network holds -- when the recovery comes.
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${deadStage} FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    try {
        const w = await worker(t);
        await w.worker.start();
        await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
        assert.deepEqual(w.timer.armed(), [1_000], 'the lease\'s end');
        w.setNow(1_000);
        w.timer.fireUpTo(1_000);
        await until(t, () => w.timer.armings() === 3, 'the timer armed again after the recovery that passed over the row');
        assert.deepEqual(w.timer.armed(), [300_000], 'the next recovery, an interval past this one');
        release();
        await holder;
        // Since that recovery: stages finished two days ago, past their retention, and their control, finished within it.
        const written = handWrittenStages(p);
        await written.finished('stale', 1, T0 - 2 * 86_400_000, T0 - 2 * 86_400_000);
        await written.finished('kept', 1, T0, T0);
        // Other writes, a minute apart, each its version's three stages, each waking the worker twice -- its notification, its end:
        // each pass arms the timer again, for the same instant.
        for (const minute of [1, 2, 3, 4]) {
            const elapsed = 1_000 + minute * 60_000;
            w.setNow(elapsed);
            const armings = w.timer.armings();
            await enqueueIngestJob(s.db, job(p, 40 + minute), new Date(T0 + elapsed));
            await w.freed(3 * minute);
            await until(t, () => w.timer.armings() >= armings + 2, 'the worker idle after the write');
            assert.equal((await jobRow(deadStage)).state, 'running', 'no recovery yet');
            assert.deepEqual(w.timer.armed(), [301_000 - elapsed], `the recovery's deadline where it was, at ${elapsed} ms`);
        }
        assert.equal(await finished(), 2, 'no sweep yet');
        // The deadline: the recovery takes the lease back, and the stage runs; the sweep deletes the job past its retention, and
        // keeps its control.
        w.setNow(301_000);
        w.timer.fireUpTo(301_000 - (1_000 + 4 * 60_000));
        await w.ended(13);
        assert.deepEqual(w.endings[12], { jobId: deadStage, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
        assert.equal(await finished(), 1, 'the job past its retention deleted, its control kept');
    } finally {
        release();
        await holder;
    }
});

// @lesson -- the timer's firing is compared on the worker's clock, and a clock set back ten minutes makes the recovery's
// deadline look fifteen minutes off: each wake arms it again an interval from the present, and a family's traffic puts the
// recovery off as long as the clock has gone back.
test('a clock set back puts the recovery off no more than a wake does: the timer\'s firing is compared on its own clock, which goes forward', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const dead = job(p, 50);
    // A worker that died holding it an hour ago, its lease long ended.
    await enqueueIngestJob(s.db, dead, new Date(T0 - 4_000_000));
    const deadStage = await stageOf(dead);
    await claimIngestJobsCounting(s.db, new Date(T0 - 4_000_000), 1, new Date(T0 - 3_600_000));
    // The dead stage's row held by a transaction in flight when the first recovery comes, which passes over it.
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${deadStage} FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    try {
        const w = await worker(t);
        await w.worker.start();
        await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
        assert.deepEqual(w.timer.armed(), [1], 'the lease past its end, due at once');
        w.timer.fireUpTo(1);
        await until(t, () => w.timer.armings() === 3, 'the timer armed again after the recovery that passed over the row');
        const armed = w.timer.pending();
        assert.deepEqual(armed.map((each) => each.ms), [300_000], 'the next recovery, an interval past this one');
        release();
        await holder;
        // The worker's clock stepped back ten minutes, its timer's going on; then other writes, a minute apart.
        w.setBack(600_000);
        for (const minute of [1, 2, 3, 4]) {
            w.advance(60_000);
            await enqueueIngestJob(s.db, job(p, 60 + minute), new Date(T0 - 600_000 + minute * 60_000));
            await w.freed(3 * minute);
            // Idle: no job runs and no statement of the worker's holds a connection, its passes chaining theirs.
            await until(t, () => w.database.connections().held === 0, 'the worker idle after the write');
            assert.equal((await jobRow(deadStage)).state, 'running', 'no recovery yet');
            assert.deepEqual(w.timer.pending(), armed, `the recovery's timer armed once, where it was, at ${minute} minutes`);
        }
        // The timer's own clock at its firing: the recovery takes the lease back, and the stage runs.
        w.advance(60_000);
        w.timer.fireUpTo(300_000);
        await w.ended(13);
        assert.deepEqual(w.endings[12], { jobId: deadStage, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
    } finally {
        release();
        await holder;
    }
});

// @lesson -- red where a worker given no timer clock takes any but the monotonic one: every other test gives it its timer's clock.
test('a worker given no timer clock compares on the monotonic one: its clock set back, a wake arms nothing later', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await worker(t, { timerNow: undefined });
    await w.worker.start();
    // Its second pass arms nothing: an arming for the same instant, a moment later on that clock, fires later.
    await until(t, () => w.timer.armings() >= 1 && w.database.connections().held === 0, 'the worker idle after its start');
    const armed = w.timer.pending();
    assert.deepEqual(armed.map((each) => each.ms), [300_000], 'the first recovery, an interval from the start');
    // The worker's clock stepped back ten minutes; a write of its own wakes it, and its passes arm the recovery's deadline
    // again: an interval from now on the monotonic clock, later than the timer fires.
    w.setBack(600_000);
    await enqueueIngestJob(s.db, job(p, 70), new Date(T0 - 600_000));
    await w.freed(3);
    await until(t, () => w.database.connections().held === 0, 'the worker idle after the write');
    assert.deepEqual(w.timer.pending(), armed, 'the timer where it was');
});

test('a lease that ends between the recovery\'s reading of the clock and the next arming is due, and taken back at once', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 26);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    // A worker that died holding it, its lease ending a minute from now.
    await claimIngestJobsCounting(s.db, new Date(T0), 1, new Date(T0 + 60_000));
    // The worker's clock: still, then a millisecond later at every reading.
    let nowMs = T0;
    let step = 0;
    const w = await worker(t, { now: () => { nowMs += step; return nowMs; } });
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    // The timer fires two milliseconds before the lease's end, as Node's fires a little early: the recovery reads the clock
    // before the end, the arming after it.
    nowMs = T0 + 60_000 - 2;
    step = 1;
    w.timer.fireUpTo(300_000);
    await until(t, () => w.timer.armings() === 3, 'the timer armed after the recovery');
    assert.deepEqual(w.timer.armed(), [1], 'the lease ended since the recovery is due, not left to the sweep\'s interval');
    w.timer.fireUpTo(1);
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
});

test('a pass that could not claim looks again after a second, not the sweep\'s interval', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    // The worker's statements bounded at 100 ms, and the queue's table locked: its claims fail at their bound.
    const bounded = connectDatabase(url(), { max: 4, statements: { statementTimeoutMs: 100 } });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx.unsafe('LOCK TABLE core.ingest_jobs IN ACCESS EXCLUSIVE MODE');
        taken();
        await released;
    });
    await lockTaken;
    try {
        const w = await worker(t, { database: bounded });
        t.after(() => bounded.close());
        await w.worker.start();
        await until(t, () => w.timer.armed().some((ms) => ms === 1_000 || ms === 2_000), 'a pause of a second or two armed');
        assert.ok(w.timer.armed().every((ms) => ms <= 2_000), `no wait of the sweep's interval: ${w.timer.armed()}`);
        // Each pass that could not claim has its line: its code's class -- the statement's bound, 57014 --, its pause.
        const failed = w.lines.filter((one) => one.message === 'queue_pass_failed');
        assert.ok(failed.length >= 1, JSON.stringify(w.lines));
        assert.deepEqual([failed[0].severity, failed[0].codeClass, failed[0].transient, failed[0].failedPasses, failed[0].pauseMs], ['WARNING', '57', true, 1, 1_000]);
        release();
        await holder;
        const j = job(p, 27);
        await enqueueIngestJob(s.db, j, new Date(T0));
        w.timer.fireUpTo(2_000);
        await w.ended(1);
        assert.deepEqual(w.endings[0], { jobId: await stageOf(j), attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    } finally {
        release();
        await holder;
    }
});

// @lesson -- red where a recovery that fails while the claims go on leaves a lease already past its end due at once: the
// timer is armed at a millisecond again and again, past the recovery's own pause.
test('a recovery that fails comes again after its pause, doubling, whatever lease is due meanwhile; once it runs, the lease is taken back', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 36);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    // A worker that died holding it, its lease ending a second from now.
    await claimIngestJobsCounting(s.db, new Date(T0), 1, new Date(T0 + 1_000));
    // Every recovery refused by a trigger of the suite's, the claims going on: a job put back from running is refused.
    await s.sql`CREATE FUNCTION public.suite_refuses_recoveries() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a recovery the suite refuses'; END $$`;
    await s.sql`CREATE TRIGGER suite_refuses_recoveries BEFORE UPDATE ON core.ingest_jobs FOR EACH ROW WHEN (OLD.state = 'running' AND NEW.state = 'queued') EXECUTE FUNCTION public.suite_refuses_recoveries()`;
    const letRecoveriesThrough = async () => {
        await s.sql`DROP TRIGGER IF EXISTS suite_refuses_recoveries ON core.ingest_jobs`;
        await s.sql`DROP FUNCTION IF EXISTS public.suite_refuses_recoveries()`;
    };
    t.after(letRecoveriesThrough);
    const w = await worker(t);
    w.setNow(1_000);
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    assert.deepEqual(w.timer.armed(), [1], 'the lease past its end, due at once');
    // Each recovery refused: the next one after its pause, a second and then two, though the lease is due all along.
    for (const pause of [1_000, 2_000]) {
        const armings = w.timer.armings();
        w.timer.fireUpTo(Number.POSITIVE_INFINITY);
        await until(t, () => w.timer.armings() > armings && w.timer.armed().length === 1, 'the timer armed after the refused recovery');
        assert.deepEqual(w.timer.armed(), [pause], 'the recovery\'s pause, not a millisecond');
        assert.equal((await jobRow(stage)).state, 'running');
    }
    // Each recovery refused has its line: the class of its code, the suite's RAISE, P0; its count in a row and its pause.
    assert.deepEqual(w.lines.filter((one) => one.message === 'queue_recovery_failed').map((one) => [one.codeClass, one.transient, one.failedRecoveries, one.pauseMs]),
        [['P0', false, 1, 1_000], ['P0', false, 2, 2_000]]);
    assert.ok(!JSON.stringify(w.lines).includes('the suite refuses'), 'nothing of the error\'s message');
    // Let through: the recovery takes the lease back, and the stage runs.
    await letRecoveriesThrough();
    w.setNow(4_000);
    w.timer.fireUpTo(Number.POSITIVE_INFINITY);
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
});

// @lesson -- red where a pass that fails arms the one timer again from the present, its pause doubled, at every wake while the
// claims fail: a notification puts the next look off, and the recovery with it.
test('a wake while the claims fail puts nothing off: the timer stays armed for the pause the first failure set', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const log = await statementLog(url());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 4 });
    // A write enqueued before any worker listens, so that its notification reaches none; and every claim refused by a trigger of
    // the suite's, after the server has logged it: a lock on the table would hold the claim at its parse, before any log line.
    const j = job(p, 31);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await s.sql`CREATE FUNCTION public.suite_refuses_claims() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'a claim the suite refuses'; END $$`;
    await s.sql`CREATE TRIGGER suite_refuses_claims BEFORE UPDATE ON core.ingest_jobs FOR EACH ROW WHEN (NEW.state = 'running') EXECUTE FUNCTION public.suite_refuses_claims()`;
    const letClaimsThrough = async () => {
        await s.sql`DROP TRIGGER IF EXISTS suite_refuses_claims ON core.ingest_jobs`;
        await s.sql`DROP FUNCTION IF EXISTS public.suite_refuses_claims()`;
    };
    t.after(letClaimsThrough);
    const w = await worker(t, { database: logged });
    t.after(() => logged.close());
    const claims = () => log.statements().filter((text) => /^with "turn" as \(WITH RECURSIVE after_it\(project_id, n\)/i.test(text.trim())).length;
    // The start's two passes -- its listening in force, then its own --, one after the other, their claims refused: the
    // first failure's pause, which the second failure's longer one leaves where it is.
    await w.worker.start();
    await until(t, () => claims() === 2 && logged.connections().held === 0, 'the start\'s two claims refused');
    const pending = w.timer.pending();
    assert.deepEqual(pending.map((armed) => armed.ms), [1_000], 'the first failure\'s pause');
    // A notification while the claims still fail: the worker looks again, is refused again, and arms nothing later.
    await s.sql`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '')`;
    await until(t, () => claims() === 3 && logged.connections().held === 0, 'the woken pass\'s claim refused');
    assert.deepEqual(w.timer.pending(), pending, 'the timer where the first failure armed it');
    // The claims let through: the pause comes, and brings the stage.
    await letClaimsThrough();
    w.setNow(1_000);
    w.timer.fireUpTo(1_000);
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: await stageOf(j), attempt: 1, state: 'succeeded', outcome: { written: 1 } });
});

/** The claims the server logged, each a pass of a worker's: the statement opens with the claim's locked rows. */
const claimsIn = (log: { statements(): string[] }) => log.statements().filter((text) => /^with "turn" as \(WITH RECURSIVE after_it\(project_id, n\)/i.test(text.trim())).length;

// @lesson -- an operation asked again holds its job's row from its update to its commit, and one that never commits lets it go with no
// notification, so a claim that came meanwhile passes it over: the claim counts what it passed over, and the worker looks again after
// a pause, a second, never only at the recovery's deadline. Here a stage's row is held by a transaction of the suite's, as another
// worker's claim that fails holds one; an asking again holds its page's row, which no claim takes (ingestJobs.test.ts).
test('a stage whose row another transaction held when the claims came, let go with no word to the channel, is taken after the pause, a second, not at the recovery\'s deadline', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 71);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    const holding = await rowHolding(t, stage);
    const log = await statementLog(url());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 4 });
    const w = await worker(t, { database: logged });
    t.after(() => logged.close());
    // The start's two passes -- its listening in force, then its own --, each passing the held row over: the first arms
    // its pause, which the second's longer one leaves where it is.
    await w.worker.start();
    await until(t, () => claimsIn(log) === 2 && logged.connections().held === 0 && w.timer.armed().length === 1, 'the start\'s two passes');
    assert.deepEqual(w.timer.armed(), [1_000], 'the pause after a pass that passed a held job over, not the recovery\'s deadline');
    // Rolled back: no notification; the pause comes, and brings the stage.
    await holding.end('rollback');
    w.advance(1_000);
    w.timer.fireUpTo(1_000);
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
});

test('the control: the holder commits, and its notification brings the stage at once, no timer fired', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 72);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    const holding = await rowHolding(t, stage);
    const log = await statementLog(url());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 4 });
    const w = await worker(t, { database: logged });
    t.after(() => logged.close());
    await w.worker.start();
    await until(t, () => claimsIn(log) === 2 && logged.connections().held === 0 && w.timer.armed().length === 1, 'the start\'s two passes');
    await holding.end('commit');
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    assert.ok(w.timer.armed().every((ms) => ms >= 1_000), 'nothing fired, nothing due sooner');
});

test('a row held long makes few passes: the pause as long as the stage has been held, a second at least, to the recovery\'s deadline, and a pass that passes nothing over adds no statement', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 73);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const holding = await rowHolding(t, await stageOf(j));
    const log = await statementLog(url());
    t.after(() => log.close());
    // The worker's client through a relay that counts its round trips, on its way to the server's statement log.
    const relay = await heldRelay(log.url);
    t.after(() => relay.close());
    const logged = connectDatabase(relay.url, { max: 4 });
    const w = await worker(t, { database: logged });
    t.after(() => logged.close());
    await w.worker.start();
    await until(t, () => claimsIn(log) === 2 && logged.connections().held === 0 && w.timer.armed().length === 1, 'the start\'s two passes');
    // The recovery's interval with the row held: each pause fired as it comes, each firing a recovery and a pass.
    const pauses: number[] = [];
    for (let elapsed = 0; ;) {
        const [ms] = w.timer.armed();
        pauses.push(ms!);
        if (elapsed + ms! > 300_000) break;
        elapsed += ms!;
        const armings = w.timer.armings();
        w.advance(ms!);
        w.timer.fireUpTo(ms!);
        await until(t, () => w.timer.armings() > armings && w.timer.armed().length === 1 && logged.connections().held === 0, `the pass after ${elapsed} ms`);
    }
    assert.deepEqual(pauses, [1_000, 1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 256_000],
        'as long as the row has been held, a second at least: looks at 1, 2, 4 and so on to 256 s');
    assert.equal(claimsIn(log), 2 + 9, 'eleven passes in the recovery\'s interval, where a pause that did not double makes three hundred');
    // Let go: the next pause brings the stage, and its version's later stages after it; the passes their ends make pass nothing over,
    // and arm no pause.
    await holding.end('rollback');
    w.advance(256_000);
    w.timer.fireUpTo(256_000);
    await w.freed(3);
    assert.deepEqual(w.endings.map((ended) => ended.state), ['succeeded', 'succeeded', 'succeeded']);
    await until(t, () => logged.connections().held === 0 && w.timer.armed().length === 1, 'the pass after the last stage\'s end');
    assert.deepEqual(w.timer.armed(), [300_000], 'nothing held: the recovery\'s deadline, no pause');
    // A pass that passes nothing over: a claim and the next instant due, two round trips each, as the driver sends a
    // statement with parameters; the claim counts what it passes over within its one statement.
    log.clear();
    const trips = relay.counts().roundTrips;
    const ran = () => log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
    await s.sql`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '')`;
    await until(t, () => claimsIn(log) === 1 && ran().some((text) => /^\(select "available_at"/i.test(text)) && logged.connections().held === 0,
        'the pass woken by the notification');
    const statements = ran();
    assert.equal(statements.length, 2, statements.join('\n'));
    assert.match(statements[1]!, /^\(select "available_at", false as "lease" from "core"\."ingest_jobs"/i, 'the next instant due');
    assert.equal(relay.counts().roundTrips - trips, 4, 'two statements, four round trips');
});

// @lesson -- red where the pause doubles at every pass that passes the held row over: every wake is a pass -- another job's
// notification, its end --, so three other jobs during a short hold make the next pause 128 s, and the job let go without a
// word waits for it: the wait the count closes.
test('a burst of other jobs while a row is held lengthens no pause: the look after a second sets the next a second later, and the stage let go is taken then', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 74);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    const holding = await rowHolding(t, stage);
    const log = await statementLog(url());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 4 });
    const w = await worker(t, { database: logged });
    t.after(() => logged.close());
    // Settled, every job that ran ended and its place freed: no statement in flight, one timer armed but the jobs' deadlines.
    const settled = (what: string) => until(t, () => logged.connections().held === 0 && w.timer.armed().filter((ms) => ms <= 300_000).length === 1, what);
    await w.worker.start();
    await until(t, () => claimsIn(log) === 2, 'the start\'s two passes');
    await settled('the start settled');
    assert.deepEqual(w.timer.armed().filter((ms) => ms <= 300_000), [1_000]);
    // Three other writes while the row is held, each its version's three stages, each a notification and an end, each a pass that
    // passes it over.
    for (const memory of [301, 302, 303]) await enqueueIngestJob(s.db, job(p, memory), new Date(T0));
    await w.freed(9);
    await settled('the burst done');
    const burst = claimsIn(log);
    assert.ok(burst >= 2 + 3, `a pass at least for each stage: ${burst}`);
    // The look a second after the first pass that met the row, the row still held: the next a second later.
    w.advance(1_000);
    w.timer.fireUpTo(1_000);
    await until(t, () => claimsIn(log) === burst + 1, 'the look after a second');
    await settled('the look after a second settled');
    assert.deepEqual(w.timer.armed().filter((ms) => ms <= 300_000), [1_000], 'as long as the row has been held, not doubled at every pass of the burst');
    // Let go with no word to the channel: the next look takes it.
    await holding.end('rollback');
    w.advance(1_000);
    w.timer.fireUpTo(1_000);
    await w.ended(10);
    assert.deepEqual(w.endings.find((ended) => ended.jobId === stage), { jobId: stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
});

// @lesson -- red where the row of held passes outlives the passes that are not of it -- every place taken, a full claim, a
// failure --: a hold met after a busy worker is paused as long as the busy time, up to the recovery's deadline (201 s at one
// place), where a row of its own starts at a second.
test('a hold met after every place was taken starts a row of its own: its first look a second later, not as long as the worker was busy', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const first = job(p, 75);
    await enqueueIngestJob(s.db, first, new Date(T0));
    await rowHolding(t, await stageOf(first));
    // A write whose passages' vectors wait for the suite, to keep the worker's one place taken; refused when let through, so that its
    // stage ends with no stage after it.
    const gated = gatedEmbeddings((word) => (word === 'BUSY' ? { refuse: 'TEST the busy stage ends' } : undefined));
    const log = await statementLog(url());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 4 });
    const w = await worker(t, { database: logged, embeddings: { transport: gated.transport, embeddingModelName: 'text-embedding-3-large' }, concurrency: 1 });
    t.after(() => { gated.openAll(); return logged.close(); });
    // The timers the queue arms, its jobs' deadlines left out.
    const armed = () => w.timer.armed().filter((ms) => ms <= 300_000);
    const settled = (what: string) => until(t, () => logged.connections().held === 0 && armed().length === 1, what);
    await w.worker.start();
    await until(t, () => claimsIn(log) === 2, 'the start\'s two passes');
    await settled('the start settled');
    // The first hold's row: looks at a second, two and four seconds, then a pause of four.
    for (const ms of [1_000, 1_000, 2_000]) {
        assert.deepEqual(armed(), [ms]);
        const claims = claimsIn(log);
        w.advance(ms);
        w.timer.fireUpTo(ms);
        await until(t, () => claimsIn(log) === claims + 1, `the look after ${ms} ms`);
        await settled(`the look after ${ms} ms settled`);
    }
    assert.deepEqual(armed(), [4_000], 'the first hold\'s row, four seconds on');
    // A busy stage takes the one place, and a second hold begins while it runs.
    await enqueueIngestJob(s.db, job(p, 76, `Met ${PERSON} as BUSY yesterday.`), new Date(T0 + 4_000));
    await until(t, () => gated.gateOf('BUSY').arrived === 1, 'the busy stage\'s vectors');
    const second = job(p, 77);
    await enqueueIngestJob(s.db, second, new Date(T0 + 4_000));
    const secondStage = await stageOf(second);
    const secondHolding = await rowHolding(t, secondStage);
    // A minute busy, its look firing with every place taken.
    await settled('the busy worker settled');
    w.advance(60_000);
    w.timer.fireUpTo(60_000);
    await until(t, () => armed().includes(300_000) && logged.connections().held === 0, 'the look with every place taken');
    // The busy stage ends: the pass its end makes meets both held stages, and starts a row of its own.
    const claims = claimsIn(log);
    gated.gateOf('BUSY').open();
    await w.ended(1);
    await until(t, () => claimsIn(log) === claims + 1, 'the pass after the busy stage');
    await settled('the pass after the busy stage settled');
    assert.deepEqual(armed(), [1_000], 'a row of its own, not the minute the worker was busy');
    // The second let go with no word to the channel: the look a second later takes it.
    await secondHolding.end('rollback');
    w.advance(1_000);
    w.timer.fireUpTo(1_000);
    await w.ended(2);
    assert.deepEqual(w.endings.find((ended) => ended.jobId === secondStage), { jobId: secondStage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
});

test('a stage\'s deadline is armed once, at its claim, and put off by nothing that wakes the worker before it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const embeddings = embeddingDouble((sent) => (sent.caller.startsWith(PASSAGES) && sent.texts.some((text) => text.includes('as HANG')) ? { hang: 'until-aborted' } : { embed: true }));
    const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' }, jobDeadlineMs: 50 });
    await w.worker.start();
    const hanging = job(p, 32, `Met ${PERSON} as HANG yesterday.`);
    await enqueueIngestJob(s.db, hanging, new Date(T0));
    await until(t, () => passageRequests(embeddings) === 1, 'its passages\' vectors');
    const deadline = w.timer.pending().filter((armed) => armed.ms === 50);
    assert.equal(deadline.length, 1, 'its deadline, armed at its claim');
    // Another write's three stages run to their end beside it, and a notification: the worker woken again and again.
    await enqueueIngestJob(s.db, job(p, 33), new Date(T0));
    await w.ended(3);
    await s.sql`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '')`;
    await until(t, () => w.timer.pending().filter((armed) => armed.ms === 50).length === 1, 'the other stages\' deadlines let go');
    assert.deepEqual(w.timer.pending().filter((armed) => armed.ms === 50), deadline, 'the deadline armed once, where it was');
    w.timer.fireUpTo(50);
    await w.ended(4);
    assert.deepEqual(w.endings[3], { jobId: await stageOf(hanging), attempt: 1, state: 'retried', outcome: { failure: 'deadline_exceeded' } });
});

test('a closing worker\'s drain and its release wait are each armed once, and put off by nothing that comes while they run', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const gated = gatedEmbeddings((word) => (word === 'HANG' ? { hang: 'until-aborted' } : undefined));
    const w = await worker(t, { embeddings: { transport: gated.transport, embeddingModelName: 'text-embedding-3-large' } });
    t.after(() => gated.openAll());
    await w.worker.start();
    const gatedJob = job(p, 34, `Met ${PERSON} as GATED yesterday.`);
    const hanging = job(p, 35, `Met ${PERSON} as HANG yesterday.`);
    await enqueueIngestJob(s.db, gatedJob, new Date(T0));
    await enqueueIngestJob(s.db, hanging, new Date(T0));
    gated.gateOf('HANG').open();
    await until(t, () => gated.gateOf('GATED').arrived === 1 && gated.gateOf('HANG').arrived === 1, 'both stages\' vectors under way');
    const closing = w.worker.close({ drainMs: 1_234 });
    await until(t, () => w.timer.armed().includes(1_234), 'the drain\'s timer');
    const drain = w.timer.pending().filter((armed) => armed.ms === 1_234);
    const armings = w.timer.armings();
    // While it drains: one stage ends, which wakes the worker, and a notification is sent.
    gated.gateOf('GATED').open();
    await w.freed(1);
    assert.deepEqual(w.endings[0], { jobId: await stageOf(gatedJob), attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    await s.sql`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, '')`;
    assert.deepEqual(w.timer.pending().filter((armed) => armed.ms === 1_234), drain, 'the drain armed once, where it was');
    assert.equal(w.timer.armings(), armings, 'nothing armed while it drains');
    // The drain ends: the stage still running is ended and handed back, within the release wait, armed once.
    w.timer.fireUpTo(1_234);
    await closing;
    assert.deepEqual(w.endings[1], { jobId: await stageOf(hanging), attempt: 1, state: 'released' });
    assert.equal(w.timer.armings(), armings + 1, 'the release wait, armed once');
});

test('a closing worker whose claim the network holds returns at its drain', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const relay = await heldRelay(url(), { holding: 'cancel', holdingText: 'with "turn" as' });
    t.after(() => { relay.release(); });
    const throughRelay = connectDatabase(relay.url, { max: 4 });
    const w = await worker(t, { database: throughRelay });
    t.after(async () => {
        await throughRelay.close();
        await relay.close();
    });
    await w.worker.start();
    await until(t, () => w.timer.armings() === 2, 'the worker idle after its start');
    relay.hold(true);
    const j = job(p, 28);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await relay.nextHeld();
    const closing = w.worker.close({ drainMs: 1_234 });
    await until(t, () => w.timer.armed().includes(1_234), 'the drain\'s timer');
    w.timer.fireUpTo(1_234);
    await closing;
    assert.deepEqual([w.endings, (await jobRow(await stageOf(j))).state], [[], 'queued'], 'no job started by the pass it left behind');
});

test('a stage this worker claims again while its own first attempt still runs is two attempts, each counted and each ended on its own', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const held = heldEmbeddings();
    const w = await worker(t, { embeddings: { transport: held.transport, embeddingModelName: 'text-embedding-3-large' }, concurrency: 2 });
    await w.worker.start();
    const j = job(p, 23);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await held.arrived(1);
    // Its lease ends while the attempt still runs, as under a stalled process: the recovery takes the stage back, and this
    // worker, a place free, claims it again.
    await until(t, () => w.timer.armed().includes(300_000), 'the timer armed after the claim');
    w.setNow(10 * 60_000 + 2 * 60_000 + 1);
    w.timer.fireUpTo(300_000);
    await held.arrived(2);
    // Each counted: the worker's two places taken, two writes that come at once wait through the pass a recovery makes after them.
    const others = [job(p, 230), job(p, 231)];
    await s.db.transaction(async (tx) => { for (const other of others) await enqueueIngestJob(tx, other, new Date(T0)); });
    const waiting = await Promise.all(others.map(stageOf));
    const states = async () => (await Promise.all(waiting.map(jobRow))).map((row) => row.state).sort();
    const armings = w.timer.armings();
    w.timer.fireUpTo(300_000);
    await until(t, () => w.timer.armings() > armings && w.database.connections().held === 0, 'the pass after the recovery');
    assert.deepEqual([held.calls.length, w.endings.length, await states()], [2, 0, ['queued', 'queued']], 'two attempts, each counted');
    // The first answers: its commit is fenced, the lease the second's, and it ends; the second still runs, and still counted: the
    // place the first freed takes one write, and the other waits on.
    held.calls[0]!.resolve(embedded(held.calls[0]!.request));
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state: 'lease_lost' });
    await held.arrived(3);
    assert.deepEqual(await states(), ['queued', 'running'], 'the second attempt still counted');
    held.calls[1]!.resolve(embedded(held.calls[1]!.request));
    await w.ended(2);
    assert.deepEqual(w.endings[1], { jobId: stage, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
});

test('a closing worker whose stage\'s COMMIT the network holds returns after its drain and its release wait, the stage left to its lease', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const relay = await heldRelay(url(), { holding: 'cancel', holdingText: 'commit\0' });
    // Let through what is held before the worker's own end closes it, then close the relay's client and the relay.
    t.after(() => { relay.release(); });
    const throughRelay = connectDatabase(relay.url, { max: 4 });
    const w = await worker(t, { database: throughRelay });
    t.after(async () => {
        await throughRelay.close();
        await relay.close();
    });
    relay.hold(true);
    await w.worker.start();
    const j = job(p, 24);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await relay.nextHeld();
    const closing = w.worker.close({ drainMs: 1_234 });
    await until(t, () => w.timer.armed().includes(1_234), 'the drain\'s timer');
    w.timer.fireUpTo(1_234);
    // Its signal ended, the commit runs on: the worker waits for it as long as its release wait, and returns.
    await until(t, () => w.timer.armed().includes(INGEST_WORKER_RELEASE_MS), 'the release wait\'s timer');
    w.timer.fireUpTo(INGEST_WORKER_RELEASE_MS);
    await closing;
    assert.deepEqual([w.timer.armed().includes(INGEST_JOB_DEADLINE_MS), w.endings.length, (await jobRow(stage)).state], [true, 0, 'running'],
        'the attempt whose COMMIT is held runs on, its deadline armed and its end untold: left to its lease');
    // The network lets the COMMIT through: the passages and the stage's end commit together.
    relay.release();
    await w.ended(1);
    assert.deepEqual(w.endings, [{ jobId: stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } }]);
    assert.equal((await jobRow(stage)).state, 'succeeded');
    assert.equal((await passagesOf(p.projectId)).length, 1);
});

// @lesson -- red with a closing worker's jobs handed back by a statement on its pool: where every pooled connection is held -- a COMMIT the
// network keeps, a pool of one --, the hand-back goes on a connection of its own, and the stage waiting on its vectors is handed back.
test('a closing worker whose every pooled connection a held COMMIT keeps hands its other stages back all the same, by one statement on a connection of its own', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const relay = await heldRelay(url(), { holding: 'cancel', holdingText: 'commit\0' });
    t.after(() => { relay.release(); });
    const throughRelay = connectDatabase(relay.url, { max: 1 });
    const gated = gatedEmbeddings((word) => (word === 'HANG' ? { hang: 'until-aborted' } : undefined));
    t.after(() => gated.openAll());
    const w = await worker(t, { database: throughRelay, embeddings: { transport: gated.transport, embeddingModelName: 'text-embedding-3-large' } });
    t.after(async () => {
        await throughRelay.close();
        await relay.close();
    });
    relay.hold(true);
    await w.worker.start();
    const waiting = job(p, 36, `Met ${PERSON} as HANG yesterday.`);
    const committing = job(p, 37);
    await enqueueIngestJob(s.db, waiting, new Date(T0));
    await enqueueIngestJob(s.db, committing, new Date(T0));
    gated.gateOf('HANG').open();
    await until(t, () => gated.gateOf('HANG').arrived === 1, 'the waiting stage\'s vectors under way');
    await relay.nextHeld();
    const closing = w.worker.close({ drainMs: 1_234 });
    await until(t, () => w.timer.armed().includes(1_234), 'the drain\'s timer');
    w.timer.fireUpTo(1_234);
    await until(t, () => w.timer.armed().includes(INGEST_WORKER_RELEASE_MS), 'the release wait\'s timer');
    await w.ended(1);
    w.timer.fireUpTo(INGEST_WORKER_RELEASE_MS);
    await closing;
    const [handed, held] = [await stageOf(waiting), await stageOf(committing)];
    assert.deepEqual(w.endings, [{ jobId: handed, attempt: 1, state: 'released' }]);
    const row = await jobRow(handed);
    assert.deepEqual([row.state, row.attempts], ['queued', 0], 'handed back at once, its attempt not counted');
    assert.equal((await jobRow(held)).state, 'running', 'the stage whose COMMIT is held left to it and to its lease');
    // The network lets the COMMIT through: that stage's end commits as it would have.
    relay.release();
    await w.ended(2);
    assert.deepEqual(w.endings[1], { jobId: held, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
});

// @lesson -- red with a job the close's statement passed over, held by a transaction of its own, left to its lease once that transaction
// ended with nothing committed (ingestWorker.ts, failed): a stage whose COMMIT the network loses is handed back by its stage once its
// transaction has ended, its attempt not counted.
test('a closing worker\'s stage whose held COMMIT the network loses, passed over by the close\'s statement, is handed back by its stage once its transaction has ended', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const relay = await heldRelay(url(), { holding: 'cancel', holdingText: 'commit\0' });
    t.after(() => { relay.release(); });
    const throughRelay = connectDatabase(relay.url, { max: 1 });
    const gated = gatedEmbeddings((word) => (word === 'HANG' ? { hang: 'until-aborted' } : undefined));
    t.after(() => gated.openAll());
    const w = await worker(t, { database: throughRelay, embeddings: { transport: gated.transport, embeddingModelName: 'text-embedding-3-large' } });
    t.after(async () => {
        await throughRelay.close();
        await relay.close();
    });
    relay.hold(true);
    await w.worker.start();
    const waiting = job(p, 38, `Met ${PERSON} as HANG yesterday.`);
    const committing = job(p, 39);
    await enqueueIngestJob(s.db, waiting, new Date(T0));
    await enqueueIngestJob(s.db, committing, new Date(T0));
    gated.gateOf('HANG').open();
    await until(t, () => gated.gateOf('HANG').arrived === 1, 'the waiting stage\'s vectors under way');
    await relay.nextHeld();
    const closing = w.worker.close({ drainMs: 1_234 });
    await until(t, () => w.timer.armed().includes(1_234), 'the drain\'s timer');
    w.timer.fireUpTo(1_234);
    await until(t, () => w.timer.armed().includes(INGEST_WORKER_RELEASE_MS), 'the release wait\'s timer');
    await w.ended(1);
    w.timer.fireUpTo(INGEST_WORKER_RELEASE_MS);
    await closing;
    const held = await stageOf(committing);
    assert.equal((await jobRow(held)).state, 'running', 'the control: passed over by the close\'s statement while its transaction held it');
    // The network loses the COMMIT: the transaction ends on the server with nothing committed, and the stage hands its job back itself.
    relay.reset();
    await w.ended(2);
    assert.deepEqual(w.endings[1], { jobId: held, attempt: 1, state: 'released' });
    const row = await jobRow(held);
    assert.deepEqual([row.state, row.attempts], ['queued', 0], 'handed back at once, its attempt not counted');
});

test('the stage\'s deadline ends its model\'s call and its statement on the server, and the stage is tried again', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const transport = answering(() => ({ hang: 'until-aborted' }));
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, jobDeadlineMs: 50 });
    await w.worker.start();
    const j = job(p, 9);
    await enqueueIngestJob(s.db, j, new Date(T0));
    // The version's first stage, then its second, which asks the model for the brief.
    await until(t, () => callsOf(transport, BRIEF_CALLER) === 1, 'the brief\'s call');
    const [, brief] = await stagesOf(j);
    w.timer.fireUpTo(50);
    await w.ended(2);
    assert.deepEqual(w.endings[1], { jobId: brief, attempt: 1, state: 'retried', outcome: { failure: 'deadline_exceeded' } });
    assert.equal(transport.attempts.find((a) => a.caller.startsWith(BRIEF_CALLER))?.signal?.aborted, true, 'the model\'s call was told');
    // A statement of the stage waiting on a lock this suite holds: the deadline cancels it on the server.
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: (pid: number) => void;
    const lockTaken = new Promise<number>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx.unsafe('LOCK TABLE core.passages IN ACCESS EXCLUSIVE MODE');
        taken((await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid);
        await released;
    });
    const holding = await Promise.race([lockTaken, holder.then(() => { throw new Error('the lock ended before it was held'); })]);
    try {
        await until(t, () => w.timer.armed().includes(1_000), 'a timer armed for the pause');
        w.setNow(1_000);
        w.timer.fireUpTo(1_000);
        await until(t, async () => await heldWaits(s.sql, s.name) === 1, 'the stage\'s read of its source waiting on the lock');
        w.timer.fireUpTo(50);
        await w.ended(3);
        assert.deepEqual(w.endings[2], { jobId: brief, attempt: 2, state: 'retried', outcome: { failure: 'deadline_exceeded' } });
        await until(t, async () => (await waitsOf(s.sql, [holding])).length === 0, 'the stage\'s statement gone from the lock, whatever its name');
    } finally {
        release();
        await holder;
    }
});

test('the stage\'s deadline ends its passages\' vectors: every request sent is told, and the stage is tried again', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    // The vectors' requests answer only once they are told to end.
    const embeddings = embeddingDouble(() => ({ hang: 'until-aborted' }));
    const v = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' }, jobDeadlineMs: 50 });
    await v.worker.start();
    const k = job(p, 18);
    await enqueueIngestJob(s.db, k, new Date(T0));
    await until(t, () => embeddings.requests.length >= 1, 'an embedding request');
    v.timer.fireUpTo(50);
    await v.ended(1);
    assert.deepEqual(v.endings[0], { jobId: await stageOf(k), attempt: 1, state: 'retried', outcome: { failure: 'deadline_exceeded' } });
    assert.ok(embeddings.requests.every((r) => r.signal?.aborted === true), 'every request sent was told');
});

/**
 * A worker's client whose commits happen and whose answers are lost: each transaction runs and commits, then the caller is
 * told what a connection lost at the COMMIT, or a 57014, tells it -- nothing of whether the commit happened.
 */
function losingCommitAnswers(handle: DatabaseHandle, code: string): DatabaseHandle {
    const losing = (db: DatabaseHandle['db']) => new Proxy(db, {
        get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (prop !== 'transaction') return typeof value === 'function' ? value.bind(target) : value;
            return async (...args: unknown[]) => {
                await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
                throw Object.assign(new Error('the answer to the COMMIT was lost'), { code });
            };
        },
    });
    return { ...handle, forRequest: (signal: AbortSignal) => losing(handle.forRequest(signal)) };
}

// @lesson -- a 57014 does not say that a write did not happen (packages/db/src/index.ts): its cancel can reach the server
// after the statement's end. A job whose commit happened and whose worker was told otherwise would run again, its models
// paid again, and commit a second family, another one when the model answered otherwise.
test('a stage\'s commit that happened and whose answer was lost is never followed by a second: the stage ended with it, and is never claimed again', WAITS, async (t) => {
    await emptyQueue();
    for (const code of ['CONNECTION_CLOSED', '57014']) {
        const p = await project();
        const transport = answering();
        const embeddings = embeddingDouble();
        const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
        const losing = await worker(t, { database: losingCommitAnswers(w.database, code), models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
        await losing.worker.start();
        const j = job(p, 10);
        await enqueueIngestJob(s.db, j, new Date(T0));
        // Each stage of the version committed, its answer lost: the worker reads a failure that may clear and finds the stage no
        // longer its own -- a connection's code as it came; a 57014 the stage reads again, and finds its stage done, its end
        // fenced (documentStages.ts, outcomeOf).
        await losing.ended(3);
        const stages = await stagesOf(j);
        const lost = code === '57014' ? {} : { outcome: { failure: 'Error', code } };
        assert.deepEqual(losing.endings, stages.map((jobId) => ({ jobId, attempt: 1, state: 'lease_lost', ...lost })),
            `${code}: the worker found each stage no longer its own`);
        for (const stage of stages) {
            const row = await jobRow(stage);
            assert.deepEqual([row.state, row.outcome, row.attempts], ['succeeded', { written: 1 }, 1], `${code}: the commit happened, and the stage ended in it`);
        }
        assert.deepEqual([(await passagesOf(p.projectId)).length, (await rowsOf(p.projectId)).length], [1, 1]);
        // Past every lease and every pause, nothing takes a stage again.
        losing.setNow(60 * 60_000);
        losing.timer.fireUpTo(Number.POSITIVE_INFINITY);
        await w.worker.start();
        w.setNow(60 * 60_000);
        w.timer.fireUpTo(Number.POSITIVE_INFINITY);
        await until(t, async () => (await claimIngestJobsCounting(s.db, new Date(T0 + 120 * 60_000), 10, new Date(T0 + 180 * 60_000))).jobs.length === 0, 'an empty claim');
        assert.deepEqual([passageRequests(embeddings), callsOf(transport, BRIEF_CALLER), callsOf(transport, RECORDS_CALLER)], [1, 1, 1], `${code}: each paid once in all`);
        await losing.worker.close({ drainMs: 1 });
        await w.worker.close({ drainMs: 1 });
    }
});

test('a worker whose lease was taken back writes nothing: its stage\'s transaction rolls back, and the worker that took the stage over writes it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    // The first worker's vectors answer once the second has written the stage, as a worker paused past its lease would; of its own.
    const unit = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0));
    let open!: () => void;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    let asked = false;
    const stale: EmbeddingTransport = {
        async embeddings(request: EmbeddingsRequest) {
            asked = true;
            await gate;
            return { vectors: request.input.map(() => unit), usage: { ...DOUBLE_USAGE, output: 0 } };
        },
    };
    const first = await worker(t, { embeddings: { transport: stale, embeddingModelName: 'text-embedding-3-large' }, jobDeadlineMs: 10 * 60_000, leaseMarginMs: 60_000, concurrency: 1 });
    const second = await worker(t);
    await first.worker.start();
    const j = job(p, 11);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await until(t, () => asked, 'the first worker holding the stage');
    // Its lease ends: the second worker takes the stage back and writes it.
    await second.worker.start();
    second.setNow(11 * 60_000);
    await until(t, () => second.timer.armed().includes(11 * 60_000) || second.timer.armed().some((ms) => ms <= 11 * 60_000), 'the second worker\'s timer');
    second.timer.fireUpTo(11 * 60_000);
    await second.ended(1);
    assert.deepEqual(second.endings[0], { jobId: stage, attempt: 2, state: 'succeeded', outcome: { written: 1 } });
    // The first one answers now, and commits: its stage finds its version done, and its end, fenced, rolls back.
    first.setNow(11 * 60_000);
    open();
    await first.ended(1);
    assert.deepEqual(first.endings, [{ jobId: stage, attempt: 1, state: 'lease_lost' }]);
    const passages = await passagesOf(p.projectId);
    assert.equal(passages.length, 1);
    assert.ok(!passages[0]!.embedding.startsWith('[1,0,0,'), 'the second worker\'s vector, and nothing of the first\'s');
});

/**
 * Writes of one memory enqueued in their order of admission, each newer one's enqueueing begun before every older one's statement: their
 * arrival -- the job's `enqueued_at`, its transaction's BEGIN -- the other way of their admission, as a transaction held open gives it.
 */
async function arrivingNewestFirst(jobs: readonly NewIngestJob[]): Promise<void> {
    const opened: Array<{ readonly go: () => void; readonly done: Promise<void> }> = [];
    for (const j of [...jobs].reverse()) {
        let go!: () => void;
        const gate = new Promise<void>((resolve) => { go = resolve; });
        let began!: () => void;
        const begun = new Promise<void>((resolve) => { began = resolve; });
        const done = s.db.transaction(async (tx) => {
            await tx.execute('SELECT pg_catalog.now()');
            began();
            await gate;
            await enqueueIngestJob(tx, j, new Date(T0));
        });
        await begun;
        opened.unshift({ go, done });
    }
    for (const o of opened) { o.go(); await o.done; }
}

test('a memory written again under its id, its newer versions arriving first: each stage and each page reported as its row holds it, succeeded, its end the fence\'s -- a version the guard left alone, a page a newer write took --, and the newest admitted is what the document holds', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const jobs = ['CTO', 'CFO', 'COO'].map((role) => job(p, 0x77, `Met ${PERSON} as ${role} yesterday.`));
    await arrivingNewestFirst(jobs);
    const arrivals = await s.sql<Array<{ receipt_ticket: string }>>`SELECT receipt_ticket::text FROM core.ingest_jobs WHERE project_id = ${p.projectId} AND kind = 'page' ORDER BY enqueued_at`;
    assert.ok(arrivals.length === 3 && arrivals.every((r, i) => i === 0 || Number(r.receipt_ticket) < Number(arrivals[i - 1]!.receipt_ticket)),
        `the arrivals the other way of the receipts: ${JSON.stringify(arrivals)}`);
    const w = await worker(t);
    await w.worker.start();
    // Every stage the versions enqueue, run to its end and its end told: the first stages of the three, and the later stages of each
    // that moved the row.
    await until(t, async () => {
        const stages = await s.sql<Array<{ job_id: string }>>`SELECT job_id FROM core.ingest_jobs WHERE project_id = ${p.projectId} AND kind = 'stage'`;
        const open = await s.sql`SELECT 1 FROM core.ingest_jobs WHERE project_id = ${p.projectId} AND state IN ('queued', 'running')`;
        return open.length === 0 && stages.every((row) => w.endings.some((ended) => ended.jobId === row.job_id));
    }, 'every stage ended');
    const reported = new Map(w.endings.map((e) => [e.jobId, e.state]));
    const rows = await s.sql<Array<{ job_id: string; kind: string; state: string; outcome: { written: number; unchanged?: string } }>>`
        SELECT job_id, kind, state, outcome FROM core.ingest_jobs WHERE project_id = ${p.projectId} ORDER BY kind, job_id`;
    const stages = rows.filter((row) => row.kind === 'stage');
    assert.ok(stages.length >= 5, `three first stages, and the later stages of the newest version at least: ${stages.length}`);
    assert.deepEqual(stages.map((row) => [row.job_id, reported.get(row.job_id), row.state]), stages.map((row) => [row.job_id, 'succeeded', 'succeeded']),
        'each stage, the worker\'s report and its row');
    assert.deepEqual(jobs.map((j) => rows.find((row) => row.job_id === j.jobId)?.state), ['succeeded', 'succeeded', 'succeeded'], 'each page, ended by a first stage');
    assert.deepEqual((await passagesOf(p.projectId)).map((r) => r.text), [`Met ${PERSON} as COO yesterday.`], 'the newest admitted holds the document');
    const [document] = await s.sql<Array<{ version: number; stage: number }>>`SELECT version, stage FROM core.documents WHERE project_id = ${p.projectId}`;
    assert.deepEqual([document?.version, document?.stage], [3, 3]);
});

test('a closing worker lets its stages run, then ends the rest and hands each back to the queue, its attempt not counted', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const embeddings = embeddingDouble(() => ({ hang: 'until-aborted' }));
    const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const j = job(p, 14);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await until(t, () => passageRequests(embeddings) === 1, 'the passages\' vectors');
    const closing = w.worker.close({ drainMs: 1_234 });
    await until(t, () => w.timer.armed().includes(1_234), 'the drain\'s timer');
    assert.equal(w.endings.length, 0, 'the stage runs while the worker drains');
    w.timer.fireUpTo(1_234);
    await closing;
    assert.deepEqual(w.endings, [{ jobId: stage, attempt: 1, state: 'released' }]);
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts, row.available_at.getTime()], ['queued', 0, T0], 'available at once, its attempt not counted');
    // Another worker takes it and writes it.
    const other = await worker(t);
    await other.worker.start();
    await other.ended(1);
    assert.deepEqual(other.endings[0], { jobId: stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
});

/**
 * A first stage's statements as the server logged them, each named, from the first claim to the stage's COMMIT: the worker's other passes
 * -- a claim after a place frees, the next instant due -- and the driver's read of the array types left out.
 */
function stageStatements(log: { statements(): string[] }): string[] {
    const isClaim = (text: string) => /^with "turn" as \(WITH RECURSIVE after_it\(project_id, n\)/i.test(text);
    const isNextDue = (text: string) => /^\(select "available_at", false as "lease" from "core"\."ingest_jobs"/i.test(text);
    const all = log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));
    const first = all.findIndex(isClaim);
    const named = [all[first]!, ...all.slice(first + 1).filter((text) => !isClaim(text) && !isNextDue(text))].map((text) => {
        if (isClaim(text)) return 'claim, with the project read';
        if (/^select "received_version"/.test(text)) return 'the source, with the mark';
        if (/^begin/i.test(text)) return 'begin';
        if (/^commit/i.test(text)) return 'commit';
        // The transition, and the document's change row as it left the row, one statement (documentStages.ts, transitionToFirst).
        if (/^with "moved" as \(update "core"\."documents" set "version" .* "changed" as \(insert into "core"\."document_changes"/s.test(text)) return 'the transition, its change row with it';
        if (/^WITH profile AS MATERIALIZED \([^)]*FOR SHARE\s*\),\s*taken AS \(\s+SELECT j\.job_id, j\.state, j\.page_number/.test(text)) return 'the pages it takes, locked, their writes recorded';
        if (/"api_keys"/.test(text) && /for share/i.test(text)) return 'the key\'s facts';
        if (/"cluster_members"/.test(text) || /"project_admins"/.test(text)) return 'the write facts';
        if (/^select distinct "tier3_ns" from "core"\."memories"/.test(text)) return 'the records\' writes';
        if (/^delete from "core"\."written_as_one"/.test(text)) return 'the forms replaced';
        if (/^delete from "core"\."passages"/.test(text)) return 'the passages replaced';
        // The passages, and their words in their Space's partition in the same statement (documentStages.ts, insertPassages).
        if (/^with "lexicon" as \(insert into "core"\."passage_lexicon" .* insert into "core"\."passages"/s.test(text)) return 'the passages written, their words with them';
        // The version's units: those it does not carry deleted and its pages' written, one statement (documentStages.ts, pagesVocabulary).
        if (/^with "gone" as \(delete from "core"\."vocabulary_units" .* insert into "core"\."vocabulary_units"/s.test(text)) return 'the pages\' vocabulary';
        if (/^with "identities" as/.test(text)) return 'the registry';
        if (/^update "core"\."ingest_jobs" set "request"/.test(text)) return 'the page\'s end';
        // A first stage's next stage carries the project's ask for an identity step (documentStages.ts, enqueueNext).
        if (/^with "asked_step" as \(insert into "core"\."identity_steps" .*\) insert into "core"\."ingest_jobs"/s.test(text)) return 'the next stage, a step asked';
        if (/^insert into "core"\."ingest_jobs"/.test(text)) return 'the next stage';
        if (/^SELECT pg_catalog\.pg_notify/.test(text)) return 'its notification';
        if (/^with "finished" as \(update "core"\."ingest_jobs"/.test(text)) return 'the stage\'s end';
        return text.slice(0, 80);
    });
    return named.slice(0, named.indexOf('commit') + 1);
}

// @lesson -- the pages a first stage takes locked after its transition, a statement more: without it, a page another version's end
// finished between the stage's read and its transition is taken all the same (documentStageGate.test.ts).
test('a first stage\'s statements and calls, counted: its source read with the mark, and one transaction holding its transition, the pages it takes locked, the write facts, the version replaced and written, the page\'s registry and its end, the next stage and its own end; one request of vectors, no model', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const log = await statementLog(url());
    t.after(() => log.close());
    const transport = answering();
    const embeddings = embeddingDouble();
    const logged = connectDatabase(log.url, { max: 4 });
    const w = await worker(t, { database: logged, models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    t.after(() => logged.close());
    await w.worker.start();
    log.clear();
    const j = job(p, 15);
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(1);
    assert.equal(w.endings[0]?.state, 'succeeded');
    // The worker's own passes -- a claim after the stage's place frees, the next instant due -- run on its other connections, and the
    // server's log interleaves them: the stage's statements are those after its claim but those, to its COMMIT.
    assert.deepEqual(stageStatements(log), [
        'claim, with the project read', 'the source, with the mark', 'begin', 'the transition, its change row with it', 'the pages it takes, locked, their writes recorded', 'the write facts',
        'the records\' writes',
        'the forms replaced', 'the passages replaced', 'the passages written, their words with them', 'the pages\' vocabulary', 'the registry', 'the page\'s end',
        'the next stage, a step asked', 'its notification', 'the stage\'s end', 'commit',
    ]);
    assert.deepEqual(embeddings.requests.map((r) => [r.caller.replace(/_prj_w\d+$/, '_'), r.texts]), [[PASSAGES, [`Met ${PERSON} yesterday.`]]], 'one request of the passages\' vectors');
    // The version's later stages, each its own calls: the brief's; the schema step's and the records'.
    await w.ended(3);
    assert.deepEqual(transport.attempts.map((a) => a.caller.replace(/doc_[0-9a-f]{32}$/, '')), [BRIEF_CALLER, SCHEMA_CALLER, RECORDS_CALLER]);
});

/** The calls a version's three stages send, a worker built with `requests`, each as the settings decide it and the stage it is. */
async function stagesSent(t: TestContext, requests: JsonRequests) {
    await emptyQueue();
    const p = await project();
    const transport = answering();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests } });
    await w.worker.start();
    await enqueueIngestJob(s.db, job(p, 16), new Date(T0));
    await w.ended(3);
    return transport.attempts.map((a) => [a.caller.replace(/doc_[0-9a-f]{32}$/, ''), a.request.promptCacheMode ?? null,
        typeof a.request.messages[0]!.content === 'string' ? 1 : a.request.messages[0]!.content.length, a.request.cacheKey === undefined ? null : 'key',
        a.request.serviceTier ?? null]);
}

const startRequests = (more: Record<string, string>): JsonRequests =>
    requestsOf(readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.apiKey]: 'TEST-worker-start', ...more }, { purposes: CORE_PURPOSES, dimensions: EMBEDDING_DIMENSIONS }));

// @lesson -- a worker that built its port without the settings' word on how a call is sent: the provider's cache fields go to an
// address the settings say takes none, and a kind of call the settings put in the Fast tier goes in the Standard one.
test('a version\'s stages send their calls as the settings say, read at a start: the cache\'s fields off and the brief\'s kind of call Fast, none of the fields and the brief alone in the Fast tier', WAITS, async (t) => {
    assert.deepEqual(await stagesSent(t, startRequests({ [MODEL_SETTINGS.cacheBreakpoints]: 'off', [MODEL_SETTINGS.briefFast]: 'on' })), [
        [BRIEF_CALLER, null, 1, null, 'fast'], [SCHEMA_CALLER, null, 1, null, null], [RECORDS_CALLER, null, 1, null, null],
    ]);
});

test('a version\'s stages send their calls as the settings say, read at a start: the cache\'s fields on and every kind of call Fast but the brief, the cache\'s explicit mode, the schema step\'s with its break and its project\'s key, the two others in the Fast tier', WAITS, async (t) => {
    const fastButTheBrief = Object.fromEntries(CHAT_PURPOSES.filter((purpose) => purpose !== 'brief').map((purpose) => [MODEL_SETTINGS[`${purpose}Fast`], 'on']));
    assert.deepEqual(await stagesSent(t, startRequests({ [MODEL_SETTINGS.cacheBreakpoints]: 'on', ...fastButTheBrief })), [
        [BRIEF_CALLER, 'explicit', 1, null, null], [SCHEMA_CALLER, 'explicit', 2, 'key', 'fast'], [RECORDS_CALLER, 'explicit', 1, null, 'fast'],
    ]);
});

// @lesson -- red with the parts of a section sent alike whatever its address takes (ingestWorker.ts, `leadMs`): where no cache holds what they share, all but the first wait for nothing,
// and where one does each pays for the section that the first would have had it keep.
test('@lesson the parts of a section go all at once to an address that takes no field of a cache\'s, and the first of them PART_LEAD_MS before the others to one that does', WAITS, async (t) => {
    const page = Array.from({ length: 90 }, (_, k) => `TEST the gate ${k + 10} was opened`).join('\n');
    for (const [n, cache] of (['off', 'on'] as const).entries()) {
        await emptyQueue();
        const transport = providerDouble(({ caller, prompt }) => (!caller.startsWith(RECORDS_CALLER) ? stageAnswer(caller) : { text: JSON.stringify({
            records: passagesAsked(prompt).flatMap(({ ordinal, text }) => text.split('\n').map((line) => ({ ...STAGE_RECORD, fields: { ...STAGE_RECORD.fields, name: line }, statement: line, evidence: line, passage: ordinal })))
                .slice(0, PART_RECORDS), passages: [],
        }) }));
        const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: startRequests({ [MODEL_SETTINGS.cacheBreakpoints]: cache }) } });
        await w.worker.start();
        const p = await project();
        await enqueueIngestJob(s.db, job(p, 4_900 + n, page), new Date(T0));
        const led = () => w.timer.armed().filter((ms) => ms === PART_LEAD_MS).length;
        if (cache === 'on') {
            for (; led() < 3; await new Promise<void>((resolve) => { setImmediate(resolve); })) t.signal.throwIfAborted();
            assert.deepEqual([callsOf(transport, RECORDS_CALLER), led()], [2, 3], 'the section whole, then the first of what it left, the others waiting');
            w.timer.fireUpTo(PART_LEAD_MS);
        }
        await w.ended(3);
        assert.deepEqual([callsOf(transport, RECORDS_CALLER), led(), (await rowsOf(p.projectId)).length], [5, 0, 90], `with the cache's fields ${cache}`);
        // One worker at a time has the queue: this one would take the next one's job.
        await w.worker.close({ drainMs: 1 });
    }
});

test('which failures last: a refusal of the provider, a statement the database refuses for itself; not a race lost, a timeout, a connection', () => {
    const coded = (code: string) => Object.assign(new Error('x'), { code });
    const cases: Array<[string, unknown, boolean]> = [
        ['the provider refusing the call', new ModelCallRefused({ status: 400 }), true],
        ['its credential refused', new ModelCallMisconfigured({ status: 401 }), true],
        ['its tenant being erased', new ModelCallStopped({ status: 403, code: 'tenant_offboarded' }), true],
        ['a call failed after the client\'s attempts', new ModelCallRetryable({ status: 503 }), false],
        ['a quota, refused for a while (the worker defers it)', new ModelCallDeferred({ status: 429, code: 'insufficient_quota' }), false],
        ['a CHECK the write breaks', new StageStoreFailure('23514', 'memories_x_chk'), true],
        ['a unique index', new StageStoreFailure('23505', 'passages_pk'), true],
        ['a deadlock past the writer\'s attempts', new StageStoreFailure('40P01', null), false],
        ['a statement cancelled', new StageStoreFailure('57014', null), false],
        ['a session its server ended, idle in its transaction', new StageStoreFailure('25P03', null), false],
        ['a connection closed', coded('CONNECTION_CLOSED'), false],
        ['a text with no vector', new TextEmbeddingFailed(), false],
        ['a model\'s attempt timed out', new ModelCallTimedOut(60_000), false],
        ['anything else', new Error('unknown'), false],
    ];
    for (const [what, error, expected] of cases) assert.equal(lasting(error), expected, what);
});

// ------------------------------------------------------------------------------------------------- a key's write

/** A key of the project's app, held by its owner, which the suite enqueues a write with: the key and its app. */
async function keyOf(p: { projectId: string; clusterId: string; owner: string }, spec: { readonly heldBy?: string; readonly expiresAt?: Date } = {}) {
    const keys = apiKeyWorld(s);
    const appId = await keys.app(p.projectId);
    const key = await keys.key({
        projectId: p.projectId, appId, heldBy: spec.heldBy ?? p.owner, spaceIds: [p.clusterId], operations: ['ingest'], createdAt: new Date(T0 - 1_000),
        ...(spec.expiresAt === undefined ? {} : { expiresAt: spec.expiresAt }),
    });
    return { keys, key, appId };
}

/** A write enqueued with `key`, off the key's own row, as its admission enqueues one: its page's id. */
async function enqueuedWithKey(p: { projectId: string; clusterId: string; incarnationId: string; owner: string }, memory: number, key: WrittenKey, appId: string, content?: string): Promise<string> {
    const { subject: _, ...base } = job(p, memory, content);
    const named = await enqueueIngestJobUnderApiKey(s.db, { ...base, appId, owner: { kind: 'app', id: appId } }, key.proof(T0), new Date(T0));
    assert.ok(named !== null && named.enqueued, 'the key enqueued its write');
    return named.jobId;
}

test('a key\'s write is written in its app\'s namespace, the key read again at each stage\'s commit', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const { key, appId } = await keyOf(p);
    const w = await worker(t);
    await w.worker.start();
    const jobId = await enqueuedWithKey(p, 31, key, appId);
    await w.ended(3);
    const stages = await stagesOf({ jobId });
    assert.deepEqual(w.endings, stages.map((stage) => ({ jobId: stage, attempt: 1, state: 'succeeded', outcome: { written: 1 } })));
    assert.deepEqual((await rowsOf(p.projectId)).map((r) => [r.owner_kind, r.owner_id]), [['app', appId]]);
    const actors = await s.sql<Array<{ actor_kind: string; actor_id: string; key_id: string; owner_kind: string; owner_id: string }>>`
        SELECT DISTINCT actor_kind, actor_id, key_id, owner_kind, owner_id FROM core.ingest_jobs WHERE job_id = ANY(${stages})`;
    assert.deepEqual(actors.map((r) => [r.actor_kind, r.actor_id, r.key_id, r.owner_kind, r.owner_id]), [['api_key', key.lineageId, key.keyId, 'app', appId]],
        'each stage the key\'s, as its write');
});

// @lesson -- the page the stage would have taken, the job its client was answered with, stays held, `queued` to its client for good, its
// version's stage refused (tools/clients/adoption.test.ts, its retry under the adopted key): it ends refused with its version.
test('a key revoked before the commit writes nothing: the stage ends refused, credential_revoked, never tried again, the work before it paid; the page it would have taken ends refused with it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const { keys, key, appId } = await keyOf(p);
    const jobId = await enqueuedWithKey(p, 32, key, appId);
    const stage = await stageOf({ jobId });
    await keys.revoke(key.keyId, new Date(T0));
    const transport = answering();
    const embeddings = embeddingDouble();
    const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    await w.ended(1);
    assert.deepEqual(w.endings, [{ jobId: stage, attempt: 1, state: 'refused', outcome: { reason: 'credential_revoked' } }]);
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts, row.outcome], ['refused', 1, { reason: 'credential_revoked' }]);
    const page = await jobRow(jobId);
    assert.deepEqual([page.state, page.attempts, page.request, page.outcome], ['refused', 0, null, { reason: 'credential_revoked' }], 'the page its client holds, refused with its version');
    assert.equal((await passagesOf(p.projectId)).length, 0, 'nothing written');
    assert.deepEqual([passageRequests(embeddings), transport.attempts.length], [1, 0], 'the passages\' vectors paid before the commit refused');
});

test('a key a rotation replaced writes until its overlap ends, and not after; an ended key writes nothing', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const { keys, key, appId } = await keyOf(p);
    // The heir issued at T0 and the old key shortened to the overlap's end, ten seconds later.
    await keys.replace(key, 'rotation', { heldBy: p.owner, spaceIds: [p.clusterId], operations: ['ingest'], createdAt: new Date(T0) }, new Date(T0 + 10_000));
    const w = await worker(t);
    w.setNow(9_999);
    await w.worker.start();
    const within = await enqueuedWithKey(p, 33, key, appId);
    await w.ended(3);
    assert.deepEqual(w.endings.map((e) => [e.state, e.outcome]), [['succeeded', { written: 1 }], ['succeeded', { written: 1 }], ['succeeded', { written: 1 }]], 'within the overlap');
    // Asked again with the operation's key, the write enqueued before the overlap's end committed past it: the key does not hold.
    const past = await enqueuedWithKey(p, 34, key, appId);
    w.setNow(10_000);
    // The queue's one timer, armed for the sweep's interval at most, and never a job's deadline, armed for longer: fired with
    // every timer, the deadline this stage's claim may have armed already ends it, deadline_exceeded.
    assert.ok(INGEST_JOB_DEADLINE_MS > INGEST_QUEUE_SWEEP_INTERVAL_MS, 'a job\'s deadline is never among the timers the lesson fires');
    w.timer.fireUpTo(INGEST_QUEUE_SWEEP_INTERVAL_MS);
    await w.ended(4);
    assert.deepEqual(w.endings.at(-1), { jobId: await stageOf({ jobId: past }), attempt: 1, state: 'refused', outcome: { reason: 'credential_revoked' } }, 'past the overlap');
    const [written] = await s.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.ingest_jobs WHERE job_id = ${within}`;
    assert.deepEqual((await rowsOf(p.projectId)).map((r) => r.document_id), [written!.document_id], 'the record of the write within the overlap alone');
});

test('a key whose holder lost the grant, or was barred, writes nothing at its commit, before any writer revokes it', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const keys = apiKeyWorld(s);
    await keys.admin(p.projectId, `admin-of-${p.projectId}`, p.owner);
    await keys.admin(p.projectId, `barred-of-${p.projectId}`, p.owner);
    const granted = await keyOf(p, { heldBy: `admin-of-${p.projectId}` });
    const barred = await keyOf(p, { heldBy: `barred-of-${p.projectId}` });
    const first = await stageOf({ jobId: await enqueuedWithKey(p, 35, granted.key, granted.appId) });
    const second = await stageOf({ jobId: await enqueuedWithKey(p, 36, barred.key, barred.appId) });
    await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${p.owner}
                WHERE project_id = ${p.projectId} AND subject = ${`admin-of-${p.projectId}`}`;
    await s.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${`barred-of-${p.projectId}`}, ${new Date(T0)})`;
    t.after(() => s.sql`DELETE FROM core.authentication_barriers WHERE subject = ${`barred-of-${p.projectId}`}`);
    const w = await worker(t);
    await w.worker.start();
    await w.ended(2);
    assert.deepEqual(new Set(w.endings.map((e) => JSON.stringify([e.jobId, e.state, e.outcome]))), new Set([
        JSON.stringify([first, 'refused', { reason: 'credential_revoked' }]), JSON.stringify([second, 'refused', { reason: 'credential_revoked' }]),
    ]));
    assert.equal((await passagesOf(p.projectId)).length, 0);
});

/** The statement `text` of a writer outside the worker, run and its transaction held open until `release`, or until the test ends; its backend's pid. */
async function heldStatement(t: TestContext, text: string, params: string[]): Promise<{ release: () => void; done: Promise<unknown>; pid: number }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: (pid: number) => void;
    const held = new Promise<number>((resolve) => { taken = resolve; });
    const done = s.sql.begin(async (tx) => {
        const [{ pid }] = await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`;
        await tx.unsafe(text, params);
        taken(pid!);
        await released;
    });
    const pid = await held;
    return { release, done, pid };
}

/** A row a writer outside the worker holds FOR UPDATE until `release`, or until the test ends: the statement `text`'s. */
const heldRow = (t: TestContext, text: string, params: string[]) => heldStatement(t, `${text} FOR UPDATE`, params);

/** Whether a backend of the scratch database waits for a row of `table`, as the server says. */
async function waitsOnRowOf(table: string): Promise<boolean> {
    const [{ relation }] = await s.sql<Array<{ relation: string }>>`SELECT ${table}::regclass::text AS relation`;
    return (await heldWaiters(s.sql, s.name)).some((w) => w.tuples.includes(relation));
}

/** Resolves once a backend of the scratch database waits for a row of `table`, as the server says. */
function waitingOnRowOf(t: TestContext, table: string): Promise<void> {
    return until(t, () => waitsOnRowOf(table), `a statement waiting on a row of ${table}`);
}

/** Resolves once a backend of the scratch database waits on the writer whose backend is `pid`, as the server says. */
function waitingOn(t: TestContext, pid: number): Promise<void> {
    return until(t, async () => (await s.sql`SELECT 1 FROM pg_stat_activity WHERE datname = ${s.name} AND ${pid}::int = ANY(pg_catalog.pg_blocking_pids(pid))`).length > 0,
        `a statement waiting on the writer ${pid}`);
}

/**
 * A key's write whose stage's commit waits on the Space's row, which a writer holds, as a rekey starting does; the worker's clock a
 * second before the key's end until then, and `meanwhile` once the commit waits; then the row let go. The stage's end and what it wrote.
 */
async function commitWaitingOnTheSpace(t: TestContext, memory: number, meanwhile: (w: Awaited<ReturnType<typeof worker>>) => void) {
    await emptyQueue();
    const p = await project();
    const { key, appId } = await keyOf(p, { expiresAt: new Date(T0 + 60_000) });
    const jobId = await enqueuedWithKey(p, memory, key, appId);
    const space = await heldRow(t, 'SELECT 1 FROM core.clusters WHERE project_id = $1 AND cluster_id = $2', [p.projectId, p.clusterId]);
    const w = await worker(t);
    w.setNow(59_000);
    await w.worker.start();
    await waitingOnRowOf(t, 'core.clusters');
    meanwhile(w);
    space.release();
    await space.done;
    await w.ended(1);
    return { ending: w.endings[0], expected: await stageOf({ jobId }), rows: (await passagesOf(p.projectId)).length };
}

test('a key whose end comes while its stage\'s commit waits on a row another writer holds writes nothing: the end compared at an instant read after the wait', WAITS, async (t) => {
    const ended = await commitWaitingOnTheSpace(t, 39, (w) => w.setNow(60_000));
    assert.deepEqual(ended.ending, { jobId: ended.expected, attempt: 1, state: 'refused', outcome: { reason: 'credential_revoked' } });
    assert.equal(ended.rows, 0, 'nothing written');
});

test('the control: the same wait, the key still open when the row is let go, and the stage is written', WAITS, async (t) => {
    const open = await commitWaitingOnTheSpace(t, 40, (w) => w.setNow(59_999));
    assert.deepEqual(open.ending, { jobId: open.expected, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    assert.equal(open.rows, 1);
});

test('a key whose end comes while its stage waits, after its write facts, on a row of the version it replaces writes nothing: compared again after the last lock, the version as it was', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const { key, appId } = await keyOf(p, { expiresAt: new Date(T0 + 60_000) });
    const w = await worker(t);
    w.setNow(59_000);
    await w.worker.start();
    // The memory's version written once, while the key holds: the control, in the same run.
    const first = await enqueuedWithKey(p, 41, key, appId);
    await w.ended(3);
    assert.deepEqual(w.endings[0], { jobId: await stageOf({ jobId: first }), attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    const before = await s.sql`SELECT document_id, ordinal, xmin::text AS version FROM core.passages WHERE project_id = ${p.projectId}`;
    // Written again, the version's passage held by another writer: the stage's facts hold the key, then its replacement of the version
    // before waits on the passage, and the key's end comes meanwhile.
    const passage = await heldRow(t, 'SELECT 1 FROM core.passages WHERE project_id = $1', [p.projectId]);
    const second = await enqueuedWithKey(p, 41, key, appId);
    await waitingOn(t, passage.pid);
    w.setNow(60_000);
    passage.release();
    await passage.done;
    await w.ended(4);
    assert.deepEqual(w.endings[3], { jobId: await stageOf({ jobId: second }), attempt: 1, state: 'refused', outcome: { reason: 'credential_revoked' } });
    assert.deepEqual(await s.sql`SELECT document_id, ordinal, xmin::text AS version FROM core.passages WHERE project_id = ${p.projectId}`, before,
        'the version as the first write left it');
});

/**
 * A key's write whose stage's last two waits come after its write facts: its pages' end, on the page's row, which a writer holds as an
 * asking again of its operation does, and then the fence, on the stage's row, held before the page's is let go. The worker's clock is a
 * second before the key's end until `when`, then at `at`. The stage's end and what it wrote.
 */
async function lastStatementsWaiting(t: TestContext, memory: number, when: 'its page\'s end' | 'the fence', at: number) {
    await emptyQueue();
    const p = await project();
    const { key, appId } = await keyOf(p, { expiresAt: new Date(T0 + 60_000) });
    const jobId = await enqueuedWithKey(p, memory, key, appId);
    const stage = await stageOf({ jobId });
    const page = await heldRow(t, 'SELECT 1 FROM core.ingest_jobs WHERE job_id = $1', [jobId]);
    const w = await worker(t);
    w.setNow(59_000);
    await w.worker.start();
    await waitingOn(t, page.pid);
    if (when === 'its page\'s end') w.setNow(at);
    const own = await heldRow(t, 'SELECT 1 FROM core.ingest_jobs WHERE job_id = $1', [stage]);
    page.release();
    await page.done;
    await waitingOn(t, own.pid);
    if (when === 'the fence') w.setNow(at);
    own.release();
    await own.done;
    await w.ended(1);
    return { ending: w.endings[0], expected: stage, rows: (await passagesOf(p.projectId)).length };
}

test('a key whose end comes while its stage\'s end of its page waits on the page\'s row writes nothing: its end compared just before the COMMIT', WAITS, async (t) => {
    const ended = await lastStatementsWaiting(t, 42, 'its page\'s end', 60_000);
    assert.deepEqual([ended.ending, ended.rows], [{ jobId: ended.expected, attempt: 1, state: 'refused', outcome: { reason: 'credential_revoked' } }, 0]);
});

test('a key whose end comes while the fence waits on the stage\'s row, its transaction\'s last statement, writes nothing', WAITS, async (t) => {
    const ended = await lastStatementsWaiting(t, 43, 'the fence', 60_000);
    assert.deepEqual([ended.ending, ended.rows], [{ jobId: ended.expected, attempt: 1, state: 'refused', outcome: { reason: 'credential_revoked' } }, 0]);
});

test('the control: the same two waits, the key still open at the COMMIT, and the stage is written', WAITS, async (t) => {
    const open = await lastStatementsWaiting(t, 44, 'the fence', 59_999);
    assert.deepEqual([open.ending, open.rows], [{ jobId: open.expected, attempt: 1, state: 'succeeded', outcome: { written: 1 } }, 1]);
});

test('a key\'s stage costs its transaction no statement more than a session\'s: the key read in the facts statement the stage makes anyway', WAITS, async (t) => {
    await emptyQueue();
    const log = await statementLog(url());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 4 });
    t.after(() => logged.close());
    const w = await worker(t, { database: logged });
    await w.worker.start();
    // The first stage's transaction, as the server logged it: from its BEGIN to its COMMIT, less what the worker's other
    // connections sent meanwhile -- a claim, the next instant due, a connection's first read of the array types.
    const others = /^with "turn" as|^\(select "available_at"|pg_catalog\.pg_type/;
    const committed = () => {
        const all = log.statements().map((text) => text.trim().toLowerCase()).filter((text) => !others.test(text));
        const begin = all.findIndex((text) => text.startsWith('begin'));
        const end = all.findIndex((text, i) => i > begin && text === 'commit');
        return all.slice(begin, end + 1);
    };
    const p = await project();
    log.clear();
    const bySession = job(p, 37);
    await enqueueIngestJob(s.db, bySession, new Date(T0));
    await w.ended(1);
    assert.equal(w.endings.at(-1)?.state, 'succeeded');
    const sessionCommit = committed();
    // The session's version's later stages run to their end before the key's write, so that its first stage's transaction is the log's.
    await w.freed(3);
    await until(t, () => logged.connections().held === 0, 'the worker idle');
    const { key, appId } = await keyOf(p);
    log.clear();
    await enqueuedWithKey(p, 38, key, appId);
    await w.ended(4);
    assert.equal(w.endings.at(-1)?.state, 'succeeded');
    const keyCommit = committed();
    t.diagnostic(`a session's stage ${sessionCommit.length} statements, a key's ${keyCommit.length}`);
    assert.equal(keyCommit.length, sessionCommit.length, `the same number of statements:\n${sessionCommit.join('\n')}\n--\n${keyCommit.join('\n')}`);
    // The facts statement is where they differ, and the key's is read there, FOR SHARE, after the grant and the Space.
    const facts = keyCommit.filter((text) => text.includes('"api_keys"'));
    assert.equal(facts.length, 1, 'the key is read in one statement of the stage');
    assert.match(facts[0]!, /for share/);
    assert.ok(facts[0]!.includes('"project_admins"') && facts[0]!.includes('"clusters"'), 'beside the grant and the Space');
});

// ------------------------------------------------------------------------------------------------- a stage that writes nothing

/**
 * A write's document erased since the write was received -- its row, its receipts and its pages' rows with it --, so that its version's
 * first stage finds no document and writes nothing: ended in a transaction of its own, under the write gate and its fence
 * (documentStages.ts, endStageUnwritten).
 */
async function erasedDocumentOf(jobId: string): Promise<void> {
    await s.sql`DELETE FROM core.documents d USING core.ingest_jobs j WHERE j.job_id = ${jobId} AND d.project_id = j.project_id AND d.document_id = j.document_id`;
}

/** What a stage that writes nothing ends with, as its guard left it: nothing written, as a newer write left the document (documentStages.ts, STAGE_ENDS.left). */
const LEFT = { written: 0, unchanged: 'older_version' } as const;

/** The holder's barrier, as a bar writes it, taken away when the test ends: the barriers are the cluster's, not a project's. */
async function barred(t: TestContext, subject: string): Promise<void> {
    await s.sql`INSERT INTO core.authentication_barriers (subject, barred_at) VALUES (${subject}, ${new Date(T0)})`;
    t.after(() => s.sql`DELETE FROM core.authentication_barriers WHERE subject = ${subject}`);
}

// @lesson -- red where a family of no fact returns from the stage's transaction ahead of any decision and the worker writes the
// job's end on its own, under the lease alone: a job its key enqueued while live ends succeeded with that key revoked, ended, its
// holder's grant revoked or its holder barred, where the contract ends it refused, credential_revoked. Five cases, the live key their
// control, on a stage that writes nothing.
for (const death of ['live', 'revoked', 'ended', 'grant', 'barred'] as const) {
    const what = death === 'live' ? 'live: the stage succeeds, nothing written' : `${death}: the stage ends refused, credential_revoked, nothing written`;
    test(`a key's stage that writes nothing, its document erased since its write, its key ${what}`, WAITS, async (t) => {
        await emptyQueue();
        const p = await project();
        const holder = death === 'grant' ? `granted-${p.projectId}` : p.owner;
        if (death === 'grant') await apiKeyWorld(s).admin(p.projectId, holder, p.owner);
        const { keys, key, appId } = await keyOf(p, { heldBy: holder, expiresAt: new Date(T0 + 60_000) });
        const pageJobId = await enqueuedWithKey(p, 50, key, appId);
        const jobId = await stageOf({ jobId: pageJobId });
        await erasedDocumentOf(pageJobId);
        if (death === 'revoked') await keys.revoke(key.keyId, new Date(T0));
        if (death === 'grant') {
            await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${p.owner} WHERE project_id = ${p.projectId} AND subject = ${holder}`;
        }
        if (death === 'barred') await barred(t, holder);
        const embeddings = embeddingDouble();
        const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
        if (death === 'ended') w.setNow(60_000);
        await w.worker.start();
        await w.ended(1);
        const row = await jobRow(jobId);
        const expected = death === 'live' ? ['succeeded', LEFT] : ['refused', { reason: 'credential_revoked' }];
        assert.deepEqual([row.state, row.outcome, (await passagesOf(p.projectId)).length, embeddings.requests.length], [...expected, 0, 0]);
        assert.deepEqual(w.endings, [{ jobId, attempt: 1, state: row.state, outcome: row.outcome }], 'told as written');
    });
}

type Project = Awaited<ReturnType<typeof project>>;

/**
 * A worker's client whose stages run `during` once, when the first transaction of a stage's begins -- after its source is read and its
 * vectors are paid, before its commit's statements --, as a writer beside it would, then go on.
 */
function beforeTransaction(handle: DatabaseHandle, during: () => Promise<void>): DatabaseHandle {
    let ran = false;
    const hooked = (db: DatabaseHandle['db']) => new Proxy(db, {
        get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (prop !== 'transaction') return typeof value === 'function' ? value.bind(target) : value;
            return async (...args: unknown[]) => {
                if (!ran) {
                    ran = true;
                    await during();
                }
                return (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
            };
        },
    });
    return { ...handle, forRequest: (signal: AbortSignal) => hooked(handle.forRequest(signal)) };
}

/**
 * A case of the paired oracle: the write, written before the worker runs with what the case changes then, and the worker's clock
 * past T0; what the case changes while the stage runs, before its transaction; the end both ways, a state and an outcome's reason;
 * and, where the two ways part, each way's end.
 */
type PairedCase = {
    readonly name: string;
    readonly arrange: (t: TestContext, p: Project) => Promise<{ readonly jobId: string; readonly at?: number }>;
    readonly during?: (p: Project) => Promise<void>;
    readonly end: readonly [string, string | null];
    readonly apart?: { readonly nothing: readonly [string, unknown]; readonly written: readonly [string, unknown] };
};

/** A key's write of the project's app, its key held by `heldBy` (the owner unless given), written as its admission does: its page's id. */
async function keyJobOf(p: Project, spec: { readonly heldBy?: string; readonly expiresAt?: Date } = {}) {
    const written = await keyOf(p, spec);
    return { ...written, jobId: await enqueuedWithKey(p, 70, written.key, written.appId) };
}

/** A subject's write, the owner's unless `subject` is given, enqueued as its admission does: its page's id. */
async function subjectJobOf(p: Project, subject = p.owner): Promise<{ jobId: string }> {
    const j = { ...job(p, 70), subject };
    await enqueueIngestJob(s.db, j, new Date(T0));
    return { jobId: j.jobId };
}

const tombstone = async (p: Project) => { await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${p.projectId}`; };
const replace = async (p: Project) => { await s.sql`UPDATE core.projects SET incarnation_id = gen_random_uuid() WHERE project_id = ${p.projectId}`; };
const moveEpoch = (p: Project) => rotatedByHand(s.sql, p.projectId, p.clusterId, 0, 1);

const PAIRED_CASES: readonly PairedCase[] = [
    { name: 'a live key', arrange: async (_, p) => keyJobOf(p), end: ['succeeded', null] },
    { name: 'a key revoked', arrange: async (_, p) => { const k = await keyJobOf(p); await k.keys.revoke(k.key.keyId, new Date(T0)); return k; },
        end: ['refused', 'credential_revoked'] },
    { name: 'a key ended at the commit\'s instant', arrange: async (_, p) => ({ ...(await keyJobOf(p, { expiresAt: new Date(T0 + 60_000) })), at: 60_000 }),
        end: ['refused', 'credential_revoked'] },
    { name: 'a key past its rotation\'s overlap', arrange: async (_, p) => {
        const k = await keyJobOf(p);
        await k.keys.replace(k.key, 'rotation', { heldBy: p.owner, spaceIds: [p.clusterId], operations: ['ingest'], createdAt: new Date(T0) }, new Date(T0 + 10_000));
        return { ...k, at: 10_000 };
    }, end: ['refused', 'credential_revoked'] },
    { name: 'a key whose holder lost the grant', arrange: async (_, p) => {
        const holder = `granted-${p.projectId}`;
        await apiKeyWorld(s).admin(p.projectId, holder, p.owner);
        const k = await keyJobOf(p, { heldBy: holder });
        await s.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = ${p.owner} WHERE project_id = ${p.projectId} AND subject = ${holder}`;
        return k;
    }, end: ['refused', 'credential_revoked'] },
    { name: 'a key whose holder is barred', arrange: async (t, p) => {
        const holder = `barred-${p.projectId}`;
        await apiKeyWorld(s).admin(p.projectId, holder, p.owner);
        const k = await keyJobOf(p, { heldBy: holder });
        await barred(t, holder);
        return k;
    }, end: ['refused', 'credential_revoked'] },
    { name: 'a key whose project is tombstoned while its stage runs', arrange: async (_, p) => keyJobOf(p), during: tombstone,
        end: ['refused', 'credential_revoked'] },
    { name: 'a key whose project is replaced while its stage runs', arrange: async (_, p) => keyJobOf(p), during: replace,
        end: ['abandoned', 'project_replaced'] },
    { name: 'a subject', arrange: async (_, p) => subjectJobOf(p), end: ['succeeded', null] },
    { name: 'a subject whose project is replaced while its stage runs', arrange: async (_, p) => subjectJobOf(p), during: replace,
        end: ['abandoned', 'project_replaced'] },
    // A stage that writes nothing is asked the write decision as one that writes is (documentStages.ts, runStage and
    // endStageUnwritten): a subject's project gone, or its membership, decide both ways.
    { name: 'a subject whose project is deleted while its stage runs', arrange: async (_, p) => subjectJobOf(p), during: tombstone,
        end: ['refused', 'project_not_found'] },
    { name: 'a subject who holds nothing of the Space', arrange: async (_, p) => subjectJobOf(p, `former-${p.owner}`),
        end: ['refused', 'not_a_member'] },
    // Apart: a stage that writes nothing saves no ciphertext, so the Space's own epoch is the one its gate compares; one that writes a
    // page's at another epoch is brought to it: the masker reseals, and the stage writes.
    { name: 'a subject\'s Space at another epoch', arrange: async (_, p) => { const j = await subjectJobOf(p); await moveEpoch(p); return j; },
        end: ['succeeded', null], apart: { nothing: ['succeeded', LEFT], written: ['succeeded', { written: 1 }] } },
    { name: 'a key\'s Space at another epoch', arrange: async (_, p) => { const k = await keyJobOf(p); await moveEpoch(p); return k; },
        end: ['succeeded', null], apart: { nothing: ['succeeded', LEFT], written: ['succeeded', { written: 1 }] } },
];

/**
 * One way of a case: its project made fresh, its write's first stage run by a worker of its own, its document erased first for the way
 * that writes nothing; the worker closed once the stage has ended.
 */
async function pairedEnd(t: TestContext, c: PairedCase, way: 'nothing' | 'written') {
    await emptyQueue();
    const p = await project();
    const { jobId: pageJobId, at } = await c.arrange(t, p);
    const jobId = await stageOf({ jobId: pageJobId });
    if (way === 'nothing') await erasedDocumentOf(pageJobId);
    const reseal = resealingMasker();
    const w = await worker(t, {
        wrap: (database) => beforeTransaction(database, async () => { await c.during?.(p); }),
        masker: { epochReseal: reseal.epochReseal, derivedMask: derivedMaskAsSent().derivedMask, ...UNBOUNDED_PLACES },
    });
    if (at !== undefined) w.setNow(at);
    await w.worker.start();
    await w.ended(1);
    await w.worker.close({ drainMs: 1 });
    const row = await jobRow(jobId);
    return { state: row.state, outcome: row.outcome, rows: (await passagesOf(p.projectId)).length, told: w.endings[0], jobId };
}

const reasonOf = (outcome: unknown): string | null => (outcome as { reason?: string } | null)?.reason ?? null;

// The paired oracle: each case run with a stage that writes nothing and with one that writes
// ends in the same state and for the same reason, but where the stage that writes nothing holds no ciphertext to bring to its Space's
// epoch.
for (const c of PAIRED_CASES) {
    test(`the paired oracle: ${c.name}, with a stage that writes nothing and with one that writes, ends ${c.apart === undefined ? 'the same' : 'as each way holds its ciphertexts'}`, WAITS, async (t) => {
        const nothing = await pairedEnd(t, c, 'nothing');
        const written = await pairedEnd(t, c, 'written');
        for (const [way, end] of [['nothing written', nothing], ['written', written]] as const) {
            assert.deepEqual([end.told?.jobId, end.told?.state], [end.jobId, end.state], `${way}: told as written`);
            assert.equal(end.rows, way === 'written' && end.state === 'succeeded' ? 1 : 0, `${way}: its rows`);
        }
        if (c.apart === undefined) {
            assert.deepEqual([[nothing.state, reasonOf(nothing.outcome)], [written.state, reasonOf(written.outcome)]], [c.end, c.end]);
            if (c.end[0] === 'succeeded') assert.deepEqual([nothing.outcome, written.outcome], [LEFT, { written: 1 }]);
        } else {
            assert.deepEqual([[nothing.state, nothing.outcome], [written.state, written.outcome]], [c.apart.nothing, c.apart.written]);
        }
    });
}

/**
 * A key's stage that writes nothing, its transaction waiting on the row of `place` a writer outside the worker holds: the project's, its
 * holder's grant, the Space's or the key's, held before the worker runs; or the stage's own, held once it runs, since a claim passes a
 * held row over. The worker's clock a second before the key's end until the wait, then at `at`; then the row let go.
 */
async function emptyCommitWaitingOn(t: TestContext, place: 'project' | 'grant' | 'Space' | 'key' | 'job', at: number) {
    await emptyQueue();
    const p = await project();
    const holder = `granted-${p.projectId}`;
    await apiKeyWorld(s).admin(p.projectId, holder, p.owner);
    const { key, appId } = await keyOf(p, { heldBy: holder, expiresAt: new Date(T0 + 60_000) });
    const pageJobId = await enqueuedWithKey(p, 80, key, appId);
    const jobId = await stageOf({ jobId: pageJobId });
    await erasedDocumentOf(pageJobId);
    const rows = {
        project: ['core.projects', 'SELECT 1 FROM core.projects WHERE project_id = $1', [p.projectId]],
        grant: ['core.project_admins', 'SELECT 1 FROM core.project_admins WHERE project_id = $1 AND subject = $2', [p.projectId, holder]],
        Space: ['core.clusters', 'SELECT 1 FROM core.clusters WHERE project_id = $1 AND cluster_id = $2', [p.projectId, p.clusterId]],
        key: ['core.api_keys', 'SELECT 1 FROM core.api_keys WHERE key_id = $1', [key.keyId]],
        job: ['core.ingest_jobs', 'SELECT 1 FROM core.ingest_jobs WHERE job_id = $1', [jobId]],
    } as const;
    const [table, text, params] = rows[place];
    let held: Promise<{ release: () => void; done: Promise<unknown> }> | null = place === 'job' ? null : heldRow(t, text, [...params]);
    await held;
    const w = await worker(t, { wrap: (database) => beforeTransaction(database, async () => { if (place === 'job') await (held = heldRow(t, text, [...params])); }) });
    w.setNow(59_000);
    await w.worker.start();
    await waitingOnRowOf(t, table);
    w.setNow(at);
    const row = await held!;
    row.release();
    await row.done;
    await w.ended(1);
    return { ending: w.endings[0], expected: jobId, rows: (await passagesOf(p.projectId)).length };
}

for (const place of ['project', 'grant', 'Space', 'key', 'job'] as const) {
    const lock = place === 'job' ? 'the stage\'s row, which the fence writes' : `the ${place}'s row, which its statement of facts locks`;
    test(`a key's stage that writes nothing whose key ends while its transaction waits on ${lock} writes nothing: credential_revoked`, WAITS, async (t) => {
        const ended = await emptyCommitWaitingOn(t, place, 60_000);
        assert.deepEqual([ended.ending, ended.rows], [{ jobId: ended.expected, attempt: 1, state: 'refused', outcome: { reason: 'credential_revoked' } }, 0]);
    });
    test(`the control: the same wait on ${lock}, the key still open when the row is let go, and the stage succeeds`, WAITS, async (t) => {
        const open = await emptyCommitWaitingOn(t, place, 59_999);
        assert.deepEqual([open.ending, open.rows], [{ jobId: open.expected, attempt: 1, state: 'succeeded', outcome: LEFT }, 0]);
    });
}

// A deletion meets a stage's end as it meets its commit. The end holds the project FOR SHARE, as a commit's facts hold it: a deletion
// that comes while the end waits on the job's row waits for the end; one in progress when the end comes is waited for and seen, never
// a deletion committed during the wait read as one after its success, nor the project the end returns older than the one it updated.
for (const writer of ['subject', 'key'] as const) {
    for (const way of ['nothing', 'written'] as const) {
        const stage = `a ${writer}'s stage that ${way === 'nothing' ? 'writes nothing' : 'writes'}`;
        test(`${stage}, its end waiting on its job's row: a deletion that comes meanwhile waits for the end, which succeeds`, WAITS, async (t) => {
            await emptyQueue();
            const p = await project();
            const { jobId: pageJobId } = writer === 'subject' ? await subjectJobOf(p) : await keyJobOf(p);
            const jobId = await stageOf({ jobId: pageJobId });
            if (way === 'nothing') await erasedDocumentOf(pageJobId);
            let held: Promise<{ release: () => void; done: Promise<unknown> }> | null = null;
            const w = await worker(t, { wrap: (database) => beforeTransaction(database, async () => { await (held = heldRow(t, 'SELECT 1 FROM core.ingest_jobs WHERE job_id = $1', [jobId])); }) });
            await w.worker.start();
            await waitingOnRowOf(t, 'core.ingest_jobs');
            let deleted = false;
            const deletion = tombstone(p).then(() => { deleted = true; });
            await until(t, async () => deleted || await waitsOnRowOf('core.projects'), 'the deletion waiting, or done');
            assert.equal(deleted, false, 'the deletion waits for the stage\'s end');
            const row = await held!;
            row.release();
            await row.done;
            await w.ended(1);
            await deletion;
            const written = way === 'nothing' ? 0 : 1;
            assert.deepEqual([w.endings[0], (await passagesOf(p.projectId)).length], [{ jobId, attempt: 1, state: 'succeeded', outcome: way === 'nothing' ? LEFT : { written } }, written]);
        });
        const [state, reason] = writer === 'key' ? ['refused', 'credential_revoked'] : ['refused', 'project_not_found'];
        test(`${stage}, a deletion in progress when its end comes: the end waits for it and sees it, ${state} ${reason}`, WAITS, async (t) => {
            await emptyQueue();
            const p = await project();
            const { jobId: pageJobId } = writer === 'subject' ? await subjectJobOf(p) : await keyJobOf(p);
            const jobId = await stageOf({ jobId: pageJobId });
            if (way === 'nothing') await erasedDocumentOf(pageJobId);
            let held: Promise<{ release: () => void; done: Promise<unknown> }> | null = null;
            const w = await worker(t, { wrap: (database) => beforeTransaction(database, async () => { await (held = heldStatement(t, 'UPDATE core.projects SET deleted_at = now() WHERE project_id = $1', [p.projectId])); }) });
            await w.worker.start();
            await waitingOnRowOf(t, 'core.projects');
            const deletion = await held!;
            deletion.release();
            await deletion.done;
            await w.ended(1);
            assert.deepEqual([w.endings[0], (await passagesOf(p.projectId)).length], [{ jobId, attempt: 1, state, outcome: { reason } }, 0]);
        });
    }
}

test('a first stage, counted through the worker, a subject\'s and a key\'s alike but for their facts: one that writes nothing, its source read, then its facts and its end between a BEGIN and a COMMIT; one that writes, its whole transaction', WAITS, async (t) => {
    await emptyQueue();
    const log = await statementLog(url());
    t.after(() => log.close());
    const logged = connectDatabase(log.url, { max: 4 });
    t.after(() => logged.close());
    const p = await project();
    const { key, appId } = await keyOf(p);
    const counted: Record<string, string[]> = {};
    for (const [name, way, enqueue] of [
        ['a subject\'s, nothing written', 'nothing', async () => { const j = job(p, 90); await enqueueIngestJob(s.db, j, new Date(T0)); return j.jobId; }],
        ['a key\'s, nothing written', 'nothing', () => enqueuedWithKey(p, 91, key, appId)],
        ['a subject\'s, written', 'written', async () => { const j = job(p, 92); await enqueueIngestJob(s.db, j, new Date(T0)); return j.jobId; }],
        ['a key\'s, written', 'written', () => enqueuedWithKey(p, 93, key, appId)],
    ] as const) {
        await emptyQueue();
        const pageJobId = await enqueue();
        if (way === 'nothing') await erasedDocumentOf(pageJobId);
        const w = await worker(t, { database: logged });
        log.clear();
        await w.worker.start();
        await w.ended(1);
        assert.equal(w.endings[0]?.state, 'succeeded', name);
        await w.worker.close({ drainMs: 1 });
        counted[name] = stageStatements(log);
    }
    t.diagnostic(JSON.stringify(counted));
    const nothing = (facts: string) => ['claim, with the project read', 'the source, with the mark', 'begin', facts, 'the stage\'s end', 'commit'];
    const written = (facts: string) => ['claim, with the project read', 'the source, with the mark', 'begin', 'the transition, its change row with it', 'the pages it takes, locked, their writes recorded', facts,
        'the records\' writes', 'the forms replaced', 'the passages replaced', 'the passages written, their words with them', 'the pages\' vocabulary', 'the registry', 'the page\'s end',
        'the next stage, a step asked', 'its notification', 'the stage\'s end', 'commit'];
    assert.deepEqual(counted, {
        'a subject\'s, nothing written': nothing('the write facts'),
        'a key\'s, nothing written': nothing('the key\'s facts'),
        'a subject\'s, written': written('the write facts'),
        'a key\'s, written': written('the key\'s facts'),
    });
});

test('a first stage, its round trips at the relay, cold on a pool that opens its connection and warm on it after, a subject\'s and a key\'s alike: one that writes nothing, its read and four statements in eight; one that writes, its read and fifteen statements in twenty-nine', WAITS, async (t) => {
    await emptyQueue();
    const relay = await heldRelay(url());
    t.after(() => relay.close());
    const p = await project();
    const { key, appId } = await keyOf(p);
    const pages: string[] = [];
    for (let n = 0; n < 4; n++) { const j = job(p, 94 + n); await enqueueIngestJob(s.db, j, new Date(T0 + n)); pages.push(j.jobId); }
    for (let n = 0; n < 4; n++) pages.push(await enqueuedWithKey(p, 98 + n, key, appId));
    // The first two of each writer's write nothing, their documents erased since; the other two write their passage.
    const erased = new Set([pages[0], pages[1], pages[4], pages[5]]);
    for (const page of erased) await erasedDocumentOf(page);
    const stageOfPage = new Map(await Promise.all(pages.map(async (page) => [await stageOf({ jobId: page }), page] as const)));
    const claimed = (await claimIngestJobsCounting(s.db, new Date(T0 + 10), 8, new Date(T0 + 600_000))).jobs;
    const of = (kind: ClaimedStageJob['actorKind'], writes: boolean) => claimed.filter((c): c is ClaimedStageJob => c.kind === 'stage' && c.actorKind === kind
        && erased.has(stageOfPage.get(c.jobId) ?? '') !== writes);
    assert.deepEqual([of('subject', false), of('api_key', false), of('subject', true), of('api_key', true)].map((jobs) => jobs.length), [2, 2, 2, 2]);
    const unit = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0));
    const at = () => new Date(T0 + 20);
    // As the worker runs each (ingestWorker.ts, attempt): its first stage, on the pool's one connection.
    const measure = async (jobs: readonly ClaimedStageJob[]) => {
        const pool = connectDatabase(relay.url, { max: 1 });
        t.after(() => pool.close());
        const out: Array<{ connections: number; roundTrips: number }> = [];
        for (const c of jobs) {
            const before = relay.counts();
            const ran = await runStageOne({
                db: pool.db, embed: async (texts) => texts.map(() => unit), now: at,
                reseal: () => Promise.reject(new Error('no rotation')), readTypeMap: () => Promise.reject(new Error('no correction')),
            }, stagedJob(c, TEST_CHANGE_OWNERS));
            assert.ok(ran.kind === 'committed' || ran.kind === 'left', JSON.stringify(ran));
            const after = relay.counts();
            out.push({ connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips });
        }
        return out;
    };
    const nothing = { subject: await measure(of('subject', false)), key: await measure(of('api_key', false)) };
    const written = { subject: await measure(of('subject', true)), key: await measure(of('api_key', true)) };
    // What opening a connection costs here, through the same relay, as the job route's round trips test measures it.
    const calibration = connectDatabase(relay.url, { max: 1 });
    t.after(() => calibration.close());
    const read: number[] = [];
    for (let i = 0; i < 2; i++) {
        const before = relay.counts().roundTrips;
        await nextIngestJobDue(calibration.db, at());
        read.push(relay.counts().roundTrips - before);
    }
    const opening = read[0]! - read[1]!;
    t.diagnostic(`nothing written ${JSON.stringify(nothing)}, written ${JSON.stringify(written)}, a connection's opening ${opening}`);
    // A stage that writes nothing: its source's read, two round trips; BEGIN and COMMIT one each, its facts and its end two each. One
    // that writes: its read, two; BEGIN, the next stage's notification, a statement of no parameter, and COMMIT one each; and its twelve
    // statements with parameters two each, the lock of the pages it takes and its pages' vocabulary among them.
    const ofNothing = [{ connections: 1, roundTrips: opening + 8 }, { connections: 0, roundTrips: 8 }];
    const ofWrites = [{ connections: 1, roundTrips: opening + 29 }, { connections: 0, roundTrips: 29 }];
    assert.deepEqual({ nothing, written }, { nothing: { subject: ofNothing, key: ofNothing }, written: { subject: ofWrites, key: ofWrites } });
    for (const c of claimed) assert.equal((await jobRow(c.jobId)).state, 'succeeded');
});

// ONE RULE FOR A STAGE'S CALLS, AND NO BINDING FAILURE SWALLOWED (services/core/src/model/workCalls.ts). Ordered by held calls and
// the worker's own endings, never by time.

test('a stage\'s stop aborts its calls in flight at once and starts none after it: no request past the ones in flight, every request\'s signal aborted; with no stop, the next request starts', WAITS, async (t) => {
    for (const stopped of [true, false]) {
        await emptyQueue();
        const p = await project();
        const held = heldEmbeddings();
        const w = await worker(t, { embeddings: { transport: held.transport, embeddingModelName: 'text-embedding-3-large' } });
        // A version of one more batch of passages than requests go at once: EMBEDDING_CONCURRENCY in flight, the next queued.
        const j = job(p, stopped ? 4710 : 4711, paragraphs(EMBEDDING_CONCURRENCY * EMBEDDING_BATCH_TEXTS + 1, 'P'));
        await enqueueIngestJob(s.db, j, new Date(T0));
        const stage = await stageOf(j);
        await w.worker.start();
        await held.arrived(EMBEDDING_CONCURRENCY);
        assert.equal(held.calls.length, EMBEDDING_CONCURRENCY, 'the requests in flight, the next queued');
        if (stopped) {
            held.calls[0]!.reject(new ModelCallStopped({ status: 403, code: 'tenant_offboarded' }));
            await w.ended(1);
            // @lesson -- red where a stop aborts nothing and the lanes go on: four calls run on, and a sixth node starts after
            // the job's end.
            assert.deepEqual(held.calls.map((c) => c.signal?.aborted), Array.from({ length: EMBEDDING_CONCURRENCY }, () => true), 'every request of the stage aborted');
            for (const each of held.calls) each.resolve(embedded(each.request));
            await new Promise<void>((resolve) => setImmediate(resolve));
            assert.equal(held.calls.length, EMBEDDING_CONCURRENCY, 'the next request never started');
            assert.deepEqual([w.endings[0]?.jobId, w.endings[0]?.state, (await jobRow(stage)).state], [stage, 'failed', 'failed']);
        } else {
            for (const each of held.calls) each.resolve(embedded(each.request));
            await held.arrived(EMBEDDING_CONCURRENCY + 1);
            // The control's stage ends without writing its passages: a quota, at the request that started.
            held.calls[EMBEDDING_CONCURRENCY]!.reject(new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: 120_000 }));
            await w.ended(1);
            assert.equal(held.calls.length, EMBEDDING_CONCURRENCY + 1, 'the control: with no stop, the next request starts');
        }
        await w.worker.close({ drainMs: 1 });
    }
});

test('on a stage\'s last attempt, a 503 one request met before another request\'s quota: the stage waits for the request in flight, and is deferred, its attempt uncounted', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const held = heldEmbeddings();
    const w = await worker(t, { embeddings: { transport: held.transport, embeddingModelName: 'text-embedding-3-large' } });
    const j = job(p, 4712, paragraphs(EMBEDDING_BATCH_TEXTS + 1));
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await s.sql`UPDATE core.ingest_jobs SET attempts = ${INGEST_JOB_ATTEMPTS - 1} WHERE job_id = ${stage}`;
    await w.worker.start();
    await held.arrived(2);
    held.calls[0]!.reject(new ModelCallRetryable({ status: 503, retryAfterMs: 60_000 }));
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual([w.endings.length, held.calls[1]!.signal?.aborted], [0, false], 'a retry aborts nothing: the stage waits for the request in flight');
    held.calls[1]!.reject(new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: 120_000 }));
    await w.ended(1);
    const row = await jobRow(stage);
    // @lesson -- red where the first failure in time decides: on its last attempt the job fails on the 503, where the quota behind
    // it defers it, its attempt uncounted.
    assert.deepEqual([w.endings[0]?.state, row.state, row.attempts, row.deferrals], ['deferred', 'queued', INGEST_JOB_ATTEMPTS - 1, 1]);
    assert.equal(row.available_at.getTime(), T0 + 120_000);
    assert.equal(held.calls.length, 2);
});

/**
 * A version's doors: each call site of its stages' calls, by the label its calls carry and the stage it is of; none has a fallback. `away`, what the stage comes to
 * where its provider does not take the door's call: put off, where a later stage had none taken before it.
 */
const DOORS = [
    { door: 'the passages\' vectors', embedding: PASSAGES, stage: 0, away: 'retried' },
    { door: 'the brief\'s call', model: BRIEF_CALLER, stage: 1, away: 'deferred' },
    { door: 'the schema step\'s call', model: SCHEMA_CALLER, stage: 2, away: 'deferred' },
    { door: 'a section\'s records\' call', model: RECORDS_CALLER, stage: 2, away: 'retried' },
    { door: 'the records\' vectors', embedding: RECORDS, stage: 2, away: 'retried' },
] as const;

/** The failure each outcome a door meets comes to, by its name. */
const FAILURE_OF = {
    'a stop': 'ModelCallStopped', 'a configuration': 'ModelCallMisconfigured', 'a deferral': 'ModelCallDeferred',
    'a retry spent': 'ModelCallRetryable', 'a refusal': 'ModelCallRefused',
} as const;

test('every door of a version\'s stages, every outcome: a stop, a configuration, a refusal fail its stage, a deferral defers it, and a retry spent tries it again, uncounted where it is a later stage\'s first call, none swallowed; and no call starts after the stage has ended, every call\'s signal aborted with it', WAITS, async (t) => {
    let memory = 4720;
    for (const door of DOORS) {
        await t.test(door.door, WAITS, async (st) => {
            for (const [what, outcome, ending] of [
                ['a stop', { stop: 'TEST' }, 'failed'], ['a configuration', { misconfigured: 'TEST' }, 'failed'], ['a deferral', { defer: 120_000 }, 'deferred'],
                ['a retry spent', { fail: 'TEST' }, door.away], ['a refusal', { refuse: 'TEST' }, 'failed'],
            ] as const) {
                await emptyQueue();
                const p = await project();
                // Each call as it arrives: its signal, and whether the stage of the door had ended.
                const seen: Array<{ readonly signal: AbortSignal | undefined; readonly late: boolean }> = [];
                let ended = () => false;
                const record = (signal: AbortSignal | undefined) => { seen.push({ signal, late: ended() }); };
                // A call of the records' that the provider could not take is made again while their time lasts: here it is over at the first.
                let past = () => {};
                const transport = providerDouble((sent) => {
                    record(sent.signal);
                    if (!('model' in door && sent.caller.startsWith(door.model))) return stageAnswer(sent.caller);
                    if (door.model === RECORDS_CALLER && what === 'a retry spent') past();
                    return outcome;
                });
                const embeddings = embeddingDouble((sent) => {
                    record(sent.signal);
                    return 'embedding' in door && sent.caller.startsWith(door.embedding) ? outcome : { embed: true };
                });
                const w = await worker(st, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
                ended = () => w.endings.length > door.stage;
                past = () => w.setNow(INGEST_JOB_DEADLINE_MS);
                const j = job(p, memory++);
                await enqueueIngestJob(s.db, j, new Date(T0));
                await w.worker.start();
                await w.ended(door.stage + 1);
                // The door was met: its call is among the version's.
                const met = 'model' in door ? transport.attempts.some((a) => a.caller.startsWith(door.model)) : embeddings.requests.some((r) => r.caller.startsWith(door.embedding));
                assert.ok(met, `${door.door}, ${what}: the door was met`);
                // @lesson -- red where a door swallows a binding failure, or raises a failure where it has its fallback: the job
                // comes to what another outcome comes to.
                const stageEnd = w.endings[door.stage];
                assert.deepEqual([stageEnd?.jobId, stageEnd?.state], [(await stagesOf(j))[door.stage], ending], `${door.door}, ${what}`);
                // And by the failure's own name: a binding failure turned into another at a door ends the stage in the same state, for
                // another reason.
                assert.equal((stageEnd?.outcome as { readonly failure?: string } | undefined)?.failure, FAILURE_OF[what], `${door.door}, ${what}: the failure the stage came to`);
                await new Promise<void>((resolve) => setImmediate(resolve));
                // @lesson -- a job's end that disarms its timer and aborts nothing: a call of the job outlives it.
                assert.deepEqual(seen.filter((call) => call.late), [], `${door.door}, ${what}: no call started after the stage ended`);
                assert.ok(seen.every((call) => call.signal?.aborted === true), `${door.door}, ${what}: every call of the version's stages ended with its stage`);
                await w.worker.close({ drainMs: 1 });
            }
        });
    }
});

test('a model\'s own refusal at each call of a version\'s stages fails its stage at its first attempt, a refusal that lasts: no call keeps a fallback', WAITS, async (t) => {
    let memory = 4740;
    for (const door of DOORS) {
        if (!('model' in door)) continue;
        await emptyQueue();
        const p = await project();
        const transport = providerDouble((sent) => (sent.caller.startsWith(door.model) ? { declined: 'TEST' } : stageAnswer(sent.caller)));
        const w = await worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
        const j = job(p, memory++);
        await enqueueIngestJob(s.db, j, new Date(T0));
        await w.worker.start();
        await w.ended(door.stage + 1);
        assert.ok(transport.attempts.some((a) => a.caller.startsWith(door.model)), `${door.door}: the door was met`);
        // @lesson -- a model's own refusal read as an answer of nothing: a node's extraction of no fact and its job done, its
        // facts lost; or a refusal that lasts raised where the door has its fallback.
        assert.deepEqual(w.endings[door.stage], { jobId: (await stagesOf(j))[door.stage], attempt: 1, state: 'failed', outcome: { failure: 'ModelCallRefused', code: 'refusal' } }, door.door);
        await w.worker.close({ drainMs: 1 });
    }
});

// ------------------------------------------------------------------------------------------------- the waits, and their horizon

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** A retry-after of two days, a valid one, far from any date a row cannot hold. */
const TWO_DAYS_MS = 2 * DAY_MS;
const QUOTA = { failure: 'ModelCallDeferred', code: 'insufficient_quota' } as const;
const LIMITED = { failure: 'ModelCallRetryable', code: 'rate_limit_exceeded' } as const;

/**
 * Fires the queue's one timer until `n` attempts in all have ended, bounded by the test: the queue's timer is armed for the
 * sweep's interval at most and a job's deadline for longer, so that no attempt is ended by what the suite fires.
 */
async function endedFiring(t: TestContext, w: { readonly timer: ManualTimer; readonly endings: readonly JobEnded[] }, n: number): Promise<void> {
    assert.ok(INGEST_JOB_DEADLINE_MS > INGEST_QUEUE_SWEEP_INTERVAL_MS, 'a job\'s deadline is never among the timers the suite fires');
    await until(t, () => { w.timer.fireUpTo(INGEST_QUEUE_SWEEP_INTERVAL_MS); return w.endings.length >= n; }, `${n} attempts ended`);
}

/** The row's first wait as the server holds it, to the microsecond, and what the row holds of the job's content and its end. */
async function waitedRow(jobId: string) {
    const [row] = await s.sql<Array<{ since: string | null; type_map: unknown; sealed: unknown; tier3_ns: string | null; finished_at: Date | null }>>`
        SELECT waiting_since::text AS since, type_map, sealed, tier3_ns, finished_at FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return row;
}

// @lesson -- red where a wait an answer says is cut to a day: a valid retry-after of two days brings the job back a day early, a
// retry and a deferral alike, to meet the provider's refusal again.
test('a wait an answer said is kept whole, a retry\'s and a deferral\'s: two days, 172,800,000 ms, its first wait stamped, the stage claimed again at its wait and run; a wait under a minute kept as it was, a deferral\'s attempt not counted', WAITS, async (t) => {
    const cases = [
        ['a retry of two days', { limited: TWO_DAYS_MS }, 'retried', LIMITED, [1, 0], TWO_DAYS_MS, 4600],
        ['a deferral of two days', { defer: TWO_DAYS_MS }, 'deferred', QUOTA, [0, 1], TWO_DAYS_MS, 4601],
        ['a retry under a minute', { limited: 45_000 }, 'retried', LIMITED, [1, 0], 45_000, 4602],
        ['a deferral under a minute', { defer: 45_000 }, 'deferred', QUOTA, [0, 1], 45_000, 4603],
    ] as const;
    assert.equal(TWO_DAYS_MS, 172_800_000);
    for (const [what, refusal, state, failure, [attempts, deferrals], waitMs, memory] of cases) {
        await emptyQueue();
        const p = await project();
        let refusing = true;
        const embeddings = embeddingsOf(() => (refusing ? refusal : { embed: true }));
        const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
        await w.worker.start();
        const j = job(p, memory);
        await enqueueIngestJob(s.db, j, new Date(T0));
        const stage = await stageOf(j);
        await w.ended(1);
        assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state, outcome: failure }, what);
        const row = await jobRow(stage);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime() - T0], ['queued', attempts, deferrals, waitMs], `${what}: the wait whole`);
        assert.notEqual((await waitedRow(stage)).since, null, `${what}: its first wait stamped`);
        // At its wait, claimed again -- the next attempt for a retry, the same for a deferral -- and answered.
        refusing = false;
        w.setNow(waitMs);
        await endedFiring(t, w, 2);
        assert.deepEqual([w.endings[1]?.jobId, w.endings[1]?.attempt, w.endings[1]?.state], [stage, attempts + 1, 'succeeded'], `${what}: claimed again at its wait`);
        await w.worker.close({ drainMs: 1 });
    }
});

// @lesson -- red where a quota that says no wait is looked at again every five minutes, twelve times, and the job fails an hour
// into it, where the budget behind a quota may open again at the end of a day, a week or a month.
test('a deferral its answer gave no wait for waits five minutes, then twice as long at each deferral, an hour at most -- 5, 10, 20, 40, 60, 60 minutes --, its attempt never counted, its first wait stamped once and never moved by a later one', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await worker(t, { embeddings: { transport: embeddingsOf(() => ({ defer: null })), embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const j = job(p, 4610);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    assert.equal((await waitedRow(stage)).since, null, 'no wait before its first');
    const waits: number[] = [];
    let since: string | null = null;
    let claimedAt = 0;
    for (let n = 1; n <= 6; n++) {
        await (n === 1 ? w.ended(1) : endedFiring(t, w, n));
        assert.deepEqual(w.endings[n - 1], { jobId: stage, attempt: 1, state: 'deferred', outcome: QUOTA }, `deferral ${n}`);
        const row = await jobRow(stage);
        assert.deepEqual([row.state, row.attempts, row.deferrals], ['queued', 0, n], `deferral ${n}: its attempt not counted`);
        waits.push(row.available_at.getTime() - T0 - claimedAt);
        if (n === 1) {
            // Its first wait stamped: the suite sets it back an hour on the database's clock, so that a later deferral that stamped
            // it again would read an hour later than this.
            assert.notEqual((await waitedRow(stage)).since, null, 'its first wait stamped');
            const [setBack] = await s.sql<Array<{ since: string }>>`UPDATE core.ingest_jobs SET waiting_since = waiting_since - interval '1 hour'
                WHERE job_id = ${stage} RETURNING waiting_since::text AS since`;
            since = setBack!.since;
        }
        claimedAt = row.available_at.getTime() - T0;
        if (n < 6) w.setNow(claimedAt);
    }
    assert.deepEqual(waits, [5, 10, 20, 40, 60, 60].map((minutes) => minutes * 60_000));
    assert.deepEqual([INGEST_JOB_DEFERRAL_PAUSE_MS, INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS], [300_000, 3_600_000]);
    assert.equal((await waitedRow(stage)).since, since, 'stamped once, at its first wait, and never moved by a later one');
});

// @lesson -- red where a job past its twelfth deferral fails, ingest_jobs_deferrals_chk holding the count to twelve, whatever the
// time it has waited: a job's waits are bounded by a time, its horizon, not by their number.
test('a stage deferred twelve times already is deferred a thirteenth, an hour, the doubling\'s ceiling: no count of deferrals fails a stage, its horizon does', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 4611);
    await enqueueIngestJob(s.db, j, new Date(T0));
    const stage = await stageOf(j);
    await s.sql`UPDATE core.ingest_jobs SET deferrals = 12 WHERE job_id = ${stage}`;
    const w = await worker(t, { embeddings: { transport: embeddingsOf(() => ({ defer: null })), embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    await w.ended(1);
    assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state: 'deferred', outcome: QUOTA });
    const row = await jobRow(stage);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime() - T0], ['queued', 0, 13, INGEST_JOB_DEFERRAL_LONGEST_PAUSE_MS]);
});

// @lesson -- red where the bound of a job's uncounted waits is a count: a quota lasts a time, and a wait that counts no attempt and
// has no bound walks around the attempts. The horizon is that bound, a week on the database's clock from the job's first wait,
// compared in the statement that puts the job back.
// @lesson -- red where the statement that ends a first stage past its horizon ends it alone: the page it should take with it stays
// held, queued to its client for good, nothing ending it. The page ends with the stage, in its transaction.
test('the horizon reached on the database\'s clock: the row\'s first wait set back to an hour short of a week, a wait that stays within it is kept, and the next, which would cross it, ends the stage at once -- failed, wait_past_horizon, with the date it would have waited until, and the page its version held with it --, a deferral\'s and a retry\'s counts as they were, never claimed again', WAITS, async (t) => {
    const cases = [
        ['a deferral', (ms: number) => ({ defer: ms }), 'deferred', 4620],
        ['a retry', (ms: number) => ({ limited: ms }), 'retried', 4621],
    ] as const;
    for (const [what, refusal, kind, memory] of cases) {
        const retry = kind === 'retried';
        await emptyQueue();
        const p = await project();
        const answered = [50 * 60_000, 70 * 60_000];
        const embeddings = embeddingsOf(() => refusal(answered.shift() ?? HOUR_MS));
        const j = job(p, memory);
        await enqueueIngestJob(s.db, j, new Date(T0));
        const stage = await stageOf(j);
        // Waiting since an hour short of the horizon, on the database's clock: fifty minutes stay within it, and seventy cross it,
        // each by ten minutes, whatever the suite's own pace.
        const [{ since }] = await s.sql<Array<{ since: string }>>`UPDATE core.ingest_jobs SET deferrals = 3,
            waiting_since = pg_catalog.now() - ${INGEST_JOB_WAIT_HORIZON_MS - HOUR_MS}::pg_catalog.float8 * interval '1 millisecond'
            WHERE job_id = ${stage} RETURNING waiting_since::text AS since`;
        const w = await worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
        await w.worker.start();
        await w.ended(1);
        assert.deepEqual([w.endings[0]?.state, w.endings[0]?.outcome], [kind, retry ? LIMITED : QUOTA], `${what}: fifty minutes, within`);
        let row = await jobRow(stage);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime() - T0], ['queued', retry ? 1 : 0, retry ? 3 : 4, 50 * 60_000], what);
        assert.equal((await waitedRow(stage)).since, since, `${what}: its first wait kept`);
        w.setNow(50 * 60_000);
        await endedFiring(t, w, 2);
        const outcome = { failure: 'wait_past_horizon', until: new Date(T0 + 120 * 60_000).toISOString() };
        assert.deepEqual(w.endings[1], { jobId: stage, attempt: retry ? 2 : 1, state: 'failed', outcome }, `${what}: seventy minutes, ended at once`);
        row = await jobRow(stage);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.outcome, row.request], ['failed', retry ? 2 : 1, retry ? 3 : 4, outcome, null], `${what}: its counts as they were`);
        const page = await jobRow(j.jobId);
        assert.deepEqual([page.state, page.outcome, page.request], ['failed', outcome, null], `${what}: the page its version held, ended with it`);
        const waited = await waitedRow(stage);
        assert.deepEqual([waited.finished_at?.getTime(), waited.since], [T0 + 50 * 60_000, since], `${what}: its end on the worker's clock`);
        await until(t, async () => (await claimIngestJobsCounting(s.db, new Date(T0 + 30 * DAY_MS), 10, new Date(T0 + 31 * DAY_MS))).jobs.length === 0, 'an empty claim');
        assert.equal(w.endings.length, 2, `${what}: no third attempt`);
        await w.worker.close({ drainMs: 1 });
    }
});

// @lesson -- red where a wait has no bound: an answer whose retry-after says 1e13 seconds makes an instant no row holds, its attempt
// ending unrecorded with a RangeError and the job held to its lease; and an instant past the year 9999, which a Date holds and no
// date-time of four digits writes, is an outcome its schema refuses, which leaves the attempt unrecorded again.
test('a wait longer than the horizon itself ends the stage at once, failed, wait_past_horizon, before the database compares anything: with its date when a date-time holds it -- a millisecond past the horizon, eight days --, with none for 1e16 ms, which no Date holds, nor for 3e14 ms, past the year 9999; a wait of the horizon itself kept', WAITS, async (t) => {
    const horizon = INGEST_JOB_WAIT_HORIZON_MS;
    const dated = (ms: number) => ({ failure: 'wait_past_horizon', until: new Date(T0 + ms).toISOString() });
    const cases = [
        ['a deferral of the horizon itself, kept', { defer: horizon }, 'deferred', QUOTA, 4630],
        ['a deferral of the horizon and a millisecond', { defer: horizon + 1 }, 'failed', dated(horizon + 1), 4631],
        ['a deferral of eight days', { defer: 8 * DAY_MS }, 'failed', dated(8 * DAY_MS), 4632],
        ['a retry of eight days', { limited: 8 * DAY_MS }, 'failed', dated(8 * DAY_MS), 4633],
        ['a deferral of 1e16 ms', { defer: 1e16 }, 'failed', { failure: 'wait_past_horizon' }, 4634],
        ['a retry of 1e16 ms', { limited: 1e16 }, 'failed', { failure: 'wait_past_horizon' }, 4635],
        ['a deferral of 3e14 ms, past the year 9999', { defer: 3e14 }, 'failed', { failure: 'wait_past_horizon' }, 4636],
    ] as const;
    assert.equal(horizon, 604_800_000, 'a week');
    for (const [what, refusal, state, outcome, memory] of cases) {
        await emptyQueue();
        const p = await project();
        const w = await worker(t, { embeddings: { transport: embeddingsOf(() => refusal), embeddingModelName: 'text-embedding-3-large' } });
        await w.worker.start();
        const j = job(p, memory);
        await enqueueIngestJob(s.db, j, new Date(T0));
        const stage = await stageOf(j);
        await w.ended(1);
        assert.deepEqual(w.endings[0], { jobId: stage, attempt: 1, state, outcome }, what);
        const row = await jobRow(stage);
        const waited = await waitedRow(stage);
        if (state === 'failed') {
            // Ended by the finish's one statement, never put back: its first wait never stamped, its counts as its claim left them.
            assert.deepEqual([row.state, row.attempts, row.deferrals, row.outcome, row.request, waited.finished_at?.getTime(), waited.since],
                ['failed', 1, 0, outcome, null, T0, null], what);
            // @lesson -- the failure missing from the log's closed set: the attempt's line says `unlisted`, the reason it ended lost.
            const line = w.lines.find((one) => one.message === 'job_attempt_ended');
            assert.deepEqual([line?.state, (line?.outcome as { readonly failure?: unknown } | undefined)?.failure], ['failed', 'wait_past_horizon'], what);
        } else {
            assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime() - T0], ['queued', 0, 1, horizon], what);
            assert.notEqual(waited.since, null, what);
        }
        await w.worker.close({ drainMs: 1 });
    }
});

test('the horizon is a worker\'s option, as its retention is: a worker given an hour ends a stage whose quota says two hours, which a worker of the default defers; a horizon that is not a whole number of milliseconds, one at least, is refused when the worker is made', WAITS, async (t) => {
    for (const [what, waitHorizonMs, state, memory] of [['an hour', HOUR_MS, 'failed', 4640], ['the default', undefined, 'deferred', 4641]] as const) {
        await emptyQueue();
        const p = await project();
        const w = await worker(t, { embeddings: { transport: embeddingsOf(() => ({ defer: 2 * HOUR_MS })), embeddingModelName: 'text-embedding-3-large' }, ...(waitHorizonMs === undefined ? {} : { waitHorizonMs }) });
        await w.worker.start();
        const j = job(p, memory);
        await enqueueIngestJob(s.db, j, new Date(T0));
        await w.ended(1);
        const outcome = state === 'failed' ? { failure: 'wait_past_horizon', until: new Date(T0 + 2 * HOUR_MS).toISOString() } : QUOTA;
        assert.deepEqual(w.endings[0], { jobId: await stageOf(j), attempt: 1, state, outcome }, what);
        await w.worker.close({ drainMs: 1 });
    }
    const made = (waitHorizonMs: number) => () => createIngestWorker({ changeOwners: TEST_CHANGE_OWNERS,
        database: {} as DatabaseHandle, masker: NO_RESEAL, models: { transport: answering(), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST },
        embeddings: { transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' }, waitHorizonMs,
    });
    // A horizon past a century: a wait within it could make a date no row, Date or date-time holds, its attempt unrecorded; a
    // century itself is taken.
    assert.doesNotThrow(made(INGEST_JOB_WAIT_HORIZON_LONGEST_MS), 'a century');
    for (const waitHorizonMs of [0, -1, 1.5, Number.NaN, 2 ** 53, INGEST_JOB_WAIT_HORIZON_LONGEST_MS + 1, 9e15]) {
        assert.throws(made(waitHorizonMs), (error: unknown) => error instanceof TypeError && /wait horizon/.test(error.message), String(waitHorizonMs));
    }
});

test('a stage\'s deadline that overtakes the calls it waits for after its first failure leaves that failure the attempt\'s: a refusal that lasts fails it, a quota on its last attempt defers it', WAITS, async (t) => {
    let memory = 4750;
    for (const [what, first, priorAttempts, expected] of [
        ['a refusal that lasts', new ModelCallRefused({ status: 400 }), 0, { state: 'failed', outcome: { failure: 'ModelCallRefused' } }],
        ['a quota, on the last attempt', new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: 120_000 }), INGEST_JOB_ATTEMPTS - 1,
            { state: 'deferred', outcome: { failure: 'ModelCallDeferred', code: 'insufficient_quota' } }],
    ] as const) {
        await emptyQueue();
        const p = await project();
        const held = heldEmbeddings();
        const w = await worker(t, { embeddings: { transport: held.transport, embeddingModelName: 'text-embedding-3-large' } });
        const j = job(p, memory++, paragraphs(EMBEDDING_BATCH_TEXTS + 1));
        await enqueueIngestJob(s.db, j, new Date(T0));
        await s.sql`UPDATE core.ingest_jobs SET attempts = ${priorAttempts} WHERE job_id = ${await stageOf(j)}`;
        await w.worker.start();
        await held.arrived(2);
        held.calls[0]!.reject(first);
        await new Promise<void>((resolve) => setImmediate(resolve));
        // The stage waits for the other request in flight, and its deadline fires while it waits.
        w.timer.fireUpTo(INGEST_JOB_DEADLINE_MS);
        await w.ended(1);
        // @lesson -- the deadline's retry in place of the failure the job met first: a refusal that lasts tried again, its attempt
        // counted; a quota on the last attempt a failure.
        assert.deepEqual([w.endings[0]?.state, w.endings[0]?.outcome], [expected.state, expected.outcome], what);
        await w.worker.close({ drainMs: 1 });
    }
});

test('a quota that said no wait, beside a deferral of a second among the same attempt\'s calls: the stage waits the doubling pause, not the second', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const held = heldEmbeddings();
    const w = await worker(t, { embeddings: { transport: held.transport, embeddingModelName: 'text-embedding-3-large' } });
    const j = job(p, 4760, paragraphs(EMBEDDING_BATCH_TEXTS + 1));
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.worker.start();
    await held.arrived(2);
    held.calls[0]!.reject(new ModelCallDeferred({ status: 429, code: 'insufficient_quota', retryAfterMs: null }));
    held.calls[1]!.reject(new ModelCallDeferred({ status: 429, code: 'budget_exhausted', retryAfterMs: 1_000 }));
    await w.ended(1);
    const row = await jobRow(await stageOf(j));
    // @lesson -- red where, of two deferrals, the one that says a second is taken, the quota of no wait forgotten: the job comes
    // back in a second, where the quota alone waits five minutes.
    assert.deepEqual([w.endings[0]?.state, row.state, row.deferrals, row.available_at.getTime() - T0], ['deferred', 'queued', 1, INGEST_JOB_DEFERRAL_PAUSE_MS]);
});

// ------------------------------------------------------------------------------------------------- a provider that is away

/** What a later stage put off for its provider came to, as its job's ending says it: the failure alone, where no code came with it. */
const UNTAKEN = { failure: 'ModelCallRetryable' } as const;
/** The later stages, each by the call it begins with. */
const LATER = [{ stage: 2, caller: BRIEF_CALLER }, { stage: 3, caller: SCHEMA_CALLER }] as const;

/** A started worker whose models answer as the stages' do, but for the calls of `caller`, which meet what `meets` gives where it gives anything. */
async function meeting(t: TestContext, caller: string, meets: () => Outcome | undefined, given: Partial<IngestWorkerOptions> = {}) {
    const models = providerDouble((sent) => (sent.caller.startsWith(caller) ? meets() : undefined) ?? stageAnswer(sent.caller));
    const w = await worker(t, { models: { transport: models, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, ...given });
    await w.worker.start();
    return { ...w, models, asked: () => callsOf(models, caller) };
}

/** A write's later stage `stage` after its first try, the stages before it written: its job. */
async function triedOnce(w: { ended(n: number): Promise<void> }, j: NewIngestJob, stage: number): Promise<string> {
    await enqueueIngestJob(s.db, j, new Date(T0));
    await w.ended(stage);
    return (await stagesOf(j))[stage - 1]!;
}

// @lesson -- red with a later stage's provider that took no call met as any failure is (ingestWorker.ts, failed, `untaken`): three tries in four seconds, and a document with no brief
// for an outage of a minute; red with the pause not doubled, past an hour, or the same for every stage put off at once (awayPauseMs); and with the calls a work made not counted back
// where their provider took none (workCalls.ts, made).
test('@lesson a later stage whose provider takes none of its calls waits for it, its attempt not counted, at a pause that doubles from a second to an hour, each drawn in its upper half, its first wait stamped once; it asks one call a try, and is written by the first that is answered', WAITS, async (t) => {
    const draws = [0, 0.5, 0.75];
    for (const { stage, caller } of LATER) {
        await emptyQueue();
        let away = true;
        let drawn = 0;
        const w = await meeting(t, caller, () => (away ? { fail: 'TEST' } : undefined), { random: () => draws[drawn++ % draws.length]! });
        const waiting = await triedOnce(w, job(await project(), 4_800 + stage), stage);
        const pauses = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1_024, 2_048, 3_600, 3_600, 3_600].map((seconds, n) => seconds * 1_000 * (1 + draws[n % draws.length]!) / 2);
        const { since } = await waitedRow(waiting);
        assert.notEqual(since, null);
        let at = 0;
        for (const [n, pause] of pauses.entries()) {
            const row = await jobRow(waiting);
            assert.deepEqual([row.state, row.attempts, row.deferrals, row.busy_deferrals, row.available_at.getTime() - T0 - at], ['queued', 0, n + 1, 0, pause], `stage ${stage}, try ${n + 1}`);
            assert.deepEqual([w.endings.at(-1), (await waitedRow(waiting)).since], [{ jobId: waiting, attempt: 1, state: 'deferred', outcome: UNTAKEN }, since]);
            away = n < pauses.length - 1;
            at += pause;
            w.setNow(at);
            await endedFiring(t, w, stage + n + 1);
        }
        assert.deepEqual(w.endings[stage + pauses.length - 1], { jobId: waiting, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
        assert.equal(w.asked(), pauses.length + 1);
        await w.worker.close({ drainMs: 1 });
    }
});

test('@lesson the stages that one outage puts off at one instant come back at instants of their own, drawn by the worker itself', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await meeting(t, BRIEF_CALLER, () => ({ fail: 'TEST' }));
    const jobs = Array.from({ length: 8 }, (_, n) => job(p, 4_810 + n));
    await s.db.transaction(async (tx) => { for (const j of jobs) await enqueueIngestJob(tx, j, new Date(T0)); });
    await w.ended(16);
    const instants = await Promise.all(jobs.map(async (j) => (await briefOf(j)).at));
    assert.ok(instants.every((at) => at >= 500 && at <= 1_000) && new Set(instants).size > 1, instants.join(' '));
});

// An answer's wait, whole, and the pause where it is the longer: a provider that says a minute each time is asked no more often than one that says none.
// @lesson -- red with the longer of the two not waited (ingestWorker.ts, failed, waitMs): a wait cut short is met again, and a rate whose every refusal counts against it never ends.
test('@lesson a later stage waits what its provider\'s answer said, whole, and its own pause where that is the longer', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = await meeting(t, BRIEF_CALLER, () => ({ limited: 60_000 }), { random: () => 0 });
    const waiting = await triedOnce(w, job(p, 4_820), 2);
    let at = 0;
    for (const [deferrals, waits] of [[0, 60_000], [6, 60_000], [7, 64_000], [20, 1_800_000]] as const) {
        if (deferrals > 0) {
            await s.sql`UPDATE core.ingest_jobs SET deferrals = ${deferrals} WHERE job_id = ${waiting}`;
            w.setNow(at);
            await endedFiring(t, w, w.endings.length + 1);
        }
        const row = await jobRow(waiting);
        assert.deepEqual([row.attempts, row.deferrals, row.available_at.getTime() - T0 - at], [0, deferrals + 1, waits], `after ${deferrals} deferrals`);
        at += waits;
    }
});

// The queue's row has one count for what the provider keeps a stage waiting for, and one for the masker: a quota met after an absence waits longer at once, an hour at the most, and
// an absence after a quota too; neither lengthens the masker's pause, which frees its turns in seconds, after the stage has paid for its calls.
// @lesson -- red with an absence counted as a busy masker's (ingestWorker.ts, failed): the masker, met busy once the provider is back, put the stage and its paid calls off for minutes.
test('@lesson a quota\'s pauses and an absent provider\'s double on one count, the provider\'s, and a busy masker\'s on its own', WAITS, async (t) => {
    await emptyQueue();
    const met: Outcome[] = [{ fail: 'TEST' }, { fail: 'TEST' }, { fail: 'TEST' }, { defer: null }, { fail: 'TEST' }];
    const masker = stagesMasker();
    let busy = 1;
    const w = await meeting(t, BRIEF_CALLER, () => met.shift(), { random: () => 0, masker: { ...masker, async derivedMask(request) {
        if (busy === 0) return masker.derivedMask(request);
        busy -= 1;
        throw new MaskerRefused('masker_busy');
    } } });
    const waiting = await triedOnce(w, job(await project(), 4_825), 2);
    const waits = [];
    for (let at = 0; ; at += waits.at(-1)!, w.setNow(at), await endedFiring(t, w, waits.length + 2)) {
        const row = await jobRow(waiting);
        if (row.state !== 'queued') break;
        waits.push(row.available_at.getTime() - T0 - at);
    }
    assert.deepEqual(waits, [500, 1_000, 2_000, 8 * INGEST_JOB_DEFERRAL_PAUSE_MS, 8_000, INGEST_JOB_RETRY_PAUSES_MS[0]], 'absent three times, its quota spent, absent again, then the masker busy');
    const row = await jobRow(waiting);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.busy_deferrals], ['succeeded', 1, 6, 1]);
});

// What the queue holds says nothing of a 500 but that it came: the provider's outage, which ends, or this text's own doing, which does not.
// @lesson -- red with a 500 waited for as a refused connection is, and a text that always meets one tried for a week; red with its tries counted from the first, and a night of 500s failing
// every document written in it (ingestWorker.ts, INGEST_JOB_DOUBTFUL_DEFERRALS); red with a counted try's pause a retry's, its last three tries spent in three seconds.
test('@lesson a later stage whose provider always answers 500 ends failed at its 39th try: thirty-six uncounted, a night and a day at the most, then its attempts, an hour apart at the most', WAITS, async (t) => {
    await emptyQueue();
    const { w, double } = await onAProvider(t, (schema) => (schema === 'document_brief' ? openaiError(500, 'server_error', null, ITS_WORDS) : stageAnswerTo(schema)));
    await w.worker.start();
    const waiting = await triedOnce(w, job(await project(), 4_830), 2);
    const pauses: number[] = [];
    for (let at = 0; ; w.setNow(at), await endedFiring(t, w, pauses.length + 2)) {
        const row = await jobRow(waiting);
        if (row.state !== 'queued') break;
        pauses.push(row.available_at.getTime() - T0 - at);
        at += pauses.at(-1)!;
    }
    const tries = w.endings.slice(1);
    assert.deepEqual([tries.length, double.requests.length], [39, 39], 'one request a try');
    assert.deepEqual(tries.map(({ state, attempt }) => `${state} ${attempt}`), [...Array.from({ length: INGEST_JOB_DOUBTFUL_DEFERRALS }, () => 'deferred 1'), 'retried 1', 'retried 2', 'failed 3']);
    const row = await jobRow(waiting);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.outcome], ['failed', 3, 36, UNTAKEN]);
    const uncounted = pauses.slice(0, 36).reduce((sum, ms) => sum + ms, 0) / HOUR_MS;
    assert.ok(uncounted > 12.5 && uncounted < 25.2, `${uncounted} hours before the first attempt that counts`);
    assert.ok(pauses.slice(36).every((ms) => ms >= HOUR_MS / 2 && ms <= HOUR_MS), pauses.slice(36).join(' '));
});

/** A rate passed on an account of `limit` tokens a minute, `left` of them left: five hundred, fewer than a brief's request has at the fewest, unless given. */
const ratedWith = (left: number, limit = 500): Answer => ({ ...(openaiError(429, 'tokens', 'rate_limit_exceeded', ITS_WORDS) as { status: number; body?: unknown }),
    headers: { 'x-ratelimit-limit-tokens': String(limit), 'x-ratelimit-remaining-tokens': String(left), 'x-ratelimit-remaining-requests': '499' } });

// A request larger than all that an account grants in a minute: each of its refusals is the 429 of any other, but for what it says is left. @lesson -- red with what the answer says of its minute
// read nowhere (packages/model-client, largerThanItsMinute): the brief is asked for a week, its document `queued`, and nobody learns that it never comes.
test('@lesson a later stage whose request no minute of the account can hold ends failed at its 39th try, within some thirty hours, its line with the provider\'s code', WAITS, async (t) => {
    await emptyQueue();
    const { w, double } = await onAProvider(t, (schema) => (schema === 'document_brief' ? ratedWith(500) : stageAnswerTo(schema)));
    await w.worker.start();
    const waiting = await triedOnce(w, job(await project(), 4_831), 2);
    let at = 0;
    for (; ; w.setNow(at), await endedFiring(t, w, w.endings.length + 1)) {
        const row = await jobRow(waiting);
        if (row.state !== 'queued') break;
        at = row.available_at.getTime() - T0;
    }
    const row = await jobRow(waiting);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.outcome], ['failed', 3, INGEST_JOB_DOUBTFUL_DEFERRALS, { ...UNTAKEN, code: 'rate_limit_exceeded' }]);
    assert.ok(at > 12.5 * HOUR_MS && at < 30 * HOUR_MS, `${at / HOUR_MS} hours`);
    const line = w.lines.filter((l) => l['message'] === 'job_attempt_ended').at(-1) as unknown as { state: string; outcome: { provider: { status: number; code: string } } };
    assert.deepEqual([line.state, line.outcome.provider.status, line.outcome.provider.code], ['failed', 429, 'rate_limit_exceeded'], JSON.stringify(line));
    assert.equal(double.requests.filter((r) => JSON.stringify(r).includes('document_brief')).length, 39, 'one request a try');
});

// @lesson -- red with the count read of every deferral, a busy masker's among them, or with a provider that was away held to it (ingestWorker.ts, failed, `counted`): a week's horizon is
// what bounds the wait for a provider that takes nobody's call, whatever it has lasted.
test('@lesson past thirty-six deferrals but a busy masker\'s a failure its own text may cause counts a later stage\'s attempt, a 500, a connection made and dropped or a rate that the text\'s request passes alone; any other rate, a day\'s with its minute whole among them, an overload, a front that reaches nothing do not, on its last attempt as on its first', WAITS, async (t) => {
    const status = (code: number) => openaiError(code, 'server_error', null, ITS_WORDS);
    for (const [n, [what, answer, deferrals, busy, attempts, state]] of ([
        ['a 500, its thirty-sixth', status(500), 35, 0, 0, 'deferred'], ['a 500, past them', status(500), 36, 0, 0, 'retried'], ['a 500, seven of them a busy masker\'s', status(500), 42, 7, 0, 'deferred'],
        ['a 500, past them, on its last attempt', status(500), 36, 0, 2, 'failed'], ['a connection dropped', { drop: true }, 36, 0, 0, 'retried'], ['a front\'s own 5xx', status(520), 36, 0, 0, 'retried'],
        ['a 503', status(503), 36, 0, 2, 'deferred'], ['a 502', status(502), 200, 0, 2, 'deferred'], ['a rate', openaiError(429, 'requests', 'rate_limit_exceeded', ITS_WORDS), 200, 0, 2, 'deferred'],
        ['a request larger than its minute', ratedWith(500), 36, 0, 0, 'retried'], ['a minute that other calls have part of', ratedWith(499), 200, 0, 2, 'deferred'],
        ['a day\'s limit, its minute whole and larger than the request', ratedWith(30_000, 30_000), 200, 0, 2, 'deferred'],
    ] as const).entries()) {
        await emptyQueue();
        let refusing = false;
        const { w } = await onAProvider(t, (schema) => (schema === 'document_brief' && refusing ? answer : schema === 'document_brief' ? status(503) : stageAnswerTo(schema)));
        await w.worker.start();
        const waiting = await triedOnce(w, job(await project(), 4_840 + n), 2);
        refusing = true;
        await s.sql`UPDATE core.ingest_jobs SET deferrals = ${deferrals}, busy_deferrals = ${busy}, attempts = ${attempts} WHERE job_id = ${waiting}`;
        w.setNow(1_000);
        await endedFiring(t, w, 3);
        const row = await jobRow(waiting);
        assert.deepEqual([w.endings[2]!.state, row.attempts, row.deferrals, row.busy_deferrals], [state, attempts + (state === 'deferred' ? 0 : 1), deferrals + (state === 'deferred' ? 1 : 0), busy], what);
        await w.worker.close({ drainMs: 1 });
    }
});

// What an attempt paid for before its provider took no more: a call answered, if only with what is no JSON, or cut. Each such attempt counts, as a stage has three.
// @lesson -- red with the attempt's last failure alone read (ingestWorker.ts, failed, `calls.taken`): a provider that answers a call and refuses the next has the first paid for at
// every try for a week.
test('@lesson an attempt whose provider took one call and refused the next counts, whichever was taken: a first answer that is no JSON, a call cut, the types before the records; one that took none does not', WAITS, async (t) => {
    const [busy, cut, prose] = [openaiError(503, 'server_error', null, ITS_WORDS), openaiError(504, 'server_error', null, ITS_WORDS), chatAnswer('no JSON')];
    for (const [n, [what, schema, answers, stage, state]] of ([
        ['an answer that is no JSON, then a 503', 'document_brief', [prose, busy, busy], 2, 'retried'], ['a call cut, then a 503', 'document_brief', [cut, busy], 2, 'retried'],
        ['a 503, then a call cut', 'document_brief', [busy, cut], 2, 'retried'], ['two 503s', 'document_brief', [busy, busy], 2, 'deferred'],
        ['the types, then a 503 at the records', 'document_records', [busy, busy], 3, 'retried'], ['two 503s at the types', 'document_types', [busy, busy], 3, 'deferred'],
    ] as const).entries()) {
        await emptyQueue();
        const left: Answer[] = [...answers];
        // A records' call that the provider did not take is made again while their time lasts: here it is over with the last of them.
        let past = () => {};
        const { w } = await onAProvider(t, (asked) => {
            const met = asked === schema ? left.shift() : undefined;
            if (asked === 'document_records' && left.length === 0) past();
            return met ?? stageAnswerTo(asked);
        }, 2);
        past = () => w.setNow(INGEST_JOB_DEADLINE_MS);
        await w.worker.start();
        const waiting = await triedOnce(w, job(await project(), 4_860 + n), stage);
        const row = await jobRow(waiting);
        assert.deepEqual([w.endings[stage - 1]?.jobId, w.endings[stage - 1]?.state, row.attempts, row.deferrals, left.length], [waiting, state, state === 'retried' ? 1 : 0, state === 'retried' ? 0 : 1, 0], what);
        await w.worker.close({ drainMs: 1 });
    }
});

// The vectors' provider is one a stage's work asks too. A typed write's third stage asks for its records' vectors and nothing else: refused, it has paid for nothing.
test('@lesson a typed write\'s third stage waits for a provider that takes no request of its records\' vectors, uncounted, and is written once it does, no model asked', WAITS, async (t) => {
    await emptyQueue();
    let away = true;
    const embeddings = embeddingDouble((sent) => (sent.caller.startsWith(RECORDS) && away ? { fail: 'TEST' } : { embed: true }));
    const models = answering();
    const w = await worker(t, { models: { transport: models, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await w.worker.start();
    const p = await project();
    const waiting = await triedOnce(w, await typedJob(p, 4_870), 3);
    const row = await jobRow(waiting);
    assert.deepEqual([w.endings[2], row.attempts, row.deferrals], [{ jobId: waiting, attempt: 1, state: 'deferred', outcome: UNTAKEN }, 0, 1]);
    away = false;
    w.setNow(1_000);
    await endedFiring(t, w, 4);
    assert.deepEqual([w.endings[3]?.state, models.attempts.length, (await rowsOf(p.projectId)).length], ['succeeded', 0, 1]);
});

/** Numbers in [0, 1) drawn from `seed` (mulberry32): the same for the same seed. */
function drawnFrom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
    };
}

// A provider that answers, cuts and refuses at random, each request of each call, until a version is written or has failed; what it took is its own account of it.
// @lesson -- red with any request it took left out of what an attempt's end is decided by (client.ts, json.ts, workCalls.ts): a document pays for its calls for as long as they are
// refused after one was taken.
test('@lesson whatever a provider answers, cuts and refuses, in whatever order, a later stage pays for three attempts at the most: each one put off uncounted had no request taken, and each one counted had one', { timeout: 60_000 }, async (t) => {
    const refusals: readonly Answer[] = [
        openaiError(500, 'server_error', null, 'TEST'), openaiError(502, 'server_error', null, 'TEST'), openaiError(503, 'server_error', null, 'TEST'), openaiError(429, 'requests', 'rate_limit_exceeded', 'TEST'),
        openaiError(429, 'requests', 'rate_limit_exceeded', 'TEST', null, { 'retry-after': '0' }), openaiError(503, 'server_error', null, 'TEST', null, { 'retry-after': '120' }), { drop: true },
    ];
    const seen = { deferred: 0, retried: 0, failed: 0, succeeded: 0 };
    for (let seed = 1; seed <= 24; seed += 1) {
        await emptyQueue();
        const draw = drawnFrom(seed);
        const [refused, cut] = [0.3 + 0.6 * draw(), 0.6 * draw()];
        // The attempts that had a request taken, each by how many had ended before it: one write's stages run one after the other.
        const paid = new Set<number>();
        let endings: readonly JobEnded[] = [];
        const { w } = await onAProvider(t, (schema) => {
            const drawn = draw();
            if (drawn < refused) return refusals[Math.floor(draw() * refusals.length)]!;
            paid.add(endings.length);
            return drawn < refused + cut * (1 - refused) ? openaiError(504, 'server_error', null, 'TEST') : draw() < 0.2 ? chatAnswer('no JSON') : stageAnswerTo(schema);
        }, 1 + Math.floor(2 * draw()));
        endings = w.endings;
        await w.worker.start();
        await enqueueIngestJob(s.db, job(await project(), 4_900 + seed), new Date(T0));
        await w.ended(1);
        for (;;) {
            const [next] = await s.sql<Array<{ at: Date | null }>>`SELECT min(available_at) AS at FROM core.ingest_jobs WHERE kind = 'stage' AND state IN ('queued', 'running')`;
            if (next!.at === null) break;
            w.setNow(next!.at.getTime() - T0);
            await endedFiring(t, w, w.endings.length + 1);
        }
        const counted = new Map<string, number>();
        for (const [n, { jobId, state }] of w.endings.entries()) {
            if (n === 0) continue;
            assert.equal(paid.has(n), state !== 'deferred', `seed ${seed}, attempt ${n}: ${state}`);
            if (state !== 'deferred') counted.set(jobId, (counted.get(jobId) ?? 0) + 1);
            seen[state as keyof typeof seen] += 1;
        }
        assert.ok([...counted.values()].every((attempts) => attempts <= INGEST_JOB_ATTEMPTS), `seed ${seed}: ${[...counted.values()].join(' ')} attempts paid for`);
        // Its connections with it: twenty-four workers' would be a hundred, held to the lesson's end.
        await w.worker.close({ drainMs: 1 });
        await w.database.close();
    }
    assert.ok(seen.deferred > 40 && seen.retried > 8 && seen.failed > 2 && seen.succeeded > 16, `the control: ${JSON.stringify(seen)}`);
});

/** A write's later stage waiting for its provider, at T0 + 1 s: put off once by `outcome`, which every call of its caller meets until the lesson has it answered. */
async function putOff(t: TestContext, { stage, caller }: typeof LATER[number], outcome: Outcome, j: NewIngestJob) {
    let away = true;
    const w = await meeting(t, caller, () => (away ? outcome : undefined), { random: () => 1 - Number.EPSILON });
    const waiting = await triedOnce(w, j, stage);
    const row = await jobRow(waiting);
    assert.deepEqual([w.endings.at(-1)?.state, row.state, row.attempts, row.deferrals, row.available_at.getTime() - T0], ['deferred', 'queued', 0, 1, 1_000], 'the control');
    return { ...w, waiting, back: () => { away = false; } };
}

/** What may come to the document `documentId` of `p`, its one write under `memory`, while a stage of it waits: each by the statements that write it. */
const MEANWHILE: Readonly<Record<string, (t: TestContext, p: Awaited<ReturnType<typeof project>>, documentId: string, memory: number) => Promise<unknown>>> = {
    'its deletion': (_, p, documentId) => eraseDocument(s.db, { projectId: p.projectId, documentId }),
    'its Space\'s deletion': (_, p) => s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${p.projectId}`,
    'its project\'s deletion': (_, p) => s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${p.projectId}`,
    'the erasure of its writer': async (_, p) => {
        const writer = writerOf(p.projectId, { kind: 'subject', id: p.owner }, TEST_CHANGE_OWNERS);
        for (let part = await readWriterLeft(s.db, writer); part !== null; part = await readWriterLeft(s.db, writer)) await inTransaction(s.db, (tx) => WRITER_PARTS[part!]!.take(tx, writer, T0, 100));
    },
    'the erasure of a person it names': (_, p) => erasePerson(s.db, { projectId: p.projectId, tags: [PERSON], erasureKeys: [], pieceKeys: [] },
        async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }))),
    'a newer version of it': async (t, p, _, memory) => {
        const next = job(p, memory, `Met ${PERSON} again, a week later.`);
        await enqueueIngestJob(s.db, next, new Date(T0));
        await until(t, async () => (await stagesOf(next)).length >= 2, 'the newer version\'s first stage committed');
    },
};

// @lesson -- red with a provider's absence waited for past what ends the document, or otherwise than a quota's wait ends: a deleted document's text asked of the provider once it is back.
test('@lesson what comes to a document while its stage waits for a provider that is away ends the wait as it ends a quota\'s, at the stage\'s next try: a deletion, its writer\'s erasure and a newer version have nothing of it asked, and a person erased from it is in nothing asked', WAITS, async (t) => {
    const gone = { state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' }, asked: 0 };
    const ends: Readonly<Record<string, { readonly state: string; readonly outcome: object; readonly asked: number } | null>> = {
        'its deletion': gone, 'its Space\'s deletion': { state: 'refused', outcome: { reason: 'space_not_found' }, asked: 0 },
        'its project\'s deletion': { state: 'abandoned', outcome: { reason: 'project_gone' }, asked: 0 }, 'the erasure of its writer': null,
        'the erasure of a person it names': { state: 'succeeded', outcome: { written: 1 }, asked: 1 }, 'a newer version of it': gone,
    };
    let memory = 5_000;
    for (const later of LATER) {
        for (const [what, comes] of Object.entries(MEANWHILE)) {
            for (const [why, outcome] of [['a quota', { defer: 1_000 }], ['a provider away', { fail: 'TEST' }]] as const) {
                await emptyQueue();
                memory += 1;
                const p = await project();
                const j = job(p, memory);
                const w = await putOff(t, later, outcome, j);
                const [{ document_id: documentId }] = await s.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.ingest_jobs WHERE job_id = ${w.waiting}`;
                const [asked, tries] = [w.models.attempts.length, w.endings.length];
                assert.ok(w.models.attempts.every((call) => call.prompt.includes(PERSON)), 'the control: each call so far names her');
                await comes(t, p, documentId, memory);
                w.back();
                w.setNow(1_000);
                await until(t, async () => {
                    w.timer.fireUpTo(INGEST_QUEUE_SWEEP_INTERVAL_MS);
                    return (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE state IN ('queued', 'running')`).length === 0;
                }, 'every stage ended');
                const told = `${what}, stage ${later.stage}, ${why}`;
                const since = w.models.attempts.slice(asked);
                const row = await jobRow(w.waiting);
                const own = w.endings.slice(tries).filter((one) => one.jobId === w.waiting).map(({ state, outcome: came }) => ({ state, outcome: came }));
                await w.worker.close({ drainMs: 1 });
                const end = ends[what]!;
                if (end === null) {
                    assert.deepEqual([row, own, since.length], [undefined, [], 0], `${told}: the stage gone with everything of hers`);
                    continue;
                }
                assert.deepEqual([{ state: row.state, outcome: row.outcome }, own], [{ state: end.state, outcome: end.outcome }, [{ state: end.state, outcome: end.outcome }]], told);
                // What was asked of this version's own text, and, a person erased from it, that nothing of hers was.
                assert.equal(since.filter((call) => call.caller.startsWith(later.caller) && call.prompt.includes('yesterday')).length, end.asked, `${told}: what was asked of its text`);
                assert.ok(what !== 'the erasure of a person it names' || since.every((call) => !call.prompt.includes(PERSON)), `${told}: nothing of hers`);
            }
        }
    }
});

test('@lesson a worker that ends while a stage waits for its provider leaves the wait to the next, which goes on with it: its instant, its count, its first wait', WAITS, async (t) => {
    for (const later of LATER) {
        await emptyQueue();
        const w = await putOff(t, later, { fail: 'TEST' }, job(await project(), 5_100 + later.stage));
        const { since } = await waitedRow(w.waiting);
        await w.worker.close({ drainMs: 1 });
        const next = await meeting(t, later.caller, () => ({ fail: 'TEST' }), { random: () => 0 });
        await until(t, () => next.timer.armed().includes(1_000), 'a timer armed for the stage');
        assert.deepEqual([next.endings.length, next.asked()], [0, 0], 'not before its instant');
        next.setNow(1_000);
        await endedFiring(t, next, 1);
        const row = await jobRow(w.waiting);
        assert.deepEqual([next.endings[0]?.state, row.attempts, row.deferrals, row.available_at.getTime() - T0, (await waitedRow(w.waiting)).since], ['deferred', 0, 2, 2_000, since]);
        await next.worker.close({ drainMs: 1 });
    }
});

// @lesson -- red with a later stage's wait for its provider held to no horizon, or ending as another failure (ingestWorker.ts, putBack): a provider gone for good kept every document's brief to
// come, and the one who asks for it waiting, for ever.
test('@lesson a later stage whose provider is away a week ends as a quota\'s does, failed, wait_past_horizon, with the date of the try it would have waited for; its write\'s own end, and its passages, as they were', WAITS, async (t) => {
    for (const later of LATER) {
        await emptyQueue();
        const p = await project();
        const j = job(p, 5_110 + later.stage);
        const w = await meeting(t, later.caller, () => ({ fail: 'TEST' }), { random: () => 0 });
        const waiting = await triedOnce(w, j, later.stage);
        const setBack = (ms: number) => s.sql`UPDATE core.ingest_jobs SET deferrals = 20, waiting_since = pg_catalog.now() - ${ms}::pg_catalog.float8 * interval '1 millisecond' WHERE job_id = ${waiting}`;
        // Half an hour's pause within the horizon by ten minutes, then past it by as much, on the database's clock.
        await setBack(INGEST_JOB_WAIT_HORIZON_MS - 40 * 60_000);
        w.setNow(1_000);
        await endedFiring(t, w, later.stage + 1);
        assert.deepEqual([w.endings.at(-1)?.state, (await jobRow(waiting)).available_at.getTime() - T0], ['deferred', 1_000 + 30 * 60_000]);
        await setBack(INGEST_JOB_WAIT_HORIZON_MS - 20 * 60_000);
        w.setNow(1_000 + 30 * 60_000);
        await endedFiring(t, w, later.stage + 2);
        const outcome = { failure: 'wait_past_horizon', until: new Date(T0 + 1_000 + 60 * 60_000).toISOString() };
        assert.deepEqual(w.endings.at(-1), { jobId: waiting, attempt: 1, state: 'failed', outcome });
        const [row, page] = [await jobRow(waiting), await jobRow(j.jobId)];
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.outcome, page.state, page.outcome], ['failed', 1, 20, outcome, 'succeeded', { written: 1 }]);
        assert.equal((await passagesOf(p.projectId)).length, 1);
        await w.worker.close({ drainMs: 1 });
    }
});
