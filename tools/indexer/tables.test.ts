// table_access: which statement reads or writes which table, resolved from the query form.
//
// @lesson -- the `access-mode-is-resolved` invariant holds every `unknown` reach of a table at
// zero, so a query form the indexer does not know turns it red. This file pins each form the
// indexer reads -- and that a form it does NOT know still comes out `unknown`, because that
// is the half that keeps the invariant a tripwire instead of a formality.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Project } from 'ts-morph';
import { accessRows, declaredSymbols, defineRows } from './tables.ts';

// A reference is resolved by the type checker, so the schema a fixture imports has to exist.
// Laid out as the real one is: an index that re-exports the module declaring the tables.
const TABLES = [
    'declare const core: { table(name: string, columns: object): unknown };',
    "export const memories = core.table('memories', {});",
    "export const documents = core.table('documents', {});",
    "export const projects = core.table('projects', {});",
    "export const SCHEMA_OWNERS = ['core'];",
].join('\n');

/** accessRows for `source` as a core repository module, beside the schema and any `others`, in a checkout at `root`. */
function rows(source: string, others: Record<string, string> = {}, root = '') {
    const project = new Project({ useInMemoryFileSystem: true });
    const tables = project.createSourceFile(`${root}services/core/src/schema/tables.ts`, TABLES);
    project.createSourceFile(`${root}services/core/src/schema/index.ts`, "export * from './tables.ts';");
    for (const [path, text] of Object.entries(others)) project.createSourceFile(`${root}${path}`, text);
    const sf = project.createSourceFile(`${root}services/core/src/repositories/r.ts`, source);
    const defined = new Map(declaredSymbols('services/core/src/schema/tables.ts', tables));
    return accessRows('services/core/src/repositories/r.ts', sf, defined)
        .map((r) => `${r.table} ${r.mode} ${r.line}`).sort();
}

/** An `unknown` row for every table the schema declares, at `line`. */
const everyTable = (line: number) => ['documents', 'memories', 'projects'].map((t) => `${t} unknown ${line}`);

/**
 * The memories rows of a module that inserts into memories at line 4 and deletes from
 * documents at line 5, with `lines` from line 6: a raw statement no row reports leaves
 * 'memories write 4' alone.
 */
const beside = (...lines: string[]) => rows([
    "import { sql } from 'drizzle-orm';",
    "import { memories, documents } from '../schema/index.ts';",
    'export async function f(tx: any, client: any, hard: boolean, ids: string[]) {',
    '  await tx.insert(memories).values({});',
    '  await tx.delete(documents);',
    ...lines,
    '}',
    'declare function helper(...x: unknown[]): unknown;',
    'declare function withRls(...x: unknown[]): any;',
].join('\n')).filter((r) => r.startsWith('memories '));
const written = ['memories write 4'];
/** What `beside` gives for a line that reaches memories, at line 6, in a form no row resolves. */
const raw = ['memories unknown 6', 'memories write 4'];
/** A raw DELETE whose one symbol is a column of memories. */
const DELETE = 'sql`DELETE FROM core.memories WHERE ${memories.memoryId} = 1`';

test('a table is declared on a schema object and by pgTable, unqualified, each at its line; another call, and a name that is no literal, declare none', () => {
    const sf = new Project({ useInMemoryFileSystem: true }).createSourceFile('services/core/src/schema/tables.ts', [
        "export const logs = core.table('audit_logs', {});",
        "export const open = pgTable('audit_logs_open', {});",
        'export const named = core.table(name, {});',
        "export const other = core.view('audit_logs_seen', {});",
    ].join('\n'));
    assert.deepEqual(defineRows('services/core/src/schema/tables.ts', sf).map((r) => `${r.table} ${r.mode} ${r.line}`),
        ['audit_logs define 1', 'audit_logs_open define 2']);
});

test('insert, update and delete write; from and joins read; each at the line of its statement', () => {
    assert.deepEqual(rows([
        "import { memories, documents, projects } from '../schema/index.ts';",
        'export async function f(db: any) {',
        '  await db.insert(memories).values({});',
        '  await db.update(memories).set({ summary: null }).where(memories.memoryId);',
        '  await db.delete(documents);',
        '  await db.select({ id: memories.memoryId }).from(memories).innerJoin(projects, memories.projectId);',
        '  await db.select().from(memories)',
        '    .leftJoin(projects, on)',
        '    .rightJoin(projects, on)',
        '    .fullJoin(projects, on)',
        '    .crossJoin(projects);',
        '}',
    ].join('\n')), ['documents write 5', 'memories read 6', 'memories read 7', 'memories write 3', 'memories write 4', 'projects read 10', 'projects read 11',
        'projects read 6', 'projects read 8', 'projects read 9']);
});

test('a statement spread over lines is counted at the line of its method token, not where its chain starts', () => {
    // @lesson -- a statement on one line has its method token and the start of the chain it ends
    // on that line, and cannot tell the two rules apart: counted at the chain's start, the rule
    // the comment in tables.ts rejects, read rows of the index move.
    assert.deepEqual(rows([
        "import { memories, documents } from '../schema/index.ts';",
        'export async function f(db: any) {',
        '  await db.select({ id: memories.memoryId })',
        '    .from(memories)',
        '    .where(memories.ownerId);',
        '  await db',
        '    .insert(',
        '      documents,',
        '    )',
        '    .values({});',
        '}',
    ].join('\n')), ['documents write 7', 'memories read 4']);
});

test('a column reference is not an access of its own, and neither is a type position', () => {
    assert.deepEqual(rows([
        "import { memories, documents } from '../schema/index.ts';",
        'type Row = typeof memories.$inferSelect;',
        'export const target = [documents.ownerId, documents.memoryType];',
        'export async function f(db: any) { await db.insert(documents).values({}).onConflictDoUpdate({ target }); }',
    ].join('\n')), ['documents write 4']);
});

test('a table handed to anything else is unknown, at the reference -- the tripwire stays live', () => {
    assert.deepEqual(rows([
        "import { memories } from '../schema/index.ts';",
        'declare function helper(t: unknown): void;',
        'helper(memories);',
        'export const alias = memories;',
        // The two places the checker names the property or the export rather than the import:
        // the table is handed over all the same.
        'export const tables = { memories };',
        'export { memories };',
    ].join('\n')), ['memories unknown 3', 'memories unknown 4', 'memories unknown 5', 'memories unknown 6']);
});

