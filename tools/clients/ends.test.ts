// How gb's process ends where whoever started it goes away or listens no more (apps/cli/src/gb.ts): its terminal closed as it opens it, and a
// signal while what it wrote stands unread; how a sign-in ends at a signal, whatever it waits for (apps/cli/src/auth/authClient.ts); how the
// local MCP server ends with calls under way (apps/cli/src/mcp/server.ts), the whole way in mcp.test.ts; and what a process keeps of its stdin's
// lines while it runs (apps/cli/src/nextLine.ts). Each process on a profile of the lesson's; each step known by an event -- a line, a process
// that ended, a pipe that closed --, and one left behind ended with its lesson.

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
import { signInThroughProvider } from '../../apps/cli/src/auth/authClient.ts';
import { LAST_WRITES_MS, serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { nextLine } from '../../apps/cli/src/nextLine.ts';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { exportClientKey, generateClientKey, type GenesysBrain } from '../../packages/sdk/src/index.ts';
import { MCP_REVISION } from '../../packages/surface/src/mcp.ts';
import { GB_ENTRY } from './testing/world.ts';

/** A request of a host's of today's, its tool's call among them. */
const asks = (id: string, method: string, params: object = {}) => JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION, 'io.modelcontextprotocol/clientCapabilities': {} } } });
const calls = (id: string, name: string, args: object = {}) => asks(id, 'tools/call', { name, arguments: args });
const [PROJECT, SPACE] = [projectIdOf('TEST'), spaceIdOf('TEST')];

/** A session's file in `home`, as GB_CREDENTIALS names one. */
async function sessionIn(home: string): Promise<string> {
    const session = join(home, 'TEST-session.env');
    writeFileSync(session, `GB_SESSION=gbs_${'D'.repeat(43)}\nGB_CLIENT_KEY=${await exportClientKey(await generateClientKey({ extractable: true }))}\n`, { mode: 0o600 });
    return session;
}

