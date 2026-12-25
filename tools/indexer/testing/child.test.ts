// A suite's Node child (./child.ts): read once it ended by itself; one that did not fails its suite, its end named.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { getHeapStatistics } from 'node:v8';
import ts from 'typescript';
import { repoFiles } from '../../files.ts';
import { CHILD_MS, ranToItsEnd } from './child.ts';

const REPO = join(import.meta.dirname, '../../..');

const failed = (pattern: RegExp) => (error: Error): boolean => pattern.test(error.message);

/** Whether `file` takes Node's child_process: an import, an export from it, or a require() or import() of it, as the parser reads them. */
function startsChildren(file: string, text: string): boolean {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    let takes = false;
    const named = (node: ts.Node | undefined): void => {
        if (node !== undefined && ts.isStringLiteralLike(node) && /^(node:)?child_process$/.test(node.text)) takes = true;
    };
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) named(node.moduleSpecifier);
        if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
            || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) named(node.arguments[0]);
        ts.forEachChild(node, visit);
    };
    visit(source);
    return takes;
}

/**
 * The callee of each call in `file` given an array that names the masker's closure or the runner, each a child over the whole tree: a
 * literal ending in maskerClosure.ts, or the identifier RUN, anywhere in the array, as the parser reads them.
 */
function startersOf(file: string, text: string): string[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const names = (node: ts.Node): boolean => (ts.isIdentifier(node) && node.text === 'RUN')
        || ((ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) && node.text.endsWith('maskerClosure.ts'))
        || ts.forEachChild(node, (child) => names(child) || undefined) === true;
    const starters: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && node.arguments.some((a) => ts.isArrayLiteralExpression(a) && names(a))) starters.push(node.expression.getText(source));
        ts.forEachChild(node, visit);
    };
    visit(source);
    return starters;
}

test('a child that ends by itself is read: its exit code and what it printed', () => {
    const ran = ranToItsEnd(['-e', 'process.stdout.write("out"); process.stderr.write("err"); process.exitCode = 3'], { env: process.env });
    assert.deepEqual(ran, { status: 3, stdout: 'out', stderr: 'err' });
});

test('a child its bound ends fails its suite: no exit code, the signal, the error and the time, each named', () => {
    assert.throws(() => ranToItsEnd(['-e', 'setTimeout(() => {}, 10_000)'], { env: process.env, boundMs: 500 }),
        failed(/: no exit code after \d+ ms of 500, signal SIGTERM, error ETIMEDOUT \(spawnSync .+ ETIMEDOUT\)/));
});

test('a child a signal ends, and one that never starts, fail their suite the same way, under the bound of every child', () => {
    assert.throws(() => ranToItsEnd(['-e', 'process.stderr.write("last words"); process.kill(process.pid, "SIGKILL")'], { env: process.env }),
        failed(new RegExp(`: no exit code after \\d+ ms of ${CHILD_MS}, signal SIGKILL, error none\\nlast words$`)));
    assert.throws(() => ranToItsEnd(['-e', ''], { cwd: '/no/such/directory', env: process.env }),
        failed(/: no exit code after \d+ ms of \d+, signal null, error ENOENT /));
});

test('a child takes the heap its file\'s process was given, not the one Node would give it alone', () => {
    // @lesson -- red with a child given no heap of its file's (./child.ts): on a runner under 15 GB Node gives a child 2 GB, and the
    // indexer's check of the whole tree outgrows it while its file is given 4 GB.
    const ran = ranToItsEnd(['-e', 'process.stdout.write(String(require("node:v8").getHeapStatistics().heap_size_limit))'], { env: process.env });
    assert.deepEqual([ran.status, Number(ran.stdout)], [0, getHeapStatistics().heap_size_limit]);
});

// @lesson -- red with the masker's closure or the runner's refusals started by a spawnSync of their own (tools/boundaries.test.ts,
// tools/tests/run.test.ts): a child over the whole tree runs at Node's default heap, 2 GB on the runner, or at one given by hand that no
// change of the launcher's reaches.
test('@lesson the masker\'s closure and the runner\'s refusals start through ./child.ts: their two suites give ranToItsEnd alone an array naming maskerClosure.ts or RUN', () => {
    const suites = ['tools/boundaries.test.ts', 'tools/tests/run.test.ts'];
    const starters = Object.fromEntries(suites.map((f) => [f, [...new Set(startersOf(f, readFileSync(join(REPO, f), 'utf8')))]]));
    assert.deepEqual(starters, { 'tools/boundaries.test.ts': ['ranToItsEnd'], 'tools/tests/run.test.ts': ['ranToItsEnd'] });
});

test('the indexer and tools/script.test.ts start a child through ./child.ts alone', () => {
    const modules = repoFiles(REPO).filter((f) => (f.startsWith('tools/indexer/') || f === 'tools/script.test.ts') && f.endsWith('.ts'));
    assert.deepEqual(modules.filter((f) => startsChildren(f, readFileSync(join(REPO, f), 'utf8'))), ['tools/indexer/testing/child.ts']);
});
