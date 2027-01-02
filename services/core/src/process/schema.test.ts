// The schema's step on databases of its own (schema.ts): the tree's schema made where neither it nor a mark is, the service's role its
// password, then kept, a role found keeping its own where the caller asks it only of one made, the role's settings set again at each start;
// brought from the schema a step starts at, its data kept, to the catalog a first start makes; refused at a mark no step leads from, at a mark
// with no schema and at a schema with no mark, nothing changed; two steps at once, one after the other, and two whole processes at once, the
// password written under the lock with the role's settings; the chain of steps leading from its first mark to the tree's, each from the
// schema its commit delivers; and the step's process, its one line. The delivered roles held alone while it runs, and taken away after.
// Needs a server and the repository's history: a lesson whose commit it does not hold, as the public one holds none of those before 1.0.0, is skipped.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaits } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startupParameters } from '../../../../packages/db/src/index.ts';
import { connectInstaller, scramVerifier } from '../../../../packages/db/src/installer.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { createCoreLogger } from '../log/coreLogger.ts';
import { DELIVERED_ROLES, bareClient, clusterLock, createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { SCHEMA_SETTINGS } from './names.ts';
import { AnotherSchema, deliveredSchema, ensureSchema, markOf, runSchema, settingOf, stepsFrom, type ServicePassword } from './schema.ts';
import { SCHEMA_STEPS } from './schemaSteps.ts';
import { NOTHING_TAKEN, RETIRED_NOTES, retireDerived } from '../repositories/derivedAnswers.ts';
import { rebuildIndex } from '../repositories/indexRebuild.ts';
import { searchPassages } from '../repositories/passageSearch.ts';
import { WALK_US_MOST, readUnitPage } from '../repositories/storeReads.ts';
import { held } from '../repositories/testing/held.ts';
import { WAITS, claimed, embedder, firstPorts, receive, stageJob, stageWorld, threadOf, vectorOf, type StageWorld } from '../repositories/testing/stageWorld.ts';
import { lexiconOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { historyLeftOut } from '../../../../tools/privateDatasets.ts';
import { documentAtThirdStage } from '../../../../tools/tests/testing/recordDocument.ts';

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
const DDL = 'services/core/db/ddl.sql';
const GRANTS = 'services/core/db/grants.sql';
/** A file of the tree a commit holds. */
const atCommit = (commit: string, file: string) => execFileSync('git', ['show', `${commit}:${file}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 });

let free: () => Promise<void>;
const made: ScratchDatabase[] = [];
before(async () => {
    free = await clusterLock(DELIVERED_ROLES, 'alone');
    await dropRoles();
});
after(async () => {
    await rolesAway();
    for (const database of made) await database.drop();
    await dropRoles();
    await free();
});

/**
 * What the delivered roles hold in each database the lessons made dropped, and the roles with the last, the service's given its name, as
 * tools/product/testing/productDatabase.ts takes them away: no suite beside meets the roles with nothing of a live suite's on them.
 */
async function rolesAway(): Promise<void> {
    for (const [index, database] of made.entries()) {
        await database.sql.begin(async (tx) => {
            if ((await tx`SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN ('svc_core', 'svc_core_owner')`).length < 2) return;
            await tx.unsafe('REASSIGN OWNED BY svc_core_owner TO CURRENT_USER');
            await tx.unsafe('DROP OWNED BY svc_core, svc_core_owner');
            if (index < made.length - 1) return;
            await tx.unsafe('DROP ROLE svc_core_owner');
            await tx.unsafe(`ALTER ROLE svc_core RENAME TO "${database.name}"`);
        });
    }
}

/** The delivered roles taken away, once no database the lessons made holds what depends on them. */
async function dropRoles(): Promise<void> {
    const admin = connectInstaller(maintenanceUrl());
    try {
        await admin.run('DROP ROLE IF EXISTS svc_core, svc_core_owner');
    } finally {
        await admin.close();
    }
}

/** A database with nothing installed, dropped after the file's lessons. */
async function empty(): Promise<ScratchDatabase> {
    const database = await createScratchDatabase({ install: false });
    made.push(database);
    return database;
}

const urlOf = (name: string, user?: string, password?: string) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${name}`;
    if (user !== undefined) Object.assign(url, { username: user, password: password ?? '' });
    return url.toString();
};

function installerOf(t: TestContext, name: string) {
    const installer = connectInstaller(urlOf(name));
    t.after(() => installer.close());
    return installer;
}

const markIn = async (database: ScratchDatabase) =>
    (await database.sql<Array<{ mark: string | null }>>`SELECT pg_catalog.shobj_description(oid, 'pg_database') AS mark FROM pg_catalog.pg_database WHERE datname = current_database()`)[0]!.mark;

/** How many steps lead from a schema's mark to the tree's. */
const stepsOn = (from: string): number => stepsFrom(from, deliveredSchema().mark)!.length;

/** The database's catalog of the schema, as lines a first start and an evolution must both make: what Postgres reads back of each object. */
async function catalogOf(database: ScratchDatabase): Promise<string[]> {
    const rows = await database.sql<Array<{ line: string }>>`
        SELECT 'class ' || c.relname || ' ' || c.relkind::text || ' ' || coalesce(c.relacl::text, '') || ' ' || pg_catalog.pg_get_userbyid(c.relowner) AS line
          FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'core'
        UNION ALL
        SELECT 'column ' || c.relname || '.' || a.attname || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' '
               || coalesce(pg_catalog.pg_get_expr(d.adbin, d.adrelid), '')
          FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
         WHERE n.nspname = 'core' AND a.attnum > 0 AND NOT a.attisdropped
        UNION ALL
        SELECT 'constraint ' || c.conrelid::regclass::text || ' ' || c.conname || ' ' || pg_catalog.pg_get_constraintdef(c.oid)
          FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'core'
        UNION ALL
        SELECT 'index ' || pg_catalog.pg_get_indexdef(i.indexrelid)
          FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'core'
        UNION ALL
        SELECT 'function ' || pg_catalog.pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '')
          FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'core' AND p.prokind IN ('f', 'p')
        UNION ALL
        SELECT 'trigger ' || pg_catalog.pg_get_triggerdef(t.oid)
          FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'core' AND NOT t.tgisinternal
        UNION ALL
        SELECT 'setting ' || s.setconfig::text FROM pg_catalog.pg_db_role_setting s
         WHERE s.setdatabase = (SELECT oid FROM pg_catalog.pg_database WHERE datname = current_database()) AND s.setrole = 0
        UNION ALL
        SELECT 'schema ' || n.nspname || ' ' || pg_catalog.pg_get_userbyid(n.nspowner) || ' ' || coalesce(n.nspacl::text, '')
          FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('core', 'extensions', 'public')
        UNION ALL
        SELECT 'default ' || pg_catalog.pg_get_userbyid(d.defaclrole) || ' ' || d.defaclobjtype::text || ' ' || d.defaclacl::text FROM pg_catalog.pg_default_acl d`;
    return rows.map((row) => row.line).sort();
}

/**
 * A database given the schema `commit` delivers, as a first start at that commit gave it, the roles already the server's. A DDL that puts
 * pg_textsearch in pg_catalog makes there the release this server runs, where Postgres makes its composite type for no session but this one.
 */
async function at(t: TestContext, commit: string): Promise<ScratchDatabase> {
    const database = await empty();
    const ddl = atCommit(commit, DDL);
    const installer = installerOf(t, database.name);
    const roles = new Set((await installer.rows<{ rolname: string }>('SELECT rolname FROM pg_catalog.pg_roles')).map((row) => row.rolname));
    const grants = atCommit(commit, GRANTS).split('\n').filter((line) => !roles.has(/^CREATE ROLE "([^"]+)"/.exec(line)?.[1] ?? '')).join('\n');
    await installer.run('SET standard_conforming_strings = on');
    await installer.run('SET allow_system_table_mods = on');
    await installer.run(`${ddl}\n${grants}\nDO $m$ BEGIN EXECUTE format('COMMENT ON DATABASE %I IS %L', current_database(), '${markOf(ddl, atCommit(commit, GRANTS))}'); END $m$;`);
    return database;
}

test('a database that holds no schema is given the tree\'s, the service\'s role made with its password; the next start keeps it, as it is', async (t) => {
    const database = await empty();
    const installer = installerOf(t, database.name);
    assert.deepEqual(await ensureSchema(installer, { verifier: scramVerifier('TEST-the-service'), when: 'made' }), { how: 'made', steps: 0, roleMade: true });
    assert.equal(await markIn(database), deliveredSchema().mark);
    const service = connectInstaller(urlOf(database.name, 'svc_core', 'TEST-the-service'));
    t.after(() => service.close());
    assert.deepEqual(await service.rows('SELECT current_user AS who'), [{ who: 'svc_core' }], 'the service logs in with its password');
    const catalog = await catalogOf(database);
    assert.deepEqual(await ensureSchema(installer, null), { how: 'kept', steps: 0, roleMade: false });
    assert.deepEqual(await catalogOf(database), catalog, 'kept, as it was');
});

// @lesson -- red with the password set at every step whatever its caller asks (schema.ts, passwordSet): ./tools/up's step, which asks it
// where it makes the role, would give a role it finds, another's, a password of its own.
test('a step asked the password where it makes the role leaves one it finds as it was, making the schema or keeping it', async (t) => {
    const database = await empty();
    const asked: ServicePassword = { verifier: scramVerifier('TEST-not-this-one'), when: 'made' };
    assert.deepEqual(await ensureSchema(installerOf(t, database.name), asked), { how: 'made', steps: 0, roleMade: false });
    assert.deepEqual(await ensureSchema(installerOf(t, database.name), asked), { how: 'kept', steps: 0, roleMade: false });
    const service = connectInstaller(urlOf(database.name, 'svc_core', 'TEST-the-service'));
    t.after(() => service.close());
    assert.deepEqual(await service.rows('SELECT current_user AS who'), [{ who: 'svc_core' }], 'the password it had');
    const asking = connectInstaller(urlOf(database.name, 'svc_core', 'TEST-not-this-one'));
    t.after(() => asking.close());
    await assert.rejects(asking.rows('SELECT 1'), /password authentication failed/);
});

// @lesson -- red without the role's settings in its database: a server session a pooler resets (DISCARD ALL) and hands to another client
// is set again with none of the client's settings, Postgres reporting none of them, its path among them; the role's hold them all.
test('the service\'s role holds the client\'s session settings in its database, its path among them: a session that names none, reset, reads them, never the database\'s path', async (t) => {
    const database = await empty();
    await ensureSchema(installerOf(t, database.name), null);
    const service = bareClient(urlOf(database.name, 'svc_core', 'TEST-the-service'));
    t.after(() => service.end({ timeout: 5 }));
    await service.unsafe('DISCARD ALL');
    const policy = Object.entries(startupParameters());
    const read = await service.unsafe<Array<{ name: string; setting: string }>>(`SELECT name, setting FROM pg_catalog.pg_settings WHERE name IN (${policy.map(([name]) => `'${name}'`).join(', ')})`);
    assert.deepEqual(Object.fromEntries(read.map((row) => [row.name, row.setting])), Object.fromEntries(policy));
    assert.deepEqual([...await service.unsafe('SHOW search_path')], [{ search_path: 'pg_catalog, pg_temp' }], 'the client\'s path, pgvector\'s schema off it');
    const other = connectInstaller(urlOf(database.name));
    t.after(() => other.close());
    assert.deepEqual(await other.rows('SHOW search_path'), [{ search_path: 'pg_catalog, extensions, pg_temp' }], 'the control: another role\'s session, the database\'s path');
});

// @lesson -- red with the role's settings written only where the step makes the schema (schema.ts, ensureSchema): one changed between two
// starts of a schema kept stays changed, and the service's sessions run on it.
test('a setting of the service\'s role in its database changed between two starts of one schema is the client\'s again after the next, for a new session and a reset one', async (t) => {
    const database = await empty();
    const installer = installerOf(t, database.name);
    await ensureSchema(installer, null);
    await database.sql.unsafe(`ALTER ROLE svc_core IN DATABASE "${database.name}" SET jit = on`);
    await database.sql.unsafe(`ALTER ROLE svc_core IN DATABASE "${database.name}" RESET search_path`);
    const read = async () => {
        const service = connectInstaller(urlOf(database.name, 'svc_core', 'TEST-the-service'));
        try {
            const fresh = [...await service.rows('SHOW jit'), ...await service.rows('SHOW search_path')];
            await service.run('DISCARD ALL');
            return [fresh, [...await service.rows('SHOW jit'), ...await service.rows('SHOW search_path')]];
        } finally {
            await service.close();
        }
    };
    const changed = [{ jit: 'on' }, { search_path: 'pg_catalog, extensions, pg_temp' }];
    assert.deepEqual(await read(), [changed, changed], 'the control: the change is what a session reads');
    assert.deepEqual(await ensureSchema(installer, null), { how: 'kept', steps: 0, roleMade: false });
    const client = [{ jit: startupParameters()['jit'] }, { search_path: startupParameters()['search_path'] }];
    assert.deepEqual(await read(), [client, client]);
});

// @lesson -- red with a path taken that is no list of plain names (schema.ts, settingOf, PATH_LIST): the role's path is lower case names,
// a comma and a space between two, which SET takes as a list; any other text would go into the role's statement as SQL.
test('the role\'s path is written as the list of plain names it is, and one that is none is refused before any statement', () => {
    assert.equal(settingOf('search_path', 'pg_catalog, pg_temp'),
        "    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET search_path = %s', 'svc_core', pg_catalog.current_database(), 'pg_catalog, pg_temp');\n");
    for (const path of ['pg_catalog; RESET ALL', '"core", pg_temp', 'pg_catalog,pg_temp', 'Core', '']) {
        assert.throws(() => settingOf('search_path', path), /no list of plain names/, path);
    }
});

test('a database at the schema a step starts from is brought to the tree\'s by the steps, its rows kept, its catalog the one a first start makes', async (t) => {
    const first = SCHEMA_STEPS[0]!;
    if (historyLeftOut(t, [first.at])) return;
    const old = await at(t, first.at);
    assert.equal(await markIn(old), first.from, 'the control: the schema of the step\'s commit');
    await old.sql`INSERT INTO core.users (subject) VALUES ('TEST-a-person')`;
    assert.deepEqual(await ensureSchema(installerOf(t, old.name), null), { how: 'evolved', steps: stepsOn(first.from), roleMade: false });
    assert.equal(await markIn(old), deliveredSchema().mark);
    assert.deepEqual((await old.sql`SELECT subject FROM core.users`).map((row) => row.subject), ['TEST-a-person'], 'its rows kept');
    const fresh = await empty();
    await ensureSchema(installerOf(t, fresh.name), null);
    assert.deepEqual(await catalogOf(old), await catalogOf(fresh));
});

// @lesson -- red with the sources' column or the thread's generation left out of the step (schemaSteps.ts), or a step whose rule refuses the rows
// a thread kept before it: a turn, an answer with its sources and a retired one, each kept as it was, none resting on a version of the catalog,
// and a retirement after it moves its thread's generation.
test('a database at the schema before an answer\'s sources took the catalog\'s versions, a thread written in it -- a turn, an answer resting on a document\'s version and a write, a retired answer --, is brought to the tree\'s by the steps: each row as it was, its sources the catalog\'s none, the thread\'s generation 0; then a deletion retires its answer and moves it', async (t) => {
    const step = SCHEMA_STEPS.find((s) => s.sql.includes('"source_types"'))!;
    if (historyLeftOut(t, [step.at])) return;
    const old = await at(t, step.at);
    assert.equal(await markIn(old), step.from, 'the control: the schema of the step\'s commit');
    const w = await stageWorld(old);
    const version = `doc_${'c'.repeat(32)}:1`;
    const ns = 'ab'.repeat(8);
    const thread = await threadOf(old, w, { kind: 'subject', id: w.writer }, [
        { text: 'TEST Who signed?', answer: 'TEST The board.', answerRow: { source_versions: [version], source_writes: [ns] } },
        { text: 'TEST And then?', answer: RETIRED_NOTES.deleted, answerRow: { answer: old.sql.json({}) } },
    ]);
    const rows = async () => (await old.sql<Array<{ position: number; text: string; source_versions: string[]; source_writes: string[] }>>`SELECT position, text, source_versions,
        source_writes FROM core.conversation_messages WHERE conversation_id = ${thread.conversationId} ORDER BY position`).map((m) => [m.position, m.text, m.source_versions, m.source_writes]);
    const before = await rows();
    assert.deepEqual(await ensureSchema(installerOf(t, old.name), null), { how: 'evolved', steps: stepsOn(step.from), roleMade: false });
    assert.equal(await markIn(old), deliveredSchema().mark);
    assert.deepEqual(await rows(), before, 'each row as it was, read again');
    const evolved = async () => [...await old.sql<Array<{ types: string[]; generation: string }>>`SELECT m.source_types AS types, c.generation::text AS generation
        FROM core.conversation_messages m JOIN core.conversations c USING (project_id, cluster_id, conversation_id) WHERE m.conversation_id = ${thread.conversationId} ORDER BY m.position`];
    assert.deepEqual(await evolved(), [{ types: [], generation: '0' }, { types: [], generation: '0' }, { types: [], generation: '0' }, { types: [], generation: '0' }]);
    assert.equal((await retireDerived(old.db, w.projectId, { ...NOTHING_TAKEN, versions: [version] }, 'deleted')).retired, 1, 'a retirement on the evolved rows');
    assert.deepEqual([(await rows()).map(([, text]) => text), (await evolved())[0]!.generation],
        [['TEST Who signed?', RETIRED_NOTES.deleted, 'TEST And then?', RETIRED_NOTES.deleted], '1'], 'the answer retired, its thread\'s generation moved');
});

test('a database whose mark no step leads from is refused, nothing of it changed', async (t) => {
    const database = await empty();
    const installer = installerOf(t, database.name);
    await ensureSchema(installer, null);
    await database.sql.unsafe(`COMMENT ON DATABASE "${database.name}" IS 'genesysbrain schema of another tree'`);
    const catalog = await catalogOf(database);
    await assert.rejects(ensureSchema(installer, null), AnotherSchema);
    assert.deepEqual([await markIn(database), await catalogOf(database)], ['genesysbrain schema of another tree', catalog]);
});

// @lesson -- red with the schema made wherever the schema `core` is not (schema.ts, ensureSchema): a later tree's mark on a database whose
// schema it keeps elsewhere is written over, this tree's schema made beside it.
test('a database with a mark and no schema `core`, a later tree\'s or this one\'s, is refused, its mark and its rows as they were; one with the schema and no mark too', async (t) => {
    for (const mark of ['genesysbrain schema of a later tree', deliveredSchema().mark]) {
        const database = await empty();
        await database.sql.unsafe(`COMMENT ON DATABASE "${database.name}" IS '${mark}'`);
        await database.sql.unsafe('CREATE SCHEMA elsewhere; CREATE TABLE elsewhere.kept (n int); INSERT INTO elsewhere.kept VALUES (42)');
        await assert.rejects(ensureSchema(installerOf(t, database.name), { verifier: scramVerifier('TEST-not-this-one'), when: 'every_start' }), AnotherSchema, mark);
        const schemas = await database.sql`SELECT nspname FROM pg_catalog.pg_namespace WHERE nspname IN ('core', 'elsewhere')`;
        assert.deepEqual([await markIn(database), schemas.map((row) => row.nspname), (await database.sql`SELECT n FROM elsewhere.kept`).map((row) => row.n),
            await logsIn(database, 'TEST-the-service')], [mark, ['elsewhere'], [42], true], mark);
    }
    const database = await empty();
    await ensureSchema(installerOf(t, database.name), null);
    await database.sql.unsafe(`COMMENT ON DATABASE "${database.name}" IS NULL`);
    const catalog = await catalogOf(database);
    await assert.rejects(ensureSchema(installerOf(t, database.name), null), AnotherSchema);
    assert.deepEqual([await markIn(database), await catalogOf(database)], [null, catalog]);
});

// @lesson -- red with any comment of a database taken for a mark, or one that holds a mark's form past its start (schema.ts, MARK_FORM):
// one with an operator's comment, as initdb's own databases carry one, and no schema is refused as another schema's, where it is a first
// start's.
test('a database whose comment is no mark -- an operator\'s, as initdb\'s own databases carry one, or one quoting a mark -- and no schema is given the tree\'s, its comment the mark', async (t) => {
    const database = await empty();
    await database.sql.unsafe(`COMMENT ON DATABASE "${database.name}" IS 'default administrative connection database'`);
    assert.deepEqual(await ensureSchema(installerOf(t, database.name), null), { how: 'made', steps: 0, roleMade: false });
    assert.equal(await markIn(database), deliveredSchema().mark);
    const quoting = await empty();
    await quoting.sql.unsafe(`COMMENT ON DATABASE "${quoting.name}" IS 'an operator''s note on ${deliveredSchema().mark}'`);
    assert.deepEqual(await ensureSchema(installerOf(t, quoting.name), null), { how: 'made', steps: 0, roleMade: false }, 'a mark\'s form past its start is no mark');
    assert.equal(await markIn(quoting), deliveredSchema().mark);
});

test('two steps at once on one database: one makes the schema, the other, after it, keeps it', async (t) => {
    const database = await empty();
    const ensured = await Promise.all([ensureSchema(installerOf(t, database.name), null), ensureSchema(installerOf(t, database.name), null)]);
    assert.deepEqual(ensured.map((each) => each.how).sort(), ['kept', 'made']);
});

test('a database at the schema the last step starts from is brought to the tree\'s by that step alone, its rows kept, its catalog the one a first start makes', async (t) => {
    const last = SCHEMA_STEPS.at(-1)!;
    if (historyLeftOut(t, [last.at])) return;
    const old = await at(t, last.at);
    assert.equal(await markIn(old), last.from, 'the control: the schema of the step\'s commit');
    await old.sql`INSERT INTO core.users (subject) VALUES ('TEST-a-person')`;
    assert.deepEqual(await ensureSchema(installerOf(t, old.name), null), { how: 'evolved', steps: 1, roleMade: false });
    assert.equal(await markIn(old), deliveredSchema().mark);
    assert.deepEqual((await old.sql`SELECT subject FROM core.users`).map((row) => row.subject), ['TEST-a-person'], 'its rows kept');
    const fresh = await empty();
    await ensureSchema(installerOf(t, fresh.name), null);
    assert.deepEqual(await catalogOf(old), await catalogOf(fresh));
});

// @lesson -- red with a document that 1.0.3 read short of its records told of otherwise than one read since, or not at all, or with a row that the step changes
// (schemaSteps.ts; repositories/storeReads.ts, notReadWhole): past the eighth section, at an answer's bound of records, or with no type left to read it by.
test('@lesson the documents that 1.0.3 read short of their records are told of once the step to their index is made, each row as it was; one read whole and one of no type chosen are not', WAITS, async (t) => {
    const step = SCHEMA_STEPS.find(({ sql }) => sql.includes('"documents_not_read_whole_idx"'))!;
    if (historyLeftOut(t, [step.at])) return;
    const old = await at(t, step.at);
    const w = await stageWorld(old);
    const written = async (key: string, residue: Readonly<Record<string, unknown>>) => {
        const id = await documentAtThirdStage(old.sql, { projectId: w.projectId, clusterId: w.clusterId, ownerKind: 'subject', ownerId: w.writer }, `${w.projectId} ${key}`, { published: true }, async () => {});
        await old.sql`UPDATE core.documents SET records_residue = records_residue || ${old.sql.json(residue as never)} WHERE document_id = ${id}`;
        return id;
    };
    const manual = await written('a manual', { sections: 34, unread: 26, dropped: 2 });
    const others = [await written('a dense sheet', { sections: 3, saturated: 1, beyondBound: 4 }), await written('a type refused', { sections: 1, unread: 1, typesRefused: { too_long: 1 } })];
    await written('a memory', { sections: 1, unread: 1 });
    await written('whole', { sections: 2 });
    const rows = async () => (await old.sql<Array<{ row: string }>>`SELECT d::text AS row FROM core.documents d ORDER BY document_id`).map(({ row }) => row);
    const before = await rows();
    assert.deepEqual(await ensureSchema(installerOf(t, old.name), null), { how: 'evolved', steps: stepsOn(step.from), roleMade: false });
    assert.deepEqual(await rows(), before, 'each row as it was');
    const { notWhole } = await readUnitPage(old.db, { reader: { kind: 'subject', subject: w.member }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] }, generation: 0, day: '2026-12-01',
        typeId: 'typ_none', keyFields: [], rows: 1, walkMost: WALK_US_MOST });
    assert.deepEqual(notWhole, { documents: 3, sections: 38, unread: 27, inPart: 1, first: [manual, ...others.sort()] });
});

/** A document of one page by `w`'s writer, its first stage committed, its passage and its words written, and its brief's job claimed and left. */
async function paged(old: ScratchDatabase, w: StageWorld, content: string): Promise<string> {
    const one = await receive(old, w, { content, page: { sourceDoc: `pdf_${randomBytes(8).toString('hex')}`, number: 1 }, publish: true });
    const [job] = await claimed(old, [stageJob(one, 1)]);
    assert.equal((await runStageOne(firstPorts(w, old.db, embedder()), job!)).kind, 'committed');
    await claimed(old, [stageJob(one, 2)]);
    return one.documentId;
}

/** The step that moves pg_textsearch beside pgvector and makes the words' indexes anew. */
const WORDS = SCHEMA_STEPS.find(({ sql }) => sql.includes('CREATE EXTENSION pg_textsearch'))!;

/** How many rows each table of core holds, the empty ones left out. */
async function rowsOf(database: ScratchDatabase): Promise<Record<string, number>> {
    const tables = await database.sql<Array<{ name: string }>>`SELECT c.relname AS name FROM pg_catalog.pg_class c WHERE c.relnamespace = 'core'::regnamespace AND c.relkind = 'r' ORDER BY 1`;
    const counted = await Promise.all(tables.map(async ({ name }) => [name, Number((await database.sql.unsafe(`SELECT count(*) AS n FROM core."${name}"`))[0]!['n'])] as const));
    return Object.fromEntries(counted.filter(([, n]) => n > 0));
}

/** The words' indexes of the Spaces, each as the catalog writes it, and the schema pg_textsearch lives in. */
const lexicons = async (database: ScratchDatabase) => ({
    indexes: (await database.sql<Array<{ line: string }>>`SELECT pg_catalog.pg_get_indexdef(i.indexrelid) AS line FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
        JOIN pg_catalog.pg_am a ON a.oid = c.relam WHERE a.amname = 'bm25' ORDER BY 1`).map((row) => row.line),
    schema: (await database.sql<Array<{ at: string }>>`SELECT extnamespace::regnamespace::text AS at FROM pg_catalog.pg_extension WHERE extname = 'pg_textsearch'`)[0]?.at,
});

/**
 * What a rebuild cut short leaves of its index, by where it was cut, each under the name Postgres gives it: the new one still being built, then
 * built and not yet checked; the old one, once the new has its place, still written to, then neither written nor read.
 */
const LEFTOVERS = [
    { name: 'ccnew', ready: false, live: true }, { name: 'ccnew1', ready: true, live: true }, { name: 'ccold', ready: true, live: true }, { name: 'ccold1', ready: false, live: false },
] as const;

// @lesson -- red with what a rebuild cut short left beside an index kept by a start (schema.ts, leftoversDropped; repositories/indexRebuild.ts, LEFTOVER_INDEXES): the
// index is never rebuilt again, and keeps whom a deletion took; red with somebody's own index taken for one, and with a start that waits for an upkeep, or fails for it.
test('a start drops what a rebuild cut short left beside an index, in whatever state, and no other index; one whose table an upkeep holds is passed over, and goes at the next start', WAITS, async (t) => {
    const database = await empty();
    const installer = installerOf(t, database.name);
    await ensureSchema(installer, null);
    const indexes = async () => (await database.sql<Array<{ name: string }>>`SELECT relname AS name FROM pg_catalog.pg_class
        WHERE relnamespace = 'core'::pg_catalog.regnamespace AND relkind = 'i' ORDER BY relname`).map((row) => row.name);
    const beside = async (table: string, index: string, { name, ready, live }: typeof LEFTOVERS[number]) => {
        await database.sql.unsafe(`CREATE INDEX ${index}_${name} ON core.${table} (project_id)`);
        await database.sql.unsafe(`UPDATE pg_catalog.pg_index SET indisvalid = false, indisready = ${ready}, indislive = ${live} WHERE indexrelid = 'core.${index}_${name}'::regclass`);
    };
    const [schema, bounds] = [await indexes(), await installer.rows('SHOW lock_timeout')];
    await database.sql.unsafe('CREATE INDEX somebodys_own_ccnew ON core.ingest_jobs (state)');
    // What a rebuild of theirs left in a schema of their own, under the same name.
    await database.sql.unsafe('CREATE SCHEMA somebodys_own CREATE TABLE jobs (state text)');
    await database.sql.unsafe('CREATE INDEX somebodys_own_ccnew ON somebodys_own.jobs (state)');
    await database.sql.unsafe("UPDATE pg_catalog.pg_index SET indisvalid = false WHERE indexrelid = 'somebodys_own.somebodys_own_ccnew'::regclass");
    for (const leftover of LEFTOVERS) await beside('ingest_jobs', 'ingest_jobs_writer_idx', leftover);
    await beside('memory_ids', 'memory_ids_writer_idx', LEFTOVERS[0]);
    assert.equal(await rebuildIndex(database.db, 'ingest_jobs_writer_idx'), 'leftover', 'the control: never rebuilt beside what one before it left');
    const letGo = await held(t, database.sql, (q) => q`LOCK TABLE core.memory_ids IN SHARE UPDATE EXCLUSIVE MODE`);
    assert.deepEqual(await ensureSchema(installer, null), { how: 'kept', steps: 0, roleMade: false });
    assert.deepEqual(await indexes(), [...schema, 'memory_ids_writer_idx_ccnew', 'somebodys_own_ccnew'].sort(), 'the one whose table is held, and somebody\'s own');
    await letGo();
    assert.deepEqual(await ensureSchema(installer, null), { how: 'kept', steps: 0, roleMade: false });
    assert.deepEqual(await indexes(), [...schema, 'somebodys_own_ccnew'].sort());
    assert.deepEqual([await rebuildIndex(database.db, 'ingest_jobs_writer_idx'), await installer.rows('SHOW lock_timeout')], ['rebuilt', bounds]);
});

// @lesson -- red with the words' indexes not made again by the step (schemaSteps.ts), a rebuild's leftover of any state not dropped before the
// extension, or the extension left in pg_catalog: the core's search names it beside pgvector, and pg_restore cannot make it anywhere else.
test('@lesson the words\' step moves pg_textsearch beside pgvector and makes each Space\'s words\' index anew, what a rebuild cut short left gone: every row kept, a Space made after it indexed the same, and the search finds the passages written before it', WAITS, async (t) => {
    if (historyLeftOut(t, [WORDS.at])) return;
    const old = await at(t, WORDS.at);
    const w = await stageWorld(old);
    const [survey, seen] = [await paged(old, w, 'TEST The heron survey of the marsh.'), await paged(old, w, 'TEST A heron, seen once.')];
    const { partition, index } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    for (const { name, ready, live } of LEFTOVERS) {
        await old.sql.unsafe(`CREATE INDEX ${index}_${name} ON core.${partition} USING bm25 (lexicon) WITH (text_config = 'english')`);
        await old.sql.unsafe(`UPDATE pg_catalog.pg_index SET indisvalid = false, indisready = ${ready}, indislive = ${live} WHERE indexrelid = 'core.${index}_${name}'::regclass`);
    }
    const before = await rowsOf(old);
    assert.deepEqual([(await lexicons(old)).schema, (await lexicons(old)).indexes.length, before['documents'], before[partition]], ['pg_catalog', 1 + LEFTOVERS.length, 2, 2], 'the control: the schema before the step, its leftovers');
    assert.deepEqual(await ensureSchema(installerOf(t, old.name), null), { how: 'evolved', steps: stepsOn(WORDS.from), roleMade: false });
    assert.deepEqual(await rowsOf(old), before, 'every row kept');
    const after = await lexicons(old);
    assert.deepEqual([after.schema, after.indexes.length], ['extensions', 1]);
    const later = await stageWorld(old);
    const made = lexiconOfSpace(spaceKeyOf(later.projectId, later.clusterId));
    const named = (line: string) => line.replaceAll(made.partition, partition);
    assert.deepEqual((await lexicons(old)).indexes.map(named), [after.indexes[0], after.indexes[0]], 'as the commit that makes a Space makes it');
    const found = await searchPassages(old.db, { reader: { kind: 'subject', subject: w.member }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] }, question: 'heron survey',
        vector: vectorOf('TEST The heron survey of the marsh.'), embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: '2026-12-01' });
    assert.deepEqual([found[0]?.documentId, found.map((row) => row.documentId).sort()], [survey, [survey, seen].sort()]);
});

