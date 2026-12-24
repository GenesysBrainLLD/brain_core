// The ingest's queue against a live Postgres (services/core/src/repositories/ingestJobs.ts): a write's page held and its version's first
// stage queued, with its wake-up, in one statement; the claim, which takes each job once, a stage's alone, never a held page, and never
// waits for a job another claim holds; every later write under the job's lease alone; a job put back to wait in one statement, which
// compares its horizon on the server's clock and ends it past it; the job's success inside a transaction, fenced by its lease and its
// project's incarnation; the recovery of a lease past its end, its attempt counted; the sweep of finished jobs, never a held page; and
// the next instant something falls due. The time is the suite's, a parameter of each statement; the waits are on the server's word or
// a lock this suite holds, each bounded.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the other suites in this directory.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { connectDatabase, type DatabaseHandle, type Transaction } from '../../../../packages/db/src/index.ts';
import { stageJobOf } from '../ingest/contract.ts';
import { INGEST_JOB_ATTEMPTS, INGEST_JOB_WAITS } from '../schema/index.ts';
import { StageTransaction, stagedJob } from './documentStages.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';
import {
    CLAIM_WALK_LEAST, INGEST_JOBS_CHANNEL, IngestJobFenced, LEASE_EXPIRED, SuccessOutsideTheFence, UndeclaredJobOutcome, claimIngestJobsCounting,
    deferBusyIngestJob, deferIngestJob, finishIngestJob, holdsIngestJob, nextIngestJobDue, recoverIngestJobStages, releaseIngestJobs, retryIngestJob, succeedInTransaction,
    sweepIngestJobs, type ClaimedStageJob, type IngestJobFinish, type IngestJobFinishUnhonoured,
} from './ingestJobs.ts';
import { enqueueIngestJob, firstStageOf, type NewIngestJob } from './testing/maskedJob.ts';
import { statementLog } from './testing/statementLog.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
let product: DatabaseHandle;
before(async () => {
    s = await createScratchDatabase();
    product = connectDatabase(url());
});
after(async () => {
    await product?.close();
    await s?.drop();
});

function url(): string {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    return u.toString();
}

