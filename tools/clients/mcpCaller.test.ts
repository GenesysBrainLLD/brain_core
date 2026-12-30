// The local MCP server's list of tools, its caller's own (apps/cli/src/mcp/server.ts, toolsOfCaller): what the core answers of its key (`gb auth
// status`) read once a list, and by the one table the core refuses a key by (packages/kernel-authorization, KEY_OPERATION_OF), which the clients'
// table holds beside each tool; every tool where no key calls. On the clients' world, the real core behind the SDK, each key a real one; the
// server in this process, driven as a stdio host drives it, where time is the lesson's: the wait a list is bound by ends where the lesson ends
// it. And the server as a process of its own, which no lesson gives its time: before a core that is busy, gone or mute, and a keychain whose
// reader waits, each step known by an event -- a line, a request that came, a process that ended --, and none held to a time of the machine's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { CALLER_WAIT_MS, serveMcp, toolDefinition } from '../../apps/cli/src/mcp/server.ts';
import { KEYCHAIN_WAIT_MS } from '../../apps/cli/src/store.ts';
import { KEY_OPERATION_OF } from '../../packages/kernel-authorization/src/index.ts';
import { GenesysBrainError, MCP_TOOLS, OPERATIONS, exportClientKey, generateClientKey, refusedHere, type ApiKeyCreated, type App, type ClientOperation, type Credential, type GenesysBrain, type OperationId, type Secret } from '../../packages/sdk/src/index.ts';
import { projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { MCP_REVISION } from '../../packages/surface/src/mcp.ts';
import { problemOf } from '../../packages/surface/src/problems.ts';
import { closedPort } from '../creation/testing/world.ts';
import { GenerationRefused, clientTable, readSources } from './generate.ts';
import { personMakesWorkspace } from './testing/person.ts';
import { exchanged, type Sent } from './testing/mcpExchange.ts';
import { GB_ENTRY, PERSON, clientsWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const META = { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION, 'io.modelcontextprotocol/clientCapabilities': {} };
type Answered = { readonly id: string; readonly result?: Record<string, unknown> };
const request = (id: string, method: string, params: Record<string, unknown> = {}): Sent & { readonly id: string } => ({ jsonrpc: '2.0', id, method, params: { _meta: META, ...params } });
const WHOLE = MCP_TOOLS.map(toolDefinition);
const ALL = MCP_TOOLS.map((tool) => tool.name);
/** What a host may keep of a list, one caller's: some minutes where its caller is known; where not, no time at all, so that it asks again at once. */
const KEPT = { ttlMs: 300_000, cacheScope: 'private' };
const UNKEPT = { ttlMs: 0, cacheScope: 'private' };
const listed = (result: Readonly<Record<string, unknown>> | undefined) => ({ names: (result?.tools as Array<{ name: string }> | undefined)?.map((tool) => tool.name), kept: { ttlMs: result?.ttlMs, cacheScope: result?.cacheScope } });

/** A project with a Space, a person's session, and a key of the operations a lesson asks for. */
async function callers(t: TestContext) {
    const world = await clientsWorld(t);
    const { projectId, spaceId } = await personMakesWorkspace(world, { login: false });
    const signed = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer: signed.bearer, clientKey: signed.key, use: 'admin' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-callers', kind: 'agent' }) as App;
    const key = async (...operations: Array<'ingest' | 'search' | 'chat' | 'history'>): Promise<Credential> => {
        const clientKey = await generateClientKey({ extractable: true });
        const issued = await admin.createKey({ projectId, appId, operations, spaces: [spaceId], clientKey }) as ApiKeyCreated;
        return { kind: 'apiKey', bearer: (issued.apiKey as unknown as Secret).reveal(), clientKey };
    };
    const session = async (): Promise<Credential> => {
        const { bearer, key: clientKey } = await world.h.signIn(PERSON);
        return { kind: 'session', bearer, clientKey, use: 'data' };
    };
    return { world, projectId, spaceId, key, session };
}

// @lesson -- red with the list whole whatever its caller (apps/cli/src/mcp/server.ts): a key of the search alone offered the ingest, which answers
// it 403; or with a list and the core's refusals read off two tables: a right moved in one alone (packages/kernel-authorization, KEY_OPERATION_OF);
// or with a person's list asked of anyone: there is nothing to learn from it.
test('@lesson the list holds the tools its caller may call and no other: a key\'s by its operations, a person\'s session every one; each tool of the view, called with that credential, is refused by the core for its right exactly where the list does not hold it; a key asked of the core once a list, a person never, and neither at a call', WAITS, async (t) => {
    const { world, projectId, spaceId, key, session } = await callers(t);
    const spaces = [spaceId];
    /** A call of each tool its input schema takes, of nothing the memory holds. */
    const calls: Readonly<Record<string, Record<string, unknown>>> = {
        genesysbrain_changes: { spaces }, genesysbrain_entity: { spaces, tag: `[PERSON_${'0'.repeat(16)}]` }, genesysbrain_get_job: { jobId: `job_${'0'.repeat(32)}` },
        genesysbrain_ingest: { spaceId, content: 'A note of the TEST depot.' }, genesysbrain_private: { spaces, steps: [{ op: 'count', rows: { contains: 'depot' } }] },
        genesysbrain_read: { spaces, doc: `doc_${'0'.repeat(32)}` }, genesysbrain_record_search: { spaces, query: 'the depot' }, genesysbrain_records: { spaces, type: 'lease' },
        genesysbrain_search: { spaces, question: 'Which depot?' }, genesysbrain_spaces: {}, genesysbrain_types: {}, genesysbrain_unit_history: { spaces, record: [spaceId, '0'.repeat(32)] },
    };
    assert.deepEqual(Object.keys(calls), ALL, 'the control: every tool of the view called');
    const [writes, reads, always] = [['genesysbrain_get_job', 'genesysbrain_ingest'], ALL.filter((name) => !['genesysbrain_get_job', 'genesysbrain_ingest', 'genesysbrain_spaces'].includes(name)), ['genesysbrain_spaces']];
    const cases: ReadonlyArray<readonly [string, Credential, readonly string[]]> = [
        ['ingest', await key('ingest'), [...writes, ...always]], ['search', await key('search'), [...reads, ...always]], ['chat', await key('chat'), always], ['history', await key('history'), always],
        ['ingest and search', await key('ingest', 'search'), ALL], ['a person\'s session', await session(), ALL],
    ];
    // The wait a list is bound by never ends: how long the machine takes changes no list.
    const endsIn = () => new AbortController().signal;
    for (const [what, credential, expected] of cases) {
        world.h.clock.advance(60_000);
        world.h.answered.length = 0;
        const sdk = world.sdk(credential, { retries: 0 });
        const answers = await exchanged([
            request('list', 'tools/list'), ...ALL.map((name) => request(name, 'tools/call', { name, arguments: { projectId, ...calls[name] } })), request('again', 'tools/list'),
        ], async () => sdk, { key: async () => (credential.kind === 'apiKey' ? sdk : null), endsIn });
        const names = ALL.filter((name) => expected.includes(name));
        assert.deepEqual(listed(answers.get('list')?.result), { names, kept: KEPT }, what);
        assert.deepEqual(answers.get('list')?.result?.tools, WHOLE.filter((tool) => names.includes(String(tool.name))), `${what}: each the view's definition`);
        assert.deepEqual(answers.get('again')?.result, answers.get('list')?.result, `${what}: asked again, the same`);
        const statusOf = (name: string) => {
            const result = answers.get(name)?.result;
            return result?.isError === true ? (JSON.parse((result.content as Array<{ text: string }>)[0]!.text) as { status?: number }).status : 200;
        };
        assert.deepEqual(ALL.filter((name) => statusOf(name) === undefined), [], `${what}: the control, every call the core's to answer`);
        assert.deepEqual(ALL.filter((name) => statusOf(name) !== 403), names, `${what}: ${JSON.stringify(ALL.map((name) => [name, statusOf(name)]))}`);
        assert.deepEqual(world.h.answered.filter(({ path }) => path === '/v1/credentials/current').map(({ status }) => status), credential.kind === 'apiKey' ? [200, 200] : [], `${what}: a key once a list, and at no call`);
    }
});

// @lesson -- red with a list that fails, or is empty, where its caller cannot be known (apps/cli/src/mcp/server.ts, toolsOfCaller): a host whose key does
// not read, or whose core is away, shown no server at all; with one kept that a caller known later would have had shorter; or with a wait past what
// the guide says a list takes at the most.
test('@lesson a list whose caller cannot be known is whole, and may be asked again at once: a key that does not read, one the core refuses, no core at its address, an answer that does not come within two seconds; asked again once the core answers, its caller\'s own; one with no key is a person\'s, whole and kept; an older host is given the same tools', WAITS, async (t) => {
    const { world, key } = await callers(t);
    const search = await key('search');
    const dead = { ...search, bearer: `gbk_TEST${'A'.repeat(39)}` } as Credential;
    const away = world.sdk(search, { retries: 0, connect: `http://127.0.0.1:${await closedPort()}` });
    const never = { call: () => new Promise(() => {}) } as unknown as GenesysBrain;
    const nothing = async (): Promise<GenesysBrain> => { throw new Error('TEST: no tool is called'); };
    const waited: number[] = [];
    const cases: ReadonlyArray<readonly [string, () => Promise<GenesysBrain | null>, typeof KEPT]> = [
        ['a key that does not read', async () => { throw refusedHere('keychain_unavailable', 'fix_request', 'The keychain\'s tool did not end within 5 s', 'TEST'); }, UNKEPT],
        ['a key the core refuses', async () => world.sdk(dead, { retries: 0 }), UNKEPT], ['no core at its address', async () => away, UNKEPT],
        ['no answer in time', async () => never, UNKEPT], ['no key', async () => null, KEPT],
    ];
    for (const [what, client, kept] of cases) {
        // The bound's end: the lesson's, once the list waits, where no answer comes; else never.
        const endsIn = (ms: number) => {
            waited.push(ms);
            const bound = new AbortController();
            if (what === 'no answer in time') setImmediate(() => bound.abort());
            return bound.signal;
        };
        const answers = await exchanged([request('list', 'tools/list')], nothing, { endsIn, key: client });
        assert.deepEqual(answers.get('list')?.result, { resultType: 'complete', tools: WHOLE, ...kept, _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'genesysbrain', version: 'TEST' } } }, what);
        const older = await exchanged([{ method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {} }, jsonrpc: '2.0', id: 0 }, { method: 'tools/list', jsonrpc: '2.0', id: 1 }], nothing, { endsIn, key: client });
        assert.deepEqual(older.get(1)?.result, { tools: WHOLE }, `${what}: an older host`);
    }
    assert.deepEqual([...new Set(waited)], [2_000], 'each list bound by the two seconds the guide says');
    // The core back: the list asked again is its caller's.
    let up = false;
    const answers = await exchanged([request('first', 'tools/list'), request('then', 'tools/list')], nothing, {
        key: async () => { const client = up ? world.sdk(search) : away; up = true; return client; }, endsIn: () => new AbortController().signal,
    });
    assert.deepEqual([listed(answers.get('first')?.result), listed(answers.get('then')?.result)], [{ names: ALL, kept: UNKEPT }, { names: ALL.filter((name) => !['genesysbrain_get_job', 'genesysbrain_ingest'].includes(name)), kept: KEPT }]);
});

