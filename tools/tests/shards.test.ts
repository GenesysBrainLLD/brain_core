// The partition into shards: every test file in exactly one shard, the same shards whoever draws them, the longest
// files placed first; and a shard named any way but i/N refused.
//
// The summary proves from what the shards ran that every file ran once (summary.test.ts). These hold the function
// the shards draw from to the same, on this tree's files and its committed durations, so that a file lost or doubled
// by the partition is red here, before any run.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';

import ts from 'typescript';

import { SCAN_ROOTS } from '../indexer/config.ts';
import { testFiles } from './files.ts';
import { FILE_BOUND_S, PROCESS_MARK, TREE_FILES } from './run.ts';
import { DURATIONS, PYTHON_FILES, SHARD_VARIABLE, parseShard, partition, planned, readDurations, type Planned } from './shards.ts';
import { OWN_SETUP_S, PROVISIONAL, RUNNER_SOURCE, TIMING_VARIABLE, addRun, codeOf, codesAt, drawTable, listedJobs, drawnSeconds, estimateOf, jobKey, jobLine, jobOf, neighboursOf, readRuns, refuseHeld, runLines, speeds,
    stoppedAt, tableText, timeUntimed, timedByTime, treeCodes, untimed, withEstimates, type Job, type ListedJob } from './table.ts';
import { workflowJobs } from './testing/workflow.ts';

const REPO = join(import.meta.dirname, '../..');

test('a shard is i/N, 1 <= i <= N, and nothing else is read as one', () => {
    assert.deepEqual(parseShard('1/1'), { index: 1, count: 1 });
    assert.deepEqual(parseShard('3/4'), { index: 3, count: 4 });
    assert.deepEqual(parseShard('12/12'), { index: 12, count: 12 });
    for (const text of ['', 'gates', 'all', '0/4', '5/4', '1/0', '01/4', '1/04', '-1/4', '1.5/4', '1/4 ', ' 1/4', '1/', '/4', '1:4']) {
        assert.throws(() => parseShard(text), (e: Error) => e.message.startsWith(`${SHARD_VARIABLE}=${JSON.stringify(text)} names no shard`), text);
    }
});

test('on this tree, by the committed durations, every file is in exactly one shard of N, for N from 1 to 8', () => {
    const files = testFiles(REPO);
    const { seconds } = readDurations(REPO);
    for (let count = 1; count <= 8; count++) {
        const shards = partition(files, seconds, count);
        assert.equal(shards.length, count);
        assert.deepEqual(shards.flat().sort(), files, `N = ${count}: the shards together are the files, each once`);
        for (const shard of shards) assert.deepEqual(shard, [...shard].sort());
        assert.deepEqual(partition([...files].reverse(), seconds, count), shards, `N = ${count}: the order given changes nothing`);
    }
});

test('longest first, each to the least loaded shard, the lower one on a tie', () => {
    const seconds = new Map([['a', 10], ['b', 7], ['c', 5], ['d', 4], ['e', 1]]);
    // a to 1 (10, 0); b to 2 (10, 7); c to 2 (10, 12); d to 1 (14, 12); e to 2 (14, 13).
    assert.deepEqual(partition(['e', 'd', 'c', 'b', 'a'], seconds, 2), [['a', 'd'], ['b', 'c', 'e']]);
    assert.deepEqual(planned(['e', 'd', 'c', 'b', 'a'], seconds, 2).map((shard) => shard.seconds), [14, 13], 'each shard with its seconds');
    // A tie on the duration goes by path; a tie on the load to the lower shard.
    assert.deepEqual(partition(['y', 'x'], new Map([['x', 1], ['y', 1]]), 2), [['x'], ['y']]);
});

// @lesson -- red with a file the table does not know given the table's mean (shards.ts, planned): a suite written since, of any length,
// planned at the mean, a shard of it past its limit on the runner with the plan saying otherwise.
test('a file the durations do not know is refused, named: each test file has its own time, never their mean', () => {
    const seconds = new Map([['a', 10], ['b', 9], ['c', 1]]);
    assert.throws(() => planned(['a', 'b', 'c', 'new', 'newer'], seconds, 2), /^Error: no time for new, newer in tools\/tests\/durations\.json: /);
    assert.deepEqual(partition(['a', 'b', 'c'], seconds, 2), [['a'], ['b', 'c']], 'the control: the files it knows, planned');
});

test('more shards than files leaves shards empty and every file still in one; a file given twice is one file', () => {
    assert.deepEqual(partition(['a', 'b', 'a'], new Map([['a', 1], ['b', 1]]), 4), [['a'], ['b'], [], []]);
});

