// The local MCP server, `gb mcp serve`, end to end (MCP 2026-07-28, basic/index,
// basic/transports/stdio, basic/versioning, server/discover, server/tools; the older revisions, 2024-11-05 to 2025-11-25,
// basic/lifecycle): the CLI as a process of its own on the clients' world
// (tools/clients/testing/world.ts), driven on its stdin one JSON-RPC message a line and read on its stdout as a host drives a stdio
// server, with nothing but what an agent's host gives it -- the environment and the keychain, or the credentials file where the
// suite has no keychain -- so that what passes here is what a host runs. A tool's refusal is the tool's result, where the model
// reads it. Time is the test's: every wait is for a message, an event or the process's end.

import { familyExits } from '../../packages/masker-wire/src/index.ts';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { OPENED_TOOL_NAMES } from '../../packages/masker-wire/src/tools.ts';
import { GenesysBrainError, MCP_KEEPS_SECONDS, MCP_PROTOCOL_VERSION, MCP_TOOLS, OPERATIONS, PROBLEMS, RELEASE, refusedHere, type GenesysBrain } from '../../packages/sdk/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { MCP_OLDER_REVISIONS, MCP_REVISIONS } from '../../packages/surface/src/mcp.ts';
import { MCP_REFUSALS, TOOL_REFUSALS } from '../../packages/surface/src/problems.ts';
import { NerTimedOut, type NerPort } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { ENVELOPE_LENGTH_BYTES, envelopeClass } from '../../packages/seal/src/envelopePlaintext.ts';
import { classesOf } from '../sealed/testing/steps.ts';
import {
    SECOND_PAGE, WORLDS, answerScript, heldAlike, namesOf, pageOf, pageValues, phaseOf, questionOf, sealedBytes, seeded, standing, surnameJudge, worldsEmbeddings,
    worldsRandom, worldsWorker, writtenPage, type Reading, type World,
} from '../sealed/testing/twoWorlds.ts';
import { clientsWorld, GB_ENTRY, REPO, type ClientsWorld } from './testing/world.ts';
import { answerWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';

/** What a reply asked in clear says where no level forbids a family: each family on request, the rows rendered and sealed for their reader. */
const CLEAR_RENDERED = Object.freeze({ requested: 'app_encrypted.v1', effective: 'app_encrypted.v1', families: familyExits({ forbidden: [], key: null, app: null, host: null }) });

const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;
const PROJECT = projectIdOf('TEST');
const SPACE = spaceIdOf('TEST');

test('@lesson a numeric id JSON reads as no finite number -- 1e400, Infinity -- is an invalid request answered with no id, never an id of null; a finite one answered with its own', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const lines = ['1e400', '-1e400', '12', '-7', '0.5'].map((id) => `{"jsonrpc":"2.0","id":${id},"method":"tools/list","params":${JSON.stringify({ _meta: meta })}}`);
    const written: string[] = [];
    await serveMcp({
        version: 'TEST', out: (s) => written.push(s), err: () => {}, signal: new AbortController().signal,
        lines: async function* () { yield* lines; }, client: async () => { throw new Error('TEST: no tool is called'); },
    });
    const answers = written.map((line) => JSON.parse(line) as { id?: unknown; result?: unknown; error?: { code: number } });
    assert.equal(answers.length, lines.length, 'one answer a request');
    for (const answer of answers.slice(0, 2)) {
        assert.equal(answer.error?.code, -32600, JSON.stringify(answer));
        assert.equal('id' in answer, false, `an id the server could not read is named by none: ${JSON.stringify(answer)}`);
    }
    // The controls: finite ids, a negative and a fraction among them, answered with their own.
    assert.deepEqual(answers.slice(2).map((answer) => [answer.id, answer.result !== undefined]), [[12, true], [-7, true], [0.5, true]]);
    assert.ok(written.every((line) => !line.includes('"id":null')), 'no answer names an id of null');
});

// @lesson -- red with the local MCP saying back what a host wrote (apps/cli/src/mcp/server.ts): a tool's name it does not hold, whole, any
// JSON value; a method it does not answer; the version a host asked, unbounded, in an error's data.
test('@lesson the local MCP names a tool it does not hold, an argument a tool does not take and a method it does not answer, each written in four scripts with a value, by its place alone, an argument\'s refusal with its cause\'s next step; a version it does not speak by those it does, an initialize\'s by the one it answers; neither its stdout nor its stderr keeps what was written', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const scripts = ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن'];
    const message = (id: string, method: string, params: Record<string, unknown>) => JSON.stringify({ jsonrpc: '2.0', id, method, params: { _meta: meta, ...params } });
    // Each request's id an answer names as sent: a number of the script's, never a name.
    const lines = scripts.flatMap((name, n) => [
        message(`tool-${n}`, 'tools/call', { name, arguments: { [name]: `${name}-TEST-value` } }),
        message(`argument-${n}`, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}`, [name]: `${name}-TEST-value` } }),
        message(`method-${n}`, `${name}/list`, {}),
        JSON.stringify({ jsonrpc: '2.0', id: `version-${n}`, method: 'tools/list', params: { _meta: { ...meta, 'io.modelcontextprotocol/protocolVersion': `${name}-TEST-value` } } }),
        JSON.stringify({ jsonrpc: '2.0', id: `initialize-${n}`, method: 'initialize', params: { protocolVersion: `${name}-TEST-value`, capabilities: {} } }),
    ]);
    const [out, err]: [string[], string[]] = [[], []];
    await serveMcp({
        version: 'TEST', out: (s) => out.push(s), err: (s) => err.push(s), signal: new AbortController().signal,
        lines: async function* () { yield* lines; }, client: async () => { throw new Error('TEST: no tool is called'); },
    });
    const answers = new Map(out.map((line) => JSON.parse(line) as { id: string; result?: { isError?: boolean; content: Array<{ text: string }> }; error?: unknown }).map((a) => [a.id, a]));
    for (const [n, name] of scripts.entries()) {
        assert.deepEqual(answers.get(`tool-${n}`)?.error, { code: -32602, message: MCP_REFUSALS.tool.message, data: { nextStep: MCP_REFUSALS.tool.nextStep } }, name);
        const argument = answers.get(`argument-${n}`)?.result;
        const said = JSON.parse(argument?.content[0]?.text ?? '{}') as { code?: string; detail?: string; nextStep?: string };
        assert.deepEqual([argument?.isError, said.code, said.detail, said.nextStep],
            [true, 'invalid_request', '$: the member at place 2, from 0, is not allowed', 'Call genesysbrain_get_job again with arguments its input schema holds, as tools/list gives it.'], name);
        assert.deepEqual(answers.get(`method-${n}`)?.error, { code: -32601, message: MCP_REFUSALS.method.message, data: { nextStep: MCP_REFUSALS.method.nextStep } }, name);
        assert.deepEqual((answers.get(`version-${n}`)?.error as { data?: unknown } | undefined)?.data, { supported: MCP_REVISIONS, requested: '', nextStep: MCP_REFUSALS.version.nextStep }, name);
        assert.equal((answers.get(`initialize-${n}`)?.result as { protocolVersion?: unknown } | undefined)?.protocolVersion, MCP_OLDER_REVISIONS[0], name);
    }
    assert.equal(answers.size, lines.length, 'one answer a request');
    const written = [...out, ...err].join('');
    assert.deepEqual(scripts.filter((name) => written.includes(name)), [], 'no answer and no diagnostic keeps a name or a value written');
});

// @lesson -- red with a -32022 of the local MCP whose data names not the version the request named (apps/cli/src/mcp/server.ts, the _meta's and
// an initialize's), which the revision's schema requires and a client reads its error by, or whose message names not every revision the server
// speaks (packages/surface/src/problems.ts, MCP_REFUSALS), the one thing some clients show.
test('@lesson every -32022 of the local MCP lists the versions it speaks, the newest first, and the one the request named, of a version\'s form, "" where it named none, in its message too where a version is refused; an older version belongs in an initialize, never in a _meta, and an initialize never beside a _meta that names 2026-07-28; a _meta naming no version is told the one it names here', async () => {
    const meta = (version: unknown) => ({ _meta: { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} } });
    const today = meta(MCP_PROTOCOL_VERSION);
    const asked: ReadonlyArray<readonly [string, string, Record<string, unknown>, string]> = [
        ['an older version', 'tools/list', meta('2025-11-25'), '2025-11-25'],
        ['a later version', 'server/discover', meta('2027-01-01'), '2027-01-01'],
        ['a text of no version\'s form', 'tools/list', meta('TEST-velmorande'), ''],
        ['an initialize of an older version', 'initialize', { ...today, protocolVersion: '2025-11-25', capabilities: {} }, '2025-11-25'],
        ['an initialize naming no version', 'initialize', { ...today, capabilities: {} }, ''],
        ['an initialize naming a number', 'initialize', { ...today, protocolVersion: 20251125, capabilities: {} }, ''],
    ];
    const out: string[] = [];
    const noVersion = JSON.stringify({ jsonrpc: '2.0', id: 'no-version', method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/clientCapabilities': {} } } });
    await serveMcp({
        version: 'TEST', out: (s) => out.push(s), err: () => {}, signal: new AbortController().signal,
        lines: async function* () { yield* asked.map(([, method, params], n) => JSON.stringify({ jsonrpc: '2.0', id: n, method, params })); yield noVersion; },
        client: async () => { throw new Error('TEST: no tool is called'); },
    });
    const errors = new Map(out.map((line) => JSON.parse(line) as { id: number | string; error: { code: number; message: string; data: Record<string, unknown> } }).map((a) => [a.id, a.error]));
    for (const [n, [what, method, , requested]] of asked.entries()) {
        const refusal = method === 'initialize' ? MCP_REFUSALS.initialize : MCP_REFUSALS.version;
        assert.deepEqual(errors.get(n), { code: -32022, message: refusal.message, data: { supported: MCP_REVISIONS, requested, nextStep: refusal.nextStep } }, what);
        assert.ok(errors.get(n)?.message.includes('2026-07-28'), `${what}: its message names the revision`);
    }
    assert.deepEqual(MCP_REVISIONS, ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'], 'the newest first, which a client takes the first it speaks of');
    for (const revision of MCP_REVISIONS) assert.ok(MCP_REFUSALS.version.message.includes(revision), `a version\'s refusal names ${revision}`);
    const named = errors.get('no-version');
    assert.deepEqual(named, { code: -32602, message: MCP_REFUSALS.meta.message, data: { supported: MCP_REVISIONS, nextStep: MCP_REFUSALS.meta.nextStep } }, 'a _meta naming no version');
    assert.ok(named?.message.includes('2026-07-28'), 'its message names the revision');
});

// @lesson -- red with a condition of versionRequested taken out (packages/surface/src/problems.ts) -- its type guard, the form's start
// or end anchor, its "" for anything else --: a -32022 saying back an array, a text of the host's or no member at all, where the
// revision's schema needs a string; or with the local MCP's read of a _meta past its check of a string (apps/cli/src/mcp/server.ts), an
// array there told a -32022 as a version it does not speak.
test('@lesson the local MCP says back "", a string, for a request of today\'s naming no string of a version\'s form: an initialize naming no version, or an array of one, which RegExp.test reads as that version; a version\'s form among other characters -- the array\'s JSON text, a character leading it, one trailing it --, by an initialize and by the _meta; 2025-06-18 said back as named by each; a _meta naming the array refused as naming no version', async () => {
    const meta = (version: unknown) => ({ _meta: { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} } });
    const named = (version: unknown) => ({ ...meta(MCP_PROTOCOL_VERSION), protocolVersion: version, capabilities: {} });
    // In this order, a defect of one condition is red first at its own case: the member absent, its type, the form inside a text, its
    // start, its end.
    const asked: ReadonlyArray<readonly [string, string, unknown, string]> = [
        ['an initialize whose params name no version', 'initialize', { ...meta(MCP_PROTOCOL_VERSION), capabilities: {} }, ''],
        ['an initialize naming an array of one version', 'initialize', named(['2026-07-28']), ''],
        ...['["2026-07-28"]', 'x2026-07-28', '2026-07-28x'].flatMap((text) => [
            [`an initialize naming ${text}`, 'initialize', named(text), ''],
            [`a _meta naming ${text}`, 'tools/list', meta(text), ''],
        ] as const),
        ['an initialize naming 2025-06-18', 'initialize', named('2025-06-18'), '2025-06-18'],
        ['a _meta naming 2025-06-18', 'tools/list', meta('2025-06-18'), '2025-06-18'],
    ];
    const out: string[] = [];
    const arrayed = JSON.stringify({ jsonrpc: '2.0', id: 'array', method: 'tools/list', params: meta(['2026-07-28']) });
    await serveMcp({
        version: 'TEST', out: (s) => out.push(s), err: () => {}, signal: new AbortController().signal,
        lines: async function* () { yield* asked.map(([, method, params], n) => JSON.stringify({ jsonrpc: '2.0', id: n, method, params })); yield arrayed; },
        client: async () => { throw new Error('TEST: no tool is called'); },
    });
    const errors = new Map(out.map((line) => JSON.parse(line) as { id: number | string; error: unknown }).map((a) => [a.id, a.error]));
    for (const [n, [what, method, , requested]] of asked.entries()) {
        const refusal = method === 'initialize' ? MCP_REFUSALS.initialize : MCP_REFUSALS.version;
        assert.deepEqual(errors.get(n), { code: -32022, message: refusal.message, data: { supported: MCP_REVISIONS, requested, nextStep: refusal.nextStep } }, `${what}: ${JSON.stringify(errors.get(n))}`);
    }
    const refused = errors.get('array');
    assert.deepEqual(refused, { code: -32602, message: MCP_REFUSALS.meta.message, data: { supported: MCP_REVISIONS, nextStep: MCP_REFUSALS.meta.nextStep } }, `a _meta naming an array of one version: ${JSON.stringify(refused)}`);
});

