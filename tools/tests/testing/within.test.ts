// The race of a lesson's work against a timer (within.ts): what the work came to, its refusal, or the late value at its bound, the
// timer cleared whichever came first; and every race of the tree's suites and testing modules against a timer of their own made
// through it, so that none leaves a timer armed past its file's last lesson, holding the file's process until it fires.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';

import { SCAN_ROOTS } from '../../indexer/config.ts';
import { within } from './within.ts';

const REPO = join(import.meta.dirname, '../../..');
const HELPER = 'tools/tests/testing/within.ts';

/** How many timers hold this process's loop. */
const armed = (): number => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;

// @lesson -- red with the timer left armed once the work came first (within): a lesson whose work won holds its file's process until
// the bound it never reached has passed.
test('within answers what the work came to, its refusal, or the late value at its bound, and leaves no timer armed whichever came first', async () => {
    const before = armed();
    assert.equal(await within(Promise.resolve('done'), 60_000, 'late'), 'done');
    assert.equal(armed(), before, 'the work came first: its timer cleared');
    await assert.rejects(within(Promise.reject(new Error('TEST refused')), 60_000, 'late'), /TEST refused/);
    assert.equal(armed(), before, 'the work refused first: its timer cleared');
    assert.equal(await within(new Promise<never>(() => {}), 5, 'late'), 'late');
    assert.equal(armed(), before, 'the bound came first: nothing left');
});

/** Whether `node` arms a timer: a call of setTimeout in it, by that name or as a member of an object, globalThis's or node:timers'. */
function armsTimer(node: ts.Node): boolean {
    if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if ((ts.isIdentifier(callee) && callee.text === 'setTimeout') || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'setTimeout')) return true;
    }
    return ts.forEachChild(node, armsTimer) === true;
}

/**
 * The lines of `text`'s races against a timer of their own, read as TypeScript's parser reads the code: each Promise.race whose array
 * holds an element that arms one, or a name the file binds to an initializer that does. ITS LIMIT: what a function the element calls
 * arms, and a name bound by an assignment, it does not read.
 */
function timerRaces(file: string, text: string): number[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const bound = new Map<string, ts.Expression[]>();
    const races: ts.CallExpression[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
            bound.set(node.name.text, [...(bound.get(node.name.text) ?? []), node.initializer]);
        }
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)
            && node.expression.expression.text === 'Promise' && node.expression.name.text === 'race') races.push(node);
        ts.forEachChild(node, visit);
    };
    visit(source);
    const timed = (element: ts.Expression): boolean => armsTimer(element) || (ts.isIdentifier(element) && (bound.get(element.text) ?? []).some(armsTimer));
    return races.filter((race) => race.arguments.some((list) => ts.isArrayLiteralExpression(list) && list.elements.some(timed)))
        .map((race) => source.getLineAndCharacterOfPosition(race.getStart(source)).line + 1);
}

/** Every suite and testing module under the scanned roots, repo-relative with '/'. */
function suitesAndTesting(repo: string): string[] {
    const found: string[] = [];
    const walk = (rel: string): void => {
        for (const entry of readdirSync(join(repo, rel), { withFileTypes: true })) {
            if (entry.isDirectory()) walk(`${rel}/${entry.name}`);
            else if (entry.isFile() && entry.name.endsWith('.ts') && (entry.name.endsWith('.test.ts') || rel.split('/').includes('testing'))) found.push(`${rel}/${entry.name}`);
        }
    };
    for (const root of SCAN_ROOTS) walk(root);
    return found.sort();
}

// @lesson -- red with a race of a lesson's work against a timer of its own (the reading above): one left armed when the work comes
// first, as projectDeletion.test.ts's ten seconds and upkeep.test.ts's twenty held their files' processes past their last lessons.
test('no suite or testing module of the tree races its work against a timer of its own: every such race is made through within', () => {
    const files = suitesAndTesting(REPO);
    assert.ok(files.includes(HELPER) && files.includes('tools/tests/testing/within.test.ts'), 'the control: the walk finds the helper and its suite');
    assert.deepEqual(timerRaces(HELPER, readFileSync(join(REPO, HELPER), 'utf8')).length, 1, 'the control: the reading finds the helper\'s own race');
    const found = files.filter((file) => file !== HELPER).flatMap((file) => timerRaces(file, readFileSync(join(REPO, file), 'utf8')).map((line) => `${file}:${line}`));
    assert.deepEqual(found, []);
});

test('the reading on texts of its own: a timer raced inline, unref\'d, as a member, or through a name is found; a race of work alone, of setImmediate or of an abort, and a sleep, are not', () => {
    const text = [
        "await Promise.race([work, new Promise((resolve) => setTimeout(() => resolve('late'), 5_000))]);",
        'await Promise.race([work, new Promise((resolve) => { setTimeout(resolve, 2_000).unref(); })]);',
        'await Promise.race([work.then(() => true), new Promise((resolve) => globalThis.setTimeout(resolve, 10))]);',
        'await Promise.race([work, timers.setTimeout(5)]);',
        "const late = new Promise((resolve) => { timer = setTimeout(() => resolve('late'), 5_000); });",
        'await Promise.race([work, late]);',
        'await Promise.race([work, other]);',
        "await Promise.race([work, new Promise((resolve) => setImmediate(() => resolve('pending')))]);",
        "await Promise.race([work, new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); })]);",
        'await new Promise((resolve) => setTimeout(resolve, 5));',
    ].join('\n');
    assert.deepEqual(timerRaces('tools/x.test.ts', text), [1, 2, 3, 4, 6]);
});
