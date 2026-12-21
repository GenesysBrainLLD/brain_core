// The run's processes (children.ts), real ones: each run to its end with what it wrote; one that does not start, and one that does not end
// or answer in its time, a failure that says what it is for and none of its command line, the process stopped and nothing left waiting.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChildFailed, Exchange, ran } from './children.ts';

const node = process.execPath;
const env: Record<string, string> = { PATH: process.env.PATH ?? '/usr/bin:/bin' };
if (process.versions.electron !== undefined) env.ELECTRON_RUN_AS_NODE = '1';
const options = { env };
/** A wait no lesson reaches the end of. */
const LONG = { ms: 600_000 };
const failed = (pattern: RegExp) => (e: unknown) => e instanceof ChildFailed && pattern.test(e.message) && !/sentinel/.test(e.message);

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const timers = (): number => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;

test('a process is run to its end: its status, 128 for a signal, what it wrote and what it read', async () => {
    const echo = "process.stdin.on('data', (d) => process.stdout.write(d)).on('end', () => { process.stderr.write('TEST said'); process.exitCode = 3; })";
    const before = timers();
    assert.deepEqual(await ran('the echo', node, ['-e', echo], { ...options, ...LONG, stdin: 'TEST read' }), { status: 3, stdout: 'TEST read', stderr: 'TEST said' });
    assert.equal((await ran('the signalled', node, ['-e', "process.kill(process.pid, 'SIGKILL')"], { ...options, ...LONG })).status, 128);
    assert.equal(timers(), before, 'its wait ends with it');
    assert.equal((await ran('the deaf', node, ['-e', 'process.exit(0)'], { ...options, ...LONG, stdin: 'TEST unread '.repeat(1_000_000) })).status, 0, 'one that reads nothing of its input ends as it ends');
});

test('one that does not start is a failure, said by what it is for and the system\'s code', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-children-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    await assert.rejects(ran('the audits\' reader', dir, ['sentinel'], { ...options, ...LONG }), failed(/^the audits' reader did not start: EACCES$/));
    const door = new Exchange('the Python door', join(dir, 'absent'), ['sentinel'], options);
    await assert.rejects(door.ask('{}', LONG), failed(/^the Python door did not start: ENOENT$/));
    await assert.rejects(door.ask('{}', LONG), failed(/did not start/), 'and so every line after it');
    await door.close();
});

test("one the system has no descriptor left for is a failure as any other that does not start, and the process that asked for it goes on", async () => {
    const full = `import { openSync } from 'node:fs';
        import { Exchange, ran } from ${JSON.stringify(join(import.meta.dirname, 'children.ts'))};
        const said = (e) => console.log(e.message);
        console.log('begun');
        try { for (;;) openSync('/dev/null', 'r'); } catch { /* none is left */ }
        await ran('the command', process.execPath, [], { env: {}, ms: 5_000 }).catch(said);
        const door = new Exchange('the local MCP', process.execPath, [], { env: {} });
        door.tell('{}');
        await door.ask('{}', { ms: 5_000 }).catch(said);
        await door.close();
        console.log('and on');`;
    const { status, stdout } = await ran('the full one', '/bin/sh', ['-c', 'ulimit -n 60 && exec "$0" --input-type=module -e "$1"', node, full], { ...options, ...LONG });
    assert.deepEqual([status, stdout.trim().split('\n')], [0, ['begun', 'the command did not start: EMFILE', 'the local MCP did not start: EMFILE', 'and on']]);
});

test('one that does not end in its time, or before the run is stopped, is stopped, though it ignores the asking and a process of its own holds its output', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-children-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const idles = 'setTimeout(() => {}, 60000)';
    const begun = performance.now();
    await assert.rejects(ran('the command', node, ['-e', `process.on('SIGTERM', () => process.exit(0)); ${idles}`], { ...options, ms: 500 }), failed(/^the command did not end within 500 ms$/));
    assert.ok(performance.now() - begun < 1_900, 'one that ends when asked to is not waited for past it');
    const stubborn = "process.on('SIGTERM', () => {}); const held = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'inherit' }); require('node:fs').writeFileSync(process.argv[1] + '.holder', String(held.pid));";
    // What holds the output outlives the stubborn one, as it is meant to; the lesson ends it, as the CI's runner fails a file that leaves a process.
    let holder = 0;
    t.after(() => { if (holder !== 0 && alive(holder)) process.kill(holder, 'SIGKILL'); });
    for (const [name, first] of [['obliging', ''], ['stubborn', stubborn]] as const) {
        const [file, stop] = [join(dir, name), new AbortController()];
        const itsNumber = () => (existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0);
        const stopping = ran('the command', node, ['-e', `${first} require('node:fs').writeFileSync(process.argv[1], String(process.pid)); ${idles}`, file, 'sentinel'], { ...options, ...LONG, signal: stop.signal });
        while (itsNumber() === 0) await new Promise((resolve) => { setTimeout(resolve, 10); });
        if (first !== '') holder = Number(readFileSync(`${file}.holder`, 'utf8'));
        stop.abort();
        await assert.rejects(stopping, failed(/^the command did not end before the run was stopped$/));
        assert.equal(alive(itsNumber()), false, `the ${name} one is gone by the time its failure is said`);
    }
    await assert.rejects(ran('the command', node, ['-e', idles], { ...options, ...LONG, signal: AbortSignal.abort() }), failed(/before the run was stopped/), 'nor is one started after the stop waited for');
    assert.ok(performance.now() - begun < 15_000, 'neither the process nor what it left running is waited for');
});

