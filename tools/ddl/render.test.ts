// What the emitter writes of an expression and of a default given as a value, and what it refuses. An expression is walked piece by
// piece, a table's qualifier taken out of names alone, never of literals; a value goes through its column's encoder, and a JSON column's
// string default that is the JSON text of another value is refused. Refused too, or written as Postgres reads it: a name holding a double
// quote, an ON DELETE SET NULL over a key no column of which can be NULL, an SQL default written bare, two columns' own primary keys, a
// property declared before .array(), a boolean default given as text, an enum option on a text column, a text whose parentheses do not
// balance (gate 13's oracle reads it with a reader of its own, held here to one verdict), a call of the catalog's functions unqualified,
// and a call read as a form of SQL's own: the FROM of IS DISTINCT FROM, SIMILAR TO, a field after a dot. installed.test.ts installs the
// schema and compares what the database does with the declaration; homonyms.test.ts installs it beside such functions. The tables are the
// fixture's (fixture.ts), declared in a module written to a scratch directory; the stand-ins below are plain data in the shape of
// Drizzle's configuration of a table, as in check.test.ts, for the pieces of an expression no declaration needs a table for.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { is, sql, SQL, Subquery } from 'drizzle-orm';
import { getTableConfig, IndexedColumn, PgDialect, pgEnum, pgView, text, type PgTable } from 'drizzle-orm/pg-core';
import {
    CATALOG_FUNCTIONS, deferredFaults, emitDdl, emittedTables, qualified, unrendered, type DeferredForeignKey, type Table,
} from '../../services/core/src/schema/emit.ts';
import { processMs, spentSince } from '../../services/core/src/testing/cost.ts';
import { expressionText } from '../db/oracle-declared.ts';
import { DDL, REPO, emitted } from './emit.ts';
import { importFixture, type Fixture } from './fixture.ts';

let fixture: Fixture;
before(async () => { fixture = await importFixture(); });
after(() => { fixture?.dispose(); });

/** The lines of the DDL the emitter writes for the fixture's tables named, and those alone. */
const ddlOf = (...names: string[]): string[] =>
    emitDdl({ functions: [], deferred: [] }, Object.fromEntries(names.map((n) => [n, fixture.module[n]]))).split('\n');
/** Whether the DDL holds the line, byte for byte, a column's line with or without the comma after it. */
const holds = (ddl: string[], line: string) => ddl.includes(line) || ddl.includes(`${line},`);
const tableOf = (name: string) => fixture.module[name] as PgTable;

// ------------------------------------------------------------------ an expression's text

const LITERALS: Array<[place: string, line: string]> = [
    ['a CHECK', `    CONSTRAINT "literals_name_chk" CHECK (pg_catalog.char_length(pg_catalog.regexp_replace("project_name", ' ', '', 'g')) >= 3 `
        + `AND project_name <> '"emit_probe"."literals".forbidden' AND project_name <> '"literals".forbidden')`],
    ['an SQL default', `    "note" text DEFAULT ('"emit_probe"."literals".kept, "literals".kept')`],
    ['an index key', `CREATE INDEX "literals_key_idx" ON "emit_probe"."literals" (("project_name" || '"emit_probe"."literals".' || '"literals".'));`],
    ['an index predicate', 'CREATE UNIQUE INDEX "literals_name_uq" ON "emit_probe"."literals" ("project_name") '
        + `WHERE "project_name" <> '"emit_probe"."literals".twice' AND "project_name" <> '"literals".twice';`],
];

for (const [place, line] of LITERALS) {
    test(`a literal holding the table's qualifier is written as the module wrote it, in ${place}`, () => {
        assert.ok(holds(ddlOf('literals'), line), `expected, byte for byte:\n${line}`);
    });
}