// @lesson -- red with `self` in the search's schema (packages/surface/src/schemas/content.ts): the local MCP's tool takes a name the asker
// wrote and seals it for the masker, which reads "my" as that name's tag.
test('@lesson the local MCP\'s genesysbrain_search refuses `self` by its input schema, isError invalid_request, before the SDK is called; the same call without it is made', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const args = { projectId: PROJECT, question: 'Where is my lease?', spaces: [SPACE] };
    const lines = [{ ...args, self: 'Merovia Vensel' }, args].map((a, i) => JSON.stringify({ jsonrpc: '2.0', id: `TEST-${i}`, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_search', arguments: a } }));
    const called: unknown[] = [];
    const written: string[] = [];
    let answered!: () => void;
    const both = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal,
        out: (line) => { written.push(line); if (written.length === lines.length) answered(); },
        lines: async function* () { yield* lines; await both; },
        client: async () => ({ call: async (_operationId: string, input: unknown) => { called.push(input); return { data: [], partial: false, presentation: { requested: 'masked', effective: 'masked' } }; } }) as unknown as GenesysBrain,
    });
    const results = new Map(written.map((line) => {
        const answer = JSON.parse(line) as { id: string; result: { isError?: boolean; content: Array<{ text: string }> } };
        return [answer.id, answer.result] as const;
    }));
    const refused = results.get('TEST-0');
    assert.deepEqual([refused?.isError, (JSON.parse(refused?.content[0]?.text ?? '{}') as { code?: string }).code], [true, 'invalid_request'], JSON.stringify(refused));
    assert.equal(results.get('TEST-1')?.isError, undefined, 'the control: the call without it');
    assert.deepEqual(called, [args], 'the SDK called once, for the control alone');
});

// @lesson -- red with the local server's refusal saying its operation's next step whatever its cause (apps/cli/src/mcp/server.ts,
// callTool): arguments off the tool's schema said to cite a write by its document, a call its credential refuses said to write in a key's
// spaces.
test('@lesson the local MCP\'s refusal says the next step of its cause: arguments its input schema or the client refuses, the tool called again by its input schema; another cause, the core\'s among them, its code\'s', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const thrown = new Map<string, GenesysBrainError>([
        ['TEST client', refusedHere('invalid_request', 'fix_request', 'An input off its declared schema', 'ingestMemory\'s content')],
        ['TEST credential', refusedHere('api_key_required', 'fix_request', 'The operation is an app\'s: its API key alone asks it', 'ingestMemory')],
        ['TEST core', new GenesysBrainError({ code: 'invalid_request', action: 'fix_request', retryable: false, status: 400, title: 'TEST' })],
    ]);
    const calls = [['genesysbrain_get_job', { projectId: PROJECT, jobId: 'job_TEST' }], ...[...thrown.keys()].map((content) => ['genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content }])] as const;
    const lines = calls.map(([name, args], i) => JSON.stringify({ jsonrpc: '2.0', id: `TEST-${i}`, method: 'tools/call', params: { _meta: meta, name, arguments: args } }));
    const written: string[] = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal,
        out: (line) => { written.push(line); if (written.length === lines.length) answered(); },
        lines: async function* () { yield* lines; await all; },
        client: async () => ({ call: async (_operationId: string, input: { content?: string }) => { throw thrown.get(String(input.content)); } }) as unknown as GenesysBrain,
    });
    const said = new Map(written.map((line) => {
        const answer = JSON.parse(line) as { id: string; result: { isError?: boolean; content: Array<{ text: string }> } };
        const problem = JSON.parse(answer.result.content[0]!.text) as { code: string; status: number | null; nextStep?: string };
        return [answer.id, [answer.result.isError, problem.code, problem.status, problem.nextStep]] as const;
    }));
    const again = (tool: string) => `Call ${tool} again with arguments its input schema holds, as tools/list gives it.`;
    assert.deepEqual([0, 1, 2, 3].map((i) => said.get(`TEST-${i}`)), [
        [true, 'invalid_request', null, again('genesysbrain_get_job')], [true, 'invalid_request', null, again('genesysbrain_ingest')],
        [true, 'api_key_required', null, PROBLEMS.api_key_required!.nextStep], [true, 'invalid_request', 400, PROBLEMS.invalid_request!.nextStep],
    ]);
    assert.ok(!written.some((line) => line.includes(String(OPERATIONS.getJob.nextStep)) || line.includes(String(OPERATIONS.ingestMemory.nextStep))), 'never the operation\'s step');
});

// @lesson -- red with the manifest left out of the local MCP's call (apps/cli/src/mcp/server.ts, callTool): a model has to write the project
// and the Spaces of the folder it works in, which the CLI's commands take from the manifest.
test('@lesson the local MCP takes the project and the Spaces of the working folder\'s manifest where a call names none, as the CLI\'s commands do: the call\'s own first, none without a manifest', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const [one, two, namedProject, namedSpace] = [spaceIdOf('TEST-one'), spaceIdOf('TEST-two'), projectIdOf('TEST-named'), spaceIdOf('TEST-named')];
    const manifest = { format: 'gb-manifest/1', project: PROJECT, app: 'app_TEST', spaces: [one, two] } as const;
    const serve = async (manifest_: typeof manifest | null, calls: ReadonlyArray<readonly [string, Record<string, unknown>]>) => {
        const called: Array<readonly [string, Record<string, unknown>]> = [];
        const written: string[] = [];
        let answered!: () => void;
        const all = new Promise<void>((resolve) => { answered = resolve; });
        await serveMcp({
            version: 'TEST', err: () => {}, signal: new AbortController().signal, manifest: manifest_,
            out: (line) => { written.push(line); if (written.length === calls.length) answered(); },
            lines: async function* () {
                yield* calls.map(([name, args], i) => JSON.stringify({ jsonrpc: '2.0', id: i, method: 'tools/call', params: { _meta: meta, name, arguments: args } }));
                await all;
            },
            client: async () => ({ call: async (operationId: string, input: Record<string, unknown>) => { called.push([operationId, input]); return {}; } }) as unknown as GenesysBrain,
        });
        return called;
    };
    const calls = [
        ['genesysbrain_search', { question: 'Where is my lease?' }], ['genesysbrain_spaces', {}], ['genesysbrain_ingest', { content: 'TEST' }],
        ['genesysbrain_search', { projectId: namedProject, question: 'Where is my lease?', spaces: [namedSpace] }],
    ] as const;
    const read = (await serve(manifest, calls)).map(([operationId, input]) => [operationId, input.projectId, input.spaceId, input.spaces]);
    assert.deepEqual(read, [
        ['search', PROJECT, undefined, [one, two]], ['listSpaces', PROJECT, undefined, undefined],
        ['ingestMemory', PROJECT, one, undefined], ['search', namedProject, undefined, [namedSpace]],
    ], 'the manifest\'s where the call names none, its first Space for a write, and the call\'s own first');
    // The control: no manifest, and the call is the model's alone.
    assert.deepEqual((await serve(null, calls.slice(0, 2))).map(([, input]) => input), [{ question: 'Where is my lease?' }, {}]);
    // Nothing the manifest gives is required of a local tool; a hosted tool, with no folder, requires what its path names.
    for (const tool of MCP_TOOLS) assert.ok(!((tool.inputSchema as { required?: string[] }).required ?? []).some((name) => ['projectId', 'spaceId', 'spaces'].includes(name)), tool.name);
});

// @lesson -- red with the local tool's input made of its sealed payload whole (packages/surface/src/declaration.ts, withheld): the zeros the
// SDK writes beside a mark become an argument a model writes, and a pad the SDK then refuses, or seals off its width.
test('@lesson genesysbrain_search takes a mark, the names its answer\'s model is shown in clear, on both MCPs, as the asker writes them; never the zeros the SDK writes beside it', async () => {
    const hosted = (JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'packages', 'surface', 'emitted', 'mcp.json'), 'utf8')) as {
        readonly tools: ReadonlyArray<{ readonly name: string; readonly inputSchema: { readonly properties: Readonly<Record<string, { readonly type?: string }>> } }>;
    }).tools.filter((tool) => tool.name === 'genesysbrain_search');
    const local = MCP_TOOLS.filter((tool) => tool.name === 'genesysbrain_search') as unknown as typeof hosted;
    assert.equal(hosted.length + local.length, 3, 'the local tool, and the hosted and local of the emission');
    for (const tool of [...hosted, ...local]) {
        assert.equal(tool.inputSchema.properties.clear?.type, 'array', 'the mark, a list of names');
        assert.equal(tool.inputSchema.properties.pad, undefined, 'no zeros of the SDK\'s');
    }
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const called: Array<Record<string, unknown>> = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, manifest: null, out: () => { answered(); },
        lines: async function* () {
            yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_search',
                arguments: { projectId: PROJECT, question: 'Where is my lease?', spaces: [spaceIdOf('TEST-one')], want: 'answer', clear: ['Halden, Inc.'] } } });
            await all;
        },
        client: async () => ({ call: async (_operationId: string, input: Record<string, unknown>) => { called.push(input); return {}; } }) as unknown as GenesysBrain,
    });
    assert.deepEqual(called.map((input) => input.clear), [['Halden, Inc.']], 'handed to the SDK as written');
});

