// The stages' protocol of the ingest by document (documentStages.ts), held by eight cases, each lesson named by its case's number, on a
// database made from the delivered DDL. A document is received through the route's own
// statement (maskedIngest.ts), each stage claimed by the queue's claim and run by its runner, its ports doubles (testing/stageWorld.ts),
// and read through the stores' reads under the read rule (storeReads.ts). Each lesson names the altered
// forms that turn it red, applied by hand and never committed: (a) the guard's conditions taken out of the transitions; (b) the version
// keys dropped -- passages_version_fk, written_as_one_version_fk, memories_source_fk --, red in none: the guard lets no row of another
// version reach a commit here, the keys a net behind it; (c) both; (d) the fence's lease condition taken out of succeedInTransaction.
// Waits are provoked -- a COMMIT held at a relay, a model's call held on a promise -- and read where the server says them, never slept
// on, each bounded by its lesson. Every value is invented. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Database } from '../../../../packages/db/src/index.ts';
import { inClientForm } from '../../../../packages/client/src/index.ts';
import { stageJobOf } from '../ingest/contract.ts';
import { BRIEF_CALLER } from '../ingest/document/brief.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { runStageTwo } from '../ingest/document/stageTwo.ts';
import { outcomeOf, stagedJob, type StageJob } from './documentStages.ts';
import { IngestJobFenced, type ClaimedStageJob } from './ingestJobs.ts';
import { readCountedRecords, readDocuments, readPassages, readTableLines, readTraversal, readWrittenAsOne, type Page, type StoreRead } from './storeReads.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { renderRecords } from '../../../../packages/masker-wire/src/index.ts';
import { recordTypes } from '../schema/index.ts';
import { readStageLaterSource } from './documentStages.ts';
import {
    AT, LATER, LEASE, WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, lockWaits, reachedBy, receive, relayed, stageJob,
    stageWorld, takenBack, throughStages, watched, type Received, type StageWorld,
} from './testing/stageWorld.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** The persons and the firm the documents name, by their tags: the model double names the persons a call's prompt shows. */
const HER = `[PERSON_${'a1'.repeat(8)}]`;
const BO = `[PERSON_${'b2'.repeat(8)}]`;
const FIRM = `[ORGANIZATION_${'c3'.repeat(8)}]`;
const PERSONS = [HER, BO];

/** A document of one page, masked: its passages, a table of two lines and a form written as one. */
const MINUTES = `TEST Minutes of the meeting of ${FIRM} (QW), which ${HER} chaired.\n\nTEST ${BO} kept the record.\n\nItem | Amount\nRent | 1200`;
const MINUTES_PASSAGES = [`TEST Minutes of the meeting of ${FIRM} (QW), which ${HER} chaired.`, `TEST ${BO} kept the record.`, 'Item | Amount\nRent | 1200'];
/** Its next version: one passage. */
const AMENDED = `TEST The amended minutes, which ${BO} chaired.`;

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

// The newest of pages sent alone, each a version of its own: before each of its transitions an older version's first stage commits, so
// that each finds the row moved from the one it read -- four moves in one attempt, past the restarts' bound. Each move is an older
// version's commit, at most three of each version before it, read again outside that bound (stageOne.ts), so the stage commits its six
// pages in that attempt. @lesson -- a move under the read counts no restart, so the newest version is not put back for later
// (tools/sealed/documents.test.ts, ten pages sent alone).
test('4. the newest of pages sent alone, the row moved four times under its read by older versions\' first stages, commits in its one attempt: each move an older version\'s commit, read again outside the restarts\' bound', WAITS, async () => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const texts = [1, 2, 3, 4, 5, 6].map((n) => `TEST ${HER} signed page ${n} of the lease.`);
    const one = await receive(s, w, { content: texts[0]!, page: { sourceDoc, number: 1 } });
    const [first] = await claimed(s, [stageJob(one, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), first!), { kind: 'committed', written: 1 });
    // The first version's brief, claimed and left: no stage of it runs here.
    await claimed(s, [stageJob(one, 2)]);
    const later: Received[] = [];
    for (let n = 2; n <= 6; n++) later.push(await receive(s, w, { content: texts[n - 1]!, page: { sourceDoc, number: n } }));
    assert.deepEqual(later.map((r) => r.version), [2, 3, 4, 5, 6], 'each page sent alone a version of its own');
    const jobs = await claimed(s, later.map((r) => stageJob(r, 1)));
    const olders = jobs.slice(0, 4);
    const olderEnds: unknown[] = [];
    const client = watched(steppedBefore(s.db, olders.map((job) => async () => { olderEnds.push(await runStageOne(firstPorts(w, s.db, embedder()), job)); })));
    assert.deepEqual(await runStageOne(firstPorts(w, client.db, embedder()), jobs[4]!), { kind: 'committed', written: 6 }, 'version 6 committed, its six pages');
    assert.deepEqual(olderEnds, [2, 3, 4, 5].map((written) => ({ kind: 'committed', written })), 'versions 2 to 5 committed, one before each of its transitions');
    assert.deepEqual(client.ended, ['rolled back', 'rolled back', 'rolled back', 'rolled back', 'committed'], 'four moves, then its commit, in one attempt');
    assert.deepEqual(await passagesOf(one.documentId), texts.map((text) => [6, text]));
    assert.deepEqual(await rowOf(one.documentId), { version: 6, stage: 1, mark: [6, 1, 0], recordsMark: null, title: null });
});

/** `db` whose transactions each run the next of `stages` first -- another stage committed on its own connection --, then their own. */
function steppedBefore(db: Database, stages: ReadonlyArray<() => Promise<unknown>>): Database {
    const queue = [...stages];
    return new Proxy(db, {
        get(target, property) {
            if (property === 'transaction') {
                return async (...args: Parameters<Database['transaction']>) => {
                    const next = queue.shift();
                    if (next !== undefined) await next();
                    return target.transaction(...args);
                };
            }
            const value = Reflect.get(target, property, target) as unknown;
            return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
        },
    });
}

// -------------------------------------------------------------------------------------------- what the stores hold, and what a reader sees

/** The document's row: the version a reader sees, its stage, the mark its last transition named, the records' mark, its brief's title. */
async function rowOf(documentId: string) {
    const [row] = await s.sql<Array<{ version: number; stage: number; erasure_mark: string[] | null; records_mark: string | null; title: string | null }>>`
        SELECT version, stage, erasure_mark, records_mark, brief ->> 'title' AS title FROM core.documents WHERE document_id = ${documentId}`;
    return { version: row!.version, stage: row!.stage, mark: row!.erasure_mark?.map(Number) ?? null, recordsMark: row!.records_mark === null ? null : Number(row!.records_mark), title: row!.title };
}

/** The texts of the document's passages, in their order, and the version each is of. */
async function passagesOf(documentId: string) {
    return (await s.sql<Array<{ version: number; text: string }>>`SELECT version, text FROM core.passages WHERE document_id = ${documentId} ORDER BY ordinal`)
        .map((p) => [p.version, p.text]);
}

/** The document's records: their version and their statement. */
async function recordsOf(documentId: string) {
    return (await s.sql<Array<{ document_version: number; content: string }>>`SELECT document_version, content FROM core.memories WHERE document_id = ${documentId}
        ORDER BY memory_id`).map((r) => [r.document_version, r.content]);
}

