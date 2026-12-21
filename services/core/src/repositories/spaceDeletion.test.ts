// A Space marked deleted and then deleted by the worker (deletions.ts, purgeSpaceStep; worker/deletionRunner.ts): every row of it in
// every table of core that names a Space goes, in steps each committed, a document or a table's batch a step, leaves first, its partitions
// dropped at its last; the project's other Space keeps every row of its own; a Space not marked is never taken, nor one marked before
// DELETION_KEPT_MS has passed, which a search whose facts came before the mark still reads, the runner's timer armed for it; a step that
// fails puts its mark off on its row, the steps before it kept; a name whose last value goes with it is kept first, the masker a double, and
// waited for where it does not answer. The documents are written by the route's statement and the stages.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { connectDatabase, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { MAX_ERASURE_IDENTITIES, type ErasureKeepAnswer, type ErasureKeepPartRequest, type ErasureKeepRequest } from '../../../../packages/masker-wire/src/index.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { lexiconOfSpace, recordVectorsOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { RECORDS_CALLER } from '../ingest/document/records.ts';
import { SCHEMA_CALLER } from '../ingest/document/schemaStep.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { classesDouble } from '../masker/testing/classesDouble.ts';
import { everyKept, KEEPS, keptBy, keptRow, UNTOLD, type KeepAsked } from '../masker/testing/untold.ts';
import { createDeletionRunner, END_USER_KEPT_MS } from '../worker/deletionRunner.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { DeletionFailure, deletedRow, DELETION_KEPT_MS, earliestDue, nextDeletionDue, purgeDeletedSpace, purgeSpaceStep, PurgeStepFailure, putOffPurge, SPACE_ROWS, type PurgeStep } from './deletions.ts';
import { ERASURE_PAUSE_MS } from '../worker/erasureRunner.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { BOOK_ATTEMPTS, checkKept, type KeepNames, type KeptChecked } from './erasureMaterial.ts';
import { eraseIdentities } from './identityClasses.ts';
import { erasureMarkHeld } from './sealedIngestFacts.ts';
import { TEST_CHANGE_OWNERS } from './testing/changeOwners.ts';
import { blobUnder } from './testing/maskedJob.ts';
import { aheadOf, failingOnce, held, soon, wakes } from './testing/held.ts';
import { searchPassages, type PassageSearch } from './passageSearch.ts';
import { dayAt } from './storeReads.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { statementLog } from './testing/statementLog.ts';
import {
    laterDoubles, laterPorts, lockWaits, reachedBy, receive, relayed, stageWorld, threadOf, throughStages, vectorOf, WAITS, type LaterDoubles, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const PERSON = `[PERSON_${'c3'.repeat(8)}]`;

/** A document of the world's Space through its three stages: its passages, records, words, vectors, writes and dictionaries. */
async function staged(w: StageWorld, content: string): Promise<void> {
    const doubles = laterDoubles([PERSON]);
    const written = await receive(s, w, { content });
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the control: its third stage committed');
}

/** The rows that name the Space in every table of core with a Space's column, by table, and whether its two partitions are there. */
async function rowsOfSpace(projectId: string, clusterId: string): Promise<Record<string, number | boolean>> {
    const tables = await s.sql<Array<{ table_name: string; column_name: string }>>`SELECT c.table_name, c.column_name FROM information_schema.columns c
        JOIN pg_catalog.pg_class k ON k.relname = c.table_name JOIN pg_catalog.pg_namespace n ON n.oid = k.relnamespace AND n.nspname = 'core'
        WHERE c.table_schema = 'core' AND c.column_name IN ('cluster_id', 'audience_space', 'space_id') AND k.relkind IN ('r', 'p') AND NOT k.relispartition
        ORDER BY 1, 2`;
    const counted: Record<string, number | boolean> = {};
    for (const { table_name: table, column_name: column } of tables) {
        const [{ n }] = await s.sql.unsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM core.${table} WHERE project_id = $1::text AND ${column} = $2::text`,
            [projectId, clusterId]);
        if (n > 0) counted[`${table}.${column}`] = n;
    }
    const key = spaceKeyOf(projectId, clusterId);
    const [{ lexicon, vectors }] = await s.sql<Array<{ lexicon: boolean; vectors: boolean }>>`SELECT
        pg_catalog.to_regclass(${`core.${lexiconOfSpace(key).partition}`}) IS NOT NULL AS lexicon,
        pg_catalog.to_regclass(${`core.${recordVectorsOfSpace(key).partition}`}) IS NOT NULL AS vectors`;
    return { ...counted, lexicon, vectors };
}

test('a Space marked deleted is deleted by the worker with every row of it and its partitions; the project\'s other Space keeps every row', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const other: StageWorld = { ...w, clusterId: 'kept' };
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, 'kept', 'Kept')`;
    for (const world of [w, other]) await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, ${world.clusterId}, ${w.writer}, ${w.owner}) ON CONFLICT DO NOTHING`;
    await staged(w, `TEST ${PERSON} signed the lease of the depot.`);
    await staged(other, `TEST ${PERSON} renewed the lease of the yard.`);
    const before = await rowsOfSpace(w.projectId, w.clusterId);
    const keptRows = await rowsOfSpace(w.projectId, 'kept');
    t.diagnostic(`the deleted Space's rows before: ${JSON.stringify(before)}`);
    for (const table of ['documents.cluster_id', 'memories.cluster_id', 'tier3_namespaces.cluster_id', 'family_tier3_dictionaries.cluster_id', 'memory_ids.cluster_id']) {
        assert.ok((before[table] as number) > 0, `the control: ${table} holds the Space`);
    }
    assert.deepEqual([before.lexicon, before.vectors], [true, true], 'the control: its partitions there');
    const writes = (await s.sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`).map((r) => r.ns);
    const derived = async () => (await s.sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND cardinality(sources) > 0
        ORDER BY ns`).map((r) => r.ns);
    const kept = (await s.sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND cluster_id = 'kept' AND cardinality(sources) > 0
        ORDER BY ns`).map((r) => r.ns);
    assert.ok(kept.length > 0 && (await derived()).length > kept.length, 'the control: derived writes in both Spaces, each naming its sources');
    assert.equal(await purgeDeletedSpace(s.db, Date.now(), INGEST_QUEUE_BATCH, KEEPS), null, 'a Space not marked is not taken');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const told: string[] = [];
    const masker = { ...UNTOLD, async erasureForget(request: { readonly workspace: string }) { told.push(request.workspace); return { sessions: 0 }; } };
    const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: () => Date.now() + DELETION_KEPT_MS + 1_000 });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 1, 'one Space deleted');
    assert.deepEqual(told, [], 'its documents gone, the masker told nothing more: its deletion\'s request told it');
    assert.deepEqual(await rowsOfSpace(w.projectId, w.clusterId), { lexicon: false, vectors: false }, 'no row names it, and its partitions are dropped');
    assert.deepEqual(await rowsOfSpace(w.projectId, 'kept'), keptRows, 'the other Space keeps every row');
    const naming = await s.sql`SELECT ns FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND (ns = ANY(${writes}) OR sources && ${writes}::text[])`;
    assert.equal(naming.length, 0, 'no write of the project, in any Space, is one of its writes or names one among its sources');
    assert.deepEqual(await derived(), kept, 'the other Space\'s derived writes kept');
    assert.equal(await runner.pass(), 0, 'nothing left to delete');
});

/** The Space marked deleted at a whole millisecond of the database's clock: the mark's instant, epoch milliseconds. */
async function marked(w: StageWorld): Promise<number> {
    const [{ at }] = await s.sql<Array<{ at: number }>>`UPDATE core.clusters SET deleted_at = pg_catalog.date_trunc('milliseconds', pg_catalog.now())
        WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} RETURNING (pg_catalog.date_part('epoch', deleted_at) * 1000)::pg_catalog.float8 AS at`;
    return at;
}

// @lesson -- red with a Space deleted by the worker as soon as it is marked (deletions.ts, purgeDeletedSpace, DELETION_KEPT_MS): a search
// whose facts found the Space live before the mark named its partition once the worker had dropped it, and failed, no such relation.
test('a Space marked deleted keeps its rows and its partitions while a reader that found it live may read it: a search whose facts came before the mark reads it after, and the worker deletes it once DELETION_KEPT_MS has passed', WAITS, async (t) => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the heron depot.`);
    const search: PassageSearch = { reader: { kind: 'subject', subject: w.writer }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] }, question: 'heron depot',
        vector: vectorOf('heron depot'), embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: dayAt(Date.now()) };
    assert.ok((await searchPassages(s.db, search)).length > 0, 'the control: the search reads it');
    const at = await marked(w);
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => at + 1_000 });
    t.after(() => runner.close());
    const purged = await runner.pass();
    assert.ok((await searchPassages(s.db, search)).length > 0, 'the search whose facts came before the mark reads it, as it was');
    assert.equal(purged, 0, 'the runner woken at the mark\'s commit deleted nothing');
    assert.equal(await purgeDeletedSpace(s.db, at + DELETION_KEPT_MS - 1, INGEST_QUEUE_BATCH, KEEPS), null, 'not due a millisecond before');
    assert.deepEqual(await purgeDeletedSpace(s.db, at + DELETION_KEPT_MS, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId }, 'due once DELETION_KEPT_MS has passed');
});

// @lesson -- red with the runner arming no timer at its pass's end (worker/deletionRunner.ts, arm): a Space marked deleted, not due when the
// mark's commit woke the runner, stayed until another deletion or the worker's start woke it.
test('the runner woken before a mark is due arms its timer for it, and deletes the Space once due, woken by nothing else', WAITS, async (t) => {
    const w = await stageWorld(s);
    const at = await marked(w);
    // Its clock 50 milliseconds short of the mark's due instant, moving with the wall's.
    const offset = at + DELETION_KEPT_MS - 50 - Date.now();
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => Date.now() + offset });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 0, 'not due when woken');
    const left = async () => (await s.sql`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId}`).length;
    for (const end = Date.now() + 10_000; await left() > 0 && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(await left(), 0, 'deleted by the pass its timer woke');
});

// @lesson -- red with a step's failure ending the runner's pass (worker/deletionRunner.ts, passOnce; deletions.ts, putOffPurge): one Space
// that could not be deleted held up every mark after it, of every project, at every pass; red with a put-off that writes no line
// (deletionRunner.ts, work_put_off): the mark put off, and nothing said so.
test('a Space whose deletion fails is put off and the marks after it are deleted; it stays marked, taken again once its pause has passed', WAITS, async (t) => {
    const [stuck, next] = [await stageWorld(s), await stageWorld(s)];
    await s.sql`UPDATE core.clusters SET deleted_at = now() - interval '1 second' WHERE project_id = ${stuck.projectId}`;
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${next.projectId}`;
    // The older mark's delete refused, as a statement past its bound is, by a trigger of the lesson's own.
    await s.sql.unsafe(`CREATE FUNCTION core.lesson_stuck() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF OLD.project_id = '${stuck.projectId}' THEN RAISE EXCEPTION 'past its bound' USING ERRCODE = '57014'; END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_stuck BEFORE DELETE ON core.clusters FOR EACH ROW EXECUTE FUNCTION core.lesson_stuck()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER IF EXISTS lesson_stuck ON core.clusters; DROP FUNCTION IF EXISTS core.lesson_stuck()'));
    let clock = Date.now() + DELETION_KEPT_MS + 1_000;
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock, logger });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 1, 'the mark after it deleted');
    assert.deepEqual(lines.map(({ timestamp, ...line }) => { void timestamp; return line; }), [{ severity: 'WARNING', message: 'work_put_off', work: 'space_deletion',
        reason: 'statement_bound', codeClass: '57', attempts: 1, pauseMs: 5_000 }], 'one line, its work, its reason, its code\'s class, its attempt and its pause: nothing of the Space');
    const left = await s.sql<Array<{ project_id: string }>>`SELECT project_id FROM core.clusters WHERE project_id IN (${stuck.projectId}, ${next.projectId})`;
    assert.deepEqual(left.map((r) => r.project_id), [stuck.projectId], 'the failing Space still marked, the next one gone');
    await s.sql.unsafe('DROP TRIGGER lesson_stuck ON core.clusters; DROP FUNCTION core.lesson_stuck()');
    assert.equal(await runner.pass(), 0, 'not taken again before its pause has passed');
    clock += 6_000;
    assert.equal(await runner.pass(), 1, 'taken again once its pause has passed');
});

