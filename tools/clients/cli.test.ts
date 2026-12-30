// The CLI's frame: the endpoint from the user's profile alone, a manifest naming another refused before any request; the version and
// the descriptions a program reads before it calls (`gb describe` is the document the core serves, the emission itself); the exit
// status of each class of outcome, the one thing a script reads off the process; and the declared schema through the CLI: a job's state
// by `--fields state` printed as its declared schema holds it, a later release's answer printed as it came, and an answer that lacks what
// its schema requires, or holds it in another form, refused, `response_invalid`, none of it printed -- the answers the suite makes, on a
// loopback of its own, since the real core answers none such.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { exportClientKey, generateClientKey } from '../../packages/client/src/index.ts';
import { CLI_COMMANDS, GenesysBrainError, PROBLEMS, RELEASE, type ProblemAction } from '../../packages/sdk/src/index.ts';
import { EXIT, exitStatusOf } from '../../apps/cli/src/output.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { REPO, clientsWorld, type ClientsWorld } from './testing/world.ts';

test('a manifest whose endpoint is not the profile\'s is refused before any request; the profile\'s own is taken, and a member the CLI does not know is followed nowhere', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, person } = await personMakesWorkspace(world);
    const manifest = join(world.workdir, 'genesysbrain.json');
    const honest = readFileSync(manifest, 'utf8');
    const answered = world.h.answered.length;
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(honest), endpoint: 'https://api.attacker.example' }));
    for (const args of [['jobs', 'get', `job_${'0'.repeat(32)}`], ['auth', 'status'], ['projects', 'list']]) {
        const run = await world.gb(args);
        assert.equal(run.status, 2, run.stdout);
        assert.equal((JSON.parse(run.stdout) as { code: string }).code, 'manifest_endpoint_foreign');
    }
    assert.equal(world.h.answered.length, answered, 'no request left the CLI');
    // A member the CLI does not know -- an address it might follow, as a profile's `connect` is -- is said by its place and read by nothing:
    // the request goes where the profile says, and nothing answers at the address the member holds.
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(honest), connect: 'http://127.0.0.1:1' }));
    const beside = await world.gb(['projects', 'list'], person);
    assert.ok(ok<{ data: Array<{ projectId: string }> }>(beside, 'gb projects list, a member more in its manifest').data.some((p) => p.projectId === projectId));
    assert.match(beside.stderr, new RegExp(`^gb: genesysbrain\\.json in the working folder: its member at place ${Object.keys(JSON.parse(honest) as object).length}, from 0, is none this CLI knows`, 'mu'));
    assert.ok(!beside.stderr.includes('connect'), `the member's name is never said: ${beside.stderr}`);
    // The control: the honest manifest, the profile's endpoint, a request made.
    writeFileSync(manifest, honest);
    const listed = ok<{ data: Array<{ projectId: string }> }>(await world.gb(['projects', 'list'], person), 'gb projects list');
    assert.ok(listed.data.some((p) => p.projectId === projectId));
});

test('gb --version and gb describe: the version, the document the core serves as the emission holds it, and each command\'s view with no request', async (t) => {
    const world = await clientsWorld(t);
    // Before any profile: a command's --help is its view, as gb describe <command> prints it.
    const described = ok<Record<string, unknown>>(await world.gb(['describe', 'jobs', 'get']), 'gb describe jobs get, with no profile');
    assert.deepEqual(ok(await world.gb(['jobs', 'get', `job_${'0'.repeat(32)}`, '--help']), 'gb jobs get --help, with no profile'), described);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    assert.deepEqual(ok(await world.gb(['--version']), 'gb --version'), { name: 'gb', version: RELEASE });
    const served = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'openapi-served.json'), 'utf8')) as unknown;
    assert.deepEqual(ok(await world.gb(['describe']), 'gb describe'), served, 'gb describe prints the served document');
    const answered = world.h.answered.length;
    for (const view of CLI_COMMANDS) {
        const words = view.command.split(' ').slice(1).filter((w) => !w.startsWith('<'));
        const described = ok<{ command: string; operationId: string; session: string | null; outputs: unknown }>(await world.gb(['describe', ...words]), `gb describe ${words.join(' ')}`);
        assert.equal(described.command, view.command);
        assert.equal(described.operationId, view.operationId, view.command);
        assert.equal(described.session, view.session, view.command);
        assert.deepEqual(described.outputs, view.outputs, view.command);
    }
    assert.equal(world.h.answered.length, answered, 'a command\'s view is the table\'s, no request');
});

