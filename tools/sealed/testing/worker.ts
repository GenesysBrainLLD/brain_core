// The ingest's worker as the worlds that run the masker run it (tools/sealed/testing/world.ts, tools/clients/testing/world.ts), the identity
// steps' runner beside it: the core's real ones on a connection pool of their own to the harness's scratch database, the world's channel to the
// masker for a reseal, for what a version's later stages generate (derived.mask) and for a step's slices, the model and the embedder doubles of the
// sealed suites, on the harness's clock, their listening and their timers the harness's -- none fired but the worker's, at its close -- and each job's
// end told as it comes. A write the route admits is a page of a version of a document, held for the version's stages (the ingest by document): the
// jobs the worker ends are the stages', three a version -- its passages, its brief, its records --, the model double answering the brief, the schema
// step and each section's records as the core's suites have it (services/core/src/ingest/document/testing/stageAnswers.ts), a section's record on
// its own first passage.

import type { TestContext } from 'node:test';
import { connectDatabase, type DatabaseHandle } from '../../../packages/db/src/index.ts';
import { embeddingDouble } from '../../../services/core/src/embedding/testing/transport.ts';
import type { Harness } from '../../../services/core/src/http/testing/harness.ts';
import { RECORDS_CALLER } from '../../../services/core/src/ingest/document/records.ts';
import { PART_LEAD_MS } from '../../../services/core/src/ingest/document/sectionParts.ts';
import { passagesAsked } from '../../../services/core/src/ingest/document/testing/doubles.ts';
import { STAGE_RECORD, stageAnswer } from '../../../services/core/src/ingest/document/testing/stageAnswers.ts';
import type { MaskerChannel } from '../../../services/core/src/masker/channel.ts';
import { maintenanceUrl } from '../../../services/core/src/repositories/testing/scratchDatabase.ts';
import { createIdentityRunner } from '../../../services/core/src/worker/identityRunner.ts';
import { createIngestWorker, type IngestWorkerOptions, type JobEnded, type WorkerTimer } from '../../../services/core/src/worker/ingestWorker.ts';
import type { ChatRequest } from '../../../packages/model-client/src/index.ts';
import { type ChatCallOptions } from '../../../packages/model-client/src/index.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP, promptOf, type Attempt, type Outcome } from '../../../packages/model-client/src/testing/transport.ts';
import { TEST_CHANGE_OWNERS } from '../../../services/core/src/repositories/testing/changeOwners.ts';

export type WorldWorker = {
    readonly endings: JobEnded[];
    ended(n: number): Promise<void>;
    /** True at the next ending or slice told, false at the test's end: a wait that reads its condition after asking for it misses none. */
    next(): Promise<boolean>;
    /**
     * Every stage the world's queue holds due ended, and the endings of those this worker ended: a stage's commit enqueues its version's
     * next stage in its own transaction, so none is left to come once none is due or running. For a suite that cannot say how many stages
     * end: pages sent alone, whose older versions' later stages a newer first stage leaves unrun. The brief of a page that others follow is
     * left waiting for them, or ended before it was due by the next one's first stage, which tells of it no worker.
     */
    settled(): Promise<readonly JobEnded[]>;
    /**
     * Resolves once the runners are at rest: every notice of a commit before it handed to its runner, and no statement, call or job of theirs in
     * flight. No row says so, a pass's last answer and its rearm coming after the rows it wrote; and at rest they stay until the suite acts, no timer
     * of the harness's waking them.
     */
    atRest(): Promise<void>;
    readonly prompts: string[];
    close(): Promise<void>;
};

/** The stages' model double's answer: a record a call, on the first passage its prompt asks for; the brief's and the schema step's as the core's suites have them. */
export function worldStageAnswer(sent: Attempt): Outcome | undefined {
    return sent.caller.startsWith(RECORDS_CALLER)
        ? { text: JSON.stringify({ records: [{ ...STAGE_RECORD, passage: passagesAsked(sent.prompt)[0]!.ordinal }], passages: [] }) }
        : stageAnswer(sent.caller);
}

