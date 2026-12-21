// What the emitter's rendering installs, compared with what the declaration says: the fixture's tables (fixture.ts) emitted,
// installed on a scratch database, written to and read back.
// @lesson -- what the rendering installs does what its declaration says, where valid SQL can mean something else: a literal that
// loses its table's qualifier makes a CHECK refuse the value its declaration admits and admit the one it forbids, and a jsonb default
// can store the JSON string x, one character, where Drizzle's writer stores "x", three, for the same declared value. Both directions
// are held here: what the declaration forbids is refused and what it admits is admitted; INSERT DEFAULT VALUES and Drizzle's insert of
// the declared value store the same; an SQL default is installed whole, since written bare it gives its column the collation its text
// names; the false Drizzle's writer stores for a boolean column's default 'true' is held as the reason the emitter refuses such a
// default; and a JSON text's refusal advises the value itself only where that value stores what Postgres reads of the text.
// Needs a server, as the repository suites (services/core/src/repositories/testing/scratchDatabase.ts).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { getTableColumns, is, SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { createScratchDatabase, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import * as emitter from '../../services/core/src/schema/emit.ts';
import { importFixture, type Fixture } from './fixture.ts';

let s: ScratchDatabase;
let fixture: Fixture;
const tableOf = (name: string) => fixture.module[name] as PgTable;
/** Installs what the emitter writes for the fixture's tables named, and those alone. */
async function install(...names: string[]): Promise<void> {
    const ddl = emitter.emitDdl({ functions: [], deferred: [] }, Object.fromEntries(names.map((n) => [n, fixture.module[n]])));
    await s.sql.unsafe(ddl).simple();
}

before(async () => {
    fixture = await importFixture();
    s = await createScratchDatabase();
    await install('literals');
});
after(async () => {
    await s?.drop();
    fixture?.dispose();
});

/** How an insert of one project name ends: `admitted`, or the SQLSTATE and the constraint that refused it. */
async function insertName(name: string): Promise<string> {
    try {
        await s.sql`INSERT INTO emit_probe.literals (project_name) VALUES (${name})`;
        return 'admitted';
    } catch (error) {
        const e = error as { code?: string; constraint_name?: string };
        if (e.code === undefined) throw error;
        return `${e.code} ${e.constraint_name}`;
    }
}

// ------------------------------------------------------------------ literals that name their own table

test('the CHECK refuses the values its literals forbid, and admits the ones they do not', async () => {
    assert.equal(await insertName('ordinary project'), 'admitted');
    assert.equal(await insertName('forbidden'), 'admitted', 'forbidden is no value the declaration forbids');
    assert.equal(await insertName('"emit_probe"."literals".forbidden'), '23514 literals_name_chk');
    assert.equal(await insertName('"literals".forbidden'), '23514 literals_name_chk');
    assert.equal(await insertName('no'), '23514 literals_name_chk', 'and the length it reads through the column');
});

test('the partial unique index leaves out the rows its literals name, and holds every other row', async () => {
    for (const name of ['"emit_probe"."literals".twice', '"literals".twice']) {
        assert.equal(await insertName(name), 'admitted');
        assert.equal(await insertName(name), 'admitted', `${name} twice: the predicate leaves it out`);
    }
    assert.equal(await insertName('twice'), 'admitted');
    assert.equal(await insertName('twice'), '23505 literals_name_uq', 'a name the predicate does not leave out, twice');
});

test('the SQL default stores its literal, and the index key keeps its own', async () => {
    const [row] = await s.sql<Array<{ note: string }>>`INSERT INTO emit_probe.literals (project_name) VALUES ('default note') RETURNING note`;
    assert.equal(row.note, '"emit_probe"."literals".kept, "literals".kept');
    const [index] = await s.sql<Array<{ def: string }>>`SELECT pg_get_indexdef('emit_probe.literals_key_idx'::regclass) AS def`;
    assert.equal(index.def, 'CREATE INDEX literals_key_idx ON emit_probe.literals USING btree '
        + `((((project_name || '"emit_probe"."literals".'::text) || '"literals".'::text)))`);
});

