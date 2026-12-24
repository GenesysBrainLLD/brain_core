// The local MCP server's list of tools, its caller's own (apps/cli/src/mcp/server.ts, toolsOfCaller): what the core answers of the credential
// (`gb auth status`) read once a list, and by the one table the core refuses a key by (packages/kernel-authorization, KEY_OPERATION_OF), which the
// clients' table holds beside each tool. On the clients' world, the real core behind the SDK, each key a real one; the server in this process,
// driven as a stdio host drives it, where time is the test's: the wait a list is bound by ends where the lesson ends it. And the server as a
// process of its own, on the machine's time, before a core that is busy, gone or mute.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { CALLER_WAIT_MS, toolDefinition } from '../../apps/cli/src/mcp/server.ts';
import { KEY_OPERATION_OF } from '../../packages/kernel-authorization/src/index.ts';
import { GenesysBrainError, MCP_TOOLS, OPERATIONS, exportClientKey, generateClientKey, refusedHere, type ApiKeyCreated, type App, type ClientOperation, type Credential, type GenesysBrain, type OperationId, type Secret } from '../../packages/sdk/src/index.ts';
import { MCP_REVISION } from '../../packages/surface/src/mcp.ts';
import { problemOf } from '../../packages/surface/src/problems.ts';
import { closedPort } from '../creation/testing/world.ts';
import { GenerationRefused, clientTable, readSources } from './generate.ts';
import { personMakesWorkspace } from './testing/person.ts';
import { exchanged, type Sent } from './testing/mcpExchange.ts';
import { GB_ENTRY, PERSON, clientsWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const META = { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION, 'io.modelcontextprotocol/clientCapabilities': {} };
const request = (id: string, method: string, params: Record<string, unknown> = {}): Sent => ({ jsonrpc: '2.0', id, method, params: { _meta: META, ...params } });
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
// it 403; or with a list and the core's refusals read off two tables: a right moved in one alone (packages/kernel-authorization, KEY_OPERATION_OF).
test('@lesson the list holds the tools its caller may call and no other: a key\'s by its operations, a person\'s session every one; each tool of the view, called with that credential, is refused by the core for its right exactly where the list does not hold it; the credential asked of the core once a list, never at a call', WAITS, async (t) => {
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
    for (const [what, credential, expected] of cases) {
        world.h.clock.advance(60_000);
        world.h.answered.length = 0;
        const sdk = world.sdk(credential, { retries: 0 });
        const answers = await exchanged([
            request('list', 'tools/list'), ...ALL.map((name) => request(name, 'tools/call', { name, arguments: { projectId, ...calls[name] } })), request('again', 'tools/list'),
        ], async () => sdk);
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
        assert.deepEqual(world.h.answered.filter(({ path }) => path === '/v1/credentials/current').map(({ status }) => status), [200, 200], `${what}: once a list, and at no call`);
    }
});

// @lesson -- red with a list that fails, or is empty, where its caller cannot be known (apps/cli/src/mcp/server.ts, toolsOfCaller): a host that has
// no credential yet, or whose core is away, shown no server at all; or with one kept that a caller known later would have had shorter.
test('@lesson a list whose caller cannot be known is whole, and may be asked again at once: no credential, a key the core refuses, no core at its address, an answer that does not come within the bound; asked again once the core answers, its caller\'s own; an older host is given the same tools', WAITS, async (t) => {
    const { world, key } = await callers(t);
    const search = await key('search');
    const dead = { ...search, bearer: `gbk_TEST${'A'.repeat(39)}` } as Credential;
    const away = world.sdk(search, { retries: 0, connect: `http://127.0.0.1:${await closedPort()}` });
    const never = { call: () => new Promise(() => {}) } as unknown as GenesysBrain;
    const waited: number[] = [];
    const clients: unknown[] = [];
    const cases: ReadonlyArray<readonly [string, () => Promise<GenesysBrain>]> = [
        ['no credential', async () => { throw refusedHere('credential_missing', 'reauthenticate', 'No credential to call with', 'TEST'); }],
        ['a key the core refuses', async () => world.sdk(dead, { retries: 0 })], ['no core at its address', async () => away],
        ['no answer in time', async () => never],
    ];
    for (const [what, client] of cases) {
        // The bound's end: the lesson's, once the list waits, where no answer comes; else never.
        const endsIn = (ms: number) => {
            waited.push(ms);
            const bound = new AbortController();
            if (what === 'no answer in time') setImmediate(() => bound.abort());
            return bound.signal;
        };
        const answers = await exchanged([request('list', 'tools/list')], async (...given) => { clients.push(given); return client(); }, { endsIn });
        assert.deepEqual(answers.get('list')?.result, { resultType: 'complete', tools: WHOLE, ...UNKEPT, _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'genesysbrain', version: 'TEST' } } }, what);
        const older = await exchanged([{ method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {} }, jsonrpc: '2.0', id: 0 }, { method: 'tools/list', jsonrpc: '2.0', id: 1 }], client, { endsIn });
        assert.deepEqual(older.get(1)?.result, { tools: WHOLE }, `${what}: an older host`);
    }
    assert.deepEqual([...new Set(waited)], [CALLER_WAIT_MS], 'each list bound by the one wait');
    assert.deepEqual(clients, cases.map(() => ['getCurrentCredential', { once: true }]), 'and asked by a client that tries nothing again');
    // The core back: the list asked again is its caller's.
    let up = false;
    const answers = await exchanged([request('first', 'tools/list'), request('then', 'tools/list')], async () => { const client = up ? world.sdk(search) : away; up = true; return client; });
    assert.deepEqual([listed(answers.get('first')?.result), listed(answers.get('then')?.result)], [{ names: ALL, kept: UNKEPT }, { names: ALL.filter((name) => !['genesysbrain_get_job', 'genesysbrain_ingest'].includes(name)), kept: KEPT }]);
});