/** A lowercase UUIDv4: the form of every key our code mints. */
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// @lesson -- red with the key, the memory id or a page's provenance taken from the tool's arguments (packages/surface/src/emission.ts,
// toolInput), with a pair minted at each call, one of the two kept alone, or an argument left out read as other than its default
// (apps/cli/src/mcp/server.ts, mintedFor): a model writes the ids the core keeps, or a retry whose answer was lost writes again.
test('@lesson the local genesysbrain_ingest takes no key, no memory id and no page\'s provenance, refused by its schema before the SDK; the server mints the pair, a lowercase UUIDv4 and a client\'s memory id, and keeps it for the call\'s arguments MCP_KEEPS_SECONDS: the same call asked again the same pair, its default spelt out the same, another content, the other publication or the time gone another; the views say which tool is idempotent, and why', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    let clock = 1_000_000;
    const called: Array<Record<string, unknown>> = [];
    const written: string[] = [];
    const calls: Array<Record<string, unknown> | 'tick'> = [
        { content: 'TEST', idempotencyKey: randomUUID() }, { content: 'TEST', memoryId: `0${'a'.repeat(31)}` },
        { content: 'TEST', provenance: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '1', docType: 'pdf' } },
        { content: 'TEST one' }, { content: 'TEST one' }, { content: 'TEST one', publishToSpace: false }, { content: 'TEST one', publishToSpace: true },
        { content: 'TEST two' }, 'tick', { content: 'TEST one' },
    ];
    const asked = calls.filter((c) => c !== 'tick').length;
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    let wrote = 0;
    let next!: () => void;
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, now: () => clock,
        manifest: { format: 'gb-manifest/1', project: PROJECT, spaces: [SPACE] },
        out: (line) => { written.push(line); wrote += 1; next?.(); if (wrote === asked) answered(); },
        lines: async function* () {
            let id = 0;
            for (const c of calls) {
                if (c === 'tick') { clock += MCP_KEEPS_SECONDS * 1000; continue; }
                const waited = new Promise<void>((resolve) => { next = resolve; });
                yield JSON.stringify({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_ingest', arguments: c } });
                await waited;
            }
            await all;
        },
        client: async () => ({ call: async (_operationId: string, input: Record<string, unknown>) => { called.push(input); return {}; } }) as unknown as GenesysBrain,
    });
    const results = written.map((line) => (JSON.parse(line) as { result: { isError?: boolean; content: Array<{ text: string }> } }).result);
    for (const result of results.slice(0, 3)) assert.deepEqual([result.isError, (JSON.parse(result.content[0]!.text) as { code: string }).code], [true, 'invalid_request']);
    assert.equal(called.length, 6, 'the SDK called for the six calls the schema takes, none of the three it refuses');
    const pairs = called.map((input) => [input.idempotencyKey, input.memoryId] as const);
    for (const [key, id] of pairs) {
        assert.match(String(key), UUID_V4);
        assert.match(String(id), /^[0-7][a-f0-9]{31}$/);
    }
    assert.deepEqual(pairs[1], pairs[0], 'the same call asked again: the same pair, key and memory id together');
    assert.deepEqual(pairs[2], pairs[0], 'publishToSpace false, its default spelt out: the same call, the same pair');
    for (const [at, what] of [[3, 'the other publication'], [4, 'another content'], [5, 'the time gone']] as const) {
        assert.notEqual(pairs[at]![0], pairs[0]![0], `${what}: another key`);
        assert.notEqual(pairs[at]![1], pairs[0]![1], `${what}: and another memory id`);
    }
    assert.deepEqual(called.map((input) => [input.projectId, input.spaceId]), Array(6).fill([PROJECT, SPACE]), 'the manifest\'s');
    // What each server says: its ingest idempotent within that time, each saying how.
    const view = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'), 'utf8')) as { tools: Array<{ server: string; name: string; description: string; annotations: { idempotentHint?: boolean } }> };
    const ingest = (server: string) => view.tools.find((tool) => tool.server === server && tool.name === 'genesysbrain_ingest')!;
    assert.deepEqual([ingest('local').annotations.idempotentHint, ingest('hosted').annotations.idempotentHint], [true, true]);
    assert.match(ingest('local').description, new RegExp(`keeps them for the call's arguments ${MCP_KEEPS_SECONDS} seconds`));
    assert.match(ingest('hosted').description, new RegExp(`the same call asked again by the same caller within ${MCP_KEEPS_SECONDS} seconds of the first, its answer lost, is the same operation`));
    // The publication as each server reads it: no key the model holds, the other choice another write.
    for (const server of ['local', 'hosted']) {
        const publication = String((ingest(server) as unknown as { inputSchema: { properties: { publishToSpace: { description: string } } } }).inputSchema.properties.publishToSpace.description);
        assert.ok(!/Idempotency-Key/.test(publication) && /The call with the other choice is another write/.test(publication), `${server}: ${publication}`);
    }
});

// @lesson -- red with the step left out of the answer to a call given an earlier one's job, or written in its structured content too, which a program of 1.0.0 reads
// (apps/cli/src/mcp/server.ts, callTool); or with a call told of another before it where the job it is given is of a try of its own.
test('@lesson the local genesysbrain_ingest, answered with the job of the same call made before it, says in its text what to do once that job has ended, by how it ended, and when the same call is another write; nothing while it waits or runs, of a state this release does not know, or where a try of its own made the job; its structured content the answer alone', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const stepOf = (ended: string) => `This job is an earlier call's, the same as this one: it ${ended}. Look for the memory with genesysbrain_search; to write it again, call genesysbrain_ingest 5 minutes after that call.`;
    const cases: ReadonlyArray<readonly [string, string, string | undefined]> = [
        ['TEST one', 'succeeded', undefined], ['TEST one', 'queued', undefined], ['TEST one', 'running', undefined], ['TEST one', 'postponed', undefined],
        ['TEST one', 'succeeded', stepOf('succeeded, and its memory may have been deleted since')], ['TEST one', 'failed', stepOf('failed')], ['TEST one', 'refused', stepOf('was refused')],
        ['TEST one', 'abandoned', stepOf('was abandoned')], ['TEST two', 'failed', undefined],
    ];
    const written: string[] = [];
    let next!: () => void;
    let at = 0;
    const answerOf = (state: string) => ({ status: 'Accepted', jobId: `job_${'1'.repeat(32)}`, state, repeated: true });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, now: () => 1_000_000, manifest: { format: 'gb-manifest/1', project: PROJECT, spaces: [SPACE] },
        out: (line) => { written.push(line); next(); },
        lines: async function* () {
            for (const [id, [content]] of cases.entries()) {
                const answered = new Promise<void>((resolve) => { next = resolve; });
                yield JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_ingest', arguments: { content } } });
                await answered;
            }
        },
        client: async () => ({ call: async () => answerOf(cases[at++]![1]) }) as unknown as GenesysBrain,
    });
    const results = written.map((line) => (JSON.parse(line) as { result: { isError?: boolean; content: Array<{ text: string }>; structuredContent: unknown } }).result);
    for (const [n, [content, state, step]] of cases.entries()) {
        const { isError, content: said, structuredContent } = results[n]!;
        assert.deepEqual([isError, structuredContent, said.length, JSON.parse(said[0]!.text)], [undefined, answerOf(state), 1, { ...answerOf(state), ...(step === undefined ? {} : { nextStep: step }) }], `${n}: ${content}, ${state}`);
    }
});

// @lesson -- red with replaces withheld from the local ingest's schema, or dropped on its way to the SDK (apps/cli/src/mcp/server.ts, callTool),
// or with the tools' help silent on it: a model's change or correction written as a memory that replaces none.
test('@lesson the local genesysbrain_ingest hands replaces to the SDK as given, and refuses one of no form by its schema before the SDK; both tools\' help say a memory\'s history lives across memories and what a write under its id loses', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const replaces = { document: `doc_${'a'.repeat(32)}`, because: 'wrong' };
    const calls = [{ content: 'TEST one', replaces }, { content: 'TEST two', replaces: { ...replaces, document: 'TEST' } }];
    const called: Array<Record<string, unknown>> = [];
    const written: string[] = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, now: () => 1_000_000,
        manifest: { format: 'gb-manifest/1', project: PROJECT, spaces: [SPACE] },
        out: (line) => { written.push(line); if (written.length === calls.length) answered(); },
        lines: async function* () {
            for (const [id, c] of calls.entries()) yield JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_ingest', arguments: c } });
            await all;
        },
        client: async () => ({ call: async (_operationId: string, input: Record<string, unknown>) => { called.push(input); return {}; } }) as unknown as GenesysBrain,
    });
    assert.deepEqual(called.map((input) => input.replaces), [replaces], 'the first call\'s, as given; the second refused before the SDK');
    const refused = (JSON.parse(written[1]!) as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
    assert.deepEqual([refused.isError, (JSON.parse(refused.content[0]!.text) as { code: string }).code], [true, 'invalid_request']);
    const view = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'), 'utf8')) as { tools: Array<{ server: string; name: string; description: string }> };
    for (const server of ['local', 'hosted']) {
        const said = view.tools.find((tool) => tool.server === server && tool.name === 'genesysbrain_ingest')!.description;
        assert.ok(said.includes('history lives across memories') && said.includes('loses its past') && said.includes('replaces'), `${server}: ${said}`);
    }
});

/** What every request of 2026-07-28 carries in its `_meta`: its protocol version and the client's capabilities. */
const META = Object.freeze({
    'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION,
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/clientInfo': { name: 'TEST-mcp-suite', version: '1' },
});

type RpcError = { readonly code: number; readonly message: string; readonly data?: unknown };
type Rpc = { readonly jsonrpc?: unknown; readonly id?: unknown; readonly method?: unknown; readonly result?: Record<string, unknown>; readonly error?: RpcError };

