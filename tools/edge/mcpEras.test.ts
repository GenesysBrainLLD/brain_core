// The hosted MCP with a host of an older revision (services/masker/src/edge/mcp/server.ts; MCP 2025-03-26 to 2025-11-25, basic/transports, and
// 2024-11-05 over the same transport), on the real servers and tables: opened with `initialize`, its revision in MCP-Protocol-Version from then on, or
// in no header where its revision has none, as the official clients write it -- of npm, @modelcontextprotocol/sdk 1.32.3 and
// @modelcontextprotocol/client 2.6.0; of PyPI, mcp 1.30.0 and 2.4.1. Nothing is kept from a request to the next: no session is minted, and each
// request is admitted by its credential, its calls to the core counted.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MCP_OLDER_REVISIONS, MCP_REVISION, MCP_REVISIONS } from '../../packages/surface/src/mcp.ts';
import { MCP_REFUSALS } from '../../packages/surface/src/problems.ts';
import { RELEASE } from '../../packages/surface/src/release.ts';
import { EDGE_LIMITS } from '../../services/masker/src/edge/limits.ts';
import { PROJECT, SPACE, edgeWorld, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const CANARY = 'Zorabel Nuvvik';
const DOUBLE = { names: [{ surface: CANARY, category: 'person' as const }] };
const META = { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION, 'io.modelcontextprotocol/clientCapabilities': {} };
const REFUSED = 'Bearer error="invalid_token", resource_metadata="https://edge.suite.example/.well-known/oauth-protected-resource/mcp"';
const CREDENTIAL = '/v1/edge/credential';

type Rpc = { readonly id?: unknown; readonly result?: Readonly<Record<string, unknown>>; readonly error?: { readonly code: number; readonly message: string; readonly data: Readonly<Record<string, unknown>> } };
type Sent = Readonly<Record<string, unknown>>;

/** A message as an older host writes it: no `_meta`, no params where it has none; a notification has no id. */
const older = (id: number | null, method: string, params?: unknown): Sent => ({ method, ...(params === undefined ? {} : { params }), jsonrpc: '2.0', ...(id === null ? {} : { id }) });
const opening = (protocolVersion: unknown): Sent => older(0, 'initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'TEST-older-host', version: '1.0.0' } });

/** A POST of an older host's, its revision in the header, or in none: its answer, and the calls it made to the core. */
async function posted(world: EdgeWorld, bearer: string, revision: string | null, body: unknown) {
    world.calls.length = 0;
    const headers = { accept: 'application/json, text/event-stream', ...(revision === null ? {} : { 'mcp-protocol-version': revision }) };
    const reply = await world.request('POST', '/mcp', { bearer, headers, body });
    assert.equal(reply.headers['mcp-session-id'], undefined, 'no session is minted');
    return { status: reply.status, said: (reply.body ?? {}) as Rpc, text: reply.text, headers: reply.headers, calls: world.calls.map((call) => call.path) };
}

/** What a tool's call by a host of today's is answered, and the calls it made: what an older host's is held to. */
async function todays(world: EdgeWorld, bearer: string, params: { readonly name: string; readonly arguments: Sent }) {
    world.calls.length = 0;
    const reply = await world.request('POST', '/mcp', {
        bearer, headers: { 'mcp-protocol-version': MCP_REVISION, 'mcp-method': 'tools/call', 'mcp-name': params.name }, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { ...params, _meta: META } },
    });
    const { resultType, _meta, ...said } = (reply.body as Rpc).result ?? {};
    assert.deepEqual([resultType, typeof _meta], ['complete', 'object'], reply.text);
    return { said, calls: world.calls.map((call) => call.path) };
}

// @lesson -- red with a condition of the older era taken out (services/masker/src/edge/mcp/server.ts): an older revision's header refused, or the
// absence of one; a result that carries what only today's revision has; an error of a request under a status an older client reads as no answer or as
// its session's end; a request of an older host's answered without its credential's read, or a tool's call that makes one call more than today's.
test('@lesson an older host\'s exchange with the hosted MCP, at each revision, with the header its revision has or none: its opening answered with the revision it asked, a notification 202, a GET and a DELETE 405, its list, a ping and each tool\'s call the results alone, as a host of today\'s is given them; the protocol\'s errors under 200; one call to the core a step, a tool\'s call today\'s', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    for (const [revision, header] of [...MCP_OLDER_REVISIONS.map((one) => [one, one] as const), ['2025-03-26', null], ['2024-11-05', null]] as const) {
        const what = `${revision}, ${header === null ? 'no header' : 'its header'}`;
        world.h.clock.advance(60_000);
        const { bearer } = await world.mcpToken();
        const opened = await posted(world, bearer, null, opening(revision));
        assert.deepEqual([opened.status, opened.said, opened.calls], [200, { jsonrpc: '2.0', id: 0, result: { protocolVersion: revision, capabilities: { tools: {} }, serverInfo: { name: 'genesysbrain-edge', version: RELEASE } } }, [CREDENTIAL]], what);
        const told = await posted(world, bearer, header, older(null, 'notifications/initialized'));
        assert.deepEqual([told.status, told.text, told.calls], [202, '', [CREDENTIAL]], what);
        for (const method of ['GET', 'DELETE']) {
            world.calls.length = 0;
            const reply = await world.request(method, '/mcp', { bearer, headers: { accept: 'text/event-stream', ...(header === null ? {} : { 'mcp-protocol-version': header }) } });
            assert.deepEqual([reply.status, reply.headers.allow, world.calls.length], [405, 'POST, OPTIONS', 0], `${what}: ${method}`);
        }
        const list = await posted(world, bearer, header, older(1, 'tools/list'));
        assert.deepEqual([list.status, Object.keys(list.said.result ?? {}), (list.said.result?.tools as Array<{ name: string }>).map((tool) => tool.name), list.calls],
            [200, ['tools'], ['genesysbrain_get_job', 'genesysbrain_ingest', 'genesysbrain_search', 'genesysbrain_spaces'], [CREDENTIAL]], what);
        const ping = await posted(world, bearer, header, older(2, 'ping'));
        assert.deepEqual([ping.status, ping.said.result, ping.calls], [200, {}, [CREDENTIAL]], what);
        // A text of each one's own, the same twice being one write, which makes fewer calls.
        const wrote = (by: string) => ({ name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY} at noon, by ${by} beside ${what}.` } });
        const written = await posted(world, bearer, header, older(3, 'tools/call', wrote('an older host')));
        assert.deepEqual([written.status, Object.keys(written.said.result ?? {}), written.calls], [200, ['content', 'structuredContent'], (await todays(world, bearer, wrote('a host of today\'s'))).calls], `${what}: ${written.text}`);
        const { jobId } = written.said.result?.structuredContent as { jobId: string };
        for (const params of [
            { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId, fields: 'state' } }, { name: 'genesysbrain_spaces', arguments: { projectId: PROJECT } },
            { name: 'genesysbrain_search', arguments: { projectId: PROJECT, spaces: [SPACE], question: `Where is ${CANARY}?` } },
            // Refusals: the core's, and the tool's schema's.
            { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` } }, { name: 'genesysbrain_search', arguments: {} },
        ]) {
            const called = await posted(world, bearer, header, older(4, 'tools/call', params));
            const control = await todays(world, bearer, params);
            assert.deepEqual([called.status, called.said.result, called.calls], [200, control.said, control.calls], `${what}, ${params.name}: ${called.text}`);
        }
        for (const [id, body, code, refusal] of [
            [5, older(5, 'tools/call', { name: 'genesysbrain_nothing', arguments: {} }), -32602, MCP_REFUSALS.tool], [6, older(6, 'tools/call'), -32602, MCP_REFUSALS.tool],
            [7, older(7, 'resources/list'), -32601, MCP_REFUSALS.olderMethod], [8, older(8, 'server/discover'), -32601, MCP_REFUSALS.olderMethod],
        ] as const) {
            const failed = await posted(world, bearer, header, body);
            assert.deepEqual([failed.status, failed.said, failed.calls], [200, { jsonrpc: '2.0', id, error: { code, message: refusal.message, data: { nextStep: refusal.nextStep } } }, []], `${what}, ${id}`);
        }
    }
});