/** A test that waits on the server fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 20_000 };

/** Waits until `holds`, bounded by the test. */
async function until(t: TestContext, holds: () => boolean | Promise<boolean>, what: string): Promise<void> {
    while (!(await holds())) {
        if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

const T0 = Date.parse('2026-10-20T10:00:00.000Z');
const at = (ms: number) => new Date(T0 + ms);
const LEASE_MS = 60_000;
const lease = (from: number) => at(from + LEASE_MS);
const MINUTE_MS = 60_000;

/** The suite's horizon of a job's waits, a day: a parameter of each statement that puts a job back, whatever the worker's own. */
const HORIZON_MS = 86_400_000;

/**
 * A wait as the worker hands one to the statement that puts a job back: `ms` from the worker's instant `from`, the suite's
 * horizon, and the end the statement writes past it, failed, with the date the job would have waited until.
 */
const waitOf = (from: number, ms: number) => ({
    at: at(from), waitMs: ms, horizonMs: HORIZON_MS, pastHorizon: { failure: 'wait_past_horizon', until: at(from + ms).toISOString() },
});

let counter = 0;

/** A fresh project with a Space, and its incarnation. */
async function project(id?: string): Promise<{ projectId: string; clusterId: string; incarnationId: string }> {
    const n = ++counter;
    const projectId = id ?? `prj_q${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${`owner-q${n}`})`;
    const [{ incarnation_id: incarnationId }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name)
        VALUES (${projectId}, ${`owner-q${n}`}, ${`Project ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'Default Space')`;
    return { projectId, clusterId: 'default', incarnationId };
}

const hex32 = (n: number) => n.toString(16).padStart(32, '0');

/** A job of a project's Space, of the write of memory id number `memory`. */
function job(p: { projectId: string; clusterId: string; incarnationId: string }, memory: number, extra: Partial<NewIngestJob> = {}): NewIngestJob {
    const n = ++counter;
    return {
        jobId: `job_${hex32(n)}`,
        projectId: p.projectId,
        clusterId: p.clusterId,
        memoryId: hex32(memory),
        subject: 'owner',
        projectIncarnationId: p.incarnationId,
        request: { source: { type: 'text', content: `masked content ${n}` } },
        idempotencyKeyDigest: createHash('sha256').update(`key ${n}`).digest('hex'),
        requestFingerprint: createHash('sha256').update(`request ${n}`).digest('hex'),
        ...extra,
    };
}

/** The first stage's job of the version a write was received into: the job a worker claims for it, its page held (maskedJob.ts, firstStageOf). */
const stageOf = (j: NewIngestJob): Promise<string> => firstStageOf(product.db, j.jobId);

/** Empties the queue, so that a test's claims meet its own jobs alone. */
async function emptyQueue(): Promise<void> {
    await s.sql`DELETE FROM core.ingest_jobs`;
}

/** The row of a job, as the suite reads it. */
async function rowOf(jobId: string) {
    const [row] = await s.sql<Array<{ state: string; attempts: number; deferrals: number; request: unknown; outcome: unknown; lease_id: string | null; available_at: Date; finished_at: Date | null }>>`
        SELECT state, attempts, deferrals, request, outcome, lease_id, available_at, finished_at FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return row;
}

/** What the enqueue answers of a page's job: the job, its fingerprint, whether this statement wrote it, its state, and its document's id and version as its row holds them. */
async function namedOf(jobId: string, requestFingerprint: string, enqueued: boolean, state: string) {
    const [row] = await s.sql<Array<{ document_id: string; document_version: number }>>`SELECT document_id, document_version FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return { jobId, requestFingerprint, enqueued, state, documentId: row!.document_id, version: row!.document_version };
}

/** The suite's own notification, which marks the end of what a body sent. */
const MARKER = 'the suite\'s marker';

/** The notifications on the queue's channel while `body` runs, counted on a session of the suite's own. */
async function notified<T>(t: TestContext, body: () => Promise<T>): Promise<{ result: T; notifications: number }> {
    let notifications = 0;
    let marked = false;
    const listening = await s.sql.listen(INGEST_JOBS_CHANNEL, (payload) => {
        if (payload === MARKER) marked = true;
        else notifications += 1;
    });
    try {
        const result = await body();
        // Notifications reach a session in the order their transactions committed: the suite's own, sent once the body's
        // statements have committed, is read after every one they sent.
        await s.sql`SELECT pg_catalog.pg_notify(${INGEST_JOBS_CHANNEL}, ${MARKER})`;
        while (!marked) {
            if (t.signal.aborted) throw new Error('the suite\'s own notification never came');
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        return { result, notifications };
    } finally {
        await listening.unlisten();
        if (t.signal.aborted) throw new Error('the test ran out of time');
    }
}

test('a write\'s job and its wake-up are one statement: its page held, its version\'s first stage queued, available at its arrival, and the channel notified at the commit', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const log = await statementLog(url());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(async () => { await logged.close(); await log.close(); });
    const j = job(p, 1);
    log.clear();
    const { notifications } = await notified(t, () => enqueueIngestJob(logged.db, j, at(0)));
    const statements = log.statements().filter((text) => /ingest_jobs/.test(text));
    assert.equal(statements.length, 1, statements.join('\n'));
    assert.match(statements[0], /insert into core\.ingest_jobs/i);
    assert.match(statements[0], /pg_notify/);
    assert.equal(notifications, 1, 'one notification, the stage\'s: the held page notifies nothing');
    // The page: the write's content, held for its version's stages, which no claim takes.
    const page = await rowOf(j.jobId);
    assert.deepEqual([page.state, page.attempts, page.available_at.getTime()], ['held', 0, T0]);
    assert.deepEqual(page.request, j.request);
    // A write of no source completes its version at once: its first stage queued beside it, available at its arrival, with no content.
    const stage = await rowOf(await stageOf(j));
    assert.deepEqual([stage.state, stage.attempts, stage.request, stage.available_at.getTime()], ['queued', 0, null, T0]);
    // A job that cannot be written wakes no one: its Space is not a row.
    const { notifications: none } = await notified(t, () => assert.rejects(enqueueIngestJob(product.db, { ...job(p, 2), clusterId: 'no-such-space' }, at(0))));
    assert.equal(none, 0, 'a job refused by its foreign key is notified to no one');
});

test('an operation enqueued again, in the same one statement, names the job it named the first time: nothing enqueued, its page held and answered queued, its version\'s stage enqueued once and notified once, its fingerprint and its state now returned; another request under its key refused in that statement, naming that job; another subject\'s is another operation', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const log = await statementLog(url());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(async () => { await logged.close(); await log.close(); });
    const stages = async () => (await s.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'stage' AND project_id = ${p.projectId}`)[0].n;
    const first = job(p, 3);
    const { result: named, notifications } = await notified(t, () => enqueueIngestJob(logged.db, first, at(0)));
    assert.deepEqual([named, notifications], [await namedOf(first.jobId, first.requestFingerprint, true, 'queued'), 1]);
    // The same operation under another id, the same request: the first job, with the fingerprint it holds, its page held and answered
    // queued; its version's first stage enqueued by the first asking, and by no other, so that nothing is notified: no worker has a job
    // to be woken for.
    const again = { ...job(p, 3), idempotencyKeyDigest: first.idempotencyKeyDigest, requestFingerprint: first.requestFingerprint };
    log.clear();
    const { result: repeated, notifications: queued } = await notified(t, () => enqueueIngestJob(logged.db, again, at(1)));
    assert.deepEqual([repeated, queued], [await namedOf(first.jobId, first.requestFingerprint, false, 'queued'), 0]);
    assert.equal(log.statements().filter((text) => /ingest_jobs/.test(text)).length, 1, 'one statement');
    assert.equal(await rowOf(again.jobId), undefined, 'nothing enqueued');
    assert.equal(await stages(), 1, 'the version\'s stage enqueued once');
    assert.deepEqual([(await rowOf(first.jobId)).state, (await rowOf(first.jobId)).available_at.getTime()], ['held', T0], 'the first job as it was');
    // Another request under the operation's key: refused in the same one statement, naming the first job -- the route's 422 --, nothing
    // enqueued and no one woken, the statement failing whole (maskedIngest.ts, GB007).
    const another = { ...job(p, 3), idempotencyKeyDigest: first.idempotencyKeyDigest, requestFingerprint: 'a'.repeat(64) };
    log.clear();
    const { notifications: refusedQuietly } = await notified(t, () => assert.rejects(enqueueIngestJob(logged.db, another, at(1)), (error: unknown) => {
        assert.deepEqual((error as { refusal?: unknown }).refusal, { ok: false, refusal: 'idempotency_key_reused', jobId: first.jobId });
        return true;
    }));
    assert.equal(refusedQuietly, 0, 'a statement that failed notifies no one');
    assert.equal(log.statements().filter((text) => /ingest_jobs/.test(text)).length, 1, 'one statement');
    assert.equal(await rowOf(another.jobId), undefined, 'nothing enqueued');
    // Asked again once its version's stage runs: the claim takes the stage, never the page, which is answered queued until the stage
    // ends it; no worker has a job to be woken for.
    assert.equal((await claimIngestJobsCounting(product.db, at(2), 1, lease(2))).jobs[0]?.jobId, await stageOf(first));
    const { result: running, notifications: quiet } = await notified(t, () => enqueueIngestJob(logged.db, { ...again, jobId: job(p, 3).jobId }, at(3)));
    assert.deepEqual([running, quiet], [await namedOf(first.jobId, first.requestFingerprint, false, 'queued'), 0]);
    // The same key's digest under another subject, under a memory id of its own: another operation, its own job, its own version's stage.
    const theirs = { ...job(p, 33), subject: 'another-subject', idempotencyKeyDigest: first.idempotencyKeyDigest };
    const { result: other, notifications: woken } = await notified(t, () => enqueueIngestJob(logged.db, theirs, at(2)));
    assert.deepEqual([other, woken], [await namedOf(theirs.jobId, theirs.requestFingerprint, true, 'queued'), 1]);
    assert.equal(await stages(), 2);
});

// @lesson -- red with a claim passing over the row an operation asked again holds until its statement commits, notifying nothing: the
// job, available, waits for the recovery's deadline, 300 s, with nothing else to wake a worker to it. The ingest by document: the
// operation's job is its write's page, held, which no claim takes; its version's stage, the job a claim takes, is no row the asking
// holds, and is taken at once.
test('an operation asked again while its version\'s stage waits holds its page\'s row until it commits, which no claim takes: a claim meanwhile takes the stage, passing nothing over, and the asking notifies nothing', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const waiting = job(p, 4);
    await enqueueIngestJob(product.db, waiting, at(0));
    // The asking again in a transaction the suite holds open: its statement run, its page's row locked.
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let asked!: () => void;
    const askedAgain = new Promise<void>((resolve) => { asked = resolve; });
    const { notifications } = await notified(t, async () => {
        const holder = product.db.transaction(async (tx) => {
            const named = await enqueueIngestJob(tx, { ...job(p, 4), idempotencyKeyDigest: waiting.idempotencyKeyDigest, requestFingerprint: waiting.requestFingerprint }, at(1));
            assert.deepEqual(named, await namedOf(waiting.jobId, waiting.requestFingerprint, false, 'queued'));
            asked();
            await released;
        });
        try {
            await askedAgain;
            const claimed = await claimIngestJobsCounting(product.db, at(10), 5, lease(10));
            assert.deepEqual([claimed.jobs.map((c) => c.jobId), claimed.passedOver], [[await stageOf(waiting)], 0], 'the stage taken at once, nothing passed over');
        } finally {
            release();
            await holder;
        }
    });
    assert.equal(notifications, 0, 'the asking again notified nothing: its stage was enqueued, and notified, once');
    assert.equal((await rowOf(waiting.jobId)).state, 'held', 'the page held for the stage that runs');
});

/** Thrown by a transaction of the suite's that rolls back on purpose, as an asking again whose client went does. */
class RolledBack extends Error {}

// @lesson -- red with a claim that counts nothing it passed over: an asking again that never commits -- its client gone, or its deadline
// passed -- lets the row go with no notification, and the job waits for the recovery's deadline; the claim counts what it passed over,
// in its own statement. The ingest by document: an asking again holds its page's row, which no claim takes (above); the stages' rows are
// held here by transactions of the suite's that roll back, as a claim that failed holds one.
test('the claim counts, in its own statement, the jobs it passed over that another transaction held: not one not yet due, not one it took; a held row let go unannounced is taken by the next claim', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const held = job(p, 61);
    const heldToo = job(p, 65);
    const free = job(p, 64);
    const notYet = job(p, 63);
    for (const [j, ms] of [[held, 2], [heldToo, 3], [free, 4], [notYet, 5_000]] as const) await enqueueIngestJob(product.db, j, at(ms));
    const log = await statementLog(url());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(async () => { await logged.close(); await log.close(); });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    // Each held job's row locked in a transaction of the suite's, which then rolls back, notifying nothing.
    const holding = async (j: NewIngestJob) => {
        const stage = await stageOf(j);
        let took!: () => void;
        const taken = new Promise<void>((resolve) => { took = resolve; });
        const holder = product.db.transaction(async (tx) => {
            await tx.execute(sql`SELECT job_id FROM core.ingest_jobs WHERE job_id = ${stage} FOR UPDATE`);
            took();
            await released;
            throw new RolledBack();
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
        return { taken, holder, stage };
    };
    const holders = [await holding(held), await holding(heldToo)];
    try {
        for (const each of holders) await each.taken;
        log.clear();
        const passing = await claimIngestJobsCounting(logged.db, at(20), 5, lease(20));
        assert.deepEqual([passing.jobs.map((c) => c.jobId), passing.passedOver], [[await stageOf(free)], 2], 'the held rows passed over, and counted; the free one taken');
        assert.equal(log.statements().filter((text) => /ingest_jobs/.test(text)).length, 1, 'one statement, the claim\'s own');
        const none = await claimIngestJobsCounting(logged.db, at(20), 5, lease(20));
        assert.deepEqual([none.jobs, none.passedOver], [[], 2], 'counted again, while they are held');
        // The bound: a claim of one counts one at most, of the two it passed over.
        assert.equal((await claimIngestJobsCounting(logged.db, at(20), 1, lease(20))).passedOver, 1);
    } finally {
        release();
        for (const each of holders) await each.holder;
    }
    // Let go, rolled back: no notification came, and the next claim takes them; nothing passed over.
    const after = await claimIngestJobsCounting(product.db, at(30), 5, lease(30));
    assert.deepEqual([after.jobs.map((c) => c.jobId).sort(), after.passedOver], [holders.map((each) => each.stage).sort(), 0]);
    assert.deepEqual(await claimIngestJobsCounting(product.db, at(30), 5, lease(30)), { jobs: [], passedOver: 0, after: p.projectId },
        'the later one not due: not counted, its project walked');
});

test('the claim takes the jobs available at its instant, the earliest first, each once, never a held page: its attempt counted, a lease minted, and the project as it stands', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    const early = job(p, 10);
    const late = job(p, 11);
    const later = job(p, 12);
    await enqueueIngestJob(product.db, early, at(0));
    await enqueueIngestJob(product.db, late, at(5));
    await enqueueIngestJob(product.db, later, at(10_000));
    const claimed = (await claimIngestJobsCounting(product.db, at(1_000), 5, lease(1_000))).jobs;
    assert.deepEqual(claimed.map((c) => [c.jobId, c.kind]), [[await stageOf(early), 'stage'], [await stageOf(late), 'stage']],
        'the stages available at the claim\'s instant, the earliest first, and no page');
    for (const c of claimed) {
        assert.equal(c.attempt, 1);
        assert.match(c.leaseId, /^[0-9a-f-]{36}$/);
        assert.equal(c.leaseExpiresAt.getTime(), T0 + 1_000 + LEASE_MS);
        assert.deepEqual(c.project, { incarnationId: p.incarnationId });
        assert.equal(c.projectIncarnationId, p.incarnationId);
    }
    assert.notEqual(claimed[0].leaseId, claimed[1].leaseId, 'a lease each');
    assert.deepEqual((await claimIngestJobsCounting(product.db, at(1_000), 5, lease(1_000))).jobs, [], 'nothing taken twice');
    const [third] = (await claimIngestJobsCounting(product.db, at(10_000), 5, lease(10_000))).jobs;
    assert.equal(third?.jobId, await stageOf(later), 'the job queued for later, at its instant');
    const pages = await s.sql<{ state: string }[]>`SELECT state FROM core.ingest_jobs WHERE kind = 'page' AND project_id = ${p.projectId}`;
    assert.deepEqual(pages.map((r) => r.state), ['held', 'held', 'held'], 'every page held');
});

/**
 * Two stages, each enqueued by `enqueue`, the higher id's enqueueing begun first: the other is enqueued and commits in a transaction of its
 * own, then the first is inserted in the transaction begun before it, and commits. Both available at the suite's T0. Claimed one at a time:
 * the ids in the order the claims took them, and each one's arrival, in microseconds of the server's clock.
 */
async function arrivingHigherIdFirst(pair: ReadonlyArray<{ readonly id: string; readonly enqueue: (tx: Transaction) => Promise<unknown> }>) {
    const [early, late] = [...pair].sort((a, b) => (a.id < b.id ? 1 : -1));
    await product.db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_catalog.now()`);
        await product.db.transaction((other) => late.enqueue(other));
        await early.enqueue(tx);
    });
    const rows = await s.sql<Array<{ job_id: string; available_at: Date; enqueued_us: string }>>`
        SELECT job_id, available_at, (EXTRACT(EPOCH FROM enqueued_at) * 1000000)::int8::text AS enqueued_us
        FROM core.ingest_jobs WHERE job_id IN ${s.sql([early.id, late.id])}`;
    assert.deepEqual(rows.map((r) => r.available_at.getTime()), [T0, T0], 'both available at one instant, on the writer\'s clock');
    const taken: string[] = [];
    for (let n = 0; n < 2; n += 1) taken.push(...(await claimIngestJobsCounting(product.db, at(0), 1, lease(0))).jobs.map((c) => c.jobId));
    const arrival = (id: string) => BigInt(rows.find((r) => r.job_id === id)!.enqueued_us);
    return { early: early.id, late: late.id, taken, arrivedFirst: arrival(early.id) < arrival(late.id), rows };
}

test('@lesson two stages available at one instant are taken in their arrival on the server\'s clock, the start of the transaction that enqueued each, whatever their ids: the one whose enqueueing began first, though it was inserted last and its id is the higher, then the other; enqueued by the route\'s statement, and by a stage\'s transaction enqueueing the next', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    // Each memory's first version, its first stage claimed: the id the route minted for its document is known, and with it the ids of its
    // second version's first stage and of its own second stage (contract.ts, stageJobOf).
    const memories = [45, 46];
    for (const memory of memories) await enqueueIngestJob(product.db, job(p, memory), at(0));
    const firsts = (await claimIngestJobsCounting(product.db, at(0), 5, lease(0))).jobs;
    const pages = await s.sql<Array<{ memory_id: string; document_id: string }>>`
        SELECT memory_id, document_id FROM core.ingest_jobs WHERE kind = 'page' AND project_id = ${p.projectId}`;
    assert.equal(firsts.length, 2, 'the first versions\' first stages');
    const documentOf = (memory: number) => pages.find((row) => row.memory_id === hex32(memory))!.document_id;
    const byRoute = await arrivingHigherIdFirst(memories.map((memory) => ({
        id: stageJobOf(documentOf(memory), 2, 1).jobId, enqueue: (tx: Transaction) => enqueueIngestJob(tx, job(p, memory), at(0)),
    })));
    const byStage = await arrivingHigherIdFirst(firsts.map((first) => ({
        id: stageJobOf(first.documentId, 1, 2).jobId, enqueue: (tx: Transaction) => new StageTransaction(tx, stagedJob(first, TEST_CHANGE_OWNERS), () => at(0)).enqueueNext(stageJobOf(first.documentId, 1, 2)),
    })));
    for (const [door, got] of [['the route', byRoute], ['a stage', byStage]] as const) {
        assert.deepEqual(got.taken, [got.early, got.late], `${door}: the first to arrive taken first, though its id is the higher and it was inserted last`);
        assert.ok(got.arrivedFirst, `${door}: the arrival the start of the enqueueing's transaction: ${got.rows.map((r) => `${r.job_id} ${r.enqueued_us}`).join(', ')}`);
    }
});

test('a claim never waits for a job another claim holds: it passes over it and takes the next', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const first = job(p, 20);
    const second = job(p, 21);
    await enqueueIngestJob(product.db, first, at(0));
    await enqueueIngestJob(product.db, second, at(1));
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const firstStage = await stageOf(first);
    const holder = s.sql.begin(async (tx) => {
        await tx`SELECT job_id FROM core.ingest_jobs WHERE job_id = ${firstStage} FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    try {
        const claimed = (await claimIngestJobsCounting(product.db, at(10), 5, lease(10))).jobs;
        assert.deepEqual(claimed.map((c) => c.jobId), [await stageOf(second)], 'the held job passed over, the next one taken');
    } finally {
        release();
        await holder;
    }
});

/** Claims of `places` each, the turn's pointer carried from one to the next as the worker carries it, `n` of them: each claim's jobs' projects. */
async function turns(n: number, places: number, from = ''): Promise<string[][]> {
    const projects: string[][] = [];
    let after = from;
    for (let i = 0; i < n; i += 1) {
        const claim = await claimIngestJobsCounting(product.db, at(1_000), places, lease(1_000), after);
        projects.push(claim.jobs.map((c) => c.projectId));
        after = claim.after;
    }
    return projects;
}

// @lesson -- red with the turn taken out of the claim, its walk not wrapping to the first project, or its pointer moved to the walk's end
// where it claimed (ingestJobs.ts, claimIngestJobsCounting, turnOf, pointerOf): one project's queue served before another's turn.
test('the claim\'s turn: three projects always ready, one place a claim, served in turn, wrapping to the first; a small project\'s one late job taken at the second claim behind a large one\'s two thousand earlier', WAITS, async () => {
    await emptyQueue();
    const [a, b, c] = [await project('prj_t1_a'), await project('prj_t1_b'), await project('prj_t1_c')];
    for (const [i, p] of [a, b, c].entries()) for (let k = 0; k < 3; k += 1) await enqueueIngestJob(product.db, job(p, 5_000 + 10 * i + k), at(k));
    assert.deepEqual((await turns(7, 1)).flat(), [a, b, c, a, b, c, a].map((p) => p.projectId));
    await emptyQueue();
    const [large, small] = [await project('prj_t1_large'), await project('prj_t1_small')];
    const template = job(large, 5_100);
    await enqueueIngestJob(product.db, template, at(0));
    // The large project's other stages cloned off its first's, every key its own, enqueued after it a millisecond apart.
    await s.sql`INSERT INTO core.ingest_jobs SELECT (pg_catalog.jsonb_populate_record(NULL::core.ingest_jobs, pg_catalog.to_jsonb(j) || pg_catalog.jsonb_build_object(
            'job_id', 'job_' || pg_catalog.md5('large/' || k::text), 'memory_id', pg_catalog.md5('large-memory/' || k::text),
            'idempotency_key_digest', pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('large/' || k::text, 'UTF8')), 'hex'),
            'enqueued_at', j.enqueued_at + (k || ' ms')::interval))).*
        FROM core.ingest_jobs j, pg_catalog.generate_series(1, 1_999) AS k WHERE j.job_id = ${await stageOf(template)}`;
    await enqueueIngestJob(product.db, job(small, 5_199), at(500));
    assert.deepEqual((await turns(3, 1)).flat(), [large, small, large].map((p) => p.projectId), 'earliest first would take it at the 2,001st');
});

// @lesson -- red with the pointer left where the fill claimed, or the walk unbounded (ingestJobs.ts, pointerOf, CLAIM_WALK_LEAST): behind
// projects holding only jobs not yet due, a small project waits for every due job of the large one ahead of them.
test('behind 200 projects holding only jobs not yet due, a small project\'s job is taken at the fourteenth claim, two by the walk and twelve by the fill, the pointer past each walk\'s end', WAITS, async () => {
    await emptyQueue();
    const large = await project('prj_t2_a');
    for (let k = 0; k < 40; k += 1) await enqueueIngestJob(product.db, job(large, 5_300 + k), at(k));
    for (let d = 0; d < 200; d += 1) await enqueueIngestJob(product.db, job(await project(`prj_t2_d${String(d).padStart(3, '0')}`), 6_000 + d), at(10_000));
    const small = await project('prj_t2_z');
    await enqueueIngestJob(product.db, job(small, 5_399), at(500));
    const served = (await turns(14, 1)).flat();
    assert.equal(served.indexOf(small.projectId), 13, JSON.stringify(served));
    assert.deepEqual(served.slice(0, 13), Array.from({ length: 13 }, () => large.projectId));
    assert.equal(CLAIM_WALK_LEAST, 16);
});

// @lesson -- red with the turn's rank by due time alone (ingestJobs.ts, claimIngestJobsCounting, `nth`): eight places taken by the project
// whose jobs came first.
test('eight places, two projects: four each, every project\'s first before any project\'s second; a project with fewer, the rest the other\'s', WAITS, async () => {
    await emptyQueue();
    const [a, b] = [await project('prj_t3_a'), await project('prj_t3_b')];
    for (let k = 0; k < 8; k += 1) await enqueueIngestJob(product.db, job(a, 5_400 + k), at(k));
    for (let k = 0; k < 8; k += 1) await enqueueIngestJob(product.db, job(b, 5_500 + k), at(100 + k));
    const [first] = await turns(1, 8);
    assert.deepEqual([first!.filter((id) => id === a.projectId).length, first!.filter((id) => id === b.projectId).length], [4, 4]);
    await emptyQueue();
    for (let k = 0; k < 2; k += 1) await enqueueIngestJob(product.db, job(a, 5_600 + k), at(k));
    for (let k = 0; k < 8; k += 1) await enqueueIngestJob(product.db, job(b, 5_700 + k), at(100 + k));
    const [second] = await turns(1, 8);
    assert.deepEqual([second!.filter((id) => id === a.projectId).length, second!.filter((id) => id === b.projectId).length], [2, 6]);
});

// @lesson -- red with the turn of the claim of first stages alone walking the projects whose queued stages are all later ones (ingestJobs.ts,
// turnOf, `firstStages`): its walk spent on them, the fill takes the earliest first stages, both of one project's.
test('the claim of first stages alone, behind sixteen projects whose queued stages are all later ones: two places, the first stage of each of the two projects that hold them, never the earlier one\'s two', WAITS, async () => {
    await emptyQueue();
    for (let d = 0; d < CLAIM_WALK_LEAST; d += 1) await enqueueIngestJob(product.db, job(await project(`prj_t5_a${String(d).padStart(2, '0')}`), 6_400 + d), at(d));
    // Their stages made later ones, as a document's next stage queued once its first has passed.
    await s.sql`UPDATE core.ingest_jobs SET stage = 2, receipt_ticket = NULL WHERE kind = 'stage' AND project_id LIKE 'prj\_t5\_a%'`;
    const [b, c] = [await project('prj_t5_b'), await project('prj_t5_c')];
    for (let k = 0; k < 2; k += 1) await enqueueIngestJob(product.db, job(b, 6_500 + k), at(100 + k));
    await enqueueIngestJob(product.db, job(c, 6_600), at(200));
    const claimed = (await claimIngestJobsCounting(product.db, at(1_000), 2, lease(1_000), '', true)).jobs;
    assert.deepEqual(claimed.map((j) => `${j.projectId}/${j.stage}`).sort(), [`${b.projectId}/1`, `${c.projectId}/1`]);
});

// @lesson -- red with the turn's choice locked without SKIP LOCKED or the fill taking what the turn locked (ingestJobs.ts, `next`, `filled`):
// two claims at once wait on each other, or take one job twice.
test('two claims at once, the first held open: four places each over five projects of two due jobs, four and then four, the four held passed over, no job twice', WAITS, async () => {
    await emptyQueue();
    const projects = [];
    for (const name of ['a', 'b', 'c', 'd', 'e']) projects.push(await project(`prj_t4_${name}`));
    for (const [i, p] of projects.entries()) for (let k = 0; k < 2; k += 1) await enqueueIngestJob(product.db, job(p, 5_800 + 10 * i + k), at(k));
    const other = connectDatabase(url(), { max: 1 });
    try {
        let release!: () => void;
        const released = new Promise<void>((resolve) => { release = resolve; });
        let held!: (jobs: readonly ClaimedStageJob[]) => void;
        const first = new Promise<readonly ClaimedStageJob[]>((resolve) => { held = resolve; });
        const holder = other.db.transaction(async (tx) => {
            held((await claimIngestJobsCounting(tx, at(1_000), 4, lease(1_000))).jobs);
            await released;
        });
        const one = await first;
        const two = await claimIngestJobsCounting(product.db, at(1_000), 4, lease(1_000));
        release();
        await holder;
        assert.deepEqual([one.length, two.jobs.length, two.passedOver], [4, 4, 4]);
        const ids = [...one, ...two.jobs].map((c) => c.jobId);
        assert.equal(new Set(ids).size, 8, 'no job twice');
    } finally {
        await other.close();
    }
});

test('two workers claiming at once never take one job: each of forty is claimed once', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    const jobs = Array.from({ length: 40 }, (_, i) => job(p, 100 + i));
    for (const [i, j] of jobs.entries()) await enqueueIngestJob(product.db, j, at(i));
    const other = connectDatabase(url(), { max: 4 });
    try {
        const claims: Array<ClaimedStageJob> = [];
        const worker = async (db: DatabaseHandle['db']) => {
            for (;;) {
                const got = (await claimIngestJobsCounting(db, at(1_000), 3, lease(1_000))).jobs;
                if (got.length === 0) return;
                claims.push(...got);
            }
        };
        await Promise.all([worker(product.db), worker(other.db), worker(product.db), worker(other.db)]);
        const ids = claims.map((c) => c.jobId).sort();
        assert.deepEqual(ids, (await Promise.all(jobs.map(stageOf))).sort(), 'each job claimed once, none twice');
    } finally {
        await other.close();
    }
});

// @lesson -- the worker's outcome is typed by the surface's declaration, and an object that is not a literal
// where it is passed carries a member its type does not name past the compiler; the job's route answers the row as it is.
test('an outcome its state\'s schema refuses is never written: UndeclaredJobOutcome, before any statement, the job still held by its lease', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const j = job(p, 41);
    await enqueueIngestJob(product.db, j, at(0));
    const [claimed] = (await claimIngestJobsCounting(product.db, at(0), 1, lease(0))).jobs;
    assert.equal(claimed?.jobId, await stageOf(j), 'the write\'s first stage');
    const log = await statementLog(url());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(async () => { await logged.close(); await log.close(); });
    const undeclared: ReadonlyArray<readonly [string, unknown]> = [
        ['a message beside a failure', { state: 'failed', outcome: { failure: 'deadline_exceeded', message: 'past the deadline' } }],
        ['a refusal of no reason of the set', { state: 'refused', outcome: { reason: 'cluster_not_found' } }],
        ['a refused contract by its issues', { state: 'refused', outcome: { reason: 'invalid_request', issues: [{ path: '/source', code: 'x' }] } }],
        ['an abandonment the worker does not write', { state: 'abandoned', outcome: { reason: 'project_frozen' } }],
        ['an abandonment with a member beside its reason', { state: 'abandoned', outcome: { reason: 'project_gone', detail: 'the project was deleted' } }],
        ['a refused contract with its messages beside its paths', { state: 'refused', outcome: { reason: 'invalid_request', paths: ['/source'], messages: ['Required'] } }],
        ['a refusal of the write gate with a member beside its reason', { state: 'refused', outcome: { reason: 'credential_revoked', detail: 'the key was revoked' } }],
    ];
    for (const [what, finish] of undeclared) {
        log.clear();
        await assert.rejects(finishIngestJob(logged.db, claimed, finish as IngestJobFinishUnhonoured, at(1)), UndeclaredJobOutcome, what);
        assert.deepEqual(log.statements().filter((text) => /ingest_jobs/.test(text)), [], `${what}: no statement`);
    }
    const unsucceeded: ReadonlyArray<readonly [string, unknown]> = [
        ['a negative count', { written: -1 }],
        ['the omission of a temporal index with the dates it left out', { written: 1, partialTemporalIndex: {
            criterion: 'first_in_visit_order', datesPerFact: 256, facts: 1, omittedDates: 1, dates: ['2026-10-25'] } }],
        ['a member beside the count', { written: 2, extra: 1 }],
    ];
    for (const [what, outcome] of unsucceeded) {
        log.clear();
        await assert.rejects(logged.db.transaction((tx) => succeedInTransaction(tx, claimed, outcome as never, at(1))), UndeclaredJobOutcome, what);
        assert.deepEqual(log.statements().filter((text) => /ingest_jobs/.test(text)), [], `${what}: no statement`);
    }
    // @lesson -- red with a success written through this writer, which holds the lease alone: a dead key's job, or one whose project was
    // gone, would end succeeded. A success is the fence's: handed here, declared or not, it is refused before any statement.
    for (const outcome of [{ written: 0 }, { written: 1 }]) {
        log.clear();
        await assert.rejects(finishIngestJob(logged.db, claimed, { state: 'succeeded', outcome } as IngestJobFinish as IngestJobFinishUnhonoured, at(1)),
            SuccessOutsideTheFence, `a success of ${outcome.written}`);
        assert.deepEqual(log.statements().filter((text) => /ingest_jobs/.test(text)), [], `a success of ${outcome.written}: no statement`);
    }
    const row = await rowOf(claimed.jobId);
    assert.deepEqual([row.state, row.outcome], ['running', null], 'nothing written: the job still held');
    // The control: a declared outcome of the same state is written.
    assert.equal(await finishIngestJob(product.db, claimed, { state: 'failed', outcome: { failure: 'deadline_exceeded' } }, at(2)), true);
});

test('every write of a running job names its lease: under another lease, or once the job is finished, it changes nothing', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    const w = job(p, 40);
    await enqueueIngestJob(product.db, w, at(0));
    const [claimed] = (await claimIngestJobsCounting(product.db, at(0), 1, lease(0))).jobs;
    const j = { jobId: await stageOf(w) };
    assert.equal(claimed?.jobId, j.jobId, 'the write\'s first stage');
    const stranger = { jobId: j.jobId, leaseId: '00000000-0000-4000-8000-000000000000' };
    assert.equal(await finishIngestJob(product.db, stranger, { state: 'failed', outcome: { failure: 'x' } }, at(1)), false);
    assert.equal(await retryIngestJob(product.db, stranger, waitOf(0, 1)), null);
    assert.deepEqual([...await releaseIngestJobs(product.db, [stranger], at(1))], []);
    // @lesson -- red with the deferral's write under the job's id alone: a worker whose lease was taken over would put the running job
    // back in the queue, its attempt uncounted, from under the worker that holds it; the job and its lease, together, name the write.
    assert.equal(await deferIngestJob(product.db, stranger, waitOf(0, 1)), null);
    assert.equal(await holdsIngestJob(product.db, stranger), false);
    assert.equal(await holdsIngestJob(product.db, claimed), true);
    const untouched = await rowOf(j.jobId);
    assert.deepEqual([untouched.state, untouched.attempts, untouched.deferrals, untouched.lease_id], ['running', 1, 0, claimed.leaseId], 'untouched');
    assert.equal(await finishIngestJob(product.db, claimed, { state: 'refused', outcome: { reason: 'credential_revoked' } }, at(2)), true);
    const row = await rowOf(j.jobId);
    assert.equal(row.state, 'refused');
    assert.deepEqual(row.outcome, { reason: 'credential_revoked' });
    assert.equal(row.request, null, 'no content: a stage carries none');
    assert.deepEqual([(await rowOf(w.jobId)).state, (await rowOf(w.jobId)).request], ['held', w.request], 'the write\'s page as it was, its content held for its version\'s stages');
    assert.equal(row.lease_id, null);
    assert.equal(row.finished_at?.getTime(), T0 + 2);
    assert.equal(await finishIngestJob(product.db, claimed, { state: 'failed', outcome: { failure: 'x' } }, at(3)), false, 'a finished job stays as it finished');
    assert.equal(await deferIngestJob(product.db, claimed, waitOf(2, 1)), null, 'nor is it deferred');
    const still = await rowOf(j.jobId);
    assert.deepEqual([still.state, still.deferrals], ['refused', 0]);
    assert.equal(await holdsIngestJob(product.db, claimed), false);
});

test('a job\'s success inside a transaction is written under its lease and its project\'s incarnation, and refuses to be otherwise', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    const ok = job(p, 50);
    const replaced = job(p, 51);
    const stolen = job(p, 52);
    for (const j of [ok, replaced, stolen]) await enqueueIngestJob(product.db, j, at(0));
    const claimed = (await claimIngestJobsCounting(product.db, at(0), 3, lease(0))).jobs;
    const byId = new Map(claimed.map((c) => [c.jobId, c]));
    const [okStage, replacedStage, stolenStage] = [await stageOf(ok), await stageOf(replaced), await stageOf(stolen)];
    await product.db.transaction((tx) => succeedInTransaction(tx, byId.get(okStage)!, { written: 2 }, at(5)));
    assert.equal((await rowOf(okStage)).state, 'succeeded');
    assert.deepEqual((await rowOf(okStage)).outcome, { written: 2 });
    // Another lease: the transaction rolls back, what it wrote with it.
    await assert.rejects(product.db.transaction(async (tx) => {
        await succeedInTransaction(tx, { jobId: stolenStage, leaseId: '00000000-0000-4000-8000-000000000000' }, { written: 1 }, at(5));
    }), IngestJobFenced);
    assert.equal((await rowOf(stolenStage)).state, 'running');
    // The project another incarnation by the commit: refused, though the lease holds the job.
    await s.sql`UPDATE core.projects SET incarnation_id = gen_random_uuid() WHERE project_id = ${p.projectId}`;
    await assert.rejects(product.db.transaction((tx) => succeedInTransaction(tx, byId.get(replacedStage)!, { written: 1 }, at(5))), IngestJobFenced);
    assert.equal((await rowOf(replacedStage)).state, 'running');
});

test('a put-back job waits for its instant; a released one is available at once, its attempt not counted, the channel notified', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const retried = job(p, 60);
    const released = job(p, 61);
    await enqueueIngestJob(product.db, retried, at(0));
    await enqueueIngestJob(product.db, released, at(1));
    const [r, l] = (await claimIngestJobsCounting(product.db, at(1), 2, lease(1))).jobs;
    assert.deepEqual([r?.jobId, l?.jobId], [await stageOf(retried), await stageOf(released)]);
    assert.equal(await retryIngestJob(product.db, r, waitOf(1, 1_000)), 'queued');
    const { result: back, notifications } = await notified(t, () => releaseIngestJobs(product.db, [l], at(2)));
    assert.deepEqual([...back], [l.leaseId]);
    assert.equal(notifications, 1);
    assert.equal((await rowOf(r.jobId)).attempts, 1, 'the retried attempt counted');
    assert.equal((await rowOf(l.jobId)).attempts, 0, 'the released attempt not counted');
    assert.deepEqual((await claimIngestJobsCounting(product.db, at(2), 5, lease(2))).jobs.map((c) => c.jobId), [l.jobId], 'the retried one is not due yet');
    assert.deepEqual((await claimIngestJobsCounting(product.db, at(1_001), 5, lease(1_001))).jobs.map((c) => c.jobId), [r.jobId]);
});

test('a closing worker\'s jobs are handed back in one statement, the channel notified once; one another transaction holds passed over, never waited for', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const writes = [job(p, 62), job(p, 63), job(p, 64)];
    for (const [i, w] of writes.entries()) await enqueueIngestJob(product.db, w, at(i));
    const claimed = (await claimIngestJobsCounting(product.db, at(2), 3, lease(2))).jobs;
    assert.equal(claimed.length, 3);
    const [a, b, held] = claimed as [ClaimedStageJob, ClaimedStageJob, ClaimedStageJob];
    // The third's row held by a transaction of its own, as a stage's fence holds it at its commit.
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const lockTaken = new Promise<void>((resolve) => { taken = resolve; });
    const holder = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${held.jobId} FOR UPDATE`;
        taken();
        await released;
    });
    await lockTaken;
    try {
        const { result: back, notifications } = await notified(t, () => releaseIngestJobs(product.db, [a, b, held], at(3)));
        assert.deepEqual([[...back].sort(), notifications], [[a.leaseId, b.leaseId].sort(), 1]);
        assert.deepEqual([(await rowOf(a.jobId)).state, (await rowOf(b.jobId)).state, (await rowOf(held.jobId)).state], ['queued', 'queued', 'running']);
    } finally {
        release();
        await holder;
    }
});