// @lesson -- red with every index of the extension's dropped by the words' step (schemaSteps.ts), somebody's own among them, and not a word of it; red
// with a partition looked for by its index, or with an extension wanted there: whoever follows Postgres's hint, and drops the extension with all
// that depends on it, is left with no start that goes on, or with Spaces that no search by words reads.
test('@lesson an index of somebody\'s own on a Space\'s partition refuses the words\' step, nothing changed; the extension dropped by hand with all that depends on it, the next start makes each Space\'s index', WAITS, async (t) => {
    if (historyLeftOut(t, [WORDS.at])) return;
    const old = await at(t, WORDS.at);
    const w = await stageWorld(old);
    const heron = await paged(old, w, 'TEST A heron, seen once.');
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    await old.sql.unsafe(`CREATE INDEX somebodys_own ON core.${partition} USING bm25 (lexicon) WITH (text_config = 'simple')`);
    const [catalog, rows] = [await catalogOf(old), await rowsOf(old)];
    await assert.rejects(ensureSchema(installerOf(t, old.name), null), /cannot drop extension pg_textsearch because other objects depend on it/);
    assert.deepEqual([await catalogOf(old), await rowsOf(old), await markIn(old)], [catalog, rows, WORDS.from]);
    await old.sql.unsafe('DROP EXTENSION pg_textsearch CASCADE');
    assert.deepEqual(await ensureSchema(installerOf(t, old.name), null), { how: 'evolved', steps: stepsOn(WORDS.from), roleMade: false });
    assert.deepEqual([(await lexicons(old)).indexes.length, (await lexicons(old)).schema], [1, 'extensions']);
    const found = await searchPassages(old.db, { reader: { kind: 'subject', subject: w.member }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] }, question: 'heron',
        vector: vectorOf('heron'), embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: '2026-12-01' });
    assert.deepEqual(found.map((row) => row.documentId), [heron]);
});