// @lesson -- red with an older host answered before its credential is read (services/masker/src/edge/mcp/server.ts, admitted), or told of a dead one in
// a result it reads as the server's: its host never authorized again.
test('@lesson a credential the core refuses at an older host\'s opening, notification, list, ping and tool\'s call is 401 with the challenge, invalid_token, nothing answered; no credential 401 before the body is read', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const dead = `gbe_TEST${'A'.repeat(39)}`;
    const calls: ReadonlyArray<readonly [string | null, Sent]> = [
        [null, opening('2025-11-25')], ['2025-11-25', older(null, 'notifications/initialized')], ['2025-11-25', older(1, 'tools/list')], ['2025-11-25', older(2, 'ping')],
        ['2025-11-25', older(3, 'tools/call', { name: 'genesysbrain_spaces', arguments: { projectId: PROJECT } })],
    ];
    for (const [revision, body] of calls) {
        const reply = await posted(world, dead, revision, body);
        assert.deepEqual([reply.status, reply.headers['www-authenticate'], (reply.said as { code?: string }).code, reply.said.result, reply.calls.length], [401, REFUSED, 'unauthorized', undefined, 1], `${String(body.method)}: ${reply.text}`);
        const none = await world.request('POST', '/mcp', { body });
        assert.deepEqual([none.status, String(none.headers['www-authenticate']).startsWith('Bearer resource_metadata='), world.calls.length], [401, true, 1], `${String(body.method)}, no credential`);
    }
});

