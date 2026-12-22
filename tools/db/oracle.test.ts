// What gate 13's oracle gets right, all of it but one test without a Postgres in the room: how it reads the declarations, what it refuses,
// what it writes for the replica, how it reads psql's output and compares what it read; that it reaches no part of the emitter; and, on a
// scratch database, what its inventory of the database makes of an object pg_identify_object cannot name.
//
// @lesson -- an emitter may render a declaration into valid SQL that means something else with every gate green, gate 15 comparing the DDL
// with the emitter's own output: the oracle is the check that does not go through it, so what it may import, and what it refuses instead
// of skipping, is held here; its database half in gate 13 itself, by the cases and the mutations of tools/db/oracle-cases.ts.
//
// No table here is a table of the schema: each is declared through `declare`, which the index does not read as a table's declaration.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { sql } from 'drizzle-orm';
import {
    alias, bigint, boolean, check, customType, date, doublePrecision, foreignKey, index, integer, jsonb, pgEnum, pgPolicy, pgSchema,
    pgSequence, pgTable, pgView, primaryKey, serial, text, timestamp, unique, uniqueIndex, type PgColumnBuilderBase,
} from 'drizzle-orm/pg-core';
import ts from 'typescript';
import { createScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { UNSAMPLED_KINDS } from '../../services/core/src/schema/columns.ts';
import { processMs, spentSince } from '../../services/core/src/testing/cost.ts';
import { makePsql } from './check.ts';
import {
    admit, dollar, expressionText, primaryKeyName, readDeferred, replicaSteps, setNullColumns, UNSAMPLED, valueDefault, type Declared,
} from './oracle-declared.ts';
import { GOES_ON_AS_E, tokenEnd } from './oracle-tokens.ts';
import {
    audit, comparisonKinds, findingId, inventoryLine, kindOf, oracleSql, OTHER_CATALOGS, plan, POLICY, readOutput, realUnits, script, settingsDisagreement,
    TREATMENTS, type Psql, type Unit,
} from './oracle.ts';
import {
    CASES, CASES_DIR, controlUnits, frozenText, frozenTexts, KITCHEN_MUTATIONS, REAL_MUTATIONS, sha256, UNMUTATED,
} from './oracle-cases.ts';

const REPO = join(import.meta.dirname, '../..');
const SCHEMA = 'oracle_test';
const s = pgSchema(SCHEMA);

/** A table of the test, in its own schema: data, not a declaration of the repository's schema. */
function declare(name: string, columns: Record<string, PgColumnBuilderBase>, extra?: (t: never) => unknown[]) {
    return extra ? s.table(name, columns, extra as never) : s.table(name, columns);
}

/** A table of the test in a schema of its own. */
function tableIn(schema: string, name: string, columns: Record<string, PgColumnBuilderBase>) {
    return pgSchema(schema).table(name, columns);
}

/** What the admission refuses of an entry point, as `object | property`. */
const refusedOf = (source: Record<string, unknown>) => admit(source).refusals.map((r) => `${r.object} | ${r.property}`);

/** The configuration a table's expression is read against: its own columns. */
const ownOf = (t: Declared) => new Set<unknown>(t.cfg.columns.map((c) => c.table));
const declared = (source: Record<string, unknown>): Declared => admit(source).tables[0];

// --------------------------------------------------------------------------------------- the walker

test('an expression is written as the module wrote it: a literal that holds a qualifier kept whole, a column of the table by its quoted name', () => {
    const t = declared({ t: declare('projects', { name: text('project_name') }) });
    const own = ownOf(t);
    const table = t.table as unknown as Record<string, unknown>;
    assert.deepEqual(expressionText(sql`project_name <> '"core"."projects".forbidden' AND project_name <> '"projects".x'`, own),
        { sql: `project_name <> '"core"."projects".forbidden' AND project_name <> '"projects".x'` });
    assert.deepEqual(expressionText(sql`length(${table.name}) >= 3`, own), { sql: 'length("project_name") >= 3' });
    assert.deepEqual(expressionText(sql`${sql.identifier('we"ird')} IS NULL`, own), { sql: '"we""ird" IS NULL' });
    assert.deepEqual(expressionText(sql`(${sql`a`}) AND ${sql.raw('b')}`, own), { sql: '(a) AND b' });
});

test('every piece of an expression that is neither its text nor a column of its table is refused, each beside a control that is not', () => {
    const t = declared({ t: declare('things', { a: text('a') }) });
    const other = declare('others', { b: text('b') });
    const own = ownOf(t);
    const refused = (x: unknown) => 'why' in expressionText(x, own);
    assert.ok(!refused(sql`a <> 'blocked'`), 'the control: a value written into the text');
    assert.ok(refused(sql`a <> '${'blocked'}'`), 'a value, which Drizzle binds as $1');
    assert.ok(refused(sql`a <> ${42}`), 'a number, bound');
    assert.ok(refused(sql`a <> '${undefined}'`), 'undefined, which Drizzle writes as nothing');
    assert.ok(refused(sql`a IN ${['x', 'y']}`), 'a list');
    assert.ok(refused(sql`a = ${sql.param('x')}`), 'a parameter');
    assert.ok(refused(sql`a = ${sql.placeholder('p')}`), 'a placeholder');
    assert.ok(refused(sql`a <> ${(other as unknown as Record<string, unknown>).b}`), 'a column of another table');
    assert.ok(refused(sql`EXISTS (SELECT 1 FROM ${other})`), 'a table');
    assert.ok(refused(sql`${sql`a`.as('x')}`), 'an aliased expression');
    assert.ok(refused(sql.raw(`a <> '${String.fromCharCode(1)}'`)), 'a control character in the text');
    assert.ok(!refused(sql.raw("a <> '\t'")), 'the control: a tab is no control character here');
});

test("a text whose parentheses do not balance outside its literals, quoted identifiers and comments is refused, by what it leaves wrong; one whose parentheses balance there is not", () => {
    // @lesson -- a unique index's key `lower(a)) WHERE (b IS NULL` closes the parenthesis the replica and the install
    // both write around it: each builds a partial index, and the two agree on what neither declares.
    const own = new Set<unknown>();
    const verdict = (text: string): string => {
        const w = expressionText(sql.raw(text), own);
        return 'why' in w ? w.why.split(' ')[0] : 'admitted';
    };
    for (const text of [
        'lower(a)', '(a + (b)) * 2', "a <> ')'", "a <> 'it''s ('", "a <> E'\\')'", "a <> E'\\\\' AND (b)", "a <> '\\' AND (b)",
        "a <> U&'d\\0061t)'", 'U&"a)" IS NULL', 'a <> $$)$$', 'a <> $q$ ) $$ ( $q$', 'x$y$ > (0)', '"we)ird" IS NULL', '"a""(" IS NULL',
        'a > 0 -- a note (\n', 'a > 0 /* ) /* ( */ ) */', "a <> B'101' AND (b)", '$1 > (0)', "a <> 'x'\n'y)'",
        // An E'...' string that does not go on: a comment after it ends at a line feed or a carriage return alike, and no quote follows it.
        "a <> E'x' -- a note\rAND b <>\n'y'", "a <> E'x' -- a note\nAND b <>\r'y'", "a <> E'x'\n-- a note\rAND b <>\n'y'", "a <> E'x'\n-- a note\nAND b <>\r'y'",
    ]) assert.equal(verdict(text), 'admitted', JSON.stringify(text));
    for (const [text, wrong] of [
        // @lesson -- Postgres reads an E'...' string continued on another line as more of it, backslashes and all: E'x' then '\''
        // installs as x', which a reader taking '\'' for a string of its own refuses as one it does not close.
        ["a <> E'x'\n'\\''", 'continues'], ["a <> e'x'\n'\\''", 'continues'], ["a <> E'x' -- a note\n'\\''", 'continues'], ["a <> E'x'\n  'y)'", 'continues'],
        // What this reader takes it on past, each whitespace, line's end and comment by itself, one with a quote in it too, a form feed and a
        // vertical tab below: a reader that leaves one out ends the string there.
        ...['  \n', '\t\n', '\r', '\r\n\r\n', ' -- a note\r\n', " -- it's\n", '\n\t', '\n--\n', '\n-- a note\r', "\n-- it's\n"].map((between) => [`a <> E'x'${between}'y'`, 'continues']),
        ['lower(a)) WHERE (b IS NULL', 'closes'], ['a) OR (b', 'closes'], ['); DELETE FROM t; (', 'closes'], ["a <> ')' AND b)", 'closes'],
        ['(a', 'opens'], ["a <> '\\' AND (b", 'opens'],
        ["a <> 'x", 'holds'], ["a <> 'it''s", 'holds'], ["a <> E'x\\'", 'holds'], ["a <> U&'x", 'holds'], ['"a', 'holds'], ['"a""', 'holds'],
        ['U&"a', 'holds'], ['a <> $$x', 'holds'], ['a <> $q$x$$', 'holds'], ['a > 0 /* x', 'holds'], ['a > 0 /* /* */', 'holds'], ['a > 0 -- x', 'holds'],
    ]) assert.equal(verdict(text), wrong, JSON.stringify(text));
});

test("@lesson an E'...' string goes on past a form feed too, and past a vertical tab after its line's end, asked of the reader itself: a declared text that holds either is refused before it is read", () => {
    for (const between of ['\f\n', '\n\f', '\n\v']) assert.equal(tokenEnd(`E'x'${between}'y'`, 0), GOES_ON_AS_E, JSON.stringify(between));
});

test("@lesson an E'...' string followed by a run of dashes is read in a time that grows with the run, not with the ways to part it into comments: twenty-two pairs well under a second", () => {
    // A pattern that may part the run in every way takes over twice as long for each pair: seconds at twenty-two, where it still ends. The
    // bound is read on the process's CPU time, which a loaded machine's other processes do not stretch.
    const started = processMs();
    for (let pairs = 1; pairs <= 22; pairs++) {
        const dashes = '--'.repeat(pairs);
        assert.deepEqual([tokenEnd(`E'x'${dashes}`, 0), tokenEnd(`E'x'${dashes}\n'y'`, 0)], ["E'x'".length, GOES_ON_AS_E], `${pairs} pairs`);
    }
    const elapsed = spentSince(started);
    assert.ok(elapsed < 1_000, `${Math.round(elapsed)} ms of the process`);
});

// --------------------------------------------------------------------------------- value defaults

test('a default given as a value is written as what the driver sends for it: a string or a number as the text the column reads, a boolean or a bigint typed, null without the encoder', () => {
    const t = declared({
        t: declare('defaults', {
            label: text('label').default("it's \\ $v0$"), doc: jsonb('doc').default('"x"'), none: jsonb('none').default(null),
            n: integer('n').default(8), ratio: doublePrecision('ratio').default(1.5), flag: boolean('flag').default(true),
            off: boolean('off').default(false), big: bigint('big', { mode: 'bigint' }).default(9007199254740993n),
        }),
    });
    const of = (name: string) => valueDefault(t.cfg.columns.find((c) => c.name === name)!);
    assert.deepEqual(of('label'), { sql: "$v1$it's \\ $v0$$v1$" }, 'quoted, dollar tags moved past the one the value holds');
    assert.deepEqual(of('doc'), { sql: `$v0$${JSON.stringify('"x"')}$v0$` }, "jsonb's encoder: the JSON string of three characters");
    assert.deepEqual(of('none'), { sql: 'NULL' }, 'null is never encoded');
    assert.deepEqual(of('n'), { sql: '$v0$8$v0$' });
    assert.deepEqual(of('ratio'), { sql: '$v0$1.5$v0$' }, 'a number reaches the column as text its type reads, never as a numeric constant');
    assert.deepEqual(of('flag'), { sql: 'true' });
    assert.deepEqual(of('off'), { sql: 'false' });
    assert.deepEqual(of('big'), { sql: '$v0$9007199254740993$v0$::int8' });
});

test('a value default the oracle cannot write as the driver sends it is refused, by column', () => {
    const bytes = customType<{ data: string; driverData: string }>({ dataType: () => 'bytea' });
    const t = declared({
        t: declare('bad_defaults', {
            at: timestamp('at', { withTimezone: true, mode: 'string' }).default('now'), day: date('day').default('2026-01-01'),
            ratio: doublePrecision('ratio').default(NaN), big: jsonb('big').default(1n), shape: text('shape').default({} as never),
            // @lesson -- postgres.js serializes a parameter by the type the server describes for it: a boolean column's serializer sends
            // anything but true as 'f', where Postgres reads the literal 'true' or 'yes' as true; a bytea column's sends the hex of its bytes.
            said: boolean('said').$type<string>().default('true'), yes: boolean('yes').$type<'yes' | 'no'>().default('yes'),
            one: boolean('one').$type<number>().default(1), blob: bytes('blob').default('ab'),
        }),
    });
    for (const c of t.cfg.columns) assert.ok('why' in valueDefault(c), `${c.name} should be refused`);
    assert.match(JSON.stringify(valueDefault(t.cfg.columns.find((c) => c.name === 'said')!)), /as false/);
});

// ------------------------------------------------------------------------------- the admission

test('the committed schema refuses nothing, and the admission is reading it', async () => {
    const source = await import(pathToFileURL(join(REPO, 'services/core/src/schema/index.ts')).href) as Record<string, unknown>;
    const { tables, refusals } = admit(source);
    assert.deepEqual(refusals, []);
    assert.ok(tables.length > 35, `expected the schema's tables to be read, got ${tables.length}`);
    // The control, in the same run: beside the schema, an index's key that closes the parenthesis written around it is refused, and nothing else.
    const probe = declare('paren_probe', { a: text('a'), b: text('b') },
        (t: never) => [uniqueIndex('paren_probe_uq').on(sql`lower(${(t as Record<string, never>).a})) WHERE (b IS NULL`)]);
    assert.deepEqual(refusedOf({ ...source, probe }), [`${SCHEMA}.paren_probe | index paren_probe_uq key`]);
});

test("an index's key that closes the parenthesis written around it is refused, naming the table and the index; a parenthesis inside a literal or a quoted identifier is not", () => {
    const keyed = declare('t', { a: text('a'), b: text('b') }, (t: never) => [uniqueIndex('t_a_uq').on(sql`lower(${(t as Record<string, never>).a})) WHERE (b IS NULL`)]);
    assert.deepEqual(admit({ t: keyed }).refusals, [{
        object: `${SCHEMA}.t`, property: 'index t_a_uq key',
        why: 'closes a parenthesis it did not open, which would close the one a statement writes around it and leave the rest outside',
    }]);
    const quoted = declare('t', { a: text('a') }, (t: never) => [
        check('t_ck', sql`${(t as Record<string, never>).a} <> ')' AND "a" <> '('`),
        index('t_a_idx').on(sql`(${(t as Record<string, never>).a} || ')')`),
        uniqueIndex('t_a_uq').on((t as Record<string, never>).a).where(sql`"a" <> ')'`),
    ]);
    assert.deepEqual(refusedOf({ t: quoted }), []);
});

test('every form the oracle cannot compare is refused, naming the table and the property; the admitted controls are not', () => {
    const parent = declare('parent', { id: text('id').primaryKey() });
    const mood = pgEnum('oracle_test_mood', ['a', 'b']);
    const PUBLIC_TABLE = 'in_public';
    const refusedForm: Array<[string, Record<string, unknown>]> = [
        ['$defaultFn', { t: declare('t', { a: text('a').$defaultFn(() => 'x') }) }],
        ['$onUpdateFn', { t: declare('t', { a: text('a').$onUpdateFn(() => 'x') }) }],
        ['a generated column whose expression binds a value', { t: declare('t', { a: integer('a').generatedAlwaysAs(sql`${1}`) }) }],
        ['a generated column whose expression is no SQL', { t: declare('t', { a: integer('a').generatedAlwaysAs(1) }) }],
        ['an identity column', { t: declare('t', { a: integer('a').generatedAlwaysAsIdentity() }) }],
        ['a serial column', { t: declare('t', { a: serial('a') }) }],
        ['an array size', { t: declare('t', { a: text('a').array(3) }) }],
        ['an enum column', { t: declare('t', { a: mood('a') }), mood }],
        ['enum values on text', { t: declare('t', { a: text('a', { enum: ['x', 'y'] }) }) }],
        ['a policy', { t: declare('t', { a: text('a') }, () => [pgPolicy('p', { for: 'select' })]) }],
        ['a table in public', { t: pgTable(PUBLIC_TABLE, { a: text('a') }) }],
        ['two primaryKey()', { t: declare('t', { a: text('a'), b: text('b') }, (t: never) => [primaryKey({ name: 't_pk', columns: [(t as Record<string, never>).a] }), primaryKey({ name: 't_pk2', columns: [(t as Record<string, never>).b] })]) }],
        ['a primary key on a column and by primaryKey()', { t: declare('t', { a: text('a').primaryKey(), b: text('b') }, (t: never) => [primaryKey({ columns: [(t as Record<string, never>).b] })]) }],
        ['.primaryKey() on two columns', { t: declare('t', { a: text('a').primaryKey(), b: text('b').primaryKey() }) }],
        ['a bound value in a CHECK', { t: declare('t', { a: text('a') }, () => [check('t_ck', sql`a <> '${'x'}'`)]) }],
        ['undefined in a CHECK', { t: declare('t', { a: text('a') }, () => [check('t_ck', sql`a <> '${undefined}'`)]) }],
        ["another table's column in a CHECK", { parent, t: declare('t', { a: text('a') }, () => [check('t_ck', sql`a <> ${(parent as unknown as Record<string, unknown>).id}`)]) }],
        ['an unnamed index', { t: declare('t', { a: text('a') }, (t: never) => [index().on((t as Record<string, never>).a)]) }],
        ['an index built concurrently', { t: declare('t', { a: text('a') }, (t: never) => [index('t_a_idx').on((t as Record<string, never>).a).concurrently()]) }],
        ['an index with storage parameters', { t: declare('t', { a: text('a') }, (t: never) => [index('t_a_idx').on((t as Record<string, never>).a).with({ fillfactor: 70 })]) }],
        ['an index given no columns', { t: declare('t', { a: text('a') }, () => [index('t_a_idx')]) }],
        ['SET NULL over a key with no nullable column', { parent, t: declare('t', { a: text('a').notNull() }, (t: never) => [foreignKey({ name: 't_fk', columns: [(t as Record<string, never>).a], foreignColumns: [(parent as unknown as Record<string, never>).id] }).onDelete('set null')]) }],
        ['SET DEFAULT over NOT NULL with no default', { parent, t: declare('t', { a: text('a').notNull() }, (t: never) => [foreignKey({ name: 't_fk', columns: [(t as Record<string, never>).a], foreignColumns: [(parent as unknown as Record<string, never>).id] }).onDelete('set default')]) }],
        ['a bound value in a predicate', { t: declare('t', { a: text('a') }, (t: never) => [index('t_a_idx').on((t as Record<string, never>).a).where(sql`a = ${'x'}`)]) }],
        ['a key that closes the parenthesis written around it', { t: declare('t', { a: text('a'), b: text('b') }, (t: never) => [uniqueIndex('t_a_uq').on(sql`lower(${(t as Record<string, never>).a})) WHERE (b IS NULL`)]) }],
        ['a CHECK that opens a parenthesis it does not close', { t: declare('t', { a: text('a') }, () => [check('t_ck', sql`(a <> 'x'`)]) }],
        ['a default that leaves a string open', { t: declare('t', { a: text('a').default(sql`'x`) }) }],
        ['a view', { v: pgView('oracle_test_v').as((qb) => qb.select().from(parent)), parent }],
        ['a sequence', { q: pgSequence('oracle_test_q') }],
        ['a schema with no table', { lonely: pgSchema('oracle_test_lonely') }],
        ['an alias exported', { parent, a: alias(parent, 'parent_alias') }],
        ['two foreign keys of one name', { parent, t: declare('t', { a: text('a'), b: text('b') }, (t: never) => [
            foreignKey({ name: 't_fk', columns: [(t as Record<string, never>).a], foreignColumns: [(parent as unknown as Record<string, never>).id] }),
            foreignKey({ name: 't_fk', columns: [(t as Record<string, never>).b], foreignColumns: [(parent as unknown as Record<string, never>).id] }).onDelete('set null')]) }],
        ['two uniques of one name', { t: declare('t', { a: text('a'), b: text('b') }, (t: never) => [unique('t_u').on((t as Record<string, never>).a), unique('t_u').on((t as Record<string, never>).b)]) }],
        ['an index named as its table', { t: declare('t', { a: text('a') }, (t: never) => [index('t').on((t as Record<string, never>).a)]) }],
        ["onOnly(), which shares Drizzle's default index configuration", { t: declare('t', { a: text('a') }, (t: never) => [index('t_a_idx').onOnly((t as Record<string, never>).a), index('t_b_idx').on((t as Record<string, { desc(): never }>).a.desc())]) }],
        ["a foreign key's column of another table", { parent, t: declare('t', { a: text('a') }, () => [foreignKey({ name: 't_fk', columns: [(parent as unknown as Record<string, never>).id], foreignColumns: [(parent as unknown as Record<string, never>).id] })]) }],
        ['a column named after its key', { t: declare('t', { a: text() }) }],
        ['a default declared as undefined', { t: declare('t', { a: text('a').default(undefined as never) }) }],
        ['a value default on a timestamp', { t: declare('t', { a: timestamp('a', { mode: 'string' }).default('2026-01-01 00:00') }) }],
        ['two table objects of one name', { t: declare('t', { a: text('a') }), u: declare('t', { a: text('a') }) }],
    ];
    for (const [label, source] of refusedForm) assert.ok(refusedOf(source).length >= 1, `not refused: ${label}`);
    const admitted: Array<[string, Record<string, unknown>]> = [
        ["a column's own .unique(), compared", { t: declare('t', { a: text('a').unique() }) }],
        ['a jsonb value default', { t: declare('t', { a: jsonb('a').default('"x"') }) }],
        ['a column chunk beside a literal that holds a qualifier', { t: declare('t', { a: text('a') }, (t: never) => [check('t_ck', sql`${(t as Record<string, never>).a} <> '"oracle_test"."t".x'`)]) }],
        ['a parenthesis inside a literal, a quoted identifier and a comment', { t: declare('t', { a: text('a').default(sql`')' /* ( */`) }, (t: never) => [check('t_ck', sql`${(t as Record<string, never>).a} <> ')' AND "a" <> '('`)]) }],
        ['DESC, NULLS FIRST and an operator class on a key', { t: declare('t', { a: text('a') }, (t: never) => [index('t_a_idx').on((t as Record<string, { desc(): { nullsFirst(): { op(c: string): never } } }>).a.desc().nullsFirst().op('text_pattern_ops'))]) }],
        ['unique().nullsNotDistinct()', { t: declare('t', { a: text('a') }, (t: never) => [unique('t_a_uq').on((t as Record<string, never>).a).nullsNotDistinct()]) }],
        ['a falsy entry, which declares nothing', { t: declare('t', { a: text('a') }, (t: never) => [false && uniqueIndex('t_a_idx').on((t as Record<string, never>).a)]) }],
        ['a stored generated column, its expression compared', { t: declare('t', { a: text('a').notNull(), b: text('b').notNull().generatedAlwaysAs(sql`md5(a)`) }) }],
    ];
    for (const [label, source] of admitted) assert.deepEqual(refusedOf(source), [], `refused, though admitted: ${label}`);
});

test("a default only Drizzle's writer computes stays refused, $defaultFn and $onUpdateFn alike, until a unit admits one on purpose", () => {
    const refusalsOf = (column: PgColumnBuilderBase) => admit({ t: declare('t', { a: column }) }).refusals
        .map((r) => `${r.object} | ${r.property} | ${r.why.split(':')[0]}`);
    assert.deepEqual(refusalsOf(text('a').$defaultFn(() => 'x')), [`${SCHEMA}.t | column a | $defaultFn`]);
    assert.deepEqual(refusalsOf(text('a').$onUpdateFn(() => 'x')), [`${SCHEMA}.t | column a | $onUpdateFn`]);
    assert.deepEqual(refusalsOf(text('a').default('x')), [], 'the control: a default the DDL holds');
});

test("a property declared on an array's element, before .array(), is refused, the column named; the same property declared on the array is not", () => {
    // @lesson -- Drizzle keeps what a builder declared before .array() on the element and builds the column without it:
    // text('a').notNull().array() is a nullable text[], which an oracle reading the emitter's metadata refuses no more than the emitter.
    const parent = declare('parent', { id: integer('id').primaryKey() });
    const parentId = () => (parent as unknown as Record<string, never>).id;
    const refusalsOf = (column: PgColumnBuilderBase) => admit({ parent, t: declare('t', { a: column }) }).refusals
        .filter((r) => r.object === `${SCHEMA}.t`).map((r) => `${r.property} | ${r.why}`);
    // Each with the property the refusal names: .primaryKey() and an identity also make the element NOT NULL.
    const onElement: Array<[string, () => PgColumnBuilderBase]> = [
        ['NOT NULL', () => text('a').notNull().array()],
        ['a default', () => text('a').default('x').array()],
        ['a default', () => text('a').$defaultFn(() => 'x').array()],
        ['.unique()', () => text('a').unique().array()],
        ['.primaryKey()', () => text('a').primaryKey().array()],
        ['a generated value', () => text('a').generatedAlwaysAs(sql`'x'`).array()],
        ['an identity', () => integer('a').generatedAlwaysAsIdentity().array()],
        ['enum values', () => text('a', { enum: ['x', 'y'] }).array()],
        ['a foreign key', () => integer('a').references(parentId).array()],
        ['NOT NULL', () => text('a').array().notNull().array()],
        ['NOT NULL', () => text('a').notNull().array().array()],
    ];
    for (const [named, column] of onElement) {
        const got = refusalsOf(column());
        assert.equal(got.length, 1, `${named}: ${got.join(' / ') || 'not refused'}`);
        assert.match(got[0], /^column a \| .*before \.array\(\)/, named);
        assert.ok(got[0].split(' declared before')[0].split(', ').some((p) => p.endsWith(named)), `${named} is not named: ${got[0]}`);
    }
    const onArray: Array<[string, () => PgColumnBuilderBase]> = [
        ['NOT NULL', () => text('a').array().notNull()],
        ['a default', () => text('a').array().notNull().default([])],
        ['nothing at all', () => text('a').array()],
        ['two levels', () => text('a').array().array().notNull()],
    ];
    for (const [label, column] of onArray) assert.deepEqual(refusalsOf(column()), [], `refused, though declared on the array: ${label}`);
});

// ------------------------------------------------------------------------- the rules it writes

test("the oracle's own rules: an unnamed primary key is <table>_pk, and SET NULL clears the key's nullable columns", () => {
    const named = declared({ t: declare('named', { a: integer('a') }, (t: never) => [primaryKey({ name: 'named_key', columns: [(t as Record<string, never>).a] })]) });
    const unnamed = declared({ t: declare('unnamed', { a: integer('a').primaryKey() }) });
    assert.equal(primaryKeyName(named.cfg), 'named_key');
    assert.equal(primaryKeyName(unnamed.cfg), 'unnamed_pk');
    const keys = declared({ t: declare('keys', { p: integer('p').notNull(), a: integer('a'), b: integer('b'), k: integer('k') }, (t: never) => [primaryKey({ columns: [(t as Record<string, never>).k] })]) });
    // @lesson -- the one form whose default name Drizzle writes otherwise, <table>_<columns>_pk: red with the name read with getName().
    assert.equal(primaryKeyName(keys.cfg), 'keys_pk', 'an unnamed primaryKey({ columns })');
    assert.deepEqual(setNullColumns(keys.cfg, ['p', 'a']), ['a'], 'a strict subset: the nullable one');
    assert.deepEqual(setNullColumns(keys.cfg, ['a', 'b']), ['a', 'b'], 'all of them');
    assert.deepEqual(setNullColumns(keys.cfg, ['p', 'k']), [], 'none: NOT NULL, and a primary-key column');
});

test('the mutual foreign keys are read strictly, and the committed file reads', () => {
    const tables = admit({
        a: declare('a', { id: integer('id').primaryKey(), b: integer('b') }),
        b: declare('b', { id: integer('id').primaryKey(), a: integer('a').notNull() }),
    }).tables;
    const good = { table: 'a', name: 'a_b_fk', columns: ['b'], ref_table: 'b', ref_columns: ['id'], on_delete: 'set null', note: 'n' };
    assert.deepEqual(readDeferred([good], tables).refusals, []);
    const refused = (json: unknown) => readDeferred(json, tables).refusals.length > 0;
    assert.ok(refused({}), 'not an array');
    assert.ok(refused([{ ...good, extra: 1 }]), 'a key it does not know');
    assert.ok(refused([{ ...good, table: 'nowhere' }]), 'a table the schema does not declare');
    assert.ok(refused([{ ...good, columns: ['nothing'] }]), 'a column the table does not have');
    assert.ok(refused([{ ...good, ref_columns: ['id', 'b'] }]), 'lists of unequal length');
    assert.ok(refused([{ ...good, on_delete: 'explode' }]), 'an action Postgres does not have');
    assert.ok(refused([good, good]), 'one name twice');
    assert.ok(refused([{ ...good, table: 'b', columns: ['a'], ref_table: 'a' }]), 'SET NULL over a NOT NULL column');
    const committed = JSON.parse(readFileSync(join(REPO, 'services/core/db/deferred-foreign-keys.json'), 'utf8')) as unknown;
    return import(pathToFileURL(join(REPO, 'services/core/src/schema/index.ts')).href).then((source: Record<string, unknown>) => {
        const read = readDeferred(committed, admit(source).tables);
        assert.deepEqual(read.refusals, []);
        assert.equal(read.keys.length, 9);
    });
});

// ---------------------------------------------------------------------------- the replica and the script

test('the replica of a table is written statement by statement, from the declaration alone', () => {
    const parent = declare('parent', { id: integer('id').primaryKey(), code: text('code').notNull().unique() });
    const child = declare('child', {
        id: integer('id').notNull(), pid: integer('pid').references(() => (parent as unknown as Record<string, never>).id, { onDelete: 'set null' }),
        note: text('note').default(sql`'n/a'`), n: integer('n').notNull().default(3),
    }, (t: never) => {
        const c = t as Record<string, never>;
        const note = t as Record<string, { op(name: string): { desc(): never } }>;
        return [primaryKey({ name: 'child_key', columns: [c.id] }), check('child_n_ck', sql`${c.n} > 0`),
            index('child_note_idx').on(note.note.op('text_pattern_ops').desc()).where(sql`note <> ''`)];
    });
    const { tables, refusals } = admit({ parent, child });
    assert.deepEqual(refusals, []);
    assert.deepEqual(replicaSteps(tables, [], []).map((x) => x.sql), [
        'CREATE TEMP TABLE pg_temp."parent" ("id" integer NOT NULL, "code" text NOT NULL)',
        'ALTER TABLE pg_temp."parent" ADD CONSTRAINT "parent_pk" PRIMARY KEY ("id")',
        'ALTER TABLE pg_temp."parent" ADD CONSTRAINT "parent_code_unique" UNIQUE ("code")',
        'CREATE TEMP TABLE pg_temp."child" ("id" integer NOT NULL, "pid" integer, "note" text, "n" integer NOT NULL)',
        `ALTER TABLE pg_temp."child" ALTER COLUMN "note" SET DEFAULT 'n/a'`,
        'ALTER TABLE pg_temp."child" ALTER COLUMN "n" SET DEFAULT $v0$3$v0$',
        'ALTER TABLE pg_temp."child" ADD CONSTRAINT "child_n_ck" CHECK ("n" > 0)',
        'ALTER TABLE pg_temp."child" ADD CONSTRAINT "child_key" PRIMARY KEY ("id")',
        `CREATE INDEX "child_note_idx" ON pg_temp."child" USING "btree" ("note" text_pattern_ops DESC NULLS LAST) WHERE note <> ''`,
        'ALTER TABLE pg_temp."child" ADD CONSTRAINT "child_pid_parent_id_fk" FOREIGN KEY ("pid") REFERENCES pg_temp."parent" ("id") ON DELETE SET NULL ("pid")',
    ]);
    const deferred = replicaSteps(tables, [{ table: 'parent', name: 'parent_child_fk', columns: ['code'], ref_table: 'child', ref_columns: ['id'], on_delete: 'no action', note: '' }], []);
    assert.equal(deferred.at(-1)?.sql, 'ALTER TABLE pg_temp."parent" ADD CONSTRAINT "parent_child_fk" FOREIGN KEY ("code") REFERENCES pg_temp."child" ("id") DEFERRABLE INITIALLY DEFERRED');
});

test('the script holds the catalog functions as they are, and one transaction per unit, each rolled back', () => {
    const catalog = readFileSync(join(import.meta.dirname, 'oracle-catalog.sql'), 'utf8');
    const units: Unit[] = ['oracle_test', 'oracle_other'].map((schema) => ({
        id: schema, schema, tables: admit({ t: tableIn(schema, 'x', { a: text('a').default("it's $s0$") }) }).tables, refusals: [], deferred: [], functions: [],
    }));
    const text_ = script(units.map(plan), { catalog, initdb: '' });
    assert.ok(text_.includes(catalog), 'the catalog file, verbatim');
    assert.equal(text_.split('\nBEGIN;\n').length - 1, 2);
    assert.equal(text_.split('\nROLLBACK;\n').length - 1, 2);
    assert.ok(!text_.includes('COMMIT'), 'nothing the oracle does is kept');
    assert.ok(text_.includes("$s1$ALTER TABLE pg_temp.\"x\" ALTER COLUMN \"a\" SET DEFAULT $v0$it's $s0$$v0$$s1$"), 'a statement holding a tag is quoted with another');
});

test('only tagged lines are read, and a missing, doubled or broken line is a failure of the oracle, never an exception', () => {
    const read = readOutput([
        'NOTICE:  relation "x" does not exist, skipping',
        'oracle-structure\t\t{"a":1}',
        'psql:<stdin>:3: ERROR:  nope',
        'oracle-installed\tcore\t{"rows":{}}',
        'oracle-installed\tcore\t{"rows":{}}',
        'oracle-replica\tcore\t{"rows":',
    ].join('\n'), [['structure', ''], ['installed', 'core'], ['replica', 'core'], ['values', 'core']]);
    assert.deepEqual(read.values.get('structure\t'), { a: 1 });
    assert.equal(read.failures.length, 3, read.failures.join(' / '));
    assert.ok(read.failures.some((f) => /oracle-installed for core and read 2/.test(f)));
    assert.ok(read.failures.some((f) => /oracle-values for core and read 0/.test(f)));
    assert.ok(read.failures.some((f) => /not one line of JSON/.test(f)));
});

test('a value that holds a line or a paragraph separator is read whole: JSON leaves them raw, and they do not end a line of psql', () => {
    // @lesson -- a line's pattern with no s flag stops its `.` at U+2028 and U+2029, which Postgres's JSON prints raw: a legal default
    // holding one blinds the whole audit.
    const separators = `a${String.fromCharCode(0x2028)}b${String.fromCharCode(0x2029)}c`;
    const read = readOutput(`oracle-values\tcore\t{"v": "${separators}"}\noracle-run\tcore\t[]`, [['values', 'core'], ['run', 'core']]);
    assert.deepEqual(read.failures, []);
    assert.deepEqual(read.values.get('values\tcore'), { v: separators });
    assert.deepEqual(read.values.get('run\tcore'), [], 'the control: the line after it is read too');
});

test("initdb's inventory is printed by catalog and by provider of collation, each by name and in order, with their totals", () => {
    // A run's line names each catalog's count and each provider's, so that two runs' lines differ where their clusters do, rather than by
    // a count of properties apart no log says which.
    const line = inventoryLine({ catalogs: { pg_proc: 3, pg_collation: 4, pg_class: 2 }, collations: { libc: 2, icu: 1, builtin: 1 } });
    assert.equal(line, "initdb's objects here, the 9 the oracle compares with template1, by catalog: pg_class 2, pg_collation 4, pg_proc 3; "
        + 'its 4 collations by provider: builtin 1, icu 1, libc 2');
});

test('dollar quoting moves its tag past every tag the text holds', () => {
    assert.equal(dollar('plain'), '$v0$plain$v0$');
    assert.equal(dollar('$v0$ and $v1$'), '$v2$$v0$ and $v1$$v2$');
});

// --------------------------------------------------------------------------- the comparison, faked

/** A catalog row holding every column the oracle treats, each null, then the values given. */
function row(catalog: string, values: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [column, t] of Object.entries(TREATMENTS[catalog])) if (!(typeof t === 'object' && 'via' in t)) out[column] = null;
    return { ...out, ...values };
}