// @lesson -- red with a job and a lease matched as two sets apart (ingestJobs.ts, releaseIngestJobs): two jobs of a batch named each with the
// other's lease are both put back in the queue from under their own leases.
test('jobs are handed back by their pairs of job and lease alone: two jobs named each with the other\'s lease both run on, each handed back by its own', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    for (const [i, w] of [job(p, 66), job(p, 67)].entries()) await enqueueIngestJob(product.db, w, at(i));
    const [a, b] = (await claimIngestJobsCounting(product.db, at(1), 2, lease(1))).jobs as [ClaimedStageJob, ClaimedStageJob];
    assert.notEqual(a.leaseId, b.leaseId, 'the control: a lease each');
    assert.deepEqual([...await releaseIngestJobs(product.db, [{ jobId: a.jobId, leaseId: b.leaseId }, { jobId: b.jobId, leaseId: a.leaseId }], at(2))], []);
    assert.deepEqual([(await rowOf(a.jobId)).state, (await rowOf(b.jobId)).state], ['running', 'running']);
    assert.deepEqual([...await releaseIngestJobs(product.db, [a, b], at(2))].sort(), [a.leaseId, b.leaseId].sort(), 'each by its own');
});

test('a lease past its end is taken back, its attempt counted: queued again, or failed once its last attempt is the one that ended', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = job(p, 70);
    await enqueueIngestJob(product.db, w, at(0));
    const j = { jobId: await stageOf(w) };
    let now = 0;
    for (let attempt = 1; attempt <= INGEST_JOB_ATTEMPTS; attempt++) {
        const [c] = (await claimIngestJobsCounting(product.db, at(now), 1, lease(now))).jobs;
        assert.deepEqual([c?.jobId, c?.attempt], [j.jobId, attempt]);
        assert.deepEqual(await recoverIngestJobStages(product.db, at(now + LEASE_MS - 1), 10), { requeued: 0, failed: 0, firstStagesFailed: [] }, 'not before its end');
        now += LEASE_MS;
        const { result, notifications } = await notified(t, () => recoverIngestJobStages(product.db, at(now), 10));
        if (attempt < INGEST_JOB_ATTEMPTS) {
            assert.deepEqual(result, { requeued: 1, failed: 0, firstStagesFailed: [] });
            assert.equal(notifications, 1, 'the job put back is notified');
            assert.equal((await rowOf(j.jobId)).state, 'queued');
        } else {
            assert.deepEqual([result.requeued, result.failed, result.firstStagesFailed.map((stage) => stage.jobId)], [0, 1, [j.jobId]], 'the first stage failed, named');
            assert.equal(notifications, 0, 'a failed job wakes no one');
        }
    }
    const row = await rowOf(j.jobId);
    assert.equal(row.state, 'failed');
    assert.deepEqual(row.outcome, LEASE_EXPIRED);
    assert.equal(row.request, null);
    assert.equal(row.attempts, INGEST_JOB_ATTEMPTS);
    // A fourth claim of the job, written by hand, is refused by the schema.
    await assert.rejects(s.sql`UPDATE core.ingest_jobs SET state = 'queued', finished_at = NULL, outcome = NULL, attempts = ${INGEST_JOB_ATTEMPTS + 1}
        WHERE job_id = ${j.jobId}`, /ingest_jobs_attempts_chk/);
});

