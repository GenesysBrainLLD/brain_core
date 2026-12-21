// The tables the suites of the emitter's rendering hold it to (render.test.ts, installed.test.ts), declared in the TEXT of a module
// this file writes to a scratch directory and imports from there. Declared in a module of this repository, a table is one of the
// schema's to every gate that reads the index: gate 15 refuses a table the DDL does not create, and the index's invariants a table
// declared outside core (tools/indexer/tables.ts). These are not tables of the schema but the forms its rendering must hold:
// literals that hold a table's qualifier, in each place an expression is written; SQL defaults a bare DEFAULT would end before
// their last word; a default given as a value on each column type the emitter writes one for; a SET NULL key over a column of the
// primary key declared without NOT NULL; a boolean column written to; arrays declared whole after .array(); and, under `refused`,
// one table for each form it refuses, json_numbers among them: JSON texts of numbers JavaScript reads exactly and of numbers it
// reads as another value, whose refusals installed.test.ts holds to what Postgres reads of each text; and unbalanced_key, a unique
// index whose key closes the parenthesis the DDL writes around it, which would install a partial index.

import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './emit.ts';

/** The module, as text. Its top-level tables render; each table under `refused` declares a form the emitter refuses. */
export const FIXTURE = `import { sql } from 'drizzle-orm';
import {
    bigint, boolean, char, check, date, doublePrecision, foreignKey, index, integer, json, jsonb, numeric, pgSchema, primaryKey,
    real, smallint, text, timestamp, uniqueIndex, uuid, varchar,
} from 'drizzle-orm/pg-core';

export const probe = pgSchema('emit_probe');

export const literals = probe.table('literals', {
    projectName: text('project_name').notNull(),
    note: text('note').default(sql\`'"emit_probe"."literals".kept, "literals".kept'\`),
}, (t) => [
    check('literals_name_chk', sql\`char_length(regexp_replace(\${t.projectName}, ' ', '', 'g')) >= 3 AND project_name <> '"emit_probe"."literals".forbidden' AND project_name <> '"literals".forbidden'\`),
    index('literals_key_idx').on(sql\`(\${t.projectName} || '"emit_probe"."literals".' || '"literals".')\`),
    uniqueIndex('literals_name_uq').on(t.projectName)
        .where(sql\`\${t.projectName} <> '"emit_probe"."literals".twice' AND \${t.projectName} <> '"literals".twice'\`),
]);

export const collatedDefault = probe.table('collated_default', { row: text('row'), collated: text('collated').default(sql\`'x' COLLATE "C"\`) });

export const sqlDefaults = probe.table('sql_defaults', {
    row: text('row'),
    atZone: timestamp('at_zone').default(sql\`now() AT TIME ZONE 'utc'\`),
    both: boolean('both').default(sql\`true AND false\`),
});

export const jsonString = probe.table('json_string', {
    row: text('row'),
    value: jsonb('value').default('"x"'),
    asWas: jsonb('as_was').default(sql\`'"x"'\`),
});

export const valueDefaults = probe.table('value_defaults', {
    row: text('row'),
    textValue: text('text_value').default(\`it's "both"\`),
    varcharValue: varchar('varchar_value', { length: 20 }).default('varchar'),
    charValue: char('char_value', { length: 3 }).default('ab'),
    uuidValue: uuid('uuid_value').default('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'),
    booleanValue: boolean('boolean_value').default(true),
    smallintValue: smallint('smallint_value').default(-3),
    integerValue: integer('integer_value').default(42),
    bigint53Value: bigint('bigint53_value', { mode: 'number' }).default(9007199254740991),
    bigint64Value: bigint('bigint64_value', { mode: 'bigint' }).default(9007199254740993n),
    numericValue: numeric('numeric_value', { precision: 20, scale: 6 }).default('1.5'),
    numericNumberValue: numeric('numeric_number_value', { mode: 'number' }).default(0.1),
    numericBigintValue: numeric('numeric_bigint_value', { mode: 'bigint' }).default(12345678901234567890n),
    realValue: real('real_value').default(0.1),
    doubleValue: doublePrecision('double_value').default(1.5),
    doubleIntegerValue: doublePrecision('double_integer_value').default(0),
    jsonValue: json('json_value').default({ a: [1, 'two'] }),
    jsonbPlain: jsonb('jsonb_plain').default('x'),
    jsonbObject: jsonb('jsonb_object').default({ quote: "it's", list: [1, null] }),
    jsonbArray: jsonb('jsonb_array').default([1, 'two', null]),
    jsonbNumber: jsonb('jsonb_number').default(1.5),
    jsonbBoolean: jsonb('jsonb_boolean').default(false),
    jsonbNotJson: jsonb('jsonb_not_json').default('{not json'),
    nullValue: text('null_value').default(null),
    jsonbNull: jsonb('jsonb_null').default(null),
});

export const keyParent = probe.table('key_parent', { p: text('p').notNull(), id: text('id').notNull() }, (t) => [primaryKey({ columns: [t.p, t.id] })]);

export const keyChild = probe.table('key_child', { p: text('p'), id: text('id').notNull(), parentId: text('parent_id') }, (t) => [
    primaryKey({ columns: [t.p, t.id] }),
    foreignKey({ name: 'key_child_parent_fk', columns: [t.p, t.parentId], foreignColumns: [keyParent.p, keyParent.id] }).onDelete('set null'),
]);

export const booleanWrites = probe.table('boolean_writes', { row: text('row'), flag: boolean('flag') });

export const arrays = probe.table('arrays', { tags: text('tags').array().notNull(), nested: text('nested').array().array() });

// A stored generated column, computed of its row's own columns: written GENERATED ALWAYS AS (...) STORED, its expression as a CHECK's.
export const generated = probe.table('generated', {
    projectId: text('project_id').notNull(),
    clusterId: text('cluster_id').notNull(),
    spaceKey: text('space_key').notNull().generatedAlwaysAs(sql\`pg_catalog.md5(project_id || '/' || cluster_id)\`),
});

export const refused = {
    timestampNow: probe.table('timestamp_now', { at: timestamp('at', { withTimezone: true, mode: 'string' }).default('now') }),
    dateValue: probe.table('date_value', { day: date('day', { mode: 'date' }).default(new Date(0)) }),
    textArray: probe.table('text_array', { tags: text('tags').array().default(['a']) }),
    jsonbBigint: probe.table('jsonb_bigint', { big: jsonb('big').default(1n) }),
    jsonbFunction: probe.table('jsonb_function', { made: jsonb('made').default(() => 1) }),
    textObject: probe.table('text_object', { shape: text('shape').default({}) }),
    doubleNaN: probe.table('double_nan', { ratio: doublePrecision('ratio').default(NaN) }),
    doubleInfinity: probe.table('double_infinity', { ratio: doublePrecision('ratio').default(Infinity) }),
    textSqlLiteral: probe.table('text_sql_literal', { status: text('status').default("'active'::text") }),
    textDoubleQuoted: probe.table('text_double_quoted', { status: text('status').default('"active"') }),
    foreignColumn: probe.table('foreign_column', { name: text('name') }, () => [
        check('foreign_column_chk', sql\`name <> \${literals.projectName}\`),
        index('foreign_column_idx').on(sql\`char_length(\${literals.projectName})\`),
    ]),
    quotedName: probe.table('quoted_name', { name: text('x" text, "y') }, (t) => [check('quoted_name_chk', sql\`\${t.name} <> ''\`)]),
    unbalancedKey: probe.table('unbalanced_key', { a: text('a'), b: text('b') }, (t) => [
        uniqueIndex('unbalanced_key_uq').on(sql\`char_length(\${t.a})) WHERE (b IS NULL\`),
    ]),
    generatedValue: probe.table('generated_value', { a: text('a'), b: text('b').generatedAlwaysAs(sql\`a || \${'x'}\`) }),
    setNullNotNull: probe.table('set_null_not_null', { name: text('name').notNull().references(() => literals.projectName, { onDelete: 'set null' }) }),
    foreignTable: probe.table('foreign_table', { name: text('name') }, (t) => [
        index('foreign_table_idx').on(t.name).where(sql\`EXISTS (SELECT 1 FROM \${literals})\`),
    ]),
    twoPrimaryKeys: probe.table('two_primary_keys', { a: text('a').primaryKey(), b: text('b').primaryKey() }),
    booleanText: probe.table('boolean_text', { flag: boolean('flag').$type().default('true'), bit: boolean('bit').$type().default(1) }),
    jsonText: probe.table('json_text', {
        settings: jsonb('settings').notNull().default('{}'),
        tags: json('tags').default('[]'),
        count: jsonb('count').default('0'),
        flagged: jsonb('flagged').default('true'),
        nothing: jsonb('nothing').default('null'),
        spaced: jsonb('spaced').default('{ "a": 1 }'),
    }),
    jsonNumbers: probe.table('json_numbers', {
        huge: jsonb('huge').default('1e400'),
        long: jsonb('long').default('12345678901234567890'),
        tiny: jsonb('tiny').default('1e-400'),
        nested: json('nested').default('{"a":[0.1,12345678901234567890]}'),
        exponent: jsonb('exponent').default('-1.5e3'),
        scaled: jsonb('scaled').default('[1.0,2.50]'),
        negativeZero: jsonb('negative_zero').default('-0'),
        smallest: jsonb('smallest').default('5e-324'),
    }),
    textEnum: probe.table('text_enum', {
        scalar: text('scalar', { enum: ['a', 'b'] }),
        sized: varchar('sized', { length: 5, enum: ['a', 'b'] }),
        letter: char('letter', { length: 1, enum: ['a', 'b'] }),
        list: text('list', { enum: ['a', 'b'] }).array().notNull(),
        nested: varchar('nested', { enum: ['a'] }).array().array(),
    }),
    elementProperties: probe.table('element_properties', {
        notNullElement: text('not_null_element').notNull().array(),
        defaultElement: text('default_element').default('x').array(),
        uniqueElement: text('unique_element').unique().array(),
        primaryElement: text('primary_element').primaryKey().array(),
        referencingElement: text('referencing_element').references(() => literals.projectName).array(),
        generatedElement: text('generated_element').generatedAlwaysAs(sql\`'x'\`).array(),
        identityElement: integer('identity_element').generatedAlwaysAsIdentity().array(),
        nestedElement: text('nested_element').notNull().array().array(),
        twiceElement: text('twice_element').notNull().default('x').array().notNull().default(['x']).array(),
    }),
};
`;

/** The fixture module, imported; `dispose` removes the directory it was written to. */
export type Fixture = { module: Record<string, unknown>; refused: Record<string, unknown>; dispose(): void };

/**
 * Writes the fixture beside a link to this repository's node_modules, so that it imports the very
 * Drizzle the emitter does, and imports it.
 */
export async function importFixture(): Promise<Fixture> {
    const dir = mkdtempSync(join(tmpdir(), 'emit-fixture-'));
    try {
        symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
        const file = join(dir, 'fixture.mjs');
        writeFileSync(file, FIXTURE);
        const module = await import(pathToFileURL(file).href) as Record<string, unknown>;
        return { module, refused: module.refused as Record<string, unknown>, dispose: () => rmSync(dir, { recursive: true, force: true }) };
    } catch (error) {
        rmSync(dir, { recursive: true, force: true });
        throw error;
    }
}
