// The oracle's positive controls, run in the same gate-13 run as its audit of the schema (tools/db/check.ts). THE CASES: each known defect of
// an emitter is frozen as the DDL text it makes of a small declaration (oracle-cases/, each pinned by its SHA-256), beside a control written
// right and, where the declaration can be right, that declaration over a correct text: a red for the right reason, and not for any.
// A text is made again as frozenText() of its emitter's emission of its declaration (DECLARATIONS) built in caseSchema(). THE BATTERY: every
// comparison kind has a mutation that turns it red, on a kitchen sink that holds one of every admitted feature, each under its own savepoint, or,
// for what only the real schema has, in the real schema's own rolled-back transaction, after its audit; a kind none reaches is declared in
// UNMUTATED with its reason, and oracle.test.ts counts them. THE TABLES ARE DATA: a literal `.table("name", ...)` is a table of the schema to
// every gate that reads the index (tools/indexer/tables.ts), so each declaration is a function of the schema it is built in, which makes its
// table at run time.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import {
    check, foreignKey, index, integer, jsonb, numeric, pgSchema, primaryKey, text, unique, uniqueIndex, varchar,
} from 'drizzle-orm/pg-core';
import { admit, type Declared } from './oracle-declared.ts';
import { OWN_PATH, audit, comparisonKinds, findingId, inventoryLine, kindOf, realUnits, type Finding, type Psql, type Unit } from './oracle.ts';

/** The table every regression case declares, in a schema of its own per case and variant. */
const CASE_TABLE = 'oracle_case';

/** The schema of a case variant: oracle_<case>_<variant>. */
export const caseSchema = (id: string, variant: string): string => `oracle_${id}_${variant}`;

/** A declaration of a case, for the schema it is built in: the entry point a unit of it reads. */
type Declaration = (schema: string) => Record<string, unknown>;

const lostUnique: Declaration = (s) => ({ t: pgSchema(s).table(CASE_TABLE, { value: text('value').unique() }) });
const keptUnique: Declaration = (s) => ({ t: pgSchema(s).table(CASE_TABLE, { value: text('value') }, (t) => [unique('oracle_case_value_unique').on(t.value)]) });
const boundValue: Declaration = (s) => ({ t: pgSchema(s).table(CASE_TABLE, { value: text('value') }, () => [check('case_check', sql`value <> '${'blocked'}'`)]) });
const writtenValue: Declaration = (s) => ({ t: pgSchema(s).table(CASE_TABLE, { value: text('value') }, () => [check('case_check', sql`value <> 'blocked'`)]) });
const undefinedValue: Declaration = (s) => ({ t: pgSchema(s).table(CASE_TABLE, { value: text('value') }, () => [check('case_check', sql`value <> '${undefined}'`)]) });
const emptyValue: Declaration = (s) => ({ t: pgSchema(s).table(CASE_TABLE, { value: text('value') }, () => [check('case_check', sql`value <> ''`)]) });

/** Literals that hold a qualifier, in each place an expression is written: a CHECK, an SQL default, an index's key and its predicate. */
const qualifiedLiterals = (qualifier: (s: string) => [string, string]): Declaration => (s) => {
    const [full, short] = qualifier(s);
    return {
        t: pgSchema(s).table(CASE_TABLE, {
            value: text('value').notNull(),
            note: text('note').default(sql.raw(`'${full}kept, ${short}kept'`)),
        }, (t) => [
            check('oracle_case_value_chk', sql`${t.value} <> ${sql.raw(`'${full}forbidden'`)} AND value <> ${sql.raw(`'${short}forbidden'`)}`),
            index('oracle_case_key_idx').on(sql`(${t.value} || ${sql.raw(`'${full}'`)} || ${sql.raw(`'${short}'`)})`),
            uniqueIndex('oracle_case_value_uq').on(t.value).where(sql`${t.value} <> ${sql.raw(`'${full}twice'`)} AND ${t.value} <> ${sql.raw(`'${short}twice'`)}`),
        ]),
    };
};
const literalsOfTheTable = qualifiedLiterals((s) => [`"${s}"."${CASE_TABLE}".`, `"${CASE_TABLE}".`]);
const literalsOfAnother = qualifiedLiterals(() => ['"elsewhere"."other".', '"elsewhere".']);

const jsonString: Declaration = (s) => ({ t: pgSchema(s).table(CASE_TABLE, { value: jsonb('value').default('"x"') }) });
const valueAndSqlDefaults: Declaration = (s) => ({
    t: pgSchema(s).table(CASE_TABLE, { value: text('value').default('x'), doc: jsonb('doc').default(sql`'"x"'::jsonb`) }),
});

const notNormalizing: Declaration = (s) => ({
    t: pgSchema(s).table(CASE_TABLE, { value: text('value') }, () => [check('oracle_case_gt_chk', sql`value > 1`), check('oracle_case_lt_chk', sql`value < 2`)]),
});
const normalizing: Declaration = (s) => ({
    t: pgSchema(s).table(CASE_TABLE, { value: text('value') }, () => [check('oracle_case_gt_chk', sql`value > '1'`), check('oracle_case_lt_chk', sql`value < '2'`)]),
});

/** The kitchen sink: one of every feature the oracle admits, in a schema of its own, for the battery to mutate. */
export const KITCHEN = 'oracle_kitchen';
const KS = { parent: 'ks_parent', child: 'ks_child', pair: 'ks_pair', ref: 'ks_ref', flat: 'ks_flat', lex: 'ks_lex', gen: 'ks_gen' };
export const kitchen: Declaration = (s) => {
    const schema = pgSchema(s);
    const parent = schema.table(KS.parent, {
        id: integer('id').primaryKey(),
        code: text('code').notNull().unique(),
        label: varchar('label', { length: 20 }).default('x'),
        payload: text('payload'),
    }).enableRLS();
    const child = schema.table(KS.child, {
        id: integer('id').notNull(),
        parentId: integer('parent_id').references(() => parent.id, { onDelete: 'set null' }),
        parentCode: text('parent_code'),
        note: text('note').default(sql`'n/a'`),
        amount: numeric('amount', { precision: 10, scale: 2 }).notNull().default('1.50'),
        tags: text('tags').array().default(sql`'{}'::text[]`),
    }, (t) => [
        primaryKey({ name: 'ks_child_pkey', columns: [t.id] }),
        check('ks_child_amount_chk', sql`${t.amount} >= 0`),
        foreignKey({ name: 'ks_child_code_fk', columns: [t.parentCode], foreignColumns: [parent.code] }).onDelete('cascade').onUpdate('cascade'),
        unique('ks_child_pair_uq').on(t.parentId, t.note).nullsNotDistinct(),
        index('ks_child_note_idx').on(t.note),
        index('ks_child_code_idx').on(t.parentCode.op('text_pattern_ops').desc()),
        index('ks_child_lower_idx').on(sql`lower(${t.note})`),
        uniqueIndex('ks_child_amount_uq').on(t.amount).where(sql`${t.amount} > 100`),
    ]);
    const pair = schema.table(KS.pair, { a: integer('a'), b: integer('b') }, (t) => [primaryKey({ columns: [t.a, t.b] })]);
    const ref = schema.table(KS.ref, { a: integer('a').notNull(), b: integer('b'), doc: jsonb('doc') }, (t) => [
        foreignKey({ name: 'ks_ref_pair_fk', columns: [t.a, t.b], foreignColumns: [pair.a, pair.b] }).onDelete('set null'),
        index('ks_ref_doc_gin').using('gin', t.doc),
        index('ks_ref_a_idx').on(t.a),
    ]);
    // Two tables of one shape, the second partitioned (PARTITIONED_BY): what a partitioning's row of pg_partitioned_table compares.
    const flat = schema.table(KS.flat, { k: text('k').notNull(), j: text('j').notNull() }, (t) => [primaryKey({ name: 'ks_flat_pk', columns: [t.k, t.j] })]);
    const lex = schema.table(KS.lex, { k: text('k').notNull(), j: text('j').notNull() }, (t) => [primaryKey({ name: 'ks_lex_pk', columns: [t.k, t.j] })]);
    // A stored generated column: what its pg_attrdef row, its expression, compares.
    const gen = schema.table(KS.gen, { a: text('a').notNull(), g: text('g').notNull().generatedAlwaysAs(sql`md5(a)`) });
    return { parent, child, pair, ref, flat, lex, gen, PARTITIONED_BY: { [KS.lex]: 'LIST (k)' } };
};

/** The declarations of the cases, by name, for the provenance of their texts to re-run an emitter on. */
export const DECLARATIONS: Readonly<Record<string, Declaration>> = {
    lostUnique, keptUnique, boundValue, writtenValue, undefinedValue, emptyValue, literalsOfTheTable, literalsOfAnother, jsonString,
    valueAndSqlDefaults, notNormalizing, normalizing, kitchen,
};

/**
 * What is frozen of an emission: its statements from the first CREATE TABLE on, without its comment lines, which point into documents
 * that move. The preamble before -- the extension, the schema, the database setting, the functions -- is every emission's, and so is
 * the path it leaves its session on, after its last statement.
 */
export function frozenText(emission: string): string {
    const lines = emission.split('\n');
    const first = lines.findIndex((l) => l.startsWith('CREATE TABLE '));
    if (first < 0) throw new Error('an emission with no CREATE TABLE');
    return lines.slice(first).filter((l) => !l.startsWith('--') && !l.startsWith('SET search_path TO ')).join('\n');
}

/** A variant of a case: the declaration it audits, the frozen text installed for it, and the findings it must produce. */
export type CaseVariant = { declaration: Declaration; file: string; sha256: string; expected: string[] };

/** A known defect of the emitter, with the commit of the emitter that wrote its broken text. */
export type Case = { id: string; defect: string; emitter: string; variants: Record<string, CaseVariant> };

export const CASES_DIR = 'tools/db/oracle-cases';

const variant = (declaration: Declaration, file: string, sha256: string, expected: string[]): CaseVariant => ({ declaration, file, sha256, expected });

