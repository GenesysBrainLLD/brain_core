// The durations table (durations.json) drawn from the runner's own runs, which tools/tests/runner-runs.jsonl holds a job a line: each
// file's time and the digest of its code at the run's commit, the job's machine and what it spent before its tests and after them. A time
// follows a suite's code, its tokens as the compiler's parser reads them: a comment or a line's layout changed asks for no new time, and a
// suite whose code changed, or a new one, is refused until `time` gives it one. Any unit draws the table again from a clean clone
// (`draw`), the same byte for byte, times the suites that ask it (`time`) and adds a run of the runner's (`add`).
// THE RULE: a job's speed is the median, over its files of a second or more, of their times over their baselines, a baseline the median
// of a file's measures at one code over their jobs' speeds, iterated until no speed moves by a ten-thousandth, the median AMD EPYC 7763
// job's speed one; the slowest speed seen is the table's machine; a file's time that speed times the median of its last 3 measures at the
// code the tree holds, each over its job's speed; a file the runs never measured at that code keeps an estimate made at it, its code beside
// it, and a file with neither is refused, never given a mean. Setup and teardown: the slowest seen.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ts from 'typescript';

import { testFiles } from './files.ts';
import { FILE_BOUND_S, PROCESS_MARK, runFiles } from './run.ts';
import { DURATIONS, readDurations, type Durations, type Source } from './shards.ts';
import { invokedAsScript } from '../script.ts';

/** The runs' data, a job of the runner's a line. */
export const RUNS = 'tools/tests/runner-runs.jsonl';

/**
 * A job of a run as the table reads it: each file it ran to its end, its time in seconds and its code's digest at the run's commit; and a
 * file it stopped at the bound of a file, the bound and its code's digest, no measure but a refusal of that code (drawTable).
 */
export type Job = {
    readonly run: string; readonly attempt: number; readonly commit: string; readonly date: string; readonly shard: string; readonly machine: string;
    readonly setup: number; readonly teardown: number; readonly files: Readonly<Record<string, readonly [number, string]>>;
    readonly stopped?: Readonly<Record<string, readonly [number, string]>>;
};

/**
 * The runner's own time in a shard's step before its first test: a reserve kept from the table the runs' replaced, which read it off run
 * 48432397487's shard 5, a job since cancelled, and no run measured since; that job's log puts the gap between its step's start and its
 * first test's at 7.6 to 8.2 s.
 */
export const OWN_SETUP_S = 9.3;
/** How many of a file's last measures at its code its time is the median of. */
const LAST = 3;
/** The machine every speed is a fraction of: the median job of these. */
const MEDIAN_MACHINE = /^AMD EPYC 7763\b/;

/** The first 8 hex of the digest of a test file's code: its tokens as the compiler's parser reads them, one a line, comments and layout out. */
export function codeOf(file: string, text: string): string {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const digest = createHash('sha1');
    const walk = (node: ts.Node): void => {
        if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
        const children = node.getChildren(source);
        if (children.length === 0 && node.kind !== ts.SyntaxKind.EndOfFileToken) digest.update(`${node.getText(source)}\n`);
        for (const child of children) walk(child);
    };
    walk(source);
    return digest.digest('hex').slice(0, 8);
}

