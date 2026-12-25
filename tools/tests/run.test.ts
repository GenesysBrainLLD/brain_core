// A run of the test files ends, each file under a bound, and what runs is accounted for: tools/tests/run.ts, run here
// on files this suite writes.
//
// --test-timeout bounds a test and not a file: a file whose tests pass and which leaves a handle going holds the run,
// and the job with it, to the job's limit, and names no file. The runner watches each file from outside node --test,
// stops the run on the first one that outlives the bound, and accounts for every file. Each case is a test of its own,
// on account() alone, on runFiles() end to end over fixtures under no scanned root, which no real run takes, or on the
// script's refusals. Every run is under a cap, and a run the cap ends is red: the bound and the fixtures' own timers
// are the subject, and nothing here waits on the clock for a condition.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { PRELOAD_ARGUMENT, PRELOAD_OPTION } from './confinement.ts';
import { testFiles } from './files.ts';
import { DETACHED } from './processes.ts';
import { HEAP_ARGUMENT, TREE_AT_ONCE, account, type Report } from './run.ts';
import { ranToItsEnd } from '../indexer/testing/child.ts';
import { SHARD_VARIABLE, partition, readDurations } from './shards.ts';
import { verdict } from './summary.ts';

const REPO = join(import.meta.dirname, '../..');
const RUN = join(import.meta.dirname, 'run.ts');

type Event = Parameters<typeof account>[1][number];

const A = 'a.test.ts';
const B = 'b.test.ts';
const C = 'c.test.ts';

/** Node's counts as its last test:summary carries them: `tests` tests, passed but for those named. */
function raw(tests: number, other: { failed?: number; cancelled?: number; skipped?: number; todo?: number } = {}): Record<string, number> {
    const { failed = 0, cancelled = 0, skipped = 0, todo = 0 } = other;
    return { tests, passed: tests - failed - cancelled - skipped - todo, failed, cancelled, skipped, todo, suites: 0, topLevel: tests };
}

const start = (file: string): Event => ({ ev: 'start', file });
const end = (file: string, passed = true): Event => ({ ev: 'end', file, ms: 10, passed });
const total = (counts: Record<string, number>): Event => ({ ev: 'total', counts, ms: 100 });
/** `n` tests Node counted inside `file`, each of `kind`. */
const tests = (file: string, n: number, kind = 'pass'): Event[] => Array.from({ length: n }, () => ({ ev: 'test', file, kind, runner: false }));
/** The runner's own test of `file`, which Node reports when the file failed on its own or ran no test of its own. */
const itself = (file: string, kind: 'pass' | 'fail', id?: string): Event => ({ ev: 'test', file, kind, runner: true, id });
/** The tests `file` queued, named, their identities 1, 2, ... in order, as Node's testId numbers them in its process. */
const queue = (file: string, ...names: string[]): Event[] => names.map((name, i) => ({ ev: 'queued', file, id: String(i + 1), name }));
/** A test of `file` reported, by its identity. */
const done = (file: string, id: string, kind = 'pass'): Event => ({ ev: 'test', file, kind, runner: false, id });
/** Node's summary of `file`, which its process sends when it runs to its end. */
const summed = (file: string): Event => ({ ev: 'summed', file });
/** What the account says of a file that passed and ran no test of its own. */
const noTest = (file: string): string =>
    `${file} passed and ran no test: it registered none, or only suites that hold none, or ended before its tests reported`;
/** What the account says of a file that passed, ran a test of its own, and whose process sent no summary of it. */
const cutShort = (file: string): string => `${file} passed, and its process sent no summary of it: Node's harness did not reach its end -- a `
    + 'process.exit(), a kill, its beforeExit listener removed --, and a test it declared after its last report is counted by nobody';
/** What the account says of a file that ended with tests it queued and never completed, named in the order queued. */
const unfinished = (file: string, ...names: string[]): string =>
    `${file} ended with ${names.length} queued test(s) that never completed, and Node counts none of them: ${names.map((n) => JSON.stringify(n)).join(', ')}`;

test('account: every file started and ended once, and the files\' counts add up to the run\'s: no problem', () => {
    const run = account([A, B], [
        start(A), start(B), ...tests(A, 2), summed(A), end(A), ...tests(B, 1), ...tests(B, 1, 'fail'), ...tests(B, 1, 'skipped'), summed(B), end(B, false),
        total(raw(5, { failed: 1, skipped: 1 })),
    ], null);
    assert.deepEqual(run.problems, []);
    assert.deepEqual([run.interrupted, run.notRun], [[], []]);
    assert.deepEqual(run.ended.map((e) => [e.file, e.passed, e.counts.tests]), [[A, true, 2], [B, false, 3]]);
    assert.deepEqual(run.totals, { tests: 5, pass: 3, fail: 1, cancelled: 0, skipped: 1, todo: 0 });
});

test('account: counts that do not add up are a problem for each count, naming it and both sums', () => {
    const run = account([A, B], [start(A), start(B), ...tests(A, 2), summed(A), end(A), ...tests(B, 1), summed(B), end(B), total(raw(4, { cancelled: 1 }))], null);
    assert.deepEqual(run.problems, [
        'the files\' tests add up to 3, the run\'s tests is 4',
        'the files\' cancelled add up to 0, the run\'s cancelled is 1',
    ]);
    const silent = account([A], [start(A), ...tests(A, 1), summed(A), end(A)], null);
    assert.deepEqual(silent.problems, ['the run gave no count of its own']);
});

test('account: in a run not stopped, a file never started and a file never ended are each a problem, by name', () => {
    const run = account([A, B, C], [start(A), ...tests(A, 1), summed(A), end(A), start(B), total(raw(1))], null);
    assert.deepEqual(run.interrupted, [B]);
    assert.deepEqual(run.notRun, [C]);
    assert.deepEqual(run.problems, [`${B} started and never ended, and the run was not stopped`, `${C} never started`]);
});

test('account: a file started twice, ended twice, or ended without starting is a problem, by name', () => {
    const run = account([A, B], [start(A), start(A), ...tests(A, 1), summed(A), end(A), end(A), end(B, false), total(raw(1))], null);
    assert.deepEqual(run.problems, [`${A} started twice`, `${A} ended twice`, `${B} ended without starting`, `${B} never started`]);
});

test('account: a test reported for a file that has not started is a problem, by name, once: the reporter does not see the files start', () => {
    const run = account([A], [...tests(A, 2), start(A), summed(A), end(A), total(raw(2))], null);
    assert.deepEqual(run.problems, [`${A} reported a test before it started: the reporter does not see the files start`]);
});

test('account: a file that is not one of the run\'s is a problem, by name, once, and its counts count for nothing', () => {
    const foreign = 'elsewhere.test.ts';
    const run = account([A], [start(A), start(foreign), ...tests(A, 1), summed(A), end(A), ...tests(foreign, 5), end(foreign), total(raw(1))], null);
    assert.deepEqual(run.problems, [`${foreign} ran, and it is not one of this run's files`]);
    assert.deepEqual(run.ended.map((e) => e.file), [A]);
});

test('account: a test of a kind the reporter does not write is a problem, by file and kind', () => {
    const run = account([A], [start(A), ...tests(A, 1), ...tests(A, 1, 'flaky'), summed(A), end(A), total(raw(1))], null);
    assert.deepEqual(run.problems, [`${A} reported a test of an unknown kind, flaky`]);
});

test('account: a file\'s own failure, a failing hook and a failing suite are counted where Node reports them, and the file failed', () => {
    const run = account([A, B, C], [
        // A failed at import or after its tests: the runner's test of it, failed. B's top-level after hook failed: a
        // failure Node reports inside the file, its runner's test passed. C's suite failed: a suite, counted apart.
        start(A), start(B), start(C), ...tests(A, 1), itself(A, 'fail'), end(A, false), ...tests(B, 2), ...tests(B, 1, 'fail'), end(B, true),
        ...tests(C, 1), ...tests(C, 1, 'suite-failed'), end(C, false), total(raw(6, { failed: 2 })),
    ], null);
    assert.deepEqual(run.problems, []);
    assert.deepEqual(run.ended.map((e) => [e.file, e.passed, e.counts.tests, e.counts.fail]), [[A, false, 2, 1], [B, false, 3, 1], [C, false, 1, 0]]);
});

test('account: a file that passed and ran no test of its own is a problem, by name: it registered none, or ended before its tests reported', () => {
    const run = account([A, B], [start(A), start(B), ...tests(A, 1), summed(A), end(A), itself(B, 'pass'), end(B), total(raw(2))], null);
    assert.deepEqual(run.problems, [noTest(B)]);
    assert.deepEqual(run.ended.map((e) => [e.file, e.passed, e.counts.tests]), [[A, true, 1], [B, true, 1]]);
});

test('account: a file whose only tests are ordinary suites ran none of its own; a suite skipped or a todo on purpose is one', () => {
    // describe('empty group', () => {}) passes with no test. Node counts a suite apart.
    const run = account([A, B, C], [
        start(A), start(B), start(C), ...queue(A, 'outer', 'inner'), done(A, '2', 'suite'), done(A, '1', 'suite'), end(A),
        ...queue(B, 'skipped group'), done(B, '1', 'suite-skipped'), summed(B), end(B), ...queue(C, 'todo group'), done(C, '1', 'suite-todo'), summed(C), end(C),
        total(raw(0)),
    ], null);
    assert.deepEqual(run.problems, [noTest(A)]);
    assert.deepEqual(run.ended.map((e) => [e.file, e.passed, e.counts.tests]), [[A, true, 0], [B, true, 0], [C, true, 0]]);
});

