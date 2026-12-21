// The census of the readers of the policy path's columns (columnReaders.ts) on this tree, and each way it reads or refuses, planted in a
// copy of the tree's texts: a column read by no statement of the product, by its name; a read only where the statement binds the alias to
// the table, in its own scope or one around it, through a fragment its module splices in, or off Drizzle's table imported from the schema;
// a suite's, a testing/ module's, a tool's or the schema's own read none; a column declared read outside the product that a statement
// reads, or that is gone; and each name the tree holds out planted back, by its kind and name.
// @lesson -- red with core.audit_logs.severity on the schema, a column no statement reads, its index written at every audit line; and with
// the custody's own copy of the reply signer's type beside packages/seal's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KNOWN_REMOVALS, READ_OUTSIDE, REMOVAL_KINDS, TABLES, census, removalsBack, type RemovalKind } from './columnReaders.ts';
import { tree } from './tree.ts';

const TREE = tree().files;
const BASE = census(TREE);

/** The census of the tree with `texts` planted, each a path and its text. */
const planted = (texts: Readonly<Record<string, string>>) => census(new Map([...TREE, ...Object.entries(texts)]));

const SCHEMA = 'services/core/src/schema/policy.ts';
const TABLE_HEAD = 'exitSwitches = core.table("exit_switches", {';
/** The switches' table with a column `note` more, which a planted statement writes or reads. */
const WITH_NOTE = { [SCHEMA]: TREE.get(SCHEMA)!.replace(TABLE_HEAD, `${TABLE_HEAD}\n    note: text("note"),`) };
const MODULE = 'services/core/src/repositories/strayProbe.ts';
/** A module of the product that runs `text` as SQL, on its line 2. */
const probe = (text: string) => `import { sql } from 'drizzle-orm';\nexport const probe = (db) => db.execute(sql\`${text}\`);\n`;
const UNREAD = ['core.exit_switches.note: no statement of the product reads it'];
const readerless = (texts: Readonly<Record<string, string>>) => planted({ ...WITH_NOTE, ...texts }).readerless;

test('every column of the policy path\'s tables is read by a statement of the product or declared read outside it, no declaration contradicted, no removal back', () => {
    assert.deepEqual([BASE.readerless, BASE.contradicted, BASE.back], [[], [], []]);
    assert.ok(TREE.get(SCHEMA)!.includes(TABLE_HEAD), 'the probe anchors on the switches\' table');
    for (const table of TABLES) assert.ok((BASE.columns.get(table) ?? []).length > 0, `${table}: its columns read off the schema`);
    // Not vacuous: the SQL text's reads by alias, a fragment's, Drizzle's, each found where the tree holds it.
    const at = (column: string, file: string) => BASE.readers.some((r) => `${r.table}.${r.column}` === column && r.file === file);
    assert.ok(at('exit_switches.release_policy', 'services/core/src/repositories/exitSwitches.ts'), 'the switches\' column, by its alias');
    assert.ok(at('apps.request_fingerprint', 'services/core/src/repositories/apps.ts'), 'an app\'s, in the fragment of its JSON, spliced with its alias');
    assert.ok(at('release_audits.expires_at', 'services/core/src/repositories/auditSweep.ts'), 'a table given its fragment as SQL');
    assert.ok(at('api_keys.client_key_thumbprint', 'services/core/src/repositories/apiKeys.ts'), 'Drizzle\'s, off the table\'s object');
    assert.ok(READ_OUTSIDE.every(([table, , why]) => TABLES.includes(table) && why.length > 0), 'each declared with why');
});

test('@lesson a column of the path\'s tables no statement of the product reads is red by its name, a writer of it none; a reader planted, the control', () => {
    assert.deepEqual(readerless({ [MODULE]: probe("INSERT INTO core.exit_switches (project_id, family, clear_policy, note) VALUES ('p', 'PERSON', 'on_request', 'n')") }), UNREAD);
    assert.deepEqual(readerless({ [MODULE]: probe("UPDATE core.exit_switches SET note = 'n' WHERE project_id = 'p'") }), UNREAD, 'a SET names it, and reads nothing');
    assert.deepEqual(readerless({ [MODULE]: probe('SELECT s.note FROM core.exit_switches s') }), []);
});

