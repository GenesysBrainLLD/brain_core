// A project marked deleted and then deleted by the worker (deletions.ts, purgeProjectStep), a step a transaction: each Space of it through
// a Space's steps, its partitions dropped at its last, then its own rows a table at a time, leaves first, then its row -- no table of core
// holds a row of it, another project keeps every row of its own. A write holding the project FOR KEY SHARE stops none of its steps, its
// row's delete waiting for it; a step Postgres reports a deadlock's victim is tried again in its call; a project whose step fails is put off
// on its row, the others deleted. The documents are written by the route's statement and the stages themselves (testing/stageWorld.ts).

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lexiconOfSpace, recordVectorsOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { keptRow, UNTOLD } from '../masker/testing/untold.ts';
import { createDeletionRunner, END_USER_KEPT_MS } from '../worker/deletionRunner.ts';
import { deletedRow, DELETION_KEPT_MS, earliestDue, nextDeletionDue, PROJECT_ROWS, purgeDeletedProject, purgeProjectStep, type ProjectPurged, type PurgeStep } from './deletions.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { held } from './testing/held.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { laterDoubles, laterPorts, lockWaits, receive, stageKey, stageWorld, throughStages, WAITS, type StageWorld } from './testing/stageWorld.ts';
import { NO_END_USER_TAKEN } from './upkeep.ts';
import { beginRound, nextRound } from './writerIndexes.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const PERSON = `[PERSON_${'b7'.repeat(8)}]`;

/** A document of the world's Space through its three stages: its passages, records, words, vectors, writes and dictionaries. */
async function staged(w: StageWorld, content: string): Promise<void> {
    const doubles = laterDoubles([PERSON]);
    const written = await receive(s, w, { content });
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the control: its third stage committed');
}

/** The rows of the project in every table of core with a project's column, by table: every table that holds a project's rows has one. */
async function rowsOfProject(projectId: string): Promise<Record<string, number>> {
    const tables = await s.sql<Array<{ table_name: string }>>`SELECT c.table_name FROM information_schema.columns c
        JOIN pg_catalog.pg_class k ON k.relname = c.table_name AND k.relnamespace = 'core'::pg_catalog.regnamespace
        WHERE c.table_schema = 'core' AND c.column_name = 'project_id' AND k.relkind IN ('r', 'p') AND NOT k.relispartition ORDER BY 1`;
    const counted: Record<string, number> = {};
    for (const { table_name: table } of tables) {
        const [{ n }] = await s.sql.unsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM core."${table}" WHERE project_id = $1::text`, [projectId]);
        if (n > 0) counted[table] = n;
    }
    return counted;
}

/** Whether each Space's two partitions are there. */
async function partitionsOf(projectId: string, clusterIds: readonly string[]): Promise<boolean[]> {
    const there: boolean[] = [];
    for (const clusterId of clusterIds) {
        const key = spaceKeyOf(projectId, clusterId);
        const [{ lexicon, vectors }] = await s.sql<Array<{ lexicon: boolean; vectors: boolean }>>`SELECT
            pg_catalog.to_regclass(${`core.${lexiconOfSpace(key).partition}`}) IS NOT NULL AS lexicon,
            pg_catalog.to_regclass(${`core.${recordVectorsOfSpace(key).partition}`}) IS NOT NULL AS vectors`;
        there.push(lexicon, vectors);
    }
    return there;
}

/** Every step the worker takes until no project is marked, in order. */
async function steps(): Promise<ProjectPurged[]> {
    const taken: ProjectPurged[] = [];
    for (let step = await purgeDeletedProject(s.db, due(), INGEST_QUEUE_BATCH); step !== null; step = await purgeDeletedProject(s.db, due(), INGEST_QUEUE_BATCH)) taken.push(step);
    return taken;
}

/** The worker's instant once every mark the lesson made is due: DELETION_KEPT_MS past now, and a second past the database's clock's microseconds. */
const due = () => Date.now() + DELETION_KEPT_MS + 1_000;

test('a project marked deleted is deleted by the worker a Space a step, then its row: no table of core holds a row of it; another project keeps every row', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const second: StageWorld = { ...w, clusterId: 'second' };
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, 'second', 'Second')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, 'second', ${w.writer}, ${w.owner})`;
    await staged(w, `TEST ${PERSON} signed the lease of the depot.`);
    await staged(second, `TEST ${PERSON} renewed the lease of the yard.`);
    await stageKey(s, w);
    await apiKeyWorld(s).admin(w.projectId, `TEST-admin-${w.projectId}`, w.owner);
    const other = await stageWorld(s);
    await staged(other, `TEST ${PERSON} read the lease of the depot.`);
    const before = await rowsOfProject(w.projectId);
    const kept = await rowsOfProject(other.projectId);
    t.diagnostic(`the deleted project's rows before: ${JSON.stringify(before)}`);
    for (const table of ['projects', 'clusters', 'documents', 'passages', 'passage_lexicon', 'api_keys', 'apps', 'project_admins', 'vocabulary_units']) {
        assert.ok((before[table] ?? 0) > 0, `the control: ${table} holds the project`);
    }
    assert.deepEqual(await partitionsOf(w.projectId, ['default', 'second']), [true, true, true, true], 'the control: its Spaces\' partitions there');
    assert.deepEqual(await steps(), [], 'a project not marked is not taken');
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    assert.deepEqual(await steps(), [{ projectId: w.projectId, spaceId: 'default' }, { projectId: w.projectId, spaceId: 'second' }, { projectId: w.projectId, spaceId: null }],
        'each Space in a step of its own, then its row');
    assert.deepEqual(await rowsOfProject(w.projectId), {}, 'no table of core holds a row of it');
    assert.deepEqual(await partitionsOf(w.projectId, ['default', 'second']), [false, false, false, false], 'its Spaces\' partitions dropped');
    assert.deepEqual(await rowsOfProject(other.projectId), kept, 'the other project keeps every row');
});