test('account: every test a file queued was reported, by its identity: no problem; a test reported and never queued, a failing hook\'s, is none either', () => {
    const hook: Event = { ev: 'test', file: A, kind: 'fail', runner: false, id: `0:undefined:undefined:${A}` };
    const run = account([A], [start(A), ...queue(A, 'one', 'two'), done(A, '2'), done(A, '1'), hook, done(A, '3', 'cancelled'), end(A, false),
        total(raw(4, { failed: 1, cancelled: 1 }))], null);
    assert.deepEqual(run.problems, []);
    assert.deepEqual(run.ended.map((e) => [e.file, e.passed, e.counts]), [[A, false, { tests: 4, pass: 2, fail: 1, cancelled: 1, skipped: 0, todo: 0 }]]);
});

test('account: a test queued and never reported is a problem, by file and name in the order queued, the file passed or not: Node\'s count leaves it out', () => {
    // A file of three tests: the first completes, then the second ends the process; the second and third have been
    // queued. Node counts one test, passed. B is the same file exiting 1.
    const run = account([A, B], [
        start(A), start(B), ...queue(A, 'first', 'exits', 'lost'), done(A, '1'), end(A),
        ...queue(B, 'first', 'exits', 'lost'), done(B, '1'), itself(B, 'fail'), end(B, false), total(raw(3, { failed: 1 })),
    ], null);
    assert.deepEqual(run.problems, [unfinished(A, 'exits', 'lost'), unfinished(B, 'exits', 'lost')]);
    assert.deepEqual(run.ended.map((e) => [e.file, e.passed, e.counts.tests]), [[A, true, 1], [B, false, 2]]);
});

test('account: the runner\'s own test of a file completes no test queued inside it, whose identity it may share', () => {
    const run = account([A], [start(A), ...queue(A, 'first'), itself(A, 'fail', '1'), end(A, false), total(raw(1, { failed: 1 }))], null);
    assert.deepEqual(run.problems, [unfinished(A, 'first')]);
});

test('account: tests that share an identity, as Node\'s place and name where it gives no testId, are reconciled by count', () => {
    const twice: Event[] = [1, 2].map(() => ({ ev: 'queued', file: A, id: '0:2:21:case', name: 'case' }));
    const run = account([A], [start(A), ...twice, done(A, '0:2:21:case'), end(A), total(raw(1))], null);
    assert.deepEqual(run.problems, [unfinished(A, 'case')]);
    const both = account([A], [start(A), ...twice, done(A, '0:2:21:case'), done(A, '0:2:21:case'), summed(A), end(A), total(raw(2))], null);
    assert.deepEqual(both.problems, []);
});

test('account: a test queued by a file that has not started is the reporter not seeing the files start, by name, once', () => {
    const run = account([A], [...queue(A, 'one'), start(A), done(A, '1'), summed(A), end(A), total(raw(1))], null);
    assert.deepEqual(run.problems, [`${A} reported a test before it started: the reporter does not see the files start`]);
});

test('account: a file that passed and ran a test of its own must have run to its end, its summary sent: one cut short is a problem, by name, once', () => {
    // A's process ended after its first test reported, before it queued another: nothing queued is lost, and no summary
    // came. B ran to its end. C failed, and is red for that. D lost tests it had queued, which says it already.
    const run = account([A, B, C, 'd.test.ts'], [
        start(A), start(B), start(C), start('d.test.ts'), ...queue(A, 'first'), done(A, '1'), end(A), ...queue(B, 'first'), done(B, '1'), summed(B), end(B),
        ...queue(C, 'first'), done(C, '1', 'fail'), end(C, false), ...queue('d.test.ts', 'first', 'exits'), done('d.test.ts', '1'), end('d.test.ts'),
        total(raw(4, { failed: 1 })),
    ], null);
    assert.deepEqual(run.problems, [cutShort(A), unfinished('d.test.ts', 'exits')]);
    assert.deepEqual(account([A, B], [start(A), ...queue(A, 'first'), done(A, '1'), end(A), start(B)], B).problems, [], 'a run the bound stopped');
});

test('account: no queue is read of a file cut short, nor in a run the bound stopped: what the stop says is the problem', () => {
    const events = [start(A), ...queue(A, 'one'), done(A, '1'), summed(A), end(A), start(B), ...queue(B, 'cut short')];
    assert.deepEqual(account([A, B], events, B).problems, []);
    assert.deepEqual(account([A, B], [...events, total(raw(1))], null).problems, [`${B} started and never ended, and the run was not stopped`]);
});

test('account: a run the bound stopped checks no count, and lists the file it cut short and the files it never started', () => {
    const events = [start(A), ...tests(A, 1), end(A), start(B)];
    for (const run of [account([A, B, C], events, B), account([A, B, C], [...events, total(raw(7))], B)]) {
        assert.deepEqual(run.problems, []);
        assert.deepEqual(run.ended.map((e) => e.file), [A]);
        assert.deepEqual(run.interrupted, [B]);
        assert.deepEqual(run.notRun, [C]);
    }
});

test('account: a run stopped is the account of the events read when it stopped, those after left out and counted: what node --test reports of a file the stop killed', () => {
    // node --test, seeing B's process die of the stop's SIGTERM before its own handler is done, ended B's test failed
    // and started C (tools/tests/run.ts, "WHAT A STOP CUTS SHORT"): neither line is B's or C's own doing.
    const read = [start(A), ...tests(A, 1), summed(A), end(A), start(B), ...tests(B, 1)];
    const after = [end(B, false), start(C)];
    const run = account([A, B, C], [...read, ...after], B, read.length);
    assert.deepEqual([run.ended.map((e) => e.file), run.interrupted, run.notRun, run.problems, run.uncounted], [[A], [B], [C], [], 2]);
    // Every event counted: B ended, C cut short, nothing left out.
    const all = account([A, B, C], [...read, ...after], B);
    assert.deepEqual([all.ended.map((e) => e.file), all.interrupted, all.notRun, all.uncounted], [[A, B], [C], [], 0]);
});

// End to end. A fixture directory is made under the scratch root, by its real path -- node --test reports each file
// by its real path, and runFiles reads it against its cwd -- and the run's cwd is that root, so that each file is
// given as <directory>/<name>: the node --test process and each file's process carry the directory in their command
// line, and what a run leaves behind is found by it.

const SCRATCH = realpathSync(tmpdir());

/** Far past any run here, which takes seconds; a run this ends is red. */
const CAP_MS = 60_000;

/** A bound no fixture here comes near, well inside the cap. */
const ROOMY_S = 30;

/**
 * The least bound of a run that holds a file that never ends beside a file of two empty tests: the bound is every file's, so
 * the file of two empty tests must end under it on a loaded runner too, and four times what it takes alone raises the bound
 * where that is more.
 */
const BESIDE_S = 5;

/**
 * This process's environment, without what node --test gives the file it runs: a node --test started with
 * NODE_TEST_CONTEXT set runs no file ("run() is being called recursively within a test file"), measured.
 */
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('NODE_TEST')));