test('the sweep deletes the jobs finished before its instant, the oldest first, and never a pending one', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    const jobs = Array.from({ length: 4 }, (_, i) => job(p, 80 + i));
    for (const j of jobs) await enqueueIngestJob(product.db, j, at(0));
    const claimed = (await claimIngestJobsCounting(product.db, at(0), 3, lease(0))).jobs;
    for (const [i, c] of claimed.entries()) await product.db.transaction((tx) => succeedInTransaction(tx, c, { written: 0 }, at(100 * (i + 1))));
    assert.equal(await sweepIngestJobs(product.db, at(250), 1), 1, 'one at most, the oldest');
    assert.equal(await sweepIngestJobs(product.db, at(250), 10), 1, 'the other one finished before the instant');
    const left = await s.sql<{ job_id: string; kind: string; state: string }[]>`SELECT job_id, kind, state FROM core.ingest_jobs ORDER BY job_id`;
    assert.deepEqual(left.map((r) => `${r.kind} ${r.state}`).sort(), ['page held', 'page held', 'page held', 'page held', 'stage queued', 'stage succeeded'],
        'a stage waiting, one finished since the instant, and every page held for its version\'s stages: none of them swept');
});

test('the next instant due is the earliest job queued for later or lease to end, and none when nothing is', WAITS, async () => {
    await emptyQueue();
    assert.equal(await nextIngestJobDue(product.db, at(0)), null);
    const p = await project();
    const now = job(p, 90);
    const later = job(p, 91);
    await enqueueIngestJob(product.db, now, at(0));
    assert.equal(await nextIngestJobDue(product.db, at(0)), null, 'a job available now is no instant to come');
    await enqueueIngestJob(product.db, later, at(5_000));
    assert.equal((await nextIngestJobDue(product.db, at(0)))?.getTime(), T0 + 5_000);
    const [c] = (await claimIngestJobsCounting(product.db, at(0), 1, at(3_000))).jobs;
    assert.equal(c.jobId, await stageOf(now));
    assert.equal((await nextIngestJobDue(product.db, at(0)))?.getTime(), T0 + 3_000, 'the lease ends first');
    // A lease already past its end is the recovery's, not an instant to come: a worker that read it as due would arm its
    // timer at once, again and again, while the recovery passed over a row another transaction held.
    assert.equal((await nextIngestJobDue(product.db, at(4_000)))?.getTime(), T0 + 5_000, 'the lease past its end is not due again');
});

