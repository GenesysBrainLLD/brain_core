// The doors (doors.ts), each over an installation a lesson gives it: what a caller sent, what it read, and what counts as reached -- a
// command, an operation or a tool whose answer holds what it declares, or the installation's own refusal. An answer empty, of another call
// or of another form stops the step, a client's own refusal reaches nothing, none is asked once the run is halted, and no failure says
// more than its door and its kind. And every reply of every door, whole, is kept for what none may hold.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROBLEMS, redact, type Credential } from '../../packages/sdk/src/index.ts';
import { PERSON_FILE } from './browser.ts';
import { asJson } from './contracts.ts';
import { Halt } from './counting.ts';
import {
    ANSWER_MS, COMMAND_MS, CliDoor, HostedMcpDoor, LocalMcpDoor, PythonDoor, Reached, RestDoor, SdkDoor, answerOf, commandNamed, credentialOf, credentialsFile, toolCalled, type Installed, type Lines, type Reply, type SdkClient,
} from './doors.ts';
import { bare, halted, person, signedInAt, type Parts } from './testing/bare.ts';

const SPACES = { data: [{ spaceId: 'space_000000000000000000000001', name: 'TEST one', release: { PERSON: 'forbidden', ORGANIZATION: 'forbidden', LOCATION: 'forbidden' } }] };
const JOB = 'job_00000000000000000000000000000001';
const refusal = (code: keyof typeof PROBLEMS) => ({ code, status: PROBLEMS[code].status, action: PROBLEMS[code].action, nextStep: PROBLEMS[code].nextStep });

