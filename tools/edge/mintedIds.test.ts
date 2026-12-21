// A project's id and a Space's at the edge, as a client that does not seal writes them: the path of each of the edge's operations, the
// search's Spaces in its body, and each hosted MCP tool's arguments. Each other form -- a name, a name in snake case, an amount, the minted
// form in upper case, 23 or 25 hex digits, another prefix, the other id's prefix -- is refused by the name the edge refuses an argument
// with, before any call to the core and so before any statement; the minted form goes past it, the control.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { OTHER_PROJECT_IDS, OTHER_SPACE_IDS } from '../../packages/seal/src/testing/ids.ts';
import { PROJECT, SPACE, edgeWorld, newMemoryId, type EdgeReply, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const VERSION = '2026-07-28';
const META = { 'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
const JOB = `job_${'0'.repeat(32)}`;
/** Limits wide enough for every form of every operation at once: what is refused here is the id, never the rate. */
const WIDE = { rate: { perMinute: 60_000, burst: 6_000 } } as const;
const LIMITS = { perAddress: WIDE.rate, total: WIDE.rate, perSubject: WIDE.rate, answer: WIDE.rate, addresses: 100, subjects: 100 };

type Asked = { readonly method: string; readonly path: string; readonly operationId: string; readonly body?: unknown; readonly headers?: Readonly<Record<string, string>> };

/** Each of the edge's operations, its path's ids and its search's Spaces as given. */
const asked = (projectId: string, spaceId: string): readonly Asked[] => [
    { method: 'POST', path: `/v1/projects/${projectId}/spaces/${spaceId}/memories`, operationId: 'edgeIngestMemory', body: { memoryId: newMemoryId(), content: 'TEST' }, headers: { 'idempotency-key': randomUUID() } },
    { method: 'GET', path: `/v1/projects/${projectId}/jobs/${JOB}`, operationId: 'edgeGetJob' },
    { method: 'GET', path: `/v1/projects/${projectId}/spaces`, operationId: 'edgeListSpaces' },
    { method: 'POST', path: `/v1/projects/${projectId}/search`, operationId: 'edgeSearch', body: { question: 'TEST?', spaces: [SPACE, ...(spaceId === SPACE ? [] : [spaceId])] } },
    { method: 'POST', path: `/v1/projects/${projectId}/identity-lists`, operationId: 'edgeListIdentities', body: {} },
];

const send = (world: EdgeWorld, bearer: string, a: Asked) => world.request(a.method, a.path, { bearer, ...(a.headers === undefined ? {} : { headers: a.headers }), ...(a.body === undefined ? {} : { body: a.body }), operationId: a.operationId });
const issues = (reply: EdgeReply) => ({ status: reply.status, code: (reply.body as { code?: string }).code, issues: (reply.body as { issues?: unknown }).issues });

// @lesson -- red with the edge's path grammars, or the search's Spaces, wider than the minted forms (services/masker/src/edge/server.ts,
// GRAMMARS; services/masker/src/envelope/payload.ts): a name a client wrote reached the core's admission as its project or its Space.
test('@lesson the edge refuses a project\'s id or a Space\'s of another form in a path, 400 malformed_parameter, and among a search\'s Spaces, 400 payload_invalid, before any call to the core; the minted form goes past it', WAITS, async (t) => {
    const world = await edgeWorld(t, { limits: LIMITS });
    const { bearer } = await world.child();
    for (const [what, id] of OTHER_PROJECT_IDS) {
        for (const a of asked(id, SPACE)) {
            world.calls.length = 0;
            const reply = await send(world, bearer, a);
            assert.deepEqual(issues(reply), { status: 400, code: 'invalid_request', issues: [{ in: 'path', name: 'projectId', code: 'malformed_parameter' }] }, `${a.operationId}, ${what}: ${reply.text}`);
            assert.equal(world.calls.length, 0, `${a.operationId}, ${what}: no call to the core`);
        }
    }
    for (const [what, id] of OTHER_SPACE_IDS) {
        const [ingest, , , search] = asked(PROJECT, id);
        world.calls.length = 0;
        const path = await send(world, bearer, ingest!);
        assert.deepEqual(issues(path), { status: 400, code: 'invalid_request', issues: [{ in: 'path', name: 'spaceId', code: 'malformed_parameter' }] }, `the ingest's path, ${what}: ${path.text}`);
        const body = await send(world, bearer, search!);
        const named = { path: '/spaces/1', code: 'payload_invalid', message: 'A Space\'s id, space_ and 24 lowercase hex, as the server mints it' };
        assert.deepEqual(issues(body), { status: 400, code: 'invalid_request', issues: [named] }, `a search's Spaces, ${what}: ${body.text}`);
        assert.equal(body.text.includes(id), false, `a search's Spaces, ${what}: the text refused is in no answer`);
        assert.equal(world.calls.length, 0, `${what}: no call to the core`);
    }
    // The control: the minted ids go past the edge's readers, to the core.
    for (const a of asked(PROJECT, SPACE)) {
        world.calls.length = 0;
        const reply = await send(world, bearer, a);
        assert.notEqual(issues(reply).code === 'invalid_request' && reply.status === 400, true, `${a.operationId}: ${reply.text}`);
        assert.ok(world.calls.length > 0, `${a.operationId}: the core asked`);
    }
});

/** What the hosted MCP's input schema says when a tool's arguments do not hold it: the reader the lesson holds, and no later one. */
const SCHEMA_REFUSED = 'the tool\'s arguments do not hold its input schema';

/** A tool's call at the hosted MCP: its result, an isError's problem read off its text, its code and its detail. */
async function called(world: EdgeWorld, bearer: string, name: string, args: Record<string, unknown>): Promise<{ readonly isError: boolean; readonly code: string | undefined; readonly detail: string | undefined }> {
    const reply = await world.request('POST', '/mcp', {
        bearer, headers: { 'mcp-protocol-version': VERSION, 'mcp-method': 'tools/call', 'mcp-name': name },
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name, arguments: args } },
    });
    assert.equal(reply.status, 200, reply.text);
    const result = (reply.body as { result: { isError?: boolean; content?: Array<{ text: string }> } }).result;
    const problem = result.isError === true ? (JSON.parse(result.content?.[0]?.text ?? '{}') as { code?: string; detail?: string }) : {};
    return { isError: result.isError === true, code: problem.code, detail: problem.detail };
}

