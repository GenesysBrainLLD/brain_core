// What gate 15's fourth check refuses of the schema's text, and what it lets through.
//
// @lesson -- a backslash a sql template consumes reaches Drizzle as something else, which only the schema's text shows: `\.` written into a
// CHECK installs as `.`, which matches any character, and the DDL emitted again passes gate 15's three other checks, since the DDL is the
// emission of what Drizzle holds and Drizzle never holds the backslash.
//
// The rule runs here on text, on modules written to a scratch directory, on a copy of the schema as committed, and through the gate and the
// writer, ./tools/emit-ddl, run as scripts on a copy of the repository: the writer refuses what the gate would, before it writes. A module a
// case writes is a string here, never a declaration, which the index would read as tooling declaring a table (tools/indexer/tables.ts); in
// those strings a doubled backslash is the one the module holds.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { SCHEMA_DIR, TABLE_ACCESS } from './check.ts';
import { CONTRACT_FILES } from './contract.ts';
import { DDL, DEFERRED, FUNCTIONS, GRANTS, REPO, TRIGGERS, emitted } from './emit.ts';
import { DATA_MODULES, ENTRY, consumed, escapeFailures, modulesUnder } from './escapes.ts';

// ------------------------------------------------------------------ the rule, on text

test('every backslash JavaScript consumes is found, with what it reads in its place', () => {
    // The text between a literal's delimiters as the module holds it, the escape, and what the rule says is read.
    const cases: Array<[text: string, written: string, read: string]> = [
        ['\\.', '\\.', '"."'],
        ['\\d', '\\d', '"d"'],
        ['\\n', '\\n', 'U+000A (a line feed)'],
        ['\\t', '\\t', 'U+0009 (a tab)'],
        ['\\r', '\\r', 'U+000D (a carriage return)'],
        ['\\0', '\\0', 'U+0000 (NUL)'],
        ['\\u0000', '\\u0000', 'U+0000 (NUL)'],
        ['\\u001f', '\\u001f', 'U+001F'],
        ['\\u{7f}', '\\u{7f}', 'U+007F'],
        ['\\x41', '\\x41', '"A"'],
        ['\\`', '\\`', '"`"'],
        ['\\$', '\\$', '"$"'],
        ['\\{', '\\{', '"{"'],
        ["\\'", "\\'", '"\'"'],
        ['\\\n', '\\\n', 'nothing, the line break included'],
        ['\\\r\n', '\\\r\n', 'nothing, the line break included'],
    ];
    for (const [text, written, read] of cases) {
        assert.deepEqual(consumed(`a ${text} b`), [{ at: 2, written, read }], JSON.stringify(text));
    }
    // An escape JavaScript cannot read: a tagged template's text is undefined, which the emitter refuses too, and a
    // string's is an error. Each is the backslash and the character after it.
    for (const text of ['\\1', '\\01', '\\9', '\\x4', '\\xZZ', '\\u12', '\\u{110000}', '\\u{}', '\\u{12']) {
        const found = consumed(text);
        assert.equal(found.length, 1, text);
        assert.equal(found[0].at, 0, text);
        assert.equal(found[0].written, text.slice(0, 2), text);
        assert.match(found[0].read, /^no text at all/, text);
    }
});

test('an escaped pair of backslashes is admitted, the identity CHECK\'s form among them, and the text is read left to right', () => {
    assert.deepEqual(consumed('\\\\.'), [], 'a doubled backslash before a dot reaches Drizzle as one backslash and the dot');
    assert.deepEqual(consumed("issuer !~ '[\\\\u0000-\\\\u001f\\\\u007f]'"), [], 'the identity CHECK as its module writes it');
    assert.deepEqual(consumed('no backslash at all'), []);
    // Three backslashes are a pair and an escape; four are two pairs.
    assert.deepEqual(consumed('\\\\\\.'), [{ at: 2, written: '\\.', read: '"."' }]);
    assert.deepEqual(consumed('\\\\\\\\.'), []);
    assert.deepEqual(consumed('\\d+\\.\\\\.\\n').map((c) => [c.at, c.written]), [[0, '\\d'], [3, '\\.'], [8, '\\n']]);
});

// ------------------------------------------------------------------ the rule, on modules

/**
 * A repository that holds only these modules in the schema's directory, the dependencies, and the package's type; and
 * these symbolic links in the directory, each to its target as written, and these files out of it, by their path from
 * the repository.
 */