// @lesson -- red with a mark put off for its pass alone, or its pause not doubled (deletions.ts, purgeSpaceStep, purge_available_at;
// worker/deletionRunner.ts, pauseAfter): a Space whose step fails at its bound is taken again at every pass, each holding a connection.
test('a Space whose deletion keeps failing is taken again only at the end of its pause, the pause doubling at each failure in a row', WAITS, async (t) => {
    const w = await stageWorld(s);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    // Each attempt counted by a sequence, which its transaction's rollback leaves, and refused by a trigger of the lesson's own.
    await s.sql.unsafe(`CREATE SEQUENCE core.lesson_tries; CREATE FUNCTION core.lesson_tried() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF OLD.project_id = '${w.projectId}' THEN PERFORM pg_catalog.nextval('core.lesson_tries'); RAISE EXCEPTION 'past its bound' USING ERRCODE = '57014';
            END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_tried BEFORE DELETE ON core.clusters FOR EACH ROW EXECUTE FUNCTION core.lesson_tried()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER IF EXISTS lesson_tried ON core.clusters; DROP FUNCTION IF EXISTS core.lesson_tried(); DROP SEQUENCE IF EXISTS core.lesson_tries'));
    const start = Date.now() + DELETION_KEPT_MS + 1_000;
    let clock = start;
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock });
    t.after(() => runner.close());
    const tries = async () => {
        const [{ value, called }] = await s.sql<Array<{ value: number; called: boolean }>>`SELECT last_value::int AS value, is_called AS called FROM core.lesson_tries`;
        return called ? value : 0;
    };
    // Its first failure sets it aside 5 s, its second 10 s: taken at 0, not at 1, taken at 5.1, not at 12, taken at 15.2.
    const seen: number[] = [];
    for (const at of [0, 1_000, 5_100, 12_000, 15_200]) {
        clock = start + at;
        await runner.pass();
        seen.push(await tries());
    }
    assert.deepEqual(seen, [1, 1, 2, 2, 3], 'taken at the end of each pause, the second twice the first');
    await s.sql.unsafe('DROP TRIGGER lesson_tried ON core.clusters; DROP FUNCTION core.lesson_tried(); DROP SEQUENCE core.lesson_tries');
    clock = start + 60 * 60_000;
    assert.equal(await runner.pass(), 1, 'taken once it can be deleted');
});

// @lesson -- red with the runner's timer armed at once for a mark due that its pass did not take (worker/deletionRunner.ts, arm): a mark
// another runner holds has this one pass again without pause, a transaction a pass, for as long as the row is held.
test('a mark due that the runner cannot take, its row held, is looked at again after a pause, never at once', WAITS, async (t) => {
    const w = await stageWorld(s);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const holding = new Promise<void>((resolve) => { taken = resolve; });
    const hold = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId} FOR KEY SHARE`;
        taken();
        await released;
    });
    t.after(async () => {
        release();
        await hold;
    });
    await holding;
    let read = 0;
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => { read += 1; return Date.now() + DELETION_KEPT_MS + 1_000; } });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 0, 'the held mark not taken');
    const after = read;
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.ok(read - after <= 3, `no pass within half a second: the clock read ${read - after} times more`);
    release();
    await hold;
    await runner.close();
    await s.sql`DELETE FROM core.clusters WHERE project_id = ${w.projectId}`;
});

// @lesson -- red with the drop of a deleted Space's partitions waiting for their locks (space_lexicon.sql, space_lexicon_gone, NOWAIT): a
// reader of the partitions' parent held the purge's commit, and every statement of every Space naming the parent waited in line behind it.
test('a Space\'s purge whose partitions\' parent a statement holds is put off at once, 55P03, at its last step, its row and partitions kept; once the statement is gone, its partitions dropped', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the quay.`);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.passage_lexicon LIMIT 1`);
    const due = Date.now() + DELETION_KEPT_MS + 1_000;
    const refused = await soon(purgeDeletedSpace(s.db, due, INGEST_QUEUE_BATCH, KEEPS).then(() => 'purged',
        (error: unknown) => error instanceof PurgeStepFailure ? `${error.message}, ${error.failure}` : String(error)));
    assert.match(String(refused), /55P03, lock_held$/, 'put off at once, its parent held, a lock held its code');
    assert.equal((await rowsOfSpace(w.projectId, w.clusterId)).lexicon, true, 'its partitions kept');
    await letGo();
    assert.deepEqual(await purgeDeletedSpace(s.db, due, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
    assert.deepEqual(await rowsOfSpace(w.projectId, w.clusterId), { lexicon: false, vectors: false }, 'every row and both partitions gone');
});

/** A document of `w`'s Space through its three stages, its schema step creating the types named, each a visit's contract, and one record of the first. */
async function typed(w: StageWorld, content: string, names: readonly string[]): Promise<void> {
    const base = laterDoubles([]);
    const visit = (name: string) => ({
        name, standard: null, description: 'TEST A visit to a site.', fields: [{ name: 'site', type: 'string', description: 'TEST The site visited.' }],
        succession: 'each', subject: [], unit_key: [], reference: null, personal_values: [], period: null,
    });
    const record = { type: names[0], fields: { site: 'TEST the north site' }, participants: [], statement: 'TEST A site was visited.', evidence: '', passage: 1,
        event: { from: null, to: null, label: null }, attribution: [] };
    const doubles: LaterDoubles = { ...base, model: { ...base.model, model: { async completeJson(call) {
        if (call.caller.startsWith(SCHEMA_CALLER)) return { use: [], create: names.map(visit) };
        return call.caller.startsWith(RECORDS_CALLER) ? { records: [record], passages: [] } : base.model.model.completeJson(call);
    } } } };
    const written = await receive(s, w, { content });
    const three = await throughStages(s, w, written, 3, doubles);
    assert.deepEqual(await runStageThree(laterPorts(w, s.db, doubles), three), { kind: 'committed', written: 1 }, 'the control: its third stage committed its record');
}

// @lesson -- red with a Space's purge withdrawing no type (deletions.ts, spaceStep; storeErasure.ts, deleteDocuments): the survey its
// document alone created kept, its name and its document's id in the catalog, after every row of the Space is gone. @lesson -- red with
// the catalog's upkeep left unasked by the step that withdrew a type (deletions.ts, spaceStep, batchLast's 'record_types'): no vacuum takes its row's versions.
test('a Space\'s deletion withdraws each automatic type its documents leave with no user; one a record of another Space names stays', WAITS, async () => {
    const w = await stageWorld(s);
    const other: StageWorld = { ...w, clusterId: 'kept_types' };
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, ${other.clusterId}, 'Kept')`;
    for (const world of [w, other]) await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, ${world.clusterId}, ${w.writer}, ${w.owner}) ON CONFLICT DO NOTHING`;
    await typed(w, 'TEST The inspectors visited the north site in March.', ['site_visit', 'site_survey']);
    await typed(other, 'TEST The south site was visited in April.', ['site_visit']);
    const sites = async () => (await s.sql<Array<{ type_name: string }>>`SELECT type_name FROM core.record_types WHERE project_id = ${w.projectId} AND origin = 'auto'
        ORDER BY type_name`).map((t) => t.type_name);
    assert.deepEqual(await sites(), ['site_survey', 'site_visit'], 'the control: both created by the deleted Space\'s document');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const catalogAsked = async () => (await s.sql<Array<{ asked: number }>>`SELECT asked::int FROM core.upkeep_asks WHERE kind = 'root' AND target = 'record_types'`)[0]?.asked ?? 0;
    const asked = await catalogAsked();
    assert.deepEqual(await purgeDeletedSpace(s.db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, KEEPS), { projectId: w.projectId, spaceId: w.clusterId });
    assert.deepEqual(await sites(), ['site_visit'], 'the survey withdrawn; the visit, which the other Space\'s record names, kept');
    assert.equal(await catalogAsked(), asked + 1, 'the catalog\'s upkeep asked by the step that withdrew it');
});

const NAMESPACE = 'dd'.repeat(8);
const OTHER = 'ee'.repeat(8);
const TURN_NAMESPACE = 'ab'.repeat(8);

/**
 * The world's Space with a row in every table a step of its deletion takes: a document through its stages, and the tombstone of one deleted before;
 * two records of no document, and the write's namespace they name, with its dictionary, an identity seen in it and a writing of a second identity;
 * a wrap of its epoch; a source's fence; a closing grant of it; a conversation and a turn of it; and the Space's deletion counter, born with it.
 */
async function filled(w: StageWorld): Promise<void> {
    await staged(w, `TEST ${PERSON} signed the lease of the dock.`);
    await s.sql`INSERT INTO core.document_changes (project_id, cluster_id, document_id, owner_kind, owner_id, version, stage, change, changes, source, speaker, version_at)
        VALUES (${w.projectId}, ${w.clusterId}, ${`doc_${'5e'.repeat(16)}`}, 'subject', ${TEST_CHANGE_OWNERS({ kind: 'subject', id: w.writer })}, 1, 3, 'deleted', 4, 'document', 'person', now())`;
    const [{ entity }] = await s.sql<Array<{ entity: string }>>`SELECT entity_id AS entity FROM core.entity_identity WHERE project_id = ${w.projectId} LIMIT 1`;
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${OTHER}, 'name', 'PERSON', ${OTHER + '0'.repeat(48)})`;
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${NAMESPACE}, 'family', ${w.clusterId}, ${'c'.repeat(32)}, 'TEST')`;
    await s.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        VALUES (${w.projectId}, ${NAMESPACE}, 1, 1, ${w.clusterId}, ${'c'.repeat(32)}, ${Buffer.alloc(40, 7)})`;
    await s.sql`INSERT INTO core.seen_together (project_id, ns, entity_id) VALUES (${w.projectId}, ${NAMESPACE}, ${entity})`;
    await s.sql`INSERT INTO core.url_writings (project_id, ns, writing_id, stands_for) VALUES (${w.projectId}, ${NAMESPACE}, ${entity}, ${OTHER})`;
    await s.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
        VALUES (${w.projectId}, 2, ${w.clusterId}, ${w.clusterId}, 1, ${`${'k'.repeat(42)}A`}, ${Buffer.alloc(60, 7)})`;
    await s.sql`INSERT INTO core.document_fences (project_id, cluster_id, source_key, ticket) VALUES (${w.projectId}, ${w.clusterId}, ${'a'.repeat(64)}, 1)`;
    await s.sql`INSERT INTO core.closing_grants (project_id, grant_id, writers, cluster_id, granted_by, granted_at, idempotency_key_digest, request_fingerprint)
        VALUES (${w.projectId}, ${`grt_${'c'.repeat(24)}`}, ${[`app_${'c'.repeat(24)}`, `key_${'c'.repeat(24)}`]}::text[], ${w.clusterId}, ${w.owner}, now(), ${'c'.repeat(64)}, ${'d'.repeat(64)})`;
    await s.sql`INSERT INTO core.conversations (project_id, cluster_id, conversation_id, actor_kind, actor_id, owner_kind, owner_id, creation_key_digest, creation_fingerprint,
        private, off_record) VALUES (${w.projectId}, ${w.clusterId}, ${`conv_${'c'.repeat(24)}`}, 'subject', ${w.writer}, 'subject', ${w.writer}, ${'d'.repeat(64)}, ${'e'.repeat(64)}, false, false)`;
    await s.sql`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, tier3_ns)
        VALUES (${w.projectId}, ${w.clusterId}, ${'a'.repeat(32)}, 'subject', ${w.writer}, 'generic', ${NAMESPACE}),
            (${w.projectId}, ${w.clusterId}, ${'b'.repeat(32)}, 'subject', ${w.writer}, 'generic', ${NAMESPACE})`;
    // A turn of the conversation, under its own namespace, a message's.
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${TURN_NAMESPACE}, 'message', ${w.clusterId}, ${'1'.repeat(32)}, 'TEST')`;
    await s.sql`INSERT INTO core.conversation_messages (project_id, cluster_id, conversation_id, position, role, family_id, speaker, actor_kind, actor_id, idempotency_key_digest,
        request_fingerprint, shown, text, tier3_ns) VALUES (${w.projectId}, ${w.clusterId}, ${`conv_${'c'.repeat(24)}`}, 1, 'turn', ${'1'.repeat(32)}, 'person', 'subject', ${w.writer},
        ${'f'.repeat(64)}, ${'e'.repeat(64)}, '[]'::jsonb, 'TEST', ${TURN_NAMESPACE})`;
}

/** The rows of the Space in each table a step of its deletion takes, in the steps' order. */
async function stepRows(w: StageWorld): Promise<Record<string, number>> {
    const counted: Record<string, number> = {};
    for (const table of ['documents', 'memories', ...Object.keys(SPACE_ROWS)]) {
        const throughNamespaces = table === 'seen_together' || table === 'url_writings';
        const [{ n }] = await s.sql.unsafe<Array<{ n: number }>>(throughNamespaces
            ? `SELECT count(*)::int AS n FROM core.${table} o JOIN core.tier3_namespaces w ON w.project_id = o.project_id AND w.ns = o.ns WHERE w.project_id = $1 AND w.cluster_id = $2`
            : `SELECT count(*)::int AS n FROM core.${table} WHERE project_id = $1 AND cluster_id = $2`, [w.projectId, w.clusterId]);
        counted[table] = n;
    }
    return counted;
}

/** The Space's row as its steps leave it: its version, its put-off -- the steps put off in a row, what put the last off, until when --, its debt. */
async function markOf(w: StageWorld): Promise<{ version: string; attempts: number; failure: string | null; until: number | null; owed: boolean } | undefined> {
    const [row] = await s.sql<Array<{ version: string; attempts: number; failure: string | null; until: number | null; owed: boolean }>>`SELECT xmin::text AS version,
        purge_attempts AS attempts, purge_failure AS failure, (pg_catalog.date_part('epoch', purge_available_at) * 1000)::pg_catalog.float8 AS until,
        purge_owed AS owed FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    return row;
}

