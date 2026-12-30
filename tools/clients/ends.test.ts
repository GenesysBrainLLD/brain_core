// How gb's process ends where whoever started it goes away or listens no more (apps/cli/src/gb.ts): its terminal closed as it opens it, and a
// signal while what it wrote stands unread; and what it keeps of its stdin's lines while it runs (apps/cli/src/nextLine.ts). Each process on a
// profile of the lesson's; each step known by an event -- a line, a process that ended, a pipe that closed --, and one left behind ended with
// its lesson.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { nextLine } from '../../apps/cli/src/nextLine.ts';
import { projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { exportClientKey, generateClientKey } from '../../packages/sdk/src/index.ts';
import { MCP_REVISION } from '../../packages/surface/src/mcp.ts';
import { GB_ENTRY } from './testing/world.ts';

/** A home of the lesson's with one profile, its core at `connect`, no one's unless given, and the environment of a gb run there. */
function homeOf(t: TestContext, connect = 'http://127.0.0.1:9') {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-ends-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
        format: 'gb-config/1', default: 'TEST', profiles: { TEST: { endpoint: 'https://test.example', connect, environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(home, 'unused.json') } },
    }));
    return { home, env: { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC' } };
}

// @lesson -- red on macOS with a signal caught before the terminal is open (apps/cli/src/gb.ts, OUTPUTS): the open of a terminal that has just
// closed waits there for ever, and the hangup that would have ended the process was caught by it, so whoever closes a window as a command
// starts leaves a process nobody ends. On Linux that open fails at once, and the process ends either way. Its stderr Node opens by itself,
// before any line of gb's.
test('@lesson a gb whose terminal closes at the instant it first opens it, for what it prints or for what it reads, ends: no process is left waiting for a terminal that is gone', { timeout: 60_000 }, async (t) => {
    const { home, env } = homeOf(t);
    for (const [stream, args] of [['stdout', ['--help']], ['stdin', ['shell']]] as const) {
        const closed = join(home, `closed-${stream}`);
        // The first read of the stream held, its process and its terminal said on the pipe, until the terminal is closed; then made.
        const held = `import { existsSync, writeSync } from 'node:fs'; import { isatty } from 'node:tty';
            const opens = Object.getOwnPropertyDescriptor(process, '${stream}');
            Object.defineProperty(process, '${stream}', { configurable: true, enumerable: true, get() {
                Object.defineProperty(process, '${stream}', opens);
                writeSync(3, process.pid + ' ' + isatty(1) + '\\n');
                while (!existsSync(${JSON.stringify(closed)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
                return process.${stream};
            } });`;
        const command = [process.execPath, '--import', `data:text/javascript,${encodeURIComponent(held)}`, GB_ENTRY, ...args];
        const terminal = spawn('script', process.platform === 'darwin' ? ['-q', '/dev/null', ...command] : ['-q', '-e', '-c', command.map((part) => `'${part.replaceAll("'", "'\\''")}'`).join(' '), '/dev/null'],
            { cwd: home, env, stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
        const pipe = terminal.stdio[3] as NodeJS.ReadableStream;
        let pid = 0;
        t.after(() => { if (pid !== 0) try { process.kill(pid, 'SIGKILL'); } catch { /* It ended. */ } });
        // The pipe closes once every process that holds it has ended: the terminal's, and gb's.
        const ended = new Promise<void>((resolve) => { pipe.once('end', resolve); });
        const said = await new Promise<string>((resolve) => { pipe.once('data', (chunk: Buffer) => resolve(chunk.toString('utf8'))); });
        pid = Number(said.split(' ')[0]);
        assert.match(said, /^\d+ true\n$/, `${stream}: gb on a terminal, about to open it`);
        const gone = new Promise<void>((resolve) => { terminal.once('exit', () => resolve()); });
        terminal.kill('SIGKILL');
        await gone;
        writeFileSync(closed, '');
        await ended;
        pid = 0;
    }
});

// @lesson -- red with what was written waited for past a signal (apps/cli/src/gb.ts, LAST_READ_MS): a host that hangs, its pipe full, holds its
// server for as long as it is there, whatever it is sent but a second signal.
test('@lesson a gb told to end while what it wrote stands unread ends a moment after, its status the shell\'s for the signal: a server that reads on, and a command that had done its work; told nothing, a command waits for its reader, who has it whole', { timeout: 60_000 }, async (t) => {
    // A page of a list past what a pipe and its reader's buffer hold: some of it there, the rest stands in the process.
    const ERASURES = 4_000;
    const page = JSON.stringify({ data: Array.from({ length: ERASURES }, (_, i) => ({ erasureId: `era_${String(i).padStart(32, '0')}`, state: 'erased', confirmedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:01:00.000Z' })), nextCursor: 'TEST' });
    const core = createServer((_request, response) => { response.writeHead(200, { 'content-type': 'application/json' }).end(page); });
    await new Promise<void>((resolve) => { core.listen(0, '127.0.0.1', resolve); });
    t.after(() => { core.closeAllConnections(); core.close(); });
    const { home, env } = homeOf(t, `http://127.0.0.1:${(core.address() as AddressInfo).port}`);
    const session = join(home, 'TEST-session.env');
    writeFileSync(session, `GB_SESSION=gbs_${'D'.repeat(43)}\nGB_CLIENT_KEY=${await exportClientKey(await generateClientKey({ extractable: true }))}\n`, { mode: 0o600 });
    const run = (args: readonly string[]) => {
        const child = spawn(process.execPath, [GB_ENTRY, ...args], { cwd: home, env: { ...env, GB_CREDENTIALS: session }, stdio: ['pipe', 'pipe', 'pipe'] });
        t.after(() => { child.kill('SIGKILL'); });
        return { child, exited: new Promise<number | null>((resolve) => { child.once('exit', resolve); }), closed: new Promise<number | null>((resolve) => { child.once('close', resolve); }) };
    };
    const server = run(['mcp', 'serve']);
    server.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 'TEST', method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION, 'io.modelcontextprotocol/clientCapabilities': {} } } })}\n`.repeat(8));
    await new Promise<void>((resolve) => { server.child.stdout.once('readable', resolve); });
    server.child.kill('SIGTERM');
    assert.equal(await server.exited, 143, 'the server');
    // The last a page says is on its stderr, that the list goes on: from there the command has written all it has.
    const list = async () => {
        const command = run(['erasures', 'list', '--project-id', projectIdOf('TEST'), '--format', 'ndjson']);
        const said = await new Promise<string>((resolve) => { command.child.stderr.once('data', (chunk: Buffer) => resolve(chunk.toString('utf8'))); });
        assert.match(said, /^gb: the list goes on: /);
        return command;
    };
    const told = await list();
    told.child.kill('SIGTERM');
    assert.equal(await told.exited, 143, 'a command that had done its work');
    const left = await list();
    // A reader that takes longer than the moment a signal leaves.
    await sleep(1_500);
    let text = '';
    left.child.stdout.setEncoding('utf8').on('data', (chunk: string) => { text += chunk; });
    assert.deepEqual([await left.closed, text.trimEnd().split('\n').length, text.length > 200_000], [0, ERASURES, true]);
});

// @lesson -- red with each line raced against one wait for the signal of the whole run (apps/cli/src/nextLine.ts): that wait holds all it was
// ever raced with, so the local MCP server of a host that leaves it running keeps, to its end, every call it was sent.
test('@lesson what reads lines until its stdin ends keeps none that it has read, and ends at its signal, before a line and while it waits for one', { timeout: 60_000 }, async () => {
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const read: WeakRef<object>[] = [];
    const lines = (async function* () {
        for (let i = 0; i < 100; i += 1) {
            const line = { i };
            read.push(new WeakRef(line));
            yield line;
        }
        await new Promise(() => {});
    })();
    const controller = new AbortController();
    for (let i = 0; i < 100; i += 1) assert.equal((await nextLine(lines, controller.signal))?.value?.i, i);
    // What a WeakRef names is kept to the end of the turn that made it.
    await sleep(0);
    collect();
    const kept = read.filter((line) => line.deref() !== undefined).length;
    assert.ok(kept <= 1, `the last at the most, and ${kept} of 100 are kept`);
    const waiting = nextLine(lines, controller.signal);
    controller.abort();
    assert.equal(await waiting, null, 'ended while it waited');
    assert.equal(await nextLine(lines, controller.signal), null, 'ended before it read');
});