/** A job's state and outcome. */
async function jobOf(jobId: string) {
    const [row] = await s.sql<Array<{ state: string; attempts: number; outcome: unknown }>>`SELECT state, attempts, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return row === undefined ? null : { state: row.state, attempts: row.attempts, outcome: row.outcome };
}

/** The document's stage jobs, by stage: their state and outcome, a stage tried out of its turn beside its own. */
async function stageJobsOf(documentId: string, version: number) {
    return (await s.sql<Array<{ stage: number; state: string; outcome: unknown }>>`SELECT stage, state, outcome FROM core.ingest_jobs
        WHERE document_id = ${documentId} AND document_version = ${version} AND kind = 'stage' ORDER BY stage, finished_at NULLS LAST, job_id`)
        .map((j) => [j.stage, j.state, j.outcome]);
}

/** The derived writes saved for the document's version (core.tier3_namespaces): the namespaces of its brief's and its records'. */
async function derivedWritesOf(written: Received) {
    return (await s.sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE project_id = (SELECT project_id FROM core.ingest_jobs WHERE job_id = ${written.jobId})
        AND generating_call IS NOT NULL ORDER BY ns`).map((r) => r.ns);
}

/** A backend's state as the server says it: 'gone' once it has left pg_stat_activity. */
async function stateOf(pid: number): Promise<string> {
    const [row] = await s.sql<{ state: string | null }[]>`SELECT state FROM pg_catalog.pg_stat_activity WHERE pid = ${pid}`;
    return row === undefined ? 'gone' : String(row.state);
}

/** A read's rows, which one page holds whole. */
const whole = <T>(page: Page<T, unknown>): T[] => {
    assert.equal(page.next, null, 'one page holds the rows');
    return page.rows;
};

/** A subject's read of the world's Space: the writer's own rows, and, published to the Space, a member's. */
const readBy = (w: StageWorld, subject: string): StoreRead => ({ reader: { kind: 'subject', subject }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] } });

/** What a reader reads of a document through the stores' reads: its row, its passages, its tables' lines, the forms it writes as one. */
async function seen(read: StoreRead, documentId: string) {
    const [row] = whole(await readDocuments(s.db, { ...read, documentIds: [documentId] }));
    const passages = whole(await readPassages(s.db, { ...read, documentIds: [documentId] }));
    const lines = whole(await readTableLines(s.db, { ...read, documentIds: [documentId] }));
    const forms = whole(await readWrittenAsOne(s.db, { ...read, forms: [FIRM] })).filter((f) => f.documentId === documentId);
    return {
        row: row === undefined ? null : { version: row.version, stage: row.stage, title: (row.brief as { title?: string } | null)?.title ?? null },
        passages: passages.map((p) => p.text), lines: lines.map((l) => l.cells), forms: forms.map((f) => [f.longForm, f.shortForm]),
    };
}

const NOTHING_READ = { passages: [], lines: [], forms: [] };
const MINUTES_READ = { passages: MINUTES_PASSAGES, lines: [['Item', 'Amount'], ['Rent', '1200']], forms: [[FIRM, 'QW']] };

/** A job of a version's stage written as a claim leaves one -- running, under a lease -- though the stage before it has not committed. */
async function outOfTurn(w: StageWorld, written: Received, stage: 2 | 3): Promise<StageJob> {
    const { memoryId } = stageJobOf(written.documentId, written.version, stage);
    const jobId = `job_${hex(16)}`;
    const [row] = await s.sql<Array<{ lease_id: string; enqueued_at: Date }>>`INSERT INTO core.ingest_jobs (job_id, project_id, cluster_id, memory_id, actor_kind,
            actor_id, owner_kind, owner_id, idempotency_key_digest, request_fingerprint, project_incarnation_id, state, attempts, available_at, kind, document_id,
            document_version, stage, lease_id, lease_expires_at)
        VALUES (${jobId}, ${w.projectId}, ${w.clusterId}, ${memoryId}, 'subject', ${w.writer}, 'subject', ${w.writer}, ${hex(32)}, ${hex(32)}, ${w.incarnation},
            'running', 1, ${AT}, 'stage', ${written.documentId}, ${written.version}, ${stage}, pg_catalog.gen_random_uuid(), ${LEASE})
        RETURNING lease_id, enqueued_at`;
    return stagedJob({
        jobId, leaseId: row!.lease_id, kind: 'stage', projectId: w.projectId, clusterId: w.clusterId, memoryId, actorKind: 'subject', actorId: w.writer, keyId: null,
        owner: { kind: 'subject' as const, id: w.writer }, projectIncarnationId: w.incarnation, documentId: written.documentId, version: written.version, stage,
        attempt: 1, deferrals: 0, busyDeferrals: 0, leaseExpiresAt: LEASE, enqueuedAt: row!.enqueued_at, receiptTicket: null, project: { incarnationId: w.incarnation }, spaceLive: true,
    }, TEST_CHANGE_OWNERS);
}

const LEFT = { written: 0, unchanged: 'older_version' };

// ------------------------------------------------------------------------------------------------ 1. the stage atomic

// The first case: with its rows written and not yet confirmed, a reader reads none of them; after, the version's passages and no
// brief. The first stage runs through a relay that holds its COMMIT, every statement before it answered; the reader reads on another
// connection, through the stores' reads, as the writer. No altered form turns it red, what it holds being the transaction's own; with the
// stage's transaction taken out, the transition, committed alone, is refused at its commit by the fingerprint's check (GB011).
test('1. a stage is seen whole or not at all: its rows written and its COMMIT held, another connection reads the row as before and none of its passages, lines and forms; let through, all of them, and no brief', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    const { relay, db, pid } = await relayed(t, s, { holdingText: 'commit\0' });
    const backend = await pid();
    relay.hold(true);
    const held = relay.nextHeld();
    const stage = runStageOne(firstPorts(w, db, embedder()), job!);
    await reachedBy(held, stage, 'its COMMIT, held at the relay');
    assert.equal(await stateOf(backend), 'idle in transaction', 'every statement of the stage answered, its COMMIT not arrived');
    assert.deepEqual(await seen(readBy(w, w.writer), written.documentId), { row: { version: 0, stage: 0, title: null }, ...NOTHING_READ },
        'the row as its receipt left it, no version a reader sees, and none of the stage\'s rows');
    relay.hold(false);
    relay.release();
    assert.deepEqual(await stage, { kind: 'committed', written: 3 });
    assert.deepEqual(await seen(readBy(w, w.writer), written.documentId), { row: { version: 1, stage: 1, title: null }, ...MINUTES_READ });
});

// ------------------------------------------------------------------------------------------------ 2. the stages in order

