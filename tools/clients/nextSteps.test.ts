// Every operation says its next step, at every door, in JSON for an agent and in text for a person: its declaration writes it once
// (x-gb-next-step), and the CLI's help, gb describe and gb --help say it for each command, as each local command says its own and the line
// it reads; each MCP tool's description in tools/list, the local server's and the hosted one's, ends with its operation's. Every refusal
// says its cause's step, the core's as its answer carries it or in its door's own words, at the CLI, both SDKs and both MCPs, never its
// operation's; a usage error and a tool's arguments their door's. In process, in a TEST home with no keychain and no core: what the CLI
// prints is main's, the hosted MCP's core a stub.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs, { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import ts from 'typescript';
import { SIGN_IN_ERRORS } from '../../apps/cli/src/auth/authClient.ts';
import { INIT_FLAGS, PROFILE_FLAGS } from '../../apps/cli/src/commands/local.ts';
import { documentPlanPath } from '../../apps/cli/src/commands/memories.ts';
import { GLOBAL_FLAGS } from '../../apps/cli/src/args.ts';
import { CredentialNotStored } from '../../apps/cli/src/context.ts';
import { typed } from '../../apps/cli/src/help.ts';
import { keysIssued, recordKeyIssued } from '../../apps/cli/src/keysHere.ts';
import { main } from '../../apps/cli/src/main.ts';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { PRINTED_TEXT_MAX, failureOf, failureSaid, printRefusal, printStepOf } from '../../apps/cli/src/output.ts';
import { anchorStateFile, certificatesFile } from '../../apps/cli/src/profile.ts';
import { aclEntriesOf, folderProblem, localSecret, readFromKeychain, reserveSecretFile, runTool, sessionAccount, systemKeychain, writeStateFile } from '../../apps/cli/src/store.ts';
import { readFile, unreadable, unwritable } from '../../apps/cli/src/text.ts';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { JOB_FIELDS, OPENED_TOOL_NAMES, toolOperationId } from '../../packages/masker-wire/src/index.ts';
import {
    CLIENT_PROBLEMS, CLIENT_STEPS as SDK_STEPS, CLI_COMMANDS, GenesysBrain, GenesysBrainError, LOCAL_COMMANDS, MCP_PROTOCOL_VERSION, MCP_TOOLS, OPERATIONS, PROBLEMS,
    Secret, exportClientKey, generateClientKey, refusedHere, type OperationId,
    type ProblemAction, type RefusalCode,
} from '../../packages/sdk/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { NOTHING_WRITTEN } from '../../packages/surface/src/actions.ts';
import { readMessage } from '../../packages/surface/src/mcp.ts';
import { FAILED_AT_A_TOOL, FAILED_HERE } from '../../packages/surface/src/problems.ts';
import { CLIENT_PROBLEMS as DECLARED_CLIENT_PROBLEMS, CLIENT_STEPS, EDGE_CODES, MCP_REFUSALS, PROBLEMS as DECLARED_PROBLEMS, SURFACE, toolArgumentsStep } from '../../packages/surface/src/index.ts';
import { problem, type EdgeAnswer } from '../../services/masker/src/edge/answers.ts';
import { createHostedMcp } from '../../services/masker/src/edge/mcp/server.ts';
import type { EdgeWork } from '../../services/masker/src/edge/work.ts';
import { REPO } from './testing/world.ts';

type Home = { readonly work: string; readonly env: Record<string, string>; readonly anchor: string };
type Run = { readonly status: number; readonly out: string; readonly err: string; readonly json: Record<string, unknown> | null };

/** A TEST home: its XDG folders and a working folder, an anchor's file that compiles, and a profile when asked. Removed at the test's end. */
async function home(t: TestContext, profile: boolean): Promise<Home> {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-steps-')));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const work = join(dir, 'work');
    mkdirSync(work);
    const anchor = join(dir, 'TEST-anchor.json');
    writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    const at = { work, anchor, env: { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC' } };
    if (profile) {
        const added = await gb(at, ['profile', 'add', 'TEST', '--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', 'https://idp.test.example',
            '--client-id', 'TEST', '--anchor', anchor]);
        assert.equal(added.status, 0, added.out + added.err);
    }
    return at;
}

/**
 * `gb <argv>` run by main in this process, its stdin `stdin`'s and its signal `signal`, a process's SIGINT: its status, its two streams,
 * and its stdout read as JSON where it is some.
 */
async function gb(at: Home, argv: readonly string[], stdin: () => Promise<string> = async () => '', signal = new AbortController().signal): Promise<Run> {
    let out = '';
    let err = '';
    const status = await main({
        argv, env: at.env, cwd: at.work, platform: process.platform, signal,
        streams: { out: (s) => { out += s; }, err: (s) => { err += s; } },
        stdin, lines: async function* () {}, input: async function* () {}, read: (path) => readFileSync(path),
    });
    let json: Record<string, unknown> | null = null;
    try {
        json = JSON.parse(out) as Record<string, unknown>;
    } catch {
        json = null;
    }
    return { status, out, err, json };
}

/** The value a text's line names, `name: value`, or undefined. */
const lineOf = (text: string, name: string): string | undefined => text.split('\n').find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);

/** The next step a help in text says, its lines joined. */
const nextIn = (help: string): string | undefined => /\n\nNext: (.*?)\n(?:\n|$)/s.exec(help)?.[1]?.replace(/\s+/g, ' ');

/** A command's words as a line gives them: its own and its embedded flags, never a placeholder. */
const wordsOf = (command: string): string[] => command.split(' ').slice(1).filter((word) => !word.startsWith('<'));

/** A command's line with a value of TEST where an embedded flag takes one: what a line the CLI reads up to its own flags gives. */
const lineOfCommand = (command: string): string[] => command.split(' ').slice(1).flatMap((word, i, all) => (!word.startsWith('<') ? [word]
    : all[i - 1]?.startsWith('--') === true ? ['TEST'] : []));

/** A usage error's next step, of the command its line names: its help, which prints what it takes. */
const lineStep = (command: string) => `${command} --help prints what the command takes: give the line again by it.`;

const declared = (operationId: string) => SURFACE.operations.find((o) => o.operationId === operationId)!;

// @lesson -- red with an operation that declares no next step (packages/surface/src/operations/): it says nothing of what its caller
// does where it gives no more, and gb describe prints nextStep null for its command.
test('@lesson every operation declares its next step once, one sentence, door-neutral: its operations named by their operationId, no command of a door', () => {
    assert.equal(SURFACE.operations.length, 94);
    for (const operation of SURFACE.operations) {
        const step = operation['x-gb-next-step'];
        assert.ok(typeof step === 'string' && step.length > 0, `${operation.operationId}: a next step`);
        assert.match(step, /^[A-Z][^\n]*\.$/, `${operation.operationId}: a sentence`);
        assert.doesNotMatch(step, /\. [A-Z]/, `${operation.operationId}: one sentence`);
        assert.ok(!`${operation.summary} ${operation.description ?? ''}`.includes(step), `${operation.operationId}: written once, never its summary's or its description's`);
        assert.doesNotMatch(step, /\bgb [a-z-]/, `${operation.operationId}: no CLI command, as no SDK's method: the step is every door's`);
        for (const named of step.matchAll(/\(([a-z][A-Za-z]+(?:, [a-z][A-Za-z]+)*)\)/g)) {
            for (const id of named[1]!.split(', ')) assert.ok(SURFACE.operations.some((o) => o.operationId === id), `${operation.operationId}: ${id} is an operation`);
        }
    }
});

// @lesson -- red with a command whose help, gb describe or gb --help's line says nextStep null (apps/cli/src/commands/describe.ts; the
// generated table's OPERATIONS), whatever its operation declares.
test('@lesson each of the CLI\'s commands says its operation\'s next step in its --help and gb describe, in JSON and in text, the operations it names there the commands that call them, and in gb --help\'s JSON; a usage error of its line the step of its cause, never the operation\'s', async (t) => {
    const at = await home(t, true);
    const listed = await gb(at, ['--help']);
    assert.equal(CLI_COMMANDS.length, 74);
    for (const view of CLI_COMMANDS) {
        const step = declared(view.operationId)['x-gb-next-step'];
        assert.equal(OPERATIONS[view.operationId as OperationId].nextStep, step, `${view.command}: the table's step, the declaration's`);
        assert.equal((listed.json?.commands as Array<{ command: string; nextStep: unknown }>).find((c) => c.command === view.command)?.nextStep, step, `gb --help, ${view.command}`);
        const words = wordsOf(view.command);
        for (const args of [[...words, '--help'], ['describe', ...words]]) {
            assert.equal((await gb(at, args)).json?.nextStep, step, `gb ${args.join(' ')}, JSON`);
            assert.equal(nextIn((await gb(at, ['--format', 'text', ...args])).out), typed(step), `gb ${args.join(' ')}, text`);
        }
        const usage = lineStep(['gb', ...words].join(' '));
        const refused = await gb(at, [...lineOfCommand(view.command), '--TEST-no-flag']);
        assert.deepEqual([refused.status, refused.json?.code, refused.json?.nextStep], [2, 'usage', usage], `${view.command}'s usage error, JSON: ${refused.out}`);
        const said = await gb(at, ['--format', 'text', ...lineOfCommand(view.command), '--TEST-no-flag']);
        assert.deepEqual([lineOf(said.out, 'nextStep'), lineOf(said.err, 'gb: next step')], [usage, usage], `${view.command}'s usage error, text`);
        assert.ok(![refused, said].some((run) => `${run.out}${run.err}`.includes(step)), `${view.command}'s usage error: never the operation's step`);
    }
});

// @lesson -- red with the CLI's own commands, which call no operation, saying neither what they take nor what follows them (the
// declaration's cli.localCommands): gb init's usage error sends its user to a help that lists none of its flags.
test('@lesson each of the CLI\'s own commands says the line it reads and its next step, in its --help and gb describe, in JSON and in text, and in gb --help\'s JSON; the line holds every flag its parser reads, and none else', async (t) => {
    const at = await home(t, true);
    const listed = (await gb(at, ['--help'])).json?.localCommands as Array<Record<string, unknown>>;
    assert.deepEqual(LOCAL_COMMANDS.map((c) => c.command).sort(), ['gb --admin', 'gb init', 'gb mcp serve', 'gb profile add', 'gb shell']);
    for (const local of LOCAL_COMMANDS) {
        const own = SURFACE.cli.localCommands.find((c) => c.command === local.command)!;
        assert.ok(own.usage.startsWith(local.command) && own.nextStep.length > 0 && !own.description.includes(own.nextStep), `${local.command}: its line and its step, once`);
        assert.deepEqual([local.usage, local.nextStep], [own.usage, own.nextStep], `${local.command}: the table's, the declaration's`);
        assert.deepEqual(listed.find((c) => c.command === local.command), local, `gb --help, ${local.command}`);
        const helps = local.command === 'gb --admin' ? [['--admin', '--help'], ['--admin', 'describe']] : [[...wordsOf(local.command), '--help'], ['describe', ...wordsOf(local.command)]];
        for (const args of helps) {
            assert.deepEqual([(await gb(at, args)).json?.usage, (await gb(at, args)).json?.nextStep], [own.usage, own.nextStep], `gb ${args.join(' ')}, JSON`);
            const said = (await gb(at, ['--format', 'text', ...args])).out;
            assert.deepEqual([said.split('\n\n')[0]!.replace(/\s+/g, ' '), nextIn(said)], [own.usage, own.nextStep], `gb ${args.join(' ')}, text`);
        }
    }
    const flagsIn = (line: string) => new Set([...line.matchAll(/--([a-z][a-z-]*)/g)].map((m) => m[1]!));
    for (const [command, flags] of [['gb init', INIT_FLAGS], ['gb profile add', PROFILE_FLAGS]] as const) {
        const said = [...flagsIn(LOCAL_COMMANDS.find((c) => c.command === command)!.usage)];
        assert.deepEqual(said.filter((flag) => !Object.hasOwn(GLOBAL_FLAGS, flag)).sort(), [...flags.keys()].sort(), `${command}: its line, its parser's flags`);
        assert.deepEqual(said.filter((flag) => Object.hasOwn(GLOBAL_FLAGS, flag)), command === 'gb init' ? [] : ['no-keep'], `${command}: the global flags it does something with`);
    }
    // gb init's usage error sends its user to its help, which says the line.
    const refused = await gb(at, ['init', '--project']);
    assert.deepEqual([refused.status, refused.json?.code, refused.json?.nextStep], [2, 'usage', lineStep('gb init')], refused.out);
    assert.equal((await gb(at, ['init', '--help'])).json?.usage, LOCAL_COMMANDS.find((c) => c.command === 'gb init')!.usage);
});

const META = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

// @lesson -- red with an MCP tool's description, the one text a model reads in tools/list, saying nothing of its operation's next step
// (packages/surface/src/emission.ts, buildMcp): the step kept apart, where no host shows it.
test('@lesson each MCP tool\'s description in tools/list ends with its operation\'s next step: the local server\'s, and the hosted one\'s', async () => {
    const written: string[] = [];
    await serveMcp({
        version: 'TEST', out: (s) => written.push(s), err: () => {}, signal: new AbortController().signal,
        lines: async function* () { yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } }); },
        client: async () => { throw new Error('TEST: no tool is called'); },
    });
    const local = (JSON.parse(written[0]!) as { result: { tools: Array<{ name: string; description: string }> } }).result.tools;
    assert.equal(local.length, MCP_TOOLS.length);
    for (const tool of local) {
        const operationId = MCP_TOOLS.find((t) => t.name === tool.name)!.operationId;
        assert.ok(tool.description.endsWith(` ${declared(operationId)['x-gb-next-step']}`), `local ${tool.name}: ${tool.description}`);
    }
    const view = readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'));
    const edge = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'openapi-edge-served.json'), 'utf8')) as { paths: Record<string, Record<string, { operationId: string }>> };
    const served = new Set(Object.values(edge.paths).flatMap((item) => Object.values(item).map((o) => o.operationId)));
    const hosted = createHostedMcp({ view, served, work: {} as EdgeWork, publicOrigin: 'https://edge.test.example', origins: [], version: 'TEST' }).tools() as Array<{ name: string; description: string }>;
    assert.deepEqual(hosted.map((tool) => tool.name).sort(), ['genesysbrain_get_job', 'genesysbrain_ingest', 'genesysbrain_search', 'genesysbrain_spaces']);
    for (const tool of hosted) {
        const operation = SURFACE.operations.find((o) => o['x-gb-plane'] === 'edge' && o['x-gb-mcp'] === tool.name)!;
        assert.ok(tool.description.endsWith(` ${operation['x-gb-next-step']}`), `hosted ${tool.name}: ${tool.description}`);
    }
    // The step is the description's alone: no tool's operation carries it beside, for a refusal to say an operation's.
    const tools = (JSON.parse(view.toString('utf8')) as { tools: Array<{ name: string; operations: Array<Record<string, unknown>> }> }).tools;
    assert.deepEqual(tools.filter((tool) => tool.operations.some((o) => 'nextStep' in o)).map((tool) => tool.name), []);
});

/** Every operation's next step: a refusal says none of them, its cause's alone. */
const OPERATION_STEPS = [...new Set(SURFACE.operations.map((o) => o['x-gb-next-step']))];
const saysAnOperationsStep = (text: string): boolean => OPERATION_STEPS.some((step) => text.includes(step));

