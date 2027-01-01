// The indexes that keep whoever wrote a row past the row (writerIndexes.ts), on a database made from the delivered DDL: those asked where a
// deletion took an account or an app's end user are each whose key reads a column declared to hold one, of the tables that deletion takes rows
// from, read here off the indexes' own definitions; one added later is among them; a deletion that leaves the writer there asks none; and the
// worker's start asks once a database where a release before took one. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { connectDatabase, type DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { kindOf, WRITER_KINDS } from '../schema/columns.ts';
import * as schema from '../schema/index.ts';
import { createUpkeepRunner } from '../worker/upkeepRunner.ts';
import { ACCOUNT_ROOTS } from './accountErasure.ts';
import { eraseDocument } from './storeErasure.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { receive, stageWorld, WAITS } from './testing/stageWorld.ts';
import { askUpkeep, WRITER_TAKEN } from './upkeep.ts';
import { askWritersTakenBefore } from './writerIndexes.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** The columns the schema declares to hold one of `kinds`, as `table.column`. */
const declared = (kinds: readonly unknown[]): ReadonlySet<string> => new Set(Object.values(schema).filter((value) => is(value, PgTable)).flatMap((value) => {
    const { name, columns } = getTableConfig(value as PgTable);
    return columns.filter((column) => kinds.includes(kindOf(column))).map((column) => `${name}.${column.name}`);
}));

/** Every index of core: its table, whether that is parted or a part, whether the index is valid, and the words of its key as its definition writes each part of it. */
const indexes = async () => (await s.sql<Array<{ name: string; table: string; parted: boolean; valid: boolean; key: string[] }>>`SELECT x.relname AS name, t.relname AS table,
        t.relkind = 'p' OR t.relispartition AS parted, i.indisvalid AS valid, ARRAY(SELECT pg_catalog.pg_get_indexdef(x.oid, k, true) FROM pg_catalog.generate_series(1, i.indnkeyatts) AS k) AS key
    FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
    WHERE t.relnamespace = 'core'::pg_catalog.regnamespace ORDER BY 1`)
    .map(({ key, ...index }) => ({ ...index, words: key.flatMap((part) => part.match(/[a-z_][a-z0-9_]*/g) ?? []) }));

/** The asks the database holds, each with how many of it were asked and served: a target by its kind and its name. */
const asks = async () => new Map((await s.sql<Array<{ kind: string; target: string; asked: number; served: number }>>`SELECT kind, target, asked::int AS asked, served::int AS served
    FROM core.upkeep_asks ORDER BY kind, target`).map(({ kind, target, asked, served }) => [`${kind}:${target}`, [asked, served] as const]));

/** The indexes among the asks' targets. */
const asked = async (): Promise<string[]> => {
    const names = new Set((await indexes()).map((index) => index.name));
    return [...(await asks()).keys()].filter((key) => key.startsWith('table:')).map((key) => key.slice('table:'.length)).filter((name) => names.has(name));
};

/** One pass of the worker's upkeep, every ask due served or put off. */
async function passed(): Promise<void> {
    const runner = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, now: () => Date.now() + 1_000, timer: () => () => {} });
    try {
        await runner.pass();
    } finally {
        await runner.close();
    }
}

const forgotten = () => s.sql`DELETE FROM core.upkeep_asks`;