export const CASES: readonly Case[] = [
    {
        id: 'r1', defect: "a column's own .unique() dropped", emitter: '289e95f',
        variants: {
            broken: variant(lostUnique, 'r1.broken.sql', 'd1d2553525766e7fd6d16e3527041837528c84db48418ea2ce969369a36d292a', [
                'missing | pg_constraint oracle_case / oracle_case_value_unique | row', 'differs | pg_class oracle_case | relhasindex',
            ]),
            control: variant(keptUnique, 'r1.control.sql', 'a30ab191b80996623f5ed07c5739040b67e7a0f4c1661101ca0633b2aa83a393', []),
            declared: variant(lostUnique, 'r1.declared.sql', '4f3dee87f1ecb5b11b3811d9e73d278f21296d7323a88e8f5c3bdfd4f7be4ed0', []),
        },
    },
    {
        id: 'r2', defect: "a value interpolated into a CHECK, written as '$1'", emitter: '9b5651a',
        variants: {
            broken: variant(boundValue, 'r2.broken.sql', 'c36182b3d2c5fefb73e90b4c2a5f9ab78bdf1c6a6ec5e5d735e4ee9b19aacdd1', ['refused | oracle_r2_broken.oracle_case | check case_check']),
            control: variant(writtenValue, 'r2.control.sql', '4c0243d322086b6a647b4e19b75180055fd81c40ddef93a6c98d28c06ee3e221', []),
        },
    },
    {
        id: 'r3', defect: 'undefined interpolated into a CHECK, written as nothing', emitter: '9542df0',
        variants: {
            broken: variant(undefinedValue, 'r3.broken.sql', '71effa0b062b7a14b44adac1a5a8fc839e3e07bf071dcfd84fc3e7c0503444fc', ['refused | oracle_r3_broken.oracle_case | check case_check']),
            control: variant(emptyValue, 'r3.control.sql', '58e000495a52bf85fa43167b797e94a6b99885e676bab518f0965c3c69d87d4b', []),
        },
    },
    {
        id: 'r11_1', defect: "render() took the table's qualifier out of every literal: a CHECK, an SQL default, an index key and a predicate", emitter: 'a8d2e40',
        variants: {
            broken: variant(literalsOfTheTable, 'r11_1.broken.sql', '54e81cad9713f54a570d80d12f08cff3eb0b57d331bfc9920e9d151c8f0e890c', [
                'differs | pg_constraint oracle_case / oracle_case_value_chk | oracle_def', 'differs | pg_attrdef oracle_case.2 | oracle_def',
                'differs | pg_index oracle_case_key_idx | oracle_keys', 'differs | pg_index oracle_case_value_uq | oracle_predicate',
            ]),
            control: variant(literalsOfAnother, 'r11_1.control.sql', 'c1b7df79515b6b46f528408ef4a0409c809bfe0202932f193d2304a69f5488aa', []),
            declared: variant(literalsOfTheTable, 'r11_1.declared.sql', 'c6f2dd1f7d5480ed262eed3b95e6d12a412fab0c8ff5547ae8541fc3e387673f', []),
        },
    },
    {
        id: 'r11_2', defect: 'a JSON string default quoted as the JavaScript string, so the database stores another JSON string', emitter: 'a8d2e40',
        variants: {
            broken: variant(jsonString, 'r11_2.broken.sql', '39a58e604154f4363d41ce5292ebd661ed20ab7e91de3238e895fe860b6fe161', ['differs | pg_attrdef oracle_case.value | value']),
            control: variant(valueAndSqlDefaults, 'r11_2.control.sql', '936668efba79c981a2e1b159c3076d53a60d0304b56a682da165d17160b4966b', []),
            declared: variant(jsonString, 'r11_2.declared.sql', '0faa0b15214c48893969e45d04c642386cb7a6e75d59f2d8bfa54d8d13f5ac85', []),
        },
    },
    {
        id: 'fail', defect: "the oracle's own failure path: two declarations that do not normalize, each reported with its SQLSTATE", emitter: 'written by hand',
        variants: {
            broken: variant(notNormalizing, 'fail.broken.sql', '5a1f023767364df1d4c08497df0265c4ed6c4596b060c43d259176ca48e0862e', [
                'does-not-normalize | oracle_fail_broken.oracle_case | check oracle_case_gt_chk (42883)',
                'does-not-normalize | oracle_fail_broken.oracle_case | check oracle_case_lt_chk (42883)',
            ]),
            control: variant(normalizing, 'fail.control.sql', '1fe7600d36c55303d1d49ee583efd64463b8e4e02147b89f67c4806ac0f81947', []),
        },
    },
];

/** One mutation of the battery: what it changes, the statements, and exactly the findings it must produce. */
export type Mutation = { id: string; statements: string[]; expected: string[] };

export const KITCHEN_FILE = { file: 'kitchen.sql', sha256: '2a25c28e842c7620b13043f14a50a2982ca9f6b40fe929d28d6d25baf6a95e8b' };
/** The kitchen sink's mutations, each applied alone under a savepoint. `K` is its schema, quoted in each statement. */
const K = 'oracle_kitchen';
/** The insert-check trigger of ks_child_code_fk on ks_child, by what keys it. */
const RI = `tgrelid = '${K}.ks_child'::regclass AND tgfoid = 'pg_catalog."RI_FKey_check_ins"'::regproc`
    + ` AND tgconstraint = (SELECT oid FROM pg_constraint WHERE conname = 'ks_child_code_fk' AND connamespace = '${K}'::regnamespace)`;
const CON = (name: string) => `conname = '${name}' AND connamespace = '${K}'::regnamespace`;
const ATT = (table: string, column: string) => `attrelid = '${K}.${table}'::regclass AND attname = '${column}'`;
const ASIDE = 'CREATE SCHEMA oracle_aside';
/** ks_lex made again, its partitioning written after: the same columns and key as declared. */
const LEX = `CREATE TABLE ${K}.ks_lex (k text NOT NULL, j text NOT NULL, CONSTRAINT ks_lex_pk PRIMARY KEY (k, j))`;
/** ... with no key, which an expression of the partitioning cannot hold. */
const LEX_NO_KEY = `CREATE TABLE ${K}.ks_lex (k text NOT NULL, j text NOT NULL)`;
const m = (id: string, statements: string[], expected: string[] = []): Mutation => ({ id, statements, expected });