// @lesson -- red with the project's row taken FOR UPDATE by the worker's step (deletions.ts, purgeDeletedProject): a write holding it FOR KEY
// SHARE, as an ingest's statement takes it, had the step skip the project, and its deletion waited for a pass that nothing asks.
test('a write holding a project marked deleted FOR KEY SHARE stops none of the worker\'s steps: its Space deleted at once, its row once the write has ended', WAITS, async (t) => {
    const w = await stageWorld(s);
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const holding = new Promise<void>((resolve) => { taken = resolve; });
    const write = s.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.projects WHERE project_id = ${w.projectId} FOR KEY SHARE`;
        taken();
        await released;
    });
    t.after(() => release());
    await holding;
    assert.deepEqual(await purgeDeletedProject(s.db, due(), INGEST_QUEUE_BATCH), { projectId: w.projectId, spaceId: 'default' }, 'its Space deleted while the write holds the project');
    const last = purgeDeletedProject(s.db, due(), INGEST_QUEUE_BATCH);
    await lockWaits(t, s, 1, 'the project\'s row\'s delete, on the write\'s hold', last);
    release();
    await write;
    assert.deepEqual(await last, { projectId: w.projectId, spaceId: null }, 'its row deleted once the write ended');
    assert.deepEqual(await rowsOfProject(w.projectId), {});
});

// @lesson -- red with a step tried once (deletions.ts, inTransaction, ATTEMPTS): the step Postgres reported a deadlock's victim failed, and
// the deletion waited for the runner's next pass, after its pause.
test('a step of a project\'s deletion that Postgres reports a deadlock\'s victim is tried again in its call, and deletes the project\'s row', WAITS, async (t) => {
    const w = await stageWorld(s);
    await s.sql`DELETE FROM core.clusters WHERE project_id = ${w.projectId}`;
    // The row's delete refused once as a deadlock's victim's is, 40P01, by a trigger of the lesson's own: a sequence counts its calls, since
    // nothing a failed statement wrote survives it.
    await s.sql.unsafe(`CREATE SEQUENCE core.lesson_breaks;
        CREATE FUNCTION core.lesson_break() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$ BEGIN
            IF nextval('core.lesson_breaks') = 1 THEN RAISE EXCEPTION 'a deadlock''s victim' USING ERRCODE = '40P01'; END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_break BEFORE DELETE ON core.projects FOR EACH ROW EXECUTE FUNCTION core.lesson_break()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER lesson_break ON core.projects; DROP FUNCTION core.lesson_break(); DROP SEQUENCE core.lesson_breaks'));
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    assert.deepEqual(await purgeDeletedProject(s.db, due(), INGEST_QUEUE_BATCH), { projectId: w.projectId, spaceId: null }, 'its row deleted in the call');
    const [{ calls }] = await s.sql<Array<{ calls: string }>>`SELECT last_value::text AS calls FROM core.lesson_breaks`;
    assert.equal(calls, '2', 'refused once, tried again');
    assert.deepEqual(await rowsOfProject(w.projectId), {});
});

