// What gate 15 refuses, and what it lets through. The gate holds one claim: the DDL in services/core/db/ is the
// rendering of the schema, and not a second source; so each case here is a way a second source arrives -- a hand
// edit, another schema, a property the emitter would drop, a module the entry point leaves out, a foreign key no
// index leads -- and the gate is run as a script too, on a copy of the repository and through a symbolic link to it.
//
// The rules run on plain data, on stand-ins for Drizzle's configuration of a table and on files in a scratch
// directory: a test that declared a table of its own, or handed one of the schema's to a helper, would be indexed
// as tooling that declares or reaches a table (tools/indexer/tables.ts), which the index's invariants refuse.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { sql } from 'drizzle-orm';
import { IndexedColumn, pgEnum, pgMaterializedView, pgPolicy, pgRole, pgSchema, pgSequence, pgView, text } from 'drizzle-orm/pg-core';
import {
    SEQUENCE_FORM, deferredFaults, emitDdl, emittedSequences, emittedTables, sequenceFaults, triggerFaults, unrendered, unrenderedObjects, type DeferredForeignKey,
    type DeferredTrigger, type Table,
} from '../../services/core/src/schema/emit.ts';
import {
    SCHEMA_DIR, TABLE_ACCESS, check, declarationGaps, declaredTables, firstDifference, unindexedForeignKeys,
} from './check.ts';
import { CONTRACT_FILES, CONTRACT_SQL, CONTRACT_TS, RULE_FILE, VECTORS, VECTORS_SQL } from './contract.ts';
import { DDL, DEFERRED, FUNCTIONS, GRANTS, REPO, TRIGGERS, emitted } from './emit.ts';
import { DATA_MODULES } from './escapes.ts';

const emission = emitted();
const ddl = emission.get(DDL)!;
const grants = emission.get(GRANTS)!;
const functions = FUNCTIONS.map((file) => readFileSync(join(REPO, file), 'utf8'));

/** A repository holding the inputs the emitter reads and the files the gate compares, the rule of a type's contract's renderings among them. */
function repoWith(files: Record<string, string | Uint8Array>): string {
    const dir = mkdtempSync(join(tmpdir(), 'check-ddl-'));
    const all: Record<string, string | Uint8Array> = {
        ...Object.fromEntries(FUNCTIONS.map((file) => [file, readFileSync(join(REPO, file))])),
        ...Object.fromEntries([CONTRACT_TS, VECTORS, VECTORS_SQL].map((file) => [file, readFileSync(join(REPO, file))])),
        [DEFERRED]: readFileSync(join(REPO, DEFERRED)),
        [TRIGGERS]: readFileSync(join(REPO, TRIGGERS)),
        [DDL]: ddl,
        [GRANTS]: grants,
        ...files,
    };
    for (const [file, content] of Object.entries(all)) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), content);
    }
    return dir;
}