test('a column of the expression\'s own table is written by its quoted name, never qualified', () => {
    const ddl = ddlOf('literals').join('\n');
    assert.match(ddl, /CHECK \(pg_catalog\.char_length\(pg_catalog\.regexp_replace\("project_name", ' ', '', 'g'\)\) >= 3 /, 'the CHECK reads the column through the table\'s callback');
    assert.doesNotMatch(ddl, /"emit_probe"\."literals"\."project_name"|"literals"\."project_name"/);
});

test('the schema as committed is written as its committed DDL, byte for byte', () => {
    assert.equal(emitted().get(DDL), readFileSync(join(REPO, DDL), 'utf8'));
});

test('an SQL default is written between parentheses, so no word after its text is read as the column\'s own', () => {
    const ddl = ddlOf('collatedDefault', 'sqlDefaults');
    for (const line of [
        `    "collated" text DEFAULT ('x' COLLATE "C")`,
        `    "at_zone" timestamp DEFAULT (pg_catalog.now() AT TIME ZONE 'utc')`,
        '    "both" boolean DEFAULT (true AND false)',
    ]) assert.ok(holds(ddl, line), `expected, byte for byte:\n${line}`);
});

test('a stored generated column is written GENERATED ALWAYS AS (...) STORED, its expression walked as a CHECK\'s: the catalog\'s function qualified', () => {
    const line = `    "space_key" text NOT NULL GENERATED ALWAYS AS (pg_catalog.md5(project_id || '/' || cluster_id)) STORED`;
    assert.ok(holds(ddlOf('generated'), line), `expected, byte for byte:\n${line}`);
});

// ------------------------------------------------------------------ a foreign key's ON DELETE SET NULL

test('ON DELETE SET NULL names the columns of its key that can hold NULL: a column of the primary key is not one, though declared without NOT NULL', () => {
    const ddl = ddlOf('keyParent', 'keyChild');
    assert.ok(holds(ddl, '    "p" text'), 'key_child.p is declared without NOT NULL');
    assert.ok(holds(ddl, '    REFERENCES "emit_probe"."key_parent" ("p", "id") ON DELETE SET NULL ("parent_id");'), ddl.join('\n'));
});

test('a mutual foreign key is held to the same rule: a column of the primary key declared without NOT NULL cannot hold NULL', () => {
    const source = { keyParent: fixture.module.keyParent, keyChild: fixture.module.keyChild };
    const mutual: DeferredForeignKey = {
        table: 'key_child', name: 'key_child_mutual_fk', columns: ['p'], ref_table: 'key_parent', ref_columns: ['p'], on_delete: 'set null', note: 'probe',
    };
    assert.deepEqual(deferredFaults([mutual, { ...mutual, on_delete: 'set default' }], emittedTables(source)), [
        'emit_probe.key_child: the foreign key key_child_mutual_fk declares ON DELETE SET NULL over p, and no column of that key can hold NULL, '
        + 'so no delete of the parent could perform it',
        'emit_probe.key_child: the foreign key key_child_mutual_fk declares ON DELETE SET DEFAULT over p, NOT NULL with no default, '
        + 'so no delete of the parent could perform it',
    ]);
    const ddl = emitDdl({ functions: [], deferred: [{ ...mutual, columns: ['p', 'parent_id'], ref_columns: ['p', 'id'] }] }, source).split('\n');
    const at = ddl.indexOf('ALTER TABLE "emit_probe"."key_child" ADD CONSTRAINT "key_child_mutual_fk"');
    assert.deepEqual(ddl.slice(at + 1, at + 4), [
        '    FOREIGN KEY ("p", "parent_id")',
        '    REFERENCES "emit_probe"."key_parent" ("p", "id") ON DELETE SET NULL ("parent_id")',
        '    DEFERRABLE INITIALLY DEFERRED;',
    ], ddl.join('\n'));
});

// ------------------------------------------------------------------ a default given as a value

test('a jsonb default of the string "x" is written as JSON.stringify writes it, the encoding of Drizzle\'s writer', () => {
    const ddl = ddlOf('jsonString');
    assert.equal(JSON.stringify('"x"'), String.raw`"\"x\""`);
    assert.ok(holds(ddl, String.raw`    "value" jsonb DEFAULT '"\"x\""'`), ddl.join('\n'));
    assert.ok(holds(ddl, `    "as_was" jsonb DEFAULT ('"x"')`), 'an SQL default is its text');
});

/** Each column of value_defaults: what its encoder hands the driver for its default, and the literal the DDL writes. */
const VALUES: Array<[column: string, driver: unknown, literal: string]> = [
    ['text_value', 'it\'s "both"', `'it''s "both"'`],
    ['varchar_value', 'varchar', `'varchar'`],
    ['char_value', 'ab', `'ab'`],
    ['uuid_value', 'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11', `'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'`],
    ['boolean_value', true, 'true'],
    ['smallint_value', -3, '-3'],
    ['integer_value', 42, '42'],
    ['bigint53_value', 9007199254740991, '9007199254740991'],
    ['bigint64_value', 9007199254740993n, '9007199254740993'],
    ['numeric_value', '1.5', `'1.5'`],
    ['numeric_number_value', '0.1', `'0.1'`],
    ['numeric_bigint_value', '12345678901234567890', `'12345678901234567890'`],
    ['real_value', 0.1, `'0.1'`],
    ['double_value', 1.5, `'1.5'`],
    ['double_integer_value', 0, '0'],
    ['json_value', '{"a":[1,"two"]}', `'{"a":[1,"two"]}'`],
    ['jsonb_plain', '"x"', `'"x"'`],
    ['jsonb_object', '{"quote":"it\'s","list":[1,null]}', `'{"quote":"it''s","list":[1,null]}'`],
    ['jsonb_array', '[1,"two",null]', `'[1,"two",null]'`],
    ['jsonb_number', '1.5', `'1.5'`],
    ['jsonb_boolean', 'false', `'false'`],
    ['jsonb_not_json', '"{not json"', `'"{not json"'`],
];

for (const [name, driver, literal] of VALUES) {
    test(`a value default is written as the driver receives it from the column's encoder: ${name}`, () => {
        const c = getTableConfig(tableOf('valueDefaults')).columns.find((x) => x.name === name)!;
        assert.deepEqual(c.mapToDriverValue(c.default), driver, 'what the encoder hands the driver');
        const line = `    "${name}" ${c.getSQLType()} DEFAULT ${literal}`;
        assert.ok(holds(ddlOf('valueDefaults'), line), `expected, byte for byte:\n${line}`);
    });
}

test('a null default is written as null, past the encoder, as the writer sends a null: on a jsonb column too, where the encoder would write JSON\'s null', () => {
    const columns = getTableConfig(tableOf('valueDefaults')).columns;
    for (const [name, type] of [['null_value', 'text'], ['jsonb_null', 'jsonb']]) {
        const c = columns.find((x) => x.name === name)!;
        assert.equal(c.default, null);
        assert.ok(holds(ddlOf('valueDefaults'), `    "${name}" ${type} DEFAULT null`), name);
    }
    assert.equal(columns.find((x) => x.name === 'jsonb_null')!.mapToDriverValue(null), 'null', 'what the encoder would have written');
});

/** The refusal of a JSON column's string default that is the JSON text of another value than a string. */
const jsonText = (table: string, [column, text, kind, advice]: string[]) => `emit_probe.${table}.${column}: the default ${text} is the JSON text of ${kind}, `
    + `which the column's encoder would store as a JSON string, not as ${kind}; ${advice} with sql\`\``;

/** Each table under the fixture's `refused`, and the refusals the emitter gives it, whole. */
const REFUSED: Array<[table: string, refusals: string[]]> = [
    ['timestamp_now', ['emit_probe.timestamp_now.at: a value default on a column of type timestamp with time zone, which the emitter does not write; write it with sql``']],
    ['date_value', ['emit_probe.date_value.day: a value default on a column of type date, which the emitter does not write; write it with sql``']],
    ['text_array', ['emit_probe.text_array.tags: a value default on a column of type text[], which the emitter does not write; write it with sql``']],
    ['jsonb_bigint', ['emit_probe.jsonb_bigint.big: its default is refused by the column\'s encoder (Do not know how to serialize a BigInt); write it with sql``']],
    ['jsonb_function', ['emit_probe.jsonb_function.made: its default reaches the driver as undefined, which the DDL cannot write; write it with sql``']],
    ['text_object', ['emit_probe.text_object.shape: its default reaches the driver as an object, which the DDL cannot write; write it with sql``']],
    ['double_nan', ['emit_probe.double_nan.ratio: its default reaches the driver as the number NaN, which the DDL cannot write; write it with sql``']],
    ['double_infinity', ['emit_probe.double_infinity.ratio: its default reaches the driver as the number Infinity, which the DDL cannot write; write it with sql``']],
    ['text_sql_literal', ['emit_probe.text_sql_literal.status: the default \'active\'::text is written as an SQL literal, and would be quoted again; '
        + 'write the value, or the literal with sql`` if it is one']],
    ['text_double_quoted', ['emit_probe.text_double_quoted.status: the default "active" is written as an SQL literal, and would be quoted again; '
        + 'write the value, or the literal with sql`` if it is one']],
    ['foreign_column', [
        'emit_probe.foreign_column: the CHECK foreign_column_chk interpolates emit_probe.literals.project_name, a column of another table, '
        + 'which the emitter does not write; write it into the SQL',
        'emit_probe.foreign_column: a key of the index foreign_column_idx interpolates emit_probe.literals.project_name, a column of another table, '
        + 'which the emitter does not write',
    ]],
    ['foreign_table', ['emit_probe.foreign_table: the predicate of the index foreign_table_idx interpolates the table emit_probe.literals, '
        + 'which the emitter does not write']],
    ['quoted_name', ['emit_probe.quoted_name: the name of the column x" text, "y holds a double quote, which the emitter does not write']],
    ['unbalanced_key', ['emit_probe.unbalanced_key: a key of the index unbalanced_key_uq closes a parenthesis it did not open, which would close the one '
        + 'the DDL writes around it and leave the rest outside']],
    ['set_null_not_null', ['emit_probe.set_null_not_null: the foreign key set_null_not_null_name_literals_project_name_fk declares ON DELETE SET NULL '
        + 'over name, and no column of that key can hold NULL, so no delete of the parent could perform it']],
    ['two_primary_keys', ['emit_probe.two_primary_keys: .primaryKey() on 2 columns, a, b, which would make one key of them, under which no column alone '
        + 'stays unique; declare one primaryKey({ columns })']],
    ['boolean_text', [
        'emit_probe.boolean_text.flag: its default reaches the driver as a string, which postgres.js sends to a boolean column as false; write true or false',
        'emit_probe.boolean_text.bit: its default reaches the driver as the number 1, which postgres.js sends to a boolean column as false; write true or false',
    ]],
    ['json_text', [
        ['settings', '{}', 'an object', 'write .default({}), or the SQL'],
        ['tags', '[]', 'an array', 'write .default([]), or the SQL'],
        ['count', '0', 'a number', 'write .default(0), or the SQL'],
        ['flagged', 'true', 'a boolean', 'write .default(true), or the SQL'],
        ['nothing', 'null', 'null', "a null default is SQL's NULL, so write the SQL"],
        ['spaced', '{ "a": 1 }', 'an object', 'write the value itself, or the SQL'],
    ].map((row) => jsonText('json_text', row))],
    // The value itself only where JavaScript reads each of the text's numbers exactly: installed.test.ts holds each
    // advice to what Postgres reads of the text.
    ['json_numbers', [
        ['huge', '1e400', 'a number', 'JavaScript reads its number 1e400 as Infinity, so write the SQL'],
        ['long', '12345678901234567890', 'a number', 'JavaScript reads its number 12345678901234567890 as 12345678901234567000, so write the SQL'],
        ['tiny', '1e-400', 'a number', 'JavaScript reads its number 1e-400 as 0, so write the SQL'],
        ['nested', '{"a":[0.1,12345678901234567890]}', 'an object', 'JavaScript reads its number 12345678901234567890 as 12345678901234567000, so write the SQL'],
        ['exponent', '-1.5e3', 'a number', 'write the value itself, or the SQL'],
        ['scaled', '[1.0,2.50]', 'an array', 'write the value itself, or the SQL'],
        ['negative_zero', '-0', 'a number', 'write the value itself, or the SQL'],
        ['smallest', '5e-324', 'a number', 'write .default(5e-324), or the SQL'],
    ].map((row) => jsonText('json_numbers', row))],
    ['text_enum', [['scalar', 'text'], ['sized', 'varchar(5)'], ['letter', 'char(1)'], ['list', 'text array'], ['nested', 'varchar array']]
        .map(([column, what]) => `emit_probe.text_enum.${column}: a ${what} column with Drizzle's enum option, a TypeScript type the DDL does not hold; `
            + 'declare the set as a CHECK')],
    ['generated_value', ['emit_probe.generated_value.b: a generated column whose expression interpolates a value, which the DDL would write as a placeholder; '
        + 'write it into the SQL']],
    ['element_properties', [
        ['not_null_element', '.notNull()'], ['default_element', 'a default'], ['unique_element', '.unique()'], ['primary_element', '.primaryKey()'],
        ['referencing_element', '.references()'], ['generated_element', 'a generated value'], ['identity_element', '.notNull(), a default, an identity'],
        ['nested_element', '.notNull()'], ['twice_element', '.notNull(), a default'],
    ].map(([column, what]) => `emit_probe.element_properties.${column}: ${what} before .array(), on the array's element, which Drizzle drops from the column; `
        + 'declare what the column holds after .array()')],
];

for (const [name, refusals] of REFUSED) {
    test(`a declaration the DDL cannot hold as written is refused, by table and name: ${name}`, () => {
        const t = emittedTables(fixture.refused).find((x) => x.name === name);
        assert.ok(t, `the fixture declares ${name}`);
        assert.deepEqual(unrendered(t), refusals);
    });
}

test('an array declared whole after .array() is written, its NOT NULL and its levels with it', () => {
    const t = emittedTables({ arrays: fixture.module.arrays })[0];
    assert.deepEqual(unrendered(t), []);
    const ddl = ddlOf('arrays');
    assert.ok(holds(ddl, '    "tags" text[] NOT NULL') && holds(ddl, '    "nested" text[][]'), ddl.join('\n'));
});

test('a name holding a double quote is refused, which the emitter would write as it is and SQL end at the quote; a query of Drizzle writes it doubled', () => {
    assert.equal(new PgDialect().escapeName('x" text, "y'), '"x"" text, ""y"', 'the name as a query of Drizzle quotes it, each quote in it doubled');
    assert.throws(() => emitDdl({ functions: [], deferred: [] }, { quotedName: fixture.refused.quotedName }), (error: Error) =>
        error.message.startsWith('emitDdl: the schema declares what the DDL would not hold:')
        && error.message.endsWith('emit_probe.quoted_name: the name of the column x" text, "y holds a double quote, which the emitter does not write'));
});

test('every table the fixture refuses is refused by the emission too, which writes nothing', () => {
    assert.equal(emittedTables(fixture.refused).length, REFUSED.length, 'one case above for each table under refused');
    assert.throws(() => emitDdl({ functions: [], deferred: [] }, fixture.refused), (error: Error) => {
        assert.match(error.message, /^emitDdl: the schema declares what the DDL would not hold:\n/);
        assert.equal(error.message.split('\n').length - 1, REFUSED.flatMap(([, r]) => r).length);
        return true;
    });
});

// ------------------------------------------------------------------ the pieces of an expression it refuses

type Cfg = Table['cfg'];
/** A stand-in for a text column, as in check.test.ts. */
const standIn = (name: string, extra: Record<string, unknown> = {}) => ({
    name, notNull: false, primary: false, isUnique: false, generated: undefined, generatedIdentity: undefined, hasDefault: false,
    default: undefined, columnType: 'PgText', getSQLType: () => 'text', mapToDriverValue: (value: unknown) => value, ...extra,
});
const probe = (cfg: Partial<Record<keyof Cfg, unknown>>): Table => ({
    name: 'probe', schema: 'core', cfg: {
        name: 'probe', schema: 'core', columns: [standIn('a')], indexes: [], foreignKeys: [], checks: [], primaryKeys: [],
        uniqueConstraints: [], policies: [], enableRLS: false, ...cfg,
    } as unknown as Cfg,
});
const key = new IndexedColumn('a', false, 'text', { order: 'asc', nulls: 'last', opClass: undefined } as never);

/** The same piece in each of the four places an expression is written, with the frame its refusal is given in. */
function placed(piece: unknown): Array<[place: string, table: Table, refusal: (why: string) => string]> {
    return [
        ['a CHECK', probe({ checks: [{ name: 'probe_ck', value: piece }] }), (why) => `core.probe: the CHECK probe_ck ${why}; write it into the SQL`],
        ['a default', probe({ columns: [standIn('a', { hasDefault: true, default: piece })] }), (why) => `core.probe.a: its default ${why}; write it into the SQL`],
        ['an index key', probe({ indexes: [{ config: { name: 'probe_idx', columns: [piece], method: 'btree' } }] }), (why) => `core.probe: a key of the index probe_idx ${why}`],
        ['an index predicate', probe({ indexes: [{ config: { name: 'probe_idx', columns: [key], where: piece, method: 'btree' } }] }),
            (why) => `core.probe: the predicate of the index probe_idx ${why}`],
    ];
}

/** Each piece, built when its test runs, and why the DDL cannot hold it. */
const PIECES: Array<[what: string, piece: () => unknown, why: string]> = [
    ['a column of another table', () => sql`a <> ${getTableConfig(tableOf('literals')).columns[0]}`,
        'interpolates emit_probe.literals.project_name, a column of another table, which the emitter does not write'],
    ['a table', () => sql`EXISTS (SELECT 1 FROM ${tableOf('literals')})`, 'interpolates the table emit_probe.literals, which the emitter does not write'],
    ['an identifier', () => sql`${sql.identifier('a')} <> ''`, 'interpolates the identifier a, which the emitter does not write'],
    ['a placeholder', () => sql`a <> ${sql.placeholder('p')}`, 'interpolates a placeholder, which the DDL would write as a parameter'],
    ['a placeholder handed over as a parameter', () => sql`a <> ${sql.param(sql.placeholder('p'))}`, 'interpolates a placeholder, which the DDL would write as a parameter'],
    ['a parameter', () => sql`a <> ${sql.param('x')}`, 'interpolates a value, which the DDL would write as a placeholder'],
    ['a value, inlined', () => sql`a <> ${'x'}`.inlineParams(), 'interpolates a value, inlined, which the emitter does not write'],
    ['a list of SQL', () => sql`a IN ${[sql`'x'`, sql`'y'`]}`, 'interpolates a list, which the emitter does not write'],
    ['a view', () => sql`EXISTS (SELECT 1 FROM ${pgView('probe_window', { a: text('a') }).existing()})`, 'interpolates a view, which the emitter does not write'],
    ['an aliased expression', () => sql`${sql`a`.as('b')} <> ''`, 'interpolates an aliased expression, which the emitter does not write'],
    ['a subquery', () => sql`EXISTS ${new Subquery(sql`SELECT 1`, {}, 'probe_sq')}`, 'interpolates a subquery, which the emitter does not write'],
    ['an enum type', () => sql`a::${pgEnum('probe_kind', ['a'])}`, 'interpolates the enum type probe_kind, which the emitter does not write'],
    ['another object Drizzle writes as SQL', () => sql`a <> ${{ getSQL: () => sql`''` }}`, 'interpolates an object Drizzle writes as SQL, which the emitter does not write'],
    ['text that is not a string', () => sql`a <> ${sql.raw(5 as unknown as string)}`, 'holds text that is not a string, which the emitter does not write'],
];

for (const [what, piece, why] of PIECES) {
    test(`an expression holding ${what} is refused in each place one is written, by table and name`, () => {
        for (const [place, table, refusal] of placed(piece())) assert.deepEqual(unrendered(table), [refusal(why)], place);
    });
}

test('a default may not read a column, even of its own table: refused by name', () => {
    const cfg = getTableConfig(tableOf('literals'));
    const t: Table = { name: 'literals', schema: 'emit_probe', cfg: { ...cfg, columns: [...cfg.columns, standIn('copy', { hasDefault: true, default: sql`${cfg.columns[0]}` })] as Cfg['columns'] } };
    assert.deepEqual(unrendered(t), ['emit_probe.literals.copy: its default reads the column project_name, which a default cannot; write it into the SQL']);
    assert.deepEqual(unrendered({ ...t, cfg }), [], 'the table as declared is written whole');
});

// ------------------------------------------------------------------ the install's own session

// @lesson -- under the database's path, pgvector's schema among it, a function or an operator of an exact type
// made there beforehand stands for the catalog's in what the session makes. The functions are written qualified; no
// qualification closes the operators, so the session makes everything under the catalog's path alone, and
// pgvector's names are written with their schema. tools/ddl/homonyms.test.ts installs it beside them.
test("the DDL's first statement sets standard_conforming_strings on, and its session makes every object under the catalog's path, pgvector's names written with their schema", () => {
    const ddl = emitted().get(DDL)!.split('\n');
    const statements = ddl.filter((l) => l.trim() !== '' && !l.startsWith('--'));
    assert.equal(statements[0], 'SET standard_conforming_strings = on;', 'a backslash in a literal below is read as one, whatever the server or the session says');
    assert.equal(statements[1], 'SET search_path TO pg_catalog, pg_temp;', 'and every name of the checks that follow is the catalog\'s, whatever path the session or the database gives');
    const firstTable = ddl.findIndex((l) => l.startsWith('CREATE TABLE '));
    const database = ddl.indexOf(`    EXECUTE format('ALTER DATABASE %I SET search_path = pg_catalog, extensions, pg_temp', current_database());`);
    const path = ddl.lastIndexOf('SET search_path TO pg_catalog, pg_temp;', firstTable);
    const extension = ddl.indexOf('CREATE EXTENSION IF NOT EXISTS vector SCHEMA "extensions";   -- pgvector >= 0.8.0, for the iterative scans set below; tools/db/postgres.Dockerfile pins it');
    assert.ok(extension > 0 && extension < database && database < path && path < firstTable,
        `pgvector made in its schema (${extension}), the database's path (${database}), then the session's own again (${path}), before the first table (${firstTable})`);
    const restored = ddl.indexOf('SET search_path TO pg_catalog, extensions, pg_temp;');
    const lastMade = ddl.findLastIndex((l) => /^(CREATE|ALTER) /.test(l) || l.endsWith('DEFERRABLE INITIALLY DEFERRED;'));
    assert.ok(lastMade > firstTable && restored > lastMade && restored === ddl.lastIndexOf('SET search_path TO pg_catalog, extensions, pg_temp;'),
        `the session takes the database's path once (${restored}), after the last object is made (${lastMade}), for a client that goes on in it`);
    const made = ddl.slice(firstTable, restored).filter((l) => !l.startsWith('--')).join('\n');
    for (const name of ['vector', 'halfvec', 'sparsevec']) {
        assert.deepEqual([...made.matchAll(new RegExp(`(^|[^.\\w])(${name})\\(`, 'gm'))].map((m) => m[0]), [], `${name} named without its schema`);
    }
    assert.deepEqual([...made.matchAll(/(^|[^.\w])((?:vector|halfvec|sparsevec|bit)_\w+_ops)\b/gm)].map((m) => m[2]), [], 'an operator class of pgvector\'s named without its schema');
    assert.match(made, /"embedding" extensions\.vector\(1536\)/, 'the control: a vector column, read');
    assert.match(made, /::extensions\.halfvec\(1536\)\) extensions\.halfvec_cosine_ops\)/, 'the control: an HNSW key and its operator class, read');
});

