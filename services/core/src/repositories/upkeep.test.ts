// The upkeep a deletion asks (upkeep.ts) and the worker's runner of it (worker/upkeepRunner.ts), on a database made from the delivered
// DDL: after a Space's, a document's or a project's deletion and its upkeep, no statistic of core holds a tag of what it took, no table a dead
// row version or a dead item identifier -- an index entry not removed --, one table large enough that a VACUUM left to choose would skip
// its indexes, one whose page a reader pins, which the VACUUM waits for; the asks counted served, and a Space's row gone once all its asks are, whatever ask races its end, asking the upkeep of the
// asks' own table, after which no row version, index entry or statistic of it names the Space. A run serves the asks its first claim read,
// whatever is asked since, and waits for a snapshot older than those, put off until none is left; on its own connection a lock held puts
// it off at the lock's bound; and its lease, short, is renewed while a run lasts, a runner gone leaving its target to another once it ends.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { STATEMENT_POLICY, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { connectMaintenance } from '../process/settings.ts';
import { KEEPS, UNTOLD } from '../masker/testing/untold.ts';
import { createDeletionRunner } from '../worker/deletionRunner.ts';
import { INGEST_JOB_LEASE_MARGIN_MS } from '../worker/ingestWorker.ts';
import { UPKEEP_LOCK_MS, UPKEEP_RUN_MS, createUpkeepRunner } from '../worker/upkeepRunner.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { DELETION_KEPT_MS, purgeDeletedSpace } from './deletions.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { eraseDocument } from './storeErasure.ts';
import { UPKEEP_CHANNEL, askUpkeep, claimUpkeep, endUpkeep, nextUpkeepDue, releaseUpkeep, runUpkeep, type UpkeepAsked, type UpkeepClaim } from './upkeep.ts';
import { lexicalText, spaceKeyOf } from '../search/lexical.ts';
import { answersHeld, failingOnce, held, wakes } from './testing/held.ts';
import { deadLeft, heldWereItSampled, itemsHolding, statisticsHolding } from './testing/residue.ts';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    CLUSTER_WAITS, clusterPast, laterDoubles, laterPorts, lockWaits, pinWaits, receive, stageWorld, throughStages, upkeepServed, watched, WAITS,
    type StageWorld,
} from './testing/stageWorld.ts';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** A person only the deleted Space names, and one the Space kept names. */
const GONE = `[PERSON_${'d4'.repeat(8)}]`;
const KEPT = `[PERSON_${'e5'.repeat(8)}]`;

/** A document of `w`'s Space through its three stages, naming `person`. */
async function staged(w: StageWorld, person: string, content: string): Promise<string> {
    const doubles = laterDoubles([person]);
    const written = await receive(s, w, { content });
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the control: its third stage committed');
    return written.documentId;
}

