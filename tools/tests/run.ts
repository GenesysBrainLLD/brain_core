// The test files of a run through Node's runner: a shard's files or every one (GENESYSBRAIN_CI_SHARD, tools/tests/shards.ts; `python`, the
// Python SDK's suites, where GENESYSBRAIN_PYTHON names their interpreter), GENESYSBRAIN_TEST_CONCURRENCY files at once, each stopped with
// the run's process group FILE_BOUND_S after its start, red and named: a file that never ends would hold the job to its limit, and
// --test-timeout bounds a test, not a file. A stopped run's account holds what was read when it stopped; what is left in the group when
// node --test ends is killed and named; node --test and every file run with no proxy in their environment and NODE_OPTIONS the
// confinement's preload alone (tools/tests/confinement.ts), each process marked (PROCESS_MARK). Every file must start and end once, run a
// test of its own and complete every test it queued, and the tests it reports must add up to the run's, else the run is red; the account
// goes to GENESYSBRAIN_TEST_REPORT, which tools/tests/summary.ts reads. Each rule's lesson: tools/tests/run.test.ts.

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { invokedAsScript } from '../script.ts';
import { PRELOAD_ARGUMENT, scrubbed } from './confinement.ts';
import { testFiles } from './files.ts';
import { madeBy, type Made } from './made.ts';
import { outsideTheGroup } from './processes.ts';
import { PYTHON_FILES, PYTHON_PART, SHARD_VARIABLE, parseShard, partition, readDurations } from './shards.ts';

/**
 * Past every test's own bound, so that a test that waits is named by its own first; and 2.7 times the slowest file the
 * remote runner measured, one at a time, on the slowest machine seen.
 */
export const FILE_BOUND_S = 360;
/**
 * Every test runs under a bound, its own or this one: a wait with no end is a red, not a stall, since Node's runner keeps a file's
 * process alive as long as a test is pending. A test's own bound, where it has one, is shorter, and lets the file end with what it holds.
 */
export const TEST_TIMEOUT_MS = 300_000;
const REPORTER = join(import.meta.dirname, 'reporter.ts');
/**
 * From SIGTERM to SIGKILL: the backstop for a node --test that does not exit on SIGTERM. Node 24 exits on it at once,
 * naming the files it interrupted, and the group is killed when it has.
 */
const GRACE_MS = 5_000;
const TICK_MS = 250;
/** How long what a test started may outlive node --test, ending on its own, before it is named and killed. */
const LINGER_MS = 2_000;
/** How long ps may take to name what is left: past it, what is left is said unnamed and killed all the same. */
const PS_MS = 5_000;
/**
 * Set in the environment of node --test, so that every process of the tests carries it unless one is started with an
 * environment of its own: the remote's net reads it (.github/workflows/ci.yml, "no process of the tests left").
 */
export const PROCESS_MARK = 'GENESYSBRAIN_TEST_PROCESS';
// Node gives a process 2 GB of heap on a machine under 15 GB, the indexer's suites hold the whole tree in theirs, and the runner runs
// one file at a time: each file's process is given 4 GB on node --test's command line, whence it reaches it, NODE_OPTIONS untouched.
// At 3 GB one of those suites ran out of it on the runner (tools/indexer/testing/usageSandboxRefusals.test.ts).
export const HEAP_ARGUMENT = '--max-old-space-size=4096';
/**
 * The test files that hold the tree: the indexer's suites index a copy of it in their process, some 2.5 GB each once
 * collected and a gigabyte more before, and tools/script.test.ts runs its generator as a child. A run takes them first,
 * TREE_AT_ONCE at once at most, then the rest.
 */