/** One table of two columns, its row type and nothing else, as oracle_describe would print it, at oids from `base`. */
function described(base: number, notNull: boolean) {
    const o = (n: number) => String(base + n);
    return {
        rows: {
            pg_class: [row('pg_class', { oid: o(1), relname: 't', relkind: 'r', reltype: o(2), reltoastrelid: '0', relnatts: 2, relpersistence: 'p' })],
            pg_attribute: [
                row('pg_attribute', { attrelid: o(1), attnum: 1, attname: 'a', atttypid: '23', attnotnull: notNull }),
                row('pg_attribute', { attrelid: o(1), attnum: 2, attname: 'b', atttypid: '25', attnotnull: false }),
            ],
            pg_type: [row('pg_type', { oid: o(2), typname: 't', typrelid: o(1), typelem: '0', typarray: '0' })],
        },
    };
}

/** psql, answering the oracle's script with what each tag is given; the structure is the oracle's own treatments. */
function fakePsql(installed: unknown, replica: unknown): Psql {
    const columns = Object.fromEntries(Object.entries(TREATMENTS).map(([c, t]) => [c, Object.keys(t).filter((n) => !n.startsWith('oracle_')).map((n) => [n, 'text'])]));
    const structure = {
        columns, settings: { installer: 'postgres', database: 'x' },
        references: [['pg_attribute', 'attrelid', 'pg_class', false], ['pg_attribute', 'atttypid', 'pg_type', false], ['pg_class', 'reltype', 'pg_type', false],
            ['pg_type', 'typrelid', 'pg_class', false]],
    };
    return (_db, _args, input) => {
        const names = input?.includes("'oracle-names'") ? `oracle-names\t\t${JSON.stringify({ 'pg_type 23': 'integer', 'pg_type 25': 'text' })}` : '';
        if (names) return { out: names, code: 0 };
        return {
            code: 0,
            out: [`oracle-structure\t\t${JSON.stringify(structure)}`, `oracle-installed\tu\t${JSON.stringify(installed)}`, 'oracle-run\tu\t[]',
                `oracle-replica\tu\t${JSON.stringify(replica)}`, 'oracle-values\tu\t{}'].join('\n'),
        };
    };
}