function folderOf(t: TestContext): string {
    const folder = mkdtempSync(join(tmpdir(), 'rehearsal-doors-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    return folder;
}

test('what a run reached is each operation by every door it came by', () => {
    const reached = new Reached();
    for (const [operation, door] of [['listSpaces', 'cli'], ['listSpaces', 'ts_sdk'], ['getJob', 'cli']] as const) reached.operation(operation, door);
    assert.deepEqual([[...reached.operations].map(([id, doors]) => [id, [...doors]]), [...reached.doors]], [[['listSpaces', ['cli', 'ts_sdk']], ['getJob', ['cli']]], ['cli', 'ts_sdk']]);
});

test("a line of the CLI's is told by the command its table declares, its global flags aside, and none where the CLI answers it alone", () => {
    for (const [line, command] of [
        ['--admin keys revoke --held-by TEST --project prj_x', 'gb keys revoke --held-by <subject>'], ['keys revoke key_x', 'gb keys revoke'], ['chat delete conv_x --message m', 'gb chat delete --message <messageId>'],
        ['chat history conv_x --clear', 'gb chat history --clear'], ['--format json chat history conv_x', 'gb chat history'], ['profile add p --endpoint x', 'gb profile add'],
        ['account use acc_x', 'gb account use'], ['account status', 'gb account status'], ['account projects list', 'gb account'], ['--admin', 'gb --admin'],
        ['--admin types state type_x --type-version 1 --state closed', 'gb types state'], ['--admin types state type_x --version 1 --state closed', null], ['--version', null], ['spaces list --help', null], ['no such', null], ['', null],
    ] as const) assert.equal(commandNamed(line === '' ? [] : line.split(' ')), command, line);
});

/** The CLI's door over lines a lesson answers, in their order, and what each was started with. */
function cli(answers: ReadonlyArray<{ readonly status?: number; readonly out?: unknown }>, halt = new Halt()) {
    const left = [...answers];
    const started: Array<{ readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>>; readonly cwd: string; readonly stdin: string; readonly ms: number }> = [];
    const reached = new Reached();
    const installed = bare({
        gb: async (argv, { env, cwd, stdin, ms }) => {
            started.push({ argv, env, cwd, stdin, ms });
            const { status = 0, out = '' } = left.shift() ?? {};
            return { status, stderr: '', stdout: typeof out === 'string' ? out : `${JSON.stringify(out)}\n` };
        },
    });
    return { door: new CliDoor(installed, halt, reached, '/TEST/home', { PATH: '/bin' }), started, reached };
}

test('a command counts as reached where it printed what it declares, or the installation refused it; a success of another form stops the step', async () => {
    const ran = async (status: number, out: unknown, argv = ['spaces', 'list']) => {
        const { door, reached } = cli([{ status, out }]);
        const run = await door.gb(argv);
        return { run, commands: [...reached.commands], operations: [...reached.operations.keys()], doors: [...reached.doors] };
    };
    const listed = await ran(0, SPACES);
    assert.deepEqual([listed.commands, listed.operations, listed.doors], [['gb spaces list'], ['listSpaces'], ['cli']]);
    assert.deepEqual([listed.run.command, listed.run.status, listed.run.json], ['gb spaces list', 0, SPACES]);
    assert.deepEqual((await ran(5, refusal('project_not_found'))).commands, ['gb spaces list'], "the installation's refusal, one the operation declares");
    for (const out of [{}, '', 'gb 1.0.0', { data: [{}] }, refusal('document_not_found')]) await assert.rejects(ran(0, out), { message: 'gb spaces list answered what it does not declare' }, JSON.stringify(out));
    for (const [status, out] of [[1, SPACES], [5, refusal('document_not_found')], [4, { ...refusal('unauthorized'), status: null }], [70, '']] as const) assert.deepEqual((await ran(status, out)).commands, [], `${status} ${JSON.stringify(out)}`);
    assert.deepEqual((await ran(0, { pages: [{ jobId: JOB }] }, ['memories', 'ingest', '--document', '/TEST/a.txt'])).commands, ['gb memories ingest'], "a document's pages, as the line prints them");
    await assert.rejects(ran(0, { pages: [{ jobId: JOB }] }, ['memories', 'ingest', '--file', '/TEST/a.txt']), /gb memories ingest answered what it does not declare/);
    const local = await ran(0, 'written', ['init']);
    assert.deepEqual([local.commands, local.operations], [['gb init'], []], 'a command of no operation, run whole');
    for (const [status, out] of [[2, ''], [4, refusal('unauthorized')]] as const) assert.deepEqual((await ran(status, out, ['init'])).commands, []);
    const none = { code: 'account_service_none', status: null };
    assert.deepEqual((await ran(1, none, ['account', 'accounts', 'list'])).commands, ['gb account'], 'an installation with no account service refuses the group: its whole run there');
    for (const [out, argv] of [[none, ['account', 'use', 'TEST']], [none, ['init']], [{ ...none, code: 'transport_failed' }, ['account', 'accounts', 'list']]] as const) assert.deepEqual((await ran(1, out, [...argv])).commands, [], argv.join(' '));
    assert.deepEqual((await ran(0, SPACES, ['--version'])).commands, []);
});

test('a line runs in the home of the run, as the person of a file or on the credentials of one, and none once the run is halted', async () => {
    const { door, started } = cli([{ out: signedInAt('/TEST/owner.session') }, { out: SPACES }]);
    await door.gb(['auth', 'login'], { as: person('owner') });
    await door.gb(['spaces', 'list'], { credentials: '/TEST/reader.key', cwd: '/TEST/work', stdin: 'in', ms: 5 });
    assert.deepEqual(started[0]?.env, { PATH: '/bin', [PERSON_FILE]: '/TEST/owner.person.json' });
    assert.deepEqual([started[0]?.cwd, started[0]?.stdin, started[0]?.ms], ['/TEST/home', '', COMMAND_MS]);
    assert.deepEqual(started[1], { argv: ['spaces', 'list'], env: { PATH: '/bin', GB_CREDENTIALS: '/TEST/reader.key' }, cwd: '/TEST/work', stdin: 'in', ms: 5 });
    const stopped = cli([], halted());
    await assert.rejects(stopped.door.gb(['spaces', 'list']), /TEST stopped/);
    assert.equal(stopped.started.length, 0);
});

test("a shell's lines are paired with what it printed for each, and counted as reached each by its own; a line lost or one too many pairs none", async () => {
    const shell = async (printed: readonly unknown[], typed: ReadonlyArray<readonly string[]> = [['spaces', 'list'], ['auth', 'status']]) => {
        const { door, started, reached } = cli([{ out: printed.map((line) => `${JSON.stringify(line)}\n`).join('') }]);
        const { status, answers } = await door.shell(['shell'], typed, { credentials: '/TEST/owner.session' });
        assert.equal(started[0]?.env.GB_CREDENTIALS, '/TEST/owner.session');
        return { status, answers, stdin: started[0]?.stdin, commands: [...reached.commands].sort() };
    };
    const both = await shell([SPACES, refusal('unauthorized')]);
    assert.deepEqual(both, { status: 0, stdin: 'spaces list\nauth status\n', commands: ['gb auth status', 'gb shell', 'gb spaces list'], answers: [{ command: 'gb spaces list', json: SPACES }, { command: 'gb auth status', json: refusal('unauthorized') }] });
    for (const printed of [[SPACES], [SPACES, {}, SPACES], []]) {
        const read = await shell(printed);
        assert.deepEqual([read.answers.map((a) => a.json), read.commands], [[null, null], ['gb shell']], JSON.stringify(printed.length));
    }
    const none = await shell([SPACES, refusal('unauthorized')], [['spaces', 'list'], ['no', 'such']]);
    assert.deepEqual([none.answers.map((a) => a.command), none.commands], [['gb spaces list', null], ['gb shell', 'gb spaces list']], 'a line of no command is answered, and none is reached by it');
});

const KEY: Credential = { kind: 'apiKey', bearer: 'TEST', clientKey: null as never };

/** The SDK's door over clients a lesson gives, one for each credential asked. */
function sdk(call: (operation: string) => unknown, halt = new Halt()) {
    const reached = new Reached();
    const made: Array<Credential | null> = [];
    const asked: string[] = [];
    const answer = async (operation: string): Promise<unknown> => { asked.push(operation); return call(operation); };
    const installed = bare({
        client(credential) {
            made.push(credential);
            return { call: (operation) => answer(operation), certificates: () => answer('certificates'), ingestDocument: () => answer('ingestDocument'), ingressKey: async () => ({ kid: 'TEST' }) as never } satisfies SdkClient;
        },
    });
    return { door: new SdkDoor(installed, halt, reached), reached, made, asked };
}

test("the SDK's door reads a value or a refusal's problem, counts each held as declared, and says of any other failure its kind alone", async () => {
    const held = sdk(() => SPACES);
    assert.deepEqual(await held.door.call(KEY, 'listSpaces', {}), { value: SPACES, refused: null });
    await held.door.call(KEY, 'listSpaces', {});
    await held.door.call(null, 'listSpaces', {});
    assert.deepEqual([held.made, [...held.reached.operations.keys()], [...held.reached.doors]], [[KEY, null], ['listSpaces'], ['ts_sdk']], 'one client a credential');
    const thrown = (problem: object) => () => { throw Object.assign(new Error('TEST'), { toProblem: () => problem }); };
    for (const [answer, reached] of [
        [thrown(refusal('project_not_found')), ['listSpaces']], [thrown({ ...refusal('project_not_found'), status: null }), []], [thrown(refusal('document_not_found')), []],
    ] as const) {
        const { door, reached: at } = sdk(answer);
        assert.equal((await door.call(KEY, 'listSpaces', {})).value, null);
        assert.deepEqual([...at.operations.keys()], reached);
    }
    for (const value of [{}, null, { data: [{}] }]) await assert.rejects(sdk(() => value).door.call(KEY, 'listSpaces', {}), { message: "the TypeScript SDK's listSpaces answered what it does not declare" });
    await assert.rejects(sdk(() => { throw new TypeError('gbk_TEST_SECRET at https://core.example.invalid/?x'); }).door.call(KEY, 'listSpaces', {}), (e: Error) => e.message === "the TypeScript SDK's listSpaces failed: TypeError");
    const stopped = sdk(() => SPACES, halted());
    await assert.rejects(stopped.door.call(KEY, 'listSpaces', {}), /TEST stopped/);
    assert.deepEqual(stopped.asked, []);
    for (const pages of [[], [{}], [{ jobId: JOB }, { jobId: null }]]) await assert.rejects(sdk(() => ({ pages })).door.ingestDocument(KEY, {}), /ingestMemory answered what it does not declare/, JSON.stringify(pages));
    assert.equal((await sdk(() => ({ pages: [{ jobId: JOB }] })).door.ingestDocument(KEY, {})).refused, null);
    const certified = sdk(() => ({ certificates: [] }));
    assert.deepEqual([await certified.door.ingressKey(KEY), certified.asked, [...certified.reached.operations.keys()]], [{ kid: 'TEST' }, ['certificates'], ['getMaskerCertificates']], 'the key is read of certificates read again');
    await assert.rejects(sdk(thrown(refusal('ingress_key_rotated'))).door.ingressKey(KEY), { message: "the masker's certificates, read again: ingress_key_rotated" });
});

/** A child that answers each line as a lesson says, and what it was told. */
function lines(answer: (asked: Readonly<Record<string, unknown>>) => unknown): { readonly child: Lines; readonly told: string[] } {
    const told: string[] = [];
    return { told, child: { tell: (line) => { told.push(line); }, ask: async (line) => { told.push(line); return JSON.stringify(answer(asJson(JSON.parse(line)))); }, close: async () => {} } };
}

const APP = `app_${'0'.repeat(24)}`;

function keyFile(folder: string, name: 'GB_API_KEY' | 'GB_SESSION' = 'GB_API_KEY'): string {
    const path = join(folder, 'TEST.key');
    const clientKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
    writeFileSync(path, `# TEST: GB_PERSON=none\n${name}=gbk_TEST_${'0'.repeat(24)}\nGB_CLIENT_KEY=${clientKey}\nGB_APP=${APP}\n`, { mode: 0o600 });
    return path;
}

test("a credentials file's secrets are known to the process from the moment it is read, its ids are not, and it is a key's or a session's", async (t) => {
    const folder = folderOf(t);
    const path = keyFile(folder);
    const held = credentialsFile(path);
    assert.equal(redact(`${held.GB_API_KEY} ${held.GB_CLIENT_KEY} ${held.GB_APP}`), `[redacted] [redacted] ${APP}`);
    assert.deepEqual(Object.keys(held).sort(), ['GB_API_KEY', 'GB_APP', 'GB_CLIENT_KEY'], 'no comment read as a name');
    assert.deepEqual(await credentialOf(path).then(({ kind, bearer }) => [kind, bearer]), ['apiKey', held.GB_API_KEY]);
    assert.deepEqual(await credentialOf(keyFile(folder, 'GB_SESSION')).then(({ kind, bearer, use }) => [kind, bearer, use]), ['session', held.GB_API_KEY, 'data']);
    writeFileSync(path, `GB_CLIENT_KEY=${held.GB_CLIENT_KEY}\n`);
    await assert.rejects(credentialOf(path), /neither a key nor a session/);
    writeFileSync(path, 'GB_API_KEY=TEST\n');
    await assert.rejects(credentialOf(path), /a client key is PKCS#8/);
});

test("the Python SDK's door pairs each answer with its call, and counts what is held as declared", async (t) => {
    const folder = folderOf(t);
    const file = keyFile(folder);
    const asked = async (answer: object | ((id: unknown) => object), operation = 'listSpaces') => {
        const reached = new Reached();
        const { child, told } = lines((line) => (typeof answer === 'function' ? answer(line.id) : { id: line.id, ...answer }));
        const door = new PythonDoor(bare({ python: () => child }), new Halt(), reached);
        const called = await door.call(file, operation, { projectId: 'prj_x' });
        return { called, told, operations: [...reached.operations.keys()], doors: [...reached.doors] };
    };
    const right = await asked({ value: SPACES });
    assert.deepEqual([right.called, right.operations, right.doors], [{ value: SPACES, refused: null }, ['listSpaces'], ['python_sdk']]);
    const told = asJson(JSON.parse(right.told[0] as string));
    const { GB_API_KEY: bearer, GB_CLIENT_KEY: clientKey } = credentialsFile(file);
    assert.deepEqual(told, { id: 1, op: 'listSpaces', inputs: { projectId: 'prj_x' }, credential: { kind: 'apiKey', bearer, clientKey } });
    const { child, told: sentLines } = lines((line) => ({ id: line.id, value: SPACES }));
    const door = new PythonDoor(bare({ python: () => child }), new Halt(), new Reached());
    const session = keyFile(folder, 'GB_SESSION');
    for (const credential of [session, session]) await door.call(credential, 'listSpaces', {});
    const sent = sentLines.map((line) => asJson(JSON.parse(line)));
    assert.deepEqual(sent.map((line) => line.id), [1, 2], 'each call its own id');
    assert.deepEqual(sent[0]?.credential, { kind: 'session', bearer, clientKey: credentialsFile(session).GB_CLIENT_KEY, use: 'data' });
    assert.deepEqual((await asked({ refused: refusal('project_not_found') })).operations, ['listSpaces']);
    assert.deepEqual((await asked({ refused: { ...refusal('project_not_found'), status: null } })).operations, []);
    for (const wrong of [{ value: {} }, {}, { value: null }]) await assert.rejects(asked(wrong), { message: "the Python SDK's listSpaces answered what it does not declare" });
    assert.deepEqual((await asked({ value: { pages: [{ number: 1, job_id: JOB }] } }, 'ingest_document')).operations, ['ingestMemory']);
    await assert.rejects(asked({ value: { pages: [] } }, 'ingest_document'), /ingest_document answered what it does not declare/);
    await assert.rejects(asked((id) => ({ id: Number(id) + 1, value: SPACES })), /answered another call/);
    await assert.rejects(asked({ failed: 'TypeError' }), /the Python SDK's listSpaces failed: TypeError/);
});

test("an MCP server's answer is its result or its refusal, by its own call's id; any other form is no answer", () => {
    const { status, ...told } = refusal('unauthorized');
    for (const [body, http, read] of [
        [{ jsonrpc: '2.0', id: 3, result: { tools: [] } }, 200, { result: { tools: [] }, refused: null }],
        [{ jsonrpc: '2.0', id: 3, error: { code: -32_602, data: told } }, 200, { result: null, refused: { status: 200, ...told } }],
        [{ jsonrpc: '2.0', id: 3, error: { code: -32_602 } }, 400, { result: null, refused: { code: 'jsonrpc_-32602', status: 400 } }],
        [{ status, ...told }, status, { result: null, refused: { status, ...told } }],
    ] as const) assert.deepEqual(answerOf(3, body, http), read, JSON.stringify(body));
    for (const none of [null, '', [], {}, { jsonrpc: '2.0', id: 4, result: {} }, { jsonrpc: '2.0', id: 3 }, { jsonrpc: '2.0', id: 3, result: {}, error: {} }, { jsonrpc: '1.0', id: 3, result: {} }, { status: 401, ...told }, { status: 200 }, { jsonrpc: '1.0', status: 200, ...told }]) {
        assert.deepEqual(answerOf(3, none, 200), { result: null, refused: { code: 'no_answer', status: 200 } }, JSON.stringify(none));
    }
    assert.deepEqual(toolCalled({ result: { structuredContent: SPACES }, refused: null }), { value: SPACES, refused: null });
    assert.deepEqual(toolCalled({ result: {}, refused: null }), { value: null, refused: null });
    assert.deepEqual(toolCalled({ result: { isError: true, content: [{ text: JSON.stringify(told) }] }, refused: null }), { value: null, refused: told });
    for (const content of [[], [{ text: 'not json' }], undefined]) assert.deepEqual(toolCalled({ result: { isError: true, content }, refused: null }), { value: null, refused: { code: 'unreadable' } });
    assert.deepEqual(toolCalled({ result: null, refused: null }), { value: null, refused: { code: 'no_answer' } });
    assert.deepEqual(toolCalled({ result: null, refused: told }), { value: null, refused: told });
});

const rpc = (result: object) => (asked: Readonly<Record<string, unknown>>) => ({ jsonrpc: '2.0', id: asked.id, result });

test("a tool counts as reached, with its operations, where its own server answered what it declares or refused it as it refuses", async () => {
    const local = async (result: object) => {
        const reached = new Reached();
        const { child, told } = lines(rpc(result));
        const called = await new LocalMcpDoor(bare({ mcp: () => child }), new Halt(), reached, {}, '/TEST').tool('genesysbrain_spaces', { project: 'prj_x' });
        return { called, told, tools: [...reached.tools], operations: [...reached.operations.keys()], doors: [...reached.doors], commands: [...reached.commands] };
    };
    const right = await local({ structuredContent: SPACES });
    assert.deepEqual([right.called.value, right.tools, right.operations, right.doors, right.commands], [SPACES, ['local genesysbrain_spaces'], ['listSpaces'], ['local_mcp'], ['gb mcp serve']]);
    assert.deepEqual([asJson(JSON.parse(right.told[0] as string)).method, asJson(asJson(JSON.parse(right.told[0] as string)).params).name], ['tools/call', 'genesysbrain_spaces']);
    const refused = (problem: object) => ({ isError: true, content: [{ text: JSON.stringify(problem) }] });
    const { status: _status, ...told } = refusal('project_not_found');
    assert.deepEqual((await local(refused(refusal('project_not_found')))).tools, ['local genesysbrain_spaces']);
    for (const wrong of [refused(told), refused({ ...refusal('project_not_found'), status: null }), refused(refusal('document_not_found'))]) {
        const read = await local(wrong);
        assert.deepEqual([read.tools, read.commands], [[], []], JSON.stringify(wrong));
    }
    const { child, told: asked } = lines((line) => rpc(line.method === 'tools/list' ? { tools: [] } : refused(refusal('project_not_found')))(line));
    const [reached, at] = [new Reached(), new Halt()];
    const door = new LocalMcpDoor(bare({ mcp: () => child }), at, reached, {}, '/TEST');
    assert.deepEqual((await door.rpc('tools/list', {})).result, { tools: [] });
    await door.tool('genesysbrain_no_such', {});
    assert.deepEqual([asked.map((line) => asJson(JSON.parse(line)).id), [...reached.tools]], [[1, 2], []], 'each call its own id; a tool no server declares, refused, is none reached');
    for (const wrong of [{}, { structuredContent: {} }]) await assert.rejects(local(wrong), { message: "the local MCP's genesysbrain_spaces answered what it does not declare" });
    const hosted = async (answer: (asked: Readonly<Record<string, unknown>>) => object, status = 200) => {
        const reached = new Reached();
        const sent: Array<{ readonly url: string; readonly headers: Readonly<Record<string, string>> | undefined }> = [];
        const installed = bare({ https: async (_what, url, request) => { sent.push({ url, headers: request.headers }); return { status, headers: {}, text: JSON.stringify(answer(asJson(JSON.parse(request.body ?? '')))) }; } });
        const called = await new HostedMcpDoor(installed, new Halt(), reached, async () => ({ resource: 'https://mcp.example.invalid/mcp', token: 'TEST-token', refresh: 'TEST-refresh', endpoint: '', endsAt: 0 })).tool('genesysbrain_spaces', {});
        return { called, sent, tools: [...reached.tools], doors: [...reached.doors] };
    };
    const answered = await hosted(rpc({ structuredContent: SPACES }));
    assert.deepEqual([answered.called.value, answered.tools, answered.doors], [SPACES, ['hosted genesysbrain_spaces'], ['hosted_mcp']]);
    assert.deepEqual(answered.sent.map((s) => [s.url, s.headers?.authorization, s.headers?.['mcp-method'], s.headers?.['mcp-name']]), [['https://mcp.example.invalid/mcp', 'Bearer TEST-token', 'tools/call', 'genesysbrain_spaces']]);
    assert.deepEqual((await hosted(rpc(refused(told)))).tools, ['hosted genesysbrain_spaces'], "the hosted MCP's refusal, which says no status");
    const sent: Array<Readonly<Record<string, unknown>>> = [];
    const twice = new HostedMcpDoor(bare({ https: async (_what, _url, request) => { sent.push({ ...request.headers, ...asJson(JSON.parse(request.body ?? '')) }); return { status: 200, headers: {}, text: '' }; } }), new Halt(), new Reached(),
        async () => ({ resource: 'https://mcp.example.invalid/mcp', token: 'TEST-token', refresh: 'TEST-refresh', endpoint: '', endsAt: 0 }));
    for (const method of ['server/discover', 'tools/list']) await twice.rpc(method, {});
    assert.deepEqual(sent.map((s) => [s.id, s['mcp-method'], 'mcp-name' in s]), [[1, 'server/discover', false], [2, 'tools/list', false]], 'a call of no tool names none');
    for (const wrong of [() => ({}), () => ({ jsonrpc: '2.0', id: 9, result: { structuredContent: SPACES } })]) assert.deepEqual([(await hosted(wrong)).tools, (await hosted(wrong)).called.refused?.code], [[], 'no_answer'], String(wrong));
    for (const wrong of [rpc({}), rpc({ structuredContent: {} })]) await assert.rejects(hosted(wrong), { message: "the hosted MCP's genesysbrain_spaces answered what it does not declare" });
});

test("a plain request's answer is a value at a success and a refusal otherwise, the edge's operation reached where its body is what it declares", async () => {
    const asked = async (status: number, text: string, operation: string | null = 'edgeListSpaces') => {
        const reached = new Reached();
        let waited = 0;
        const request = { method: 'POST', headers: { authorization: 'TEST' }, body: '{}' };
        const parts: Parts = { https: async (_what, _url, { ms, signal: _signal, ...given }) => { waited = ms; assert.deepEqual(given, request); return { status, headers: {}, text }; } };
        const called = await new RestDoor(bare(parts) as Installed, new Halt(), reached).ask('TEST', 'https://mcp.example.invalid/x', operation, request);
        assert.equal(waited, ANSWER_MS);
        return { called, operations: [...reached.operations.keys()], doors: [...reached.doors] };
    };
    const listed = await asked(200, JSON.stringify(SPACES));
    assert.deepEqual([listed.called, listed.operations, listed.doors], [{ value: SPACES, refused: null, status: 200 }, ['edgeListSpaces'], ['edge_rest']]);
    assert.deepEqual((await asked(202, '{"jobId":"j"}', null)).called, { value: { jobId: 'j' }, refused: null, status: 202 });
    for (const text of ['{}', '', '<html>']) await assert.rejects(asked(200, text), { message: 'TEST answered what it does not declare' }, text);
    assert.deepEqual((await asked(200, JSON.stringify(SPACES), null)).operations, []);
    assert.deepEqual((await asked(401, JSON.stringify(refusal('unauthorized')))).called, { value: null, refused: refusal('unauthorized'), status: 401 });
    for (const text of ['<html>', JSON.stringify(refusal('unauthorized'))]) assert.deepEqual((await asked(502, text)).called, { value: null, refused: { code: 'unreadable', status: 502 }, status: 502 }, "a problem of another status than its answer's is none");
});

test("a call at the edge refused for the moment is asked again after the wait it says, three times at most; a write only where nothing was written, and no request whose refusal is the point", async () => {
    const [busy, down, over] = [{ ...refusal('masker_unavailable'), retryable: true }, { ...refusal('unavailable'), retryable: true }, refusal('project_not_found')];
    /** What became of a call whose first answers are `refusals`: how often it was asked, the waits between, and the code it ended with. */
    const asked = async (refusals: readonly object[], call: (installed: Installed) => Promise<{ readonly refused: unknown }>, say: (problem: object | null, id: unknown) => { readonly status: number; readonly body: object }, after?: string) => {
        const [waits, left] = [[] as number[], [...refusals]];
        let times = 0;
        const { refused } = await call(bare({
            clock: { now: () => 0, sleep: async (ms) => { waits.push(ms); } },
            https: async (_what, _url, { body }) => {
                times += 1;
                const { status, body: said } = say(left.shift() ?? null, asJson(JSON.parse(body ?? '{}')).id);
                return { status, headers: after === undefined ? {} : { 'retry-after': after }, text: JSON.stringify(said) };
            },
        }));
        return [times, waits, asJson(refused).code];
    };
    const token = async () => ({ resource: 'https://mcp.example.invalid/mcp', token: 'TEST-token', refresh: 'TEST-refresh', endpoint: '', endsAt: 0 });
    const result = (problem: object | null, id: unknown) => ({ status: 200, body: { jsonrpc: '2.0', id, result: problem === null ? { structuredContent: SPACES } : { isError: true, content: [{ text: JSON.stringify(problem) }] } } });
    const tool = (name: string) => (installed: Installed) => new HostedMcpDoor(installed, new Halt(), new Reached(), token).tool(name, {});
    assert.deepEqual([
        await asked([busy], tool('genesysbrain_spaces'), result), await asked([busy, down], tool('genesysbrain_spaces'), result, '5'), await asked([down, down, down, down], tool('genesysbrain_spaces'), result, 'later'), await asked([over], tool('genesysbrain_spaces'), result),
    ], [[2, [1_000], undefined], [3, [5_000, 5_000], undefined], [3, [1_000, 1_000], 'unavailable'], [1, [], 'project_not_found']]);
    assert.deepEqual(await asked([down, busy], tool('genesysbrain_ingest'), result), [1, [], 'unavailable'], 'a write that may have been made');
    assert.deepEqual(await asked([busy, down], tool('genesysbrain_ingest'), result), [2, [1_000], 'unavailable'], 'one that was not, and then may have been');
    const listed = (installed: Installed) => new HostedMcpDoor(installed, new Halt(), new Reached(), token).rpc('tools/list', {});
    assert.deepEqual(await asked([down], listed, (problem, id) => (problem === null ? { status: 200, body: { jsonrpc: '2.0', id, result: {} } } : { status: 503, body: problem })), [2, [1_000], undefined]);
    const plain = (problem: object | null) => (problem === null ? { status: 200, body: SPACES } : { status: Number(asJson(problem).status), body: problem });
    const request = (operation: string | null) => (installed: Installed) => new RestDoor(installed, new Halt(), new Reached()).ask('TEST', 'https://mcp.example.invalid/x', operation);
    assert.deepEqual([await asked([down, busy], request('edgeListSpaces'), plain, '60'), await asked([over], request('edgeListSpaces'), plain), await asked([down], request(null), plain)], [[3, [60_000, 60_000], undefined], [1, [], 'project_not_found'], [1, [], 'unavailable']]);
});

test('every reply of every door is kept whole -- a value, a refusal, one of another form --, with whose it is, the Spaces its call named, what it asked in clear and the names it marked', async (t) => {
    const file = keyFile(folderOf(t));
    const kept = async (call: (reached: Reached) => Promise<unknown>): Promise<readonly Reply[]> => {
        const reached = new Reached();
        await call(reached).catch(() => {});
        return reached.replies;
    };
    const none = { by: null, clear: false, marks: [], spaces: null };
    const printed = (argv: readonly string[], stdout: string, stderr = '', options = {}) => kept((reached) => new CliDoor(bare({ gb: async () => ({ status: 0, stdout, stderr }) }), new Halt(), reached, '/TEST', {}).gb(argv, options));
    assert.deepEqual(await printed(['spaces', 'list'], JSON.stringify(SPACES), 'TEST said'), [{ call: 'gb spaces list', ...none, held: [SPACES, 'TEST said'] }]);
    assert.deepEqual(await printed(['--version'], 'gb 1'), [{ call: 'gb', ...none, held: ['gb 1', ''] }], 'a text as it was printed');
    for (const [line, clear, marks] of [
        ['search q --consent clear --clear one --clear two', true, ['one', 'two']], ['search q --consent clear', true, []], ['chat history conv_x --clear', true, []], ['chat history --clear --project prj_x', true, []], ['search q --consent masked', false, []], ['search clear', false, []],
    ] as const) assert.deepEqual((await printed(line.split(' '), '{}')).map((r) => [r.clear, r.marks]), [[clear, marks]], line);
    for (const [line, spaces] of [['search q --spaces spc_1,spc_2', ['spc_1', 'spc_2']], ['documents delete doc_1 --space spc_1', ['spc_1']], ['search spaces --consent masked', null]] as const) assert.deepEqual((await printed(line.split(' '), '{}')).map((r) => r.spaces), [spaces], line);
    assert.deepEqual((await printed(['auth', 'status'], '{}', '', { credentials: file })).map((r) => r.by), [file], 'on the credential whose file it was given');
    const inClear = { consent: { mode: 'clear' }, clear: ['one'], spaces: ['spc_1', 'spc_2'] };
    const asked = { clear: true, marks: ['one'], spaces: ['spc_1', 'spc_2'] };
    const bySdk = (answer: () => unknown, input = {}) => kept((reached) => new SdkDoor(bare({ client: () => ({ call: async () => answer() }) as unknown as SdkClient }), new Halt(), reached).call(null, 'listSpaces', input));
    const byPython = (answer: object, input = {}) => kept((reached) => new PythonDoor(bare({ python: () => lines((line) => ({ id: line.id, ...answer })).child }), new Halt(), reached).call(file, 'listSpaces', input));
    const byLocal = (result: object, input = {}) => kept((reached) => new LocalMcpDoor(bare({ mcp: () => lines(rpc(result)).child }), new Halt(), reached, { GB_CREDENTIALS: '/TEST/writer.key' }, '/TEST').tool('genesysbrain_spaces', input));
    const said = refusal('project_not_found');
    const refuses = () => { throw Object.assign(new Error('TEST'), { toProblem: () => said }); };
    for (const [call, held] of [[bySdk(() => SPACES), SPACES], [bySdk(() => ({})), {}], [bySdk(refuses), said]] as const) assert.deepEqual(await call, [{ call: "the TypeScript SDK's listSpaces", ...none, held }]);
    for (const [call, held] of [[byPython({ value: SPACES }), SPACES], [byPython({ value: {} }), {}], [byPython({ refused: said }), said]] as const) assert.deepEqual(await call, [{ call: "the Python SDK's listSpaces", ...none, by: file, held }]);
    for (const [call, held] of [[byLocal({ structuredContent: SPACES }), SPACES], [byLocal({ structuredContent: {} }), {}], [byLocal({ isError: true, content: [{ text: JSON.stringify(said) }] }), said]] as const) {
        assert.deepEqual(await call, [{ call: "the local MCP's genesysbrain_spaces", ...none, by: '/TEST/writer.key', held }]);
    }
    for (const call of [bySdk(() => SPACES, inClear), byPython({ value: SPACES }, inClear), byLocal({ structuredContent: SPACES }, inClear)]) assert.deepEqual((await call).map(({ clear, marks, spaces }) => ({ clear, marks, spaces })), [asked]);
    for (const named of [{ spaceId: 'spc_1' }, { space_id: 'spc_1' }]) assert.deepEqual((await bySdk(() => SPACES, named)).map((r) => r.spaces), [['spc_1']], "a call of one Space's, in the names of either SDK");
    const plain = (status: number, text: string) => kept((reached) => new RestDoor(bare({ https: async () => ({ status, headers: {}, text }) }), new Halt(), reached).ask('TEST', 'https://mcp.example.invalid/x', 'edgeListSpaces'));
    for (const [status, text, held] of [[200, JSON.stringify(SPACES), SPACES], [200, '{}', {}], [502, '<html>', '<html>'], [404, JSON.stringify(said), said]] as const) assert.deepEqual(await plain(status, text), [{ call: 'TEST', ...none, held }]);
});