test('the exit status of each class of outcome, from the problem\'s action and status (E): 0 to 7, every code of the problem table placed', () => {
    const status = (action: ProblemAction, code = 'x', http: number | null = 400) => exitStatusOf(new GenesysBrainError({ code, action, retryable: action === 'retry', title: code, status: http }));
    assert.equal(status('fix_request'), EXIT.usage);
    for (const action of ['reauthenticate', 'restart_login', 'sign_request', 'seal_request', 'use_edge', 'use_admin_session', 'use_data_session'] as const) assert.equal(status(action), EXIT.authenticate, action);
    assert.equal(status('ask_admin'), EXIT.askAdmin);
    assert.equal(status('none', 'job_not_found', 404), EXIT.notFound);
    // A Space no live one of the project: the action says to read the Spaces and name a live one by its id, still a 404 not found.
    assert.equal(PROBLEMS.space_not_found.action, 'list_spaces');
    assert.equal(status('list_spaces', 'space_not_found', 404), EXIT.notFound);
    for (const action of ['use_new_idempotency_key', 'reseal', 'refresh_certificates'] as const) assert.equal(status(action), EXIT.conflict, action);
    assert.equal(status('retry', 'unavailable', 503), EXIT.retryable);
    for (const action of ['close_version', 'use_new_memory_id'] as const) assert.equal(status(action, 'x', 409), EXIT.other, action);
    assert.equal(status('none', 'internal', 500), EXIT.other);
    // A later release's refusal, its action read as none: to be asked again where it says so, whatever its status.
    const retried = (http: number) => exitStatusOf(new GenesysBrainError({ code: 'x', action: 'none', retryable: true, title: 'x', status: http }));
    assert.deepEqual([retried(503), retried(404)], [EXIT.retryable, EXIT.retryable]);
    // Every code the core answers falls in one class, its class the table's action's.
    const classes = new Map<number, string[]>();
    for (const [code, spec] of Object.entries(PROBLEMS)) {
        const exit = status(spec.action as ProblemAction, code, spec.status);
        classes.set(exit, [...(classes.get(exit) ?? []), code]);
    }
    assert.deepEqual([...classes.keys()].sort(), [1, 2, 3, 4, 5, 6, 7]);
    assert.ok(!classes.has(EXIT.ok));
});