test('lines are answered in their order, and one unanswered in its time stops the process: every line after it is refused at once', async () => {
    const answering = "require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => { if (l !== 'silence') process.stdout.write(l + ' ' + process.pid + '\\n'); })";
    const door = new Exchange('the local MCP', node, ['-e', answering], options);
    door.tell('first');
    const [first, second] = await Promise.all([door.ask('second', LONG), door.ask('third', LONG)]);
    assert.match(first, /^first /, 'a line told is answered too, and read as the next');
    assert.match(second, /^second /);
    const pid = Number(second.split(' ')[1]);
    await door.ask('fourth', LONG);
    assert.equal(alive(pid), true);
    await door.ask('fifth', LONG);
    const quiet = new Exchange('the local MCP', node, ['-e', answering], options);
    const its = Number((await quiet.ask('TEST', LONG)).split(' ')[1]);
    await assert.rejects(quiet.ask('silence', { ms: 300 }), failed(/^the local MCP did not answer within 300 ms$/));
    await assert.rejects(quiet.ask('again', LONG), failed(/did not answer/));
    while (alive(its)) await new Promise((resolve) => { setTimeout(resolve, 10); });
    await quiet.close();
    await door.close();
    assert.equal(alive(pid), false, 'closed, it is gone');
});

test('one that ends while lines wait answers them with its end and its last words', async () => {
    const ending = "process.stdin.once('data', () => { process.stderr.write('TEST its last words'); process.exitCode = 4; process.stdin.destroy(); })";
    const door = new Exchange('the Python door', node, ['-e', ending], options);
    await assert.rejects(door.ask('{}', LONG), failed(/^the Python door ended, exit 4; TEST its last words$/));
    door.tell('{}');
    await door.close();
    const long = new Exchange('the Python door', node, ['-e', "process.stdin.once('data', () => { process.stderr.write('x'.repeat(9_000) + 'the last', () => process.kill(process.pid, 'SIGKILL')); })"], options);
    await assert.rejects(long.ask('{}', LONG), failed(/^the Python door ended, SIGKILL; x{1992}the last$/), 'the last of them alone');
    const deaf = new Exchange('the Python door', node, ['-e', "require('node:fs').closeSync(0); setTimeout(() => process.exit(5), 300)"], options);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    await assert.rejects(deaf.ask('{}', LONG), failed(/^the Python door ended, exit 5; $/), 'one that closed its input, written to, ends as it ends');
});
