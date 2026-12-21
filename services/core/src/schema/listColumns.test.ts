// Every array column carries the list rule's CHECK (lists.ts), in its one form and under its one name: the form is written out again below,
// apart from lists.ts, and compared with what each column declares. tools/db/lists.sql writes each shape into every array column installed, one
// Drizzle does not know as an array among them. No table declared here is the schema's: `declare` is no declaration to the index.
// @lesson -- an array column with no rule on its shape admits `{{a,b}}` and `[0:1]={a,b}`, which JavaScript holds as no list of their shape,
// and a NULL element, on which a CHECK's `= ANY` is NULL and passes.

import assert from 'node:assert/strict';
import test from 'node:test';
import { is, sql } from 'drizzle-orm';
import { check, date, getTableConfig, integer, PgArray, type PgColumn, type PgColumnBuilderBase, PgDialect, pgSchema, PgTable, text } from 'drizzle-orm/pg-core';
import * as schema from './index.ts';
import { listCheck } from './lists.ts';

const dialect = new PgDialect();

/** The list rule for the column `c`, written out apart from lists.ts, as Drizzle prints a CHECK into the DDL. */
const rule = (c: string) => `cardinality("${c}") = 0 OR (array_ndims("${c}") = 1 AND array_lower("${c}", 1) = 1 AND num_nulls(VARIADIC "${c}") = 0)`;

/** The longest name Postgres keeps, in bytes: a longer one is cut, with a NOTICE, and the CHECK installs under another name. */
const NAME_MAX = 63;

/** The name of the list rule's CHECK on the column `column` of the table `table`. */
const listCheckName = (table: string, column: string) => `${table}_${column}_list_ck`;

/** Where the given tables break the list rule, one line each, and the array columns the rule reached. */
function listRuleFaults(tables: readonly PgTable[]): { faults: string[]; reached: string[] } {
    const faults: string[] = [];
    const reached: string[] = [];
    for (const table of tables) {
        const cfg = getTableConfig(table);
        const unclaimed = new Map(cfg.checks.filter((c) => c.name.endsWith('_list_ck')).map((c) => [c.name, c]));
        for (const c of cfg.columns) {
            if (!is(c, PgArray)) continue;
            const id = `${cfg.name}.${c.name}`;
            reached.push(id);
            if (is(c.baseColumn, PgArray)) faults.push(`${id}: an array of arrays, every value of which its list CHECK refuses; declare one .array()`);
            const name = listCheckName(cfg.name, c.name);
            if (Buffer.byteLength(name, 'utf8') > NAME_MAX) faults.push(`${id}: ${name} is longer than the ${NAME_MAX} bytes of a name Postgres keeps`);
            const declared = cfg.checks.find((x) => x.name === name);
            if (declared === undefined) {
                faults.push(`${id}: no CHECK ${name}; declare listCheck(t.<column>) from lists.ts`);
                continue;
            }
            unclaimed.delete(name);
            const written = dialect.sqlToQuery(declared.value, 'indexes').sql;
            if (written !== rule(c.name)) faults.push(`${id}: ${name} is ${written}, which is not the list rule`);
        }
        for (const name of unclaimed.keys()) faults.push(`${cfg.name}: ${name} is named for the list rule and is the CHECK of no array column of the table`);
    }
    return { faults, reached };
}

const tablesOf = (source: Record<string, unknown>) => Object.values(source).filter((v): v is PgTable => is(v, PgTable));

const probe = pgSchema('list_probe');

/** A table of the test, in a schema of its own: data, not a declaration of the repository's schema. */
function declare(name: string, columns: Record<string, PgColumnBuilderBase>, extra?: (t: never) => unknown[]): PgTable {
    return extra ? probe.table(name, columns, extra as never) : probe.table(name, columns);
}

/** The column `name` of the columns a table's declarations are handed. */
const column = (t: never, name: string) => (t as Record<string, PgColumn>)[name];

