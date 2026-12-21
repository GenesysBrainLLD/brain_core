// The tools opened to outside agents are those the pilot's agent called (packages/masker-wire/src/tools.ts): `records`, `entity`,
// `read`, `record_search`, and `private`, one plan of steps a call; and `unit_history`, a unit's statements, which a records row names.
// The agent's own tools, the graph and its search (AGENT_ONLY_TOOLS), stay its alone: no route of the core's, no method of either SDK, no
// CLI command, no local MCP tool, the graph no envelope of its own -- each route's path the core's answer to a path it does not serve. And
// a call off the forms the masker holds a call to, which the surface publishes, is refused by the SDK and the local MCP host by its member
// before it is sealed: unit_history's record by its places, a Space's id then a record's, as the masker and the core read it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { commandOf } from '../../apps/cli/src/context.ts';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { AGENT_TOOL_NAMES } from '../../packages/masker-wire/src/answer.ts';
import { AGENT_ONLY_TOOLS, OPENED_TOOL_NAMES } from '../../packages/masker-wire/src/tools.ts';
import { ENVELOPE_OPERATIONS } from '../../packages/seal/src/gbenv.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { CLI_COMMANDS, GenesysBrain, GenesysBrainError, MCP_PROTOCOL_VERSION, MCP_TOOLS, OPERATIONS } from '../../packages/sdk/src/index.ts';
import { TOOL_PAYLOADS } from '../../packages/surface/src/schemas/tools.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { ORIGIN, refusal, startHarness } from '../../services/core/src/http/testing/harness.ts';
import { TOOLS, unitHistory } from '../../services/core/src/search/tools.ts';
import { MaskerRefused } from '../../services/masker/src/calls/refusal.ts';
import { readToolPayload } from '../../services/masker/src/envelope/payload.ts';
import { REPO } from './testing/world.ts';

const PROJECT = projectIdOf('TEST');
const SPACE = spaceIdOf('TEST');

// @lesson -- red with an agent's own tool among the opened tools (packages/masker-wire/src/tools.ts, AGENT_ONLY_TOOLS): it holds that an
// outside agent reaches no route, method, command or MCP tool of a tool the search's agent alone calls.
test('@lesson the agent\'s own tools, the graph and its search, are no opened tools: each path an unknown one of the core, 404; no method of either SDK, no CLI command, no local MCP tool of either, the graph no envelope of its own; the agent\'s tools unchanged', async (t) => {
    assert.deepEqual([...OPENED_TOOL_NAMES], ['records', 'unit_history', 'entity', 'read', 'record_search', 'private'], 'the tools opened');
    const own = Object.keys(AGENT_ONLY_TOOLS);
    assert.deepEqual([own, own.filter((name) => (OPENED_TOOL_NAMES as readonly string[]).includes(name))], [['graph', 'search'], []], 'the agent\'s own, none opened');
    const h = await startHarness();
    t.after(() => h.close());
    const python = readFileSync(join(REPO, 'packages', 'anchor', 'python', 'genesysbrain', 'generated.py'), 'utf8');
    const client = new GenesysBrain({ endpoint: ORIGIN }) as unknown as Record<string, unknown>;
    for (const name of own) {
        const operationId = `tool${name[0]!.toUpperCase()}${name.slice(1)}`;
        const route = await h.request('POST', `/v1/projects/${projectIdOf('prj')}/tools/${name}`, { listener: 'public', rawBody: 'x', headers: { 'content-type': 'application/jose' }, signal: t.signal });
        assert.deepEqual([route.status, route.body], [404, refusal('not_found')], `${name}: no route`);
        assert.deepEqual([Object.hasOwn(OPERATIONS, operationId), client[operationId], python.includes(`"${operationId}"`)], [false, undefined, false], `${name}: no SDK method`);
        assert.deepEqual([commandOf(['tools', name], []), CLI_COMMANDS.some((c) => c.command === `gb tools ${name}`)], [null, false], `${name}: no CLI command`);
        assert.deepEqual(MCP_TOOLS.filter((tool) => tool.operationId === operationId), [], `${name}: no local MCP tool`);
    }
    assert.deepEqual(MCP_TOOLS.filter((tool) => /graph/.test(tool.name)), [], 'no local MCP tool names the graph');
    const entity = await h.request('POST', `/v1/projects/${projectIdOf('prj')}/tools/entity`, { listener: 'public', rawBody: 'x', headers: { 'content-type': 'application/jose' }, signal: t.signal });
    assert.deepEqual([entity.status, (entity.body as { readonly code?: string }).code], [401, 'unauthorized'], 'the control: an opened tool\'s route, its credential missing');
    assert.deepEqual([Object.hasOwn(OPERATIONS, 'toolEntity'), typeof client.toolEntity, python.includes('"toolEntity"')], [true, 'function', true], 'the control');
    assert.equal(commandOf(['tools', 'entity'], [])?.view.command, 'gb tools entity', 'the control');
    assert.ok(MCP_TOOLS.some((tool) => tool.name === 'genesysbrain_entity' && tool.operationId === 'toolEntity'), 'the control');
    assert.deepEqual([(ENVELOPE_OPERATIONS as readonly string[]).includes('graph'), (ENVELOPE_OPERATIONS as readonly string[]).includes('entity')], [false, true]);
    // The agent's own, each named in its prompt: the graph a tool of the search's (services/core/src/search/tools.ts), its search the
    // answer's own (services/core/src/answer/tools.ts).
    assert.deepEqual([typeof TOOLS.graph, AGENT_TOOL_NAMES.includes('graph'), AGENT_TOOL_NAMES.includes('search')], ['function', true, true]);
});