export const KITCHEN_MUTATIONS: readonly Mutation[] = [
    // pg_class: a relation's own row.
    m('reltype, set in the catalog', [`UPDATE pg_class SET reltype = '${K}.ks_pair'::regtype WHERE oid = '${K}.ks_ref'::regclass`], [
        'differs | pg_class ks_ref | reltype',
    ]),
    m('reloftype', [ASIDE, 'CREATE TYPE oracle_aside.pair_t AS (a integer, b integer)', `ALTER TABLE ${K}.ks_pair OF oracle_aside.pair_t`], [
        'differs | pg_class ks_pair | reloftype',
    ]),
    m('relowner', ['CREATE ROLE oracle_battery_role', `ALTER TABLE ${K}.ks_pair OWNER TO oracle_battery_role`], [
        'differs | pg_class ks_pair | relowner',
        'differs | pg_class ks_pair_pk | relowner',
        'differs | pg_type _ks_pair | typowner',
        'differs | pg_type ks_pair | typowner',
    ]),
    m('relam', ['CREATE ACCESS METHOD oracle_heap TYPE TABLE HANDLER heap_tableam_handler', `ALTER TABLE ${K}.ks_pair SET ACCESS METHOD oracle_heap`], [
        'differs | pg_class ks_pair | relam',
    ]),
    m('reltablespace, set in the catalog', [`UPDATE pg_class SET reltablespace = (SELECT oid FROM pg_tablespace WHERE spcname = 'pg_default') WHERE oid = '${K}.ks_pair'::regclass`], [
        'differs | pg_class ks_pair | reltablespace',
    ]),
    m('reltoastrelid, set in the catalog', [`UPDATE pg_class SET reltoastrelid = 0 WHERE oid = '${K}.ks_ref'::regclass`], [
        'differs | pg_class ks_ref | reltoastrelid',
        'missing | pg_class toast of ks_ref | row',
    ]),
    m('relhasindex, set in the catalog', [`UPDATE pg_class SET relhasindex = false WHERE oid = '${K}.ks_pair'::regclass`], [
        'differs | pg_class ks_pair | relhasindex',
    ]),
    m('relisshared, set in the catalog', [`UPDATE pg_class SET relisshared = true WHERE oid = '${K}.ks_pair'::regclass`], [
        'differs | pg_class ks_pair | relisshared',
    ]),
    m('relpersistence', [`ALTER TABLE ${K}.ks_ref SET UNLOGGED`], [
        'differs | pg_class ks_ref | relpersistence',
        'differs | pg_class ks_ref_a_idx | relpersistence',
        'differs | pg_class ks_ref_doc_gin | relpersistence',
        'differs | pg_class toast index of ks_ref | relpersistence',
        'differs | pg_class toast of ks_ref | relpersistence',
    ]),
    m('relkind, set in the catalog', [`UPDATE pg_class SET relkind = 'f' WHERE oid = '${K}.ks_pair'::regclass`], [
        'differs | pg_class ks_pair | relkind',
    ]),
    m('relnatts: a column added', [`ALTER TABLE ${K}.ks_pair ADD COLUMN c integer`], [
        'differs | pg_class ks_pair | relnatts',
        'extra | pg_attribute ks_pair.3 | row',
    ]),
    m('relchecks: a CHECK added', [`ALTER TABLE ${K}.ks_pair ADD CONSTRAINT ks_pair_extra_chk CHECK (a > 0)`], [
        'differs | pg_class ks_pair | relchecks',
        'extra | pg_constraint ks_pair / ks_pair_extra_chk | row',
    ]),
    m('relhasrules: a rule added', [`CREATE RULE ks_pair_rule AS ON INSERT TO ${K}.ks_pair DO ALSO NOTIFY oracle_battery`], [
        'differs | pg_class ks_pair | relhasrules',
        'extra | pg_rewrite ks_pair_rule on oracle_kitchen.ks_pair | row',
    ]),
    m('relhastriggers, set in the catalog', [`UPDATE pg_class SET relhastriggers = false WHERE oid = '${K}.ks_pair'::regclass`], [
        'differs | pg_class ks_pair | relhastriggers',
    ]),
    m('relhassubclass: a child table elsewhere', [ASIDE, `CREATE TABLE oracle_aside.sub () INHERITS (${K}.ks_pair)`], [
        'differs | pg_class ks_pair | oracle_hassubclass',
        'extra | pg_inherits inhparent oracle_kitchen.ks_pair, inhrelid oracle_aside.sub | row',
    ]),
    m('relrowsecurity', [`ALTER TABLE ${K}.ks_pair ENABLE ROW LEVEL SECURITY`], [
        'differs | pg_class ks_pair | relrowsecurity',
    ]),
    m('relforcerowsecurity', [`ALTER TABLE ${K}.ks_parent FORCE ROW LEVEL SECURITY`], [
        'differs | pg_class ks_parent | relforcerowsecurity',
    ]),
    m('relispopulated, set in the catalog', [`UPDATE pg_class SET relispopulated = false WHERE oid = '${K}.ks_pair'::regclass`], [
        'differs | pg_class ks_pair | relispopulated',
    ]),
    m('relreplident', [`ALTER TABLE ${K}.ks_pair REPLICA IDENTITY FULL`], [
        'differs | pg_class ks_pair | relreplident',
    ]),
    m('relispartition: attached to a partitioned table elsewhere', [ASIDE,
        'CREATE TABLE oracle_aside.parted (a integer NOT NULL, b integer NOT NULL) PARTITION BY LIST (a)',
        `ALTER TABLE oracle_aside.parted ATTACH PARTITION ${K}.ks_pair FOR VALUES IN (1)`], [
        'differs | pg_attribute ks_pair.1 | attinhcount',
        'differs | pg_attribute ks_pair.1 | attislocal',
        'differs | pg_attribute ks_pair.2 | attinhcount',
        'differs | pg_attribute ks_pair.2 | attislocal',
        'differs | pg_class ks_pair | oracle_partbound',
        'differs | pg_class ks_pair | relispartition',
        'extra | pg_inherits inhparent oracle_aside.parted, inhrelid oracle_kitchen.ks_pair | row',
    ]),
    m('relrewrite, set in the catalog', [`UPDATE pg_class SET relrewrite = '${K}.ks_ref'::regclass WHERE oid = '${K}.ks_pair'::regclass`], [
        'differs | pg_class ks_pair | relrewrite',
    ]),
    m('reloptions', [`ALTER TABLE ${K}.ks_pair SET (fillfactor = 50)`], [
        'differs | pg_class ks_pair | reloptions',
    ]),
    m('a TOAST relation given an option', [`ALTER TABLE ${K}.ks_parent SET (toast.autovacuum_enabled = false)`], [
        'differs | pg_class toast of ks_parent | reloptions',
    ]),
    // pg_attribute: a column.
    m('attname', [`ALTER TABLE ${K}.ks_pair RENAME COLUMN b TO bb`], [
        'differs | pg_attribute ks_pair.2 | attname',
        'differs | pg_constraint ks_pair / ks_pair_pk | oracle_def',
        'differs | pg_index ks_pair_pk | oracle_keys',
    ]),
    m('atttypid, attlen, attbyval, attalign, attstorage, attcollation', [`ALTER TABLE ${K}.ks_parent ALTER COLUMN payload TYPE bigint USING NULL`], [
        'differs | pg_attribute ks_parent.4 | attalign',
        'differs | pg_attribute ks_parent.4 | attbyval',
        'differs | pg_attribute ks_parent.4 | attcollation',
        'differs | pg_attribute ks_parent.4 | attlen',
        'differs | pg_attribute ks_parent.4 | attstorage',
        'differs | pg_attribute ks_parent.4 | atttypid',
    ]),
    m('atttypmod', [`ALTER TABLE ${K}.ks_parent ALTER COLUMN label TYPE varchar(30)`], [
        'differs | pg_attribute ks_parent.3 | atttypmod',
    ]),
    m('attndims', [`ALTER TABLE ${K}.ks_child ALTER COLUMN tags TYPE text[][]`], [
        'differs | pg_attribute ks_child.6 | attndims',
    ]),
    m('attstorage', [`ALTER TABLE ${K}.ks_parent ALTER COLUMN payload SET STORAGE EXTERNAL`], [
        'differs | pg_attribute ks_parent.4 | attstorage',
    ]),
    m('attcompression', [`ALTER TABLE ${K}.ks_parent ALTER COLUMN payload SET COMPRESSION pglz`], [
        'differs | pg_attribute ks_parent.4 | attcompression',
    ]),
    m('attnotnull', [`ALTER TABLE ${K}.ks_parent ALTER COLUMN payload SET NOT NULL`], [
        'differs | pg_attribute ks_parent.4 | attnotnull',
    ]),
    m('atthasdef: a default where none is declared', [`ALTER TABLE ${K}.ks_parent ALTER COLUMN payload SET DEFAULT 'p'`], [
        'differs | pg_attribute ks_parent.4 | atthasdef',
        'extra | pg_attrdef ks_parent.4 | row',
    ]),
    m('atthasmissing and attmissingval, set in the catalog', [`INSERT INTO ${K}.ks_pair VALUES (1, 1)`, `ALTER TABLE ${K}.ks_pair ADD COLUMN m integer DEFAULT 5`,
        `UPDATE pg_attribute SET atthasmissing = true, attmissingval = (SELECT x.attmissingval FROM pg_attribute x WHERE x.${ATT('ks_pair', 'm')}) WHERE ${ATT('ks_pair', 'b')}`], [
        'differs | pg_attribute ks_pair.2 | atthasmissing',
        'differs | pg_attribute ks_pair.2 | attmissingval',
        'differs | pg_class ks_pair | relnatts',
        'extra | pg_attrdef ks_pair.3 | row',
        'extra | pg_attribute ks_pair.3 | row',
    ]),
    m('attidentity', [`ALTER TABLE ${K}.ks_pair ALTER COLUMN a ADD GENERATED ALWAYS AS IDENTITY`], [
        'differs | pg_attribute ks_pair.1 | attidentity',
        'extra | pg_class ks_pair_a_seq | row',
    ]),
    m('attgenerated, set in the catalog', [`UPDATE pg_attribute SET attgenerated = 's' WHERE ${ATT('ks_ref', 'b')}`], [
        'differs | pg_attribute ks_ref.2 | attgenerated',
    ]),
    m('a generated column computed of another expression', [`ALTER TABLE ${K}.ks_gen ALTER COLUMN g SET EXPRESSION AS (md5(a || 'x'))`], [
        'differs | pg_attrdef ks_gen.2 | oracle_def',
    ]),
    m('a generated column made a plain one', [`ALTER TABLE ${K}.ks_gen ALTER COLUMN g DROP EXPRESSION`], [
        'differs | pg_attribute ks_gen.2 | attgenerated',
        'differs | pg_attribute ks_gen.2 | atthasdef',
        'missing | pg_attrdef ks_gen.2 | row',
    ]),
    m('attisdropped', [`ALTER TABLE ${K}.ks_parent DROP COLUMN payload`], [
        'differs | pg_attribute ks_parent.4 | attisdropped',
        'differs | pg_attribute ks_parent.4 | attname',
        'differs | pg_attribute ks_parent.4 | atttypid',
    ]),
    m('attislocal, set in the catalog', [`UPDATE pg_attribute SET attislocal = false WHERE ${ATT('ks_pair', 'b')}`], [
        'differs | pg_attribute ks_pair.2 | attislocal',
    ]),
    m('attinhcount: inherits a table elsewhere', [ASIDE, 'CREATE TABLE oracle_aside.base (a integer, b integer)', `ALTER TABLE ${K}.ks_pair INHERIT oracle_aside.base`], [
        'differs | pg_attribute ks_pair.1 | attinhcount',
        'differs | pg_attribute ks_pair.2 | attinhcount',
        'extra | pg_inherits inhparent oracle_aside.base, inhrelid oracle_kitchen.ks_pair | row',
    ]),
    m('attcollation', [`ALTER TABLE ${K}.ks_parent ALTER COLUMN payload TYPE text COLLATE "C"`], [
        'differs | pg_attribute ks_parent.4 | attcollation',
    ]),
    m('attstattarget', [`ALTER TABLE ${K}.ks_pair ALTER COLUMN b SET STATISTICS 500`], [
        'differs | pg_attribute ks_pair.2 | attstattarget',
    ]),
    m('attoptions: n_distinct', [`ALTER TABLE ${K}.ks_pair ALTER COLUMN b SET (n_distinct = 5)`], [
        'differs | pg_attribute ks_pair.2 | attoptions',
    ]),
    m('attoptions: n_distinct_inherited', [`ALTER TABLE ${K}.ks_pair ALTER COLUMN b SET (n_distinct_inherited = 5)`], [
        'differs | pg_attribute ks_pair.2 | attoptions',
    ]),
    m('attfdwoptions, set in the catalog', [`UPDATE pg_attribute SET attfdwoptions = '{oracle=battery}' WHERE ${ATT('ks_pair', 'b')}`], [
        'differs | pg_attribute ks_pair.2 | attfdwoptions',
    ]),
    m("an index column's statistics target", [`ALTER INDEX ${K}.ks_child_lower_idx ALTER COLUMN 1 SET STATISTICS 100`], [
        'differs | pg_attribute ks_child_lower_idx.1 | attstattarget',
    ]),
    // pg_index and an index's own pg_class row.
    m('indrelid: the index on another table', [`DROP INDEX ${K}.ks_ref_a_idx`, `CREATE INDEX ks_ref_a_idx ON ${K}.ks_pair (a)`], [
        'differs | pg_index ks_ref_a_idx | indrelid',
    ]),
    m('indnatts: INCLUDE', [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE INDEX ks_child_note_idx ON ${K}.ks_child (note) INCLUDE (id)`], [
        'differs | pg_class ks_child_note_idx | relnatts',
        'differs | pg_index ks_child_note_idx | indkey',
        'differs | pg_index ks_child_note_idx | indnatts',
        'differs | pg_index ks_child_note_idx | oracle_keys',
        'extra | pg_attribute ks_child_note_idx.2 | row',
    ]),
    m('indnkeyatts: a second key', [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE INDEX ks_child_note_idx ON ${K}.ks_child (note, id)`], [
        'differs | pg_class ks_child_note_idx | relnatts',
        'differs | pg_index ks_child_note_idx | indclass',
        'differs | pg_index ks_child_note_idx | indcollation',
        'differs | pg_index ks_child_note_idx | indkey',
        'differs | pg_index ks_child_note_idx | indnatts',
        'differs | pg_index ks_child_note_idx | indnkeyatts',
        'differs | pg_index ks_child_note_idx | indoption',
        'differs | pg_index ks_child_note_idx | oracle_keys',
        'extra | pg_attribute ks_child_note_idx.2 | row',
    ]),
    m('indisunique', [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE UNIQUE INDEX ks_child_note_idx ON ${K}.ks_child (note)`], [
        'differs | pg_index ks_child_note_idx | indisunique',
    ]),
    m('indnullsnotdistinct', [`DROP INDEX ${K}.ks_child_amount_uq`, `CREATE UNIQUE INDEX ks_child_amount_uq ON ${K}.ks_child (amount) NULLS NOT DISTINCT WHERE amount > 100`], [
        'differs | pg_index ks_child_amount_uq | indnullsnotdistinct',
    ]),
    m('indisprimary, set in the catalog', [`UPDATE pg_index SET indisprimary = true WHERE indexrelid = '${K}.ks_child_note_idx'::regclass`], [
        'differs | pg_index ks_child_note_idx | indisprimary',
    ]),
    m('indisexclusion, set in the catalog', [`UPDATE pg_index SET indisexclusion = true WHERE indexrelid = '${K}.ks_child_note_idx'::regclass`], [
        'differs | pg_index ks_child_note_idx | indisexclusion',
    ]),
    m('indimmediate: the primary key made DEFERRABLE', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_pkey`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_pkey PRIMARY KEY (id) DEFERRABLE INITIALLY DEFERRED`], [
        'differs | pg_constraint ks_child / ks_child_pkey | condeferrable',
        'differs | pg_constraint ks_child / ks_child_pkey | condeferred',
        'differs | pg_constraint ks_child / ks_child_pkey | oracle_def',
        'differs | pg_index ks_child_pkey | indimmediate',
        'extra | pg_trigger ks_child / ks_child / ks_child_pkey / pg_catalog.unique_key_recheck() | row',
    ]),
    m('indisclustered', [`ALTER TABLE ${K}.ks_child CLUSTER ON ks_child_note_idx`], [
        'differs | pg_index ks_child_note_idx | indisclustered',
    ]),
    m('indisvalid, set in the catalog', [`UPDATE pg_index SET indisvalid = false WHERE indexrelid = '${K}.ks_child_note_idx'::regclass`], [
        'differs | pg_index ks_child_note_idx | indisvalid',
    ]),
    m('indcheckxmin, set in the catalog', [`UPDATE pg_index SET indcheckxmin = true WHERE indexrelid = '${K}.ks_child_note_idx'::regclass`], [
        'differs | pg_index ks_child_note_idx | indcheckxmin',
    ]),
    m('indisready, set in the catalog', [`UPDATE pg_index SET indisready = false WHERE indexrelid = '${K}.ks_child_note_idx'::regclass`], [
        'differs | pg_index ks_child_note_idx | indisready',
    ]),
    m('indislive, set in the catalog', [`UPDATE pg_index SET indislive = false WHERE indexrelid = '${K}.ks_child_note_idx'::regclass`], [
        'differs | pg_index ks_child_note_idx | indislive',
    ]),
    m('indisreplident', [`ALTER TABLE ${K}.ks_parent REPLICA IDENTITY USING INDEX ks_parent_code_unique`], [
        'differs | pg_class ks_parent | relreplident',
        'differs | pg_index ks_parent_code_unique | indisreplident',
    ]),
    m('indkey', [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE INDEX ks_child_note_idx ON ${K}.ks_child (parent_code)`], [
        'differs | pg_attribute ks_child_note_idx.1 | attname',
        'differs | pg_index ks_child_note_idx | indkey',
        'differs | pg_index ks_child_note_idx | oracle_keys',
    ]),
    m('indcollation', [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE INDEX ks_child_note_idx ON ${K}.ks_child (note COLLATE "C")`], [
        'differs | pg_attribute ks_child_note_idx.1 | attcollation',
        'differs | pg_index ks_child_note_idx | indcollation',
    ]),
    m('indclass', [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE INDEX ks_child_note_idx ON ${K}.ks_child (note text_pattern_ops)`], [
        'differs | pg_index ks_child_note_idx | indclass',
    ]),
    m('indoption', [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE INDEX ks_child_note_idx ON ${K}.ks_child (note DESC)`], [
        'differs | pg_index ks_child_note_idx | indoption',
    ]),
    m('an expression key', [`DROP INDEX ${K}.ks_child_lower_idx`, `CREATE INDEX ks_child_lower_idx ON ${K}.ks_child (upper(note))`], [
        'differs | pg_attribute ks_child_lower_idx.1 | attname',
        'differs | pg_index ks_child_lower_idx | oracle_keys',
    ]),
    m('a predicate', [`DROP INDEX ${K}.ks_child_amount_uq`, `CREATE UNIQUE INDEX ks_child_amount_uq ON ${K}.ks_child (amount) WHERE amount > 200`], [
        'differs | pg_index ks_child_amount_uq | oracle_predicate',
    ]),
    m("an index's access method", [`DROP INDEX ${K}.ks_child_note_idx`, `CREATE INDEX ks_child_note_idx ON ${K}.ks_child USING hash (note)`], [
        'differs | pg_attribute ks_child_note_idx.1 | attbyval',
        'differs | pg_attribute ks_child_note_idx.1 | attlen',
        'differs | pg_attribute ks_child_note_idx.1 | attstorage',
        'differs | pg_attribute ks_child_note_idx.1 | atttypid',
        'differs | pg_class ks_child_note_idx | relam',
        'differs | pg_index ks_child_note_idx | indclass',
    ]),
    m("an index's storage parameter", [`ALTER INDEX ${K}.ks_child_note_idx SET (fillfactor = 50)`], [
        'differs | pg_class ks_child_note_idx | reloptions',
    ]),
    m('a primary key with INCLUDE', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_pkey`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_pkey PRIMARY KEY (id) INCLUDE (note)`], [
        'differs | pg_class ks_child_pkey | relnatts',
        'differs | pg_constraint ks_child / ks_child_pkey | oracle_def',
        'differs | pg_index ks_child_pkey | indkey',
        'differs | pg_index ks_child_pkey | indnatts',
        'differs | pg_index ks_child_pkey | oracle_keys',
        'extra | pg_attribute ks_child_pkey.2 | row',
    ]),
    // pg_constraint.
    m('contype', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_amount_chk`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_amount_chk UNIQUE (amount)`], [
        'differs | pg_class ks_child | relchecks',
        'differs | pg_constraint ks_child / ks_child_amount_chk | conindid',
        'differs | pg_constraint ks_child / ks_child_amount_chk | connoinherit',
        'differs | pg_constraint ks_child / ks_child_amount_chk | contype',
        'differs | pg_constraint ks_child / ks_child_amount_chk | oracle_def',
        'extra | pg_class ks_child_amount_chk | row',
    ]),
    m('condeferrable, condeferred: a foreign key made DEFERRABLE', [`ALTER TABLE ${K}.ks_child ALTER CONSTRAINT ks_child_code_fk DEFERRABLE INITIALLY DEFERRED`], [
        'differs | pg_constraint ks_child / ks_child_code_fk | condeferrable',
        'differs | pg_constraint ks_child / ks_child_code_fk | condeferred',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgdeferrable',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tginitdeferred',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_upd"() | tgdeferrable',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_upd"() | tginitdeferred',
    ]),
    m('convalidated', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_amount_chk`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_amount_chk CHECK (amount >= 0) NOT VALID`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | convalidated',
        'differs | pg_constraint ks_child / ks_child_amount_chk | oracle_def',
    ]),
    m('contypid, set in the catalog', [`UPDATE pg_constraint SET contypid = 'integer'::regtype WHERE ${CON('ks_child_amount_chk')}`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | contypid',
    ]),
    m('conindid, set in the catalog', [`UPDATE pg_constraint SET conindid = '${K}.ks_child_note_idx'::regclass WHERE ${CON('ks_child_code_fk')}`], [
        'differs | pg_constraint ks_child / ks_child_code_fk | conindid',
    ]),
    m('conparentid, set in the catalog', [`UPDATE pg_constraint SET conparentid = (SELECT oid FROM pg_constraint WHERE ${CON('ks_pair_pk')}) WHERE ${CON('ks_child_amount_chk')}`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | conparentid',
    ]),
    m('confrelid: the key references another table', [`ALTER TABLE ${K}.ks_ref DROP CONSTRAINT ks_ref_pair_fk`, `ALTER TABLE ${K}.ks_ref ADD CONSTRAINT ks_ref_pair_fk FOREIGN KEY (a) REFERENCES ${K}.ks_parent (id)`], [
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | confdelsetcols',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | confdeltype',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | conffeqop',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | confkey',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | confrelid',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | conindid',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | conkey',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | conpfeqop',
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | conppeqop',
        'differs | pg_trigger ks_ref / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_check_ins"() | tgconstrindid',
        'differs | pg_trigger ks_ref / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_check_ins"() | tgconstrrelid',
        'differs | pg_trigger ks_ref / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_check_upd"() | tgconstrindid',
        'differs | pg_trigger ks_ref / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_check_upd"() | tgconstrrelid',
        'extra | pg_trigger ks_parent / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_noaction_del"() | row',
        'extra | pg_trigger ks_parent / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_noaction_upd"() | row',
        'missing | pg_trigger ks_pair / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_noaction_upd"() | row',
        'missing | pg_trigger ks_pair / ks_ref / ks_ref_pair_fk / pg_catalog."RI_FKey_setnull_del"() | row',
    ]),
    m('confupdtype', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_code_fk`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_code_fk FOREIGN KEY (parent_code) REFERENCES ${K}.ks_parent (code) ON DELETE CASCADE`], [
        'differs | pg_constraint ks_child / ks_child_code_fk | confupdtype',
        'extra | pg_trigger ks_parent / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_noaction_upd"() | row',
        'missing | pg_trigger ks_parent / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_cascade_upd"() | row',
    ]),
    m('confdeltype', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_parent_id_ks_parent_id_fk`,
        `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_parent_id_ks_parent_id_fk FOREIGN KEY (parent_id) REFERENCES ${K}.ks_parent (id) ON DELETE CASCADE`], [
        'differs | pg_constraint ks_child / ks_child_parent_id_ks_parent_id_fk | confdelsetcols',
        'differs | pg_constraint ks_child / ks_child_parent_id_ks_parent_id_fk | confdeltype',
        'extra | pg_trigger ks_parent / ks_child / ks_child_parent_id_ks_parent_id_fk / pg_catalog."RI_FKey_cascade_del"() | row',
        'missing | pg_trigger ks_parent / ks_child / ks_child_parent_id_ks_parent_id_fk / pg_catalog."RI_FKey_setnull_del"() | row',
    ]),
    m('confmatchtype', [`ALTER TABLE ${K}.ks_ref DROP CONSTRAINT ks_ref_pair_fk`, `ALTER TABLE ${K}.ks_ref ADD CONSTRAINT ks_ref_pair_fk FOREIGN KEY (a, b) REFERENCES ${K}.ks_pair (a, b) MATCH FULL ON DELETE SET NULL (b)`], [
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | confmatchtype',
    ]),
    m('conislocal, set in the catalog', [`UPDATE pg_constraint SET conislocal = false WHERE ${CON('ks_child_amount_chk')}`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | conislocal',
    ]),
    m('coninhcount, set in the catalog', [`UPDATE pg_constraint SET coninhcount = 1 WHERE ${CON('ks_child_amount_chk')}`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | coninhcount',
    ]),
    m('connoinherit', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_amount_chk`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_amount_chk CHECK (amount >= 0) NO INHERIT`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | connoinherit',
        'differs | pg_constraint ks_child / ks_child_amount_chk | oracle_def',
    ]),
    m('conkey', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_pair_uq`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_pair_uq UNIQUE NULLS NOT DISTINCT (parent_id, parent_code)`], [
        'differs | pg_attribute ks_child_pair_uq.2 | attname',
        'differs | pg_constraint ks_child / ks_child_pair_uq | conkey',
        'differs | pg_constraint ks_child / ks_child_pair_uq | oracle_def',
        'differs | pg_index ks_child_pair_uq | indkey',
        'differs | pg_index ks_child_pair_uq | oracle_keys',
    ]),
    m('confkey', [`ALTER TABLE ${K}.ks_ref DROP CONSTRAINT ks_ref_pair_fk`, `ALTER TABLE ${K}.ks_ref ADD CONSTRAINT ks_ref_pair_fk FOREIGN KEY (a, b) REFERENCES ${K}.ks_pair (b, a) ON DELETE SET NULL (b)`], [
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | confkey',
    ]),
    m('conpfeqop, conppeqop, conffeqop: the referencing column made bigint', [`ALTER TABLE ${K}.ks_child ALTER COLUMN parent_id TYPE bigint`], [
        'differs | pg_attribute ks_child.2 | attalign',
        'differs | pg_attribute ks_child.2 | attlen',
        'differs | pg_attribute ks_child.2 | atttypid',
        'differs | pg_attribute ks_child_pair_uq.1 | attalign',
        'differs | pg_attribute ks_child_pair_uq.1 | attlen',
        'differs | pg_attribute ks_child_pair_uq.1 | atttypid',
        'differs | pg_constraint ks_child / ks_child_parent_id_ks_parent_id_fk | conffeqop',
        'differs | pg_constraint ks_child / ks_child_parent_id_ks_parent_id_fk | conpfeqop',
        'differs | pg_index ks_child_pair_uq | indclass',
    ]),
    m('confdelsetcols: the SET NULL list lost', [`ALTER TABLE ${K}.ks_ref DROP CONSTRAINT ks_ref_pair_fk`, `ALTER TABLE ${K}.ks_ref ADD CONSTRAINT ks_ref_pair_fk FOREIGN KEY (a, b) REFERENCES ${K}.ks_pair (a, b) ON DELETE SET NULL`], [
        'differs | pg_constraint ks_ref / ks_ref_pair_fk | confdelsetcols',
    ]),
    m('conexclop, set in the catalog', [`UPDATE pg_constraint SET conexclop = '{96}' WHERE ${CON('ks_child_amount_chk')}`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | conexclop',
    ]),
    m("a CHECK's expression", [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_amount_chk`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_amount_chk CHECK (amount > 0)`], [
        'differs | pg_constraint ks_child / ks_child_amount_chk | oracle_def',
    ]),
    // pg_trigger: the triggers of the foreign keys.
    m('tgparentid, set in the catalog', [`UPDATE pg_trigger SET tgparentid = (SELECT min(oid) FROM pg_trigger WHERE tgrelid = '${K}.ks_ref'::regclass) WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgparentid',
    ]),
    m('tgtype, set in the catalog', [`UPDATE pg_trigger SET tgtype = 7 WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgtype',
    ]),
    m('tgenabled: every trigger of a table disabled', [`ALTER TABLE ${K}.ks_child DISABLE TRIGGER ALL`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgenabled',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_upd"() | tgenabled',
        'differs | pg_trigger ks_child / ks_child / ks_child_parent_id_ks_parent_id_fk / pg_catalog."RI_FKey_check_ins"() | tgenabled',
        'differs | pg_trigger ks_child / ks_child / ks_child_parent_id_ks_parent_id_fk / pg_catalog."RI_FKey_check_upd"() | tgenabled',
    ]),
    m('tgisinternal, set in the catalog', [`UPDATE pg_trigger SET tgisinternal = false WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgisinternal',
    ]),
    m('tgconstrrelid, set in the catalog', [`UPDATE pg_trigger SET tgconstrrelid = '${K}.ks_pair'::regclass WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgconstrrelid',
    ]),
    m('tgconstrindid, set in the catalog', [`UPDATE pg_trigger SET tgconstrindid = '${K}.ks_child_note_idx'::regclass WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgconstrindid',
    ]),
    m('tgnargs, tgattr, tgargs, set in the catalog', [`UPDATE pg_trigger SET tgnargs = 1, tgattr = '1'::int2vector, tgargs = decode('00', 'hex') WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgargs',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgattr',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgnargs',
    ]),
    m('tgqual, set in the catalog', [`UPDATE pg_trigger SET tgqual = (SELECT adbin FROM pg_attrdef WHERE adrelid = '${K}.ks_child'::regclass AND adnum = 4) WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgqual',
    ]),
    m('tgoldtable, tgnewtable, set in the catalog', [`UPDATE pg_trigger SET tgoldtable = 'old_rows', tgnewtable = 'new_rows' WHERE ${RI}`], [
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgnewtable',
        'differs | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | tgoldtable',
    ]),
    m('a trigger added', [ASIDE, 'CREATE FUNCTION oracle_aside.tg() RETURNS trigger LANGUAGE plpgsql AS $f$BEGIN RETURN NEW; END$f$',
        `CREATE TRIGGER ks_pair_tg BEFORE INSERT ON ${K}.ks_pair FOR EACH ROW EXECUTE FUNCTION oracle_aside.tg()`], [
        'extra | pg_trigger ks_pair / ks_pair_tg | row',
    ]),
    m('a trigger gone, deleted in the catalog', [`DELETE FROM pg_trigger WHERE ${RI}`], [
        'missing | pg_trigger ks_child / ks_child / ks_child_code_fk / pg_catalog."RI_FKey_check_ins"() | row',
    ]),
    // pg_attrdef.
    m("an SQL default's expression", [`ALTER TABLE ${K}.ks_child ALTER COLUMN note SET DEFAULT 'other'`], [
        'differs | pg_attrdef ks_child.4 | oracle_def',
    ]),
    m("a value default's value", [`ALTER TABLE ${K}.ks_parent ALTER COLUMN label SET DEFAULT 'y'`], [
        'differs | pg_attrdef ks_parent.label | value',
    ]),
    m('a default gone', [`ALTER TABLE ${K}.ks_child ALTER COLUMN note DROP DEFAULT`], [
        'differs | pg_attribute ks_child.4 | atthasdef',
        'missing | pg_attrdef ks_child.4 | row',
    ]),
    // pg_type: a table's row type, set in the catalog, since no statement changes one.
    m("the row type's shape, set in the catalog", [`UPDATE pg_type SET typlen = 4, typbyval = true, typtype = 'b', typcategory = 'U', typispreferred = true, typisdefined = false,`
        + ` typdelim = ';', typalign = 'i', typstorage = 'p', typnotnull = true, typtypmod = 3, typndims = 1, typcollation = 100, typdefault = 'x',`
        + ` typbasetype = 'integer'::regtype WHERE oid = '${K}.ks_pair'::regtype`], [
        'differs | pg_type ks_pair | typalign',
        'differs | pg_type ks_pair | typbasetype',
        'differs | pg_type ks_pair | typbyval',
        'differs | pg_type ks_pair | typcategory',
        'differs | pg_type ks_pair | typcollation',
        'differs | pg_type ks_pair | typdefault',
        'differs | pg_type ks_pair | typdelim',
        'differs | pg_type ks_pair | typisdefined',
        'differs | pg_type ks_pair | typispreferred',
        'differs | pg_type ks_pair | typlen',
        'differs | pg_type ks_pair | typndims',
        'differs | pg_type ks_pair | typnotnull',
        'differs | pg_type ks_pair | typstorage',
        'differs | pg_type ks_pair | typtype',
        'differs | pg_type ks_pair | typtypmod',
    ]),
    m("the row type's references, set in the catalog", [`UPDATE pg_type SET typrelid = '${K}.ks_ref'::regclass, typelem = '${K}.ks_ref'::regtype, typarray = 0 WHERE oid = '${K}.ks_pair'::regtype`], [
        'differs | pg_type ks_pair | typarray',
        'differs | pg_type ks_pair | typelem',
        'differs | pg_type ks_pair | typrelid',
    ]),
    m("the row type's functions, set in the catalog", [`UPDATE pg_type SET typsubscript = 'array_subscript_handler'::regproc, typinput = 'array_in'::regproc,`
        + ` typoutput = 'array_out'::regproc, typreceive = 'array_recv'::regproc, typsend = 'array_send'::regproc, typmodin = 'varchartypmodin'::regproc,`
        + ` typmodout = 'varchartypmodout'::regproc, typanalyze = 'array_typanalyze'::regproc WHERE oid = '${K}.ks_pair'::regtype`], [
        'differs | pg_type ks_pair | typanalyze',
        'differs | pg_type ks_pair | typinput',
        'differs | pg_type ks_pair | typmodin',
        'differs | pg_type ks_pair | typmodout',
        'differs | pg_type ks_pair | typoutput',
        'differs | pg_type ks_pair | typreceive',
        'differs | pg_type ks_pair | typsend',
        'differs | pg_type ks_pair | typsubscript',
    ]),
    m("the row type's default, set in the catalog", [`UPDATE pg_type SET typdefaultbin = (SELECT adbin FROM pg_attrdef WHERE adrelid = '${K}.ks_child'::regclass AND adnum = 4) WHERE oid = '${K}.ks_pair'::regtype`], [
        'differs | pg_type ks_pair | oracle_default',
    ]),
    m('a row type gone, deleted in the catalog', [`DELETE FROM pg_type WHERE oid = '${K}.ks_pair'::regtype`], [
        'differs | pg_class ks_pair | reltype',
        'differs | pg_type _ks_pair | typelem',
        'missing | pg_type ks_pair | row',
    ]),
    // Rows nothing declares, and declared rows gone.
    m('an index added', [`CREATE INDEX ks_pair_extra_idx ON ${K}.ks_pair (b)`], [
        'extra | pg_class ks_pair_extra_idx | row',
    ]),
    m('a unique index added', [`CREATE UNIQUE INDEX ks_pair_extra_uq ON ${K}.ks_pair (b, a)`], [
        'extra | pg_class ks_pair_extra_uq | row',
    ]),
    m('an index gone', [`DROP INDEX ${K}.ks_ref_a_idx`], [
        'missing | pg_class ks_ref_a_idx | row',
    ]),
    m('a table added', [`CREATE TABLE ${K}.extra_table (x integer)`], [
        'extra | pg_class extra_table | row',
    ]),
    m("a key's column gone: the unique constraint on one column", [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_pair_uq`, `ALTER TABLE ${K}.ks_child ADD CONSTRAINT ks_child_pair_uq UNIQUE NULLS NOT DISTINCT (parent_id)`], [
        'differs | pg_class ks_child_pair_uq | relnatts',
        'differs | pg_constraint ks_child / ks_child_pair_uq | conkey',
        'differs | pg_constraint ks_child / ks_child_pair_uq | oracle_def',
        'differs | pg_index ks_child_pair_uq | indclass',
        'differs | pg_index ks_child_pair_uq | indcollation',
        'differs | pg_index ks_child_pair_uq | indkey',
        'differs | pg_index ks_child_pair_uq | indnatts',
        'differs | pg_index ks_child_pair_uq | indnkeyatts',
        'differs | pg_index ks_child_pair_uq | indoption',
        'differs | pg_index ks_child_pair_uq | oracle_keys',
        'missing | pg_attribute ks_child_pair_uq.2 | row',
    ]),
    m('a unique constraint added', [`ALTER TABLE ${K}.ks_pair ADD CONSTRAINT ks_pair_extra_uq UNIQUE (b)`], [
        'extra | pg_constraint ks_pair / ks_pair_extra_uq | row',
    ]),
    m('a constraint gone', [`ALTER TABLE ${K}.ks_child DROP CONSTRAINT ks_child_amount_chk`], [
        'differs | pg_class ks_child | relchecks',
        'missing | pg_constraint ks_child / ks_child_amount_chk | row',
    ]),
    m('a domain added', [`CREATE DOMAIN ${K}.ks_domain AS integer`], [
        'extra | pg_type ks_domain | row',
    ]),
    m('a policy added', [`CREATE POLICY ks_policy ON ${K}.ks_pair USING (true)`], [
        'extra | pg_policy ks_policy on oracle_kitchen.ks_pair | row',
    ]),
    // The partitioning of ks_lex, declared LIST (k): each property of its row of pg_partitioned_table, the table made again otherwise.
    m('partstrat: a range for a list', [`DROP TABLE ${K}.ks_lex`, `${LEX} PARTITION BY RANGE (k)`], [
        'differs | pg_partitioned_table ks_lex | partstrat',
    ]),
    m('partattrs: another column', [`DROP TABLE ${K}.ks_lex`, `${LEX} PARTITION BY LIST (j)`], [
        'differs | pg_partitioned_table ks_lex | partattrs',
    ]),
    m('partnatts: two columns', [`DROP TABLE ${K}.ks_lex`, `${LEX} PARTITION BY RANGE (k, j)`], [
        'differs | pg_partitioned_table ks_lex | partattrs',
        'differs | pg_partitioned_table ks_lex | partclass',
        'differs | pg_partitioned_table ks_lex | partcollation',
        'differs | pg_partitioned_table ks_lex | partnatts',
        'differs | pg_partitioned_table ks_lex | partstrat',
    ]),
    m('partclass: another operator class', [`DROP TABLE ${K}.ks_lex`, `${LEX} PARTITION BY LIST (k text_pattern_ops)`], [
        'differs | pg_partitioned_table ks_lex | partclass',
    ]),
    m('partcollation: another collation', [`DROP TABLE ${K}.ks_lex`,
        `CREATE TABLE ${K}.ks_lex (k text COLLATE "C" NOT NULL, j text NOT NULL, CONSTRAINT ks_lex_pk PRIMARY KEY (k, j)) PARTITION BY LIST (k)`], [
        'differs | pg_attribute ks_lex.1 | attcollation',
        'differs | pg_attribute ks_lex_pk.1 | attcollation',
        'differs | pg_index ks_lex_pk | indcollation',
        'differs | pg_partitioned_table ks_lex | partcollation',
    ]),
    m('partexprs: an expression', [`DROP TABLE ${K}.ks_lex`, `${LEX_NO_KEY} PARTITION BY LIST (lower(k))`], [
        'differs | pg_class ks_lex | relhasindex',
        'differs | pg_partitioned_table ks_lex | partattrs',
        'differs | pg_partitioned_table ks_lex | partexprs',
        'missing | pg_constraint ks_lex / ks_lex_pk | row',
    ]),
    m('partdefid: a default partition', [`CREATE TABLE ${K}.ks_lex_rest PARTITION OF ${K}.ks_lex DEFAULT`], [
        'differs | pg_partitioned_table ks_lex | partdefid',
        'extra | pg_class ks_lex_rest | row',
        'extra | pg_inherits inhparent oracle_kitchen.ks_lex, inhrelid oracle_kitchen.ks_lex_rest | row',
        'extra | pg_inherits inhparent oracle_kitchen.ks_lex_pk, inhrelid oracle_kitchen.ks_lex_rest_pkey | row',
    ]),
    m('a declared table partitioned', [`DROP TABLE ${K}.ks_flat`, `CREATE TABLE ${K}.ks_flat (k text NOT NULL, j text NOT NULL, CONSTRAINT ks_flat_pk PRIMARY KEY (k, j)) PARTITION BY LIST (k)`], [
        'differs | pg_class ks_flat | oracle_hassubclass',
        'differs | pg_class ks_flat | relam',
        'differs | pg_class ks_flat | relkind',
        'differs | pg_class ks_flat | reltoastrelid',
        'differs | pg_class ks_flat_pk | oracle_hassubclass',
        'differs | pg_class ks_flat_pk | relkind',
        'extra | pg_partitioned_table ks_flat | row',
        'missing | pg_class toast of ks_flat | row',
    ]),
    m('a declared partitioning gone', [`DROP TABLE ${K}.ks_lex`, LEX], [
        'differs | pg_class ks_lex | oracle_hassubclass',
        'differs | pg_class ks_lex | relam',
        'differs | pg_class ks_lex | relkind',
        'differs | pg_class ks_lex | reltoastrelid',
        'differs | pg_class ks_lex_pk | oracle_hassubclass',
        'differs | pg_class ks_lex_pk | relkind',
        'extra | pg_class toast of ks_lex | row',
        'missing | pg_partitioned_table ks_lex | row',
    ]),
    m('a partitioned table added', [`CREATE TABLE ${K}.ks_parted (a integer) PARTITION BY RANGE (a)`], [
        'extra | pg_class ks_parted | row',
    ]),
    m('a statistics object added', [`CREATE STATISTICS ${K}.ks_stats ON a, b FROM ${K}.ks_pair`], [
        'extra | pg_statistic_ext oracle_kitchen.ks_stats | row',
    ]),
    m('a publication of a table', [`CREATE PUBLICATION oracle_pub FOR TABLE ${K}.ks_pair`], [
        'extra | pg_publication_rel oracle_kitchen.ks_pair in publication oracle_pub | row',
    ]),
    m('a publication of the schema', [`CREATE PUBLICATION oracle_pub_schema FOR TABLES IN SCHEMA ${K}`], [
        'extra | pg_publication_namespace oracle_kitchen in publication oracle_pub_schema | row',
    ]),
    m('a sequence added', [`CREATE SEQUENCE ${K}.ks_seq`], [
        'extra | pg_class ks_seq | row',
    ]),
    m('a foreign table added', ['CREATE FOREIGN DATA WRAPPER oracle_fdw', 'CREATE SERVER oracle_server FOREIGN DATA WRAPPER oracle_fdw',
        `CREATE FOREIGN TABLE ${K}.ks_foreign (a integer) SERVER oracle_server`], [
        'extra | pg_class ks_foreign | row',
        'extra | pg_foreign_table ftrelid oracle_kitchen.ks_foreign, ftserver oracle_server | row',
    ]),
    m('an operator added', [`CREATE OPERATOR ${K}.=== (LEFTARG = integer, RIGHTARG = integer, FUNCTION = int4eq)`], [
        'extra | pg_operator oracle_kitchen.===(integer,integer) | row',
    ]),
    m('an operator family and class added', [`CREATE OPERATOR FAMILY ${K}.ks_family USING btree`,
        `CREATE OPERATOR CLASS ${K}.ks_class FOR TYPE integer USING btree FAMILY ${K}.ks_family AS OPERATOR 1 <, FUNCTION 1 btint4cmp(integer, integer)`], [
        'extra | pg_opclass oracle_kitchen.ks_class USING btree | row',
        'extra | pg_opfamily oracle_kitchen.ks_family USING btree | row',
    ]),
    m('a collation added', [`CREATE COLLATION ${K}.ks_collation FROM "C"`], [
        'extra | pg_collation oracle_kitchen.ks_collation | row',
    ]),
    m('a conversion added', [`CREATE CONVERSION ${K}.ks_conversion FOR 'LATIN1' TO 'UTF8' FROM iso8859_1_to_utf8`], [
        'extra | pg_conversion oracle_kitchen.ks_conversion | row',
    ]),
    m('a text search configuration added', [`CREATE TEXT SEARCH CONFIGURATION ${K}.ks_config (COPY = pg_catalog.simple)`], [
        'extra | pg_ts_config oracle_kitchen.ks_config | row',
    ]),
    m('a text search dictionary added', [`CREATE TEXT SEARCH DICTIONARY ${K}.ks_dictionary (TEMPLATE = pg_catalog.simple)`], [
        'extra | pg_ts_dict oracle_kitchen.ks_dictionary | row',
    ]),
    m('a text search parser added', [`CREATE TEXT SEARCH PARSER ${K}.ks_parser (START = prsd_start, GETTOKEN = prsd_nexttoken, END = prsd_end, LEXTYPES = prsd_lextype)`], [
        'extra | pg_ts_parser oracle_kitchen.ks_parser | row',
    ]),
    m('a text search template added', [`CREATE TEXT SEARCH TEMPLATE ${K}.ks_template (LEXIZE = dsimple_lexize)`], [
        'extra | pg_ts_template oracle_kitchen.ks_template | row',
    ]),
    m('a function added', [`CREATE FUNCTION ${K}.ks_function() RETURNS integer LANGUAGE sql AS 'SELECT 1'`], [
        'extra | pg_proc oracle_kitchen.ks_function() | row',
    ]),
    m('default privileges added', ['CREATE ROLE oracle_battery_role', `ALTER DEFAULT PRIVILEGES FOR ROLE oracle_battery_role IN SCHEMA ${K} GRANT SELECT ON TABLES TO PUBLIC`], [
        'extra | pg_default_acl for role oracle_battery_role in schema oracle_kitchen on tables | row',
    ]),
];
/** A statement about this database, whatever it is called: ALTER DATABASE and GRANT ON DATABASE need its name. */
const onDatabase = (statement: string) => `DO $m$ BEGIN EXECUTE format(${dollarText(statement)}, current_database()); END $m$`;
/** A text as a dollar-quoted literal inside the DO block above. */
function dollarText(text: string): string {
    return `$t$${text}$t$`;
}
const r = (id: string, statements: string[], expected: string[] = []): Mutation => ({ id, statements, expected });