test('a table imported and never used is unknown, at the import', () => {
    assert.deepEqual(rows("import { memories } from '../schema/index.ts';\nexport const x = 1;"), ['memories unknown 1']);
});

test('aliased and namespace imports are followed, not skipped', () => {
    assert.deepEqual(rows("import { memories as m } from '../schema/index.ts';\nexport const f = (db: any) => db.insert(m);"),
        ['memories write 2']);
    assert.deepEqual(rows([
        "import * as schema from '../schema/index.ts';",
        'export const f = (db: any) => db.select().from(schema.memories).where(schema.memories.ownerId);',
        'export const g = (db: any) => db.update(schema.documents);',
    ].join('\n')), ['documents write 3', 'memories read 2']);
});

test('a default import is followed to the table or the namespace it resolves to', () => {
    // @lesson -- a default import is bound as named and namespace imports are: unbound, a table
    // exported as a default and imported as one gives no row at all, who-writes leaves the delete
    // out, and access-mode-is-resolved stays green.
    const via = (text: string) => ({ 'services/core/src/repositories/d.ts': text });
    assert.deepEqual(rows("import memoriesTable from './d.ts';\nexport const f = (tx: any) => tx.delete(memoriesTable);",
        via("export { memories as default } from '../schema/index.ts';")), ['memories write 2']);
    assert.deepEqual(rows("import m from './d.ts';\nexport const f = (tx: any) => tx.select().from(m);",
        via("import { memories } from '../schema/index.ts';\nexport default memories;")), ['memories read 2']);
    const namespace = via("import * as schema from '../schema/index.ts';\nexport default schema;");
    assert.deepEqual(rows("import s from './d.ts';\nexport const f = (tx: any) => tx.insert(s.documents);", namespace),
        ['documents write 2']);
    // Imported and never used, a namespace reaches every table it holds, whatever the import's form.
    assert.deepEqual(rows("import s from './d.ts';\nexport const x = 1;", namespace), everyTable(1));
});

test('a namespace import reached any way but schema.<table> is unknown for every table it exports', () => {
    // @lesson -- red with only `schema.<table>` producing a row: destructured, indexed, handed
    // over whole or never used, a namespace import of the schema produces none, who-writes leaves
    // the write out, and access-mode-is-resolved is green over it.
    const ns = "import * as schema from '../schema/index.ts';";
    assert.deepEqual(rows([ns, 'const { memories } = schema;', 'export const f = (db: any) => db.insert(memories);'].join('\n')),
        everyTable(2));
    assert.deepEqual(rows([ns, "export const f = (db: any) => db.delete(schema['memories']);"].join('\n')), everyTable(2));
    assert.deepEqual(rows([ns, 'declare function helper(s: unknown): void;', 'helper(schema);'].join('\n')), everyTable(3));
    assert.deepEqual(rows([
        ns,
        'declare function drizzle(url: string, config: object): unknown;',
        "export const db = drizzle('postgres://', { schema });",
    ].join('\n')), everyTable(3));
    assert.deepEqual(rows([ns, 'export const x = 1;'].join('\n')), everyTable(1));
    // A member that is not a table reaches no table.
    assert.deepEqual(rows([ns, 'export const owners = schema.SCHEMA_OWNERS;'].join('\n')), []);
});

test('a namespace re-exported and imported by name, or held by another namespace, is followed to its tables', () => {
    // @lesson -- a schema namespace re-exported by a barrel (`export * as schema`) and imported
    // by name is followed to its tables: unfollowed, it gives no row at all, who-writes leaves
    // the write out, and access-mode-is-resolved stays green.
    const barrel = { 'services/core/src/repositories/barrel.ts': "export * as schema from '../schema/index.ts';" };
    assert.deepEqual(rows("import { schema } from './barrel.ts';\nexport const f = (db: any) => db.insert(schema.memories);", barrel),
        ['memories write 2']);
    assert.deepEqual(rows("import { schema as s } from './barrel.ts';\nexport const f = (db: any) => db.select().from(s.documents);",
        barrel), ['documents read 2']);
    assert.deepEqual(rows("import * as b from './barrel.ts';\nexport const f = (db: any) => db.delete(b.schema.projects);", barrel),
        ['projects write 2']);
    // Imported and never used, it reaches every table it holds, as a namespace import does.
    assert.deepEqual(rows("import { schema } from './barrel.ts';\nexport const x = 1;", barrel), everyTable(1));
    // Two barrels that re-export each other are walked once each, not forever.
    assert.deepEqual(rows("import * as a from './a.ts';\nexport const f = (db: any) => db.insert(a.b.a.schema.memories);", {
        'services/core/src/repositories/a.ts': "export * as b from './b.ts';\nexport * as schema from '../schema/index.ts';",
        'services/core/src/repositories/b.ts': "export * as a from './a.ts';",
    }), ['memories write 2']);
});

test('a member of a namespace is resolved by symbol, not by its name', () => {
    // @lesson -- red with `ns.<table>` resolved by the member's NAME, which reads a same-named
    // export of any module as the table and misses a table re-exported under another name.
    assert.deepEqual(rows([
        "import * as mixed from './mixed.ts';",
        'export const f = (db: any) => db.insert(mixed.memories);',
        'export const g = (db: any) => db.delete(mixed.stored);',
    ].join('\n'), {
        'services/core/src/repositories/mixed.ts': "export const memories = [];\nexport { documents as stored } from '../schema/index.ts';",
    }), ['documents write 3']);
});

