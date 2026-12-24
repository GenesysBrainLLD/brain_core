// The local MCP server with a host of each of the protocol's eras (MCP 2026-07-28, basic/versioning, a dual-era server; 2024-11-05 to 2025-11-25,
// basic/lifecycle): an older one, which opens with `initialize` and names no revision in its messages, and one of today's, in the same process.
// An older host's messages are those the official clients write -- of npm, @modelcontextprotocol/sdk 1.32.3 and @modelcontextprotocol/client
// 2.6.0; of PyPI, mcp 1.30.0 and 2.4.1 --: ids from 0, no params where a method has none, a notification once the server answered the opening.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serveMcp, toolDefinition } from '../../apps/cli/src/mcp/server.ts';
import { MCP_TOOLS, PROBLEMS, refusedHere, type GenesysBrain } from '../../packages/sdk/src/index.ts';
import { projectIdOf } from '../../packages/seal/src/testing/ids.ts';
import { MCP_OLDER_REVISIONS, MCP_REVISION, MCP_REVISIONS } from '../../packages/surface/src/mcp.ts';
import { MCP_REFUSALS } from '../../packages/surface/src/problems.ts';
import { exchanged, type Sent } from './testing/mcpExchange.ts';

const META = { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION, 'io.modelcontextprotocol/clientCapabilities': {} };
const JOB = { jobId: `job_${'5e'.repeat(16)}`, state: 'queued' };
const ASKED = { name: 'genesysbrain_get_job', arguments: { projectId: projectIdOf('TEST'), jobId: JOB.jobId } };
const GONE = { name: 'genesysbrain_get_job', arguments: { ...ASKED.arguments, jobId: `job_${'0'.repeat(32)}` } };

/** The SDK's client under a person's session: a job read, another the core does not find. */
const client = async (): Promise<GenesysBrain> => ({
    call: async (operationId: string, input: { readonly jobId?: string }) => {
        if (operationId === 'getCurrentCredential') return { kind: 'session', bound: true };
        if (input.jobId !== JOB.jobId) throw refusedHere('job_not_found', 'none', 'No such job', 'TEST');
        return JOB;
    },
}) as unknown as GenesysBrain;

const older = (id: number, method: string, params?: unknown): Sent => ({ method, ...(params === undefined ? {} : { params }), jsonrpc: '2.0', id });
const today = (id: string, method: string, params: Record<string, unknown> = {}): Sent => ({ jsonrpc: '2.0', id, method, params: { ...params, _meta: META } });
const opening = (id: number, protocolVersion: unknown): Sent => older(id, 'initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'TEST-older-host', version: '1.0.0' } });
const OPENED: Sent = { method: 'notifications/initialized', jsonrpc: '2.0' };
/** What an opening is answered under `protocolVersion`: what the server has and is, and nothing else. */
const openedAt = (protocolVersion: string) => ({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'genesysbrain', version: 'TEST' } });