/**
 * The real schema's mutations, applied together, after its audit, in its own rolled-back transaction:
 * each on an object of its own, so each finding is one mutation's.
 */
export const REAL_MUTATIONS: readonly Mutation[] = [
    r('a role attribute', ['ALTER ROLE svc_core BYPASSRLS'], [
        'policy | role svc_core | role',
    ]),
    r("the schema's owner made a role that logs in", ['ALTER ROLE svc_core_owner LOGIN'], [
        'policy | role svc_core_owner | role',
    ]),
    r('a role membership', ['GRANT pg_read_server_files TO svc_core'], [
        'extra | pg_auth_members membership of role svc_core in role pg_read_server_files | database',
        'policy | membership svc_core in pg_read_server_files | membership',
    ]),
    r('a setting of the role', ["ALTER ROLE svc_core SET work_mem = '8MB'"], [
        'policy | settings | setting',
    ]),
    r('a grant on the database, and its connection limit', [onDatabase('GRANT CREATE, TEMPORARY ON DATABASE %I TO svc_core'), onDatabase('ALTER DATABASE %I CONNECTION LIMIT 3')], [
        'policy | database | database',
    ]),
    r('USAGE on core for PUBLIC', ['GRANT USAGE ON SCHEMA core TO PUBLIC'], [
        'policy | schema core | schema',
    ]),
    r('USAGE on public for PUBLIC', ['GRANT USAGE ON SCHEMA public TO PUBLIC'], [
        'policy | schema public | public',
    ]),
    r('TRUNCATE for the role', ['GRANT TRUNCATE ON core.memories TO svc_core'], [
        'policy | table core.memories | table',
    ]),
    r('a column grant to PUBLIC', ['GRANT UPDATE (name) ON core.apps TO PUBLIC'], [
        'policy | table core.apps | table',
    ]),
    r('a table grant to PUBLIC', ['GRANT SELECT ON core.projects TO PUBLIC'], [
        'policy | table core.projects | table',
    ]),
    r('a privilege revoked from the role', ['REVOKE DELETE ON core.passages FROM svc_core'], [
        'policy | table core.passages | table',
    ]),
    r('a table owned by the role', ['ALTER TABLE core.clusters OWNER TO svc_core'], [
        'differs | pg_class clusters | relowner',
        'differs | pg_class clusters_creation_uq | relowner',
        'differs | pg_class clusters_deleted_idx | relowner',
        'differs | pg_class clusters_pk | relowner',
        'differs | pg_class clusters_project_id_idx | relowner',
        'differs | pg_class toast index of clusters | relowner',
        'differs | pg_class toast of clusters | relowner',
        'differs | pg_type _clusters | typowner',
        'differs | pg_type clusters | typowner',
        'policy | relation core.clusters_creation_uq | relation',
        'policy | relation core.clusters_deleted_idx | relation',
        'policy | relation core.clusters_pk | relation',
        'policy | relation core.clusters_project_id_idx | relation',
        'policy | table core.clusters | table',
        'policy | type core.clusters | type',
        'policy | type core.clusters[] | type',
    ]),
    // The receipt's tickets of another form, and a grant that lets the role set them: each option a finding, and the policy's.
    r("the receipt's tickets of another form, and settable by the role", [
        'ALTER SEQUENCE core.receipt_tickets AS integer MINVALUE 2 MAXVALUE 1000 INCREMENT BY 2 START WITH 4 CACHE 20 CYCLE', 'GRANT UPDATE ON SEQUENCE core.receipt_tickets TO svc_core',
    ], [
        'differs | pg_sequence receipt_tickets | seqcache',
        'differs | pg_sequence receipt_tickets | seqcycle',
        'differs | pg_sequence receipt_tickets | seqincrement',
        'differs | pg_sequence receipt_tickets | seqmax',
        'differs | pg_sequence receipt_tickets | seqmin',
        'differs | pg_sequence receipt_tickets | seqstart',
        'differs | pg_sequence receipt_tickets | seqtypid',
        'policy | sequence core.receipt_tickets | sequence',
    ]),
    r("EXECUTE on the function input revoked from PUBLIC", ['REVOKE EXECUTE ON FUNCTION core.ascending_set(jsonb) FROM PUBLIC'], [
        'policy | function core.ascending_set(jsonb) | function',
    ]),
    r("a grant on a table's row type", ['GRANT USAGE ON TYPE core.api_keys TO svc_core'], [
        'policy | type core.api_keys | type',
    ]),
    // The grant's grantor is the index's owner, read off the row it is written into: an ACL spelled as
    // text names its grantor, and a cluster's installing role has whatever name initdb gave it.
    r('a grant on an index, set in the catalog', ["UPDATE pg_class SET relacl = ARRAY[makeaclitem('svc_core'::regrole, relowner, 'SELECT', false)] WHERE oid = 'core.memories_pk'::regclass"], [
        'policy | relation core.memories_pk | relation',
    ]),
    r('default privileges widened', ['ALTER DEFAULT PRIVILEGES IN SCHEMA core GRANT TRUNCATE ON TABLES TO svc_core'], [
        'policy | default privileges | default-acl',
    ]),
    r("pgvector's schema, set in the catalog", ["UPDATE pg_extension SET extnamespace = 'core'::regnamespace WHERE extname = 'vector'"], [
        'extra | pg_extension vector | row',
        'policy | extension vector | extension',
    ]),
    r("grants on what initdb made", ['GRANT EXECUTE ON FUNCTION pg_catalog.pg_read_file(text) TO svc_core', 'REVOKE USAGE ON LANGUAGE plpgsql FROM PUBLIC'], [
        'policy | initdb object pg_language plpgsql | initdb',
        'policy | initdb object pg_proc pg_catalog.pg_read_file(pg_catalog.text) | initdb',
    ]),
    r("a grant revoked from a pgvector function", ['REVOKE EXECUTE ON FUNCTION extensions.cosine_distance(extensions.halfvec, extensions.halfvec) FROM PUBLIC'], [
        'policy | object extensions.cosine_distance(extensions.halfvec,extensions.halfvec) | init-privs',
    ]),
    // ALTER EXTENSION ... ADD makes anything a member and records its privileges in pg_init_privs as it
    // adds it, so the four below are invisible to everything but pgvector made afresh.
    r('a function in public made a member of pgvector', ["CREATE FUNCTION public.oracle_planted_member() RETURNS integer LANGUAGE sql AS 'SELECT 1'",
        'ALTER EXTENSION vector ADD FUNCTION public.oracle_planted_member()'], [
        'extra | pg_proc public.oracle_planted_member() | database',
    ]),
    r('a pgvector function taken out of it and dropped', ['ALTER EXTENSION vector DROP FUNCTION extensions.l2_normalize(extensions.sparsevec)',
        'DROP FUNCTION extensions.l2_normalize(extensions.sparsevec)'], [
        'missing | pg_proc extensions.l2_normalize(extensions.sparsevec) | database',
    ]),
    r('a pgvector function added back with a grant revoked', ['ALTER EXTENSION vector DROP FUNCTION extensions.binary_quantize(extensions.halfvec)',
        'REVOKE EXECUTE ON FUNCTION extensions.binary_quantize(extensions.halfvec) FROM PUBLIC', 'ALTER EXTENSION vector ADD FUNCTION extensions.binary_quantize(extensions.halfvec)'], [
        'policy | object pg_proc extensions.binary_quantize(extensions.halfvec) | init-privs',
    ]),
    r("a pgvector function given to the service's role, which could then alter it", ['ALTER FUNCTION extensions.l2_normalize(extensions.vector) OWNER TO svc_core'], [
        'policy | object pg_proc extensions.l2_normalize(extensions.vector) | extension-owner',
    ]),
    r("USAGE on the schema pgvector lives in, revoked from the role", ['REVOKE USAGE ON SCHEMA extensions FROM svc_core'], [
        'policy | schema extensions | schema',
    ]),
    // A type is compared by its oid, whatever schema the reader's search path prints with its name. The lexicon's index casts the
    // column to the half precision it now holds, so the index is rebuilt on the column itself, its key no expression with a target.
    r('a vector column of the wrong type: a passage\'s vector held in half precision', ['ALTER TABLE core.passage_lexicon ALTER COLUMN embedding TYPE extensions.halfvec(1536)'], [
        'differs | pg_attribute passage_lexicon.11 | atttypid',
        'differs | pg_attribute passage_lexicon_embedding_hnsw.1 | attstattarget',
        'differs | pg_index passage_lexicon_embedding_hnsw | indkey',
        'differs | pg_index passage_lexicon_embedding_hnsw | oracle_keys',
    ]),
    r('objects outside core', ['CREATE SCHEMA oracle_planted', "CREATE FUNCTION public.oracle_planted_fn() RETURNS integer LANGUAGE sql AS 'SELECT 1'"], [
        'extra | pg_namespace oracle_planted | database',
        'extra | pg_proc public.oracle_planted_fn() | database',
    ]),
    r('objects outside core no membership explains: a function made to depend on pgvector, a large object granted to PUBLIC', [
        "CREATE FUNCTION public.oracle_planted_dependent() RETURNS integer LANGUAGE sql AS 'SELECT 1'",
        'ALTER FUNCTION public.oracle_planted_dependent() DEPENDS ON EXTENSION vector', 'SELECT lo_create(4300000)', 'GRANT SELECT ON LARGE OBJECT 4300000 TO PUBLIC'], [
        // A large object is named by its place in oid order, which two passes share where its oid differs.
        'extra | pg_largeobject_metadata number 1 in oid order | database',
        'extra | pg_proc public.oracle_planted_dependent() | database',
        'policy | object large object number 1 in oid order | init-privs',
    ]),
    r('a function in core', ["CREATE FUNCTION core.oracle_planted() RETURNS integer LANGUAGE sql AS 'SELECT 1'"], [
        'extra | pg_proc core.oracle_planted() | row',
    ]),
    // Before the function input's other mutations, which leave its membership as it is.
    r("core's objects tied to pgvector: the function input made a member, an index made to depend on it", [
        'ALTER EXTENSION vector ADD FUNCTION core.ascending_set(jsonb)', 'ALTER INDEX core.audit_logs_action_idx DEPENDS ON EXTENSION vector'], [
        'policy | pg_class core.audit_logs_action_idx | extension-tie',
        'policy | pg_proc core.ascending_set(pg_catalog.jsonb) | extension-tie',
    ]),
    r("the function input's body and attributes", ["CREATE OR REPLACE FUNCTION core.ascending_set(list jsonb) RETURNS boolean LANGUAGE sql STABLE PARALLEL RESTRICTED"
        + " CALLED ON NULL INPUT COST 7 SECURITY DEFINER LEAKPROOF SET search_path = public BEGIN ATOMIC SELECT NULL::boolean; END"], [
        'function | function core.ascending_set(jsonb) | oracle_sqlbody',
        'function | function core.ascending_set(jsonb) | proconfig',
        'function | function core.ascending_set(jsonb) | procost',
        'function | function core.ascending_set(jsonb) | proisstrict',
        'function | function core.ascending_set(jsonb) | prolang',
        'function | function core.ascending_set(jsonb) | proleakproof',
        'function | function core.ascending_set(jsonb) | proparallel',
        'function | function core.ascending_set(jsonb) | prosecdef',
        'function | function core.ascending_set(jsonb) | prosrc',
        'function | function core.ascending_set(jsonb) | provolatile',
    ]),
    r("the function input's other columns, set in the catalog", ["UPDATE pg_proc SET prorows = 5, probin = 'oracle', prosupport = 'textlike_support'::regproc,"
        + " proargnames = '{other}' WHERE oid = 'core.ascending_set(jsonb)'::regprocedure"], [
        'function | function core.ascending_set(jsonb) | oracle_arguments',
        'function | function core.ascending_set(jsonb) | proargnames',
        'function | function core.ascending_set(jsonb) | probin',
        'function | function core.ascending_set(jsonb) | prorows',
        'function | function core.ascending_set(jsonb) | prosupport',
    ]),
    r("the function input's kind, result and argument lists, set in the catalog", ["UPDATE pg_proc SET prokind = 'w', proretset = true, prorettype = 'text'::regtype,"
        + " provariadic = 'jsonb'::regtype, pronargdefaults = 1, proallargtypes = '{3802}', proargmodes = '{i}', protrftypes = '{3802}' WHERE oid = 'core.ascending_set(jsonb)'::regprocedure"], [
        // A window function returning text cannot be called by the CHECK that calls it: that CHECK no longer normalizes.
        'does-not-normalize | core.memories | check memories_unit_key_chk (42809)',
        'function | function core.ascending_set(jsonb) | proallargtypes',
        'function | function core.ascending_set(jsonb) | proargmodes',
        'function | function core.ascending_set(jsonb) | prokind',
        'function | function core.ascending_set(jsonb) | pronargdefaults',
        'function | function core.ascending_set(jsonb) | proretset',
        'function | function core.ascending_set(jsonb) | prorettype',
        'function | function core.ascending_set(jsonb) | protrftypes',
        'function | function core.ascending_set(jsonb) | provariadic',
    ]),
    r('a deferred key made NOT DEFERRABLE', ['ALTER TABLE core.documents ALTER CONSTRAINT documents_brief_ns_fk NOT DEFERRABLE'], [
        'differs | pg_constraint documents / documents_brief_ns_fk | condeferrable',
        'differs | pg_constraint documents / documents_brief_ns_fk | condeferred',
        'differs | pg_trigger documents / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_check_ins"() | tgdeferrable',
        'differs | pg_trigger documents / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_check_ins"() | tginitdeferred',
        'differs | pg_trigger documents / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_check_upd"() | tgdeferrable',
        'differs | pg_trigger documents / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_check_upd"() | tginitdeferred',
        'differs | pg_trigger tier3_namespaces / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_noaction_del"() | tgdeferrable',
        'differs | pg_trigger tier3_namespaces / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_noaction_del"() | tginitdeferred',
        'differs | pg_trigger tier3_namespaces / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_noaction_upd"() | tgdeferrable',
        'differs | pg_trigger tier3_namespaces / documents / documents_brief_ns_fk / pg_catalog."RI_FKey_noaction_upd"() | tginitdeferred',
    ]),
];