// @lesson -- red with a project deleted by the worker as soon as it is marked (deletions.ts, purgeDeletedProject, DELETION_KEPT_MS): a
// reader that found it live before the mark named its Spaces' partitions once the worker had dropped them.
test('a project marked deleted keeps its Spaces and their partitions until DELETION_KEPT_MS has passed since its mark', WAITS, async () => {
    const w = await stageWorld(s);
    const [{ at }] = await s.sql<Array<{ at: number }>>`UPDATE core.projects SET deleted_at = pg_catalog.date_trunc('milliseconds', pg_catalog.now())
        WHERE project_id = ${w.projectId} RETURNING (pg_catalog.date_part('epoch', deleted_at) * 1000)::pg_catalog.float8 AS at`;
    assert.equal(await purgeDeletedProject(s.db, at + DELETION_KEPT_MS - 1, INGEST_QUEUE_BATCH), null, 'not due a millisecond before');
    assert.deepEqual(await partitionsOf(w.projectId, ['default']), [true, true], 'its Space\'s partitions there');
    assert.deepEqual(await purgeDeletedProject(s.db, at + DELETION_KEPT_MS, INGEST_QUEUE_BATCH), { projectId: w.projectId, spaceId: 'default' }, 'due once it has passed');
    assert.equal((await steps()).length, 1, 'then its row');
});

// @lesson -- red with a project's failing step ending the runner's pass, or a project put off taken again in its pass (deletions.ts,
// purgeProjectStep, purge_available_at; putOffPurge): one project that could not be deleted held up every project after it, or its pass.
test('a project whose deletion fails is put off and the projects after it are deleted; it stays marked, its put-off on its row', WAITS, async (t) => {
    const [stuck, next] = [await stageWorld(s), await stageWorld(s)];
    await s.sql`UPDATE core.projects SET deleted_at = now() - interval '1 second' WHERE project_id = ${stuck.projectId}`;
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${next.projectId}`;
    // The older project's Space's delete refused, as a statement past its bound is, by a trigger of the lesson's own.
    await s.sql.unsafe(`CREATE FUNCTION core.lesson_stuck() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF OLD.project_id = '${stuck.projectId}' THEN RAISE EXCEPTION 'past its bound' USING ERRCODE = '57014'; END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_stuck BEFORE DELETE ON core.clusters FOR EACH ROW EXECUTE FUNCTION core.lesson_stuck()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER IF EXISTS lesson_stuck ON core.clusters; DROP FUNCTION IF EXISTS core.lesson_stuck()'));
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: due });
    t.after(() => runner.close());
    const passed = await within(runner.pass(), 10_000, 'still in its pass');
    assert.equal(passed, 2, 'the project after it deleted, its Space and its row, in a pass that ended');
    const left = await s.sql<Array<{ project_id: string; attempts: number; failure: string }>>`SELECT project_id, purge_attempts AS attempts, purge_failure AS failure
        FROM core.projects WHERE project_id IN (${stuck.projectId}, ${next.projectId})`;
    assert.deepEqual(left.map((r) => [r.project_id, r.attempts, r.failure]), [[stuck.projectId, 1, 'statement_bound']], 'the failing project still marked and put off, the next one gone');
    const [{ until }] = await s.sql<Array<{ until: number }>>`SELECT (pg_catalog.date_part('epoch', purge_available_at) * 1000)::pg_catalog.float8 AS until
        FROM core.projects WHERE project_id = ${stuck.projectId}`;
    assert.equal(earliestDue(await nextDeletionDue(s.db, END_USER_KEPT_MS)), until, 'the next instant due its pause\'s end, which its row holds');
    await runner.close();
    await s.sql.unsafe('DROP TRIGGER lesson_stuck ON core.clusters; DROP FUNCTION core.lesson_stuck()');
    assert.equal(await purgeDeletedProject(s.db, due(), INGEST_QUEUE_BATCH), null, 'not taken before its pause has passed');
    const later = () => due() + 60_000;
    assert.notEqual(await purgeDeletedProject(s.db, later(), INGEST_QUEUE_BATCH), null, 'the control: taken once it can be deleted, its pause passed');
    while (await purgeDeletedProject(s.db, later(), INGEST_QUEUE_BATCH) !== null);
});