// @lesson -- red with the installer's session under the time limits its database sets (packages/db/src/installer.ts, UNBOUNDED): a step that outlasts
// one is cut at every start, and the core never comes back.
test('@lesson the step runs under no time limit that its database sets', async (t) => {
    if (historyLeftOut(t, [WORDS.at])) return;
    const old = await at(t, WORDS.at);
    const limits = ['statement_timeout', 'transaction_timeout', 'lock_timeout'];
    for (const limit of limits) await old.sql.unsafe(`ALTER DATABASE "${old.name}" SET ${limit} = '2ms'`);
    const installer = installerOf(t, old.name);
    assert.deepEqual(await ensureSchema(installer, null), { how: 'evolved', steps: stepsOn(WORDS.from), roleMade: false });
    assert.deepEqual((await installer.rows<{ setting: string }>(`SELECT setting FROM pg_catalog.pg_settings WHERE name IN ('${limits.join("', '")}')`)).map((row) => row.setting), ['0', '0', '0']);
});

// @lesson -- red with the step's indexes built in parallel (schemaSteps.ts, max_parallel_maintenance_workers): of a Space past some 100,000 passages the
// extension asks for other processes, and where the server has none to give, by its settings or as others hold them all, it fails, at every start.
test('@lesson the words\' step builds each Space\'s index in one process: a server that has no other to give is brought to the tree\'s schema at one start', WAITS, async (t) => {
    if (historyLeftOut(t, [WORDS.at])) return;
    const old = await at(t, WORDS.at);
    const w = await stageWorld(old);
    const heron = await paged(old, w, 'TEST A heron, seen once.');
    const { partition, index } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    // As large to Postgres and to the extension as a Space whose index they build in parallel.
    await old.sql.unsafe(`ALTER TABLE core.${partition} SET (parallel_workers = 2)`);
    await old.sql.unsafe(`UPDATE pg_catalog.pg_class SET reltuples = 200000 WHERE oid = 'core.${partition}'::regclass`);
    await old.sql.unsafe(`ALTER DATABASE "${old.name}" SET max_parallel_workers = 0`);
    const installer = installerOf(t, old.name);
    await assert.rejects(installer.run(`REINDEX INDEX core.${index}`), /could not launch any workers/, 'the control: built as the server\'s settings have it, that index is refused');
    assert.deepEqual(await ensureSchema(installer, null), { how: 'evolved', steps: stepsOn(WORDS.from), roleMade: false });
    const found = await searchPassages(old.db, { reader: { kind: 'subject', subject: w.member }, scope: { projectId: w.projectId, clusterIds: [w.clusterId] }, question: 'heron',
        vector: vectorOf('heron'), embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: '2026-12-01' });
    assert.deepEqual(found.map((row) => row.documentId), [heron]);
    assert.notDeepEqual(await installer.rows('SHOW max_parallel_maintenance_workers'), [{ max_parallel_maintenance_workers: '0' }], 'the setting is the step\'s transaction\'s alone');
});