function schemaWith(modules: Record<string, string>, links: Record<string, string> = {}, outside: Record<string, string> = {}): string {
    const dir = mkdtempSync(join(tmpdir(), 'check-ddl-escapes-'));
    copyFileSync(join(REPO, 'package.json'), join(dir, 'package.json'));
    symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
    const write = (file: string, text: string): void => {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
    };
    for (const [file, text] of Object.entries(modules)) write(join(dir, SCHEMA_DIR, file), text);
    for (const [file, text] of Object.entries(outside)) write(join(dir, file), text);
    for (const [file, target] of Object.entries(links)) {
        mkdirSync(dirname(join(dir, SCHEMA_DIR, file)), { recursive: true });
        symlinkSync(target, join(dir, SCHEMA_DIR, file));
    }
    return dir;
}

function failuresOf(modules: Record<string, string>, links: Record<string, string> = {}, outside: Record<string, string> = {}): string[] {
    const dir = schemaWith(modules, links, outside);
    try {
        return escapeFailures(dir, SCHEMA_DIR).failures;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** The line and column, as the gate names them, of the first `piece` on the line of `text` that starts with `line`. */
function place(text: string, line: string, piece: string): string {
    const lines = text.split('\n');
    const index = lines.findIndex((l) => l.startsWith(line));
    assert.notEqual(index, -1, `a line starts with ${line}`);
    const column = lines[index].indexOf(piece);
    assert.notEqual(column, -1, `${piece} is on the line that starts with ${line}`);
    return `${index + 1}:${column + 1}`;
}

/** A refusal of an escape up to what JavaScript reads -- its place, the escape and the literal -- and any other refusal whole. */
const escapeOf = (failure: string): string => failure.split(': JavaScript reads it as')[0];

/** `text` with its one `piece` replaced, read as text: in a replacement string `$'` would insert what follows the match. */
function replaced(text: string, piece: string, by: string): string {
    assert.equal(text.split(piece).length, 2, `${piece} must occur exactly once`);
    return text.split(piece).join(by);
}

test('in a template tagged sql, a backslash-dot is refused at its place and a doubled one admitted, in every part around a substitution', () => {
    const a = [
        "import { sql } from 'drizzle-orm';",
        "export const kept = sql`email ~ '^[^@]+@[^@]+\\\\.[^@]+$'`;",
        "export const lost = sql`email ~ '^[^@]+@[^@]+\\.[^@]+$'`;",
        'export const column = sql`a`;',
        "export const parts = sql`${column} ~ '^\\d+$' AND ${column} <> '\\\\.' AND ${column} <> 'x\\ny'`;",
        '',
    ].join('\n');
    const failures = failuresOf({ [ENTRY]: "export * from './a.ts';\n", 'a.ts': a });
    assert.deepEqual(failures.map(escapeOf), [
        `${SCHEMA_DIR}/a.ts:${place(a, 'export const lost', '\\.')}: \\. in a template tagged sql`,
        `${SCHEMA_DIR}/a.ts:${place(a, 'export const parts', '\\d')}: \\d in a template tagged sql`,
        `${SCHEMA_DIR}/a.ts:${place(a, 'export const parts', '\\n')}: \\n in a template tagged sql`,
    ]);
    assert.match(failures[0], /JavaScript reads it as "\.", and the backslash never reaches Drizzle\. A backslash the text holds is written \\\\; a character, as itself\.$/);
    assert.match(failures[2], /JavaScript reads it as U\+000A \(a line feed\)/);
});

test('in the schema, a string and a template of any tag are held to the same rule, String.raw\'s and a type\'s text aside', () => {
    const b = [
        "import { sql } from 'drizzle-orm';",
        "export const name = 'a\\.b';",
        "export const quoted = 'it\\'s';",
        'export const plain = "it\'s";',
        "export const kept = 'a\\\\.b';",
        'export const untagged = `line\\n`;',
        "const dedent = (s: TemplateStringsArray) => s.raw.join('');",
        'export const other = dedent`a\\.b`;',
        "export const raw = sql.raw(String.raw`email ~ '\\.'`);",
        "export type Pattern = 'a\\.b';",
        "export const unreadable = sql`a ~ '(a)\\1'`;",
        '',
    ].join('\n');
    const failures = failuresOf({ [ENTRY]: "export * from './nested/b.ts';\n", 'nested/b.ts': b });
    const file = `${SCHEMA_DIR}/nested/b.ts`;
    assert.deepEqual(failures.map(escapeOf), [
        `${file}:${place(b, 'export const name', '\\.')}: \\. in a string`,
        `${file}:${place(b, 'export const quoted', '\\')}: \\' in a string`,
        `${file}:${place(b, 'export const untagged', '\\')}: \\n in a template`,
        `${file}:${place(b, 'export const other', '\\')}: \\. in a template tagged dedent`,
        `${file}:${place(b, 'export const unreadable', '\\')}: \\1 in a template tagged sql`,
    ]);
    assert.match(failures[4], /reads it as no text at all \(an escape it cannot read leaves a tagged template undefined\)/);
});

test('outside the schema only a template whose tag resolves to Drizzle\'s sql is read, through an alias or a namespace, and a tag resolved to nothing is refused', () => {
    // A module the entry point leaves out, as the emitter is: its other text is not the schema's.
    const left = [
        "import { sql as q } from 'drizzle-orm';",
        "import * as orm from 'drizzle-orm';",
        'const again = q;',
        "export const aliased = q`a ~ '\\.'`;",
        "export const spaced = orm.sql`a ~ '\\d'`;",
        "export const assigned = again`a ~ '\\w'`;",
        "export const kept = q`a ~ '\\\\.'`;",
        "export const message = 'a\\.b';",
        'export const lines = `one\\ntwo`;',
        "const dedent = (s: TemplateStringsArray) => s.raw.join('');",
        'export const other = dedent`a\\.b`;',
        '',
    ].join('\n');
    const unresolved = ["import { sql } from 'no-such-package';", "export const lost = sql`a ~ '\\.'`;", ''].join('\n');
    const failures = failuresOf({ [ENTRY]: 'export const nothing = 0;\n', 'left.ts': left, 'nested/unresolved.ts': unresolved });
    assert.deepEqual(failures.map(escapeOf), [
        `${SCHEMA_DIR}/left.ts:${place(left, 'export const aliased', '\\')}: \\. in a template tagged q`,
        `${SCHEMA_DIR}/left.ts:${place(left, 'export const spaced', '\\')}: \\d in a template tagged orm.sql`,
        `${SCHEMA_DIR}/left.ts:${place(left, 'export const assigned', '\\')}: \\w in a template tagged again`,
        `${SCHEMA_DIR}/nested/unresolved.ts:${place(unresolved, 'export const lost', 'sql`')}: a template tagged sql, whose tag the compiler `
        + 'resolves to nothing, so this check cannot tell whether Drizzle\'s sql reads it',
    ]);
});

test('an import of the schema this check cannot follow is refused; a package, a type and a module of the directory in another ending are not', () => {
    const entry = [
        "export * from './c.mts';",
        "export * from '../outside.ts';",
        "import data from './data.json' with { type: 'json' };",
        "import type { Shape } from '../types.ts';",
        "export type { Shape as Again } from '../types.ts';",
        "import { sql } from 'drizzle-orm';",
        "const name = './c.mts';",
        'export const later = () => import(name);',
        'export const used = [data, sql];',
        'export type Kept = Shape;',
        '',
    ].join('\n');
    const c = "export const lost = 'a\\.b';\n";
    const failures = failuresOf({ [ENTRY]: entry, 'c.mts': c, 'data.json': '{"a": "b\\\\.c"}\n' });
    const index = `${SCHEMA_DIR}/${ENTRY}`;
    assert.deepEqual(failures, [
        `${index}:${place(entry, "export * from '../outside.ts'", "'")}: the schema imports ../outside.ts, no module of ${SCHEMA_DIR}/ this check `
        + 'reads, so its text would reach the DDL unread',
        `${index}:${place(entry, 'import data', "'")}: the schema imports ./data.json, no module of ${SCHEMA_DIR}/ this check reads, so its text `
        + 'would reach the DDL unread',
        `${index}:${place(entry, 'export const later', 'name)')}: the schema imports a module named by an expression, which this check cannot `
        + 'follow to its text',
        `${SCHEMA_DIR}/c.mts:${place(c, 'export const lost', '\\')}: \\. in a string: JavaScript reads it as ".", and the backslash never reaches `
        + 'Drizzle. A backslash the text holds is written \\\\; a character, as itself.',
    ]);
});

// @lesson -- red with a module of data read as no module of the schema (escapes.ts, DATA_MODULES): the schema's CHECK written from it
// refused, or its text reaching the DDL unread.
test('a module of data outside the directory the schema may import is read as its own: a lost backslash in it refused at its place, an import it makes refused, any other module outside still refused', () => {
    const [data] = DATA_MODULES;
    assert.equal(data, 'packages/masker-wire/src/profile.ts');
    const entry = `import { listed } from '../../../../${data}';\nexport const used = [listed];\n`;
    assert.deepEqual(failuresOf({ [ENTRY]: entry }, {}, { [data]: "export const listed = ['a'];\n" }), [], 'the control: read, and clean');
    const lost = "export const listed = ['a\\.b'];\n";
    assert.deepEqual(failuresOf({ [ENTRY]: entry }, {}, { [data]: lost }).map(escapeOf), [`${data}:${place(lost, 'export const listed', '\\')}: \\. in a string`]);
    const importing = "export { other as listed } from './other.ts';\n";
    assert.deepEqual(failuresOf({ [ENTRY]: entry }, {}, { [data]: importing, 'packages/masker-wire/src/other.ts': "export const other = ['a'];\n" }),
        [`${data}:${place(importing, 'export { other', "'")}: the schema imports ./other.ts, no module of ${SCHEMA_DIR}/ this check reads, so its text would reach the DDL unread`]);
    const elsewhere = "import { listed } from '../../../../packages/masker-wire/src/edge.ts';\nexport const used = [listed];\n";
    assert.equal(failuresOf({ [ENTRY]: elsewhere }, {}, { 'packages/masker-wire/src/edge.ts': "export const listed = ['a'];\n" }).length, 1, 'another module outside, refused');
});

test('the schema is followed through every form of import the check reads, and a path to no module of the directory is refused, absolute or a URL', () => {
    // @lesson -- red with any of four forms taken out of the walk, which no other test sees: an import() of a literal, a
    // require() call, an import-equals, and the refusal of an absolute path or a file: URL. The walk decides which modules
    // are the schema, so each form is pinned here by the module it reaches.
    const entry = [
        "import { a } from './a.ts';",
        "export const later = () => import('./b.ts');",
        "import c = require('./c.ts');",
        "export * from './loader.cts';",
        "export * from '/abs/e.ts';",
        "export * from 'file:///abs/f.ts';",
        'export const used = [a, c];',
        '',
    ].join('\n');
    const lost = (name: string): string => `export const ${name} = 'a\\.b';\n`;
    const failures = failuresOf({
        [ENTRY]: entry, 'a.ts': lost('a'), 'b.ts': lost('b'), 'c.ts': lost('c'), 'd.ts': lost('d'), 'loader.cts': "exports.d = require('./d.ts').d;\n",
    });
    const index = `${SCHEMA_DIR}/${ENTRY}`;
    const unread = (line: string, specifier: string): string => `${index}:${place(entry, line, "'")}: the schema imports ${specifier}, no module of `
        + `${SCHEMA_DIR}/ this check reads, so its text would reach the DDL unread`;
    assert.deepEqual(failures.map(escapeOf), [
        unread("export * from '/abs/e.ts'", '/abs/e.ts'),
        unread("export * from 'file:", 'file:///abs/f.ts'),
        `${SCHEMA_DIR}/loader.cts: a CommonJS module of the schema, which can load another through module.require or a require of any name, `
        + 'neither of which this check can follow to its text',
        ...['a', 'b', 'c', 'd'].map((name) => `${SCHEMA_DIR}/${name}.ts:${place(lost(name), 'export const', '\\')}: \\. in a string`),
    ]);
});

test('the schema reaches no module by a specifier that is no path but Drizzle\'s, nor through getBuiltinModule or a CommonJS module, whatever the loader is named', () => {
    // @lesson -- red with any of these taking a helper's text past the check: createRequire inline or under another name, a
    // subpath import and a data: URL each put a lost backslash into an installed CHECK with every gate green.
    const entry = [
        "import { sql } from 'drizzle-orm';",
        "import { text } from 'drizzle-orm/pg-core';",
        "import { createRequire } from 'node:module';",
        "export const inline = createRequire(import.meta.url)('./helper.ts');",
        'const load = createRequire(import.meta.url);',
        "export const renamed = load('./helper.ts');",
        "export { suffix } from '#schema/helper.ts';",
        "export { suffix as inlined } from 'data:text/javascript,export const suffix = 1';",
        "import 'node:fs';",
        "export const runtime = process.getBuiltinModule('node:module');",
        "export const indexed = process['getBuiltinModule'];",
        "export * from './loader.cts';",
        'export const used = [sql, text];',
        '',
    ].join('\n');
    const helper = "export const suffix = '(\\.[a-z]+)?';\n";
    const failures = failuresOf({ [ENTRY]: entry, 'helper.ts': helper, 'loader.cts': "exports.suffix = module.require('./helper.ts').suffix;\n" });
    const index = `${SCHEMA_DIR}/${ENTRY}`;
    const unfollowed = (line: string, specifier: string): string => `${index}:${place(entry, line, "'")}: the schema imports ${specifier}, no path `
        + `to a module of ${SCHEMA_DIR}/ and no package of Drizzle's (drizzle-orm, drizzle-orm/pg-core), so this check cannot follow it and its `
        + 'text would reach the DDL unread';
    assert.deepEqual(failures, [
        unfollowed('import { createRequire }', 'node:module'),
        unfollowed('export { suffix }', '#schema/helper.ts'),
        unfollowed('export { suffix as inlined }', 'data:text/javascript,export const suffix = 1'),
        unfollowed("import 'node:fs'", 'node:fs'),
        `${index}:${place(entry, 'export const runtime', 'getBuiltinModule')}: the schema reaches getBuiltinModule, which hands it any module of `
        + 'the runtime, createRequire among them, through no import this check can follow',
        `${index}:${place(entry, 'export const indexed', "'")}: the schema reaches getBuiltinModule, which hands it any module of `
        + 'the runtime, createRequire among them, through no import this check can follow',
        `${SCHEMA_DIR}/loader.cts: a CommonJS module of the schema, which can load another through module.require or a require of any name, `
        + 'neither of which this check can follow to its text',
    ]);
    // What each of them hid: the helper reached by its path is read, and its backslash refused, in the same run.
    assert.deepEqual(failuresOf({ [ENTRY]: "export * from './helper.ts';\n", 'helper.ts': helper }).map(escapeOf),
        [`${SCHEMA_DIR}/helper.ts:${place(helper, 'export const suffix', '\\')}: \\. in a string`]);
});

test('the closed admission refuses the builtin module without its node: prefix, every subpath of Drizzle but its two entry points, and getBuiltinModule written as a template', () => {
    // @lesson -- red with `module` admitted, node:module's other name and with it createRequire; with every specifier
    // starting with drizzle-orm admitted; and with getBuiltinModule read as a string and not as a template: each passes
    // every other suite.
    const entry = [
        "import { sql } from 'drizzle-orm';",
        "import { text } from 'drizzle-orm/pg-core';",
        "import { createRequire } from 'module';",
        "export const inline = createRequire(import.meta.url)('./helper.ts');",
        "export const loaded = import('module');",
        "export * from 'drizzle-orm/sql';",
        "export * from 'drizzle-orm/pg-core/columns';",
        'export const templated = process[`getBuiltinModule`];',
        'export const used = [sql, text];',
        '',
    ].join('\n');
    const helper = "export const suffix = '(\\.[a-z]+)?';\n";
    const index = `${SCHEMA_DIR}/${ENTRY}`;
    const unfollowed = (line: string, specifier: string): string => `${index}:${place(entry, line, "'")}: the schema imports ${specifier}, no path `
        + `to a module of ${SCHEMA_DIR}/ and no package of Drizzle's (drizzle-orm, drizzle-orm/pg-core), so this check cannot follow it and its `
        + 'text would reach the DDL unread';
    assert.deepEqual(failuresOf({ [ENTRY]: entry, 'helper.ts': helper }), [
        unfollowed('import { createRequire }', 'module'),
        unfollowed('export const loaded', 'module'),
        unfollowed("export * from 'drizzle-orm/sql'", 'drizzle-orm/sql'),
        unfollowed("export * from 'drizzle-orm/pg-core/columns'", 'drizzle-orm/pg-core/columns'),
        `${index}:${place(entry, 'export const templated', '`')}: the schema reaches getBuiltinModule, which hands it any module of the runtime, `
        + 'createRequire among them, through no import this check can follow',
    ]);
    // What createRequire hid, in the same run: the helper reached by its path is read, and its backslash refused.
    assert.deepEqual(failuresOf({ [ENTRY]: "export * from './helper.ts';\n", 'helper.ts': helper }).map(escapeOf),
        [`${SCHEMA_DIR}/helper.ts:${place(helper, 'export const suffix', '\\')}: \\. in a string`]);
});

test('a module Node loads as CommonJS because of the package.json above it is refused, as one ending in .cts is', () => {
    const modules = { [ENTRY]: "export * from './nested/kept.ts';\n", 'nested/kept.ts': 'export const kept = 1;\n' };
    assert.deepEqual(failuresOf(modules), [], 'under the repository\'s package.json the module is ESM, and passes');
    assert.deepEqual(failuresOf({ ...modules, 'nested/package.json': '{"type": "commonjs"}\n' }), [
        `${SCHEMA_DIR}/nested/kept.ts: a CommonJS module of the schema, which can load another through module.require or a require of any name, `
        + 'neither of which this check can follow to its text',
    ]);
});

test('a module of the schema that is a symbolic link is refused, in the directory or out of it, onto a CommonJS module, the entry point among them', () => {
    // @lesson -- red with a module of the schema that is a symbolic link taking a lost backslash into an installed CHECK with
    // gate 15 green: Node resolves a link's imports from the file it points to, and a check that resolves them from the link
    // reads a clean twin there; asking the compiler whether the module is CommonJS by the link's path too, it passes a link
    // onto one under a package.json of type commonjs.
    const lossy = "export const SUFFIX = '(\\.[a-z]+)?';\n";
    const clean = "export const SUFFIX = '(\\\\.[a-z]+)?';\n";
    const patterns = "import { SUFFIX } from './columns.ts';\nexport const P = SUFFIX;\n";
    const index = `${SCHEMA_DIR}/${ENTRY}`;
    const linked = (file: string): string => `${SCHEMA_DIR}/${file}: a module of the schema that is a symbolic link, whose imports Node resolves `
        + 'from the file it points to and not from the link, so this check cannot follow them to their text';
    const lost = (file: string): string => `${SCHEMA_DIR}/${file}:${place(lossy, 'export const', '\\')}: \\. in a string`;
    const unread = (text: string, specifier: string): string => `${index}:${place(text, 'export', "'")}: the schema imports ${specifier}, `
        + `no module of ${SCHEMA_DIR}/ this check reads, so its text would reach the DDL unread`;

    // Each link is refused, and in the same run its target reached by its own path shows what the link hid. In the
    // directory: the check read ./columns.ts beside the link, a clean twin, where Node reads impl/columns.ts.
    const inside = { 'impl/patterns.ts': patterns, 'impl/columns.ts': lossy, 'columns.ts': clean };
    assert.deepEqual(failuresOf({ ...inside, [ENTRY]: "export { P } from './patterns.ts';\n" }, { 'patterns.ts': 'impl/patterns.ts' }), [linked('patterns.ts')]);
    assert.deepEqual(failuresOf({ ...inside, [ENTRY]: "export { P } from './impl/patterns.ts';\n" }).map(escapeOf), [lost('impl/columns.ts')]);

    // Out of the directory, at the repository's root.
    const lib = { 'lib/patterns.ts': patterns, 'lib/columns.ts': lossy };
    assert.deepEqual(failuresOf({ [ENTRY]: "export { P } from './patterns.ts';\n" }, { 'patterns.ts': '../../../../lib/patterns.ts' }, lib),
        [linked('patterns.ts')]);
    const outsideEntry = "export { P } from '../../../../lib/patterns.ts';\n";
    assert.deepEqual(failuresOf({ [ENTRY]: outsideEntry }, {}, lib), [unread(outsideEntry, '../../../../lib/patterns.ts')]);

    // Onto a CommonJS module, which the compiler, asked by the link's path, found no package.json of type commonjs above.
    const cjs = {
        'cjs/package.json': '{"type": "commonjs"}\n',
        'cjs/suffix.ts': "exports.P = module.require('./patterns.ts').P;\n",
        'cjs/patterns.ts': "exports.P = '(\\.[a-z]+)?';\n",
    };
    assert.deepEqual(failuresOf({ ...cjs, [ENTRY]: "export { P } from './suffix.ts';\n" }, { 'suffix.ts': 'cjs/suffix.ts' }), [linked('suffix.ts')]);
    assert.deepEqual(failuresOf({ ...cjs, [ENTRY]: "export { P } from './cjs/suffix.ts';\n" }), [
        `${SCHEMA_DIR}/cjs/suffix.ts: a CommonJS module of the schema, which can load another through module.require or a require of any name, `
        + 'neither of which this check can follow to its text',
    ]);

    // The entry point, whose imports are not followed from the link either.
    const v2 = { 'v2/index.ts': "export { SUFFIX as P } from './columns.ts';\n", 'v2/columns.ts': lossy };
    assert.deepEqual(failuresOf(v2, { [ENTRY]: 'v2/index.ts' }), [linked(ENTRY)]);
    assert.deepEqual(failuresOf({ ...v2, [ENTRY]: "export * from './v2/index.ts';\n" }).map(escapeOf), [lost('v2/columns.ts')]);

    // A directory that is a link is not walked, so an import through it names no module the check reads.
    const throughDirectory = "export { P } from './lib/patterns.ts';\n";
    assert.deepEqual(failuresOf({ [ENTRY]: throughDirectory, 'impl/patterns.ts': patterns, 'impl/columns.ts': lossy }, { lib: 'impl' }),
        [unread(throughDirectory, './lib/patterns.ts')]);
});

test('in the schema an identifier holding an escape is refused, and a template\'s line breaks are admitted as the line feeds JavaScript reads', () => {
    // @lesson -- red with an escape in an identifier left unread, a backslash JavaScript consumes before Drizzle receives what
    // the module shows; and red with a template's carriage return refused, which reaches Drizzle as a line feed. The template
    // below is read: its backslash-dot is refused.
    const entry = [
        "import { sql } from 'drizzle-orm';",
        'export const \\u0061bc = { \\u{70}i_key: 1, plain: 2 };',
        'class Kept { #\\u0078 = 1; }',
        'export const kept = new Kept();',
        "export const lines = sql`a ~ '\\.' AND a <> 'b\r\nc' AND a <> 'd\re'`;",
        '',
    ].join('\n');
    const failures = failuresOf({ [ENTRY]: entry });
    const index = `${SCHEMA_DIR}/${ENTRY}`;
    assert.deepEqual(failures.map(escapeOf), [
        `${index}:${place(entry, 'export const \\u0061bc', '\\u0061')}: \\u0061 in an identifier`,
        `${index}:${place(entry, 'export const \\u0061bc', '\\u{70}')}: \\u{70} in an identifier`,
        `${index}:${place(entry, 'class Kept', '\\u0078')}: \\u0078 in an identifier`,
        `${index}:${place(entry, 'export const lines', '\\.')}: \\. in a template tagged sql`,
    ]);
    assert.match(failures[0], /: JavaScript reads it as "a", and the backslash never reaches Drizzle\. An identifier is written as itself\.$/);
    assert.match(failures[1], /: JavaScript reads it as "p"/);
});

test('a suite is not read, nor a declaration file, and a directory with no entry point is refused rather than read as one with no schema', () => {
    const lost = "export const lost = 'a\\.b';\n";
    const dir = schemaWith({ 'probe.test.ts': lost, 'probe.d.ts': "export declare const lost: 'a\\.b';\n", 'a.ts': lost, 'deep/b.js': lost });
    try {
        assert.deepEqual(modulesUnder(dir, SCHEMA_DIR), [`${SCHEMA_DIR}/a.ts`, `${SCHEMA_DIR}/deep/b.js`]);
        assert.deepEqual(escapeFailures(dir, SCHEMA_DIR).failures,
            [`${SCHEMA_DIR}/${ENTRY}: no such module, so this check cannot tell which modules are the schema`]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// ------------------------------------------------------------------ the schema as committed

test('the schema as committed passes, and a copy of it with a doubled backslash halved in a CHECK and in a string the CHECKs are written from is refused there, in the same run', () => {
    const today = escapeFailures(REPO, SCHEMA_DIR);
    assert.deepEqual(today.failures, []);
    assert.equal(today.reading.modules, modulesUnder(REPO, SCHEMA_DIR).length + DATA_MODULES.length);
    assert.ok(today.reading.schema > 1 && today.reading.strings > 0 && today.reading.templates > 0, JSON.stringify(today.reading));

    const files = Object.fromEntries(modulesUnder(REPO, SCHEMA_DIR).map((file) => [file.slice(SCHEMA_DIR.length + 1), readFileSync(join(REPO, file), 'utf8')]));
    const data = Object.fromEntries(DATA_MODULES.map((file) => [file, readFileSync(join(REPO, file), 'utf8')]));
    const standard = replaced(files['core-hierarchy.ts'], "'^schema\\\\.org/", "'^schema\\.org/");
    const trimmed = replaced(files['columns.ts'], "const TRIMMED = '\\\\u0009-\\\\u000d", "const TRIMMED = '\\\\u0009-\\u000d");
    assert.notEqual(standard, files['core-hierarchy.ts'], 'the probe must anchor on record_types_standard_chk');
    assert.notEqual(trimmed, files['columns.ts'], 'the probe must anchor on the class trim() removes');
    assert.deepEqual(failuresOf(files, {}, data), [], 'the copy as it is passes: the refusal below is the halving');
    const failures = failuresOf({ ...files, 'core-hierarchy.ts': standard, 'columns.ts': trimmed }, {}, data);
    assert.deepEqual(failures.map(escapeOf), [
        `${SCHEMA_DIR}/columns.ts:${place(trimmed, 'export const TRIMMED', '\\u000d')}: \\u000d in a string`,
        `${SCHEMA_DIR}/core-hierarchy.ts:${place(standard, '    check("record_types_standard_chk"', '\\')}: \\. in a template tagged sql`,
    ]);
    assert.match(failures[0], /JavaScript reads it as U\+000D/);
});

// ------------------------------------------------------------------ the gate, run as a script

/** A copy of what gate 15 reads, with this repository's dependencies, in a scratch directory. */
function copyOfTheRepository(): string {
    const dir = mkdtempSync(join(tmpdir(), 'check-ddl-escapes-gate-'));
    const sources = (at: string): string[] => readdirSync(join(REPO, at)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => `${at}/${f}`);
    for (const file of ['package.json', TABLE_ACCESS, DDL, GRANTS, ...FUNCTIONS, DEFERRED, TRIGGERS, ...sources('tools/ddl'), ...sources(SCHEMA_DIR), ...DATA_MODULES, ...CONTRACT_FILES]) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        copyFileSync(join(REPO, file), join(dir, file));
    }
    symlinkSync(join(REPO, 'node_modules'), join(dir, 'node_modules'));
    return dir;
}

function run(dir: string, tool: string): { code: number | null; out: string } {
    const ran = spawnSync(process.execPath, [join(dir, 'tools/ddl', tool)], { encoding: 'utf8', timeout: 120_000 });
    return { code: ran.status, out: `${ran.stdout}${ran.stderr}` };
}

/** The SHA-256 of each of the two files the writer writes, in a tree. */
const shasOf = (dir: string): string[] => [DDL, GRANTS].map((file) => createHash('sha256').update(readFileSync(join(dir, file))).digest('hex'));

// A CHECK written as a template tagged sql: a Space's id, since a project's is written from its grammar with sql.raw (core-hierarchy.ts).
const SPACE_ID_CHECK = "sql`cluster_id ~ '^[A-Za-z0-9_-]{1,128}$'`";
const LOSSY_SPACE_ID_CHECK = "sql`cluster_id ~ '^[A-Za-z0-9_-]{1,128}(\\.[a-z]+)?$'`";

test('the writer, run as a script, refuses a backslash-dot written into a CHECK at its place and writes nothing, and writes the clean schema as committed', () => {
    const dir = copyOfTheRepository();
    try {
        const committed = shasOf(REPO);
        const clean = run(dir, 'emit.ts');
        assert.equal(clean.code, 0, clean.out);
        assert.equal(clean.out.match(/^emit-ddl: wrote /gm)?.length, emitted().size, `the pair and the rule of a type's contract's renderings: ${clean.out}`);
        assert.deepEqual(shasOf(dir), committed, 'the clean schema is written as the committed pair, byte for byte');

        const module = join(dir, SCHEMA_DIR, 'core-hierarchy.ts');
        const lossy = replaced(readFileSync(module, 'utf8'), SPACE_ID_CHECK, LOSSY_SPACE_ID_CHECK);
        writeFileSync(module, lossy);
        const refused = run(dir, 'emit.ts');
        assert.equal(refused.code, 1, refused.out);
        assert.ok(refused.out.includes(`${SCHEMA_DIR}/core-hierarchy.ts:${place(lossy, '    check("clusters_cluster_id_format"', '\\.')}: \\. in a template `
            + 'tagged sql: JavaScript reads it as ".", and the backslash never reaches Drizzle.'), refused.out);
        assert.match(refused.out, /^emit-ddl: 1 failure\(s\), nothing written$/m, 'the escape and nothing else');
        assert.doesNotMatch(refused.out, /emit-ddl: wrote/);
        assert.deepEqual(shasOf(dir), committed, 'nothing written');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the gate, run as a script, is red on a backslash-dot written into a CHECK and emitted, naming its place, and green once the backslash is doubled', async () => {
    const dir = copyOfTheRepository();
    try {
        const module = join(dir, SCHEMA_DIR, 'core-hierarchy.ts');
        const source = readFileSync(module, 'utf8');
        const check = SPACE_ID_CHECK;
        const lossy = replaced(source, check, LOSSY_SPACE_ID_CHECK);
        writeFileSync(module, lossy);
        // The writer refuses it (above), so the emission is written through the writer's function, as a writer older
        // than that refusal, or a hand, would have written it.
        const writer = await import(pathToFileURL(join(dir, 'tools/ddl/emit.ts')).href) as { emitted(): Map<string, string> };
        for (const [file, text] of writer.emitted()) writeFileSync(join(dir, file), text);
        assert.ok(readFileSync(join(dir, DDL), 'utf8').includes("CHECK (cluster_id ~ '^[A-Za-z0-9_-]{1,128}(.[a-z]+)?$')"),
            'the DDL holds the dot alone, as Drizzle received it: check 1 cannot see the loss');
        const red = run(dir, 'check.ts');
        assert.equal(red.code, 1, red.out);
        assert.ok(red.out.includes(`${SCHEMA_DIR}/core-hierarchy.ts:${place(lossy, '    check("clusters_cluster_id_format"', '\\.')}: \\. in a template `
            + 'tagged sql: JavaScript reads it as ".", and the backslash never reaches Drizzle.'), red.out);
        assert.match(red.out, /check-ddl: 1 failure\(s\)/, 'the escape and nothing else');

        writeFileSync(module, replaced(source, check, "sql`cluster_id ~ '^[A-Za-z0-9_-]{1,128}(\\\\.[a-z]+)?$'`"));
        assert.equal(run(dir, 'emit.ts').code, 0);
        const green = run(dir, 'check.ts');
        assert.equal(green.code, 0, green.out);
        assert.match(green.out, /JavaScript consumes no backslash in the \d+ strings and \d+ templates read in \d+ modules, \d+ of them the schema\.$/m);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