// The second case. A version's next stage is enqueued by the commit of the one before, and the queue runs one job of a
// version's stages at a time (ingestJobs.ts), so the lesson writes the out-of-turn jobs as a claim would hand them, and the stage itself
// refuses: its read finds the row not where its stage starts and ends its job left (endStageUnwritten), before any model's call. No
// altered form turns it red, the read's check standing in each; with the read's check and the guard taken out, the transition is refused
// at the statement, documents_fingerprint_chk (23514).
test('2. the stages in order: a stage 2 or 3 run before the stage before it committed moves nothing and writes nothing, its job ended left; in order, 1, 2 and 3 each commit once, the row moved to stage 1, 2 and 3 with the mark each named', WAITS, async () => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS);
    const early = [await outOfTurn(w, written, 2)];
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), early[0]!), { kind: 'left' }, 'a stage 2 before any stage 1');
    early.push(await outOfTurn(w, written, 3));
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), early[1]!), { kind: 'left' }, 'a stage 3 before any stage 1');
    assert.deepEqual(await rowOf(written.documentId), { version: 0, stage: 0, mark: null, recordsMark: null, title: null });
    assert.equal(doubles.model.calls.length, 0, 'neither asked the model');

    const [one] = await claimed(s, [stageJob(written, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, doubles.embed), one!), { kind: 'committed', written: 3 });
    assert.deepEqual(await rowOf(written.documentId), { version: 1, stage: 1, mark: [1, 1, 0], recordsMark: null, title: null });
    early.push(await outOfTurn(w, written, 3));
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), early[2]!), { kind: 'left' }, 'a stage 3 before stage 2');
    assert.deepEqual(await rowOf(written.documentId), { version: 1, stage: 1, mark: [1, 1, 0], recordsMark: null, title: null });

    const [two] = await claimed(s, [stageJob(written, 2)]);
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), two!), { kind: 'committed', written: 1 });
    assert.deepEqual(await rowOf(written.documentId), { version: 1, stage: 2, mark: [1, 2, 0], recordsMark: null, title: 'TEST brief 1' });
    const [three] = await claimed(s, [stageJob(written, 3)]);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three!), { kind: 'committed', written: 1 });
    assert.deepEqual(await rowOf(written.documentId), { version: 1, stage: 3, mark: [1, 3, 0], recordsMark: 0, title: 'TEST brief 1' });

    const ends = (await stageJobsOf(written.documentId, 1)).map(([stage, state, outcome]) => `${stage} ${state} ${JSON.stringify(outcome)}`).sort();
    assert.deepEqual(ends, [
        `1 succeeded ${JSON.stringify({ written: 3 })}`, `2 succeeded ${JSON.stringify(LEFT)}`, `2 succeeded ${JSON.stringify({ written: 1 })}`,
        `3 succeeded ${JSON.stringify(LEFT)}`, `3 succeeded ${JSON.stringify(LEFT)}`, `3 succeeded ${JSON.stringify({ written: 1 })}`,
    ].sort(), 'each stage committed once, each out-of-turn job ended left');
    assert.deepEqual([doubles.model.callsOf(BRIEF_CALLER), doubles.model.callsOf(SCHEMA_CALLER)], [1, 1], 'one brief and one schema step generated');
    assert.equal((await recordsOf(written.documentId)).length, 1);
});

// @lesson -- red with a version that asks no brief put off as one that does (stageTwo.ts, said): the second stage of a memory said waited for a newer version of it, and with it
// its records.
test('@lesson a memory said, which asks no brief, waits for no newer version of it; a memory written as a document waits while the newer one\'s first stage is still to run', WAITS, async () => {
    const doubles = laterDoubles(PERSONS);
    const briefWait = { quietMs: 10_000, longestMs: 300_000 };
    for (const [source, outcome] of [['said', { kind: 'committed', written: 0 }], ['document', { kind: 'waits' }]] as const) {
        const w = await stageWorld(s);
        const memoryId = inClientForm(hex(16));
        const two = await throughStages(s, w, await receive(s, w, { content: MINUTES, memoryId, source }), 2, doubles);
        assert.equal((await receive(s, w, { content: AMENDED, memoryId, source })).version, 2, 'received, its first stage queued');
        assert.deepEqual(await runStageTwo({ ...laterPorts(w, s.db, doubles), briefWait }, two), outcome, source);
    }
    assert.equal(doubles.model.callsOf(BRIEF_CALLER), 0);
});

// ------------------------------------------------------------------------------------------------ 3. two versions in a race

// The third case: the second version commits its passages and its brief while the first extracts, and the first's late commit
// of its records writes nothing. Version 1's stage 3 is held at its model's first call, after its read, while version 2 commits its
// stages 1 and 2; let go, its transition finds the row at version 2, the mark unmoved, and its job ends left. Red under (a) and (c): the
// transition is refused at the statement by documents_marks_chk, its triple naming version 1, and the attempt fails instead.
test('3. two versions in a race: version 2, received while version 1\'s stage 3 generates, commits its stages 1 and 2; version 1\'s stage 3, let go, moves nothing and writes no record, its job ended older_version', WAITS, async (t) => {
    const w = await stageWorld(s);
    const v1 = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS, t);
    const three = await throughStages(s, w, v1, 3, doubles);
    const generating = doubles.model.hold(SCHEMA_CALLER);
    const late = runStageThree(laterPorts(w, s.db, doubles), three);
    await reachedBy(generating.reached, late, 'its model\'s first call');
    const v2 = await receive(s, w, { content: AMENDED, memoryId: v1.memoryId });
    assert.deepEqual([v2.documentId, v2.version], [v1.documentId, 2], 'the memory written again: its document\'s version 2');
    const [one] = await claimed(s, [stageJob(v2, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, doubles.embed), one!), { kind: 'committed', written: 1 });
    const [two] = await claimed(s, [stageJob(v2, 2)]);
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), two!), { kind: 'committed', written: 1 });
    generating.release();
    assert.deepEqual(await late, { kind: 'left' });
    assert.equal(doubles.model.callsOf(SCHEMA_CALLER), 1, 'version 1\'s stage 3 generated, and wrote nothing of it');
    assert.deepEqual(await rowOf(v1.documentId), { version: 2, stage: 2, mark: [2, 2, 0], recordsMark: null, title: 'TEST brief 2' });
    assert.deepEqual(await passagesOf(v1.documentId), [[2, AMENDED]]);
    assert.deepEqual(await recordsOf(v1.documentId), [], 'no record of version 1');
    assert.deepEqual(await jobOf(three.jobId), { state: 'succeeded', attempts: 1, outcome: LEFT });
    assert.deepEqual(await stageJobsOf(v1.documentId, 1), [[1, 'succeeded', { written: 3 }], [2, 'succeeded', { written: 1 }], [3, 'succeeded', LEFT]],
        'version 1 enqueued no stage after its stage 3');
    // Version 2's own stage 3 writes its records, of version 2 alone.
    const [three2] = await claimed(s, [stageJob(v2, 3)]);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three2!), { kind: 'committed', written: 1 });
    assert.deepEqual(await recordsOf(v1.documentId), [[2, `TEST The meeting ${BO} attended, by the call 2.`]]);
});

// ------------------------------------------------------------------------------------------------ 4. two commits in flight together

// The fourth case: two transactions of one document's stages at once. The first holds the document's row through a relay that
// holds its COMMIT; the second, read before that commit, waits at its transition on the row's lock, which the server shows, and READ
// COMMITTED evaluates its WHERE again on the row as the first left it: an older version's first stage finds a newer version, moves no
// row and ends older_version. Red under (a) and (c): it moves the row back to version 1, deletes version 2's passages and commits.
test('4. two first stages of one document in flight: the older version\'s waits on the row\'s lock while the newer\'s COMMIT is held, then finds the newer version there and moves nothing (left), its page ended by the newer stage', WAITS, async (t) => {
    const w = await stageWorld(s);
    const v1 = await receive(s, w, { content: MINUTES });
    const v2 = await receive(s, w, { content: AMENDED, memoryId: v1.memoryId });
    const [older, newer] = await claimed(s, [stageJob(v1, 1), stageJob(v2, 1)]);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const first = runStageOne(firstPorts(w, db, embedder()), newer!);
    await reachedBy(held, first, 'its COMMIT, held at the relay');
    const second = runStageOne(firstPorts(w, s.db, embedder()), older!);
    await lockWaits(t, s, 1, 'version 1\'s transition waiting on the document\'s row', second);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await first, { kind: 'committed', written: 1 });
    assert.deepEqual(await second, { kind: 'left' });
    assert.deepEqual(await rowOf(v1.documentId), { version: 2, stage: 1, mark: [2, 1, 0], recordsMark: null, title: null });
    assert.deepEqual(await passagesOf(v1.documentId), [[2, AMENDED]]);
    assert.deepEqual([await jobOf(v1.jobId), await jobOf(v2.jobId)], [
        { state: 'succeeded', attempts: 0, outcome: LEFT }, { state: 'succeeded', attempts: 0, outcome: { written: 1 } },
    ], 'version 1\'s page superseded by version 2\'s stage, version 2\'s taken');
    assert.deepEqual(await jobOf(older!.jobId), { state: 'succeeded', attempts: 1, outcome: LEFT });
    assert.deepEqual(await stageJobsOf(v1.documentId, 1), [[1, 'succeeded', LEFT]], 'no stage 2 of version 1');
});