// @lesson -- red with the server's release not asked before anything is dropped (schemaSteps.ts): on one whose library is older the extension would be
// made again as that one makes it, whose planner looks for its names on the session's path, and every search would fail. The setting's name is the
// lesson's here, since the library alone sets its own.
test('@lesson the words\' step refuses a server whose pg_textsearch is older than 1.7, by its number and with what to do, nothing changed; a later one is taken, whatever its minor\'s digits', async (t) => {
    if (historyLeftOut(t, [WORDS.at])) return;
    const old = await at(t, WORDS.at);
    const catalog = await catalogOf(old);
    const asked = WORDS.sql.replaceAll("'pg_textsearch.library_version'", "'lesson.library_version'");
    assert.notEqual(asked, WORDS.sql, 'the step reads the library\'s release');
    for (const release of ['1.6.1', '1.5.1', '0.9.0']) {
        const installer = installerOf(t, old.name);
        await assert.rejects(installer.run(`SET LOCAL lesson.library_version = '${release}';\n${asked}`), (error: Error) => error.message === `the server runs pg_textsearch ${release}, where `
            + 'this schema needs 1.7.0 or later: install the version tools/db/textsearch.sh pins, restart the server, then start again; nothing is changed', release);
    }
    assert.deepEqual([await catalogOf(old), await markIn(old), (await lexicons(old)).schema], [catalog, WORDS.from, 'pg_catalog']);
    await installerOf(t, old.name).run(`SET LOCAL lesson.library_version = '1.10.0-dev';\n${asked}`);
    assert.equal((await lexicons(old)).schema, 'extensions');
});