/** The comparison kinds no mutation turns red, each with why: counted by oracle.test.ts, so none is silent. */
export const UNMUTATED: Readonly<Record<string, string>> = {
    'extra pg_index': "an index's pg_index row is extra only with the index's own pg_class row, under which it is reported: 'an index added' turns that red",
    'missing pg_index': "an index's pg_index row is missing only with the index's own pg_class row, under which it is reported: 'an index gone' turns that red",
    'extra pg_sequence': "a sequence's pg_sequence row is extra only with the sequence's own pg_class row, under which it is reported: 'a sequence added' turns that red",
    'missing pg_sequence': "a sequence's pg_sequence row is missing only with the sequence's own pg_class row, under which it is reported, as a table's or an index's row gone",
    'extra pg_subscription_rel': 'CREATE SUBSCRIPTION cannot run inside a transaction block, where every mutation runs; a subscription is an object of the cluster, which no DDL of a schema makes',
};

/** A unit of one declaration built in `schema`: its tables, and what the oracle refuses of them. */
export function unitOf(id: string, schema: string, declaration: Declaration): Unit {
    const { tables, refusals } = admit(declaration(schema));
    return { id, schema, tables: tables.filter((t: Declared) => t.schema === schema), refusals, deferred: [], functions: [] };
}

/** The units of the controls, as the audit takes them: each case variant, and the kitchen sink with its mutations. */
export function controlUnits(): Array<{ unit: Unit; expected: Map<string, string[]> }> {
    const out: Array<{ unit: Unit; expected: Map<string, string[]> }> = [];
    for (const c of CASES) {
        for (const [variant, v] of Object.entries(c.variants)) {
            const id = `case ${c.id} ${variant}`;
            out.push({ unit: unitOf(id, caseSchema(c.id, variant), v.declaration), expected: new Map([[id, v.expected]]) });
        }
    }
    const k = unitOf('kitchen', KITCHEN, kitchen);
    k.mutationSets = KITCHEN_MUTATIONS.map((m) => ({ id: m.id, statements: m.statements }));
    out.push({ unit: k, expected: new Map([['kitchen', []], ...KITCHEN_MUTATIONS.map((m): [string, string[]] => [`kitchen#${m.id}`, m.expected])]) });
    return out;
}