// ------------------------------------------------------------------------------------------------- a wait, and its horizon

/** What the suite reads of a row's wait, on the server's clock and to the microsecond, and of what it holds while it waits. */
async function waitedOf(jobId: string) {
    const [row] = await s.sql<Array<{ since: string | null; type_map: unknown; sealed: unknown; tier3_ns: string | null; lease_expires_at: Date | null }>>`
        SELECT waiting_since::text AS since, type_map, sealed, tier3_ns, lease_expires_at FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return row;
}

/** The server's clock, as a statement of the suite's reads it, to the microsecond. */
async function serverNow(): Promise<string> {
    const [{ now }] = await s.sql<Array<{ now: string }>>`SELECT pg_catalog.statement_timestamp()::text AS now`;
    return now;
}

/** Whether the server holds `a` no later than `b`, both its own text of an instant. */
async function noLater(a: string, b: string): Promise<boolean> {
    const [{ holds }] = await s.sql<Array<{ holds: boolean }>>`SELECT ${a}::pg_catalog.timestamptz <= ${b}::pg_catalog.timestamptz AS holds`;
    return holds;
}

// @lesson -- red with a wait an answer says cut to a day, or a job failed past a count of its waits: a job waits as long as its answers
// say within its horizon, a time on the database's clock from its first wait, which the statement that puts it back compares.
test('a job put back to wait, a retry or a deferral, is one statement: its first wait stamped on the server\'s clock and kept by every later one, its wait whole within the horizon; past it the same statement ends the job failed, its content dropped, its counts as they were, nothing woken where nothing of its family waits', WAITS, async (t) => {
    const log = await statementLog(url());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(async () => { await logged.close(); await log.close(); });
    const ofTheQueue = () => log.statements().filter((text) => /ingest_jobs/.test(text));
    for (const [what, put, counted, memory] of [['a retry', retryIngestJob, true, 90], ['a deferral', deferIngestJob, false, 91]] as const) {
        await emptyQueue();
        const p = await project();
        const w = job(p, memory);
        await enqueueIngestJob(product.db, w, at(0));
        const j = { jobId: await stageOf(w) };
        let [claimed] = (await claimIngestJobsCounting(product.db, at(0), 10, lease(0))).jobs;
        assert.equal(claimed?.jobId, j.jobId, `${what}: the write's first stage`);
        assert.equal((await waitedOf(j.jobId)).since, null, `${what}: no wait before its first`);
        // Its first wait, two hours: whole, stamped between two readings of the server's clock, nothing notified.
        const before = await serverNow();
        log.clear();
        const first = await notified(t, () => put(logged.db, claimed, waitOf(0, 120 * MINUTE_MS)));
        const after = await serverNow();
        assert.deepEqual([first.result, first.notifications, ofTheQueue().length], ['queued', 0, 1], `${what}: queued in one statement, nothing notified`);
        let row = await rowOf(j.jobId);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime()], ['queued', counted ? 1 : 0, counted ? 0 : 1, T0 + 120 * MINUTE_MS], `${what}: the wait whole`);
        const stamped = (await waitedOf(j.jobId)).since;
        assert.ok(stamped !== null && await noLater(before, stamped) && await noLater(stamped, after), `${what}: stamped ${stamped}, between ${before} and ${after}`);
        // The suite sets that wait back on the server's clock, the horizon less an hour, so that the next two waits stay within
        // it or cross it by ten minutes, whatever the suite's own pace.
        [claimed] = (await claimIngestJobsCounting(product.db, at(120 * MINUTE_MS), 10, lease(120 * MINUTE_MS))).jobs;
        const [{ since }] = await s.sql<Array<{ since: string }>>`UPDATE core.ingest_jobs
            SET waiting_since = pg_catalog.now() - ${HORIZON_MS - 60 * MINUTE_MS}::pg_catalog.float8 * interval '1 millisecond'
            WHERE job_id = ${j.jobId} RETURNING waiting_since::text AS since`;
        log.clear();
        assert.equal(await put(logged.db, claimed, waitOf(120 * MINUTE_MS, 50 * MINUTE_MS)), 'queued', `${what}: fifty minutes, within`);
        assert.equal(ofTheQueue().length, 1);
        row = await rowOf(j.jobId);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime()], ['queued', counted ? 2 : 0, counted ? 0 : 2, T0 + 170 * MINUTE_MS], what);
        assert.equal((await waitedOf(j.jobId)).since, since, `${what}: the first wait kept, never moved by a later one`);
        // Seventy minutes would cross it: the same one statement ends the job, as a finish ends one.
        [claimed] = (await claimIngestJobsCounting(product.db, at(170 * MINUTE_MS), 10, lease(170 * MINUTE_MS))).jobs;
        const claimedRow = await rowOf(j.jobId);
        const crossing = waitOf(170 * MINUTE_MS, 70 * MINUTE_MS);
        log.clear();
        const ended = await notified(t, () => put(logged.db, claimed, crossing));
        assert.deepEqual([ended.result, ended.notifications, ofTheQueue().length], ['failed', 0, 1], `${what}: failed in one statement, nothing woken`);
        row = await rowOf(j.jobId);
        assert.deepEqual([row.state, row.attempts, row.deferrals, row.outcome, row.finished_at?.getTime(), row.available_at.getTime()],
            ['failed', claimedRow.attempts, claimedRow.deferrals, crossing.pastHorizon, T0 + 170 * MINUTE_MS, T0 + 170 * MINUTE_MS], `${what}: its counts as they were`);
        const waited = await waitedOf(j.jobId);
        assert.deepEqual([row.request, waited.type_map, waited.sealed, waited.tier3_ns, row.lease_id, waited.lease_expires_at, waited.since],
            [null, null, null, null, null, null, since], `${what}: its content dropped and its lease let go, its first wait as it was`);
        assert.deepEqual((await claimIngestJobsCounting(product.db, at(170 * MINUTE_MS), 10, lease(170 * MINUTE_MS))).jobs, [], `${what}: never claimed again`);
    }
});