// @lesson -- red with each step looked for from the chain's first mark (schema.ts, stepsFrom): a chain of two steps leads nowhere.
test('the steps lead from the first one\'s mark to the tree\'s, each from the schema its commit delivers; a chain of two leads through both in their order; one that turns on itself leads nowhere', (t) => {
    assert.notEqual(stepsFrom(SCHEMA_STEPS[0]!.from, deliveredSchema().mark), null, 'a change of the DDL or the grants writes its step');
    const two = [{ from: 'b', to: 'c', at: '', sql: '' }, { from: 'a', to: 'b', at: '', sql: '' }];
    assert.deepEqual(stepsFrom('a', 'c', two)?.map((step) => `${step.from}>${step.to}`), ['a>b', 'b>c']);
    const turning = [{ from: 'a', to: 'b', at: '', sql: '' }, { from: 'b', to: 'a', at: '', sql: '' }];
    assert.deepEqual([stepsFrom('a', 'c', turning), stepsFrom('a', 'a', turning), stepsFrom('a', 'b', turning)?.length], [null, [], 1]);
    // Each step's commit, read last: where the history lacks one, as the public one the first steps', this lesson is skipped here.
    if (historyLeftOut(t, SCHEMA_STEPS.map((step) => step.at))) return;
    for (const step of SCHEMA_STEPS) assert.equal(markOf(atCommit(step.at, DDL), atCommit(step.at, GRANTS)), step.from, `the step at ${step.at}`);
});