/** `gb mcp serve` as a process of its own in a home of the lesson's, on a profile whose core is at `connect`; its lines and its end, each an event. */
function served(t: TestContext, connect: string, over: { readonly env?: Readonly<Record<string, string>>; readonly manifest?: Readonly<Record<string, unknown>>; readonly preload?: string } = {}) {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-mcp-caller-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
        format: 'gb-config/1', default: 'TEST', profiles: { TEST: { endpoint: 'https://test.example', connect, environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(home, 'unused.json') } },
    }));
    if (over.manifest !== undefined) writeFileSync(join(home, 'genesysbrain.json'), JSON.stringify({ format: 'gb-manifest/1', ...over.manifest }));
    // Something is pending in the process that never ends: it ends with its command all the same, or never.
    const preload = `setInterval(() => {}, 1e9); ${over.preload ?? ''}`;
    const env = { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC', ...over.env };
    const server = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`, GB_ENTRY, 'mcp', 'serve'], { cwd: home, env });
    t.after(() => { server.kill('SIGKILL'); });
    let err = '';
    server.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
    const ended = new Promise<number | null>((resolve) => { server.once('close', resolve); });
    const waiting = new Map<string, (answer: Answered) => void>();
    createInterface({ input: server.stdout }).on('line', (line) => { const said = JSON.parse(line) as Answered; waiting.get(said.id)?.(said); });
    /** A message written on the stdin, and its answer, or the server's end where that comes first. */
    const answer = (message: Sent & { readonly id: string }): Promise<Answered> => {
        const said = new Promise<Answered>((resolve) => { waiting.set(message.id, resolve); });
        server.stdin.write(`${JSON.stringify(message)}\n`);
        return Promise.race([said, ended.then((status) => { throw new Error(`ended first, ${status}: ${err}`); })]);
    };
    let asked: Promise<Answered>;
    return {
        home, env, ended, answer, err: () => err,
        ask: () => { asked = answer(request('list', 'tools/list')); asked.catch(() => undefined); },
        list: async () => listed((await asked).result),
        close: () => { server.stdin.end(); },
        signal: (name: NodeJS.Signals) => { server.kill(name); },
    };
}

/** A TEST key's two variables, as the environment or a credentials file names them. */
const keyVariables = async () => ({ GB_API_KEY: `gbk_TEST${'A'.repeat(39)}`, GB_CLIENT_KEY: await exportClientKey(await generateClientKey({ extractable: true })) });

/** A server on the loopback, closed with the lesson, whatever it still holds: its port. */
async function portOf(t: TestContext, server: { listen(port: number, host: string, listening: () => void): unknown; address(): unknown; close(): unknown }): Promise<number> {
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => { server.close(); });
    return (server.address() as AddressInfo).port;
}

// @lesson -- red with the list's read tried again as a command's is (apps/cli/src/mcp/server.ts, toolsOfCaller; main.ts, `once`): a core that is busy or
// gone holds each list to its bound, and the process for a pause between two tries after its stdin closed; or with a process that waits, at its end,
// for what is pending in it (gb.ts): the connection a list gave up, ten seconds of it before a core that takes the connection and says nothing.
test('@lesson gb mcp serve asks a core that is busy, or that drops the connection, once at the most for a list, which is whole, and gives up a mute one; its stdin closed, the process ends, whatever is pending in it, a connection still being made among it', WAITS, async (t) => {
    const asked: string[] = [];
    let drops = false;
    const core = createServer((request, response) => {
        asked.push(`${request.method} ${request.url}`);
        if (drops) request.socket.destroy();
        else response.writeHead(503, { 'content-type': 'application/problem+json', 'retry-after': '1' }).end(JSON.stringify(problemOf('unavailable')));
    });
    // One that takes a connection and says nothing: a client that speaks TLS to it goes on making its connection.
    const connects = { core: `http://127.0.0.1:${await portOf(t, core)}`, mute: `https://127.0.0.1:${await portOf(t, createTcpServer(() => {}))}` };
    const env = await keyVariables();
    for (const [what, connect] of [['a 503', connects.core], ['the connection dropped', connects.core], ['a mute core', connects.mute]] as const) {
        drops = what === 'the connection dropped';
        asked.length = 0;
        const server = served(t, connect, { env });
        server.ask();
        assert.deepEqual(await server.list(), { names: ALL, kept: UNKEPT }, what);
        server.close();
        assert.equal(await server.ended, 0, `${what}: ${server.err()}`);
        // A machine that takes the whole bound to make the call gives it up before it leaves: one call, or none, and never a second.
        assert.ok(asked.length <= 1 && asked.every((one) => one === 'GET /v1/credentials/current'), `${what}: ${JSON.stringify(asked)}`);
    }
});