/** A refusal of `code` as a client holds it: the core's, at its status and action, or the client's own, made before any request. */
function refusalOf(code: string): GenesysBrainError {
    const wire = Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code]! : null;
    return wire === null ? refusedHere(code as RefusalCode, 'none', 'TEST')
        : new GenesysBrainError({ code, action: wire.action as ProblemAction, retryable: wire.retryable, status: wire.status, title: 'TEST', problem: { code } });
}

/** A refusal as the CLI prints it, in a format: its two streams. */
function printed(error: GenesysBrainError, format: 'json' | 'text', command: string | null = null): { readonly out: string; readonly err: string } {
    let out = '';
    let err = '';
    printRefusal({ out: (s) => { out += s; }, err: (s) => { err += s; } }, format, error, command);
    return { out, err };
}

// @lesson -- red with a refusal that says a next step for the causes the CLI makes itself alone (apps/cli/src/output.ts, stepOf;
// packages/sdk/src/errors.ts): a core's job_not_found, not_a_member or project_not_found then says nothing of what its caller does next.
test('@lesson every code of the problem table and of the clients\' own table says its next step, the table\'s, at the CLI in JSON and in text and in both SDKs\' refusal, the core\'s and the client\'s alike, never an operation\'s; a line given and its door say the door\'s', () => {
    assert.deepEqual(Object.keys(PROBLEMS).filter((code) => Object.hasOwn(CLIENT_PROBLEMS, code)), [], 'a client\'s own code travels on no wire');
    assert.deepEqual(Object.keys(PROBLEMS).sort(), Object.keys(DECLARED_PROBLEMS).sort());
    assert.deepEqual(Object.keys(CLIENT_PROBLEMS).sort(), Object.keys(DECLARED_CLIENT_PROBLEMS).sort());
    const codes = [...Object.keys(PROBLEMS), ...Object.keys(CLIENT_PROBLEMS)];
    assert.ok(codes.length > 140, `${codes.length} codes`);
    for (const code of codes) {
        const step = (PROBLEMS[code] ?? CLIENT_PROBLEMS[code])!.nextStep;
        assert.match(step, /^[A-Z][^\n]*\.$/, `${code}: a sentence`);
        assert.ok(!saysAnOperationsStep(step), `${code}: its cause's, never an operation's`);
        const error = refusalOf(code);
        assert.deepEqual([error.nextStep, error.toProblem().nextStep], [step, step], `${code}: the SDK's refusal`);
        assert.equal(error.message, `${code}: TEST; next step: ${step}`, `${code}: its message says its step`);
        const given = error.status === null && ['usage', 'invalid_request', 'malformed_idempotency_key'].includes(code);
        const said = given ? 'gb jobs get --help prints what the command takes: give the line again by it.' : step;
        const json = printed(error, 'json', 'gb jobs get');
        assert.equal((JSON.parse(json.out) as { nextStep?: string }).nextStep, said, `${code}: JSON`);
        const text = printed(error, 'text', 'gb jobs get');
        assert.deepEqual([lineOf(text.out, 'nextStep'), lineOf(json.err, 'gb: next step'), lineOf(text.err, 'gb: next step')], [said, said, said], `${code}: text and the stderr`);
        assert.ok(!saysAnOperationsStep(json.out + json.err + text.out + text.err), `${code}: printed with no operation's step`);
    }
    // A problem a peer answered says the table's step alone: a client's own code it names says none of the client's words.
    const answered = (code: string) => new GenesysBrainError({ code, action: 'none', retryable: false, status: 401, title: 'TEST', problem: { code } });
    assert.deepEqual([answered('unauthorized').nextStep, answered('credential_invalid').nextStep], [PROBLEMS.unauthorized!.nextStep, null], 'a peer\'s problem');
    const unknown = new GenesysBrainError({ code: 'TEST_newer_code', action: 'none', retryable: false, status: 400, title: 'TEST' });
    assert.deepEqual([unknown.nextStep, 'nextStep' in unknown.toProblem(), lineOf(printed(unknown, 'json').err, 'gb: next step')], [null, false, undefined], 'a code no table holds says none');
    assert.equal(new GenesysBrainError({ code: 'usage', action: 'fix_request', retryable: false, status: null, title: 'TEST', nextStep: 'TEST step.' }).nextStep, 'TEST step.', 'one given wins');
});

// @lesson -- red with the step of a refusal the core answered read off the SDK's own table by its code, never the problem's (packages/sdk,
// client.ts, problemOf): a step the core carries, of a code newer than the client among them, said nowhere.
test('@lesson the SDK says the step a problem the core answered carries, of a code its table holds and of one it does not; a problem that carries none its code\'s by the table, a client\'s own code none', async () => {
    const clientKey = await generateClientKey();
    const answered = async (body: Record<string, unknown>): Promise<GenesysBrainError> => {
        const sdk = new GenesysBrain({
            endpoint: 'https://api.test.example', retries: 0, credential: { kind: 'apiKey', bearer: new Secret(`gbk_${'a'.repeat(43)}`), clientKey },
            fetch: async () => new Response(JSON.stringify(body), { status: body.status as number, headers: { 'content-type': 'application/problem+json' } }),
        });
        const error = await sdk.getJob({ projectId: projectIdOf('TEST'), jobId: `job_${'0'.repeat(32)}` }).then(() => null, (refused: unknown) => refused);
        assert.ok(error instanceof GenesysBrainError, String(error));
        return error;
    };
    const peer = (status: number, code: string, action: string, extra: Record<string, unknown> = {}) => ({ type: `/v1/problems/${code}`, title: 'TEST', status, code, action, retryable: false, ...extra });
    const carried = 'TEST: the step the core carries.';
    const known = await answered(peer(404, 'job_not_found', 'none', { nextStep: carried }));
    const newer = await answered(peer(409, 'test_newer_code', 'fix_request', { nextStep: carried }));
    assert.deepEqual([known.nextStep, known.toProblem().nextStep, newer.code, newer.nextStep], [carried, carried, 'test_newer_code', carried]);
    const none = await answered(peer(404, 'job_not_found', 'none'));
    const own = await answered(peer(401, 'credential_invalid', 'reauthenticate'));
    assert.deepEqual([none.nextStep, own.nextStep], [PROBLEMS.job_not_found!.nextStep, null], 'the control: none carried');
});

// @lesson -- red with a refusal's next step printed whole, whoever wrote it (apps/cli/src/output.ts, stepSaid): one member of whatever stands
// at the core's address fills a terminal, a log or an agent's transcript; with the cut taken over the client's own words after it, which say of
// a write that it may have been made; or with a step of the core's own tables past the bound, cut in its middle.
test('@lesson the next step a core wrote is cut as the rest of its refusal is, on both streams, in both formats, in a diagnostic and by the local MCP server; what the client says after it, that a write may have been made, is whole, and no step of the core\'s tables is long enough to be cut', async () => {
    const clientKey = await generateClientKey();
    const [long, project] = [`TEST step ${'of many words '.repeat(500)}end.`, projectIdOf('TEST')];
    const refused = async (lost: boolean): Promise<GenesysBrainError> => {
        let sent = 0;
        const sdk = new GenesysBrain({
            endpoint: 'https://api.test.example', retries: 1, sleep: async () => {}, credential: { kind: 'session', use: 'admin', bearer: new Secret(`gbs_${'a'.repeat(43)}`), clientKey },
            fetch: async () => {
                sent += 1;
                if (lost && sent === 1) throw new TypeError('TEST: no answer');
                return new Response(JSON.stringify({ type: '/v1/problems/not_a_member', title: 'TEST', status: 403, code: 'not_a_member', action: 'ask_admin', retryable: false, nextStep: long }),
                    { status: 403, headers: { 'content-type': 'application/problem+json' } });
            },
        });
        const error = await sdk.createSpace({ projectId: project, name: 'TEST Space' }).then(() => null, (thrown: unknown) => thrown);
        assert.ok(error instanceof GenesysBrainError, String(error));
        assert.equal(sent, lost ? 2 : 1, 'the control: a try with no answer, and the refusal');
        return error;
    };
    const kept = `${long.slice(0, PRINTED_TEXT_MAX)}…`;
    for (const [lost, after, atTheTool] of [[false, '', ''], [true, ` ${CLIENT_STEPS.written_under}`, ` The write may have been made: ${SAME_WRITE}`]] as const) {
        const error = await refused(lost);
        assert.equal(error.nextStep, `${long}${after}`, 'the control: the SDK holds it whole, for a program');
        const [json, text] = [printed(error, 'json'), printed(error, 'text')];
        assert.equal((JSON.parse(json.out) as { nextStep?: string }).nextStep, `${kept}${after}`, 'JSON');
        let diagnostic = '';
        printStepOf({ err: (s) => { diagnostic += s; } }, error);
        assert.deepEqual([lineOf(json.err, 'gb: next step'), lineOf(text.err, 'gb: next step'), lineOf(diagnostic, 'gb: next step')], [`${kept}${after}`, `${kept}${after}`, `${kept}${after}`], 'the stderr');
        assert.equal(lineOf(text.out, 'nextStep'), kept, 'text, each member at the bound');
        // The key and the ids the SDK sent the write under are the local server's to keep: no argument of its tools', they are not said to a host.
        const local = await localRefusal('genesysbrain_ingest', LOCAL_TOOLS.genesysbrain_ingest, error);
        assert.deepEqual([local.nextStep, error.write !== null, 'write' in local], [`${kept}${atTheTool}`, lost, false], 'the local MCP server');
    }
    assert.deepEqual(Object.entries(PROBLEMS).filter(([, { nextStep }]) => nextStep.length > PRINTED_TEXT_MAX).map(([code]) => code), [], 'the core\'s own steps');
});

/** The codes whose step reads an issue, which a refusal a client makes before any request carries none of. */
const READING_ISSUES = Object.entries(PROBLEMS).filter(([, entry]) => /\bissues?\b/.test(entry.nextStep)).map(([code]) => code).sort();

/**
 * Each refusal the TypeScript SDK makes of a code in `codes`, a code written as it is made or a name its function assigns it: whether its
 * call gives a step, CLIENT_STEPS' by its cause, or its problem carries the issues its code's step reads.
 */
function sdkRefusals(codes: readonly string[]): Array<{ readonly line: number; readonly cause: string | null; readonly issues: boolean }> {
    const file = join(REPO, 'packages', 'sdk', 'src', 'client.ts');
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const textsOf = (node: ts.Node | undefined): string[] => (node === undefined ? [] : ts.isStringLiteralLike(node) ? [node.text]
        : ts.isConditionalExpression(node) ? [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)]
            : ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node) || ts.isAsExpression(node) ? textsOf(node.expression) : []);
    const assigned = (name: ts.Identifier): string[] => {
        let scope: ts.Node | undefined = name.parent;
        while (scope !== undefined && !ts.isFunctionLike(scope)) scope = scope.parent;
        const found: string[] = [];
        const visit = (node: ts.Node): void => {
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name.text) found.push(...textsOf(node.initializer));
            ts.forEachChild(node, visit);
        };
        if (scope !== undefined) visit(scope);
        return found;
    };
    const member = (object: ts.Expression | undefined, name: string): ts.Expression | undefined => (object !== undefined && ts.isObjectLiteralExpression(object)
        ? object.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(source) === name)?.initializer : undefined);
    const causeOf = (node: ts.Expression | undefined): string | null => (node !== undefined && ts.isPropertyAccessExpression(node) && node.expression.getText(source) === 'CLIENT_STEPS'
        ? node.name.text : null);
    const out: Array<{ readonly line: number; readonly cause: string | null; readonly issues: boolean }> = [];
    const visit = (node: ts.Node): void => {
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'refusedHere') {
            const first = node.arguments[0];
            const made = first !== undefined && ts.isIdentifier(first) ? assigned(first) : textsOf(first);
            if (made.some((code) => codes.includes(code))) out.push({ line, cause: causeOf(member(node.arguments[4], 'nextStep')), issues: false });
        }
        if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'GenesysBrainError') {
            const init = node.arguments?.[0];
            if (textsOf(member(init, 'code')).some((code) => codes.includes(code))) {
                out.push({ line, cause: causeOf(member(init, 'nextStep')), issues: member(member(init, 'problem'), 'issues') !== undefined });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return out;
}

// @lesson -- red with the SDKs' own refusals saying their code's step, which reads an issue none of them carries (packages/sdk/src/client.ts,
// genesysbrain/client.py): an input a call does not take, a stop of another document, a mark past its width, each told to hold "each place
// its issues name" to the declaration. Each cause's step is its own (CLIENT_STEPS), said by an SDK, and the TypeScript SDK names one at each.
test('@lesson every refusal an SDK makes with a code whose step reads an issue says its cause\'s step instead: each step a sentence, never an operation\'s, said by an SDK', () => {
    assert.deepEqual(READING_ISSUES, ['clear_refused', 'envelope_invalid', 'invalid_request', 'records_invalid', 'type_holds_data']);
    const made = sdkRefusals(READING_ISSUES);
    assert.ok(made.length >= 20, `the census finds the TypeScript SDK's refusals: ${made.length}`);
    assert.deepEqual(made.filter((refusal) => refusal.cause === null && !refusal.issues), [], 'a refusal of the TypeScript SDK with no step of its cause and no issue');
    const python = readFileSync(join(REPO, 'packages', 'anchor', 'python', 'genesysbrain', 'client.py'), 'utf8');
    const said = new Set([...made.flatMap((refusal) => (refusal.cause === null ? [] : [refusal.cause])), ...[...python.matchAll(/CLIENT_STEPS\["([a-z_]+)"\]/g)].map((m) => m[1]!)]);
    assert.deepEqual([...said].sort(), Object.keys(CLIENT_STEPS).sort(), 'each cause said by an SDK, and none it does not hold');
    assert.deepEqual(SDK_STEPS, CLIENT_STEPS, 'the table the SDKs read, the declaration\'s');
    for (const [cause, step] of Object.entries(CLIENT_STEPS)) {
        assert.match(step, /^[A-Z][^\n]*\.$/, `${cause}: a sentence`);
        assert.doesNotMatch(step, /\. [A-Z]/, `${cause}: one sentence`);
        assert.doesNotMatch(step, /\bissues?\b|\bgb [a-z-]/, `${cause}: no issue it carries none of, no CLI command`);
        assert.ok(!saysAnOperationsStep(step), `${cause}: its cause's, never an operation's`);
    }
});

/** A tools/call of the local server, its result's problem: the tool's refusal as the model reads it. */
async function localRefusal(name: string, args: Record<string, unknown>, thrown: GenesysBrainError | null): Promise<Record<string, unknown>> {
    const written: string[] = [];
    let answered!: () => void;
    const done = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, out: (line) => { written.push(line); answered(); },
        lines: async function* () { yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name, arguments: args } }); await done; },
        client: async () => ({ call: async () => { throw thrown; } }) as unknown as GenesysBrain,
    });
    const result = (JSON.parse(written[0]!) as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
    assert.equal(result.isError, true, written[0]);
    return JSON.parse(result.content[0]!.text) as Record<string, unknown>;
}

/** The step of a failure of a server's own, or the core's, at both MCP servers: the table's names a key, which no tool takes. */
const FAILED = 'Ask again later; if it persists, report it to the operator with its requestId.';

/** The clients' codes of a call sent whose answer they refused, or that none answered: the core may have made what it asked. */
const ANSWER_REFUSED = [...Object.keys(CLIENT_PROBLEMS).filter((code) => code.startsWith('reply_')), 'response_invalid', 'unexpected_answer', 'transport_failed', 'output_too_deep', 'projection_invalid'];