// @lesson -- red with an opening answered whatever it asks, or the one under a header or a _meta of today's answered as an older one's: a client of
// today's that sends it told nothing of its mistake.
test('@lesson an initialize that asks for a revision served by no initialize is answered with 2025-11-25; one that names none is refused, saying which are served, before any call; one under the header of 2026-07-28 is refused as that revision has none; a list of requests, which 2025-03-26 allowed, is refused', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    for (const asked of [MCP_REVISION, '2027-01-01', '2024-10-07', 'TEST-velmorande']) {
        const opened = await posted(world, bearer, null, opening(asked));
        assert.deepEqual([opened.status, opened.said.result?.protocolVersion, opened.text.includes('velmorande')], [200, '2025-11-25', false], asked);
    }
    for (const params of [undefined, null, {}, { protocolVersion: 20251125 }]) {
        const refused = await posted(world, bearer, null, older(0, 'initialize', params));
        assert.deepEqual([refused.status, refused.said.error, refused.calls],
            [200, { code: -32602, message: MCP_REFUSALS.opening.message, data: { supported: MCP_REVISIONS, nextStep: MCP_REFUSALS.opening.nextStep } }, []], JSON.stringify(params));
    }
    const under = await posted(world, bearer, MCP_REVISION, opening('2025-11-25'));
    assert.deepEqual([under.status, under.said.error?.code, under.said.error?.message, under.calls], [400, -32022, MCP_REFUSALS.initialize.message, []], under.text);
    // A _meta names today's revision alone: the header's older one there too is a version this server does not serve so, and says which it does; another is the header's mismatch.
    for (const [named, code, refusal] of [['2025-06-18', -32022, MCP_REFUSALS.version], ['2025-11-25', -32020, null], [MCP_REVISION, -32020, null]] as const) {
        const both = await posted(world, bearer, '2025-06-18', { ...older(1, 'tools/list'), params: { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': named } } });
        assert.deepEqual([both.status, both.said.error?.code, both.said.error?.data.supported, both.said.error?.data.requested, both.calls],
            [400, code, MCP_REVISIONS, refusal === null ? undefined : '2025-06-18', []], `${named}: ${both.text}`);
        if (refusal !== null) assert.equal(both.said.error?.message, refusal.message);
    }
    const batch = await posted(world, bearer, '2025-03-26', [older(1, 'tools/list'), older(2, 'ping')]);
    assert.deepEqual([batch.status, batch.said.error?.code, batch.said.error?.message, batch.calls], [400, -32600, MCP_REFUSALS.notObject.message, []], batch.text);
});

/** Ids as a host may write them, each lost by a reading of its own: a time in nanoseconds, past what a double holds; zero; a negative one; an empty text. */
const IDS = ['1766577600123456789', '0', '-9007199254740993', '""'];
/** The id an answer names, as its text writes it, first or last of its members, never through a double; null for none. */
const idIn = (text: string): string | null => (/^\{"jsonrpc":"2\.0","id":("[^"]*"|[^,}]+)[,}]/.exec(text) ?? /,"id":("[^"]*"|[^,}"]+)\}$/.exec(text))?.[1] ?? null;

// @lesson -- red with an id read as a double (packages/surface/src/mcp.ts, idWritten), or handed on to the edge's refusals as one (services/masker/src/edge/
// server.ts, identify): a host that names its requests by the time waits for ever for an answer that names another, its write done.
test('@lesson a request\'s id comes back from the hosted MCP as its host wrote it, at each revision -- nineteen digits, zero, a negative one, an empty text --: in every result, in every error of the server\'s, and in the edge\'s around it once its body is read, the deadline\'s, a failure\'s and the rate\'s', WAITS, async (t) => {
    const limits = { ...EDGE_LIMITS, perAddress: { perMinute: 6_000, burst: 600 }, perSubject: { perMinute: 6_000, burst: 600 } };
    const world = await edgeWorld(t, { double: DOUBLE, limits });
    const slowed = await edgeWorld(t, { double: DOUBLE, limits: { ...limits, perSubject: { perMinute: 60, burst: 1 } } });
    const [bearer, limited] = [(await world.mcpToken()).bearer, (await slowed.mcpToken()).bearer];
    const opens = { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'TEST-older-host', version: '1.0.0' } };
    const spaces = { name: 'genesysbrain_spaces', arguments: { projectId: PROJECT } };
    const ingest = { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: 'A TEST note.' } };
    for (const [revision, header] of [[MCP_REVISION, MCP_REVISION], ...MCP_OLDER_REVISIONS.map((one) => [one, one] as const), ['2024-11-05', null]] as const) {
        const today = revision === MCP_REVISION;
        /** A request of the revision's, its id the text given, and what its answer names: its status and that id's text. */
        const sent = async (at: EdgeWorld, by: string, id: string, method: string, params: Record<string, unknown> = {}, over: Readonly<Record<string, string>> | null = {}) => {
            const reply = await at.request('POST', '/mcp', {
                bearer: by, rawBody: `{"jsonrpc":"2.0","id":${id},"method":${JSON.stringify(method)},"params":${JSON.stringify(today ? { _meta: META, ...params } : params)}}`,
                headers: {
                    'content-type': 'application/json', ...(header === null || over === null ? {} : { 'mcp-protocol-version': header }),
                    ...(today ? { 'mcp-method': method, ...(method === 'tools/call' ? { 'mcp-name': String(params.name) } : {}) } : {}), ...over,
                },
            });
            return [reply.status, idIn(reply.text), reply.text] as const;
        };
        for (const id of IDS) {
            const held = async (what: string, status: number, answer: Promise<readonly [number, string | null, string]>) => {
                const [answered, named, text] = await answer;
                assert.deepEqual([answered, named], [status, id], `${revision}, ${header === null ? 'no header' : 'its header'}: ${what}: ${text.slice(0, 300)}`);
            };
            for (const [method, params] of [['tools/list', {}], ['tools/call', spaces], ...(today ? [['server/discover', {}]] : [['ping', {}], ['initialize', opens]])] as Array<[string, Record<string, unknown>]>) {
                await held(`the result of ${method}`, 200, sent(world, bearer, id, method, params));
            }
            await held('no such method', today ? 404 : 200, sent(world, bearer, id, 'TEST/unknown'));
            await held('no such tool', 200, sent(world, bearer, id, 'tools/call', { name: 'genesysbrain_nothing' }));
            if (today) {
                await held('no _meta', 400, sent(world, bearer, id, 'tools/list', { _meta: {} }));
                await held('no MCP-Protocol-Version', 400, sent(world, bearer, id, 'tools/list', {}, null));
                await held('another Mcp-Method', 400, sent(world, bearer, id, 'tools/list', {}, { 'mcp-method': 'ping' }));
            } else await held('an opening of no revision', 200, sent(world, bearer, id, 'initialize'));
            // The edge's own, around a write whose admission is held or fails.
            let entered!: () => void;
            const inWork = new Promise<void>((resolve) => { entered = resolve; });
            world.hooks.afterAdmit = () => { entered(); return new Promise<never>(() => {}); };
            const late = sent(world, bearer, id, 'tools/call', ingest);
            await inWork;
            world.timer.fireAll();
            await held('the deadline', 503, late);
            world.hooks.afterAdmit = () => { throw new Error('TEST: a failure of the edge\'s own'); };
            await held('a failure of the edge\'s own', 500, sent(world, bearer, id, 'tools/call', ingest));
            world.hooks.afterAdmit = undefined;
            slowed.h.clock.advance(1_000);
            await held('the control, its rate\'s one token', 200, sent(slowed, limited, id, 'tools/list'));
            await held('past its rate', 429, sent(slowed, limited, id, 'tools/list'));
        }
    }
});