test('a read is an alias the statement binds to the table, in its scope or one around it: never a bare name, nor an alias an inner scope binds to a CTE, a subquery, a function\'s rows or another table', () => {
    for (const text of [
        'SELECT note FROM core.exit_switches WHERE project_id = 1',
        'WITH asked AS (SELECT 1 AS note) SELECT a.note FROM asked a',
        'SELECT (SELECT s.note FROM held s) FROM core.exit_switches s',
        'SELECT (SELECT s.note FROM (SELECT 1 AS note) AS s) FROM core.exit_switches s',
        "SELECT (SELECT s.note FROM pg_catalog.unnest(ARRAY['n']) WITH ORDINALITY AS s (note, n)) FROM core.exit_switches s",
        'SELECT (SELECT s.note FROM ROWS FROM (pg_catalog.unnest(ARRAY[1])) AS s (note)) FROM core.exit_switches s',
        'SELECT (SELECT s.note FROM core.projects s) FROM core.exit_switches s',
        'SELECT (SELECT s.note FROM core.projects p, held s) FROM core.exit_switches s',
        'SELECT 1 FROM core.exit_switches s; SELECT s.note FROM core.projects p',
    ]) assert.deepEqual(readerless({ [MODULE]: probe(text) }), UNREAD, text);
    for (const text of [
        'SELECT s.note FROM core.exit_switches AS s',
        'SELECT exit_switches.note FROM core.exit_switches',
        'SELECT core.exit_switches.note FROM core.exit_switches',
        'SELECT (SELECT s.note) FROM core.exit_switches s',
        'SELECT s.note FROM core.projects p, core.exit_switches s',
        'SELECT 1 FROM core.projects p WHERE EXISTS (SELECT 1 FROM core.exit_switches s WHERE s.note = p.project_id)',
        'SELECT 1 FROM core.projects p JOIN ONLY core.exit_switches s ON s.note = p.project_id',
        'SELECT (SELECT s.note WHERE true IS DISTINCT FROM s) FROM core.exit_switches s',
        'SELECT (SELECT s.note FOR UPDATE OF s) FROM core.exit_switches s',
        'UPDATE core.exit_switches s SET family = s.note WHERE true',
        'DELETE FROM core.exit_switches s USING core.projects p WHERE s.note = p.project_id',
        "INSERT INTO core.exit_switches AS s (project_id) VALUES ('p') RETURNING s.note",
        'SELECT "S".note FROM core.exit_switches "S"',
    ]) assert.deepEqual(readerless({ [MODULE]: probe(text) }), [], text);
});

test('a fragment the module builds is read where it is spliced in: sql.raw\'s alias a literal argument, a table handed to it as SQL, a constant of SQL; a value is none', () => {
    const module = (...lines: string[]) => ["import { sql } from 'drizzle-orm';", ...lines].join('\n');
    const raw = "const NOTE = (alias) => sql.raw(`pg_catalog.lower(${alias}.note)`);";
    assert.deepEqual(readerless({ [MODULE]: module(raw, "export const probe = (db) => db.execute(sql`SELECT ${NOTE('s')} FROM core.exit_switches s`);") }), []);
    assert.deepEqual(readerless({ [MODULE]: module(raw, 'export const probe = (db, a) => db.execute(sql`SELECT ${NOTE(a)} FROM core.exit_switches s`);') }), UNREAD,
        'its alias no literal');
    assert.deepEqual(readerless({ [MODULE]: module(raw, "export const probe = (db) => db.execute(sql`SELECT ${NOTE('s')} FROM core.projects s`);") }), UNREAD,
        'its alias another table\'s');
    const ended = 'const ended = (table) => sql`(SELECT e.note FROM ${table} e)`;';
    assert.deepEqual(readerless({ [MODULE]: module(ended, 'export const probe = (db) => db.execute(sql`SELECT 1 FROM ${ended(sql`core.exit_switches`)} x`);') }), []);
    assert.deepEqual(readerless({ [MODULE]: module(ended, "export const probe = (db) => db.execute(sql`SELECT 1 FROM ${ended('core.exit_switches')} x`);") }), UNREAD,
        'a string in Drizzle\'s template is a parameter\'s value');
    assert.deepEqual(readerless({ [MODULE]: module('const ORDER = sql`s.note`;', 'export const probe = (db) => db.execute(sql`SELECT 1 FROM core.exit_switches s ORDER BY ${ORDER}`);') }), []);
    assert.deepEqual(readerless({ [MODULE]: module("const ORDER = 's.note';", 'export const probe = (db) => db.execute(sql`SELECT 1 FROM core.exit_switches s ORDER BY ${ORDER}`);') }), UNREAD,
        'a string constant is a value too');
});