// @lesson -- red with a refused answer's step that has its reader ask again whatever the call was (packages/surface/src/problems.ts,
// doorSteps): the core has made a write by then, and one asked again under a key the client mints anew is made twice; or with one that has a
// write looked for and does not say that a memory in the queue is not found, which its reader then writes again.
test('@lesson the step of a refused answer, and of a call none answered, says of a write that it is sent again under the key and the ids it had, or looked for first; and to ask again, where that may cure it, of a read alone', () => {
    assert.ok(ANSWER_REFUSED.length >= 12, `the control: ${ANSWER_REFUSED.join(', ')}`);
    const steps = [...ANSWER_REFUSED.map((code) => [code, CLIENT_PROBLEMS[code]!.nextStep] as const), ['a front\'s page', (CLIENT_STEPS as Record<string, string>).front_unavailable ?? PROBLEMS.unavailable!.nextStep] as const];
    for (const [cause, step] of steps) {
        assert.match(step, /\bunder the Idempotency-Key and the ids it had where you hold them\b/, `${cause}: a write's`);
        assert.match(step, /\blook first at what is there; a memory not found may still be waiting to be indexed\./, `${cause}: a write's that took no key, or whose key its caller does not hold`);
        assert.doesNotMatch(step, /\b[Aa]sk again\b/, `${cause}: never of a write as of a read`);
    }
    assert.deepEqual(steps.filter(([, step]) => !/\b[Aa]sk a read again\b/.test(step)).map(([cause]) => cause).sort(),
        ['output_too_deep', 'projection_invalid', 'reply_alg_unsupported', 'response_invalid'], 'those that asking again does not cure');
});

// @lesson -- red with the table's step of a request the core stopped, or failed in, that has its caller ask again and names no key
// (packages/surface/src/problems.ts): the write may be made by then, and one asked again under another key is made twice; or with such a code
// among those that the SDKs and the local MCP take for a request that wrote nothing (packages/surface/src/actions.ts).
test('@lesson the table\'s step of a request the core stopped or failed in -- its deadline passed, a failure of its own, what it needs down -- says of a write that under the same Idempotency-Key it is the same write; any other code whose action is retry is one the clients take for a request that wrote nothing', () => {
    const asked = Object.keys(PROBLEMS).filter((code) => PROBLEMS[code]!.action === 'retry');
    assert.deepEqual([...NOTHING_WRITTEN].filter((code) => !asked.includes(code)), []);
    const open = [...asked.filter((code) => !NOTHING_WRITTEN.has(code)), 'internal'].sort();
    assert.deepEqual(open, ['deadline_exceeded', 'internal', 'unavailable']);
    assert.deepEqual(Object.keys(PROBLEMS).filter((code) => /\ba write\b[^.]*\bunder the same Idempotency-Key\b[^.]*\bthe same write\b/.test(PROBLEMS[code]!.nextStep)).sort(), open);
});

/** A call of each of two local tools, one that reads and the one that writes. */
const LOCAL_TOOLS = Object.freeze({
    genesysbrain_get_job: { projectId: projectIdOf('TEST'), jobId: `job_${'0'.repeat(32)}` },
    genesysbrain_ingest: { projectId: projectIdOf('TEST'), spaceId: spaceIdOf('TEST'), content: 'A TEST note.' },
});

/** What the local server says of a call of its ingest that may have written: when the same call is that write, and what any other is looked for by first. */
const SAME_WRITE = 'the same call within 5 minutes of the first, with the same arguments and while this server goes on running, is the same write. Any other is another write: '
    + 'where you may not search, stop and tell your person; where you may, look for what it says with genesysbrain_search in its Space: found, it need not be written again; '
    + 'not found, it may still be waiting to be indexed, so look again later, or stop and tell your person before any other call of genesysbrain_ingest.';

// @lesson -- red with the local MCP's refusal saying the tables' step of a call to make again (apps/cli/src/mcp/server.ts, calledAgain): an
// Idempotency-Key, an id or a client to make anew, of which no tool takes any, the masker's certificates to read, which no tool does, and
// Retry-After, which no refusal carries; with an ingest any of whose tries had no answer it could take told nothing of the write it may have
// made, or of when the same call is that write; or with one to be written again because a search found nothing.
test('@lesson the local MCP\'s refusal says its cause\'s next step: arguments off the tool\'s schema the tool called again by it; one the same call may be made again after, the tool called again, an ingest\'s that within 5 minutes, while the server goes on running, the same call is the same write, and that any other is looked for first, never written because no search finds it; every other code its own, the core\'s among them; never the operation\'s, none naming a key, an id, a client or certificates no tool takes or reads', async () => {
    const writing = MCP_TOOLS.filter((tool) => !OPERATIONS[tool.operationId as OperationId].safe).map((tool) => tool.name);
    assert.deepEqual(writing, ['genesysbrain_ingest'], 'the one tool that writes, which the words of a write name');
    for (const [tool, args] of Object.entries(LOCAL_TOOLS)) {
        const [step, writes] = [toolArgumentsStep(tool), tool === 'genesysbrain_ingest'];
        assert.equal((await localRefusal(tool, { projectId: 'TEST' }, null)).nextStep, step, `${tool}: the input schema`);
        assert.equal((await localRefusal(tool, args, refusedHere('invalid_request', 'fix_request', 'TEST'))).nextStep, step, `${tool}: an input the client refuses`);
        const operation = OPERATIONS[MCP_TOOLS.find(({ name }) => name === tool)!.operationId as OperationId];
        // The codes of a key as its client sent it: the server mints one of its form for each call, so that no call of its meets them.
        const core = operation.errors.filter((code) => !['idempotency_key_required', 'malformed_idempotency_key', 'idempotency_key_mismatch'].includes(code));
        const said = new Map<string, string>();
        for (const code of [...core, ...Object.keys(CLIENT_PROBLEMS).filter((c) => c !== 'usage')]) {
            const problem = await localRefusal(tool, args, refusalOf(code));
            said.set(code, String(problem.nextStep));
            assert.doesNotMatch(String(problem.nextStep), /Idempotency-Key|Retry-After|\bids? it had\b|\bclient anew\b|getMaskerCertificates/, `${tool}, ${code}`);
            assert.ok(!saysAnOperationsStep(JSON.stringify(problem)), `${tool}, ${code}: never the operation's step`);
        }
        const retried = core.filter((code) => PROBLEMS[code]!.action === 'retry');
        for (const code of retried) {
            const when = code === 'space_rekeying' ? 'once the Space\'s rekeying ends' : 'in a minute';
            const [again, open] = [`all ${tool} again ${when}`, code === 'deadline_exceeded' || code === 'unavailable'];
            assert.equal(said.get(code), !writes ? `C${again}.` : open ? `C${again}: ${SAME_WRITE}` : `Nothing was written: c${again}.`, `${tool}, ${code}`);
        }
        for (const code of ANSWER_REFUSED) {
            assert.equal(said.get(code)!.endsWith(` The write may have been made: ${SAME_WRITE}`), writes, `${tool}, ${code}: ${said.get(code)}`);
            if (!writes) assert.doesNotMatch(said.get(code)!, /\bwrite\b/, `${tool}, ${code}: a read's`);
        }
        const page = new GenesysBrainError({ code: 'unavailable', action: 'retry', retryable: true, status: 502, title: 'TEST a front\'s page' });
        assert.equal((await localRefusal(tool, args, page)).nextStep, `Call ${tool} again in a minute.${writes ? ` The write may have been made: ${SAME_WRITE}` : ''}`, `${tool}: no word of the core's`);
        const again = (code: string) => said.get(code)!.split('. The write may ')[0]!;
        assert.deepEqual(['transport_failed', 'reply_not_for_request', 'reply_signing_key_unknown', 'reply_signature_invalid'].filter((code) => !again(code).startsWith(`Call ${tool} again`)), [], `${tool}: the call made again, by the tool`);
        assert.equal(again('anchor_root_revoked').endsWith(`put it in the place of the one this server's profile names, then call ${tool} again.`), true, again('anchor_root_revoked'));
        assert.equal(said.get('internal'), writes ? `${FAILED} The write may have been made: ${SAME_WRITE}` : FAILED, 'a failure of the core\'s own, which may have come after the write');
        if (writes) assert.equal(said.get('idempotency_key_reused'), `Call ${tool} again once 5 minutes have passed since the first call with these arguments: it is then another write.`);
        // The certificates, which the server reads and no tool does.
        assert.equal(said.get('anchor_malformed'), `Call ${tool} again; if it persists, report it to the operator: the masker's certificates are malformed, and nothing is sealed to a key they do not certify.`);
        assert.equal(said.get('anchor_signature_invalid'), `Call ${tool} again; if it persists, report it to the operator: the signature of the masker's certificates does not verify, and is never trusted.`);
        assert.equal(said.get('anchor_expired'), `Set this machine's clock right, or ask the operator to renew the masker's certificates, then call ${tool} again.`);
        const rotated = `Call ${tool} again: the masker's key changed meanwhile, and the call is then sealed to its current one.`;
        if (writes) assert.equal(said.get('ingress_key_rotated'), rotated);
        // Every other says the table's own.
        const own = new Set([...retried, ...ANSWER_REFUSED, 'anchor_root_unknown', 'anchor_root_revoked', 'anchor_malformed', 'anchor_signature_invalid', 'anchor_expired', 'internal',
            ...(writes ? ['idempotency_key_reused', 'ingress_key_rotated'] : [])]);
        const others = [...said].filter(([code]) => !own.has(code));
        assert.ok(others.length > 50, `${others.length} codes`);
        assert.deepEqual(others.filter(([code, step]) => step !== (code === 'invalid_request' ? PROBLEMS : { ...PROBLEMS, ...CLIENT_PROBLEMS })[code]!.nextStep), [], tool);
        // A write one of whose tries had no answer, whatever refused the last: said in the server's words where the SDK says it in its own, after
        // its cause's step or in the place of one that has it asked again or made as another.
        const perhaps = CLIENT_STEPS.perhaps_written;
        const lost = async (code: string, nextStep: string) => (await localRefusal(tool, args, new GenesysBrainError({ code, action: PROBLEMS[code]!.action as GenesysBrainError['action'], retryable: false,
            status: PROBLEMS[code]!.status, title: 'TEST', problem: { code }, nextStep }))).nextStep;
        if (writes) {
            const may = `The write may have been made: ${SAME_WRITE}`;
            assert.equal(await lost('masker_unavailable', perhaps), `Call ${tool} again in a minute. ${may}`);
            assert.equal(await lost('idempotency_key_reused', perhaps), may);
            assert.equal(await lost('unauthorized', `${PROBLEMS.unauthorized!.nextStep} ${perhaps}`), `${PROBLEMS.unauthorized!.nextStep} ${may}`);
            assert.equal(await lost('ingress_key_rotated', `${PROBLEMS.ingress_key_rotated!.nextStep} ${perhaps}`), `${rotated} ${may}`);
            // One that no try sent, its certificates' read unanswered or answered by a front's page: called again, and nothing of a write perhaps made.
            const unmade = async (error: GenesysBrainError, step: string) => (await localRefusal(tool, args, new GenesysBrainError({ ...error, nextStep: step }))).nextStep;
            assert.equal(await unmade(refusalOf('transport_failed'), `Ask a read again once the core is reachable. ${CLIENT_STEPS.not_written}`), `${again('transport_failed')}.`);
            assert.equal(await unmade(page, 'Ask a read again later; the write was not made: make it again.'), `Call ${tool} again in a minute.`);
        }
        // A code of the client's own in a problem a peer answered: none of the client's words.
        const peer = new GenesysBrainError({ code: 'reply_malformed', action: 'none', retryable: false, status: 400, title: 'TEST', problem: { code: 'reply_malformed' } });
        assert.equal('nextStep' in await localRefusal(tool, args, peer), false, `${tool}: a peer's problem of a client's code`);
    }
});

/** A call of the local ingest: its content, and how it ends -- refused, with its job, given up by its host, under way until every other ended, or refused before any request. */
type IngestCall = readonly [content: string, ends: GenesysBrainError | 'made' | 'given up' | 'under way' | 'no client'];

/** The step of each call of the local ingest, one after the other in one run of the server; null of one with no refusal. */
async function ingestSteps(calls: readonly IngestCall[]): Promise<Array<string | null>> {
    const steps: Array<string | null> = calls.map(() => null);
    let [at, moved] = [-1, (): void => {}];
    let ended!: () => void;
    const over = new Promise<void>((resolve) => { ended = resolve; });
    const refusedAtOnce = refusedHere('credential_missing', 'reauthenticate', 'TEST');
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, now: () => 1_000_000,
        out: (line) => {
            const { id, result } = JSON.parse(line) as { id: number; result: { isError?: boolean; content: Array<{ text: string }> } };
            if (result.isError === true) steps[id] = String((JSON.parse(result.content[0]!.text) as { nextStep?: unknown }).nextStep);
            moved();
        },
        lines: async function* () {
            for (const [id, [content, ends]] of calls.entries()) {
                at = id;
                const answered = new Promise<void>((resolve) => { moved = resolve; });
                yield JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: META, name: 'genesysbrain_ingest', arguments: { ...LOCAL_TOOLS.genesysbrain_ingest, content } } });
                await answered;
                if (ends === 'given up') yield JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { _meta: META, requestId: id } });
            }
            ended();
        },
        client: async () => {
            const [, ends] = calls[at]!;
            if (ends === 'no client') throw refusedAtOnce;
            return { call: async (_operation: string, _input: unknown, { signal }: { readonly signal: AbortSignal }) => {
                if (ends instanceof GenesysBrainError) throw ends;
                if (ends === 'made') return {};
                moved();
                await Promise.race([over, new Promise<never>((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true }); })]);
                return {};
            } } as unknown as GenesysBrain;
        },
    });
    return steps;
}

// @lesson -- red with a call that wrote nothing told as one that may have (apps/cli/src/mcp/server.ts, calledAgain): past the 5 minutes, or the
// server started again, an agent stops for its person where nothing is to be found; and with one whose own refusal wrote nothing told so
// where the same call before it may have written, or is under way (callTool): it is then written twice.
test('@lesson the local MCP\'s refusal of an ingest that nothing was written by says so, and has it called again however long after; never where the same call before it may have written or is under way', async () => {
    const lost = (code: string) => new GenesysBrainError({ ...refusalOf(code), nextStep: CLIENT_STEPS.perhaps_written });
    const nothing = (when = 'in a minute') => `Nothing was written: call genesysbrain_ingest again ${when}.`;
    const may = `Call genesysbrain_ingest again in a minute: ${SAME_WRITE}`;
    const last = async (...calls: IngestCall[]) => (await ingestSteps(calls)).at(-1);
    const down: IngestCall = ['TEST', refusalOf('masker_unavailable')];
    assert.deepEqual(await ingestSteps([down, ['TEST', refusalOf('rate_limited')], ['TEST', refusalOf('request_timeout')], ['TEST', refusalOf('space_rekeying')], down]),
        [nothing(), nothing(), nothing(), nothing('once the Space\'s rekeying ends'), nothing()], 'each refused before it wrote, whatever was before it');
    const open: ReadonlyArray<IngestCall[1]> = [...['transport_failed', 'response_invalid', 'deadline_exceeded', 'unavailable', 'internal'].map(refusalOf), lost('masker_unavailable'), 'made', 'given up', 'under way'];
    for (const ends of open) {
        const what = ends instanceof GenesysBrainError ? ends.code : ends;
        assert.equal(await last(['TEST', ends], down), may, `the same call before it: ${what}`);
        assert.equal(await last(['TEST', ends], down, down), may, `and however many times it is made: ${what}`);
        assert.equal(await last(down, ['TEST', ends], down), may, `the same call before it, itself after one that wrote nothing: ${what}`);
        assert.equal(await last(['TEST another', ends], down), nothing(), `a call of other arguments before it: ${what}`);
    }
    assert.equal(await last(['TEST', 'no client'], down), nothing(), 'the same call before it refused before any request');
    // A code of a later release that has its call asked again: whether it wrote is not known.
    const later = new GenesysBrainError({ code: 'test_unlisted_code', action: 'retry', retryable: true, status: 503, title: 'TEST', problem: { code: 'test_unlisted_code' } });
    assert.equal(await last(['TEST', later]), may);
    assert.equal(await last(['TEST', later], down), may);
});