test('a namespace in a type reaches no table unless a raw template or an execute holds it, as with a named import', () => {
    // @lesson -- the namespace form asks whether an `execute` is handed a type position before it
    // skips it, so a row type inside an execute is `unknown` through a namespace as through a
    // named import. And a type outside one is no reach: the first assertion pins it.
    const ns = "import * as schema from '../schema/index.ts';";
    assert.deepEqual(rows([ns, 'export type Row = typeof schema.memories.$inferSelect;', 'export type All = typeof schema;'].join('\n')), []);
    const select = (type: string) => `export const g = (tx: any) => tx.execute(sql<${type}>\`SELECT * FROM core.memories\`);`;
    const sql = "import { sql } from 'drizzle-orm';";
    assert.deepEqual(rows([sql, "import { memories } from '../schema/index.ts';", select('typeof memories.$inferSelect')].join('\n')),
        ['memories unknown 3']);
    assert.deepEqual(rows([sql, ns, select('typeof schema.memories.$inferSelect')].join('\n')), ['memories unknown 3']);
    assert.deepEqual(rows([sql, ns, select('typeof schema')].join('\n')), everyTable(3));
    // The same raw template handed to a helper instead is raw on its own: no execute is needed.
    assert.deepEqual(rows([sql, ns, 'declare function helper(q: unknown): void;',
        'helper(sql<typeof schema>`SELECT * FROM core.memories`);'].join('\n')), everyTable(4));
});

test('a type-only import is not an access', () => {
    assert.deepEqual(rows("import type { memories } from '../schema/index.ts';\nexport type T = typeof memories;"), []);
});

test('a table or column inside raw SQL is unknown where it sits, and a column alone accounts for nothing', () => {
    // @lesson -- a column reference accounts for no table: if it did, a module whose only reach
    // is raw SQL -- the UPDATE below -- would give no row, not the write, not even `unknown`,
    // and who-writes would leave it out under a green access-mode-is-resolved.
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import { memories } from '../schema/index.ts';",
        'export async function tombstone(tx: any, id: string) {',
        '  await tx.execute(sql`UPDATE core.memories SET deleted_at = now() WHERE ${memories.memoryId} = ${id}`);',
        '}',
    ].join('\n')), ['memories unknown 4']);
    // A classified statement elsewhere in the module does not hide a raw one.
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import { memories } from '../schema/index.ts';",
        'export async function f(tx: any, v: string) {',
        '  await tx.insert(memories).values({});',
        '  return tx.execute(sql`SELECT ${memories.memoryId} FROM core.memories',
        '    ORDER BY ${memories.embedding} <=> ${v}`);',
        '}',
    ].join('\n')), ['memories unknown 5', 'memories unknown 6', 'memories write 4']);
    // Nor does building the SQL apart from the `execute` that runs it.
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import { memories } from '../schema/index.ts';",
        'export async function f(tx: any, ids: string[]) {',
        '  await tx.insert(memories).values({});',
        '  const stale = sql`UPDATE core.memories SET summary = NULL WHERE ${memories.memoryId} = ANY(${ids})`;',
        '  await tx.execute(stale);',
        '}',
    ].join('\n')), ['memories unknown 5', 'memories write 4']);
    // A row type is part of the raw template it types; a builder handed to an `execute` is
    // still a builder, which names its table.
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import { memories } from '../schema/index.ts';",
        'export const f = (tx: any) => tx.execute(tx.select().from(memories));',
        'export const g = (tx: any) => tx.execute(sql<typeof memories.$inferSelect>`SELECT * FROM core.memories`);',
    ].join('\n')), ['memories read 3', 'memories unknown 4']);
    assert.deepEqual(rows([
        "import { memories } from '../schema/index.ts';",
        'export const target = [memories.ownerId, memories.memoryType];',
    ].join('\n')), ['memories unknown 1']);
});

test('a template a classified statement holds, or a const used only there, is columns, unless an execute is handed it; a chain ending in .execute() is a builder', () => {
    // @lesson -- a column in a template a classified statement holds, or a const used only there,
    // is no raw SQL: taken for it, a fragment built apart and handed to a builder (`.where(live)`
    // below) would come out `unknown`, access-mode-is-resolved red with no raw SQL anywhere.
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import { memories, documents } from '../schema/index.ts';",
        'export async function f(tx: any) {',
        '  await tx.select({ live: sql`count(${memories.memoryId})` }).from(memories)',
        '    .where(sql`${memories.deletedAt} IS NULL`);',
        '  await tx.insert(documents).values({}).onConflictDoUpdate({',
        '    set: { pointCount: sql`${documents.pointCount} + excluded.point_count` },',
        '  });',
        '  await tx.select().from(memories).execute();',
        // A template nested in the const's is part of it: the outermost template decides.
        '  const live = sql`${memories.deletedAt} IS NULL AND ${sql`${memories.ownerId} IS NOT NULL`}`;',
        '  return tx.select().from(memories).where(live);',
        '}',
    ].join('\n')), ['documents write 6', 'memories read 11', 'memories read 4', 'memories read 9']);
    // A statement in such a const's template is classified in turn, and accounts for a const
    // used in it: two consts deep, nothing is raw.
    assert.deepEqual(beside(
        '  const inner = sql`${memories.memoryId} = 1`;',
        '  const sub = sql`(${tx.select({ id: documents.memoryId }).from(documents).where(inner)})`;',
        '  await tx.select().from(memories).where(sql`${memories.memoryId} IN ${sub}`);',
    ), ['memories read 8', 'memories write 4']);
});

test('a statement in a function handed to an execute keeps its mode: a function body is not what the call runs', () => {
    // @lesson -- the execute test stops at a function: walking up through one, a builder write in
    // a callback handed to any `execute` would come out `unknown`, its write row lost and
    // access-mode-is-resolved red over a statement this file can classify.
    assert.deepEqual(rows([
        "import { memories, documents, projects } from '../schema/index.ts';",
        'export async function f(runner: any, tx: any) {',
        '  await runner.execute(async () => {',
        '    await tx.insert(memories).values({});',
        '  });',
        '  await runner.execute(function () { return tx.select().from(documents); });',
        '  await runner.execute({ async run() { await tx.delete(projects); } });',
        '}',
    ].join('\n')), ['documents read 6', 'memories write 4', 'projects write 7']);
    // @lesson -- each statement above is on the table it names, which exempts it from the execute
    // rule with or without the cut at the function, so none of them pins the cut. A column of
    // another table, in a statement inside such a function, is reached only across the cut.
    assert.deepEqual(beside('  await tx.execute(async () => { await tx.insert(documents).values({ x: memories.memoryId }); });'), written);
});