/** The folder of the step's secrets, the file's own, made at its first and removed after the lessons. */
let secrets = '';
let written = 0;
after(() => { if (secrets !== '') rmSync(secrets, { recursive: true, force: true }); });

/** A secret's file of the step's, its one line, for the file's user alone. */
function secret(text: string): string {
    if (secrets === '') {
        secrets = mkdtempSync(join(tmpdir(), 'gb-schema-'));
        chmodSync(secrets, 0o700);
    }
    const path = join(secrets, `secret-${written++}`);
    writeFileSync(path, `${text}\n`, { mode: 0o600 });
    return path;
}

/** The schema's step's process on `database`, its installer's address `installer`, the core's `password`'s: its exit and its lines. */
async function step(database: ScratchDatabase, installer = urlOf(database.name), password = 'TEST-the-core-password') {
    const lines: Array<Record<string, unknown>> = [];
    const environment = {
        TZ: 'UTC', [SCHEMA_SETTINGS.installerUrlFile]: secret(installer), GENESYSBRAIN_CORE_DATABASE_URL_FILE: secret(urlOf(database.name, 'svc_core', password)),
    };
    const logger = createCoreLogger({ sink: { write: (text: string) => { lines.push(JSON.parse(text) as Record<string, unknown>); } } });
    const exit = await runSchema({ environment, environmentFile: null, logger, told: new AbortController().signal });
    return { exit, lines: lines.map(({ message, how, steps, process, setting, reason }) => ({ message, how, steps, process, setting, reason })) };
}