const median = (values: readonly number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** Every job of the runs' data, in its order. */
export function readRuns(repo: string): Job[] {
    return readFileSync(join(repo, RUNS), 'utf8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Job);
}

/** A job's key, and the order of runs: by run, then attempt. */
export const jobKey = (job: Job) => `${job.run}/${job.attempt}/${job.shard}`;
const runOrder = (a: Job, b: Job) => (a.run === b.run ? a.attempt - b.attempt : a.run.length - b.run.length || (a.run < b.run ? -1 : 1));

/** Each job's speed, the median AMD EPYC 7763 job's one; and each file's measures at each code, each over its job's speed, by run order. */
export function speeds(jobs: readonly Job[]): { readonly speed: ReadonlyMap<string, number>; readonly slowest: Job } {
    const key = (file: string, code: string) => `${file}\0${code}`;
    // A job that finished no file is the evidence of its stop alone (stoppedAt): it has no speed, and none is read off it.
    const timed = jobs.filter((job) => Object.keys(job.files).length > 0);
    let base = new Map<string, number>();
    const at = new Map<string, number[]>();
    for (const job of jobs) {
        if (!MEDIAN_MACHINE.test(job.machine)) continue;
        for (const [file, [seconds, code]] of Object.entries(job.files)) (at.get(key(file, code)) ?? at.set(key(file, code), []).get(key(file, code))!).push(seconds);
    }
    for (const [k, values] of at) base.set(k, median(values));
    let speed = new Map<string, number>();
    for (let round = 0; round < 1000; round++) {
        const next = new Map<string, number>();
        for (const job of timed) {
            const ratios = Object.entries(job.files).flatMap(([file, [seconds, code]]) => {
                const b = base.get(key(file, code));
                return b !== undefined && b >= 1 ? [seconds / b] : [];
            });
            if (ratios.length === 0) throw new Error(`${jobKey(job)}: no file of a second or more to read its speed by`);
            next.set(jobKey(job), median(ratios));
        }
        const unit = median(timed.filter((job) => MEDIAN_MACHINE.test(job.machine)).map((job) => next.get(jobKey(job))!));
        for (const [k, v] of next) next.set(k, v / unit);
        const moved = speed.size === 0 || [...next].some(([k, v]) => Math.abs(v - speed.get(k)!) >= 1e-4);
        speed = next;
        const measures = new Map<string, number[]>();
        for (const job of jobs) {
            for (const [file, [seconds, code]] of Object.entries(job.files)) (measures.get(key(file, code)) ?? measures.set(key(file, code), []).get(key(file, code))!).push(seconds / speed.get(jobKey(job))!);
        }
        base = new Map([...measures].map(([k, values]) => [k, median(values)]));
        if (!moved) break;
        if (round === 999) throw new Error('the jobs\' speeds never settled');
    }
    const slowest = timed.reduce((a, b) => (speed.get(jobKey(b))! > speed.get(jobKey(a))! ? b : a));
    return { speed, slowest };
}

/** A file's time on the slowest job seen at the code `code`, or undefined where no job ran it at that code. */
export function drawnSeconds(jobs: readonly Job[], speed: ReadonlyMap<string, number>, factor: number, file: string, code: string): number | undefined {
    const at = [...jobs].sort(runOrder).flatMap((job) => {
        const measure = job.files[file];
        return measure !== undefined && measure[1] === code ? [measure[0] / speed.get(jobKey(job))!] : [];
    });
    if (at.length === 0) return undefined;
    return Math.round(factor * median(at.slice(-LAST)) * 10) / 10;
}

/** The jobs that stopped `file` at the bound of a file at the code `code`, each named by its run and shard. */
export const stoppedAt = (jobs: readonly Job[], file: string, code: string): string[] => jobs
    .filter((job) => job.stopped?.[file]?.[1] === code).map((job) => `run ${job.run}'s shard ${job.shard}`);

/** Refuses a run the runs' data holds already: its measures counted twice in a file's last ones. */
export function refuseHeld(jobs: readonly Job[], run: string): void {
    if (jobs.some((job) => job.run === run)) throw new Error(`run ${run} is in ${RUNS} already`);
}

/** The test files of `repo`, each with its code's digest. */
export function treeCodes(repo: string): Map<string, string> {
    return new Map(testFiles(repo).map((file) => [file, codeOf(file, readFileSync(join(repo, file), 'utf8'))]));
}

/** Each of `files` at `commit`, with its code's digest: their texts read off git at once. */
export function codesAt(repo: string, commit: string, files: readonly string[]): Map<string, string> {
    const r = spawnSync('git', ['-C', repo, 'cat-file', '--batch'], { input: files.map((file) => `${commit}:${file}\n`).join(''), maxBuffer: 1 << 30 });
    if (r.status !== 0) throw new Error(`git cat-file at ${commit}: ${String(r.stderr)}`);
    const codes = new Map<string, string>();
    let at = 0;
    for (const file of files) {
        const header = r.stdout.toString('utf8', at, r.stdout.indexOf(10, at));
        const size = /^[0-9a-f]+ blob (\d+)$/.exec(header)?.[1];
        if (size === undefined) throw new Error(`${file} is no file of ${commit}: ${header}`);
        const start = r.stdout.indexOf(10, at) + 1;
        codes.set(file, codeOf(file, r.stdout.toString('utf8', start, start + Number(size))));
        at = start + Number(size) + 1;
    }
    return codes;
}

/** The source every entry the runs draw names. */
export const RUNNER_SOURCE = 'runner';
/** The source of the times `time` writes before it times a file, each replaced as it does: one left is a run of `time` stopped. */
export const PROVISIONAL = 'provisional';
/**
 * The variable `time` names its own process in while it runs suites: a run it starts reads every file it has yet to time at a provisional
 * time, which the lesson that holds every file timed reads past in such a run alone, its runner's process the one named.
 */
export const TIMING_VARIABLE = 'GENESYSBRAIN_TABLE_TIMING';

/** Whether this process is a suite of a run `time` started, which reads the files it has yet to time at their provisional times. */
export const timedByTime = (env: NodeJS.ProcessEnv): boolean => env[TIMING_VARIABLE] !== undefined && env[TIMING_VARIABLE] === env[PROCESS_MARK];

/**
 * The files of `tree` the draw would refuse, and those it would draw at a provisional time: no job ran them at the code the tree holds, and
 * the table holds no estimate made at it but a provisional one.
 */
export function untimed(jobs: readonly Job[], tree: ReadonlyMap<string, string>, committed: Durations): string[] {
    return [...tree].filter(([file, code]) => !jobs.some((job) => job.files[file]?.[1] === code)
        && !(committed.codes.get(file) === code && committed.sourceOf.get(file) !== PROVISIONAL
            && committed.sources.get(committed.sourceOf.get(file) ?? '')?.kind === 'estimated')).map(([file]) => file).sort();
}

/**
 * The table the runs draw for `tree`, the committed table's estimates kept for the files the runs never measured at their code: its
 * seconds and sources, its setup and teardown, and what it says of how it was made. Throws for a file with neither.
 */
export function drawTable(jobs: readonly Job[], tree: ReadonlyMap<string, string>, committed: Durations): Durations {
    const { speed, slowest } = speeds(jobs);
    const factor = speed.get(jobKey(slowest))!;
    const seconds = new Map<string, number>();
    const sourceOf = new Map<string, string>();
    const sources = new Map<string, Source>();
    const codes = new Map<string, string>();
    const runs = [...new Set([...jobs].sort(runOrder).map((job) => job.run))];
    const newest = [...jobs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).at(-1)!.date;
    sources.set(RUNNER_SOURCE, { kind: 'runner', date: newest, from: `runs ${runs.join(', ')} (${RUNS}), drawn by tools/tests/table.ts` });
    const unknown: string[] = [];
    const stopped: string[] = [];
    for (const [file, code] of [...tree].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const stops = stoppedAt(jobs, file, code);
        if (stops.length > 0) {
            stopped.push(`${file} (${stops.join(', ')})`);
            continue;
        }
        const drawn = drawnSeconds(jobs, speed, factor, file, code);
        if (drawn !== undefined) {
            seconds.set(file, drawn);
            sourceOf.set(file, RUNNER_SOURCE);
            continue;
        }
        const named = committed.sourceOf.get(file);
        const source = named === undefined ? undefined : committed.sources.get(named);
        if (named === undefined || source === undefined || source.kind !== 'estimated' || committed.codes.get(file) !== code) {
            unknown.push(file);
            continue;
        }
        seconds.set(file, committed.seconds.get(file)!);
        sourceOf.set(file, named);
        sources.set(named, source);
        codes.set(file, code);
    }
    if (stopped.length > 0) throw new Error(`stopped at the bound of a file at the code the tree holds: ${stopped.join(', ')}: split it, never planned by its faster runs`);
    if (unknown.length > 0) throw new Error(`no time for ${unknown.join(', ')}: the runs never ran it at the code the tree holds, and the table holds no estimate made at it: `
        + '`./tools/node tools/tests/table.ts time` gives it one (docs/architecture/building-and-checking.md)');
    const setup = Math.round((Math.max(...jobs.map((job) => job.setup)) + OWN_SETUP_S) * 10) / 10;
    const teardown = Math.max(...jobs.map((job) => job.teardown));
    const measured = `Each test file's time on the slowest machine the runner was seen to be, in seconds, and its source, drawn by tools/tests/table.ts from `
        + `the runner's own runs (${RUNS}, ${runs.length} runs, ${jobs.length} jobs) or an estimate, with its day. A time is a file's code's: its tokens as the compiler's `
        + `parser reads them, comments and layout out. The runner's: ${factor.toFixed(4)} times the file's time on the median AMD EPYC 7763 job, that time the median of `
        + 'its last 3 measures at the code this tree holds, each its time over its job\'s speed; a job\'s speed the median, over its files whose baseline time is a '
        + 'second or more, of their times over their baseline times, a file\'s baseline time at a code the median of its measures at that code over their jobs\' '
        + `speeds, the two iterated until no speed moves by a ten-thousandth, the median AMD EPYC 7763 job's speed one; ${factor.toFixed(4)} the slowest seen, run `
        + `${slowest.run}'s shard ${slowest.shard} (${slowest.machine}). An estimate, for a file the runs never ran at the code this tree holds, made by tools/tests/table.ts `
        + 'time on a developer\'s machine, its source saying how. `setup` is the most a shard\'s job spent before its tests\' step, from the jobs\' steps, and '
        + `${OWN_SETUP_S} s of the runner's own before its first test, a reserve kept from the table before the runs' data; \`teardown\` the most it spent after that step.`;
    return { measured, setup, teardown, seconds, sources, sourceOf, codes };
}

/** The table as committed: one source and one entry a line, the files sorted. */
export function tableText(table: Durations): string {
    const sources = [...table.sources].map(([name, s]) => `  ${JSON.stringify(name)}: ${JSON.stringify({ kind: s.kind, date: s.date, from: s.from }).replace(/","/g, '", "').replace(/":"/g, '": "')}`);
    const files = [...table.seconds.keys()].sort().map((file) => `  ${JSON.stringify(file)}: {"seconds": ${table.seconds.get(file)!.toFixed(1)}, "source": ${JSON.stringify(table.sourceOf.get(file))}`
        + `${table.codes.has(file) ? `, "code": ${JSON.stringify(table.codes.get(file))}` : ''}}`);
    return `{\n "measured": ${JSON.stringify(table.measured)},\n "sources": {\n${sources.join(',\n')}\n },\n "setup": ${table.setup},\n "teardown": ${table.teardown},\n "files": {\n${files.join(',\n')}\n }\n}\n`;
}

/** An account of tools/tests/run.ts, as `add` reads it. */
export type Account = {
    readonly shard: string; readonly machine: string; readonly made: { readonly run: string; readonly attempt: string; readonly commit: string };
    readonly ended: ReadonlyArray<{ readonly file: string; readonly ms: number }>; readonly stopped?: { readonly file: string; readonly why: string; readonly boundS: number } | null;
};

/** A job of a run as its account and the job's steps give it, each file's code's digest beside its time. */
export function jobOf(account: Account, steps: { readonly setup: number; readonly teardown: number; readonly date: string }, codes: ReadonlyMap<string, string>): Job {
    const codeOfFile = (file: string) => {
        const code = codes.get(file);
        if (code === undefined) throw new Error(`${file} is no file of ${account.made.commit}`);
        return code;
    };
    const files: Record<string, readonly [number, string]> = {};
    for (const e of [...account.ended].sort((a, b) => (a.file < b.file ? -1 : 1))) files[e.file] = [Math.round(e.ms / 100) / 10, codeOfFile(e.file)];
    const stop = account.stopped;
    return { run: account.made.run, attempt: Number(account.made.attempt), commit: account.made.commit, date: steps.date, shard: account.shard, machine: account.machine,
        setup: steps.setup, teardown: steps.teardown, files,
        ...(stop?.why === 'bound' ? { stopped: { [stop.file]: [stop.boundS, codeOfFile(stop.file)] as const } } : {}) };
}

/** A job's line, as the runs' data holds it: its keys in one order, its files sorted. */
export const jobLine = (job: Job): string => JSON.stringify({ run: job.run, attempt: job.attempt, commit: job.commit, date: job.date, shard: job.shard,
    machine: job.machine, setup: job.setup, teardown: job.teardown, files: job.files, ...(job.stopped === undefined ? {} : { stopped: job.stopped }) });

/**
 * The committed table with `estimates` written in, each file at the code the tree holds, that code beside it: their source -- its name, its
 * day, how they were made -- and each file's seconds on the table's machine. The runs' draw comes after: a file they ran at that code is
 * theirs.
 */
export function withEstimates(committed: Durations, tree: ReadonlyMap<string, string>, estimates: { readonly source: string; readonly date: string; readonly from: string; readonly files: Readonly<Record<string, number>> }): Durations {
    const seconds = new Map(committed.seconds);
    const sourceOf = new Map(committed.sourceOf);
    const codes = new Map(committed.codes);
    const sources = new Map(committed.sources);
    sources.set(estimates.source, { kind: 'estimated', date: estimates.date, from: estimates.from });
    for (const [file, value] of Object.entries(estimates.files)) {
        const code = tree.get(file);
        if (code === undefined) throw new Error(`${file} is no test file of the tree`);
        seconds.set(file, value);
        sourceOf.set(file, estimates.source);
        codes.set(file, code);
    }
    return { ...committed, seconds, sources, sourceOf, codes };
}

/** The jobs the API lists of a run, read off its listing: one page, or every page as `gh api --paginate --slurp` gathers them. */
export function listedJobs(text: string): ListedJob[] {
    const read = JSON.parse(text) as { readonly jobs: ListedJob[] } | ReadonlyArray<{ readonly jobs: ListedJob[] }>;
    return Array.isArray(read) ? read.flatMap((page) => page.jobs) : (read as { readonly jobs: ListedJob[] }).jobs;
}

/** A job as the API lists a run's jobs of every attempt: its name, its attempt, its commit, its start and end, and its steps'. */
export type ListedJob = { readonly name: string; readonly run_attempt: number; readonly head_sha: string; readonly started_at: string; readonly completed_at: string;
    readonly steps: ReadonlyArray<{ readonly name: string; readonly started_at: string | null; readonly completed_at: string | null }> };

/**
 * The lines a run adds to the runs' data (`add`), a job each, refused for a run the data holds already and for a job given twice: each
 * account -- a tests-report artifact, by its file's name -- with its job of its own attempt as the API lists it, at its own commit (its
 * steps before and after its tests' step, its day), its files' codes at that commit by `codesOf`, and a file the runner stopped kept.
 */
export function runLines(held: readonly Job[], run: string, accounts: ReadonlyArray<readonly [file: string, account: Account]>,
    listed: readonly ListedJob[], codesOf: (commit: string, files: readonly string[]) => ReadonlyMap<string, string>): string[] {
    refuseHeld(held, run);
    const secondsBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 1000;
    const given = new Map<string, string>();
    return accounts.map(([file, account]) => {
        if (account.made.run !== run) throw new Error(`${file} is run ${account.made.run}'s account, not ${run}'s`);
        const once = `${account.made.attempt}/${account.shard}`;
        if (given.has(once)) throw new Error(`${file} and ${given.get(once)} are both attempt ${account.made.attempt}'s account of shard ${account.shard}: each job once`);
        given.set(once, file);
        const name = `tests (${account.shard.split('/')[0]})`;
        const job = listed.find((j) => j.name === name && j.run_attempt === Number(account.made.attempt));
        const step = job?.steps.find((s) => s.name === 'the tests of one shard');
        if (job === undefined || step?.started_at == null || step.completed_at == null) throw new Error(`run ${run} lists no step of its tests for ${name} at attempt ${account.made.attempt}`);
        if (job.head_sha !== account.made.commit) throw new Error(`${file} is of ${account.made.commit}, its job of ${job.head_sha}`);
        const files = [...account.ended.map((e) => e.file), ...(account.stopped?.why === 'bound' ? [account.stopped.file] : [])];
        return jobLine(jobOf(account, { setup: secondsBetween(job.started_at, step.started_at), teardown: secondsBetween(step.completed_at, job.completed_at),
            date: job.started_at.slice(0, 10) }, codesOf(account.made.commit, files)));
    });
}

/** How many times `time` runs a file it estimates, at each of its codes; a new file's neighbours run once each in a run of it. */
export const ROUNDS = 3;
/** How many neighbours a new file's ratio is the median of, and the fewest a directory must hold before the one above it is read. */
export const NEIGHBOURS = 8;
const FEWEST = 3;

/**
 * The files a new file is timed against: the files the runs measured at the code the tree holds, in its directory, or, where it holds fewer
 * than FEWEST, under the directory above it, and so up; of those the NEIGHBOURS nearest it by name, the nearer first where two are as near.
 */
export function neighboursOf(file: string, measured: readonly string[]): string[] {
    for (let dir = dirname(file); ; dir = dirname(dir)) {
        const under = measured.filter((m) => (dir === '.' ? true : m.startsWith(`${dir}/`)) && (dir !== dirname(file) || dirname(m) === dir)).sort();
        if (under.length >= FEWEST || dir === '.') {
            const at = under.filter((m) => m < file).length;
            return under.map((m, i) => [m, i < at ? at - i : i - at + 1] as const).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).slice(0, NEIGHBOURS).map(([m]) => m).sort();
        }
    }
}

/**
 * A file's estimate: where main's code of it has a time, that time times the ratio of its time here at the tree's code over main's, the
 * larger of the two kept, so that a suite that grew never keeps its old time; else its time here times the median ratio, the table's over
 * here, of its neighbours.
 */
export function estimateOf(here: number, against: { readonly main: { readonly seconds: number; readonly here: number } } | { readonly neighbours: ReadonlyArray<{ readonly table: number; readonly here: number }> }): { readonly seconds: number; readonly ratio: number } {
    if ('main' in against) {
        const ratio = here / against.main.here;
        return { seconds: Math.round(Math.max(against.main.seconds, against.main.seconds * ratio) * 10) / 10, ratio };
    }
    const ratio = median(against.neighbours.map((n) => n.table / n.here));
    return { seconds: Math.round(here * ratio * 10) / 10, ratio };
}

/** `file`'s time alone, in seconds, as the runner measures it, run in `root`, said with `where`; refused where it failed. */
async function timedAlone(root: string, file: string, where: string, say: (line: string) => void): Promise<number> {
    const report = await runFiles({ cwd: root, files: [file], shard: 'time', concurrency: 1, boundS: FILE_BOUND_S });
    const ended = report.ended.find((e) => e.file === file);
    if (ended === undefined || !ended.passed || report.exit !== 0) throw new Error(`${file} ran red here, in ${root}: no time is drawn from a red run`);
    say(`  ${file} ${where}: ${(ended.ms / 1000).toFixed(1)} s`);
    return ended.ms / 1000;
}

const round = (seconds: number) => Math.round(seconds * 10) / 10;

/**
 * Gives every file the draw refuses a provisional time, main's or its neighbours' median, so that each suite it runs reads a whole table, then
 * its estimate, the table drawn and written as each is made: a changed one timed here and at main's code in turn, ROUNDS each; a new one
 * ROUNDS times, each neighbour once in the run. `say` is handed each time measured and what each file took.
 */
export async function timeUntimed(repo: string, mainRef: string, say: (line: string) => void = (line) => process.stdout.write(`${line}\n`)): Promise<Durations> {
    // Main by its commit, which each estimate names: a ref moves.
    const resolved = spawnSync('git', ['-C', repo, 'rev-parse', '--verify', `${mainRef}^{commit}`], { encoding: 'utf8' });
    if (resolved.status !== 0) throw new Error(`${mainRef} names no commit of ${repo}: ${resolved.stderr.trim()}`);
    const main = resolved.stdout.trim();
    const jobs = readRuns(repo);
    const tree = treeCodes(repo);
    let table = readDurations(repo);
    const files = untimed(jobs, tree, table);
    const { speed, slowest } = speeds(jobs);
    const factor = speed.get(jobKey(slowest))!;
    const measured = [...tree].filter(([f, code]) => !files.includes(f) && drawnSeconds(jobs, speed, factor, f, code) !== undefined).map(([f]) => f);
    const machine = cpus()[0]?.model.trim() ?? 'this machine';
    const date = new Date().toISOString().slice(0, 10);
    const taken = new Set(table.sources.keys());
    let next = 1;
    const sourceName = () => { while (taken.has(`estimated-${next}`)) next += 1; taken.add(`estimated-${next}`); return `estimated-${next}`; };
    const mainCodes = codesAt(repo, main, spawnSync('git', ['-C', repo, 'ls-tree', '-r', '--name-only', main], { encoding: 'utf8' }).stdout.split('\n').filter((f) => files.includes(f)));
    const baseOf = (file: string) => { const code = mainCodes.get(file); return code === undefined ? undefined : drawnSeconds(jobs, speed, factor, file, code); };
    const write = () => writeFileSync(join(repo, DURATIONS), tableText(drawTable(jobs, tree, table)));
    const neighbours = (file: string) => neighboursOf(file, measured).map((n) => drawnSeconds(jobs, speed, factor, n, tree.get(n)!)!);
    table = withEstimates(table, tree, { source: PROVISIONAL, date, from: 'a time `time` writes before it times a file, main\'s or its neighbours\' median, replaced as it does: '
        + 'one left here is a run of `time` stopped, which run again times it', files: Object.fromEntries(files.map((file) => [file, round(baseOf(file) ?? (neighbours(file).length === 0 ? 0 : median(neighbours(file))))])) });
    write();
    const atMain = mkdtempSync(join(realpathSync(tmpdir()), 'genesysbrain-main-'));
    const added = spawnSync('git', ['-C', repo, 'worktree', 'add', '--detach', atMain, main], { encoding: 'utf8' });
    if (added.status !== 0) throw new Error(`git worktree add ${main}: ${added.stderr}`);
    symlinkSync(join(repo, 'node_modules'), join(atMain, 'node_modules'));
    const timing = process.env[TIMING_VARIABLE];
    process.env[TIMING_VARIABLE] = String(process.pid);
    const once = new Map<string, number>();
    try {
        for (const file of files) {
            const started = performance.now();
            const base = baseOf(file);
            let from: string;
            let seconds: number;
            if (base !== undefined) {
                const [ours, theirs]: [number[], number[]] = [[], []];
                const [here, there] = [() => timedAlone(repo, file, 'here', say), () => timedAlone(atMain, file, 'at main\'s code', say)];
                for (let i = 0; i < ROUNDS; i++) {
                    if (i % 2 === 0) { ours.push(await here()); theirs.push(await there()); }
                    else { theirs.push(await there()); ours.push(await here()); }
                }
                const made = estimateOf(median(ours), { main: { seconds: base, here: median(theirs) } });
                seconds = made.seconds;
                from = `its time at the code of ${main.slice(0, 8)}, ${base} s (the runs'), x${made.ratio.toFixed(3)}: its time alone at this tree's code over that code's, `
                    + `${round(median(ours))} s over ${round(median(theirs))} s, each the median of ${ROUNDS} on ${machine}, in turn; the larger of the two kept`;
            } else {
                const sample: Array<{ readonly file: string; readonly table: number; readonly here: number }> = [];
                for (const n of neighboursOf(file, measured)) {
                    if (!once.has(n)) once.set(n, await timedAlone(repo, n, 'here, a neighbour', say));
                    sample.push({ file: n, table: drawnSeconds(jobs, speed, factor, n, tree.get(n)!)!, here: once.get(n)! });
                }
                const own: number[] = [];
                for (let i = 0; i < ROUNDS; i++) own.push(await timedAlone(repo, file, 'here', say));
                const made = estimateOf(median(own), { neighbours: sample });
                seconds = made.seconds;
                from = `its time alone here, ${round(median(own))} s, the median of ${ROUNDS}, x${made.ratio.toFixed(3)}: the median, the table's over here, of ${sample.length} `
                    + `files the runs measured at their code, its neighbours by name (${sample.map((n) => `${n.file} ${n.table}/${round(n.here)}`).join(', ')}), each timed once, on ${machine}`;
            }
            table = withEstimates(table, tree, { source: sourceName(), date, from, files: { [file]: seconds } });
            write();
            say(`timed ${file}: ${seconds} s, in ${((performance.now() - started) / 1000).toFixed(0)} s`);
        }
    } finally {
        if (timing === undefined) delete process.env[TIMING_VARIABLE];
        else process.env[TIMING_VARIABLE] = timing;
        rmSync(join(atMain, 'node_modules'), { force: true });
        spawnSync('git', ['-C', repo, 'worktree', 'remove', '--force', atMain]);
    }
    return table;
}

/**
 * Appends to `repo`'s runs' data a run's jobs (`add`): its accounts, the tests-report artifacts under `accounts`, and its jobs of every
 * attempt as `jobsFile` holds the API's listing, one page or every page gathered. The lines it wrote, by their count.
 */
export function addRun(repo: string, run: string, accounts: string, jobsFile: string): number {
    const listed = listedJobs(readFileSync(jobsFile, 'utf8'));
    const reports = readdirSync(accounts, { recursive: true }).map(String).filter((f) => f.endsWith('.json') && statSync(join(accounts, f)).isFile()).sort();
    const lines = runLines(readRuns(repo), run, reports.map((f) => [f, JSON.parse(readFileSync(join(accounts, f), 'utf8')) as Account] as const),
        listed, (commit, files) => codesAt(repo, commit, files));
    const held = readFileSync(join(repo, RUNS), 'utf8');
    writeFileSync(join(repo, RUNS), `${held}${lines.join('\n')}\n`);
    return lines.length;
}

// Run as a script, not when imported, compared as real paths (../script.ts). `draw` writes durations.json from the runs' data and the tree;
// `time [<main>]` gives each file the draw refuses an estimate against main (origin/main where none is named), then draws; `add <run> <its
// accounts' directory> <its jobs' JSON>` appends a run's jobs: its tests-report artifacts and its jobs of every attempt as the API lists them.
if (invokedAsScript(import.meta.filename)) {
    const repo = join(import.meta.dirname, '../..');
    const [command, ...args] = process.argv.slice(2);
    if (command === 'draw' || (command === 'time' && args.length <= 1)) {
        const committed = command === 'draw' ? readDurations(repo) : await timeUntimed(repo, args[0] ?? 'origin/main');
        const table = drawTable(readRuns(repo), treeCodes(repo), committed);
        writeFileSync(join(repo, DURATIONS), tableText(table));
        process.stdout.write(`wrote ${DURATIONS}: ${table.seconds.size} files, ${[...table.sourceOf.values()].filter((s) => s === RUNNER_SOURCE).length} drawn from the runs\n`);
    } else if (command === 'add' && args.length === 3) {
        const [run, accounts, jobsFile] = args as [string, string, string];
        process.stdout.write(`added run ${run}: ${addRun(repo, run, accounts, jobsFile)} jobs\n`);
    } else {
        process.stderr.write('usage: table.ts draw | table.ts time [<main>] | table.ts add <run> <its accounts\' directory> <its jobs\' JSON>\n');
        process.exit(2);
    }
}
