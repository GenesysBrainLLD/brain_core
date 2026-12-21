// The rehearsal's report (report.ts): a run passes only where every step ran, checked something, held and had its calls read, and its
// coverage, its budget and its clean-up held with nothing left, each broken alone; what is not known is said so, never a zero; a check
// that failed names the conditions that did not hold; and both files are written whole, their user's alone, no secret in them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { knowSecret } from '../../packages/sdk/src/index.ts';
import { check } from './checks.ts';
import { lineOf, markdownOf, outcomeOf, stepOutcome, writeReport, type RunReport, type StepRecord } from './report.ts';

const held = (what: string) => check(what, { so: true }, 'TEST seen');
const broken = (what: string) => check(what, { so: true, 'the other': false }, 'came | otherwise');
const calls = { model: 3, vectors: 2, byFormat: { document_brief: 1 } };
const step = (name: string, over: Partial<StepRecord> = {}): StepRecord => ({ name, outcome: 'passed', ms: 1200, calls, checks: [held(`${name} holds`)], ...over });
const whole = { steps: [step('one'), step('two')], coverage: [held('coverage')], budget: held('budget'), cleanup: [held('clean-up')], left: [] };

test('a step passes where it ended, checked something and each check held', () => {
    assert.equal(stepOutcome([held('a')], undefined), 'passed');
    assert.equal(stepOutcome([], undefined), 'failed', 'a step that checked nothing proves nothing');
    assert.equal(stepOutcome([held('a'), broken('b')], undefined), 'failed');
    assert.equal(stepOutcome([held('a')], 'stopped'), 'failed');
});

test('a run passes only where every part of it held, each broken alone', () => {
    assert.equal(outcomeOf(whole), 'passed');
    for (const [what, over] of Object.entries({
        'no step': { steps: [] }, 'a step failed': { steps: [step('one'), step('two', { outcome: 'failed' })] }, 'a step not run': { steps: [step('one'), step('two', { outcome: 'not run' })] },
        'a failed check under a step marked passed': { steps: [step('one', { checks: [broken('a')] })] }, 'a step with no check': { steps: [step('one', { checks: [] })] },
        'a step whose calls were not read': { steps: [step('one'), step('two', { calls: null })] }, 'an error under a step marked passed': { steps: [step('one', { error: 'stopped' })] },
        'no coverage': { coverage: [] }, 'a coverage short': { coverage: [held('a'), broken('b')] }, 'the budget': { budget: broken('budget') }, 'no clean-up': { cleanup: [] },
        'a clean-up short': { cleanup: [held('a'), broken('b')] }, 'something left': { left: ['project TEST'] },
    })) assert.equal(outcomeOf({ ...whole, ...over }), 'failed', what);
});

const report: RunReport = {
    run: 'TEST', started: '2026-12-17T00:00:00.000Z', ended: '2026-12-17T00:30:00.000Z', outcome: 'failed', installation: { core: 'https://core.example.invalid', build: 'unknown' }, caps: { model: 120, vectors: 80 }, calls,
    budget: held('the calls'), steps: [step('one'), step('two', { outcome: 'failed', checks: [broken('two holds')], calls: { ...calls, byFormat: {} }, error: 'stopped' }), step('three', { outcome: 'not run', checks: [], calls: null })],
    coverage: [held('every command')], notProvoked: { ask_rows: 'TEST why' }, cleanup: [held('the people')], left: [],
};

test('a reader finds each step with its outcome, its time, its calls and its checks, and what is not known said unknown', () => {
    assert.deepEqual(markdownOf(report).split('\n'), [
        '# Rehearsal TEST: failed', '', '2026-12-17T00:00:00.000Z to 2026-12-17T00:30:00.000Z. Calls: 3 of 120 to the model, 2 of 80 for vectors.', '', '- held: the calls (TEST seen)', '',
        '## The installation', '', '```json', '{', '  "core": "https://core.example.invalid",', '  "build": "unknown"', '}', '```', '',
        '## The steps', '', '| Step | Outcome | Seconds | Model | Vectors | Checks |', '|---|---|---|---|---|---|',
        '| one | passed | 1.2 | 3 | 2 | 1 of 1 |', '| two | failed | 1.2 | 3 | 2 | 0 of 1 |', '| three | not run | 1.2 | unknown | unknown | 0 of 0 |', '',
        '### one', '', '- held: one holds (TEST seen)', '- calls by format: document_brief 1', '',
        '### two', '', 'Stopped: stopped', '', '- FAILED: two holds: not so: the other (came \\| otherwise)', '',
        '### three', '', '',
        '## Coverage', '', '- held: every command (TEST seen)', '', "## The refusals' kinds no caller brings about", '', '- ask_rows: TEST why', '',
        '## Clean-up', '', '- held: the people (TEST seen)', '', 'Nothing the run made is left.', '',
    ]);
    assert.match(markdownOf({ ...report, calls: null }), /Calls: unknown of 120 to the model, unknown of 80 for vectors/);
    assert.match(markdownOf({ ...report, left: ['person TEST: remove her'] }), /^Left, .*--clean-up`:\n\n- person TEST: remove her$/m);
    assert.equal(lineOf(check('nothing', {})), '- FAILED: nothing: not so: nothing was held');
});

test('both files are written whole, their user\'s alone, and no secret the process knows is in either', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'rehearsal-report-')), 'report');
    const secret = 'TEST-secret-of-the-lesson';
    knowSecret(secret);
    try {
        writeReport(out, { ...report, steps: [step('one', { checks: [check('a', { [`holds ${secret}`]: false }, { [secret]: [secret] })], error: `at ${secret}` })] });
        const [json, md] = ['report.json', 'report.md'].map((name) => readFileSync(join(out, name), 'utf8')) as [string, string];
        assert.deepEqual([json.includes(secret), md.includes(secret), json.match(/\[redacted\]/g)?.length], [false, false, 4]);
        writeReport(out, report);
        assert.deepEqual(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')), report);
        assert.equal(readFileSync(join(out, 'report.md'), 'utf8'), markdownOf(report));
        for (const file of ['report.json', 'report.md']) assert.equal(statSync(join(out, file)).mode & 0o777, 0o600, file);
    } finally {
        rmSync(join(out, '..'), { recursive: true, force: true });
    }
});