// @lesson -- red with a hosted tool's input schema wider than the minted forms (packages/surface/emitted/mcp.json, as the surface emits it):
// a name a host's model wrote reached the core's admission as a project or a Space.
test('@lesson every hosted MCP tool refuses a project\'s id or a Space\'s of another form among its arguments, a result with isError and invalid_request, before any call to the core; the minted form goes past it', WAITS, async (t) => {
    const world = await edgeWorld(t, { limits: LIMITS });
    const { bearer } = await world.mcpToken();
    const tools = (projectId: string, spaceId: string): ReadonlyArray<readonly [string, Record<string, unknown>]> => [
        ['genesysbrain_ingest', { projectId, spaceId, content: 'TEST' }],
        ['genesysbrain_search', { projectId, spaces: [spaceId], question: 'TEST?' }],
        ['genesysbrain_spaces', { projectId }],
        ['genesysbrain_get_job', { projectId, jobId: JOB }],
    ];
    const cases = [...OTHER_PROJECT_IDS.flatMap(([what, id]) => tools(id, SPACE).map(([name, args]) => [`${name}, a project's id, ${what}`, name, args] as const)),
        ...OTHER_SPACE_IDS.flatMap(([what, id]) => tools(PROJECT, id).slice(0, 2).map(([name, args]) => [`${name}, a Space's id, ${what}`, name, args] as const))];
    for (const [what, name, args] of cases) {
        world.calls.length = 0;
        const { isError, code, detail = '' } = await called(world, bearer, name, args);
        const written = String(args.projectId === PROJECT ? (args.spaceId ?? (args.spaces as string[])[0]) : args.projectId);
        // The argument named by its place and the form it takes, never the text written there.
        assert.deepEqual([isError, code, detail.startsWith(`${SCHEMA_REFUSED}: $.`), /does not match \^(?:prj|space)_\[a-f0-9\]\{24\}\$/.test(detail), detail.includes(written)],
            [true, 'invalid_request', true, true, false], `${what}: ${detail}`);
        assert.equal(world.calls.length, 0, `${what}: no call to the core`);
    }
    // An argument the tool does not declare, named by its place among the arguments, never by the name the model wrote there.
    world.calls.length = 0;
    const extra = await called(world, bearer, 'genesysbrain_search', { projectId: PROJECT, spaces: [SPACE], question: 'TEST?', mara_quellen: 1 });
    assert.deepEqual([extra.isError, extra.code, (extra.detail ?? '').includes('mara_quellen'), (extra.detail ?? '').endsWith('$: the member at place 3, from 0, is not allowed'), world.calls.length],
        [true, 'invalid_request', false, true, 0], extra.detail);
    // The control: the minted ids go past the input schema, to the core.
    for (const [name, args] of tools(PROJECT, SPACE)) {
        world.calls.length = 0;
        const result = await called(world, bearer, name, args);
        assert.notEqual(result.code, 'invalid_request', name);
        assert.ok(world.calls.length > 0, `${name}: the core asked`);
    }
});
