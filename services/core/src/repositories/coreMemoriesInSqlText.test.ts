// core.memories and the stores of the ingest by document -- core.documents, core.passages, core.table_lines, core.written_as_one,
// core.record_participants, core.passage_lexicon and core.record_vectors -- are reached through their table symbols, never in SQL text, by
// every module that ships. The codemap invariants memories-written-by-the-erasure-or-the-stages,
// memories-read-through-the-store-reads and document-stores-read-by-their-reads-and-written-by-the-erasure count the statements the index
// can see, which holds no table named only by SQL text (tools/indexer/tables.ts): through such text a second writer could change a row's
// content under a membership bound to the old content, or a module read a person's passages under no rule, every invariant green.
// This suite reads that text, in every module the compiler and the index take as one, and refuses a module it
// cannot read rather than widen its scan. @lesson -- a write of core.memories through db.execute and SQL text is red. @lesson -- a module
// in an ending the scan does not list is refused. @lesson -- a document's passages read as SQL text are red.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';
import { HOLE, tokens } from '../../../../tools/census/sqlWrites.ts';
import { SCAN_EXT, SCAN_ROOTS } from '../../../../tools/indexer/config.ts';
import { tablesIn } from '../testing/sqlText.test.ts';

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
/** The tables: core.memories, and the stores of the ingest by document. */
const TABLES = ['memories', 'documents', 'passages', 'table_lines', 'written_as_one', 'record_participants', 'passage_lexicon', 'record_vectors'];
/** The files the scan reads, by their ending: the one test of a name that the scan and the refusal both apply. */
const READS = /\.tsx?$/;