const fakeUnit = (): Unit => ({ id: 'u', schema: 'oracle_test', tables: [], refusals: [], deferred: [], functions: [] });

test('rows are compared column by column, and a difference names its row and its column, not an oid', () => {
    const clean = audit(fakePsql(described(1000, false), described(5000, false)), 'x', [fakeUnit()], { catalog: '', initdb: '' });
    assert.deepEqual(clean.findings, []);
    assert.ok(clean.compared > 40, `expected the columns to be compared, got ${clean.compared}`);
    const one = audit(fakePsql(described(1000, true), described(5000, false)), 'x', [fakeUnit()], { catalog: '', initdb: '' });
    assert.deepEqual(one.findings.map(findingId), ['differs | pg_attribute t.1 | attnotnull']);
    // The same difference at other oids is the same finding, word for word: two passes of gate 13 install
    // into two databases, where every oid differs, and must fail alike.
    const again = audit(fakePsql(described(77000, true), described(91000, false)), 'x', [fakeUnit()], { catalog: '', initdb: '' });
    assert.deepEqual(again.findings, one.findings);
});

test('a column the oracle does not treat, or one the query stopped reading, is a failure: the catalog side is closed', () => {
    const extra = described(1000, false);
    (extra.rows.pg_attribute[0] as Record<string, unknown>).attnewthing = true;
    const lacking = described(1000, false);
    for (const r of lacking.rows.pg_attribute) delete (r as Record<string, unknown>).attnotnull;
    const ids = (x: unknown) => audit(fakePsql(x, described(5000, false)), 'x', [fakeUnit()], { catalog: '', initdb: '' }).findings.map((f) => `${f.kind}: ${f.message}`);
    assert.ok(ids(extra).some((f) => /closure: a row of pg_attribute holds attnewthing/.test(f)), ids(extra).join(' / '));
    assert.ok(ids(lacking).some((f) => /closure: a row of pg_attribute lacks attnotnull/.test(f)), ids(lacking).join(' / '));
});