/** The type a schema step creates of a berth's office, keyed by its berth, a state: two writers' offices of berth one stand in one unit. */
export const BERTH_TYPE = 'berth_office';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** A day, YYYY-MM-DD, in a page's words: "Since 2 March 2026". */
const sinceWords = (since: string) => {
    const [year, month, day] = since.split('-').map(Number);
    return `Since ${day} ${MONTHS[month! - 1]} ${year}`;
};
/** The day a page's words name, YYYY-MM-DD, as its record holds it. */
const dayOfWords = (day: string, month: string, year: string) => `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
/** A page's stages: the schema step creating `create`, the extraction writing `record`; any other step the world's. */
const stagesOf = (sent: Attempt, create: unknown, record: unknown): Outcome | undefined => (sent.purpose === 'schema' ? { text: JSON.stringify({ use: [], create: [create] }) }
    : sent.purpose === 'extraction' ? { text: JSON.stringify({ records: [record], passages: [] }) } : worldStageAnswer(sent));
/** A page that says berth one's office since a day, YYYY-MM-DD: the records stage writes it as a record of BERTH_TYPE held from that day. */
export const berthPage = (office: string, since: string) => `${sinceWords(since)} the office of berth one is the ${office} hut.`;
/** The type a schema step creates of a berth's fee, keyed by its berth, a state: two writes' fees of berth one stand in one unit, never compared. */
export const BERTH_FEE_TYPE = 'berth_fee';
/** The fee the records stage writes in its own words where a page names the harbour's rate: its derived write masks it, a value of its own. */
export const FEE_WRITTEN = 'USD 145.00';
/** A page that says berth one's fee since a day, YYYY-MM-DD: an amount, whose tag the records stage copies, or the harbour's rate (FEE_WRITTEN). */
export const berthFeePage = (fee: string | null, since: string) => `${sinceWords(since)} the fee of berth one is ${fee ?? 'the harbour rate'}.`;
/** A row of a page berthFeePage writes, as a reply renders it: its text, the values beside its statement, their values in clear. */
export type FeeRow = { readonly text: string; readonly not_compared?: ReadonlyArray<{ readonly value: string }>; readonly besideValues?: unknown };
/** Each row's values beside its statement, by its text: the values its unit stands beside it with, and their values in clear. */
export const feesBeside = (rows: readonly FeeRow[]) => Object.fromEntries(rows.map((row) => [row.text.includes('harbour rate') ? 'rate' : 'amount',
    { beside: (row.not_compared ?? []).map((b) => b.value), values: row.besideValues }]));
/** The stages of a page that says berth one's fee (berthFeePage): its type created, its record written, the fee the page's tag or FEE_WRITTEN. */
function berthFeeStages(sent: Attempt, said: RegExpExecArray): Outcome | undefined {
    const [, day, month, year, fee] = said;
    const create = { name: BERTH_FEE_TYPE, standard: null, description: 'The fee a berth is let for.', fields: [{ name: 'berth', type: 'string', description: 'The berth.' },
        { name: 'fee', type: 'string', description: 'Its fee.' }], succession: 'state', subject: [['berth']], unit_key: ['berth'], reference: null, personal_values: [], period: null };
    const record = { type: BERTH_FEE_TYPE, fields: { berth: 'berth one', fee: fee === 'the harbour rate' ? FEE_WRITTEN : fee }, participants: [], statement: said[0], evidence: '',
        passage: 1, event: { from: dayOfWords(day!, month!, year!), to: null, label: null }, attribution: [] };
    return stagesOf(sent, create, record);
}
/** The stages of a world whose pages say berth one's office (berthPage) or its fee (berthFeePage): its type created, its record written; any other page the world's. */
export function berthStages(sent: Attempt): Outcome | undefined {
    const fee = /Since (\d+) (\w+) (\d{4}) the fee of berth one is (\[AMOUNT_[0-9a-f]{16}_[1-9][0-9]*\]|the harbour rate)\./u.exec(sent.prompt);
    if (fee !== null) return berthFeeStages(sent, fee);
    const said = /Since (\d+) (\w+) (\d{4}) the office of berth one is the (\w+) hut\./u.exec(sent.prompt);
    if (said === null) return worldStageAnswer(sent);
    const [, day, month, year, office] = said;
    const create = { name: BERTH_TYPE, standard: null, description: 'The office a berth is served from.', fields: [{ name: 'berth', type: 'string', description: 'The berth.' },
        { name: 'office', type: 'string', description: 'The hut its office is in.' }], succession: 'state', subject: [['berth']], unit_key: ['berth'], reference: null,
        personal_values: [], period: null };
    const record = { type: BERTH_TYPE, fields: { berth: 'berth one', office: `${office} hut` }, participants: [], statement: said[0], evidence: '', passage: 1,
        event: { from: dayOfWords(day!, month!, year!), to: null, label: null }, attribution: [] };
    return stagesOf(sent, create, record);
}
/** A world's worker whose stages write berthPage's and berthFeePage's records. */
export const berthModels = () => ({ transport: providerDouble(berthStages), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST });

/**
 * What a suite sets of a world's worker: the ingest's options, and of its identity runner a part's most bytes, a slice's budget, the bounds of a
 * part's and a slice's call past what a lesson holds there, and its pool, the worker's own unless a lesson gives one -- one on the statements'
 * log, for the two worlds' lessons.
 */
export type WorldWorkerOptions = Partial<IngestWorkerOptions> & {
    readonly stepPartBytes?: number; readonly stepSliceMs?: number; readonly stepStageMs?: number; readonly stepCallMs?: number; readonly stepDatabase?: DatabaseHandle;
};

/** The timer of a runner of a world's that its notices and the suite alone wake: never fired, for the machine's time is none of the world's. */
export const NEVER_FIRED: WorkerTimer = () => () => {};

/** The channel of the harness's own notices, beside the runners' on one connection. */
export const MARKS = 'world_marks';

/** By world, how many workers it has started: each worker's place among them. */
const started = new WeakMap<Harness, number>();

/** A worker of the world: started, its close among the world's closers, which run it at the test's end if the suite did not. */
export async function startWorldWorker(test: TestContext, world: { readonly h: Harness; readonly channel: MaskerChannel; readonly closers: Array<() => Promise<unknown>> }, options: WorldWorkerOptions = {}): Promise<WorldWorker> {
    const { h, channel, closers } = world;
    const place = (started.get(h) ?? 0) + 1;
    started.set(h, place);
    const { stepPartBytes, stepSliceMs, stepStageMs, stepCallMs, stepDatabase, ...overrides } = options;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${h.scratch.name}`;
    const database = connectDatabase(url.toString(), { max: 4 });
    const endings: JobEnded[] = [];
    const told: Array<() => void> = [];
    const prompts: string[] = [];
    const base = providerDouble(worldStageAnswer);
    const transport = { ...base, async chat(request: ChatRequest, options: ChatCallOptions) {
        prompts.push(promptOf(request));
        return base.chat(request, options);
    } };
    // The ingest's worker's timers while they are armed: the queue's one, and beside it each job's deadline while the job runs. The lead of a section's
    // first part over its others (sectionParts.ts) is over at once: no suite here drives it, and a page of many parts would wait for it for ever.
    const armed = new Set<() => void>();
    const timer: WorkerTimer = (ms, fire) => {
        if (ms === PART_LEAD_MS) setImmediate(fire);
        else armed.add(fire);
        return () => { armed.delete(fire); };
    };
    // The runners listen on one connection of the harness's, beside its own channel: the server hands a connection its notices in their commits'
    // order, so that a mark of the harness's comes once every notice of a commit before it has been handed to its runner.
    let notices = 0;
    const listen: DatabaseHandle['listen'] = async (name, { onNotify, onListen }) => {
        const { unlisten } = await h.scratch.sql.listen(name, () => { notices += 1; onNotify(); }, onListen);
        return { stop: unlisten };
    };
    // Every worker of the world hears every mark: each of its own names its place, so that no other's ends its wait, and two worlds that start
    // their workers alike send the same.
    const marks = new Map<string, () => void>();
    await h.scratch.sql.listen(MARKS, (mark) => { marks.get(mark)?.(); });
    const marked = async () => {
        const mark = `${place}.${marks.size + 1}`;
        const back = new Promise<void>((resolve) => { marks.set(mark, resolve); });
        await h.scratch.sql.notify(MARKS, mark);
        await back;
    };
    // The identity runner's ports, each as these methods of it alone, every call of them counted while the runner waits for what it answers.
    let calls = 0;
    const counted = <P extends object>(port: P, ...methods: ReadonlyArray<keyof P & string>): P => Object.fromEntries(methods.map((method) => [method, async (...asked: unknown[]) => {
        calls += 1;
        try {
            return await (Reflect.apply(port[method] as (...args: unknown[]) => unknown, port, asked));
        } finally {
            calls -= 1;
        }
    }])) as unknown as P;
    // The stages ended before this worker started, by a worker before it or by the suite: none of them is this worker's to tell.
    const before = new Set((await h.scratch.sql<Array<{ job_id: string }>>`SELECT job_id FROM core.ingest_jobs WHERE kind = 'stage' AND state NOT IN ('queued', 'running')`)
        .map((row) => row.job_id));
    const [queue, steps] = [overrides.database ?? database, stepDatabase ?? database];
    const running = createIngestWorker({ changeOwners: TEST_CHANGE_OWNERS,
        masker: channel, models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST }, embeddings: { transport: embeddingDouble(), embeddingModelName: 'text-embedding-3-large' }, now: h.clock.now,
        timer, logger: h.logger,
        onEnded: (ended) => { endings.push(ended); for (const resolve of told.splice(0)) resolve(); },
        ...overrides, database: { ...queue, listen },
    });
    await running.start();
    // The identity steps a version's first stage asks for, run by the core's own runner on the world's channel and clock, each slice told.
    const identities = createIdentityRunner({ database: { ...steps, listen, db: counted(steps.db, 'execute', 'transaction') }, now: h.clock.now, timer: NEVER_FIRED,
        masker: counted(channel, 'identityStep', 'identityStage', 'identityRuntime'), onSlice: () => { for (const resolve of told.splice(0)) resolve(); },
        ...(stepPartBytes === undefined ? {} : { partBytes: stepPartBytes }), ...(stepSliceMs === undefined ? {} : { sliceMs: stepSliceMs }),
        ...(stepStageMs === undefined ? {} : { stageMs: stepStageMs }), ...(stepCallMs === undefined ? {} : { callMs: stepCallMs }) });
    await identities.start();
    let closing: Promise<void> | null = null;
    const close = () => (closing ??= (async () => {
        let closed = false;
        await identities.close();
        const done = running.close({ drainMs: 1 }).finally(() => { closed = true; });
        for (let tick = 0; !closed && tick < 400; tick++) {
            for (const fire of [...armed]) { armed.delete(fire); fire(); }
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        await database.close();
        await done;
    })());
    closers.push(close);
    const next = () => new Promise<boolean>((resolve) => {
        if (test.signal.aborted) return resolve(false);
        const over = () => resolve(false);
        told.push(() => { test.signal.removeEventListener('abort', over); resolve(true); });
        test.signal.addEventListener('abort', over, { once: true });
    });
    const ended = async (n: number) => {
        while (endings.length < n) {
            if (!await next()) throw new Error(`the test ran out of time waiting for ${n} endings`);
        }
    };
    const settled = async () => {
        for (;;) {
            // The endings counted before anything is read: one told while the reads wait is new to the wait below, never one it saw.
            const seen = endings.length;
            const stages = await h.scratch.sql<Array<{ job_id: string; state: string; back: boolean; due: boolean; unrun: boolean }>>`
                SELECT job_id, state, (state = 'queued' AND (attempts > 0 OR deferrals > 0)) AS back, available_at <= ${new Date(h.clock.now())} AS due,
                    coalesce(finished_at < available_at, false) AS unrun
                FROM core.ingest_jobs WHERE kind = 'stage'`;
            // A stage put back to wait is the suite's failure, never a wait: its pause is on the worker's timer, which only the close fires.
            if (stages.some((stage) => stage.back)) throw new Error(`a stage put back for later: ${JSON.stringify(endings)}`);
            const open = stages.some((stage) => stage.state === 'running' || (stage.state === 'queued' && stage.due));
            // An ending is told once its job's end has committed: a stage finished and not yet told is one more to wait for.
            const told = new Set(endings.map((ending) => ending.jobId));
            const untold = stages.some((stage) => !['queued', 'running'].includes(stage.state) && !stage.unrun && !before.has(stage.job_id) && !told.has(stage.job_id));
            // A step asked and not served, due or in a slice: the runner's, which a stage's end or a slice's wakes this wait for.
            const [steps] = await h.scratch.sql<Array<{ open: boolean; failed: string[] }>>`
                SELECT coalesce(bool_or(requested > served AND (lease_id IS NOT NULL OR available_at <= ${new Date(h.clock.now())})), false) AS open,
                    ARRAY(SELECT pg_catalog.format('%s, its failure %s, %s in a row', project_id, last_failure, attempts) FROM core.identity_steps
                        WHERE requested > served AND attempts > 0 ORDER BY project_id) AS failed FROM core.identity_steps`;
            if (steps!.failed.length > 0) throw new Error(`an identity step's slice failed: ${steps!.failed.join('; ')}`);
            if (!open && !untold && !steps!.open) return endings;
            if (!open && !untold) { await identities.pass(); continue; }
            await ended(seen + 1);
        }
    };
    /** What the worker's passes have in flight, its statements; what the identity runner's have; and the worker's jobs. */
    const inFlight = () => ({ statements: queue.connections().held, calls, jobs: armed.size - 1 });
    const atRest = async () => {
        for (let handed = -1; handed !== notices;) {
            // What an answer leads a runner to is asked in the turn it comes in: with nothing in flight at the next, only a wake leads to more.
            do {
                if (test.signal.aborted) throw new Error(`the test ran out of time waiting for its runners to rest: ${JSON.stringify(inFlight())} in flight`);
                await new Promise((resolve) => { setImmediate(resolve); });
            } while (Object.values(inFlight()).some((n) => n > 0));
            handed = notices;
            await marked();
        }
    };
    return { endings, prompts, close, ended, next, settled, atRest };
}