const GREEN = `import { test } from 'node:test';
test('one', () => {});
test('two', () => {});
`;
const SUBTESTS = `import { describe, it, test } from 'node:test';
test('with subtests', async (t) => {
    await t.test('first', () => {});
    await t.test('second', () => {});
});
describe('a suite', () => {
    it('in it', () => {});
});
`;
const SKIP_TODO = `import { test } from 'node:test';
test('passes', () => {});
test('skipped', { skip: true }, () => {});
test('todo', { todo: true }, () => {});
`;
const FAILS = `import { test } from 'node:test';
import assert from 'node:assert/strict';
test('passes', () => {});
test('fails', () => { assert.equal(1, 2); });
`;
// Its own timeout, not the run's: Node counts a test past it cancelled, not failed. The timer it waits on does not hold
// the file's process once the test is cancelled.
const TIMES_OUT = `import { test } from 'node:test';
test('outlives its own timeout', { timeout: 100 }, async () => {
    await new Promise((resolve) => setTimeout(resolve, 2000).unref());
});
test('passes', () => {});
`;
const THROWS = `import { test } from 'node:test';
throw new Error('this fixture fails at import');
`;
const NO_TEST = `import { test } from 'node:test';
if (process.argv.includes('--never-given')) test('behind a condition that does not hold', () => {});
`;
// The two files that never end exit on their own two minutes on: past the cap, so no run here sees it; and should this
// suite be stopped from outside mid-run, its driver forwards SIGTERM, which the deaf one ignores: it would outlive the
// run otherwise.
const HANGS = `import { test } from 'node:test';
test('passes and leaves an interval going', () => { setInterval(() => {}, 1000); });
setTimeout(() => process.exit(0), 120_000);
`;
const DEAF = `import { test } from 'node:test';
process.on('SIGTERM', () => {});
test('passes, leaves an interval going and ignores SIGTERM', () => { setInterval(() => {}, 1000); });
setTimeout(() => process.exit(0), 120_000);
`;
// From inside its test, once it has started, it sends the driver -- the runner's parent -- SIGTERM, as a Ctrl-C or a
// job's cancel would: the signal comes when the file runs, with no wait anywhere.
const SIGNALS = `import { test } from 'node:test';
process.on('SIGTERM', () => {});
test('passes, leaves an interval going, ignores SIGTERM, and signals the run from outside', () => {
    setInterval(() => {}, 1000);
    process.kill(Number(process.env.RUN_FILES_DRIVER_PID), 'SIGTERM');
});
setTimeout(() => process.exit(0), 120_000);
`;
// Files that fail after their tests passed: a rejection their test left for after its end, an exit code set as the
// process ends, and a process killed by a signal after its tests passed.
const LATE = `import { test } from 'node:test';
test('passes and leaves a rejection for after its end', () => { setTimeout(() => Promise.reject(new Error('late')), 10); });
`;
const EXIT_CODE = `import { test } from 'node:test';
test('passes, then the file sets its exit code', () => {});
process.on('beforeExit', () => { process.exitCode = 1; });
`;
const KILLED = `import { test } from 'node:test';
test('passes', () => {});
test('passes, and kills its own process after', () => { setTimeout(() => process.kill(process.pid, 'SIGKILL'), 50); });
`;
const EXITS_MIDWAY = `import { test } from 'node:test';
test('one', () => {});
test('two, which ends the process', () => { process.exit(0); });
test('three, which never runs', () => {});
`;
// Failing hooks: Node reports a top-level after hook's failure inside the file and leaves the runner's test of it
// passed; a failing suite is counted apart from the tests; a failing before hook fails the tests it precedes.
const AFTER_FAILS = `import { after, test } from 'node:test';
after(() => { throw new Error('the cleanup fails'); });
test('passes', () => {});
`;
const AFTER_REJECTS = `import { after, test } from 'node:test';
after(async () => { await Promise.resolve(); throw new Error('the cleanup rejects'); });
test('passes', () => {});
test('passes too', () => {});
`;
const AFTER_IN_SUITE = `import { after, describe, it } from 'node:test';
describe('a suite whose cleanup fails', () => {
    after(() => { throw new Error('the cleanup fails'); });
    it('passes', () => {});
});
`;
const BEFORE_FAILS = `import { before, test } from 'node:test';
before(() => { throw new Error('the setup fails'); });
test('never runs', () => {});
`;
// Suites: a failing setup in a suite cancels its tests; a suite's failure, a cancelled test, each fails its file even
// when the file's process sets its exit code to 0 as it ends, so that the runner's test of the file passes; a todo
// suite's failure, its own or its parent's, a todo past its own timeout and a skipped suite fail nothing.
const BEFORE_IN_SUITE = `import { before, describe, it } from 'node:test';
describe('a suite whose setup fails', () => { before(() => { throw new Error('the setup fails'); }); it('one', () => {}); it('two', () => {}); });
`;
const SUITE_THROWS_EXIT_0 = `import { describe, it } from 'node:test';
describe('a suite whose body throws', () => { it('registered first', () => {}); throw new Error('the body throws'); });
process.on('exit', () => { process.exitCode = 0; });
`;
const SUITE_CLEANUP_EXIT_0 = `import { after, describe, it } from 'node:test';
describe('a suite whose cleanup fails', () => { after(() => { throw new Error('the cleanup fails'); }); it('passes', () => {}); });
process.on('exit', () => { process.exitCode = 0; });
`;
const CANCELLED_EXIT_0 = `import { test } from 'node:test';
test('outlives its own timeout', { timeout: 100 }, async () => { await new Promise((resolve) => setTimeout(resolve, 2000).unref()); });
process.on('exit', () => { process.exitCode = 0; });
`;
const TODO_SUITE_THROWS = `import { describe, it, test } from 'node:test';
describe.todo('a todo suite whose body throws', () => { it('registered first', () => {}); throw new Error('the body throws'); });
test('passes', () => {});
`;
const IN_TODO_THROWS = `import { describe, it } from 'node:test';
describe.todo('a todo suite', () => {
    describe('a suite in it whose body throws', () => { it('registered first', () => {}); throw new Error('the body throws'); });
});
`;
const TODO_TIMES_OUT = `import { test } from 'node:test';
test('a todo past its own timeout', { todo: true, timeout: 100 }, async () => {
    await new Promise((resolve) => setTimeout(resolve, 2000).unref());
});
`;
const SKIP_SUITE = `import { describe, it } from 'node:test';
describe.skip('a skipped suite whose body throws', () => { it('never runs', () => {}); throw new Error('the body throws'); });
`;
// Tests whose code is not their file's: a suite a helper module builds, a test an eval declares, a file that is a link
// to a suite, and to a suite whose cleanup fails. Node gives each test the module whose code called test() as its
// file, and the file its process runs as its entryFile. The last file waits a second by its own timer, so that the
// run is read while it goes.
const CONTRACT = `import { describe, it } from 'node:test';
export function contract(name, make) {
    describe(\`\${name} holds the contract\`, () => { it('answers', () => { if (make() !== 42) throw new Error('wrong'); }); });
}
`;
const USES_CONTRACT = `import { test } from 'node:test';
import { contract } from './contract.mjs';
contract('the store', () => 42);
test('a test of its own', () => {});
eval("test('a test an eval declares', () => {})");
`;
const PAUSE = `import { test } from 'node:test';
test('waits a second by its own timer', async () => { await new Promise((resolve) => setTimeout(resolve, 1000)); });
`;
// tools/tests/reporter.ts with every file's start dropped, as a change of how Node tells the runner's test of a file
// apart would leave it -- through AFTER_STOP, written beside it, so that what node --test may report after the stop is
// there every time.
const BLIND = `import afterStop from './after-stop.mjs';
export default async function* (source) {
    for await (const chunk of afterStop(source)) {
        const kept = chunk.split('\\n').filter((line) => line !== '' && JSON.parse(line).ev !== 'start');
        if (kept.length > 0) yield kept.map((line) => line + '\\n').join('');
    }
}
`;
// tools/tests/reporter.ts, and, when Node says it interrupted a file -- the SIGTERM of a stop --, in one write, an end
// of each file it names, failed, and a start of each file it queued and had not started: what node --test writes when
// it sees a file's process die of that SIGTERM before its own handler is done and starts the next file, at random on a
// runner short of CPU (tools/tests/run.ts, "WHAT A STOP CUTS SHORT"), here every time.
const AFTER_STOP = `import fileEvents from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, 'reporter.ts')).href)};
export default async function* (source) {
    const waiting = new Set();
    for await (const event of source) {
        for await (const line of fileEvents([event])) yield line;
        const data = event.data;
        const own = data.nesting === 0 && data.file !== undefined && data.entryFile === undefined;
        if (event.type === 'test:enqueue' && own) waiting.add(data.file);
        if (event.type === 'test:dequeue' && own) waiting.delete(data.file);
        if (event.type === 'test:interrupted') {
            const late = [...data.tests.map((t) => ({ ev: 'end', file: t.file, ms: 1, passed: false })), ...[...waiting].map((file) => ({ ev: 'start', file }))]
                .map((e) => JSON.stringify(e) + '\\n').join('');
            yield late;
        }
    }
}
`;
const SLOW = `import { test } from 'node:test';
test('takes three seconds by its own timer', async () => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
});
`;
// A test that lets go of a child it started, in the run's process group, unref'd: one that never ends, and one that
// ends once node --test has, as soon as it sees it gone. Each child carries its fixture's path, so that one left behind
// is found by it. The brief one's test lets go of it once it says it runs, so that its start, slower on a loaded
// machine, takes nothing of the runner's linger: it is alive in the group when node --test ends and gone 5 ms after,
// within the linger whatever the machine's speed.
const LETS_GO = `import { test } from 'node:test';
import { spawn } from 'node:child_process';
test('passes, and lets go of a child that never ends', () => {
    spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', import.meta.filename], { stdio: 'ignore' }).unref();
});
`;
/** The brief child: it says it runs, then ends once the process it is given, node --test, has ended, looking every 5 ms. */
const ENDS_AFTER_IT = 'const it = Number(process.argv[2]); setInterval(() => { try { process.kill(it, 0); } catch { process.exit(0); } }, 5); process.stdout.write("runs");';
const LETS_GO_BRIEFLY = `import { test } from 'node:test';
import { spawn } from 'node:child_process';
test('passes, and lets go of a child that ends once node --test has', async () => {
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(ENDS_AFTER_IT)}, import.meta.filename, String(process.ppid)], { stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((resolve) => child.stdout.once('data', resolve));
    child.stdout.destroy();
    child.unref();
});
`;
// Files of a suite that ends its process mid-test. A file that ends its process 300 ms into its second
// test, its third queued: Node counts the first alone and passes it. Its controls: the exit at once, before any test
// reports; no exit, so the third fails; exit 1; and no exit with three tests that pass.
const NODE_TEST_NAMES = 'import {test, describe, it, before, after} from \'node:test\';\n';
const EXITS_MID_TEST: Record<string, string> = {
    'exit-delayed.test.mjs': `${NODE_TEST_NAMES}test('first',()=>{});test('exits',async()=>{await new Promise(r=>setTimeout(r,300));process.exit(0)});test('lost',()=>{throw new Error('lost')});\n`,
    'exit-immediate.test.mjs': `${NODE_TEST_NAMES}test('first',()=>{});test('exits',()=>process.exit(0));test('lost',()=>{throw new Error('lost')});\n`,
    'exit-delayed-no-exit.test.mjs': `${NODE_TEST_NAMES}test('first',()=>{});test('exits',async()=>{await new Promise(r=>setTimeout(r,300));});test('lost',()=>{throw new Error('lost')});\n`,
    'exit-delayed-exit-one.test.mjs': `${NODE_TEST_NAMES}test('first',()=>{});test('exits',async()=>{await new Promise(r=>setTimeout(r,300));process.exit(1)});test('lost',()=>{throw new Error('lost')});\n`,
    'exit-delayed-positive.test.mjs': `${NODE_TEST_NAMES}test('first',()=>{});test('exits',async()=>{await new Promise(r=>setTimeout(r,300));});test('third',()=>{});\n`,
};
// A directory named like a test file, its index failing, beside two suites that pass (probes of the partition): a
// runner that runs the index is red, and shards and a summary that skip it are green. Its control is the same
// bytes as a file.
const FAILING_INDEX = 'import {test} from \'node:test\'; import assert from \'node:assert/strict\'; test(\'directory-discovered failure\',()=>assert.fail(\'SENTINEL-FAIL\'));\n';
const DIRECTORY_NAMED_A_TEST: Record<string, string> = {
    'services/a.test.ts': 'import {test} from \'node:test\'; test(\'a\',()=>{});\n',
    'services/b.test.ts': 'import {test} from \'node:test\'; test(\'b\',()=>{});\n',
    'services/odd.test.ts/index.js': FAILING_INDEX,
    // Each file the lesson runs sharded given its own time, as the planner asks (tools/tests/shards.ts).
    'tools/tests/durations.json': JSON.stringify({ measured: 'none', sources: { e: { kind: 'estimated', date: '2026-12-17', from: 'TEST' } }, setup: 0, teardown: 0,
        files: Object.fromEntries(['services/a.test.ts', 'services/b.test.ts', 'services/visible.test.ts'].map((f) => [f, { seconds: 1, source: 'e' }])) }),
};
// And an ordinary suite with no test and a file truly empty, both red; their controls, a suite skipped on purpose and
// a file of a skip and a todo, pass.
const NO_TEST_OF_THEIR_OWN: Record<string, string> = {
    'empty-suite.test.mjs': `${NODE_TEST_NAMES}describe('empty group',()=>{});\n`,
    'suite-skip-only.test.mjs': `${NODE_TEST_NAMES}describe.skip('skipped group',()=>{it('never',()=>{throw new Error('never')})});\n`,
    'skip-todo-only.test.mjs': `${NODE_TEST_NAMES}test.skip('skipped',()=>{throw new Error('never')});test.todo('todo');\n`,
    'empty.test.mjs': `${NODE_TEST_NAMES}\n`,
};
// Files cut short after their last report: a test declared after a top-level await, which ends the
// process in the turn that declares it, and a timer that declares a test, which runs and fails, and ends the process.
// Neither sends its enqueue, and Node counts the first test alone, passed. And a file that exits between its
// declarations. Each process sends no summary of itself.
const LATE_EXITS: Record<string, string> = {
    'tla-exit-sync.test.mjs': 'import { test, describe, it, before, after, beforeEach, afterEach } from \'node:test\';\nconst sleep = (ms) => new Promise((r) => setTimeout(r, ms));\ntest(\'first\', () => {});\nawait sleep(300);\ntest(\'exits\', () => { process.exit(0); });\ntest(\'lost\', () => { throw new Error(\'lost\'); });\n',
    'timer-declare-fail-exit.test.mjs': 'import { test, describe, it, before, after, beforeEach, afterEach } from \'node:test\';\nconst sleep = (ms) => new Promise((r) => setTimeout(r, ms));\ntest(\'first\', () => {});\nsetTimeout(() => {\n  test(\'declared, runs and fails\', () => { throw new Error(\'ran and failed\'); });\n  process.exit(0);\n}, 300);\n',
    'exit-between-registration.test.mjs': `${NODE_TEST_NAMES}await test('first',()=>{});await new Promise(r=>setTimeout(r,300));process.exit(0);test('lost',()=>{throw new Error('lost')});\n`,
};
// Files that run node:test beyond their own module: a test that runs a worker whose module declares a test, and one
// whose child with inherited stdio runs node:test. Each sends a summary of its own module, which is not the file's.
const WORKER_TESTS: Record<string, string> = {
    'worker-tests.test.mjs': `import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
test('first', () => {});
test('runs a worker that tests', async () => { await new Promise((r) => new Worker(new URL('./worker.mjs', import.meta.url)).on('exit', r)); });
`,
    'worker.mjs': `import { test } from 'node:test';\ntest('in the worker', () => {});\n`,
    'child-tests.test.mjs': `import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
test('runs a child that tests', () => { spawnSync(process.execPath, [new URL('./child.mjs', import.meta.url).pathname], { stdio: 'inherit' }); });
`,
    'child.mjs': `import { test } from 'node:test';\ntest('in the child', () => {});\n`,
};
// Two more of what a file may hold on purpose and pass: a todo alone, and a todo suite alone, with no test in it.
const TODO_ONLY: Record<string, string> = {
    'todo-only.test.mjs': `import { test } from 'node:test';\ntest.todo('a test written later');\n`,
    'todo-suite-only.test.mjs': `import { describe } from 'node:test';\ndescribe.todo('a suite written later', () => {});\n`,
};