// @lesson -- red with the list's read tried again as a command's is (apps/cli/src/mcp/server.ts, toolsOfCaller; main.ts, `once`): a core that is busy or
// gone holds each list to its bound, and the process for a pause between two tries after its stdin closed; or with a process that waits, at its end,
// for the connection a list gave up (gb.ts): ten seconds of it before a core that takes the connection and says nothing.
test('@lesson gb mcp serve asks a core that is busy, or that drops the connection, once for a list, which is whole at once, and waits for a mute one no more than its bound; its stdin closed, the process ends, whatever connection is still being made', WAITS, async (t) => {
    const asked: string[] = [];
    let drops = false;
    const core = createServer((request, response) => {
        asked.push(`${request.method} ${request.url}`);
        if (drops) request.socket.destroy();
        else response.writeHead(503, { 'content-type': 'application/problem+json', 'retry-after': '1' }).end(JSON.stringify(problemOf('unavailable')));
    });
    // One that takes a connection and says nothing: a client that speaks TLS to it goes on making its connection.
    const mute = createTcpServer(() => {});
    const port = async (server: { listen(port: number, host: string, listening: () => void): unknown; address(): unknown }) => {
        await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
        return (server.address() as AddressInfo).port;
    };
    const connects = { busy: `http://127.0.0.1:${await port(core)}`, mute: `https://127.0.0.1:${await port(mute)}` };
    t.after(() => { core.close(); mute.close(); });
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'gb-mcp-caller-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'config', 'genesysbrain', 'config.json'), JSON.stringify({ format: 'gb-config/1', default: 'busy', profiles: Object.fromEntries(Object.entries(connects).map(([name, connect]) =>
        [name, { endpoint: 'https://test.example', connect, environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(home, 'unused.json') }])) }));
    const credentials = join(home, 'TEST-key.env');
    writeFileSync(credentials, `GB_API_KEY=gbk_TEST${'A'.repeat(39)}\nGB_CLIENT_KEY=${await exportClientKey(await generateClientKey({ extractable: true }))}\n`, { mode: 0o600 });
    for (const [what, profile, times] of [['a 503', 'busy', 1], ['the connection dropped', 'busy', 1], ['a mute core', 'mute', 0]] as const) {
        drops = what === 'the connection dropped';
        asked.length = 0;
        const server = spawn(process.execPath, [GB_ENTRY, '--profile', profile, 'mcp', 'serve'],
            { cwd: home, env: { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state'), GB_CREDENTIALS: credentials, PATH: '/usr/bin:/bin', TZ: 'UTC' } });
        t.after(() => { server.kill('SIGKILL'); });
        let [out, err] = ['', ''];
        server.stderr.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
        const line = new Promise<string>((resolve) => { server.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); if (out.includes('\n')) resolve(out); }); });
        const ended = new Promise<number | null>((resolve) => { server.once('close', resolve); });
        server.stdin.write(`${JSON.stringify(request('list', 'tools/list'))}\n`);
        const { result } = JSON.parse(await Promise.race([line, ended.then((status) => { throw new Error(`ended first, ${status}: ${err}`); })])) as { result?: Record<string, unknown> };
        assert.deepEqual(listed(result), { names: ALL, kept: UNKEPT }, what);
        server.stdin.end();
        // Past the stdin's end the process has nothing to wait for: a few seconds are a loaded machine's, and well under the connection's ten.
        const late = new AbortController();
        const status = await Promise.race([ended, after(6_000, 'still there', { signal: late.signal })]);
        late.abort();
        assert.deepEqual([status, asked], [0, Array.from({ length: times }, () => 'GET /v1/credentials/current')], `${what}: ${err}`);
    }
});

