// The one place a sharded run is read: what each shard ran, how many tests, which shard failed; the proof that the shards together
// ran every test file once; and the run's verdict, the check to wait for. The workflow runs the tests in jobs of their own at once
// (tools/tests/shards.ts), and a developer who has to read every job's log reads none. This reads each shard's account (run.ts,
// GENESYSBRAIN_TEST_REPORT) against the test files on disk (files.ts), and is red when a job it needs is not green by GitHub's own
// result (GENESYSBRAIN_CI_NEEDS), or a GitHub run gives none; a shard has no account, or one another commit, run or attempt made; a
// test file ran in no shard or in more than one, or a shard ran one that is none; a shard is red; anything named like a test file is
// not a file or a link to one; in a workflow run, the real model's or the live identity provider's job did less than the change
// requires (tools/gold/account.ts, tools/idp/account.ts), the Python SDK's less than its part whole (pythonVerdict), or one left no
// account of this run. What ran, and how many shards, are read off the accounts, never off the partition, the thing being checked.
// usage: summary.ts <directory of the shards' tests-report-<i>.json>

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNT_FILE as GOLD_ACCOUNT, goldVerdict } from '../gold/account.ts';
import { ACCOUNT_FILE as IDP_ACCOUNT, idpVerdict } from '../idp/account.ts';
import { invokedAsScript } from '../script.ts';
import { testFiles } from './files.ts';
import { madeBy, type Made } from './made.ts';
import type { Counts, Report } from './run.ts';
import { PYTHON_FILES, PYTHON_PART } from './shards.ts';

const COUNTED = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'] as const;
const ZERO: Counts = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 };

/** The account file of shard `index`, as the workflow names it. */
export function reportName(index: number): string {
    return `tests-report-${index}.json`;
}

/** A stop as tools/tests/run.ts writes it, or none. */
function isStop(value: unknown): boolean {
    if (value === null) return true;
    const stop = value as { file?: unknown; why?: unknown; boundS?: unknown };
    return typeof value === 'object' && typeof stop.file === 'string'
        && (stop.why === 'unseen' || (stop.why === 'bound' && typeof stop.boundS === 'number'));
}

/** Who made an account, as tools/tests/run.ts writes it. */
function isMade(value: unknown): boolean {
    const made = value as Record<string, unknown> | null;
    return typeof made === 'object' && made !== null && ['commit', 'run', 'attempt'].every((k) => made[k] === null || typeof made[k] === 'string');
}

/** What an account must hold for the summary to read it: the field, and whether a value of it is of its kind. */
const FIELDS: ReadonlyArray<[keyof Report, (value: unknown) => boolean]> = [
    ['shard', (v) => typeof v === 'string'], ['made', isMade], ['machine', (v) => typeof v === 'string'],
    ['files', Array.isArray], ['ended', Array.isArray], ['interrupted', Array.isArray], ['notRun', Array.isArray],
    ['problems', Array.isArray], ['stopped', isStop], ['totals', (v) => v === null || typeof v === 'object'],
    ['exit', (v) => typeof v === 'number'],
];

/**
 * The number of shards the accounts in `dir` say there are, and each shard's account or null; each file must be an
 * account, and the accounts must agree on the number and name their own shard. With none there, the number is 0.
 */
export function readReports(dir: string): { count: number; reports: (Report | null)[] } {
    const named = existsSync(dir) ? readdirSync(dir).filter((f) => /^tests-report-[1-9][0-9]*\.json$/.test(f)) : [];
    const read = named.map((f) => accountIn(dir, f));
    if (read.length === 0) return { count: 0, reports: [] };
    const counts = new Set(read.map((r) => r.shard.split('/')[1]));
    if (counts.size !== 1) throw new Error(`the accounts disagree on the number of shards: ${[...counts].sort().join(', ')}`);
    const count = Number([...counts][0]);
    named.forEach((f, i) => {
        if (read[i].shard !== `${f.slice('tests-report-'.length, -'.json'.length)}/${count}`) {
            throw new Error(`${f} holds the account of shard ${read[i].shard}`);
        }
    });
    return { count, reports: Array.from({ length: count }, (_, i) => read.find((r) => r.shard === `${i + 1}/${count}`) ?? null) };
}