// The other order, the older version's commit first, on pages sent alone, their first stages claimed at once as a worker of more than
// one place claims them (tools/clients/documents.test.ts). Version 2's stage reads page 1 held, as version 1's does; it waits on the
// row's lock behind version 1's held COMMIT, then finds the row moved from the version it read and reads again: page 1 carried as
// version 1 committed it, its write saved once, by the stage that ended its job. @lesson -- the first stage's transition holds the row
// as its stage read it (documentStages.ts, transitionToFirst): no page's dictionary is saved twice, and no version is left behind.
test('4. two first stages of one document in flight, the older first: version 2\'s, which read page 1 held, waits on the row\'s lock while version 1\'s COMMIT is held, then finds the row moved, reads again and commits whole, page 1\'s write saved once, by the stage that ended its job', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const p1 = await receive(s, w, { content: MINUTES, page: { sourceDoc, number: 1 } });
    const p2 = await receive(s, w, { content: AMENDED, page: { sourceDoc, number: 2 } });
    assert.deepEqual([p1.version, p2.version], [1, 2], 'each page sent alone a version of its own');
    const [older, newer] = await claimed(s, [stageJob(p1, 1), stageJob(p2, 1)]);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const first = runStageOne(firstPorts(w, db, embedder()), older!);
    await reachedBy(held, first, 'its COMMIT, held at the relay');
    const second = runStageOne(firstPorts(w, s.db, embedder()), newer!);
    await lockWaits(t, s, 1, 'version 2\'s transition waiting on the document\'s row', second);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await first, { kind: 'committed', written: 3 });
    assert.deepEqual(await second, { kind: 'committed', written: 4 });
    assert.deepEqual(await rowOf(p1.documentId), { version: 2, stage: 1, mark: [2, 1, 0], recordsMark: null, title: null });
    assert.deepEqual(await passagesOf(p1.documentId), [...MINUTES_PASSAGES.map((text) => [2, text]), [2, AMENDED]]);
    assert.deepEqual([await jobOf(p1.jobId), await jobOf(p2.jobId)], [
        { state: 'succeeded', attempts: 0, outcome: { written: 3 } }, { state: 'succeeded', attempts: 0, outcome: { written: 1 } },
    ], 'page 1 ended by version 1\'s stage, page 2 by version 2\'s');
    const pieces = await s.sql<Array<{ job_id: string; n: number }>>`SELECT n.job_id, count(*)::int AS n FROM core.family_tier3_dictionaries d
        JOIN core.tier3_namespaces n ON n.project_id = d.project_id AND n.ns = d.ns WHERE n.job_id IN (${p1.jobId}, ${p2.jobId}) GROUP BY 1 ORDER BY 1`;
    assert.deepEqual(pieces.map((r) => [r.job_id, r.n]), [[p1.jobId, 1], [p2.jobId, 1]].sort(), 'each page\'s dictionary once, its one piece');
    assert.deepEqual(await stageJobsOf(p1.documentId, 2), [[1, 'succeeded', { written: 4 }], [2, 'queued', null]], 'version 2\'s next stage enqueued');
});

// The older version a stage further: version 1's second stage writes its brief, its COMMIT held, while version 2's first stage, which
// read the row at stage 1, waits on the row's lock; let go, version 2's transition finds the row at the stage after the one it read and
// reads again, then replaces the version whole, the brief committed meanwhile retired with it. @lesson -- the transition reads the
// brief's namespace on the row as it stands after its wait, never from before it: no derived write is left that no row names.
test('4. a first stage in flight behind the older version\'s second: version 2\'s transition waits on the row\'s lock while version 1\'s brief\'s COMMIT is held, then finds the row moved, reads again and moves it; the brief it clears, committed while it waited, retired with the version it replaces', WAITS, async (t) => {
    const w = await stageWorld(s);
    const v1 = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS, t);
    const atTwo = await throughStages(s, w, v1, 2, doubles);
    const v2 = await receive(s, w, { content: AMENDED, memoryId: v1.memoryId });
    const [newer] = await claimed(s, [stageJob(v2, 1)]);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const first = runStageTwo(laterPorts(w, db, doubles), atTwo);
    await reachedBy(held, first, 'its COMMIT, held at the relay');
    // The brief's derived write, as the masker's double minted its namespace: its row not yet committed.
    const [briefNs] = doubles.masker.namespaces;
    const client = watched(s.db);
    const second = runStageOne(firstPorts(w, client.db, embedder()), newer!);
    await lockWaits(t, s, 1, 'version 2\'s transition waiting on the document\'s row', second);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await first, { kind: 'committed', written: 1 });
    assert.deepEqual(await second, { kind: 'committed', written: 1 });
    assert.deepEqual(client.ended, ['rolled back', 'committed'], 'its first transition found the row at the stage after the one it read, and it read again');
    assert.deepEqual(await rowOf(v1.documentId), { version: 2, stage: 1, mark: [2, 1, 0], recordsMark: null, title: null });
    assert.deepEqual(await derivedWritesOf(v1), [], `version 1's brief, ${briefNs}, retired with its version`);
    assert.equal((await s.sql`SELECT 1 FROM core.family_tier3_dictionaries WHERE ns = ${briefNs}`).length, 0, 'and its dictionary');
});

// The newer version's read before the older's commit, and its transition after it: version 3's first stage, pages sent alone, reads
// pages 2 and 3 held and page 1 carried, held at its vectors' call while version 2's first stage commits, taking page 2. Let go, version
// 3's transition finds the row at a version it did not read and reads again: page 2 carried, page 3 taken, its vectors asked for none its
// first try had. @lesson -- a first stage's transition holds the row as its stage read it: no page taken twice, no dictionary saved twice.
test('4. two first stages of one document, the newer read before the older\'s commit and its transition after it: the newer finds the row moved, reads again, carries the page the older took and commits its own, its vectors asked once', WAITS, async (t) => {
    const w = await stageWorld(s);
    const sourceDoc = `pdf_${hex(8)}`;
    const pages = [`TEST ${HER} let the depot from the first of March.`, `TEST ${BO} pays the rent on the first of each month.`, `TEST ${FIRM} keeps the yard swept.`];
    const one = await receive(s, w, { content: pages[0]!, page: { sourceDoc, number: 1 } });
    const [first] = await claimed(s, [stageJob(one, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), first!), { kind: 'committed', written: 1 });
    // The first version's brief, claimed and left: no stage of it runs here.
    await claimed(s, [stageJob(one, 2)]);
    const two = await receive(s, w, { content: pages[1]!, page: { sourceDoc, number: 2 } });
    const three = await receive(s, w, { content: pages[2]!, page: { sourceDoc, number: 3 } });
    assert.deepEqual([one.version, two.version, three.version], [1, 2, 3], 'each page sent alone a version of its own');
    const [older, newer] = await claimed(s, [stageJob(two, 1), stageJob(three, 1)]);
    const vectors = embedder(t);
    const embedding = vectors.hold();
    const client = watched(s.db);
    const attempt = runStageOne(firstPorts(w, client.db, vectors), newer!);
    await reachedBy(embedding.reached, attempt, 'its vectors\' call, after its read');
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), older!), { kind: 'committed', written: 2 }, 'version 2 committed meanwhile, taking page 2');
    embedding.release();
    assert.deepEqual(await attempt, { kind: 'committed', written: 3 }, 'version 3 committed, its three pages');
    assert.deepEqual(client.ended, ['rolled back', 'committed'], 'its first transition found the row moved under it, and it read again');
    assert.deepEqual(await passagesOf(one.documentId), pages.map((text) => [3, text]), 'the three pages, the second as version 2 committed it');
    assert.deepEqual([await jobOf(two.jobId), await jobOf(three.jobId)], [
        { state: 'succeeded', attempts: 0, outcome: { written: 1 } }, { state: 'succeeded', attempts: 0, outcome: { written: 1 } },
    ], 'each page job ended once, by the stage that took it');
    assert.deepEqual(vectors.asked, [[pages[1], pages[2]]], 'its read again asked for no vector its first try had');
    assert.deepEqual(await rowOf(one.documentId), { version: 3, stage: 1, mark: [3, 1, 0], recordsMark: null, title: null });
});