test('Drizzle\'s read is a column off the table\'s object imported from the schema; the same name off another object reads none', () => {
    const drizzle = (from: string) => [`import { exitSwitches } from '${from}';`, "import { eq } from 'drizzle-orm';",
        "export const probe = (db) => db.select({ one: exitSwitches.family }).from(exitSwitches).where(eq(exitSwitches.note, 'n'));"].join('\n');
    assert.deepEqual(readerless({ [MODULE]: drizzle('../schema/index.ts') }), []);
    assert.deepEqual(readerless({ [MODULE]: ["import * as schema from '../schema/index.ts';", 'export const probe = (db) => db.select({ one: schema.exitSwitches.note }).from(schema.exitSwitches);'].join('\n') }), []);
    assert.deepEqual(readerless({ [MODULE]: drizzle('./switches.ts') }), UNREAD, 'an object of the module\'s own name, not the schema\'s');
    assert.deepEqual(readerless({ [MODULE]: ["import { apps } from '../schema/index.ts';", 'const exitSwitches = { note: 1 };',
        'export const probe = () => [apps.name, exitSwitches.note];'].join('\n') }), UNREAD, 'beside a table of the schema\'s, an object of the table\'s name');
    for (const imported of ["import type { exitSwitches } from '../schema/index.ts';", "import { type exitSwitches, apps } from '../schema/index.ts';"]) {
        assert.deepEqual(readerless({ [MODULE]: [imported, 'export const probe = () => exitSwitches.note;'].join('\n') }), UNREAD, `a type's import reads nothing: ${imported}`);
    }
});

test('the product\'s statements alone: a suite\'s, a testing/ module\'s, a tool\'s and the schema\'s own read none; the reviewed SQL\'s functions do', () => {
    for (const file of ['services/core/src/repositories/strayProbe.test.ts', 'services/core/src/repositories/testing/strayProbe.ts', 'tools/db/strayProbe.ts',
        'services/core/src/schema/strayProbe.ts']) assert.deepEqual(readerless({ [file]: probe('SELECT s.note FROM core.exit_switches s') }), UNREAD, file);
    assert.deepEqual(readerless({ 'services/core/db/stray_probe.sql': 'CREATE FUNCTION core.stray_probe() RETURNS text LANGUAGE sql AS $$ SELECT s.note FROM core.exit_switches s $$;\n' }), []);
    assert.deepEqual(readerless({ 'services/core/db/ddl.sql': `${TREE.get('services/core/db/ddl.sql')}SELECT s.note FROM core.exit_switches s;\n` }), UNREAD, 'the emission is none');
});

test('@lesson a column declared read outside the product is red where a statement starts reading it, and where it is gone from the schema', () => {
    for (const [table, column] of READ_OUTSIDE) {
        assert.deepEqual(planted({ [MODULE]: probe(`SELECT x.${column} FROM core.${table} x`) }).contradicted,
            [`core.${table}.${column}: declared read outside the product, and ${MODULE}:2 reads it`], `${table}.${column}`);
    }
    const file = 'services/core/src/schema/release-audits.ts';
    const gone = TREE.get(file)!.split('\n').filter((line) => !line.includes('text("released_to")')).join('\n');
    assert.deepEqual(planted({ [file]: gone }).contradicted, ['core.release_audits.released_to: declared read outside the product, and no such column']);
});