/** The account in the file `f` of `dir`, or what keeps it from being one. */
function accountIn(dir: string, f: string): Report {
    let report: Record<string, unknown>;
    try {
        report = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>;
    } catch (error) {
        throw new Error(`${f} is not an account: ${(error as Error).message}`);
    }
    if (report === null || typeof report !== 'object') throw new Error(`${f} is not an account: it is no object`);
    const wrong = FIELDS.filter(([field, holds]) => !holds(report[field])).map(([field]) => field);
    if (wrong.length > 0) throw new Error(`${f} is not an account: ${wrong.join(', ')} missing or not of its kind`);
    return report as unknown as Report;
}

/** The Python SDK's job's account, as the workflow names it in the artifact it uploads and the summary downloads. */
export const PYTHON_ACCOUNT = 'python-sdk-report.json';

/**
 * The Python SDK's job's account in `dir`, as the summary made by `made` reads it: red unless it is the python part's, made by this
 * summary's commit, run and attempt, and ran every suite of the part (shards.ts, PYTHON_FILES) green, every test of them run and
 * none skipped -- the suites skip where no interpreter is named, and a job that skipped them was green of nothing.
 */
export function pythonVerdict(dir: string, made: Made): { failures: string[]; said: string } {
    const red = (failure: string) => ({ failures: [failure], said: '' });
    if (!existsSync(join(dir, PYTHON_ACCOUNT))) return red('the Python SDK\'s job left no account: it ended before its tests did, or never ran');
    let report: Report;
    try {
        report = accountIn(dir, PYTHON_ACCOUNT);
    } catch (error) {
        return red((error as Error).message);
    }
    if (report.shard !== PYTHON_PART) return red(`${PYTHON_ACCOUNT} holds the account of shard ${report.shard}, not the ${PYTHON_PART} part's`);
    const theirs = report.made;
    if (theirs.commit !== made.commit || theirs.run !== made.run || theirs.attempt !== made.attempt) {
        return red(`the Python SDK's job's account was made by commit ${theirs.commit}, run ${theirs.run}, attempt ${theirs.attempt}, not by this summary's: refused, and read as none`);
    }
    const green = new Set(report.ended.filter((e) => e.passed).map((e) => e.file));
    const short = PYTHON_FILES.filter((file) => !green.has(file));
    if (short.length > 0) return red(`the Python SDK's job did not run ${short.join(', ')} green`);
    const totals = report.totals;
    if (report.exit !== 0 || totals === null || totals.tests === 0 || totals.fail + totals.cancelled + totals.skipped + totals.todo > 0) {
        return red(`the Python SDK's job's suites ended ${JSON.stringify(totals)}, exit ${report.exit}: every test of them run green, none skipped`);
    }
    return { failures: [], said: `the Python SDK's suites run, on the real core and as its package, ${totals.tests} test(s), none skipped` };
}

/** Beside the shards', the jobs whose accounts the summary reads in a workflow run, each by its name in the workflow and its file. */
export const JOB_ACCOUNTS: ReadonlyArray<readonly [job: string, file: string]> = [
    ['real-model', GOLD_ACCOUNT], ['idp-live', IDP_ACCOUNT], ['python-sdk', PYTHON_ACCOUNT],
];

/**
 * What an attempt after the first did not run again, each said: a job green in an attempt has uploaded its account of it, so
 * one GitHub gives as green with no account of this attempt in `dir` ran in an earlier attempt alone -- the tests' job when a
 * shard's account is not here. None in a first attempt.
 */