test('a table nothing declares is one finding, not one per column, and a declared one missing likewise', () => {
    const two = described(1000, false);
    two.rows.pg_class.push(row('pg_class', { oid: '1100', relname: 'stray', relkind: 'r', reltype: '0', reltoastrelid: '0', relpersistence: 'p' }));
    two.rows.pg_attribute.push(row('pg_attribute', { attrelid: '1100', attnum: 1, attname: 'x', atttypid: '23' }));
    const extra = audit(fakePsql(two, described(5000, false)), 'x', [fakeUnit()], { catalog: '', initdb: '' });
    assert.deepEqual(extra.findings.map(findingId), ['extra | pg_class stray | row']);
    const missing = audit(fakePsql(described(5000, false), two), 'x', [fakeUnit()], { catalog: '', initdb: '' });
    assert.deepEqual(missing.findings.map(findingId), ['missing | pg_class stray | row']);
});

test("the oracle's own failures are findings: a psql that fails, or output that is not the oracle's", () => {
    const failing: Psql = () => ({ out: 'psql: error: connection refused', code: 2 });
    const f = audit(failing, 'x', [fakeUnit()], { catalog: '', initdb: '' }).findings;
    assert.equal(f.length, 1);
    assert.match(f[0].message, /own SQL failed, so nothing was compared: psql: error: connection refused/);
    const silent: Psql = () => ({ out: '', code: 0 });
    assert.ok(audit(silent, 'x', [fakeUnit()], { catalog: '', initdb: '' }).findings.some((x) => /expected one line oracle-structure/.test(x.message)));
});