for (const [whose, mark, kinds, own] of [
    ['an account', WRITER_TAKEN.account, ['account', 'owner'], 'authentication_sessions'],
    ['an app\'s end user', WRITER_TAKEN.endUser, ['owner', 'end_user'], 'end_users'],
] as const) {
    // @lesson -- red with an index whose key may hold the writer left out (writerIndexes.ts, askWriterIndexes, TAKEN), an expression's or one added since among them, or with one
    // asked of a table no such deletion takes rows from; and red with what a rebuild cut short left asked too, which a rebuild of its own would make valid for good.
    test(`where ${whose} is taken, every index whose key reads a column that may hold one is asked and rebuilt once, one added since among them, of the tables the deletion takes rows from and of no other`, WAITS, async (t) => {
        await forgotten();
        await s.sql.unsafe('CREATE INDEX lesson_added_idx ON core.memories (memory_type, owner_id)');
        await s.sql.unsafe('CREATE INDEX lesson_expression_idx ON core.documents ((pg_catalog.md5(owner_id)))');
        await s.sql.unsafe('CREATE INDEX lesson_cut_idx_ccnew ON core.memories (owner_id)');
        await s.sql`UPDATE pg_catalog.pg_index SET indisvalid = false WHERE indexrelid = 'core.lesson_cut_idx_ccnew'::pg_catalog.regclass`;
        t.after(() => s.sql.unsafe('DROP INDEX core.lesson_added_idx, core.lesson_expression_idx, core.lesson_cut_idx_ccnew'));
        const holds = declared(kinds);
        const reading = (await indexes()).filter(({ table, valid, words }) => valid && words.some((word) => holds.has(`${table}.${word}`)));
        const files = async () => new Map((await s.sql<Array<{ name: string; file: string }>>`SELECT relname AS name, pg_catalog.pg_relation_filenode(oid)::text AS file FROM pg_catalog.pg_class
            WHERE relnamespace = 'core'::pg_catalog.regnamespace AND relkind = 'i'`).map(({ name, file }) => [name, file]));
        const before = await files();
        await askUpkeep(s.db, { roots: [mark], spaces: [] });
        await askUpkeep(s.db, { roots: [mark], spaces: [] });
        await passed();
        const names = await asked();
        const tables = new Set((await indexes()).filter(({ name }) => names.includes(name)).map(({ table }) => table));
        assert.deepEqual(names, reading.filter(({ table }) => tables.has(table)).map(({ name }) => name), 'every one of a table asked, by its own definition');
        for (const table of ['documents', 'memories', 'ingest_jobs', 'conversations', 'vocabulary_counts', own]) assert.ok(tables.has(table), `${table}: a table the deletion takes rows from`);
        for (const table of ['audit_logs', 'projects', 'cluster_members', 'api_keys']) assert.ok(!tables.has(table), `${table}: a table it leaves`);
        assert.deepEqual(['lesson_added_idx', 'lesson_expression_idx'].filter((name) => !names.includes(name)), [], 'the two added since');
        assert.deepEqual([...await asks()].filter(([, [n, served]]) => n !== served), [], 'every ask served');
        const after = await files();
        assert.deepEqual([...after].filter(([name, file]) => before.get(name) !== file).map(([name]) => name).sort(), [...names].sort(), 'each rebuilt, and no other');
    });
}

// @lesson -- red with a document's deletion asking the indexes that keep its writer (upkeep.ts, WRITER_TAKEN; storeErasure.ts), who is there and whose other rows the indexes hold.
test('a document\'s deletion asks no index: whoever wrote it is there', WAITS, async () => {
    await forgotten();
    const w = await stageWorld(s);
    const written = await receive(s, w, { content: 'TEST The ledger closes in March.' });
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: written.documentId }), { erased: true });
    await passed();
    assert.ok((await asks()).has('table:documents'), 'the control: its tables vacuumed');
    assert.deepEqual([await asked(), [...(await asks()).keys()].filter((key) => key.startsWith('root:writer'))], [[], []]);
});