/** Writes `sources` (name to text) into a fresh fixture directory and calls `body` with its name; removes it after. */
function withFixtures(sources: Record<string, string>, body: (base: string) => void): void {
    const dir = mkdtempSync(join(SCRATCH, 'run-files-'));
    try {
        for (const [name, text] of Object.entries(sources)) {
            mkdirSync(dirname(join(dir, name)), { recursive: true });
            writeFileSync(join(dir, name), text);
        }
        body(basename(dir));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** The processes whose command line holds `text`, each killed as it is seen: what a run left behind. */
function leftBehind(text: string): string[] {
    const ps = spawnSync('ps', ['-A', '-ww', '-o', 'pid=,args='], { encoding: 'utf8' });
    assert.equal(ps.status, 0, ps.stderr);
    const left = ps.stdout.split('\n').filter((line) => line.includes(text)).map((line) => line.trim());
    for (const line of left) {
        try { process.kill(Number.parseInt(line, 10), 'SIGKILL'); } catch { /* it has ended since */ }
    }
    return left;
}

type Ran = { readonly report: Report; readonly stderr: string };

/**
 * runFiles() over `names` in the fixture directory `base`, from a process of its own, with what it reports. Red
 * unless the run ended by itself, before the cap, and left no process behind.
 */
function drive(base: string, names: readonly string[], boundS: number, concurrency: number | null = null, reporter?: string,
    env: Record<string, string> = {}, tree: readonly string[] = []): Ran {
    const dir = join(SCRATCH, base);
    const options = { cwd: SCRATCH, files: names.map((n) => `${base}/${n}`), shard: 'fixtures', concurrency, boundS, reporter, tree: tree.map((n) => `${base}/${n}`) };
    const reportPath = join(dir, 'report.json');
    const code = [
        'import { writeFileSync } from \'node:fs\';',
        'process.env.RUN_FILES_DRIVER_PID = String(process.pid);',
        `const { runFiles } = await import(${JSON.stringify(pathToFileURL(RUN).href)});`,
        `writeFileSync(${JSON.stringify(reportPath)}, JSON.stringify(await runFiles(${JSON.stringify(options)})));`,
    ].join('\n');
    // Files, not pipes: a pipe that a process of the run inherited would hold spawnSync past the driver's own end.
    const out = openSync(join(dir, 'stdout.txt'), 'w');
    const err = openSync(join(dir, 'stderr.txt'), 'w');
    const started = performance.now();
    const ran = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...ENV, ...env }, stdio: ['ignore', out, err], timeout: CAP_MS });
    const ms = Math.round(performance.now() - started);
    closeSync(out);
    closeSync(err);
    const left = leftBehind(base);
    const stderr = readFileSync(join(dir, 'stderr.txt'), 'utf8');
    assert.equal(ran.error, undefined, `the run did not end by itself: the cap ended it, after ${ms} ms\n${stderr}`);
    assert.deepEqual(left, [], `a process of the run outlived it\n${stderr}`);
    assert.ok(existsSync(reportPath), `the run gave no report, exit ${ran.status}\n${stderr}`);
    return { report: JSON.parse(readFileSync(reportPath, 'utf8')) as Report, stderr };
}

/**
 * This process's environment without what a run of the runner or the summary reads from it, or what a workflow's job
 * holds: a sandbox's run here is made by nobody, as the summary over it is.
 */
const BARE = Object.fromEntries(Object.entries(ENV).filter(([k]) => !k.startsWith('GENESYSBRAIN_') && !k.startsWith('GITHUB_') && k !== 'DATABASE_URL'));

/** main() of the runner over the repository `repo`, from a process of its own, given `env` beside BARE. */
function runMain(repo: string, env: Record<string, string>): { status: number | null; stdout: string; stderr: string } {
    const code = `const { main } = await import(${JSON.stringify(pathToFileURL(RUN).href)});\n`
        + `process.exitCode = await main(${JSON.stringify(repo)}, process.env);`;
    // Files, not pipes, as drive() says; at the sandbox's top, which no run scans.
    const out = openSync(join(repo, '.main-stdout'), 'w');
    const err = openSync(join(repo, '.main-stderr'), 'w');
    const ran = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...BARE, ...env }, stdio: ['ignore', out, err], timeout: CAP_MS });
    closeSync(out);
    closeSync(err);
    assert.equal(ran.error, undefined, 'the run did not end by itself: the cap ended it');
    return { status: ran.status, stdout: readFileSync(join(repo, '.main-stdout'), 'utf8'), stderr: readFileSync(join(repo, '.main-stderr'), 'utf8') };
}