test('every array column of the schema carries the list rule\'s CHECK, in its one form and under its one name', () => {
    const { faults, reached } = listRuleFaults(tablesOf(schema));
    assert.deepEqual(faults, []);
    // The rule reaches the columns it lets through, so its silence above is not blindness: a NOT NULL list of text,
    // a nullable list of numbers, and the list of a closed set.
    for (const id of ['api_keys.space_ids', 'documents.erasure_mark', 'api_keys.operations']) {
        assert.ok(reached.includes(id), `the rule does not reach ${id}`);
    }
});

test('the rule refuses an array column without the CHECK, under another name, in another form, or of two levels, and a stray CHECK of its name', () => {
    const dropped = (t: string, c: string, form: string) => check(listCheckName(t, c), sql.raw(form));
    const cases: Array<[label: string, table: PgTable, fault: RegExp | undefined]> = [
        ['the helper\'s CHECK', declare('helper', { tags: text('tags').array() }, (t: never) => [listCheck(column(t, 'tags'))]), undefined],
        ['the helper\'s CHECK on a list of dates', declare('dates', { days: date('days').array().notNull() }, (t: never) => [listCheck(column(t, 'days'))]), undefined],
        ['no CHECK', declare('none', { tags: text('tags').array() }), /^none\.tags: no CHECK none_tags_list_ck/],
        ['the CHECK under another name', declare('renamed', { tags: text('tags').array() }, (t: never) => [check('renamed_tags_ck', sql`cardinality(${column(t, 'tags')}) = 0`)]),
            /^renamed\.tags: no CHECK renamed_tags_list_ck/],
        ['the empty list\'s term dropped', declare('no_empty', { tags: text('tags').array() },
            () => [dropped('no_empty', 'tags', 'array_ndims("tags") = 1 AND array_lower("tags", 1) = 1 AND num_nulls(VARIADIC "tags") = 0')]), /is not the list rule$/],
        ['the dimension\'s term dropped', declare('no_ndims', { tags: text('tags').array() },
            () => [dropped('no_ndims', 'tags', 'cardinality("tags") = 0 OR (array_lower("tags", 1) = 1 AND num_nulls(VARIADIC "tags") = 0)')]), /is not the list rule$/],
        ['the lower bound\'s term dropped', declare('no_lower', { tags: text('tags').array() },
            () => [dropped('no_lower', 'tags', 'cardinality("tags") = 0 OR (array_ndims("tags") = 1 AND num_nulls(VARIADIC "tags") = 0)')]), /is not the list rule$/],
        ['the NULL element\'s term dropped', declare('no_nulls', { tags: text('tags').array() },
            () => [dropped('no_nulls', 'tags', 'cardinality("tags") = 0 OR (array_ndims("tags") = 1 AND array_lower("tags", 1) = 1)')]), /is not the list rule$/],
        ['a CHECK that holds nothing', declare('vacuous', { tags: text('tags').array() }, () => [dropped('vacuous', 'tags', 'true')]), /is not the list rule$/],
        ['an array of arrays', declare('nested', { tags: text('tags').array().array() }, (t: never) => [listCheck(column(t, 'tags'))]), /^nested\.tags: an array of arrays/],
        ['a stray CHECK of the rule\'s name', declare('stray', { n: integer('n') }, (t: never) => [check('stray_n_list_ck', sql`${column(t, 'n')} > 0`)]),
            /^stray: stray_n_list_ck is named for the list rule and is the CHECK of no array column/],
        ['a name Postgres would cut', declare('a_table_whose_name_is_long_enough', { a_column_long_enough_too: text('a_column_long_enough_too').array() },
            (t: never) => [listCheck(column(t, 'a_column_long_enough_too'))]), /is longer than the 63 bytes of a name Postgres keeps$/],
    ];
    for (const [label, table, fault] of cases) {
        const { faults, reached } = listRuleFaults([table]);
        assert.equal(reached.length, getTableConfig(table).columns.filter((c) => is(c, PgArray)).length, `${label}: every array column reached`);
        if (fault === undefined) assert.deepEqual(faults, [], label);
        else assert.ok(faults.length === 1 && fault.test(faults[0]), `${label}: ${JSON.stringify(faults)}`);
    }
});
