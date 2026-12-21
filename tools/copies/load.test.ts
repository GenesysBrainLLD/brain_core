// The restore's data step (load.ts), on a real cluster: a database's rows loaded into another of the same schema and mark, in one
// transaction, as the replication's role loads them -- no deferred trigger writing again what the copy holds, a project's erasure mark at
// the commit among them --, every Space's two partitions made as its row comes, the sequences where they stood, the upkeep's horizons
// the load's own, every table analyzed; refused into a database that holds rows or another commit's schema; and a failure midway, rows
// counted otherwise than the copy's among them, leaves the database as empty as it found it, partitions, triggers and sequences alike.
//
// @lesson -- red where the load is more than one transaction, where a deferred trigger rewrites a mark, where a Space comes back without
// its partitions, where a sequence or a horizon is left as the new cluster's, or where a refused or failed load leaves anything behind.

import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { after, before, test } from 'node:test';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { loadData, psqlText, type Pg } from './load.ts';

const MARK = 'genesysbrain schema TEST-the-load';
const scratches: ScratchDatabase[] = [];
/**
 * The psql the suites are given (GENESYSBRAIN_PSQL), its folder first on the PATH the load runs psql by, as main.test.ts's sample of the
 * cluster takes it; the PATH as it is where none is given.
 */
const psql = process.env['GENESYSBRAIN_PSQL'];
const PATH = psql === undefined ? process.env['PATH'] ?? '' : `${dirname(psql)}:${process.env['PATH'] ?? ''}`;
const pgOf = (name: string): Pg => {
    const url = new URL(maintenanceUrl());
    return { PATH, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: name };
};
const scratch = async (mark = MARK): Promise<ScratchDatabase> => {
    const made = await createScratchDatabase();
    scratches.push(made);
    await made.sql.unsafe(`COMMENT ON DATABASE "${made.name}" IS '${mark}'`);
    return made;
};
const leaves = async (db: ScratchDatabase): Promise<number> => Number((await db.sql`SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'core' AND c.relispartition`)[0]?.['n']);
const rowsOf = async (db: ScratchDatabase): Promise<string> => JSON.stringify(await db.sql`SELECT
    (SELECT json_agg(p ORDER BY project_id) FROM core.projects p) AS projects, (SELECT json_agg(c ORDER BY project_id, cluster_id) FROM core.clusters c) AS clusters,
    (SELECT json_agg(m ORDER BY project_id) FROM core.erasure_marks m) AS marks, (SELECT json_agg(u ORDER BY subject) FROM core.users u) AS users`);
const counted = async (db: ScratchDatabase): Promise<number> => Number((await db.sql`SELECT
    (SELECT count(*) FROM core.projects) + (SELECT count(*) FROM core.clusters) + (SELECT count(*) FROM core.erasure_marks) + (SELECT count(*) FROM core.users)
    + (SELECT count(*) FROM core.upkeep_asks) AS n`)[0]?.['n']);

let source: ScratchDatabase;
before(async () => {
    source = await scratch();
    await source.sql.unsafe(`
        INSERT INTO core.users (subject) VALUES ('owner-1'), ('owner-2');
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES ('canary', 'owner-1', 'Canary project'), ('second', 'owner-2', 'Second project');
        INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES ('canary', 'space-1', 'First space'), ('canary', 'space-2', 'Second space'),
            ('second', 'space-1', 'Another first');
        UPDATE core.clusters SET deleted_at = now() - interval '1 minute' WHERE cluster_id = 'space-2';`);
    // The erasures' count moved past the 0 the trigger writes at a project's birth, as two erasures leave it.
    await source.sql`UPDATE core.erasure_marks SET mark = 3 WHERE project_id = 'canary'`;
    await source.sql`SELECT nextval('core.receipt_tickets') FROM generate_series(1, 5)`;
    await source.sql.unsafe(`INSERT INTO core.upkeep_asks (kind, target, horizon) SELECT 'table', 'documents', 4000000000`);
});
after(async () => {
    for (const s of scratches) await s.drop();
});