// @lesson -- red with `private` left out of the opened tools' table (packages/masker-wire/src/tools.ts): it holds that an outside agent
// reaches the computation, one plan a call, on every surface the opened tools take, and on no hosted one.
test('@lesson private on every surface an opened tool takes: the envelope\'s operation, the core\'s served path, both SDKs\' method, the CLI command, the local MCP tool; no hosted MCP tool', async (t) => {
    const served = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'openapi-served.json'), 'utf8')) as { paths: Record<string, unknown> };
    const mcp = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'mcp.json'), 'utf8')) as { tools: Array<{ name: string; server: string }> };
    const python = readFileSync(join(REPO, 'packages', 'anchor', 'python', 'genesysbrain', 'generated.py'), 'utf8');
    const client = new GenesysBrain({ endpoint: ORIGIN }) as unknown as Record<string, unknown>;
    assert.deepEqual([
        (ENVELOPE_OPERATIONS as readonly string[]).includes('private'), Object.hasOwn(served.paths, '/v1/projects/{projectId}/tools/private'),
        Object.hasOwn(OPERATIONS, 'toolPrivate'), typeof client.toolPrivate, python.includes('"toolPrivate"'), commandOf(['tools', 'private'], [])?.view.command,
        MCP_TOOLS.some((tool) => tool.name === 'genesysbrain_private'), mcp.tools.filter((tool) => tool.name === 'genesysbrain_private').map((tool) => tool.server),
    ], [true, true, true, 'function', true, 'gb tools private', true, ['local']]);
    const h = await startHarness();
    t.after(() => h.close());
    const route = await h.request('POST', `/v1/projects/${projectIdOf('prj')}/tools/private`, { listener: 'public', rawBody: 'x', headers: { 'content-type': 'application/jose' }, signal: t.signal });
    assert.deepEqual([route.status, (route.body as { readonly code?: string }).code], [401, 'unauthorized'], 'its route, its credential missing');
});