/** A world of two Spaces, a document naming GONE in the one deleted, and in the one kept a document naming KEPT, its passage copied `copies` times. */
async function twoSpaces(copies: number): Promise<{ readonly w: StageWorld }> {
    const w = await stageWorld(s);
    const kept: StageWorld = { ...w, clusterId: 'kept' };
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, 'kept', 'Kept')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, 'kept', ${w.writer}, ${w.owner})`;
    await staged(w, GONE, `TEST ${GONE} signed the lease of the depot, which ${GONE} had read twice.`);
    const document = await staged(kept, KEPT, `TEST ${KEPT} renewed the lease of the yard for another year, its terms unchanged.`);
    // The kept Space's passages copied, so that its table is many pages and the deleted passage's dead items few of them: rows no stage
    // writes, the triggers that hold a passage to its stage's transition left off for their one statement.
    await s.sql.begin(async (q) => {
        await q`SET LOCAL session_replication_role = replica`;
        await q`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tags, erasure_keys, piece_keys, value_subjects,
            mention_lookup, personal_tags, tier3_ns, space_key)
            SELECT p.project_id, p.document_id, p.version, p.ordinal + g, p.page, p.text || ' ' || pg_catalog.repeat('filler ', 60), p.is_table, p.tags, p.erasure_keys,
                p.piece_keys, p.value_subjects, p.mention_lookup, p.personal_tags, p.tier3_ns, p.space_key
            FROM core.passages p CROSS JOIN pg_catalog.generate_series(1, ${copies}) AS g
        WHERE p.project_id = ${w.projectId} AND p.document_id = ${document} AND p.ordinal = 1`;
    });
    return { w };
}

/** Every table of core, by name, a Space's partitions among them: what a lesson reads the statistics and the dead entries of. */
async function coreTables(): Promise<string[]> {
    return (await s.sql<Array<{ relname: string }>>`SELECT relname FROM pg_catalog.pg_class WHERE relnamespace = 'core'::pg_catalog.regnamespace
        AND relkind = 'r' ORDER BY relname`).map((r) => r.relname);
}

/** The whole database analyzed, as an operator's ANALYZE does: every table, each Space's leaves and their partitioned parents. */
async function analyzed(): Promise<void> {
    await s.sql.unsafe('ANALYZE');
}

/** The asks of the upkeep not served, by target. */
async function unserved(): Promise<string[]> {
    return (await s.sql<Array<{ at: string }>>`SELECT kind || ':' || target AS at FROM core.upkeep_asks WHERE asked > served ORDER BY 1`).map((r) => r.at);
}

const runner = (t: TestContext, now = Date.now) => {
    const made = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, now });
    t.after(() => made.close());
    return made;
};

// @lesson -- red with the upkeep's VACUUM leaving its index cleanup to choose (upkeep.ts, runUpkeep, INDEX_CLEANUP): the deleted passage's
// dead items, a few of a table of many pages, kept, each an index entry its tag's index still holds; and red with a column a person
// writes sampled (schema/columns.ts, sampledColumn): an operator's ANALYZE kept the deleted person's tag on a parent no upkeep analyzes.
test('the upkeep a Space\'s deletion asks leaves no dead row version or dead item in any table, every ask served, and no statistic ever holds a tag it took', WAITS, async (t) => {
    const { w } = await twoSpaces(2000);
    await analyzed();
    const traces = [GONE, lexicalText(GONE).trim()];
    assert.deepEqual(await statisticsHolding(s, traces), [], 'no statistic holds the person, as a tag or as a word');
    assert.ok((await heldWereItSampled(s, 'passage_lexicon', 'lexicon', traces)).length > 0, 'the reading\'s control: the parent\'s words sampled would hold her');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.deepEqual(await purgeDeletedSpace(s.db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId }, 'the control: the Space deleted');
    assert.ok((await unserved()).includes('root:clusters'), 'the control: the upkeep of the Space\'s row asked, its reach the worker\'s');
    assert.ok(await runner(t).pass() > 0, 'the upkeep served');
    assert.deepEqual(await unserved(), [], 'every ask served');
    await analyzed();
    assert.deepEqual(await statisticsHolding(s, traces), [], 'no statistic holds the deleted person, as a tag or as a word');
    assert.ok((await heldWereItSampled(s, 'passages', 'tags', [KEPT])).length > 0, 'the kept Space\'s person still there');
    // The asks' own rows, which the claims and the ends rewrite, hold the targets' names and counts alone: no table of what the deletion took.
    assert.deepEqual(await deadLeft(s, (await coreTables()).filter((table) => table !== 'upkeep_asks')), {}, 'no table holds a dead row version or a dead item identifier');
});

// @lesson -- red with the upkeep run whatever snapshot is there (upkeep.ts, runUpkeep, snapshotsBefore): a VACUUM under a snapshot older
// than the deletion keeps the versions it took, and the ask is counted served over them.
test('the upkeep is put off while a snapshot older than its asks is there, snapshot_held, and served once none is left', WAITS, async (t) => {
    const { w } = await twoSpaces(10);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const holder = postgres(url.toString(), { max: 1, onnotice: () => {} });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const holding = new Promise<void>((resolve) => { taken = resolve; });
    const snapshot = holder.begin('isolation level repeatable read', async (q) => {
        await q`SELECT 1`;
        taken();
        await released;
    });
    // The snapshot let go before its client ends, which waits for it, whatever the lesson came to.
    t.after(async () => {
        release();
        await snapshot.catch(() => {});
        await holder.end();
    });
    await holding;
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.notEqual(await purgeDeletedSpace(s.db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, KEEPS), null, 'the control: the Space deleted');
    let clock = Date.now();
    const upkeep = runner(t, () => clock);
    assert.equal(await upkeep.pass(), 0, 'nothing served under the older snapshot');
    const [held] = await s.sql<Array<{ failure: string | null; attempts: number }>>`SELECT last_failure AS failure, attempts FROM core.upkeep_asks
        WHERE kind = 'table' AND target = 'passages'`;
    assert.deepEqual(held, { failure: 'snapshot_held', attempts: 1 });
    release();
    await snapshot;
    clock += 10 * 60_000;
    assert.ok(await upkeep.pass() > 0, 'served once the snapshot ended');
    assert.deepEqual(await unserved(), [], 'every ask served');
});

// @lesson -- red with a document's deletion asking no upkeep of the tables it touched (storeErasure.ts, eraseDocument, DOCUMENT_ROOTS), or
// none of its Space: its tables and its Space's partitions kept their dead versions; red with a column a person writes sampled
// (schema/columns.ts, sampledColumn): an operator's ANALYZE kept its person's tag and its words; and red with its Space's row gone asking
// no upkeep of the asks' own table (upkeep.ts, endUpkeep, asks_upkept): that table's dead versions and index entries kept the Space's key.
test('the upkeep a document\'s deletion asks leaves no dead row version in any table, its Space\'s partitions among them, and no statistic ever holds its tag or its words', WAITS, async (t) => {
    const w = await stageWorld(s);
    const gone = await staged(w, GONE, `TEST ${GONE} signed the lease of the depot, which ${GONE} had read twice.`);
    await staged(w, KEPT, `TEST ${KEPT} renewed the lease of the yard for another year.`);
    await analyzed();
    const traces = [GONE, lexicalText(GONE).trim()];
    assert.deepEqual(await statisticsHolding(s, traces), [], 'no statistic holds the document\'s person, as a tag or as a word');
    assert.ok((await heldWereItSampled(s, 'passages', 'tags', traces)).length > 0, 'the reading\'s control: the passages\' tags sampled would hold her');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone }), { erased: true });
    assert.ok(await runner(t).pass() > 0, 'the upkeep served');
    assert.deepEqual(await unserved(), [], 'every ask served');
    await analyzed();
    assert.deepEqual(await statisticsHolding(s, traces), [], 'no statistic holds its person, as a tag or as a word');
    assert.ok((await heldWereItSampled(s, 'passages', 'tags', [KEPT])).length > 0, 'the kept document\'s person still there');
    // Its Space's counter, which the deletion moved first, holds a count alone: no table of what it took.
    assert.deepEqual(await deadLeft(s, (await coreTables()).filter((table) => table !== 'upkeep_asks' && table !== 'deletion_counters')), {},
        'no table holds a dead row version or a dead item identifier');
    assert.deepEqual(await itemsHolding(s, ['upkeep_asks'], [spaceKeyOf(w.projectId, w.clusterId)]), [], 'no row version or index entry of the asks names its Space');
});

// @lesson -- red with the upkeep's vacuum of a table passing a page a reader has pinned (upkeep.ts, runUpkeep, UPKEEP_VACUUM without
// FREEZE): the deleted document's dead row version left on the documents' page, its index entries with it, and the table counted served.
test('@lesson the upkeep of a table waits for the page of it a reader has pinned: served once the reader ends, no dead row version of the deleted document left', CLUSTER_WAITS, async (t) => {
    // A database of the lesson's own, so that the documents' table is one page: the one the reader pins, the deleted row's.
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const w = await stageWorld(own);
    await receive(own, w, { content: `TEST ${KEPT} renewed the lease of the yard for another year.` });
    const gone = await receive(own, w, { content: `TEST ${GONE} signed the lease of the depot.` });
    const [{ one }] = await own.sql<{ one: boolean }[]>`SELECT pg_catalog.pg_relation_size('core.documents'::regclass)
        = pg_catalog.current_setting('block_size')::int8 AS one`;
    assert.equal(one, true, 'the control: the documents one page');
    assert.deepEqual(await eraseDocument(own.db, { projectId: w.projectId, documentId: gone.documentId }), { erased: true });
    // A reader newer than the deletion in the whole cluster, as the polls of the vacuum's wait are: none of them holds its version.
    const [{ horizon }] = await own.sql<{ horizon: string }[]>`SELECT pg_catalog.max(horizon)::text AS horizon FROM core.upkeep_asks`;
    await clusterPast(own, horizon);
    // Opened once the Space's rebuild answered, which would wait for its snapshot: a reader's cursor stopped on the page, pinned.
    let letGo = async (): Promise<void> => {};
    const pinned = async () => {
        letGo = await held(t, own.sql, async (q) => {
            await q`DECLARE page_scan CURSOR FOR SELECT 1 FROM core.documents`;
            assert.equal((await q`FETCH 1 FROM page_scan`).length, 1, 'the control: the scan stopped on the page');
        });
    };
    const vacuums = async () => Number((await own.sql<{ n: string }[]>`SELECT vacuum_count AS n FROM pg_catalog.pg_stat_all_tables
        WHERE schemaname = 'core' AND relname = 'documents'`)[0]!.n);
    const counted = await vacuums();
    const served = upkeepServed(t, own, answersHeld(own.db, 'REINDEX INDEX CONCURRENTLY', pinned));
    served.catch(() => {});
    const waited = await pinWaits(t, own, async () => await vacuums() > counted, served);
    await letGo();
    assert.ok(await served > 0, 'the upkeep served');
    assert.deepEqual([waited, await deadLeft(own, ['documents'])], [true, {}], 'the vacuum waited for the pin to go: no dead row version left');
});

// @lesson -- red with a project's deletion asking no upkeep (deletions.ts, purgeDeletedProject, PROJECT_ROOTS), or with the deletions' runner
// taking no project's steps (worker/deletionRunner.ts): its tables kept their dead versions; and red with a column a person writes sampled
// (schema/columns.ts, sampledColumn): an operator's ANALYZE kept its person's tag and its words, and its emptied tables' statistics them.
test('the upkeep a project\'s deletion asks leaves no dead row version in any table, every ask served, and no statistic ever holds its tag or its words', WAITS, async (t) => {
    const w = await stageWorld(s);
    await staged(w, GONE, `TEST ${GONE} signed the lease of the depot, which ${GONE} had read twice.`);
    await staged(await stageWorld(s), KEPT, `TEST ${KEPT} renewed the lease of the yard for another year.`);
    await analyzed();
    const traces = [GONE, lexicalText(GONE).trim()];
    assert.deepEqual(await statisticsHolding(s, traces), [], 'no statistic holds the project\'s person, as a tag or as a word');
    assert.ok((await heldWereItSampled(s, 'passages', 'tags', traces)).length > 0, 'the reading\'s control: the passages\' tags sampled would hold her');
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    const deletions = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => Date.now() + DELETION_KEPT_MS + 1_000 });
    t.after(() => deletions.close());
    assert.equal(await deletions.pass(), 2, 'the control: its Space deleted, then its row');
    assert.ok(await runner(t).pass() > 0, 'the upkeep served');
    assert.deepEqual(await unserved(), [], 'every ask served');
    await analyzed();
    assert.deepEqual(await statisticsHolding(s, traces), [], 'no statistic holds its person, as a tag or as a word');
    assert.ok((await heldWereItSampled(s, 'passages', 'tags', [KEPT])).length > 0, 'the kept project\'s person still there');
    assert.deepEqual(await deadLeft(s, (await coreTables()).filter((table) => table !== 'upkeep_asks')), {}, 'no table holds a dead row version or a dead item identifier');
});

// @lesson -- red with the upkeep's runner arming no timer at its pass's end (worker/upkeepRunner.ts, arm): an ask due after the pass waited
// for another deletion, or the worker's start, to be served.
test('the upkeep\'s runner arms its timer for the next ask due, and serves it then, woken by nothing else', WAITS, async (t) => {
    await s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon, available_at) VALUES ('table', 'apps', 0, now() + interval '200 milliseconds')
        ON CONFLICT (kind, target) DO UPDATE SET asked = core.upkeep_asks.asked + 1, available_at = excluded.available_at`;
    const upkeep = runner(t);
    assert.equal(await upkeep.pass(), 0, 'not due when it passed');
    const served = async () => (await s.sql<Array<{ due: boolean }>>`SELECT asked > served AS due FROM core.upkeep_asks WHERE kind = 'table' AND target = 'apps'`)[0]!.due === false;
    for (const end = Date.now() + 10_000; !(await served()) && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(await served(), 'served by the pass its timer woke');
});