function failuresOf(files: Record<string, string | Uint8Array>): string[] {
    const dir = repoWith(files);
    try {
        return check(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// ------------------------------------------------------------------ check 1: the bytes

test('a DDL and grants that are the emission pass', () => {
    assert.deepEqual(failuresOf({}), []);
});

test('the emission is deterministic: twice, the same bytes', () => {
    const again = emitted();
    assert.equal(again.get(DDL), ddl);
    assert.equal(again.get(GRANTS), grants);
});

test('a hand edit of one value in the DDL is red, at its line, in both versions', () => {
    const edited = ddl.replace("'relaxed_order'", "'strict_order'");
    assert.notEqual(edited, ddl, 'the probe value must occur in the DDL');
    const line = ddl.slice(0, ddl.indexOf("'relaxed_order'")).split('\n').length;
    const failures = failuresOf({ [DDL]: edited });
    assert.equal(failures.length, 1);
    assert.match(failures[0], new RegExp(`^services/core/db/ddl\\.sql:${line}: not the emission`));
    assert.match(failures[0], /committed: .*strict_order/);
    assert.match(failures[0], /emitted: {3}.*relaxed_order/);
    assert.match(failures[0], /run \.\/tools\/emit-ddl/);
});

// @lesson -- a rendering of the rule of a type's contract edited by hand parts it from the rule, and from the other rendering: each is
// the emission's, held here as the DDL is, its message naming its source. Red with any of the three out of the emission (./emit.ts,
// emitted); red with a rendering's source named the schema's.
test('a hand edit of the rule of a type\'s contract\'s function, of its validator or of its vectors\' rows is red, at its file, naming its source', () => {
    for (const [file, source] of [[CONTRACT_SQL, RULE_FILE], [CONTRACT_TS, RULE_FILE], [VECTORS_SQL, VECTORS]] as const) {
        const text = readFileSync(join(REPO, file), 'utf8');
        const failures = failuresOf({ [file]: `${text}\n` });
        assert.equal(failures.length, 1, file);
        assert.match(failures[0]!, new RegExp(`^${file.replaceAll('.', '\\.')}:\\d+: not the emission of ${source.replaceAll('.', '\\.')}\\n`), file);
    }
});

test('a hand edit of the grants is red', () => {
    const failures = failuresOf({ [GRANTS]: grants.replace('NOINHERIT LOGIN', 'LOGIN') });
    assert.equal(failures.length, 1);
    assert.match(failures[0], /^services\/core\/db\/grants\.sql:\d+: not the emission/);
});

test('both files edited by hand are both reported, not the first alone', () => {
    const failures = failuresOf({ [DDL]: `${ddl}-- appended\n`, [GRANTS]: `${grants}-- appended\n` });
    assert.deepEqual(failures.map((f) => f.split(':')[0]), [DDL, GRANTS]);
});

test('a dropped final newline is red, and the two lines show why', () => {
    // The DDL ends with an empty line, so without its final newline the committed file is one
    // line short: the gate shows the end of the file against the newline it lacks.
    assert.ok(ddl.endsWith(';\n\n'));
    const failures = failuresOf({ [DDL]: ddl.slice(0, -1) });
    assert.equal(failures.length, 1);
    assert.match(failures[0], new RegExp(`^services/core/db/ddl\\.sql:${ddl.split('\n').length - 1}: `));
    assert.match(failures[0], /committed: \(end of file\)\n {2}emitted: {3}"\\n"\n/);
});

test('a trailing space on a line is red, though the line reads the same', () => {
    const at = ddl.indexOf('CREATE SCHEMA IF NOT EXISTS "core";');
    const edited = `${ddl.slice(0, at)}CREATE SCHEMA IF NOT EXISTS "core"; ${ddl.slice(at + 'CREATE SCHEMA IF NOT EXISTS "core";'.length)}`;
    const failures = failuresOf({ [DDL]: edited });
    assert.equal(failures.length, 1);
    assert.match(failures[0], /committed: "CREATE SCHEMA IF NOT EXISTS \\"core\\"; \\n"/);
});

test('two different bytes that decode to the same text are a difference', () => {
    // 0xff and 0xfe are each invalid UTF-8, and each decodes to U+FFFD.
    const a = Uint8Array.from([0x41, 0xff, 0x0a]);
    const b = Uint8Array.from([0x41, 0xfe, 0x0a]);
    assert.equal(Buffer.from(a).toString('utf8'), Buffer.from(b).toString('utf8'));
    const d = firstDifference('x', a, b);
    assert.ok(d, 'equal as text, different as bytes: the gate must see it');
    assert.equal(d.line, 1);
});

test('the first difference is located on its line, past earlier lines', () => {
    const d = firstDifference('x', Buffer.from('a\nbc\nd\n'), Buffer.from('a\nbX\nd\n'));
    assert.deepEqual(d, { file: 'x', line: 2, committed: '"bc\\n"', emitted: '"bX\\n"' });
    assert.equal(firstDifference('x', Buffer.from('same'), Buffer.from('same')), null);
});

test('a DDL longer than the emission is red at the first extra line', () => {
    const d = firstDifference('x', Buffer.from('a\nb\nextra\n'), Buffer.from('a\nb\n'));
    assert.deepEqual(d, { file: 'x', line: 3, committed: '"extra\\n"', emitted: '(end of file)' });
});

test('a DDL emitted from another schema is red: here, one holding a CHECK this one does not', () => {
    // The gate cannot tell which side moved, and does not need to: it compares the emission of the
    // schema as it is with the DDL as committed. The committed DDL here is the emission of a schema
    // that held one more CHECK, as after a CHECK removed from a module and no ./tools/emit-ddl.
    const before = ddl.replace(
        '    CONSTRAINT "projects_status_enum" CHECK (status IN (\'active\',\'inactive\',\'suspended\',\'read_only\')),\n',
        '    CONSTRAINT "projects_status_enum" CHECK (status IN (\'active\',\'inactive\',\'suspended\',\'read_only\')),\n'
        + '    CONSTRAINT "projects_probe_chk" CHECK (owner_id <> \'\'),\n',
    );
    assert.notEqual(before, ddl, 'the probe constraint must anchor on a line of the DDL');
    const failures = failuresOf({ [DDL]: before });
    assert.equal(failures.length, 1);
    assert.match(failures[0], /committed: .*projects_probe_chk/);
});

test('a missing DDL is red, and says what to run', () => {
    const dir = repoWith({});
    try {
        rmSync(join(dir, DDL));
        const failures = check(dir);
        assert.deepEqual(failures, [`${DDL}: missing. Run ./tools/emit-ddl and commit what it writes.`]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// ------------------------------------------------------------------ what the emitter refuses

type Cfg = Table['cfg'];
/** A stand-in for a text column: its encoder hands the driver the value as it is, as a text column's does. */
const column = (name: string, extra: Record<string, unknown> = {}) => ({
    name, notNull: true, primary: false, isUnique: false, generated: undefined, generatedIdentity: undefined,
    hasDefault: false, default: undefined, columnType: 'PgText', getSQLType: () => 'text', mapToDriverValue: (value: unknown) => value,
    ...extra,
});
const indexed = (name: string, indexConfig: Record<string, unknown> = {}) =>
    new IndexedColumn(name, false, 'text', { order: 'asc', nulls: 'last', opClass: undefined, ...indexConfig } as never);
const foreignKey = (name: string, lead: string, extra: Record<string, unknown> = {}) => ({
    getName: () => name, onUpdate: 'no action', onDelete: 'no action', reference: () => ({ columns: [{ name: lead }] }), ...extra,
});
/** A stand-in for Drizzle's configuration of one table, with nothing in it but what a case sets. */
function probe(cfg: Partial<Record<keyof Cfg, unknown>>): Table {
    const full = {
        name: 'probe', schema: 'core', columns: [column('a')], indexes: [], foreignKeys: [], checks: [], primaryKeys: [],
        uniqueConstraints: [], policies: [], enableRLS: false, ...cfg,
    };
    return { name: 'probe', schema: 'core', cfg: full as unknown as Cfg };
}

test('the schema as committed declares nothing the emitter would drop', () => {
    assert.deepEqual([...unrenderedObjects(), ...emittedTables().flatMap(unrendered)], []);
    assert.deepEqual(unrendered(probe({})), [], 'the stand-in itself is a table the emitter renders whole');
});

test('each property of a table the emitter does not render is refused, by table and name', () => {
    const cases: Array<[string, Partial<Record<keyof Cfg, unknown>>, RegExp]> = [
        ['a column\'s own unique', { columns: [column('a', { isUnique: true })] }, /core\.probe\.a: a column's own \.unique\(\)/],
        ['a generated column whose expression is no SQL text', { columns: [column('a', { generated: { as: 'x', type: 'always' } })] }, /core\.probe\.a: a generated column whose expression/],
        ['a generated column of another kind', { columns: [column('a', { generated: { as: sql`1`, type: 'byDefault' } })] }, /core\.probe\.a: a generated column of another kind than GENERATED ALWAYS \.\.\. STORED/],
        ['a generated column with a default', { columns: [column('a', { generated: { as: sql`1`, type: 'always', mode: 'stored' }, hasDefault: true, default: sql`2` })] },
            /core\.probe\.a: a generated column with a default, which Postgres refuses/],
        ['an identity column', { columns: [column('a', { generatedIdentity: { type: 'always' } })] }, /core\.probe\.a: an identity column/],
        ['a serial column', { columns: [column('a', { columnType: 'PgSerial' })] }, /core\.probe\.a: a serial column/],
        ['a smallserial column', { columns: [column('a', { columnType: 'PgSmallSerial' })] }, /core\.probe\.a: a serial column/],
        ['a bigserial column, as a number', { columns: [column('a', { columnType: 'PgBigSerial53' })] }, /core\.probe\.a: a serial column/],
        ['a bigserial column, as a bigint', { columns: [column('a', { columnType: 'PgBigSerial64' })] }, /core\.probe\.a: a serial column/],
        ['a default written as a literal', { columns: [column('a', { hasDefault: true, default: "'active'" })] }, /default 'active' is written as an SQL literal/],
        ['a primary key named otherwise', { primaryKeys: [{ name: 'probe_primary', columns: [{ name: 'a' }] }] }, /named probe_primary/],
        ['a primary key twice', { columns: [column('a', { primary: true })], primaryKeys: [{ name: 'probe_pk', columns: [{ name: 'a' }] }] }, /on a column and by primaryKey\(\)/],
        ['NULLS NOT DISTINCT', { uniqueConstraints: [{ name: 'probe_uq', nullsNotDistinct: true, columns: [{ name: 'a' }] }] }, /treats NULLs as not distinct/],
        ['an ON UPDATE action', { foreignKeys: [foreignKey('probe_fk', 'a', { onUpdate: 'cascade' })] }, /probe_fk declares ON UPDATE cascade/],
        ['an index with no name', { indexes: [{ config: { name: undefined, columns: [indexed('a')], method: 'btree' } }] }, /an index with no name/],
        ['a concurrent index', { indexes: [{ config: { name: 'ix', concurrently: true, columns: [indexed('a')], method: 'btree' } }] }, /ix is built concurrently/],
        ['storage parameters', { indexes: [{ config: { name: 'ix', with: { fillfactor: 70 }, columns: [indexed('a')], method: 'btree' } }] }, /ix sets storage parameters/],
        ['a descending key', { indexes: [{ config: { name: 'ix', columns: [indexed('a', { order: 'desc' })], method: 'btree' } }] }, /ix orders a desc/],
        ['NULLs first', { indexes: [{ config: { name: 'ix', columns: [indexed('a', { nulls: 'first' })], method: 'btree' } }] }, /ix puts the NULLs of a first/],
        ['an operator class on a column', { indexes: [{ config: { name: 'ix', columns: [indexed('a', { opClass: 'text_pattern_ops' })], method: 'btree' } }] }, /operator class text_pattern_ops; write it into the key's expression/],
        ['row-level security', { enableRLS: true }, /core\.probe: row-level security/],
        ['a policy', { policies: [{}] }, /1 row-level security policy/],
    ];
    for (const [what, cfg, refusal] of cases) {
        const found = unrendered(probe(cfg));
        assert.equal(found.length, 1, `${what}: ${JSON.stringify(found)}`);
        assert.match(found[0], refusal, what);
    }
});

test('a value interpolated into a CHECK, a default or an index is refused: the DDL would hold a placeholder', () => {
    const cases: Array<[string, Partial<Record<keyof Cfg, unknown>>, RegExp]> = [
        ['in a CHECK, inside quotes', { checks: [{ name: 'probe_kind_ck', value: sql`kind = ${'subject'}` }] }, /the CHECK probe_kind_ck interpolates a value/],
        ['in a CHECK, a number', { checks: [{ name: 'probe_len_ck', value: sql`char_length(a) <= ${100}` }] }, /the CHECK probe_len_ck interpolates a value/],
        ['in a default', { columns: [column('a', { hasDefault: true, default: sql`${'x'}` })] }, /core\.probe\.a: its default interpolates a value/],
        ['a default that is a JavaScript object', { columns: [column('a', { hasDefault: true, default: [] })] },
            /core\.probe\.a: its default reaches the driver as an array, which the DDL cannot write/],
        ['in an index predicate', { indexes: [{ config: { name: 'ix', columns: [indexed('a')], where: sql`a <> ${''}`, method: 'btree' } }] }, /the predicate of the index ix interpolates a value/],
        ['in an index key', { indexes: [{ config: { name: 'ix', columns: [sql`char_length(${'a'})`], method: 'btree' } }] }, /a key of the index ix interpolates a value/],
        // An undefined value, a key missing from a map say, is no parameter: Drizzle writes nothing for it.
        ['undefined in a CHECK, inside quotes', { checks: [{ name: 'probe_kind_ck', value: sql`kind <> '${undefined}'` }] },
            /the CHECK probe_kind_ck interpolates undefined, which the DDL would write as nothing/],
        ['undefined in a fragment of a CHECK', { checks: [{ name: 'probe_nested_ck', value: sql`kind = ${sql`'${undefined}'`}` }] },
            /the CHECK probe_nested_ck interpolates undefined/],
        ['a list of a CHECK, undefined in it', { checks: [{ name: 'probe_list_ck', value: sql`kind IN ${['a', undefined]}` }] },
            /the CHECK probe_list_ck interpolates a list, which the emitter does not write/],
        ['undefined in a default', { columns: [column('a', { hasDefault: true, default: sql`${undefined}` })] }, /core\.probe\.a: its default interpolates undefined/],
        ['undefined in an index predicate', { indexes: [{ config: { name: 'ix', columns: [indexed('a')], where: sql`a <> '${undefined}'`, method: 'btree' } }] },
            /the predicate of the index ix interpolates undefined/],
        ['undefined in an index key', { indexes: [{ config: { name: 'ix', columns: [sql`char_length(${undefined})`], method: 'btree' } }] }, /a key of the index ix interpolates undefined/],
        // Text that is undefined is written as nothing too: sql.raw() of a missing value, and the segment a template
        // hands its tag for an escape JavaScript cannot read -- `\1` in a regular expression, say -- built here as the
        // engine builds it, the cooked text undefined beside the raw one.
        ['sql.raw() of nothing in a CHECK', { checks: [{ name: 'probe_raw_ck', value: sql`kind <> '${sql.raw(undefined as unknown as string)}'` }] },
            /the CHECK probe_raw_ck holds text that is undefined -- sql\.raw\(\) of nothing, or a segment with an escape JavaScript cannot read, which the DDL would write as nothing/],
        ['a segment no template reads', { checks: [{ name: 'probe_escape_ck', value: sql(Object.assign([undefined], { raw: ["kind ~ '(a)\\1'"] }) as unknown as TemplateStringsArray) }] },
            /the CHECK probe_escape_ck holds text that is undefined/],
    ];
    for (const [what, cfg, refusal] of cases) {
        const found = unrendered(probe(cfg));
        assert.equal(found.length, 1, `${what}: ${JSON.stringify(found)}`);
        assert.match(found[0], refusal, what);
    }
    const written = { checks: [{ name: 'probe_kind_ck', value: sql`kind = 'subject'` }], indexes: [{ config: { name: 'ix', columns: [sql`char_length(a)`], where: sql`a <> ''`, method: 'btree' } }] };
    assert.deepEqual(unrendered(probe(written)), [], 'the same SQL written out is rendered');
});

test('a default an SQL literal spells -- quoted, cast, with E or by CAST -- is refused; a value is not, nor a JSON string where the column holds JSON', () => {
    const literals = ["'active'", "'active'::text", "'{}'::text[]", '"active"', "'two\nlines'", '"two\nlines"', "'n/a'::varchar(10)", "'n/a'::pg_catalog.text",
        "'x' ::text", `'x'::"char"`, "'x'::text::varchar", "'x'::character varying", "E'x'", "'1.5'::numeric(10,2)", "CAST('x' AS text)",
        "cast('x' as text)"];
    for (const literal of literals) {
        const found = unrendered(probe({ columns: [column('a', { hasDefault: true, default: literal })] }));
        assert.equal(found.length, 1, literal);
        assert.match(found[0], /is written as an SQL literal/, literal);
    }
    for (const value of ['active', "it's", 'a::text', "'quoted' word", "it's 'x'", "'x' marks the spot", 'say "hi" now', 'cast iron', null]) {
        assert.deepEqual(unrendered(probe({ columns: [column('a', { hasDefault: true, default: value })] })), [], String(value));
    }
    for (const columnType of ['PgJson', 'PgJsonb']) {
        assert.deepEqual(unrendered(probe({ columns: [column('a', { hasDefault: true, default: '"none"', columnType })] })), [],
            `a JSON string is the default of a ${columnType} column, not a literal`);
    }
});

test('a JSON column\'s string default that is the JSON text of another value than a string is refused; a JSON string and a text that is not JSON are written', () => {
    for (const columnType of ['PgJson', 'PgJsonb']) {
        const json = (value: string) => unrendered(probe({ columns: [column('a', { hasDefault: true, default: value, columnType })] }));
        for (const [text, kind] of [['{}', 'an object'], ['[]', 'an array'], ['0', 'a number'], ['-1.5e3', 'a number'], ['true', 'a boolean'],
            ['false', 'a boolean'], ['null', 'null'], [' {"a":[1]} ', 'an object'], ['[1,"two",null]', 'an array']]) {
            const found = json(text);
            assert.equal(found.length, 1, `${columnType} ${text}: ${JSON.stringify(found)}`);
            assert.ok(found[0].startsWith(`core.probe.a: the default ${text} is the JSON text of ${kind}, which the column's encoder would store `
                + `as a JSON string, not as ${kind}; `), found[0]);
        }
        for (const text of ['"x"', '"{}"', 'x', '', '{not json', "it's", '{"a":1', '[1,']) assert.deepEqual(json(text), [], `${columnType} ${text}`);
    }
});

test('a value default on a boolean column is refused unless the driver receives a boolean: postgres.js sends anything else to it as false', () => {
    const flag = (value: unknown) => unrendered(probe({ columns: [column('a', { hasDefault: true, default: value, columnType: 'PgBoolean', getSQLType: () => 'boolean' })] }));
    for (const value of [true, false, null]) assert.deepEqual(flag(value), [], String(value));
    assert.deepEqual(flag('true'), ['core.probe.a: its default reaches the driver as a string, which postgres.js sends to a boolean column as false; write true or false']);
    for (const value of ['false', 't', 'yes', 1, 0]) {
        assert.match(flag(value).join('\n'), /^core\.probe\.a: its default reaches the driver as (a string|the number [01]), which postgres\.js sends to a boolean column as false/, String(value));
    }
});

test('two primary key declarations are refused, a column\'s own .primaryKey() on two columns too, and one with no name of its own is not', () => {
    const pk = (name?: string) => ({ name, columns: [{ name: 'a' }] });
    assert.match(unrendered(probe({ primaryKeys: [pk('probe_pk'), pk('probe_pk')] })).join('\n'), /2 primaryKey\(\) declarations/);
    assert.deepEqual(unrendered(probe({ primaryKeys: [pk()] })), []);
    assert.deepEqual(unrendered(probe({ primaryKeys: [pk('probe_pk')] })), []);
    const own = (...names: string[]) => unrendered(probe({ columns: names.map((n) => column(n, { primary: true })) }));
    assert.deepEqual(own('a', 'b', 'c'), ['core.probe: .primaryKey() on 3 columns, a, b, c, which would make one key of them, under which no column alone stays unique; '
        + 'declare one primaryKey({ columns })']);
    assert.equal(own('a', 'b').length, 1);
    assert.deepEqual(own('a'), [], "one column's own .primaryKey() is the table's key");
});

test('an ON DELETE action outside the ones the DDL writes is refused, and SET DEFAULT is written where it can be performed', () => {
    assert.deepEqual(unrendered(probe({ foreignKeys: [foreignKey('probe_fk', 'a', { onDelete: 'set default' })] })), []);
    assert.match(unrendered(probe({ foreignKeys: [foreignKey('probe_fk', 'a', { onDelete: 'erase' })] })).join(), /declares ON DELETE erase/);
    const over = (key: Record<string, unknown>) => unrendered(probe({
        foreignKeys: [foreignKey('probe_fk', 'a', { onDelete: 'set default', reference: () => ({ columns: [{ name: 'a', ...key }] }) })],
    }));
    assert.deepEqual(over({ notNull: true, hasDefault: false }),
        ['core.probe: the foreign key probe_fk declares ON DELETE SET DEFAULT over a, NOT NULL with no default, so no delete of the parent could perform it']);
    assert.deepEqual(over({ notNull: true, hasDefault: true }), [], 'a NOT NULL column with its default can be set');
    assert.deepEqual(over({ notNull: false, hasDefault: false }), [], 'a nullable column is set to NULL');
});

test('ON DELETE SET NULL is refused over a key no column of which can hold NULL, a column of the primary key being one that cannot', () => {
    const setNull = (columns: Array<Record<string, unknown>>, cfg: Partial<Record<keyof Cfg, unknown>> = {}) => unrendered(probe({
        ...cfg, foreignKeys: [foreignKey('probe_fk', 'a', { onDelete: 'set null', reference: () => ({ columns }) })],
    }));
    const refusal = (key: string) => `core.probe: the foreign key probe_fk declares ON DELETE SET NULL over ${key}, and no column of that key can hold NULL, `
        + 'so no delete of the parent could perform it';
    // Postgres would null every column of the key, and the parent's delete would fail with 23502.
    assert.deepEqual(setNull([{ name: 'a', notNull: true }, { name: 'b', notNull: true }]), [refusal('a, b')]);
    assert.deepEqual(setNull([{ name: 'a', notNull: true }, { name: 'b', notNull: false }]), [], 'b can hold NULL, and the list names it');
    assert.deepEqual(setNull([{ name: 'a', notNull: false }]), [], 'a nullable column is set to NULL');
    // primaryKey() leaves its columns as declared, and Postgres makes them NOT NULL all the same.
    const keyed = { columns: [column('a', { notNull: false }), column('b', { notNull: false })], primaryKeys: [{ columns: [{ name: 'a' }] }] };
    assert.deepEqual(setNull([{ name: 'a', notNull: false }], keyed), [refusal('a')]);
    assert.deepEqual(setNull([{ name: 'a', notNull: false }, { name: 'b', notNull: false }], keyed), [], 'b can hold NULL');
    const setDefault = foreignKey('probe_fk', 'a', { onDelete: 'set default', reference: () => ({ columns: [{ name: 'a', notNull: false, hasDefault: false }] }) });
    assert.deepEqual(unrendered(probe({ ...keyed, foreignKeys: [setDefault] })), [
        'core.probe: the foreign key probe_fk declares ON DELETE SET DEFAULT over a, NOT NULL with no default, so no delete of the parent could perform it',
    ], 'nor can SET DEFAULT set a column of the primary key to the NULL it defaults to');
});

test('a name holding a double quote is refused, whatever it names, by table and name; the same name without the quote is written', () => {
    // The emitter writes a name between double quotes as it is, and SQL would end it at one of its own (render.test.ts).
    const odd = 'x" text, "y';
    const refusal = (at: string, what: string) => `${at}: the name of ${what} ${odd} holds a double quote, which the emitter does not write`;
    const cases: Array<[Table, string]> = [
        [{ ...probe({}), schema: odd }, refusal(`${odd}.probe`, 'the schema')],
        [{ ...probe({}), name: odd }, refusal(`core.${odd}`, 'the table')],
        [probe({ columns: [column(odd)] }), refusal('core.probe', 'the column')],
        [probe({ checks: [{ name: odd, value: sql`a <> ''` }] }), refusal('core.probe', 'the CHECK')],
        [probe({ uniqueConstraints: [{ name: odd, columns: [{ name: 'a' }] }] }), refusal('core.probe', 'the unique constraint')],
        [probe({ foreignKeys: [foreignKey(odd, 'a')] }), refusal('core.probe', 'the foreign key')],
        [probe({ indexes: [{ config: { name: odd, columns: [indexed('a')], method: 'btree' } }] }), refusal('core.probe', 'the index')],
    ];
    for (const [table, expected] of cases) assert.deepEqual(unrendered(table), [expected]);
    const plain = 'x text, y';
    assert.deepEqual(unrendered(probe({ columns: [column(plain)], checks: [{ name: plain, value: sql`a <> ''` }] })), [], 'a space and a comma are written');
});

test('a database object the entry point exports that is not a table is refused', () => {
    const found = unrenderedObjects({
        kinds: pgEnum('probe_kind', ['a', 'b']),
        counter: pgSequence('probe_counter'),
        window: pgView('probe_window', { id: text('id') }).existing(),
        reader: pgRole('probe_reader'),
        width: 1536,
        render: () => 'not an object of the database',
        snapshot: pgMaterializedView('probe_snapshot', { id: text('id') }).existing(),
        rule: pgPolicy('probe_rule', { as: 'permissive' }),
        scope: pgSchema('probe_scope'),
        // The schema the committed tables are in, handed in with none of them: it is the source that has no table.
        coreless: pgSchema('core'),
    });
    assert.deepEqual(found, [
        'kinds: an enum type, which the DDL does not render',
        ...['startWith', 'increment', 'minValue', 'maxValue', 'cache'].map((option) => `public.probe_counter: a sequence whose ${option} is Postgres's, where the DDL renders SEQUENCE_FORM's, ${String(SEQUENCE_FORM[option as keyof typeof SEQUENCE_FORM])}`),
        'counter: a sequence in a schema with no table, which the DDL does not create',
        'window: a view, which the DDL does not render',
        'reader: a role, which the DDL does not render',
        'snapshot: a materialized view, which the DDL does not render',
        'rule: a policy, which the DDL does not render',
        'scope: a schema with no table, which the DDL does not create',
        'coreless: a schema with no table, which the DDL does not create',
    ]);
});

test('@lesson a sequence is rendered in its one form, a bigint from 1 by one, never cycling, CACHE 1, owned by its schema\'s owner, its values taken by the role and set by none; a cache past 1, a cycle or another bound refused', () => {
    const committed = emittedSequences();
    assert.deepEqual(committed.map((x) => `${x.schema}.${x.name}`), ['core.receipt_tickets', 'core.vocabulary_generations']);
    assert.deepEqual(committed.flatMap(sequenceFaults), [], 'the committed ones, of the form');
    for (const name of ['receipt_tickets', 'vocabulary_generations']) {
        assert.ok(ddl.includes(`CREATE SEQUENCE "core"."${name}" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9007199254740991 START WITH 1 CACHE 1 NO CYCLE;`), name);
        assert.ok(grants.includes(`ALTER SEQUENCE "core"."${name}" OWNER TO "svc_core_owner";\nGRANT USAGE ON SEQUENCE "core"."${name}" TO "svc_core";`), name);
    }
    assert.ok(ddl.indexOf('CREATE SEQUENCE "core"."receipt_tickets"') < ddl.indexOf('CREATE TABLE "core"."documents"'), 'before the table whose default takes from it');
    const of = (options: Record<string, unknown>) => sequenceFaults({ name: 'probe', schema: 'core', options: { ...SEQUENCE_FORM, ...options } });
    assert.deepEqual(of({ cache: 20 }), [`core.probe: a sequence whose cache is 20, where the DDL renders SEQUENCE_FORM's, 1`]);
    assert.deepEqual(of({ cycle: true }), [`core.probe: a sequence whose cycle is true, where the DDL renders SEQUENCE_FORM's, false`]);
    assert.deepEqual(of({ maxValue: 2 ** 63 - 1 }).length, 1, 'past the integers JavaScript holds');
    assert.deepEqual(of({}), []);
});

const mutual: DeferredForeignKey = {
    table: 'ingest_jobs', name: 'probe_fk', columns: ['cluster_id'], ref_table: 'clusters',
    ref_columns: ['cluster_id'], on_delete: 'no action', note: 'probe',
};

test('a mutual foreign key the DDL cannot write as declared is refused, and the emission with it', () => {
    const tables = emittedTables();
    assert.deepEqual(deferredFaults([mutual], tables), []);
    for (const action of ['cascade', 'restrict', 'no action']) {
        assert.deepEqual(deferredFaults([{ ...mutual, on_delete: action }], tables), [], `${action} is an action the DDL writes`);
    }
    // SET NULL and SET DEFAULT are written too, where a delete of the parent could perform them: cluster_id is
    // NOT NULL with no default, outcome is nullable.
    for (const action of ['set null', 'set default']) {
        assert.deepEqual(deferredFaults([{ ...mutual, columns: ['outcome'], on_delete: action }], tables), [], `${action} over outcome`);
    }
    assert.deepEqual(deferredFaults([{ ...mutual, on_delete: 'set null' }, { ...mutual, on_delete: 'set default' }], tables), [
        'core.ingest_jobs: the foreign key probe_fk declares ON DELETE SET NULL over cluster_id, and no column of that key can hold NULL, '
        + 'so no delete of the parent could perform it',
        'core.ingest_jobs: the foreign key probe_fk declares ON DELETE SET DEFAULT over cluster_id, NOT NULL with no default, so no delete of the parent could perform it',
    ]);
    // A name holding a double quote ends the name the DDL writes at the quote: here the rest of the line would make the
    // key cascade, a comment swallowing the parenthesis. Refused, whichever of the key's names holds it.
    const cascading = { ...mutual, ref_columns: ['cluster_id") ON DELETE CASCADE --'] };
    assert.deepEqual(deferredFaults([{ ...mutual, name: 'probe"fk' }, cascading], tables), [
        'deferred foreign key probe"fk: the name probe"fk holds a double quote, which the emitter does not write',
        'deferred foreign key probe_fk: the name cluster_id") ON DELETE CASCADE -- holds a double quote, which the emitter does not write',
    ]);
    for (const faulty of [{ ...mutual, on_delete: 'set null' }, cascading]) {
        assert.throws(() => emitDdl({ functions, deferred: [faulty], triggers: [] }),
            (error: Error) => error.message.startsWith('emitDdl: the schema declares what the DDL would not hold:'), JSON.stringify(faulty));
    }
    assert.deepEqual(deferredFaults([
        { ...mutual, name: 'a', table: 'no_such_table' },
        { ...mutual, name: 'a2', ref_table: 'no_such_table' },
        { ...mutual, name: 'b', columns: ['no_such_column'] },
        { ...mutual, name: 'c', on_delete: 'cascade; DROP TABLE core.users' },
        { ...mutual, name: 'd', note: 'one line\nALTER TABLE core.users DROP CONSTRAINT users_pk;' },
    ], tables), [
        'deferred foreign key a names a table that is not in the schema',
        'deferred foreign key a2 names a table that is not in the schema',
        'deferred foreign key b names ingest_jobs.no_such_column, which the table does not have',
        'deferred foreign key c declares ON DELETE cascade; DROP TABLE core.users',
        'deferred foreign key d: its note spans lines, and the DDL writes it as one comment line',
    ]);
    assert.throws(() => emitDdl({ functions, deferred: [{ ...mutual, note: 'a\rb' }], triggers: [] }),
        /^Error: emitDdl: the schema declares what the DDL would not hold:\n {2}deferred foreign key probe_fk: its note spans lines/);
});

test('a constraint trigger is rendered as declared, after the keys, and what the DDL would not hold of one is refused', () => {
    const tables = emittedTables();
    const committed = JSON.parse(readFileSync(join(REPO, TRIGGERS), 'utf8')) as DeferredTrigger[];
    assert.deepEqual(triggerFaults(committed, tables), []);
    // The committed ones, as the DDL writes them: deferred to the commit, after every deferred key.
    assert.ok(ddl.indexOf('CREATE CONSTRAINT TRIGGER "documents_fingerprint_update" AFTER UPDATE ON "core"."documents"\n'
        + '    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.stage = 1 AND (OLD.version IS DISTINCT FROM NEW.version OR OLD.stage IS DISTINCT FROM NEW.stage))\n'
        + '    EXECUTE FUNCTION "core"."fingerprint_holds"();') > ddl.lastIndexOf('DEFERRABLE INITIALLY DEFERRED;'));
    // A row's deletion, its event's own: a project's counts kept at the commit of a transaction that deletes a unit.
    assert.ok(ddl.includes('CREATE CONSTRAINT TRIGGER "vocabulary_units_counted_delete" AFTER DELETE ON "core"."vocabulary_units"\n'
        + '    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)\n    EXECUTE FUNCTION "core"."vocabulary_counted"();'));
    const probe: DeferredTrigger = { table: 'documents', name: 'probe_trg', event: 'insert', when: 'NEW.stage > 0', function: 'fingerprint_holds', note: 'probe' };
    assert.deepEqual(triggerFaults([
        { ...probe, name: 'probe"trg' },
        { ...probe, name: 'a', table: 'no_such_table' },
        { ...probe, name: 'b', event: 'truncate' as DeferredTrigger['event'] },
        { ...probe, name: 'c', when: 'NEW.stage > 0) EXECUTE FUNCTION core.raise_gb(' },
        { ...probe, name: 'd', when: 'true; DROP TABLE core.users' },
        { ...probe, name: 'e', function: 'core.fingerprint_holds' },
        { ...probe, name: 'f', note: 'one line\nDROP TRIGGER x' },
        { ...probe, name: 'f' },
        // A member missing, as a hand-edited entry leaves it: the emitter wrote EXECUTE FUNCTION "core"."undefined"().
        { table: probe.table, name: 'g', event: probe.event, when: probe.when, note: probe.note } as DeferredTrigger,
        { ...probe, name: 'h', table: 7 as unknown as string },
    ], tables), [
        'deferred trigger probe"trg: the name probe"trg is not a plain name, which the emitter writes quoted as it is',
        'deferred trigger a names a table that is not in the schema',
        'deferred trigger b declares the event truncate',
        'deferred trigger c: its condition is not one line of balanced parentheses with no semicolon',
        'deferred trigger d: its condition is not one line of balanced parentheses with no semicolon',
        'deferred trigger e: the name core.fingerprint_holds is not a plain name, which the emitter writes quoted as it is',
        'deferred trigger f: its note spans lines, and the DDL writes it as one comment line',
        'deferred trigger f is declared twice',
        'deferred trigger g: its function is missing or no text',
        'deferred trigger h: its table is missing or no text',
        'deferred trigger h names a table that is not in the schema',
    ]);
    assert.throws(() => emitDdl({ functions, deferred: [], triggers: [{ table: probe.table, name: 'g', event: probe.event, when: probe.when, note: probe.note } as DeferredTrigger] }),
        /^Error: emitDdl: the schema declares what the DDL would not hold:\n {2}deferred trigger g: its function is missing or no text/);
    assert.throws(() => emitDdl({ functions, deferred: [], triggers: [{ ...probe, when: 'true; DROP TABLE core.users' }] }),
        /^Error: emitDdl: the schema declares what the DDL would not hold:\n {2}deferred trigger probe_trg: its condition/);
});

// ------------------------------------------------------------------ checks 2, 3 and 4

test('a table the index declares and the DDL does not create is red, naming its module; and the other way round', () => {
    const declared = new Map([['alpha', 'services/core/src/schema/one.ts'], ['gamma', 'services/core/src/schema/extra/three.mts']]);
    assert.deepEqual(declarationGaps(declared, new Set(['alpha', 'beta'])), [
        'services/core/src/schema/extra/three.mts: declares the table gamma, and the DDL does not create it: '
        + 'services/core/src/schema/index.ts, which the emitter reads, does not export it.',
        'beta: the DDL creates it, and the index declares no such table. Run ./tools/codemap-generate.',
    ]);
    assert.deepEqual(declarationGaps(new Map([['alpha', 'x.ts']]), new Set(['alpha'])), []);
});

test('a foreign key no index leads is red; a primary key, a unique or an index that leads with it holds it', () => {
    const fk = foreignKey('probe_parent_fk', 'parent_id');
    assert.deepEqual(unindexedForeignKeys([probe({ foreignKeys: [fk] })], []), [
        'core.probe: the foreign key probe_parent_fk is led by parent_id, and no index of the table leads with it. '
        + 'Postgres does not index a foreign key: declare the index beside it.',
    ]);
    const second = { config: { name: 'ix', columns: [indexed('other'), indexed('parent_id')], method: 'btree' } };
    assert.equal(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: [second] })], []).length, 1, 'a second key does not lead');
    assert.equal(unindexedForeignKeys([probe({ foreignKeys: [fk], primaryKeys: [{ name: 'probe_pk', columns: [{ name: 'a' }, { name: 'parent_id' }] }] })], []).length, 1,
        'nor does the second column of the primary key');
    assert.equal(unindexedForeignKeys([probe({ foreignKeys: [fk], uniqueConstraints: [{ name: 'uq', columns: [{ name: 'a' }, { name: 'parent_id' }] }] })], []).length, 1,
        'nor that of a unique');
    for (const held of [
        { indexes: [{ config: { name: 'ix', columns: [indexed('parent_id'), indexed('other')], method: 'btree' } }] },
        { primaryKeys: [{ name: 'probe_pk', columns: [{ name: 'parent_id' }, { name: 'a' }] }] },
        { uniqueConstraints: [{ name: 'uq', columns: [{ name: 'parent_id' }] }] },
    ]) {
        assert.deepEqual(unindexedForeignKeys([probe({ foreignKeys: [fk], ...held })], []), [], JSON.stringify(Object.keys(held)));
    }
    assert.equal(unindexedForeignKeys([probe({})], [{ ...mutual, table: 'probe', columns: ['parent_id'] }]).length, 1,
        'a mutual foreign key, declared beside the tables, is held to it too');
});

test('a foreign key led only by partial indexes is red, whatever their predicates; a full btree index holds it', () => {
    // @lesson -- a key led by partial uniques alone, each on another column's IS NOT NULL, has no index the cascade of its parent's
    // delete can use: the delete reads the whole table.
    const fk = foreignKey('probe_space_fk', 'project_id');
    const partial = (name: string, second: string) => ({
        config: { name, columns: [indexed('project_id'), indexed(second)], unique: true, where: sql.raw(`${second} IS NOT NULL`), method: 'btree' },
    });
    const both = [partial('probe_run_uq', 'run_id'), partial('probe_approval_uq', 'approval_id')];
    assert.deepEqual(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: both })], []), [
        'core.probe: the foreign key probe_space_fk is led by project_id, and no index of the table leads with it that can serve its lookup on '
        + 'every row: probe_run_uq is partial, probe_approval_uq is partial. Postgres does not index a foreign key: declare the index beside it.',
    ]);
    // The key's own column IS NOT NULL is a predicate too: the lookup could use that index, and the same unique index
    // without it holds the same rows unique, NULLs being distinct, and leads the key on every row.
    const own = { config: { name: 'probe_project_uq', columns: [indexed('project_id')], unique: true, where: sql.raw('project_id IS NOT NULL'), method: 'btree' } };
    assert.equal(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: [own] })], []).length, 1, 'a predicate the lookup implies');
    assert.equal(unindexedForeignKeys([probe({ indexes: [own] })], [{ ...mutual, table: 'probe', columns: ['project_id'] }]).length, 1, 'a mutual key as well');
    const full = { config: { name: 'probe_project_id_space_id_idx', columns: [indexed('project_id'), indexed('space_id')], unique: false, method: 'btree' } };
    assert.deepEqual(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: [...both, full] })], []), []);
    assert.deepEqual(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: [{ config: { ...own.config, where: undefined } }] })], []), [],
        'the same unique index, full');
});