// @lesson -- red with a CHECK that bounds a job's deferrals by their number: a deferral past it would be refused by the database whatever
// the horizon left.
test('a deferral is counted whatever the count before it, twelve and more: the horizon bounds a job\'s waits, not their number; a count below zero is refused by its CHECK', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    const w = job(p, 92);
    await enqueueIngestJob(product.db, w, at(0));
    const j = { jobId: await stageOf(w) };
    await s.sql`UPDATE core.ingest_jobs SET deferrals = 12 WHERE job_id = ${j.jobId}`;
    const [claimed] = (await claimIngestJobsCounting(product.db, at(0), 1, lease(0))).jobs;
    assert.equal(claimed?.jobId, j.jobId);
    assert.equal(await deferIngestJob(product.db, claimed, waitOf(0, 60 * MINUTE_MS)), 'queued');
    const row = await rowOf(j.jobId);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.available_at.getTime()], ['queued', 0, 13, T0 + 60 * MINUTE_MS]);
    await assert.rejects(s.sql`UPDATE core.ingest_jobs SET deferrals = -1 WHERE job_id = ${j.jobId}`,
        (error: { code?: string; constraint_name?: string }) => error.code === '23514' && error.constraint_name === 'ingest_jobs_deferrals_chk');
    // A busy masker's deferrals are among its deferrals, never more, nor fewer than none.
    for (const busy of [14, -1]) {
        await assert.rejects(s.sql`UPDATE core.ingest_jobs SET busy_deferrals = ${busy} WHERE job_id = ${j.jobId}`,
            (error: { code?: string; constraint_name?: string }) => error.code === '23514' && error.constraint_name === 'ingest_jobs_deferrals_chk', `${busy} busy of 13`);
    }
});