// @lesson -- red with the upkeep's runner arming its schedule's wake by the machine's clock whatever timer it is given (worker/upkeepRunner.ts,
// createSchedule): a harness that drives its passes, its timer one that never fires, had a wake of the machine's armed at a put-off.
test('the upkeep\'s runner arms its schedule\'s wake by the timer it is given, none by the machine\'s', WAITS, async (t) => {
    await s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon, available_at) VALUES ('table', 'apps', 0, now() + interval '37 seconds')
        ON CONFLICT (kind, target) DO UPDATE SET asked = core.upkeep_asks.asked + 1, available_at = excluded.available_at`;
    const given: number[] = [];
    const upkeep = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, timer: (ms) => { given.push(ms); return () => {}; } });
    t.after(() => upkeep.close());
    const machine = await wakes(t, async () => { assert.equal(await upkeep.pass(), 0, 'not due when it passed'); });
    assert.deepEqual(machine, [], 'no wake by the machine\'s clock');
    assert.ok(given.some((ms) => ms > 30_000 && ms <= 37_000), `its wake for the ask due, by the timer given: ${given.join(', ')}`);
});

/** A client of the lesson's own on the suite's database, with its listening: a runner's, whose answers a lesson may hold. */
function ownClient(t: TestContext) {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const handle = connectDatabase(url.toString(), { max: 2 });
    t.after(() => handle.close());
    return handle;
}

/** An ask of the apps table's upkeep, due at once, told on the upkeep's channel at its commit: what a deletion's last statement does. */
const askApps = () => s.sql.begin(async (q) => {
    await q`INSERT INTO core.upkeep_asks (kind, target, horizon, available_at) VALUES ('table', 'apps', 0, now())
        ON CONFLICT (kind, target) DO UPDATE SET asked = core.upkeep_asks.asked + 1, available_at = excluded.available_at`;
    await q`SELECT pg_catalog.pg_notify(${UPKEEP_CHANNEL}, '')`;
});

/** Whether the apps table's ask is served, waiting ten seconds at most for it. */
async function appsServed(): Promise<boolean> {
    const served = async () => (await s.sql<Array<{ due: boolean }>>`SELECT asked > served AS due FROM core.upkeep_asks WHERE kind = 'table' AND target = 'apps'`)[0]!.due === false;
    for (const end = Date.now() + 10_000; !(await served()) && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
    return served();
}

// @lesson -- red with the upkeep's runner arming its timer after its loop (worker/upkeepRunner.ts, pass): an ask told while the runner reads
// the next ask due, on a snapshot before the ask, is lost -- no pass runs for it, no timer is armed --, and waits for another deletion.
test('an upkeep asked while the runner reads its next ask due is not lost: served, woken by nothing else', WAITS, async (t) => {
    const handle = ownClient(t);
    let gate: Promise<void> | null = null;
    let reached!: () => void;
    const reading = new Promise<void>((resolve) => { reached = resolve; });
    const db = answersHeld(handle.db, 'pg_catalog.min(greatest(a.available_at', async () => {
        if (gate === null) return;
        reached();
        await gate;
    });
    const upkeep = createUpkeepRunner({ database: { ...handle, db } });
    t.after(() => upkeep.close());
    await upkeep.start();
    await upkeep.pass();
    let open!: () => void;
    gate = new Promise<void>((resolve) => { open = resolve; });
    t.after(() => open());
    // A pass woken by a notification of the lesson's own, held once its read of the next ask due -- none -- has its answer.
    await s.sql`SELECT pg_catalog.pg_notify(${UPKEEP_CHANNEL}, '')`;
    await reading;
    await askApps();
    await new Promise((resolve) => setTimeout(resolve, 300));
    gate = null;
    open();
    assert.ok(await appsServed(), 'served by the pass its notification asked');
});

// @lesson -- red with the upkeep's runner arming no timer after a pass that failed (worker/upkeepRunner.ts, wake): its client failed, and
// the ask waited for another deletion, or the worker's start, to be served; red with a failed pass that writes no line (work_pass_failed).
test('a pass of the upkeep\'s runner that fails is taken again after its pause, its failure a line: served, woken by nothing else', WAITS, async (t) => {
    const handle = ownClient(t);
    const next = { fail: false };
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    const upkeep = createUpkeepRunner({ database: { ...handle, db: failingOnce(handle.db, 'execute', next) }, logger });
    t.after(() => upkeep.close());
    await upkeep.start();
    await upkeep.pass();
    next.fail = true;
    await askApps();
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const [{ due }] = await s.sql<Array<{ due: boolean }>>`SELECT asked > served AS due FROM core.upkeep_asks WHERE kind = 'table' AND target = 'apps'`;
    assert.deepEqual([next.fail, due], [false, true], 'the control: the pass its ask woke failed, the ask due');
    const failed = lines.filter((line) => line.message === 'work_pass_failed').map(({ timestamp, failure, codeClass, transient, ...line }) => { void timestamp; void failure; void codeClass; void transient; return line; });
    assert.deepEqual(failed, [{ severity: 'WARNING', message: 'work_pass_failed', work: 'upkeep', failedPasses: 1, pauseMs: 5_000 }], 'one line for the pass that failed');
    assert.ok(await appsServed(), 'served by the pass taken again after its pause');
});

// The control of the lessons' reading of what is left (testing/residue.ts, deadLeft): a row the lesson deleted is a dead version it reads,
// its VACUUM's report read as Postgres writes it, so that its empty answer elsewhere is no reading that reads nothing.
test('the reading of dead row versions reads them: a row deleted is one, removed by its VACUUM', WAITS, async () => {
    await s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon) VALUES ('table', 'release_audits', 0) ON CONFLICT DO NOTHING`;
    await s.sql`DELETE FROM core.upkeep_asks WHERE kind = 'table' AND target = 'release_audits'`;
    const left = await deadLeft(s, ['upkeep_asks']);
    assert.ok((left.upkeep_asks?.removed ?? 0) >= 1, `the deleted row read as removed: ${JSON.stringify(left)}`);
    assert.deepEqual(await deadLeft(s, ['upkeep_asks']), {}, 'and none once vacuumed');
});

/** The row of a Space's ask, by its key: its counts and whether a lease holds it; null where none is. */
async function spaceRow(key: string): Promise<{ asked: number; served: number; leased: boolean } | null> {
    const [row] = await s.sql<Array<{ asked: string; served: string; leased: boolean }>>`SELECT asked, served, lease_id IS NOT NULL AS leased
        FROM core.upkeep_asks WHERE kind = 'space' AND target = ${key}`;
    return row === undefined ? null : { asked: Number(row.asked), served: Number(row.served), leased: row.leased };
}

/** A Space of no project, asked of the upkeep by the asks' own statement and due before any other ask: its key, and how to ask it again. */
async function askedSpace(): Promise<{ readonly key: string; readonly asked: UpkeepAsked; readonly again: () => Promise<number> }> {
    const asked = { roots: [], spaces: [{ projectId: `prj_${randomBytes(8).toString('hex')}`, clusterId: 'asked' }] };
    const again = () => s.db.transaction((tx) => askUpkeep(tx, asked));
    await again();
    const key = spaceKeyOf(asked.spaces[0]!.projectId, 'asked');
    await s.sql`UPDATE core.upkeep_asks SET available_at = '2000-01-01T00:00:00Z' WHERE kind = 'space' AND target = ${key}`;
    return { key, asked, again };
}

/**
 * The ask of `key` claimed under a lease of `leaseMs` at `at`, the control that it is claimed: each target due before it -- the asks' own
 * table's, which a Space's row gone asks, among them -- run on the way as a runner runs it, served or let go.
 */
async function claimed(key: string, at = Date.now(), leaseMs = 60_000): Promise<UpkeepClaim> {
    for (let claim = await claimUpkeep(s.db, at, randomUUID(), leaseMs); claim !== null; claim = await claimUpkeep(s.db, at, randomUUID(), leaseMs)) {
        if (claim.target === key) return claim;
        const run = await runUpkeep(s.db, claim);
        if (run === 'served') await endUpkeep(s.db, claim, at); else await releaseUpkeep(s.db, claim, run, at);
    }
    return assert.fail('the control: the lesson\'s ask claimed');
}