test("the oracle's own SQL failing is reported by its error, however much context psql prints after it, and alike from one session to the next", () => {
    // @lesson -- a report of the last lines psql printed keeps the error's context and not the error, and names the session's temporary
    // schema, which differs between gate 13's two passes.
    const failing = (session: number): Psql => () => ({
        code: 3,
        out: ['oracle-structure\t\t{}', 'psql:<stdin>:412: ERROR:  unsupported object class: 3501',
            ...Array.from({ length: 8 }, (_, i) => `CONTEXT:  PL/pgSQL function pg_temp_${session}.oracle_database(oid[],name) line ${30 + i} at SQL statement`)].join('\n'),
    });
    const [one, two] = [3, 4].map((session) => audit(failing(session), 'x', [fakeUnit()], { catalog: '', initdb: '' }).findings);
    assert.equal(one.length, 1);
    assert.match(one[0].message, /own SQL failed, so nothing was compared: psql:<stdin>:412: ERROR: {2}unsupported object class: 3501/);
    assert.doesNotMatch(one[0].message, /pg_temp_[0-9]/);
    assert.deepEqual(two, one);
});

// ------------------------------------------------------------------ the inventory, on a scratch database

test('an object of a class pg_identify_object cannot name, an enum type or a large object, is reported as extra by a name that reads, and is no failure of the oracle', async () => {
    // @lesson -- pg_identify_object raises for an enum's label and for a large object's row: an inventory naming each object by it turns one
    // enum type into "the oracle's own SQL failed", nothing compared; and a large object named by its oid, which differs between gate 13's
    // two passes, makes the gate say that something survived between them.
    const source = await import(pathToFileURL(join(REPO, 'services/core/src/schema/index.ts')).href) as Record<string, unknown>;
    const [unit] = realUnits(source, REPO);
    const s = await createScratchDatabase();
    try {
        // The service's role is the cluster's, and a scratch database comes without it: the policy is read for a
        // role every cluster has. What it says of that role is not what this test is about.
        const policy = { ...unit.policy!, role: 'pg_database_owner' };
        const mutations = [
            "CREATE TYPE public.oracle_probe_mood AS ENUM ('calm', 'stormy')",
            "CREATE TYPE core.oracle_probe_tide AS ENUM ('low', 'high')",
            'SELECT lo_create(4000000)',
            'GRANT SELECT ON LARGE OBJECT 4000000 TO PUBLIC',
            'SELECT lo_create(4242)',
        ];
        const result = audit(makePsql(), s.name, [{ ...unit, policy, mutations }]);
        assert.deepEqual(result.findings.filter((f) => f.kind === 'oracle'), [], 'the oracle failed');
        assert.ok(result.compared > 50000, `expected the install to be compared, got ${result.compared}`);
        const ids = result.findings.map(findingId);
        for (const id of [
            'extra | pg_type public.oracle_probe_mood | database',
            'extra | pg_type oracle_probe_tide | row',
            'extra | pg_largeobject_metadata number 1 in oid order | database',
            'policy | object large object number 1 in oid order | init-privs',
            'policy | initdb object pg_largeobject_metadata 4242 | initdb',
        ]) assert.ok(ids.includes(id), `not reported: ${id}`);
        assert.ok(result.findings.some((f) => f.message === 'the database holds large object number 1 in oid order, which nothing declares'));

        // One large object at another oid in each of two audits, as in two passes of gate 13: the same findings.
        const largeObjects = (oid: number) => audit(makePsql(), s.name, [{ ...unit, policy, mutations: [`SELECT lo_create(${oid})`] }]).findings
            .filter((f) => /large object/.test(`${f.object} ${f.message}`)).map((f) => `${findingId(f)}: ${f.message}`);
        const [first, second] = [4100000, 4200000].map(largeObjects);
        assert.deepEqual(first, ['extra | pg_largeobject_metadata number 1 in oid order | database: the database holds large object number 1 in oid order, which nothing declares']);
        assert.deepEqual(second, first);
    } finally {
        await s.drop();
    }
});

test("the database's settings are compared as the list they are: one setting holding the policy's two, joined by a space, is not the two", () => {
    // @lesson -- settings compared joined by a space, a setting's value holding a space as the search path's does: a database whose one
    // setting is hnsw.iterative_scan holding the policy's two, joined -- pgvector's placeholder takes any value in a session that has not
    // loaded it --, with no search path, passes for the policy's two.
    const policy = POLICY.core.settings;
    const row = (database: string, setconfig: string[]) => ({ oracle_database: database, oracle_role: null, setconfig });
    assert.equal(settingsDisagreement([row('x', [...policy])], 'x', policy), null, "the policy's own settings");
    assert.match(settingsDisagreement([row('x', [policy[0]])], 'x', policy) ?? '', /^the settings are /, 'the search path taken away');
    assert.match(settingsDisagreement([row('x', [policy.join(' ')])], 'x', policy) ?? '', /^the settings are /,
        "one setting holding the policy's two, joined by a space");
    assert.match(settingsDisagreement([row('x', [...policy]), row('y', [...policy])], 'x', policy) ?? '', /^the settings are /,
        "another database's settings beside");
    assert.ok(policy.some((s) => s.includes(' ')), 'a setting of the policy holds a space, the separator the join used');
    // @lesson -- and a row for every role named by the text its message prints passes a role named "(every role)", holding the policy's
    // settings in a database with none of its own.
    assert.match(settingsDisagreement([{ oracle_database: 'x', oracle_role: '(every role)', setconfig: [...policy] }], 'x', policy) ?? '',
        /^the settings are /, 'a role named after the sentinel of the message');
    assert.match(settingsDisagreement([{ oracle_database: '(every database)', oracle_role: null, setconfig: [...policy] }], 'x', policy) ?? '',
        /^the settings are /, 'and a database named after it');
});