/** Whether the Space's words' partition is there. */
async function lexiconOf(w: StageWorld): Promise<boolean> {
    const [{ there }] = await s.sql<Array<{ there: boolean }>>`SELECT pg_catalog.to_regclass(${`core.${lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId)).partition}`}) IS NOT NULL AS there`;
    return there;
}

// @lesson -- red with a Space's rows left to its row's cascade (deletions.ts, spaceStep, the steps of its documents, of its records of no
// document and of SPACE_ROWS): every row of the Space went in its last step's one transaction, whatever their number, past any bound.
// @lesson -- red with the claim writing every mark it takes (deletions.ts, purgeSpaceStep, `again`): each step of a mark never put off
// wrote a new version of the Space's row, where its first alone writes it, its upkeep owed from then.
test('a Space with a row in every table its steps take is deleted a step a transaction, each one table\'s, leaves first -- a document a step, then its records of no document, then each table\'s rows --, its row last, its partitions dropped then', WAITS, async (t) => {
    const w = await stageWorld(s);
    await filled(w);
    const before = await stepRows(w);
    t.diagnostic(`the Space's rows before: ${JSON.stringify(before)}`);
    assert.deepEqual(Object.keys(before).filter((table) => before[table] === 0), [], 'the control: a row in every table a step takes');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const marked = await markOf(w);
    const due = Date.now() + DELETION_KEPT_MS + 1_000;
    const steps: PurgeStep[] = [];
    const lexicon: boolean[] = [];
    let rows = before;
    let first: string | undefined;
    for (let step = await purgeSpaceStep(s.db, due, 1, KEEPS); step !== null; step = await purgeSpaceStep(s.db, due, 1, KEEPS)) {
        steps.push(step);
        lexicon.push(await lexiconOf(w));
        if (deletedRow(step)) break;
        const mark = await markOf(w);
        first ??= mark?.version;
        assert.deepEqual([marked?.owed, mark?.owed, first !== marked?.version], [false, true, true], 'its first step writes its row, its upkeep owed');
        assert.equal(mark?.version, first, 'a later step of a mark never put off writes nothing on its row');
        const after = await stepRows(w);
        if (step.deleted !== 'documents') {
            const moved = Object.keys(after).filter((table) => after[table] !== rows[table]).map((table) => `${table} ${rows[table]} -> ${after[table]}`);
            assert.deepEqual(moved, [`${step.deleted} ${rows[step.deleted]} -> ${(rows[step.deleted] ?? 0) - 1}`], 'a step\'s one row, committed, and no other table\'s');
        }
        rows = after;
    }
    const order = ['documents', 'memories', ...Object.keys(SPACE_ROWS), 'clusters'];
    const taken = steps.map((step) => step.deleted);
    t.diagnostic(`the steps: ${taken.join(', ')}`);
    assert.deepEqual([...new Set(taken)], order, 'each table in its turn, the row last');
    assert.ok(taken.every((table, i) => i === 0 || order.indexOf(table) >= order.indexOf(taken[i - 1]!)), 'no step goes back to a table before its own');
    assert.ok(steps.every((step) => step.rows === 1), 'a document or a row a step, the batch the lesson asks');
    assert.deepEqual(lexicon, [...lexicon.slice(1).map(() => true), false], 'its partitions there after every step but its last');
    assert.deepEqual(await rowsOfSpace(w.projectId, w.clusterId), { lexicon: false, vectors: false }, 'no row of it left');
});

/** The names of the catalog's tables: every relation of core but a partition. */
const catalogReach = async (root: string, stop: readonly string[], actions: readonly string[]) => (await s.sql<Array<{ table: string }>>`WITH RECURSIVE reached(rel) AS (
        SELECT ${`core.${root}`}::pg_catalog.regclass::pg_catalog.oid
        UNION
        SELECT c.conrelid FROM pg_catalog.pg_constraint c JOIN reached r ON c.confrelid = r.rel
        WHERE c.contype = 'f' AND c.conparentid = 0 AND c.confdeltype = ANY(${actions}::"char"[]) AND c.conrelid <> ALL(${stop.map((t) => `core.${t}`)}::pg_catalog.regclass[]::pg_catalog.oid[])
    )
    SELECT k.relname::text AS table FROM reached r JOIN pg_catalog.pg_class k ON k.oid = r.rel WHERE k.relname <> ${root} ORDER BY 1`).map((r) => r.table);

/** Every foreign key of core between two tables: the table that names, the table named. */
const catalogKeys = async () => s.sql<Array<{ child: string; parent: string }>>`SELECT c.conrelid::pg_catalog.regclass::text AS child, c.confrelid::pg_catalog.regclass::text AS parent
    FROM pg_catalog.pg_constraint c WHERE c.contype = 'f' AND c.conparentid = 0 AND c.connamespace = 'core'::pg_catalog.regnamespace`;

// @lesson -- red with a table that names a Space left out of the steps' list, or listed after a table it names (deletions.ts, SPACE_ROWS):
// its rows of a Space went in the cascade of a step of another table, or of the Space's row at its last step, whatever their number; and red
// with the wraps listed before the values, which the masker opens with them to keep a name's last.
test('every table the keys reach from a Space is taken by a step of its own, each before the tables it names, or with a document or a record a step takes', async () => {
    const reach = await catalogReach('clusters', [], ['a', 'r', 'c', 'n', 'd']);
    const withOne = [...new Set([...await catalogReach('documents', [], ['c', 'n']), ...await catalogReach('memories', [], ['c', 'n'])])];
    const stepped = ['documents', 'memories', ...Object.keys(SPACE_ROWS)];
    assert.deepEqual([...new Set([...stepped, ...withOne])].sort(), reach, 'the steps\' tables and what a document or a record takes with it: every table the keys reach');
    const before = (child: string, parent: string) => stepped.indexOf(child) < stepped.indexOf(parent);
    const late = (await catalogKeys()).map((k) => ({ child: k.child.replace(/^core\./, ''), parent: k.parent.replace(/^core\./, '') }))
        .filter((k) => k.child !== k.parent && stepped.includes(k.child) && stepped.includes(k.parent) && !withOne.includes(k.child) && !before(k.child, k.parent));
    assert.deepEqual(late, [], 'each table before every table it names');
    assert.ok(before('entity_values', 'enclave_wraps'), 'the values before the wraps that open them');
});

/** A trigger of the lesson's own that refuses the deletes of `table` where `when` holds of the row, as a statement past its bound is. */
async function refusing(t: TestContext, name: string, table: string, when: string): Promise<() => Promise<void>> {
    await s.sql.unsafe(`CREATE FUNCTION core.${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF ${when} THEN RAISE EXCEPTION 'past its bound' USING ERRCODE = '57014'; END IF; RETURN OLD; END $$;
        CREATE TRIGGER ${name} BEFORE DELETE ON core.${table} FOR EACH ROW EXECUTE FUNCTION core.${name}()`);
    const gone = () => s.sql.unsafe(`DROP TRIGGER IF EXISTS ${name} ON core.${table}; DROP FUNCTION IF EXISTS core.${name}()`).then(() => undefined);
    t.after(gone);
    return gone;
}

// @lesson -- red with a failed step's pause kept nowhere the claim reads (deletions.ts, purgeSpaceStep, purge_available_at; putOffPurge;
// nextDeletionDue): a runner made anew, as a worker restarted, took the mark again at once, its failure and its attempts lost.
test('a step that fails keeps the steps before it and puts its mark off on its row -- its attempts, its failure, its instant --; a runner made anew reads the pause there, arms its timer for its end, and resumes where the step was', WAITS, async (t) => {
    const w = await stageWorld(s);
    await filled(w);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const allowed = await refusing(t, 'lesson_namespace', 'tier3_namespaces', `OLD.ns = '${NAMESPACE}'`);
    const start = Date.now() + DELETION_KEPT_MS + 1_000;
    let clock = start;
    const first = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock });
    t.after(() => first.close());
    assert.equal(await first.pass(), 0, 'the control: its row not deleted');
    await first.close();
    const put = await markOf(w);
    assert.deepEqual([put?.attempts, put?.failure, put?.until], [1, 'statement_bound', start + 5_000], 'put off on its row: one attempt, past its bound, for the first pause');
    const left = await stepRows(w);
    assert.deepEqual(Object.keys(left).filter((table) => left[table]! > 0), ['tier3_namespaces', 'entity_values', 'memory_ids', 'cluster_members', 'closing_grants', 'enclave_wraps',
        'document_fences', 'document_changes', 'conversations', 'deletion_counters'],
        'the steps before it kept: its document, its records and the tables before the namespaces gone');
    await allowed();
    clock = start + 1_000;
    const second = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock });
    t.after(() => second.close());
    let passed = -1;
    assert.deepEqual(await wakes(t, async () => { passed = await second.pass(); }), [4_000], 'a runner made anew arms its timer for the end of the pause its row holds');
    assert.equal(passed, 0, 'and takes nothing before');
    clock = start + 5_000;
    const resumed = await purgeSpaceStep(s.db, clock, INGEST_QUEUE_BATCH, KEEPS);
    assert.deepEqual([resumed?.deleted, resumed?.rows], ['tier3_namespaces', 2], 'resumed at the step that failed');
    const cleared = await markOf(w);
    assert.deepEqual([cleared?.attempts, cleared?.failure, cleared?.until], [0, null, null], 'its put-off cleared by the step that committed');
    assert.equal(await second.pass(), 1, 'the rest of it deleted, then its row');
    assert.deepEqual(await rowsOfSpace(w.projectId, w.clusterId), { lexicon: false, vectors: false });
});

// @lesson -- red with a mark's pause kept in its runner's memory (worker/deletionRunner.ts, a map of the marks set aside): another runner,
// another process of the worker, took the mark at once, as if no step had failed; and the runner that failed kept the mark it had purged.
test('a mark put off by one runner is put off for every runner; another that purges it once due leaves nothing behind: no timer, nothing due', WAITS, async (t) => {
    await nothingKept();
    const w = await stageWorld(s);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    const allowed = await refusing(t, 'lesson_purged_elsewhere', 'clusters', `OLD.project_id = '${w.projectId}'`);
    let clock = Date.now() + DELETION_KEPT_MS + 1_000;
    const [a, b] = [createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock }), createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock })];
    t.after(() => Promise.all([a.close(), b.close()]));
    assert.equal(await a.pass(), 0, 'the control: its step failed');
    await allowed();
    assert.equal(await b.pass(), 0, 'not taken by another runner before its pause has passed');
    clock += 5_000;
    assert.equal(await b.pass(), 1, 'taken by another runner once it has');
    assert.equal((await s.sql`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId}`).length, 0, 'its row gone, its put-off with it');
    assert.deepEqual(await wakes(t, () => a.pass()), [], 'the runner whose step failed arms no timer for it');
    assert.equal(earliestDue(await nextDeletionDue(s.db, END_USER_KEPT_MS)), null, 'nothing due');
});