// The same stage tried twice, which the fourth case writes once: a second attempt of one job, the first's lease taken back while it
// stalled at its model's call. The second attempt's transition holds the row, its COMMIT held; the stalled one waits on the row's lock,
// then finds its stage done, and its end is the fence's, which its lease no longer holds -- IngestJobFenced, nothing of it written. Not
// red under (a): the stalled transition moves the row again and the fence rolls it all back. Red under (d): the stalled attempt resolves
// `done`, its success written over the job's.
test('4. the same stage tried twice writes once: a stalled attempt, its lease taken back, waits on the row\'s lock behind the second attempt\'s transition, then finds the stage done and writes nothing, its end refused by the fence', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS, t);
    const firstTry = await throughStages(s, w, written, 2, doubles);
    const generating = doubles.model.hold(BRIEF_CALLER);
    const stalled = runStageTwo(laterPorts(w, s.db, doubles), firstTry);
    await reachedBy(generating.reached, stalled, 'its model\'s call');
    await takenBack(s, 1);
    const [again] = await claimed(s, [stageJob(written, 2)], LATER);
    const { relay, db } = await relayed(t, s, { holdingText: 'commit\0' });
    relay.hold(true);
    const held = relay.nextHeld();
    const secondTry = runStageTwo(laterPorts(w, db, doubles), again!);
    await reachedBy(held, secondTry, 'its COMMIT, held at the relay');
    generating.release();
    await lockWaits(t, s, 1, 'the stalled attempt\'s transition waiting on the document\'s row', stalled);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await secondTry, { kind: 'committed', written: 1 });
    await assert.rejects(stalled, IngestJobFenced);
    assert.deepEqual(await outcomeOf(s.db, firstTry, 0), { outcome: 'done' }, 'the row as the stalled attempt\'s guard read it, no row moved: its stage done');
    assert.equal(doubles.model.callsOf(BRIEF_CALLER), 2, 'each attempt generated its brief');
    assert.deepEqual(await rowOf(written.documentId), { version: 1, stage: 2, mark: [1, 2, 0], recordsMark: null, title: 'TEST brief 2' },
        'the brief of the attempt that committed');
    assert.deepEqual(await jobOf(firstTry.jobId), { state: 'succeeded', attempts: 2, outcome: { written: 1 } });
    assert.equal(doubles.masker.namespaces.length, 2, 'each attempt masked its brief');
    const [brief] = await s.sql<{ brief_ns: string }[]>`SELECT brief_ns FROM core.documents WHERE document_id = ${written.documentId}`;
    assert.deepEqual(await derivedWritesOf(written), [brief!.brief_ns], 'one derived write saved: the committed attempt\'s');
    assert.deepEqual(await stageJobsOf(written.documentId, 1), [[1, 'succeeded', { written: 3 }], [2, 'succeeded', { written: 1 }], [3, 'queued', null]],
        'the next stage enqueued once');
});

// ---------------------------------------------------------------------------------------------- 5. the old version late at its first stage

// The fifth case: the old version late at its first stage, version 2's having committed, moves nothing, writes nothing, and
// leaves no page of version 1 held, version 2's stage having taken the newest write of each page and superseded the older. Two orders:
// version 1's stage reads the row after that commit and its read ends it, left (endStageUnwritten), red under no altered form; or it
// read before, held at its vectors' call, and its transition finds version 2 there, red under (a) and (c), where the transition moves
// the row back to version 1 and commits its passages over version 2's.
test('5. the old version late at its first stage: once version 2\'s first stage committed, version 1\'s moves nothing, writes nothing and leaves no page of version 1 held, whether it read the row after that commit or before it', WAITS, async (t) => {
    for (const order of ['read after', 'read before'] as const) {
        const w = await stageWorld(s);
        const v1 = await receive(s, w, { content: MINUTES });
        const v2 = await receive(s, w, { content: AMENDED, memoryId: v1.memoryId });
        const [older, newer] = await claimed(s, [stageJob(v1, 1), stageJob(v2, 1)]);
        const vectors = embedder(t);
        let late: Promise<unknown> | null = null;
        if (order === 'read before') {
            const embedding = vectors.hold();
            late = runStageOne(firstPorts(w, s.db, vectors), older!);
            await reachedBy(embedding.reached, late, 'its vectors\' call');
            assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), newer!), { kind: 'committed', written: 1 }, order);
            embedding.release();
        } else {
            assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), newer!), { kind: 'committed', written: 1 }, order);
            late = runStageOne(firstPorts(w, s.db, vectors), older!);
        }
        assert.deepEqual(await late, { kind: 'left' }, order);
        assert.deepEqual(vectors.asked.length, order === 'read before' ? 1 : 0, `${order}: the vectors asked by version 1's stage`);
        assert.deepEqual(await rowOf(v1.documentId), { version: 2, stage: 1, mark: [2, 1, 0], recordsMark: null, title: null }, order);
        assert.deepEqual(await passagesOf(v1.documentId), [[2, AMENDED]], order);
        assert.equal((await s.sql`SELECT job_id FROM core.ingest_jobs WHERE document_id = ${v1.documentId} AND kind = 'page' AND state = 'held'`).length, 0,
            `${order}: no page held`);
        assert.deepEqual(await jobOf(v1.jobId), { state: 'succeeded', attempts: 0, outcome: LEFT }, `${order}: version 1's page superseded`);
        assert.deepEqual(await jobOf(older!.jobId), { state: 'succeeded', attempts: 1, outcome: LEFT }, order);
        assert.deepEqual(await stageJobsOf(v1.documentId, 1), [[1, 'succeeded', LEFT]], `${order}: no stage 2 of version 1`);
    }
});

// ------------------------------------------------------------------------------------------------ 6. the cancellation at five moments

// The sixth case: an annulled job writes no stage after its annulment, and what it confirmed stays. A job is annulled when its
// lease no longer holds it, and its stage's success is written by the fence of the stage's own transaction, so the stage writes nothing
// and the job's next attempt writes the stage once. Five moments of a version's stage 2 (MOMENTS), each red under (d), the fence's lease
// condition taken out: the annulled stage commits. Not under (a), (b) or (c): the guard and the keys see a stage in its turn.
const MOMENTS = [
    'before its read', 'between its read and its transition', 'between its transition and its last row', 'between its last row and its fence', 'after its commit',
] as const;