test('an object of the unit tied to an extension is reported, as a member or as a dependent; one outside it made to depend on pgvector is extra, and one outside it made a member is extra too, beside pgvector made afresh', async () => {
    // @lesson -- an `ALTER EXTENSION vector ADD FUNCTION` appended to a function's file, which the DDL copies as written, makes an install
    // whose dump holds no such function and, restored, loses the tables whose CHECKs call it; and the row comparison reads no tie to an
    // extension, so the inventory reads the unit's own objects as well.
    const source = await import(pathToFileURL(join(REPO, 'services/core/src/schema/index.ts')).href) as Record<string, unknown>;
    const [unit] = realUnits(source, REPO);
    const s = await createScratchDatabase();
    try {
        const mutations = [
            'ALTER EXTENSION vector ADD FUNCTION core.ascending_set(jsonb)',
            'ALTER EXTENSION vector ADD TABLE core.audit_logs',
            'ALTER INDEX core.api_keys_held_by_idx DEPENDS ON EXTENSION vector',
            "CREATE FUNCTION public.oracle_probe_dependent() RETURNS integer LANGUAGE sql AS 'SELECT 1'",
            'ALTER FUNCTION public.oracle_probe_dependent() DEPENDS ON EXTENSION vector',
            "CREATE FUNCTION public.oracle_probe_member() RETURNS integer LANGUAGE sql AS 'SELECT 1'",
            'ALTER EXTENSION vector ADD FUNCTION public.oracle_probe_member()',
        ];
        const result = audit(makePsql(), s.name, [{ ...unit, policy: { ...unit.policy!, role: 'pg_database_owner' }, mutations }]);
        assert.deepEqual(result.findings.filter((f) => f.kind === 'oracle'), [], 'the oracle failed');
        assert.deepEqual(result.findings.filter((f) => f.property === 'extension-tie').map(findingId).sort(), [
            'policy | pg_class core.api_keys_held_by_idx | extension-tie',
            'policy | pg_class core.audit_logs | extension-tie',
            'policy | pg_proc core.ascending_set(pg_catalog.jsonb) | extension-tie',
            'policy | pg_type core.audit_logs | extension-tie',
            'policy | pg_type core.audit_logs[] | extension-tie',
        ]);
        const messages = result.findings.map((f) => f.message);
        assert.ok(messages.includes("core's function core.ascending_set(pg_catalog.jsonb) is a member of the extension vector, which nothing declares: a dump leaves it out"));
        assert.ok(messages.includes("core's index core.api_keys_held_by_idx depends on the extension vector, which nothing declares: dropping the extension drops it"));
        const ids = result.findings.map(findingId);
        assert.ok(ids.includes('extra | pg_proc public.oracle_probe_dependent() | database'), 'DEPENDS ON EXTENSION outside the unit is no membership, and is extra');
        // @lesson -- a member outside the unit is no membership the live catalog's record explains, ALTER EXTENSION ... ADD writing it:
        // what is attached to pgvector is compared with the extension made afresh now.
        assert.ok(ids.includes('extra | pg_proc public.oracle_probe_member() | database'), 'a member of pgvector outside the unit, which a fresh CREATE EXTENSION does not attach, is extra');
        assert.ok(!ids.some((id) => id.startsWith('extra | ') && / core\.(ascending_set|audit_logs|api_keys_held_by_idx)\b/.test(id)), "the unit's own objects are reported as ties, once");
    } finally {
        await s.drop();
    }
});

test('an extension the oracle cannot make afresh fails the comparison of what is attached to it, by that rule alone, and leaves the install as it was', async () => {
    // @lesson -- the rule that says the oracle could not make pgvector afresh, made to pass, is red here alone. A builtin made a member of
    // pgvector, which ALTER EXTENSION ... ADD accepts, makes DROP EXTENSION fail with 2BP01; nothing else here can. Not among the real
    // schema's mutations, which are applied together: this one turns the comparison off for the rest.
    const source = await import(pathToFileURL(join(REPO, 'services/core/src/schema/index.ts')).href) as Record<string, unknown>;
    const [unit] = realUnits(source, REPO);
    const s = await createScratchDatabase();
    try {
        const policy = { ...unit.policy!, role: 'pg_database_owner' };
        const result = audit(makePsql(), s.name, [{ ...unit, policy, mutations: ['ALTER EXTENSION vector ADD FUNCTION pg_catalog.lower(text)'] }]);
        assert.deepEqual(result.findings.filter((f) => f.kind === 'oracle'), [], 'the oracle failed');
        const afresh = result.findings.filter((f) => f.property === 'extension');
        assert.deepEqual(afresh.map(findingId), ['policy | extension vector made afresh | extension']);
        assert.match(afresh[0].message, /^the oracle could not make the extension vector afresh, to compare what the install attached to it: 2BP01 /);
        const after = audit(makePsql(), s.name, [{ ...unit, policy, mutations: [] }]);
        assert.deepEqual(after.findings.filter((f) => f.property === 'extension'), [], 'pgvector is the one installed, and nothing of the attempt stays');
    } finally {
        await s.drop();
    }
});

test("what is attached to pgvector and differs from the extension made afresh is named by its catalog too: an operator class and its family share a name", async () => {
    // @lesson -- the class and the family of pgvector's HNSW operators for vector, both vector_l2_ops, given another owner, are two findings
    // under one id where the identity alone names them.
    const source = await import(pathToFileURL(join(REPO, 'services/core/src/schema/index.ts')).href) as Record<string, unknown>;
    const [unit] = realUnits(source, REPO);
    const s = await createScratchDatabase();
    try {
        const policy = { ...unit.policy!, role: 'pg_database_owner' };
        const result = audit(makePsql(), s.name, [{ ...unit, policy, mutations: [
            'ALTER OPERATOR CLASS extensions.vector_l2_ops USING hnsw OWNER TO pg_database_owner',
            'ALTER OPERATOR FAMILY extensions.vector_l2_ops USING hnsw OWNER TO pg_database_owner',
        ] }]);
        assert.deepEqual(result.findings.filter((f) => f.kind === 'oracle'), [], 'the oracle failed');
        assert.deepEqual(result.findings.filter((f) => f.property === 'extension-owner').map(findingId).sort(), [
            'policy | object pg_opclass extensions.vector_l2_ops USING hnsw | extension-owner',
            'policy | object pg_opfamily extensions.vector_l2_ops USING hnsw | extension-owner',
        ]);
    } finally {
        await s.drop();
    }
});

test('the kinds whose columns the replica sets to a statistics target of 0 are those the schema samples none of', () => {
    assert.deepEqual([...UNSAMPLED].sort(), [...UNSAMPLED_KINDS].sort());
});

// ----------------------------------------------------------------------------------- the controls

test('each frozen text is the one pinned, and what is frozen of an emission is its statements from the first table on', () => {
    for (const t of frozenTexts()) assert.equal(sha256(readFileSync(join(REPO, CASES_DIR, t.file))), t.sha256, `${t.file} changed: re-prove its provenance before re-pinning it`);
    assert.equal(frozenText('-- head\nCREATE EXTENSION x;\n\nCREATE TABLE "s"."t" (\n-- note\n    "a" text\n);\n'), 'CREATE TABLE "s"."t" (\n    "a" text\n);\n');
    assert.equal(frozenTexts().length, 16);
});

test('every comparison kind is turned red by a control in the gate run, or declared without one, and a declaration nobody needs fails', () => {
    const ids = [...CASES.flatMap((c) => Object.values(c.variants).flatMap((v) => v.expected)),
        ...KITCHEN_MUTATIONS.flatMap((m) => m.expected), ...REAL_MUTATIONS.flatMap((m) => m.expected)];
    const covered = new Set(ids.map((id) => {
        const [kind, object, property] = id.split(' | ');
        return kindOf({ kind, object, property });
    }));
    const kinds = comparisonKinds();
    assert.ok(kinds.length > 200, `expected the kinds to be counted, got ${kinds.length}`);
    assert.deepEqual([...covered].filter((k) => !kinds.includes(k)), [], 'a control expects a kind the oracle does not have');
    assert.deepEqual(kinds.filter((k) => !covered.has(k) && !(k in UNMUTATED)), [], 'a kind no control turns red, and UNMUTATED does not declare');
    assert.deepEqual(Object.keys(UNMUTATED).filter((k) => covered.has(k) || !kinds.includes(k)), [], 'UNMUTATED declares a kind a control covers, or none at all');
    for (const [k, why] of Object.entries(UNMUTATED)) assert.ok(why.length > 60, `${k} has no reason worth reading`);
    for (const m of [...KITCHEN_MUTATIONS, ...REAL_MUTATIONS]) assert.ok(m.expected.length > 0, `the mutation ${m.id} expects nothing`);
    for (const c of CASES) {
        assert.ok(c.variants.broken.expected.length > 0, `${c.id}: the broken variant expects nothing`);
        for (const [variant, v] of Object.entries(c.variants)) if (variant !== 'broken') assert.deepEqual(v.expected, [], `${c.id} ${variant} must be green`);
    }
    assert.ok(Object.keys(OTHER_CATALOGS).length > 20);
});

// --------------------------------------------------------------------------------- independence
// @lesson -- a fixed list of files read with a pattern of one spelling misses a module the oracle imports, and an import written otherwise:
// its modules are found by name and read by the TypeScript parser; the emitter's source and command are names no oracle file may hold; a
// psql meta-command, and a loader by its name as a string too, are refused; links are resolved; each rule is seen at work in the run.
// What it cannot see: the emitter's logic copied into the oracle, and a name or a path built from pieces at run time.

/** The oracle's own modules: the only modules of this repository it may import, and each one is read here. */
const OWN = /^oracle(?:-[a-z]+)?\.ts$/;

/** The oracle's SQL files, read for the same words and for a psql meta-command. */
const OWN_SQL = /^oracle(?:-[a-z]+)?\.sql$/;

/** The Node modules the oracle may import: it reads files, joins paths and hashes, and runs and loads nothing. */
const NODE = ['node:crypto', 'node:fs', 'node:path'];

/**
 * The names that load a module, start a process or compile code where no list of imports sees what, refused as an identifier and as a
 * string, so that a computed member spelling one is refused too: a function's constructor compiles, process.binding starts a process.
 */