// @lesson -- red with a Space's row all of whose asks were served kept by its upkeep's end (upkeep.ts, endUpkeep, its delete): the row keeps
// the Space's key, its counts and its horizon past the upkeep, and past the deletion of the Space itself.
test('a Space\'s row goes once its upkeep has served all its asks: after a document\'s deletion and its upkeep, and after the Space\'s, no row names the Space', WAITS, async (t) => {
    const w = await stageWorld(s);
    const doc = await staged(w, GONE, `TEST ${GONE} signed the register of the depot.`);
    const key = spaceKeyOf(w.projectId, w.clusterId);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: doc }), { erased: true });
    assert.deepEqual(await spaceRow(key), { asked: 1, served: 0, leased: false }, 'the control: its Space asked');
    assert.ok(await runner(t).pass() > 0, 'the upkeep served');
    assert.equal(await spaceRow(key), null, 'its Space\'s row gone with its last ask served');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.deepEqual(await purgeDeletedSpace(s.db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId }, 'the control: the Space deleted');
    assert.ok(await runner(t).pass() > 0, 'the upkeep its deletion asked, served');
    assert.deepEqual([await spaceRow(key), await unserved()], [null, []], 'no row names the Space, every ask served');
});

// @lesson -- red with a Space's row deleted whatever was asked since its claim (upkeep.ts, endUpkeep, asked = the claim's): the ask made
// during the lease goes with the row, the rows it took left to no upkeep; and red with served set to asked, the ask counted served unrun.
test('a Space asked again while its upkeep runs keeps its row, due: its end counts served the asks it was claimed with alone', WAITS, async () => {
    const { key, again } = await askedSpace();
    const claim = await claimed(key);
    assert.equal(await again(), 1, 'the control: asked again during the lease');
    await endUpkeep(s.db, claim, Date.now());
    assert.deepEqual(await spaceRow(key), { asked: 2, served: 1, leased: false }, 'due, for the ask made since its claim');
    await endUpkeep(s.db, await claimed(key), Date.now());
    assert.equal(await spaceRow(key), null, 'gone once that ask is served too');
});

// @lesson -- red with the lease left out of the end's delete (upkeep.ts, endUpkeep): a runner whose lease another took deleted the row
// the other runs, and the asks it never served with it.
test('a runner whose lease another took ends nothing: the row the other holds stays, and goes at the other\'s end', WAITS, async () => {
    const { key } = await askedSpace();
    const at = Date.now();
    const stale = await claimed(key, at, 1_000);
    const taken = await claimed(key, at + 2_000);
    await endUpkeep(s.db, stale, Date.now());
    assert.deepEqual(await spaceRow(key), { asked: 1, served: 0, leased: true }, 'the other\'s, untouched');
    await endUpkeep(s.db, taken, Date.now());
    assert.equal(await spaceRow(key), null);
});

// @lesson -- red with the end's update excluding the row by the asks its snapshot read (upkeep.ts, endUpkeep, NOT EXISTS gone): an ask
// committed while the end waited for its row kept the row under the ended lease, due but held from every runner until that lease ran out.
test('an ask racing a Space\'s end is never lost: made first, the end waits for it and leaves the row due, its lease let go; made after the end\'s delete, it waits for it and makes the row again, due', WAITS, async (t) => {
    const first = await askedSpace();
    const claim = await claimed(first.key);
    let commit!: () => void;
    const committing = new Promise<void>((resolve) => { commit = resolve; });
    t.after(() => commit());
    let asked!: () => void;
    const asking = new Promise<void>((resolve) => { asked = resolve; });
    const ask = s.db.transaction(async (tx) => {
        await askUpkeep(tx, first.asked);
        asked();
        await committing;
    });
    await asking;
    const ending = endUpkeep(s.db, claim, Date.now());
    await lockWaits(t, s, 1, 'the end, on the ask\'s row', ending);
    commit();
    await ask;
    await ending;
    assert.deepEqual(await spaceRow(first.key), { asked: 2, served: 1, leased: false }, 'due for the ask, no lease holding it');
    await endUpkeep(s.db, await claimed(first.key), Date.now());
    // The end first: its delete holds the row to its commit, and the ask made meanwhile makes it again once it is gone.
    const second = await askedSpace();
    const secondClaim = await claimed(second.key);
    let ended!: () => void;
    const ending2 = new Promise<void>((resolve) => { ended = resolve; });
    let letEnd!: () => void;
    const endHeld = new Promise<void>((resolve) => { letEnd = resolve; });
    t.after(() => letEnd());
    const end = s.db.transaction(async (tx) => {
        await endUpkeep(tx, secondClaim, Date.now());
        ended();
        await endHeld;
    });
    await ending2;
    const askAgain = second.again();
    await lockWaits(t, s, 1, 'the ask, on the ended row', askAgain);
    letEnd();
    await end;
    assert.equal(await askAgain, 1);
    assert.deepEqual(await spaceRow(second.key), { asked: 1, served: 0, leased: false }, 'made again, due');
    await endUpkeep(s.db, await claimed(second.key), Date.now());
});

/** The row of a Space's ask as its runs read it: its counts, its newest asking transaction, and its run's asks with their transaction. */
async function runOf(key: string): Promise<{ asked: number; served: number; horizon: string; run: [number, string] | null } | null> {
    const [row] = await s.sql<Array<{ asked: string; served: string; horizon: string; run_asked: string | null; run_horizon: string | null }>>`SELECT
        asked::text AS asked, served::text AS served, horizon::text AS horizon, run_asked::text AS run_asked, run_horizon::text AS run_horizon
        FROM core.upkeep_asks WHERE kind = 'space' AND target = ${key}`;
    return row === undefined ? null : { asked: Number(row.asked), served: Number(row.served), horizon: row.horizon,
        run: row.run_asked === null ? null : [Number(row.run_asked), row.run_horizon!] };
}

// @lesson -- red with a claim fixing the row's newest count or horizon whatever its run's (upkeep.ts, claimUpkeep, run_asked and
// run_horizon), or handing them back, or with a put-off letting its run's asks go (releaseUpkeep): a run put off and claimed again
// waited for every snapshot older than an ask made since its first claim, and its end counted that ask served unrun.
test('a run put off by an older snapshot is claimed again with the asks its first claim read, their count and their newest transaction, whatever is asked since; so is it by a runner that takes its lease over', WAITS, async (t) => {
    const letGo = await held(t, s.sql, async (q) => { await q`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`; await q`SELECT 1`; });
    const { key, again } = await askedSpace();
    const first = await claimed(key);
    assert.equal(await runUpkeep(s.db, first), 'snapshot_held', 'the control: put off by a reader older than its ask');
    await releaseUpkeep(s.db, first, 'snapshot_held', Date.now());
    assert.deepEqual([await again(), await again()], [1, 1], 'the control: asked twice while it waits');
    const since = (await runOf(key))!;
    assert.ok(since.asked === 3 && BigInt(since.horizon) > BigInt(first.horizon), `the control: asked at newer transactions: ${JSON.stringify(since)}`);
    const second = await claimed(key, Date.now(), 1_000);
    assert.deepEqual([second.asked, second.horizon], [1, first.horizon], 'claimed again with the ask its first claim read, at its transaction');
    const taken = await claimed(key, Date.now() + 2_000);
    assert.deepEqual([taken.asked, taken.horizon], [1, first.horizon], 'taken over with the same');
    await letGo();
    await endUpkeep(s.db, taken, Date.now());
    assert.deepEqual(await runOf(key), { asked: 3, served: 1, horizon: since.horizon, run: null }, 'its end counted its run\'s ask served, the row due for the two asked since');
    await endUpkeep(s.db, await claimed(key), Date.now());
});

// @lesson -- red with an end that leaves its run's asks on the row (upkeep.ts, endUpkeep, run_asked and run_horizon let go), or that counts
// the newest count served: the next run would read the asks the last one served, or the asks made since would be counted served unrun;
// and red with a claim that fixes nothing on the row (claimUpkeep): a run put off would read whatever is asked since.
test('a run\'s asks are fixed on its row at its claim and let go at its end, the row due for those asked since, which its next claim fixes at their newest transaction', WAITS, async () => {
    const { key, again } = await askedSpace();
    const first = await claimed(key);
    assert.deepEqual((await runOf(key))?.run, [1, first.horizon], 'its run\'s ask and its transaction, fixed on the row at its claim');
    assert.equal(await again(), 1);
    await endUpkeep(s.db, first, Date.now());
    const due = await runOf(key);
    assert.deepEqual([due?.asked, due?.served, due?.run], [2, 1, null], 'its end counted its run\'s ask served and let it go, the row due');
    assert.equal(await again(), 1);
    const next = await claimed(key);
    const row = await runOf(key);
    assert.deepEqual([next.asked, next.horizon, row?.run], [3, row?.horizon, [3, row?.horizon]], 'the next claim fixes the asks made since, at the newest transaction');
    await endUpkeep(s.db, next, Date.now());
    assert.equal(await runOf(key), null, 'gone once those are served');
});