const ready = (how: string) => ({ message: 'schema_ready', how, steps: 0, process: undefined, setting: undefined, reason: undefined });

/** Whether the service logs in to `database` with `password`. */
async function logsIn(database: ScratchDatabase, password: string): Promise<boolean> {
    const service = connectInstaller(urlOf(database.name, 'svc_core', password));
    try {
        return (await service.rows<{ who: string }>('SELECT current_user AS who'))[0]?.who === 'svc_core';
    } catch {
        return false;
    } finally {
        await service.close();
    }
}

test('@lesson the schema\'s step\'s process: one line, its schema ready, the service\'s password the core\'s address\'s at every start; an installer of another database refused by its name', async (t) => {
    const database = await empty();
    await ensureSchema(installerOf(t, database.name), { verifier: scramVerifier('TEST-another-password'), when: 'made' });
    assert.deepEqual(await step(database), { exit: 0, lines: [ready('kept')] });
    assert.equal(await logsIn(database, 'TEST-the-core-password'), true, 'the password the core\'s address holds, set at this start');
    const other = new URL(urlOf(database.name));
    other.pathname = '/postgres';
    assert.deepEqual(await step(database, other.toString()), { exit: 1, lines: [{ message: 'core_start_refused', how: undefined, steps: undefined, process: 'schema', setting: SCHEMA_SETTINGS.installerUrlFile, reason: 'another_database' }] });
});