/** The rows of the project in each table a step of its own takes, in the steps' order. */
async function projectRows(projectId: string): Promise<Record<string, number>> {
    const counted: Record<string, number> = {};
    for (const table of Object.keys(PROJECT_ROWS)) {
        const [{ n }] = await s.sql.unsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM core.${table} WHERE project_id = $1`, [projectId]);
        counted[table] = n;
    }
    return counted;
}

// @lesson -- red with a project's own rows left to its row's cascade (deletions.ts, purgeProjectStep, PROJECT_ROWS): every row of the project
// its Spaces did not hold went in its last step's one transaction, whatever their number. @lesson -- red with a project's Space deleted as a
// Space marked of its own is (deletions.ts, spaceStep, `keep`): each Space of it asked its project's identity step, for a project going.
// @lesson -- red with the claim writing every project it takes (deletions.ts, purgeProjectStep, `again`): each step of a project never put
// off wrote a new version of its row, where its first alone writes it, its upkeep owed from then.
test('a project is deleted a step a transaction: each Space of it through a Space\'s steps, its partitions dropped at its last, then its own rows a table at a time, leaves first, then its row', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const second: StageWorld = { ...w, clusterId: 'second_steps' };
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, ${second.clusterId}, 'Second')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, ${second.clusterId}, ${w.writer}, ${w.owner})`;
    await staged(w, `TEST ${PERSON} signed the lease of the pier.`);
    await staged(second, `TEST ${PERSON} renewed the lease of the shed.`);
    const key = await stageKey(s, w);
    await apiKeyWorld(s).admin(w.projectId, `TEST-admin-${w.projectId}`, w.owner);
    await s.sql`INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest) VALUES (${`eu_${'a'.repeat(24)}`}, ${w.projectId}, ${key.appId}, ${'a'.repeat(64)})`;
    await s.sql`INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
        VALUES (${w.projectId}, 'subject', ${w.owner}, 'api_key_revoked', 'api_keys', ${`api_keys:${key.keyId}`})`;
    await s.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${w.projectId}, 'EMAIL', 'forbidden')`;
    await s.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext)
        VALUES (${w.projectId}, 1, NULL, '', 1, ${`${'r'.repeat(42)}A`}, ${Buffer.alloc(60, 9)})`;
    // A closing grant of a type, the project's own, and one of its second Space, which that Space's steps take.
    for (const [grant, type, space] of [['a', 'typ_' + 'a'.repeat(24), null], ['b', null, second.clusterId]] as const) {
        await s.sql`INSERT INTO core.closing_grants (project_id, grant_id, writers, type_id, cluster_id, granted_by, granted_at, idempotency_key_digest, request_fingerprint)
            VALUES (${w.projectId}, ${`grt_${grant.repeat(24)}`}, ${[key.appId, key.keyId]}::text[], ${type}, ${space}, ${w.owner}, now(), ${grant.repeat(64)}, ${'e'.repeat(64)})`;
    }
    // A name of it kept past a Space that went before it.
    await s.sql`INSERT INTO core.entity_canonicals (project_id, entity_id, sealed, checked) SELECT project_id, entity_id, ${Buffer.from(keptRow('ab'), 'base64url')}, 0 FROM core.entity_identity
        WHERE project_id = ${w.projectId}`;
    const before = await projectRows(w.projectId);
    t.diagnostic(`the project's own rows before: ${JSON.stringify(before)}`);
    const [{ asked }] = await s.sql<Array<{ asked: number }>>`SELECT requested::int AS asked FROM core.identity_steps WHERE project_id = ${w.projectId}`;
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    const markOf = async () => (await s.sql<Array<{ version: string; owed: boolean }>>`SELECT xmin::text AS version, purge_owed AS owed FROM core.projects
        WHERE project_id = ${w.projectId}`)[0];
    const marked = await markOf();
    const versions: Array<string | undefined> = [];
    const steps: PurgeStep[] = [];
    let partitions: boolean[] = [];
    const spacesLeft = async () => (await s.sql`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId}`).length;
    while (await spacesLeft() > 0) {
        const step = await purgeProjectStep(s.db, due(), 1);
        assert.ok(step !== null && step.spaceId !== null, 'a step of a Space of it while one is left');
        steps.push(step);
        if (step.deleted === 'clusters') partitions = [...partitions, ...await partitionsOf(w.projectId, [step.spaceId])];
        const mark = await markOf();
        assert.deepEqual([marked?.owed, mark?.owed], [false, true], 'its upkeep owed from its first step');
        versions.push(mark?.version);
    }
    assert.deepEqual([versions[0] !== marked?.version, new Set(versions).size], [true, 1], 'its first step writes its row, and no step after it');
    const [{ now }] = await s.sql<Array<{ now: number }>>`SELECT requested::int AS now FROM core.identity_steps WHERE project_id = ${w.projectId}`;
    assert.equal(now, asked, 'no step of its Spaces asked its identity step');
    const left = await projectRows(w.projectId);
    const filled = Object.keys(left).filter((table) => left[table]! > 0);
    for (const table of ['api_keys', 'end_users', 'apps', 'audit_logs', 'enclave_wraps', 'entity_canonicals', 'entity_identity', 'erasure_marks', 'exit_switches', 'identity_steps',
        'project_admins', 'closing_grants', 'record_types']) assert.ok(filled.includes(table), `the control: ${table} holds the project once its Spaces are gone`);
    assert.deepEqual((await s.sql`SELECT grant_id FROM core.closing_grants WHERE project_id = ${w.projectId}`).map((r) => r.grant_id), [`grt_${'a'.repeat(24)}`],
        'its grant of a type alone left: its Space\'s went with its Space');
    const own: string[] = [];
    for (let step = await purgeProjectStep(s.db, due(), 1); step !== null; step = await purgeProjectStep(s.db, due(), 1)) {
        assert.equal(step.spaceId, null, 'no Space left to step');
        steps.push(step);
        own.push(step.deleted);
        if (deletedRow(step)) break;
    }
    const spaces = steps.filter((step) => step.spaceId !== null);
    t.diagnostic(`its Spaces' steps: ${spaces.map((step) => `${step.spaceId}:${step.deleted}`).join(', ')}; its own: ${own.join(', ')}`);
    assert.deepEqual(spaces.filter((step) => step.deleted === 'clusters').map((step) => step.spaceId), ['default', second.clusterId], 'each Space in steps of its own, then its row');
    assert.deepEqual([...new Set(own)], [...filled, 'projects'], 'then each table of its own rows in its turn, leaves first, then its row');
    assert.ok(steps.every((step) => step.rows === 1), 'a document or a row a step, the batch the lesson asks');
    assert.deepEqual(partitions, [false, false, false, false], 'each Space\'s partitions dropped at its last step');
    assert.deepEqual(await rowsOfProject(w.projectId), {}, 'no table of core holds a row of it');
});