/** A message as the edge hands the hosted MCP its body: read off its text. */
const asRead = (message: unknown) => ({ ok: true, value: readMessage(JSON.stringify(message)) }) as const;

/** The hosted tools: each the operation it runs, and a call of it its input schema and the edge's reader take. */
const HOSTED_TOOLS = Object.freeze({
    genesysbrain_get_job: { operationId: 'edgeGetJob', args: { projectId: projectIdOf('TEST'), jobId: `job_${'0'.repeat(32)}` } },
    genesysbrain_ingest: { operationId: 'edgeIngestMemory', args: { projectId: projectIdOf('TEST'), spaceId: spaceIdOf('TEST'), content: 'A TEST note.' } },
    genesysbrain_search: { operationId: 'edgeSearch', args: { projectId: projectIdOf('TEST'), spaces: [spaceIdOf('TEST')], question: 'Which TEST depot?' } },
    genesysbrain_spaces: { operationId: 'edgeListSpaces', args: { projectId: projectIdOf('TEST') } },
});
type HostedToolName = keyof typeof HOSTED_TOOLS;
/** The codes a hosted tool's operation declares, the edge's common ones among them. */
const errorsOf = (tool: HostedToolName): string[] => [...new Set([...SURFACE.operations.find((o) => o.operationId === HOSTED_TOOLS[tool].operationId)!['x-gb-errors']!, ...EDGE_CODES])];

/**
 * The hosted MCP on a stub of the core whose first call of any tool refuses with `refused`: a tools/call of `tool`, genesysbrain_get_job unless
 * given, its result's text; a call the edge's reader refuses reaches no core.
 */
async function hostedRefusal(args: Record<string, unknown>, refused: { readonly code: string; readonly status: number }, tool: HostedToolName = 'genesysbrain_get_job'): Promise<Record<string, unknown> | number> {
    const refuses = async () => ({ ok: false, refusal: refused });
    const work = {
        core: { readJob: refuses, checkCredential: async () => ({ ok: true, value: { subject: 'TEST', limits: null, host: 'TEST' } }), admit: refuses, admitSearch: refuses, listSpaces: refuses },
        deps: { custody: { callMacs: () => [new Uint8Array(32)] }, clock: () => 0 }, jobFields: new Set(JOB_FIELDS), searchFields: new Set<string>(), question: {},
        declared: {
            job: new Set(errorsOf('genesysbrain_get_job')), ingest: new Set(errorsOf('genesysbrain_ingest')), search: new Set(errorsOf('genesysbrain_search')), spaces: new Set(errorsOf('genesysbrain_spaces')),
        },
    } as unknown as EdgeWork;
    const view = readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'));
    const served = new Set(Object.values(HOSTED_TOOLS).map(({ operationId }) => operationId));
    const hosted = createHostedMcp({ view, served, work, publicOrigin: 'https://edge.test.example', origins: [], version: 'TEST' });
    const headers = {
        authorization: `Bearer gbe_${'A'.repeat(43)}`, 'content-type': 'application/json', 'mcp-protocol-version': MCP_PROTOCOL_VERSION, 'mcp-method': 'tools/call',
        'mcp-name': tool,
    };
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name: tool, arguments: args } };
    const { answer } = await hosted.serve({ headers, body: async () => asRead(body), lengthen: () => {} }, new AbortController().signal);
    if (answer.status !== 200) return answer.status;
    const result = (answer.body as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
    assert.equal(result.isError, true, JSON.stringify(answer.body));
    return JSON.parse(result.content[0]!.text) as Record<string, unknown>;
}

// @lesson -- red with the hosted MCP's refusal saying its operation's next step for any code to fix and none for another (services/masker/
// src/edge/mcp/server.ts, answeredResult): arguments off the schema told to cite a write by its document, a job none of yours nothing; or with
// a step of the table's that names what its host has not, an Idempotency-Key or a header of its result's (calledAgain, sentAgain).
test('@lesson the hosted MCP\'s refusal says its cause\'s next step: arguments off the tool\'s schema the tool called again by it, each code its four tools\' operations declare its own, never the operation\'s; one the same call may be made again after, the tool called again, the seconds said or the rekeying\'s end, a write\'s that nothing was written; none names an Idempotency-Key or a Retry-After, which its host has not', async () => {
    const args = { projectId: projectIdOf('TEST'), jobId: `job_${'0'.repeat(32)}` };
    const schema = await hostedRefusal({ projectId: 'TEST' }, { code: 'internal', status: 500 });
    assert.deepEqual([(schema as Record<string, unknown>).code, (schema as Record<string, unknown>).nextStep], ['invalid_request', toolArgumentsStep('genesysbrain_get_job')]);
    // Arguments the input schema takes and the edge's reader refuses, an empty content: the tool called again by its schema all the same.
    const read = await hostedRefusal({ projectId: projectIdOf('TEST'), spaceId: spaceIdOf('TEST'), content: '' }, { code: 'internal', status: 500 }, 'genesysbrain_ingest');
    assert.deepEqual([(read as Record<string, unknown>).code, (read as Record<string, unknown>).nextStep], ['invalid_request', toolArgumentsStep('genesysbrain_ingest')], 'the reader\'s');
    const said = new Set<string>();
    for (const tool of Object.keys(HOSTED_TOOLS) as HostedToolName[]) {
        // The codes of a key as its client sent it, or used twice: the server draws it of the call, so that no call of its meets them.
        for (const code of errorsOf(tool).filter((one) => !['idempotency_key_required', 'malformed_idempotency_key', 'idempotency_key_reused'].includes(one))) {
            const problem = await hostedRefusal(HOSTED_TOOLS[tool].args, { code, status: DECLARED_PROBLEMS[code as keyof typeof DECLARED_PROBLEMS].status }, tool);
            // A credential the core refuses is answered 401 with the challenge, which tells the host to authorize again: no tool's result.
            if (typeof problem === 'number') {
                assert.equal(problem, 401, code);
                continue;
            }
            const known = PROBLEMS[String(problem.code)]!;
            const when = code === 'space_rekeying' ? 'once the Space\'s rekeying ends' : 'in 5 seconds';
            const again = `${tool === 'genesysbrain_ingest' ? 'Nothing was written by this call: call' : 'Call'} ${tool} again ${when}.`;
            // The table's step, but for a failure of the core's own, whose step there names a key.
            const own = problem.code === 'internal' ? FAILED : known.nextStep;
            assert.deepEqual([problem.action, problem.retryable, problem.nextStep], [known.action, known.retryable, known.action === 'retry' ? again : own], `${tool}, ${code}`);
            assert.doesNotMatch(String(problem.nextStep), /Idempotency-Key|Retry-After/, `${tool}, ${code}`);
            assert.ok(!saysAnOperationsStep(JSON.stringify(problem)), `${tool}, ${code}: never the operation's step`);
            said.add(String(problem.code));
        }
    }
    assert.ok(said.size >= 20 && ['unavailable', 'deadline_exceeded', 'space_rekeying'].every((code) => said.has(code)), `the control, the codes answered as a tool's result: ${[...said].join(', ')}`);
    // A method no tool's call admits, refused by the credential's read for a cause past the credential: the request sent again, in the error's data.
    const work = { core: { checkCredential: async () => ({ ok: false, refusal: { code: 'unavailable', status: 503 } }) }, declared: { job: new Set(['unavailable']) } } as unknown as EdgeWork;
    const view = readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'));
    const hosted = createHostedMcp({ view, served: new Set(['edgeGetJob']), work, publicOrigin: 'https://edge.test.example', origins: [], version: 'TEST' });
    const headers = { authorization: `Bearer gbe_${'A'.repeat(43)}`, 'content-type': 'application/json', 'mcp-protocol-version': MCP_PROTOCOL_VERSION, 'mcp-method': 'tools/list' };
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } };
    const { answer } = await hosted.serve({ headers, body: async () => asRead(body), lengthen: () => {} }, new AbortController().signal);
    assert.deepEqual([answer.status, (answer.body as { error: { data: unknown } }).error.data], [503, { code: 'unavailable', nextStep: 'Send the request again in 5 seconds: if it was a write, it wrote nothing.' }]);
});

/** The names a host writes, in four scripts: none comes back in a refusal of the protocol's. */
const SCRIPTS = ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن'];

/** A refusal of the protocol as an MCP server answers it: JSON-RPC's code, its message, its data -- its next step among it. */
type RpcRefusal = { readonly code: number; readonly message: string; readonly data?: { readonly nextStep?: unknown; readonly code?: unknown; readonly supported?: unknown } };

/**
 * The local server's answers to `lines`, one each, a failure of its own the call of genesysbrain_get_job's: the lines' errors in the order
 * of the lines that name no id, each other by its id.
 */
async function localAnswers(lines: readonly string[], count: number, failure: Error): Promise<{ readonly errors: ReadonlyMap<unknown, RpcRefusal>; readonly idless: readonly RpcRefusal[]; readonly written: string }> {
    const [out, err]: [string[], string[]] = [[], []];
    let all!: () => void;
    const answered = new Promise<void>((resolve) => { all = resolve; });
    await serveMcp({
        version: 'TEST', out: (line) => { out.push(line); if (out.length === count) all(); }, err: (line) => err.push(line), signal: new AbortController().signal,
        lines: async function* () { yield* lines; await answered; }, client: async () => { throw failure; },
    });
    const messages = out.map((line) => JSON.parse(line) as { readonly id?: unknown; readonly error?: RpcRefusal });
    return {
        errors: new Map(messages.filter((m) => m.id !== undefined).map((m) => [m.id, m.error!])),
        idless: messages.filter((m) => m.id === undefined).map((m) => m.error!), written: [...out, ...err].join(''),
    };
}