test('a raw template outside a classified statement is unknown however it reaches a driver', () => {
    // @lesson -- raw SQL is more than what a `<x>.execute(...)` call is handed and the bare
    // template of a const one names: a raw DELETE handed over any other way -- `tx['execute']`, a
    // destructured execute, a conditional, a cast, a helper, a driver -- gives its `unknown` row
    // beside the module's insert, or who-writes leaves it out under a green access-mode-is-resolved.
    for (const line of [
        `  await tx.execute(${DELETE});`,
        `  await tx['execute'](${DELETE});`,
        `  const { execute } = tx; await execute(${DELETE});`,
        `  const run = tx.execute.bind(tx); await run(${DELETE});`,
        `  await tx.execute.call(tx, ${DELETE});`,
        `  const q = hard ? ${DELETE} : sql\`SELECT 1\`; await tx.execute(q);`,
        `  const q = (${DELETE}); await tx.execute(q);`,
        `  const q = ${DELETE} as unknown; await tx.execute(q);`,
        `  const build = () => ${DELETE}; await tx.execute(build());`,
        `  await helper(${DELETE});`,
        '  await client`DELETE FROM core.memories WHERE ${memories.memoryId} = 1`;',
        '  await client.unsafe(`DELETE FROM core.memories WHERE ${memories.memoryId.name} = 1`);',
        `  let q = ${DELETE}; await tx.execute(q);`,
        // Two names from what runs it: the fragment's const is used in a template, not in a statement.
        '  const where = sql`${memories.memoryId} = 1`; await tx.execute(sql`DELETE FROM core.memories WHERE ${where}`);',
    ]) assert.deepEqual(beside(line), raw, line);
});

test('what an execute is handed is unknown for a table no builder statement there reads or writes, in each spelling read here', () => {
    // @lesson -- the template rule is not the whole rule: what an `execute` is handed outside a
    // template is `unknown` too -- a column, `sql.raw` or `sql.join` over columns, a type, a builder
    // holding another table's column template, a raw statement run by an execute inside a classified
    // statement --, or who-writes leaves it out under a green access-mode-is-resolved.
    // Each spelling of the call, handed a bare column: no template holds it.
    for (const line of [
        '  await tx.execute(memories.memoryId);',
        "  await tx['execute'](memories.memoryId);",
        '  await tx[`execute`](memories.memoryId);',
        '  const { execute } = tx; await execute(memories.memoryId);',
        '  const { execute: run } = tx; await run(memories.memoryId);',
        "  const { 'execute': run } = tx; await run(memories.memoryId);",
        '  const run = tx.execute; await run(memories.memoryId);',
        '  const run = tx.execute; const go = run; await go(memories.memoryId);',
        '  const run = tx.execute.bind(tx); await run(memories.memoryId);',
        "  const run = tx['execute'].bind(tx); await run(memories.memoryId);",
        '  const run = tx.execute.bind(tx, memories.memoryId); await run();',
        '  await tx.execute.bind(tx)(memories.memoryId);',
        "  await tx.execute['bind'](tx)(memories.memoryId);",
        '  await ((run = tx.execute) => run(memories.memoryId))();',
        '  await tx.execute.call(tx, memories.memoryId);',
        '  await tx.execute.apply(tx, [memories.memoryId]);',
        '  await (tx.execute as any)(memories.memoryId);',
        '  await (tx.execute satisfies unknown as any)(memories.memoryId);',
        '  await (<any>tx.execute)(memories.memoryId);',
        '  await tx.execute!(memories.memoryId);',
        '  await tx.execute?.(memories.memoryId);',
    ]) assert.deepEqual(beside(line), raw, line);
    // An execute imported under another name, and a parameter named so.
    assert.deepEqual(rows([
        "import { execute as run } from './db.ts';",
        "import { memories } from '../schema/index.ts';",
        'export const f = () => run(memories.memoryId);',
    ].join('\n'), { 'services/core/src/repositories/db.ts': 'export declare function execute(q: unknown): Promise<unknown>;' }),
    ['memories unknown 3']);
    assert.deepEqual(rows([
        "import { memories } from '../schema/index.ts';",
        'export const f = (execute: (q: unknown) => unknown) => execute(memories.memoryId);',
    ].join('\n')), ['memories unknown 2']);
    // Whatever it is handed: SQL text built from a column, a type, a builder on another table
    // holding a column, a raw statement inside a classified one, the receiver of one; and what
    // a variable named there holds, or a variable named in that.
    for (const lines of [
        ["  await tx.execute(sql.raw('DELETE FROM core.memories WHERE ' + memories.memoryId.name + ' = 1'));"],
        ['  await tx.execute(sql`SELECT * FROM core.memories` as { rows?: typeof memories.$inferSelect });'],
        ['  await tx.execute(ids as unknown as typeof memories);'],
        ['  await tx.execute(tx.select().from(documents).where(sql`${memories.memoryId} = 1`));'],
        [`  await tx.select().from(documents).where(tx.execute(${DELETE}));`],
        [`  await tx.select().from(documents).execute(${DELETE});`],
        [`  await tx.insert(documents).values({ x: await tx.execute(${DELETE}) });`],
        [`  await (await tx.execute(${DELETE})).select().from(documents);`],
        [`  const q = ${DELETE};`, '  await tx.select().from(documents).where(tx.execute(q));'],
        ["  const text = sql.raw('DELETE FROM core.memories WHERE ' + memories.memoryId.name);", '  await tx.execute(text);'],
        ['  const id = memories.memoryId;', '  const q = sql`DELETE FROM core.memories WHERE ${id} = 1`;', '  await tx.execute(q);'],
        ['  const live = sql`${memories.deletedAt} IS NULL`;', '  await tx.execute(tx.select().from(documents).where(live));'],
    ]) assert.deepEqual(beside(...lines), raw, lines.join('\n'));
    // Each column where it sits.
    assert.deepEqual(beside('  await tx.execute(sql.join([memories.memoryId, memories.ownerId], sql`, `));'), ['memories unknown 6', ...raw]);
    assert.deepEqual(beside('  const cols = sql.join([memories.memoryId, memories.ownerId], sql`, `);',
        '  await tx.execute(sql`SELECT ${cols} FROM core.memories`);'), ['memories unknown 6', ...raw]);
    // A namespace taken whole in a type there.
    assert.deepEqual(rows("import * as schema from '../schema/index.ts';\nexport const f = (tx: any, q: any) => tx.execute(q as typeof schema);"),
        everyTable(2));
    // A statement on memories does not account for a raw DELETE its own execute runs.
    assert.deepEqual(beside(`  await tx.select().from(memories).execute(${DELETE});`), ['memories read 6', ...raw]);
    // Names that only name each other are no execute, and variables that name each other are
    // followed once each.
    assert.deepEqual(beside('  var run: any = go, go: any = run;', '  await run(memories.memoryId);'), written);
    assert.deepEqual(beside('  var a: unknown[] = [b], b: unknown[] = [a, memories.memoryId];', '  await tx.execute(b);'), raw);
});