/** The SHA-256 of a frozen text, as pinned. */
export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Every frozen text with its schema, the cases' and the kitchen sink's. */
export function frozenTexts(): Array<{ schema: string; file: string; sha256: string; label: string }> {
    return [
        ...CASES.flatMap((c) => Object.entries(c.variants).map(([variant, v]) => ({ schema: caseSchema(c.id, variant), file: v.file, sha256: v.sha256, label: `case ${c.id} ${variant}` }))),
        { schema: KITCHEN, file: KITCHEN_FILE.file, sha256: KITCHEN_FILE.sha256, label: 'kitchen' },
    ];
}

/** What the controls showed: each kind of comparison seen red, and what failed. */
export type Controls = { failures: string[]; kindsRed: Set<string>; cases: number; mutations: number; ms: number };

/** The findings of one unit as ids, for comparison with what it must produce. */
const idsOf = (findings: Finding[], unit: string) => findings.filter((f) => f.unit === unit).map(findingId).sort();

/**
 * Runs the controls in the database `dbname`, which holds the installed schema: each frozen text
 * installed in its own schema, the controls and the real schema's mutations audited in one call,
 * every result held to exactly its expected findings, and every schema of theirs dropped again.
 */
export function runControls(psql: Psql, dbname: string, repo: string, source: Record<string, unknown>): Controls {
    const start = performance.now();
    const failures: string[] = [];
    const kindsRed = new Set<string>();
    /** A unit's findings against exactly what it must produce. */
    const hold = (findings: Finding[], unit: string, want: string[]) => {
        const got = idsOf(findings, unit);
        const sortedWant = [...want].sort();
        const missing = sortedWant.filter((w) => !got.includes(w));
        const extra = got.filter((g) => !sortedWant.includes(g));
        if (missing.length) failures.push(`${unit}: no longer red as it must be -- the oracle no longer sees: ${missing.join('; ')}`);
        if (extra.length) failures.push(`${unit}: red for another reason too: ${extra.join('; ')}`);
        for (const f of findings.filter((x) => x.unit === unit && sortedWant.includes(findingId(x)))) kindsRed.add(kindOf(f));
    };
    const texts = frozenTexts();
    try {
        // The real schema, mutated in its own rolled-back transaction, before any control's schema
        // exists: the database around it must hold nothing but the install.
        const real = realUnits(source, repo).map((u) => ({ ...u, id: `${u.id} mutated`, mutations: REAL_MUTATIONS.flatMap((m) => m.statements) }));
        const mutated = audit(psql, dbname, real);
        for (const f of mutated.findings.filter((x) => x.unit === '(oracle)')) failures.push(`the oracle's controls: ${f.message}`);
        hold(mutated.findings, real[0]?.id ?? '', REAL_MUTATIONS.flatMap((m) => m.expected));

        const installed = failures.length;
        for (const t of texts) {
            const path = join(repo, CASES_DIR, t.file);
            const bytes = readFileSync(path);
            if (sha256(bytes) !== t.sha256) {
                failures.push(`${CASES_DIR}/${t.file}: its SHA-256 is not the pinned one, so ${t.label} would be red or green for another reason than its defect`);
                continue;
            }
            const r = psql(dbname, ['-v', 'ON_ERROR_STOP=1', '-c', OWN_PATH, '-c', `CREATE SCHEMA "${t.schema}"`, '-f', path]);
            if (r.code !== 0) failures.push(`${t.label}: its frozen text does not install: ${r.out.trim()}`);
        }
        if (failures.length > installed) return { failures, kindsRed, cases: 0, mutations: REAL_MUTATIONS.length, ms: performance.now() - start };

        const controls = controlUnits();
        const result = audit(psql, dbname, controls.map((c) => c.unit));
        for (const f of result.findings.filter((x) => x.unit === '(oracle)')) failures.push(`the oracle's controls: ${f.message}`);
        for (const [unit, want] of controls.flatMap((c) => [...c.expected])) hold(result.findings, unit, want);
        return { failures, kindsRed, cases: controls.length - 1, mutations: KITCHEN_MUTATIONS.length + REAL_MUTATIONS.length, ms: performance.now() - start };
    } finally {
        const drop = psql(dbname, ['-v', 'ON_ERROR_STOP=1', '-c', texts.map((t) => `DROP SCHEMA IF EXISTS "${t.schema}" CASCADE`).join('; ')]);
        if (drop.code !== 0) failures.push(`could not drop the controls' schemas: ${drop.out.trim()}`);
        const left = psql(dbname, ['-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-c', OWN_PATH, '-c', "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'oracle\\_%'"]);
        if (left.code !== 0 || left.out.trim() !== '') failures.push(`the controls left schemas behind: ${left.out.trim()}`);
    }
}