// @lesson -- red with the column left by the claim, or written by a wait that names none: a job that runs, or waits for a busy masker, says
// that its provider's quota is spent.
test('@lesson what a job waits on at the model provider is written by the wait that names it alone, and cleared by the claim, by a wait of another kind and at the horizon; another word is refused by its CHECK', WAITS, async () => {
    await emptyQueue();
    const p = await project();
    const w = job(p, 94);
    await enqueueIngestJob(product.db, w, at(0));
    const jobId = await stageOf(w);
    const waitsOn = async () => (await s.sql<Array<{ state: string; waiting_on: string | null }>>`SELECT state, waiting_on FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]!;
    let minute = 0;
    const claimed = async () => {
        const [taken] = (await claimIngestJobsCounting(product.db, at(minute * MINUTE_MS), 1, lease(minute * MINUTE_MS))).jobs;
        assert.equal(taken?.jobId, jobId);
        assert.deepEqual({ ...(await waitsOn()) }, { state: 'running', waiting_on: null }, `minute ${minute}: taken, it waits on nothing`);
        minute += 1;
        return taken!;
    };
    const wait = () => waitOf((minute - 1) * MINUTE_MS, MINUTE_MS);
    for (const waitingOn of INGEST_JOB_WAITS) {
        assert.equal(await deferIngestJob(product.db, await claimed(), { ...wait(), waitingOn }), 'queued');
        assert.deepEqual({ ...(await waitsOn()) }, { state: 'queued', waiting_on: waitingOn });
    }
    for (const put of [retryIngestJob, deferBusyIngestJob]) {
        assert.equal(await put(product.db, await claimed(), wait()), 'queued');
        assert.deepEqual({ ...(await waitsOn()) }, { state: 'queued', waiting_on: null }, `${put.name}: no word of the provider`);
    }
    await assert.rejects(s.sql`UPDATE core.ingest_jobs SET waiting_on = 'masker' WHERE job_id = ${jobId}`,
        (error: { code?: string; constraint_name?: string }) => error.code === '23514' && error.constraint_name === 'ingest_jobs_waiting_on_chk');
    const last = await claimed();
    assert.equal(await deferIngestJob(product.db, last, { ...waitOf((minute - 1) * MINUTE_MS, HORIZON_MS + MINUTE_MS), waitingOn: 'provider_quota' }), 'failed');
    assert.deepEqual({ ...(await waitsOn()) }, { state: 'failed', waiting_on: null }, 'past its horizon it waits no more');
});

test('a wait whose end past the horizon its schema refuses is never sent: UndeclaredJobOutcome, before any statement, the job still held by its lease', WAITS, async (t) => {
    await emptyQueue();
    const p = await project();
    const w = job(p, 93);
    await enqueueIngestJob(product.db, w, at(0));
    const j = { jobId: await stageOf(w) };
    const [claimed] = (await claimIngestJobsCounting(product.db, at(0), 1, lease(0))).jobs;
    assert.equal(claimed?.jobId, j.jobId);
    const log = await statementLog(url());
    const logged = connectDatabase(log.url, { max: 1 });
    t.after(async () => { await logged.close(); await log.close(); });
    const undeclared: ReadonlyArray<readonly [string, unknown]> = [
        ['a date past the year 9999, which no date-time of four digits writes', { failure: 'wait_past_horizon', until: '+010000-01-01T00:00:00.000Z' }],
        ['a date that is no date-time', { failure: 'wait_past_horizon', until: 'in two days' }],
        ['a message beside the failure', { failure: 'wait_past_horizon', message: 'the provider said 1e13 seconds' }],
    ];
    for (const [what, pastHorizon] of undeclared) {
        for (const put of [retryIngestJob, deferIngestJob]) {
            log.clear();
            await assert.rejects(put(logged.db, claimed, { ...waitOf(0, 1_000), pastHorizon } as never), UndeclaredJobOutcome, `${put.name}, ${what}`);
            assert.deepEqual(log.statements().filter((text) => /ingest_jobs/.test(text)), [], `${put.name}, ${what}: no statement`);
        }
    }
    const row = await rowOf(j.jobId);
    assert.deepEqual([row.state, row.attempts, row.deferrals, row.lease_id], ['running', 1, 0, claimed.leaseId], 'nothing written: the job still held');
    // The control: a declared one is sent, and the job waits.
    assert.equal(await retryIngestJob(product.db, claimed, waitOf(0, 1_000)), 'queued');
});