test('a builder statement handed to an execute keeps its row, with the columns of its own table', () => {
    // Written in the arguments, named there, holding a fragment named there, or in a function there.
    assert.deepEqual(beside('  await tx.execute(tx.select({ id: memories.memoryId }).from(memories).where(sql`${memories.deletedAt} IS NULL`));'),
        ['memories read 6', 'memories write 4']);
    assert.deepEqual(beside('  const stmt = tx.select().from(memories).where(sql`${memories.deletedAt} IS NULL`);', '  await tx.execute(stmt);'),
        ['memories read 6', 'memories write 4']);
    assert.deepEqual(beside('  const live = sql`${memories.deletedAt} IS NULL`;', '  await tx.execute(tx.select().from(memories).where(live));'),
        ['memories read 7', 'memories write 4']);
    assert.deepEqual(beside('  await tx.execute(async () => { await tx.select().from(memories).where(memories.ownerId); });'),
        ['memories read 6', 'memories write 4']);
});

test('only a classified statement, or a const used only in one, accounts for a template, and a function cuts the walk', () => {
    // @lesson -- a template no `execute` is handed is not columns for that alone: a raw statement
    // that reaches its driver any other way would give no row. A template is part of a statement
    // only where one holds it, and each case below only looks like that.
    // A const used in a statement and handed elsewhere too, exported, or never used; a let,
    // which may hold anything by the time the statement runs.
    for (const lines of [
        [`  const q = ${DELETE};`, '  await tx.select().from(memories).where(q);', '  await client`SELECT ${q}`;'],
        [`  const q = ${DELETE};`],
        [`  let q = ${DELETE};`, '  await tx.select().from(memories).where(q);'],
    ]) assert.deepEqual(beside(...lines).filter((r) => !r.includes(' read ')), ['memories unknown 6', 'memories write 4'], lines.join('\n'));
    // A const whose initializer only holds the template -- a helper's argument, a branch of a
    // conditional -- does not account for it, even when its one use is in a statement.
    for (const lines of [
        [`  const q = helper(${DELETE});`, '  await tx.select().from(documents).where(q);'],
        [`  const q = hard ? ${DELETE} : sql\`SELECT 1\`;`, '  await tx.select().from(documents).where(q);'],
    ]) assert.deepEqual(beside(...lines), raw, lines.join('\n'));
    const exported = (...lines: string[]) => rows([
        "import { sql } from 'drizzle-orm';",
        "import { memories } from '../schema/index.ts';",
        ...lines,
        'export const f = (tx: any) => tx.select().from(memories).where(q);',
    ].join('\n'));
    assert.deepEqual(exported(`export const q = ${DELETE};`), ['memories read 4', 'memories unknown 3']);
    assert.deepEqual(exported(`const q = ${DELETE}; export { q };`), ['memories read 4', 'memories unknown 3']);
    // A function in a statement's arguments, or chained to it, runs when it is called.
    for (const lines of [
        ['  await tx.select().from(memories).where(sql.join(ids.map((id) => sql`${memories.memoryId} = ${id}`), sql` OR `));'],
        ['  await tx.select().from(memories).where(sql`${ids.map((id) => sql`${memories.memoryId} = ${id}`)}`);'],
        ['  const live = sql`${memories.deletedAt} IS NULL`;', '  await tx.select().from(memories).where(ids.map(() => live));'],
        [`  await tx.select().from(memories).then(() => helper(${DELETE}));`],
        [`  await tx.select().from(memories).then(function () { return helper(${DELETE}); });`],
    ]) assert.deepEqual(beside(...lines).filter((r) => !r.includes(' read ')), ['memories unknown 6', 'memories write 4'], lines.join('\n'));
    // A statement inside a raw template is raw with it: the outermost template decides.
    assert.deepEqual(beside(
        '  await tx.execute(sql`SELECT * FROM (${tx.select({ n: sql`count(${memories.memoryId})` })',
        '    .from(documents)}) s`);',
    ), ['memories unknown 6', 'memories write 4']);
    // @lesson -- the statement above is on documents and its column sits under an execute: here a
    // statement on memories itself, read or write, in a raw template that no execute is handed, is
    // raw too, red with its read or write mode kept; and a row type in such a template is part of it.
    assert.deepEqual(beside('  await helper(sql`SELECT * FROM (${tx.select().from(memories)}) s`);'), raw);
    assert.deepEqual(beside('  await helper(sql`WITH d AS (${tx.delete(memories)}) SELECT 1`);'), raw);
    assert.deepEqual(beside('  await helper(sql<typeof memories.$inferSelect>`SELECT * FROM core.memories`);'), raw);
    // A comment naming the const is not a use of it.
    assert.deepEqual(beside('  const live = sql`${memories.deletedAt} IS NULL`;', '  /** Filters by {@link live}. */',
        '  await tx.select().from(memories).where(live);'), ['memories read 8', 'memories write 4']);
});

