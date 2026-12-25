// The summary of a sharded run is green only when the shards together ran every test file once and each was green, and red, naming the file
// or the shard, for each way that can fail. Its inputs are the shards' accounts as tools/tests/run.ts writes them, built here by hand, so each
// failure is made on purpose: a file no shard ran, one a shard was given and did not run, one two ran, one that is no test file; a shard with
// no account, another's or none at all; an account another commit, run or attempt made; a shard red, stopped at the bound or on a test
// reported before its file started, or not adding up; a job the summary needs not green, a shard's among them failed after its account.
// And the verdict as the script gives it, on a sandbox: green, red for a directory named like a test file and for a run that gave it no
// job's result; the summary job, which needs every other job and runs whatever they did; the one exact Node every job sets up; a run a
// push and none for a pull request, a concurrency group a ref; and the three jobs read beside the shards: the real model's and the live
// identity provider's, each red for each way its account can say it did less than the change required, and the Python SDK's, red unless
// it ran the Python part's suites whole, none skipped, on the run's commit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { idpVerdict } from '../idp/account.ts';
import { oracleResultNames } from '../idp/scenarios.ts';
import { PYTHON_GUARD } from './pythonGuard.ts';
import type { Made } from './made.ts';
import type { Counts, Report } from './run.ts';
import { PYTHON_FILES } from './shards.ts';
import { workflowJobs } from './testing/workflow.ts';
import { JOB_ACCOUNTS, PYTHON_ACCOUNT, jobsOf, measured, pythonVerdict, readReports, reportName, summarize, verdict } from './summary.ts';

/** A green account of the live identity provider's job, made by `made`, with `results` the oracle's, all agreeing unless said. */
function idpAccount(made: Made, required: boolean, results: readonly string[] | null, change: { readonly exit?: number; readonly differing?: string } = {}) {
    const report = results === null ? null : {
        agreeing: results.filter((name) => name !== change.differing).length, total: results.length,
        results: results.map((name) => ({ name, agrees: name !== change.differing })), timeScenariosSeconds: 13.7,
    };
    return JSON.stringify({ schema: 'idp-account/1', made, scope: { required, files: null }, closure: [], ran: report !== null, report, exit: report === null ? null : (change.exit ?? 0) });
}

/** The workflow that makes and signs a release's packages, started by hand. */
const RELEASE = readFileSync(join(import.meta.dirname, '../../.github/workflows/release.yml'), 'utf8');

const FILES = ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts'];

function counts(tests: number, fail = 0): Counts {
    return { tests, pass: tests - fail, fail, cancelled: 0, skipped: 0, todo: 0 };
}

/** Who made the accounts here: one commit, one workflow run, its first attempt. */
const MADE: Made = { commit: '527482f1810cbfec88d72d071e40ec281c702dbc', run: '40340736175', attempt: '1' };

/** A green account of shard `shard` that ran `files`, each with `tests` tests and `ms` milliseconds. */
function account(shard: string, files: Array<[file: string, tests: number, ms?: number]>, change: Partial<Report> = {}): Report {
    const total = files.reduce((n, [, t]) => n + t, 0);
    return {
        shard, made: MADE, machine: 'AMD EPYC 7763 64-Core Processor', files: files.map(([f]) => f), interrupted: [], notRun: [], stopped: null, exit: 0,
        problems: [],
        ended: files.map(([file, tests, ms]) => ({ file, ms: ms ?? 1000, passed: true, counts: counts(tests) })),
        totals: counts(total), uncounted: 0, ...change,
    };
}

const GREEN = [account('1/2', [['a.test.ts', 3], ['c.test.ts', 4, 2500]]), account('2/2', [['b.test.ts', 5], ['d.test.ts', 1]])];

test('every file run once by green shards: green, the tests added up, a row per shard and one for all', () => {
    const { table, failures, total } = summarize(FILES, GREEN, 2, { 'gates-only': 'success', tests: 'success' }, MADE);
    assert.deepEqual(failures, []);
    assert.deepEqual(total, counts(13));
    assert.equal(table.length, 4);
    assert.match(table[1], /^1\/2\s+2\s+7\s+7\s+0\s+0\s+0\s+0\s+0\s+AMD EPYC 7763 64-Core Processor\s+2\.5 s c\.test\.ts$/);
    assert.match(table[3], /^all\s+4\s+13\s+13\s+0/);
});

test('a file no shard ran is red, by name', () => {
    const { failures } = summarize([...FILES, 'e.test.ts'], GREEN, 2);
    assert.deepEqual(failures, ['e.test.ts was run by no shard']);
});

test('a file a shard was given and did not run is run by no shard: what the shards ran is read, not the partition', () => {
    const given = account('2/2', [['b.test.ts', 5]], { files: ['b.test.ts', 'd.test.ts'], notRun: ['d.test.ts'] });
    assert.deepEqual(summarize(FILES, [GREEN[0], given], 2).failures, ['d.test.ts was run by no shard']);
});

test('a file two shards ran is red, by name and shards; so is a file that is not a test file here', () => {
    const doubled = [GREEN[0], account('2/2', [['b.test.ts', 5], ['d.test.ts', 1], ['a.test.ts', 3]])];
    assert.deepEqual(summarize(FILES, doubled, 2).failures, ['a.test.ts was run by 2 shards: 1, 2']);
    const foreign = [GREEN[0], account('2/2', [['b.test.ts', 5], ['d.test.ts', 1], ['z.test.ts', 2]])];
    assert.deepEqual(summarize(FILES, foreign, 2).failures, ['z.test.ts was run, and it is not a test file here']);
});

test('a shard with no account is red, by shard, and its files were run by none', () => {
    const { failures, table } = summarize(FILES, [GREEN[0], null], 2);
    assert.deepEqual(failures, [
        'shard 2/2: no account; its job ended before its tests did, or never ran',
        'b.test.ts was run by no shard', 'd.test.ts was run by no shard',
    ]);
    assert.match(table[2], /^2\/2\s+-.*no account$/);
});

test('an account that is another shard\'s is red', () => {
    const { failures } = summarize(FILES, [GREEN[0], { ...GREEN[1], shard: '1/2' }], 2);
    assert.deepEqual(failures, ['shard 2/2: its account is shard 1/2\'s']);
});

// @lesson -- red with an account's exit read alone (summary.ts, summarize): green by its exit, red by its files or its counts, an account
// no run makes read as a green shard.
test('an account green by its exit and red by its files or its counts is refused, an account no run makes', () => {
    const red = account('2/2', [['b.test.ts', 5], ['d.test.ts', 1]], { totals: counts(6, 1) });
    assert.deepEqual(summarize(FILES, [GREEN[0], red], 2).failures, ['shard 2/2: exit 0 beside 0 files failed and 1 tests failed or cancelled: an account no run makes, refused']);
    const failedFile = { ...GREEN[1], ended: GREEN[1]!.ended.map((e) => ({ ...e, passed: e.file !== 'd.test.ts' })) };
    assert.deepEqual(summarize(FILES, [GREEN[0], failedFile], 2).failures, ['shard 2/2: exit 0 beside 1 files failed and 0 tests failed or cancelled: an account no run makes, refused']);
    const cancelled = account('2/2', [['b.test.ts', 5], ['d.test.ts', 1]], { totals: { ...counts(6), pass: 5, cancelled: 1 } });
    assert.equal(summarize(FILES, [GREEN[0], cancelled], 2).failures.length, 1, 'a test cancelled');
    assert.deepEqual(summarize(FILES, GREEN, 2).failures, [], 'the control: green by its exit, its files and its counts');
    assert.deepEqual(summarize(['a.test.ts', 'c.test.ts'], [GREEN[0], account('2/2', [], { totals: null })], 2).failures, [], 'the control: a shard of no file, no counts');
});

test('a red shard is red, by shard: a test failed, a file outlived its bound or was not seen to start, the account did not add up', () => {
    const failed = account('2/2', [['b.test.ts', 5], ['d.test.ts', 1]], { exit: 1, totals: counts(6, 1) });
    assert.deepEqual(summarize(FILES, [GREEN[0], { ...failed, ended: failed.ended.map((e) => ({ ...e, passed: e.file !== 'd.test.ts' })) }], 2).failures,
        ['shard 2/2: red, exit 1, failed: d.test.ts']);
    assert.deepEqual(summarize(FILES, [GREEN[0], failed], 2).failures, ['shard 2/2: red, exit 1'], 'red with no file failed: the run itself');
    const stopped = account('2/2', [['b.test.ts', 5]], {
        exit: 1, totals: null, interrupted: ['d.test.ts'], stopped: { file: 'd.test.ts', why: 'bound', boundS: 600 },
    });
    assert.deepEqual(summarize(FILES, [GREEN[0], stopped], 2).failures,
        ['shard 2/2: d.test.ts did not end within 600 s, and the shard was stopped']);
    // A file that failed before the stop is named as well.
    const failedFirst = { ...stopped, ended: stopped.ended.map((e) => ({ ...e, passed: false })) };
    assert.deepEqual(summarize(FILES, [GREEN[0], failedFirst], 2).failures,
        ['shard 2/2: d.test.ts did not end within 600 s, and the shard was stopped', 'shard 2/2: red, exit 1, failed: b.test.ts']);
    const unseen = { ...stopped, stopped: { file: 'd.test.ts', why: 'unseen' } as const,
        problems: ['d.test.ts reported a test before it started: the reporter does not see the files start'] };
    assert.deepEqual(summarize(FILES, [GREEN[0], unseen], 2).failures, [
        'shard 2/2: d.test.ts reported a test before it started, and the shard was stopped: the reporter does not see the files start',
        'shard 2/2: d.test.ts reported a test before it started: the reporter does not see the files start',
    ]);
    const unsound = account('2/2', [['b.test.ts', 5], ['d.test.ts', 1]], { exit: 1, problems: ['the files\' tests add up to 6, the run\'s tests is 7'] });
    assert.deepEqual(summarize(FILES, [GREEN[0], { ...unsound, ended: unsound.ended.map((e) => ({ ...e, passed: e.file !== 'd.test.ts' })) }], 2).failures,
        ['shard 2/2: the files\' tests add up to 6, the run\'s tests is 7', 'shard 2/2: red, exit 1, failed: d.test.ts'], 'the file named whatever the account says');
});

