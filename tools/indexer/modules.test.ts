// What can become a node of this index, and what `module.loc` counts.
//
// @lesson -- a node_modules file reached by a relative path, made a row, turns `./tools/codemap drift` red for an
// `npm install`, and an assertion over `index/*.jsonl` passes over that defect on a fresh clone before the install: the
// probe cases below build their own fixture, and the delivered bytes are read by the `every-edge-target-is-a-module`
// invariant. `loc` reads the final byte: `split('\n').length` counts the trailing empty string of a terminated file, and
// an unconditional `- 1` undercounts an unterminated one, which only a fixture holds: every module of this tree is terminated.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Project, ts } from 'ts-morph';

import { EXCLUDED_SEGMENTS } from './config.ts';
import { listFiles } from './generate.ts';
import { moduleRow, readAliases, resolveSpecifier, textLines } from './modules.ts';

const REPO = join(import.meta.dirname, '../..');

/** A sandbox tree, with every path written as given. Directories are created as needed. */
function sandbox(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'modules-'));
    for (const [rel, body] of Object.entries(files)) {
        mkdirSync(join(dir, dirname(rel)), { recursive: true });
        writeFileSync(join(dir, rel), body, 'utf8');
    }
    return dir;
}

function inSandbox(files: Record<string, string>, body: (dir: string) => void): void {
    const dir = sandbox(files);
    try { body(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** `probe()` is reached only through this, so the tests drive the real entry point. */
const resolve = (repo: string, from: string, spec: string, known: string[] = []) =>
    resolveSpecifier(repo, from, spec, new Map(), new Set(known));

// ---------------------------------------------------------------- what is a node

test('a specifier that resolves into an excluded directory is not an edge', () => {
    // The defect's own condition, BUILT rather than read: the file is there on disk, and
    // resolution still refuses it. That is what makes the absent case and the present case
    // give the same index -- with the file absent there is nothing to resolve, and with it
    // present it is refused, so the two generations cannot differ.
    for (const segment of EXCLUDED_SEGMENTS) {
        inSandbox({
            'tools/probe.ts': 'export const a = 1;\n',
            [`${segment}/pkg/src/validator.mjs`]: 'export default 1;\n',
        }, (dir) => {
            assert.ok(existsSync(join(dir, `${segment}/pkg/src/validator.mjs`)),
                'the fixture did not write the file, so this case proves nothing');
            assert.equal(
                resolve(dir, 'tools/probe.ts', `../${segment}/pkg/src/validator.mjs`), null,
                `${segment}/ is excluded from the walk and must not be reachable by resolution`);
        });
    }
});

test('a mis-cased excluded directory is refused too, so the index does not depend on case folding', () => {
    // An exact segment comparison would have let this through on a case-insensitive
    // filesystem, where existsSync succeeds, and the same tree would then index
    // differently on a case-sensitive volume -- gate 4 red for the filesystem.
    inSandbox({
        'tools/probe.ts': 'export const a = 1;\n',
        'node_modules/pkg/src/validator.mjs': 'export default 1;\n',
    }, (dir) => {
        assert.equal(resolve(dir, 'tools/probe.ts', '../NODE_MODULES/pkg/src/validator.mjs'), null);
    });
});

test('a file at the repository root still resolves, which is what the fallback is for', () => {
    // The edge this fix must NOT remove: tools/boundaries.test.ts -> .dependency-cruiser.cjs.
    // That file is outside SCAN_ROOTS, so it is never in `known`, and it is tracked and
    // deterministic. `known` is passed empty so the fallback is the only thing that can
    // answer.
    inSandbox({
        'tools/probe.ts': 'export const a = 1;\n',
        '.dependency-cruiser.cjs': 'module.exports = {};\n',
    }, (dir) => {
        assert.equal(resolve(dir, 'tools/probe.ts', '../.dependency-cruiser.cjs'),
            '.dependency-cruiser.cjs');
    });
    // And on the real repository, through the real file.
    assert.equal(resolve(REPO, 'tools/boundaries.test.ts', '../.dependency-cruiser.cjs'),
        '.dependency-cruiser.cjs');
});

test('a directory is never returned as a module path', () => {
    // EXTS starts with the empty extension, so a fallback that took whatever exists would answer
    // with the directory itself: an edge to `tools/legacy` while `tools/legacy/index.js` is the
    // module row, which is the index contradicting itself in two tables.
    inSandbox({
        'tools/probe.ts': 'export const a = 1;\n',
        'legacy/index.js': 'module.exports = 1;\n',
        'tools/legacy/index.js': 'module.exports = 1;\n',
    }, (dir) => {
        assert.equal(resolve(dir, 'tools/probe.ts', '../legacy'), null);
        assert.equal(resolve(dir, 'tools/probe.ts', './legacy'), null);
    });
});

test('a directory the walk never visits is not reachable by resolution either', () => {
    // `out/`, `.idea/` and `index/.regen/` are in .gitignore and NOT in EXCLUDED_SEGMENTS,
    // so a segment blocklist would have left them open. The fallback is scoped to the
    // repository root instead, which closes the whole class rather than the listed names.
    inSandbox({
        'tools/probe.ts': 'export const a = 1;\n',
        'out/built.ts': 'export const b = 1;\n',
    }, (dir) => {
        assert.equal(resolve(dir, 'tools/probe.ts', '../out/built.ts'), null);
    });
});

test('the walk follows no symlink, so a link into node_modules is not a module', () => {
    // The walk half. statSync follows a symlink, so one `ln -s` from a scan root would walk
    // straight into node_modules and emit the target as a MODULE row -- with a service, a layer,
    // an owner and a loc -- and also put the path into `known`, where probe's FIRST loop returns
    // it before any fallback check can run. A link's target can be anywhere on the machine.
    inSandbox({
        'tools/probe.ts': 'export const a = 1;\n',
        'node_modules/pkg/src/validator.mjs': 'export default 1;\n',
    }, (dir) => {
        symlinkSync(join(dir, 'node_modules/pkg'), join(dir, 'tools/vendor'));
        assert.ok(existsSync(join(dir, 'tools/vendor/src/validator.mjs')),
            'the symlink was not created, so this test proves nothing');
        assert.deepEqual(listFiles(dir), ['tools/probe.ts']);
        assert.equal(resolve(dir, 'tools/probe.ts', './vendor/src/validator.mjs'), null);
    });
});

test('the vendored validator is on disk and still resolves to nothing', () => {
    // Proof by cases that the index cannot depend on this package being installed: with it
    // ABSENT there is nothing for existsSync to find, and this asserts the PRESENT case.
    // The assertion on existsSync is what stops the test passing for the wrong reason.
    const vendored = 'node_modules/dependency-cruiser/src/schema/configuration.validate.mjs';
    assert.ok(existsSync(join(REPO, vendored)),
        'dependency-cruiser is not installed, so this test proves nothing: run npm ci');
    assert.equal(resolve(REPO, 'tools/boundaries.test.ts', `../${vendored}`), null);
});

test('the tsconfig paths branch is unexercised, which is why no test drives it', () => {
    // modules.ts credits "relative paths plus the tsconfig `paths` aliases". There are no
    // aliases: the branch has never resolved anything. Asserted rather than narrated, so
    // the day one is added the branch starts deciding and this says so.
    assert.equal(readAliases(REPO).size, 0);
});

// ---------------------------------------------------------------- module.loc

/** One in-memory project: createSourceFile stores the text verbatim, a missing final
 *  newline included. Measured on ts-morph 28.0.0. */
const project = new Project({
    useInMemoryFileSystem: true,
    compilerOptions: { allowJs: true, target: ts.ScriptTarget.ES2022, noLib: true },
});

function locOf(name: string, text: string): number {
    const sf = project.createSourceFile(`/probe/${name}`, text, { overwrite: true });
    // Row values are string | number | boolean | null, so the compiler needs this.
    return Number(moduleRow(`tools/probe/${name}`, sf).loc);
}

const LOC_CASES: Array<[name: string, text: string, want: number, guards: string]> = [
    // The trailing empty string: `split('\n').length` says 3.
    ['terminated.ts', 'const a = 1;\nconst b = 2;\n', 2, 'the trailing empty string'],
    // The case an unconditional `- 1` gets wrong, and no file in this tree would notice:
    // every file in the scanned set ends with a newline.
    ['unterminated.ts', 'const a = 1;\nconst b = 2;', 2, 'an unconditional minus one'],
    // Unreachable from this tree -- there is no zero-byte module -- so only here.
    ['empty.ts', '', 0, 'an empty file counted as one line'],
    // One empty line is one line. This is what separates "lines of text" from
    // "newlines plus one".
    ['one-newline.ts', '\n', 1, 'newlines plus one'],
    // ts-morph preserves CRLF verbatim rather than normalising it, so the formula has to
    // be right on one. Nothing tracked has a CR today.
    ['crlf.ts', 'const a = 1;\r\nconst b = 2;\r\n', 2, 'a CRLF file shifting every count'],
];

for (const [name, text, want, guards] of LOC_CASES) {
    test(`loc of ${name} is ${want}, which guards against ${guards}`, () => {
        assert.equal(locOf(name, text), want);
    });
}

test('the two newline cases agree, which is what no single-case fix can do', () => {
    // The pair is the demonstration, not the two files. `split('\n').length` is right on
    // the unterminated case and wrong on the terminated one; `split('\n').length - 1` is
    // the reverse. Only a formula that reads the final byte gets both, and these two texts
    // differ by exactly that byte.
    const [withNewline, withoutNewline] = ['const a = 1;\nconst b = 2;\n', 'const a = 1;\nconst b = 2;'];
    assert.equal(withNewline.length - withoutNewline.length, 1, 'the fixtures must differ by one byte');
    assert.equal(textLines(withNewline), textLines(withoutNewline));
    assert.notEqual(withNewline.split('\n').length, withoutNewline.split('\n').length);
});

test('every committed loc equals the line count of the file on disk', () => {
    // The only assertion here whose oracle is not the indexer. It reads the delivered
    // artifact against the bytes it describes, and it is red on either off-by-one.
    const rows = readFileSync(join(REPO, 'index/module.jsonl'), 'utf8')
        .trim().split('\n').map((line) => JSON.parse(line) as { path: string; loc: number });
    assert.ok(rows.length > 0, 'index/module.jsonl is empty, so this test proves nothing');
    for (const { path, loc } of rows) {
        assert.equal(loc, textLines(readFileSync(join(REPO, path), 'utf8')), path);
    }
});