/** The files that ended, by path: they end in whatever order their processes do. */
const byFile = (ended: Report['ended']): Report['ended'] => [...ended].sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : 0));

/** The line the bound prints when it stops the run on `file`. */
const stopLine = (file: string, boundS: number): RegExp =>
    new RegExp(`^tests: ${file.replaceAll('.', '\\.')} has not ended ${boundS} s after it started, so the run is stopped and fails `, 'm');

/** A fixture that writes its start and its end beside it, `name` each, two seconds apart: what ran beside what, read off its log. */
const timed = (name: string): string => `import { test } from 'node:test';\nimport { appendFileSync } from 'node:fs';\n`
    + `test('${name}', async () => { const log = new URL('./log.txt', import.meta.url); appendFileSync(log, 'start ${name}\\n'); `
    + `await new Promise((resolve) => setTimeout(resolve, 2000)); appendFileSync(log, 'end ${name}\\n'); });\n`;

// @lesson -- red with the files that hold the tree run beside the rest, or past their cap (run.ts, runFiles and TREE_AT_ONCE): fourteen
// suites holding the tree at once need more than a machine of 24 GB, and slow a child of eleven seconds alone past its bound of 120.
test('@lesson the files that hold the tree run first, TREE_AT_ONCE at once at the most, the rest once they all ended; one the bound stops ends the run, the rest never started', () => {
    const tree = ['t1', 't2', 't3', 't4', 't5', 't6'].map((n) => `${n}.test.mjs`);
    const rest = ['r1', 'r2', 'r3'].map((n) => `${n}.test.mjs`);
    withFixtures(Object.fromEntries([...tree, ...rest].map((n) => [n, timed(n)])), (base) => {
        const { report } = drive(base, [...tree, ...rest], ROOMY_S, 8, undefined, {}, tree);
        assert.deepEqual([report.exit, report.ended.length, report.totals?.tests], [0, 9, 9], JSON.stringify(report));
        const log = readFileSync(join(SCRATCH, base, 'log.txt'), 'utf8').trim().split('\n');
        let running = 0;
        let most = 0;
        for (const line of log) {
            if (line.startsWith('start t')) most = Math.max(most, ++running);
            if (line.startsWith('end t')) running -= 1;
        }
        assert.ok(most > 1 && most <= TREE_AT_ONCE, `the files that hold the tree, ${most} at once: ${log.join(', ')}`);
        const lastTree = log.findLastIndex((line) => line.startsWith('end t'));
        assert.ok(log.findIndex((line) => line.startsWith('start r')) > lastTree, `the rest after them: ${log.join(', ')}`);
    });
    withFixtures({ 'hangs.test.mjs': HANGS, 'r1.test.mjs': GREEN }, (base) => {
        const { report } = drive(base, ['hangs.test.mjs', 'r1.test.mjs'], 3, 8, undefined, {}, ['hangs.test.mjs']);
        assert.deepEqual([report.stopped?.file, report.notRun, report.exit !== 0], [`${base}/hangs.test.mjs`, [`${base}/r1.test.mjs`], true], JSON.stringify(report));
    });
});

test('a green run ends green: each file ended once and passed, its subtests, skips and todos counted, the counts adding up', () => {
    const names = ['green.test.mjs', 'subtests.test.mjs', 'sub/skip-todo.test.mjs'];
    withFixtures({ [names[0]]: GREEN, [names[1]]: SUBTESTS, [names[2]]: SKIP_TODO }, (base) => {
        const { report } = drive(base, names, ROOMY_S);
        assert.equal(report.exit, 0, JSON.stringify(report));
        assert.deepEqual([report.stopped, report.problems, report.interrupted, report.notRun], [null, [], [], []]);
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts?.tests]),
            [[`${base}/green.test.mjs`, true, 2], [`${base}/sub/skip-todo.test.mjs`, true, 3], [`${base}/subtests.test.mjs`, true, 4]]);
        assert.deepEqual(report.totals, { tests: 9, pass: 7, fail: 0, cancelled: 0, skipped: 1, todo: 1 });
    });
});

test('each file\'s process runs with 4 GB of heap, given on node --test\'s command line, its NODE_OPTIONS still the preload alone: read in it', () => {
    const heap = `import { test } from 'node:test';\nimport { writeFileSync } from 'node:fs';\nimport { getHeapStatistics } from 'node:v8';\n`
        + `test('reads its heap', () => { writeFileSync(new URL('./heap.json', import.meta.url), JSON.stringify({ limit: getHeapStatistics().heap_size_limit, `
        + `argv: process.execArgv, options: process.env.NODE_OPTIONS })); });\n`;
    withFixtures({ 'heap.test.mjs': heap }, (base) => {
        const { report } = drive(base, ['heap.test.mjs'], ROOMY_S);
        assert.equal(report.exit, 0, JSON.stringify(report));
        const seen = JSON.parse(readFileSync(join(SCRATCH, base, 'heap.json'), 'utf8')) as { limit: number; argv: string[]; options: string };
        assert.ok(seen.argv.includes(HEAP_ARGUMENT), JSON.stringify(seen.argv));
        // The old space asked for and V8's young space beside it: above the 2 GB Node gives alone on a machine under 15 GB. A larger one
        // is given as much without it, and there the argument read above tells.
        assert.ok(seen.limit >= 4096 * 2 ** 20 && seen.limit < 4608 * 2 ** 20, `${seen.limit / 2 ** 20} MiB`);
        assert.equal(seen.options, PRELOAD_OPTION);
    });
});

test('a failing test makes the run red by its exit, and the account still holds', () => {
    withFixtures({ 'fails.test.mjs': FAILS, 'green.test.mjs': GREEN }, (base) => {
        const { report } = drive(base, ['fails.test.mjs', 'green.test.mjs'], ROOMY_S);
        assert.equal(report.exit, 1);
        assert.deepEqual([report.stopped, report.problems, report.interrupted, report.notRun], [null, [], [], []]);
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts]), [
            [`${base}/fails.test.mjs`, false, { tests: 2, pass: 1, fail: 1, cancelled: 0, skipped: 0, todo: 0 }],
            [`${base}/green.test.mjs`, true, { tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0 }],
        ]);
        assert.deepEqual(report.totals, { tests: 4, pass: 3, fail: 1, cancelled: 0, skipped: 0, todo: 0 });
    });
});

test('a test past its own timeout is counted cancelled, as Node counts it: its file red, and the account holds', () => {
    withFixtures({ 'green.test.mjs': GREEN, 'times-out.test.mjs': TIMES_OUT }, (base) => {
        const { report } = drive(base, ['green.test.mjs', 'times-out.test.mjs'], ROOMY_S);
        assert.deepEqual([report.exit, report.problems, report.stopped], [1, [], null], JSON.stringify(report));
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts]), [
            [`${base}/green.test.mjs`, true, { tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0 }],
            [`${base}/times-out.test.mjs`, false, { tests: 2, pass: 1, fail: 0, cancelled: 1, skipped: 0, todo: 0 }],
        ]);
        assert.deepEqual(report.totals, { tests: 4, pass: 3, fail: 0, cancelled: 1, skipped: 0, todo: 0 });
    });
});

test('a file that throws at import is red, counted as one test failed, and the account holds', () => {
    withFixtures({ 'throws.test.mjs': THROWS, 'green.test.mjs': GREEN }, (base) => {
        const { report } = drive(base, ['throws.test.mjs', 'green.test.mjs'], ROOMY_S);
        assert.equal(report.exit, 1);
        assert.deepEqual([report.stopped, report.problems, report.interrupted, report.notRun], [null, [], [], []]);
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts.tests, e.counts.fail]),
            [[`${base}/green.test.mjs`, true, 2, 0], [`${base}/throws.test.mjs`, false, 1, 1]]);
        assert.deepEqual(report.totals, { tests: 3, pass: 2, fail: 1, cancelled: 0, skipped: 0, todo: 0 });
    });
});

test('a file that registers no test, or ends before its tests report, is red and named, though node --test calls it green: nothing skipped in silence', () => {
    withFixtures({ 'empty.test.mjs': '', 'exits.test.mjs': EXITS_MIDWAY, 'green.test.mjs': GREEN, 'no-test.test.mjs': NO_TEST }, (base) => {
        const { report } = drive(base, ['empty.test.mjs', 'exits.test.mjs', 'green.test.mjs', 'no-test.test.mjs'], ROOMY_S);
        assert.equal(report.exit, 1, JSON.stringify(report));
        // In the order the files ended, which is their processes'.
        assert.deepEqual([...report.problems].sort(), ['empty.test.mjs', 'exits.test.mjs', 'no-test.test.mjs'].map((f) => noTest(`${base}/${f}`)));
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts.tests]),
            [[`${base}/empty.test.mjs`, true, 1], [`${base}/exits.test.mjs`, true, 1], [`${base}/green.test.mjs`, true, 2], [`${base}/no-test.test.mjs`, true, 1]]);
        assert.deepEqual(report.totals, { tests: 5, pass: 5, fail: 0, cancelled: 0, skipped: 0, todo: 0 }, 'node --test counts each such file as one test passed');
    });
});