/** The tree with `removal` back where it was taken from, and what the census then says of it. */
function plantBack(removal: (typeof KNOWN_REMOVALS)[number]): { readonly files: Map<string, string>; readonly said: RegExp } {
    const files = new Map(TREE);
    const [where] = removal.where;
    const name = removal.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (removal.kind === 'module') files.set(where!, 'export {};\n');
    if (removal.kind === 'symbol') {
        const [owner, member] = removal.name.split('.');
        files.set(where!, `${files.get(where!) ?? ''}\n${member === undefined ? `export const ${owner} = 0;` : `export class ${owner} { ${member}() { return 0; } }`}\n`);
    }
    if (removal.kind === 'value') {
        const file = where!.endsWith('/') ? `${where}stray.ts` : where!;
        files.set(file, `${files.get(file) ?? ''}\nexport const stray = '${removal.name}';\n`);
        return { files, said: new RegExp(`^value ${name}: back in ${file.replace(/[.]/g, '\\.')}$`) };
    }
    if (removal.kind === 'column') {
        const [table, column] = removal.name.split('.');
        const head = `core.table("${table}", {`;
        assert.ok(files.get(where!)!.includes(head), `${removal.name}: its table in ${where}`);
        files.set(where!, files.get(where!)!.replace(head, `${head}\n    stray: text("${column}"),`));
    }
    return { files, said: new RegExp(`^${removal.kind} ${name}: back (?:at|in) ${where!.replace(/[.]/g, '\\.')}(?::\\d+)?$`) };
}

test('@lesson each name the tree holds out is held out by its kind and name: planted in the tree, it is red, and it alone', () => {
    assert.equal(new Set(KNOWN_REMOVALS.map((r) => `${r.kind} ${r.name}`)).size, KNOWN_REMOVALS.length, 'each once');
    for (const removal of KNOWN_REMOVALS) {
        const { files, said } = plantBack(removal);
        const back = removalsBack(files);
        assert.equal(back.length, 1, `${removal.kind} ${removal.name}: ${back.join('; ')}`);
        assert.match(back[0]!, said);
    }
});

// @lesson -- red with a kind of removal the census reads that no entry of its list has: code that holds nothing out, read, built and gated all the same.
test('@lesson each kind of removal the census reads holds out an entry of its list: none for a removal still to come', () => {
    assert.deepEqual(REMOVAL_KINDS.filter((kind) => !KNOWN_REMOVALS.some((removal) => removal.kind === kind)), []);
});

test('each kind of removal, planted: a module, a declaration and a class\'s member, a value in a file or a folder, a column; a name beside it, not', () => {
    const kinds: ReadonlyArray<readonly [RemovalKind, string, readonly string[]]> = [
        ['module', 'the stray module', ['tools/census/stray.ts']], ['symbol', 'strayDeclared', ['tools/census/tree.ts']],
        ['symbol', 'StrayClass.strayMember', ['tools/census/tree.ts']], ['value', 'stray_value', ['packages/surface/emitted/']],
        ['value', 'STRAY_CODE', ['tools/census/tree.ts']], ['column', 'exit_switches.stray_column', [SCHEMA]],
    ];
    assert.deepEqual([...new Set(kinds.map(([kind]) => kind))].sort(), [...REMOVAL_KINDS].sort(), 'each kind planted');
    for (const [kind, name, where] of kinds) {
        const removal = { kind, name, where };
        assert.deepEqual(removalsBack(TREE, [removal]), [], `${kind}: out`);
        const { files, said } = plantBack(removal);
        assert.match(removalsBack(files, [removal]).join(), said, `${kind}: back`);
    }
    // Beside it: a value spoken in another file, a class's member of another class, the census's own list.
    const beside = new Map([...TREE, ['packages/surface/src/stray.ts', "export const stray = 'stray_value';\n"],
        ['tools/census/tree.ts', `${TREE.get('tools/census/tree.ts')}\nexport class Other { strayMember() { return 0; } }\n`]]);
    assert.deepEqual(removalsBack(beside, kinds.map(([kind, name, where]) => ({ kind, name, where }))), []);
});