// @lesson -- red with a failed step's pause counted from the runner's own failures, not the attempts the mark's row holds (worker/deletionRunner.ts,
// passOnce, pauseAfter of the step's attempts): the second failure in a row armed the timer at five seconds, waking it for a mark still put off.
test('after two failures in a row of one mark, the runner\'s timer is armed for the end of the mark\'s current pause: ten seconds', WAITS, async (t) => {
    const w = await stageWorld(s);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    await refusing(t, 'lesson_woken', 'clusters', `OLD.project_id = '${w.projectId}'`);
    let clock = Date.now() + DELETION_KEPT_MS + 2_000;
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock });
    t.after(() => runner.close());
    const delays = await wakes(t, async () => {
        await runner.pass();
        clock += 5_000;
        await runner.pass();
    });
    assert.deepEqual(delays, [5_000, 10_000], 'its first pause, then twice it');
});

// @lesson -- red with a step that found no document left where its claim read one going on to the Space's row (deletions.ts, spaceStep, a
// document's step of none): the Space's row went, its cascade taking every row the claim had not read, in one step past any bound.
test('a step whose claim read a document that is gone by its lock deletes nothing more: the next step reads again what is left', WAITS, async (t) => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the jetty.`);
    // Its mark put off once, the pause past, so that its claim clears the put-off and a trigger of the lesson's holds that statement.
    await s.sql`UPDATE core.clusters SET deleted_at = now(), purge_attempts = 1, purge_failure = 'statement', purge_available_at = now() - interval '1 hour'
        WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    await s.sql.unsafe(`CREATE FUNCTION core.lesson_claimed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_catalog.pg_advisory_xact_lock_shared(343); RETURN NULL; END $$;
        CREATE TRIGGER lesson_claimed AFTER UPDATE ON core.clusters FOR EACH ROW EXECUTE FUNCTION core.lesson_claimed()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER IF EXISTS lesson_claimed ON core.clusters; DROP FUNCTION IF EXISTS core.lesson_claimed()'));
    const letGo = await held(t, s.sql, (q) => q`SELECT pg_catalog.pg_advisory_xact_lock(343)`);
    const stepping = purgeSpaceStep(s.db, Date.now() + DELETION_KEPT_MS + 1_000, INGEST_QUEUE_BATCH, KEEPS);
    await lockWaits(t, s, 1, 'the step\'s claim, held once it has read what is left', stepping);
    await s.sql`DELETE FROM core.documents WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    await letGo();
    const step = await stepping;
    assert.deepEqual([step?.deleted, step?.rows], ['documents', 0], 'a document\'s step that found none');
    const left = await stepRows(w);
    assert.deepEqual([(await markOf(w))?.attempts, left.cluster_members, left.ingest_jobs > 0], [0, 2, true], 'the Space\'s row and its rows kept for the next step');
});

// @lesson -- red with a mark put off asking no upkeep (deletions.ts, putOffPurge): the rows its steps had deleted waited, dead, for a last
// step that a statement on the partitions' parent kept putting off.
test('a Space whose last step is put off asks, in the put-off\'s statement, the upkeep of what its steps before had deleted', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the jetty.`);
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    await s.sql`DELETE FROM core.upkeep_asks`;
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.passage_lexicon LIMIT 1`);
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => Date.now() + DELETION_KEPT_MS + 1_000 });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 0, 'the Space not deleted');
    const [space] = await s.sql<Array<{ failure: string | null; documents: number }>>`SELECT c.purge_failure AS failure,
        (SELECT count(*)::int FROM core.documents d WHERE d.project_id = c.project_id AND d.cluster_id = c.cluster_id) AS documents
        FROM core.clusters c WHERE c.project_id = ${w.projectId} AND c.cluster_id = ${w.clusterId}`;
    assert.deepEqual(space, { failure: 'lock_held', documents: 0 }, 'the control: its document deleted by its steps, its last step put off');
    const asked = await s.sql<Array<{ target: string }>>`SELECT target FROM core.upkeep_asks WHERE kind = 'root' AND asked > served ORDER BY target`;
    assert.ok(asked.some((a) => a.target === 'clusters'), `the upkeep of what its steps deleted asked: ${JSON.stringify(asked)}`);
    await letGo();
});

/** The roots a Space's deletion asks the upkeep of (deletions.ts, SPACE_ROOTS). */
const SPACE_ROOTS = ['api_keys', 'clusters', 'identity_steps', 'vocabulary_counts', 'vocabulary_parts'];

/** The asks of each root of a Space's deletion, and of a project's row, since the lesson emptied the asks, by root; none where none was made. */
async function rootsAsked(): Promise<Record<string, number>> {
    const rows = await s.sql<Array<{ target: string; asked: number }>>`SELECT target, asked::int AS asked FROM core.upkeep_asks
        WHERE kind = 'root' AND target = ANY(${[...SPACE_ROOTS, 'projects']}::text[]) ORDER BY target`;
    return Object.fromEntries(rows.map((r) => [r.target, r.asked]));
}

const each = (roots: readonly string[], asked: number) => Object.fromEntries(roots.map((root) => [root, asked]));

/** Every mark the lessons before left deleted, at an instant each is due, and the asks emptied: what a lesson then reads is its own. */
async function nothingMarked(): Promise<void> {
    while (await purgeDeletedSpace(s.db, Date.now() + 24 * 60 * 60_000, INGEST_QUEUE_BATCH, KEEPS) !== null);
    await s.sql`DELETE FROM core.upkeep_asks`;
    await nothingKept();
}

/**
 * No name kept by the lessons before, which a runner would look at again every DELETION_KEPT_MS (worker/deletionRunner.ts, nextDue), nor a day's batch
 * their purges began, whose day a runner arms its timer for.
 */
const nothingKept = async (): Promise<void> => {
    await s.sql`DELETE FROM core.entity_canonicals`;
    await s.sql`WITH gone AS (DELETE FROM core.retiring_identities RETURNING 1) UPDATE core.identity_steps SET retire_due_at = NULL WHERE retire_due_at IS NOT NULL`;
};

// @lesson -- red with a claim that leaves the upkeep unowed (deletions.ts, purgeSpaceStep, `again`, purge_owed): the put-off after the steps
// that deleted asked nothing. @lesson -- red with a put-off that asks whatever is owed, or keeps the debt it asks (putOffPurge, purge_owed):
// the second put-off in a row, nothing deleted since the first, asked the upkeep of the Space's reach, 25 tables, again.
test('a Space whose last step is put off twice in a row asks the upkeep once, at the put-off after the steps that deleted; its last step asks it again', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the slipway.`);
    await nothingMarked();
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.passage_lexicon LIMIT 1`);
    let clock = Date.now() + DELETION_KEPT_MS + 1_000;
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 0, 'the control: its last step put off, its partitions\' parent held');
    assert.deepEqual(await rootsAsked(), each(SPACE_ROOTS, 1), 'the put-off after the steps that deleted its document and its rows asks the upkeep of the Space\'s roots');
    clock += 5_000;
    assert.equal(await runner.pass(), 0);
    const again = await markOf(w);
    assert.deepEqual([again?.attempts, again?.failure], [2, 'lock_held'], 'the control: its last step put off again, nothing deleted since');
    assert.deepEqual(await rootsAsked(), each(SPACE_ROOTS, 1), 'the second put-off asks nothing');
    await letGo();
    clock += 10_000;
    await runner.pass();
    assert.equal(await markOf(w), undefined, 'the Space deleted once its parent is free');
    assert.deepEqual(await rootsAsked(), each(SPACE_ROOTS, 2), 'its last step asks the upkeep of its roots');
});

// @lesson -- red with a put-off that clears a debt it does not ask (deletions.ts, putOffPurge, purge_owed): a step another runner committed
// between a failed step's claim and its put-off is asked of the upkeep at no put-off after, its dead rows left to the last step.
test('a put-off whose claim read no debt asks no upkeep and keeps the debt of a step another runner committed since', WAITS, async () => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the boathouse.`);
    await nothingMarked();
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const due = Date.now() + DELETION_KEPT_MS + 1_000;
    // What a runner's claim read before any step, its own step failed and rolled back; then another runner's step, which committed.
    const failed = new PurgeStepFailure({ projectId: w.projectId, spaceId: w.clusterId, endUserId: null }, 0, false, new DeletionFailure('55P03'));
    assert.equal((await purgeSpaceStep(s.db, due, INGEST_QUEUE_BATCH, KEEPS))?.deleted, 'documents', 'the control: the other runner\'s step deleted its document');
    assert.equal((await markOf(w))?.owed, true, 'the control: its upkeep owed');
    await putOffPurge(s.db, failed, due + 5_000);
    assert.deepEqual(await rootsAsked(), {}, 'the put-off asks nothing');
    const mark = await markOf(w);
    assert.deepEqual([mark?.attempts, mark?.failure, mark?.owed], [1, 'lock_held', true], 'put off, the debt of the step committed since kept for the put-off after');
    while (await purgeDeletedSpace(s.db, due + 60_000, INGEST_QUEUE_BATCH, KEEPS) !== null);
});

// @lesson -- red with a failed pass of the deletions' runner that writes no line (worker/deletionRunner.ts, failed, work_pass_failed): its
// client failed before any step, and nothing said so.
test('a pass of the deletions\' runner that fails writes one line, work_pass_failed: its work, its failure, the passes failed in a row and its pause', WAITS, async (t) => {
    const next = { fail: false };
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: failingOnce(s.db, 'execute', next) } as DatabaseHandle, now: () => Date.now() + DELETION_KEPT_MS + 1_000, logger });
    t.after(() => runner.close());
    for (let pass = 0; pass < 2; pass += 1) {
        next.fail = true;
        await assert.rejects(runner.pass(), DeletionFailure, 'the control: the pass failed at its first statement, its read of what is due');
    }
    const line = { severity: 'WARNING', message: 'work_pass_failed', work: 'deletions', failure: 'DeletionFailure', codeClass: 'none', transient: false };
    assert.deepEqual(lines.map(({ timestamp, ...rest }) => { void timestamp; return rest; }), [{ ...line, failedPasses: 1, pauseMs: 5_000 }, { ...line, failedPasses: 2, pauseMs: 10_000 }],
        'one line a pass that failed, its pause doubling in a row, nothing of what it works on');
});

/** The worker's instant once a mark made now is due. */
const due = () => Date.now() + DELETION_KEPT_MS + 1_000;

/** A world whose Spaces are the only ones a lesson marks: every mark left by the lessons before it purged. */
async function alone(): Promise<StageWorld> {
    await nothingMarked();
    return stageWorld(s);
}

/** Another Space of `w`'s project, no member in it. */
async function beside(w: StageWorld, clusterId: string): Promise<StageWorld> {
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, ${clusterId}, 'Beside')`;
    return { ...w, clusterId };
}

const idOf = (n: number): string => n.toString(16).padStart(4, '0').repeat(4);

/** An identity of the project with its value in each of `spaces`, under `epoch`: as a page's first stage leaves one. */
async function valued(id: string, spaces: readonly StageWorld[], type = 'PERSON', epoch = 0): Promise<void> {
    const [{ projectId }] = spaces as [StageWorld];
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        VALUES (${projectId}, ${id}, ${type === 'PERSON' ? 'name' : type.toLowerCase()}, ${type}, ${id.repeat(4)}) ON CONFLICT DO NOTHING`;
    for (const { clusterId } of spaces) {
        await s.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${projectId}, ${clusterId}, ${id}, ${Buffer.from(blobUnder(epoch))})`;
    }
}