test('a stored generated column stores what its expression computes of the row, and refuses a value a writer gives it', async () => {
    await install('generated');
    const [row] = await s.sql<Array<{ space_key: string; computed: string }>>`INSERT INTO emit_probe.generated (project_id, cluster_id) VALUES ('prj-a', 'space-a')
        RETURNING space_key, md5('prj-a/space-a') AS computed`;
    assert.equal(row.space_key, row.computed);
    await assert.rejects(s.sql`INSERT INTO emit_probe.generated (project_id, cluster_id, space_key) VALUES ('prj-a', 'space-b', ${row.computed})`, { code: '428C9' });
});

test('an SQL default that names a collation keeps it inside the default, and its column keeps the collation it declares', async () => {
    await install('collatedDefault');
    await s.sql`INSERT INTO emit_probe.collated_default DEFAULT VALUES`;
    const [row] = await s.sql<Array<{ collated: string; collation: string }>>`
        SELECT d.collated, c.collname AS collation FROM emit_probe.collated_default d,
               pg_attribute a JOIN pg_collation c ON c.oid = a.attcollation
        WHERE a.attrelid = 'emit_probe.collated_default'::regclass AND a.attname = 'collated'`;
    assert.deepEqual([row.collated, row.collation], ['x', 'default']);
});

test('an SQL default that a bare DEFAULT cannot hold is installed whole, and stores what its text says', async () => {
    await install('sqlDefaults');
    await s.sql`INSERT INTO emit_probe.sql_defaults DEFAULT VALUES`;
    const [row] = await s.sql<Array<{ at_zone: boolean; both: boolean }>>`SELECT at_zone IS NOT NULL AS at_zone, "both" FROM emit_probe.sql_defaults`;
    assert.deepEqual([row.at_zone, row.both], [true, false]);
});

// ------------------------------------------------------------------ a default given as a value

test('a jsonb default of the string "x" stores what Drizzle\'s writer stores for it, the string of three characters', async () => {
    await install('jsonString');
    await s.sql`INSERT INTO emit_probe.json_string DEFAULT VALUES`;
    await s.db.insert(tableOf('jsonString')).values({ row: 'written', value: '"x"', asWas: '"x"' } as never);
    const [byDefault, written] = await s.sql<Array<Record<string, unknown>>>`
        SELECT value::text AS value, jsonb_typeof(value) AS type, length(value #>> '{}') AS length,
               as_was::text AS as_was, length(as_was #>> '{}') AS as_was_length
        FROM emit_probe.json_string ORDER BY row NULLS FIRST`;
    assert.deepEqual([byDefault.value, byDefault.type, byDefault.length], [written.value, written.type, written.length]);
    assert.deepEqual([written.value, written.type, written.length], [String.raw`"\"x\""`, 'string', 3]);
    // In the same run, the comparison sees a difference: as_was's default is the text '"x"', the rendering
    // of this value before the encoder, and it stores the string of one character where the writer stores three.
    assert.deepEqual([byDefault.as_was, byDefault.as_was_length, written.as_was, written.as_was_length], ['"x"', 1, String.raw`"\"x\""`, 3]);
});