// @lesson -- red with a run's columns left free (schema/upkeep.ts, upkeep_asks_run_chk): a run's count written without its transaction, at
// the asks served or above those made, each kept, a claim then handing a runner a run that serves nothing or asks never made.
test('a run\'s asks are held to their row: with their transaction, above the asks served and at most those made, any other write refused', WAITS, async () => {
    const { key } = await askedSpace();
    const write = (set: string) => s.sql.unsafe(`UPDATE core.upkeep_asks SET ${set} WHERE kind = 'space' AND target = $1`, [key]);
    for (const set of ['run_asked = asked', 'run_horizon = horizon', 'run_asked = served, run_horizon = horizon', 'run_asked = asked + 1, run_horizon = horizon']) {
        await assert.rejects(write(set), (error: unknown) => (error as { constraint_name?: string }).constraint_name === 'upkeep_asks_run_chk', set);
    }
    await write('run_asked = asked, run_horizon = horizon');
    assert.deepEqual((await runOf(key))?.run?.[0], 1, 'the control: a run of the asks made, with their transaction, kept');
    await endUpkeep(s.db, await claimed(key), Date.now());
});

// @lesson -- red with a Space's row gone asking no upkeep of the asks' own table (upkeep.ts, endUpkeep, asks_upkept): no upkeep reaches
// that table, whose dead versions and index entries keep the Space's key, and whose statistics keep it as an ANALYZE took it while the
// row was there.
test('a Space\'s row gone with its asks served asks the upkeep of the asks\' own table: once served, no row version, index entry or statistic of it names the Space\'s key, an ANALYZE taken while the row was there among them', WAITS, async (t) => {
    const w = await stageWorld(s);
    const doc = await staged(w, GONE, `TEST ${GONE} signed the ledger of the yard.`);
    const key = spaceKeyOf(w.projectId, w.clusterId);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: doc }), { erased: true });
    await s.sql`ANALYZE core.upkeep_asks`;
    const ofAsks = async () => (await statisticsHolding(s, [key])).filter((at) => at.startsWith('upkeep_asks.'));
    assert.deepEqual(await ofAsks(), ['upkeep_asks.target'], 'the control: the statistics an ANALYZE took while its row was there hold its key');
    assert.ok((await itemsHolding(s, ['upkeep_asks'], [key])).length > 0, 'the reading\'s control: its row and its index entry read');
    await upkeepServed(t, s);
    assert.deepEqual([await spaceRow(key), await unserved()], [null, []], 'the control: its row gone, every ask served, the asks\' own table\'s among them');
    assert.deepEqual(await ofAsks(), [], 'no statistic of the asks names its key');
    assert.deepEqual(await itemsHolding(s, ['upkeep_asks'], [key]), [], 'no row version or index entry of the asks names its key');
});