/** Calls of `records` off the published forms -- a name of no field's form where a field's or a filter's name stands, a cursor's text of no reply's form -- and the control. */
const OFF_FORMS = Object.freeze([
    ['a field\'s name with a space', 'where', { type: 'agreement', where: { field: { 'a field': 'x' } } }],
    ['a filter\'s name with a space', 'where', { type: 'agreement', where: { 'a filter': 'x' } }],
    ['a part\'s field with capitals', 'where', { type: 'agreement', where: { contains: { Holder: 'x' } } }],
    ['a cursor\'s text with a space', 'cursor', { type: 'agreement', cursor: [SPACE, 'a record'] }],
] as const);
const ON_FORMS = Object.freeze({ type: 'agreement', where: { field: { holder: 'x' }, holder: 'x', contains: { terms: 'x' } }, cursor: [SPACE, '0'.repeat(32)] });

// @lesson -- red with a record's member published as any list, or as two places of either form (packages/surface/src/schemas/tools.ts,
// `record`): it holds that a call the masker would refuse as an envelope, a record of no Space's or no record's form or of its two forms in
// another order, is refused before it is sealed, by its member.
test('@lesson unit_history\'s record off its published form, a Space\'s id then a record\'s, is refused by the SDK before it is sealed, by its member; on it the call goes on', async () => {
    const sent: string[] = [];
    const fetch = (async (url: string | URL | Request) => { sent.push(String(url)); throw new TypeError('TEST: the request stops here'); }) as typeof globalThis.fetch;
    const credential = { kind: 'apiKey' as const, bearer: `gbk_${'A'.repeat(43)}`, clientKey: await generateClientKey() };
    const client = new GenesysBrain({ endpoint: ORIGIN, credential, fetch, retries: 0, sleep: async () => {} });
    for (const record of [[SPACE, 'a record'], ['a Space', '0'.repeat(32)], [SPACE], [SPACE, '0'.repeat(32), '0'.repeat(32)], '0'.repeat(32), ['0'.repeat(32), SPACE],
        ['0'.repeat(32), '0'.repeat(32)], [SPACE, SPACE]]) {
        await assert.rejects(client.toolUnitHistory({ projectId: PROJECT, spaces: [SPACE], record } as never),
            (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request' && (error.detail ?? '').startsWith('toolUnitHistory\'s record:'), JSON.stringify(record));
    }
    assert.deepEqual(sent, [], 'no request made');
    await assert.rejects(client.toolUnitHistory({ projectId: PROJECT, spaces: [SPACE], record: [SPACE, '0'.repeat(32)] } as never),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'anchor_missing', 'the control: on the forms, on to its sealing');
});

// @lesson -- red with a record's member published as two places of either form (packages/surface/src/schemas/tools.ts, `record`), or with
// a tuple's places read by no validator (packages/surface/src/jsonSchema.ts, validate): the public schema takes a record's id before its
// Space, which the masker and the core refuse.
test('@lesson unit_history\'s record by its places, a Space\'s id then a record\'s, alike in the served document, the local MCP tool, the declaration, the masker and the core: [record, Space], [record, record] and [Space, Space] refused by each, the core before any statement; [Space, record] taken by each', async () => {
    const record = '0'.repeat(32);
    const cases = [[[SPACE, record], true], [[record, SPACE], false], [[record, record], false], [[SPACE, SPACE], false]] as const;
    const served = JSON.parse(readFileSync(join(REPO, 'packages', 'surface', 'emitted', 'openapi-served.json'), 'utf8')) as Json;
    const tool = MCP_TOOLS.find((t) => t.name === 'genesysbrain_unit_history');
    assert.ok(tool !== undefined, 'the local MCP tool');
    const input = tool.inputSchema as Json;
    // The core's store, which only a call the tool takes reaches: a refusal by its member comes before any statement.
    const reached = new Error('TEST: the store is reached');
    const store = new Proxy({}, { get: () => { throw reached; } }) as never;
    const read = { reader: { kind: 'subject', subject: 'TEST-reader' }, scope: { projectId: PROJECT, clusterIds: [SPACE] } } as const;
    const masker = (payload: Json): boolean => {
        try {
            readToolPayload('unit_history', new TextEncoder().encode(JSON.stringify(payload)));
            return true;
        } catch (error) {
            if (error instanceof MaskerRefused && error.code === 'payload_invalid') return false;
            throw error;
        }
    };
    const verdicts: unknown[] = [];
    for (const [id] of cases) {
        const payload = { spaces: [SPACE], record: [...id] };
        verdicts.push({
            served: validate(payload, { $ref: '#/components/schemas/UnitHistoryPayload' }, resolverOf(served)).length === 0,
            mcp: validate({ projectId: PROJECT, ...payload }, input, resolverOf(input), '$', 0, false).length === 0,
            declared: TOOL_PAYLOADS.unit_history.safeParse(payload).success,
            masker: masker(payload),
            core: await unitHistory(store, read, { record: [...id] }).then((answer) => ('error' in answer && answer.error.startsWith('"record" takes') ? false : answer),
                (error: unknown) => (error === reached ? true : String(error))),
        });
    }
    assert.deepEqual(verdicts, cases.map(([, taken]) => ({ served: taken, mcp: taken, declared: taken, masker: taken, core: taken })));
});