test('the copy\'s rows come back whole in one transaction: its marks as they stood, its Spaces\' partitions, its sequences, horizons of the load\'s', async () => {
    const target = await scratch();
    const loaded = await loadData(pgOf(source.name), pgOf(target.name));
    assert.equal(await rowsOf(target), await rowsOf(source));
    assert.equal(loaded.counts['clusters'], 3);
    assert.equal(loaded.counts['erasure_marks'], 2);
    assert.equal((await target.sql`SELECT mark FROM core.erasure_marks WHERE project_id = 'canary'`)[0]?.['mark'], '3');
    assert.equal(await leaves(target), await leaves(source));
    assert.ok(await leaves(target) >= 6, 'two partitions a Space at least');
    assert.equal((await target.sql`SELECT last_value FROM core.receipt_tickets`)[0]?.['last_value'], '5');
    const [ask] = await target.sql`SELECT horizon, pg_current_xact_id()::text::int8 AS now FROM core.upkeep_asks`;
    assert.ok(Number(ask?.['horizon']) < Number(ask?.['now']), 'the horizon is the load\'s, below the new cluster\'s next transaction');
    assert.deepEqual((await target.sql`SELECT tgname, tgenabled FROM pg_trigger WHERE NOT tgisinternal AND tgenabled <> 'O'`).length, 0, 'every trigger as the schema made it');
    assert.ok((await target.sql`SELECT last_analyze FROM pg_stat_user_tables WHERE schemaname = 'core' AND relname = 'clusters'`)[0]?.['last_analyze'] !== null, 'analyzed');
    assert.equal(await psqlText(pgOf(target.name), 'SELECT count(*) FROM core.clusters WHERE deleted_at IS NOT NULL'), '1', 'a deletion\'s mark kept, its deletion still due');
});

test('refused into a database that holds rows, or another commit\'s schema, before any write', async () => {
    const filled = await scratch();
    await loadData(pgOf(source.name), pgOf(filled.name));
    const before = await rowsOf(filled);
    await assert.rejects(loadData(pgOf(source.name), pgOf(filled.name)), /holds rows already/);
    assert.equal(await rowsOf(filled), before);
    const other = await scratch('genesysbrain schema TEST-another-commit');
    await assert.rejects(loadData(pgOf(source.name), pgOf(other.name)), /another commit's/);
    const unmarked = await scratch('an operator note');
    await assert.rejects(loadData(pgOf(source.name), pgOf(unmarked.name)), /no schema the schema's step made/);
    assert.equal(await counted(other) + await counted(unmarked), 0);
});

test('a load that fails midway leaves the database as it found it: no row, no partition, every trigger as the schema made it', async () => {
    const target = await scratch();
    // A rule of the target alone that the copy's third table breaks: the load reaches it after the Spaces made their partitions.
    await target.sql.unsafe('ALTER TABLE core.erasure_marks ADD CONSTRAINT erasure_marks_lesson_chk CHECK (mark < 3)');
    const leavesBefore = await leaves(target);
    await assert.rejects(loadData(pgOf(source.name), pgOf(target.name)), /erasure_marks_lesson_chk/);
    assert.equal(await counted(target), 0);
    assert.equal(await leaves(target), leavesBefore);
    assert.equal((await target.sql`SELECT count(*) AS n FROM pg_trigger WHERE NOT tgisinternal AND tgenabled <> 'O'`)[0]?.['n'], '0');
});

test('@lesson rows the database counts otherwise than the copy: the load refused inside its transaction, the database as empty as it was, its sequences where they stood', async () => {
    const target = await scratch();
    // A trigger of the target alone, fired even as the replication's role loads, that drops a project of the copy as it comes.
    await target.sql.unsafe(`CREATE FUNCTION core.lesson_drops() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF NEW.project_id = 'second' THEN RETURN NULL; END IF; RETURN NEW; END $$;
        CREATE TRIGGER lesson_drops BEFORE INSERT ON core.projects FOR EACH ROW EXECUTE FUNCTION core.lesson_drops();
        ALTER TABLE core.projects ENABLE ALWAYS TRIGGER lesson_drops;`);
    const sequence = async (): Promise<string> => JSON.stringify(await target.sql`SELECT last_value, is_called FROM core.receipt_tickets`);
    const [sequenceBefore, leavesBefore] = [await sequence(), await leaves(target)];
    await assert.rejects(loadData(pgOf(source.name), pgOf(target.name)), /ERROR: {2}the database's rows are not the copy's: projects$/);
    assert.equal(await counted(target), 0);
    assert.equal(await leaves(target), leavesBefore);
    assert.equal(await sequence(), sequenceBefore, 'its sequence not set by a load that failed');
});