export const TREE_FILES: readonly string[] = Object.freeze([
    'tools/indexer/driftChanged.test.ts', 'tools/indexer/driftCheck.test.ts', 'tools/indexer/driftCheckAsIs.test.ts',
    'tools/indexer/driftCheckCurrent.test.ts', 'tools/indexer/driftCheckRefusals.test.ts', 'tools/indexer/driftCheckStaleAlone.test.ts',
    'tools/indexer/driftCheckStaleWhole.test.ts', 'tools/indexer/driftFresh.test.ts', 'tools/indexer/driftInvariants.test.ts',
    'tools/indexer/driftInvariantsFuture.test.ts', 'tools/indexer/driftInvariantsTable.test.ts', 'tools/indexer/driftMissing.test.ts',
    'tools/indexer/driftMissingRegenerated.test.ts', 'tools/indexer/driftUnreadable.test.ts', 'tools/indexer/driftUnreadableDrift.test.ts',
    'tools/indexer/driftVerify.test.ts', 'tools/indexer/driftVerifyCurrent.test.ts', 'tools/indexer/driftVerifyStale.test.ts',
    'tools/indexer/symbols.test.ts', 'tools/indexer/testing/usageSandbox.test.ts', 'tools/indexer/testing/usageSandboxAugmentation.test.ts',
    'tools/indexer/testing/usageSandboxAugmentationImported.test.ts', 'tools/indexer/testing/usageSandboxAugmentationWritten.test.ts',
    'tools/indexer/testing/usageSandboxCase.test.ts', 'tools/indexer/testing/usageSandboxRefusals.test.ts',
    'tools/indexer/usageMaskedDoor.test.ts', 'tools/indexer/usageMaskedReachBetween.test.ts',
    'tools/indexer/usageMaskedReachReexport.test.ts', 'tools/indexer/usageSearchEdgeDoors.test.ts',
    'tools/indexer/usageSearchReadDoors.test.ts', 'tools/script.test.ts',
]);
/** Two, each with a child beside it, hold 14 GB of a machine's 24, and three 21: fourteen at once need more, and slow a child of 11 s past 120. */
export const TREE_AT_ONCE = 2;
/** How many of the files that hold the tree run at once, under a run's `concurrency` or Node's default. */
export const treeAtOnce = (concurrency: number | null): number => Math.min(concurrency ?? Math.max(1, availableParallelism() - 1), TREE_AT_ONCE);

export type Counts = { tests: number; pass: number; fail: number; cancelled: number; skipped: number; todo: number };

/**
 * A file that ended: its time; whether it passed, the runner's own test of it and every test Node counted for it; and
 * the tests Node counted for it.
 */
export type Ended = { readonly file: string; readonly ms: number; readonly passed: boolean; readonly counts: Counts };

export type Report = {
    readonly shard: string;
    /** Who made the account: tools/tests/summary.ts takes none but its own run's, so that one left by another is read as none. */
    readonly made: Made;
    /** The CPU the run ran on: the remote's runners are of three generations, and a file's time is its machine's. */
    readonly machine: string;
    readonly files: readonly string[];
    readonly ended: readonly Ended[];
    /** Files that started and had not ended when the run was stopped, or, in a run not stopped, never ended. */
    readonly interrupted: readonly string[];
    /** Files not started when the run was stopped, or, in a run not stopped, never started. */
    readonly notRun: readonly string[];
    /** The file the run was stopped on: it outlived the bound, or a test of it was reported before it started. */
    readonly stopped:
        | { readonly file: string; readonly why: 'bound'; readonly boundS: number }
        | { readonly file: string; readonly why: 'unseen' }
        | null;
    /** Node's own count of the run, from its last summary; null when the run was stopped before one. */
    readonly totals: Counts | null;
    /** The events read after the run was stopped, which the account leaves out (above); none in a run not stopped. */
    readonly uncounted: number;
    readonly exit: number;
    readonly problems: readonly string[];
};

type Event =
    | { ev: 'start'; file: string }
    | { ev: 'end'; file: string; ms?: number; passed?: boolean }
    /** A test `file` queued, by its identity in the file's process and its name. */
    | { ev: 'queued'; file: string; id: string; name?: string }
    /**
     * A test Node counted for `file`, by its identity; `runner` when it is the runner's own test of the file, not one
     * inside it.
     */
    | { ev: 'test'; file: string; kind: string; runner: boolean; id?: string }
    /** Node's summary of `file`, which its process sends when it runs to its end. */
    | { ev: 'summed'; file: string }
    | { ev: 'total'; counts: Record<string, number>; ms?: number };

const COUNTED = ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'] as const;
const ZERO: Counts = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 };

function counts(raw: Record<string, number>): Counts {
    return { tests: raw.tests, pass: raw.passed, fail: raw.failed, cancelled: raw.cancelled, skipped: raw.skipped, todo: raw.todo };
}

function add(a: Counts, b: Counts): Counts {
    return Object.fromEntries(COUNTED.map((k) => [k, a[k] + b[k]])) as Counts;
}