for (const [n, moment] of MOMENTS.entries()) {
    test(`6.${n + 1} a stage whose job is annulled ${moment} writes nothing, and what the stages before it committed stays; its job, claimed again, writes it once`, WAITS, async (t) => {
        const w = await stageWorld(s);
        const written = await receive(s, w, { content: MINUTES });
        const doubles = laterDoubles(PERSONS, t);
        const two = await throughStages(s, w, written, 2, doubles);
        const confirmed = { version: 1, stage: 1, mark: [1, 1, 0], recordsMark: null, title: null };
        // The stage annulled, and the stage it is: the second, or, after the second's commit, the third.
        let annulled: StageJob = two;
        let attempt: Promise<unknown>;
        if (moment === 'before its read') {
            await takenBack(s, 1);
            attempt = runStageTwo(laterPorts(w, s.db, doubles), two);
        } else if (moment === 'between its read and its transition') {
            const generating = doubles.model.hold(BRIEF_CALLER);
            attempt = runStageTwo(laterPorts(w, s.db, doubles), two);
            await reachedBy(generating.reached, attempt, 'its model\'s call');
            await takenBack(s, 1);
            generating.release();
        } else if (moment === 'after its commit') {
            assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), two), { kind: 'committed', written: 1 });
            Object.assign(confirmed, { stage: 2, mark: [1, 2, 0], title: 'TEST brief 1' });
            [annulled] = await claimed(s, [stageJob(written, 3)]) as [StageJob];
            await takenBack(s, 1);
            attempt = runStageThree(laterPorts(w, s.db, doubles), annulled);
        } else {
            // The statement held: the stage's derived write, the first row after its transition; or its fence, after its last row.
            const holdingText = moment === 'between its transition and its last row' ? 'insert into "core"."tier3_namespaces"' : 'with "finished" as (update "core"."ingest_jobs"';
            const { relay, db } = await relayed(t, s, { holdingText });
            relay.hold(true);
            const held = relay.nextHeld();
            attempt = runStageTwo(laterPorts(w, db, doubles), two);
            await reachedBy(held, attempt, 'its statement held at the relay');
            await assert.rejects(s.sql`SELECT 1 FROM core.documents WHERE document_id = ${written.documentId} FOR UPDATE NOWAIT`,
                (error: { code?: string }) => error.code === '55P03', 'its transition holds the document\'s row');
            await takenBack(s, 1);
            relay.hold(false);
            relay.release();
        }
        await assert.rejects(attempt, IngestJobFenced, 'the fence refused the annulled stage\'s success, and its transaction with it');
        assert.deepEqual(await rowOf(written.documentId), confirmed, 'the row as the confirmed stages left it');
        assert.deepEqual(await passagesOf(written.documentId), MINUTES_PASSAGES.map((text) => [1, text]), 'stage 1\'s passages stay');
        assert.deepEqual(await recordsOf(written.documentId), [], 'no record');
        assert.deepEqual(await jobOf(annulled.jobId), { state: 'queued', attempts: 1, outcome: null }, 'the job back in the queue, its attempt counted');
        assert.equal((await stageJobsOf(written.documentId, 1)).length, annulled === two ? 2 : 3, 'no next stage enqueued by the annulled one');
        // Claimed again, the job writes its stage once.
        const [again] = await claimed(s, [annulled.jobId], LATER);
        const run = annulled === two ? runStageTwo : runStageThree;
        assert.deepEqual(await run(laterPorts(w, s.db, doubles), again!), { kind: 'committed', written: 1 });
        assert.deepEqual(await jobOf(annulled.jobId), { state: 'succeeded', attempts: 2, outcome: { written: 1 } });
        if (annulled === two) assert.equal((await rowOf(written.documentId)).stage, 2);
        else assert.equal((await recordsOf(written.documentId)).length, 1);
    });
}

// ------------------------------------------------------------------------------------------------ 7. a reader between two stages

// The seventh case: the search joins the document's row, never a brief, and the rows carry their version and stage, so that a
// reader of a version in progress reads its passages without a brief and knows it is in progress. Every read is one of the stores' reads
// (storeReads.ts), under the read rule: the writer reads its own document, a member of the Space the one published to it, and none of the
// writer's others; a record through its participants, by a graph's traversal from one (readTraversal). No altered form turns it red; with
// the first stage writing no publication on the row, a member reads nothing of the document its writer published.
test('7. a reader between two stages reads what each committed: after stage 1, the passages and no brief, the row in progress; after stage 2, the brief; after stage 3, the records -- the writer its own, and a member of the Space the published one alone', WAITS, async () => {
    const w = await stageWorld(s);
    const published = await receive(s, w, { content: MINUTES, publish: true });
    const own = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS);
    const [writer, member] = [readBy(w, w.writer), readBy(w, w.member)];
    const stage = async (n: 1 | 2 | 3) => {
        const jobs = await claimed(s, [stageJob(published, n), stageJob(own, n)]);
        for (const job of jobs) {
            const outcome = n === 1 ? await runStageOne(firstPorts(w, s.db, doubles.embed), job)
                : await (n === 2 ? runStageTwo : runStageThree)(laterPorts(w, s.db, doubles), job);
            assert.equal(outcome.kind, 'committed', `stage ${n}`);
        }
    };
    const nothing = { row: null, ...NOTHING_READ };

    await stage(1);
    const afterOne = { row: { version: 1, stage: 1, title: null }, ...MINUTES_READ };
    assert.deepEqual(await seen(writer, published.documentId), afterOne, 'the writer, after stage 1');
    assert.deepEqual(await seen(member, published.documentId), afterOne, 'a member, the document published, after stage 1');
    assert.deepEqual(await seen(writer, own.documentId), afterOne, 'the writer, its unpublished document');
    assert.deepEqual(await seen(member, own.documentId), nothing, 'a member, the document unpublished');

    await stage(2);
    assert.deepEqual((await seen(writer, published.documentId)).row, { version: 1, stage: 2, title: 'TEST brief 1' });
    assert.deepEqual((await seen(member, published.documentId)).row, { version: 1, stage: 2, title: 'TEST brief 1' });
    assert.deepEqual(await seen(member, own.documentId), nothing);

    await stage(3);
    const recordOf = async (written: Received) => (await s.sql<Array<{ cluster_id: string; memory_id: string }>>`SELECT cluster_id, memory_id FROM core.memories
        WHERE document_id = ${written.documentId}`).map((r) => ({ clusterId: r.cluster_id, memoryId: r.memory_id }));
    const participantsRead = async (read: StoreRead, written: Received) => {
        const ofDocument = new Set((await recordOf(written)).map((r) => `${r.clusterId} ${r.memoryId}`));
        const { rows } = await readTraversal(s.db, { ...read, start: HER, depth: 1, cap: 60, participants: PERSONS.length });
        return rows.filter((r) => ofDocument.has(`${r.clusterId} ${r.memoryId}`)).flatMap((r) => (r.participants ?? []).map((p, i) => [i + 1, p.participant, p.role]));
    };
    const attendees = [[1, HER, 'attendee'], [2, BO, 'attendee']];
    assert.deepEqual((await seen(member, published.documentId)).row, { version: 1, stage: 3, title: 'TEST brief 1' });
    assert.deepEqual(await participantsRead(writer, published), attendees, 'the writer, the published document\'s record');
    assert.deepEqual(await participantsRead(member, published), attendees, 'a member, the published document\'s record');
    assert.deepEqual(await participantsRead(writer, own), attendees, 'the writer, its unpublished document\'s record');
    assert.deepEqual(await participantsRead(member, own), [], 'a member, the unpublished document\'s record');
});

// ------------------------------------------------------------------------------------------------ 8. a crash