// @lesson -- red with a signal read at the next line alone (apps/cli/src/mcp/server.ts, serveMcp; nextLine.ts): a host that stops its server by
// one, and leaves its input open, finds it there still, a process nobody ends -- or killed later, whatever it was doing.
test('@lesson gb mcp serve ends at a signal though its host leaves its input open and says nothing more: once it answered a line, after a list, and with a list still waiting on a mute core; its status the shell\'s for the signal', WAITS, async (t) => {
    let reached = () => {};
    const core = createServer(() => { reached(); });
    const mute = `http://127.0.0.1:${await portOf(t, core)}`;
    t.after(() => { core.closeAllConnections(); });
    const env = await keyVariables();
    for (const [name, status] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]] as const) {
        for (const when of ['after a line', 'after a list', 'with a list waiting'] as const) {
            const server = served(t, mute, when === 'with a list waiting' ? { env, preload: `const { timeout } = AbortSignal; AbortSignal.timeout = (ms) => timeout(ms === ${CALLER_WAIT_MS} ? 2 ** 31 - 1 : ms);` } : {});
            // The ping of an older host: answered, the process reads its input, its handlers in place.
            assert.equal((await server.answer({ jsonrpc: '2.0', id: 'ping', method: 'ping' })).id, 'ping', `${name}, ${when}`);
            if (when === 'after a list') assert.equal((await server.answer(request('list', 'tools/list'))).id, 'list', `${name}, ${when}`);
            if (when === 'with a list waiting') {
                const asked = new Promise<void>((resolve) => { reached = resolve; });
                server.ask();
                await asked;
            }
            server.signal(name);
            assert.equal(await server.ended, status, `${name}, ${when}: ${server.err()}`);
        }
    }
});