/**
 * The kinds tools/tests/reporter.ts writes: what one adds to its file's counts, a suite nothing, as Node counts suites
 * apart; whether it fails its file; and whether it is a test of the file's own, one of which a file must run to pass:
 * any test, and a suite skipped or a todo on purpose, but not an ordinary suite, which only holds tests.
 */
const KINDS: Readonly<Record<string, { adds: Counts | null; fails: boolean; own: boolean }>> = {
    pass: { adds: { ...ZERO, tests: 1, pass: 1 }, fails: false, own: true },
    fail: { adds: { ...ZERO, tests: 1, fail: 1 }, fails: true, own: true },
    cancelled: { adds: { ...ZERO, tests: 1, cancelled: 1 }, fails: true, own: true },
    skipped: { adds: { ...ZERO, tests: 1, skipped: 1 }, fails: false, own: true },
    todo: { adds: { ...ZERO, tests: 1, todo: 1 }, fails: false, own: true },
    suite: { adds: null, fails: false, own: false },
    'suite-skipped': { adds: null, fails: false, own: true },
    'suite-todo': { adds: null, fails: false, own: true },
    'suite-failed': { adds: null, fails: true, own: false },
};

/** The names of the tests `queued` holds that `reported` does not, in the order they were queued, by identity. */
function unfinished(queued: readonly { id: string; name?: string }[], reported: ReadonlyMap<string, number>): string[] {
    const left = new Map(reported);
    const lost: string[] = [];
    for (const { id, name } of queued) {
        const n = left.get(id) ?? 0;
        if (n > 0) left.set(id, n - 1);
        else lost.push(JSON.stringify(name ?? id));
    }
    return lost;
}

/**
 * The account of a run from its events: what ended, what was cut short, what never ran, and every way the events
 * fail to add up. Pure; `stopped` is the file the run was stopped on, if it was, and `read` how many of the events had
 * been read then: those after are the stop's doing, left out and counted (above).
 */
export function account(files: readonly string[], all: readonly Event[], stopped: string | null, read = all.length): {
    ended: Ended[]; interrupted: string[]; notRun: string[]; totals: Counts | null; problems: string[]; uncounted: number;
} {
    const events = all.slice(0, read);
    const given = new Set(files);
    const started = new Map<string, number>();
    const ends = new Map<string, Extract<Event, { ev: 'end' }>>();
    const tallies = new Map<string, Counts>();
    // The files that ran a test of their own, and those where a test, a suite among them, failed.
    const ranTests = new Set<string>();
    const failing = new Set<string>();
    // Each file's queued tests, in order, and how many times each identity was reported inside it.
    const queued = new Map<string, { id: string; name?: string }[]>();
    const reported = new Map<string, Map<string, number>>();
    // The files whose process ran to its end.
    const summed = new Set<string>();
    const foreign = new Set<string>();
    const early = new Set<string>();
    let totals: Counts | null = null;
    const problems: string[] = [];
    for (const e of events) {
        if (e.ev === 'total') { totals = counts(e.counts); continue; }
        if (!given.has(e.file)) {
            if (!foreign.has(e.file)) problems.push(`${e.file} ran, and it is not one of this run's files`);
            foreign.add(e.file);
            continue;
        }
        if (e.ev === 'start') {
            started.set(e.file, (started.get(e.file) ?? 0) + 1);
            if (started.get(e.file) === 2) problems.push(`${e.file} started twice`);
        } else if (e.ev === 'end') {
            if (!started.has(e.file)) problems.push(`${e.file} ended without starting`);
            if (ends.has(e.file)) problems.push(`${e.file} ended twice`);
            ends.set(e.file, e);
        } else if (e.ev === 'summed') {
            summed.add(e.file);
        } else {
            if (!started.has(e.file) && !early.has(e.file)) {
                early.add(e.file);
                problems.push(`${e.file} reported a test before it started: the reporter does not see the files start`);
            }
            if (e.ev === 'queued') {
                const list = queued.get(e.file) ?? [];
                list.push({ id: e.id, name: e.name });
                queued.set(e.file, list);
                continue;
            }
            const kind = KINDS[e.kind];
            if (kind === undefined) { problems.push(`${e.file} reported a test of an unknown kind, ${e.kind}`); continue; }
            if (kind.adds !== null) tallies.set(e.file, add(tallies.get(e.file) ?? ZERO, kind.adds));
            // The runner's own test of a file is not one queued inside it, whose identity it may share.
            if (!e.runner && kind.own) ranTests.add(e.file);
            if (!e.runner && e.id !== undefined) {
                const ids = reported.get(e.file) ?? new Map<string, number>();
                reported.set(e.file, ids.set(e.id, (ids.get(e.id) ?? 0) + 1));
            }
            if (kind.fails) failing.add(e.file);
        }
    }
    const ended = [...ends.values()].map((e) => ({
        file: e.file, ms: e.ms ?? 0, passed: e.passed === true && !failing.has(e.file), counts: tallies.get(e.file) ?? ZERO,
    }));
    const interrupted = files.filter((f) => started.has(f) && !ends.has(f));
    const notRun = files.filter((f) => !started.has(f));
    if (stopped === null) {
        for (const f of interrupted) problems.push(`${f} started and never ended, and the run was not stopped`);
        for (const f of notRun) problems.push(`${f} never started`);
        for (const e of ended) {
            const lost = unfinished(queued.get(e.file) ?? [], reported.get(e.file) ?? new Map());
            if (lost.length > 0) {
                problems.push(`${e.file} ended with ${lost.length} queued test(s) that never completed, and Node counts none of them: `
                    + `${lost.join(', ')}`);
            }
            if (e.passed && !ranTests.has(e.file)) {
                problems.push(`${e.file} passed and ran no test: it registered none, or only suites that hold none, or ended before its tests reported`);
            } else if (e.passed && lost.length === 0 && !summed.has(e.file)) {
                problems.push(`${e.file} passed, and its process sent no summary of it: Node's harness did not reach its end -- a `
                    + 'process.exit(), a kill, its beforeExit listener removed --, and a test it declared after its last report is counted by nobody');
            }
        }
        if (totals === null) {
            problems.push('the run gave no count of its own');
        } else {
            const sum = ended.reduce((s, e) => add(s, e.counts), ZERO);
            for (const k of COUNTED) {
                if (sum[k] !== totals[k]) problems.push(`the files' ${k} add up to ${sum[k]}, the run's ${k} is ${totals[k]}`);
            }
        }
    }
    return { ended, interrupted, notRun, totals, problems, uncounted: all.length - events.length };
}