function notRunAgain(dir: string, shards: { count: number; reports: readonly (Report | null)[] }, jobs: Record<string, string> | undefined, made: Made): string[] {
    if (jobs === undefined || !(Number(made.attempt) > 1)) return [];
    const left: string[] = [];
    if (jobs.tests === 'success' && shards.count === 0) left.push('the job tests');
    for (let i = 1; i <= shards.count; i++) if (jobs.tests === 'success' && shards.reports[i - 1] === null) left.push(`shard ${i}/${shards.count}`);
    for (const [job, file] of JOB_ACCOUNTS) if (jobs[job] === 'success' && !existsSync(join(dir, file))) left.push(`the job ${job}`);
    return left;
}

/**
 * The result of each job the summary needs, by name, from the workflow's toJSON(needs) in GENESYSBRAIN_CI_NEEDS; none
 * outside GitHub. Throws when they cannot be read, and in a GitHub run when they are not given.
 */
export function jobsOf(env: NodeJS.ProcessEnv): Record<string, string> | undefined {
    const text = env.GENESYSBRAIN_CI_NEEDS;
    if (text === undefined || text === '') {
        if (env.GITHUB_ACTIONS === 'true') throw new Error('GENESYSBRAIN_CI_NEEDS is not set: in a workflow run the summary reads every job it needs, and was given none');
        return undefined;
    }
    let needs: unknown;
    try {
        needs = JSON.parse(text);
    } catch (error) {
        throw new Error(`GENESYSBRAIN_CI_NEEDS is not JSON: ${(error as Error).message}`);
    }
    const entries = needs !== null && typeof needs === 'object' && !Array.isArray(needs) ? Object.entries(needs) : [];
    const jobs = entries.map(([job, value]) => [job, (value as { result?: unknown } | null)?.result] as const)
        .filter((job): job is readonly [string, string] => typeof job[1] === 'string');
    if (jobs.length === 0 || jobs.length !== entries.length) {
        throw new Error(`GENESYSBRAIN_CI_NEEDS names no job, or a job without its result: ${text.replace(/\s+/g, ' ')}`);
    }
    return Object.fromEntries([...jobs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** The jobs not green, each said. */
function jobFailures(jobs: Record<string, string> | undefined): string[] {
    return Object.entries(jobs ?? {}).filter(([, result]) => result !== 'success').map(([job, result]) => `the job ${job}: ${result}`);
}

/** Who made an account, said. */
function said(made: Made): string {
    return `commit ${made.commit ?? 'unknown'}${made.run === null ? ', outside a workflow run' : `, run ${made.run}, attempt ${made.attempt}`}`;
}

const same = (a: Made, b: Made): boolean => a.commit === b.commit && a.run === b.run && a.attempt === b.attempt;

/**
 * The summary of `count` shards' accounts (null where a shard left none) over the test files `found`, with the result
 * of each job it needs if known, and who this summary is if known, whose accounts alone it takes: a table to print,
 * and every failure.
 */
export function summarize(found: readonly string[], reports: readonly (Report | null)[], count: number, jobs?: Record<string, string>, made?: Made): {
    table: string[]; failures: string[]; total: Counts;
} {
    const failures: string[] = jobFailures(jobs);
    const ranBy = new Map<string, number[]>();
    const rows: string[][] = [['shard', 'files', 'tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo', 'exit', 'machine', 'slowest file']];
    let total = ZERO;
    for (let i = 1; i <= count; i++) {
        const r = reports[i - 1];
        if (r === null || r === undefined) {
            failures.push(`shard ${i}/${count}: no account; its job ended before its tests did, or never ran`);
            rows.push([`${i}/${count}`, '-', '-', '-', '-', '-', '-', '-', '-', '-', 'no account']);
            continue;
        }
        if (made !== undefined && !same(r.made, made)) {
            failures.push(`shard ${i}/${count}: its account was made by ${said(r.made)}, not by this summary's ${said(made)}: refused, and read as none`);
            rows.push([`${i}/${count}`, '-', '-', '-', '-', '-', '-', '-', '-', '-', 'another\'s account']);
            continue;
        }
        if (r.shard !== `${i}/${count}`) failures.push(`shard ${i}/${count}: its account is shard ${r.shard}'s`);
        for (const e of r.ended) ranBy.set(e.file, [...(ranBy.get(e.file) ?? []), i]);
        for (const f of r.interrupted) ranBy.set(f, [...(ranBy.get(f) ?? []), i]);
        const counted = r.totals ?? ZERO;
        total = Object.fromEntries(COUNTED.map((k) => [k, total[k] + counted[k]])) as Counts;
        if (r.stopped?.why === 'bound') failures.push(`shard ${i}/${count}: ${r.stopped.file} did not end within ${r.stopped.boundS} s, and the shard was stopped`);
        if (r.stopped?.why === 'unseen') {
            failures.push(`shard ${i}/${count}: ${r.stopped.file} reported a test before it started, and the shard was stopped: `
                + 'the reporter does not see the files start');
        }
        for (const p of r.problems) failures.push(`shard ${i}/${count}: ${p}`);
        // The files that failed are named whatever else went wrong, a stop among it, so that one place says which to open.
        const failed = r.ended.filter((e) => !e.passed).map((e) => e.file);
        if (r.exit !== 0 && (r.stopped === null || failed.length > 0)) {
            failures.push(`shard ${i}/${count}: red, exit ${r.exit}${failed.length === 0 ? '' : `, failed: ${failed.join(', ')}`}`);
        }
        // An account green by its exit and red by its files or its counts is one no run makes: refused, never read as green.
        const redCounts = r.totals === null ? 0 : r.totals.fail + r.totals.cancelled;
        if (r.exit === 0 && (failed.length > 0 || redCounts > 0)) {
            failures.push(`shard ${i}/${count}: exit 0 beside ${failed.length} files failed and ${redCounts} tests failed or cancelled: an account no run makes, refused`);
        }
        const slowest = [...r.ended].sort((a, b) => b.ms - a.ms)[0];
        rows.push([`${i}/${count}`, String(r.ended.length), ...COUNTED.map((k) => (r.totals === null ? '-' : String(r.totals[k]))),
            String(r.exit), r.machine, slowest === undefined ? '-' : `${(slowest.ms / 1000).toFixed(1)} s ${slowest.file}`]);
    }
    const onDisk = new Set(found);
    for (const f of found) {
        const shards = ranBy.get(f);
        if (shards === undefined) failures.push(`${f} was run by no shard`);
        else if (shards.length > 1) failures.push(`${f} was run by ${shards.length} shards: ${shards.join(', ')}`);
    }
    for (const f of ranBy.keys()) if (!onDisk.has(f)) failures.push(`${f} was run, and it is not a test file here`);
    rows.push(['all', String([...ranBy.keys()].length), ...COUNTED.map((k) => String(total[k])), failures.length === 0 ? '0' : '1', '', '']);
    const widths = rows[0].map((_, c) => Math.max(...rows.map((row) => row[c].length)));
    const table = rows.map((row) => row.map((cell, c) => cell.padEnd(widths[c])).join('  ').trimEnd());
    return { table, failures, total };
}

/** Every file's time in an account, in seconds to a tenth: the runner's own measure, which tools/tests/durations.json's runner sources are drawn from. */
export function measured(reports: readonly (Report | null)[]): Record<string, number> {
    const seconds: Record<string, number> = {};
    for (const r of reports) for (const e of r?.ended ?? []) seconds[e.file] = Math.round(e.ms / 100) / 10;
    return Object.fromEntries(Object.entries(seconds).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The failures said, a line each. */
const red = (failures: readonly string[]): string =>
    `${failures.map((f) => `tests: ${f}`).join('\n')}\n\nsummary: red, ${failures.length} failure(s)\n`;

/**
 * The summary of the accounts in `dir` over the repository `repo`, in the environment `env` of its job, as the script
 * prints it: what goes to stdout and to stderr, and its exit code.
 */
export function verdict(repo: string, dir: string, env: NodeJS.ProcessEnv): { stdout: string; stderr: string; code: number } {
    let found: string[];
    let jobs: Record<string, string> | undefined;
    try {
        // The files on disk and the jobs' results first, so that a refusal or a red job is said whatever the shards left.
        found = testFiles(repo);
        jobs = jobsOf(env);
    } catch (error) {
        return { stdout: '', stderr: red((error as Error).message.split('\n')), code: 1 };
    }
    let read: { count: number; reports: (Report | null)[] };
    try {
        read = readReports(dir);
    } catch (error) {
        return { stdout: '', stderr: red([(error as Error).message, ...jobFailures(jobs)]), code: 1 };
    }
    const made = madeBy(repo, env);
    const left = notRunAgain(dir, read, jobs, made);
    if (left.length > 0) {
        const refused = `attempt ${made.attempt} did not run again ${left.join(', ')}, green in an earlier attempt: the summary reads its own `
            + 'attempt\'s accounts alone, and a re-run of some jobs is refused. Re-run the whole run: Re-run all jobs (docs/architecture/building-and-checking.md)';
        return { stdout: '', stderr: red([refused, ...jobFailures(jobs)]), code: 1 };
    }
    if (read.count === 0) return { stdout: '', stderr: red([`no shard's account in ${dir}: no shard's tests ended`, ...jobFailures(jobs)]), code: 1 };
    const { count, reports } = read;
    const { table, failures, total } = summarize(found, reports, count, jobs, made);
    // The real model's job, the live identity provider's and the Python SDK's run in a workflow alone: outside one there is no
    // account of them to read.
    let gold: { failures: string[]; said: string } | undefined;
    let idp: { failures: string[]; said: string } | undefined;
    let python: { failures: string[]; said: string } | undefined;
    if (env.GITHUB_ACTIONS === 'true') {
        python = pythonVerdict(dir, made);
        try {
            gold = goldVerdict(repo, dir, env, made);
        } catch (error) {
            gold = { failures: [`the real model's job's account could not be read: ${(error as Error).message}`], said: '' };
        }
        try {
            idp = idpVerdict(repo, dir, env, made);
        } catch (error) {
            idp = { failures: [`the live identity provider's job's account could not be read: ${(error as Error).message}`], said: '' };
        }
    }
    failures.push(...(gold?.failures ?? []), ...(idp?.failures ?? []), ...(python?.failures ?? []));
    // A file's time is its machine's: the table is refreshed from a run whose shards ran on one kind, or scaled to it.
    const machines = reports.map((r, i) => `shard ${i + 1} on ${r?.machine ?? 'no account'}`).join(', ');
    const stdout = `${table.join('\n')}\n\ntests: the durations this run measured (${machines}), for tools/tests/durations.json: `
        + `${JSON.stringify(measured(reports))}\n\n`;
    if (failures.length > 0) return { stdout, stderr: red(failures), code: 1 };
    const given = jobs === undefined ? 'no job\'s result given, outside a workflow run' : `the jobs ${Object.keys(jobs).join(', ')} green`;
    return {
        stdout: `${stdout}summary: green. ${total.tests} tests in ${count} shard(s), every test file run once; every account made by `
            + `${said(made)}; ${given}${gold === undefined ? '' : `; ${gold.said}`}${idp === undefined ? '' : `; ${idp.said}`}${python === undefined ? '' : `; ${python.said}`}.\n`,
        stderr: '', code: 0,
    };
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const [dir] = process.argv.slice(2);
    if (dir === undefined) {
        process.stderr.write('usage: summary.ts <directory of the shards\' tests-report-<i>.json>\n');
        process.exit(2);
    }
    const { stdout, stderr, code } = verdict(join(import.meta.dirname, '../..'), dir, process.env);
    process.stdout.write(stdout);
    process.stderr.write(stderr);
    process.exitCode = code;
}