/** Whether the asks' own table has its upkeep asked and every ask of it served, waiting ten seconds at most for it. */
async function asksServed(): Promise<boolean> {
    const served = async () => (await s.sql<Array<{ due: boolean }>>`SELECT asked > served AS due FROM core.upkeep_asks WHERE kind = 'table' AND target = 'upkeep_asks'`)[0]?.due === false;
    for (const end = Date.now() + 10_000; !(await served()) && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
    return served();
}

// @lesson -- red with a Space's row gone telling the upkeep's runner nothing (upkeep.ts, endUpkeep, told): the upkeep of the asks' own table
// waited for another ask's commit, or for the timer a runner listening had armed at a lease's end, a minute away.
test('a Space\'s row gone tells the upkeep\'s runner at its commit of the asks\' own table: listening and idle, it serves it, woken by nothing else', WAITS, async (t) => {
    const { key } = await askedSpace();
    const claim = await claimed(key);
    const handle = ownClient(t);
    const upkeep = createUpkeepRunner({ database: handle });
    t.after(() => upkeep.close());
    // Its first passes serve whatever is due but the lesson's Space, held by its lease, whose end its timer waits for.
    await upkeep.start();
    await upkeep.pass();
    await endUpkeep(s.db, claim, Date.now());
    assert.equal(await spaceRow(key), null, 'the control: its row gone');
    assert.ok(await asksServed(), 'the asks\' own table served by the runner its notification woke');
});

// @lesson -- red with the asks' own table asked at another instant than the end's (upkeep.ts, endUpkeep, asks_upkept): due out of its turn
// among the targets the runner's clock orders; and red with it asked at another transaction (its horizon): its run would not wait for a
// snapshot that began before the row went, and would leave the row's dead version to it.
test('a Space\'s row gone asks the upkeep of the asks\' own table at the transaction that deletes it, due at the end\'s instant', WAITS, async (t) => {
    await runner(t).pass();
    const { key } = await askedSpace();
    const claim = await claimed(key);
    const at = Date.parse('2000-01-01T00:00:03Z');
    const ending = await s.db.transaction(async (tx) => {
        await endUpkeep(tx, claim, at);
        const [row] = await tx.execute<{ xact: string }>(sql`SELECT pg_catalog.pg_current_xact_id()::pg_catalog.text AS xact`);
        return row!.xact;
    });
    const [asks] = await s.sql<Array<{ due: boolean; horizon: string; at: Date }>>`SELECT asked > served AS due, horizon::text AS horizon, available_at AS at
        FROM core.upkeep_asks WHERE kind = 'table' AND target = 'upkeep_asks'`;
    assert.deepEqual([await spaceRow(key), asks?.due, asks?.horizon, asks?.at.getTime()], [null, true, ending, at], 'asked at the end\'s transaction, due at its instant');
    assert.ok(await runner(t).pass() > 0, 'the control: served');
});

/** A table's ask of the upkeep, due before any other, its horizon older than every snapshot. */
const askedTable = (table: string) => s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon, available_at) VALUES ('table', ${table}, 0, '2000-01-01T00:00:00Z')
    ON CONFLICT (kind, target) DO UPDATE SET asked = core.upkeep_asks.asked + 1, available_at = excluded.available_at`;

/** An index asked of a round, due before any other, its horizon older than every snapshot. */
const askedIndex = (index: string) => s.sql`INSERT INTO core.upkeep_asks (kind, target, served, horizon, available_at) VALUES ('index', ${index}, 1, 0, '2000-01-01T00:00:00Z')
    ON CONFLICT (kind, target) DO UPDATE SET asked = core.upkeep_asks.asked + 1, served = core.upkeep_asks.served + 1, available_at = excluded.available_at`;

/** The row of a table's ask, or of an index's: whether it waits, what put it off last, and whether a lease holds it; none once an index is rebuilt. */
async function rowOf(kind: 'table' | 'index', target: string) {
    const [row] = await s.sql<Array<{ due: boolean; failure: string | null; attempts: number; leased: boolean; expires: Date | null }>>`SELECT
        asked > served OR kind = 'index' AS due, last_failure AS failure, attempts, lease_id IS NOT NULL AS leased, lease_expires_at AS expires
        FROM core.upkeep_asks WHERE kind = ${kind} AND target = ${target}`;
    return row ?? null;
}
const tableRow = async (table: string) => (await rowOf('table', table))!;

// @lesson -- red with the upkeep's own connection given no bound on its locks (upkeepRunner.ts, UPKEEP_STATEMENTS, lockTimeoutMs): its
// VACUUM waited on the lock another session held, the connection held with it up to its run's bound, fifteen minutes; red with a put-off
// that writes no line (upkeepRunner.ts, work_put_off): the target put off for minutes, and nothing said so.
test('on its own connection the upkeep waits for a lock another holds no longer than its lock bound: the target put off, lock_held, and served once the lock goes', { timeout: 60_000 }, async (t) => {
    await askedTable('apps');
    const letGo = await held(t, s.sql, (q) => q`LOCK TABLE core.apps IN SHARE UPDATE EXCLUSIVE MODE`);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const maintenance = connectMaintenance({ url: url.toString(), max: 1 });
    t.after(() => maintenance.close());
    let clock = Date.now();
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    const upkeep = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, maintenance, now: () => clock, logger });
    t.after(() => upkeep.close());
    const started = performance.now();
    const passing = upkeep.pass();
    const ended = await within(passing.then(() => 'ended'), 4 * UPKEEP_LOCK_MS, 'waiting');
    assert.equal(ended, 'ended', 'the pass ended within its lock bound');
    assert.ok(performance.now() - started >= UPKEEP_LOCK_MS, 'the VACUUM waited for the lock its bound');
    assert.deepEqual([(await tableRow('apps')).due, (await tableRow('apps')).failure, (await tableRow('apps')).leased], [true, 'lock_held', false]);
    assert.deepEqual(lines.map(({ timestamp, ...line }) => { void timestamp; return line; }), [{ severity: 'WARNING', message: 'work_put_off', work: 'upkeep_table',
        reason: 'lock_held', codeClass: 'none', attempts: 1, pauseMs: UPKEEP_LOCK_MS }], 'one line, its work, its reason, its attempt and its pause: nothing of the table');
    await letGo();
    clock += 10 * 60_000;
    assert.ok(await upkeep.pass() >= 1, 'served once the lock went');
    assert.equal((await tableRow('apps')).due, false);
});

/** The statement's and the lock's bounds a session holds, in milliseconds, as the server reads them. */
async function boundsOf(db: DatabaseHandle['db']): Promise<{ readonly statement: string; readonly lock: string }> {
    const [row] = await db.execute<{ statement: string; lock: string }>(sql`SELECT
        (SELECT setting FROM pg_catalog.pg_settings WHERE name = 'statement_timeout') AS statement,
        (SELECT setting FROM pg_catalog.pg_settings WHERE name = 'lock_timeout') AS lock`);
    return { statement: row!.statement, lock: row!.lock };
}

// @lesson -- red with the upkeep's bounds set nowhere but at its connection's start, or its lock's alone set before each run
// (repositories/upkeep.ts, boundMaintenance; upkeepRunner.ts, passOnce): each run sets its statement's and its lock's bounds on the session
// it runs on, which a pooler hands on holding the pool's values whatever the client asked at its start; red with an index's rebuild given a
// run's bounds (UPKEEP_REBUILD), which a table of some size outlasts at every run.
test('the upkeep sets its own bounds on its session before each run, whatever the session held: its run under its statement\'s and its lock\'s', async (t) => {
    await askedTable('apps');
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const maintenance = connectMaintenance({ url: url.toString(), max: 1 });
    t.after(() => maintenance.close());
    // The pool's values on the session, as a pooler hands on one another client left (deploy/kubernetes/pooler.ini).
    await maintenance.db.execute(sql`SELECT pg_catalog.set_config('statement_timeout', ${String(STATEMENT_POLICY.statementTimeoutMs)}, false),
        pg_catalog.set_config('lock_timeout', '0', false)`);
    assert.deepEqual(await boundsOf(maintenance.db), { statement: String(STATEMENT_POLICY.statementTimeoutMs), lock: '0' });
    const upkeep = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, maintenance });
    t.after(() => upkeep.close());
    assert.ok(await upkeep.pass() >= 1, 'its run served');
    assert.deepEqual(await boundsOf(maintenance.db), { statement: String(UPKEEP_RUN_MS), lock: String(UPKEEP_LOCK_MS) });
    // An index's rebuild, cut by no bound of its run, which would leave another beside it, and waiting a run's for what begins after it.
    await askedIndex('apps_pk');
    assert.equal(await upkeep.pass(), 1, 'its rebuild served');
    assert.deepEqual(await boundsOf(maintenance.db), { statement: '0', lock: String(UPKEEP_RUN_MS) });
});

// @lesson -- red with an index claimed with the asks its first claim read (upkeep.ts, claimUpkeep, run_asked), as a table is, whose vacuum waits for their snapshots: its rebuild,
// which reads the rows that are there as it begins, served the first alone, and ran once more for each round that had asked it before it began; and red with its row kept once it is
// rebuilt, or gone where a round asked it meanwhile (endUpkeep).
test('one rebuild of an index serves every round that asked it before it began, those since a run was put off among them; one that asks it while it runs leaves it due', WAITS, async (t) => {
    const letGo = await held(t, s.sql, (q) => q`LOCK TABLE core.api_keys IN SHARE UPDATE EXCLUSIVE MODE`);
    await askedIndex('api_keys_pk');
    const first = await claimed('api_keys_pk');
    assert.deepEqual([first.kind, first.asked], ['index', 1], 'the control: an index, asked once');
    const rebuilds = watched(s.db);
    let looked = 0;
    const clock = t.mock.method(performance, 'now', () => (looked += 1) * 60_000);
    assert.equal(await runUpkeep(rebuilds.db, first), 'snapshot_held', 'the control: put off past its wait for what holds its table');
    clock.mock.restore();
    await releaseUpkeep(s.db, first, 'snapshot_held', Date.now() - 600_000);
    await askedIndex('api_keys_pk');
    await askedIndex('api_keys_pk');
    await letGo();
    const second = await claimed('api_keys_pk');
    assert.equal(second.asked, 3, 'all three, one run');
    await askedIndex('api_keys_pk');
    assert.equal(await runUpkeep(rebuilds.db, second), 'served');
    await endUpkeep(s.db, second, Date.now());
    assert.deepEqual([rebuilds.sent.filter((word) => word === 'REINDEX').length, (await rowOf('index', 'api_keys_pk'))?.due], [1, true], 'rebuilt once, and due for the one since');
    const third = await claimed('api_keys_pk');
    assert.equal(await runUpkeep(rebuilds.db, third), 'served');
    await endUpkeep(s.db, third, Date.now());
    assert.deepEqual([rebuilds.sent.filter((word) => word === 'REINDEX').length, await rowOf('index', 'api_keys_pk')], [2, null], 'its row gone with its rebuild');
});

/** What the lessons before left waiting, served. */
const noneWaits = () => s.sql`WITH gone AS (DELETE FROM core.upkeep_asks WHERE kind = 'index')
    UPDATE core.upkeep_asks SET served = asked, lease_id = NULL, lease_expires_at = NULL, run_asked = NULL, run_horizon = NULL WHERE kind <> 'index'`;

// @lesson -- red with an index claimed while a runner holds another's (upkeep.ts, claimUpkeep, 'index'): of two rebuilds of one table at once Postgres ends the one it finds waiting as a
// deadlock, its index left beside; red with that read off the claim's own snapshot, which two runners that claim at once share; and red with the next instant due read as the
// index's own (nextUpkeepDue): the runner that may not claim it was woken for it without end.
test('of the indexes one is claimed at a time, by however many runners at once, and the others are due at its lease\'s end; what is no index is claimed meanwhile', WAITS, async () => {
    const at = Date.now();
    await noneWaits();
    for (const index of ['audit_logs_pk', 'cluster_members_pk', 'projects_pk', 'users_pk']) await askedIndex(index);
    const claims = (await Promise.all([1, 2, 3, 4].map(() => claimUpkeep(s.db, at, randomUUID(), 60_000)))).filter((claim) => claim !== null);
    assert.deepEqual(claims.map((claim) => [claim.kind, claim.target]), [['index', 'audit_logs_pk']], 'one of the four, whoever asks');
    assert.equal(await nextUpkeepDue(s.db), at + 60_000, 'the others due at its lease\'s end');
    await askedTable('apps');
    const table = await claimUpkeep(s.db, at, randomUUID(), 60_000);
    assert.deepEqual([table?.kind, table?.target], ['table', 'apps'], 'a table claimed meanwhile');
    await endUpkeep(s.db, table!, at);
    await endUpkeep(s.db, claims[0]!, at);
    const second = await claimUpkeep(s.db, at, randomUUID(), 1_000);
    assert.equal(second?.target, 'cluster_members_pk', 'the next, once the first has ended');
    assert.equal(await claimUpkeep(s.db, at, randomUUID(), 1_000), null);
    assert.equal((await claimUpkeep(s.db, at + 1_001, randomUUID(), 1_000))?.target, 'cluster_members_pk', 'a runner gone: taken over at its lease\'s end');
    await noneWaits();
});

// @lesson -- red with the indexes' rows read and not locked (upkeep.ts, claimUpkeep, FOR UPDATE): a runner that claimed while another's claim was not committed read no lease there, and
// took a second index.
test('of two runners that claim an index at once the second waits for the first\'s claim, and takes none', WAITS, async (t) => {
    const at = Date.now();
    await noneWaits();
    for (const index of ['audit_logs_pk', 'cluster_members_pk']) await askedIndex(index);
    let claimedFirst!: (claim: UpkeepClaim | null) => void;
    const first = new Promise<UpkeepClaim | null>((resolve) => { claimedFirst = resolve; });
    let commit!: () => void;
    const committed = new Promise<void>((resolve) => { commit = resolve; });
    const claiming = s.db.transaction(async (tx) => {
        claimedFirst(await claimUpkeep(tx, at, randomUUID(), 60_000));
        await committed;
    });
    assert.equal((await first)?.target, 'audit_logs_pk');
    const second = claimUpkeep(s.db, at, randomUUID(), 60_000);
    await lockWaits(t, s, 1, 'the second claim, on the first\'s', second);
    commit();
    await claiming;
    assert.equal(await second, null);
    await noneWaits();
});

// @lesson -- red with an index whose table somebody was at as what a rebuild cut short left there was to go counted served, or its failure thrown (upkeep.ts, runUpkeep, leftover_held):
// put off for its pause, as a lock held is, and both done at the next.
test('an index whose table is not still as what a rebuild cut short left is to go is put off, lock_held, and rebuilt with that gone at the next', WAITS, async (t) => {
    await noneWaits();
    await s.sql.unsafe('CREATE INDEX project_admins_pk_ccnew ON core.project_admins (project_id)');
    await s.sql`UPDATE pg_catalog.pg_index SET indisvalid = false WHERE indexrelid = 'core.project_admins_pk_ccnew'::pg_catalog.regclass`;
    await askedIndex('project_admins_pk');
    const names = async () => (await s.sql<Array<{ name: string }>>`SELECT relname AS name FROM pg_catalog.pg_class WHERE relname LIKE 'project_admins_pk%' ORDER BY 1`).map((row) => row.name);
    // A reader come once the rebuild has read whom to wait for.
    let letGo!: () => Promise<void>;
    const client = answersHeld(s.db, 'AS "others"', async () => { letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.project_admins LIMIT 1`); });
    const upkeep = createUpkeepRunner({ database: { db: client } as DatabaseHandle });
    t.after(() => upkeep.close());
    assert.equal(await upkeep.pass(), 0);
    assert.deepEqual([(await rowOf('index', 'project_admins_pk'))?.failure, await names()], ['lock_held', ['project_admins_pk', 'project_admins_pk_ccnew']]);
    await letGo();
    await s.sql`UPDATE core.upkeep_asks SET available_at = '2000-01-01T00:00:00Z' WHERE target = 'project_admins_pk'`;
    assert.equal(await runner(t).pass(), 1);
    assert.deepEqual([await rowOf('index', 'project_admins_pk'), await names()], [null, ['project_admins_pk']]);
});