/** The raw text of the id an answer's line names, or null for none: read as a host may read it, off the line, never through a double. */
const rawIdOf = (line: string): string | null => /^\{"jsonrpc":"2\.0","id":((?:"(?:[^"\\]|\\.)*")|[^,}]+)[,}]/.exec(line)?.[1] ?? null;

test('@lesson a finite numeric id a double cannot hold -- past 2^53, below the smallest double, or spelt otherwise -- is answered with its own, as it was sent; a cancellation names its own request', async () => {
    const request = (id: string, method = 'tools/list', params: Record<string, unknown> = {}) => `{"jsonrpc":"2.0","id":${id},"method":"${method}","params":${JSON.stringify({ _meta: META, ...params })}}`;
    const answered = async (ids: readonly string[]): Promise<Array<string | null>> => {
        const written: string[] = [];
        await serveMcp({
            version: 'TEST', out: (s) => written.push(s), err: () => {}, signal: new AbortController().signal,
            lines: async function* () { yield* ids.map((id) => request(id)); }, client: async () => { throw new Error('TEST: no credential'); },
        });
        assert.equal(written.length, ids.length, 'one answer a request');
        return written.map(rawIdOf);
    };
    // The controls: ids a double holds, answered with their own; 1e400, no finite number, refused with none, in whatever order they are answered.
    const controls = ['12', '-7', '0.5', '"TEST-id"'];
    assert.deepEqual(new Set(await answered([...controls, '1e400'])), new Set([...controls, null]));
    // A double holds none of these as written: JSON-RPC answers with the request's own id, the same value, as the host wrote it.
    const ids = ['9007199254740993', '18446744073709551615', '1e-400', '-0', '1.0', '1E2'];
    const own = await answered(ids);
    // Two calls in flight whose ids one double holds, and the host cancels the first: the first is stopped, never the second.
    const signals = new Map<string, AbortSignal>();
    let started!: () => void;
    const both = new Promise<void>((resolveBoth) => { started = resolveBoth; });
    // Each call counts once it is in flight, or once it is answered without ever being so -- a server that refuses it at once --, so that
    // the cancellation is sent either way and the lesson ends red, never waiting on a call that never came.
    let settled = 0;
    const settle = () => { settled += 1; if (settled === 2) started(); };
    const seen: Record<string, boolean> = {};
    // Each call held until its signal aborts, or until the suite lets it go once it read what the cancellation stopped: a call no signal
    // reaches -- the one whose controller another's took the place of -- never holds the server past the suite's end.
    const releases: Array<() => void> = [];
    const holding = {
        call: (_operation: unknown, input: { readonly jobId: string }, options: { readonly signal: AbortSignal }) => new Promise((_resolve, reject) => {
            const stop = () => reject(new Error('TEST: cancelled'));
            releases.push(stop);
            signals.set(input.jobId, options.signal);
            settle();
            options.signal.addEventListener('abort', stop, { once: true });
        }),
    } as unknown as GenesysBrain;
    const call = (id: string, jobId: string) => request(id, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: projectIdOf('demo'), jobId } });
    await serveMcp({
        version: 'TEST', out: (line) => { if (signals.size < 2 && /^\{"jsonrpc":"2\.0","id":900719925474099[23][,}]/.test(line)) settle(); },
        err: () => {}, signal: new AbortController().signal, client: async () => holding,
        lines: async function* () {
            yield call('9007199254740993', `job_${'1'.repeat(32)}`);
            yield call('9007199254740992', `job_${'2'.repeat(32)}`);
            await both;
            yield '{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":9007199254740993}}';
            // The cancellation read: what it stopped, before the stdin's end stops the rest.
            for (const [jobId, signal] of signals) seen[jobId.slice(4, 5)] = signal.aborted;
            for (const release of releases) release();
        },
    });
    assert.deepEqual({ answered: own, cancelled: seen }, { answered: ids, cancelled: { 1: true, 2: false } }, 'each answered with its own id, as it was sent; a cancellation stops the request it names, and that one alone');
});

test('@lesson every error answer names its request by the id as it was sent -- no jsonrpc, no method, initialize, a _meta that does not hold, an unknown method, a failure of the server\'s own', async () => {
    // The lesson above, of a finite id a double cannot hold, holds the success's answer and the cancellation alone: an error answer
    // naming the request by its double instead is red in this one alone.
    const id = '9007199254740993';
    const tools = (method: string, params: Record<string, unknown> = { _meta: META }) => `{"jsonrpc":"2.0","id":${id},"method":"${method}","params":${JSON.stringify(params)}}`;
    const lines = [
        `{"id":${id},"method":"tools/list","params":${JSON.stringify({ _meta: META })}}`,
        `{"jsonrpc":"2.0","id":${id}}`,
        tools('initialize', {}),
        tools('tools/list', {}),
        tools('TEST/unknown'),
        tools('tools/call', { _meta: META, name: 'genesysbrain_get_job', arguments: { projectId: projectIdOf('demo'), jobId: `job_${'1'.repeat(32)}` } }),
    ];
    const written: string[] = [];
    await serveMcp({
        version: 'TEST', out: (line) => written.push(line), err: () => {}, signal: new AbortController().signal,
        lines: async function* () { yield* lines; }, client: async () => { throw new Error('TEST: a failure of the server\'s own'); },
    });
    assert.deepEqual(written.map((line) => [rawIdOf(line), 'error' in (JSON.parse(line) as Rpc)]), lines.map(() => [id, true]), 'each an error answer, its request\'s id as it was sent');
});

/** `signal`'s abort, waited for. */
const aborted = (signal: AbortSignal): Promise<void> => new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
});

/** A call held at the masker's model: its signal, and `goOn`, which has the double answer it. */
type Held = { readonly signal: AbortSignal; readonly goOn: () => void };

/**
 * The masker's model: the NER double's, except for the call the test asks to hold, which is kept in flight until its signal
 * aborts, or the test has it go on, or the suite releases it at its end. `holdNext` resolves with that call once the masker
 * asked it: the call is then in flight, and the test knows it by an event, never by a wait.
 */
function holdingNer(): NerPort & { holdNext(): Promise<Held>; release(): void } {
    const double = nerDouble();
    let reached: ((held: Held) => void) | null = null;
    const releases: Array<() => void> = [];
    return {
        identity: double.identity,
        maxChars: double.maxChars,
        detect(texts, signal) {
            if (reached === null) return double.detect(texts, signal);
            const tell = reached;
            reached = null;
            return new Promise((resolve, reject) => {
                const stop = () => reject(new NerTimedOut());
                releases.push(stop);
                if (signal.aborted) stop();
                else signal.addEventListener('abort', stop, { once: true });
                tell({ signal, goOn: () => resolve(double.detect(texts, signal)) });
            });
        },
        holdNext: () => new Promise((resolve) => { reached = resolve; }),
        release: () => { for (const stop of releases.splice(0)) stop(); },
    };
}

/** The server's process: its stdin written a line a message, every line of its stdout kept and parsed, the answers by their id. */
type McpProcess = {
    /** A line written to the stdin as it is: a message, or what is no message. */
    write(line: string): void;
    /** A request sent, and its answer: the message whose id is the request's. */
    request(id: string | number, method: string, params?: Record<string, unknown>): Promise<Rpc>;
    /** The next message the server wrote with no id: the answer to what it could not read an id from. */
    nextWithoutId(): Promise<Rpc>;
    /** The answer to `id`, once it came. */
    answer(id: string | number): Promise<Rpc>;
    /** The stdin closed, and the process's end. */
    close(): Promise<{ readonly code: number | null; readonly signal: string | null }>;
    readonly stdout: () => string;
    readonly stderr: () => string;
};

function mcpProcess(t: TestContext, world: ClientsWorld, env: Readonly<Record<string, string | null>>): McpProcess {
    const child = spawn(process.execPath, [GB_ENTRY, 'mcp', 'serve'], { cwd: world.workdir, env: world.env(env) });
    t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
    let stdout = '';
    let stderr = '';
    let partial = '';
    const answers = new Map<string, Rpc>();
    const waiting = new Map<string, (message: Rpc) => void>();
    const idless: Rpc[] = [];
    const idlessWaiting: Array<(message: Rpc) => void> = [];
    const keyOf = (id: unknown) => JSON.stringify(id);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
        partial += chunk;
        for (let end = partial.indexOf('\n'); end >= 0; end = partial.indexOf('\n')) {
            const line = partial.slice(0, end);
            partial = partial.slice(end + 1);
            let message: Rpc;
            try {
                message = JSON.parse(line) as Rpc;
            } catch {
                continue; // Kept in stdout, which the run's end holds to MCP alone.
            }
            if (message.id === undefined || message.id === null) {
                const next = idlessWaiting.shift();
                if (next === undefined) idless.push(message);
                else next(message);
                continue;
            }
            const key = keyOf(message.id);
            answers.set(key, message);
            waiting.get(key)?.(message);
            waiting.delete(key);
        }
    });
    child.stderr.on('data', (chunk: string) => { stderr += chunk; });
    const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
        child.on('close', (code, signal) => resolve({ code, signal }));
    });
    const answer = (id: string | number) => new Promise<Rpc>((resolve) => {
        const known = answers.get(keyOf(id));
        if (known !== undefined) resolve(known);
        else waiting.set(keyOf(id), resolve);
    });
    const write = (line: string) => { child.stdin.write(`${line}\n`); };
    return {
        write,
        answer,
        request(id, method, params = { _meta: META }) {
            const answered = answer(id);
            write(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
            return answered;
        },
        nextWithoutId: () => new Promise<Rpc>((resolve) => {
            const known = idless.shift();
            if (known !== undefined) resolve(known);
            else idlessWaiting.push(resolve);
        }),
        close() {
            child.stdin.end();
            return exited;
        },
        stdout: () => stdout,
        stderr: () => stderr,
    };
}

/** A tool's call, its arguments and the request's `_meta`. */
const call = (name: string, args: Readonly<Record<string, unknown>>) => ({ name, arguments: args, _meta: META });

/** The text of a tool's result read as the JSON it carries. */
function textJson(result: Record<string, unknown> | undefined): Record<string, unknown> {
    const content = (result?.content ?? []) as ReadonlyArray<{ readonly type: string; readonly text: string }>;
    assert.equal(content.length, 1, JSON.stringify(result));
    assert.equal(content[0]!.type, 'text');
    return JSON.parse(content[0]!.text) as Record<string, unknown>;
}

/** The secret the CLI keeps for the manifest's key, read back where it was put: the keychain's item, or the file of --out. */
function keyReadBack(world: ClientsWorld, account: string, file: string | null): { readonly bearer: string; readonly clientKey: string } {
    if (file !== null) {
        const values = Object.fromEntries(readFileSync(file, 'utf8').split('\n').map((line) => /^([A-Z_]+)=(.*)$/.exec(line)).filter((m) => m !== null).map((m) => [m[1]!, m[2]!]));
        return { bearer: values.GB_API_KEY!, clientKey: values.GB_CLIENT_KEY! };
    }
    const read = spawnSync('security', ['find-generic-password', '-a', account, '-s', 'genesysbrain', '-w', world.keychain!], { encoding: 'utf8' });
    assert.equal(read.status, 0, read.stderr);
    const credential = JSON.parse(Buffer.from(read.stdout.trim(), 'base64url').toString('utf8')) as { readonly bearer: string; readonly clientKey: string };
    return { bearer: credential.bearer, clientKey: credential.clientKey };
}