// @lesson -- red with a condition of the older era taken out (apps/cli/src/mcp/server.ts; packages/surface/src/mcp.ts): a revision asked and served
// answered by another; a message after the opening read as one of today's, refused for a _meta it does not have; a result that carries what only
// today's revision has, which an older schema does not know; a method of today's offered to an older host, or a call with no params a failure.
test('@lesson an older host\'s exchange, at each revision from 2024-11-05 to 2025-11-25: its initialize answered with the revision it asked, its list, its ping, a tool\'s call and a refused one the results alone, none of today\'s members in them, the call\'s structured answer and text those a host of today\'s is given; the protocol\'s errors its own', async () => {
    for (const revision of MCP_OLDER_REVISIONS) {
        const answers = await exchanged([
            opening(0, revision), OPENED, older(1, 'tools/list'), older(2, 'ping'), older(3, 'tools/call', ASKED), older(4, 'tools/call', GONE),
            older(5, 'tools/call', { name: 'genesysbrain_nothing', arguments: {} }), older(6, 'tools/call'), older(7, 'resources/list'), older(8, 'server/discover'),
            // An older request's _meta, a progress token's, names no revision.
            older(9, 'tools/call', { ...ASKED, _meta: { progressToken: 9 } }),
            today('call', 'tools/call', ASKED), today('gone', 'tools/call', GONE),
        ], client);
        assert.deepEqual(answers.get(0)?.result, openedAt(revision), revision);
        assert.deepEqual(answers.get(1)?.result, { tools: MCP_TOOLS.map(toolDefinition) }, `${revision}: the list alone`);
        assert.deepEqual(answers.get(2)?.result, {}, `${revision}: a ping`);
        const called = { content: [{ type: 'text', text: JSON.stringify(JOB) }], structuredContent: JOB };
        for (const id of [3, 9]) assert.deepEqual(answers.get(id)?.result, called, `${revision}: a tool's call, ${id}`);
        const { resultType, _meta, ...said } = answers.get('call')?.result ?? {};
        assert.deepEqual([said, resultType, _meta], [called, 'complete', { 'io.modelcontextprotocol/serverInfo': openedAt(revision).serverInfo }], `${revision}: the control, the same answer to a host of today's`);
        const { resultType: _, _meta: __, ...refused } = answers.get('gone')?.result ?? {};
        assert.deepEqual([Object.keys(answers.get(4)?.result ?? {}), answers.get(4)?.result], [['isError', 'content'], refused], `${revision}: a tool's refusal, as a host of today's is told it`);
        assert.ok(JSON.stringify(refused).includes(PROBLEMS.job_not_found!.nextStep), JSON.stringify(refused));
        for (const [id, code, refusal] of [[5, -32602, MCP_REFUSALS.tool], [6, -32602, MCP_REFUSALS.tool], [7, -32601, MCP_REFUSALS.olderMethod], [8, -32601, MCP_REFUSALS.olderMethod]] as const) {
            assert.deepEqual(answers.get(id)?.error, { code, message: refusal.message, data: { nextStep: refusal.nextStep } }, `${revision}: ${id}`);
        }
        assert.equal(answers.size, 12, `${revision}: a notification is answered nothing`);
    }
});

// @lesson -- red with an opening answered whatever it asks (packages/surface/src/mcp.ts, initialized), one that asks for nothing among them; with the
// process an older host's before an opening is answered, or after one is refused; or a ping refused where the older revisions let a host send it.
test('@lesson an initialize that asks for a revision served by no initialize -- today\'s, a later one, one before the first, a text of no version -- is answered with 2025-11-25, never with what it asked; one that names none is refused, saying which are served, and opens nothing: until one is answered, a request with no _meta is refused as one of today\'s that lacks it, but a ping', async () => {
    for (const asked of [MCP_REVISION, '2027-01-01', '2024-10-07', 'TEST-velmorande', '']) {
        const answers = await exchanged([opening(0, asked), older(1, 'tools/list'), opening(2, '2024-11-05')], client);
        assert.deepEqual([answers.get(0)?.result, (answers.get(1)?.result?.tools as unknown[] | undefined)?.length], [openedAt('2025-11-25'), MCP_TOOLS.length], asked);
        assert.deepEqual(answers.get(2)?.result, openedAt('2024-11-05'), 'an opening sent again is answered again');
    }
    const answers = await exchanged([
        older(0, 'ping'), older(1, 'tools/list'), older(2, 'initialize'), older(3, 'initialize', null), older(4, 'initialize', {}), opening(5, 20251125), opening(6, ['2025-11-25']),
        older(7, 'tools/list'), older(8, 'tools/call', ASKED), opening(9, '2025-11-25'), older(10, 'tools/call', ASKED),
    ], client);
    assert.deepEqual(answers.get(0)?.result, {}, 'a ping before the opening, the one request an older host may send there');
    const lacking = { code: -32602, message: MCP_REFUSALS.meta.message, data: { supported: MCP_REVISIONS, nextStep: MCP_REFUSALS.meta.nextStep } };
    for (const id of [1, 7, 8]) assert.deepEqual(answers.get(id)?.error, lacking, `not opened: ${id}`);
    for (const id of [2, 3, 4, 5, 6]) assert.deepEqual(answers.get(id)?.error, { code: -32602, message: MCP_REFUSALS.opening.message, data: { supported: MCP_REVISIONS, nextStep: MCP_REFUSALS.opening.nextStep } }, `no revision asked: ${id}`);
    for (const revision of MCP_OLDER_REVISIONS) assert.ok(MCP_REFUSALS.opening.nextStep.includes(revision), `the step names ${revision}`);
    assert.deepEqual([answers.get(9)?.result, answers.get(10)?.result?.structuredContent], [openedAt('2025-11-25'), JOB], 'the control: opened');
});