function machine(): string {
    return cpus()[0]?.model.trim() ?? 'unknown';
}

/** Whether a process is in `group`: an empty group answers no signal. */
function inhabited(group: number): boolean {
    try {
        process.kill(-group, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

/**
 * The processes in `group` once its leader, node --test, has ended, given LINGER_MS to end on their own: each by its
 * pid and command line, as ps lists them; and if ps names none in a group still inhabited, that said instead.
 */
async function leftIn(group: number): Promise<string[]> {
    for (const until = performance.now() + LINGER_MS; performance.now() < until; await new Promise((r) => setTimeout(r, 50))) {
        if (!inhabited(group)) return [];
    }
    const ps = spawnSync('ps', ['-A', '-o', 'pid=,pgid=,command='], { encoding: 'utf8', timeout: PS_MS });
    const named = (ps.stdout ?? '').split('\n').map((line) => line.trim().split(/\s+/)).filter(([, pgid]) => Number(pgid) === group)
        .map(([pid, , ...command]) => `${pid} ${command.join(' ')}`);
    return named.length > 0 || !inhabited(group) ? named : [`what is in group ${group}, which ps did not name (${ps.error?.message ?? `exit ${ps.status}`})`];
}

/** No commit, no run, no attempt: an account made by nobody the summary can name. */
const NOBODY: Made = { commit: null, run: null, attempt: null };

/** The run's options, read from the environment by main(). */
export type RunOptions = {
    readonly cwd: string;
    readonly files: readonly string[];
    readonly shard: string;
    readonly concurrency: number | null;
    readonly boundS: number;
    /** Who makes the account; nobody when not given. */
    readonly made?: Made;
    /** The reporter's module: tools/tests/reporter.ts, unless a test gives one that misses what Node reports. */
    readonly reporter?: string;
    /** The files of `files` that hold the tree (TREE_FILES): run first, treeAtOnce() at once, and the rest after them. */
    readonly tree?: readonly string[];
    /** Modules that each file's process preloads after the tests' guard, by their paths: what watches a run from outside its suites. */
    readonly preloads?: readonly string[];
};

/**
 * Runs `files` (paths relative to `cwd`) through node --test in a process group of its own, watches each file
 * against the bound, and returns the run's account. Output goes where this process's goes.
 */
export async function runFiles(options: RunOptions): Promise<Report> {
    const { files, tree = [], concurrency } = options;
    const first = files.filter((f) => tree.includes(f));
    if (first.length === 0) return (await runPass(options)).report;
    const rest = files.filter((f) => !tree.includes(f));
    const one = await runPass({ ...options, files: first, concurrency: treeAtOnce(concurrency) });
    // A pass stopped or signalled is the run's end, as it is a run's: the rest is not started.
    const two = one.report.stopped !== null || one.signalled ? notStarted(options, rest) : (await runPass({ ...options, files: rest })).report;
    return joined(one.report, two);
}

/** The account of `files` never started. */
function notStarted(options: RunOptions, files: readonly string[]): Report {
    const { shard, made = NOBODY } = options;
    return { shard, made, machine: machine(), files, ended: [], interrupted: [], notRun: files, stopped: null, totals: null, uncounted: 0, exit: 0, problems: [] };
}

/** Two passes one after the other as one run: the counts of each pass that started a file, null where one gave none. */
function joined(a: Report, b: Report): Report {
    const started = [a, b].filter((r) => r.notRun.length < r.files.length);
    const totals = started.some((r) => r.totals === null) ? null : started.reduce((sum, r) => add(sum, r.totals ?? ZERO), ZERO);
    return {
        shard: a.shard, made: a.made, machine: a.machine, files: [...a.files, ...b.files], ended: [...a.ended, ...b.ended],
        interrupted: [...a.interrupted, ...b.interrupted], notRun: [...a.notRun, ...b.notRun], stopped: a.stopped ?? b.stopped, totals,
        uncounted: a.uncounted + b.uncounted, exit: a.exit !== 0 ? a.exit : b.exit, problems: [...a.problems, ...b.problems],
    };
}

/** One node --test over `files`: runFiles' account of it, and whether a signal to this process ended it. */
async function runPass(options: RunOptions): Promise<{ report: Report; signalled: boolean }> {
    const { cwd, files, shard, concurrency, boundS, made = NOBODY, reporter = REPORTER, preloads = [] } = options;
    if (files.length === 0) {
        return { report: { shard, made, machine: machine(), files, ended: [], interrupted: [], notRun: [], stopped: null, totals: null, uncounted: 0, exit: 0, problems: [] }, signalled: false };
    }
    const dir = mkdtempSync(join(tmpdir(), 'genesysbrain-tests-'));
    const eventsPath = join(dir, 'events.jsonl');
    writeFileSync(eventsPath, '');
    const args = [PRELOAD_ARGUMENT, ...preloads.map((module) => `--require=${module}`), HEAP_ARGUMENT, '--test', `--test-timeout=${TEST_TIMEOUT_MS}`,
        ...(concurrency === null ? [] : [`--test-concurrency=${concurrency}`]),
        '--test-reporter=spec', '--test-reporter-destination=stdout',
        `--test-reporter=${reporter}`, `--test-reporter-destination=${eventsPath}`, ...files];
    // What a run hands on (above): the environment scrubbed, and the preload on the command line as well.
    const env = { ...scrubbed(process.env), [PROCESS_MARK]: String(process.pid) };
    const child = spawn(process.execPath, args, { cwd, stdio: 'inherit', detached: true, env });
    const group = child.pid as number;
    const signalGroup = (signal: NodeJS.Signals): void => {
        try { process.kill(-group, signal); } catch { /* the group has ended */ }
    };

    const events: Event[] = [];
    const open = new Map<string, number>();
    const seen = new Set<string>();
    // The first file that reported a test before it started, if one did: the bound cannot see the files (above).
    let blind: string | null = null;
    const fd = openSync(eventsPath, 'r');
    let position = 0;
    let pending = '';
    const read = (): void => {
        const buffer = Buffer.alloc(1 << 16);
        for (let n = readSync(fd, buffer, 0, buffer.length, position); n > 0; n = readSync(fd, buffer, 0, buffer.length, position)) {
            position += n;
            pending += buffer.toString('utf8', 0, n);
        }
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines.filter(Boolean)) {
            const event = JSON.parse(line) as Event;
            if (event.ev !== 'total') event.file = relative(cwd, event.file).split(sep).join('/');
            events.push(event);
            if (event.ev === 'start') {
                seen.add(event.file);
                open.set(event.file, performance.now());
            }
            if (event.ev === 'end') open.delete(event.file);
            if ((event.ev === 'test' || event.ev === 'queued') && !seen.has(event.file)) blind ??= event.file;
        }
    };

    let stopped: Report['stopped'] = null;
    let kill: NodeJS.Timeout | undefined;
    // How many events had been read when the run was stopped: the account counts those alone (above).
    let atStop: number | null = null;
    const stop = (on: NonNullable<Report['stopped']>, message: string): void => {
        stopped = on;
        atStop = events.length;
        process.stderr.write(message);
        signalGroup('SIGTERM');
        kill = setTimeout(() => signalGroup('SIGKILL'), GRACE_MS);
    };
    const tick = setInterval(() => {
        read();
        if (stopped !== null) return;
        if (blind !== null) {
            stop({ file: blind, why: 'unseen' }, `\ntests: ${blind} reported a test before it started: tools/tests/reporter.ts `
                + `does not see the files start, so no file can be bounded, and the run is stopped and fails.\n`);
            return;
        }
        const now = performance.now();
        const over = [...open].find(([, since]) => now - since > boundS * 1000);
        if (over === undefined) return;
        const file = over[0];
        stop({ file, why: 'bound', boundS }, `\ntests: ${file} has not ended ${boundS} s after it started, so the run is stopped `
            + `and fails (the bound per file, tools/tests/run.ts). Still running with it: `
            + `${[...open.keys()].filter((f) => f !== file).join(', ') || 'no other file'}.\n`
            + `tests: a file stopped leaves its scratch database, if it holds one, and the next run refuses the cluster by `
            + `that name until it is dropped (services/core/src/repositories/testing/scratchDatabase.ts).\n`);
    }, TICK_MS);
    // A signal to this process is passed to the run's group, which is not in the terminal's: a developer's Ctrl-C ends
    // the run. The group is killed after node --test exits, as after a stop, so a file deaf to the signal
    // does not outlive the run.
    let signalled = false;
    const forward = (signal: NodeJS.Signals) => () => {
        signalled = true;
        signalGroup(signal);
    };
    const handlers = (['SIGINT', 'SIGTERM', 'SIGHUP'] as const).map((s) => [s, forward(s)] as const);
    for (const [s, h] of handlers) process.on(s, h);

    const exit = await new Promise<number>((resolve) => {
        // A signal's death, which gives no code, is a failure.
        child.on('exit', (code) => resolve(code ?? 1));
    });
    clearInterval(tick);
    clearTimeout(kill);
    // What is left of the group once node --test has ended is ended with it, whatever ended the run. After a stop or a
    // signal that is expected; after a run that ended by itself it is a process a test started and let go of, alive in
    // the group with no test to end it (measured: an unref'd child outlived a green run), and the run is red.
    let left: string[] = [];
    try {
        if (stopped === null && !signalled) left = await leftIn(group);
    } finally {
        signalGroup('SIGKILL');
        // A signal while what is left is named is passed on, not this process's end: the group is killed first.
        for (const [s, h] of handlers) process.off(s, h);
    }
    read();
    closeSync(fd);
    rmSync(dir, { recursive: true, force: true });
    // Set by the tick, which TypeScript's narrowing does not follow.
    const cut = stopped as Report['stopped'];
    const accounted = account(files, events, cut?.file ?? null, (atStop as number | null) ?? events.length);
    if (left.length > 0) {
        accounted.problems.push(`${left.length} process(es) a test started outlived node --test in the run's process group, and were killed: ${left.join('; ')}`);
    }
    // A run signalled is red, though node --test had ended green: the signal came while what was left was named.
    const failed = cut !== null || accounted.problems.length > 0 || exit !== 0 || signalled;
    return { report: { shard, made, machine: machine(), files, ...accounted, stopped: cut, exit: failed ? (exit === 0 ? 1 : exit) : 0 }, signalled };
}

/** The positive number a variable gives, null where it gives none; anything else is refused by the variable's name. */
export function positive(name: string, text: string | undefined, integer: boolean): number | null {
    if (text === undefined || text === '') return null;
    const n = Number(text);
    if (!Number.isFinite(n) || n <= 0 || (integer && !Number.isInteger(n))) {
        throw new Error(`${name}=${JSON.stringify(text)}: expected a positive ${integer ? 'integer' : 'number'}`);
    }
    return n;
}

/** What a run takes, from the disk and the environment; throws, saying why, a line each, on what it refuses. */
function plan(repo: string, env: NodeJS.ProcessEnv): { all: string[]; files: string[]; shard: string; boundS: number; concurrency: number | null } {
    const all = testFiles(repo);
    // Every test file, whatever the shard, so that each shard refuses as the whole run would.
    const outside = outsideTheGroup(repo, all);
    if (outside.length > 0) throw new Error(outside.join('\n'));
    let files = all;
    let shard = 'all';
    const shardText = env[SHARD_VARIABLE];
    if (shardText === PYTHON_PART) {
        // The Python SDK's suites, where an interpreter is named: a part that skipped them for want of one would be green of nothing.
        if ((env.GENESYSBRAIN_PYTHON ?? '') === '') throw new Error(`${SHARD_VARIABLE}=${JSON.stringify(PYTHON_PART)} runs the Python SDK's suites, and GENESYSBRAIN_PYTHON names no interpreter`);
        const missing = PYTHON_FILES.filter((file) => !all.includes(file));
        if (missing.length > 0) throw new Error(`${SHARD_VARIABLE}=${JSON.stringify(PYTHON_PART)}: ${missing.join(', ')} is no test file here`);
        files = [...PYTHON_FILES];
        shard = PYTHON_PART;
    } else if (shardText !== undefined && shardText !== '') {
        const { index, count } = parseShard(shardText);
        files = partition(all, readDurations(repo).seconds, count)[index - 1];
        shard = `${index}/${count}`;
    }
    const boundS = positive('GENESYSBRAIN_TEST_FILE_BOUND_S', env.GENESYSBRAIN_TEST_FILE_BOUND_S, false) ?? FILE_BOUND_S;
    const concurrency = positive('GENESYSBRAIN_TEST_CONCURRENCY', env.GENESYSBRAIN_TEST_CONCURRENCY, true);
    return { all, files, shard, boundS, concurrency };
}

/** The run tools/run-tests asks for, over the repository `repo`, from the environment; its exit code. */
export async function main(repo: string, env: NodeJS.ProcessEnv): Promise<number> {
    // An account an earlier run left goes first, so that a run that ends without writing its own leaves none to read.
    if (env.GENESYSBRAIN_TEST_REPORT) rmSync(env.GENESYSBRAIN_TEST_REPORT, { force: true });
    let planned: ReturnType<typeof plan>;
    try {
        planned = plan(repo, env);
    } catch (error) {
        // Anything named like a test file that is not a file, a test that starts a process outside the run's group, or a
        // shard, a concurrency or a bound that names nothing: refused before any test runs, with what was found or given.
        for (const line of (error as Error).message.split('\n')) process.stderr.write(`run-tests: ${line}\n`);
        return 2;
    }
    const { all, files, shard, boundS, concurrency } = planned;
    if (all.length === 0) {
        process.stderr.write('run-tests: no test files found\n');
        return 1;
    }
    const tree = files.filter((f) => TREE_FILES.includes(f));
    const report = await runFiles({ cwd: repo, files, shard, concurrency, boundS, made: madeBy(repo, env), tree });
    if (env.GENESYSBRAIN_TEST_REPORT) writeFileSync(env.GENESYSBRAIN_TEST_REPORT, `${JSON.stringify(report, null, 1)}\n`);
    const slowest = [...report.ended].sort((a, b) => b.ms - a.ms)[0];
    const tests = report.totals === null ? 'no count' : `${report.totals.tests} tests`;
    process.stdout.write(`\ntests: shard ${shard}, ${files.length} of ${all.length} files, ${tests}`
        + `${slowest === undefined ? '' : `; the slowest file ${(slowest.ms / 1000).toFixed(1)} s, ${slowest.file}`}`
        + `; ${tree.length === 0 ? '' : `the ${tree.length} that hold the tree first, ${treeAtOnce(concurrency)} at once, then `}`
        + `${concurrency ?? 'Node\'s default number of'} file(s) at once, each bounded at ${boundS} s\n`);
    for (const p of report.problems) process.stderr.write(`tests: ${p}\n`);
    if (report.notRun.length > 0) process.stderr.write(`tests: not run, the run stopped first: ${report.notRun.length} file(s)\n`);
    return report.exit;
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    process.exitCode = await main(join(import.meta.dirname, '../..'), process.env);
}