test('a file that exits in the middle of a test is red, its tests never completed named; its four controls read by what each does', () => {
    withFixtures(EXITS_MID_TEST, (base) => {
        const c = (tests: number, pass: number, fail = 0) => ({ tests, pass, fail, cancelled: 0, skipped: 0, todo: 0 });
        // Each file alone, so that its run's exit is its own: [exit, passed, counts, problems].
        const expected: Record<string, [number, boolean, ReturnType<typeof c>, string[]]> = {
            'exit-delayed.test.mjs': [1, true, c(1, 1), [unfinished(`${base}/exit-delayed.test.mjs`, 'exits', 'lost')]],
            'exit-immediate.test.mjs': [1, true, c(1, 1), [noTest(`${base}/exit-immediate.test.mjs`)]],
            'exit-delayed-no-exit.test.mjs': [1, false, c(3, 2, 1), []],
            'exit-delayed-exit-one.test.mjs': [1, false, c(2, 1, 1), [unfinished(`${base}/exit-delayed-exit-one.test.mjs`, 'exits', 'lost')]],
            'exit-delayed-positive.test.mjs': [0, true, c(3, 3), []],
        };
        for (const [name, [exit, passed, counts, problems]] of Object.entries(expected)) {
            const { report } = drive(base, [name], ROOMY_S);
            assert.deepEqual([report.exit, report.stopped, report.problems], [exit, null, problems], `${name}: ${JSON.stringify(report)}`);
            assert.deepEqual(report.ended.map((e) => [e.passed, e.counts]), [[passed, counts]], name);
            // Node's own count: the exit's lost tests are in none of it.
            assert.deepEqual(report.totals, counts, name);
        }
    });
});

test('a file cut short after its last report is red, by name, though nothing it queued is lost: a test declared late that ends the process, an exit between two declarations', () => {
    withFixtures(LATE_EXITS, (base) => {
        for (const name of Object.keys(LATE_EXITS)) {
            const { report } = drive(base, [name], ROOMY_S);
            assert.deepEqual([report.exit, report.stopped, report.problems], [1, null, [cutShort(`${base}/${name}`)]], `${name}: ${JSON.stringify(report)}`);
            assert.deepEqual(report.ended.map((e) => [e.passed, e.counts.tests]), [[true, 1]], `${name}: node --test passed it, on its first test`);
        }
    });
});

test('a file whose worker, or whose child with inherited stdio, runs node:test passes: their summaries are of their own modules, not the file\'s', () => {
    withFixtures(WORKER_TESTS, (base) => {
        for (const concurrency of [1, null]) {
            const { report } = drive(base, ['child-tests.test.mjs', 'worker-tests.test.mjs'], ROOMY_S, concurrency);
            assert.deepEqual([report.exit, report.problems], [0, []], JSON.stringify(report));
        }
    });
});

test('an ordinary suite with no test is red, by name; a suite skipped on purpose, a skip and a todo, a todo alone pass; a file truly empty is red', () => {
    withFixtures({ ...NO_TEST_OF_THEIR_OWN, ...TODO_ONLY }, (base) => {
        const controls = drive(base, ['skip-todo-only.test.mjs', 'suite-skip-only.test.mjs', 'todo-only.test.mjs', 'todo-suite-only.test.mjs'], ROOMY_S).report;
        assert.deepEqual([controls.exit, controls.problems], [0, []], JSON.stringify(controls));
        assert.deepEqual(byFile(controls.ended).map((e) => [e.file.slice(base.length + 1), e.passed, e.counts.tests, e.counts.skipped, e.counts.todo]), [
            ['skip-todo-only.test.mjs', true, 2, 1, 1], ['suite-skip-only.test.mjs', true, 0, 0, 0], ['todo-only.test.mjs', true, 1, 0, 1],
            ['todo-suite-only.test.mjs', true, 0, 0, 0],
        ]);
        for (const name of ['empty-suite.test.mjs', 'empty.test.mjs']) {
            const { report } = drive(base, [name], ROOMY_S);
            assert.deepEqual([report.exit, report.problems], [1, [noTest(`${base}/${name}`)]], JSON.stringify(report));
            assert.deepEqual(report.ended.map((e) => e.passed), [true], 'node --test passed it');
        }
    });
});

test('a directory named like a test file is refused by name before any test runs, sharded and not, and by the summary; its bytes as a file are red for their test', () => {
    withFixtures(DIRECTORY_NAMED_A_TEST, (base) => {
        const repo = join(SCRATCH, base);
        const accounts = join(repo, 'accounts');
        mkdirSync(accounts);
        const refusal = 'run-tests: services/odd.test.ts is named like a test file and is a directory: refused, and the run with it, never '
            + 'walked into, read or run (tools/tests/files.ts)\n';
        const shards = () => [1, 2, 3, 4].map((i) => runMain(repo, { [SHARD_VARIABLE]: `${i}/4`, GENESYSBRAIN_TEST_REPORT: join(accounts, `tests-report-${i}.json`) }));
        assert.deepEqual(runMain(repo, {}), { status: 2, stdout: '', stderr: refusal }, 'no shard');
        for (const [i, shard] of shards().entries()) assert.deepEqual(shard, { status: 2, stdout: '', stderr: refusal }, `shard ${i + 1}/4`);
        const summary = verdict(repo, accounts, {});
        assert.deepEqual([summary.code, summary.stderr], [1, `tests: ${refusal.slice('run-tests: '.length, -1)}\n\nsummary: red, 1 failure(s)\n`]);
        // The control: the same bytes as a file, red for the test they hold, sharded and not, and named by the summary.
        rmSync(join(repo, 'services/odd.test.ts'), { recursive: true });
        writeFileSync(join(repo, 'services/visible.test.ts'), FAILING_INDEX);
        const whole = runMain(repo, {});
        assert.equal(whole.status, 1, whole.stderr);
        assert.match(whole.stdout, /✖ directory-discovered failure/);
        assert.match(whole.stdout, /SENTINEL-FAIL/);
        assert.doesNotMatch(whole.stderr, /named like a test file/);
        assert.deepEqual(shards().map((s) => s.status).sort(), [0, 0, 0, 1]);
        const named = verdict(repo, accounts, {});
        assert.equal(named.code, 1);
        assert.match(named.stderr, /^tests: shard [1-4]\/4: red, exit 1, failed: services\/visible\.test\.ts$/m);
        assert.doesNotMatch(named.stderr, /named like a test file/);
    });
});

test('a test file that starts a child outside the run\'s group is refused by the check before any process starts, sharded and not', () => {
    // A test file that starts a child outside the run's group, kept where no test imports it
    // (tools/tests/processes.test.ts says why). It writes its pid and its child's to the files named by its
    // environment the moment it is imported.
    const leavesTheGroup = readFileSync(join(import.meta.dirname, 'testing/leaves-the-group/detached-child.ts.txt'), 'utf8');
    withFixtures({ 'services/probe.test.ts': leavesTheGroup, 'tools/tests/durations.json': JSON.stringify({ measured: 'none', sources: {}, setup: 0, teardown: 0, files: {} }) }, (base) => {
        const repo = join(SCRATCH, base);
        const records = { PID_RECORD: join(repo, 'pid.json'), CHILD_RECORD: join(repo, 'child.pid'), GENESYSBRAIN_TEST_FILE_BOUND_S: '2' };
        for (const shard of [{}, { [SHARD_VARIABLE]: '1/4' }] as Record<string, string>[]) {
            const ran = runMain(repo, { ...records, ...shard });
            assert.deepEqual([ran.status, ran.stdout], [2, ''], ran.stderr);
            const refused = ran.stderr.split('\n').filter(Boolean);
            assert.equal(refused.length, 1, ran.stderr);
            assert.match(refused[0], new RegExp(`^run-tests: services/probe\\.test\\.ts:5:[0-9]+: a member ${DETACHED} of an object, not the literal false, `
                + 'reached from services/probe\\.test\\.ts: '));
            assert.deepEqual([existsSync(records.PID_RECORD), existsSync(records.CHILD_RECORD)], [false, false], 'a process of the file started');
        }
    });
});

test('a file that fails after its tests passed is red, its own failure counted where Node counts it, and the account holds', () => {
    withFixtures({ 'exit-code.test.mjs': EXIT_CODE, 'green.test.mjs': GREEN, 'late.test.mjs': LATE }, (base) => {
        const { report } = drive(base, ['exit-code.test.mjs', 'green.test.mjs', 'late.test.mjs'], ROOMY_S);
        assert.deepEqual([report.exit, report.problems, report.stopped], [1, [], null], JSON.stringify(report));
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts.tests, e.counts.fail]),
            [[`${base}/exit-code.test.mjs`, false, 2, 1], [`${base}/green.test.mjs`, true, 2, 0], [`${base}/late.test.mjs`, false, 2, 1]]);
        assert.deepEqual(report.totals, { tests: 6, pass: 4, fail: 2, cancelled: 0, skipped: 0, todo: 0 });
    });
});