/** The names kept of the project, each with its row, none where it is kept keyless, and the ids whose value a Space still holds. */
const keptOf = async (w: StageWorld) => Object.fromEntries((await s.sql<Array<{ entity_id: string; sealed: Buffer | null }>>`SELECT entity_id, sealed FROM core.entity_canonicals
    WHERE project_id = ${w.projectId} ORDER BY entity_id`).map((row) => [row.entity_id, row.sealed?.toString('base64url') ?? null]));
const valuesOf = async (w: StageWorld, clusterId = w.clusterId) => (await s.sql<Array<{ entity_id: string }>>`SELECT entity_id FROM core.entity_values
    WHERE project_id = ${w.projectId} AND cluster_id = ${clusterId} ORDER BY entity_id`).map((row) => row.entity_id);
/** Each Space marked deleted, one after another: the worker takes them in that order. */
const markedNow = async (...spaces: readonly StageWorld[]) => {
    for (const { projectId, clusterId } of spaces) await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${projectId} AND cluster_id = ${clusterId}`;
};

/** The masker's keeping as a double that records what each operation was handed, `first` run before it answers, at its last call. */
function recorded(first: () => Promise<unknown> = async () => {}) {
    const asked: KeepAsked[] = [];
    const keep = keptBy(async (request) => {
        asked.push(request);
        await first();
        return everyKept(request);
    });
    return { asked, keep, ids: () => asked.map((request) => request.identities.map(({ id }) => id)) };
}

// @lesson -- red with a name's last value deleted with its Space and kept nowhere (erasureMaterial.ts, takeSpaceValues): her erasure has no key of
// her name; red with any condition of what is kept left out: a name a live Space holds asked of the masker, or one kept already, or an e-mail, which
// no key is made of; and red with a keep that takes its project's owed check away (owes, LEAST): a name kept before goes unchecked.
test('the purge of a Space keeps each name whose last value it deletes, and no other: not one a live Space holds, one kept already, nor an e-mail; the masker confirms each from its value and the wraps of its epoch', WAITS, async () => {
    const w = await alone();
    const [live, gone] = [await beside(w, 'live'), await beside(w, 'gone')];
    const [last, shared, withGone, mail, known] = [1, 2, 3, 4, 5].map(idOf) as [string, string, string, string, string];
    await valued(last, [w], 'PERSON', 1);
    await valued(shared, [w, live]);
    await valued(withGone, [w, gone]);
    await valued(mail, [w], 'EMAIL');
    await valued(known, [w]);
    await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${known}, ${Buffer.from(keptRow('before'), 'base64url')}, 0)`;
    const wrapped = (purpose: number, scope: string, counter: number, seed: number) => s.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
        VALUES (${w.projectId}, ${purpose}, ${scope === '' ? null : scope}, ${scope}, ${counter}, ${`${'k'.repeat(42)}A`}, ${Buffer.alloc(60, seed)})`;
    for (const [purpose, scope, counter, seed] of [[1, '', 0, 1], [4, w.clusterId, 0, 2], [2, w.clusterId, 1, 3]] as const) await wrapped(purpose, scope, counter, seed);
    await markedNow(w, gone);
    await s.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), 2, 1)
        ON CONFLICT (project_id) DO UPDATE SET deletions = 2, kept_checked = 1`;
    const { asked, keep } = recorded();
    assert.deepEqual(await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keep), { projectId: w.projectId, spaceId: w.clusterId, deleted: 'entity_values', rows: 5 }, 'every value of the Space, in one step');
    const [step] = await s.sql<Array<{ checked: string }>>`SELECT kept_checked::text AS checked FROM core.identity_steps WHERE project_id = ${w.projectId}`;
    assert.equal(Number(step!.checked), 1, 'its project still owes the check it owed: a name kept as of the deletions counted at its keep takes none away');
    const wrap = (purpose: number, space: string | null, counter: number, seed: number) => ({ purpose, space, counter, kid: `${'k'.repeat(42)}A`, blob: Buffer.alloc(60, seed).toString('base64url') });
    const name = (id: string, epoch: number, opens: ReturnType<typeof wrap>) => ({ id, type: 'PERSON', commitment: id.repeat(4), space: w.clusterId, value: Buffer.from(blobUnder(epoch)).toString('base64url'), wraps: [opens] });
    const texts = (await s.sql<Array<{ text: string | null }>>`SELECT project_name AS text FROM core.projects WHERE project_id = ${w.projectId} UNION SELECT cluster_name FROM core.clusters
        WHERE project_id = ${w.projectId} UNION SELECT description FROM core.clusters WHERE project_id = ${w.projectId} UNION SELECT name FROM core.apps WHERE project_id = ${w.projectId}
        UNION SELECT name FROM core.api_keys WHERE project_id = ${w.projectId}`).flatMap((row) => (row.text === null ? [] : [row.text])).sort();
    assert.deepEqual(asked.map((request) => ({ ...request, texts: [...request.texts].sort() })), [{ workspace: w.projectId, roots: [wrap(1, null, 0, 1)],
        identities: [name(last, 1, wrap(2, w.clusterId, 1, 3)), name(withGone, 0, wrap(4, w.clusterId, 0, 2))], keys: [], texts }], 'its names, the keys of its texts, none here, and every administrator\'s text');
    assert.deepEqual(await keptOf(w), { [last]: keptRow(last), [withGone]: keptRow(withGone), [known]: keptRow('before') }, 'each as the masker sealed it, the one kept already as it was');
    assert.deepEqual([await valuesOf(w), await valuesOf(live)], [[], [shared]]);
});

/** A key of a name or of a piece, invented: `ek1_` or `ec1_` and the hex of its seed, 64 digits. */
const keyOf = (kind: 'ek1' | 'ec1', seed: string): string => `${kind}_${Buffer.from(seed.padEnd(32, '.')).toString('hex')}`;

// @lesson -- red with a store's texts left out of the keys a purge hands the masker (storeErasure.ts, KEY_SOURCES): a name whose key only that store's
// rows hold goes with its last value, her name in clear there found by no erasure; and red with a key handed twice in a call, which the masker refuses.
test('the purge of a Space hands the masker each key the project\'s texts hold, each call\'s once: its passages\', its documents\', its records\', its threads\' and its pages\' not done, a Space marked deleted\'s among them', WAITS, async () => {
    const w = await alone();
    const [gone, dead] = [await beside(w, 'gone'), await beside(w, 'dead')];
    await staged(w, `TEST ${PERSON} signed the lease of the boathouse.`);
    const [passage, page, queued, thread, record, brief, deadThread] = ['passage', 'page', 'queued', 'thread', 'record', 'brief', 'dead'].map((seed) => keyOf('ek1', seed)) as [string, string, string, string, string, string, string];
    const piece = keyOf('ec1', 'piece');
    await s.sql`UPDATE core.passages SET erasure_keys = ARRAY[${passage}], piece_keys = ARRAY[${piece}] WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.documents SET erasure_keys = ARRAY[${brief}], piece_keys = ARRAY[${piece}] WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.memories SET erasure_keys = ARRAY[${record}] WHERE project_id = ${w.projectId}`;
    await receive(s, w, { content: 'TEST The second page of the lease.', erasureKeys: [page], pieceKeys: [piece], page: { sourceDoc: `pdf_${'5c'.repeat(8)}`, number: 1, version: '5d'.repeat(16), pages: '1-2' } });
    await receive(s, w, { content: 'TEST A note on the lease.', erasureKeys: [queued] });
    await threadOf(s, w, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed the lease?', row: { erasure_keys: [thread] } }]);
    await threadOf(s, dead, { kind: 'subject', id: w.writer }, [{ text: 'TEST Who signed the jetty\'s?', row: { erasure_keys: [deadThread] } }]);
    await valued(idOf(1), [gone]);
    await markedNow(gone, dead);
    // A masker that keeps no name.
    const keep = keptBy(() => ({ identities: [] }));
    assert.deepEqual((await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keep))?.spaceId, gone.clusterId, 'the control: the Space marked first');
    const asked = keep.parts.filter(({ part }) => part > 0);
    assert.ok(asked.every((request) => new Set(request.keys).size === request.keys.length), 'no key twice in a part');
    assert.deepEqual([...new Set(asked.flatMap((request) => request.keys))].sort(), [passage, page, queued, thread, record, brief, deadThread, piece].sort());
    assert.deepEqual(asked.map((request) => request.texts.length > 0), asked.map((_, i) => i === 0), 'the administrators\' texts with the first part alone');
});

// @lesson -- red with a name the masker does not answer kept nowhere (erasureMaterial.ts, takeSpaceValues, the keyless rows): her erasure waits for good
// for a key no text holds; red with a keyless row taken for a kept one (`last`): the name a later purge deletes the last value of goes unasked, a page
// that names it in clear again found by nothing; and red with its row kept keyless once that purge kept it.
test('a name whose last value a purge deletes and the masker does not answer -- no text of the project holds a key of it -- is kept keyless; a later purge of its last value asks it again, keeps it in that row, and leaves one kept as it is', WAITS, async () => {
    const w = await alone();
    const later = await beside(w, 'later');
    const [held, unheld] = [idOf(1), idOf(2)];
    for (const one of [held, unheld]) await valued(one, [w]);
    await markedNow(w);
    const only = (ids: readonly string[]): KeepNames => keptBy((request) => ({ identities: everyKept(request).identities.filter(({ id }) => ids.includes(id)) }));
    assert.deepEqual(await purgeDeletedSpace(s.db, due(), INGEST_QUEUE_BATCH, only([held])), { projectId: w.projectId, spaceId: w.clusterId });
    assert.deepEqual(await keptOf(w), { [held]: keptRow(held), [unheld]: null }, 'one kept, the other keyless');
    for (const one of [held, unheld]) await valued(one, [later]);
    await markedNow(later);
    const { asked, keep } = recorded();
    assert.deepEqual(await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keep), { projectId: w.projectId, spaceId: later.clusterId, deleted: 'entity_values', rows: 2 });
    assert.deepEqual([asked.map((request) => request.identities.map(({ id }) => id)), await keptOf(w)], [[[unheld]], { [held]: keptRow(held), [unheld]: keptRow(unheld) }],
        'the keyless one asked again and kept, the kept one not asked');
});

// @lesson -- red with a purge's keyless row written over a kept one (erasureMaterial.ts, takeSpaceValues, ON CONFLICT ... WHERE): of two purges that take a
// name's last values at once, the one whose texts' keys are read later lets go what the other keeps, and no check asks it again.
test('two purges at once that each take the last value of a name, one keeping it and the other not, the keeping one first: it stays kept', WAITS, async (t) => {
    const w = await alone();
    const other = await beside(w, 'other');
    await valued(idOf(8), [w, other]);
    await markedNow(w, other);
    let asked = 0;
    let [reached, answer] = [() => {}, () => {}];
    const keeping = new Promise<void>((resolve) => { reached = resolve; });
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    // The keeping one answers once the other, its read of the name taken before the first commits, waits for the project's mark the first holds.
    const keeps = keptBy(async (request) => { asked += 1; reached(); await answered; return everyKept(request); });
    const keepsNone = keptBy(() => { asked += 1; return { identities: [] }; });
    const first = purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keeps);
    await keeping;
    const later = purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keepsNone);
    await lockWaits(t, s, 1, 'the other purge, at the mark the keeping one holds', later);
    answer();
    const steps = await Promise.all([first, later]);
    assert.deepEqual([steps.map((step) => [step?.deleted, step?.rows]), asked], [[['entity_values', 1], ['entity_values', 1]], 2], 'the control: each took a value of it, the other\'s read before the first committed');
    assert.deepEqual(await keptOf(w), { [idOf(8)]: keptRow(idOf(8)) });
});

/**
 * The project's names `ids` kept, each sealed as KEEPS seals it, as of `checked` deletions of its texts, and its count of them at `deletions`: a purge's
 * keeping as it leaves them, and the deletions counted after it.
 */
async function keptAsOf(w: StageWorld, ids: readonly string[], checked: number, deletions: number): Promise<void> {
    for (const one of ids) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${one}, 'name', 'PERSON', ${one.repeat(4)})`;
        await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${one}, ${Buffer.from(keptRow(one), 'base64url')}, ${checked})`;
    }
    await s.sql`INSERT INTO core.identity_steps AS s (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), ${deletions}, ${checked})
        ON CONFLICT (project_id) DO UPDATE SET deletions = excluded.deletions, kept_checked = excluded.kept_checked, kept_attempts = 0, kept_available_at = NULL`;
}