/** A home of the lesson's with one profile, its core at `connect`, no one's unless given, and the environment of a gb run there. */
function homeOf(t: TestContext, connect = 'http://127.0.0.1:9') {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-ends-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'anchor.json'), JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    writeFileSync(join(home, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
        format: 'gb-config/1', default: 'TEST', profiles: { TEST: { endpoint: 'https://test.example', connect, environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(home, 'anchor.json') } },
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

// @lesson -- red with a pipe's reader waited for a moment alone past a signal (apps/cli/src/gb.ts, LAST_READ_MS): one slower than that has the
// first of an answer that it takes for whole. Red too with a server's host waited for, or a terminal: a host that hangs, its pipe full, holds its
// server for as long as it is there, and a terminal that has closed takes nothing ever again.
test('@lesson a gb told to end while what it wrote stands unread: a command waits for a pipe\'s reader, however slow, who has it whole, and ends as its work did; on a terminal it ends a moment after, and so does a server, the status the shell\'s for the signal', { timeout: 60_000 }, async (t) => {
    // A page of a list past what a pipe and its reader's buffer hold: some of it there, the rest stands in the process.
    const ERASURES = 4_000;
    const page = JSON.stringify({ data: Array.from({ length: ERASURES }, (_, i) => ({ erasureId: `era_${String(i).padStart(32, '0')}`, state: 'erased', confirmedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:01:00.000Z' })), nextCursor: 'TEST' });
    const core = createServer((_request, response) => { response.writeHead(200, { 'content-type': 'application/json' }).end(page); });
    await new Promise<void>((resolve) => { core.listen(0, '127.0.0.1', resolve); });
    t.after(() => { core.closeAllConnections(); core.close(); });
    const { home, env } = homeOf(t, `http://127.0.0.1:${(core.address() as AddressInfo).port}`);
    const session = await sessionIn(home);
    const run = (args: readonly string[], ...node: string[]) => {
        const child = spawn(process.execPath, [...node, GB_ENTRY, ...args], { cwd: home, env: { ...env, GB_CREDENTIALS: session }, stdio: ['pipe', 'pipe', 'pipe'] });
        t.after(() => { child.kill('SIGKILL'); });
        return { child, exited: new Promise<number | null>((resolve) => { child.once('exit', resolve); }), closed: new Promise<number | null>((resolve) => { child.once('close', resolve); }) };
    };
    const server = run(['mcp', 'serve']);
    server.child.stdin.write(`${asks('TEST', 'tools/list')}\n`.repeat(8));
    await new Promise<void>((resolve) => { server.child.stdout.once('readable', resolve); });
    server.child.kill('SIGTERM');
    assert.equal(await server.exited, 143, 'the server');
    // The last a page says is on its stderr, that the list goes on: from there the command has written all it has.
    const list = async (...node: string[]) => {
        const command = run(['erasures', 'list', '--project-id', PROJECT, '--format', 'ndjson'], ...node);
        const said = await new Promise<string>((resolve) => { command.child.stderr.once('data', (chunk: Buffer) => resolve(chunk.toString('utf8'))); });
        assert.match(said, /^gb: the list goes on: /);
        return command;
    };
    // A stdout that says it is a terminal, and takes no more than this pipe does.
    const terminal = await list('--import', `data:text/javascript,${encodeURIComponent('Object.defineProperty(process.stdout, "isTTY", { value: true });')}`);
    terminal.child.kill('SIGTERM');
    assert.equal(await terminal.exited, 143, 'on a terminal');
    for (const signal of ['SIGTERM', null] as const) {
        const left = await list();
        if (signal !== null) left.child.kill(signal);
        // A reader that takes longer than the moment a signal leaves a terminal.
        await sleep(1_500);
        let text = '';
        left.child.stdout.setEncoding('utf8').on('data', (chunk: string) => { text += chunk; });
        assert.deepEqual([await left.closed, text.trimEnd().split('\n').length, text.length > 200_000], [0, ERASURES, true], `a pipe, ${String(signal)}`);
    }
});

// @lesson -- red with the refusal of a sign-in that a signal ends handled only where the browser is waited for (apps/cli/src/auth/authClient.ts):
// as the port of its way back opens, and while the provider is asked where it signs people in, it ended the process with a trace. Red too with
// a signal that came before it, which no listener hears: the browser opened, and waited for five minutes; or with a provider that does not
// answer waited for past the signal.
test('@lesson a signal ends a sign-in wherever it is, refused restart_login as interrupted: before it starts, the provider asked nothing; as it starts, before any step waits; while the provider does not answer where it signs people in, no browser opened; while the browser is away; while the provider does not answer for its code', { timeout: 60_000 }, async (t) => {
    let [origin, reached] = ['', (_path: string) => {}];
    const asked: string[] = [];
    const held = new Set<string>();
    const provider = createServer((request, response) => {
        const { pathname } = new URL(request.url ?? '/', origin);
        asked.push(pathname);
        reached(pathname);
        if (held.has(pathname)) return;
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
            issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, jwks_uri: `${origin}/jwks`, response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
        }));
    });
    await new Promise<void>((resolve) => { provider.listen(0, '127.0.0.1', resolve); });
    t.after(() => { provider.closeAllConnections(); provider.close(); });
    origin = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
    const DISCOVERY = '/.well-known/openid-configuration';
    /** The browser's way back with a code, as the provider sends it. */
    const back = async (url: string) => {
        const [there, state] = ['redirect_uri', 'state'].map((name) => new URL(url).searchParams.get(name)!);
        await fetch(`${there}?code=TEST&state=${state}`);
    };
    for (const [where, holds, browser, reaches] of [
        ['before it starts', [], back, []], ['the discovery', [DISCOVERY], back, [DISCOVERY]], ['the browser', [], null, [DISCOVERY, 'browser']], ['the code', ['/token'], back, [DISCOVERY, 'browser', '/token']],
    ] as const) {
        const signal = new AbortController();
        held.clear();
        asked.length = 0;
        for (const path of holds) held.add(path);
        reached = (path) => { if (path === reaches.at(-1)) signal.abort(); };
        if (reaches.length === 0) signal.abort();
        await assert.rejects(signInThroughProvider({
            issuer: origin, clientId: 'TEST', nonce: 'TEST', signal: signal.signal, open: async (url) => { asked.push('browser'); void browser?.(url); reached('browser'); await new Promise((resolve) => { setImmediate(resolve); }); },
        }), { code: 'restart_login', detail: 'the sign-in was interrupted' }, where);
        assert.deepEqual(asked, reaches, where);
    }
    // As it starts: the signal comes while the port of the way back is opened, and no step of the flow waits for it yet.
    const signal = new AbortController();
    let opened = false;
    const started = signInThroughProvider({ issuer: origin, clientId: 'TEST', nonce: 'TEST', signal: signal.signal, open: () => { opened = true; } });
    signal.abort();
    await assert.rejects(started, { code: 'restart_login', detail: 'the sign-in was interrupted' }, 'as it starts');
    // A turn more: a refusal that no step handled would end a process, and fails this lesson here.
    await new Promise((resolve) => { setImmediate(resolve); });
    assert.equal(opened, false);
});

// @lesson -- red with a write under way given up where the server ends (apps/cli/src/mcp/server.ts, serveMcp): its host asks for it again, and has
// it twice; or with one that does not come waited for without end, or left unanswered, its host told nothing of what may have been made.
test('@lesson the local MCP server ends, by its stdin or by a signal, once the calls that may write are answered: one that comes as any; at the bound, one that does not, cut short, says that it may have been made and to look first, or that nothing was, where no client was made yet; what only reads, and what its host gave up, is answered nothing', { timeout: 60_000 }, async () => {
    /** The turns until `what`, which the server alone brings about, in few: the lesson's failure where it never does. */
    const turnsTo = async (what: () => boolean, said: string) => { for (let turns = 0; !what(); turns += 1) { assert.ok(turns < 2_000, said); await sleep(0); } };
    for (const how of ['its stdin closed', 'a signal'] as const) {
        const [out, bounds, stopped] = [[] as string[], [] as number[], [] as string[]];
        const [stop, late] = [new AbortController(), new AbortController()];
        let reached!: () => void;
        const allThere = new Promise<void>((resolve) => { reached = resolve; });
        let there = 0;
        const answers = new Map<string, () => void>();
        /** A call held until its signal aborts, or the lesson answers it, by what it was given to write. */
        const held = (what: string, signal: AbortSignal) => new Promise((resolve, reject) => {
            answers.set(what, () => resolve({ status: 'Accepted', jobId: `job_${'0'.repeat(32)}`, state: 'queued', repeated: false }));
            signal.addEventListener('abort', () => { stopped.push(what); reject(signal.reason); }, { once: true });
            there += 1;
            if (there === 5) reached();
        });
        const write = (content: string) => calls(content, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content });
        let made = 0;
        const run = serveMcp({
            version: 'TEST', out: (line) => out.push(line), err: () => {}, signal: stop.signal, endsIn: (ms) => { bounds.push(ms); return late.signal; },
            client: async (_operationId, signal) => {
                made += 1;
                // The fifth call's credential is still being read as the server ends.
                if (made === 5) await held('unsent', signal);
                return { call: (operationId: string, input: { readonly content?: string }, options: { readonly signal: AbortSignal }) => held(input.content ?? operationId, options.signal) } as unknown as GenesysBrain;
            },
            lines: async function* () {
                yield* [write('comes'), write('cut'), write('given up'), calls('read', 'genesysbrain_spaces', { projectId: PROJECT }), write('unsent')];
                await allThere;
                yield JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'given up' } });
                if (how === 'a signal') {
                    stop.abort();
                    await new Promise(() => {});
                }
            },
        });
        await allThere;
        // The end begun: what only reads has been given up.
        await turnsTo(() => stopped.includes('listSpaces'), `${how}: what only reads is given up`);
        assert.deepEqual([[...stopped].sort(), out, bounds], [['given up', 'listSpaces'], [], [LAST_WRITES_MS]], how);
        answers.get('comes')!();
        await turnsTo(() => out.length > 0, `${how}: a write that comes is answered`);
        late.abort();
        assert.equal(await run, 0, how);
        const said = out.map((line) => JSON.parse(line) as { readonly id: string; readonly result: { readonly isError?: boolean; readonly content: ReadonlyArray<{ readonly text: string }> } })
            .map(({ id, result }) => [id, result.isError ?? false, JSON.parse(result.content[0]!.text) as { readonly status?: string; readonly code?: string; readonly nextStep?: string }] as const);
        assert.deepEqual(said.map(([id, refused, { status, code }]) => [id, refused, status ?? code]), [['comes', false, 'Accepted'], ['cut', true, 'interrupted'], ['unsent', true, 'interrupted']], how);
        assert.match(said[1]![2].nextStep!, /^The write may have been made: .*look for what it says with genesysbrain_search/u);
        assert.equal(said[2]![2].nextStep, 'Nothing was written: call genesysbrain_ingest again once the server runs.');
    }
});