// @lesson -- red with the upkeep's connection ended at the driver's lifetime (process/settings.ts, connectMaintenance; packages/db,
// ageless): a run's statements stay on the one session that holds its bounds, however long its connection has lived.
test('the upkeep\'s connection is never ended for its age: past the driver\'s longest lifetime its statements go on the session that holds its bounds', async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const maintenance = connectMaintenance({ url: url.toString(), max: 1 });
    t.after(() => maintenance.close());
    const backend = async () => (await maintenance.db.execute<{ pid: number }>(sql`SELECT pg_catalog.pg_backend_pid() AS pid`))[0]!.pid;
    // The driver opens a connection on a timer of no delay (postgres 3.4.9, src/connection.js, reconnect), fired here turn by turn until it
    // answers; its lifetime armed on the clock its start found, half an hour to an hour (src/index.js, max_lifetime), passed at once.
    let first: number | undefined;
    void backend().then((pid) => { first = pid; });
    for (const until = performance.now() + 10_000; first === undefined && performance.now() < until;) {
        t.mock.timers.tick(0);
        await new Promise((resolve) => { setImmediate(resolve); });
    }
    assert.ok(first !== undefined, 'its connection opened');
    t.mock.timers.tick(60 * 60_000);
    t.mock.timers.reset();
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    assert.equal(await backend(), first, 'the session it had');
});

// @lesson -- red with the upkeep's bounds set on whatever connection runs it (upkeepRunner.ts, passOnce): given none of its own, it runs on
// the pool's and leaves that session the pool's bounds, never its run's own.
test('given no connection of its own the upkeep runs on the pool\'s, and leaves its session the pool\'s bounds', async (t) => {
    await askedTable('apps');
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const handle = connectDatabase(url.toString(), { max: 1 });
    t.after(() => handle.close());
    const before = await boundsOf(handle.db);
    const upkeep = createUpkeepRunner({ database: handle });
    t.after(() => upkeep.close());
    assert.ok(await upkeep.pass() >= 1, 'its run served');
    assert.deepEqual(await boundsOf(handle.db), before);
    assert.notEqual(before.statement, String(UPKEEP_RUN_MS));
});

/** A timer of the lesson's own: what is armed, with its delay, fired when the lesson fires it. */
function lessonTimer() {
    const armed = new Map<number, { readonly ms: number; readonly fire: () => void }>();
    let next = 0;
    return {
        armed,
        timer: (ms: number, fire: () => void) => {
            const id = next++;
            armed.set(id, { ms, fire });
            return () => { armed.delete(id); };
        },
        fire: () => {
            const firing = [...armed.values()];
            armed.clear();
            for (const one of firing) one.fire();
        },
    };
}

/** A promise and what resolves it. */
function signal(): { readonly at: Promise<void>; readonly tell: () => void } {
    let tell!: () => void;
    const at = new Promise<void>((resolve) => { tell = resolve; });
    return { at, tell };
}

/** How long a lease holds a target from its claim or its renewal: a period of the pool's bound, the renewal's own bound, the clocks' margin. */
const LEASE_MS = 2 * STATEMENT_POLICY.statementTimeoutMs! + INGEST_JOB_LEASE_MARGIN_MS;

// @lesson -- red with the lease left unrenewed while a run lasts (upkeepRunner.ts, renewing): another runner took the target past the
// claim's lease and ran it beside the first; and red with a renewal that found its lease taken armed again (renewing, held): it renewed,
// every period to the run's end, a lease another runner held.
test('a run longer than its lease keeps its target: the lease renewed on the pool every period of the pool\'s bound, another runner\'s claim finding nothing; a renewal that finds its lease taken renews no more', WAITS, async (t) => {
    await runner(t).pass();
    await askedTable('apps');
    const gate = signal();
    t.after(() => gate.tell());
    let reached = signal();
    const lesson = lessonTimer();
    let clock = Date.now();
    const renewals = signal();
    const pool = answersHeld(s.db, 'RETURNING 1 AS held', async () => { renewals.tell(); });
    const maintenance = answersHeld(s.db, 'VACUUM', async () => { reached.tell(); await gate.at; });
    const upkeep = createUpkeepRunner({ database: { db: pool } as DatabaseHandle, maintenance: { db: maintenance } as DatabaseHandle, now: () => clock, timer: lesson.timer });
    t.after(() => upkeep.close());
    const claimedAt = clock;
    const passing = upkeep.pass();
    await reached.at;
    assert.deepEqual([...lesson.armed.values()].map((a) => a.ms), [STATEMENT_POLICY.statementTimeoutMs], 'one renewal armed, a period of the pool\'s bound');
    assert.equal((await tableRow('apps')).expires?.getTime(), claimedAt + LEASE_MS, 'claimed for its lease');
    clock = claimedAt + STATEMENT_POLICY.statementTimeoutMs!;
    lesson.fire();
    await renewals.at;
    assert.equal((await tableRow('apps')).expires?.getTime(), clock + LEASE_MS, 'renewed for its lease from the renewal');
    assert.equal(await claimUpkeep(s.db, claimedAt + LEASE_MS, randomUUID(), 1_000), null, 'another runner, past the claim\'s lease, takes nothing');
    gate.tell();
    assert.equal(await passing, 1, 'served by the runner that held it');
    assert.deepEqual([(await tableRow('apps')).due, (await tableRow('apps')).leased], [false, false]);
    // A second run, its lease taken by another past its end: its renewal finds it taken, and arms no other.
    await askedTable('apps');
    const gate2 = signal();
    t.after(() => gate2.tell());
    reached = signal();
    const held2 = answersHeld(s.db, 'VACUUM', async () => { reached.tell(); await gate2.at; });
    const renewed2 = signal();
    const pool2 = answersHeld(s.db, 'RETURNING 1 AS held', async () => { renewed2.tell(); });
    const lesson2 = lessonTimer();
    clock = Date.now();
    const second = createUpkeepRunner({ database: { db: pool2 } as DatabaseHandle, maintenance: { db: held2 } as DatabaseHandle, now: () => clock, timer: lesson2.timer });
    t.after(() => second.close());
    const passing2 = second.pass();
    await reached.at;
    const other = await claimUpkeep(s.db, clock + LEASE_MS, randomUUID(), 60_000);
    assert.equal(other?.target, 'apps', 'the control: another runner took it past its lease');
    lesson2.fire();
    await renewed2.at;
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(lesson2.armed.size, 0, 'no renewal armed after one that found its lease taken');
    gate2.tell();
    await passing2;
    assert.deepEqual([(await tableRow('apps')).due, (await tableRow('apps')).leased], [true, true], 'the other\'s, untouched by the first one\'s end');
    await endUpkeep(s.db, other!, Date.now());
    assert.equal((await tableRow('apps')).due, false);
});