test('a statement a raw template holds accounts for no const, however deep, whatever runs the template', () => {
    // @lesson -- the statements a const is accounted for by are the classified ones, never a chain
    // a raw template holds, whatever its position: counted as classified, it would leave a const
    // used only there with no row, where it is `unknown`, and who-writes would leave the module out.
    for (const lines of [
        // The template run by an execute, and the same template handed to a helper and to a driver.
        [`  const q = ${DELETE};`, '  await tx.execute(sql`SELECT * FROM (${tx.select().from(documents).where(q)}) s`);'],
        [`  const q = ${DELETE};`, '  await helper(sql`SELECT * FROM (${tx.select().from(documents).where(q)}) s`);'],
        [`  const q = ${DELETE};`, '  await client`SELECT * FROM (${tx.select().from(documents).where(q)}) s`;'],
        // The raw template a const of its own, run by a driver.
        [`  const q = ${DELETE};`, '  const outer = sql`WITH x AS (${tx.select().from(documents).where(q)}) SELECT 1`;',
            '  await client.unsafe(outer);'],
        // Two statements and two consts deep, the outer statement in a raw template.
        [`  const q = ${DELETE};`, '  const mid = sql`(${tx.select().from(documents).where(q)})`;',
            '  await helper(sql`SELECT * FROM (${tx.select().from(documents).where(mid)}) s`);'],
    ]) assert.deepEqual(beside(...lines), raw, lines.join('\n'));
    // End to end: a fragment in a builder subquery that raw SQL embeds.
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import { memories, documents } from '../schema/index.ts';",
        'export type Row = typeof memories.$inferSelect;',
        'export async function purge(tx: any) {',
        '  const live = sql`${memories.deletedAt} IS NULL`;',
        '  await tx.execute(sql`DELETE FROM core.memories WHERE memory_id IN (${tx.select({ id: documents.memoryId })',
        '    .from(documents).where(live)})`);',
        '}',
    ].join('\n')), ['documents unknown 6', 'documents unknown 7', 'memories unknown 5']);
});

test('what a class extends is a value: a table handed to a call there is unknown, not a type', () => {
    // @lesson -- ts-morph counts a heritage clause's `ExpressionWithTypeArguments` as a type, so
    // in `extends tableRepository(memories)` the table read as a type position: no row, counted
    // as accounted for, and access-mode-is-resolved green over a table handed to a helper.
    const repository = 'declare function tableRepository(t: unknown): new () => object;';
    assert.deepEqual(rows([
        "import { memories } from '../schema/index.ts';",
        repository,
        'export class MemoryRepository extends tableRepository(memories) {}',
        'export const Expressed = class extends tableRepository(memories) {};',
    ].join('\n')), ['memories unknown 3', 'memories unknown 4']);
    assert.deepEqual(rows(["import * as schema from '../schema/index.ts';", repository,
        'export class R extends tableRepository(schema) {}'].join('\n')), everyTable(3));
    // An instantiation expression applies type arguments to a value as well.
    assert.deepEqual(rows(["import { memories } from '../schema/index.ts';", 'declare function pick(t: unknown): <T>(x: T) => T;',
        'export const f = pick(memories)<string>;'].join('\n')), ['memories unknown 3']);
    // The type arguments themselves are types.
    assert.deepEqual(rows(["import { memories } from '../schema/index.ts';", 'declare class Base<T> { t?: T }',
        'interface Repo<T> { t?: T }', 'export class R extends Base<typeof memories> implements Repo<typeof memories> {}'].join('\n')), []);
});

test('what a class implements, and what an interface extends, are types: no use of an import there', () => {
    // @lesson -- the exemption for what a class extends covers that clause alone: over every
    // heritage clause, an import the checker cannot resolve, named only in an `implements` or in
    // an interface's `extends`, would be a use whole and `unknown` for every table, a type position
    // counted as one.
    const missing = "import { Base, Repo } from './missing.ts';";
    assert.deepEqual(rows([missing, 'export class R implements Repo {}'].join('\n')), []);
    assert.deepEqual(rows([missing, 'export interface I extends Repo {}'].join('\n')), []);
    // What the same class extends is still a value.
    assert.deepEqual(rows([missing, 'export class R extends Base implements Repo {}'].join('\n')), everyTable(2));
});

test('a reference is resolved by symbol: a comment, a property, a key or a shadowing name is not the table', () => {
    // @lesson -- references are matched by symbol, never by NAME: by name, a JSDoc link, a property
    // or key spelled like a table, or a parameter that shadows one would each come out an `unknown`
    // access, which turns access-mode-is-resolved red with no query form to teach.
    assert.deepEqual(rows([
        "import { memories } from '../schema/index.ts';",
        '/**',
        ' * Writes {@link memories}.',
        ' * @see memories',
        ' * @param memories not the table either',
        ' */',
        'export async function f(db: any, x: any) {',
        '  await db.insert(memories).values({});',
        '  return { memories: 1, n: x.memories };',
        '}',
        'export function g(memories: string[]) { return memories.length; }',
        'export function h() { const memories = [0]; return memories.length; }',
    ].join('\n')), ['memories write 8']);
});

test('only a symbol a schema module declares is a table, whatever module it is imported through', () => {
    // @lesson -- a table is not any import whose NAME a schema declares, from any module: so read,
    // a `memories` from an unrelated module read from would be a false read of the memories table.
    const query = 'export const f = (db: any) => db.select().from(memories);';
    assert.deepEqual(rows(`import { memories } from './unrelated.ts';\n${query}`,
        { 'services/core/src/repositories/unrelated.ts': 'export const memories = [];' }), []);
    assert.deepEqual(rows(`import { memories } from './barrel.ts';\n${query}`,
        { 'services/core/src/repositories/barrel.ts': "export { memories } from '../schema/index.ts';" }),
    ['memories read 2']);
});

test('where the checkout lives, and what sits under node_modules, do not decide what a table is', () => {
    // @lesson -- tables.ts tests a schema module's path below the repository root and never
    // under node_modules: red with the absolute path tested instead, with the node_modules
    // exclusion dropped, or with no test that the module is below the root at all.
    const write = "import { documents } from '../schema/index.ts';\nexport const f = (db: any) => db.delete(documents);";
    const unrelated = "import { memories } from './unrelated.ts';\nexport const f = (db: any) => db.insert(memories);";
    // A checkout inside a directory named like a schema: its tables are tables, and only they are.
    assert.deepEqual(rows(write, {}, '/checkouts/src/schema/repo/'), ['documents write 2']);
    assert.deepEqual(rows(unrelated, { 'services/core/src/repositories/unrelated.ts': 'export const memories = [];' },
        '/checkouts/src/schema/repo/'), []);
    // A checkout inside a node_modules still has its tables.
    assert.deepEqual(rows(write, {}, '/home/node_modules/repo/'), ['documents write 2']);
    // A package under node_modules with a src/schema/ of its own declares none of them.
    assert.deepEqual(rows(
        "import { memories } from '../../../../node_modules/pkg/src/schema/tables.ts';\nexport const f = (db: any) => db.insert(memories);",
        { 'node_modules/pkg/src/schema/tables.ts': TABLES },
    ), []);
    // Nor does a module outside the checkout whose path, cut at the checkout's length, reads
    // like a schema module's: `/x/src/schema/` past the three characters of `/r/`.
    assert.deepEqual(rows(
        "import { memories } from '../../../../../x/src/schema/tables.ts';\nexport const f = (db: any) => db.insert(memories);",
        { '../x/src/schema/tables.ts': TABLES }, '/r/',
    ), []);
});