// @lesson -- a path that leaves pg_temp out has it searched first for types: a pg_temp.halfvec, which any session may make, stands for
// pgvector's in each of its statements after it (42601); listed last, it is searched after pgvector's schema. A path that names "$user" and
// public lets an overload of an exact type made there, cardinality(text[]), stand for the catalog's. In the file's opening, under the path
// the session or the database gives it, an <> and a format() made in public can do the same: so the file sets its own path, the catalog and
// pg_temp, before its first check, and tools/ddl/preamble.test.ts runs that opening beside both.
test('the search path the DDL gives every session is the catalog, pgvector\'s schema and pg_temp, last, and nothing else; its own, the catalog and pg_temp', () => {
    const ddl = emitted().get(DDL)!;
    const set = [...ddl.matchAll(/(?:ALTER DATABASE %I SET search_path = |^SET search_path TO )([^;']+)/gm)].map((m) => m[1].trim());
    assert.equal(set.length, 4, 'the opening\'s path, the database\'s, the session\'s own, and the database\'s for the session once everything is made');
    assert.deepEqual(set.map((p) => p.split(',').map((s) => s.trim())),
        [['pg_catalog', 'pg_temp'], ['pg_catalog', 'extensions', 'pg_temp'], ['pg_catalog', 'pg_temp'], ['pg_catalog', 'extensions', 'pg_temp']],
        `the opening's, the database's, the session's, and the session's at the end: ${set.join(' / ')}`);
});

// @lesson -- in a database that holds pgvector in public, as many managed servers do, CREATE EXTENSION IF NOT
// EXISTS does nothing, and the DDL and the grants would run to their end, exit 0, every table made, while the
// service's role cannot name halfvec. The DDL reads where pgvector is before it makes anything;
// tools/ddl/preamble.test.ts runs it on such databases and on their neighbours.
test("the DDL reads where pgvector is after the encoding's check, and refuses another schema before it makes anything", () => {
    const ddl = emitted().get(DDL)!.split('\n');
    const encoding = ddl.findIndex((l) => l.includes("RAISE EXCEPTION 'ddl.sql installs into a UTF8 database"));
    const read = ddl.indexOf("     WHERE e.extname = 'vector';");
    const refused = ddl.indexOf("        RAISE EXCEPTION 'pgvector is installed in schema % of this database, where ddl.sql needs it in schema extensions', held_in");
    const firstMade = ddl.findIndex((l) => /^CREATE (SCHEMA|EXTENSION|TABLE) /.test(l) || l.includes('ALTER DATABASE %I SET'));
    assert.ok(encoding > 0 && encoding < read && read < refused && refused < firstMade,
        `the encoding's check (${encoding}), then where pgvector is read (${read}) and refused (${refused}), before the first object made (${firstMade})`);
    assert.equal(ddl[refused - 1], "    IF held_in <> 'extensions' THEN", 'refused in any schema but its own, and not where pgvector is missing, which leaves held_in NULL');
    assert.equal(ddl[firstMade], 'CREATE SCHEMA IF NOT EXISTS "extensions";', 'the first object made is pgvector\'s schema');
});

// @lesson -- installed into a database encoded SQL_ASCII, nothing else in the DDL raises, and there an
// identity's bounds read bytes: an id ending in U+00E0, whose UTF-8 ends in the byte 0xA0, is refused
// by the class's U+00A0, and a hundred CJK characters count 300.
test('the DDL refuses a database that is not encoded UTF8, after the literals\' setting and the catalog\'s path, and before it makes anything', () => {
    const ddl = emitted().get(DDL)!.split('\n');
    const statements = ddl.filter((l) => l.trim() !== '' && !l.startsWith('--'));
    assert.equal(statements[2], 'DO $do$ BEGIN', 'the third statement is the encoding\'s check');
    assert.equal(statements[3], "    IF current_setting('server_encoding') <> 'UTF8' THEN");
    assert.match(statements[4], /^ {8}RAISE EXCEPTION 'ddl\.sql installs into a UTF8 database, and this one is %', current_setting\('server_encoding'\);$/);
    const firstMade = ddl.findIndex((l) => /^CREATE (SCHEMA|EXTENSION|TABLE) /.test(l));
    assert.ok(ddl.indexOf(statements[3]) < firstMade, 'before the first schema, extension or table is made');
});

// ------------------------------------------------------------------ an expression's parentheses

/** Texts whose parentheses balance outside what Postgres reads as one token or as nothing, most beside one inside such a token. */
const BALANCED = [
    'char_length(a)', '(a + (b)) * 2', "a <> ')'", "a <> 'it''s ('", "a <> E'\\')'", "a <> E'\\\\' AND (b)", "a <> '\\' AND (b)",
    "a <> U&'d\\0061t)'", 'U&"a)" IS NULL', 'a <> $$)$$', 'a <> $q$ ) $$ ( $q$', 'x$y$ > (0)', '"we)ird" IS NULL', '"a""(" IS NULL',
    'a > 0 -- a note (\n', 'a > 0 /* ) /* ( */ ) */', "a <> B'101' AND (b)", '$1 > (0)', "a <> 'x'\n'y)'",
    // An E'...' string that does not go on: a comment after it ends at a line feed or a carriage return alike, and no quote follows it.
    "a <> E'x' -- a note\rAND b <>\n'y'", "a <> E'x' -- a note\nAND b <>\r'y'", "a <> E'x'\n-- a note\rAND b <>\n'y'", "a <> E'x'\n-- a note\nAND b <>\r'y'",
];

/** Texts the DDL cannot write inside parentheses of its own, each with what it leaves wrong. */
const UNBALANCED: Array<[text: string, wrong: string]> = [
    // @lesson -- an E'...' string continued on another line is more of it to Postgres, a backslash escaping there too:
    // E'x' then '\'' is x', which a reader taking '\'' for a string of its own refuses as a string it does not close.
    // Both readers refuse the continuation itself.
    ["a <> E'x'\n'\\''", 'continues'], ["a <> e'x'\n'\\''", 'continues'], ["a <> E'x' -- a note\n'\\''", 'continues'], ["a <> E'x'\n  'y)'", 'continues'],
    // What the emitter takes it on past, each whitespace, line's end and comment by itself, one with a quote in it too, a form feed and a
    // vertical tab below: a reader that leaves one out ends the string there. Postgres goes on past a vertical tab before the line's end as
    // well, which neither reader does: gate 13's oracle refuses a declared text that holds one.
    ...['  \n', '\t\n', '\r', '\r\n\r\n', ' -- a note\r\n', " -- it's\n", '\n\t', '\n--\n', '\n-- a note\r', "\n-- it's\n"].map((between): [string, string] => [`a <> E'x'${between}'y'`, 'continues']),
    ['char_length(a)) WHERE (b IS NULL', 'closes'], ['a) OR (b', 'closes'], ['); DELETE FROM t; (', 'closes'], ["a <> ')' AND b)", 'closes'],
    ['(a', 'opens'], ["a <> '\\' AND (b", 'opens'],
    ["a <> 'x", 'a string'], ["a <> 'it''s", 'a string'], ["a <> E'x\\'", 'a string'], ["a <> U&'x", 'a string'],
    ['"a', 'a quoted identifier'], ['"a""', 'a quoted identifier'], ['U&"a', 'a quoted identifier'],
    ['a <> $$x', 'a dollar-quoted string'], ['a <> $q$x$$', 'a dollar-quoted string'],
    ['a > 0 /* x', 'a comment'], ['a > 0 /* /* */', 'a comment'], ['a > 0 -- x', 'a comment'],
];

/** The refusal the emitter gives a text, by what it leaves wrong. */
const whyOf = (wrong: string): string => (wrong === 'closes'
    ? 'closes a parenthesis it did not open, which would close the one the DDL writes around it and leave the rest outside'
    : wrong === 'opens' ? 'opens a parenthesis it does not close, which would take the one the DDL closes after it'
    : wrong === 'continues' ? "continues an E'...' string on another line, which Postgres reads as more of it, backslashes and all: this reader does not follow one, and no expression needs one"
    : `holds ${wrong} it does not close, which would run on into what the DDL writes after it`);

test('a text whose parentheses do not balance outside its literals, quoted identifiers and comments is refused in each place an expression is written; one whose parentheses balance there is written', () => {
    for (const text of BALANCED) {
        for (const [place, table] of placed(sql.raw(text))) assert.deepEqual(unrendered(table), [], `${place}: ${JSON.stringify(text)}`);
    }
    for (const [text, wrong] of UNBALANCED) {
        for (const [place, table, refusal] of placed(sql.raw(text))) assert.deepEqual(unrendered(table), [refusal(whyOf(wrong))], `${place}: ${JSON.stringify(text)}`);
    }
});

test("@lesson an E'...' string goes on past a form feed too, and past a vertical tab after its line's end: the emitter refuses it for that, gate 13's oracle for the control character, before it reads the string", () => {
    for (const between of ['\f\n', '\n\f', '\n\v']) {
        const text = `a <> E'x'${between}'y'`;
        for (const [place, table, refusal] of placed(sql.raw(text))) assert.deepEqual(unrendered(table), [refusal(whyOf('continues'))], `${place}: ${JSON.stringify(text)}`);
        assert.deepEqual(expressionText(sql.raw(text), new Set()), { why: 'holds a control character in its text' }, JSON.stringify(text));
    }
});

test("gate 13's oracle reads each text's parentheses as the emitter does, with a reader of its own", () => {
    // By the refusal's first word: written, closes, opens, continues, or holds what it does not close.
    const verdictOf = (why: string | undefined): string => (why === undefined ? 'written' : why.split(' ')[0]);
    for (const text of [...BALANCED, ...UNBALANCED.map(([t]) => t)]) {
        const [, table] = placed(sql.raw(text))[0];
        const emitter = unrendered(table)[0]?.replace(/^core\.probe: the CHECK probe_ck /, '');
        const oracle = expressionText(sql.raw(text), new Set());
        assert.equal(verdictOf('why' in oracle ? oracle.why : undefined), verdictOf(emitter), JSON.stringify(text));
    }
});

test("@lesson an E'...' string followed by a run of dashes is read in a time that grows with the run, not with the ways to part it into comments: twenty-two pairs well under a second", () => {
    // A pattern that may part the run in every way takes over twice as long for each pair: seconds at twenty-two, where it still ends. The
    // bound is read on the process's CPU time, which a loaded machine's other processes do not stretch.
    const started = processMs();
    for (let pairs = 1; pairs <= 22; pairs++) {
        for (const [text, wrong] of [[`a <> E'x'${'--'.repeat(pairs)}`, 'a comment'], [`a <> E'x'${'--'.repeat(pairs)}\n'y'`, 'continues']] as const) {
            const [place, table, refusal] = placed(sql.raw(text))[0];
            assert.deepEqual(unrendered(table), [refusal(whyOf(wrong))], `${place}: ${text}`);
        }
    }
    const elapsed = spentSince(started);
    assert.ok(elapsed < 1_000, `${Math.round(elapsed)} ms of the process`);
});

test("the schema as committed: every expression's parentheses balance, and the same rule refuses the unbalanced key in the same run", () => {
    let expressions = 0;
    for (const t of emittedTables()) {
        expressions += t.cfg.checks.length + t.cfg.columns.filter((c) => is(c.default, SQL)).length
            + t.cfg.indexes.reduce((n, ix) => n + ix.config.columns.filter((k) => !is(k, IndexedColumn)).length + (ix.config.where ? 1 : 0), 0);
        assert.deepEqual(unrendered(t), [], `${t.schema}.${t.name}`);
    }
    assert.ok(expressions > 100, `expected the schema's expressions to be read, got ${expressions}`);
    const [place, key, refusal] = placed(sql.raw('char_length(a)) WHERE (b IS NULL'))[2];
    assert.deepEqual(unrendered(key), [refusal(whyOf('closes'))], `the control, ${place}`);
});

// ------------------------------------------------------------------ the functions an expression calls

/** Texts, each written with every call of a function of the catalog qualified by pg_catalog and nothing else changed. */
const CALLS: Array<[text: string, written: string]> = [
    ['char_length(a)', 'pg_catalog.char_length(a)'],
    ['CARDINALITY(a) > 0', 'pg_catalog.CARDINALITY(a) > 0'],
    ['octet_length (a) > 0 AND char_length/* a note */(a) < 9', 'pg_catalog.octet_length (a) > 0 AND pg_catalog.char_length/* a note */(a) < 9'],
    ['coalesce(array_lower(a, 1), 0) <= 30', 'coalesce(pg_catalog.array_lower(a, 1), 0) <= 30'],
    ['cardinality(a) = 0 OR (array_ndims(a) = 1 AND array_lower(a, 1) = 1 AND num_nulls(VARIADIC "a") = 0)',
        'pg_catalog.cardinality(a) = 0 OR (pg_catalog.array_ndims(a) = 1 AND pg_catalog.array_lower(a, 1) = 1 AND pg_catalog.num_nulls(VARIADIC "a") = 0)'],
    ["octet_length('x' || a)::text = a", "pg_catalog.octet_length('x' || a)::text = a"],
    ["now() AT TIME ZONE ('utc')", "pg_catalog.now() AT TIME ZONE ('utc')"],
    ["char_length(regexp_replace(a, '^x', '', 'g')) <> char_length(regexp_replace(b, 'x$', '', 'g'))",
        "pg_catalog.char_length(pg_catalog.regexp_replace(a, '^x', '', 'g')) <> pg_catalog.char_length(pg_catalog.regexp_replace(b, 'x$', '', 'g'))"],
];

/** Texts the emitter writes as they are: forms of SQL's own, a type and its modifier, a call qualified already, and what Postgres reads as one token or as nothing. */
const AS_WRITTEN = [
    "position('/' in a) = 0 AND substring(a from 1 for 2) <> trim(both from a)",
    "extract(epoch from a) > 0 AND overlay(a placing 'x' from 1) <> nullif(a, '') AND greatest(a, b) <> least(a, b)",
    "row(a, b) IS NOT NULL AND a = ANY (ARRAY['x']) AND a <> ALL (b) AND a = SOME (b) AND EXISTS (b)",
    "NOT (a) AND (b) OR a IN ('x', 'y') AND a NOT IN ('z') AND a BETWEEN (b) AND (c) AND a LIKE ('x%') ESCAPE ('!')",
    // The words SQL reads as an operator after an operand, which a function may also be named: operators here.
    "a NOT LIKE ('x%') AND 'y' ILIKE (b) AND (a, b) OVERLAPS (c, d) AND a::timestamptz AT TIME ZONE ('utc') > b",
    "substring(a SIMILAR 'x' ESCAPE '!') <> '' AND overlay(a PLACING 'x' FROM 1 FOR 2) <> substring(a FOR 3)",
    // The forms, with the constructs that make the calls of UNCALLED below inside their arguments: each form's word follows an operand, and no comma stands beside it.
    "substring(a FROM CASE WHEN b IS DISTINCT FROM c THEN 1 ELSE 2 END FOR 2) <> substring(CASE WHEN a SIMILAR TO b THEN a END SIMILAR 'x' ESCAPE '!')",
    "overlay(probe.placing PLACING CASE WHEN b IS NOT DISTINCT FROM c THEN 'x' END FROM 1) <> substring(probe.from FROM 1)",
    "a IS DISTINCT FROM (CASE WHEN (b) THEN ('x') ELSE ('y') END) AND current_timestamp(3) > b",
    "a::numeric(20, 6) > 0 AND CAST(a AS varchar(5)) <> '' AND a::character varying(10) <> '' AND a::pg_catalog.numeric(5) > 0",
    'a::timestamp(3) with time zone > b AND c::interval day to second(3) > d',
    '(a::extensions.halfvec(1536)) halfvec_cosine_ops',
    'core.all_distinct(a) = b AND "core"."all_distinct"(a) = b AND pg_catalog.char_length(a) > 0',
    "a <> 'char_length(a)' AND a <> E'octet_length(\\'x\\')' AND a <> $$now()$$ AND a <> $q$cardinality(b)$q$ AND \"cardinality(\" IS NULL -- char_length(a)\n AND /* now() */ true",
];

/** Calls the emitter cannot tell are the catalog's, each refused by name. */
const UNKNOWN = (name: string) => `calls ${name}(), which is no function the emitter writes qualified by pg_catalog (CATALOG_FUNCTIONS) nor a form of SQL's own: `
    + 'name its schema in the call, or add it to CATALOG_FUNCTIONS once it is the catalog\'s';
const QUOTED = (name: string) => `calls ${name}(), a quoted name the emitter cannot tell from the catalog's: name its schema in the call`;
const AS_CALL = (name: string) => `calls ${name}() where SQL reads a call of a function so named, which the path resolves, and not its ${name.toUpperCase()}: `
    + 'write the form of SQL\'s own, or name the function\'s schema in the call';
const UNCALLED: Array<[text: string, why: string]> = [
    ['probe_function(a) > 0', UNKNOWN('probe_function')],
    // The catalog's, and called by nothing in the schema: it goes into CATALOG_FUNCTIONS with the expression that calls it.
    ['upper(a) <> a', UNKNOWN('upper')],
    // A function of core, called without its schema, which only the path would find.
    ['all_distinct(a)', UNKNOWN('all_distinct')],
    ['a::int <> char_length(b) AND probe_function (a)', UNKNOWN('probe_function')],
    ['"cardinality"(a) <> a', QUOTED('"cardinality"')],
    ['U&"cardinality"(a) <> a', QUOTED('U&"cardinality"')],
    // A form of SQL's own written as a call: a call of a function so named, which a homonym of an exact type
    // takes; refused, as no list here holds such a name.
    ["like(a, 'x%')", AS_CALL('like')],
    ["NOT ilike(a, 'x')", AS_CALL('ilike')],
    ["a = similar(b, 'c')", AS_CALL('similar')],
    ['(overlaps(a, b, c, d))', AS_CALL('overlaps')],
    ["escape(a) <> 'x'", AS_CALL('escape')],
    ['zone(a) IS NULL', AS_CALL('zone')],
    ["substring(a, 1, 2) <> ''", AS_CALL('substring')],
    ["overlay(a, 'x', 1, 2) <> ''", AS_CALL('overlay')],
    ["substring(a, 'from', 2) <> ''", AS_CALL('substring')],
    // A call whose parenthesis holds a word of the form at its own depth, which Postgres reads as part of an
    // argument: one where a CASE holds the FROM of IS DISTINCT FROM; a call of one argument holding
    // it or SIMILAR TO; and a field named from or placing, after a dot.
    ["substring('abcd', CASE WHEN 1 IS DISTINCT FROM 2 THEN 1 ELSE 2 END, 2) <> ''", AS_CALL('substring')],
    ["substring(a IS NOT DISTINCT FROM b) <> ''", AS_CALL('substring')],
    ["substring(CASE WHEN a IS DISTINCT /* x */ FROM b THEN 'x' END) <> ''", AS_CALL('substring')],
    ["substring(a SIMILAR TO 'x') <> ''", AS_CALL('substring')],
    ["substring(probe.from, 1, 2) <> ''", AS_CALL('substring')],
    ["overlay(probe.placing, 'x', 1, 2) <> ''", AS_CALL('overlay')],
];

test('every call of a function of the catalog is written qualified by pg_catalog, and nothing else of the text changes', () => {
    for (const [text, sqlText] of CALLS) assert.deepEqual(qualified(text), { sql: sqlText }, text);
    for (const text of AS_WRITTEN) assert.deepEqual(qualified(text), { sql: text }, text);
    for (const [text, why] of UNCALLED) assert.deepEqual(qualified(text), { why }, text);
});

test('a call the emitter cannot tell is the catalog\'s is refused in each place an expression is written, by table and name; a call of the catalog\'s is written', () => {
    for (const [text, why] of UNCALLED) {
        for (const [place, table, refusal] of placed(sql.raw(text))) assert.deepEqual(unrendered(table), [refusal(why)], `${place}: ${text}`);
    }
    for (const [text] of CALLS) {
        for (const [place, table] of placed(sql.raw(text))) assert.deepEqual(unrendered(table), [], `${place}: ${text}`);
    }
});

test('the schema as committed calls the catalog\'s functions qualified, in every place, and CATALOG_FUNCTIONS holds no name that no expression of it calls unqualified', () => {
    const ddl = emitted().get(DDL)!;
    const tables = ddl.slice(ddl.indexOf('\nCREATE TABLE '));
    const names = [...CATALOG_FUNCTIONS].join('|');
    const calls = [...tables.matchAll(new RegExp(`(^|[^.\\w])(pg_catalog\\.)?(${names})\\s*\\(`, 'gi'))];
    assert.ok(calls.length > 100, `expected the schema's calls to be read, got ${calls.length}`);
    assert.deepEqual(calls.filter((m) => m[2] === undefined).map((m) => m[3]), [], 'a call of the catalog left unqualified');
    const dialect = new PgDialect();
    const expressions = emittedTables().flatMap((t) => [
        ...t.cfg.checks.map((c) => c.value), ...t.cfg.columns.map((c) => c.default),
        ...t.cfg.indexes.flatMap((ix) => [...ix.config.columns, ix.config.where]),
    ]).filter((e): e is SQL => is(e, SQL)).map((e) => dialect.sqlToQuery(e).sql);
    const uncalled = (list: readonly string[]) => list.filter((name) => !expressions.some((text) => new RegExp(`(^|[^.\\w])${name}\\s*\\(`, 'i').test(text)));
    assert.deepEqual(uncalled([...CATALOG_FUNCTIONS]), [], 'a name of the list no expression calls unqualified');
    assert.deepEqual(uncalled(['cardinality', 'probe_function']), ['probe_function'], 'the control: a name none calls');
    for (const place of [/CHECK \(.*pg_catalog\.cardinality\(/, /DEFAULT \(pg_catalog\.now\(\)\)/, /^CREATE INDEX .*\(.*pg_catalog\.md5\(/m]) {
        assert.match(tables, place);
    }
});