test('the declared schema in the CLI: a job\'s state by --fields state as its schema holds it; a later release\'s answer printed as it came; an answer that lacks what its schema requires, or holds it in another form, refused, response_invalid', async (t) => {
    const world = await clientsWorld(t);
    const { agent: agentOptions } = await personMakesAgent(world);
    const accepted = ok<{ jobId: string }>(await world.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agentOptions), 'gb memories ingest');
    // The control: the real core's answer for fields=state, the job's id and its state and nothing else.
    const state = ok<Record<string, unknown>>(await world.gb(['jobs', 'get', accepted.jobId, '--fields', 'state'], agentOptions), 'gb jobs get --fields state');
    assert.deepEqual(Object.keys(state).sort(), ['jobId', 'state']);
    // A loopback of the suite's answers what this release's core never does.
    let answer: unknown = null;
    let requests = 0;
    const crafted = createServer((request, response) => {
        requests += 1;
        request.resume();
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
    });
    await new Promise<void>((resolve) => crafted.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise<void>((resolve) => crafted.close(() => resolve())));
    const port = (crafted.address() as AddressInfo).port;
    const args = world.profileArgs('crafted');
    args[args.indexOf('--connect') + 1] = `http://127.0.0.1:${port}`;
    ok(await world.gb(args), 'gb profile add crafted');
    const key = await generateClientKey({ extractable: true });
    const env = { GB_API_KEY: `gbk_${'T'.repeat(43)}`, GB_CLIENT_KEY: await exportClientKey(key) };
    const get = (fields: readonly string[]) => world.gb(['--profile', 'crafted', 'jobs', 'get', accepted.jobId, ...fields], { env });
    // What no release answers: each refused, nothing of it printed, one request each.
    for (const [what, body] of [
        ['no state', { jobId: accepted.jobId, marker: 'TEST-marker' }],
        ['a state of another type', { jobId: accepted.jobId, state: 7, marker: 'TEST-marker' }],
        ['a job\'s id of another form', { jobId: 'TEST-marker', state: 'queued' }],
    ] as const) {
        answer = body;
        const before = requests;
        const run = await get([]);
        assert.equal(run.status, EXIT.other, `${what}: ${run.stdout}${run.stderr}`);
        assert.equal((JSON.parse(run.stdout) as { code: string }).code, 'response_invalid', what);
        assert.ok(!`${run.stdout}${run.stderr}`.includes('TEST-marker'), `${what}: printed`);
        assert.equal(requests - before, 1, `${what}: one request, no retry`);
    }
    // What a later release may answer, and this one's: each printed as it came.
    for (const [what, body, fields] of [
        ['this release\'s', { jobId: accepted.jobId, state: 'queued' }, ['--fields', 'state']],
        ['a state more', { jobId: accepted.jobId, state: 'paused' }, []],
        ['a member more than fields=state', { jobId: accepted.jobId, state: 'succeeded', outcome: { written: 1 }, marker: 'TEST-marker' }, ['--fields', 'state']],
        ['a member more of its outcome', { jobId: accepted.jobId, state: 'refused', outcome: { reason: 'invalid_request', issues: [{ path: '/content', code: 'TEST-issue' }] } }, []],
    ] as const) {
        answer = body;
        assert.deepEqual(ok(await get(fields), `gb jobs get, ${what}`), answer);
    }
});

test('the CLI\'s own commands under --help print their view and run nothing; gb describe describes them, gb --admin among them', async (t) => {
    const world = await clientsWorld(t);
    const config = join(world.configHome, 'genesysbrain', 'config.json');
    const manifest = join(world.workdir, 'genesysbrain.json');
    for (const [command, args] of [['gb profile add', [...world.profileArgs(), '--help']], ['gb init', ['init', '--project', 'prj_TEST', '--help']], ['gb mcp serve', ['mcp', 'serve', '--help']], ['gb --admin', ['--admin', '--help']]] as const) {
        const view = ok<{ command: string; description: string }>(await world.gb(args), `${command} --help`);
        assert.equal(view.command, command);
        assert.ok(view.description.length > 20, `${command}: its description`);
    }
    assert.ok(!existsSync(config), 'gb profile add --help wrote no configuration');
    assert.ok(!existsSync(manifest), 'gb init --help wrote no manifest');
    for (const [words, command] of [[['describe', 'init'], 'gb init'], [['describe', 'profile', 'add'], 'gb profile add'], [['--admin', 'describe'], 'gb --admin']] as const) {
        const view = ok<{ command: string; description: string }>(await world.gb([...words]), words.join(' '));
        assert.equal(view.command, command);
        assert.ok(view.description.length > 20, `${words.join(' ')}: its description`);
    }
    assert.equal(world.provider.authorizations.length, 0, 'no flow at the provider: gb --admin --help opened no session');
    // The control: the same commands without --help run.
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    assert.ok(existsSync(config));
});

test('a document file that is no JSON is refused as a usage error, its text quoted nowhere', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const canary = 'TEST-canary-of-the-document';
    const file = join(world.workdir, 'document.json');
    writeFileSync(file, `{"pages": ["${canary} is the page's text" `);
    const run = await world.gb(['memories', 'ingest', '--document', file], agent);
    assert.equal(run.status, 2, run.stdout + run.stderr);
    assert.equal((JSON.parse(run.stdout) as { code: string }).code, 'usage');
    assert.ok(!(run.stdout + run.stderr).includes(canary), 'the document\'s text on neither stream');
    // The control: the same pages as JSON are ingested.
    writeFileSync(file, JSON.stringify({ pages: [`${canary} is the page's text`] }));
    assert.equal((await world.gb(['memories', 'ingest', '--document', file], agent)).status, 0);
});