test('an import the checker cannot resolve is read by name, and used whole it is unknown for every table', () => {
    // @lesson -- the fallback by name covered a table's name imported and a member read off a
    // named or a namespace import, nothing else. A default import, a destructuring or a literal
    // index, an export name the module lacks, or the import handed over whole gave no row.
    // A table's name imported, or read off as a member, a literal index or a destructured name.
    assert.deepEqual(rows("import { memories } from '../schema/missing.ts';\nexport const f = (db: any) => db.insert(memories);"),
        ['memories unknown 1']);
    assert.deepEqual(rows("import { memories } from '../schema/missing.ts';\nexport const x = 1;"), ['memories unknown 1']);
    for (const [imported, use] of [
        ["import * as schema from '../schema/missing.ts';", 'db.insert(schema.memories)'],
        ["import schema from '../schema/missing.ts';", 'db.insert(schema.memories)'],
        ["import { schema } from './missing.ts';", 'db.delete(schema.memories)'],
        ["import * as schema from '../schema/missing.ts';", "db.delete(schema['memories'])"],
        ["import { schema } from './missing.ts';", "db.delete(schema['memories'])"],
        ["import * as x from './missing.ts';", 'db.insert(x.schema.memories)'],
        ["import * as x from './missing.ts';", "db.insert(x['schema']['memories'])"],
    ]) assert.deepEqual(rows(`${imported}\nexport const f = (db: any) => ${use};`), ['memories unknown 1'], use);
    for (const imported of [
        "import * as schema from '../schema/missing.ts';",
        "import schema from '../schema/missing.ts';",
        "import { schema } from './missing.ts';",
    ]) {
        assert.deepEqual(rows(`${imported}\nconst { memories, documents: c } = schema;\nexport const f = (db: any) => db.insert(c);`),
            ['documents unknown 1', 'memories unknown 1'], imported);
    }
    // A quoted key is a name; off a member that names no table, a destructuring is read the same
    // way; and a table's name read off it in a type is read too.
    assert.deepEqual(rows([
        "import * as schema from '../schema/missing.ts';",
        "const { 'memories': m } = schema;",
        'export const f = (db: any) => db.insert(m);',
    ].join('\n')), ['memories unknown 1']);
    assert.deepEqual(rows("import * as x from './missing.ts';\nconst { memories } = x.schema;\nexport const f = (db: any) => db.insert(memories);"),
        ['memories unknown 1']);
    assert.deepEqual(rows("import * as schema from '../schema/missing.ts';\nexport type Row = typeof schema.memories.$inferSelect;"),
        ['memories unknown 1']);
    // The module is found and the name in it is not: the same.
    assert.deepEqual(rows("import { memories } from './empty.ts';\nexport const f = (db: any) => db.insert(memories);",
        { 'services/core/src/repositories/empty.ts': 'export const other = 1;' }), ['memories unknown 1']);
    assert.deepEqual(rows("import schema from '../schema/index.ts';\nexport const f = (db: any) => db.insert(schema.memories);"),
        ['memories unknown 1']);
    // Used whole -- handed over, called, indexed by what no literal says, destructured past what
    // a name says -- it is unknown for every table, where it is used.
    assert.deepEqual(rows("import * as schema from '../schema/missing.ts';\nexport const f = (db: any) => db.insert(schema);"),
        everyTable(2));
    assert.deepEqual(rows("import schema from '../schema/missing.ts';\nexport const f = (db: any) => db.insert(schema);"),
        everyTable(2));
    assert.deepEqual(rows("import { helper } from './missing.ts';\nhelper(1);"), everyTable(2));
    assert.deepEqual(rows("import * as schema from '../schema/missing.ts';\nconst k = 'memories';\nexport const t = schema[k];"),
        everyTable(3));
    for (const pattern of ['{ ...all }', '{ projects, ...rest }', '{ schema: { memories } }', '{ [`memories`]: m }']) {
        assert.deepEqual(rows(`import * as x from './missing.ts';\nconst ${pattern} = x;`), everyTable(2), pattern);
    }
    // A type position is no use, unless a raw template or an execute holds it.
    assert.deepEqual(rows("import { Row } from './missing.ts';\nexport let r: Row | undefined;"), []);
    assert.deepEqual(rows("import * as schema from '../schema/missing.ts';\nexport type All = typeof schema;"), []);
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import * as schema from '../schema/missing.ts';",
        'export const g = (tx: any) => tx.execute(sql<typeof schema>`SELECT 1`);',
    ].join('\n')), everyTable(3));
    // No table's name and no use whole, no row: what cannot be resolved is not read as the schema either.
    assert.deepEqual(rows("import * as schema from '../schema/missing.ts';\nexport const owners = schema.SCHEMA_OWNERS;"), []);
    assert.deepEqual(rows("import { helper } from './missing.ts';\nexport const x = 1;"), []);
});