/**
 * The masker's keeping as a double that hands back, of the names it is asked, those of `held` alone, as they came, each request in `asked`; down past
 * a lesson's few asks, so that a check asked again and again ends its pass.
 */
function keepingOnly(held: readonly string[]) {
    const asked: KeepAsked[] = [];
    const keep = keptBy((request) => {
        asked.push(request);
        if (asked.length > 3) throw new MaskerUnavailable();
        return { identities: everyKept(request).identities.filter(({ id }) => held.includes(id)) };
    });
    return { asked, masker: { ...UNTOLD, erasureKeepPart: keep.part, erasureKeep: keep.kept } };
}

// @lesson -- red with a kept canonical never checked again (worker/deletionRunner.ts, check; erasureMaterial.ts, checkKept): it outlives the last
// text that keys it; red with one checked whatever its project's deletions (checked < deletions): each pass asks the masker again; red with its row
// left sealed, or not counted as checked: it never goes, or is asked at every pass.
test('the deletions\' runner checks the canonicals a project keeps once a deletion of its texts is counted past them: those a key of the texts still holds stay, the others go keyless, each checked once until the next deletion', WAITS, async (t) => {
    const w = await alone();
    const [still, gone] = [idOf(1), idOf(2)];
    await keptAsOf(w, [still, gone], 0, 1);
    const { asked, masker } = keepingOnly([still]);
    const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: due });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 0);
    assert.deepEqual(asked.map((request) => [request.workspace, request.identities.map((one) => [one.id, 'kept' in one ? one.kept : null]), request.keys]),
        [[w.projectId, [[still, keptRow(still)], [gone, keptRow(gone)]], []], [w.projectId, [[gone, keptRow(gone)]], []]],
        'each kept canonical as the row holds it, and the keys of the project\'s texts, none here; the one held by nothing asked again under the mark');
    assert.deepEqual(await keptOf(w), { [still]: keptRow(still), [gone]: null });
    assert.equal(await runner.pass(), 0);
    assert.equal(asked.length, 2, 'checked once: no deletion counted since');
    await s.sql`UPDATE core.identity_steps SET deletions = deletions + 1 WHERE project_id = ${w.projectId}`;
    assert.equal(await runner.pass(), 0);
    assert.deepEqual(asked.map((request) => request.identities.map(({ id }) => id)), [[still, gone], [gone], [still]], 'checked again after the next deletion, the one still kept alone');
});

// @lesson -- red with a check that reads a project's kept names whatever was checked already (erasureMaterial.ts, checkKept, owed): a project keeping more
// than one call's names has its first ones checked again and again, its others never.
test('a project keeping more names than one call of the masker takes has them checked in as many calls, each name once', WAITS, async (t) => {
    const w = await alone();
    const ids = Array.from({ length: MAX_ERASURE_IDENTITIES + 2 }, (_, i) => idOf(i + 1));
    await keptAsOf(w, ids, 0, 1);
    const { asked, masker } = keepingOnly(ids);
    const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: due });
    t.after(() => runner.close());
    await runner.pass();
    assert.deepEqual(asked.map((request) => request.identities.length), [MAX_ERASURE_IDENTITIES, 2]);
    assert.equal(new Set(asked.flatMap((request) => request.identities.map(({ id }) => id))).size, ids.length, 'each name once');
});

// @lesson -- red with a check whose failure fails the pass (worker/deletionRunner.ts, check): the runner's timer paused, doubling, for the marks of every
// project; red with it said in no line, or not put off on its project's row (putOffKeptCheck); and red with a masker's answer taken whatever it names
// (erasureMaterial.ts, checkKept, answeredOf).
for (const [what, answer, reason] of [['down', null, 'masker_unavailable'], ['answering a name it was not asked', [idOf(3)], 'masker_unavailable']] as const) {
    test(`a check of the names kept with the masker ${what} goes no further: nothing of them changed, said in a line, put off on its project's row for its pause, checked again after it`, WAITS, async (t) => {
        const w = await alone();
        await keptAsOf(w, [idOf(1)], 0, 1);
        let wrong = true;
        // Down, it answers no call; answering wrong, its last call names what it was not asked.
        const keep = keptBy((request) => (wrong ? { identities: (answer ?? []).map((id) => ({ id, sealed: keptRow(id) })) } : everyKept(request)));
        const masker = { ...UNTOLD, erasureKeep: keep.kept, erasureKeepPart: async (request: ErasureKeepPartRequest) => {
            if (wrong && answer === null) throw new MaskerUnavailable();
            return keep.part(request);
        } };
        const lines: Array<Record<string, unknown>> = [];
        const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
        let at = due();
        const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: () => at, logger });
        t.after(() => runner.close());
        assert.equal(await runner.pass().then(() => 'passed', (error: unknown) => String(error)), 'passed');
        assert.deepEqual([await keptOf(w), (await s.sql`SELECT checked FROM core.entity_canonicals WHERE project_id = ${w.projectId}`).map((row) => Number(row.checked))],
            [{ [idOf(1)]: keptRow(idOf(1)) }, [0]]);
        assert.deepEqual(lines.map(({ message, work, reason: why, attempts, pauseMs }) => [message, work, why, attempts, pauseMs]),
            [['work_put_off', 'kept_names', reason, 1, ERASURE_PAUSE_MS.first]]);
        assert.deepEqual((await s.sql<Array<{ attempts: number; due: Date }>>`SELECT kept_attempts AS attempts, kept_available_at AS due FROM core.identity_steps
            WHERE project_id = ${w.projectId}`).map((row) => [row.attempts, row.due.getTime()]), [[1, at + ERASURE_PAUSE_MS.first]], 'put off on its project\'s row');
        wrong = false;
        at += ERASURE_PAUSE_MS.first;
        await runner.pass();
        assert.deepEqual((await s.sql`SELECT checked FROM core.entity_canonicals WHERE project_id = ${w.projectId}`).map((row) => Number(row.checked)), [1], 'checked once the masker answers');
    });
}

// @lesson -- red with a lost book taken for the masker's refusal (erasureMaterial.ts, underOperation): a masker started again, or a book past its time, put a
// project's check off as masker_refused, its pause doubling at each; red with the keeping begun again under its own id: the masker answered parts it never read.
test('a check whose book the masker lost begins its keeping again under an operation of its own, every part handed again, and is done in the same pass; lost BOOK_ATTEMPTS times in a row, it is put off as the masker unavailable, never as its refusal', WAITS, async (t) => {
    const w = await alone();
    await keptAsOf(w, [idOf(1)], 0, 1);
    let lost = 1;
    const keep = keptBy(everyKept);
    const parts: Array<readonly [string, number]> = [];
    const masker = { ...UNTOLD,
        erasureKeepPart: async (request: ErasureKeepPartRequest) => {
            parts.push([request.operation, request.part]);
            return keep.part(request);
        },
        erasureKeep: async (request: ErasureKeepRequest) => {
            if (lost === 0) return keep.kept(request);
            lost -= 1;
            throw new MaskerRefused('step_parts_missing');
        } };
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: due, logger });
    t.after(() => runner.close());
    await runner.pass();
    const operations = [...new Set(parts.map(([operation]) => operation))];
    const of = (operation: string) => parts.flatMap(([one, part]) => (one === operation ? [part] : []));
    assert.deepEqual([operations.length, of(operations[1]!), await keptOf(w), lines], [2, of(operations[0]!), { [idOf(1)]: keptRow(idOf(1)) }, []],
        'begun again under another operation, every part handed again, checked in the same pass, nothing said');
    assert.ok(of(operations[0]!).length > 1, 'the control: its names registered and the project\'s texts handed');
    lost = BOOK_ATTEMPTS;
    await s.sql`UPDATE core.identity_steps SET deletions = deletions + 1 WHERE project_id = ${w.projectId}`;
    await runner.pass();
    assert.deepEqual(lines.map(({ message, work, reason, attempts }) => [message, work, reason, attempts]), [['work_put_off', 'kept_names', 'masker_unavailable', 1]],
        'lost at each of its operations: the masker unavailable');
    assert.equal(new Set(parts.map(([operation]) => operation)).size, 2 + BOOK_ATTEMPTS, 'each attempt an operation of its own');
});