test('the local MCP server: its tools the view\'s, an ingest sealed and its job read back, refusals as results, protocol errors, a cancellation, MCP alone on its stdout and no secret', { timeout: 120_000 }, async (t) => {
    const ner = holdingNer();
    t.after(() => ner.release());
    const world = await clientsWorld(t, { ner });
    const gb = async (args: readonly string[]) => {
        const run = await world.gb(args);
        assert.equal(run.status, 0, `gb ${args.join(' ')}: ${run.stdout}${run.stderr}`);
        return JSON.parse(run.stdout) as Record<string, unknown>;
    };
    // The person's part, as the scenario has it: the profile, then each administration's write under gb --admin, the first of which
    // signs the person in through the browser; the folder's manifest; and the agent's key, stored where the CLI keeps it.
    await gb(world.profileArgs());
    const projectId = String((await gb(['--admin', 'projects', 'create', 'TEST-project'])).projectId);
    const otherProjectId = String((await gb(['--admin', 'projects', 'create', 'TEST-other'])).projectId);
    const spaceId = String((await gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId])).spaceId);
    const appId = String((await gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId])).appId);
    await gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]);
    const file = world.keychain === null ? join(world.home, 'agent.credentials') : null;
    const issued = await gb(['--admin', 'keys', 'create', '--operations', 'ingest,search', ...(file === null ? [] : ['--out', file])]);
    assert.equal(issued.appId, appId);
    const secret = keyReadBack(world, `default/key/${projectId}/${appId}`, file);
    assert.match(secret.bearer, SECRET_FORMS, 'the key read back is the secret the suite looks for');

    const worker = await world.worker(t);
    const mcp = mcpProcess(t, world, file === null ? {} : { GB_CREDENTIALS: file });

    await t.test('server/discover: every revision it speaks, the newest first, the tools capability, the server named', async () => {
        const discovered = await mcp.request('discover', 'server/discover');
        assert.equal(discovered.jsonrpc, '2.0');
        assert.equal(discovered.error, undefined, JSON.stringify(discovered));
        const result = discovered.result!;
        assert.equal(result.resultType, 'complete');
        assert.deepEqual(result.supportedVersions, MCP_REVISIONS);
        assert.deepEqual(result.capabilities, { tools: {} });
        assert.equal(typeof result.ttlMs, 'number');
        assert.ok(result.cacheScope === 'public' || result.cacheScope === 'private');
        const info = (result._meta as Record<string, { name: string; version: string }>)['io.modelcontextprotocol/serverInfo'];
        assert.equal(info?.name, 'genesysbrain');
        assert.equal(info?.version, RELEASE, 'the release, the server\'s own');
    });

    await t.test('tools/list: the table\'s tools, each the MCP view\'s local tool of a built operation, its name, description, schemas and annotations', async () => {
        const listed = await mcp.request('list', 'tools/list');
        const tools = listed.result?.tools as readonly Record<string, unknown>[];
        assert.equal(listed.result?.resultType, 'complete');
        const definition = (tool: { readonly name: string; readonly description: string; readonly inputSchema: unknown; readonly outputSchema: unknown; readonly annotations: unknown }) => ({
            name: tool.name, description: tool.description, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema, annotations: tool.annotations,
        });
        assert.deepEqual(tools, MCP_TOOLS.map(definition));
        // The view itself, read apart from the table: its local tools whose every operation the core serves.
        const view = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'), 'utf8')) as {
            readonly tools: ReadonlyArray<{ readonly server: string; readonly name: string; readonly description: string; readonly inputSchema: unknown; readonly outputSchema: unknown; readonly annotations: unknown; readonly operations: ReadonlyArray<{ readonly operationId: string }> }>;
        };
        const built = view.tools.filter((tool) => tool.server === 'local' && tool.operations.every((o) => Object.hasOwn(OPERATIONS, o.operationId)));
        assert.deepEqual(tools, [...built].sort((a, b) => (a.name < b.name ? -1 : 1)).map(definition));
        assert.deepEqual(tools.map((tool) => tool.name), ['genesysbrain_changes', 'genesysbrain_get_job', 'genesysbrain_ingest', 'genesysbrain_search', 'genesysbrain_spaces', 'genesysbrain_types',
            ...OPENED_TOOL_NAMES.map((name) => `genesysbrain_${name}`)].sort(), 'the six of the built operations, the catalog\'s list among them, and the opened tools, the positive control');
        for (const tool of tools) assert.equal((tool.inputSchema as { type?: string }).type, 'object', `${String(tool.name)}: MCP's input schema is an object's`);
    });

    let jobId = '';
    // @lesson -- red with the local MCP's door default taken out (apps/cli/src/mcp/server.ts, MCP_WRITING): its write enqueued as an
    // uploaded document, where the agent that calls the tool says it.
    await t.test('@lesson tools/call genesysbrain_ingest: sealed through the real core and the masker, its structured content the 202\'s JobAccepted and its text the same JSON, its job a statement said by the agent that calls it', async () => {
        const masked = world.calls.mask;
        // The project and the Space the folder's manifest's: the model writes neither.
        const called = await mcp.request('ingest', 'tools/call', call('genesysbrain_ingest', { content: 'Met Ada Lovelace in London about the TEST engine.' }));
        const result = called.result!;
        assert.equal(called.error, undefined, JSON.stringify(called));
        assert.equal(result.resultType, 'complete');
        assert.notEqual(result.isError, true, JSON.stringify(result));
        const accepted = result.structuredContent as Record<string, unknown>;
        assert.equal(accepted.status, 'Accepted');
        assert.equal(accepted.repeated, false);
        assert.match(String(accepted.jobId), /^job_[a-f0-9]{32}$/);
        assert.deepEqual(textJson(result), accepted, 'the text is the structured content serialized');
        const tool = MCP_TOOLS.find((t) => t.name === 'genesysbrain_ingest')!;
        assert.deepEqual(validate(accepted as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], 'it holds the tool\'s output schema');
        assert.equal(world.calls.mask, masked + 1, 'the masker unsealed and masked it: the envelope was sealed to its key');
        const answered = world.h.answered.filter((a) => a.method === 'POST' && a.status === 202);
        assert.equal(answered.length, 1, JSON.stringify(world.h.answered.map((a) => [a.method, a.path, a.status])));
        assert.equal(answered[0]!.outcome?.jobId, accepted.jobId, 'the job of the 202 the core answered');
        const [job] = await world.h.scratch.sql<Array<{ speaker: string; source: string }>>`SELECT speaker, source FROM core.ingest_jobs WHERE job_id = ${String(accepted.jobId)}`;
        assert.deepEqual([job?.speaker, job?.source], ['agent', 'said'], 'its door\'s writing: a statement said by the agent that calls it');
        jobId = String(accepted.jobId);
    });

    await t.test('tools/call genesysbrain_get_job: the job the ingest answered, once the worker ended it; with fields "state", its id and state alone', async () => {
        await worker.ended(1);
        const whole = await mcp.request('job', 'tools/call', call('genesysbrain_get_job', { projectId, jobId }));
        const job = whole.result?.structuredContent as Record<string, unknown>;
        assert.notEqual(whole.result?.isError, true, JSON.stringify(whole));
        assert.equal(job.jobId, jobId);
        assert.equal(job.state, 'succeeded');
        assert.deepEqual(textJson(whole.result), job);
        const tool = MCP_TOOLS.find((t) => t.name === 'genesysbrain_get_job')!;
        assert.deepEqual(validate(job as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), []);
        const state = await mcp.request('job-state', 'tools/call', call('genesysbrain_get_job', { projectId, jobId, fields: 'state' }));
        assert.deepEqual(state.result?.structuredContent, { jobId, state: 'succeeded' });
        assert.deepEqual(textJson(state.result), { jobId, state: 'succeeded' });
        // A field off the job's closed list: refused before the request, its issue named.
        const answered = world.h.answered.length;
        const off = await mcp.request('job-off', 'tools/call', call('genesysbrain_get_job', { projectId, jobId, fields: 'body' }));
        assert.equal(off.result?.isError, true, JSON.stringify(off));
        assert.deepEqual([textJson(off.result).code, textJson(off.result).issues], ['invalid_request', [{ in: 'query', name: 'fields', code: 'unknown_field' }]]);
        assert.equal(world.h.answered.length, answered, 'no request');
    });

    // @lesson -- red with the list's Spaces silent on their project's release (services/core/src/http/spacesRoute.ts, readableAnswer;
    // packages/surface/src/schemas/projects.ts, ReadableSpace): the local MCP's model and the CLI's agent learn which marked name may pass
    // only after they asked, from marksUnused.
    await t.test('@lesson tools/call genesysbrain_spaces and gb spaces list, the project the manifest\'s for both: the Spaces the key may read, as listSpaces answers them, each by its id, its name and its project\'s release of names, forbidden by default and on_request once its switch is set, held by the tool\'s output schema; one statement; another project\'s none', async () => {
        const as = (released: readonly string[]) => Object.fromEntries(['PERSON', 'ORGANIZATION', 'LOCATION'].map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden']));
        const tool = MCP_TOOLS.find((each) => each.name === 'genesysbrain_spaces')!;
        const both = async (id: string, release: unknown) => {
            world.h.log.clear();
            const listed = await mcp.request(id, 'tools/call', call('genesysbrain_spaces', {}));
            assert.notEqual(listed.result?.isError, true, JSON.stringify(listed));
            assert.deepEqual(listed.result?.structuredContent, { data: [{ spaceId, name: 'notes', release }] });
            assert.deepEqual(textJson(listed.result), listed.result?.structuredContent);
            assert.deepEqual(validate(listed.result?.structuredContent as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], 'it holds the tool\'s output schema');
            assert.deepEqual(world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length, 1, 'one statement');
            const cli = await world.gb(['spaces', 'list'], file === null ? {} : { env: { GB_CREDENTIALS: file } });
            assert.equal(cli.status, 0, `gb spaces list: ${cli.stdout}${cli.stderr}`);
            assert.deepEqual(JSON.parse(cli.stdout), { data: [{ spaceId, name: 'notes', release }] }, 'the CLI, its project the manifest\'s, under the agent\'s key');
        };
        await both('spaces', as([]));
        try {
            await releaseNames(world.h.scratch, projectId, ['LOCATION']);
            await both('spaces-released', as(['LOCATION']));
        } finally {
            await world.h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = ${projectId}`;
        }
        const other = await mcp.request('spaces-other', 'tools/call', call('genesysbrain_spaces', { projectId: otherProjectId }));
        assert.deepEqual(other.result?.structuredContent, { data: [] }, 'another project\'s Spaces, none of the key\'s');
    });

    await t.test('@lesson tools/call genesysbrain_search: the page found by a question sealed in its Space, the call\'s consent in the envelope -- asked in clear, the rows masked as stored and their values beside their tags --, its structured content what the SDK opened', async () => {
        const asked = world.calls.question;
        const called = await mcp.request('search', 'tools/call', call('genesysbrain_search', {
            projectId, question: 'Who did I meet about the TEST engine?', spaces: [spaceId], consent: { mode: 'clear' },
        }));
        const result = called.result!;
        assert.notEqual(result.isError, true, JSON.stringify(result));
        const found = result.structuredContent as { data: Array<Record<string, unknown>>; presentation: Record<string, unknown> };
        assert.match(String(found.data[0]?.text), /about the TEST engine\.$/u, JSON.stringify(found));
        assert.deepEqual(found.presentation, CLEAR_RENDERED, 'the consent reached the envelope');
        assert.ok(Array.isArray(found.data[0]?.values), 'the values beside the row\'s tags');
        assert.deepEqual(textJson(result), found, 'the text is the structured content serialized');
        const tool = MCP_TOOLS.find((t) => t.name === 'genesysbrain_search')!;
        assert.deepEqual(validate(found as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], 'it holds the tool\'s output schema');
        assert.equal(world.calls.question, asked + 1, 'the question masked by the masker');
    });

    // The clear by default is a person's at a terminal (apps/cli/src/context.ts): a host's agent never reads the clear it did not ask.
    await t.test('tools/call genesysbrain_search with no consent is asked masked: the local MCP is a program\'s door, the clear asked by the call alone', async () => {
        const called = await mcp.request('search-masked', 'tools/call', call('genesysbrain_search', { projectId, question: 'Who did I meet about the TEST engine?', spaces: [spaceId] }));
        const found = called.result?.structuredContent as { data: Array<Record<string, unknown>>; presentation: Record<string, unknown> } | undefined;
        assert.notEqual(called.result?.isError, true, JSON.stringify(called));
        assert.deepEqual([found?.presentation, found?.data.some((row) => row.values !== undefined)], [{ requested: 'masked', effective: 'masked' }, false], JSON.stringify(found));
    });

    // @lesson -- red with the search's answer member undeclared in the tool's output schema (packages/surface/src/schemas/content.ts): a host
    // reading the tool's results by that schema has no answer to read; red with the text of an answer not from the memory, or of no answer,
    // other than its structured content (apps/cli/src/mcp/server.ts): a host reading the text reads no answer.
    await t.test('@lesson tools/call genesysbrain_search with want answer and reason: the reply\'s members handed back, the answer member among them as the core wrote it, beside the rows, in its structured content and its text, held by the tool\'s output schema; an answer beyond the memory false as stated, on no row, and no answer with its cause and next step, each in its text too', async () => {
        const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number }>>`SELECT document_id, ordinal FROM core.passages`;
        const text = 'TEST the engine, in London.';
        world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(text, [1]) : answerWritten(text, [1])) });
        const tool = MCP_TOOLS.find((t) => t.name === 'genesysbrain_search')!;
        try {
            for (const want of ['answer', 'reason'] as const) {
                const called = await mcp.request(`search-${want}`, 'tools/call', call('genesysbrain_search', { projectId, question: 'Who did I meet about the TEST engine?', spaces: [spaceId], want }));
                const result = called.result!;
                assert.notEqual(result.isError, true, JSON.stringify(result));
                const found = result.structuredContent as { data: unknown[]; answer?: unknown };
                assert.deepEqual(Object.keys(found).sort(), ['answer', 'data', 'partial', 'presentation'], want);
                assert.deepEqual(found.answer, {
                    want, text, stated: true, from: 'memory', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: want === 'reason', steps: want === 'answer' ? 0 : 2,
                    restsOn: [{ documentId: passage!.document_id, ordinal: passage!.ordinal }], handles: [],
                }, want);
                assert.deepEqual(textJson(result), found, `${want}: the text is the structured content serialized`);
                assert.deepEqual(validate(found as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], `${want}: it holds the tool's output schema`);
            }
            // An answer beyond the memory, from what the model knows: handed whole, false as stated, on no row, held by the output schema.
            const known = 'TEST From what I know, engines are tested in London; the memory does not hold it.';
            world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'knowledge') : answerWritten(known, [], 'knowledge')) });
            const beyond = (await mcp.request('search-beyond', 'tools/call', call('genesysbrain_search', { projectId, question: 'Who did I meet about the TEST engine?', spaces: [spaceId], want: 'reason' }))).result!;
            const told = beyond.structuredContent as { answer?: unknown };
            assert.deepEqual(told.answer, { want: 'reason', text: known, stated: false, from: 'knowledge', complete: false, partialReads: [], reasoned: true, steps: 10, restsOn: [], handles: [] }, JSON.stringify(beyond));
            assert.deepEqual(textJson(beyond), told, 'beyond the memory: the text is the structured content serialized');
            assert.deepEqual(validate(told as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], 'beyond the memory: it holds the tool\'s output schema');
            // No answer: the model declines the agent's step; the reply's answer says so, its cause and what to do next, in its text too.
            world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('', [], 'unknown')) } : { declined: 'TEST declined' });
            const none = (await mcp.request('search-none', 'tools/call', call('genesysbrain_search', { projectId, question: 'Who did I meet about the TEST engine?', spaces: [spaceId], want: 'answer' }))).result!;
            const ended = none.structuredContent as { answer?: { text?: string; stated?: boolean; noAnswer?: unknown } };
            assert.deepEqual([ended.answer?.text, ended.answer?.stated, ended.answer?.noAnswer], ['No answer: the model declined to answer this question. Ask it in other words, or read the rows the search found.', false,
                { cause: 'model_declined', action: 'fix_request' }], JSON.stringify(none));
            assert.deepEqual(textJson(none), ended, 'no answer: the text is the structured content serialized');
            assert.deepEqual(validate(ended as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], 'no answer: it holds the tool\'s output schema');
        } finally {
            world.model.script = null;
        }
        const defs = (tool.outputSchema as { $defs: Record<string, { properties?: Record<string, unknown> }> }).$defs;
        const member = defs.SearchResult?.properties?.answer as { anyOf?: unknown } | undefined;
        assert.deepEqual(member?.anyOf, [{ $ref: '#/$defs/SearchAnswer' }, { $ref: '#/$defs/ReleasedSearchAnswer' }, {}], 'the output schema declares the member, the plaintext\'s released one, and one of a later release');
    });

    // @lesson -- red with the opened tools absent from the local server's tools (packages/surface/src/operations/tools.ts): it holds that
    // an outside agent on MCP reaches every opened tool, beside the search.
    await t.test('@lesson tools/call of an opened tool: genesysbrain_read the page an ingested passage stands on, sealed in the Space its arguments name and opened by the masker; its structured content the reply, held by the tool\'s output schema; a call the tool cannot read its data\'s error', async () => {
        const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number }>>`SELECT document_id, ordinal FROM core.passages`;
        const tool = MCP_TOOLS.find((t) => t.name === 'genesysbrain_read')!;
        assert.deepEqual(Object.keys((tool.inputSchema as { properties: object }).properties).sort(), ['consent', 'cursor', 'doc', 'page', 'passage', 'projectId', 'source', 'spaces', 'writers']);
        assert.deepEqual((tool.annotations as { readOnlyHint?: unknown }).readOnlyHint, true);
        const opened = world.calls.tool;
        const called = await mcp.request('read', 'tools/call', call('genesysbrain_read', { projectId, spaces: [spaceId], doc: passage!.document_id, passage: passage!.ordinal }));
        const result = called.result!;
        assert.notEqual(result.isError, true, JSON.stringify(result));
        const page = result.structuredContent as { data: { passages: Array<{ text: string }> }; presentation: unknown };
        assert.match(page.data.passages[0]!.text, /about the TEST engine\.$/u, JSON.stringify(page));
        assert.deepEqual(page.presentation, { requested: 'masked', effective: 'masked' });
        assert.deepEqual(textJson(result), page, 'the text is the structured content serialized');
        assert.deepEqual(validate(page as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], 'it holds the tool\'s output schema');
        const records = await mcp.request('records', 'tools/call', call('genesysbrain_records', { projectId, spaces: [spaceId], type: 'no_such_type', where: { doc: passage!.document_id } }));
        assert.notEqual(records.result?.isError, true, JSON.stringify(records));
        const { error: refused, ...told } = (records.result?.structuredContent as { data: { error: string } }).data;
        assert.match(refused, /^"type" names no type of the catalog: its types are /u);
        assert.ok(!refused.includes('no_such_type'), 'the name written is no word of the refusal');
        assert.deepEqual(told, { code: 'type_not_found', nextStep: TOOL_REFUSALS.type_not_found }, 'what a program reads beside the words');
        assert.equal(world.calls.tool, opened + 2, 'each call opened by the masker');
    });

    // @lesson -- red with the refusal naming the Space, or no position (services/core/src/http/readGate.ts): it holds that the local MCP
    // tool's result names a Space its reader may not read by its position, never the Space.
    await t.test('@lesson tools/call of an opened tool naming a Space past the first its key may not read: isError, the problem not_a_member naming its position among the call\'s Spaces, no word of the Space; a name where its id goes refused invalid_request, no word of it', async () => {
        const opened = world.calls.tool;
        const named = await mcp.request('stranger-named', 'tools/call', call('genesysbrain_read', { projectId, spaces: [spaceId, 'merovia_vensel'], doc: `doc_${'1'.repeat(32)}`, page: 1 }));
        assert.deepEqual([named.result?.isError, textJson(named.result).code], [true, 'invalid_request'], JSON.stringify(named));
        assert.ok(!JSON.stringify(named).toLowerCase().includes('merovia'), 'no word of the name');
        const unread = spaceIdOf('vensel');
        const refused = await mcp.request('stranger', 'tools/call', call('genesysbrain_read', { projectId, spaces: [spaceId, unread], doc: `doc_${'1'.repeat(32)}`, page: 1 }));
        assert.equal(refused.result?.isError, true, JSON.stringify(refused));
        const problem = textJson(refused.result);
        assert.deepEqual([problem.code, problem.action, problem.status, problem.spacePositions], ['not_a_member', 'ask_admin', 403, [1]], JSON.stringify(problem));
        assert.ok(!JSON.stringify(refused).includes(unread), 'no word of the Space');
        assert.equal(world.calls.tool, opened + 1, 'opened by the masker, which hands its Spaces back');
    });

    // @lesson -- red with the local server's refusal printed without the next step of its cause (apps/cli/src/mcp/server.ts, callTool): an
    // agent reads that its arguments are off their schema and nothing of what to do, or what another cause's refusal does.
    await t.test('a tool\'s refusal is its result, isError with the problem\'s code and action, and one the caller fixes before any request the next step of its cause, the tool called again by its input schema: arguments outside its schema, a search\'s writers off their form by its place, never the value; a job of another project', async () => {
        const again = (tool: string) => `Call ${tool} again with arguments its input schema holds, as tools/list gives it.`;
        const before = world.h.answered.length;
        for (const [id, args] of [
            ['bad-job-id', { projectId, jobId: 'job_TEST' }],
            ['extra-member', { projectId, jobId, verbose: true }],
            ['no-job', { projectId }],
        ] as const) {
            const refused = await mcp.request(id, 'tools/call', call('genesysbrain_get_job', args));
            assert.equal(refused.error, undefined, `${id}: a tool's refusal, not a protocol error`);
            assert.equal(refused.result?.resultType, 'complete');
            assert.equal(refused.result?.isError, true, id);
            const problem = textJson(refused.result);
            assert.equal(problem.code, 'invalid_request', id);
            assert.equal(problem.action, 'fix_request', id);
            assert.equal(problem.nextStep, again('genesysbrain_get_job'), id);
        }
        const off = await mcp.request('off-writers', 'tools/call', call('genesysbrain_search', { projectId, question: 'What did I sign?', spaces: [spaceId], writers: ['Zorabel Nuvvik'] }));
        const writers = textJson(off.result);
        assert.deepEqual([off.result?.isError, writers.code, writers.nextStep], [true, 'invalid_request', again('genesysbrain_search')], JSON.stringify(off));
        assert.ok(String(writers.detail).includes('$.writers[0]') && !JSON.stringify(off).includes('Nuvvik'), JSON.stringify(off));
        assert.equal(world.h.answered.length, before, 'refused by the tool\'s schema before any request');
        const foreign = await mcp.request('other-project', 'tools/call', call('genesysbrain_get_job', { projectId: otherProjectId, jobId }));
        assert.equal(foreign.result?.isError, true, JSON.stringify(foreign));
        const problem = textJson(foreign.result);
        assert.equal(problem.code, 'job_not_found');
        assert.equal(problem.action, 'none');
        assert.equal(problem.status, 404);
        assert.equal(problem.nextStep, PROBLEMS.job_not_found!.nextStep, 'the core\'s own refusal, its code\'s step');
        assert.equal(world.h.answered.length, before + 1, 'the core answered it');
    });

    await t.test('the protocol\'s errors are JSON-RPC errors', async () => {
        const unknownTool = await mcp.request('unknown-tool', 'tools/call', call('genesysbrain_nothing', {}));
        assert.equal(unknownTool.error?.code, -32602, JSON.stringify(unknownTool));
        assert.equal(unknownTool.result, undefined);
        const noMeta = await mcp.request('no-meta', 'tools/list', {});
        assert.equal(noMeta.error?.code, -32602, JSON.stringify(noMeta));
        mcp.write(JSON.stringify({ jsonrpc: '2.0', id: 'no-params', method: 'server/discover' }));
        assert.equal((await mcp.answer('no-params')).error?.code, -32602);
        const older = await mcp.request('older', 'tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '2025-11-25' } });
        assert.equal(older.error?.code, -32022, JSON.stringify(older));
        assert.deepEqual((older.error?.data as { supported?: unknown } | undefined)?.supported, MCP_REVISIONS, 'the versions it speaks, an older one opened with initialize');
        const unknownMethod = await mcp.request('unknown-method', 'resources/list');
        assert.equal(unknownMethod.error?.code, -32601, JSON.stringify(unknownMethod));
        mcp.write('this line is not JSON');
        const parse = await mcp.nextWithoutId();
        assert.equal(parse.error?.code, -32700, JSON.stringify(parse));
        assert.equal('id' in parse, false, 'MCP\'s error response names no id it could not read (schema: JSONRPCErrorResponse, id?: RequestId)');
        mcp.write(JSON.stringify({ jsonrpc: '2.0', id: null, method: 'tools/list', params: { _meta: META } }));
        const nullId = await mcp.nextWithoutId();
        assert.equal(nullId.error?.code, -32600, JSON.stringify(nullId));
        assert.equal('id' in nullId, false);
        // A request that is not JSON-RPC 2.0's is refused with its id; a notification that is not, and a response the client wrote,
        // which stdio's client never writes, are answered by nothing.
        mcp.write(JSON.stringify({ id: 'no-version', method: 'server/discover', params: { _meta: META } }));
        assert.equal((await mcp.answer('no-version')).error?.code, -32600);
        mcp.write(JSON.stringify({ jsonrpc: '1.0', id: 'old-version', method: 'server/discover', params: { _meta: META } }));
        assert.equal((await mcp.answer('old-version')).error?.code, -32600);
        mcp.write(JSON.stringify({ method: 'notifications/TEST-no-version', params: {} }));
        mcp.write(JSON.stringify({ jsonrpc: '2.0', id: 'a-response', result: {} }));
        mcp.write(JSON.stringify({ jsonrpc: '2.0', id: 'an-error-response', error: { code: -32603, message: 'TEST' } }));
        // A notification is answered by nothing: the next answer is the next request's.
        mcp.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/TEST-unknown', params: {} }));
        const after = await mcp.request('after-notification', 'server/discover');
        assert.equal(after.result?.resultType, 'complete');
    });

    await t.test('notifications/cancelled stops a call in flight: the masker\'s model sees its signal abort, and no answer comes for it', async () => {
        // The first ingest's version masks its brief and its records too: the hold is set once its three stages ended, so that what it
        // holds is this call's masking and never a later stage's.
        await worker.ended(3);
        const reached = ner.holdNext();
        const masked = world.calls.mask;
        mcp.write(JSON.stringify({ jsonrpc: '2.0', id: 'held', method: 'tools/call', params: call('genesysbrain_ingest', {
            projectId, spaceId, content: 'Met Grace Hopper in Arlington about the TEST compiler.',
        }) }));
        const { signal } = await reached;
        assert.equal(signal.aborted, false, 'in flight at the masker\'s model');
        assert.equal(world.calls.mask, masked + 1);
        mcp.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'held', reason: 'TEST cancellation' } }));
        await aborted(signal);
        // The server goes on serving, and a request's answer after the cancellation comes before the run's end.
        const after = await mcp.request('after-cancel', 'tools/list');
        assert.equal(after.result?.resultType, 'complete');
    });

    // @lesson -- red with a write under way given up as the stdin closes (apps/cli/src/mcp/server.ts, serveMcp): the core makes it, and its host
    // is never told, so that it asks for it again and has it twice.
    await t.test('@lesson the stdin closed under two calls: the search is given up, unanswered, and the ingest is waited for, and answered as any, its job the core\'s', async () => {
        const send = (id: string, name: string, args: Readonly<Record<string, unknown>>) => mcp.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: call(name, args) }));
        // The search held at the core, past the masker's model, which takes one call at a time and is the ingest's to be held at.
        const searching = new Promise<AbortSignal>((reached) => { world.hooks.onQuestion = (signal) => { reached(signal); return aborted(signal); }; });
        send('last-search', 'genesysbrain_search', { projectId, spaces: [spaceId], question: 'Who met Grace Hopper?' });
        const search = await searching;
        const held = ner.holdNext();
        send('last', 'genesysbrain_ingest', { projectId, spaceId, content: 'Grace Hopper left Arlington for the TEST compiler.' });
        const ingest = await held;
        assert.equal(search.aborted, false, 'both in flight as the stdin closes');
        const closed = mcp.close();
        await aborted(search);
        assert.equal(ingest.signal.aborted, false, 'the server read its stdin\'s end, and the write goes on');
        ingest.goOn();
        const answered = await Promise.race([mcp.answer('last'), closed.then(() => null)]);
        assert.ok(answered !== null, 'the server ended, the ingest unanswered');
        const { jobId } = textJson(answered.result);
        const job = await world.gb(['jobs', 'get', String(jobId)], file === null ? {} : { env: { GB_CREDENTIALS: file } });
        assert.equal((JSON.parse(job.stdout) as { readonly jobId?: unknown }).jobId, jobId, job.stderr);
        await closed;
    });

    const ended = await mcp.close();
    await t.test('the stdin closed, the process exits 0; its stdout held MCP messages alone, each answered request once, and no secret on either stream', () => {
        assert.deepEqual(ended, { code: 0, signal: null }, mcp.stderr());
        const stdout = mcp.stdout();
        assert.ok(stdout.endsWith('\n'), 'every message ends its line');
        const lines = stdout.slice(0, -1).split('\n');
        const ids: string[] = [];
        for (const line of lines) {
            const message = JSON.parse(line) as Rpc;
            assert.equal(message.jsonrpc, '2.0', line);
            assert.equal(message.method, undefined, `the server sends no request and no notification here: ${line}`);
            assert.ok((message.result === undefined) !== (message.error === undefined), `a result or an error: ${line}`);
            if (message.id !== undefined) {
                assert.ok(typeof message.id === 'string' || typeof message.id === 'number', line);
                ids.push(JSON.stringify(message.id));
            }
        }
        assert.equal(new Set(ids).size, ids.length, 'each request answered once');
        assert.deepEqual(['"held"', '"last-search"'].filter((id) => ids.includes(id)), [], 'the cancelled call is never answered, nor the search given up');
        assert.equal(lines.length - ids.length, 2, 'two answers name no id, the line that is no JSON\'s and the null id\'s: no notification is answered');
        for (const stream of [stdout, mcp.stderr()]) {
            assert.doesNotMatch(stream, SECRET_FORMS);
            assert.equal(stream.includes(secret.bearer), false);
            assert.equal(stream.includes(secret.clientKey), false);
        }
    });
});