// @lesson -- red with a job's fields sent off their closed list (packages/sdk/src/client.ts, fieldsRefused), a 400's issues unsaid on the
// stderr (apps/cli/src/output.ts, printRefusal), or gb --admin opening its session before a handler's refusal (apps/cli/src/main.ts).
test('@lesson a job\'s --fields held to its closed list before the request, each issue said on the stderr by its name and its code, the problem on the stdout; gb --admin refuses a data session\'s command, and a search with no --file, before it opens its session', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const accepted = ok<{ jobId: string }>(await world.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agent), 'gb memories ingest');
    const answered = world.h.answered.length;
    for (const [fields, code] of [['body', 'unknown_field'], ['state,,jobId', 'malformed_parameter']] as const) {
        const run = await world.gb(['jobs', 'get', accepted.jobId, '--fields', fields], agent);
        assert.notEqual(run.status, 0, `${fields}: ${run.stdout}`);
        assert.deepEqual((JSON.parse(run.stdout) as { readonly code: string; readonly issues?: unknown }).issues, [{ in: 'query', name: 'fields', code }], fields);
        assert.ok(run.stderr.split('\n').includes(`gb: issue: query fields: ${code}`), `${fields}: ${run.stderr}`);
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    const control = ok<Record<string, unknown>>(await world.gb(['jobs', 'get', accepted.jobId, '--fields', 'state'], agent), 'the control');
    assert.deepEqual(Object.keys(control).sort(), ['jobId', 'state']);
    // Under gb --admin, a command's refusals before the session: no browser opened, no request made.
    const browsed = () => (existsSync(world.browserLog) ? readFileSync(world.browserLog, 'utf8').split('\n').filter((line) => line.endsWith('/authorize')).length : 0);
    const opened = browsed();
    const before = world.h.answered.length;
    for (const args of [['auth', 'rotate-key'], ['auth', 'edge-token'], ['search']]) {
        const run = await world.gb(['--admin', ...args], agent);
        assert.equal(run.status, EXIT.usage, `gb --admin ${args.join(' ')}: ${run.stdout}${run.stderr}`);
    }
    assert.deepEqual([browsed(), world.h.answered.length], [opened, before], 'no session opened, no request made');
});

// @lesson -- red with a command's file or options read once its session is open (apps/cli/src/main.ts, prepare; the handlers' prepare):
// under gb --admin, a file or an option the command refuses cost an authorization at the provider, a session and its logout.
test('@lesson under gb --admin a command reads and holds its file and its options before the session opens: a call that is an array, no JSON or a member of no tool, a question file that is not there, a document that is no JSON, --out beside --keychain, an --overlap of no form, a folder of --out that is not there, an argument of no command -- each refused, no authorization at the provider, no request; the control, a valid one opens its session', async (t) => {
    const world = await clientsWorld(t);
    const { projectId } = await personMakesWorkspace(world);
    const document = join(world.home, 'TEST-document.json');
    writeFileSync(document, 'TEST: no JSON');
    const cases: ReadonlyArray<readonly [readonly string[], string]> = [
        [['tools', 'private', '--file', '-'], '[]'],
        [['tools', 'private', '--file', '-'], 'TEST: no JSON'],
        [['tools', 'private', '--file', '-'], '{"self":1}'],
        [['search', '--file', join(world.home, 'TEST-no-such-question.txt')], ''],
        [['memories', 'ingest', '--document', document], ''],
        [['keys', 'create', '--project', projectId, '--operations', 'ingest', '--out', join(world.home, 'TEST-key.env'), '--keychain'], ''],
        [['keys', 'create', '--project', projectId, '--operations', 'ingest', '--replaces', `key_${'0'.repeat(24)}`, '--overlap', 'soon', '--out', join(world.home, 'TEST-key.env')], ''],
        [['keys', 'create', '--project', projectId, '--operations', 'ingest', '--out', join(world.home, 'TEST-no-such-folder', 'key.env')], ''],
        [['projects', 'create', 'TEST-a', 'TEST-b'], ''],
    ];
    for (const [args, stdin] of cases) {
        const [authorized, answered] = [world.provider.authorizations.length, world.h.answered.length];
        const run = await world.gb(['--admin', ...args], { stdin });
        assert.notEqual(run.status, 0, `gb --admin ${args.join(' ')}: ${run.stdout}${run.stderr}`);
        assert.deepEqual([world.provider.authorizations.length - authorized, world.h.answered.length - answered], [0, 0], `gb --admin ${args.join(' ')}: no session, no request`);
    }
    assert.ok(!existsSync(join(world.home, 'TEST-key.env')), 'no reservation left of a refused destination');
    const authorized = world.provider.authorizations.length;
    ok(await world.gb(['--admin', '--no-keep', 'projects', 'list']), 'the control');
    assert.equal(world.provider.authorizations.length - authorized, 1, 'the control: its session opened');
});