test('a job the summary needs not green is red, by name, whatever the accounts say: a shard\'s job that failed after its account among them', () => {
    // GitHub gives a matrix job's result as one: failure when a shard's job failed, whatever step failed in it.
    for (const result of ['failure', 'cancelled', 'skipped']) {
        assert.deepEqual(summarize(FILES, GREEN, 2, { 'gates-only': result, tests: 'success' }, MADE).failures, [`the job gates-only: ${result}`]);
        assert.deepEqual(summarize(FILES, GREEN, 2, { 'gates-only': 'success', tests: result }, MADE).failures, [`the job tests: ${result}`]);
    }
    assert.deepEqual(summarize(FILES, GREEN, 2, { 'gates-only': 'failure', tests: 'cancelled' }, MADE).failures,
        ['the job gates-only: failure', 'the job tests: cancelled']);
});

test('an account another commit, run or attempt made is refused, by shard and maker, and read as none: its files run by no shard', () => {
    for (const other of [{ ...MADE, commit: '1e2cff531c190cb74110fe8e56149c5da218bb35' }, { ...MADE, run: '40340736099' }, { ...MADE, attempt: '2' }]) {
        const stale = { ...GREEN[1], made: other };
        const { failures, table } = summarize(FILES, [GREEN[0], stale], 2, undefined, MADE);
        assert.deepEqual(failures, [
            `shard 2/2: its account was made by commit ${other.commit}, run ${other.run}, attempt ${other.attempt}, not by this summary's `
                + `commit ${MADE.commit}, run ${MADE.run}, attempt ${MADE.attempt}: refused, and read as none`,
            'b.test.ts was run by no shard', 'd.test.ts was run by no shard',
        ]);
        assert.match(table[2], /^2\/2\s+-.*another's account$/);
    }
    // A whole family of another run's accounts, every file in it once: refused all the same.
    const family = GREEN.map((r) => ({ ...r, made: { ...MADE, run: '1' } }));
    assert.equal(summarize(FILES, family, 2, undefined, MADE).failures.length, 2 + FILES.length);
    // Outside a workflow run, the commit alone tells them apart.
    const local: Made = { commit: MADE.commit, run: null, attempt: null };
    assert.deepEqual(summarize(FILES, GREEN.map((r) => ({ ...r, made: local })), 2, undefined, local).failures, []);
});

test('the jobs\' results are read from the workflow\'s toJSON(needs): each must name its result; none outside a workflow run, and red in one without them', () => {
    const needs = { tests: { result: 'failure', outputs: {} }, 'gates-only': { result: 'success', outputs: {} } };
    assert.deepEqual(jobsOf({ GENESYSBRAIN_CI_NEEDS: JSON.stringify(needs, null, 2) }), { 'gates-only': 'success', tests: 'failure' });
    assert.equal(jobsOf({}), undefined);
    assert.throws(() => jobsOf({ GITHUB_ACTIONS: 'true' }), /^Error: GENESYSBRAIN_CI_NEEDS is not set: in a workflow run the summary reads every job it needs, and was given none$/);
    assert.throws(() => jobsOf({ GENESYSBRAIN_CI_NEEDS: '{' }), /^Error: GENESYSBRAIN_CI_NEEDS is not JSON: /);
    for (const wrong of ['{}', '[]', 'null', '{"tests": {}}', '{"tests": {"result": 1}}', '{"tests": null}']) {
        assert.throws(() => jobsOf({ GENESYSBRAIN_CI_NEEDS: wrong }), /^Error: GENESYSBRAIN_CI_NEEDS names no job, or a job without its result: /, wrong);
    }
});

test('the durations a run measured, in seconds to a tenth, by file', () => {
    assert.deepEqual(measured([...GREEN, null]), { 'a.test.ts': 1, 'b.test.ts': 1, 'c.test.ts': 2.5, 'd.test.ts': 1 });
});

test('the shards are counted off their accounts, which must be accounts, agree and name their own shard; none there, none counted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tests-reports-'));
    try {
        assert.deepEqual(readReports(dir), { count: 0, reports: [] });
        assert.deepEqual(readReports(join(dir, 'absent')), { count: 0, reports: [] });
        writeFileSync(join(dir, reportName(2)), JSON.stringify(GREEN[1]));
        const one = readReports(dir);
        assert.equal(one.count, 2);
        assert.deepEqual(one.reports, [null, GREEN[1]], 'shard 1 left none');
        writeFileSync(join(dir, 'unrelated.json'), '{}');
        writeFileSync(join(dir, reportName(1)), JSON.stringify(GREEN[0]));
        assert.deepEqual(readReports(dir).reports, GREEN);
        writeFileSync(join(dir, reportName(3)), JSON.stringify({ ...GREEN[0], shard: '3/3' }));
        assert.throws(() => readReports(dir), /the accounts disagree on the number of shards: 2, 3/);
        writeFileSync(join(dir, reportName(3)), JSON.stringify(GREEN[0]));
        assert.throws(() => readReports(dir), /tests-report-3\.json holds the account of shard 1\/2/);
        rmSync(join(dir, reportName(3)));
        for (const broken of ['', JSON.stringify(GREEN[0]).slice(0, 40)]) {
            writeFileSync(join(dir, reportName(1)), broken);
            assert.throws(() => readReports(dir), /^Error: tests-report-1\.json is not an account: /);
        }
        writeFileSync(join(dir, reportName(1)), '{"shard": "1/2"}');
        assert.throws(() => readReports(dir),
            /^Error: tests-report-1\.json is not an account: made, machine, files, ended, interrupted, notRun, problems, stopped, totals, exit missing or not of its kind$/);
        writeFileSync(join(dir, reportName(1)), JSON.stringify({ ...GREEN[0], made: { commit: 1, run: null, attempt: null } }));
        assert.throws(() => readReports(dir), /^Error: tests-report-1\.json is not an account: made missing or not of its kind$/);
        writeFileSync(join(dir, reportName(1)), JSON.stringify({ ...GREEN[0], stopped: { file: 'a.test.ts', boundS: 360 } }));
        assert.throws(() => readReports(dir), /^Error: tests-report-1\.json is not an account: stopped missing or not of its kind$/);
        writeFileSync(join(dir, reportName(1)), 'null');
        assert.throws(() => readReports(dir), /^Error: tests-report-1\.json is not an account: it is no object$/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the verdict on a sandbox: green as the script prints it; red for a directory named like a test file whatever the shards left, a red job, or none given in a workflow run', () => {
    // Under no git checkout and outside a workflow run: the accounts and this summary are made by nobody it can name.
    const nobody: Made = { commit: null, run: null, attempt: null };
    const repo = mkdtempSync(join(realpathSync(tmpdir()), 'summary-verdict-'));
    try {
        mkdirSync(join(repo, 'services'));
        mkdirSync(join(repo, 'accounts'));
        for (const f of ['a.test.ts', 'b.test.ts']) writeFileSync(join(repo, 'services', f), '');
        const accounts = join(repo, 'accounts');
        writeFileSync(join(accounts, reportName(1)), JSON.stringify(account('1/2', [['services/a.test.ts', 2]], { made: nobody })));
        writeFileSync(join(accounts, reportName(2)), JSON.stringify(account('2/2', [['services/b.test.ts', 3]], { made: nobody })));
        const green = verdict(repo, accounts, {});
        assert.deepEqual([green.code, green.stderr], [0, '']);
        assert.match(green.stdout, /\nsummary: green\. 5 tests in 2 shard\(s\), every test file run once; every account made by commit unknown, outside a workflow run; no job's result given, outside a workflow run\.\n$/);
        const needs = (tests: string) => JSON.stringify({ 'gates-only': { result: 'success' }, tests: { result: tests } });
        const named = verdict(repo, accounts, { GENESYSBRAIN_CI_NEEDS: needs('success') });
        assert.match(named.stdout, /; the jobs gates-only, tests green\.\n$/);
        const failedAfter = verdict(repo, accounts, { GENESYSBRAIN_CI_NEEDS: needs('failure') });
        assert.deepEqual([failedAfter.code, failedAfter.stderr], [1, 'tests: the job tests: failure\n\nsummary: red, 1 failure(s)\n']);
        const unsaid = verdict(repo, accounts, { GITHUB_ACTIONS: 'true' });
        assert.equal(unsaid.code, 1);
        assert.match(unsaid.stderr, /^tests: GENESYSBRAIN_CI_NEEDS is not set: /);
        const none = verdict(repo, join(repo, 'absent'), { GENESYSBRAIN_CI_NEEDS: needs('cancelled') });
        assert.deepEqual([none.code, none.stderr.split('\n').slice(0, 2)],
            [1, [`tests: no shard's account in ${join(repo, 'absent')}: no shard's tests ended`, 'tests: the job tests: cancelled']]);
        // A directory named like a test file, refused here as the runner refuses it, with every account there or none.
        mkdirSync(join(repo, 'services/odd.test.ts'));
        writeFileSync(join(repo, 'services/odd.test.ts/index.js'), '');
        for (const dir of [accounts, join(repo, 'absent')]) {
            const refused = verdict(repo, dir, {});
            assert.deepEqual([refused.code, refused.stdout, refused.stderr], [1, '', 'tests: services/odd.test.ts is named like a test file and is a '
                + 'directory: refused, and the run with it, never walked into, read or run (tools/tests/files.ts)\n\nsummary: red, 1 failure(s)\n']);
        }
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});

const JOBS = ['gates-only', 'tests', 'real-model', 'idp-live', 'python-sdk'];

/**
 * The verdict of attempt `n` of run 9 in a sandbox `repo` of no git checkout, its accounts the shards `shards` of two and the other
 * jobs' but those `without` names, every job green but those `red` names.
 */
function attemptVerdict(repo: string, n: string, shards: number[], without: string[], red: Record<string, string> = {}): string[] {
    const dir = mkdtempSync(join(repo, 'accounts-'));
    const made: Made = { commit: null, run: '9', attempt: n };
    for (const i of shards) writeFileSync(join(dir, reportName(i)), JSON.stringify(account(`${i}/2`, [[`services/${i === 1 ? 'a' : 'b'}.test.ts`, 2]], { made })));
    for (const [job, file] of JOB_ACCOUNTS) if (!without.includes(job)) writeFileSync(join(dir, file), '{}');
    const needs = JSON.stringify(Object.fromEntries(JOBS.map((job) => [job, { result: red[job] ?? 'success' }])));
    const { stdout, stderr } = verdict(repo, dir, { GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: n, GENESYSBRAIN_CI_NEEDS: needs });
    return stderr === '' ? [stdout.split('\n').at(-2) ?? ''] : stderr.split('\n').filter((l) => l.startsWith('tests: '));
}

/** A sandbox of two test files, handed to `body` and removed after it. */
function withTwoFiles(body: (repo: string) => void): void {
    const repo = mkdtempSync(join(realpathSync(tmpdir()), 'summary-rerun-'));
    try {
        mkdirSync(join(repo, 'services'));
        for (const f of ['a.test.ts', 'b.test.ts']) writeFileSync(join(repo, 'services', f), '');
        body(repo);
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
}

const refused = (left: string) => `tests: attempt 2 did not run again ${left}, green in an earlier attempt: the summary reads its own `
    + 'attempt\'s accounts alone, and a re-run of some jobs is refused. Re-run the whole run: Re-run all jobs (docs/architecture/building-and-checking.md)';
const OTHERS = ['real-model', 'idp-live', 'python-sdk'];

// @lesson -- red with an attempt's accounts read alone and nothing said of a re-run (summary.ts, verdict): an attempt that runs one shard
// again is red on every shard it does not, its message silent on the re-run, and a summary run again alone says no shard's tests ended.
test('an attempt after the first that did not run every job again is refused, naming each job GitHub gives as green from an earlier one, and says to re-run the whole run', () => {
    withTwoFiles((repo) => {
        // Each kind of account alone: a shard's, then another job's; then the summary alone again, no account of its attempt at all.
        assert.deepEqual(attemptVerdict(repo, '2', [1], []), [refused('shard 2/2')]);
        assert.deepEqual(attemptVerdict(repo, '2', [1, 2], ['idp-live']), [refused('the job idp-live')]);
        assert.deepEqual(attemptVerdict(repo, '2', [], OTHERS), [refused('the job tests, the job real-model, the job idp-live, the job python-sdk')]);
        // The failed jobs again after shard 1 failed alone: shard 1's account this attempt's, the rest carried over green.
        assert.deepEqual(attemptVerdict(repo, '2', [1], OTHERS), [refused('shard 2/2, the job real-model, the job idp-live, the job python-sdk')]);
        // Shard 1 red again: refused for the jobs carried over, its job's result said beside.
        assert.deepEqual(attemptVerdict(repo, '2', [1], OTHERS, { tests: 'failure' }),
            [refused('the job real-model, the job idp-live, the job python-sdk'), 'tests: the job tests: failure']);
    });
});

test('a job that ran again and ended before its account, a job carried over red, and a first attempt are no re-run: each is red by its result or its account', () => {
    withTwoFiles((repo) => {
        assert.deepEqual(attemptVerdict(repo, '2', [1], [], { tests: 'failure' }), ['tests: the job tests: failure',
            'tests: shard 2/2: no account; its job ended before its tests did, or never ran', 'tests: services/b.test.ts was run by no shard']);
        assert.deepEqual(attemptVerdict(repo, '2', [1, 2], ['real-model'], { 'real-model': 'failure' }), ['tests: the job real-model: failure']);
        const none = attemptVerdict(repo, '2', [], [], { tests: 'failure' });
        assert.deepEqual([none.length, none[1]], [2, 'tests: the job tests: failure']);
        assert.match(none[0]!, /^tests: no shard's account in .*: no shard's tests ended$/);
        assert.deepEqual(attemptVerdict(repo, '1', [1], OTHERS), ['tests: shard 2/2: no account; its job ended before its tests did, or never ran',
            'tests: services/b.test.ts was run by no shard']);
    });
});

test('a whole re-run that is green is green: every account its attempt\'s, and said so', () => {
    withTwoFiles((repo) => {
        assert.deepEqual(attemptVerdict(repo, '2', [1, 2], []), ['summary: green. 4 tests in 2 shard(s), every test file run once; every account made by '
            + 'commit unknown, run 9, attempt 2; the jobs gates-only, idp-live, python-sdk, real-model, tests green.']);
    });
});

test('in a workflow run the verdict carries the real model\'s: green says what the gold sets did, and red names its failure', () => {
    const root = mkdtempSync(join(realpathSync(tmpdir()), 'summary-gold-'));
    const repo = join(root, 'repo');
    try {
        const env0 = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
            GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
        const git = (...args: string[]) => {
            const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', env: env0 });
            assert.equal(r.status, 0, r.stderr);
            return r.stdout.trim();
        };
        mkdirSync(join(repo, 'services/masker/src/testing/gold'), { recursive: true });
        mkdirSync(join(repo, 'services/masker/src/testing/detection'), { recursive: true });
        mkdirSync(join(repo, 'tools/idp'), { recursive: true });
        writeFileSync(join(repo, 'services/a.test.ts'), '');
        writeFileSync(join(repo, 'services/masker/src/m.ts'), '');
        writeFileSync(join(repo, 'services/masker/src/testing/gold/cases.json'), '[{"id":"c1"}]');
        writeFileSync(join(repo, 'services/masker/src/testing/detection/dev.json'), '[{"id":"d1"},{"id":"d2"}]');
        writeFileSync(join(repo, 'services/masker/src/testing/detection/held-out.json'), '[{"id":"h1"}]');
        for (const entry of ['tools/idp/apply.ts', 'tools/idp/oracle.ts']) writeFileSync(join(repo, entry), '');
        git('init', '-q', '-b', 'main');
        git('add', '-A');
        git('commit', '-q', '-m', 'A');
        const head = git('rev-parse', 'HEAD');
        writeFileSync(join(root, 'event.json'), JSON.stringify({ ref: 'refs/heads/b', before: '0'.repeat(40), after: head }));
        const made: Made = { commit: head, run: '9', attempt: '1' };
        const env = { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '1', GITHUB_EVENT_NAME: 'push', GITHUB_EVENT_PATH: join(root, 'event.json'),
            GENESYSBRAIN_CI_NEEDS: JSON.stringify({ 'gates-only': { result: 'success' }, tests: { result: 'success' }, 'real-model': { result: 'success' }, 'idp-live': { result: 'success' }, 'python-sdk': { result: 'success' } }) };
        const accounts = join(root, 'accounts');
        mkdirSync(accounts);
        writeFileSync(join(accounts, reportName(1)), JSON.stringify(account('1/1', [['services/a.test.ts', 2]], { made })));
        // The Python SDK's job's account, green: the python part's suites, run whole.
        writeFileSync(join(accounts, PYTHON_ACCOUNT), JSON.stringify(account('python', PYTHON_FILES.map((f) => [f, 1]), { made })));
        // The live identity provider's account, green: a first push reads no change, so its oracle was required, and ran whole.
        writeFileSync(join(accounts, 'idp-account.json'), idpAccount(made, true, oracleResultNames()));
        const noAccount = verdict(repo, accounts, env);
        assert.equal(noAccount.code, 1);
        assert.match(noAccount.stderr, /^tests: the real model's job left no account: it ended before it wrote one, or never ran\n/);
        // A first push with no main to read from: no change could be read, so the gold sets were required, and each ran whole.
        writeFileSync(join(accounts, 'gold-account.json'), JSON.stringify({ schema: 'gold-account/2', made, closure: ['services/masker/src/m.ts'],
            scope: { required: true }, ran: true, exit: 0, report: { identity: {}, sets: [
                { set: 'gold', cases: 1, unchanged: 1, changed: [], durationMs: 1 },
                { set: 'detection-dev', cases: 2, unchanged: 2, changed: [], durationMs: 1 },
                { set: 'detection-held-out', cases: 1, unchanged: 1, changed: [], durationMs: 1 },
            ] } }));
        const green = verdict(repo, accounts, env);
        assert.deepEqual([green.code, green.stderr], [0, '']);
        assert.match(green.stdout, /; the jobs gates-only, idp-live, python-sdk, real-model, tests green; the gold sets run through the real model, every outcome as pinned: gold 1, detection-dev 2, detection-held-out 1 cases; the live identity provider run, \d+ results of the table agreeing, the time scenarios in 13\.7 s; the Python SDK's suites run, on the real core and as its package, \d+ test\(s\), none skipped\.\n$/);
        assert.ok(green.stdout.includes(`the Python SDK's suites run, on the real core and as its package, ${PYTHON_FILES.length} test(s), none skipped.`), 'a test of each of the part\'s suites');
        // The Python SDK's account is read too: without it, the run is red whatever the rest says.
        rmSync(join(accounts, PYTHON_ACCOUNT));
        const noPython = verdict(repo, accounts, env);
        assert.equal(noPython.code, 1);
        assert.match(noPython.stderr, /^tests: the Python SDK's job left no account: it ended before its tests did, or never ran$/m);
        writeFileSync(join(accounts, PYTHON_ACCOUNT), JSON.stringify(account('python', PYTHON_FILES.map((f) => [f, 1]), { made })));
        // The live identity provider's account is read too: without it, the run is red whatever the rest says.
        rmSync(join(accounts, 'idp-account.json'));
        const noIdp = verdict(repo, accounts, env);
        assert.equal(noIdp.code, 1);
        assert.match(noIdp.stderr, /^tests: the live identity provider's job left no account: it ended before it wrote one, or never ran$/m);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the workflow\'s jobs are read whatever the spelling of their key -- bare, quoted, a comment after it --, past a comment at the margin, and a line this cannot read is red', () => {
    const steps = '    runs-on: ubuntu-24.04\n    steps:\n      - run: exit 0\n';
    const text = `name: ci\njobs:\n  bare:\n${steps}  "quoted":\n${steps}  'single':  # a comment\n${steps}  # a comment at a job's place\n`
        + `# a comment at the margin\n\n  last: # added\n${steps}`;
    assert.deepEqual([...workflowJobs(text).keys()], ['bare', 'quoted', 'single', 'last']);
    assert.throws(() => workflowJobs(`name: ci\njobs:\n  bare:\n${steps}  {odd}: 1\n`), /^Error: a line of the workflow's jobs this does not read as a job:   \{odd\}: 1$/);
});

test('the tests job runs thirty-six shards, what the margin asks, each shard named by its index and the job\'s total', () => {
    // The matrix is the one copy the run reads -- each shard as strategy.job-total, the summary off the accounts --, so a matrix of
    // another size would run green, and only a reader of the summary's account would see it: this holds it to the count the margin
    // asks (tools/tests/shards.test.ts reads the margin).
    const tests = workflowJobs(readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8')).get('tests') ?? [];
    const matrix = tests.map((l) => /^ {8}shard: \[(.*)\]$/.exec(l)?.[1]).filter((m) => m !== undefined);
    assert.deepEqual(matrix, ['1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36'], 'thirty-six shards, each named once, in order');
    assert.ok(tests.includes('          GENESYSBRAIN_CI_SHARD: ${{ matrix.shard }}/${{ strategy.job-total }}'), 'a shard knows its total from the matrix alone');
});

test('the workflow\'s summary needs every other job, runs whatever they did, each of its steps too, and is given their results and its attempt\'s accounts', () => {
    const jobs = workflowJobs(readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8'));
    assert.deepEqual([...jobs.keys()], ['gates-only', 'tests', 'real-model', 'idp-live', 'python-sdk', 'summary']);
    const summary = jobs.get('summary') ?? [];
    const needs = summary.map((l) => /^ {4}needs: \[(.*)\]$/.exec(l)?.[1]).find((n) => n !== undefined);
    assert.deepEqual(needs?.split(', ').sort(), [...jobs.keys()].filter((j) => j !== 'summary').sort(), 'every job the run has but the summary');
    assert.ok(summary.includes('    if: ${{ always() }}'), 'never skipped');
    const steps = summary.join('\n').split('\n      - ').slice(1);
    assert.equal(steps.length, 4);
    for (const step of steps) assert.ok(step.includes('\n        if: ${{ always() }}'), `a step that may be skipped:\n${step}`);
    assert.ok(summary.includes('          GENESYSBRAIN_CI_NEEDS: ${{ toJSON(needs) }}'));
    // Every account of its attempt, the shards' and the three jobs' beside them, read by the one download (accountDownloads).
    assert.ok(summary.includes('          pattern: \'*-attempt-${{ github.run_attempt }}\''));
    assert.ok((jobs.get('tests') ?? []).includes('          name: tests-report-${{ matrix.shard }}-attempt-${{ github.run_attempt }}'));
    assert.ok((jobs.get('real-model') ?? []).includes('          name: gold-account-attempt-${{ github.run_attempt }}'));
    assert.ok((jobs.get('idp-live') ?? []).includes('          name: idp-account-attempt-${{ github.run_attempt }}'));
    assert.ok((jobs.get('python-sdk') ?? []).includes('          name: python-sdk-account-attempt-${{ github.run_attempt }}'));
    assert.ok(steps[0]!.startsWith('uses: actions/checkout@v5') && steps[0]!.includes('\n          fetch-depth: 0'), 'the summary reads the change from its commits');
    assert.ok(summary.includes('    timeout-minutes: 10'), 'ten minutes: the download of the accounts can hold its step minutes past its last line');
    // Each job the summary names beside the shards', for an attempt that did not run it again, uploads the account it names.
    for (const [job, file] of JOB_ACCOUNTS) assert.ok((jobs.get(job) ?? []).some((l) => l.endsWith(`\${{ runner.temp }}/${file}`)), `${job} uploads ${file}`);
});

/** The uploads named by their attempt, by their name before the attempt: the accounts the summary's one download takes, and nothing else. */
const ACCOUNT_UPLOADS = ['gold-account', 'idp-account', 'python-sdk-account', 'tests-report-${{ matrix.shard }}'];

/** What is wrong with how the summary takes its attempt's accounts: nothing when one download takes every account and nothing else. */
function accountDownloads(text: string): string[] {
    const findings: string[] = [];
    const jobs = workflowJobs(text);
    const downloads = (jobs.get('summary') ?? []).filter((line) => /^ {6}- uses: actions\/download-artifact@/.test(line)).length;
    if (downloads !== 1) findings.push(`the summary downloads its accounts in ${downloads} steps`);
    const suffix = '-attempt-${{ github.run_attempt }}';
    const uploads = [...jobs.values()].flat().map((line) => /^ {10}name: (.+)$/.exec(line)?.[1]).filter((name): name is string => name !== undefined && name.endsWith(suffix))
        .map((name) => name.slice(0, -suffix.length)).sort();
    if (JSON.stringify(uploads) !== JSON.stringify(ACCOUNT_UPLOADS)) findings.push(`the uploads named by their attempt: ${uploads.join(', ')}`);
    return findings;
}

// @lesson -- red with a download step for each kind of account: the action can end minutes past its last line, every artifact
// down -- 174.8 s past "Download artifact has finished successfully" in run 46447280658's first attempt --, once for each step that runs it,
// and four such ends pass the summary's ten minutes; one download takes them all, its pattern every upload named by its attempt.
test('the summary takes every account of its attempt in one download, and the uploads named by their attempt are the accounts alone', () => {
    const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    assert.deepEqual(accountDownloads(text), []);
    // The controls: a second download step, and an upload named by its attempt that is no account, each named.
    const one = '      - uses: actions/download-artifact@v7\n        if: ${{ always() }}\n        with:\n          pattern: \'*-attempt-${{ github.run_attempt }}\'\n';
    assert.ok(text.includes(one), 'the control: the one download, as the summary has it');
    assert.deepEqual(accountDownloads(text.replace(one, `${one}${one}`)), ['the summary downloads its accounts in 2 steps']);
    assert.deepEqual(accountDownloads(text.replace('          name: idp-account-attempt-${{ github.run_attempt }}', '          name: heap-attempt-${{ github.run_attempt }}')),
        ['the uploads named by their attempt: gold-account, heap, python-sdk-account, tests-report-${{ matrix.shard }}']);
});

test('the real model\'s job decides first, skips what costs only on that decision, swallows no failure, and writes its account whatever happened', () => {
    const job = workflowJobs(readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8')).get('real-model') ?? [];
    assert.ok(job.length > 0, 'the job is there');
    assert.ok(!job.some((l) => /continue-on-error/.test(l)), 'no step whose failure is swallowed');
    assert.ok(!job.some((l) => /^ {4}if:/.test(l)), 'the job itself is never skipped: a skipped job counts as passed');
    const steps = job.join('\n').split('\n      - ').slice(1);
    const scope = steps.findIndex((s) => s.includes('id: scope'));
    assert.ok(scope >= 0 && steps[scope]!.includes('run: ./tools/node tools/gold/account.ts scope "$RUNNER_TEMP/gold-account.json"'), 'the decision is a step');
    for (const step of steps.slice(0, scope)) assert.ok(!/\n {8}if:/.test(`\n${step}`), `a step before the decision that may be skipped:\n${step}`);
    const account = steps.findIndex((s) => s.includes('tools/gold/account.ts ran'));
    assert.ok(account > scope, 'the account after the decision');
    for (const step of steps.slice(scope + 1, account)) {
        assert.ok(step.includes("\n        if: steps.scope.outputs.required == 'true'"), `a step that costs, not skipped on the decision alone:\n${step}`);
    }
    const gold = steps.find((s) => s.includes('id: gold'));
    assert.ok(gold?.includes('sh tools/gold/real-model.sh') && gold.includes('exit $code'), 'the gold set\'s exit is the step\'s');
    for (const step of steps.slice(account)) assert.ok(step.includes('\n        if: ${{ !cancelled() }}'), `the account, written whatever happened:\n${step}`);
});

test('the real model\'s job tests the runtimes\' start and its own wait, a step each on its runtime\'s interpreter, after that runtime\'s lock and before the weights', () => {
    const job = workflowJobs(readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8')).get('real-model') ?? [];
    const steps = job.join('\n').split('\n      - ').slice(1);
    const at = (needle: string) => {
        const index = steps.findIndex((s) => s.includes(needle));
        assert.ok(index >= 0, `a step with ${needle}`);
        return index;
    };
    // The shards have no Python of the runtime's: these suites run here, on every change the gold set runs for. Each
    // its step's one command, through the tests' guard in Python (tools/tests/confinement.py), run in the runner's own shell,
    // so that a suite's exit is its step's.
    for (const [file, runtime, venv] of [['services/masker/ner-runtime/server_test.py', 'ner-runtime', 'ner-venv'], ['tools/gold/real_model_test.py', 'ner-runtime', 'ner-venv'],
        ['services/masker/judge-runtime/server_test.py', 'judge-runtime', 'judge-venv']] as const) {
        const tested = at(file);
        assert.ok(steps[tested]!.endsWith(`\n        run: '"$RUNNER_TEMP/${venv}/bin/python" -I ${PYTHON_GUARD} ${file}'`), `${file}, alone in its step, on the runtime's interpreter, through the guard`);
        assert.ok(!/\n {8}shell:/.test(steps[tested]!), `${file}: no shell but the runner's, which stops at a failure`);
        const synced = at(`working-directory: services/masker/${runtime}\n`);
        assert.ok(steps[synced]!.includes(`UV_PROJECT_ENVIRONMENT: \${{ runner.temp }}/${venv}\n`) && steps[synced]!.includes('run: uv sync --frozen'), `${file}: its runtime's environment, from its lock`);
        assert.ok(synced < tested, `${file}: after its runtime is installed from its lock`);
        assert.ok(tested < at('tools/gold/weights.ts fetch') && tested < at('id: gold'), `${file}: before the weights and the gold set`);
    }
    // One cache holds both runtimes' wheels, restored before either is installed and saved after both: its key moves with either lock.
    const key = 'key: runtimes-wheels-${{ runner.os }}-${{ hashFiles(\'services/masker/ner-runtime/uv.lock\', \'services/masker/judge-runtime/uv.lock\') }}';
    const [restored, saved] = [at('uses: actions/cache/restore@v5\n        with:\n          path: /home/runner/.cache/genesysbrain/uv'), at('uses: actions/cache/save@v5\n        with:\n          path: /home/runner/.cache/genesysbrain/uv')];
    assert.ok(steps[restored]!.includes(key) && steps[saved]!.includes(key), 'the wheels\' cache, keyed by both locks');
    assert.ok(restored < at('working-directory: services/masker/ner-runtime\n') && at('working-directory: services/masker/judge-runtime\n') < saved, 'restored before both, saved after both');
});

/**
 * The version each setup-node step of a workflow's text names, in order, null for one naming none: a step's keys stand at its `uses:`'s column,
 * its inputs deeper under `with:`, the step ending at the first line back at a smaller column, or at its own opening another step, that is not
 * blank or a comment; an alias of a step (`*setup-node`) is that step, read once where it is written.
 */
function setupNodeVersions(text: string): (string | null)[] {
    const lines = text.split('\n');
    const versions: (string | null)[] = [];
    lines.forEach((line, i) => {
        const uses = /^( *)(- )?uses: actions\/setup-node@/.exec(line);
        if (uses === null) return;
        const column = uses[1].length + (uses[2]?.length ?? 0);
        let version: string | null = null;
        for (const next of lines.slice(i + 1)) {
            if (/^\s*(#.*)?$/.test(next)) continue;
            const indent = /^ */.exec(next)![0].length;
            if (indent < column || (indent === column && next.trimStart().startsWith('- '))) break;
            const named = /^ *node-version: *(.*?) *(#.*)?$/.exec(next);
            if (named) version = named[1];
        }
        versions.push(version);
    });
    return versions;
}

/** What is wrong with a workflow's setup-node steps: nothing when each names one exact version, x.y.z, and all the same. */
function setupNodeFindings(text: string): string[] {
    const versions = setupNodeVersions(text);
    if (versions.length === 0) return ['no setup-node step'];
    const findings = versions.filter((v) => v === null || !/^(['"]?)\d+\.\d+\.\d+\1$/.test(v))
        .map((v) => `a setup-node names ${v ?? 'no version'}, not one exact version x.y.z`);
    const exact = [...new Set(versions.map((v) => v?.replace(/^['"]|['"]$/g, '')))];
    if (findings.length === 0 && exact.length > 1) findings.push(`the setup-node steps name ${exact.join(' and ')}: one version`);
    return findings;
}

test('every setup-node of the workflow names one exact version, x.y.z, the same in every job: the runtime moves only by a commit', () => {
    // @lesson -- red with a setup-node of a range (setupNodeVersions): `node-version: '24'` takes the newest 24 the runner holds, a
    // runtime no commit names, which may refuse what the local Node takes and turn lessons red in CI alone.
    const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const versions = setupNodeVersions(text);
    assert.equal(versions.length, 2, 'the step every job but the summary takes by its alias, and the summary\'s own');
    assert.deepEqual(setupNodeFindings(text), []);
    assert.deepEqual([setupNodeVersions(RELEASE).length, setupNodeFindings(`${text}\n${RELEASE}`)], [1, []], 'the packages of a release are made by the same Node');
    // The negative controls, in the same run, each on one step: a major alone, a range, a version file in place of the
    // version, and another exact version beside the first.
    const pinned = `node-version: ${versions[0] as string}`;
    const once = (put: string) => text.replace(pinned, put);
    assert.deepEqual(setupNodeFindings(once("node-version: '24'")), ["a setup-node names '24', not one exact version x.y.z"]);
    assert.deepEqual(setupNodeFindings(once('node-version: 24.x')), ['a setup-node names 24.x, not one exact version x.y.z']);
    assert.deepEqual(setupNodeFindings(once('node-version-file: .nvmrc')), ['a setup-node names no version, not one exact version x.y.z']);
    assert.deepEqual(setupNodeFindings(once("node-version: '24.22.0'")), [`the setup-node steps name 24.22.0 and ${(versions[1] as string).replace(/'/g, '')}: one version`]);
});

/**
 * Each action the workflow may use and the first major of it written for Node 24, read off the action's own action.yml at that tag
 * (`runs.using: node24`): an action of an older major targets Node 20, which the runner forces onto Node 24 with a warning.
 */
const NODE_24_FROM: ReadonlyMap<string, number> = new Map([['actions/checkout', 5], ['actions/setup-node', 5], ['actions/setup-python', 6],
    ['actions/upload-artifact', 6], ['actions/download-artifact', 7], ['actions/cache/restore', 5], ['actions/cache/save', 5], ['actions/attest', 3]]);

/** A step's `uses:` as YAML writes it: any spacing, the action quoted or not, a comment after it. */
const USES = /^\s*(?:-\s+)?uses:\s+["']?([^\s"'#]+)["']?(?:\s+#.*)?\s*$/gm;

/** Every `uses` key the workflow writes, in any form YAML gives one -- a step's line, a member of a map written inline, quoted or not --,
 * a comment's words aside. */
const usesKeys = (text: string): string[] => text.split('\n').filter((line) => /(?:^|[\s{,])["']?uses["']?\s*:/.test(line.replace(/(?:^|\s)#.*$/, '')));

/** What is wrong with the workflow's actions: a `uses` this does not read, an action this does not know, one named by no major's tag, one
 * of a major before Node 24's. */
function actionFindings(text: string): string[] {
    const findings = usesKeys(text).filter((line) => !new RegExp(USES.source).test(line)).map((line) => `a uses this does not read: ${line.trim()}`);
    for (const [, used] of text.matchAll(USES)) {
        const at = /^([\w./-]+)@v(\d+)$/.exec(used!);
        const from = at === null ? undefined : NODE_24_FROM.get(at[1]!);
        if (at === null) findings.push(`${used} is named by no major's tag`);
        else if (from === undefined) findings.push(`${used}: an action whose Node this does not know`);
        else if (Number(at[2]) < from) findings.push(`${used} is written for a Node before 24, which the runner forces onto it`);
    }
    return findings;
}

test('every action the workflow uses is of a major written for Node 24, which the runner runs it on as written', () => {
    // @lesson -- red with an action of a major written for Node 20 (actionFindings): the runner forces it onto Node 24 with a warning,
    // a runtime its release was never made for, until the runner refuses it.
    const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    assert.deepEqual(actionFindings(text), []);
    assert.deepEqual([actionFindings(RELEASE), usesKeys(RELEASE).length], [[], 6], 'the release\'s too');
    assert.deepEqual([[...text.matchAll(USES)].length, usesKeys(text).length], [15, 15], 'the control: every action the workflow names, read');
    // The negative controls, in the same run: a major of Node 20, an action this does not know, one named by a branch.
    assert.deepEqual(actionFindings(text.replace('uses: actions/checkout@v5', 'uses: actions/checkout@v4')),
        ['actions/checkout@v4 is written for a Node before 24, which the runner forces onto it']);
    assert.deepEqual(actionFindings(text.replace('uses: actions/setup-python@v6', 'uses: actions/setup-go@v6')),
        ['actions/setup-go@v6: an action whose Node this does not know']);
    assert.deepEqual(actionFindings(text.replace('uses: actions/setup-python@v6', 'uses: actions/setup-python@main')),
        ["actions/setup-python@main is named by no major's tag"]);
    // And one written with a comment after it, as a pin by SHA writes its major, spaced twice or quoted, is read the same; a step written
    // as a map inline, or its key quoted, which this reads not, is named.
    for (const written of ['uses: actions/checkout@v4 # v4.2.2', 'uses:  actions/checkout@v4', 'uses: "actions/checkout@v4"']) {
        assert.deepEqual(actionFindings(text.replace('uses: actions/checkout@v5', written)),
            ['actions/checkout@v4 is written for a Node before 24, which the runner forces onto it'], written);
    }
    assert.deepEqual(actionFindings(text.replace('    steps:\n', '    steps:\n      - {uses: actions/checkout@v4}\n')), ['a uses this does not read: - {uses: actions/checkout@v4}']);
    assert.deepEqual(actionFindings(text.replace('- uses: actions/checkout@v5', '- "uses": actions/checkout@v5')), ['a uses this does not read: - "uses": actions/checkout@v5']);
    assert.deepEqual(actionFindings(text.replace('    steps:\n', '    steps:\n      - {name: a,uses: actions/checkout@v4}\n')), ['a uses this does not read: - {name: a,uses: actions/checkout@v4}']);
    assert.equal(usesKeys(text.replace('    steps:\n', '    steps:\n      # uses: an action named in a comment\n')).length, 15, 'a comment\'s words aside');
});

/** What is wrong with who may write in the release's workflow: nothing when each job has permissions of its own, and one that writes takes the
 * built files as they are, naming no checkout, no install and no command of the repository. */
function writerFindings(text: string): string[] {
    const findings = text.includes('\npermissions: {}\n') ? [] : ['the workflow gives its jobs permissions'];
    for (const [job, lines] of workflowJobs(text)) {
        const at = lines.indexOf('    permissions:');
        const rest = lines.slice(at + 1);
        const given = rest.slice(0, rest.findIndex((line) => !line.startsWith('      ')));
        if (at < 0 || given.length === 0) findings.push(`${job} names no permissions`);
        else if (given.some((line) => line.trimEnd().endsWith(': write')) && lines.some((line) => /actions\/checkout@|\bnpm\b|\.\/tools\//.test(line.replace(/(?:^|\s)#.*$/, '')))) findings.push(`${job} writes, and runs the repository's code`);
    }
    return findings;
}

test('the packages of a release are built by a run started by hand, on the commit named and held by main, in a job that only reads, and signed by one that runs no code of the repository; no job touches a release', () => {
    // @lesson -- red with a job that both runs the repository's code and may write (writerFindings): a dependency's script would hold the
    // token that signs the files. And with one that writes to the repository: a release is immutable once out, and is made whole, by hand.
    assert.match(RELEASE, /\non:\n {2}workflow_dispatch:\n {4}inputs:\n {6}commit:\n(?: {8}.+\n)+\npermissions: \{\}\n/);
    assert.ok(!RELEASE.includes('contents: write') && !/\bgh release\b/.test(RELEASE));
    const jobs = workflowJobs(RELEASE);
    assert.deepEqual([...jobs].map(([job, lines]) => [job, lines.find((line) => line.startsWith('    needs: '))?.trim()]), [['packages', undefined], ['provenance', 'needs: [packages]']]);
    const steps = (jobs.get('packages') ?? []).join('\n');
    const order = ['test "$COMMIT" = "$GITHUB_SHA" && git merge-base --is-ancestor "$GITHUB_SHA" origin/main', 'npm ci ', './tools/release-packages "$RUNNER_TEMP/packages"', 'genesysbrain-$VERSION-cli.tgz', 'actions/upload-artifact@'].map((step) => steps.indexOf(step));
    assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), `the commit first, then the build, the release's version, and the files handed on: ${order}`);
    assert.deepEqual(writerFindings(RELEASE), []);
    // The negative controls, in the same run: a token that writes beside the build, a checkout beside one, a job that names no permissions.
    assert.deepEqual(writerFindings(RELEASE.replace('      contents: read\n', '      contents: write\n')), ['packages writes, and runs the repository\'s code']);
    assert.deepEqual(writerFindings(RELEASE.replace('      - uses: actions/attest@v4\n', '      - uses: actions/checkout@v5\n')), ['provenance writes, and runs the repository\'s code']);
    assert.deepEqual(writerFindings(RELEASE.replace('    permissions:\n      contents: read\n', '')), ['packages names no permissions']);
    assert.deepEqual(writerFindings(RELEASE.replace('permissions: {}', 'permissions: write-all')), ['the workflow gives its jobs permissions']);
});

/** The `github` context of a run, as far as a concurrency group reads it. */
type RunContext = { readonly event_name: string; readonly ref: string };
type ExpressionValue = string | number | boolean | null;

/** The workflow's concurrency group, as written at the margin's `concurrency:` block. */
function concurrencyBlock(text: string): { group: string; cancels: boolean } {
    const lines = text.split('\n');
    const at = lines.indexOf('concurrency:');
    if (at < 0) throw new Error('the workflow has no concurrency block at the margin');
    const block = [];
    for (const line of lines.slice(at + 1)) {
        if (!/^( {2}\S|\s*(#.*)?$)/.test(line)) break;
        block.push(line);
    }
    const group = block.map((l) => /^ {2}group: (.+)$/.exec(l)?.[1]).find((g) => g !== undefined);
    if (group === undefined) throw new Error('the concurrency block names no group');
    return { group, cancels: block.includes('  cancel-in-progress: true') };
}

const expressionText = (v: ExpressionValue): string => (v === null ? '' : String(v));

/**
 * One of GitHub's expressions, as far as a concurrency group needs them: literals, the `github` context's properties, `==`, `!=`,
 * `!`, `&&`, `||`, parentheses and `format()`, `&&` and `||` answering an operand as GitHub's do. Anything else is refused by name,
 * so that a group written past what this reads is red here rather than judged on a guess.
 */
function evaluateExpression(expression: string, github: RunContext): ExpressionValue {
    const tokens: string[] = [];
    const lexer = /\s*('(?:[^']|'')*'|\d+|[A-Za-z_][\w.-]*|==|!=|&&|\|\||[()!,])/y;
    for (let at = 0; expression.slice(at).trim() !== '';) {
        lexer.lastIndex = at;
        const token = lexer.exec(expression);
        if (token === null) throw new Error(`an expression of the group this does not read: ${expression}`);
        tokens.push(token[1]!);
        at = lexer.lastIndex;
    }
    let i = 0;
    const take = (expected?: string): string => {
        const token = tokens[i++];
        if (token === undefined || (expected !== undefined && token !== expected)) throw new Error(`an expression of the group this does not read: ${expression}`);
        return token;
    };
    const truthy = (v: ExpressionValue) => v !== null && v !== false && v !== 0 && v !== '';
    const equal = (a: ExpressionValue, b: ExpressionValue) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);
    const or = (): ExpressionValue => { let v = and(); while (tokens[i] === '||') { take(); const r = and(); v = truthy(v) ? v : r; } return v; };
    const and = (): ExpressionValue => { let v = compare(); while (tokens[i] === '&&') { take(); const r = compare(); v = truthy(v) ? r : v; } return v; };
    const compare = (): ExpressionValue => {
        let v = unary();
        while (tokens[i] === '==' || tokens[i] === '!=') { const op = take(); const r = unary(); v = op === '==' ? equal(v, r) : !equal(v, r); }
        return v;
    };
    const unary = (): ExpressionValue => (tokens[i] === '!' ? (take(), !truthy(unary())) : primary());
    const primary = (): ExpressionValue => {
        const token = take();
        if (token === '(') { const v = or(); take(')'); return v; }
        if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
        if (/^\d+$/.test(token)) return Number(token);
        if (token === 'true' || token === 'false') return token === 'true';
        if (token === 'null') return null;
        if (tokens[i] === '(') {
            if (token !== 'format') throw new Error(`a function the group calls this does not read: ${token}`);
            take('(');
            const args = [or()];
            while (tokens[i] === ',') { take(); args.push(or()); }
            take(')');
            return expressionText(args[0] ?? null).replace(/\{(\d+)\}/g, (_, n: string) => expressionText(args[Number(n) + 1] ?? null));
        }
        const [root, ...path] = token.split('.');
        if (root !== 'github') throw new Error(`a context the group reads this does not know: ${token}`);
        let v: unknown = github;
        for (const key of path) v = v !== null && typeof v === 'object' ? ((v as Record<string, unknown>)[key] ?? null) : null;
        return v as ExpressionValue;
    };
    const value = or();
    if (i !== tokens.length) throw new Error(`an expression of the group this does not read: ${expression}`);
    return value;
}

/** The group a run joins: the group's text with each `${{ … }}` evaluated for that run. */
function groupOf(group: string, github: RunContext): string {
    return group.replace(/\$\{\{(.*?)\}\}/g, (_, expression: string) => expressionText(evaluateExpression(expression, github)));
}

/** The events the workflow's `on:` block names at its margin, each with its lines, a comment at any column skipped; another form of `on`,
 * or a line of the block this does not read, is refused, never judged on a guess. */
function triggersOf(text: string): Map<string, string[]> {
    const lines = text.split('\n');
    const at = lines.indexOf('on:');
    if (at < 0) throw new Error('the workflow has no on: block at the margin');
    const events = new Map<string, string[]>();
    let current: string[] | undefined;
    for (const line of lines.slice(at + 1)) {
        if (/^\s*(#.*)?$/.test(line)) continue;
        if (/^\S/.test(line)) break;
        const event = /^ {2}([\w-]+):\s*(.*)$/.exec(line);
        if (event !== null) {
            current = event[2] === '' ? [] : [event[2]!];
            events.set(event[1]!, current);
        } else if (current === undefined || !/^ {4}/.test(line)) {
            throw new Error(`a line of the on: block this does not read: ${line}`);
        } else {
            current.push(line.trim());
        }
    }
    return events;
}

/** What is wrong with the workflow's triggers: nothing when a push to any branch starts a run and no other event starts one. */
function triggerFindings(text: string): string[] {
    const events = triggersOf(text);
    const findings = [...events.keys()].filter((event) => event !== 'push').map((event) => `the event ${event} starts a run beside the push's`);
    const push = events.get('push');
    if (push === undefined) findings.push('no push starts a run');
    else if (push.join('\n') !== "branches: ['**']") findings.push(`a push starts a run only as ${JSON.stringify(push.join(' '))} lets it, not to every branch`);
    return findings;
}

/** What is wrong with a workflow's concurrency group: nothing when each ref's push runs share one group, no two refs' do, and the newer cancels. */
function concurrencyFindings(text: string): string[] {
    const { group, cancels } = concurrencyBlock(text);
    const findings: string[] = [];
    const [main, branch] = ['refs/heads/main', 'refs/heads/api-clients'].map((ref) => groupOf(group, { event_name: 'push', ref }));
    if (main === branch) findings.push(`two refs' push runs share the group ${main}`);
    if (!cancels) findings.push('a newer push\'s run leaves the older run of its ref running');
    return findings;
}

test('a run a push, none for a pull request: the workflow starts on a push to any branch and on no other event', () => {
    // @lesson -- red with a pull_request trigger beside the push's (triggerFindings): a branch's pull request starts a second run on the
    // commit its push's run reads, the same code twice, every job paid again for the verdict its checks read from the first.
    const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    assert.deepEqual(triggerFindings(text), []);
    // The negative controls, in the same run: a pull request's run beside the push's, a push filtered to some branches, another event;
    // and a form of on this does not read, refused by name rather than judged.
    const on = "on:\n  push:\n    branches: ['**']\n";
    assert.ok(text.includes(on), 'the control: the triggers as the workflow writes them');
    assert.deepEqual(triggerFindings(text.replace(on, `${on}  pull_request:\n`)), ['the event pull_request starts a run beside the push\'s']);
    assert.deepEqual(triggerFindings(text.replace(on, "on:\n  push:\n    branches: [main]\n  pull_request:\n    branches: [main]\n")), [
        'the event pull_request starts a run beside the push\'s', 'a push starts a run only as "branches: [main]" lets it, not to every branch']);
    assert.deepEqual(triggerFindings(text.replace(on, `${on}  workflow_dispatch:\n`)), ['the event workflow_dispatch starts a run beside the push\'s']);
    assert.throws(() => triggerFindings(text.replace(on, 'on: [push, pull_request]\n')), /^Error: the workflow has no on: block at the margin$/);
    // An event after a comment at the margin is read; a key quoted, or one an alias merges, is refused by name.
    assert.deepEqual(triggerFindings(text.replace(on, `${on}# the second event\n  pull_request:\n`)), ['the event pull_request starts a run beside the push\'s']);
    for (const unread of ["  'pull_request':", '  <<: *events', '   pull_request:']) {
        assert.throws(() => triggerFindings(text.replace(on, `${on}${unread}\n`)), new RegExp(`^Error: a line of the on: block this does not read: ${unread.replace(/[*]/g, '\\$&')}$`), unread);
    }
    assert.throws(() => triggerFindings(text.replace(on, "on:\n    branches: ['**']\n")), /^Error: a line of the on: block this does not read: {5}branches: \['\*\*'\]$/, 'a line before any event');
    assert.deepEqual(triggerFindings(text.replace(on, 'on:\n  workflow_dispatch:\n')), ['the event workflow_dispatch starts a run beside the push\'s', 'no push starts a run']);
});

test('a concurrency group a ref: a newer push cancels its ref\'s older run, and no two refs\' runs share a group but two whose names differ only in a letter\'s case', () => {
    // @lesson -- red with a group by the event alone (concurrencyFindings): every branch's push joins one group, and one branch's push
    // cancels another's run.
    const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const { group } = concurrencyBlock(text);
    assert.deepEqual(concurrencyFindings(text), []);
    assert.equal(groupOf(group, { event_name: 'push', ref: 'refs/heads/main' }), 'ci-refs/heads/main');
    // Declared: GitHub reads a group's name in any case, so two refs whose names differ only in a letter's case share one group, a push
    // to either cancelling the other's run.
    const [lower, upper] = ['refs/heads/api', 'refs/heads/API'].map((ref) => groupOf(group, { event_name: 'push', ref }));
    assert.deepEqual([lower === upper, lower.toLowerCase() === upper.toLowerCase()], [false, true], 'two names, one group as GitHub reads it');
    // The negative controls, in the same run: a group by the event alone, which joins every ref's runs; no cancel; and what this does not
    // read, refused by name rather than judged.
    const once = (put: string) => text.replace(`  group: ${group}`, `  group: ${put}`);
    assert.deepEqual(concurrencyFindings(once('ci-${{ github.event_name }}')), ["two refs' push runs share the group ci-push"]);
    assert.deepEqual(concurrencyFindings(text.replace('  cancel-in-progress: true', '  cancel-in-progress: false')), ['a newer push\'s run leaves the older run of its ref running']);
    assert.throws(() => concurrencyFindings(once("ci-${{ hashFiles('x') }}")), /^Error: a function the group calls this does not read: hashFiles$/);
    assert.throws(() => concurrencyFindings(once('ci-${{ env.GROUP }}')), /^Error: a context the group reads this does not know: env\.GROUP$/);
});

test('the live identity provider\'s account: red when the job skipped an oracle the change required, ran the old table alone, differed or exited red, or is another run\'s; green when it ran whole, and when nothing required it', () => {
    // A job that runs only the old table stays green on a double renewing past its hour, so the summary holds the report to every
    // result of the table at its commit, the time scenarios among them.
    const root = mkdtempSync(join(realpathSync(tmpdir()), 'summary-idp-'));
    const repo = join(root, 'repo');
    try {
        const env0 = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com',
            GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
        const git = (...args: string[]) => {
            const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', env: env0 });
            assert.equal(r.status, 0, r.stderr);
            return r.stdout.trim();
        };
        mkdirSync(join(repo, 'tools/idp'), { recursive: true });
        mkdirSync(join(repo, 'docs'), { recursive: true });
        writeFileSync(join(repo, 'tools/idp/apply.ts'), "import { x } from './keycloak.ts';\n");
        writeFileSync(join(repo, 'tools/idp/oracle.ts'), '');
        writeFileSync(join(repo, 'tools/idp/keycloak.ts'), '');
        writeFileSync(join(repo, 'docs/a.md'), 'a');
        git('init', '-q', '-b', 'main');
        git('add', '-A');
        git('commit', '-q', '-m', 'main');
        git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
        const pushOf = (files: Record<string, string>, branch: string) => {
            git('checkout', '-q', '-B', branch, 'refs/remotes/origin/main');
            for (const [file, text] of Object.entries(files)) writeFileSync(join(repo, file), text);
            git('add', '-A');
            git('commit', '-q', '-m', branch);
            const head = git('rev-parse', 'HEAD');
            writeFileSync(join(root, `${branch}.json`), JSON.stringify({ ref: `refs/heads/${branch}`, before: '0'.repeat(40), after: head }));
            return { made: { commit: head, run: '9', attempt: '1' } as Made, env: { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '1', GITHUB_EVENT_NAME: 'push', GITHUB_EVENT_PATH: join(root, `${branch}.json`) } };
        };
        const accounts = join(root, 'accounts');
        mkdirSync(accounts);
        const said = (made: Made, env: NodeJS.ProcessEnv, text: string | null) => {
            if (text === null) rmSync(join(accounts, 'idp-account.json'), { force: true });
            else writeFileSync(join(accounts, 'idp-account.json'), text);
            return idpVerdict(repo, accounts, env, made);
        };
        const everyResult = oracleResultNames();
        const oldTable = everyResult.filter((name) => !name.startsWith('in time: '));
        // A change to a module the oracle reaches, read through the realm's application: required.
        const realm = pushOf({ 'tools/idp/keycloak.ts': 'export const x = 1;\n' }, 'realm');
        assert.match(said(realm.made, realm.env, null).failures[0] ?? '', /^the live identity provider's job left no account/);
        assert.match(said(realm.made, realm.env, idpAccount(realm.made, false, null)).failures[0] ?? '', /read the change as reaching nothing of its oracle, and 1 file\(s\) of the change reach its oracle, tools\/idp\/keycloak\.ts: the oracle was required$/);
        assert.match(said(realm.made, realm.env, idpAccount(realm.made, true, null)).failures[0] ?? '', /the job did not run it$/);
        assert.match(said(realm.made, realm.env, idpAccount(realm.made, true, oldTable)).failures[0] ?? '', /^the live identity provider's oracle left out 4 of the table's \d+ results: in time: /);
        assert.match(said(realm.made, realm.env, idpAccount(realm.made, true, everyResult, { differing: everyResult[1] })).failures[0] ?? '', /^the live identity provider differs from the table on 1 result\(s\)/);
        assert.match(said(realm.made, realm.env, idpAccount(realm.made, true, everyResult, { exit: 1 })).failures[0] ?? '', /oracle exited 1$/);
        assert.match(said(realm.made, realm.env, idpAccount({ ...realm.made, run: '8' }, true, everyResult)).failures[0] ?? '', /made by commit .*, run 8, attempt 1, not by this summary's: refused/);
        assert.deepEqual(said(realm.made, realm.env, idpAccount(realm.made, true, everyResult)), {
            failures: [], said: `the live identity provider run, ${everyResult.length} results of the table agreeing, the time scenarios in 13.7 s`,
        });
        // The permission: a change no module of the oracle's is in, decided not to run, and green so.
        const docs = pushOf({ 'docs/a.md': 'b' }, 'docs');
        assert.deepEqual(said(docs.made, docs.env, idpAccount(docs.made, false, null)), {
            failures: [], said: 'the live identity provider not run, none of the 1 files changed reaching its oracle (a push to a branch, from its merge base with main)',
        });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the live identity provider\'s job decides first, before any dependency, pulls and installs nothing on a change that does not need it, swallows no failure, writes its account whatever happened, and stops its provider', () => {
    const job = workflowJobs(readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8')).get('idp-live') ?? [];
    assert.ok(job.length > 0, 'the job is there');
    assert.ok(!job.some((l) => /continue-on-error/.test(l)), 'no step whose failure is swallowed');
    assert.ok(!job.some((l) => /^ {4}if:/.test(l)), 'the job itself is never skipped: a skipped job counts as passed');
    assert.ok(!job.some((l) => /^ {4}services:/.test(l)), 'no service: a service is pulled and started on every run, needed or not');
    const steps = job.join('\n').split('\n      - ').slice(1);
    const scope = steps.findIndex((s) => s.includes('id: scope'));
    assert.ok(scope >= 0 && steps[scope]!.includes('run: ./tools/node tools/idp/account.ts scope "$RUNNER_TEMP/idp-account.json"'), 'the decision is a step');
    for (const step of steps.slice(0, scope)) {
        assert.ok(!/\n {8}if:/.test(`\n${step}`), `a step before the decision that may be skipped:\n${step}`);
        assert.ok(!/npm ci|\$IDP_IMAGE|\$IDP_STORE_IMAGE/.test(step), `a step before the decision that costs:\n${step}`);
    }
    const account = steps.findIndex((s) => s.includes('tools/idp/account.ts ran'));
    assert.ok(account > scope, 'the account after the decision');
    for (const step of steps.slice(scope + 1, account)) {
        assert.ok(step.includes("\n        if: steps.scope.outputs.required == 'true'"), `a step that costs, not skipped on the decision alone:\n${step}`);
    }
    for (const needed of ['npm ci', '"$IDP_STORE_IMAGE"', '"$IDP_IMAGE" start', 'tools/idp/apply.ts', 'tools/idp/oracle.ts']) {
        assert.ok(steps.slice(scope + 1, account).some((s) => s.includes(needed)), `${needed}: after the decision, on it`);
    }
    const oracle = steps.find((s) => s.includes('id: oracle'));
    assert.ok(oracle?.includes('./tools/node tools/idp/oracle.ts || code=$?') && oracle.includes('exit $code'), 'the oracle\'s exit is the step\'s');
    assert.ok(steps[account]!.includes('\n        if: ${{ !cancelled() }}'), 'the account, written whatever happened');
    const stop = steps.findIndex((s) => s.includes(' rm -f idp idp-store'));
    assert.ok(stop > account && steps[stop]!.includes('\n        if: ${{ always() }}') && steps[stop]!.includes('rm -rf "$RUNNER_TEMP/idp-tls"'), 'the provider stopped and the TEST material deleted, always');
    // The provider and its store, each pinned by digest.
    assert.match(job.join('\n'), /IDP_IMAGE: quay\.io\/keycloak\/keycloak:26\.8\.1@sha256:[0-9a-f]{64}\n/);
    assert.match(job.join('\n'), /IDP_STORE_IMAGE: pgvector\/pgvector:0\.8\.7-pg17@sha256:[0-9a-f]{64}\n/);
});

test('the Python SDK\'s account: red when the job left none, is another run\'s or another part\'s, skipped a test, or did not run a suite of the part green; green when it ran the part whole', () => {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), 'summary-python-'));
    try {
        const write = (report: Report | string) => writeFileSync(join(dir, PYTHON_ACCOUNT), typeof report === 'string' ? report : JSON.stringify(report));
        const whole = account('python', PYTHON_FILES.map((f) => [f, 1]));
        const NOT_RUN = new RegExp(`did not run ${PYTHON_FILES.join(', ').replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&')} green`, 'u');
        assert.match(pythonVerdict(dir, MADE).failures.join('\n'), /left no account/);
        write(whole);
        assert.deepEqual(pythonVerdict(dir, MADE), { failures: [], said: `the Python SDK's suites run, on the real core and as its package, ${PYTHON_FILES.length} test(s), none skipped` }, 'the control: the part run whole');
        for (const [why, report, failure] of [
            ['another run\'s', account('python', PYTHON_FILES.map((f) => [f, 1]), { made: { ...MADE, run: '1' } }), /made by commit .*, run 1, attempt 1, not by this summary's/],
            ['a shard\'s', account('1/7', PYTHON_FILES.map((f) => [f, 1])), /holds the account of shard 1\/7, not the python part's/],
            ['its suites skipped, as a run with no interpreter skips them', { ...whole, totals: { ...counts(PYTHON_FILES.length), pass: 0, skipped: PYTHON_FILES.length } },
                /every test of them run green, none skipped/],
            ['a suite of the part not run', { ...whole, files: [], ended: [] }, NOT_RUN],
            ['a suite red', { ...whole, ended: whole.ended.map((e) => ({ ...e, passed: false })), exit: 1 }, NOT_RUN],
            ['no account at all', '{"shard":', /is not an account/],
        ] as const) {
            write(report);
            assert.match(pythonVerdict(dir, MADE).failures.join('\n'), failure, why);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the Python SDK\'s job makes the anchor\'s environment with the gates\' own steps, runs the python part through ./tools/ci with the interpreter named, swallows no failure, and writes its account whatever happened', () => {
    const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8');
    const jobs = workflowJobs(text);
    const job = jobs.get('python-sdk') ?? [];
    assert.ok(job.length > 0, 'the job is there');
    assert.ok(!job.some((l) => /continue-on-error/.test(l)), 'no step whose failure is swallowed');
    assert.ok(!job.some((l) => /^ {4}if:/.test(l)), 'the job itself is never skipped: a skipped job counts as passed');
    assert.ok(job.includes('      postgres: *postgres'), 'the core\'s database, the shards\' service');
    const steps = job.join('\n').split('\n      - ').slice(1).map((step) => step.trimEnd());
    // The environment the gates' job makes, by its very steps: one copy, so the two cannot drift.
    for (const [anchor, said] of [['uv-step', 'uv 0.13.5'], ['python-3-11', 'actions/setup-python@v6'], ['anchor-environment', 'uv sync --frozen']] as const) {
        assert.ok(steps.includes(`*${anchor}`), `the python job reuses the gates' ${anchor}`);
        const gates = (jobs.get('gates-only') ?? []).join('\n');
        assert.ok(gates.includes(`      - &${anchor}\n`) && gates.includes(said), `the gates' job defines ${anchor}`);
    }
    const run = steps.findIndex((step) => step.includes('run: ./tools/ci'));
    assert.ok(run > steps.indexOf('*anchor-environment'), 'the suites after the environment');
    const pythons = steps.findIndex((step) => step.endsWith('\n        run: ./tools/sdk-pythons "$RUNNER_TEMP/pythons"'));
    assert.ok(pythons !== -1 && pythons < run, 'and after those of each Python the package runs on');
    for (const line of ['GENESYSBRAIN_CI_SHARD: python', 'GENESYSBRAIN_PYTHON: ${{ runner.temp }}/anchor-venv/bin/python', 'GENESYSBRAIN_PYTHONS: ${{ runner.temp }}/pythons', 'GENESYSBRAIN_TEST_REPORT: ${{ runner.temp }}/python-sdk-report.json']) {
        assert.ok(steps[run]!.includes(`\n          ${line}`), `the part's step names ${line}`);
    }
    const upload = steps.findIndex((step) => step.includes('name: python-sdk-account-attempt-${{ github.run_attempt }}'));
    assert.ok(upload > run && steps[upload]!.includes('\n        if: ${{ !cancelled() }}') && steps[upload]!.includes('path: ${{ runner.temp }}/python-sdk-report.json'), 'the account, uploaded whatever happened');
    assert.ok(steps.includes('*no-process-left'), 'the shards\' net under what the runner cannot read');
});