test('a file killed after its tests passed is red, and the account holds: its tests counted as Node counted them', () => {
    withFixtures({ 'green.test.mjs': GREEN, 'killed.test.mjs': KILLED }, (base) => {
        const { report } = drive(base, ['green.test.mjs', 'killed.test.mjs'], ROOMY_S);
        assert.deepEqual([report.exit, report.problems, report.stopped], [1, [], null], JSON.stringify(report));
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts.tests, e.counts.fail]),
            [[`${base}/green.test.mjs`, true, 2, 0], [`${base}/killed.test.mjs`, false, 3, 1]]);
        assert.deepEqual(report.totals, { tests: 5, pass: 4, fail: 1, cancelled: 0, skipped: 0, todo: 0 });
    });
});

test('a failing hook, after or before, at the top or in a suite, makes its file red and named, and the account holds', () => {
    const files = { 'after.test.mjs': AFTER_FAILS, 'after-async.test.mjs': AFTER_REJECTS, 'after-in-suite.test.mjs': AFTER_IN_SUITE,
        'before.test.mjs': BEFORE_FAILS, 'green.test.mjs': GREEN };
    withFixtures(files, (base) => {
        const { report } = drive(base, Object.keys(files), ROOMY_S);
        assert.deepEqual([report.exit, report.problems, report.stopped], [1, [], null], JSON.stringify(report));
        assert.deepEqual(byFile(report.ended).map((e) => [e.file, e.passed, e.counts.tests, e.counts.fail]), [
            [`${base}/after-async.test.mjs`, false, 3, 1], [`${base}/after-in-suite.test.mjs`, false, 1, 0],
            [`${base}/after.test.mjs`, false, 2, 1], [`${base}/before.test.mjs`, false, 1, 1], [`${base}/green.test.mjs`, true, 2, 0],
        ]);
        assert.deepEqual(report.totals, { tests: 9, pass: 6, fail: 3, cancelled: 0, skipped: 0, todo: 0 });
    });
});

test('suites as Node counts them: a failing one, a failing setup and a cancelled test fail their file, whatever its exit code; a todo or skipped one fails nothing', () => {
    const files = { 'before-in-suite.test.mjs': BEFORE_IN_SUITE, 'cancelled-exit-0.test.mjs': CANCELLED_EXIT_0, 'in-todo-throws.test.mjs': IN_TODO_THROWS,
        'skip-suite.test.mjs': SKIP_SUITE, 'suite-cleanup-exit-0.test.mjs': SUITE_CLEANUP_EXIT_0, 'suite-throws-exit-0.test.mjs': SUITE_THROWS_EXIT_0,
        'todo-suite-throws.test.mjs': TODO_SUITE_THROWS, 'todo-times-out.test.mjs': TODO_TIMES_OUT };
    withFixtures(files, (base) => {
        const { report } = drive(base, Object.keys(files), ROOMY_S);
        assert.deepEqual([report.exit, report.problems, report.stopped], [1, [], null], JSON.stringify(report));
        const c = (tests: number, other: Partial<Report['ended'][number]['counts']> = {}) => ({ tests, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0, ...other });
        assert.deepEqual(byFile(report.ended).map((e) => [e.file.slice(base.length + 1), e.passed, e.counts]), [
            ['before-in-suite.test.mjs', false, c(2, { cancelled: 2 })],
            ['cancelled-exit-0.test.mjs', false, c(1, { cancelled: 1 })],
            ['in-todo-throws.test.mjs', true, c(1, { todo: 1 })],
            ['skip-suite.test.mjs', true, c(0)],
            ['suite-cleanup-exit-0.test.mjs', false, c(1, { pass: 1 })],
            ['suite-throws-exit-0.test.mjs', false, c(1, { cancelled: 1 })],
            ['todo-suite-throws.test.mjs', true, c(2, { pass: 1, todo: 1 })],
            ['todo-times-out.test.mjs', true, c(1, { todo: 1 })],
        ]);
        assert.deepEqual(report.totals, c(9, { pass: 2, cancelled: 4, todo: 3 }));
    });
});

test('a test is its process\'s file\'s, whatever module declared it: a helper\'s suite, an eval, a link to a suite, counted as Node counts them, no run stopped', () => {
    const files = { 'contract.mjs': CONTRACT, 'uses-contract.test.mjs': USES_CONTRACT, 'real/target.test.mjs': GREEN,
        'real/cleanup-fails.test.mjs': AFTER_FAILS, 'zz-pause.test.mjs': PAUSE };
    withFixtures(files, (base) => {
        symlinkSync('real/target.test.mjs', join(SCRATCH, base, 'link.test.mjs'));
        symlinkSync('real/cleanup-fails.test.mjs', join(SCRATCH, base, 'link-cleanup-fails.test.mjs'));
        const names = ['link-cleanup-fails.test.mjs', 'link.test.mjs', 'uses-contract.test.mjs', 'zz-pause.test.mjs'];
        for (const concurrency of [1, null]) {
            const { report } = drive(base, names, ROOMY_S, concurrency);
            assert.deepEqual([report.exit, report.problems, report.stopped], [1, [], null], JSON.stringify(report));
            assert.deepEqual(byFile(report.ended).map((e) => [e.file.slice(base.length + 1), e.passed, e.counts.tests, e.counts.fail]), [
                ['link-cleanup-fails.test.mjs', false, 2, 1], ['link.test.mjs', true, 2, 0], ['uses-contract.test.mjs', true, 3, 0], ['zz-pause.test.mjs', true, 1, 0],
            ]);
            assert.deepEqual(report.totals, { tests: 8, pass: 7, fail: 1, cancelled: 0, skipped: 0, todo: 0 });
        }
    });
});

test('a file that passes and leaves an interval going is stopped at the bound: red, named, the other files ended or listed', () => {
    withFixtures({ 'after-stop.mjs': AFTER_STOP, 'earlier.test.mjs': GREEN, 'hangs.test.mjs': HANGS, 'later.test.mjs': GREEN }, (base) => {
        const hangs = `${base}/hangs.test.mjs`;
        // One file at a time, in the order node --test gives them, which is sorted: the run stops on the first, and
        // the second never starts -- whatever node --test reports after the stop, which AFTER_STOP has it report every
        // time: read, and left out, the positive control of the zeros.
        const alone = drive(base, ['hangs.test.mjs', 'later.test.mjs'], 1, 1, join(SCRATCH, base, 'after-stop.mjs'));
        assert.equal(alone.report.exit, 1);
        assert.deepEqual(alone.report.stopped, { file: hangs, why: 'bound', boundS: 1 });
        assert.deepEqual([alone.report.ended, alone.report.interrupted, alone.report.notRun, alone.report.problems],
            [[], [hangs], [`${base}/later.test.mjs`], []]);
        assert.ok(alone.report.uncounted > 0, JSON.stringify(alone.report));
        assert.match(alone.stderr, stopLine(hangs, 1));
        assert.match(alone.stderr, /Still running with it: no other file\.$/m);
        assert.match(alone.stderr, /^tests: a file stopped leaves its scratch database, if it holds one, and the next run refuses the cluster by that name until it is dropped \(services\/core\/src\/repositories\/testing\/scratchDatabase\.ts\)\.$/m);
        // At Node's own concurrency: the file beside it ends, and the run still stops on this one. The bound is every
        // file's, the one beside it too, which must end under it: four times what it takes alone, here and now, and
        // never under BESIDE_S.
        const byItself = drive(base, ['earlier.test.mjs'], ROOMY_S).report;
        assert.deepEqual([byItself.exit, byItself.stopped, byItself.ended.map((e) => [e.file, e.passed])], [0, null, [[`${base}/earlier.test.mjs`, true]]],
            JSON.stringify(byItself));
        const besideS = Math.max(BESIDE_S, Math.ceil((4 * byItself.ended[0].ms) / 1000));
        const beside = drive(base, ['earlier.test.mjs', 'hangs.test.mjs'], besideS);
        assert.equal(beside.report.exit, 1);
        assert.deepEqual(beside.report.stopped, { file: hangs, why: 'bound', boundS: besideS });
        assert.deepEqual([beside.report.ended.map((e) => [e.file, e.passed]), beside.report.interrupted, beside.report.notRun, beside.report.problems],
            [[[`${base}/earlier.test.mjs`, true]], [hangs], [], []]);
        assert.match(beside.stderr, stopLine(hangs, besideS));
    });
});

test('a file that also ignores SIGTERM is killed with the run\'s process group: red, named, and no process of the run left', () => {
    withFixtures({ 'deaf.test.mjs': DEAF }, (base) => {
        const deaf = `${base}/deaf.test.mjs`;
        const { report, stderr } = drive(base, ['deaf.test.mjs'], 1);
        assert.equal(report.exit, 1);
        assert.deepEqual(report.stopped, { file: deaf, why: 'bound', boundS: 1 });
        assert.deepEqual([report.ended, report.interrupted, report.notRun, report.problems], [[], [deaf], [], []]);
        assert.match(stderr, stopLine(deaf, 1));
    });
});