// @lesson -- red with the protocol's refusals of both MCP servers saying no next step (apps/cli/src/mcp/server.ts, fail;
// services/masker/src/edge/mcp/server.ts, rpcError), a body the edge's reader refused answered as a problem of the REST edge's, and a
// failure of the local server's own answered with its message, a path it was handed among it.
test('@lesson every refusal of the protocol at both MCP servers says its next step in the error\'s data, the protocol\'s own, and names nothing the host wrote, written in four scripts; a failure of the local server\'s own its code\'s step, a system call\'s named by the call and its code', async () => {
    const call = (id: string, name: string, args: Record<string, unknown> = {}) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: META, name, arguments: args } });
    const step = (error: RpcRefusal | undefined) => error?.data?.nextStep;
    for (const name of SCRIPTS) {
        const lines = [
            `{"${name}`,
            JSON.stringify([name]),
            JSON.stringify({ jsonrpc: '2.0', id: { [name]: 1 }, method: 'tools/list', params: { _meta: META } }),
            JSON.stringify({ id: 'no-version', method: name }),
            JSON.stringify({ jsonrpc: '2.0', id: 'no-method', [name]: 1 }),
            JSON.stringify({ jsonrpc: '2.0', id: 'opening', method: 'initialize', params: { [name]: name } }),
            JSON.stringify({ jsonrpc: '2.0', id: 'initialize', method: 'initialize', params: { _meta: META, protocolVersion: name } }),
            JSON.stringify({ jsonrpc: '2.0', id: 'meta', method: 'tools/list', params: { [name]: META } }),
            JSON.stringify({ jsonrpc: '2.0', id: 'version', method: 'tools/list', params: { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': name } } }),
            JSON.stringify({ jsonrpc: '2.0', id: 'method', method: `${name}/list`, params: { _meta: META } }),
            call('tool', name),
            call('own', 'genesysbrain_get_job', { projectId: projectIdOf('TEST'), jobId: `job_${'0'.repeat(32)}` }),
            // An older host's, once it opened: a method no older revision has here.
            JSON.stringify({ jsonrpc: '2.0', id: 'opened', method: 'initialize', params: { protocolVersion: name } }),
            JSON.stringify({ jsonrpc: '2.0', id: 'older-method', method: `${name}/list` }),
        ];
        // A failure of the server's own as Node writes a system call's: its message the path the call was handed, a name among it.
        const failure = Object.assign(new Error(`ENOENT: no such file or directory, open '/TEST/${name}.json'`), { code: 'ENOENT', syscall: 'open', path: `/TEST/${name}.json` });
        const local = await localAnswers(lines, lines.length, failure);
        assert.deepEqual(local.idless.map((error) => [error.code, step(error)]),
            [[-32700, MCP_REFUSALS.notJson.nextStep], [-32600, MCP_REFUSALS.notObject.nextStep], [-32600, MCP_REFUSALS.id.nextStep]], `${name}: the lines no id is read from`);
        const expected: Array<[string, number, string]> = [
            ['no-version', -32600, MCP_REFUSALS.notJsonRpc.nextStep], ['no-method', -32600, MCP_REFUSALS.notJsonRpc.nextStep],
            ['opening', -32602, MCP_REFUSALS.opening.nextStep], ['initialize', -32022, MCP_REFUSALS.initialize.nextStep], ['meta', -32602, MCP_REFUSALS.meta.nextStep],
            ['version', -32022, MCP_REFUSALS.version.nextStep], ['older-method', -32601, MCP_REFUSALS.olderMethod.nextStep],
            ['method', -32601, MCP_REFUSALS.method.nextStep], ['tool', -32602, MCP_REFUSALS.tool.nextStep], ['own', -32603, FAILED_AT_A_TOOL],
        ];
        for (const [id, code, said] of expected) assert.deepEqual([local.errors.get(id)?.code, step(local.errors.get(id))], [code, said], `${name}: local ${id}`);
        assert.equal(local.errors.get('own')?.message, 'open failed: ENOENT', `${name}: the server's own failure by the call that failed and its code`);
        assert.equal(local.errors.get('own')?.data?.code, 'internal');
        assert.deepEqual(SCRIPTS.filter((script) => local.written.includes(script)), [], `${name}: no answer of the local server keeps what the host wrote, or what its call was handed`);
        // The hosted server, each refusal of its transport and of the protocol, a body its reader refused among them.
        const view = readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'));
        const work = { core: { checkCredential: async () => ({ ok: true }) }, declared: { job: new Set<string>() } } as unknown as EdgeWork;
        const hosted = createHostedMcp({ view, served: new Set(['edgeGetJob']), work, publicOrigin: 'https://edge.test.example', origins: [], version: 'TEST' });
        const base = { authorization: `Bearer gbe_${'A'.repeat(43)}`, 'content-type': 'application/json', 'mcp-protocol-version': MCP_PROTOCOL_VERSION, 'mcp-method': 'tools/list' };
        const message = (id: number, method: string, params: Record<string, unknown>) => ({ jsonrpc: '2.0', id, method, params });
        const sent: Array<[string, Record<string, string>, { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly answer: EdgeAnswer }, number, string]> = [
            ['an Origin', { ...base, origin: `https://${name}.example` }, { ok: true, value: {} }, -32600, ''],
            ['GB-End-User', { ...base, 'gb-end-user': name }, { ok: true, value: {} }, -32600, ''],
            ['the media', { ...base, 'content-type': `text/${name}` }, { ok: true, value: {} }, -32600, ''],
            ['no MCP-Protocol-Version', { authorization: base.authorization, 'content-type': base['content-type'], 'mcp-method': 'tools/list' }, { ok: true, value: message(1, 'tools/list', { _meta: META }) }, -32020, ''],
            ['MCP-Protocol-Version', { ...base, 'mcp-protocol-version': name }, { ok: true, value: {} }, -32022, MCP_REFUSALS.version.nextStep],
            ['a body that does not parse', base, { ok: false, answer: problem('malformed_body') }, -32700, PROBLEMS.malformed_body!.nextStep],
            ['a body past its bound', base, { ok: false, answer: problem('body_too_large', {}, { connection: 'close' }) }, -32600, PROBLEMS.body_too_large!.nextStep],
            ['a body too deep', base, { ok: false, answer: problem('body_too_complex') }, -32600, PROBLEMS.body_too_complex!.nextStep],
            ['a body its client left', base, { ok: false, answer: problem('internal') }, -32603, FAILED],
            ['a list', base, { ok: true, value: [name] }, -32600, MCP_REFUSALS.notObject.nextStep],
            ['no jsonrpc', base, { ok: true, value: { id: 1, method: name } }, -32600, MCP_REFUSALS.notJsonRpc.nextStep],
            ['an id of no form', base, { ok: true, value: { jsonrpc: '2.0', id: { [name]: 1 }, method: 'tools/list' } }, -32600, MCP_REFUSALS.id.nextStep],
            ['initialize', { ...base, 'mcp-method': 'initialize' }, { ok: true, value: message(1, 'initialize', { protocolVersion: name }) }, -32022, MCP_REFUSALS.initialize.nextStep],
            ['no _meta', base, { ok: true, value: message(1, 'tools/list', { [name]: META }) }, -32602, MCP_REFUSALS.meta.nextStep],
            ['the _meta\'s version', base, { ok: true, value: message(1, 'tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': name } }) }, -32020, ''],
            ['Mcp-Method', { ...base, 'mcp-method': name }, { ok: true, value: message(1, 'tools/list', { _meta: META }) }, -32020, ''],
            ['Mcp-Name', { ...base, 'mcp-method': 'tools/call', 'mcp-name': name }, { ok: true, value: message(1, 'tools/call', { _meta: META, name: 'genesysbrain_get_job', arguments: {} }) }, -32020, ''],
            ['no such method', { ...base, 'mcp-method': `${name}/list` }, { ok: true, value: message(1, `${name}/list`, { _meta: META }) }, -32601, MCP_REFUSALS.method.nextStep],
            ['no such tool', { ...base, 'mcp-method': 'tools/call', 'mcp-name': name }, { ok: true, value: message(1, 'tools/call', { _meta: META, name, arguments: {} }) }, -32602, MCP_REFUSALS.tool.nextStep],
            // An older host's, its revision in its header alone, or nowhere as it opens.
            ['an opening of no revision', { authorization: base.authorization, 'content-type': base['content-type'] }, { ok: true, value: message(1, 'initialize', { [name]: name }) }, -32602, MCP_REFUSALS.opening.nextStep],
            ['an older header beside a _meta', { ...base, 'mcp-protocol-version': '2025-11-25' }, { ok: true, value: message(1, 'tools/list', { _meta: META, [name]: name }) }, -32020, ''],
            ['no such older method', { authorization: base.authorization, 'content-type': base['content-type'], 'mcp-protocol-version': '2025-11-25' }, { ok: true, value: message(1, `${name}/list`, {}) }, -32601, MCP_REFUSALS.olderMethod.nextStep],
        ];
        for (const [what, headers, read, code, said] of sent) {
            const { answer } = await hosted.serve({ headers, body: async () => (read.ok ? asRead(read.value) : read), lengthen: () => {} }, new AbortController().signal);
            const error = (answer.body as { readonly error?: RpcRefusal } | undefined)?.error;
            assert.equal(error?.code, code, `${name}: hosted ${what}: ${JSON.stringify(answer.body)}`);
            // Its own step where the protocol's table holds none for it: a sentence all the same.
            assert.match(String(step(error)), said === '' ? /^[A-Z][^\n]*\.$/ : new RegExp(`^${said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), `${name}: hosted ${what}`);
            if (!read.ok) assert.deepEqual([error?.data?.code, answer.headers], [read.answer.problem, read.answer.headers], `${name}: hosted ${what}, its code and its headers`);
            assert.deepEqual(SCRIPTS.filter((script) => JSON.stringify(answer).includes(script)), [], `${name}: hosted ${what} keeps nothing the host wrote`);
        }
    }
});

// @lesson -- red with a failure of the CLI's own that is no system call's said by its message (apps/cli/src/output.ts, failureOf), at
// the CLI's catch-all, on the local MCP's stderr and in its answer alike, and a store's refusal of a credential the core made said by a
// code of any form (apps/cli/src/context.ts, CredentialNotStored): a library's words, a peer's text and a field of another form handed back.
test('@lesson a failure of the CLI\'s own and of the local MCP\'s says what it admits alone: a system call by the call and its code, its own or its cause\'s, a code of the platform\'s form alone, any other nothing -- the MCP its code\'s title --, never its message or a field of another form, written in four scripts', async (t) => {
    const title = DECLARED_PROBLEMS.internal.title;
    const project = projectIdOf('TEST');
    const own = 'a failure of the CLI\'s own';
    for (const name of SCRIPTS) {
        const at = await home(t, true);
        const call = JSON.stringify({ jsonrpc: '2.0', id: 'own', method: 'tools/call', params: { _meta: META, name: 'genesysbrain_get_job', arguments: { projectId: project, jobId: `job_${'0'.repeat(32)}` } } });
        for (const [what, failure, said] of [
            ['a library\'s failure', new Error(`TEST: the provider answered ${name}`), null],
            ['a failure of the language', new TypeError(`TEST: ${name} is not a function`), null],
            ['a value thrown', `TEST ${name}`, null],
            ['a code of another form', Object.assign(new Error(name), { code: name, syscall: 'open' }), null],
            ['a code in lower case', Object.assign(new Error(name), { code: 'eacces', syscall: 'open' }), null],
            ['a code holding a text', Object.assign(new Error(name), { code: `EACCES ${name}`, syscall: 'open' }), null],
            ['a system call of another form', Object.assign(new Error(name), { code: 'ENOENT', syscall: `spawn /TEST/${name}` }), 'ENOENT'],
            ['a code alone', Object.assign(new Error(name), { code: 'ERR_TEST_FAILURE' }), 'ERR_TEST_FAILURE'],
            ['a system call', Object.assign(new Error(`EACCES: permission denied, open '/TEST/${name}'`), { code: 'EACCES', syscall: 'open' }), 'open failed: EACCES'],
            ['its cause\'s system call', new TypeError(`TEST: fetch failed for ${name}`, { cause: Object.assign(new Error(name), { code: 'ECONNREFUSED', syscall: 'connect' }) }), 'connect failed: ECONNREFUSED'],
        ] as const) {
            assert.deepEqual([failureOf(failure), failureSaid(failure)], [said, said ?? own], `${name}: ${what}, the CLI's words of it`);
            const refusal = refusedHere('usage', 'fix_request', 'TEST', `TEST: the CLI's own words, ${what}`);
            assert.equal(failureSaid(refusal), `${refusal.code}: ${refusal.detail}`, `${name}: ${what}: a refusal by its code and its words, the CLI's, its step said apart`);
            // The CLI's catch-all, a command whose stdin fails so: internal, its detail what failureOf admits, or none.
            const run = await gb(at, ['memories', 'ingest', '--project', project, '--space', spaceIdOf('TEST'), '--file', '-'], async () => { throw failure; });
            assert.deepEqual([run.json?.code, run.status, run.json?.detail, run.json?.nextStep], ['internal', 1, said ?? undefined, FAILED_HERE], `${name}: ${what}, at the CLI`);
            assert.ok(!`${run.out}${run.err}`.includes(name), `${name}: ${what}: the CLI hands back none of it: ${run.out}${run.err}`);
            // A store that refused a credential the core made: its code of the platform's form, or internal's.
            const notStored = new CredentialNotStored({ credential: { kind: 'session' }, replaced: null, recovery: null }, { kind: 'keychain', location: 'TEST' }, failure);
            assert.ok(!JSON.stringify(notStored.toProblem()).includes(name), `${name}: ${what}: the store's refusal hands back none of it`);
            // The local MCP: a call that fails so, answered internal; a message whose answer fails so, said on its stderr.
            const local = await localAnswers([call], 1, failure as Error);
            const answered = local.errors.get('own');
            assert.deepEqual([answered?.code, answered?.message, answered?.data?.code, answered?.data?.nextStep], [-32603, said ?? title, 'internal', FAILED_AT_A_TOOL],
                `${name}: ${what}, the local MCP's`);
            assert.ok(!local.written.includes(name), `${name}: ${what}: the local MCP hands back none of it: ${local.written}`);
            const err: string[] = [];
            await serveMcp({
                version: 'TEST', out: () => { throw failure; }, err: (line) => err.push(line), signal: new AbortController().signal,
                lines: async function* () { yield JSON.stringify({ id: 'TEST', method: 'tools/list' }); }, client: async () => { throw failure; },
            });
            assert.deepEqual(err, [`gb mcp: a message was not answered: ${said ?? own}\n`], `${name}: ${what}, on the local MCP's stderr`);
        }
    }
    // A refusal a message's answer meets: its code and its words, then its step on a line of its own, once, as the CLI says a refusal's.
    const quoted = refusedHere('file_unwritable', 'none', 'TEST', 'TEST: a write of the server\'s own refused');
    const err: string[] = [];
    await serveMcp({
        version: 'TEST', out: () => { throw quoted; }, err: (line) => err.push(line), signal: new AbortController().signal,
        lines: async function* () { yield JSON.stringify({ id: 'TEST', method: 'tools/list' }); }, client: async () => { throw quoted; },
    });
    assert.deepEqual(err, ['gb mcp: a message was not answered: file_unwritable: TEST: a write of the server\'s own refused\n', `gb: next step: ${CLIENT_PROBLEMS.file_unwritable!.nextStep}\n`],
        'a refusal\'s step after its line, on the local MCP\'s stderr');
});

/** A refusal as both formats print it: its code, exit status, detail and next step in JSON, and that its text and its stderr say the same step. */
function refusedAs(home: Home, argv: readonly string[], env: Record<string, string> = {}, cwd?: string): Promise<{ readonly runs: readonly Run[]; readonly code: unknown; readonly status: number; readonly detail: unknown; readonly step: unknown }> {
    const at = { ...home, env: { ...home.env, ...env }, work: cwd ?? home.work };
    return Promise.all([gb(at, argv), gb(at, ['--format', 'text', ...argv])]).then(([json, text]) => {
        const step = json.json?.nextStep;
        assert.deepEqual([text.status, lineOf(text.out, 'nextStep'), lineOf(text.err, 'gb: next step'), lineOf(json.err, 'gb: next step')], [json.status, step, step, step],
            `${argv.join(' ')}: its step alike in JSON, in text and on the stderr`);
        return { runs: [json, text], code: json.json?.code, status: json.status, detail: json.json?.detail, step };
    });
}

// @lesson -- red with a file a command names that does not open or read refused as internal (apps/cli/src/main.ts), the system's message
// with the path as written and the operator's step, and with the CLI's own files refused by their paths (apps/cli/src/text.ts, readFile).
test('@lesson a file the CLI reads that does not open or read is refused by that cause, with its next step, in JSON and in text: named by its flag, its setting or its place among the CLI\'s folders and the system\'s code alone, never its path, written in four scripts; never internal', async (t) => {
    const project = projectIdOf('TEST');
    const space = spaceIdOf('TEST');
    const client = await exportClientKey(await generateClientKey({ extractable: true }));
    const key = { GB_API_KEY: `gbk_${'A'.repeat(43)}`, GB_CLIENT_KEY: client, GB_APP: `app_${'0'.repeat(24)}` };
    const fileStep = CLIENT_PROBLEMS.file_unreadable!.nextStep;
    const tools = OPENED_TOOL_NAMES.flatMap((name) => CLI_COMMANDS.filter((c) => c.operationId === toolOperationId(name)).map((c) => wordsOf(c.command)));
    assert.ok(tools.length >= 4, `${tools.length} opened tools' commands`);
    for (const name of SCRIPTS) {
        const at = await home(t, true);
        const named = join(at.work, '..', name);
        mkdirSync(named);
        const missing = join(named, 'missing.txt');
        const expect = async (what: string, run: ReturnType<typeof refusedAs>, code: string, status: number, detail: string, step: string) => {
            const said = await run;
            assert.deepEqual([said.code, said.status, said.detail, said.step], [code, status, detail, step], `${name}: ${what}`);
            assert.ok(!said.runs.some((r) => `${r.out}${r.err}`.includes(name)), `${name}: ${what} names no path: ${said.runs[0]!.out}`);
        };
        // A file a flag names: a name that is not there and a folder, at every command that reads one.
        const commands = [['memories', 'ingest'], ['search'], ['chat', 'send', `conv_${'0'.repeat(24)}`, '--want', 'rows'], ...tools];
        for (const words of commands) {
            for (const [given, why] of [[missing, 'ENOENT'], [named, 'EISDIR']] as const) {
                await expect(`${words.join(' ')} --file, ${why}`, refusedAs(at, [...words, '--file', given]), 'file_unreadable', 2, `the file --file names does not open or read: ${why}`, fileStep);
            }
        }
        for (const [given, why] of [[missing, 'ENOENT'], [named, 'EISDIR']] as const) {
            await expect(`--document, ${why}`, refusedAs(at, ['memories', 'ingest', '--project', project, '--space', space, '--document', given]), 'file_unreadable', 2,
                `the file --document names does not open or read: ${why}`, fileStep);
            // A setting: the credentials file, read before any request.
            await expect(`GB_CREDENTIALS, ${why}`, refusedAs(at, ['jobs', 'get', `job_${'0'.repeat(32)}`, '--project', project], { GB_CREDENTIALS: given }), 'file_unreadable', 2,
                `the file GB_CREDENTIALS names does not open or read: ${why === 'EISDIR' ? 'it is no regular file' : why}`, fileStep);
        }
        // A profile's files: its anchor, at gb profile add and at a sealed command once it is gone; its keychain at gb profile add.
        const add = (anchor: string, ...flags: string[]) => ['profile', 'add', 'TEST-other', ...profileFlags(anchor), ...flags];
        const anchorStep = CLIENT_PROBLEMS.anchor_missing!.nextStep;
        await expect('--anchor, ENOENT', refusedAs(at, add(missing)), 'anchor_missing', 2, 'the file --anchor names does not open or read: ENOENT', anchorStep);
        await expect('--anchor, EISDIR', refusedAs(at, add(named)), 'anchor_missing', 2, 'the file --anchor names does not open or read: EISDIR', anchorStep);
        writeFileSync(join(named, 'no-json.json'), `{"${name}`);
        await expect('--anchor, no JSON', refusedAs(at, add(join(named, 'no-json.json'))), 'anchor_missing', 2, 'the file --anchor names is no JSON', anchorStep);
        writeFileSync(join(named, 'no-anchor.json'), JSON.stringify({ ...mintTestAnchor().spec, floors: { [name]: 1 } }));
        await expect('--anchor, no anchor', refusedAs(at, add(join(named, 'no-anchor.json'))), 'anchor_missing', 2, 'the file --anchor names is no anchor', anchorStep);
        await expect('--keychain, ENOENT', refusedAs(at, add(at.anchor, '--keychain', missing)), 'invalid_request', 2,
            'the file --keychain names does not exist: make it (security create-keychain) or name no keychain', lineStep('gb profile add'));
        const anchor = join(named, 'anchor.json');
        writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
        assert.equal((await gb(at, ['profile', 'add', 'TEST', ...profileFlags(anchor), '--force'])).status, 0, 'the profile, its anchor in the named folder');
        rmSync(anchor);
        await expect('the profile\'s anchor gone', refusedAs(at, ['memories', 'ingest', '--project', project, '--space', space, '--content', 'TEST'], key), 'anchor_missing', 2,
            'the profile\'s anchor does not open or read: ENOENT', anchorStep);
        writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
        // The CLI's own files, by their places: the configuration and the manifest, read by every command, and a document's plan.
        const state = join(named, 'state');
        const document = join(named, 'document.json');
        writeFileSync(document, JSON.stringify({ pages: ['TEST page'] }));
        const plan = documentPlanPath(join(state, 'genesysbrain'), localSecret(join(state, 'genesysbrain', 'local.secret'), process.platform), {
            profile: 'TEST', writer: `app:${key.GB_APP}`, projectId: project, spaceId: space, bytes: readFileSync(document),
        });
        mkdirSync(plan, { recursive: true });
        await expect('a document\'s plan', refusedAs(at, ['memories', 'ingest', '--project', project, '--space', space, '--document', document], { ...key, XDG_STATE_HOME: state }),
            'document_plan_invalid', 1, `the document's plan, documents/${basename(plan)} in the CLI's state folder: it does not open or read, EISDIR; read it, or remove it to send the document as a new one`,
            CLIENT_PROBLEMS.document_plan_invalid!.nextStep);
        const work = join(named, 'work');
        mkdirSync(join(work, 'genesysbrain.json'), { recursive: true });
        await expect('the manifest', refusedAs(at, ['jobs', 'get', `job_${'0'.repeat(32)}`], {}, work), 'manifest_invalid', 2,
            'genesysbrain.json in the working folder does not open or read: EISDIR', CLIENT_PROBLEMS.manifest_invalid!.nextStep);
        const config = join(named, 'config');
        mkdirSync(join(config, 'genesysbrain', 'config.json'), { recursive: true });
        await expect('the configuration', refusedAs(at, ['jobs', 'get', `job_${'0'.repeat(32)}`], { XDG_CONFIG_HOME: config }), 'config_invalid', 2,
            'config.json in the CLI\'s configuration folder does not open or read: EISDIR', CLIENT_PROBLEMS.config_invalid!.nextStep);
        // The state's other files, each by its reader: the anchor's state, the record of the keys issued here, the local secret.
        const places = { config: join(config, 'genesysbrain'), state: join(named, 'other-state') };
        for (const file of ['anchor-TEST.json', 'keys-issued.jsonl', 'local.secret', 'certificates-TEST.json']) mkdirSync(join(places.state, file), { recursive: true });
        // The masker's certificates the CLI keeps are a cache the SDK verifies again: one that does not read holds none, refused by nothing.
        assert.equal(certificatesFile(places, 'TEST').load(), null, `${name}: the certificates' cache that does not read`);
        const thrown = (call: () => unknown): GenesysBrainError => {
            const error = thrownBy(call);
            assert.ok(error instanceof GenesysBrainError, `${name}: ${String(error)}`);
            return error;
        };
        for (const [what, error, code, detail] of [
            ['the anchor\'s state', thrown(() => anchorStateFile(places, 'TEST').load()), 'anchor_state_invalid',
                'anchor-<profile>.json in the CLI\'s state folder: it does not open or read, EISDIR: the CLI does not seal over a state it cannot read'],
            ['the keys\' record', thrown(() => keysIssued(places)), 'keys_record_unreadable', 'keys-issued.jsonl in the CLI\'s state folder does not open or read: EISDIR'],
            ['the local secret', thrown(() => localSecret(join(places.state, 'local.secret'), process.platform)), 'local_secret_invalid',
                'local.secret in the CLI\'s state folder does not open or read: it is no regular file'],
        ] as const) {
            assert.deepEqual([error.code, error.detail, error.nextStep], [code, detail, CLIENT_PROBLEMS[code]!.nextStep], `${name}: ${what}`);
            assert.ok(!JSON.stringify(error.toProblem()).includes(name), `${name}: ${what} names no path`);
        }
        // The anchor's state of a line no merge reads -- a slot a hand wrote --, and one the state folder takes no line of.
        const written = { config: places.config, state: join(named, 'written-state') };
        mkdirSync(written.state, { recursive: true });
        writeFileSync(join(written.state, 'anchor-TEST.json'), `${JSON.stringify({ minVer: { [name]: 4 }, revoked: [] })}\n`);
        const line = thrown(() => anchorStateFile(written, 'TEST').load());
        assert.deepEqual([line.code, line.detail], ['anchor_state_invalid',
            'anchor-<profile>.json in the CLI\'s state folder: a line of it is no snapshot: the CLI does not seal over a state it cannot read'], `${name}: a slot written`);
        if (process.getuid?.() !== 0) {
            const shut = { config: places.config, state: join(named, 'shut-state') };
            mkdirSync(shut.state, { mode: 0o500 });
            const save = thrown(() => anchorStateFile(shut, 'TEST').save({ minVer: { 'dev/ingress-p256': 1 }, revoked: [] }));
            chmodSync(shut.state, 0o700);
            assert.deepEqual([save.code, save.detail], ['anchor_state_invalid', 'anchor-<profile>.json in the CLI\'s state folder: EACCES'], `${name}: a state not written`);
        }
        // The read of the file GB_CREDENTIALS names by the commands that act on its session: not there, or holding none.
        const keyFile = join(named, 'key.env');
        writeFileSync(keyFile, `GB_API_KEY=${key.GB_API_KEY}\nGB_CLIENT_KEY=${key.GB_CLIENT_KEY}\n`, { mode: 0o600 });
        await expect('gb auth logout, GB_CREDENTIALS not there', refusedAs(at, ['auth', 'logout'], { GB_CREDENTIALS: missing }), 'file_unreadable', 2,
            'the file GB_CREDENTIALS names does not open or read: ENOENT', fileStep);
        await expect('gb auth logout, GB_CREDENTIALS of no session', refusedAs(at, ['auth', 'logout'], { GB_CREDENTIALS: keyFile }), 'another_credential_named', 2,
            'the file GB_CREDENTIALS names holds no session for gb auth logout to end; without GB_CREDENTIALS it ends the session this profile keeps in the keychain',
            CLIENT_PROBLEMS.another_credential_named!.nextStep);
        await expect('gb auth rotate-key, GB_CREDENTIALS of no session', refusedAs(at, ['auth', 'rotate-key', '--out', join(named, 'TEST-new.env')], { GB_CREDENTIALS: keyFile }), 'another_credential_named', 2,
            'the file GB_CREDENTIALS names holds no session for gb auth rotate-key to rotate; without GB_CREDENTIALS it rotates the session this profile keeps in the keychain',
            CLIENT_PROBLEMS.another_credential_named!.nextStep);
    }
    // A refusal of the CLI's own a reader makes, a path that opens to gb --admin's stdin, passes the reader as it is.
    const shell = refusedHere('usage', 'fix_request', 'TEST', 'TEST: the stdin');
    assert.equal(thrownBy(() => readFile('TEST', unreadable('TEST'), () => { throw shell; })), shell, 'the shell\'s own refusal, as it is');
});

/** The flags of a TEST profile, its anchor the file given. */
const profileFlags = (anchor: string): string[] => ['--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', 'TEST',
    '--anchor', anchor];

/** What a call throws, or null. */
function thrownBy(call: () => unknown): unknown {
    try {
        call();
    } catch (error) {
        return error;
    }
    return null;
}

// @lesson -- red with a refusal of the CLI's sending back what its user or a file of theirs wrote (apps/cli/src/profile.ts, selectProfile:
// the manifest's endpoint and the profile's name; apps/cli/src/store.ts: --out's path and the folder above it, a keychain's item and its
// tool's words; apps/cli/src/commands/local.ts: the working folder; apps/cli/src/main.ts: a failure's message, the path it was handed).
test('@lesson no refusal of the CLI sends back what its user or a file of theirs wrote, written in four scripts: the manifest\'s endpoint and the profile\'s name, --out\'s path and a folder above it, a keychain\'s item and what its tool printed, the working folder of a manifest there, a write of the CLI\'s own that failed by the file\'s place and the system\'s code', async (t) => {
    const project = projectIdOf('TEST');
    const profile = 'velmorande';
    for (const name of SCRIPTS) {
        const at = await home(t, true);
        assert.equal((await gb(at, ['profile', 'add', profile, ...profileFlags(at.anchor)])).status, 0, 'a profile named by a word of the user\'s');
        const named = join(at.work, '..', name);
        mkdirSync(named);
        const expect = async (what: string, run: ReturnType<typeof refusedAs>, code: string, status: number, detail: string) => {
            const said = await run;
            assert.deepEqual([said.code, said.status, said.detail], [code, status, detail], `${name}: ${what}`);
            for (const written of [name, profile]) assert.ok(!said.runs.some((r) => `${r.out}${r.err}`.includes(written)), `${name}: ${what} sends back ${written}: ${said.runs[0]!.out}`);
        };
        const foreign = join(named, 'foreign');
        mkdirSync(foreign);
        writeFileSync(join(foreign, 'genesysbrain.json'), JSON.stringify({ format: 'gb-manifest/1', endpoint: `https://${name}.example` }));
        await expect('the manifest\'s endpoint', refusedAs(at, ['--profile', profile, 'jobs', 'get', `job_${'0'.repeat(32)}`, '--project', project], {}, foreign),
            'manifest_endpoint_foreign', 2, 'the manifest\'s endpoint is not that of the profile --profile names: the CLI takes no endpoint from a folder');
        // --out's destination, refused while the command is prepared: a file there, a folder not there, one others may write and one below
        // it, a working tree.
        // gb auth login reserves its destination before any request: a refusal of it asks nothing of the provider.
        const keys = (out: string) => ['--profile', profile, 'auth', 'login', '--out', out];
        writeFileSync(join(named, 'there.env'), '');
        mkdirSync(join(named, 'open'));
        chmodSync(join(named, 'open'), 0o777);
        mkdirSync(join(named, 'open', 'inner'), { mode: 0o700 });
        mkdirSync(join(named, 'tree', '.git'), { recursive: true });
        mkdirSync(join(named, 'closed'), { mode: 0o500 });
        for (const [what, out, code, detail] of [
            ['a file there', join(named, 'there.env'), 'out_exists', '--out\'s file exists: the CLI writes a secret into a new file, never over one, never through a link'],
            ['a folder not there', join(named, 'nowhere', 'key.env'), 'out_refused', '--out\'s folder does not exist'],
            ['a folder others may write', join(named, 'open', 'key.env'), 'out_folder_not_private', '--out\'s folder is writable by other users'],
            ['a folder below it', join(named, 'open', 'inner', 'key.env'), 'out_folder_not_private', 'the folder 1 above --out\'s is writable by other users'],
            ['a working tree', join(named, 'tree', 'key.env'), 'out_in_working_tree', '--out\'s file is inside a working tree: an agent would commit it; --allow-working-tree says otherwise'],
            ['a file for a folder', join(named, 'there.env', 'key.env'), 'out_folder_not_private', '--out\'s folder is not a folder'],
            ...(process.getuid?.() === 0 ? [] : [['a folder the user may not write', join(named, 'closed', 'key.env'), 'out_unwritable', '--out\'s file could not be created: EACCES']] as const),
        ] as const) await expect(`--out, ${what}`, refusedAs(at, keys(out)), code, 2, detail);
        chmodSync(join(named, 'closed'), 0o700);
        // gb init where a manifest is: the working folder by its place.
        const there = join(named, 'init');
        mkdirSync(there);
        writeFileSync(join(there, 'genesysbrain.json'), JSON.stringify({ format: 'gb-manifest/1' }));
        await expect('gb init, a manifest there', refusedAs(at, ['init', '--project', project], {}, there), 'usage', 2, 'genesysbrain.json in the working folder exists: --force writes over it');
        // A write of the CLI's own that fails: the file by its place and the system's code, never the path the call was handed.
        if (process.getuid?.() !== 0) {
            const shut = join(named, 'shut');
            mkdirSync(shut, { mode: 0o500 });
            await expect('a write that fails', refusedAs(at, ['init', '--project', project, '--force'], {}, shut), 'file_unwritable', 1,
                'genesysbrain.json in the working folder could not be written: EACCES');
            chmodSync(shut, 0o700);
        }
        // A keychain's item by its place, the profile by its role; a keychain's tool by its status, never what it printed; a session kept
        // by no item, the profile by its role.
        const { spawn, spawnSync } = childProcess;
        const notThere = process.platform === 'darwin' ? 44 : 1;
        const absent = t.mock.method(childProcess, 'spawn', ((_command: string, _args: string[], options: object) => spawn('/bin/sh', ['-c', `exit ${notThere}`], options)) as never);
        syncBuiltinESMExports();
        try {
            await expect('gb auth logout, no session kept', refusedAs(at, ['--profile', profile, 'auth', 'logout']), 'credential_missing', 3,
                'gb auth logout acts on the session gb auth login keeps for the profile it runs under, and there is none');
        } finally {
            absent.mock.restore();
            syncBuiltinESMExports();
        }
        const unreadItem = await thrownAsync(() => readFromKeychain({ read: async () => `TEST-${name}`, write: async () => {}, remove: async () => false }, sessionAccount(profile)));
        assert.deepEqual([unreadItem.code, unreadItem.detail], ['keychain_failed', 'the item genesysbrain/<profile>/session'], `${name}: an item it cannot read`);
        // The tools as a seam runs them: a shell that prints what a tool may quote, a path and an account, and fails. A reservation of
        // --out's on macOS, made before, whose secret goes to a folder the CLI takes an ACL off.
        const reservation = process.platform === 'darwin' ? reserveSecretFile(join(named, 'secret.env'), { cwd: named, platform: 'darwin' }) : null;
        const quoting = `tool: /Users/${name}/TEST.keychain-db: ${profile}/session`;
        const failing = t.mock.method(childProcess, 'spawn', ((_command: string, _args: string[], options: object) => spawn('/bin/sh',
            ['-c', 'printf "%s" "$0" >&2; exit 51', quoting], options)) as never);
        const failingSync = t.mock.method(childProcess, 'spawnSync', ((_command: string, _args: string[], options: object) => spawnSync('/bin/sh',
            ['-c', 'printf "%s" "$0" >&2; exit 52', quoting], options)) as never);
        syncBuiltinESMExports();
        try {
            const [keychain, service] = [systemKeychain('darwin', null)!, systemKeychain('linux', null)!];
            for (const [what, call, said] of [
                ['security\'s read', () => keychain.read(sessionAccount(profile)), 'security ended with status 51'],
                ['security\'s write', () => keychain.write(sessionAccount(profile), 'TEST'), 'security ended with status 51'],
                ['secret-tool\'s write', () => service.write(sessionAccount(profile), 'TEST'), 'secret-tool ended with status 51'],
            ] as const) {
                const failed = await thrownAsync(call);
                assert.deepEqual([failed.code, failed.detail], ['keychain_failed', said], `${name}: ${what}`);
                assert.ok(![name, profile].some((written) => JSON.stringify(failed.toProblem()).includes(written)), `${name}: ${what}`);
            }
            // ls listing an ACL, and chmod taking one off the folder made for --out's secret, each failing.
            const listing = thrownBy(() => aclEntriesOf(join(named, 'there.env')));
            assert.deepEqual([(listing as GenesysBrainError).code, (listing as GenesysBrainError).detail], ['out_unverified', 'ls ended with status 52'], `${name}: ls`);
            const removal = reservation === null ? null : thrownBy(() => reservation.write('GB_API_KEY=TEST\n'));
            if (removal !== null) {
                assert.deepEqual([(removal as GenesysBrainError).code, (removal as GenesysBrainError).detail], ['out_unverified', 'the folder made for --out\'s file: chmod ended with status 52'],
                    `${name}: chmod`);
            }
            for (const error of [listing, removal].filter((e) => e !== null)) assert.ok(![name, profile].some((written) => JSON.stringify((error as GenesysBrainError).toProblem()).includes(written)), `${name}: ${String(error)}`);
        } finally {
            failing.mock.restore();
            failingSync.mock.restore();
            syncBuiltinESMExports();
            reservation?.release();
        }
        // chmod done, and an ACL left all the same, on the folder made for the secret or on its file: said by whose, never the entry.
        if (process.platform === 'darwin') {
            for (const left of ['folder', 'file'] as const) {
                const held = reserveSecretFile(join(named, `left-${left}.env`), { cwd: named, platform: 'darwin' });
                const listed = (path: string) => (left === 'file') === path.endsWith('/secret');
                const tools = t.mock.method(childProcess, 'spawnSync', ((command: string, args: string[]) => ({
                    pid: 0, output: [], signal: null, status: 0, stderr: '',
                    stdout: command === '/bin/ls' ? `1 drwx------${listed(args.at(-1)!) ? '+' : ''} 1 TEST TEST 0 Dec 1 00:00 ${args.at(-1)!}\n${listed(args.at(-1)!) ? ` 0: user:${profile} allow write\n` : ''}` : '',
                })) as never);
                syncBuiltinESMExports();
                try {
                    const error = thrownBy(() => held.write('GB_API_KEY=TEST\n')) as GenesysBrainError;
                    assert.deepEqual([error.code, error.detail], ['out_unverified', left === 'folder' ? 'the folder made for --out\'s file still carries an ACL' : '--out\'s file still carries an ACL'], `${name}: ${left}`);
                    assert.ok(![name, profile].some((written) => JSON.stringify(error.toProblem()).includes(written)), `${name}: ${left}`);
                } finally {
                    tools.mock.restore();
                    syncBuiltinESMExports();
                    held.release();
                }
            }
        }
    }
});

// @lesson -- red with a credential the core made said with its store's place in its detail (apps/cli/src/context.ts, CredentialNotStored):
// --out's path as written, a keychain's item with the profile's name; or with its detail cut where it is printed (output.ts, printedProblem).
test('@lesson a credential the core made and its store did not take or confirm says that store by its member, its kind, code, title and what it holds, never its place in its detail: the path or the item its store member\'s and its recovery\'s alone, the detail printed whole, in JSON and in text, written in four scripts', async () => {
    const refused = refusedHere('out_replaced', 'none', 'The destination changed while the secret was written', '--out\'s file: another process removed or replaced it');
    const unconfirmed = await runTool('/bin/sleep', ['3'], '', 50).then(() => null, (error: unknown) => error) as GenesysBrainError;
    for (const name of SCRIPTS) {
        for (const [kind, location, recovery, error, store] of [
            ['file-0600', join(tmpdir(), name, 'TEST-key.env'), `gb --profile TEST keys create --out ${join(tmpdir(), name, 'TEST-key.env')}`, refused,
                { code: 'out_replaced', title: 'The destination changed while the secret was written', held: 'none' }],
            ['keychain', `genesysbrain/${name}/session`, `gb --profile ${name} auth login`, refused,
                { code: 'out_replaced', title: 'The destination changed while the secret was written', held: 'none' }],
            ['keychain', `genesysbrain/${name}/session`, `gb --profile ${name} auth login`, unconfirmed,
                { code: 'keychain_unavailable', title: 'The keychain\'s tool did not end within 0.05 s', held: 'unconfirmed' }],
        ] as const) {
            const made = new CredentialNotStored({ credential: { kind: 'session', use: 'data', expiresAt: null }, replaced: null, recovery }, { kind, location }, error);
            assert.deepEqual(made.outcome.store, { kind, location, ...store }, `${name}, ${kind}: the store by its member`);
            assert.deepEqual([made.outcome.store.location, made.outcome.recovery], [location, recovery], `${name}, ${kind}: its place the store member's and the recovery's`);
            for (const format of ['json', 'text'] as const) {
                const { out, err } = printed(made, format);
                const detail = format === 'json' ? String((JSON.parse(out) as { detail?: unknown }).detail) : lineOf(out, 'detail') ?? '';
                const line = err.split('\n').find((said) => said.startsWith('gb: credential_not_stored: ')) ?? '';
                assert.deepEqual([detail, line], [made.detail, `gb: credential_not_stored: ${made.detail}`], `${name}, ${kind}, ${format}: its detail and its line printed whole`);
                if (format === 'json') assert.deepEqual((JSON.parse(out) as { store?: unknown }).store, { kind, location, ...store }, `${name}, ${kind}: the store printed by its member`);
                for (const [what, text] of [['its detail', detail], ['its line on the stderr', line]] as const) {
                    assert.ok(!text.includes(name), `${name}, ${kind}, ${format}: ${what} names the place: ${text}`);
                }
                assert.ok(err.split('\n').includes(`gb: to recover: ${recovery}`), `${name}, ${kind}, ${format}: the recovery whole, its place in it`);
            }
        }
    }
});

/**
 * How a TEST provider ends a sign-in: its discovery, the error its redirect carries, or its token endpoint's, each naming `word` where it
 * can; or its authorization endpoint answering nothing, `waiting` called, as a person who interrupts the CLI meanwhile.
 */
type Ending = { readonly discovery?: 'failed' | 'text'; readonly redirect?: string; readonly token?: string; readonly waiting?: () => void };

/**
 * An identity provider on 127.0.0.1 in this process that ends every sign-in as `ending` says, `word` in what it answers -- its discovery
 * refused with a JSON body naming it, or answered in another media type, which the library quotes with the issuer's address; its redirect
 * carrying an error; its token endpoint refusing the code --: its origin, the profile's issuer.
 */
async function endingProvider(t: TestContext, ending: Ending, word: string): Promise<string> {
    let origin = '';
    const server = createServer((request, response) => {
        const url = new URL(request.url ?? '/', origin);
        const json = (status: number, value: unknown) => {
            response.writeHead(status, { 'content-type': 'application/json' });
            response.end(JSON.stringify(value));
        };
        if (url.pathname === '/.well-known/openid-configuration') {
            if (ending.discovery === 'failed') return json(500, { detail: `TEST: ${word}` });
            if (ending.discovery === 'text') {
                response.writeHead(200, { 'content-type': 'text/plain' });
                return response.end(`TEST: ${word}`);
            }
            return json(200, {
                issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, jwks_uri: `${origin}/jwks`,
                response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
            });
        }
        if (url.pathname === '/authorize' && ending.waiting !== undefined) return ending.waiting();
        if (url.pathname === '/authorize') {
            const back = new URL(url.searchParams.get('redirect_uri') ?? origin);
            back.searchParams.set('state', url.searchParams.get('state') ?? '');
            if (ending.redirect !== undefined) back.searchParams.set('error', ending.redirect);
            else back.searchParams.set('code', 'TEST-code');
            response.writeHead(302, { location: back.toString() });
            return response.end();
        }
        if (url.pathname === '/token') return json(400, { error: ending.token, error_description: `TEST: ${word}` });
        response.writeHead(404);
        return response.end();
    });
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    t.after(() => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
    return origin;
}

/** An origin on 127.0.0.1 where nothing listens: a port the system gave, closed again. */
async function closedOrigin(): Promise<string> {
    const server = createServer();
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    await new Promise<void>((resolve) => { server.close(() => resolve()); });
    return origin;
}

// @lesson -- red with a sign-in that does not finish refused as internal, the operator's step and its message (apps/cli/src/main.ts,
// apps/cli/src/auth/authClient.ts): the provider's error as it came, the library's words -- the body the provider answered, the issuer's
// address -- printed back.
test('@lesson a sign-in that does not finish is refused by its cause, restart_login, exit 3 and its step, in JSON and in text: the provider\'s error by its registered code alone, the library\'s failure by its kind and a system\'s code, never the provider\'s words, the library\'s or the issuer\'s address, written in four scripts', async (t) => {
    const unfinished = 'the provider could not be reached, or answered otherwise than the flow asks';
    // The errors a provider names a refusal of the flow by, as RFC 6749 (4.1.2.1, 5.2) and OIDC Core 1.0 (3.1.2.6) register them: each
    // said as it came, any other as none of them.
    assert.deepEqual([...SIGN_IN_ERRORS].sort(), ['access_denied', 'account_selection_required', 'consent_required', 'interaction_required', 'invalid_client',
        'invalid_grant', 'invalid_request', 'invalid_request_object', 'invalid_request_uri', 'invalid_scope', 'login_required', 'registration_not_supported',
        'request_not_supported', 'request_uri_not_supported', 'server_error', 'temporarily_unavailable', 'unauthorized_client', 'unsupported_grant_type',
        'unsupported_response_type']);
    for (const name of SCRIPTS) {
        const at = await home(t, false);
        // The person's browser, which follows the authorization URL to the CLI's loopback.
        const browser = join(at.work, '..', 'browser');
        writeFileSync(browser, `#!/bin/sh\nexec "${process.execPath}" "${join(REPO, 'tools', 'clients', 'testing', 'browser.ts')}" "$@"\n`, { mode: 0o700 });
        const cases: ReadonlyArray<readonly [string, Ending | null, string]> = [
            ['the redirect\'s error of no registered code', { redirect: `TEST ${name}` }, 'the provider refused the sign-in: an error no RFC registers'],
            ['the redirect\'s registered error', { redirect: 'access_denied' }, 'the provider refused the sign-in: access_denied'],
            ['the token endpoint\'s error of no registered code', { token: `TEST_${name}` }, 'the provider answered an error: an error no RFC registers'],
            ['the token endpoint\'s registered error', { token: 'invalid_grant' }, 'the provider answered an error: invalid_grant'],
            ['a discovery refused', { discovery: 'failed' }, unfinished],
            ['a discovery of another media type', { discovery: 'text' }, unfinished],
            ['no provider', null, `${unfinished}: connect failed: ECONNREFUSED`],
            ['a person who interrupts it', { waiting: () => interrupt.abort() }, 'the sign-in was interrupted'],
        ];
        const step = CLIENT_PROBLEMS.restart_login!.nextStep;
        // The signal of the run a person interrupts: one a run, the runs one after the other.
        let interrupt = new AbortController();
        for (const [what, ending, detail] of cases) {
            const issuer = ending === null ? await closedOrigin() : await endingProvider(t, ending, name);
            const profile = ['profile', 'add', 'TEST', '--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', issuer, '--client-id', 'TEST', '--anchor', at.anchor, '--force'];
            assert.equal((await gb(at, profile)).status, 0, `${name}: ${what}: the profile naming the provider`);
            // Each format's run with a destination of its own, reserved before the sign-in and released once it is refused.
            const runs: Run[] = [];
            for (const format of ['json', 'text'] as const) {
                interrupt = new AbortController();
                runs.push(await gb({ ...at, env: { ...at.env, BROWSER: browser } }, ['--format', format, 'auth', 'login', '--out', join(at.work, '..', `${randomUUID()}.env`)],
                    async () => '', interrupt.signal));
            }
            const [json, text] = runs;
            assert.deepEqual([json!.json?.code, json!.status, json!.json?.detail, json!.json?.nextStep], ['restart_login', 3, detail, step], `${name}: ${what}`);
            assert.deepEqual([text!.status, lineOf(text!.out, 'code'), lineOf(text!.out, 'detail'), lineOf(text!.out, 'nextStep'), lineOf(text!.err, 'gb: next step'), lineOf(json!.err, 'gb: next step')],
                [3, 'restart_login', detail, step, step, step], `${name}: ${what}, in text and on the stderr`);
            for (const run of [json!, text!]) {
                for (const held of [name, issuer, new URL(issuer).host]) assert.ok(!`${run.out}${run.err}`.includes(held), `${name}: ${what} hands back ${held}: ${run.out}${run.err}`);
            }
        }
    }
});

/** node:fs's open, a file it makes kept at what umask 0277 leaves of the mode asked: a file system that keeps a mode of its own. */
function atItsOwnMode(path: unknown, flags: unknown, ...rest: unknown[]): number {
    const before = typeof flags === 'number' && (flags & fs.constants.O_CREAT) !== 0 ? process.umask(0o277) : null;
    try {
        return (OPEN as (...args: unknown[]) => number)(path, flags, ...rest);
    } finally {
        if (before !== null) process.umask(before);
    }
}

/** node:fs's own open, as the suite found it. */
const OPEN = fs.openSync;

/** What `call` throws while node:fs's `patched` calls answer in its own's place -- the CLI's among them, by the module's exports --, restored after. */
function thrownWith(patched: Readonly<Partial<Record<'openSync' | 'fchmodSync' | 'writeSync' | 'renameSync' | 'mkdtempSync', unknown>>>, call: () => unknown): unknown {
    const real = { openSync: fs.openSync, fchmodSync: fs.fchmodSync, writeSync: fs.writeSync, renameSync: fs.renameSync, mkdtempSync: fs.mkdtempSync };
    Object.assign(fs, patched);
    syncBuiltinESMExports();
    try {
        return thrownBy(call);
    } finally {
        Object.assign(fs, real);
        syncBuiltinESMExports();
    }
}

/** The words of the step of each cause of --out's file, held to it: a step says its own cause's and none of another's. */
const OUT_STEP_WORDS: Readonly<Record<string, RegExp>> = Object.freeze({
    out_refused: /a folder that exists/, out_unwritable: /may write/, out_mode_not_kept: /\bmode\b/, out_replaced: /another process/, out_unverified: /\bACLs\b/,
});

// @lesson -- red with --out's file named by its path where its folder went or became a loop since the CLI read it, or where its file
// system keeps no mode (apps/cli/src/store.ts, createdFromNothing and writtenAt0600), a looping folder refused as a file that exists, with
// an ACL's entry printed back or an account told as a group (folderProblem, whoseEntry), and with each cause of a write that does not
// make the secret's file -- its mode, the name taken from its reservation, a write the system refused, its ACL -- told to name a folder of
// the user's alone whose ACLs the system reads, one step for all (out_unverified).
test('@lesson --out\'s file refused by each cause with its own step, the step\'s words its cause\'s alone: its folder gone or a link that loops since the CLI read it, a folder the user may not write, a mode its file system does not keep or set, the name taken from its reservation, a write the system refused, an ACL left; an ACL entry of no form the CLI reads, and the account an entry names, by its kind: each by its place alone, never the path nor the entry, written in four scripts', (t) => {
    const open = fs.openSync;
    /** node:fs's open, `act` done first where it opens `out`: what another process does between the check of the folder and the open. */
    const openingAfter = (out: string, act: () => void) => (path: unknown, ...rest: unknown[]): number => {
        if (path === out) act();
        return (open as (...args: unknown[]) => number)(path, ...rest);
    };
    for (const name of SCRIPTS) {
        const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-out-')));
        chmodSync(dir, 0o700);
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        const refused = (what: string, error: unknown, code: string, detail: string) => {
            assert.ok(error instanceof GenesysBrainError, `${name}: ${what}: ${String(error)}`);
            assert.deepEqual([error.code, error.detail, error.nextStep], [code, detail, CLIENT_PROBLEMS[code]!.nextStep], `${name}: ${what}`);
            for (const [cause, words] of Object.entries(OUT_STEP_WORDS)) {
                assert.equal(words.test(String(error.nextStep)), cause === code, `${name}: ${what}: the step ${cause === code ? 'says' : 'never says'} ${cause}'s words: ${String(error.nextStep)}`);
            }
            assert.ok(!JSON.stringify(error.toProblem()).includes(name), `${name}: ${what} names no path`);
        };
        const failing = (code: string, syscall: string) => () => { throw Object.assign(new Error(`${code}: TEST ${name}`), { code, syscall }); };
        for (const platform of process.platform === 'darwin' ? ['darwin', 'linux'] : ['linux']) {
            const folder = (what: string) => {
                const at = join(dir, `${name} ${what} ${platform}`);
                mkdirSync(at, { mode: 0o700 });
                return at;
            };
            const gone = folder('gone');
            refused(`${platform}: its folder gone at the open`, thrownWith({ openSync: openingAfter(join(gone, 'key.env'), () => rmSync(gone, { recursive: true })) },
                () => reserveSecretFile(join(gone, 'key.env'), { cwd: dir, platform }).release()), 'out_refused', 'the folder of --out\'s file does not exist');
            const loop = folder('loop');
            const looped = () => {
                rmSync(loop, { recursive: true });
                symlinkSync(loop, loop);
            };
            refused(`${platform}: its folder a link that loops at the open`, thrownWith({ openSync: openingAfter(join(loop, 'key.env'), looped) },
                () => reserveSecretFile(join(loop, 'key.env'), { cwd: dir, platform }).release()), 'out_refused', 'the folder of --out\'s file or one above it is a link that loops');
            const kept = folder('mode');
            refused(`${platform}: a file system that keeps no mode`, thrownWith({ openSync: atItsOwnMode, fchmodSync: () => {} },
                () => reserveSecretFile(join(kept, 'key.env'), { cwd: dir, platform }).write('GB_API_KEY=TEST\n')), 'out_mode_not_kept', '--out\'s file: its file system keeps a mode of its own');
            assert.deepEqual(readdirSync(kept), [], `${name}, ${platform}: nothing of the secret left`);
            const unset = folder('unset');
            refused(`${platform}: a mode its file system does not set`, thrownWith({ fchmodSync: failing('EPERM', 'fchmod') },
                () => reserveSecretFile(join(unset, 'key.env'), { cwd: dir, platform }).write('GB_API_KEY=TEST\n')), 'out_mode_not_kept', '--out\'s file: its mode could not be set, EPERM');
            // The name another process took from the reservation once the request was made, and a reservation written already.
            const taken = folder('taken');
            const reservation = reserveSecretFile(join(taken, 'key.env'), { cwd: dir, platform });
            rmSync(reservation.path);
            writeFileSync(reservation.path, `TEST: ${name}\n`, { flag: 'wx', mode: 0o600 });
            refused(`${platform}: the name taken`, thrownBy(() => reservation.write('GB_API_KEY=TEST\n')), 'out_replaced', '--out\'s file: another process removed or replaced it');
            refused(`${platform}: a reservation written`, thrownBy(() => reservation.write('GB_API_KEY=TEST\n')), 'out_replaced', '--out\'s file: its reservation was written or released already');
            assert.equal(readFileSync(reservation.path, 'utf8'), `TEST: ${name}\n`, `${name}, ${platform}: the file there untouched`);
            // A folder the user may not write, and the secret's write the system refused: through the reservation, or at its name.
            if (process.getuid?.() !== 0) {
                const shut = folder('shut');
                chmodSync(shut, 0o500);
                refused(`${platform}: a folder the user may not write`, thrownBy(() => reserveSecretFile(join(shut, 'key.env'), { cwd: dir, platform })), 'out_unwritable',
                    '--out\'s file could not be created: EACCES');
                chmodSync(shut, 0o700);
            }
            const full = folder('full');
            refused(`${platform}: the secret's write refused`, thrownWith(platform === 'darwin' ? { renameSync: failing('ENOSPC', 'rename') } : { writeSync: failing('ENOSPC', 'write') },
                () => reserveSecretFile(join(full, 'key.env'), { cwd: dir, platform }).write('GB_API_KEY=TEST\n')), 'out_unwritable', '--out\'s file could not be written: ENOSPC');
            assert.deepEqual(readdirSync(full), [], `${name}, ${platform}: nothing of the secret left`);
            if (platform === 'darwin') {
                const staged = folder('staged');
                refused('darwin: the folder of the secret\'s own file refused', thrownWith({ mkdtempSync: failing('ENOSPC', 'mkdtemp') },
                    () => reserveSecretFile(join(staged, 'key.env'), { cwd: dir, platform }).write('GB_API_KEY=TEST\n')), 'out_unwritable', '--out\'s file could not be written: ENOSPC');
                assert.deepEqual(readdirSync(staged), [], `${name}: nothing of the secret left`);
            }
        }
        // An ACL left on the folder made for the secret on macOS, as ls lists it (a seam), the reservation made before.
        if (process.platform === 'darwin') {
            const held = reserveSecretFile(join(dir, `${name} acl.env`), { cwd: dir, platform: 'darwin' });
            const tools = t.mock.method(childProcess, 'spawnSync', ((command: string, args: string[]) => ({
                pid: 0, output: [], signal: null, status: 0, stderr: '',
                stdout: command === '/bin/ls' ? `1 drwx------+ 1 TEST TEST 0 Dec 1 00:00 ${args.at(-1)!}\n 0: group:TEST allow write\n` : '',
            })) as never);
            syncBuiltinESMExports();
            try {
                refused('darwin: an ACL left', thrownBy(() => held.write('GB_API_KEY=TEST\n')), 'out_unverified', 'the folder made for --out\'s file still carries an ACL');
            } finally {
                tools.mock.restore();
                syncBuiltinESMExports();
                held.release();
            }
        }
        // --out's folder as ls lists its ACL on macOS (a seam): an entry of no form the CLI reads -- a group whose name holds a space --,
        // an account ls names by its UUID where it resolves no name, another user, a group.
        for (const [entry, problem] of [
            [`group:${name} TEST allow add_file`, '--out\'s folder carries an ACL entry the CLI cannot read'],
            ['ABCDEFAB-CDEF-ABCD-EFAB-CDEFABCDEF01 allow add_file', '--out\'s folder lets an account write it, by its ACL'],
            [`user:${name} allow add_file`, '--out\'s folder lets another user write it, by its ACL'],
            [`group:${name} allow add_file`, '--out\'s folder lets a group write it, by its ACL'],
        ] as const) {
            const listed = t.mock.method(childProcess, 'spawnSync', ((command: string, args: string[]) => ({
                pid: 0, output: [], signal: null, status: 0, stderr: '',
                stdout: command === '/bin/ls' ? `1 drwx------+ 1 TEST TEST 0 Dec 1 00:00 ${args.at(-1)!}\n 0: ${entry}\n` : '',
            })) as never);
            syncBuiltinESMExports();
            try {
                assert.equal(folderProblem(dir, 'darwin'), problem, `${name}: ${entry}`);
            } finally {
                listed.mock.restore();
                syncBuiltinESMExports();
            }
        }
    }
});

// @lesson -- red with a file the CLI writes that does not write refused as internal, the operator's step, the failure by its system call
// (apps/cli/src/store.ts, writeStateFile; profile.ts, the certificates' lock; keysHere.ts, recordKeyIssued; commands/memories.ts, the
// plan's making): `gb init` and `gb profile add` on a folder the user may not write, a state file, the keys' record and a document's plan.
test('@lesson a file of the CLI\'s that does not write is refused by that cause, its step the folder made writable, in JSON and in text: named by its place among the CLI\'s folders and the system\'s code alone, never its path, written in four scripts; never internal', { skip: process.getuid?.() === 0 && 'root writes a folder at 0500' }, async (t) => {
    const project = projectIdOf('TEST');
    const space = spaceIdOf('TEST');
    const step = CLIENT_PROBLEMS.file_unwritable!.nextStep;
    assert.match(step, /\bfolder\b.*\bwrite\b/, 'the control: its step makes the folder writable');
    const key = { GB_API_KEY: `gbk_${'A'.repeat(43)}`, GB_CLIENT_KEY: await exportClientKey(await generateClientKey({ extractable: true })), GB_APP: `app_${'0'.repeat(24)}` };
    for (const name of SCRIPTS) {
        const at = await home(t, true);
        const named = join(at.work, '..', name);
        mkdirSync(named);
        const expect = async (what: string, run: ReturnType<typeof refusedAs>, detail: string) => {
            const said = await run;
            assert.deepEqual([said.code, said.status, said.detail, said.step], ['file_unwritable', 1, detail, step], `${name}: ${what}`);
            assert.ok(!said.runs.some((r) => `${r.out}${r.err}`.includes(name)), `${name}: ${what} names no path: ${said.runs[0]!.out}`);
        };
        // gb init on a working folder the user may not write, with no manifest there and with --force.
        const shut = join(named, 'work');
        mkdirSync(shut, { mode: 0o500 });
        for (const force of [[], ['--force']]) {
            await expect(`gb init ${force.join(' ')}`, refusedAs(at, ['init', '--project', project, ...force], {}, shut), 'genesysbrain.json in the working folder could not be written: EACCES');
        }
        // gb profile add with the CLI's configuration folder the user may not write.
        const config = join(named, 'config');
        mkdirSync(join(config, 'genesysbrain'), { recursive: true, mode: 0o700 });
        chmodSync(join(config, 'genesysbrain'), 0o500);
        await expect('gb profile add', refusedAs(at, ['profile', 'add', 'TEST', ...profileFlags(at.anchor)], { XDG_CONFIG_HOME: config }),
            'config.json in the CLI\'s configuration folder could not be written: EACCES');
        // A document's plan its folder does not take: refused before any request.
        const state = join(named, 'state');
        const document = join(named, 'document.json');
        writeFileSync(document, JSON.stringify({ pages: ['TEST page'] }));
        const plan = documentPlanPath(join(state, 'genesysbrain'), localSecret(join(state, 'genesysbrain', 'local.secret'), process.platform), {
            profile: 'TEST', writer: `app:${key.GB_APP}`, projectId: project, spaceId: space, bytes: readFileSync(document),
        });
        mkdirSync(join(plan, '..'), { recursive: true, mode: 0o500 });
        chmodSync(join(plan, '..'), 0o500);
        await expect('a document\'s plan', refusedAs(at, ['memories', 'ingest', '--project', project, '--space', space, '--document', document], { ...key, XDG_STATE_HOME: state }),
            `the document's plan, documents/${basename(plan)} in the CLI's state folder could not be written: EACCES`);
        // The state's other files, each by its writer, in a state folder the user may not write: the masker's certificates the CLI keeps, the
        // record of the keys issued here, and the local secret, by its own code.
        const places = { config: join(config, 'genesysbrain'), state: join(named, 'shut-state') };
        mkdirSync(places.state, { mode: 0o500 });
        const thrown = (call: () => unknown): GenesysBrainError => {
            const error = thrownBy(call);
            assert.ok(error instanceof GenesysBrainError, `${name}: ${String(error)}`);
            return error;
        };
        for (const [what, error, code, detail] of [
            ['the certificates kept', thrown(() => certificatesFile(places, 'TEST').save({ certificates: ['TEST'], rootRevocations: [] })), 'file_unwritable',
                'certificates-<profile>.json in the CLI\'s state folder could not be written: EACCES'],
            ['the keys\' record', thrown(() => recordKeyIssued(places, { keyId: `key_${name}`, profile: name, store: 'keychain', location: name })), 'file_unwritable',
                'keys-issued.jsonl in the CLI\'s state folder could not be written: EACCES'],
            ['the local secret', thrown(() => localSecret(join(places.state, 'local.secret'), process.platform)), 'local_secret_invalid', 'local.secret in the CLI\'s state folder: EACCES'],
        ] as const) {
            assert.deepEqual([error.code, error.detail, error.nextStep], [code, detail, CLIENT_PROBLEMS[code]!.nextStep], `${name}: ${what}`);
            assert.match(String(error.nextStep), /\bwrite\b/, `${name}: ${what}: its step makes the folder writable`);
            assert.ok(!JSON.stringify(error.toProblem()).includes(name), `${name}: ${what} names no path`);
        }
        // The local secret made on a file system that keeps a mode of its own, by its own code; a file's folder, and a lock's, the user may
        // not make.
        const kept = thrownWith({ openSync: atItsOwnMode, fchmodSync: () => {} }, () => localSecret(join(named, 'mode-state', 'local.secret'), process.platform));
        assert.ok(kept instanceof GenesysBrainError, `${name}: the local secret's mode: ${String(kept)}`);
        assert.deepEqual([kept.code, kept.detail], ['local_secret_invalid', 'local.secret in the CLI\'s state folder: its file system keeps a mode of its own'], `${name}: the local secret's mode`);
        const folderless = thrown(() => writeStateFile(join(places.state, 'TEST', 'TEST.json'), {}, unwritable('TEST.json in a folder')));
        assert.deepEqual([folderless.code, folderless.detail], ['file_unwritable', 'TEST.json in a folder could not be written: EACCES'], `${name}: a file's folder not made`);
        const lockless = thrown(() => certificatesFile({ config: places.config, state: join(places.state, 'TEST') }, 'TEST').save({ certificates: ['TEST'], rootRevocations: [] }));
        assert.deepEqual([lockless.code, lockless.detail], ['file_unwritable', 'certificates-<profile>.json in the CLI\'s state folder could not be written: EACCES'], `${name}: a lock's folder not made`);
        // What a dead run left that the system does not let go of stays there, a later run's to remove, the write it was beside made all the same.
        const left = join(named, 'left-state');
        const ended = childProcess.spawnSync(process.execPath, ['-e', '0']);
        const leftover = join(left, `local.secret.${ended.pid}.${'0'.repeat(12)}.next`);
        mkdirSync(join(leftover, 'held'), { recursive: true });
        writeFileSync(join(leftover, 'held', 'TEST'), 'TEST');
        chmodSync(join(leftover, 'held'), 0o500);
        assert.equal(localSecret(join(left, 'local.secret'), process.platform).length, 32, `${name}: the local secret made beside a leftover it cannot remove`);
        assert.ok(readdirSync(left).includes(basename(leftover)), `${name}: the leftover left`);
        chmodSync(join(leftover, 'held'), 0o700);
        for (const folder of [shut, join(config, 'genesysbrain'), join(plan, '..'), places.state]) chmodSync(folder, 0o700);
    }
});

/** What an async call throws, a refusal of the CLI's. */
async function thrownAsync(call: () => Promise<unknown>): Promise<GenesysBrainError> {
    const error = await call().then(() => null, (e: unknown) => e);
    assert.ok(error instanceof GenesysBrainError, String(error));
    return error;
}