// @lesson -- red with a table that names a project left out of its steps' list, or listed after a table it names (deletions.ts, PROJECT_ROWS):
// its rows went in the cascade of the project's row at its last step, or of another table's step, whatever their number.
test('every table the keys reach from a project but through its Spaces is taken by a step of its own, each before the tables it names', async () => {
    const reached = (await s.sql<Array<{ table: string }>>`WITH RECURSIVE reached(rel) AS (
            SELECT 'core.projects'::pg_catalog.regclass::pg_catalog.oid
            UNION
            SELECT c.conrelid FROM pg_catalog.pg_constraint c JOIN reached r ON c.confrelid = r.rel
            WHERE c.contype = 'f' AND c.conparentid = 0 AND c.confdeltype IN ('c', 'n') AND c.conrelid <> 'core.clusters'::pg_catalog.regclass
        )
        SELECT k.relname::text AS table FROM reached r JOIN pg_catalog.pg_class k ON k.oid = r.rel WHERE k.relname <> 'projects' ORDER BY 1`).map((r) => r.table);
    const listed = Object.keys(PROJECT_ROWS);
    assert.deepEqual([...listed].sort(), reached, 'its steps\' tables: every table the keys reach from it but through its Spaces');
    const keys = await s.sql<Array<{ child: string; parent: string }>>`SELECT k.relname::text AS child, p.relname::text AS parent FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_class k ON k.oid = c.conrelid JOIN pg_catalog.pg_class p ON p.oid = c.confrelid
        WHERE c.contype = 'f' AND c.conparentid = 0 AND c.connamespace = 'core'::pg_catalog.regnamespace`;
    const late = keys.filter((k) => k.child !== k.parent && listed.includes(k.child) && listed.includes(k.parent) && listed.indexOf(k.child) > listed.indexOf(k.parent));
    assert.deepEqual(late, [], 'each table before every table it names');
});