// @lesson -- red with the failure of Linux's keychain taken for no key (apps/cli/src/store.ts, secretServiceKeychain; main.ts, `key`): the host
// keeps for five minutes a list of tools the key it could not read may not call.
test('@lesson a list of gb mcp serve on Linux, whose keychain\'s tool fails at once: the twelve, to be asked again, never kept as where there is no key; a tool that finds no item, or none installed, is no key; and a command takes the failure for no credential, as it says one is missing', WAITS, async (t) => {
    const connect = `http://127.0.0.1:${await closedPort()}`;
    const manifest = { project: projectIdOf('TEST'), app: `app_${'0'.repeat(24)}` };
    const preload = "Object.defineProperty(process, 'platform', { value: 'linux' });";
    const bin = realpathSync(mkdtempSync(join(tmpdir(), 'gb-mcp-secret-tool-')));
    t.after(() => rmSync(bin, { recursive: true, force: true }));
    const PATH = `${bin}:/usr/bin:/bin`;
    for (const [what, tool, kept] of [
        ['a service it does not reach', 'echo "secret-tool: Cannot autolaunch D-Bus without X11 \\$DISPLAY" >&2; exit 1', UNKEPT], ['a tool that breaks', 'exit 127', UNKEPT], ['a tool ended by a signal', 'kill -9 $$', UNKEPT],
        ['no item', 'exit 1', KEPT], ['no tool', null, KEPT],
    ] as const) {
        rmSync(join(bin, 'secret-tool'), { force: true });
        if (tool !== null) writeFileSync(join(bin, 'secret-tool'), `#!/bin/sh\n${tool}\n`, { mode: 0o755 });
        const server = served(t, connect, { env: { PATH }, manifest, preload });
        server.ask();
        assert.deepEqual(await server.list(), { names: ALL, kept }, what);
        server.close();
        assert.deepEqual([await server.ended, server.err()], [0, ''], what);
        // A command of a person's: the credential it lacks, whatever the tool did.
        const run = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`, GB_ENTRY, 'spaces', 'list'], { cwd: server.home, env: { ...server.env, PATH }, encoding: 'utf8' });
        assert.deepEqual([run.status, (JSON.parse(run.stdout) as { code: string }).code], [3, 'credential_missing'], `${what}: ${run.stdout}`);
    }
});

// @lesson -- red with a keychain's reader the process leaves behind (apps/cli/src/mcp/server.ts, toolsOfCaller; store.ts, runTool): a dialog that asks
// a password for nobody; or with a list that opens the keychain where no key may be there (main.ts, `key`): a person asked for a password as
// their host starts, for a list that would be the same.
test('@lesson a list of gb mcp serve opens the keychain for a key alone, where its manifest names an app and no variable or file gives a key; its reader, waiting on a person, is ended with the list at its bound, and with the process at its stdin\'s end, and is gone by the answer; a person\'s session is looked for by no list', WAITS, async (t) => {
    const connect = `http://127.0.0.1:${await closedPort()}`;
    const [project, app] = [projectIdOf('TEST'), `app_${'0'.repeat(24)}`];
    const bin = realpathSync(mkdtempSync(join(tmpdir(), 'gb-mcp-keychain-')));
    t.after(() => rmSync(bin, { recursive: true, force: true }));
    const calls = join(bin, 'calls');
    // The Secret Service's tool, on macOS too, since the CLI finds it by the PATH: it says who it is and what it was asked, and waits.
    writeFileSync(join(bin, 'secret-tool'), `#!/bin/sh\necho "$$ $*" >> '${calls}'\nexec sleep 600\n`, { mode: 0o755 });
    const started = () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter((line) => line !== '') : []);
    const alive = (call: string) => { try { process.kill(Number(call.split(' ')[0]), 0); return true; } catch { return false; } };
    t.after(() => { for (const call of started()) if (alive(call)) process.kill(Number(call.split(' ')[0]), 'SIGKILL'); });
    // A run of the tool's own bound, five seconds, never passes there: what ends the reader is its list, or nothing does.
    const preload = `Object.defineProperty(process, 'platform', { value: 'linux' });
        const { setTimeout } = globalThis; globalThis.setTimeout = (fire, ms, ...given) => setTimeout(fire, ms === ${KEYCHAIN_WAIT_MS} ? 2 ** 31 - 1 : ms, ...given);`;
    const PATH = `${bin}:/usr/bin:/bin`;
    // Where a key may be there: the reader started, and gone once its list is answered, by its bound or by the stdin's end, whichever comes.
    for (const end of ['its bound', 'the stdin\'s end']) {
        rmSync(calls, { force: true });
        const server = served(t, connect, { env: { PATH }, manifest: { project, app }, preload });
        server.ask();
        while (started().length === 0) await new Promise((resolve) => { setImmediate(resolve); });
        if (end !== 'its bound') server.close();
        assert.deepEqual(await server.list(), { names: ALL, kept: UNKEPT }, end);
        assert.deepEqual(started().map((call) => [call.replace(/^\d+ /, ''), alive(call)]), [[`lookup service genesysbrain account TEST/key/${project}/${app}`, false]], `${end}: the key's reader alone, and gone`);
        server.close();
        assert.equal(await server.ended, 0, `${end}: ${server.err()}`);
    }
    // Where none may be: nothing started, by the list nor after it.
    const variables = await keyVariables();
    const file = join(bin, 'TEST-key.env');
    writeFileSync(file, `GB_API_KEY=${variables.GB_API_KEY}\nGB_CLIENT_KEY=${variables.GB_CLIENT_KEY}\n`, { mode: 0o600 });
    for (const [what, over, kept] of [
        ['no manifest, a person\'s', {}, KEPT], ['a manifest that names no app, a person\'s', { manifest: { project } }, KEPT],
        ['the key in the environment', { env: variables, manifest: { project, app } }, UNKEPT], ['the key\'s file', { env: { GB_CREDENTIALS: file }, manifest: { project, app } }, UNKEPT],
    ] as const) {
        rmSync(calls, { force: true });
        const server = served(t, connect, { preload, ...over, env: { ...('env' in over ? over.env : {}), PATH } });
        server.ask();
        assert.deepEqual(await server.list(), { names: ALL, kept }, what);
        server.close();
        assert.deepEqual([await server.ended, started()], [0, []], `${what}: ${server.err()}`);
    }
});