// @lesson -- red with a second signal of another kind taken as the first is (apps/cli/src/gb.ts, server): whoever ends a server twice waits for
// its writes all the same.
test('@lesson a second signal, of whatever kind, ends gb mcp serve at once, though a write is still waited for', { timeout: 60_000 }, async (t) => {
    const asked = new Map<string, { readonly there: Promise<void>; readonly gone: Promise<void> }>();
    const events = ['spaces', 'certificates'].map((name) => {
        let [there, gone] = [() => {}, () => {}];
        asked.set(name, { there: new Promise((resolve) => { there = resolve; }), gone: new Promise((resolve) => { gone = resolve; }) });
        return [name, { there, gone }] as const;
    });
    // A core that takes each request and answers none: the read's, and the masker's certificates, which the write asks first.
    const core = createServer((request) => {
        const event = events.find(([name]) => request.url!.split('?')[0]!.endsWith(name))?.[1];
        event?.there();
        request.once('close', () => event?.gone());
        request.socket.once('close', () => event?.gone());
    });
    await new Promise<void>((resolve) => { core.listen(0, '127.0.0.1', resolve); });
    t.after(() => { core.closeAllConnections(); core.close(); });
    const { home, env } = homeOf(t, `http://127.0.0.1:${(core.address() as AddressInfo).port}`);
    // The bound of the writes past any lesson's: what ends the server here is the second signal alone.
    const unbound = `const { timeout } = AbortSignal; AbortSignal.timeout = (ms) => timeout(ms === ${LAST_WRITES_MS} ? 2 ** 31 - 1 : ms);`;
    const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(unbound)}`, GB_ENTRY, 'mcp', 'serve'], { cwd: home, env: { ...env, GB_CREDENTIALS: await sessionIn(home) }, stdio: ['pipe', 'pipe', 'inherit'] });
    t.after(() => { child.kill('SIGKILL'); });
    const exited = new Promise<number | null>((resolve) => { child.once('exit', resolve); });
    child.stdin.write(`${calls('read', 'genesysbrain_spaces', { projectId: PROJECT })}\n${calls('write', 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: 'TEST' })}\n`);
    await Promise.all([...asked.values()].map(({ there }) => there));
    child.kill('SIGTERM');
    // The first signal read: what only reads has been given up, and the server is there still.
    await asked.get('spaces')!.gone;
    assert.equal(await Promise.race([exited, sleep(300, 'there')]), 'there');
    child.kill('SIGINT');
    assert.equal(await exited, 130);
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