/** A project of its own beside `w`'s, keeping the names `ids` as of `checked`, its texts' deletions counted to `deletions`: its world. */
async function another(w: StageWorld, projectId: string, ids: readonly string[], checked: number, deletions: number): Promise<StageWorld> {
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) SELECT ${projectId}, p.owner_id, 'TEST Another' FROM core.projects p WHERE p.project_id = ${w.projectId}`;
    const other = { ...w, projectId };
    await keptAsOf(other, ids, checked, deletions);
    return other;
}

/** Of each project, in their order, its kept names, each its id, whether sealed and as of which deletions checked. */
const checkedOf = async (projects: readonly string[]) => (await s.sql<Array<{ project_id: string; entity_id: string; sealed: boolean; checked: string }>>`SELECT project_id,
    entity_id, sealed IS NOT NULL AS sealed, checked::text AS checked FROM core.entity_canonicals WHERE project_id = ANY(${projects as string[]}) ORDER BY project_id, entity_id`)
    .map((row) => [row.project_id, row.sealed, Number(row.checked)]);

// @lesson -- red with a walk that takes the lowest project owed at each claim, or ends at a failure (worker/deletionRunner.ts, check; erasureMaterial.ts,
// owedKeptCheck, `after`): a project whose check fails at each look holds every project after it unchecked; red with a project put off taken again before
// its pause (kept_available_at): its masker asked at each pass.
test('a project whose check fails at each look is put off on its row for its pause, doubling, while another owed one is checked in the same pass', WAITS, async (t) => {
    const w = await alone();
    const b = await another(w, `${w.projectId}-b`, [idOf(2)], 0, 1);
    await keptAsOf(w, [idOf(1)], 0, 1);
    const asked: string[] = [];
    const keep = keptBy((request) => {
        asked.push(request.workspace);
        if (request.workspace === w.projectId) throw new MaskerUnavailable();
        return { identities: [] };
    });
    const masker = { ...UNTOLD, erasureKeepPart: keep.part, erasureKeep: keep.kept };
    const lines: Array<Record<string, unknown>> = [];
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    let at = due();
    const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: () => at, logger });
    t.after(() => runner.close());
    await runner.pass();
    assert.deepEqual([asked, await checkedOf([w.projectId, b.projectId])], [[w.projectId, b.projectId, b.projectId], [[w.projectId, true, 0], [b.projectId, false, 1]]],
        'the other checked in the same pass, its name held by nothing asked again under the mark');
    const [other] = await s.sql<Array<{ checked: string | null }>>`SELECT kept_checked::text AS checked FROM core.identity_steps WHERE project_id = ${b.projectId}`;
    assert.equal(other!.checked, null, 'the other keeps none: its row owes no check whatever deletions come');
    await runner.pass();
    assert.deepEqual(asked, [w.projectId, b.projectId, b.projectId], 'put off: not asked again before its pause');
    at += ERASURE_PAUSE_MS.first;
    await runner.pass();
    assert.deepEqual(asked, [w.projectId, b.projectId, b.projectId, w.projectId], 'asked again once its pause is past');
    assert.deepEqual(lines.map(({ work, attempts, pauseMs }) => [work, attempts, pauseMs]), [['kept_names', 1, ERASURE_PAUSE_MS.first], ['kept_names', 2, 2 * ERASURE_PAUSE_MS.first]],
        'each failure in a line, its pause doubled');
});

// @lesson -- red with a check that takes its project's deletions at each call, or a walk that takes a project again in its pass (worker/deletionRunner.ts,
// check; erasureMaterial.ts, checkKept, owedKeptCheck): a project whose texts are deleted while it is checked holds the pass, its names asked again and again.
test('one pass checks each project owed once, in their order: a deletion of its texts counted during its check is the next pass\'s', WAITS, async (t) => {
    const w = await alone();
    const ids = Array.from({ length: MAX_ERASURE_IDENTITIES + 1 }, (_, i) => idOf(i + 1));
    const b = await another(w, `${w.projectId}-b`, [idOf(1000)], 0, 1);
    await keptAsOf(w, ids, 0, 1);
    const asked: Array<[string, number]> = [];
    const keep = keptBy(async (request) => {
        asked.push([request.workspace, request.identities.length]);
        if (asked.length > 6) throw new MaskerUnavailable();
        // A document of hers deleted at a request meanwhile, counted as its route counts it.
        if (request.workspace === w.projectId) await s.sql`UPDATE core.identity_steps SET deletions = deletions + 1 WHERE project_id = ${w.projectId}`;
        return everyKept(request);
    });
    const masker = { ...UNTOLD, erasureKeepPart: keep.part, erasureKeep: keep.kept };
    const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: due });
    t.after(() => runner.close());
    await runner.pass();
    assert.deepEqual(asked, [[w.projectId, MAX_ERASURE_IDENTITIES], [w.projectId, 1], [b.projectId, 1]], 'each name once, each project once, in their order');
    const [row] = await s.sql<Array<{ checked: string; deletions: string }>>`SELECT kept_checked::text AS checked, deletions::text AS deletions FROM core.identity_steps
        WHERE project_id = ${w.projectId}`;
    assert.deepEqual([Number(row!.checked), Number(row!.deletions)], [1, 3], 'checked as of the deletions counted when its check was taken, owed the two counted during it');
    await runner.pass();
    assert.deepEqual(asked.slice(3), [[w.projectId, MAX_ERASURE_IDENTITIES], [w.projectId, 1]], 'checked again at the next pass, once');
});

// @lesson -- red with a check said done while a canonical of its project is held by another transaction (erasureMaterial.ts, checkKept, NOT EXISTS):
// that transaction's failure leaves it unchecked until another deletion of the project's texts.
test('a check that finds its project\'s canonicals left held by another transaction does not say it done: the project still owes one', WAITS, async () => {
    const w = await alone();
    await keptAsOf(w, [idOf(1)], 0, 1);
    await s.sql.begin(async (q) => {
        await q`SELECT 1 FROM core.entity_canonicals WHERE project_id = ${w.projectId} FOR UPDATE`;
        assert.deepEqual(await checkKept(s.db, KEEPS, { projectId: w.projectId, deletions: '1', attempts: 0 }), { checked: 0, gone: 0 });
    });
    const [row] = await s.sql<Array<{ owed: boolean }>>`SELECT kept_owed AS owed FROM core.identity_steps WHERE project_id = ${w.projectId}`;
    assert.equal(row!.owed, true, 'still owed');
});

// @lesson -- red with a check that says its project's check done on canonicals read before it held its project's row (erasureMaterial.ts, checkKept): a purge's
// keep committed meanwhile, its row says it keeps none, and the name that purge kept is never checked again, kept until her erasure or her project's end.
test('a check that comes while a purge keeps a name of its project waits for that purge\'s row of the project, not for its mark, and leaves the project owing the check of the name it kept, which its next call checks', WAITS, async (t) => {
    const w = await alone();
    const id = idOf(1);
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    await s.sql`INSERT INTO core.identity_steps AS s (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), 2, 0)
        ON CONFLICT (project_id) DO UPDATE SET deletions = 2, kept_checked = 0, kept_attempts = 0, kept_available_at = NULL`;
    let checking: Promise<KeptChecked> = Promise.resolve({ checked: 0, gone: 0 });
    await s.db.transaction(async (tx) => {
        // The purge's keep as takeSpaceValues makes it, the project's mark held alone first: the name's canonical sealed as of the deletions it read, its
        // project's row owing a check from them.
        await tx.execute(sql`SELECT ${erasureMarkHeld(w.projectId, 'line', 'alone')} AS mark`);
        await tx.execute(sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${id}, ${Buffer.from(keptRow(id), 'base64url')}, 1)`);
        await tx.execute(sql`UPDATE core.identity_steps s SET kept_checked = LEAST(coalesce(s.kept_checked, 1), 1) WHERE s.project_id = ${w.projectId}`);
        checking = checkKept(s.db, KEEPS, { projectId: w.projectId, deletions: '2', attempts: 0 });
        await lockWaits(t, s, 1, 'the check, behind the purge\'s row of the project', checking);
    });
    assert.deepEqual(await checking, { checked: 0, gone: 0 }, 'none owed as it read, the check of the name the purge kept not said done');
    const [row] = await s.sql<Array<{ checked: string | null; owed: boolean }>>`SELECT kept_checked::text AS checked, kept_owed AS owed FROM core.identity_steps
        WHERE project_id = ${w.projectId}`;
    assert.deepEqual({ ...row }, { checked: '0', owed: true }, 'the project owes its check until a call finds none left');
    assert.deepEqual(await checkKept(s.db, KEEPS, { projectId: w.projectId, deletions: '2', attempts: 0 }), { checked: 1, gone: 0 }, 'the name the purge kept, checked at the next call');
});

// @lesson -- red with a check that holds its canonicals before its project's mark (erasureMaterial.ts, checkKept, keptHeld): beside her erasure, which moves
// the mark in the erasures' line and then takes her canonical with her identity (identityClasses.ts, eraseIdentities), the two wait on each other, 40P01.
for (const first of ['her erasure', 'the check'] as const) {
    test(`a check of the names a project keeps that reads them again to let them go and an erasure of one of them at once, ${first} first: the other waits for the mark it holds, and neither is broken off`, WAITS, async (t) => {
        const w = await alone();
        const [her, his] = [idOf(1), idOf(2)];
        await keptAsOf(w, [her, his], 0, 1);
        // Her erasure on a client of its own, its deadlock_timeout short, so that it is the one broken off where a circle closes.
        const relay = await relayed(t, s, { holdingText: 'DELETE FROM core.entity_identity' });
        const erase = () => eraseIdentities(relay.db, classesDouble(), { projectId: w.projectId, tags: [`[PERSON_${her}]`], erasureKeys: [], pieceKeys: [] }, [her],
            { passages: [], writes: [] }, { hold: async (tx) => { await tx.execute(sql`SET LOCAL deadlock_timeout = '10ms'`); }, keep: async () => {} });
        const check = { projectId: w.projectId, deletions: '1', attempts: 0 };
        // The masker keeps neither name at the check's first reading, which holds nothing, so that the check reads them again under the mark; both then.
        let calls = 0;
        if (first === 'her erasure') {
            // Held where it has moved the mark and is about to take her identity, her canonical with it.
            relay.relay.hold(true);
            const held = relay.relay.nextHeld();
            const erasure = erase();
            erasure.catch(() => {});
            await reachedBy(held, erasure, 'her erasure\'s delete of her identity');
            const checking = checkKept(s.db, keptBy((request) => (++calls === 1 ? { identities: [] } : everyKept(request))), check);
            checking.catch(() => {});
            await lockWaits(t, s, 1, 'the check, at the mark her erasure holds', checking);
            relay.relay.hold(false);
            relay.relay.release();
            assert.equal((await erasure).identities, 1, 'her erasure, not broken off');
            assert.deepEqual(await checking, { checked: 1, gone: 0 }, 'the check after it, of his name alone');
        } else {
            let erasure: ReturnType<typeof erase> | null = null;
            const keep = keptBy(async (request) => {
                if (++calls === 1) return { identities: [] };
                erasure = erase();
                erasure.catch(() => {});
                await lockWaits(t, s, 1, 'her erasure, at the mark the check holds', erasure);
                return everyKept(request);
            });
            assert.deepEqual(await checkKept(s.db, keep, check), { checked: 2, gone: 0 }, 'the check, both names kept');
            assert.equal((await erasure!).identities, 1, 'her erasure after it, not broken off');
        }
        assert.deepEqual(await keptOf(w), { [his]: keptRow(his) }, 'her canonical gone with her identity, his kept');
    });
}