test('a child a test lets go of, alive in the run\'s group once node --test ends, is killed and named, and the run is red; one that ends within a moment is none', () => {
    withFixtures({ 'briefly.test.mjs': LETS_GO_BRIEFLY, 'lets-go.test.mjs': LETS_GO }, (base) => {
        const brief = drive(base, ['briefly.test.mjs'], ROOMY_S);
        assert.deepEqual([brief.report.exit, brief.report.problems], [0, []], JSON.stringify(brief.report));
        // drive() holds the run to leaving no process behind: the child is found by its fixture's path, if alive.
        const { report } = drive(base, ['lets-go.test.mjs'], ROOMY_S);
        assert.equal(report.exit, 1, JSON.stringify(report));
        assert.deepEqual(report.ended.map((e) => [e.passed, e.counts.tests]), [[true, 1]]);
        assert.equal(report.problems.length, 1, JSON.stringify(report.problems));
        // As ps lists it: the confinement gives a process of this runtime the preload on its command line (tools/tests/confinement.ts).
        const killed = `${process.execPath} ${PRELOAD_ARGUMENT} -e setInterval(() => {}, 1000) ${join(SCRATCH, base, 'lets-go.test.mjs')}`;
        assert.match(report.problems[0], /^1 process\(es\) a test started outlived node --test in the run's process group, and were killed: [0-9]+ /);
        assert.ok(report.problems[0].endsWith(` ${killed}`), report.problems[0]);
    });
});

test('a child left in the group is killed, and the run red, even where ps cannot name it: what is there is said unnamed', () => {
    withFixtures({ 'lets-go.test.mjs': LETS_GO }, (base) => {
        // The runner's own ps is looked up on PATH, and none is there; the fixtures reach Node by its whole path.
        const empty = join(SCRATCH, base, 'no-ps');
        mkdirSync(empty);
        const { report } = drive(base, ['lets-go.test.mjs'], ROOMY_S, null, undefined, { PATH: empty });
        assert.equal(report.exit, 1, JSON.stringify(report));
        assert.equal(report.problems.length, 1, JSON.stringify(report.problems));
        assert.match(report.problems[0], /^1 process\(es\) a test started outlived node --test in the run's process group, and were killed: what is in group [0-9]+, which ps did not name \(/);
    });
});

test('a ps that does not answer is given up on: what is left is said unnamed and killed, and the run red', () => {
    // It sleeps 15 s, three times the runner's wait for ps: a runner that waited it out would see it end by itself, its
    // exit 0 and no timeout, which the match below refuses.
    withFixtures({ 'lets-go.test.mjs': LETS_GO, 'hangs/ps': '#!/bin/sh\nexec /bin/sleep 15\n' }, (base) => {
        const dir = join(SCRATCH, base, 'hangs');
        chmodSync(join(dir, 'ps'), 0o755);
        const { report } = drive(base, ['lets-go.test.mjs'], ROOMY_S, null, undefined, { PATH: dir });
        assert.equal(report.exit, 1, JSON.stringify(report));
        assert.match(report.problems[0] ?? '', /: what is in group [0-9]+, which ps did not name \(spawnSync ps ETIMEDOUT\)$/);
    });
});

test('a run signalled from outside while a file deaf to SIGTERM runs ends, red, naming the file cut short, and leaves no process', () => {
    withFixtures({ 'after-stop.mjs': AFTER_STOP, 'quick.test.mjs': GREEN, 'signals.test.mjs': SIGNALS }, (base) => {
        const signals = `${base}/signals.test.mjs`;
        // One file at a time, sorted: the quick file ends, then the deaf one starts and signals the run. The bound, far
        // off, never fires: what ends the run is the signal, which the runner passes to its group, then SIGKILL.
        const { report } = drive(base, ['quick.test.mjs', 'signals.test.mjs'], ROOMY_S, 1);
        assert.notEqual(report.exit, 0);
        assert.equal(report.stopped, null);
        assert.deepEqual([report.ended.map((e) => [e.file, e.passed]), report.interrupted, report.notRun],
            [[[`${base}/quick.test.mjs`, true]], [signals], []]);
        assert.ok(report.problems.includes(`${signals} started and never ended, and the run was not stopped`), JSON.stringify(report.problems));
        // A signal the runner passes on cuts nothing: what node --test writes after it -- through AFTER_STOP, every time
        // -- is counted, and none of it is left out (tools/tests/run.ts, "WHAT A STOP CUTS SHORT").
        const late = drive(base, ['quick.test.mjs', 'signals.test.mjs'], ROOMY_S, 1, join(SCRATCH, base, 'after-stop.mjs')).report;
        assert.deepEqual([late.stopped, late.uncounted, late.ended[0]?.file], [null, 0, `${base}/quick.test.mjs`], JSON.stringify(late));
    });
});

test('a reporter that does not see the files start stops the run at the first test it reports: red, said, no file left to a bound blind to it', () => {
    withFixtures({ 'after-stop.mjs': AFTER_STOP, 'blind.mjs': BLIND, 'hangs.test.mjs': HANGS }, (base) => {
        const hangs = `${base}/hangs.test.mjs`;
        const { report, stderr } = drive(base, ['hangs.test.mjs'], ROOMY_S, null, join(SCRATCH, base, 'blind.mjs'));
        assert.equal(report.exit, 1);
        assert.deepEqual([report.stopped, report.notRun], [{ file: hangs, why: 'unseen' }, [hangs]]);
        // This stop cuts the account too: the end node --test reports after it is read, and left out.
        assert.deepEqual([report.ended, report.uncounted > 0], [[], true], JSON.stringify(report));
        assert.ok(report.problems.includes(`${hangs} reported a test before it started: the reporter does not see the files start`),
            JSON.stringify(report.problems));
        assert.match(stderr, new RegExp(`^tests: ${hangs.replaceAll('.', '\\.')} reported a test before it started: `, 'm'));
    });
});

test('a file slow by its own timer passes under a bound above it, and under a bound below it is stopped and named', () => {
    withFixtures({ 'slow.test.mjs': SLOW }, (base) => {
        const slow = `${base}/slow.test.mjs`;
        const permitted = drive(base, ['slow.test.mjs'], ROOMY_S).report;
        assert.equal(permitted.exit, 0, JSON.stringify(permitted));
        assert.deepEqual([permitted.stopped, permitted.problems, permitted.interrupted], [null, [], []]);
        assert.deepEqual(permitted.ended.map((e) => [e.file, e.passed, e.ms >= 3000]), [[slow, true, true]]);
        const stopped = drive(base, ['slow.test.mjs'], 1);
        assert.equal(stopped.report.exit, 1);
        assert.deepEqual(stopped.report.stopped, { file: slow, why: 'bound', boundS: 1 });
        assert.deepEqual([stopped.report.ended, stopped.report.interrupted], [[], [slow]]);
        assert.match(stopped.stderr, stopLine(slow, 1));
    });
});

test('the script refuses a shard, a concurrency or a bound that names nothing: exit 2, the variable named, no test run, an earlier account gone', () => {
    // The environment holds no other value the runner reads, and no server a suite could reach. A concurrency or a
    // bound is given with a shard that holds no file, and a shard with a bound every file outlives at once: a refusal
    // lost would run nothing, or stop at the first file, rather than run this repository's suites from inside one.
    const files = testFiles(REPO);
    const count = files.length + 1;
    const empty = partition(files, readDurations(REPO).seconds, count).findIndex((shard) => shard.length === 0) + 1;
    assert.ok(empty > 0, `no shard of ${count} is empty`);
    const bare = Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== SHARD_VARIABLE && k !== 'GENESYSBRAIN_PYTHON' && !k.startsWith('GENESYSBRAIN_TEST_')));
    // An account an earlier run left, which the refused run must remove all the same.
    const earlier = mkdtempSync(join(SCRATCH, 'run-refused-'));
    const stale = join(earlier, 'tests-report-1.json');
    const cases: Array<[variable: string, value: string]> = [
        [SHARD_VARIABLE, '0/4'], [SHARD_VARIABLE, '5/4'], [SHARD_VARIABLE, 'x'],
        // The python part with no interpreter named: refused, never its suites skipped and the part green of nothing.
        [SHARD_VARIABLE, 'python'],
        ['GENESYSBRAIN_TEST_CONCURRENCY', '0'], ['GENESYSBRAIN_TEST_CONCURRENCY', '1.5'], ['GENESYSBRAIN_TEST_CONCURRENCY', 'x'],
        ['GENESYSBRAIN_TEST_FILE_BOUND_S', '0'], ['GENESYSBRAIN_TEST_FILE_BOUND_S', '-1'], ['GENESYSBRAIN_TEST_FILE_BOUND_S', 'x'],
    ];
    try {
        for (const [variable, value] of cases) {
            const guard = variable === SHARD_VARIABLE ? { GENESYSBRAIN_TEST_FILE_BOUND_S: '0.001' } : { [SHARD_VARIABLE]: `${empty}/${count}` };
            const env = { ...bare, DATABASE_URL: 'postgresql://postgres@127.0.0.1:9/none', GENESYSBRAIN_TEST_REPORT: stale, ...guard, [variable]: value };
            writeFileSync(stale, '{"shard": "1/4"}\n');
            const ran = ranToItsEnd([RUN], { env, boundMs: CAP_MS });
            const what = `${variable}=${value}: exit ${ran.status}\n${ran.stderr}`;
            assert.equal(ran.status, 2, what);
            assert.equal(ran.stdout, '', `${what}\na test ran`);
            assert.ok(ran.stderr.split('\n').some((line) => line.startsWith(`run-tests: ${variable}=${JSON.stringify(value)}`)), what);
            assert.equal(existsSync(stale), false, `${what}\nthe earlier account is still there`);
        }
    } finally {
        rmSync(earlier, { recursive: true, force: true });
    }
});