test('a foreign key led only by an index of another method than btree is red: btree alone, by decision', () => {
    const fk = foreignKey('probe_parent_fk', 'parent_id');
    for (const method of ['gin', 'hash', 'gist', 'spgist', 'brin', 'hnsw']) {
        const ix = { config: { name: `probe_parent_${method}`, columns: [indexed('parent_id')], unique: false, method } };
        assert.deepEqual(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: [ix] })], []), [
            'core.probe: the foreign key probe_parent_fk is led by parent_id, and no index of the table leads with it that can serve its lookup on '
            + `every row: probe_parent_${method} is a ${method} index. Postgres does not index a foreign key: declare the index beside it.`,
        ], method);
    }
    const both = { config: { name: 'probe_parent_gin', columns: [indexed('parent_id')], unique: false, where: sql.raw('parent_id IS NOT NULL'), method: 'gin' } };
    assert.match(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: [both] })], [])[0], /probe_parent_gin is partial and is a gin index\./);
    for (const method of ['btree', undefined]) {
        const ix = { config: { name: 'probe_parent_idx', columns: [indexed('parent_id')], unique: false, method } };
        assert.deepEqual(unindexedForeignKeys([probe({ foreignKeys: [fk], indexes: [ix] })], []), [], `${method}: what the emitter writes without USING`);
    }
});