// @lesson -- red with a list its host cancelled answered (apps/cli/src/mcp/server.ts, CANCELLED), or one the stdin's end finds waiting for its caller
// answered nothing: a host that writes its request and closes, as a pipe does, shown no tool.
test('@lesson a list waiting for its caller: cancelled by its host, it is answered nothing; at the stdin\'s end, it is answered whole, and the server ends', async () => {
    let reached!: () => void;
    const waiting = new Promise<void>((resolve) => { reached = resolve; });
    const never = async () => ({ call: () => { reached(); return new Promise(() => {}); } }) as unknown as GenesysBrain;
    const { serveMcp } = await import('../../apps/cli/src/mcp/server.ts');
    for (const cancelled of [true, false]) {
        const out: string[] = [];
        const status = await serveMcp({
            version: 'TEST', out: (line) => out.push(line), err: () => {}, signal: new AbortController().signal, client: never, endsIn: () => new AbortController().signal,
            lines: async function* () {
                yield JSON.stringify(request('list', 'tools/list'));
                await waiting;
                if (cancelled) yield JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'list' } });
            },
        });
        assert.deepEqual([status, out.map((line) => listed((JSON.parse(line) as { result?: Record<string, unknown> }).result))], [0, cancelled ? [] : [{ names: ALL, kept: UNKEPT }]], cancelled ? 'cancelled' : 'the stdin\'s end');
    }
});

// @lesson -- red with a route that decides a key's right by itself and not by the kernel's table (services/core/src/http/, KEY_OPERATION_OF): a
// history read by a key of the search, or the table saying of a call what the core does not do.
test('@lesson the core refuses a key for its right exactly where the table of what each call asks says so: each call of the API a key may make, by a key of each right alone, of nothing the project holds', WAITS, async (t) => {
    const { world, projectId, spaceId, key } = await callers(t);
    /** What each call requires, by its name, of nothing the project holds; a write's text beside. */
    const given: Readonly<Record<string, unknown>> = {
        projectId, spaceId, spaces: [spaceId], conversationId: `conv_${'0'.repeat(24)}`, messageId: '0'.repeat(32), jobId: `job_${'0'.repeat(32)}`, endUserId: `eu_${'0'.repeat(24)}`,
        requestId: `req_${'0'.repeat(24)}`, identity: '0'.repeat(16), other: '1'.repeat(16), question: 'Which depot?', query: 'the depot', text: 'Which depot?', want: 'rows', type: 'lease',
        record: [spaceId, '0'.repeat(32)], tag: `[PERSON_${'0'.repeat(16)}]`, doc: `doc_${'0'.repeat(32)}`, steps: [{ op: 'count', rows: { contains: 'depot' } }], ids: ['0'.repeat(32)],
    };
    for (const right of ['ingest', 'search', 'chat', 'history'] as const) {
        const sdk = world.sdk(await key(right), { retries: 0 });
        const [refused, expected]: [string[], string[]] = [[], []];
        for (const [operationId, asked] of Object.entries(KEY_OPERATION_OF)) {
            world.h.clock.advance(5_000);
            if (asked !== null && asked !== right) expected.push(operationId);
            const input = Object.fromEntries((OPERATIONS[operationId as OperationId] as ClientOperation).inputs.filter((one) => one.required && !one.minted).map(({ name }) => [name, given[name]]));
            const status = await sdk.call(operationId as OperationId, { ...input, ...(operationId === 'ingestMemory' ? { content: 'A note of the TEST depot.' } : {}) } as never).then(() => 200, (error: unknown) => {
                if (error instanceof GenesysBrainError && error.status !== undefined) return error.status;
                throw error;
            });
            if (status === 403) refused.push(operationId);
        }
        assert.deepEqual(refused, expected, `a key of ${right} alone`);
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