test('a default given as a value stores what Drizzle\'s writer stores for the same value, on each type the emitter writes one for', async () => {
    await install('valueDefaults');
    const columns = Object.entries(getTableColumns(tableOf('valueDefaults'))).filter(([key]) => key !== 'row');
    const declared = Object.fromEntries(columns.map(([key, c]) => [key, c.default]));
    assert.ok(columns.every(([, c]) => c.default !== undefined && !is(c.default, SQL)), 'every column but row declares a value');
    await s.sql`INSERT INTO emit_probe.value_defaults DEFAULT VALUES`;
    await s.db.insert(tableOf('valueDefaults')).values({ ...declared, row: 'written' } as never);
    const names = columns.map(([, c]) => c.name);
    const [byDefault, written] = await s.sql.unsafe<Array<Record<string, unknown>>>(
        `SELECT ${names.map((n) => `"${n}"::text AS "${n}"`).join(', ')} FROM emit_probe.value_defaults ORDER BY row NULLS FIRST`);
    for (const n of names) assert.equal(byDefault[n], written[n], n);
    assert.deepEqual(names.filter((n) => written[n] === null), ['null_value', 'jsonb_null'], 'a value was stored in every other column');
    const [jsonByDefault, jsonWritten] = await s.sql<Array<Record<string, unknown>>>`
        SELECT json_typeof(json_value) AS json_value, jsonb_typeof(jsonb_plain) AS jsonb_plain, length(jsonb_plain #>> '{}') AS plain_length,
               jsonb_typeof(jsonb_object) AS jsonb_object, jsonb_typeof(jsonb_array) AS jsonb_array, jsonb_typeof(jsonb_number) AS jsonb_number,
               jsonb_typeof(jsonb_boolean) AS jsonb_boolean
        FROM emit_probe.value_defaults ORDER BY row NULLS FIRST`;
    assert.deepEqual(jsonByDefault, jsonWritten);
    assert.deepEqual(jsonWritten, {
        json_value: 'object', jsonb_plain: 'string', plain_length: 1, jsonb_object: 'object', jsonb_array: 'array', jsonb_number: 'number', jsonb_boolean: 'boolean',
    });
});

test("Drizzle's writer stores false for a value other than a boolean on a boolean column, where the DDL's literal would store true: why such a default is refused", async () => {
    await install('booleanWrites');
    await s.db.insert(tableOf('booleanWrites')).values([
        { row: 'the boolean true', flag: true }, { row: 'the number 1', flag: 1 }, { row: 'the string true', flag: 'true' }, { row: 'the string yes', flag: 'yes' },
    ] as never);
    const rows = await s.sql<Array<{ row: string; flag: boolean }>>`SELECT row, flag FROM emit_probe.boolean_writes ORDER BY row`;
    assert.deepEqual(rows.map((r) => [r.row, r.flag]), [['the boolean true', true], ['the number 1', false], ['the string true', false], ['the string yes', false]]);
    const [literal] = await s.sql<Array<{ flag: boolean }>>`SELECT 'true'::boolean AS flag`;
    assert.equal(literal.flag, true, "the literal 'true', which the DDL would write for that default");
});

test("a JSON text's refusal advises the value itself only where that value stores what Postgres reads of the text, as jsonb compares them, and the SQL where JavaScript reads a number of it as another", async () => {
    const [t] = emitter.emittedTables({ jsonNumbers: fixture.refused.jsonNumbers });
    const refusals = emitter.unrendered(t);
    const sqlOnly: string[] = [];
    for (const c of t.cfg.columns) {
        const text = c.default as string;
        const refusal = refusals.find((r) => r.startsWith(`emit_probe.json_numbers.${c.name}: `));
        assert.ok(refusal, `${c.name} is refused`);
        // What Drizzle's writer stores for the value itself: the value JavaScript reads of the text, through the column's encoder.
        const written = c.mapToDriverValue(JSON.parse(text)) as string;
        const [row] = await s.sql<Array<{ same: boolean }>>`SELECT ${text}::text::jsonb = ${written}::text::jsonb AS same`;
        const onlySql = /; JavaScript reads its number \S+ as \S+, so write the SQL with sql``$/.test(refusal);
        assert.equal(onlySql, !row.same, `${c.name}: Postgres reads ${text} ${row.same ? 'as' : 'otherwise than'} ${written}, and the refusal says: ${refusal}`);
        if (onlySql) sqlOnly.push(c.name);
    }
    // Both answers in the same run: texts whose numbers JavaScript reads exactly, and texts holding one it reads as another.
    assert.deepEqual(sqlOnly, ['huge', 'long', 'tiny', 'nested']);
});

test('every column type the emitter writes a value default for is one compared here, and no other', () => {
    const compared = new Set([...Object.values(getTableColumns(tableOf('valueDefaults'))), ...Object.values(getTableColumns(tableOf('jsonString')))]
        .filter((c) => c.default !== undefined && !is(c.default, SQL)).map((c) => c.columnType));
    assert.deepEqual([...compared].sort(), [...emitter.VALUE_DEFAULT_TYPES].sort());
});