/** The transactions that wrote last the service's role's row and its settings in `database`: one where the password went with them. */
async function lastWritten(database: ScratchDatabase): Promise<{ readonly role: string; readonly settings: string }> {
    const [row] = await database.sql<Array<{ role: string; settings: string }>>`SELECT
        (SELECT a.xmin::text FROM pg_catalog.pg_authid a WHERE a.rolname = 'svc_core') AS role,
        (SELECT s.xmin::text FROM pg_catalog.pg_db_role_setting s, pg_catalog.pg_database d
          WHERE d.datname = current_database() AND s.setdatabase = d.oid AND s.setrole = 'svc_core'::regrole) AS settings`;
    return { role: row!.role, settings: row!.settings };
}

/** `run` begun while another transaction holds the service's role's row, which it lets go once two of the database's sessions wait on a lock. */
async function roleHeldWhile<T>(t: TestContext, database: ScratchDatabase, run: () => Promise<T>): Promise<T> {
    const holder = installerOf(t, database.name);
    await holder.run('BEGIN');
    await holder.run('ALTER ROLE svc_core CONNECTION LIMIT -1');
    let settled = false;
    const running = run().finally(() => { settled = true; });
    for (const until = Date.now() + 30_000; !settled && Date.now() < until;) {
        if (await heldWaits(database.sql, database.name) >= 2) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await holder.run('ROLLBACK');
    return running;
}

// @lesson -- red with the service's password set after the schema's lock is let go (schema.ts, runSchema): the second of two steps at once
// wrote it on a row the first had changed, refused, one pod's start ended 1.
test('two whole steps at once at a start of a schema kept, the service\'s role\'s row held by another transaction until both wait: both end 0, the password written with the role\'s settings', async (t) => {
    const database = await empty();
    await ensureSchema(installerOf(t, database.name), null);
    const ran = await roleHeldWhile(t, database, () => Promise.all([step(database), step(database)]));
    assert.deepEqual(ran, [{ exit: 0, lines: [ready('kept')] }, { exit: 0, lines: [ready('kept')] }]);
    const { role, settings } = await lastWritten(database);
    assert.equal(role, settings, 'the password and the settings in one transaction, under the lock');
    assert.equal(await logsIn(database, 'TEST-the-core-password'), true);
});

test('two whole steps at once on a database with no schema, the service\'s role there and its row held until both wait: both end 0, one making the schema, one keeping it', async (t) => {
    const database = await empty();
    const ran = await roleHeldWhile(t, database, () => Promise.all([step(database), step(database)]));
    assert.deepEqual([ran.map((each) => each.exit), ran.map((each) => each.lines[0]?.how).sort()], [[0, 0], ['kept', 'made']]);
    const { role, settings } = await lastWritten(database);
    assert.equal(role, settings, 'the last password and settings in one transaction, under the lock');
    assert.equal(await logsIn(database, 'TEST-the-core-password'), true);
});

// @lesson -- red with the service's password set again after the schema's lock is let go (schema.ts, runSchema): the step that made the role
// wrote it twice, the second time outside the lock, beside the other step's.
test('two whole steps at once on a database with no schema, the service\'s role made by one: both end 0, one making, one keeping, the last password written with the role\'s settings', async () => {
    await rolesAway();
    await dropRoles();
    const database = await empty();
    const ran = await Promise.all([step(database), step(database)]);
    assert.deepEqual([ran.map((each) => each.exit), ran.map((each) => each.lines[0]?.how).sort()], [[0, 0], ['kept', 'made']]);
    const { role, settings } = await lastWritten(database);
    assert.equal(role, settings, 'the last password and settings in one transaction, under the lock');
    assert.equal(await logsIn(database, 'TEST-the-core-password'), true);
});