/** The roots a project's deletion asks the upkeep of (deletions.ts, PROJECT_ROOTS). */
const PROJECT_ROOTS = ['projects', 'vocabulary_counts', 'vocabulary_parts'];

/** The asks of each root of a project's deletion and of a Space's since the lesson emptied the asks, by root; none where none was made. */
async function rootsAsked(): Promise<Record<string, number>> {
    const rows = await s.sql<Array<{ target: string; asked: number }>>`SELECT target, asked::int AS asked FROM core.upkeep_asks
        WHERE kind = 'root' AND target = ANY(${[...PROJECT_ROOTS, 'api_keys', 'clusters', 'identity_steps']}::text[]) ORDER BY target`;
    return Object.fromEntries(rows.map((r) => [r.target, r.asked]));
}

const each = (asked: number) => Object.fromEntries(PROJECT_ROOTS.map((root) => [root, asked]));

/** Every project the lessons before left marked deleted, at an instant each is due, and the asks emptied: what a lesson then reads is its own. */
async function nothingMarked(): Promise<void> {
    while (await purgeDeletedProject(s.db, Date.now() + 24 * 60 * 60_000, INGEST_QUEUE_BATCH) !== null);
    await s.sql`DELETE FROM core.upkeep_asks`;
}

/** The project's put-off as its row holds it, and its documents left. */
const putOff = async (projectId: string) => (await s.sql<Array<{ attempts: number; failure: string | null; documents: number }>>`SELECT p.purge_attempts AS attempts,
    p.purge_failure AS failure, (SELECT count(*)::int FROM core.documents d WHERE d.project_id = p.project_id) AS documents FROM core.projects p WHERE p.project_id = ${projectId}`)[0];

// @lesson -- red with a put-off that asks the upkeep whatever is owed (deletions.ts, putOffPurge, `owed`): a project whose first step is put
// off, nothing of it deleted, asks the upkeep of its whole reach at each pause.
test('a project whose first step is put off, nothing of it deleted, asks no upkeep; its last step asks the upkeep of its roots', WAITS, async (t) => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the ferry.`);
    await nothingMarked();
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    // Its first step, its Space's document's deletion, refused, as a statement past its bound is, by a trigger of the lesson's own.
    await s.sql.unsafe(`CREATE FUNCTION core.lesson_first() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF OLD.project_id = '${w.projectId}' THEN RAISE EXCEPTION 'past its bound' USING ERRCODE = '57014'; END IF; RETURN OLD; END $$;
        CREATE TRIGGER lesson_first BEFORE DELETE ON core.documents FOR EACH ROW EXECUTE FUNCTION core.lesson_first()`);
    t.after(() => s.sql.unsafe('DROP TRIGGER IF EXISTS lesson_first ON core.documents; DROP FUNCTION IF EXISTS core.lesson_first()'));
    let clock = due();
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 0, 'the control: nothing of it deleted');
    assert.deepEqual(await putOff(w.projectId), { attempts: 1, failure: 'statement_bound', documents: 1 }, 'the control: put off at its first step, its document kept');
    assert.deepEqual(await rootsAsked(), {}, 'no upkeep asked: nothing of it deleted');
    await s.sql.unsafe('DROP TRIGGER lesson_first ON core.documents; DROP FUNCTION core.lesson_first()');
    clock += 5_000;
    await runner.pass();
    assert.equal(await putOff(w.projectId), undefined, 'its Spaces and its row deleted once its document can be');
    assert.deepEqual(await rootsAsked(), each(1), 'its last step asks the upkeep of its roots');
});

// @lesson -- red with a project's put-off asking a Space's roots (deletions.ts, putOffPurge, PROJECT_ROOTS): what its steps deleted past a
// Space's reach waited dead for its last step. @lesson -- red with a claim that leaves its upkeep unowed, or a put-off that keeps the debt it
// asks (purgeProjectStep, `again`; putOffPurge, purge_owed): its first put-off asked nothing, or its second, nothing deleted since, again; and red
// with a put-off counted as the deletion's end (putOffPurge, NO_END_USER_TAKEN): a round of the indexes for each, and another at its end.
test('a project whose step is put off twice in a row asks the upkeep of its roots once, at the put-off after the steps that deleted; its last step asks them again', WAITS, async (t) => {
    const w = await stageWorld(s);
    await staged(w, `TEST ${PERSON} signed the lease of the wharf.`);
    await nothingMarked();
    await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM core.passage_lexicon LIMIT 1`);
    let clock = due();
    const runner = createDeletionRunner({ masker: UNTOLD, database: { db: s.db } as DatabaseHandle, now: () => clock });
    t.after(() => runner.close());
    assert.equal(await runner.pass(), 0, 'the control: its Space\'s last step put off, its partitions\' parent held');
    assert.deepEqual(await rootsAsked(), each(1), 'the put-off after the steps that deleted its Space\'s document and rows asks the upkeep of the project\'s roots, no Space\'s');
    await s.sql`UPDATE core.upkeep_asks SET served = asked`;
    assert.equal(await nextRound(s.db, Date.now()), null, 'no round waited for: it is not over');
    clock += 5_000;
    assert.equal(await runner.pass(), 0);
    assert.deepEqual(await putOff(w.projectId), { attempts: 2, failure: 'lock_held', documents: 0 }, 'the control: put off again, nothing deleted since');
    assert.deepEqual(await rootsAsked(), each(1), 'the second put-off asks nothing');
    await letGo();
    clock += 10_000;
    await runner.pass();
    assert.equal(await putOff(w.projectId), undefined, 'its Space and its row deleted once the parent is free');
    assert.deepEqual(await rootsAsked(), each(2), 'its last step asks the upkeep of its roots');
});