/** Every file under these roots of the tree at `repo`, node_modules aside: a link is listed, and the walk does not go through one. */
function files(repo: string, roots: readonly string[]): string[] {
    const walk = (dir: string): string[] => readdirSync(join(repo, dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? (entry.name === 'node_modules' ? [] : walk(`${dir}/${entry.name}`)) : [`${dir}/${entry.name}`]);
    return roots.flatMap(walk);
}

/** Every file the scan reads under these roots -- which the refusal makes every module under them -- with whether it is a suite. */
function modules(...roots: string[]): Array<{ file: string; suite: boolean }> {
    return files(REPO, roots).filter((file) => READS.test(file)).map((file) => ({ file, suite: /\.test\.tsx?$/.test(file) }));
}

/**
 * The modules under the roots the index walks, in the tree at `repo`, that the scan does not read: each file that the compiler, JavaScript allowed,
 * since Node runs it checked or not, or the index, by `indexEndings`, takes as one, and the scan's walk does not reach in an ending READS names.
 * Both, for of twin.ts and twin.js the compiler lists the first alone; the walk, for the compiler follows a link to a directory, where no walk goes.
 */
function unread(repo: string, indexEndings: readonly string[] = SCAN_EXT): string[] {
    const host: ts.ParseConfigFileHost = {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => { throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')); },
    };
    const parsed = ts.getParsedCommandLineOfConfigFile(join(repo, 'tsconfig.json'), { allowJs: true }, host);
    assert.ok(parsed !== undefined && parsed.errors.length === 0, `${repo}/tsconfig.json parses`);
    const walked = files(repo, SCAN_ROOTS);
    const read = new Set(walked.filter((file) => READS.test(file)));
    const compiled = parsed.fileNames.map((file) => relative(repo, file).split(sep).join('/'));
    const indexed = walked.filter((file) => indexEndings.some((ending) => file.endsWith(ending)));
    return [...new Set([...compiled, ...indexed])]
        .filter((file) => SCAN_ROOTS.some((root) => file.startsWith(`${root}/`)) && !read.has(file)).sort();
}

/** The tables of core an SQL text names on gate 13's tokens (services/core/src/testing/sqlText.test.ts), and in each string it holds. */
const read = (text: string): string[] => [...tablesIn(text), ...tokens(text).filter((t) => t.kind === 'string').flatMap((t) => read(t.text))];

/** What opens or closes a string, a quoted name, a dollar body or a comment, and an escape: what a text's words alone are read without. */
const DELIMITERS = /['"$\\*/-]/g;

/**
 * The tables of core a text names as the driver may be sent it, each interpolation (HOLE) a space and then nothing: read on gate 13's
 * tokens, and its words alone, since an interpolation, a raw string or a setting of the server may end a comment, a string or a quoted
 * name where the tokens go on. A table a comment names is named too.
 */
const named = (text: string): string[] => [' ', ''].flatMap((hole) => {
    const sent = text.replaceAll(HOLE, hole);
    return [...read(sent), ...tablesIn(sent.replace(DELIMITERS, ' '))];
});

/** The tables a module's string or template text names: what a driver or `sql` may send. A template is read whole, each interpolation a hole. */
function tablesNamedBy(file: string, text: string): string[] {
    const tables = new Set<string>();
    const visit = (node: ts.Node) => {
        const written = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text
            : ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(HOLE) : null;
        if (written !== null) for (const table of named(written)) if (TABLES.includes(table)) tables.add(table);
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    return [...tables].sort();
}

/** The modules whose string or template text names one of the tables, each with the tables it names. */
function namingATable(files: ReadonlyArray<{ file: string }>): Array<{ file: string; tables: string[] }> {
    return files.flatMap(({ file }) => {
        const tables = tablesNamedBy(file, readFileSync(join(REPO, file), 'utf8'));
        return tables.length > 0 ? [{ file, tables }] : [];
    });
}

// IT LEAVES GREEN a table name assembled from strings, built at run time, written as a regular expression, a U& name whose UESCAPE a
// comment stands before, or unqualified under a search_path holding core; text a shipping module imports from outside services/,
// packages/ and apps/ or from a suite, reads as data, or loads as no module the compiler or the index takes, such as an extensionless file
// Node runs. A refusal, not a wider scan: one that listed more endings would be complete until the compiler or the index took one it did
// not list, and nothing would say so.
test('no module that ships names core.memories, or a store of the ingest by document, in SQL text', () => {
    const shipped = modules('services', 'packages', 'apps').filter((m) => !m.suite);
    assert.ok(shipped.some((m) => m.file === 'services/core/src/repositories/storeReads.ts'), 'the repositories are read');
    assert.deepEqual(namingATable(shipped), []);
});

// @lesson -- a reader of SQL's tokens that takes an interpolation for what it reads it as passes a table the driver is sent whole: one that
// adds nothing to the name beside it or splits a closer or a prefix, one that ends a comment or a quoted name, a raw string, a setting.
test('@lesson one of the tables is named wherever the driver may be sent it whole: beside an interpolation or with one inside it, past a comment, a string or a quoted name an interpolation, a raw string or a setting may end, and in a comment', () => {
    for (const [template, table] of [
        ["sql`SELECT * FROM core.memories${sql.raw('')}`", 'memories'],
        ["sql`SELECT * FROM ${sql.raw('')}core.passages WHERE ${where}`", 'passages'],
        ["sql`DELETE FROM core${sql.raw('')}.documents`", 'documents'],
        ["sql`UPDATE core.${sql.raw('')}table_lines SET cells = ${cells}`", 'table_lines'],
        ['sql`SELECT * FROM "core"."written_as_one"${where}`', 'written_as_one'],
        ['sql.raw(`INSERT INTO core.record_vectors${columns} VALUES (${values})`)', 'record_vectors'],
        ["sql`DELETE FROM core.memories${sql.raw(' ')}WHERE memory_id = ${id}`", 'memories'],
        ["sql`WITH one AS (SELECT 1) -- ${sql.raw('\\n')}DELETE FROM core.memories`", 'memories'],
        ["sql`SELECT 1 AS one /* ${sql.raw('*/')} FROM core.memories`", 'memories'],
        ["sql`SELECT 1 AS one /* why *${sql.raw('')}/ FROM core.documents`", 'documents'],
        ['sql`SELECT 1 AS "one${sql.raw(\'"\')} FROM core.passage_lexicon --"`', 'passage_lexicon'],
        ['sql`SELECT 1 FROM "core"."memories${sql.raw(\'\')}"`', 'memories'],
        ["sql`SELECT E${sql.raw('')}'\\\\' -- ', 1 AS one FROM core.memories`", 'memories'],
        ["sql`SELECT 1 FROM U${sql.raw('')}&\"\\\\0063ore\".memories`", 'memories'],
        ["sql`DO $$ BEGIN EXECUTE E${sql.raw('')}'DELETE FROM core\\\\x2ememories'; END $$`", 'memories'],
        ["sql.raw(String.raw`SELECT 1 AS one --\\\nFROM core.memories`)", 'memories'],
        ["sql.raw(String.raw`SELECT E'\\'--', 1 AS one FROM core.documents`)", 'documents'],
        ["sql`SELECT 1 AS one ${sql.raw('')}/* \\unicode ${sql.raw('')} FROM core.memories`", 'memories'],
        ["sql`SELECT 1 AS ${sql.identifier('one\" FROM core.documents --')}`", 'documents'],
        ["sql`SELECT '\\\\' -- ', 1 AS one FROM core.memories`", 'memories'],
        ['sql`SELECT 1 /* core.passages */`', 'passages'],
    ] as const) {
        const module = `import { sql } from 'drizzle-orm';\nexport const planted = ${template};\n`;
        assert.deepEqual(tablesNamedBy('services/core/src/repositories/planted.ts', module), [table], template);
    }
});

test('the scan is not vacuous: it finds each table in the suites that write rows as SQL text', () => {
    const suites = new Map(namingATable(modules('services').filter((m) => m.suite)).map(({ file, tables }) => [file, tables]));
    for (const [suite, tables] of [
        ['services/core/src/repositories/vocabularyStore.test.ts', ['memories']],
        ['services/core/src/repositories/storeReadRuleRows.test.ts', TABLES.filter((table) => table !== 'passage_lexicon')],
        ['services/core/src/repositories/storeErasure.test.ts', ['passage_lexicon']],
    ] as const) {
        for (const table of tables) assert.ok(suites.get(suite)?.includes(table), `${suite}: core.${table}`);
    }
});

test('every module under the four roots, as the compiler and the index take modules, is a file the scan walks to in an ending it reads', () => {
    assert.deepEqual(unread(REPO), [],
        'a module the scan of SQL text does not read: write it as .ts or .tsx where the walk goes, or widen READS in this file, which this test then holds every module to');
});

test('the refusal is not vacuous: the compiler and the index each name a module in every ending they take and the scan does not read', () => {
    const tree = mkdtempSync(join(tmpdir(), 'scan-endings-'));
    try {
        for (const root of SCAN_ROOTS) mkdirSync(join(tree, root));
        // One name for each ending, since the compiler keeps one file of a name.
        const probe = (ending: string) => `services/probe${ending.replaceAll('.', '-')}${ending}`;
        for (const ending of ['.ts', '.tsx', '.d.ts', '.mts', '.d.mts', '.cts', '.d.cts', '.js', '.jsx', '.mjs', '.cjs']) {
            writeFileSync(join(tree, probe(ending)), '');
        }
        // Data, which neither takes as a module, and a module at the tree's root, outside the four.
        writeFileSync(join(tree, 'services', 'probe.json'), '{}');
        writeFileSync(join(tree, 'outside.mts'), '');
        const named = ['.mts', '.d.mts', '.cts', '.d.cts', '.js', '.jsx', '.mjs', '.cjs'].map(probe).sort();
        // The compiler alone, under this repository's own tsconfig.json.
        writeFileSync(join(tree, 'tsconfig.json'), readFileSync(join(REPO, 'tsconfig.json')));
        assert.deepEqual(unread(tree, []), named, 'the compiler');
        // The index alone, with a tsconfig.json that compiles one file, outside the four roots.
        writeFileSync(join(tree, 'tsconfig.json'), JSON.stringify({ include: ['outside.mts'] }));
        assert.deepEqual(unread(tree), named, 'the index');
        // And why both: a .js beside a .ts of its name is in the index's walk, and not in the compiler's list.
        writeFileSync(join(tree, 'tsconfig.json'), readFileSync(join(REPO, 'tsconfig.json')));
        mkdirSync(join(tree, 'packages', 'twin'));
        for (const ending of ['.ts', '.js']) writeFileSync(join(tree, 'packages', 'twin', `twin${ending}`), '');
        assert.ok(!unread(tree, []).includes('packages/twin/twin.js'), 'the compiler keeps twin.ts');
        assert.ok(unread(tree).includes('packages/twin/twin.js'), 'the index lists twin.js');
        // And why the walk's list, not an ending: a .ts behind a link to a directory, which the compiler follows.
        mkdirSync(join(tree, 'elsewhere'));
        writeFileSync(join(tree, 'elsewhere', 'inside.ts'), '');
        symlinkSync(join('..', 'elsewhere'), join(tree, 'packages', 'linked'));
        assert.ok(unread(tree).includes('packages/linked/inside.ts'), 'the compiler follows the link, and the walk does not');
    } finally {
        rmSync(tree, { recursive: true, force: true });
    }
});