// @lesson -- red with a renewal that failed left unsent again (upkeepRunner.ts, renewing, its catch): the lease ran out under a run whose
// renewal met a client gone once; and red with a renewal answered once its run had ended arming another (renewing, ended): a timer left
// armed past the run, renewing at every period a lease its runner had let go, after the runner closed.
test('a renewal that fails is sent again at the next period; one answered once its run has ended arms no other', WAITS, async (t) => {
    await runner(t).pass();
    await askedTable('apps');
    const gate = signal();
    t.after(() => gate.tell());
    const reached = signal();
    const answered = signal();
    const holdAnswer = signal();
    t.after(() => holdAnswer.tell());
    const lesson = lessonTimer();
    const next = { fail: false };
    let hold = false;
    const pool = answersHeld(failingOnce(s.db, 'execute', next), 'RETURNING 1 AS held', async () => {
        if (!hold) return;
        answered.tell();
        await holdAnswer.at;
    });
    const upkeep = createUpkeepRunner({ database: { db: pool } as DatabaseHandle, maintenance: { db: answersHeld(s.db, 'VACUUM', async () => { reached.tell(); await gate.at; }) } as DatabaseHandle,
        timer: lesson.timer });
    t.after(() => upkeep.close());
    const passing = upkeep.pass();
    await reached.at;
    next.fail = true;
    lesson.fire();
    for (const until = Date.now() + 5_000; lesson.armed.size === 0 && Date.now() < until;) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual([next.fail, lesson.armed.size], [false, 1], 'the renewal failed, and the next one armed');
    hold = true;
    lesson.fire();
    await answered.at;
    gate.tell();
    await new Promise((resolve) => setTimeout(resolve, 50));
    holdAnswer.tell();
    assert.equal(await passing, 1, 'served');
    assert.equal(lesson.armed.size, 0, 'no renewal armed once the run ended');
});

// @lesson -- red with a lease as long as five runs' bounds (upkeepRunner.ts, UPKEEP_LEASE_MS): a runner gone kept its target from every
// other for seventy-five minutes, where the lease, a period, a statement's bound and the clocks' margin, lets another take it at its end.
test('a runner gone leaves its target to another once its short lease ends: none before, taken and served at its end', WAITS, async (t) => {
    await runner(t).pass();
    await askedTable('apps');
    const gate = signal();
    t.after(() => gate.tell());
    const reached = signal();
    const gone = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, maintenance: { db: answersHeld(s.db, 'VACUUM', async () => { reached.tell(); await gate.at; }) } as DatabaseHandle,
        now: () => claimedAt, timer: lessonTimer().timer });
    t.after(() => gone.close());
    const claimedAt = Date.now();
    const passing = gone.pass();
    await reached.at;
    assert.equal(await claimUpkeep(s.db, claimedAt + LEASE_MS - 1, randomUUID(), 60_000), null, 'nothing taken within its lease');
    const taken = await claimUpkeep(s.db, claimedAt + LEASE_MS, randomUUID(), 60_000);
    assert.equal(taken?.target, 'apps', 'taken at its lease\'s end');
    gate.tell();
    await passing;
    assert.deepEqual([(await tableRow('apps')).due, (await tableRow('apps')).leased], [true, true], 'the gone runner\'s end wrote nothing');
    await endUpkeep(s.db, taken!, Date.now());
    assert.deepEqual([(await tableRow('apps')).due, (await tableRow('apps')).leased], [false, false], 'served by the one that took it');
});

// The upkeep's work runs on its own connection: its rebuild and its vacuum there, none on the pool, which takes its claims and its ends.
test('the upkeep\'s rebuild and vacuum run on the connection it is given, its claims and its ends on the pool', WAITS, async (t) => {
    const w = await stageWorld(s);
    const doc = await staged(w, GONE, `TEST ${GONE} signed the register of the yard.`);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: doc }), { erased: true });
    const [pool, own] = [watched(s.db), watched(s.db)];
    const upkeep = createUpkeepRunner({ database: { db: pool.db } as DatabaseHandle, maintenance: { db: own.db } as DatabaseHandle });
    t.after(() => upkeep.close());
    assert.ok(await upkeep.pass() > 0);
    assert.deepEqual(['REINDEX', 'VACUUM'].map((word) => [own.sent.includes(word), pool.sent.includes(word)]), [[true, false], [true, false]]);
    assert.ok(pool.sent.includes('UPDATE') && pool.sent.includes('WITH') && !own.sent.includes('UPDATE'), 'its claims and its ends on the pool');
});

// @lesson -- red with a target asked again during its run keeping the instant it was first due (upkeep.ts, endUpkeep, available_at): a
// Space asked during each of its runs is claimed again before every target due before its runs end -- another Space's, a root's, and
// a Space asked while it ran --; and red with that instant its claim's: the Space asked while it ran waits for one more of its runs.
test('a target asked again during its run is due again at its end, behind every target due before: a Space asked during each of its runs, and a root during its own, leave each target due its turn, one asked while the Space ran among them', WAITS, async (t) => {
    await runner(t).pass();
    const busy = await askedSpace();
    const other = await askedSpace();
    const root: UpkeepAsked = { roots: ['apps'], spaces: [] };
    const askRoot = () => s.db.transaction((tx) => askUpkeep(tx, root));
    await askRoot();
    // Due before any other ask, in this order: the busy Space, the other Space, the root.
    await s.sql`UPDATE core.upkeep_asks SET available_at = '2000-01-01T00:00:01Z' WHERE kind = 'space' AND target = ${other.key}`;
    await s.sql`UPDATE core.upkeep_asks SET available_at = '2000-01-01T00:00:02Z' WHERE kind = 'root' AND target = 'apps'`;
    const named = new Map([[busy.key, 'busy'], [other.key, 'other'], ['apps', 'root'], ['upkeep_asks', 'asks']]);
    const order: string[] = [];
    let at = Date.now();
    for (let claim = await claimUpkeep(s.db, at, randomUUID(), 60_000); claim !== null; claim = await claimUpkeep(s.db, at, randomUUID(), 60_000)) {
        const name = named.get(claim.target) ?? `${claim.kind}:${claim.target}`;
        order.push(name);
        const runs = order.filter((one) => one === name).length;
        // Asked again while it runs, as a deletion that commits meanwhile asks it: the busy Space during its first two runs, the root during its
        // first; and during the busy Space's first run, a Space asked for the first time, due between that run's claim and its end.
        if (name === 'busy' && runs <= 2) await busy.again();
        if (name === 'root' && runs === 1) await askRoot();
        if (name === 'busy' && runs === 1) {
            const late = await askedSpace();
            named.set(late.key, 'late');
            await s.sql`UPDATE core.upkeep_asks SET available_at = ${new Date(at).toISOString()}::timestamptz + interval '500 microseconds'
                WHERE kind = 'space' AND target = ${late.key}`;
        }
        at += 1;
        await endUpkeep(s.db, claim, at);
        assert.ok(order.length <= 11, `claims bounded by the asks: ${order.join(' ')}`);
    }
    // The asks' own table, asked at each end where a Space's row went, due at the first such end since its last run: the other's, the busy one's.
    assert.deepEqual(order, ['busy', 'other', 'root', 'late', 'busy', 'asks', 'root', 'busy', 'asks'], 'each target due took its turn, the busy one behind those due before its runs ended');
});