// The eighth case: a crash inside a stage leaves nothing, and after a stage the work done again writes each stage once. Inside:
// the first stage's COMMIT held at the relay and its connection killed on the server (pg_terminate_backend); the recovery takes the job
// back past its lease and its next attempt writes the stage once -- red with the stage's transaction taken out, as the first lesson is.
// After: its COMMIT run and its answer lost at the relay; the job ended with its commit, so the stage tried again finds it done and ends
// fenced, each stage written once. Red under (d), the stage tried again resolving `done`; under none of (a)-(c), ended at its read.
test('8. a crash inside a stage, its connection killed with its COMMIT held, leaves nothing: the job, taken back past its lease, writes its stage once', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    const { relay, db, pid } = await relayed(t, s, { holdingText: 'commit\0' });
    const backend = await pid();
    relay.hold(true);
    const held = relay.nextHeld();
    const stage = runStageOne(firstPorts(w, db, embedder()), job!);
    await reachedBy(held, stage, 'its COMMIT, held at the relay');
    const [killed] = await s.sql<{ killed: boolean }[]>`SELECT pg_catalog.pg_terminate_backend(${backend}) AS killed`;
    assert.equal(killed!.killed, true, 'the stage\'s connection killed, its COMMIT not arrived');
    await assert.rejects(stage, 'the stage\'s attempt is told its connection went');
    // Once the server has rolled the transaction back, the job's row is let go: a lock of it is a promise of that.
    await s.sql`SELECT job_id FROM core.ingest_jobs WHERE job_id = ${job!.jobId} FOR UPDATE`;
    assert.deepEqual(await seen(readBy(w, w.writer), written.documentId), { row: { version: 0, stage: 0, title: null }, ...NOTHING_READ }, 'nothing remains');
    assert.deepEqual([(await jobOf(written.jobId))?.state, (await jobOf(job!.jobId))?.state], ['held', 'running'], 'its page held, its job under the dead lease');
    await takenBack(s, 1);
    const [again] = await claimed(s, [job!.jobId], LATER);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), again!), { kind: 'committed', written: 3 });
    assert.deepEqual(await passagesOf(written.documentId), MINUTES_PASSAGES.map((text) => [1, text]));
    assert.deepEqual(await stageJobsOf(written.documentId, 1), [[1, 'succeeded', { written: 3 }], [2, 'queued', null]]);
});

test('8. a crash after a stage committed, its answer lost: the job has nothing to be taken back for, the stage tried again on it finds it done and is fenced, and each stage is written once, each next stage enqueued once', WAITS, async (t) => {
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: MINUTES });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    const { relay, db } = await relayed(t, s, {});
    const lost = relay.loseNextAnswer('COMMIT\u0000');
    const stage = runStageOne(firstPorts(w, db, embedder()), job!);
    await lost;
    await assert.rejects(stage, 'the attempt never hears its commit');
    assert.deepEqual(await rowOf(written.documentId), { version: 1, stage: 1, mark: [1, 1, 0], recordsMark: null, title: null }, 'the stage committed');
    assert.deepEqual(await jobOf(job!.jobId), { state: 'succeeded', attempts: 1, outcome: { written: 3 } }, 'its job ended in its transaction');
    await takenBack(s, 0);
    await assert.rejects(runStageOne(firstPorts(w, s.db, embedder()), job!), IngestJobFenced, 'the stage tried again finds it done, its job no longer held');
    assert.deepEqual(await jobOf(job!.jobId), { state: 'succeeded', attempts: 1, outcome: { written: 3 } });
    assert.deepEqual(await passagesOf(written.documentId), MINUTES_PASSAGES.map((text) => [1, text]), 'its passages written once');
    const doubles = laterDoubles(PERSONS);
    for (const n of [2, 3] as const) {
        const [next] = await claimed(s, [stageJob(written, n)]);
        assert.deepEqual(await (n === 2 ? runStageTwo : runStageThree)(laterPorts(w, s.db, doubles), next!), { kind: 'committed', written: 1 });
    }
    assert.deepEqual(await stageJobsOf(written.documentId, 1), [[1, 'succeeded', { written: 3 }], [2, 'succeeded', { written: 1 }], [3, 'succeeded', { written: 1 }]],
        'each stage\'s job enqueued once, each ended once');
    assert.deepEqual([doubles.model.callsOf(BRIEF_CALLER), (await recordsOf(written.documentId)).length], [1, 1]);
});

/** A node of a plan as EXPLAIN (FORMAT JSON) writes it: what this suite reads of a scan. */
type PlanNode = { 'Relation Name'?: string; 'Index Cond'?: string; Filter?: string; 'Actual Loops': number; Plans?: PlanNode[] };