// @lesson -- red with the local MCP handing back a reply in clear without its values (packages/sdk/src/client.ts, the rendering opened beside
// the reply): a model on MCP would read the tags alone where its reader asked for the clear, and could not answer with the values.
test('@lesson who asks reads through the local MCP: a question with a name and an amount asked in clear, its rows, its answer and its reason, and a plan\'s handles, each tag beside its value in the structured content and its text, held by the tools\' output schemas', { timeout: 120_000 }, async (t) => {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }] } });
    const gb = async (args: readonly string[]) => {
        const run = await world.gb(args);
        assert.equal(run.status, 0, `gb ${args.join(' ')}: ${run.stdout}${run.stderr}`);
        return JSON.parse(run.stdout) as Record<string, unknown>;
    };
    await gb(world.profileArgs());
    const projectId = String((await gb(['--admin', 'projects', 'create', 'TEST-project'])).projectId);
    const spaceId = String((await gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId])).spaceId);
    const appId = String((await gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId])).appId);
    await gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]);
    const file = world.keychain === null ? join(world.home, 'agent.credentials') : null;
    await gb(['--admin', 'keys', 'create', '--operations', 'ingest,search', ...(file === null ? [] : ['--out', file])]);
    const worker = await world.worker(t);
    const mcp = mcpProcess(t, world, file === null ? {} : { GB_CREDENTIALS: file });
    const ingested = await mcp.request('ingest', 'tools/call', call('genesysbrain_ingest', { content: 'Orsolya Thrennick signed the lease of the TEST depot for USD 1,250.75.' }));
    assert.notEqual(ingested.result?.isError, true, JSON.stringify(ingested));
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(passage!.text)![0];
    const text = `${person} paid ${amount}.`;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(text, [1]) : answerWritten(text, [1])) });
    const values = [{ tag: person, value: 'Orsolya Thrennick' }, { tag: amount, value: 'USD 1,250.75' }];
    const held = (name: string, result: Record<string, unknown>, found: unknown) => {
        assert.deepEqual(textJson(result), found, `${name}: the text is the structured content serialized`);
        const tool = MCP_TOOLS.find((each) => each.name === name)!;
        assert.deepEqual(validate(found as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], `${name}: it holds the tool's output schema`);
    };
    for (const want of ['rows', 'answer', 'reason'] as const) {
        const called = await mcp.request(`search-${want}`, 'tools/call', call('genesysbrain_search', { projectId, question: 'What did Orsolya Thrennick pay?', spaces: [spaceId], want, consent: { mode: 'clear' } }));
        const result = called.result!;
        assert.notEqual(result.isError, true, JSON.stringify(result));
        const found = result.structuredContent as { data: Array<{ values?: unknown }>; answer?: { text: string; values?: unknown }; presentation: unknown };
        assert.deepEqual([found.data[0]?.values, found.answer?.text, found.answer?.values, found.presentation], [values, want === 'rows' ? undefined : text, want === 'rows' ? undefined : values, CLEAR_RENDERED], want);
        held('genesysbrain_search', result, found);
    }
    const planned = await mcp.request('private', 'tools/call', call('genesysbrain_private', {
        projectId, spaces: [spaceId], consent: { mode: 'clear' },
        steps: [{ op: 'filter', rows: [{ id: 'lease', label: 'the lease', value: amount }], cmp: 'gt', threshold: '1' }, { op: 'max', rows: { step: 1 } }],
    }));
    const result = planned.result!;
    assert.notEqual(result.isError, true, JSON.stringify(result));
    const plan = result.structuredContent as { data: { steps: Array<{ result: string }>; values?: unknown } };
    const [filtered, most] = plan.data.steps.map((step) => step.result);
    assert.deepEqual(plan.data.values, [{ tag: filtered, value: '1250.75 USD (1 of 1 rows)', result: { kind: 'rows', unread: 0, all: 1, rows: [{ rank: 1, value: 1250.75, unit: 'USD' }], branch: null } }, { tag: most, value: '1250.75 USD', result: { kind: 'number', unread: 0, all: 1, value: 1250.75, unit: 'USD', branch: null } }], 'a plan\'s handles, their results beside their texts');
    held('genesysbrain_private', result, plan);
});