// @lesson -- red with a list its host cancelled answered (apps/cli/src/mcp/server.ts, CANCELLED), or one the stdin's end finds waiting for its caller
// answered nothing: a host that writes its request and closes, as a pipe does, shown no tool; or with what reads the key not told of either, or
// still at it when the server ends (toolsOfCaller).
test('@lesson a list waiting for its caller: cancelled by its host, it is answered nothing; at the stdin\'s end, it is answered whole, and the server ends; what reads the key is ended with it, its end waited for', async () => {
    for (const [cancelled, waits] of [[true, 'the core'], [false, 'the core'], [true, 'the key'], [false, 'the key']] as const) {
        const what = `${cancelled ? 'cancelled' : 'the stdin\'s end'}, waiting for ${waits}`;
        let reached!: () => void;
        const waiting = new Promise<void>((resolve) => { reached = resolve; });
        let reading = false;
        const key = async (signal: AbortSignal): Promise<GenesysBrain> => {
            if (waits === 'the core') return { call: () => { reached(); return new Promise(() => {}); } } as unknown as GenesysBrain;
            // A reader told to end takes a while to: the list and the server wait for it.
            reading = true;
            reached();
            await new Promise<void>((resolve) => { signal.addEventListener('abort', () => { setImmediate(() => setImmediate(resolve)); }, { once: true }); });
            reading = false;
            throw signal.reason;
        };
        const out: Array<readonly [string, boolean]> = [];
        const status = await serveMcp({
            version: 'TEST', out: (line) => out.push([line, reading]), err: () => {}, signal: new AbortController().signal, client: async () => { throw new Error('TEST: no tool is called'); }, key,
            endsIn: () => new AbortController().signal,
            lines: async function* () {
                yield JSON.stringify(request('list', 'tools/list'));
                await waiting;
                if (cancelled) yield JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'list' } });
            },
        });
        assert.deepEqual([status, reading, out.map(([line, still]) => [listed((JSON.parse(line) as { result?: Record<string, unknown> }).result), still])],
            [0, false, cancelled ? [] : [[{ names: ALL, kept: UNKEPT }, false]]], what);
    }
});