test('what tables.ts lists as unseen produces no row, so the list cannot go stale in silence', () => {
    // @lesson -- the list of forms tables.ts cannot see is measured here rather than kept from
    // memory: each listed form, so the day tables.ts learns one, this goes red and the list is
    // corrected with it.
    // A table named only by SQL text, by a type outside the template and the arguments, or by
    // the relational API.
    for (const line of [
        '  await tx.execute(sql`DELETE FROM core.memories`);',
        '  await tx.execute<typeof memories.$inferSelect>(sql`SELECT * FROM core.memories`);',
        '  await (tx as { query: { memories: { findMany(): Promise<unknown> } } }).query.memories.findMany();',
    ]) assert.deepEqual(beside(line), written, line);
    // A column in a template that is part of a classified statement, whatever it says or is
    // handed to there, an execute aside: a raw subquery, a raw statement handed to a helper,
    // directly or through a const, and the chain's receiver, directly or through a const.
    for (const lines of [
        ['  await tx.select().from(documents).where(sql`${documents.memoryId} IN (SELECT ${memories.memoryId} FROM core.memories)`);'],
        [`  await tx.select().from(documents).where(helper(${DELETE}));`],
        [`  const q = ${DELETE};`, '  await tx.select().from(documents).where(helper(q));'],
        [`  await withRls(tx, ${DELETE}).select().from(documents);`],
        [`  const q = ${DELETE};`, '  await withRls(tx, q).select().from(documents);'],
    ]) assert.deepEqual(beside(...lines), written, lines.join('\n'));
    // In what an execute is handed, a statement on the column's own table hides it the same way.
    assert.deepEqual(beside(`  await tx.execute(tx.select().from(memories).where(helper(${DELETE})));`), ['memories read 6', 'memories write 4']);
    // A column outside any template and outside what an execute is handed: SQL text for a driver
    // or `sql.raw`, a `sql.join` a driver runs, a helper, a function's return, a later
    // assignment, a destructuring.
    for (const lines of [
        ["  await client.unsafe('DELETE FROM core.memories WHERE ' + memories.memoryId.name + ' = 1');"],
        ["  await client.query(sql.raw('DELETE FROM core.memories WHERE ' + memories.memoryId.name + ' = 1'));"],
        ['  const cols = sql.join([memories.memoryId, memories.ownerId], sql`, `);', '  await client.query(sql`SELECT ${cols} FROM core.memories`);'],
        ['  await helper(memories.memoryId);'],
        ['  const pick = () => memories.memoryId;', '  await tx.execute(pick());'],
        ['  await tx.execute(sql.join(ids.map(() => memories.memoryId), sql`, `));'],
        ['  let id: unknown;', '  id = memories.memoryId;', '  await tx.execute(id);'],
        ['  const { id } = { id: memories.memoryId };', '  await tx.execute(id);'],
    ]) assert.deepEqual(beside(...lines), written, lines.join('\n'));
    // Exported to the module that runs it: no row in either.
    const cols = "export const cols = sql.join([memories.memoryId, memories.ownerId], sql`, `);";
    assert.deepEqual(rows(["import { sql } from 'drizzle-orm';", "import { memories } from '../schema/index.ts';",
        'export const f = (tx: any) => tx.insert(memories);', cols].join('\n')), ['memories write 3']);
    assert.deepEqual(rows([
        "import { sql } from 'drizzle-orm';",
        "import { cols } from './cols.ts';",
        'export const f = (tx: any) => tx.execute(sql`SELECT ${cols} FROM core.memories`);',
    ].join('\n'), {
        'services/core/src/repositories/cols.ts': [
            "import { sql } from 'drizzle-orm';",
            "import { memories } from '../schema/index.ts';",
            cols,
        ].join('\n'),
    }), []);
    // An execute called by a computed name, whatever the variable is called, or through anything else.
    for (const lines of [
        ["  const name = 'execute';", '  await tx[name](memories.memoryId);'],
        ["  const execute = 'execute';", '  await tx[execute](memories.memoryId);'],
        ['  await Reflect.apply(tx.execute, tx, [memories.memoryId]);'],
    ]) assert.deepEqual(beside(...lines), written, lines.join('\n'));
    // Either kind, where the same import names the table only in a type: no row. With nothing
    // else, `unknown` at the import.
    const columns = [
        "  export const f = (client: any) => client.unsafe('DELETE FROM core.memories WHERE ' + memories.memoryId.name);",
        '  export const g = (tx: any) => tx.select().from(documents).where(sql`${memories.memoryId} = 1`);',
    ];
    const head = ["import { sql } from 'drizzle-orm';", "import { memories, documents } from '../schema/index.ts';"];
    for (const line of columns) {
        assert.deepEqual(rows([...head, 'export type Row = typeof memories.$inferSelect;', line].join('\n'))
            .filter((r) => r.startsWith('memories ')), [], line);
        assert.deepEqual(rows([...head, line].join('\n')).filter((r) => r.startsWith('memories ')), ['memories unknown 2'], line);
    }
    // A schema module loaded by import() or require(), or by a package name.
    assert.deepEqual(rows([
        'export async function f(db: any) {',
        "  const { memories } = await import('../schema/index.ts');",
        '  await db.insert(memories);',
        '}',
    ].join('\n')), []);
    assert.deepEqual(rows([
        'declare function require(id: string): any;',
        "const { memories } = require('../schema/index.ts');",
        'export const f = (db: any) => db.insert(memories);',
    ].join('\n')), []);
    assert.deepEqual(rows("import schema = require('../schema/index.ts');\nexport const f = (db: any) => db.insert(schema.memories);"), []);
    assert.deepEqual(rows("import { memories } from '@genesysbrain/schema';\nexport const f = (db: any) => db.insert(memories);"), []);
    // A re-export with no import of its own.
    assert.deepEqual(rows("export { memories } from '../schema/index.ts';\nexport * as schema from '../schema/index.ts';"), []);
    // A table declared outside a schema directory.
    assert.deepEqual(rows([
        'declare const core: { table(name: string, columns: object): unknown };',
        "export const things = core.table('things', {});",
        'export const f = (db: any) => db.insert(things);',
    ].join('\n')), []);
    // A table a schema module declares as its anonymous default export, imported as a default.
    const logs = {
        'services/core/src/schema/logs.ts': [
            'declare const core: { table(name: string, columns: object): unknown };',
            "export default core.table('audit_logs', {});",
        ].join('\n'),
    };
    assert.deepEqual(rows("import logs from '../schema/logs.ts';\nexport const f = (db: any) => db.insert(logs);", logs), []);
    assert.deepEqual(rows("import { default as logs } from '../schema/logs.ts';\nexport const f = (db: any) => db.insert(logs);", logs), []);
    // From an import the checker cannot resolve, a name that is not a table's, once it leaves the expression.
    const x = "import * as x from './missing.ts';";
    assert.deepEqual(rows([x, 'const s = x.schema;', 'export const f = (db: any) => db.insert(s.memories);'].join('\n')), []);
    assert.deepEqual(rows([x, 'const { schema } = x;', 'export const f = (db: any) => db.insert(schema.memories);'].join('\n')), []);
    assert.deepEqual(rows([x, 'declare function helper(s: unknown): void;', 'helper(x.schema);'].join('\n')), []);
});