// @lesson -- red with the released answer handed back by the local MCP other than as the SDK opened it (apps/cli/src/mcp/server.ts; packages/
// sdk, the rendering opened): a model on MCP reads not what the release's model wrote, or the core reads it; or with the list of Spaces
// silent on the release (services/core/src/http/spacesRoute.ts): the model learns which name may pass only after it marked one.
test('@lesson a mark through the local MCP: genesysbrain_spaces says, before it asks, which names\' families the project releases; the name shown to the release\'s destination alone, once; the answer handed back as its model wrote it, the tag of a name it was shown masked beside its value, where it comes from, in the structured content and its text, held by the tool\'s output schema; no byte the core reads holds the name or a word the model wrote', { timeout: 120_000 }, async (t) => {
    const ORG = 'Halvercombe Lettings';
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    const release = releaseDouble((asked) => ({ answer: directWritten(`${ORG} leased it to ${personIn(asked.prompt)}, TESTWROTE.`, [1]), json: true }));
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: ORG, category: 'organization' }] }, release, relays: true });
    const gb = async (args: readonly string[]) => {
        const run = await world.gb(args);
        assert.equal(run.status, 0, `gb ${args.join(' ')}: ${run.stdout}${run.stderr}`);
        return JSON.parse(run.stdout) as Record<string, unknown>;
    };
    await gb(world.profileArgs());
    const projectId = String((await gb(['--admin', 'projects', 'create', 'TEST-project'])).projectId);
    const spaceId = String((await gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId])).spaceId);
    const appId = String((await gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId])).appId);
    await gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]);
    const file = world.keychain === null ? join(world.home, 'agent.credentials') : null;
    await gb(['--admin', 'keys', 'create', '--operations', 'ingest,search', ...(file === null ? [] : ['--out', file])]);
    await releaseNames(world.h.scratch, projectId);
    const worker = await world.worker(t);
    const mcp = mcpProcess(t, world, file === null ? {} : { GB_CREDENTIALS: file });
    const ingested = await mcp.request('ingest', 'tools/call', call('genesysbrain_ingest', { content: `Orsolya Thrennick leased the TEST depot from ${ORG}.` }));
    assert.notEqual(ingested.result?.isError, true, JSON.stringify(ingested));
    await worker.ended(3);
    world.model.script = () => undefined;
    const spaces = await mcp.request('spaces', 'tools/call', call('genesysbrain_spaces', {}));
    assert.deepEqual(spaces.result?.structuredContent, { data: [{ spaceId, name: 'notes', release: { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' } }] },
        'known before it asks');
    const called = await mcp.request('search-marked', 'tools/call', call('genesysbrain_search', {
        projectId, question: 'Who leased the TEST depot?', spaces: [spaceId], want: 'answer', consent: { mode: 'clear' }, clear: [ORG],
    }));
    const result = called.result!;
    assert.notEqual(result.isError, true, JSON.stringify(result));
    const found = result.structuredContent as { answer?: { text: string; values?: unknown; from?: string } };
    const person = personIn(release.calls[0]!.prompt);
    assert.deepEqual([found.answer?.text, found.answer?.values, found.answer?.from, release.calls.length, world.model.attempts.length],
        [`${ORG} leased it to ${person}, TESTWROTE.`, [{ tag: person, value: 'Orsolya Thrennick' }], 'memory', 1, 0], JSON.stringify(found));
    assert.deepEqual(textJson(result), found, 'the text is the structured content serialized');
    const tool = MCP_TOOLS.find((each) => each.name === 'genesysbrain_search')!;
    assert.deepEqual(validate(found as Json, tool.outputSchema as Json, resolverOf(tool.outputSchema as Json)), [], 'it holds the tool\'s output schema');
    const exchanges = world.relays!.masker.exchanges.map((e) => `${e.requestBody.toString('latin1')} ${e.responseBody.toString('latin1')}`);
    const core = [...world.h.log.statements(), ...world.h.log.details(), ...world.h.lines.map((line) => JSON.stringify(line)), ...exchanges].join('\n').toLowerCase();
    assert.deepEqual([core.includes(ORG.toLowerCase()), core.includes('testwrote')], [false, false], 'no byte the core reads holds the name or a word the model wrote');
});

/** The local door's time, which the core's composition its CLI reaches reads on the machine's clock: a request's time left and its calls' budgets as one. */
const AT_THE_CLI: Reading = { machineTimed: true };

/** A child's environment that seeds its draws as the parent's are (tools/sealed/testing/seededPreload.ts): the CLI's ids, the same in both worlds. */
const SEEDED_CHILD = {
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(join(REPO, 'tools/sealed/testing/seededPreload.ts')).href}`.trim(), GB_TEST_SEEDED_DRAWS: 'two worlds',
};

/**
 * One world's life at the local MCP: the person's setup by the CLI, the project and the Space minted alike in both worlds; her page and the
 * second by genesysbrain_ingest, each sealed by the CLI, written and its stages ended, the step its first stage asks held till then and
 * served; genesysbrain_search naming her, its rows, an answer and its rows in clear.
 */
async function localLifecycleOf(t: TestContext, w: World) {
    const judge = surnameJudge();
    const world = await clientsWorld(t, {
        double: { names: namesOf(w) }, judge, embeddings: worldsEmbeddings(), random: worldsRandom('two worlds'), harnessDurations: true,
        mintProjectId: () => projectIdOf('worlds'), mintSpaceId: () => spaceIdOf('worlds'), relays: true,
    });
    const gb = async (args: readonly string[]) => {
        const run = await world.gb(args, { env: SEEDED_CHILD });
        assert.equal(run.status, 0, `gb ${args.join(' ')}: ${run.stdout}${run.stderr}`);
        return JSON.parse(run.stdout) as Record<string, unknown>;
    };
    await gb(world.profileArgs());
    const projectId = String((await gb(['--admin', 'projects', 'create', 'TEST-project'])).projectId);
    const spaceId = String((await gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId])).spaceId);
    const appId = String((await gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId])).appId);
    await gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]);
    const file = world.keychain === null ? join(world.home, 'agent.credentials') : null;
    await gb(['--admin', 'keys', 'create', '--operations', 'ingest,search', ...(file === null ? [] : ['--out', file])]);
    const worker = await worldsWorker(t, world);
    const mcp = mcpProcess(t, world, { ...SEEDED_CHILD, ...(file === null ? {} : { GB_CREDENTIALS: file }) });
    const ingest = (content: string, id: string) => async () => {
        const called = await mcp.request(id, 'tools/call', call('genesysbrain_ingest', { content }));
        assert.equal((called.result?.structuredContent as { status?: string } | undefined)?.status, 'Accepted', JSON.stringify(called));
    };
    const wayIn = await phaseOf(world, worker, AT_THE_CLI);
    await writtenPage(world, worker, ingest(pageOf(w), 'page'), 3);
    await writtenPage(world, worker, ingest(SECOND_PAGE, 'second'), 6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const written = await wayIn();
    const linked = { classes: (await classesOf(world, projectId)).length, judged: judge.calls.filter((c) => c.kind !== 'identity').length };
    world.model.script = answerScript;
    const wayBack = await phaseOf(world, worker, AT_THE_CLI);
    let rendered: unknown[] = [];
    for (const [n, asked] of [{}, { want: 'answer' }, { consent: { mode: 'clear' } }].entries()) {
        const called = await mcp.request(`search-${n}`, 'tools/call', call('genesysbrain_search', { projectId, question: questionOf(w), spaces: [spaceId], ...asked }));
        assert.notEqual(called.result?.isError, true, JSON.stringify(called));
        rendered = pageValues(called.result?.structuredContent as Parameters<typeof pageValues>[0]);
    }
    const read = await wayBack();
    await mcp.close();
    return { compared: { written, read }, rendered, sealed: sealedBytes(world), linked };
}

// @lesson -- red with an envelope the CLI seals at its payload's length (packages/seal/src/envelopePlaintext.ts), a value held too_long at
// its cap or whole past it, a slot or a piece the width its value gives (services/masker/src/codec/content.ts), or a header, a count, an
// order or a time that a value's length moves, in what the CLI sends the core or the core answers, an exchange, a row or a statement.
test('@lesson two worlds whose values differ, of other lengths -- her name past a person\'s cap in one, an organization\'s and an amount\'s at their caps in one and a byte past them in the other, a partner\'s and a deposit\'s within their caps, longer in one -- through the local MCP: her page and a second a judge links to it by her surname, each genesysbrain_ingest sealed by the CLI, their stages\' brief and the records that read it, the identity step; genesysbrain_search naming her, its rows, an answer and its rows in clear; their envelopes of one class; what the CLI sends the core and the core answers it, every exchange with the masker, both worlds\' relations and sequences, every column\'s bytes and stored size, every statement\'s parameters as written, the jobs the worker took, the core\'s lines and the masker\'s, the same, but the counts the masker\'s line declares', { timeout: 300_000 }, async (t) => {
    const [within, past] = WORLDS;
    assert.deepEqual([standing(within).organization, standing(past).organization, standing(past).amount], [0, 1, 1], 'at and past the families\' caps');
    const a = await seeded('two worlds', () => localLifecycleOf(t, within));
    const b = await seeded('two worlds', () => localLifecycleOf(t, past));
    // The controls: her page's row rendered in clear with each world's own values; her two writings linked and the judge asked in both.
    assert.deepEqual([a.rendered, b.rendered], [[within.person, within.organization, within.amount, within.partner, within.deposit], ['too_long', 'too_long', 'too_long', past.partner, past.deposit]]);
    assert.ok(a.linked.judged > 0, 'the judge asked');
    assert.deepEqual([a.linked, b.linked], [{ classes: 1, judged: a.linked.judged }, { classes: 1, judged: a.linked.judged }]);
    // Her pages of other lengths sealed in one class each, two pages and three questions.
    assert.equal(a.sealed.length, 5, 'two pages, three questions');
    assert.deepEqual(b.sealed, a.sealed, 'one class each');
    assert.ok(a.sealed.every((bytes) => envelopeClass(bytes - ENVELOPE_LENGTH_BYTES) === bytes - ENVELOPE_LENGTH_BYTES), 'each its class');
    assert.notEqual(Buffer.byteLength(pageOf(past)), Buffer.byteLength(pageOf(within)), 'her pages\' lengths apart');
    for (const [phase, read] of Object.entries(a.compared)) {
        for (const part of ['stored', 'statements', 'lines', 'maskerLines', 'masker', 'door'] as const) assert.ok(JSON.stringify(read[part]).length > 2, `the control: the instrument reads ${phase}'s ${part}`);
    }
    await t.test('the way in: both pages by genesysbrain_ingest, their stages and the identity step', (st) => heldAlike(st, a.compared.written, b.compared.written));
    await t.test('the way back: genesysbrain_search, its rows, an answer and its rows in clear', (st) => heldAlike(st, a.compared.read, b.compared.read));
});