test('the schema as committed is read whole: the index and the entry point', () => {
    const declared = declaredTables();
    assert.equal(declared.get('memories'), 'services/core/src/schema/core-hierarchy.ts');
    assert.equal(declared.size, emittedTables().length);
    const deferred = JSON.parse(readFileSync(join(REPO, DEFERRED), 'utf8')) as DeferredForeignKey[];
    assert.deepEqual(unindexedForeignKeys(emittedTables(), deferred), []);
});

// ------------------------------------------------------------------ the gate, run as a script

/** A copy of what the gate reads, with this repository's dependencies, in a scratch directory. */
function copyOfTheRepository(): string {
    const dir = mkdtempSync(join(tmpdir(), 'check-ddl-gate-'));
    const modules = (at: string) => readdirSync(join(REPO, at)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => `${at}/${f}`);
    const files = ['package.json', TABLE_ACCESS, DDL, GRANTS, ...FUNCTIONS, DEFERRED, TRIGGERS, ...modules('tools/ddl'), ...modules(SCHEMA_DIR), ...DATA_MODULES, ...CONTRACT_FILES];
    for (const file of files) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        copyFileSync(join(REPO, file), join(dir, file));
    }
    symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
    return dir;
}

function gate(entry: string, ...nodeOptions: string[]): { code: number | null; out: string } {
    const run = spawnSync(process.execPath, [...nodeOptions, entry], { encoding: 'utf8', timeout: 120_000 });
    return { code: run.status, out: `${run.stdout}${run.stderr}` };
}