// @lesson -- red with what a release before took asked at every start, or asked where there was no such deletion (writerIndexes.ts, askWritersTakenBefore).
test('the worker\'s start asks the indexes of a writer a release before took, once a database, and none where the asks it finds say of none', WAITS, async (t) => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const database = connectDatabase(url.toString(), { max: 2 });
    t.after(() => database.close());
    const started = async () => {
        const runner = createUpkeepRunner({ database, timer: () => () => {} });
        await runner.start();
        await runner.pass();
        await runner.close();
    };
    const marks = async () => [...await asks()].filter(([key]) => key.startsWith('root:writer'));
    await forgotten();
    await started();
    assert.deepEqual([await marks(), await asked()], [[['root:writer_account', [1, 1]], ['root:writer_end_user', [1, 1]]], []], 'a database no deletion took a writer from: marked, none asked');
    await forgotten();
    // The asks a release before left, served: a document's deletion, an end user's and a person's erasure.
    const left = (roots: readonly string[]) => s.sql`INSERT INTO core.upkeep_asks (kind, target, horizon, served) SELECT 'root', r, 3, 1 FROM unnest(${[...roots]}::text[]) AS r`;
    await left(['documents', 'end_users']);
    await started();
    assert.ok((await asked()).includes('end_users_pk') && !(await asked()).includes('logout_epochs_pk'), 'an end user\'s indexes alone');
    await forgotten();
    // A project's deletion, whose apps' end users went with it.
    await left(['projects']);
    await started();
    assert.ok((await asked()).includes('end_users_pk') && !(await asked()).includes('logout_epochs_pk'), 'an end user\'s indexes alone');
    const once = await asks();
    await left(ACCOUNT_ROOTS);
    await started();
    assert.deepEqual([...await asks()].filter(([key]) => !key.startsWith('root:') || key.startsWith('root:writer')), [...once].filter(([key]) => !key.startsWith('root:') || key.startsWith('root:writer')), 'the next start asks nothing');
    await forgotten();
    await left(ACCOUNT_ROOTS);
    await started();
    assert.ok((await asked()).includes('logout_epochs_pk') && !(await asked()).includes('end_users_pk'), 'an account\'s alone');
    assert.deepEqual(await marks(), [['root:writer_account', [1, 1]], ['root:writer_end_user', [1, 1]]]);
    // Two workers that start at once: one row a mark.
    await forgotten();
    await left(ACCOUNT_ROOTS);
    await Promise.all([1, 2, 3, 4].map(() => askWritersTakenBefore(s.db)));
    assert.deepEqual(await marks(), [['root:writer_account', [1, 0]], ['root:writer_end_user', [1, 1]]]);
});

// @lesson -- red with an index that may hold a writer on a table in parts, as a Space's are: its upkeep is its Space's (spaceLexicons.ts), and the index of the whole, which has no file of
// its own, is no index that the upkeep rebuilds (upkeep.ts, anIndex).
test('no index of a table in parts, nor of a part, reads a column that may hold a writer', async () => {
    const holds = declared(Object.values(WRITER_KINDS).flat());
    const all = await indexes();
    assert.ok(all.some(({ parted }) => parted), 'the control: there are such tables');
    assert.deepEqual(all.filter(({ parted, table, words }) => parted && words.some((word) => holds.has(`${table}.${word}`))), []);
});

// @lesson -- red with an index or a table of the schema named as a rebuild names what it leaves, or too long for the name it would leave (indexRebuild.ts, isLeftover), or a table named as a
// writer's mark (upkeep.ts, WRITER_TAKEN): an index never rebuilt, or dropped at a start; a table never vacuumed.
test('no index of the schema is named as what a rebuild leaves beside one, nor so long that Postgres would cut its name, and no table as a writer\'s mark', async () => {
    const all = await s.sql<Array<{ name: string; kind: string }>>`SELECT relname AS name, relkind AS kind FROM pg_catalog.pg_class WHERE relnamespace = 'core'::pg_catalog.regnamespace AND relkind IN ('r', 'p', 'i', 'I')`;
    // Postgres's names are 63 bytes long at most, and what it adds to one is `_ccnew` and, past the first, a number.
    assert.deepEqual(all.filter(({ name, kind }) => kind === 'i' && !/_[0-9a-f]{32}/.test(name) && (/_cc(new|old)\d*$/.test(name) || Buffer.byteLength(name) > 63 - '_ccnew99'.length)), []);
    assert.deepEqual(all.filter(({ name }) => (Object.values(WRITER_TAKEN) as string[]).includes(name)), []);
});