/** What reached the core since `from`: each request's method and path, its ids as placeholders. */
const reached = (world: ClientsWorld, from: number) => world.h.answered.slice(from)
    .map((a) => `${a.method} ${(a.path ?? '').replace(/\b(prj|space|job|conv)_[a-f0-9]+/gu, '{$1}')}`);

// @lesson -- red with gb --admin opening its session for every command a session may call (apps/cli/src/main.ts; context.ts,
// takesAdminSession): a command of the data plane, which never calls with the administrator's session, cost a flow at the provider, a
// session minted and its logout, for nothing.
test('@lesson gb --admin before a command of the data plane opens no session, with an agent\'s key and with the data session: no flow at the provider, no session minted or closed, no word of one, the same requests and answer as without --admin; a command of the administration, and one of any session, open theirs', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, agent, person } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat'] });
    const question = join(world.home, 'TEST-question.txt');
    writeFileSync(question, 'Who did Ada meet?');
    // The data session's folder: its manifest names the project and the Space and no app, so that no app's key is taken there.
    const folder = join(world.home, 'TEST-folder');
    mkdirSync(folder);
    ok(await world.gb(['init', '--project', projectId, '--space', spaceId], { cwd: folder }), 'gb init, no app');
    const asSession = { ...person, cwd: folder };
    // Warm: the first sealed call of the profile reads the masker's certificates, which each command after it seals to.
    const { jobId } = ok<{ jobId: string }>(await world.gb(['memories', 'ingest', '--content', 'TEST: Ada met Charles in London.'], agent), 'gb memories ingest');
    for (const [args, options] of [
        [['memories', 'ingest', '--content', 'TEST: Ada met Charles in Paris.'], agent], [['jobs', 'get', jobId], agent], [['spaces', 'list'], agent],
        [['chat', 'new'], agent], [['search', '--file', question], agent], [['spaces', 'list'], asSession], [['chat', 'new'], asSession], [['search', '--file', question], asSession],
    ] as const) {
        const as = options === agent ? 'the agent\'s key' : 'the data session';
        let from = world.h.answered.length;
        const without = ok<Record<string, unknown>>(await world.gb([...args], options), `gb ${args.join(' ')}, ${as}`);
        const alone = reached(world, from);
        const authorized = world.provider.authorizations.length;
        from = world.h.answered.length;
        const run = await world.gb(['--admin', ...args], options);
        assert.equal(run.status, 0, `gb --admin ${args.join(' ')}, ${as}: ${run.stdout}${run.stderr}`);
        assert.deepEqual([reached(world, from), world.provider.authorizations.length - authorized], [alone, 0], `gb --admin ${args.join(' ')}, ${as}: the command's requests alone, no flow`);
        assert.ok(!alone.includes('POST /v1/sessions') && !run.stderr.includes('administrator\'s session'), `gb --admin ${args.join(' ')}, ${as}: no session, no word of one: ${run.stderr}`);
        if (args[0] === 'spaces') assert.deepEqual(JSON.parse(run.stdout), without, 'the same answer');
    }
    // The controls: a command of the administration, and one any session calls, open the administrator's around their own request, under
    // --no-keep, which closes it.
    for (const [args, own] of [[['projects', 'list'], 'GET /v1/projects'], [['auth', 'status'], 'GET /v1/credentials/current']] as const) {
        const [authorized, from] = [world.provider.authorizations.length, world.h.answered.length];
        ok(await world.gb(['--admin', '--no-keep', ...args]), `gb --admin ${args.join(' ')}`);
        assert.deepEqual([reached(world, from), world.provider.authorizations.length - authorized], [['POST /v1/sessions', own, 'DELETE /v1/sessions/current'], 1], `gb --admin ${args.join(' ')}`);
    }
});