// @lesson -- red with a project's deletion that begins no round of the indexes that keep an app's end user (writerIndexes.ts, WRITERS, counts), or says at its end that it took none (deletions.ts,
// PROJECT_ROOTS): whoever was its apps' stayed there, and so where a worker of a release that says nothing had taken them before this one took the rest; with a round for each step, not for the
// last; and with its end users taken before the rows that name them in such an index (PROJECT_ROWS): rebuilt then, it keeps them.
test('a project\'s deletion asks the round of the indexes that keep an app\'s end user once, at its last step, whoever took them, after every other table of such an index', WAITS, async () => {
    const asked = async () => Object.fromEntries((await s.sql<Array<{ target: string; asked: number }>>`SELECT target, asked::int AS asked FROM core.upkeep_asks
        WHERE kind = 'root' AND target IN ('projects', 'end_users', ${NO_END_USER_TAKEN})`).map((row) => [row.target, row.asked]));
    for (const takenBefore of [false, true]) {
        const w = await stageWorld(s), { appId } = await stageKey(s, w);
        for (let n = 0; n < 3; n += 1) await apiKeyWorld(s).endUser(w.projectId, appId);
        await nothingMarked();
        await s.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${w.projectId}`;
        if (takenBefore) await s.sql`DELETE FROM core.end_users WHERE project_id = ${w.projectId}`;
        // Two end users a step, so that a step leaves one to the next.
        while (await purgeDeletedProject(s.db, due(), 2) !== null);
        assert.deepEqual([await rowsOfProject(w.projectId), await asked()], [{}, { projects: 1 }], `its end users taken ${takenBefore ? 'by another release' : 'by its steps'}`);
        await s.sql`UPDATE core.upkeep_asks SET served = asked`;
        assert.notEqual(await nextRound(s.db, Date.now()), null, 'a round waited for');
    }
    await beginRound(s.db, Date.now());
    const keeping = (await s.sql`SELECT DISTINCT t.relname AS name FROM core.upkeep_asks a JOIN pg_catalog.pg_class x ON a.kind = 'index' AND x.relname = a.target
        AND x.relnamespace = 'core'::pg_catalog.regnamespace JOIN pg_catalog.pg_index i ON i.indexrelid = x.oid JOIN pg_catalog.pg_class t ON t.oid = i.indrelid`).map(({ name }) => name as string);
    const taken = Object.keys(PROJECT_ROWS).filter((table) => keeping.includes(table));
    assert.deepEqual([taken.length > 1, taken.at(-1)], [true, 'end_users'], taken.join(', '));
});