/**
 * What gate 13 asks of the oracle: the audit of the real schema in each pass, with what initdb made in the database
 * it read, by catalog and by provider of collation; and the controls once, before teardown.
 */
export type GateOracle = {
    audit(psql: Psql, dbname: string): { failures: string[]; summary: string; inventory?: string };
    controls(psql: Psql, dbname: string): { failures: string[]; summary: string };
};

/** The oracle as gate 13 runs it, on the schema `source` exports, in the repository `repo`. */
export function gateOracle(repo: string, source: Record<string, unknown>): GateOracle {
    const units = realUnits(source, repo);
    return {
        audit(psql, dbname) {
            const a = audit(psql, dbname, units);
            return {
                failures: a.findings.map((f) => `oracle: ${f.message}`),
                summary: `the oracle compared ${a.compared} properties of ${a.tables} tables and the database around them, `
                    + `through ${a.statements} replica statements, in ${Math.round(a.ms)} ms`,
                inventory: a.initdb ? inventoryLine(a.initdb) : undefined,
            };
        },
        controls(psql, dbname) {
            const c = runControls(psql, dbname, repo, source);
            const kinds = comparisonKinds();
            const unseen = kinds.filter((k) => !c.kindsRed.has(k) && !(k in UNMUTATED));
            return {
                failures: [...c.failures, ...(c.failures.length ? [] : unseen.map((k) => `the comparison kind ${k} was red under no control in this run, and UNMUTATED does not declare it`))],
                summary: `its controls: ${CASES.length} cases in ${c.cases} variants, each broken one red as declared and each control green, and `
                    + `${c.mutations} mutations each red as declared, which turned ${kinds.filter((k) => c.kindsRed.has(k)).length} of its `
                    + `${kinds.length} comparison kinds red (${Object.keys(UNMUTATED).length} declared without a mutation), in ${Math.round(c.ms)} ms`,
            };
        },
    };
}
