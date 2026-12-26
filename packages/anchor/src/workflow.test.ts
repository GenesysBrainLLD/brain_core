// The Python verifier is held to the vectors in CI: the gates' job (.github/workflows/ci.yml) installs uv at its pinned archive and
// sha256, takes the runner's Python 3.11 and syncs packages/anchor/python from its lock before the gates, whatever they do; then
// ./tools/ci runs the gates and the Python suites of the gates' part on that environment (GENESYSBRAIN_PYTHON), the vector suite
// among them with -I through the tests' guard in Python (tools/python-suites). The real model's job runs the same uv block, by its
// alias. A workflow or a command without the suite is red here (the negative controls).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PYTHON_GUARD, suitesOf } from '../../../tools/tests/pythonGuard.ts';

const REPO = join(import.meta.dirname, '..', '..', '..');
const WORKFLOW = readFileSync(join(REPO, '.github', 'workflows', 'ci.yml'), 'utf8');
const COMMAND = readFileSync(join(REPO, 'tools', 'python-suites'), 'utf8');
const CI = readFileSync(join(REPO, 'tools', 'ci'), 'utf8');
/** uv's archive held to a sha256 before it is opened; which version it is, tools/pins/places.test.ts holds to every other place's. */
const CHECKED = /\n {10}echo "[0-9a-f]{64} {2}\$RUNNER_TEMP\/uv\.tar\.gz" \| sha256sum -c -\n/;

/** A job's steps, each its text from its dash: the job is the key two spaces in, until the next one. */
function stepsOf(text: string, job: string): string[] {
    const lines = text.split('\n');
    const start = lines.indexOf(`  ${job}:`);
    if (start < 0) return [];
    const end = lines.findIndex((line, i) => i > start && /^ {2}[A-Za-z0-9_-]+:\s*$/.test(line));
    return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').split('\n      - ').slice(1).map((step) => step.trimEnd());
}

/** What is wrong with the anchor's steps in a workflow's text and its suite in the gates' command: nothing, on the tree's. */
function anchorStepsFindings(text: string, command: string = COMMAND, ci: string = CI): string[] {
    const steps = stepsOf(text, 'gates-only');
    const at = (needle: string) => steps.findIndex((s) => s.includes(needle));
    const uv = at('name: uv ');
    const python = at('uses: actions/setup-python@v6');
    const sync = at('uv sync --frozen');
    const gates = at('run: ./tools/ci');
    const findings: string[] = [];
    if (Math.min(uv, python, sync, gates) < 0) return ['a step is missing: uv, Python, the sync or the gates'];
    if (!(uv < python && python < sync && sync < gates)) findings.push('the steps are out of order');
    if (!steps[uv].includes('run: &uv-archive |') || !CHECKED.test(steps[uv])) findings.push('uv\'s archive is held to no sha256');
    if (!steps[python].includes("python-version: '3.11'")) findings.push('Python is not 3.11');
    if (!steps[sync].includes('working-directory: packages/anchor/python') || !steps[sync].includes('UV_PYTHON_DOWNLOADS: never')) findings.push('the sync is not of the lock');
    if (!steps[gates].includes('GENESYSBRAIN_CI_SHARD: gates') || !steps[gates].includes('GENESYSBRAIN_PYTHON: ${{ runner.temp }}/anchor-venv/bin/python')) {
        findings.push('the gates do not run on the anchor\'s environment');
    }
    for (const i of [uv, python, sync, gates]) if (!steps[i].includes('\n        if: ${{ !cancelled() }}')) findings.push(`step ${i} may be skipped by a red step`);
    if (/continue-on-error/.test(steps.join('\n'))) findings.push('a failure is swallowed');
    const real = stepsOf(text, 'real-model').find((s) => s.includes('name: uv '));
    if (real === undefined || !real.includes('run: *uv-archive')) findings.push('the real model\'s job does not run the same uv block');
    const { suites, run } = suitesOf(command);
    if (!suites.includes('packages/anchor/python/vectors_test.py')) findings.push('the gates\' command runs no vector suite');
    if (run !== `"$GENESYSBRAIN_PYTHON" -I ${PYTHON_GUARD} "$suite"`) findings.push('the suite does not run with -I through the tests\' guard');
    if (!/\n {2}run "[^"]+" +"\$DIR\/tools\/python-suites"\n(?:.*\n)*?fi\n/.test(ci.slice(ci.indexOf('if [ "$gates" = 1 ]; then')))) findings.push('the gates\' part runs no Python suite');
    return findings;
}

test('the gates\' job syncs the anchor\'s Python verifier from its lock and the gates\' part runs every vector with it, whatever the gates did', () => {
    assert.deepEqual(anchorStepsFindings(WORKFLOW), []);
    // The negative controls: the suite gone from the command, the sha256 not checked, the gates on no environment, the environment after them,
    // the suite run without -I or without the tests' guard, the command out of the gates' part.
    assert.deepEqual(anchorStepsFindings(WORKFLOW, COMMAND.replace('packages/anchor/python/vectors_test.py ', '')), ['the gates\' command runs no vector suite']);
    assert.deepEqual(anchorStepsFindings(WORKFLOW.replace(CHECKED, '\n')), ['uv\'s archive is held to no sha256']);
    assert.deepEqual(anchorStepsFindings(WORKFLOW.replace('          GENESYSBRAIN_PYTHON: ${{ runner.temp }}/anchor-venv/bin/python\n', '')),
        ['the gates do not run on the anchor\'s environment']);
    const gatesStep = WORKFLOW.slice(WORKFLOW.indexOf('      - name: every gate'), WORKFLOW.indexOf('\n\n  tests:') + 1);
    const uvStep = WORKFLOW.indexOf('      - &uv-step');
    assert.ok(gatesStep.length > 0 && uvStep > 0);
    assert.deepEqual(anchorStepsFindings(WORKFLOW.replace(gatesStep, '').replace('      - &uv-step', `${gatesStep}      - &uv-step`)), ['the steps are out of order']);
    assert.deepEqual(anchorStepsFindings(WORKFLOW, COMMAND.replace(`-I ${PYTHON_GUARD} "$suite"`, `${PYTHON_GUARD} "$suite"`)),
        ['the suite does not run with -I through the tests\' guard']);
    assert.deepEqual(anchorStepsFindings(WORKFLOW, COMMAND.replace(`-I ${PYTHON_GUARD} "$suite"`, '-I "$suite"')), ['the suite does not run with -I through the tests\' guard']);
    assert.deepEqual(anchorStepsFindings(WORKFLOW, COMMAND, CI.replace(/\n {2}run "[^"]+" +"\$DIR\/tools\/python-suites"/, '')), ['the gates\' part runs no Python suite']);
});