test('the committed table reads; one whose entry has no duration or no source it holds, whose source is neither the runner\'s nor an estimate, has no day or says not what it is drawn from, or whose setup or teardown is none, is refused', () => {
    const { measured, setup, teardown, seconds } = readDurations(REPO);
    assert.ok(measured.length > 0);
    assert.ok(setup > 0 && teardown > 0);
    assert.ok(seconds.size > 0);
    const durations = (sources: string, files: string): string => `{"measured": "x", "sources": ${sources}, "setup": 1, "teardown": 1, "files": ${files}}`;
    const runner = '{"r": {"kind": "runner", "date": "2026-12-11", "from": "run 1"}}';
    const dir = mkdtempSync(join(tmpdir(), 'durations-'));
    try {
        mkdirSync(join(dir, 'tools/tests'), { recursive: true });
        for (const [body, why] of [
            ['{"files": {}}', /expected/], [durations('{}', 'null'), /expected/], [durations('null', '{}'), /expected/],
            ['{"measured": "x", "setup": 1, "teardown": 1, "files": {}}', /expected/],
            ['{"measured": "x", "sources": {}, "setup": 1, "teardown": 1, "seconds": {"a.test.ts": 3}}', /expected/],
            ['{"measured": "x", "sources": {}, "teardown": 1, "files": {}}', /expected/], ['{"measured": "x", "sources": {}, "setup": -1, "teardown": 1, "files": {}}', /expected/],
            ['{"measured": "x", "sources": {}, "setup": "160", "teardown": 1, "files": {}}', /expected/],
            ['{"measured": "x", "sources": {}, "setup": 1e999, "teardown": 1, "files": {}}', /expected/],
            ['{"measured": "x", "sources": {}, "setup": 1, "files": {}}', /expected/], ['{"measured": "x", "sources": {}, "setup": 1, "teardown": -1, "files": {}}', /expected/],
            ['{"measured": "x", "sources": {}, "setup": 1, "teardown": "101", "files": {}}', /expected/],
            [durations(runner, '{"a.test.ts": 3}'), /a\.test\.ts names no source/], [durations(runner, '{"a.test.ts": null}'), /a\.test\.ts names no source/],
            [durations(runner, '{"a.test.ts": {"seconds": 3}}'), /a\.test\.ts names no source/],
            [durations(runner, '{"a.test.ts": {"seconds": 3, "source": "x"}}'), /a\.test\.ts names the source "x", which the table does not hold/],
            [durations(runner, '{"a.test.ts": {"seconds": -1, "source": "r"}}'), /a\.test\.ts has no duration/],
            [durations(runner, '{"a.test.ts": {"seconds": "3", "source": "r"}}'), /a\.test\.ts has no duration/],
            [durations('{"r": {"kind": "guess", "date": "2026-12-11", "from": "run 1"}}', '{}'), /the source "r" is neither the runner's nor an estimate/],
            [durations('{"r": null}', '{}'), /the source "r" is neither the runner's nor an estimate/],
            [durations('{"r": {"kind": "estimated", "date": "yesterday", "from": "a machine"}}', '{}'), /the source "r" has no day/],
            [durations('{"r": {"kind": "estimated", "date": "2026-02-30", "from": "a machine"}}', '{}'), /the source "r" has no day/],
            [durations('{"r": {"kind": "runner", "date": "2026-12-11", "from": "  "}}', '{}'), /the source "r" says not what it is drawn from/],
            [durations('{"r": {"kind": "runner", "date": "2026-12-11", "from": 1}}', '{}'), /the source "r" says not what it is drawn from/],
        ] as const) {
            writeFileSync(join(dir, DURATIONS), body);
            assert.throws(() => readDurations(dir), why, body);
        }
        for (const blob of ['"0123ABCD"', '"0123abc"', '1234']) {
            const body = durations('{"e": {"kind": "estimated", "date": "2026-12-11", "from": "a machine"}}', `{"b.test.ts": {"seconds": 1, "source": "e", "code": ${blob}}}`);
            writeFileSync(join(dir, DURATIONS), body);
            assert.throws(() => readDurations(dir), /b\.test\.ts names no code's digest/, body);
        }
        writeFileSync(join(dir, DURATIONS), durations('{"r": {"kind": "runner", "date": "2026-12-11", "from": "run 1"}, "e": {"kind": "estimated", "date": "2024-02-29", "from": "a machine"}}',
            '{"a.test.ts": {"seconds": 3, "source": "r"}, "b.test.ts": {"seconds": 0, "source": "e", "code": "0123abcd"}}'));
        const read = readDurations(dir);
        assert.deepEqual([[...read.seconds], [...read.sourceOf], [...read.sources], [...read.codes]], [[['a.test.ts', 3], ['b.test.ts', 0]], [['a.test.ts', 'r'], ['b.test.ts', 'e']],
            [['r', { kind: 'runner', date: '2026-12-11', from: 'run 1' }], ['e', { kind: 'estimated', date: '2024-02-29', from: 'a machine' }]], [['b.test.ts', '0123abcd']]],
        'the control: a table of both kinds read whole, a leap day among its days, an estimate\'s code beside it');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with an entry of the committed table that does not say where its time comes from: an estimate made on a developer's
// machine reads as the runner's measure, and the margin the shards are held to rests on it unseen.
test('every entry of the committed table names its source, the runner\'s runs or an estimate, with its day, and every source is an entry\'s', () => {
    const { seconds, sources, sourceOf } = readDurations(REPO);
    assert.deepEqual([...seconds.keys()].filter((file) => !sources.has(sourceOf.get(file) ?? '')), [], 'an entry that names no source the table holds');
    const named = new Set(sourceOf.values());
    assert.deepEqual([...sources.keys()].filter((name) => !named.has(name)), [], 'a source no entry names');
    assert.ok([...sources.values()].some((source) => source.kind === 'runner'), 'the control: the runner measured some of the entries');
});

// @lesson -- red with a table that is not what the runner's runs draw (table.ts): an entry kept from runs of another tree, or written by
// hand, stands in the plan at a time the runner no longer takes; the plan holds what the runs draw, and an estimate where they never ran a code.
test('the committed table is what the runner\'s runs draw for this tree, byte for byte: each file the runs ran at its code theirs, each other one an estimate the table gives', () => {
    const [jobs, tree] = [readRuns(REPO), treeCodes(REPO)];
    const drawn = drawTable(jobs, tree, readDurations(REPO));
    assert.equal(readFileSync(join(REPO, DURATIONS), 'utf8'), tableText(drawn));
    // The control: the runs' entries are the files a job of theirs ran at the code the tree holds, none other.
    const ran = [...tree].filter(([file, code]) => jobs.some((job) => job.files[file]?.[1] === code)).map(([file]) => file).sort();
    assert.deepEqual([...drawn.sourceOf].filter(([, source]) => source === RUNNER_SOURCE).map(([file]) => file).sort(), ran);
    assert.ok(ran.length > 0, 'the control: the runs ran some of the files at their code');
});

// @lesson -- red with a time that follows a file's text (table.ts, codeOf): a comment changed asked a new time, made by hand, before the
// draw took the file again; and red with a change of code read as none: a suite given lessons kept its old time.
test('a time follows a suite\'s code: a comment or a line\'s layout changed asks for no new time, the runs\' kept; a token changed asks one, the draw naming the command', () => {
    const [jobs, tree, committed] = [readRuns(REPO), treeCodes(REPO), readDurations(REPO)];
    const file = [...drawTable(jobs, tree, committed).sourceOf].find(([, source]) => source === RUNNER_SOURCE)![0];
    const text = readFileSync(join(REPO, file), 'utf8');
    const relaid = `// A comment of its own, and a line laid out otherwise.\n\n${text.replace(/^import /m, '/** a declaration\'s comment */ /* a comment */ import  ')}\n// another\n`;
    assert.equal(codeOf(file, relaid), tree.get(file), 'a comment and a line\'s layout');
    assert.equal(drawTable(jobs, new Map([...tree, [file, codeOf(file, relaid)]]), committed).sourceOf.get(file), RUNNER_SOURCE, 'the runs\' time kept');
    for (const changed of [`${text}\nexport const planted = 1;\n`, text.replace(/'([^'\n]*)'/, '\'$1 \'')]) {
        assert.notEqual(codeOf(file, changed), tree.get(file), 'a token changed, a string\'s text among them');
        assert.throws(() => drawTable(jobs, new Map([...tree, [file, codeOf(file, changed)]]), committed), /no time for .*: `\.\/tools\/node tools\/tests\/table\.ts time` gives it one/);
    }
});

// @lesson -- red with an estimate kept whatever code the tree holds (table.ts, drawTable): a file changed since its estimate -- a suite
// split in two, a suite given lessons -- keeps the time of its old code.
test('an estimate holds for the code it was made at: the draw keeps it where the tree holds that code, and refuses the file at another', () => {
    const jobs = readRuns(REPO);
    const tree = treeCodes(REPO);
    const committed = readDurations(REPO);
    const file = 'tools/tests/planted.test.ts';
    const estimated = withEstimates(committed, new Map([...tree, [file, '0123abcd']]), { source: 'estimated-test', date: '2026-12-17', from: 'TEST', files: { [file]: 12.5 } });
    assert.equal(drawTable(jobs, new Map([...tree, [file, '0123abcd']]), estimated).seconds.get(file), 12.5, 'the control: kept at its text');
    assert.throws(() => drawTable(jobs, new Map([...tree, [file, '4567cdef']]), estimated), /no time for tools\/tests\/planted\.test\.ts: .* no estimate made at it/);
});

/** A repository of its own: a test file of `body` at each path, git's, its commit main; and the runs' data of `jobs`, an empty table beside. */
function planted(files: Readonly<Record<string, string>>): { readonly repo: string; readonly main: string } {
    const repo = mkdtempSync(join(realpathSync(tmpdir()), 'genesysbrain-table-'));
    const git = (...args: string[]) => {
        const r = spawnSync('git', ['-C', repo, '-c', 'user.name=lesson', '-c', 'user.email=lesson@localhost', ...args], { encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.trim();
    };
    git('init', '-q');
    for (const [file, body] of Object.entries(files)) {
        mkdirSync(join(repo, posix.dirname(file)), { recursive: true });
        writeFileSync(join(repo, file), body);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'main');
    return { repo, main: git('rev-parse', 'HEAD') };
}

// @lesson -- red with `time`'s wiring broken (table.ts, timeUntimed): a changed suite estimated by anything but its times at main's code
// and the tree's, in turn, or a new one by anything but its neighbours, each run once in the run; a file the draw refuses left without an
// estimate; a suite it runs reading a table not whole, or not told that `time` runs it.
test('`time` gives each file the draw refuses an estimate: a changed suite by its times here at main\'s code and the tree\'s, in turn; a new one by its neighbours, each run once; the table whole as it runs', { timeout: 120_000 }, async () => {
    const suite = (lessons: number) => `import { test } from 'node:test';\n${Array.from({ length: lessons }, (_, i) => `test('lesson ${i}', () => {});\n`).join('')}`;
    const files = Object.fromEntries(['a', 'b', 'c', 'd'].map((name, i) => [`tools/p/${name}.test.ts`, suite(i + 1)]));
    const { repo, main } = planted({ ...files, 'tools/tests/durations.json': '', 'tools/tests/runner-runs.jsonl': '' });
    try {
        const measured = (seconds: number) => Object.fromEntries(Object.entries(files).map(([file, body]) => [file, [seconds, codeOf(file, body)] as const]));
        // The changed suite at 10 s, its neighbours at 20: main's time and theirs told apart.
        const timesAtMain = { ...measured(20), 'tools/p/a.test.ts': [10, codeOf('tools/p/a.test.ts', files['tools/p/a.test.ts']!)] as const };
        const jobs = [jobLine(job('1', timesAtMain)), jobLine(job('2', timesAtMain))];
        writeFileSync(join(repo, 'tools/tests/runner-runs.jsonl'), `${jobs.join('\n')}\n`);
        writeFileSync(join(repo, DURATIONS), '{"measured": "planted", "sources": {}, "setup": 1, "teardown": 1, "files": {}}\n');
        writeFileSync(join(repo, 'tools/p/a.test.ts'), suite(9));
        // The new suite red unless the run that times it is told so, by the process that started it.
        writeFileSync(join(repo, 'tools/p/e.test.ts'), `${suite(2)}test('told', () => { if (process.env.${TIMING_VARIABLE} !== process.env.${PROCESS_MARK} `
            + `|| process.env.${TIMING_VARIABLE} === undefined) throw new Error('not told'); });\n`);
        writeFileSync(join(repo, 'tools/p/f.test.ts'), suite(3));
        // A node --test started with the runner's own variables runs no file (run.test.ts): taken out while `time` runs its files.
        const context = Object.entries(process.env).filter(([name]) => name.startsWith('NODE_TEST'));
        for (const [name] of context) delete process.env[name];
        assert.deepEqual(codesAt(repo, main, ['tools/p/a.test.ts', 'tools/p/b.test.ts']), new Map(['a', 'b'].map((name) => [`tools/p/${name}.test.ts`, codeOf('', files[`tools/p/${name}.test.ts`]!)])),
            'main\'s codes read off git, file after file');
        const said: string[] = [];
        const kept: string[][] = [];
        // The table on disk at the first run and as each estimate is made: drawn, whole, each file at its provisional time until it is timed.
        const onDisk = () => {
            const text = readFileSync(join(repo, DURATIONS), 'utf8');
            assert.equal(text, tableText(drawTable(readRuns(repo), treeCodes(repo), readDurations(repo))), 'drawn, byte for byte');
            const d = readDurations(repo);
            kept.push(['a', 'e', 'f'].map((name) => `${d.sourceOf.get(`tools/p/${name}.test.ts`)} ${d.seconds.get(`tools/p/${name}.test.ts`)}`));
        };
        const keep = (line: string) => { if (said.length === 0 || line.startsWith('timed ')) onDisk(); said.push(line); };
        const outer = process.env[TIMING_VARIABLE];
        // The tree's changes committed on top of main, and main named by a tag: each estimate names main's commit, never the tree's.
        for (const args of [['add', '-A'], ['-c', 'user.name=lesson', '-c', 'user.email=lesson@localhost', 'commit', '-q', '-m', 'tree'], ['tag', 'base', main]]) {
            assert.equal(spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).status, 0, args.join(' '));
        }
        await assert.rejects(timeUntimed(repo, 'no-such-ref', () => {}), /^Error: no-such-ref names no commit of /, 'a ref that names no commit');
        const table = await timeUntimed(repo, 'base', keep).finally(() => { for (const [name, value] of context) process.env[name] = value; });
        assert.deepEqual(kept.map((k) => k.map((entry) => entry.replace(/^estimated-(\d) [\d.]+$/, 'estimated-$1'))),
            [[`${PROVISIONAL} 10`, `${PROVISIONAL} 20`, `${PROVISIONAL} 20`], ['estimated-1', `${PROVISIONAL} 20`, `${PROVISIONAL} 20`],
                ['estimated-1', 'estimated-2', `${PROVISIONAL} 20`], ['estimated-1', 'estimated-2', 'estimated-3']],
            'each estimate in the table on disk as it is made, each file first at main\'s time or its neighbours\' median');
        assert.equal(process.env[TIMING_VARIABLE], outer, 'the variable as it was before the run');
        const runs = said.filter((line) => line.startsWith('  ')).map((line) => line.replace(/: [\d.]+ s$/, ''));
        assert.deepEqual(runs, [...['here', 'at main\'s code', 'at main\'s code', 'here', 'here', 'at main\'s code'].map((where) => `  tools/p/a.test.ts ${where}`),
            ...['b', 'c', 'd'].map((name) => `  tools/p/${name}.test.ts here, a neighbour`), ...['e', 'e', 'e', 'f', 'f', 'f'].map((name) => `  tools/p/${name}.test.ts here`)],
            'each run, in its order, the neighbours the two new suites share once');
        const from = (file: string) => table.sources.get(table.sourceOf.get(file)!)!;
        assert.match(from('tools/p/a.test.ts').from, new RegExp(`^its time at the code of ${main.slice(0, 8)}, 10 s \\(the runs'\\), x[\\d.]+: its time alone at this tree's code over that code's, `));
        assert.match(from('tools/p/e.test.ts').from, /^its time alone here, [\d.]+ s, the median of 3, x[\d.]+: the median, the table's over here, of 3 files the runs measured at their code, its neighbours by name \(tools\/p\/b\.test\.ts 20\/[\d.]+, tools\/p\/c\.test\.ts 20\/[\d.]+, tools\/p\/d\.test\.ts 20\/[\d.]+\), each timed once, on /);
        const sampleOf = (file: string) => / x[\d.]+: (.*)$/.exec(from(file).from)![1];
        assert.equal(sampleOf('tools/p/f.test.ts'), sampleOf('tools/p/e.test.ts'), 'the neighbours\' one time each, the same for both');
        assert.deepEqual(['a', 'e', 'f'].map((name) => [from(`tools/p/${name}.test.ts`).kind, table.codes.get(`tools/p/${name}.test.ts`)]),
            ['a', 'e', 'f'].map((name) => ['estimated', codeOf(`tools/p/${name}.test.ts`, readFileSync(join(repo, `tools/p/${name}.test.ts`), 'utf8'))]));
        assert.ok(table.seconds.get('tools/p/a.test.ts')! >= 10, 'grown: never less than its old time');
        assert.deepEqual(untimed(readRuns(repo), treeCodes(repo), table), [], 'none left without a time');
        assert.ok(!spawnSync('git', ['-C', repo, 'worktree', 'list'], { encoding: 'utf8' }).stdout.includes('genesysbrain-main-'), 'the tree at main gone');
        // A suite red here is given no time: the run stops, naming it, and the tree at main goes all the same.
        writeFileSync(join(repo, 'tools/p/g.test.ts'), "import { test } from 'node:test';\ntest('red', () => { throw new Error('red'); });\n");
        for (const [name] of context) delete process.env[name];
        await assert.rejects(timeUntimed(repo, main, () => {}).finally(() => { for (const [name, value] of context) process.env[name] = value; }), /tools\/p\/g\.test\.ts ran red here/);
        assert.ok(!spawnSync('git', ['-C', repo, 'worktree', 'list'], { encoding: 'utf8' }).stdout.includes('genesysbrain-main-'), 'the tree at main gone after a red run');
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});

/** A job of the median machine, its files at their texts, and what it stopped at the bound of a file. */
const job = (run: string, files: Record<string, readonly [number, string]>, stopped?: Record<string, readonly [number, string]>): Job => ({
    run, attempt: 1, commit: 'c'.repeat(40), date: '2026-12-17', shard: '1/1', machine: 'AMD EPYC 7763 64-Core Processor', setup: 1, teardown: 1, files,
    ...(stopped === undefined ? {} : { stopped }) });

// @lesson -- red with a file the runner stopped at its bound left out of the runs' data (table.ts, jobOf): a stop at the bound refuses
// that code, which its faster runs alone would plan inside it.
test('a file the runner stopped at the bound of a file is kept so in the runs\' data, and the draw refuses that text rather than plan it by its faster runs', () => {
    const empty = { measured: '', setup: 0, teardown: 0, seconds: new Map<string, number>(), sources: new Map(), sourceOf: new Map<string, string>(), codes: new Map<string, string>() };
    const [x, y] = ['x.test.ts', 'y.test.ts'];
    const ran = [job('1', { [x]: [10, 'aaaaaaaa'], [y]: [20, 'bbbbbbbb'] }), job('2', { [x]: [11, 'aaaaaaaa'], [y]: [21, 'bbbbbbbb'] })];
    const tree = new Map([[x, 'aaaaaaaa'], [y, 'bbbbbbbb']]);
    assert.ok(drawTable(ran, tree, empty).seconds.get(x)! > 0, 'the control: drawn by its runs');
    const stopping = [...ran, job('3', { [y]: [22, 'bbbbbbbb'] }, { [x]: [360, 'aaaaaaaa'] })];
    assert.deepEqual(stoppedAt(stopping, x, 'aaaaaaaa'), ['run 3\'s shard 1/1']);
    assert.throws(() => drawTable(stopping, tree, empty), /stopped at the bound of a file at the code the tree holds: x\.test\.ts \(run 3's shard 1\/1\)/);
    assert.equal(drawTable(stopping, new Map([[x, 'cccccccc'], [y, 'bbbbbbbb']]), withEstimates(empty, new Map([[x, 'cccccccc']]), { source: 'e', date: '2026-12-17', from: 'TEST', files: { [x]: 5 } })).seconds.get(x), 5,
        'the control: at another code, its estimate');
    // An account as the runner writes it: the file it stopped kept with the bound, its other files ended.
    const account = { shard: '4/21', machine: 'AMD EPYC 7763 64-Core Processor', made: { run: '9', attempt: '1', commit: 'c'.repeat(40) },
        ended: [{ file: y, ms: 22_000 }], stopped: { file: x, why: 'bound', boundS: 360 } };
    assert.deepEqual(jobOf(account, { setup: 1, teardown: 1, date: '2026-12-17' }, tree).stopped, { [x]: [360, 'aaaaaaaa'] });
    assert.equal(jobOf({ ...account, stopped: null }, { setup: 1, teardown: 1, date: '2026-12-17' }, tree).stopped, undefined, 'the control: none stopped');
    // The runs' data as committed holds the one the runner stopped.
    assert.deepEqual(stoppedAt(readRuns(REPO), 'services/core/src/session/killerForms.test.ts', '20228620'), ['run 49945320945\'s shard 4/21']);
});

// @lesson -- red with a job that finished no file read for a speed (table.ts, speeds): the draw stops at it, no file of a second or more to
// read its speed by, and never reaches the file it stopped, which a split would answer.
test('a job that finished no file, its account\'s ended empty, is the evidence of its stop alone: given no speed, its stop refuses the file\'s code', () => {
    const empty = { measured: '', setup: 0, teardown: 0, seconds: new Map<string, number>(), sources: new Map(), sourceOf: new Map<string, string>(), codes: new Map<string, string>() };
    const [x, y] = ['x.test.ts', 'y.test.ts'];
    const tree = new Map([[x, 'aaaaaaaa'], [y, 'bbbbbbbb']]);
    const ran = [job('1', { [x]: [10, 'aaaaaaaa'], [y]: [20, 'bbbbbbbb'] }), job('2', { [x]: [11, 'aaaaaaaa'], [y]: [21, 'bbbbbbbb'] })];
    const account = { shard: '8/31', machine: 'AMD EPYC 7763 64-Core Processor', made: { run: '9', attempt: '1', commit: 'c'.repeat(40) },
        ended: [], stopped: { file: x, why: 'bound', boundS: 360 } };
    const stopped = jobOf(account, { setup: 1, teardown: 1, date: '2026-12-19' }, tree);
    assert.deepEqual([stopped.files, stopped.stopped], [{}, { [x]: [360, 'aaaaaaaa'] }]);
    const read = (() => { try { return speeds([...ran, stopped]).speed.has(jobKey(stopped)); } catch (error) { return String(error); } })();
    assert.equal(read, false, 'no speed read off it');
    assert.throws(() => drawTable([...ran, stopped], tree, empty), /stopped at the bound of a file at the code the tree holds: x\.test\.ts \(run 9's shard 8\/31\)/);
    assert.ok(drawTable([...ran, stopped], new Map([[y, 'bbbbbbbb']]), empty).seconds.get(y)! > 0, 'the control: the other file drawn by its runs');
});

// @lesson -- red with the setup drawn from the last run, or from the median one, in place of the slowest job (table.ts, drawTable): a run whose
// jobs installed the build of pg_textsearch that the runner's cache keeps would draw a plan that a run without that cache does not keep.
test('the plan counts a job that builds pg_textsearch: runs whose jobs installed a kept build, however many, leave the setup and the teardown the slowest seen', () => {
    const empty = { measured: '', setup: 0, teardown: 0, seconds: new Map<string, number>(), sources: new Map(), sourceOf: new Map<string, string>(), codes: new Map<string, string>() };
    const ran = (run: string, setup: number, teardown: number): Job => ({ ...job(run, { 'x.test.ts': [10, 'aaaaaaaa'] }), setup, teardown });
    const spent = (jobs: readonly Job[]) => { const { setup, teardown } = drawTable(jobs, new Map([['x.test.ts', 'aaaaaaaa']]), empty); return [setup, teardown]; };
    assert.deepEqual(spent([ran('1', 170, 3)]), [170 + OWN_SETUP_S, 3]);
    assert.deepEqual(spent([ran('1', 170, 3), ran('2', 130, 2), ran('3', 129, 2), ran('4', 128, 2)]), [170 + OWN_SETUP_S, 3]);
    assert.deepEqual(spent([ran('2', 130, 2), ran('3', 129, 2)]), [130 + OWN_SETUP_S, 2], 'the control: with no job that built among them');
});

// @lesson -- red with a run added twice (table.ts, add): its measures counted twice among a file's last three.
test('a run the runs\' data holds is refused when added again', () => {
    const jobs = readRuns(REPO);
    assert.throws(() => refuseHeld(jobs, '49945320945'), /run 49945320945 is in tools\/tests\/runner-runs\.jsonl already/);
    refuseHeld(jobs, '1');
});

// @lesson -- red with the line `add` writes dropping the file the runner stopped (table.ts, jobLine), with `add` taking a run the data
// holds or a job twice, or a job's steps of another attempt or another commit (table.ts, runLines): the draw reads that code by its faster
// runs, a run's measures count twice among a file's last three, or a job's setup is another attempt's.
test('`add` writes each job once a line, by its own attempt and commit, that keeps the file the runner stopped, as the draw reads it back, and refuses a run the data holds', () => {
    const [x, y] = ['x.test.ts', 'y.test.ts'];
    const account = { shard: '4/21', machine: 'AMD EPYC 7763 64-Core Processor', made: { run: '9', attempt: '2', commit: 'c'.repeat(40) },
        ended: [{ file: y, ms: 22_000 }], stopped: { file: x, why: 'bound', boundS: 360 } };
    const attempt = (n: number, minutes: number): ListedJob => ({ name: 'tests (4)', run_attempt: n, head_sha: 'c'.repeat(40), started_at: `2026-12-17T1${n}:00:00Z`,
        completed_at: `2026-12-17T1${n}:12:00Z`, steps: [{ name: 'the tests of one shard', started_at: `2026-12-17T1${n}:0${minutes}:00Z`, completed_at: `2026-12-17T1${n}:11:00Z` }] });
    const listed = [attempt(1, 1), attempt(2, 3)];
    const codes = (commit: string, files: readonly string[]) => new Map(files.map((file) => [file, `${file[0]!.repeat(4)}${commit.slice(0, 4)}`]));
    const lines = runLines([], '9', [['tests-report-4.json', account]], listed, codes);
    const read = lines.map((line) => JSON.parse(line) as Job);
    assert.deepEqual(read.map((j) => [j.attempt, j.stopped, j.files, j.setup, j.teardown, j.date]), [[2, { [x]: [360, 'xxxxcccc'] }, { [y]: [22, 'yyyycccc'] }, 180, 60, '2026-12-17']],
        'its own attempt\'s job: its setup 180 s, not the first attempt\'s 60');
    assert.deepEqual(stoppedAt(read, x, 'xxxxcccc'), ['run 9\'s shard 4/21'], 'the line read back as the draw reads the runs\' data');
    assert.throws(() => runLines(read, '9', [['tests-report-4.json', account]], listed, codes), /run 9 is in tools\/tests\/runner-runs\.jsonl already/);
    assert.throws(() => runLines([], '8', [['tests-report-4.json', account]], listed, codes), /tests-report-4\.json is run 9's account, not 8's/, 'the control: another run\'s account');
    assert.throws(() => runLines([], '9', [['a.json', account], ['b.json', account]], listed, codes), /b\.json and a\.json are both attempt 2's account of shard 4\/21: each job once/);
    assert.throws(() => runLines([], '9', [['a.json', account]], [attempt(1, 1)], codes), /run 9 lists no step of its tests for tests \(4\) at attempt 2/);
    assert.throws(() => runLines([], '9', [['a.json', account]], [{ ...attempt(2, 3), head_sha: 'd'.repeat(40) }], codes), /a\.json is of c{40}, its job of d{40}/);
    // The listing as `gh api --paginate --slurp` gathers it, every page: a run's third attempt lists past a page of a hundred jobs.
    const pages = JSON.stringify([{ total_count: 2, jobs: [attempt(1, 1)] }, { total_count: 2, jobs: [attempt(2, 3)] }]);
    assert.deepEqual(listedJobs(pages).map((j) => j.run_attempt), [1, 2], 'every page');
    assert.deepEqual(listedJobs(JSON.stringify({ total_count: 1, jobs: [attempt(1, 1)] })).map((j) => j.run_attempt), [1], 'the control: one page');
    // `add` itself, on a repository of its own: the account of attempt 2, whose job the listing's second page holds, added once.
    const { repo, main } = planted({ [y]: 'export {};\n', 'tools/tests/runner-runs.jsonl': '' });
    try {
        const at = mkdtempSync(join(realpathSync(tmpdir()), 'genesysbrain-add-'));
        writeFileSync(join(at, 'tests-report-4.json'), JSON.stringify({ ...account, made: { ...account.made, commit: main }, stopped: null }));
        const commitOf = (job: ListedJob) => ({ ...job, head_sha: main });
        writeFileSync(join(repo, 'jobs.json'), JSON.stringify([{ total_count: 2, jobs: [commitOf(attempt(1, 1))] }, { total_count: 2, jobs: [commitOf(attempt(2, 3))] }]));
        assert.equal(addRun(repo, '9', at, join(repo, 'jobs.json')), 1, 'its job found on the second page');
        assert.deepEqual(readRuns(repo).map((j) => [j.run, j.attempt, j.setup]), [['9', 2, 180]]);
        rmSync(at, { recursive: true, force: true });
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});

// @lesson -- red with a new file's neighbours chosen by anything but the rule (table.ts, neighboursOf), or an estimate that keeps a grown
// suite's old time (estimateOf): two units timing one file would plan it at two times, and a suite given lessons would run past its share.
test('`time`\'s rules: a new file against its neighbours by name, in its directory or where it holds too few the one above; a changed one against main\'s code, the larger kept', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => `x/${String(i + 1).padStart(2, '0')}.test.ts`);
    assert.deepEqual(neighboursOf('x/05b.test.ts', twelve), ['02', '03', '04', '05', '06', '07', '08', '09'].map((n) => `x/${n}.test.ts`), 'the eight nearest by name');
    const few = ['a/b/1.test.ts', 'a/b/c/2.test.ts', 'a/3.test.ts', 'a/4.test.ts', 'z/5.test.ts'];
    assert.deepEqual(neighboursOf('a/b/new.test.ts', few), ['a/3.test.ts', 'a/4.test.ts', 'a/b/1.test.ts', 'a/b/c/2.test.ts'], 'its directory holding one of its own: the one above, at any depth');
    assert.deepEqual(neighboursOf('a/b/c/new.test.ts', [...few, 'a/b/c/6.test.ts', 'a/b/c/7.test.ts']), ['a/b/c/2.test.ts', 'a/b/c/6.test.ts', 'a/b/c/7.test.ts'], 'three of its own');
    assert.deepEqual(neighboursOf('q/new.test.ts', ['q/1.test.ts', 'q/2.test.ts', 'q/sub/3.test.ts', 'r/4.test.ts']), ['q/1.test.ts', 'q/2.test.ts', 'q/sub/3.test.ts', 'r/4.test.ts'],
        'its directory holding two of its own and one below them: the one above');
    assert.deepEqual(estimateOf(12, { main: { seconds: 100, here: 10 } }), { seconds: 120, ratio: 1.2 }, 'grown: its old time times the ratio');
    assert.deepEqual(estimateOf(8, { main: { seconds: 100, here: 10 } }), { seconds: 100, ratio: 0.8 }, 'faster: its old time kept');
    assert.deepEqual(estimateOf(5, { neighbours: [{ table: 20, here: 10 }, { table: 40, here: 10 }, { table: 90, here: 10 }] }), { seconds: 20, ratio: 4 }, 'the median ratio');
    const [jobs, tree, committed] = [readRuns(REPO), treeCodes(REPO), readDurations(REPO)];
    // A run `time` started reads the files it has yet to time at their provisional times; every other run, the CI's, holds none left.
    const left = untimed(jobs, tree, committed);
    if (!timedByTime(process.env)) assert.deepEqual(left, [], 'every file of the tree timed: `./tools/node tools/tests/table.ts time` times the rest (docs/architecture/building-and-checking.md)');
    // The controls, past the files a run of `time` has yet to time.
    const grown = new Map([...tree, ['x/new.test.ts', '0123abcd']]);
    const asks = (table: typeof committed) => untimed(jobs, grown, table).filter((file) => !left.includes(file));
    assert.deepEqual(asks(committed), ['x/new.test.ts'], 'the control: a file of no time');
    assert.deepEqual(asks(withEstimates(committed, grown, { source: PROVISIONAL, date: '2026-12-17', from: 'TEST', files: { 'x/new.test.ts': 1 } })), ['x/new.test.ts'],
        'a provisional time left by a run of `time` stopped');
    assert.deepEqual(asks(withEstimates(committed, grown, { source: 'e', date: '2026-12-17', from: 'TEST', files: { 'x/new.test.ts': 1 } })), [], 'the control: an estimate');
    assert.deepEqual(asks(withEstimates(committed, new Map([['x/new.test.ts', 'ffffffff']]), { source: 'e', date: '2026-12-17', from: 'TEST', files: { 'x/new.test.ts': 1 } })),
        ['x/new.test.ts'], 'an estimate made at another code');
    assert.equal(timedByTime({ [TIMING_VARIABLE]: '1', [PROCESS_MARK]: '1' }), true);
    assert.equal(timedByTime({ [TIMING_VARIABLE]: '1', [PROCESS_MARK]: '2' }), false, 'named by another process than the run\'s');
    assert.equal(timedByTime({ [PROCESS_MARK]: '2' }), false, 'the CI\'s');
    assert.equal(timedByTime({}), false, 'a process no run started');
});

/** The margin: every shard ends two minutes inside the tests job's limit, on the slowest machine seen, its slowest setup and teardown. */
const MARGIN_S = 120;

/** The tests job's limit, in seconds, and its number of shards, read off the workflow, the one place each is written. */
function testsJob(repo: string): { readonly limitS: number; readonly count: number } {
    const job = workflowJobs(readFileSync(join(repo, '.github/workflows/ci.yml'), 'utf8')).get('tests') ?? [];
    const limits = job.map((l) => /^ {4}timeout-minutes: (\d+)$/.exec(l)?.[1]).filter((m) => m !== undefined);
    const matrix = job.map((l) => /^ {8}shard: \[(.*)\]$/.exec(l)?.[1]).filter((m) => m !== undefined);
    assert.equal(limits.length, 1, 'the tests job names its limit once');
    assert.equal(matrix.length, 1, 'the tests job names its shards once');
    return { limitS: Number(limits[0]) * 60, count: matrix[0]!.split(',').length };
}

/** The shards, from 1, whose seconds with the setup and the teardown end less than MARGIN_S inside `limitS`, each with them. */
function pastTheMargin(shards: readonly Planned[], setup: number, teardown: number, limitS: number): Array<{ readonly shard: number; readonly planned: number }> {
    return shards.map((shard, i) => ({ shard: i + 1, planned: setup + shard.seconds + teardown })).filter((shard) => shard.planned > limitS - MARGIN_S);
}

// @lesson -- red with a table whose longest shard, with what precedes its tests and what follows its last, ends less than the margin
// inside the tests job's limit (pastTheMargin): on the slowest machine seen that shard is cancelled at the limit, leaves no account, and
// the run is red; a job's step after its tests -- the service's log printed as its containers stop -- spends the job's time as a test does.
test('every shard of the workflow\'s count, by the committed table, ends with what precedes its tests and what follows its last two minutes inside the tests job\'s limit', (t) => {
    const { limitS, count } = testsJob(REPO);
    const { setup, teardown, seconds } = readDurations(REPO);
    const shards = planned(testFiles(REPO), seconds, count);
    const longest = Math.max(...shards.map((shard) => shard.seconds));
    // The plan's numbers as the table gives them at this tree, said on every run, so that none is written by hand.
    const end = longest + setup + teardown;
    t.diagnostic(`${count} shards by the committed table: the longest ${longest.toFixed(1)} s, ${end.toFixed(1)} s with its setup and teardown, `
        + `${(limitS - MARGIN_S - end).toFixed(1)} s inside the margin and ${(limitS - end).toFixed(1)} s inside the limit of ${limitS} s`);
    assert.deepEqual(pastTheMargin(shards, setup, teardown, limitS), [],
        `${count} shards, the longest ${longest.toFixed(0)} s between ${setup} s of setup and ${teardown} s after it, in a limit of ${limitS} s`);
});

test('the margin read on a table of its own: a shard whose seconds, setup and teardown pass the limit less the margin is named, one at its edge is not', () => {
    // A limit of 600 s less the margin leaves 480: a file of 301 s between a setup of 150 and a teardown of 30 ends at 481, past it; one
    // of 300 at 480, its edge.
    const shards = planned(['a', 'b'], new Map([['a', 301], ['b', 300]]), 2);
    assert.deepEqual(pastTheMargin(shards, 150, 30, 600), [{ shard: 1, planned: 481 }]);
    assert.deepEqual(pastTheMargin(shards, 149, 30, 600), [], 'a second less of setup: both inside');
    assert.deepEqual(pastTheMargin(shards, 150, 29, 600), [], 'a second less of teardown: both inside');
});

/**
 * The share of the bound of a file (run.ts, FILE_BOUND_S) a file plans inside on the slowest machine seen: the bound less the same part of
 * it the margin keeps of the tests job's limit, so that a file a slower machine than any seen takes longer ends inside it too.
 */
const fileShare = (limitS: number): number => FILE_BOUND_S * (1 - MARGIN_S / limitS);

// @lesson -- red with a table that plans a file past its share of the bound of a file (fileShare): on the slowest machine seen, that file
// is stopped at the bound whatever the count of shards, and the run with it.
test('every file of the committed table plans inside its share of the bound of a file, on the slowest machine the runner was seen to be', () => {
    const { limitS } = testsJob(REPO);
    const { seconds } = readDurations(REPO);
    const share = fileShare(limitS);
    assert.ok(share > 0 && share < FILE_BOUND_S, `the control: a share of ${share.toFixed(1)} s of ${FILE_BOUND_S}`);
    assert.deepEqual([...seconds].filter(([, s]) => s > share), [], `files past ${share.toFixed(1)} s`);
});

// @lesson -- red with the check reading a file's time as a table may underestimate it: the runs draw killerForms.test.ts past the share
// of the bound of a file on the slowest machine seen, and 252.2 s is inside it.
test('the check sees a file at the time the runner takes, not at an underestimate: killerForms past its share by the runs, inside it at 252.2 s', () => {
    const { limitS } = testsJob(REPO);
    const jobs = readRuns(REPO);
    const { speed, slowest } = speeds(jobs);
    const factor = speed.get(`${slowest.run}/${slowest.attempt}/${slowest.shard}`)!;
    const file = 'services/core/src/session/killerForms.test.ts';
    const texts = [...new Set(jobs.flatMap((job) => (job.files[file] === undefined ? [] : [job.files[file]![1]])))];
    assert.equal(texts.length, 1, 'the control: the runs ran it at one code');
    const drawn = drawnSeconds(jobs, speed, factor, file, texts[0]!)!;
    const share = fileShare(limitS);
    assert.ok(drawn > share, `by the runs, ${drawn.toFixed(1)} s, past its share of ${share.toFixed(1)} s`);
    assert.ok(252.2 < share, 'the control: at 252.2 s, inside it');
});

// THE PYTHON PART'S SUITES: the test files that import tools/clients/testing/python.ts, the one reader of GENESYSBRAIN_PYTHON among the
// tests, at any depth; no other file names the variable in its code -- by dot, by bracket, through a helper of its own --, so that no suite
// reads it unseen and is skipped by every shard. The files that may: the reader; the runner, which refuses the part without it, and its
// suite; the suites that read the workflow's lines, the summary's and the anchor's, and the one that runs the gates' command on a stand-in;
// this one. ITS LIMIT: it reads the code as TypeScript's parser does, not a name, nor a specifier, built at run time.
const PYTHON_READER = 'tools/clients/testing/python.ts';
const NAMING_ALLOWED = new Set([PYTHON_READER, 'tools/tests/run.ts', 'tools/tests/run.test.ts', 'tools/tests/summary.test.ts',
    'packages/anchor/src/workflow.test.ts', 'tools/tests/confinementRun.test.ts', 'tools/tests/shards.test.ts']);

/** Every TypeScript file under the scanned roots, repo-relative with '/'. */
function sourceFiles(repo: string): string[] {
    const found: string[] = [];
    const walk = (rel: string): void => {
        for (const entry of readdirSync(join(repo, rel), { withFileTypes: true })) {
            if (entry.isDirectory()) walk(`${rel}/${entry.name}`);
            else if (entry.isFile() && entry.name.endsWith('.ts')) found.push(`${rel}/${entry.name}`);
        }
    };
    for (const root of SCAN_ROOTS) if (existsSync(join(repo, root))) walk(root);
    return found.sort();
}

/**
 * A module read by TypeScript's parser, as the tree's laws read one, a dynamic import of a template and a code line after a comment among
 * its forms: its relative imports and re-exports, static and dynamic and `require`'s, each of a literal specifier, resolved to a
 * repo-relative path; and whether its code -- an identifier, a string or a template's text, never a comment -- names GENESYSBRAIN_PYTHON.
 */
function moduleOf(file: string, text: string): { readonly imports: string[]; readonly names: boolean } {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const imports: string[] = [];
    let names = false;
    const specifier = (node: ts.Node | undefined): void => {
        if (node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text.startsWith('.')) {
            imports.push(posix.normalize(posix.join(posix.dirname(file), node.text)));
        }
    };
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier(node.moduleSpecifier);
        if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) specifier(node.arguments[0]);
        if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))
            && node.text.includes('GENESYSBRAIN_PYTHON')) names = true;
        ts.forEachChild(node, visit);
    };
    visit(source);
    return { imports, names };
}

/** The test files of `repo` that import one of `targets` at any depth, and the files that name GENESYSBRAIN_PYTHON in their code. */
function importersOf(repo: string, targets: readonly string[]): { readonly suites: string[]; readonly naming: string[] } {
    const files = sourceFiles(repo);
    const modules = new Map(files.map((file) => [file, moduleOf(file, readFileSync(join(repo, file), 'utf8'))]));
    const imports = new Map(files.map((file) => [file, modules.get(file)!.imports]));
    const reaching = new Set(targets);
    for (let grew = true; grew;) {
        grew = false;
        for (const [file, targets] of imports) {
            if (!reaching.has(file) && targets.some((t) => reaching.has(t))) {
                reaching.add(file);
                grew = true;
            }
        }
    }
    return {
        suites: testFiles(repo).filter((file) => reaching.has(file)),
        naming: files.filter((file) => !NAMING_ALLOWED.has(file) && modules.get(file)!.names),
    };
}

test('the python part\'s suites are every test file that imports the one reader of GENESYSBRAIN_PYTHON, at any depth; no other file of the tree names it', () => {
    const { suites, naming } = importersOf(REPO, [PYTHON_READER]);
    assert.deepEqual([...PYTHON_FILES].sort(), suites);
    assert.ok(suites.length > 0, 'the control: the reading finds the suite that calls the Python SDK');
    assert.deepEqual(naming, [], 'a file that names GENESYSBRAIN_PYTHON is no reader of it');
    assert.ok(readFileSync(join(REPO, PYTHON_READER), 'utf8').includes('process.env.GENESYSBRAIN_PYTHON'), 'the control: the reader names it');
});

// @lesson -- red with a suite that holds the tree left out of the run's first pass (run.ts, TREE_FILES): it runs beside the rest, at
// Node's default number at once, the load that runs a child of the indexer past its bound.
test('the files that hold the tree are every test file that imports a sandbox of the tree, at any depth, and the suite that runs the generator', () => {
    const { suites } = importersOf(REPO, ['tools/indexer/testing/driftSandbox.ts', 'tools/indexer/testing/usageSandbox.ts']);
    assert.ok(suites.length > 0, 'the control: the reading finds the sandboxes\' suites');
    assert.ok(readFileSync(join(REPO, 'tools/script.test.ts'), 'utf8').includes('tools/indexer/generate.ts'), 'the control: the suite runs the generator');
    assert.deepEqual([...TREE_FILES].sort(), [...suites, 'tools/script.test.ts'].sort());
});

test('the hold on a tree of its own: a suite importing the reader through a helper is the part\'s; one reading the variable by bracket, and a helper that reads it, are named', () => {
    const repo = mkdtempSync(join(tmpdir(), 'gb-python-part-'));
    try {
        const put = (path: string, text: string) => {
            mkdirSync(join(repo, posix.dirname(path)), { recursive: true });
            writeFileSync(join(repo, path), text);
        };
        put(PYTHON_READER, "export const PYTHON = process.env.GENESYSBRAIN_PYTHON ?? '';\n");
        put('tools/clients/testing/helper.ts', "export { PYTHON } from './python.ts';\n");
        put('tools/clients/a.test.ts', "import {\n    PYTHON,\n} from './testing/helper.ts';\n");
        put('tools/clients/b.test.ts', "const PYTHON = process.env['GENESYSBRAIN_PYTHON'];\n");
        put('tools/clients/testing/other.ts', "// GENESYSBRAIN_PYTHON in a comment is no reading\nexport const P = process.env.GENESYSBRAIN_PYTHON;\n");
        put('tools/clients/c.test.ts', "import { P } from './testing/other.ts';\n");
        put('tools/clients/d.test.ts', "// GENESYSBRAIN_PYTHON, said in a comment alone\n");
        // A dynamic import of a template, and the name after a comment on its line.
        put('tools/clients/e.test.ts', "const { PYTHON } = await import(`./testing/python.ts`);\n");
        put('tools/clients/f.test.ts', "const PYTHON = process.env[\n    /* TEST */ 'GENESYSBRAIN_PYTHON'];\n");
        const { suites, naming } = importersOf(repo, [PYTHON_READER]);
        assert.deepEqual(suites, ['tools/clients/a.test.ts', 'tools/clients/e.test.ts']);
        assert.deepEqual(naming, ['tools/clients/b.test.ts', 'tools/clients/f.test.ts', 'tools/clients/testing/other.ts']);
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});