// @lesson -- red with the field's name form or the cursor's text form left unpublished (packages/surface/src/schemas/tools.ts), or with
// an SDK sealing a payload's member it did not hold to its schema (packages/sdk/src/client.ts, heldToSchema): it holds that a call the
// masker would refuse as an envelope, naming no member, is refused before it is sealed, by its member.
test('@lesson a call off the published forms is refused by the SDK before it is sealed, invalid_request naming its member, no request made; the local MCP host refuses it by its input schema; a call on them goes on', async () => {
    const sent: string[] = [];
    const fetch = (async (url: string | URL | Request) => { sent.push(String(url)); throw new TypeError('TEST: the request stops here'); }) as typeof globalThis.fetch;
    const credential = { kind: 'apiKey' as const, bearer: `gbk_${'A'.repeat(43)}`, clientKey: await generateClientKey() };
    const client = new GenesysBrain({ endpoint: ORIGIN, credential, fetch, retries: 0, sleep: async () => {} });
    for (const [what, member, call] of OFF_FORMS) {
        await assert.rejects(client.toolRecords({ projectId: PROJECT, spaces: [SPACE], ...call } as never),
            (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request' && (error.detail ?? '').startsWith(`toolRecords's ${member}:`), what);
    }
    assert.deepEqual(sent, [], 'no request made');
    // The control: a call on the forms passes the check and goes on to its sealing, which this client, given no anchor, cannot do.
    await assert.rejects(client.toolRecords({ projectId: PROJECT, spaces: [SPACE], ...ON_FORMS } as never),
        (error: unknown) => error instanceof GenesysBrainError && error.code === 'anchor_missing');
    // The local MCP host: the tool's input schema, the same forms, refuses each before the SDK is called.
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const calls = [...OFF_FORMS.map(([, , call]) => call), ON_FORMS];
    const lines = calls.map((call, i) => JSON.stringify({ jsonrpc: '2.0', id: `TEST-${i}`, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_records', arguments: { projectId: PROJECT, spaces: [SPACE], ...call } } }));
    const called: unknown[] = [];
    const written: string[] = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal,
        out: (line) => { written.push(line); if (written.length === lines.length) answered(); },
        lines: async function* () { yield* lines; await all; },
        client: async () => ({ call: async (_operationId: string, input: unknown) => { called.push(input); return { data: {}, presentation: { requested: 'masked', effective: 'masked' } }; } }) as unknown as GenesysBrain,
    });
    const results = new Map(written.map((line) => {
        const answer = JSON.parse(line) as { id: string; result: { isError?: boolean; content: Array<{ text: string }> } };
        return [answer.id, answer.result] as const;
    }));
    for (const [i] of OFF_FORMS.entries()) {
        const refused = results.get(`TEST-${i}`);
        assert.deepEqual([refused?.isError, (JSON.parse(refused?.content[0]?.text ?? '{}') as { code?: string }).code], [true, 'invalid_request'], OFF_FORMS[i]![0]);
    }
    assert.equal(results.get(`TEST-${OFF_FORMS.length}`)?.isError, undefined, 'the control: the call on the forms');
    assert.equal(called.length, 1, 'the SDK called for the control alone');
});