const LOADERS = ['require', 'createRequire', 'getBuiltinModule', 'eval', 'Function', 'binding', 'constructor'];

/** What no oracle module or SQL file may name: the emitter's files, its source and its command, its entry points, and Drizzle's own renderer. */
const WORDS = [
    'ddl.sql', 'grants.sql', 'schema/emit', 'emit.ts', 'emit-ddl', 'PgDialect', 'sqlToQuery', 'parseDdl', 'emitDdl', 'emitGrants', 'emittedTables', 'tools/ddl',
];

/** What an oracle module may import: Drizzle, the Node modules above, and its own modules. */
function allowed(specifier: string): boolean {
    return ['drizzle-orm', 'drizzle-orm/pg-core'].includes(specifier) || NODE.includes(specifier)
        || (specifier.startsWith('./') && OWN.test(specifier.slice(2)));
}

/**
 * Every module a source names, however it is written -- an import of any form, a type import, an export from
 * another module, import x = require(), import() in a type -- and every way it loads one at run time that no
 * list of modules sees: an import() call, and a loader of LOADERS named at all, as a name or as a string.
 */
function referencesOf(file: string, text: string): { modules: string[]; loads: string[] } {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const modules: string[] = [];
    const loads: string[] = [];
    const named = (node: ts.Node): void => {
        modules.push(ts.isStringLiteralLike(node) ? node.text : node.getText(source));
    };
    const visit = (node: ts.Node): void => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) named(node.moduleSpecifier);
        else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) named(node.moduleReference.expression);
        else if (ts.isImportTypeNode(node)) named(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument);
        else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) loads.push('import()');
        else if (ts.isIdentifier(node) && LOADERS.includes(node.text)) loads.push(node.text);
        else if (ts.isStringLiteralLike(node) && LOADERS.includes(node.text)) loads.push(`'${node.text}'`);
        ts.forEachChild(node, visit);
    };
    visit(source);
    return { modules, loads };
}

/** A character psql reads as part of a word, so that a dollar sign after it opens no dollar quote. */
const wordChar = (ch: string | undefined): boolean => ch !== undefined && (/[A-Za-z0-9_$]/.test(ch) || ch.charCodeAt(0) >= 0x80);

/** The dollar-quote delimiter that starts at `i`, $tag$ or $$, or undefined. */
function dollarTag(text: string, i: number): string | undefined {
    let j = i + 1;
    while (j < text.length && (/[A-Za-z_]/.test(text[j]) || text.charCodeAt(j) >= 0x80 || (j > i + 1 && /[0-9]/.test(text[j])))) j++;
    return text[j] === '$' ? text.slice(i, j + 1) : undefined;
}

/**
 * The psql meta-commands of a script, each with the rest of its line: every backslash psql reads outside a quoted
 * string, a quoted identifier, a dollar-quoted string and a comment. psql runs one anywhere on a line, after SQL on
 * the same line too, and none inside quotes or a comment.
 */
function metaCommands(text: string): string[] {
    const out: string[] = [];
    let i = 0;
    while (i < text.length) {
        const c = text[i];
        const tag = c === '$' && !wordChar(text[i - 1]) ? dollarTag(text, i) : undefined;
        if (text.startsWith('--', i)) {
            const end = text.indexOf('\n', i);
            i = end < 0 ? text.length : end + 1;
        } else if (text.startsWith('/*', i)) {
            let depth = 0;
            do {
                if (text.startsWith('/*', i)) {
                    depth++;
                    i += 2;
                } else if (text.startsWith('*/', i)) {
                    depth--;
                    i += 2;
                } else i++;
            } while (depth > 0 && i < text.length);
        } else if (c === "'" || c === '"') {
            // An E'...' string escapes a quote with a backslash; any other ends at the next quote, a doubled one read as two.
            const escapes = c === "'" && /[Ee]/.test(text[i - 1] ?? '') && !wordChar(text[i - 2]);
            for (i++; i < text.length && text[i] !== c; i++) if (escapes && text[i] === '\\') i++;
            i++;
        } else if (tag !== undefined) {
            const end = text.indexOf(tag, i + tag.length);
            i = end < 0 ? text.length : end + tag.length;
        } else if (c === '\\') {
            const end = text.indexOf('\n', i);
            out.push(text.slice(i, end < 0 ? text.length : end));
            i = end < 0 ? text.length : end + 1;
        } else i++;
    }
    return out;
}