// @lesson -- red with a route that decides a key's right by itself and not by the kernel's table (services/core/src/http/, KEY_OPERATION_OF): a
// history read by a key of the search, or the table saying of a call what the core does not do; a person's request too, asked in an end user's name,
// without which it is refused for that before any right is looked at.
test('@lesson the core refuses a key for its right exactly where the table of what each call asks says so: each call of the API a key may make, by a key of each right alone, of nothing the project holds, those made in an end user\'s name alone in one\'s', WAITS, async (t) => {
    const { world, projectId, spaceId, key } = await callers(t);
    /** The calls a key makes for one of its app's end users alone, whose name each needs before its right is looked at. */
    const IN_A_PERSONS_NAME = ['askErasure', 'askVeto', 'getPersonRequest'];
    /** What each call requires, by its name, of nothing the project holds; a write's text beside. */
    const given: Readonly<Record<string, unknown>> = {
        projectId, spaceId, spaces: [spaceId], conversationId: `conv_${'0'.repeat(24)}`, messageId: '0'.repeat(32), jobId: `job_${'0'.repeat(32)}`, endUserId: `eu_${'0'.repeat(24)}`,
        requestId: `req_${'0'.repeat(24)}`, identity: '0'.repeat(16), other: '1'.repeat(16), question: 'Which depot?', query: 'the depot', text: 'Which depot?', want: 'rows', type: 'lease',
        record: [spaceId, '0'.repeat(32)], tag: `[PERSON_${'0'.repeat(16)}]`, doc: `doc_${'0'.repeat(32)}`, steps: [{ op: 'count', rows: { contains: 'depot' } }], ids: ['0'.repeat(32)],
    };
    for (const right of ['ingest', 'search', 'chat', 'history'] as const) {
        const sdk = world.sdk(await key(right), { retries: 0 });
        const { endUserId } = await sdk.createEndUser({ projectId }) as { readonly endUserId: string };
        const [refused, expected, reached]: [string[], string[], string[]] = [[], [], []];
        for (const [operationId, asked] of Object.entries(KEY_OPERATION_OF)) {
            world.h.clock.advance(5_000);
            if (asked !== null && asked !== right) expected.push(operationId);
            const input = Object.fromEntries((OPERATIONS[operationId as OperationId] as ClientOperation).inputs.filter((one) => one.required && !one.minted).map(({ name }) => [name, given[name]]));
            const inAPersonsName = IN_A_PERSONS_NAME.includes(operationId);
            // One member of several where the declaration requires none alone: a write's content, what an erasure is asked of.
            const oneOf = operationId === 'ingestMemory' ? { content: 'A note of the TEST depot.' } : operationId === 'askErasure' ? { identity: given.identity } : {};
            const status = await sdk.call(operationId as OperationId, { ...input, ...oneOf, ...(inAPersonsName ? { endUser: endUserId } : {}) } as never).then(() => 200, (error: unknown) => {
                if (error instanceof GenesysBrainError && error.status !== undefined) return error.status;
                throw error;
            });
            if (status === 403) refused.push(operationId);
            else if (inAPersonsName && status !== 400) reached.push(operationId);
        }
        assert.deepEqual(refused, expected, `a key of ${right} alone`);
        assert.deepEqual(reached.sort(), [...IN_A_PERSONS_NAME].sort(), `a key of ${right} alone: the control, a person's request past what is read before the right`);
    }
});

// @lesson -- red with an operation a key may call, by its declaration, that the kernel's table does not hold, or one there that no key calls: a right no
// route asks; or with a tool of the clients' table written with another right than its call's: a list that parts from what the core refuses.
test('@lesson the table of what each call asks of a key holds the operations the API declares for one, and no other; the clients\' table says it of each tool of the local server, and a tool whose call no key makes stops the generator', () => {
    const declared = Object.values(OPERATIONS as Readonly<Record<string, ClientOperation>>).filter((operation) => operation.credentials.includes('apiKey')).map(({ operationId }) => operationId);
    const asks: Readonly<Record<string, string | null>> = KEY_OPERATION_OF;
    assert.deepEqual(Object.keys(asks).sort(), [...declared].sort());
    assert.deepEqual(MCP_TOOLS.map(({ name, keyOperation }) => [name, keyOperation]), MCP_TOOLS.map(({ name, operationId }) => [name, asks[operationId]]));
    const { search, ...others } = asks;
    assert.equal(search, 'search');
    assert.throws(() => clientTable({ ...readSources(), keyOperations: others }), (error: unknown) => error instanceof GenerationRefused && /genesysbrain_search calls search, which no key may call/u.test(error.message));
});