test('the gate, run as a script, is green on the repository and red on a hand edit, through a symbolic link too', () => {
    const dir = copyOfTheRepository();
    const link = `${dir}-link`;
    try {
        const clean = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(clean.code, 0, clean.out);
        assert.match(clean.out, /^check-ddl: clean\. .* 68 tables, byte for byte/);

        writeFileSync(join(dir, DDL), `${ddl}-- a hand edit\n`);
        const edited = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(edited.code, 1, edited.out);
        assert.match(edited.out, /services\/core\/db\/ddl\.sql:\d+: not the emission/);
        assert.match(edited.out, /check-ddl: 1 failure\(s\)/);

        // Through a link to the copy the script's path is not its real one; the gate still runs.
        symlinkSync(dir, link);
        const linked = gate(join(link, 'tools/ddl/check.ts'));
        assert.equal(linked.code, 1, linked.out);
        assert.match(linked.out, /not the emission/);
        // Under --preserve-symlinks-main the module's own filename is the link too: real paths on both sides.
        const preserved = gate(join(link, 'tools/ddl/check.ts'), '--preserve-symlinks-main');
        assert.equal(preserved.code, 1, preserved.out);
        assert.match(preserved.out, /not the emission/);
        // Imported by a process whose argv[1] names no file, the module neither runs the gate nor throws.
        const entry = pathToFileURL(join(dir, 'tools/ddl/check.ts')).href;
        const imported = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(entry)}).then(() => console.log('imported'))`, join(dir, 'no-such-file')],
            { encoding: 'utf8', timeout: 120_000 });
        assert.equal(imported.status, 0, imported.stderr);
        assert.equal(imported.stdout, 'imported\n');
    } finally {
        rmSync(link, { force: true });
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the gate, run as a script, is red on a schema that declares what the emitter does not render', () => {
    // The copy's module is edited as text, so no module of this repository declares the property.
    const dir = copyOfTheRepository();
    try {
        const module = join(dir, SCHEMA_DIR, 'core-hierarchy.ts');
        const source = readFileSync(module, 'utf8');
        const unique = source.replace('projectName: holds(\'written\', text("project_name")).notNull(),', 'projectName: holds(\'written\', text("project_name")).notNull().unique(),');
        assert.notEqual(unique, source, 'the probe must anchor on the projects table');
        writeFileSync(module, unique);
        const run = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(run.code, 1, run.out);
        assert.match(run.out, /emitDdl: the schema declares what the DDL would not hold:\n {2}core\.projects\.project_name: a column's own \.unique\(\)/);
        const written = spawnSync(process.execPath, [join(dir, 'tools/ddl/emit.ts')], { encoding: 'utf8', timeout: 120_000 });
        assert.notEqual(written.status, 0, 'the writer refuses it too, and writes nothing');
        assert.equal(readFileSync(join(dir, DDL), 'utf8'), ddl);

        // And a view the entry point exports beside the tables.
        writeFileSync(module, `${source}\nexport const probeWindow = core.view("probe_window", { id: text("id") }).existing();\n`);
        const view = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(view.code, 1, view.out);
        assert.match(view.out, /probeWindow: a view, which the DDL does not render/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the gate, run as a script, is red on what a module or Drizzle would drop, and the writer renders SET DEFAULT', () => {
    const dir = copyOfTheRepository();
    try {
        const module = join(dir, SCHEMA_DIR, 'core-hierarchy.ts');
        const source = readFileSync(module, 'utf8');
        const NAME = 'projectName: holds(\'written\', text("project_name")).notNull(),';
        const edits: Array<[string, string, string, RegExp]> = [
            ['an enum column', NAME, `${NAME} probeKind: core.enum("probe_kind", ["a", "b"])("probe_kind"),`,
                /core\.projects\.probe_kind: an enum column, whose type the DDL does not create/],
            ['an array of an enum', NAME, `${NAME} probeKinds: core.enum("probe_kind", ["a", "b"])("probe_kinds").array(),`,
                /core\.projects\.probe_kinds: an enum array column, whose type the DDL does not create/],
            ['an enum of the object form', NAME, `${NAME} probeTone: core.enum("probe_tone", { Warm: "warm" })("probe_tone"),`,
                /core\.projects\.probe_tone: an enum column, whose type the DDL does not create/],
            ['the enum option of a text column', NAME, 'projectName: holds(\'written\', text("project_name", { enum: ["a", "b"] })).notNull(),',
                /core\.projects\.project_name: a text column with Drizzle's enum option, a TypeScript type the DDL does not hold; declare the set as a CHECK/],
            ['an index given no columns', 'check("projects_status_enum",', 'index("probe_idx"), check("projects_status_enum",', /projects: a declaration Drizzle drops/],
            ['a value interpolated into a CHECK', "sql`status IN ('active','inactive','suspended','read_only')`", "sql`status IN ('active','inactive','suspended',${'read_only'})`",
                /core\.projects: the CHECK projects_status_enum interpolates a value/],
        ];
        for (const [what, old, replacement, refusal] of edits) {
            assert.equal(source.split(old).length, 2, `${what}: the probe must anchor once`);
            writeFileSync(module, source.replace(old, replacement));
            const run = gate(join(dir, 'tools/ddl/check.ts'));
            assert.equal(run.code, 1, `${what}: ${run.out}`);
            assert.match(run.out, refusal, what);
        }
        // A false entry declares nothing, in Drizzle's configuration and in the DDL: the gate stays green.
        writeFileSync(module, source.replace('check("projects_status_enum",', 'false && index("probe_idx").on(t.status), check("projects_status_enum",'));
        assert.equal(gate(join(dir, 'tools/ddl/check.ts')).code, 0, 'a false entry is no declaration');
        // SET DEFAULT over projects.owner_id, NOT NULL with no default, could never be performed: refused, and nothing
        // written. Over a code's refresh_family_id, nullable, it is written.
        const owner = "}).onDelete('restrict'), // An owner's row is not deleted under its projects";
        assert.equal(source.split(owner).length, 2);
        writeFileSync(module, source.replace(owner, "}).onDelete('set default'), // An owner's row is not deleted under its projects"));
        const refused = spawnSync(process.execPath, [join(dir, 'tools/ddl/emit.ts')], { encoding: 'utf8', timeout: 120_000 });
        assert.notEqual(refused.status, 0);
        assert.match(refused.stderr, /projects_owner_fk declares ON DELETE SET DEFAULT over owner_id, NOT NULL with no default/);
        writeFileSync(module, source);
        const access = join(dir, SCHEMA_DIR, 'identity-access.ts');
        const codes = readFileSync(access, 'utf8');
        const family = "}).onDelete('cascade'), // A code goes with the family it made.";
        assert.equal(codes.split(family).length, 2);
        writeFileSync(access, codes.replace(family, "}).onDelete('set default'), // A code goes with the family it made."));
        const link = `${dir}-link`;
        symlinkSync(dir, link);
        try {
            const written = spawnSync(process.execPath, [join(link, 'tools/ddl/emit.ts')], { encoding: 'utf8', timeout: 120_000 });
            assert.equal(written.status, 0, written.stderr);
            assert.match(written.stdout, /emit-ddl: wrote services\/core\/db\/ddl\.sql/, 'the writer runs through a symbolic link too');
            const preserved = spawnSync(process.execPath, ['--preserve-symlinks-main', join(link, 'tools/ddl/emit.ts')], { encoding: 'utf8', timeout: 120_000 });
            assert.equal(preserved.status, 0, preserved.stderr);
            assert.match(preserved.stdout, /emit-ddl: wrote services\/core\/db\/ddl\.sql/, 'and under --preserve-symlinks-main');
        } finally {
            rmSync(link, { force: true });
        }
        assert.match(readFileSync(join(dir, DDL), 'utf8'), /REFERENCES "core"\."oauth_refresh_families" \("refresh_family_id"\) ON DELETE SET DEFAULT;/);
        assert.equal(gate(join(dir, 'tools/ddl/check.ts')).code, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the gate, run as a script, reads every table\'s declarations, of a configuration of either form or of none, and refuses only what Drizzle drops', () => {
    const dir = copyOfTheRepository();
    try {
        const module = join(dir, SCHEMA_DIR, 'core-hierarchy.ts');
        const source = readFileSync(module, 'utf8');
        const imports = "uniqueIndex, uuid } from 'drizzle-orm/pg-core';";
        const config = 'check("projects_status_enum",';
        assert.equal(source.split(imports).length, 2);
        assert.equal(source.split(config).length, 2);
        writeFileSync(module, source
            .replace(imports, "pgPolicy, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';")
            // Kept by Drizzle, and so not taken for a declaration it drops: a unique on a column, an index nested one
            // level down, and a policy, which is refused once, as a policy.
            .replace(config, 'unique("projects_probe_uq").on(t.projectName), [index("projects_probe_nested_idx").on(t.projectName)], '
                + `pgPolicy("projects_probe_policy", { as: "permissive" }), ${config}`)
            // A table with no configuration, one whose configuration is an object, and an enum after them, in the
            // order the entry point's namespace lists them.
            + 'export const probeBare = core.table("probe_bare", { id: text("id").primaryKey() });\n'
            + 'export const probeObject = core.table("probe_object", { id: text("id").primaryKey() }, () => ({ ix: index("probe_object_ix") }));\n'
            + 'export const probeOrphan = core.enum("probe_orphan", ["a"]);\n');
        // The schema exported again, under a name that is not its own.
        const schemas = join(dir, SCHEMA_DIR, 'schemas.ts');
        writeFileSync(schemas, `${readFileSync(schemas, 'utf8')}export const coreAgain = core;\n`);
        const run = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(run.code, 1, run.out);
        assert.match(run.out, /probeObject: a declaration Drizzle drops/, 'the object form of a configuration is read');
        assert.match(run.out, /probeOrphan: an enum type, which the DDL does not render/, 'a table with no configuration stops nothing');
        assert.doesNotMatch(run.out, /projects: a declaration Drizzle drops/, 'a unique, a nested index and a policy are kept');
        assert.match(run.out, /core\.projects: 1 row-level security policy/);
        assert.doesNotMatch(run.out, /coreAgain/, 'a schema is known by its name, not by its export');
        assert.doesNotMatch(run.out, /TypeError|is not a function/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the gate, run as a script, holds every foreign key to an index, the mutual ones too, and needs the index', () => {
    const dir = copyOfTheRepository();
    try {
        const emit = () => {
            const written = spawnSync(process.execPath, [join(dir, 'tools/ddl/emit.ts')], { encoding: 'utf8', timeout: 120_000 });
            assert.equal(written.status, 0, written.stderr);
        };
        const module = join(dir, SCHEMA_DIR, 'identity-access.ts');
        const source = readFileSync(module, 'utf8');
        const own = source.split('\n').filter((line) => line.includes('index("oauth_codes_refresh_family_idx")'));
        assert.equal(own.length, 1, 'the probe must anchor on the one index of oauth_codes.refresh_family_id');
        writeFileSync(module, source.replace(`${own[0]}\n`, ''));
        emit();
        const dropped = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(dropped.code, 1, dropped.out);
        assert.match(dropped.out, /core\.oauth_codes: the foreign key oauth_codes_refresh_family_fk is led by refresh_family_id, and no index of the table leads with it/);
        writeFileSync(module, source);
        emit();

        const mutual = join(dir, DEFERRED);
        const keys = readFileSync(mutual, 'utf8');
        const probeKey = { table: 'audit_logs', name: 'probe_holder_fk', columns: ['target_doc_path'], ref_table: 'users',
            ref_columns: ['subject'], on_delete: 'no action', note: 'probe' };
        writeFileSync(mutual, JSON.stringify([...JSON.parse(keys) as DeferredForeignKey[], probeKey], null, 1));
        emit();
        const unled = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(unled.code, 1, unled.out);
        assert.match(unled.out, /core\.audit_logs: the foreign key probe_holder_fk is led by target_doc_path/);
        writeFileSync(mutual, keys);
        emit();

        writeFileSync(join(dir, TABLE_ACCESS), '');
        const blind = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(blind.code, 1, blind.out);
        assert.match(blind.out, /index\/table_access\.jsonl: declares no table\. Run \.\/tools\/codemap-generate\./);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the gate, run as a script, is red on a module the entry point leaves out', () => {
    const dir = copyOfTheRepository();
    try {
        const rows = readFileSync(join(dir, TABLE_ACCESS), 'utf8');
        writeFileSync(join(dir, TABLE_ACCESS),
            `${rows}${JSON.stringify({ table: 'gate15_probe', module: `${SCHEMA_DIR}/probe.ts`, mode: 'define', file: `${SCHEMA_DIR}/probe.ts`, line: 1 })}\n`);
        const run = gate(join(dir, 'tools/ddl/check.ts'));
        assert.equal(run.code, 1, run.out);
        assert.match(run.out, /probe\.ts: declares the table gate15_probe, and the DDL does not create it/);
        assert.match(run.out, /check-ddl: 1 failure\(s\)/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