// @lesson -- red with the era read off the process and not off the request (apps/cli/src/mcp/server.ts, namesRevision): once an older host opened,
// a request of today's answered as an older one's.
test('@lesson a host of today\'s meets the same bytes whether an older host opened the process or not: the description, the list, a tool\'s call, its refusal, the protocol\'s errors, a ping and an initialize that names 2026-07-28 in its _meta among them', async () => {
    const asked = [
        today('discover', 'server/discover'), today('list', 'tools/list'), today('call', 'tools/call', ASKED), today('gone', 'tools/call', GONE), today('tool', 'tools/call', { name: 'genesysbrain_nothing' }),
        today('method', 'resources/list'), today('ping', 'ping'), today('initialize', 'initialize', { protocolVersion: '2025-11-25', capabilities: {} }),
        { jsonrpc: '2.0', id: 'version', method: 'tools/list', params: { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '2025-11-25' } } },
        { jsonrpc: '2.0', id: 'capabilities', method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION } } },
    ];
    const alone = await exchanged(asked, client);
    const beside = await exchanged([opening(0, '2025-11-25'), OPENED, ...asked, older(1, 'tools/list')], client);
    assert.equal(alone.size, asked.length);
    for (const [id, { line }] of alone) assert.equal(beside.get(id)?.line, line, String(id));
    assert.deepEqual(['discover', 'method', 'ping', 'initialize', 'version', 'capabilities'].map((id) => alone.get(id)?.error?.code), [undefined, -32601, -32601, -32022, -32022, -32602]);
    assert.deepEqual(Object.keys(beside.get(1)?.result ?? {}), ['tools'], 'the control: the process is the older host\'s too');
});

// @lesson -- red with an older host's id read as a double (packages/surface/src/mcp.ts, idWritten): the server's answer names a request its host never
// made; the ids of a host of today's, and a cancellation's, are mcp.test.ts's.
test('@lesson a request\'s id comes back from the local MCP as its host wrote it, at each revision -- nineteen digits, zero, a negative one, an empty text --, in a result and in an error of the server\'s', async () => {
    const ids = ['1766577600123456789', '0', '-9007199254740993', '""'];
    for (const revision of [MCP_REVISION, ...MCP_OLDER_REVISIONS]) {
        const _meta = revision === MCP_REVISION ? { _meta: META } : {};
        for (const id of ids) {
            const asked = [
                ...(revision === MCP_REVISION ? [] : [['initialize', opening(0, revision).params]]), ['tools/list', _meta], ['tools/call', { ..._meta, ...ASKED }], ['tools/call', { ..._meta, ...GONE }],
                ['tools/call', { ..._meta, name: 'genesysbrain_nothing' }], ['TEST/unknown', _meta], ['initialize', { ..._meta }],
            ] as Array<[string, unknown]>;
            const written: string[] = [];
            await serveMcp({
                version: 'TEST', err: () => {}, signal: new AbortController().signal, client,
                out: (line) => { written.push(line); },
                lines: async function* () {
                    for (const [at, [method, params]] of asked.entries()) {
                        yield `{"jsonrpc":"2.0","id":${id},"method":${JSON.stringify(method)},"params":${JSON.stringify(params)}}`;
                        while (written.length <= at) await new Promise((resolve) => { setImmediate(resolve); });
                    }
                },
            });
            assert.deepEqual(written.map((line) => /^\{"jsonrpc":"2\.0","id":("[^"]*"|[^,}]+)[,}]/.exec(line)?.[1]), asked.map(() => id), `${revision}: ${written.join('')}`);
            assert.deepEqual(written.map((line) => 'error' in (JSON.parse(line) as object)), asked.map((_one, at) => at >= asked.length - 3), `${revision}, ${id}: the control, results and errors`);
        }
    }
});