// @lesson -- red with a later stage's source read paying for what its version does not read (documentStages.ts, readStageLaterSource): the
// catalog's newest versions read for a typed write, the typed version's row for prose, or a unit's entries carried twice, whole and in parts;
// and with a typed write's third stage seeding the base types its catalog, never read, seemed to lack (stageThree.ts, insertTypes).
test('@lesson a third stage\'s source, one statement, reads the catalog for prose alone and a typed write\'s version for it alone -- at the plan, the other\'s scan of record_types never runs --, each unit\'s lists once; a typed write\'s third stage seeds no type', WAITS, async () => {
    const w = await stageWorld(s);
    const typeId = `typ_${'7'.repeat(24)}`;
    const fields = [{ name: 'berth', type: 'string', required: true }] as const;
    await s.db.insert(recordTypes).values({
        projectId: w.projectId, typeId, typeName: 'berth_note', version: 1, origin: 'declared', standard: null, description: 'TEST A note on a berth.',
        fields: fields.map((f) => ({ ...f, description: 'TEST The berth.' })), unitKey: ['berth'], personalValues: [], period: null, succession: 'each', subject: [['berth']],
    });
    const records = [{ berth: 'Berth 1' }];
    const rendered = renderRecords('berth_note', records, fields);
    const scans = async (written: Received) => {
        for (const n of [1, 2] as const) {
            const [job] = await claimed(s, [stageJob(written, n)]);
            const run = n === 1 ? await runStageOne(firstPorts(w, s.db, embedder()), job!) : await runStageTwo(laterPorts(w, s.db, laterDoubles(PERSONS)), job!);
            assert.equal(run.kind, 'committed', `stage ${n}`);
        }
        const u = new URL(maintenanceUrl());
        u.pathname = `/${s.name}`;
        const sent: Array<{ readonly text: string; readonly params: unknown[] }> = [];
        const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
        try {
            assert.ok(await readStageLaterSource(drizzle(client), { projectId: w.projectId, clusterId: w.clusterId, documentId: written.documentId, version: written.version, stage: 3 }) !== null);
        } finally {
            await client.end({ timeout: 5 });
        }
        const [statement, ...more] = sent.filter((x) => /record_types/u.test(x.text));
        assert.ok(statement !== undefined && more.length === 0, 'one statement');
        const units = /json_build_array\(("page"[^)]*)\)\) from "core"\."vocabulary_units"/u.exec(statement.text)?.[1];
        assert.equal(units, '"page", "entries", "uncounted"', 'a unit\'s two lists once each, composed where a source needs them both');
        const [{ 'QUERY PLAN': [root] }] = await s.sql.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${statement.text}`, statement.params as never[]);
        const found = { catalog: 0, version: 0, nodes: 0 };
        const walk = (node: PlanNode) => {
            if (node['Relation Name'] === 'record_types') {
                found.nodes += 1;
                found[/type_id/u.test(`${node['Index Cond'] ?? ''} ${node.Filter ?? ''}`) ? 'version' : 'catalog'] += node['Actual Loops'];
            }
            for (const child of node.Plans ?? []) walk(child);
        };
        walk((root as { Plan: PlanNode }).Plan);
        return found;
    };
    const typed = await receive(s, w, { content: rendered.text, source: 'said', typed: { type: { id: typeId, version: 1 }, records, at: rendered.starts } });
    const ofTyped = await scans(typed);
    const [third] = await claimed(s, [stageJob(typed, 3)]);
    const logged: string[] = [];
    const at = new URL(maintenanceUrl());
    at.pathname = `/${s.name}`;
    const stageClient = postgres(at.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text) => { logged.push(text); } });
    try {
        assert.equal((await runStageThree(laterPorts(w, drizzle(stageClient), laterDoubles(PERSONS)), third!)).kind, 'committed');
    } finally {
        await stageClient.end({ timeout: 5 });
    }
    assert.deepEqual(logged.filter((text) => /insert into core\.record_types|"record_types"\."origin" <>/iu.test(text)), [], 'no base type seeded, none read for it');
    const prose = await receive(s, w, { content: `TEST ${HER} surveyed the berth.` });
    const ofProse = await scans(prose);
    assert.deepEqual([ofTyped.catalog, ofTyped.version > 0, ofTyped.nodes > 1], [0, true, true], 'a typed write: its version read, the catalog\'s scan never run');
    assert.deepEqual([ofProse.catalog > 0, ofProse.version, ofProse.nodes > 1], [true, 0, true], 'prose: the catalog read, the version\'s scan never run');
});

// ------------------------------------------------------------------------------------------------ a version withheld, a page masked under a weaker profile

/** The project's masking profile set on its row, as an administrator's change leaves it (projects.ts): the categories it leaves in clear, its version. */
async function profileSet(w: StageWorld, off: readonly string[], version: number): Promise<void> {
    await s.sql`UPDATE core.projects SET masking_off = ${s.sql.array([...off])}::text[], masking_version = ${version} WHERE project_id = ${w.projectId}`;
}

/** A version withheld, as a change of the profile that masks again what its masking left in clear withholds it (projects.ts). */
async function withhold(documentId: string): Promise<void> {
    await s.sql`UPDATE core.documents SET withheld_at = now() WHERE document_id = ${documentId}`;
}

// @lesson -- red with a withheld version or its records read under the rule (readRule.ts, withheldAt), a later stage's source reading one
// (readStageLaterSource) or its transition moving one (transitionToLater): its rows answered, the brief's model asked, a brief written.
test('@lesson a withheld version and its records are read by no reader: its row, its passages, its lines, its forms and its records, each read under the rule as a tombstone', WAITS, async (t) => {
    const w = await stageWorld(s);
    const read = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS, t);
    const three = await throughStages(s, w, read, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed');
    const records = async () => whole(await readCountedRecords(s.db, { ...readBy(w, w.writer), typeName: 'event', documentIds: [read.documentId] })).length;
    const before = await seen(readBy(w, w.writer), read.documentId);
    assert.deepEqual([before.row !== null, before.passages.length > 0, before.lines.length > 0, before.forms.length > 0, await records()], [true, true, true, true, 1], 'the control');
    // As the change of the profile withholds it (projects.ts): the version, its words and its records.
    await withhold(read.documentId);
    await s.sql`UPDATE core.passage_lexicon SET withheld_at = now() WHERE document_id = ${read.documentId}`;
    await s.sql`UPDATE core.memories SET withheld_at = now() WHERE document_id = ${read.documentId}`;
    // Each read's outcome, its rows or the error it ended in: a rule that answered a withheld row is told by its error, as by its rows.
    const outcome = <T>(read: Promise<T>) => read.catch((error: Error) => error.message);
    assert.deepEqual([await outcome(seen(readBy(w, w.writer), read.documentId)), await outcome(records())], [{ row: null, passages: [], lines: [], forms: [] }, 0]);
});

// @lesson -- red with a later stage's source reading a withheld version (documentStages.ts, readStageLaterSource) or its transition moving
// one (transitionToLater): the brief's model asked of a version no reader reads, and a brief written of it.
test('@lesson a withheld version is read by no later stage and moved by none: its source reads as none, no model asked; a stage that read it before the withholding commits nothing of it', WAITS, async (t) => {
    const w = await stageWorld(s);
    const read = await receive(s, w, { content: MINUTES });
    const doubles = laterDoubles(PERSONS, t);
    const two = await throughStages(s, w, read, 2, doubles);
    await withhold(read.documentId);
    assert.deepEqual(await runStageTwo(laterPorts(w, s.db, doubles), two), { kind: 'left' });
    assert.equal(doubles.model.callsOf(BRIEF_CALLER), 0, 'no model asked of a withheld version');
    assert.deepEqual((await rowOf(read.documentId)).title, null, 'no brief');
    // Withheld while its stage 2 generates: let go, it moves nothing.
    const racing = await receive(s, w, { content: MINUTES });
    const later = await throughStages(s, w, racing, 2, doubles);
    const generating = doubles.model.hold(BRIEF_CALLER);
    const late = runStageTwo(laterPorts(w, s.db, doubles), later);
    await reachedBy(generating.reached, late, 'its model\'s call');
    await withhold(racing.documentId);
    generating.release();
    assert.deepEqual(await late, { kind: 'left' });
    assert.deepEqual([(await rowOf(racing.documentId)).stage, (await rowOf(racing.documentId)).title], [1, null], 'generated, and nothing of it written');
});

// @lesson -- red with a first stage that takes a page whose masking left in clear a category the project's profile masks now (stageOne.ts,
// compose; documentStages.ts, weakerThanProject), or that commits one the profile changed for between its read and its commit (takePages).
test('@lesson a page masked under a profile that left in clear a category its project masks now is refused at its first stage, masked_under_a_weaker_profile, before any vector; and so where the profile changes between the stage\'s read and its commit', WAITS, async (t) => {
    const w = await stageWorld(s);
    const embed = embedder(t);
    await profileSet(w, ['person'], 1);
    const kept = await receive(s, w, { content: MINUTES, maskedOff: ['person'] });
    const [one] = await claimed(s, [stageJob(kept, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embed), one!)).kind, 'committed', 'the control: masked under the profile it was masked under');
    const [{ masked_off }] = await s.sql<Array<{ masked_off: string[] }>>`SELECT masked_off FROM core.documents WHERE document_id = ${kept.documentId}`;
    assert.deepEqual(masked_off, ['person'], 'the version keeps what its masking left in clear');
    await profileSet(w, [], 2);
    const weaker = await receive(s, w, { content: MINUTES, maskedOff: ['person'] });
    // The control's next stage, which its commit enqueued, claimed beside it and left.
    const [two] = await claimed(s, [stageJob(weaker, 1), stageJob(kept, 2)]);
    const asked = embed.asked.length;
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embed), two!).catch((error: Error) => error.message), { kind: 'refused', outcome: { reason: 'masked_under_a_weaker_profile' } });
    assert.equal(embed.asked.length, asked, 'no vector asked of it');
    assert.deepEqual(await jobOf(weaker.jobId), { state: 'refused', attempts: 0, outcome: { reason: 'masked_under_a_weaker_profile' } });
    // Read under a profile that leaves the person in clear, committed after a change that masks it again: read again, and refused.
    await profileSet(w, ['person'], 3);
    const racing = await receive(s, w, { content: MINUTES, maskedOff: ['person'] });
    const [three] = await claimed(s, [stageJob(racing, 1)]);
    const vectors = embed.hold();
    const late = runStageOne(firstPorts(w, s.db, embed), three!);
    await reachedBy(vectors.reached, late, 'its vectors');
    await profileSet(w, [], 4);
    vectors.release();
    assert.deepEqual(await late, { kind: 'refused', outcome: { reason: 'masked_under_a_weaker_profile' } });
    assert.deepEqual(await passagesOf(racing.documentId), [], 'nothing of it committed');
});