// @lesson -- red with a pass that claims a check whatever its names are owed (deletions.ts, nextDeletionDue, owed): every look of the runner, each
// DELETION_KEPT_MS while a name is kept, opened a transaction and a claim, three statements more, where its read of what is due found none owed.
test('a pass of the deletions\' runner with a name kept and none owed a check makes its read of what is due and its timer\'s alone; with one owed, its check too', WAITS, async (t) => {
    const own = await createScratchDatabase({ client: 'product' });
    t.after(() => own.drop());
    const url = new URL(maintenanceUrl());
    url.pathname = `/${own.name}`;
    const log = await statementLog(url.toString());
    t.after(() => log.close());
    const database = connectDatabase(log.url, { max: 1 });
    t.after(() => database.close());
    const w = await stageWorld(own);
    const [one, keyless] = [idOf(1), idOf(2)];
    for (const id of [one, keyless]) {
        await own.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    }
    await own.sql`INSERT INTO core.identity_steps (project_id, available_at, deletions, kept_checked) VALUES (${w.projectId}, now(), 1, 1)
        ON CONFLICT (project_id) DO UPDATE SET deletions = 1, kept_checked = 1`;
    await own.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) VALUES (${w.projectId}, ${one}, ${Buffer.from(keptRow(one), 'base64url')}, 1),
        (${w.projectId}, ${keyless}, NULL, 0)`;
    const made = createDeletionRunner({ database, masker: UNTOLD, now: due });
    t.after(() => made.close());
    const pass = async () => {
        log.clear();
        await made.pass();
        return log.statements().filter((text) => !/pg_catalog\.pg_type/u.test(text)).length;
    };
    assert.equal(await pass(), 2, 'kept, none owed, a keyless row no check: the read of what is due, and the timer\'s');
    await own.sql`UPDATE core.identity_steps SET deletions = 2 WHERE project_id = ${w.projectId}`;
    assert.equal(await pass(), 20, 'owed: the read of what is due, the walk\'s read of the project, its check under no hold -- its read of the names owed, a page of the texts of each of the four tables of the administrators\' texts, a lot of keys of each of their five tables (KEY_SOURCES), its stamp of the name they hold --, the read that finds none left, the transaction that holds the project\'s row and says the check done, the walk\'s next read, and the timer\'s');
});

// @lesson -- red with no look armed while a name is kept (worker/deletionRunner.ts, nextDue): a deletion of its texts that tells the runner nothing --
// a document's, at a request -- leaves its canonical sealed until some other mark wakes the runner, which may be never.
test('while a project keeps a name, the deletions\' runner arms its timer to look again DELETION_KEPT_MS on; once none is kept, none', WAITS, async (t) => {
    const w = await alone();
    await keptAsOf(w, [idOf(1)], 1, 1);
    const at = due();
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => at });
    t.after(() => runner.close());
    assert.deepEqual(await wakes(t, () => runner.pass()), [DELETION_KEPT_MS]);
    await s.sql`UPDATE core.entity_canonicals SET sealed = NULL WHERE project_id = ${w.projectId}`;
    assert.deepEqual(await wakes(t, () => runner.pass()), [], 'a keyless row is no name kept');
});

// @lesson -- red with a Space marked deleted counted as one that holds a name (erasureMaterial.ts, takeSpaceValues, deleted_at): each of two purges
// left the name to the other's, and neither kept it; red with a second row of a name written twice, the later purge failed at its key.
for (const order of ['one and then the other', 'the other first', 'both at once'] as const) {
    test(`two Spaces that hold one name, both marked deleted and purged, ${order}: it is kept once`, WAITS, async (t) => {
        const w = await alone();
        const other = await beside(w, 'other');
        await valued(idOf(7), [w, other]);
        const [first, second] = order === 'the other first' ? [other, w] : [w, other];
        await markedNow(first, second);
        let [reached, answer] = [() => {}, () => {}];
        const keeping = new Promise<void>((resolve) => { reached = resolve; });
        const answered = new Promise<void>((resolve) => { answer = resolve; });
        // At once: the first to hold the project's mark answers once the other, its read of the name taken before the first commits, waits for it.
        const { ids, keep } = recorded(async () => {
            if (order !== 'both at once' || ids().length > 1) return;
            reached();
            await answered;
        });
        const step = () => purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keep).then((one) => [one?.spaceId, one?.deleted, one?.rows], (error: unknown) => [String(error)]);
        if (order === 'both at once') {
            const one = step();
            await keeping;
            const another = step();
            await lockWaits(t, s, 1, 'the other purge, at the mark the first holds', another);
            answer();
            assert.deepEqual((await Promise.all([one, another])).sort(), [['default', 'entity_values', 1], ['other', 'entity_values', 1]]);
            assert.deepEqual(ids(), [[idOf(7)], [idOf(7)]], 'the control: each had the masker seal it, the later one\'s read taken before the first committed');
        } else {
            assert.deepEqual([await step(), ids()], [[first.clusterId, 'entity_values', 1], [[idOf(7)]]], 'kept by the first');
        }
        while (await purgeDeletedSpace(s.db, due(), INGEST_QUEUE_BATCH, keep) !== null);
        assert.deepEqual([await keptOf(w), await valuesOf(w), await valuesOf(other), (await s.sql`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId}`).length],
            [{ [idOf(7)]: keptRow(idOf(7)) }, [], [], 0]);
        assert.equal(ids().length, order === 'both at once' ? 2 : 1, 'asked of the masker no more once kept');
    });
}

// @lesson -- red with a Space's values deleted whatever the masker comes to (erasureMaterial.ts, takeSpaceValues): what her erasure needs goes with a
// masker that is down. Red with its put-off said a statement's (deletions.ts, failureOf): nobody is told the masker holds the deletion.
for (const [failure, reason] of [[new MaskerUnavailable(), 'masker_unavailable'], [new MaskerRefused('wrap_key_unknown'), 'masker_refused']] as const) {
    test(`a masker that does not seal the names a Space held last, ${reason}, puts the Space off, its values there and the steps before them done; once it answers, the names are kept and the Space goes`, WAITS, async (t) => {
        const w = await alone();
        await staged(w, `TEST ${PERSON} signed the lease of the ferry.`);
        await markedNow(w);
        const names = await valuesOf(w);
        assert.equal(names.length, 1, 'the control: her value in the Space');
        let down = true;
        // Down, or refusing, at its first call: the names' registration, which it confirms from their values and the wraps of their epoch.
        const masker = { ...UNTOLD, erasureKeepPart: async (request: ErasureKeepPartRequest) => { if (down) throw failure; return KEEPS.part(request); } };
        const lines: Array<Record<string, unknown>> = [];
        const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
        let clock = due();
        const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: () => clock, logger });
        t.after(() => runner.close());
        assert.equal(await runner.pass(), 0);
        const put = await markOf(w);
        const left = await stepRows(w);
        assert.deepEqual([put?.attempts, put?.failure, put?.until, await valuesOf(w), await keptOf(w)], [1, reason, clock + 5_000, names, {}], 'put off on its row by the masker\'s code, her value there');
        assert.deepEqual([left.documents, left.memories, left.ingest_jobs, left.tier3_namespaces], [0, 0, 0, 0], 'the steps before it kept');
        assert.deepEqual(lines.map(({ message, work, reason: why, codeClass, attempts }) => [message, work, why, codeClass, attempts]), [['work_put_off', 'space_deletion', reason, 'none', 1]]);
        down = false;
        clock += 5_000;
        assert.equal(await runner.pass(), 1, 'the Space gone once the masker answers');
        assert.deepEqual(await keptOf(w), { [names[0]!]: keptRow(names[0]!) });
    });
}

// @lesson -- red with a masker's answer taken whatever it names (erasureMaterial.ts, takeSpaceValues, answeredOf): a value deleted whose canonical it
// did not seal, the name kept keyless; one name's canonical kept as another's, or twice, which the statement refuses.
for (const [what, answered] of [['another name in the place of one', ([first, second]: ErasureKeepAnswer['identities']) => [first!, { ...second!, id: idOf(3) }]],
    ['one name twice', ([first]: ErasureKeepAnswer['identities']) => [first!, first!]], ['two names out of their order', ([first, second]: ErasureKeepAnswer['identities']) => [second!, first!]]] as const) {
    test(`a masker that answers ${what} keeps none: the Space put off, its values there`, WAITS, async () => {
        const w = await alone();
        for (const n of [1, 2]) await valued(idOf(n), [w]);
        await markedNow(w);
        const step = purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keptBy((request) => ({ identities: answered(everyKept(request).identities) })));
        const failed = await step.then((one) => one?.deleted, (error: unknown) => (error instanceof PurgeStepFailure ? error.failure : String(error)));
        assert.deepEqual([failed, await valuesOf(w), await keptOf(w)], ['masker_unavailable', [idOf(1), idOf(2)], {}]);
    });
}

// @lesson -- red with a step that asks for every value of its batch (erasureMaterial.ts, takeSpaceValues, MAX_ERASURE_IDENTITIES): the masker reads no
// call past that many, and a Space of more names than one call is never purged.
test('a Space that held more names last than one call of the masker takes is purged in as many steps, each call within the bound', WAITS, async () => {
    const w = await alone();
    const n = MAX_ERASURE_IDENTITIES + 3;
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
        SELECT ${w.projectId}, i.id, 'name', 'PERSON', repeat(i.id, 4) FROM unnest(${Array.from({ length: n }, (_, i) => idOf(i + 1))}::text[]) AS i(id)`;
    await s.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) SELECT project_id, ${w.clusterId}, entity_id, ${Buffer.from(blobUnder(0))} FROM core.entity_identity WHERE project_id = ${w.projectId}`;
    await markedNow(w);
    const { asked, keep } = recorded();
    const steps: PurgeStep[] = [];
    for (let left = n; left > 0; left -= steps.at(-1)!.rows) steps.push((await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keep))!);
    assert.deepEqual([steps.map((step) => [step.deleted, step.rows]), asked.map((request) => request.identities.length)],
        [[['entity_values', MAX_ERASURE_IDENTITIES], ['entity_values', 3]], [MAX_ERASURE_IDENTITIES, 3]]);
    assert.equal(Object.keys(await keptOf(w)).length, n, 'every one kept');
});

// @lesson -- red with the values deleted before the masker is asked (erasureMaterial.ts, takeSpaceValues), or the masker asked before the project's mark is
// held (keptHeld): the keys read while an erasure that holds it writes. Red with the values taken under no mark: rows taken beside an erasure at work. Red with
// what is kept written of what was asked and not of what the step itself deletes: the key of a name an erasure took refuses the step.
test('a purge that comes to keep a Space\'s names while an erasure holds the project\'s mark waits for it before the masker is asked; nothing of hers is kept after it, the others\' names kept, the mark alone held while the masker seals them', WAITS, async (t) => {
    const w = await alone();
    const [her, his] = [idOf(1), idOf(2)];
    for (const id of [her, his]) await valued(id, [w]);
    await markedNow(w);
    const erasure = await s.sql.reserve();
    t.after(async () => { await erasure`ROLLBACK`.catch(() => {}); erasure.release(); });
    // Her erasure's step of her identities, as it stands once it has moved the mark: no row of the registry taken yet.
    await erasure`BEGIN`;
    await erasure`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${w.projectId}`;
    const held: string[] = [];
    const { asked, keep } = recorded(async () => {
        for (const table of ['entity_identity', 'entity_values', 'erasure_marks']) {
            held.push(await s.sql.begin(async (q) => { await q`SELECT 1 FROM ${q(`core.${table}`)} WHERE project_id = ${w.projectId} FOR UPDATE NOWAIT`; })
                .then(() => 'free', (error: { code?: string }) => String(error.code)));
        }
    });
    const step = purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, keep).then((one) => [one?.deleted, one?.rows], (error: unknown) => [String(error)]);
    const waits = await lockWaits(t, s, 1, 'the step, on the mark the erasure holds', step).then(() => 'waits' as const, () => 'ended' as const);
    assert.deepEqual([waits, asked.length], ['waits', 0], 'the step waits for the erasure before the masker is asked');
    await erasure`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${her}`;
    await erasure`COMMIT`;
    assert.deepEqual(await step, ['entity_values', 1], 'his value alone its own to delete');
    assert.deepEqual(held, ['free', 'free', '55P03'], 'while the masker sealed, the registry\'s rows free and the mark held');
    assert.deepEqual([await keptOf(w), await valuesOf(w)], [{ [his]: keptRow(his) }, []]);
});

// @lesson -- red with a project of no erasure mark's row taken for one whose mark is held (erasureMaterial.ts, takeSpaceValues, ErasureMarkMissing): the
// step took its values in a database where nothing stands between it and an erasure.
test('a purge that keeps names in a project whose erasure mark\'s row is missing, a broken database, is put off, nothing written', WAITS, async () => {
    const w = await alone();
    await valued(idOf(1), [w]);
    await markedNow(w);
    await s.sql`DELETE FROM core.erasure_marks WHERE project_id = ${w.projectId}`;
    const failed = await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, KEEPS).then((step) => step?.deleted, (error: unknown) => (error instanceof PurgeStepFailure ? [error.failure, (error.cause as Error).name] : String(error)));
    assert.deepEqual([failed, await valuesOf(w), await keptOf(w)], [['statement', 'ErasureMarkMissing'], [idOf(1)], {}]);
    await s.sql`DELETE FROM core.projects WHERE project_id = ${w.projectId}`;
});

// @lesson -- red with a call to the masker that outlives its runner, or its end taken for a failure of the mark (worker/deletionRunner.ts, passOnce):
// a worker asked to stop waits for the answer, or leaves the Space put off, and a line says a masker down that is not.
test('a runner closed while the masker seals a Space\'s names ends at once, the Space neither purged nor put off', WAITS, async (t) => {
    const w = await alone();
    await valued(idOf(1), [w]);
    await markedNow(w);
    let reached!: () => void;
    const asked = new Promise<void>((resolve) => { reached = resolve; });
    let letGo: () => void = () => {};
    const masker = { ...UNTOLD, erasureKeepPart: (_request: unknown, signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
        letGo = () => reject(new MaskerUnavailable());
        signal.addEventListener('abort', letGo);
        reached();
    }) };
    const lines: string[] = [];
    const runner = createDeletionRunner({ masker, database: { db: s.db } as DatabaseHandle, now: due, logger: createCoreLogger({ sink: { write: (text: string) => { lines.push(text); } } }) });
    t.after(() => { letGo(); return runner.close(); });
    const passing = runner.pass();
    await asked;
    assert.notEqual(await soon(runner.close().then(() => 'ended')), 'waiting');
    assert.equal(await passing, 0);
    const mark = await markOf(w);
    assert.deepEqual([mark?.attempts, mark?.failure, await valuesOf(w), lines], [0, null, [idOf(1)], []]);
});

// @lesson -- red with a Space's last step taking the upkeep's rows before its project's step's (deletions.ts, spaceStep, `upkeep_asked` reading
// `asked_step`): beside another deletion holding the step and asking the same upkeep after it, the two wait on each other, 40P01.
test('a Space\'s last step waits for another deletion holding its project\'s step, and ends once it asked the upkeep and committed; neither is broken off', WAITS, async (t) => {
    const w = await alone();
    const gone = await beside(w, 'gone-last');
    await markedNow(gone);
    for (let step = await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, KEEPS); step?.deleted !== 'deletion_counters'; step = await purgeSpaceStep(s.db, due(), INGEST_QUEUE_BATCH, KEEPS)) {
        assert.ok(step !== null && !deletedRow(step), 'the control: its steps before its last');
    }
    const other = await s.sql.reserve();
    t.after(async () => { await other`ROLLBACK`.catch(() => undefined); other.release(); });
    await other`BEGIN`;
    await other`SET LOCAL deadlock_timeout = '10ms'`;
    await other`INSERT INTO core.identity_steps AS s (project_id, available_at) VALUES (${w.projectId}, now()) ON CONFLICT (project_id) DO UPDATE SET requested = s.requested`;
    // Its second transaction refused: a step tried again, Postgres having broken a deadlock, is red.
    const last = purgeSpaceStep(aheadOf(s.db, 2, async () => { throw new Error('a step tried again'); }, true), due(), INGEST_QUEUE_BATCH, KEEPS);
    await lockWaits(t, s, 1, 'the last step waits for the project\'s step', last);
    await other`INSERT INTO core.upkeep_asks AS a (kind, target, horizon) SELECT 'root', r.target, pg_catalog.pg_current_xact_id()::text::int8
        FROM pg_catalog.unnest(${SPACE_ROOTS}::text[]) AS r(target) ORDER BY 2 ON CONFLICT (kind, target) DO UPDATE SET asked = a.asked + 1`;
    await other`COMMIT`;
    assert.deepEqual(await last, { projectId: w.projectId, spaceId: gone.clusterId, deleted: 'clusters', rows: 1 });
});