/** What the oracle's rule refuses of a module's source, one line each. */
function refused(file: string, text: string): string[] {
    const { modules, loads } = referencesOf(file, text);
    return [...modules.filter((m) => !allowed(m)).map((m) => `${file} imports ${m}`),
        ...loads.map((how) => `${file} loads a module at run time (${how}), which no allowlist sees`),
        ...(/\bimport\s*\(/.test(text) ? [`${file} holds import( in its text, for code built at run time to call`] : []),
        ...WORDS.filter((word) => text.includes(word)).map((word) => `${file} names ${word}`)];
}

/** What the rule refuses of an SQL file of the oracle: the same words, and a meta-command, which psql runs. */
function refusedSql(file: string, text: string): string[] {
    return [...WORDS.filter((word) => text.includes(word)).map((word) => `${file} names ${word}`),
        ...metaCommands(text).map((command) => `${file} holds a psql meta-command: ${command}`)];
}

/** The oracle's modules and SQL files in a directory, found by name, with what the rule refuses of them and every module they import. */
function oracleModules(dir: string): { own: string[]; sql: string[]; refusals: string[]; imports: string[] } {
    const names = readdirSync(dir);
    const own = names.filter((file) => OWN.test(file)).sort();
    const sql = names.filter((file) => OWN_SQL.test(file)).sort();
    const refusals: string[] = [];
    const imports: string[] = [];
    for (const file of own) {
        const text = readFileSync(join(dir, file), 'utf8');
        refusals.push(...refused(file, text));
        imports.push(...referencesOf(file, text).modules);
    }
    for (const file of sql) refusals.push(...refusedSql(file, readFileSync(join(dir, file), 'utf8')));
    return { own, sql, refusals, imports };
}

/**
 * Every module of this repository a module reaches through its imports, itself included, transitively, each
 * read by the same parser: what each names, a relative module by its path from `root`, and what it loads. Each
 * path is taken with its links resolved, as Node takes a module's, so a link is seen as the module it points to.
 */
function reached(start: string, root: string): Array<{ file: string; modules: string[]; loads: string[] }> {
    const out: Array<{ file: string; modules: string[]; loads: string[] }> = [];
    const seen = new Set<string>();
    const top = realpathSync(root);
    const real = (p: string) => (existsSync(p) ? realpathSync(p) : p);
    const visit = (file: string): void => {
        if (seen.has(file)) return;
        seen.add(file);
        const { modules, loads } = referencesOf(file, readFileSync(file, 'utf8'));
        const paths = modules.map((m) => (/^\.{1,2}\//.test(m) ? real(resolve(dirname(file), m.replace(/[?#].*$/s, ''))) : undefined));
        out.push({ file: relative(top, file), modules: modules.map((m, i) => (paths[i] === undefined ? m : relative(top, paths[i]!))), loads });
        for (const p of paths) if (p !== undefined && existsSync(p)) visit(p);
    };
    visit(realpathSync(start));
    return out;
}

/** The emitter, by its own paths from the root: a module named emit.ts, every module of tools/ddl/, and its command. */
const EMITTER = /(?:^|\/)emit\.ts$|(?:^|\/)tools\/ddl\/|(?:^|\/)tools\/emit-ddl$/;

/** What the rule refuses of a closure: a module that reaches the emitter, and a module that loads another at run time. */
const closureRefusals = (closure: ReturnType<typeof reached>): string[] => [
    ...closure.flatMap((m) => m.modules.filter((x) => EMITTER.test(x)).map((x) => `${m.file} imports ${x}`)),
    ...closure.filter((m) => m.loads.length > 0).map((m) => `${m.file} loads a module at run time (${m.loads.join(', ')})`),
];

test('the oracle reaches no part of the emitter: it imports Drizzle, three Node modules and its own modules, each found and read, names no emitted file, and hands psql no meta-command', async () => {
    const here = oracleModules(import.meta.dirname);
    assert.deepEqual(['oracle-cases.ts', 'oracle-declared.ts', 'oracle.ts'].filter((file) => !here.own.includes(file)), [], 'a module of the oracle was not found');
    assert.deepEqual(['oracle-catalog.sql', 'oracle-initdb.sql'].filter((file) => !here.sql.includes(file)), [], 'an SQL file of the oracle was not found');
    assert.deepEqual(here.refusals, []);
    assert.ok(here.imports.includes('./oracle-declared.ts') && here.imports.includes('drizzle-orm') && here.imports.includes('node:fs'),
        `the oracle's imports were not read: ${here.imports.join(', ')}`);

    // The frozen texts its controls install through psql, every one of them.
    const frozen = readdirSync(join(REPO, CASES_DIR)).filter((file) => file.endsWith('.sql'));
    assert.equal(frozen.length, frozenTexts().length, `the frozen texts were not all read: ${frozen.join(', ')}`);
    assert.deepEqual(frozen.flatMap((file) => metaCommands(readFileSync(join(REPO, CASES_DIR, file), 'utf8')).map((c) => `${file}: ${c}`)), []);

    // The script of each audit, as it is built for the real schema, for its mutated audit and for every control: the
    // one meta-command it writes itself. Built, not read, so a text made at run time is in it; the words are not
    // looked for there, since it carries the functions' files, whose comments say where the emitter puts each.
    const source = await import(pathToFileURL(join(REPO, 'services/core/src/schema/index.ts')).href) as Record<string, unknown>;
    const real = realUnits(source, REPO);
    const units = [...real, ...real.map((u) => ({ ...u, mutations: REAL_MUTATIONS.flatMap((m) => m.statements) })), ...controlUnits().map((c) => c.unit)];
    assert.ok(units.length > 15, `expected the controls' units too, got ${units.length}`);
    const sql = oracleSql();
    for (const u of units) assert.deepEqual(metaCommands(script([plan(u)], sql)), ['\\set ON_ERROR_STOP on'], `the script of ${u.id}`);
    // The control: a meta-command the catalog file would carry is in the script, and is seen there.
    assert.deepEqual(metaCommands(script([plan(real[0])], { ...sql, catalog: `${sql.catalog}\nSELECT 1; \\! ./tools/emit-ddl\n` })),
        ['\\set ON_ERROR_STOP on', '\\! ./tools/emit-ddl']);
});

test('every spelling that reaches the emitter is refused, in a module or an SQL file the oracle has today or one it is given tomorrow; its own forms are not', () => {
    const emit = '../../services/core/src/schema/emit.ts';
    for (const spelling of [
        `import { VALUE_DEFAULT_TYPES } from '${emit}';`,
        `import { VALUE_DEFAULT_TYPES } from '${emit}'; // its list`,
        `import { VALUE_DEFAULT_TYPES } from "${emit}";`,
        `import { VALUE_DEFAULT_TYPES } from '${emit}'\n`,
        `import {\n    VALUE_DEFAULT_TYPES, // the emitter's list\n} from '${emit}';`,
        `import type { Table } from '${emit}';`,
        `import '${emit}';`,
        `export { VALUE_DEFAULT_TYPES } from '${emit}';`,
        `export * from '${emit}';`,
        `import emitter = require('${emit}');`,
        `type Emitter = typeof import('${emit}');`,
        `type Emitter = typeof import /* the emitter */ ('${emit}');`,
        `const emitter = await import('${emit}');`,
        `import * as loader from 'node:module';`,
        `const emitter = createRequire(import.meta.url)('${emit}');`,
        `const loader = process.getBuiltinModule('node:module');`,
        `import { admit } from './oracle-declared.ts/../${emit}';`,
        `const emitter = await eval("imp" + "ort('${emit}')");`,
        `const load = new Function('p', 'return imp' + 'ort(p)');`,
        `const text = "await import('${emit}')";`,
        `import { execFileSync } from 'node:child_process';`,
        `import { Worker } from 'node:worker_threads';`,
        `import { runInThisContext } from 'node:vm';`,
        `import { readFileSync } from 'node:fs/promises';`,
        `const ddl = 'services/core/db/ddl.sql';`,
        `const source = readFileSync(join(import.meta.dirname, '${emit}'), 'utf8');`,
        `const source = readFileSync(join(import.meta.dirname, '../../services/core/src/schema', 'emit.ts'), 'utf8');`,
        `const command = join(import.meta.dirname, '../emit-ddl');`,
        `const spawn = process.binding('spawn_sync');`,
        `const AsyncFunction = (async () => {}).constructor;`,
        `const run = (globalThis as Record<string, (code: string) => unknown>)['eval'];`,
        `const nodeModule = (process as unknown as Record<string, (id: string) => unknown>)['getBuiltinModule']('node:module');`,
    ]) assert.notDeepEqual(refused('probe.ts', spelling), [], `not refused: ${spelling}`);
    assert.deepEqual(refused('probe.ts', `import { sql } from "drizzle-orm"\nimport type { Step } from './oracle-declared.ts'; // its own\nexport { audit } from './oracle.ts';\nimport { createHash } from 'node:crypto'\n`), []);

    // psql runs a meta-command anywhere on a line, and none inside quotes or a comment; a dollar sign inside a word opens no quote.
    assert.deepEqual(metaCommands([
        'SELECT 1; \\! echo after-sql', '  \\i elsewhere.sql', '-- \\! in a comment', '/* \\! in /* a nested */ comment */ SELECT 2;',
        "SELECT $q$ \\! dollar-quoted $q$, $$ \\! $$, 'a \\! string', E'it\\'s \\! escaped', \"a \\! name\";", 'SELECT x$y$ FROM t; \\o out',
    ].join('\n')), ['\\! echo after-sql', '\\i elsewhere.sql', '\\o out']);

    // A module or an SQL file of the oracle that does not exist yet is found by its name and read; one under another name cannot be imported.
    const dir = mkdtempSync(join(tmpdir(), 'oracle-modules-'));
    try {
        writeFileSync(join(dir, 'oracle.ts'), "import { RENDER } from './oracle-render.ts';\nimport { other } from './oracle-render2.ts';\nexport const x = [RENDER, other];\n");
        writeFileSync(join(dir, 'oracle-render.ts'), `import { emitDdl } from '${emit}';\nexport const RENDER = emitDdl;\n`);
        writeFileSync(join(dir, 'oracle-render2.ts'), 'export const other = 1;\n');
        writeFileSync(join(dir, 'oracle-expected.sql'), '-- the expectations, read from services/core/db/ddl.sql\nSELECT 1;\n');
        writeFileSync(join(dir, 'oracle-shell.sql'), "SELECT 1; \\! echo planted\n-- \\! a comment runs nothing\nSELECT '\\! nor does a string';\n");
        const tomorrow = oracleModules(dir);
        assert.deepEqual(tomorrow.own, ['oracle-render.ts', 'oracle.ts']);
        assert.deepEqual(tomorrow.sql, ['oracle-expected.sql', 'oracle-shell.sql']);
        assert.deepEqual(tomorrow.refusals, [
            'oracle-render.ts imports ../../services/core/src/schema/emit.ts', 'oracle-render.ts names schema/emit', 'oracle-render.ts names emit.ts',
            'oracle-render.ts names emitDdl', 'oracle.ts imports ./oracle-render2.ts', 'oracle-expected.sql names ddl.sql',
            'oracle-shell.sql holds a psql meta-command: \\! echo planted',
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("gate 13's runner and the schema's entry point it hands the oracle reach no part of the emitter, through any module between or any link, and load nothing at run time but that entry point", () => {
    const gate = reached(join(import.meta.dirname, 'check.ts'), REPO);
    assert.ok(gate.some((m) => m.file === 'tools/db/oracle.ts'), `gate 13's imports were not followed: ${gate.map((m) => m.file).join(', ')}`);
    assert.deepEqual(closureRefusals(gate), ['tools/db/check.ts loads a module at run time (import())'], 'gate 13 reaches the emitter, or loads more than the entry point');
    assert.match(readFileSync(join(import.meta.dirname, 'check.ts'), 'utf8'), /import\(pathToFileURL\(join\(repo, 'services\/core\/src\/schema\/index\.ts'\)\)\.href\)/);
    const schema = reached(join(REPO, 'services/core/src/schema/index.ts'), REPO);
    assert.ok(schema.some((m) => m.file === 'services/core/src/schema/core-hierarchy.ts'), `the schema's modules were not followed: ${schema.map((m) => m.file).join(', ')}`);
    assert.deepEqual(closureRefusals(schema), [], "the schema's entry point reaches the emitter, or one of its modules loads another at run time");
    // The service's statements, which gate 13 starts in a process of its own rather than importing them, so the walk
    // above does not meet them: the product's client and repositories, reaching no part of the emitter either. The
    // rule on loading at run time is the oracle's and the runner's, whose verdicts compare with the declaration: the
    // run compares nothing with it, and the product it reaches names words the rule reads as a loader -- the kernel
    // keeps 'constructor' among the keys it refuses (packages/kernel-authorization/src/groundingBody.ts).
    const service = reached(join(import.meta.dirname, 'service-role.ts'), REPO);
    assert.ok(service.some((m) => m.file === 'packages/db/src/index.ts') && service.some((m) => m.file === 'services/core/src/repositories/storeReads.ts'),
        `the service's run's imports were not followed: ${service.map((m) => m.file).join(', ')}`);
    assert.deepEqual(closureRefusals(service).filter((r) => !r.includes(' loads a module at run time ')), [], "the service's run reaches the emitter");
    assert.match(readFileSync(join(import.meta.dirname, 'check.ts'), 'utf8'), /join\(import\.meta\.dirname, 'service-role\.ts'\)/, 'gate 13 starts that module, and no other');

    // The control, each rule at work: a module between that re-exports the emitter, a link with a neutral name to it, a
    // module of tools/ddl/, the emitter's command, a module that loads another at run time; and a module whose name
    // holds the word, which is no emitter.
    const dir = mkdtempSync(join(tmpdir(), 'oracle-closure-'));
    try {
        mkdirSync(join(dir, 'schema'));
        writeFileSync(join(dir, 'schema', 'emit.ts'), 'export const VALUE_DEFAULT_TYPES = [];\n');
        writeFileSync(join(dir, 'gate.ts'), [
            "import { scrub } from './between.ts?fresh';", "import { render } from './render.ts';", "import { tidy } from './tools/ddl/tidy.ts';",
            "import './tools/emit-ddl';", "import { load } from './loader.ts';", "import { fees } from './remittances.ts';",
            'export const x = [scrub, render, tidy, load, fees];', '',
        ].join('\n'));
        writeFileSync(join(dir, 'between.ts'), "export const scrub = 1;\nexport { VALUE_DEFAULT_TYPES } from './schema/emit.ts';\n");
        symlinkSync(join('schema', 'emit.ts'), join(dir, 'render.ts'));
        writeFileSync(join(dir, 'loader.ts'), 'export const load = (p: string) => import(p);\n');
        writeFileSync(join(dir, 'remittances.ts'), 'export const fees = 0;\n');
        assert.deepEqual(closureRefusals(reached(join(dir, 'gate.ts'), dir)), [
            'gate.ts imports schema/emit.ts', 'gate.ts imports tools/ddl/tidy.ts', 'gate.ts imports tools/emit-ddl', 'between.ts imports schema/emit.ts',
            'loader.ts loads a module at run time (import())',
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
