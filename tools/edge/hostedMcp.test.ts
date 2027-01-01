// The hosted MCP at the edge, with a host of the revision VERSION -- the older ones' in mcpEras.test.ts --, on the real servers and tables:
// server/discover and tools/list, deterministic, the hosted tools of the operations served alone, each once the credential's read alone holds;
// a dead or foreign credential 401 there and at a notification; tools/call of the ingest, masked, its key and its memory id the edge's, of a job's state, one call and one statement, and of
// the search, two calls, rows or an answer beside them; the transport's headers and the Origin checked, the Origin on every method; the
// audience the hosted MCP's, both ways; a refusal as isError. Each refusal beside the request that passes.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { JOB_READ, MEMBER_READ, WRITE_RECEIVED } from '../../packages/surface/src/operations/shared.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { connect as connectTls } from 'node:tls';
import { JOB_FIELDS_MAX_CHARACTERS, MASKER_PATHS, familyExits } from '../../packages/masker-wire/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { PostgresSessionStore } from '../../services/core/src/repositories/authenticationSessions.ts';
import { TEST_CLIENT_ID } from '../../services/core/src/repositories/testing/edgeCredentials.ts';
import { createSubjectSessions } from '../../services/core/src/session/subjectSessions.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { EDGE_RETRY_AFTER_SECONDS, problem as edgeProblem } from '../../services/masker/src/edge/answers.ts';
import { EDGE_LIMITS } from '../../services/masker/src/edge/limits.ts';
import { EDGE_DEADLINE_MS } from '../../services/masker/src/edge/server.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { classesOf } from '../sealed/testing/steps.ts';
import {
    SECOND_PAGE, WORLDS, answerScript, heldAlike, namesOf, pageOf, pageValues, phaseOf, questionOf, seeded, standing, surnameJudge, worldsEmbeddings, worldsRandom, worldsWorker, writtenPage,
    type Phase, type Reading, type World,
} from '../sealed/testing/twoWorlds.ts';
import { EDGE_HOST, OTHER, PROJECT, SPACE, SUBJECT, edgeWorld, mcpViewDocument, newMemoryId, type EdgeWorld } from './testing/world.ts';
import { answerWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { ANSWER_DOWN, ANSWER_MODEL_WAIT, MCP_REFUSALS, PROBLEMS, toolArgumentsStep, unknownParameter, type McpRefusal, type ProblemCode } from '../../packages/surface/src/index.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { MCP_REVISIONS } from '../../packages/surface/src/mcp.ts';
import { RELEASE } from '../../packages/surface/src/release.ts';
import { standsWhole } from '../sealed/testing/needles.ts';
import { PAYLOAD_FORMS, payloadIssue } from '../../packages/surface/src/payloadForms.ts';

/** What a reply asked in clear says under `policy`, as the masker answers it where no family is let out: masked, why, and each family's exit. */
const clearAsked = (degradedReason: string, policy: Parameters<typeof familyExits>[0]) => ({ requested: 'tls_clear', effective: 'masked', degradedReason, families: familyExits(policy) });
/** What a reply rendered at the edge says under `policy`: tls_clear, and each family's exit. */
const renderedAs = (policy: Parameters<typeof familyExits>[0]) => ({ requested: 'tls_clear', effective: 'tls_clear', families: familyExits(policy) });

const WAITS = { timeout: 60_000 };
const CANARY = 'Zorabel Nuvvik';
const DOUBLE = { names: [{ surface: CANARY, category: 'person' as const }] };
const VERSION = '2026-07-28';
/** A lowercase UUIDv4: the form of every key our code mints. */
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const META = { 'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
const SPACE_SHUT = spaceIdOf('shut');

const CHALLENGE = 'Bearer resource_metadata="https://edge.suite.example/.well-known/oauth-protected-resource/mcp"';
/** A credential the core refused: the challenge with invalid_token. */
const REFUSED = 'Bearer error="invalid_token", resource_metadata="https://edge.suite.example/.well-known/oauth-protected-resource/mcp"';

/** A request to /mcp, its transport's headers as a host sends them unless a case says otherwise; a notification has no id. */
function mcp(world: EdgeWorld, bearer: string | undefined, method: string, params: Record<string, unknown> = {}, headers: Record<string, string | null> = {}, id: number | null = 1) {
    const sent: Record<string, string> = Object.fromEntries(Object.entries({
        'mcp-protocol-version': VERSION, 'mcp-method': method, ...(method === 'tools/call' ? { 'mcp-name': String(params.name) } : {}), ...headers,
    }).filter((entry): entry is [string, string] => entry[1] !== null));
    return world.request('POST', '/mcp', { ...(bearer === undefined ? {} : { bearer }), headers: sent, body: { jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params: { _meta: META, ...params } } });
}

/** The masker's line of the last request it answered at the edge. */
const lastLine = (world: EdgeWorld) => JSON.parse(world.maskerLines.filter((line) => line.includes('"masker_edge_answered"')).at(-1) ?? '{}') as Record<string, unknown>;

/** The clients' writes' jobs: each write's page, held, its version's first stage beside it (the ingest by document's receipt) not among them. */
const jobs = async (world: EdgeWorld) => Number((await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'page'`)[0]?.n);

test('server/discover and tools/list: the revision\'s, the server named with its release, deterministic, the hosted tools of the operations served alone, each the view\'s definition; each once the credential\'s read alone holds, one call', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const discover = await mcp(world, bearer, 'server/discover');
    assert.equal(discover.status, 200, discover.text);
    const result = (discover.body as { result: Record<string, unknown> }).result;
    assert.deepEqual([result.resultType, result.supportedVersions, result.capabilities], ['complete', MCP_REVISIONS, { tools: {} }]);
    assert.deepEqual(result._meta, { 'io.modelcontextprotocol/serverInfo': { name: 'genesysbrain-edge', version: RELEASE } }, 'the installation\'s release, the document\'s it serves');
    const first = await mcp(world, bearer, 'tools/list');
    const second = await mcp(world, bearer, 'tools/list');
    assert.equal(first.text, second.text, 'deterministic');
    const tools = (first.body as { result: { tools: Array<{ name: string }> } }).result.tools;
    assert.deepEqual(tools.map((tool) => tool.name), ['genesysbrain_get_job', 'genesysbrain_ingest', 'genesysbrain_search', 'genesysbrain_spaces'], 'the operations the edge serves, the search and the list among them');
    const view = JSON.parse(Buffer.from(mcpViewDocument()).toString('utf8')) as { tools: Array<Record<string, unknown>> };
    for (const tool of tools) {
        const declared = view.tools.find((v) => v.server === 'hosted' && v.name === tool.name) as Record<string, unknown>;
        assert.deepEqual(tool, { name: declared.name, description: declared.description, inputSchema: declared.inputSchema, outputSchema: declared.outputSchema, annotations: declared.annotations });
    }
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/credential', '/v1/edge/credential', '/v1/edge/credential'], 'the credential\'s read alone, once a request');
    assert.deepEqual(world.calls.map((call) => JSON.parse(call.body.toString('utf8')).audience), ['edge-mcp', 'edge-mcp', 'edge-mcp']);
});

test('a credential dead or foreign at server/discover, tools/list and a notification -- minted by no one, a REST child, an MCP host\'s revoked, of a family closed, past its end --: 401 with the challenge, invalid_token, after the credential\'s read, one call, nothing answered; a live MCP host\'s token the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const child = await world.child();
    const revoked = await world.mcpToken();
    await world.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${bearerSecretHash(revoked.bearer)}`;
    const closed = await world.mcpToken();
    await world.h.scratch.sql`UPDATE core.oauth_refresh_families SET closed_at = created_at, closed_reason = 'revoked' WHERE refresh_family_id = ${closed.family}`;
    const expired = await world.mcpToken();
    world.h.clock.advance(900_001);
    const live = await world.mcpToken();
    const forged = `gbe_TEST${'A'.repeat(39)}`;
    const dead: Array<[string, string]> = [['minted by no one', forged], ['a REST child', child.bearer], ['revoked', revoked.bearer], ['of a family closed', closed.bearer], ['past its end', expired.bearer]];
    for (const [what, bearer] of dead) {
        for (const [method, id] of [['server/discover', 1], ['tools/list', 1], ['notifications/initialized', null]] as const) {
            world.calls.length = 0;
            const reply = await mcp(world, bearer, method, {}, {}, id);
            assert.deepEqual([reply.status, (reply.body as { code?: string }).code, reply.headers['www-authenticate']], [401, 'unauthorized', REFUSED], `${what}, ${method}: ${reply.text}`);
            assert.doesNotMatch(reply.text, /genesysbrain_ingest|supportedVersions/, `${what}, ${method}: nothing answered`);
            assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/credential'], `${what}, ${method}: the credential's read alone`);
            assert.deepEqual([lastLine(world).status, lastLine(world).coreCalls], [401, 1], `${what}, ${method}: its line`);
        }
    }
    // The control: the live token at each, its answer whole.
    assert.equal((await mcp(world, live.bearer, 'server/discover')).status, 200);
    assert.equal(((await mcp(world, live.bearer, 'tools/list')).body as { result: { tools: unknown[] } }).result.tools.length, 4);
    assert.equal((await mcp(world, live.bearer, 'notifications/initialized', {}, {}, null)).status, 202);
});

test('tools/call of genesysbrain_ingest with an MCP host\'s credential: masked, the job its result, the key made by the edge; the canary nowhere in the core; whose it is, then its admissions and its enqueue, one statement each; then genesysbrain_get_job, one call and one statement', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    world.h.log.clear();
    const called = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY} at noon.` } });
    assert.equal(called.status, 200, called.text);
    const result = (called.body as { result: { isError?: boolean; structuredContent: { jobId: string; status: string; repeated: boolean } } }).result;
    assert.equal(result.isError, undefined, called.text);
    assert.deepEqual([result.structuredContent.status, result.structuredContent.repeated], ['Accepted', false]);
    // At the harness's first instant, as in half of all, the same call may have been sent before under another key: an admission more (sameCall.test.ts).
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/credential', '/v1/edge/admission', '/v1/edge/admission', '/v1/ingest']);
    assert.equal(world.statements().length, 4);
    for (const call of world.calls.slice(0, 3)) assert.equal(JSON.parse(call.body.toString('utf8')).audience, 'edge-mcp', 'the hosted MCP\'s audience');
    for (const call of world.calls) assert.equal(call.headers['idempotency-key'], undefined, 'the key the edge made never on the channel: its digest the admission\'s');
    assert.deepEqual(await world.holding(CANARY), [], 'no clear text in the core');
    const [job] = await world.h.scratch.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.match(job?.memory_id ?? '', /^[0-7][a-f0-9]{31}$/, 'the memory id the edge made, in a client\'s form');
    assert.ok((await world.holding(job!.memory_id)).includes('core.ingest_jobs'), 'the positive control: the memory id where it goes');
    world.calls.length = 0;
    world.h.log.clear();
    const state = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId: result.structuredContent.jobId } });
    assert.equal(state.status, 200, state.text);
    assert.deepEqual((state.body as { result: { structuredContent: { jobId: string; state: string } } }).result.structuredContent.state, 'queued');
    assert.deepEqual([world.calls.length, world.statements().length], [1, 1], 'one call, one statement');
});

test('@lesson tools/call of genesysbrain_get_job names its fields of the job\'s closed list alone: one the edge does not serve is isError invalid_request before the core is asked, its name in no call, statement or line; the job\'s own fields, one call and one statement, a field asked twice asked once', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const ingested = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: 'A note.' } });
    const { jobId } = (ingested.body as { result: { structuredContent: { jobId: string } } }).result.structuredContent;
    for (const fields of ['tessaCoppervale', 'state,amount12500', 'Tessa Coppervale', '12,500.00 EUR', 'TessaCoppervale'.padEnd(43, 'A')]) {
        world.calls.length = 0;
        world.h.log.clear();
        const lines = world.h.lines.length;
        const asked = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId, fields } });
        assert.deepEqual([toolSaid(asked), world.calls.length, world.statements().length], ['invalid_request', 0, 0], fields);
        assert.match(toolDetail(asked), /\$\.fields: /, `${fields}: the argument named`);
        const sent = `${JSON.stringify(world.calls)}\n${JSON.stringify(world.h.lines.slice(lines))}\n${world.maskerLines.join('\n')}\n${JSON.stringify(asked.body)}`;
        assert.ok(!sent.includes('Coppervale') && !sent.includes('amount12500') && !standsWhole(sent, '500.00'), `${fields}: in no call, line nor result`);
    }
    // A job's every field asked thousands of times: refused by its length before it is split, the core not asked.
    world.calls.length = 0;
    const long = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId, fields: `${'state,'.repeat(2000)}attempts` } });
    assert.deepEqual([toolSaid(long), world.calls.length], ['invalid_request', 0], JSON.stringify(long.body).slice(0, 300));
    assert.match(toolDetail(long), new RegExp(`\\$\\.fields: longer than ${JOB_FIELDS_MAX_CHARACTERS}`));
    world.calls.length = 0;
    world.h.log.clear();
    const chosen = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId, fields: 'state,attempts' } });
    const job = (chosen.body as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent;
    assert.deepEqual([Object.keys(job).sort(), world.calls.length, world.statements().length], [['attempts', 'jobId', 'state'], 1, 1], 'the control: its own fields');
    // A field asked twice is sent to the core once, which reads the job as with it once: as the core's own route answers it.
    world.calls.length = 0;
    world.h.log.clear();
    const twice = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId, fields: 'state,state,attempts' } });
    const once = (twice.body as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent;
    assert.deepEqual([Object.keys(once).sort(), world.calls.length, world.statements().length], [['attempts', 'jobId', 'state'], 1, 1], JSON.stringify(twice.body));
});

// @lesson -- red with the hosted MCP naming a refusal by its path as the whole arguments (services/masker/src/edge/mcp/server.ts, placesOf):
// a host's model hears that its call was refused, and not which argument. And with its line telling no place (toldLine): whoever runs the
// installation finds the request by its id, and not what was wrong in it.
test('@lesson an argument the masking or the edge\'s reader refuses is named by its place in the hosted MCP\'s result, $.question and $.content, and on the edge\'s line, never by what it holds', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const ILL_FORMED = payloadIssue('search', { path: '/question', code: 'mask_input_refused' })!.message;
    const asked = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, question: 'Where is TEST \ud800 the lease?', spaces: [SPACE] } });
    assert.deepEqual([toolSaid(asked), toolDetail(asked)], ['invalid_request', `the tool's arguments: $.question: mask_input_refused (${ILL_FORMED})`], JSON.stringify(asked.body));
    const told = () => { const { refusal, place } = lastLine(world); return [refusal, place]; };
    assert.deepEqual(told(), ['mask_input_refused', '/question']);
    const wrote = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: 'A TEST note \udc00 of a lease.' } });
    assert.deepEqual([toolSaid(wrote), toolDetail(wrote)], ['invalid_request', `the tool's arguments: $.content: mask_input_refused (${ILL_FORMED})`], JSON.stringify(wrote.body));
    assert.deepEqual(told(), ['mask_input_refused', '/content']);
    const empty = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: '' } });
    assert.deepEqual([toolSaid(empty), toolDetail(empty), told()], ['invalid_request', `the tool's arguments: $.content: payload_invalid (${PAYLOAD_FORMS.ingest['/content']})`, [undefined, '/content']], JSON.stringify(empty.body));
    assert.ok(!JSON.stringify([asked.body, wrote.body]).includes('lease'), 'never what the arguments hold');
});

// @lesson -- red with the edge's list silent on the release (services/core/src/http/edgeRoutes.ts, internalEdgeListSpaces), the masker
// refusing a Space that says it (packages/masker-wire/src/edge.ts, isEdgeSpacesAnswer), or the tool's view without it
// (packages/surface/src/schemas/projects.ts, ReadableSpace): a host learns which marked name may pass only after it asked, from marksUnused.
test('@lesson tools/call of genesysbrain_spaces with an MCP host\'s credential, and the REST edge\'s GET .../spaces with a child: the Spaces the subject may read, as listSpaces answers them, each beside its project\'s release of names, forbidden by default and on_request once its switch is set, held by the tool\'s output schema, which the tool\'s description names; a deleted one and one it is no member of out, another project\'s none; one call and one statement each', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const w = rows(world.h);
    await w.space(PROJECT, 'second');
    await w.space(PROJECT, 'gone');
    await w.member(PROJECT, 'gone', SUBJECT);
    await world.h.scratch.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PROJECT} AND cluster_id = 'gone'`;
    const { bearer } = await world.mcpToken();
    const listed = await mcp(world, bearer, 'tools/list');
    const tool = (listed.body as { result: { tools: Array<{ name: string; description: string; outputSchema: Json }> } }).result.tools.find((each) => each.name === 'genesysbrain_spaces')!;
    assert.match(tool.description, /\brelease\b/u, 'the tool says it lists the release');
    const as = (released: readonly string[]) => Object.fromEntries(['PERSON', 'ORGANIZATION', 'LOCATION'].map((family) => [family, released.includes(family) ? 'on_request' : 'forbidden']));
    const child = await world.child();
    const both = async (release: unknown) => {
        world.calls.length = 0;
        world.h.log.clear();
        const called = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_spaces', arguments: { projectId: PROJECT } });
        assert.equal(called.status, 200, called.text);
        const result = (called.body as { result: { isError?: boolean; structuredContent: unknown } }).result;
        assert.deepEqual([result.isError, result.structuredContent], [undefined, { data: [{ spaceId: SPACE, name: 'A Space', release }] }], called.text);
        assert.deepEqual(validate(result.structuredContent as Json, tool.outputSchema, resolverOf(tool.outputSchema)), [], 'it holds the tool\'s output schema');
        assert.deepEqual([world.calls.map((call) => call.path), world.statements().length], [['/v1/edge/spaces'], 1], 'one call, one statement');
        assert.equal(JSON.parse(world.calls[0]!.body.toString('utf8')).audience, 'edge-mcp');
        world.calls.length = 0;
        world.h.log.clear();
        const rest = await world.request('GET', `/v1/projects/${PROJECT}/spaces`, { bearer: child.bearer });
        assert.deepEqual([rest.status, rest.body], [200, { data: [{ spaceId: SPACE, name: 'A Space', release }] }], rest.text);
        assert.deepEqual([world.calls.map((call) => call.path), world.statements().length], [['/v1/edge/spaces'], 1]);
    };
    await both(as([]));
    await releaseNames(world.h.scratch, PROJECT, ['PERSON']);
    await both(as(['PERSON']));
    assert.deepEqual((await world.request('GET', `/v1/projects/${OTHER}/spaces`, { bearer: child.bearer })).body, { data: [] }, 'another project\'s Space of the same id, none');
    const absent = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_spaces', arguments: { projectId: projectIdOf('absent') } });
    assert.equal(toolSaid(absent), 'project_not_found');
});

/** The edge's limits with a subject's burst of two, every other limit out of the way. */
const BURST_OF_TWO = { perAddress: { perMinute: 6_000, burst: 600 }, total: { perMinute: 6_000, burst: 600 }, perSubject: { perMinute: 60, burst: 2 }, answer: { perMinute: 6_000, burst: 600 }, addresses: 10, subjects: 10 };

/** What a tools/call answered: the tool's refusal's code, or its result's status. */
const toolSaid = (reply: { readonly body: unknown }) => {
    const { result } = reply.body as { result: { isError?: boolean; content: Array<{ text: string }>; structuredContent?: { status?: string; state?: string } } };
    return result.isError === true ? (JSON.parse(result.content[0]!.text) as { code: string }).code : result.structuredContent?.status ?? result.structuredContent?.state;
};
/** A refused tool's detail, as its result's text carries it. */
const toolDetail = (reply: { readonly body: unknown }): string => String((JSON.parse((reply.body as { result: { content: Array<{ text: string }> } }).result.content[0]!.text) as { detail?: string }).detail);

// @lesson -- red with the hosted MCP's ingest not paced by its request's time (services/masker/src/edge/mcp/server.ts, callTool: the
// request's clock handed to edgeIngest): a page its masker cannot read in its call's time answered as its deadline's, sent again whole.
test('@lesson a page its masker cannot read in its call\'s time at the hosted MCP: genesysbrain_ingest refused content_too_long naming content_too_slow at $.content, the second request never sent', WAITS, async (t) => {
    const double = nerDouble(DOUBLE);
    const advance = { by: (_ms: number) => {} };
    const slow = { identity: double.identity, maxChars: double.maxChars, detect: (texts: readonly string[], signal: AbortSignal) => { advance.by(15_000); return double.detect(texts, signal); } };
    const world = await edgeWorld(t, { ner: slow, harnessDurations: true });
    advance.by = (ms) => world.h.clock.advance(ms);
    const { bearer } = await world.mcpToken();
    const content = `Met ${CANARY} at the pier. `.repeat(Math.ceil(5_600 / 26));
    const wrote = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content } });
    assert.deepEqual([toolSaid(wrote), toolDetail(wrote), double.calls.length], ['content_too_long', "the tool's arguments: $.content: content_too_slow", 1], JSON.stringify(wrote.body));
});

// @lesson -- red with the text of an answer not from the memory, or of no answer, other than its structured content
// (services/masker/src/edge/mcp/server.ts): a model reading the hosted tool's text reads no answer.
test('@lesson tools/call of genesysbrain_search with an MCP host\'s credential: the page its ingest wrote found, the rows masked as stored, two calls under the hosted MCP\'s audience; asked in clear, masked and said so, every family by the host until an administrator approves it, then rendered beside its tags, in the result and in the text a model reads, each family by the project\'s switch and the host\'s app; a Space its subject may not read isError not_a_member, the admission alone; an answer and its reason asked, each its member beside the rows, two calls, an answer beyond the memory false as stated on no row and no answer with its cause and next step, each in the text a model reads too; `self` beside the question isError invalid_request by the tool\'s schema, no call and nothing masked', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const ingested = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} signed the lease of the Kelmarsh depot.` } });
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const worker = await world.worker(t);
    await worker.ended(3);
    const searched = (args: Record<string, unknown>) => mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, question: `What did ${CANARY} sign?`, spaces: [SPACE], ...args } });
    world.calls.length = 0;
    const found = await searched({});
    const { result } = found.body as { result?: { isError?: boolean; structuredContent: { data: Array<{ text: string }>; partial: boolean; presentation: unknown } } };
    assert.ok(result !== undefined && result.isError === undefined, `the tool's result: ${found.text}`);
    assert.match(String(result.structuredContent.data[0]?.text), /^\[PERSON_[0-9a-f]{16}\] signed the lease of the Kelmarsh depot\.$/u);
    assert.deepEqual([result.structuredContent.partial, result.structuredContent.presentation], [false, { requested: 'masked', effective: 'masked' }]);
    assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search']);
    assert.equal(JSON.parse(world.calls[0]!.body.toString('utf8')).audience, 'edge-mcp', 'the hosted MCP\'s audience');
    // Asked in clear by a host no administrator registered, so none approved: every family masked by the host, and said so.
    let values: unknown = null;
    const clearTold = async () => {
        world.calls.length = 0;
        const clear = (await searched({ consent: { mode: 'clear' } })).body as { result: { content: Array<{ text: string }>; structuredContent: { presentation: unknown; data: Array<{ values?: unknown }> } } };
        const text = JSON.parse(clear.result.content[0]!.text) as { presentation: unknown; data: Array<{ values?: unknown }> };
        assert.deepEqual([text.presentation, text.data[0]?.values], [clear.result.structuredContent.presentation, clear.result.structuredContent.data[0]?.values], 'and the text a model reads');
        assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search'], 'two calls');
        values = clear.result.structuredContent.data[0]?.values ?? null;
        return clear.result.structuredContent.presentation as { families: Record<string, unknown> };
    };
    const unregistered = await clearTold();
    assert.deepEqual(unregistered, clearAsked('HOST_UNVERIFIED', { forbidden: [], key: null, app: null, host: 'unverified' }));
    assert.deepEqual(unregistered.families.PERSON, { exit: 'forbidden', by: ['host'] });
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE_SHUT}, 'A Space of others')`;
    world.calls.length = 0;
    const shut = await searched({ spaces: [SPACE, SPACE_SHUT] });
    assert.deepEqual([shut.status, toolSaid(shut), world.calls.map((call) => call.path)], [200, 'not_a_member', ['/v1/edge/search-admission']], shut.text);
    // An answer and its reason, each its member beside the rows, as the REST edge answers it: the direct answer, then the agent's.
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten(`${person} signed the lease.`, [1])
        : answerWritten(`${person} signed the lease.`, [1])) });
    for (const want of ['answer', 'reason'] as const) {
        world.calls.length = 0;
        const answered = await searched({ want });
        const result = (answered.body as { result: { isError?: boolean; structuredContent: { answer?: Record<string, unknown>; data: unknown[] }; content: Array<{ text: string }> } }).result;
        assert.equal(result.isError, undefined, `${want}: ${answered.text}`);
        assert.deepEqual([result.structuredContent.answer?.want, result.structuredContent.answer?.text, result.structuredContent.answer?.reasoned, result.structuredContent.answer?.restsOn],
            [want, `${person} signed the lease.`, want === 'reason', [{ documentId: passage!.document_id, ordinal: passage!.ordinal }]], `${want}: its member`);
        assert.ok(result.structuredContent.data.length >= 1, `${want}: the rows beside it`);
        assert.deepEqual((JSON.parse(result.content[0]!.text) as { answer?: unknown }).answer, result.structuredContent.answer, `${want}: and in the text a model reads`);
        assert.deepEqual(world.calls.map((call) => call.path), ['/v1/edge/search-admission', '/v1/edge/search'], `${want}: two calls`);
    }
    // An answer beyond the memory, from what the model knows, the person's name in it the user's data: its member false as stated, on no row.
    const known = (name: string) => `From what I know, ${name} leases depots; the memory does not hold it.`;
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'knowledge') : answerWritten(known(CANARY), [], 'knowledge')) });
    const beyond = (await searched({ want: 'reason' })).body as { result: { structuredContent: { answer?: unknown }; content: Array<{ text: string }> } };
    assert.deepEqual(beyond.result.structuredContent.answer,
        { want: 'reason', text: known(person), stated: false, from: 'knowledge', complete: false, partialReads: [], reasoned: true, steps: 10, restsOn: [], handles: [] }, 'beyond the memory: its member');
    assert.ok(!beyond.result.content[0]!.text.includes(CANARY), 'beyond the memory: the name in no text the host reads');
    assert.deepEqual(JSON.parse(beyond.result.content[0]!.text), beyond.result.structuredContent, 'beyond the memory: the text a model reads, its structured content');
    // No answer: the model declines the agent's step; the answer says so, its cause and what to do next, in the text a model reads too.
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('', [], 'unknown')) } : { declined: 'TEST declined' });
    const none = (await searched({ want: 'answer' })).body as { result: { structuredContent: { answer?: { text?: string; stated?: boolean; noAnswer?: unknown } }; content: Array<{ text: string }> } };
    const ended = none.result.structuredContent.answer;
    assert.deepEqual([ended?.text, ended?.stated, ended?.noAnswer], ['No answer: the model declined to answer this question. Ask it in other words, or read the rows the search found.', false,
        { cause: 'model_declined', action: 'fix_request' }], JSON.stringify(none));
    assert.deepEqual(JSON.parse(none.result.content[0]!.text), none.result.structuredContent, 'no answer: the text a model reads, its structured content');
    world.model.script = null;
    world.calls.length = 0;
    // A name the asker writes beside the question is no argument of the tool: its schema refuses it before the core or the model reads it.
    const read = world.ner.calls.length;
    const named = await searched({ self: CANARY });
    assert.deepEqual([toolSaid(named), world.calls.length, world.ner.calls.length - read], ['invalid_request', 0, 0], named.text);
    assert.deepEqual(await world.holding(CANARY), [], 'the person nowhere in the core');
    // The host's levels, read in the admission's one statement: registered and not approved, the host still; approved, each family as the
    // project's switch and the host's app allow; the app forbidding, every family by it, and none by the host while it is approved.
    const appId = await world.hostApp(TEST_CLIENT_ID, null);
    assert.deepEqual(await clearTold(), clearAsked('HOST_UNVERIFIED', { forbidden: [], key: null, app: 'on_request', host: 'unverified' }), 'registered, not approved');
    assert.equal(values, null, 'registered, not approved: no value beside a tag');
    await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${appId}`;
    assert.deepEqual(await clearTold(), renderedAs({ forbidden: [], key: null, app: 'on_request', host: 'approved' }), 'approved');
    assert.deepEqual(values, [{ tag: person, value: CANARY }], 'approved: the name beside its tag');
    await world.h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES (${PROJECT}, 'PERSON', 'forbidden')`;
    const switched = await clearTold();
    assert.deepEqual(switched, renderedAs({ forbidden: ['PERSON'], key: null, app: 'on_request', host: 'approved' }), 'a switch');
    assert.deepEqual([switched.families.PERSON, switched.families.EMAIL, values], [{ exit: 'forbidden', by: ['project'] }, { exit: 'on_request' }, [{ tag: person, reason: 'not_output' }]]);
    await world.h.scratch.sql`UPDATE core.apps SET clear_policy = 'forbidden' WHERE app_id = ${appId}`;
    assert.deepEqual(await clearTold(), clearAsked('POLICY_REQUIRES_MASKED', { forbidden: ['PERSON'], key: null, app: 'forbidden', host: 'approved' }), 'the host\'s app forbidding');
    assert.equal(values, null, 'the host\'s app forbidding: no value beside a tag');
    await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'unverified' WHERE app_id = ${appId}`;
    const shutTwice = await clearTold();
    assert.deepEqual(shutTwice, clearAsked('HOST_UNVERIFIED', { forbidden: ['PERSON'], key: null, app: 'forbidden', host: 'unverified' }), 'the approval taken back');
    assert.deepEqual(shutTwice.families.PERSON, { exit: 'forbidden', by: ['project', 'app', 'host'] });
    assert.deepEqual(await world.holding(CANARY), [], 'rendered for the host, the person nowhere in the core nor in what it sent the masker');
});

// @lesson -- red with the mark handed to the core or to no destination (services/masker/src/edge/work.ts, edgeSearch), or the released
// answer masked again or read by the core (services/masker/src/calls/releaseCall.ts; edge/work.ts, releasedPart): a host's model asks for a
// name in clear and the core reads it or a word the model wrote, or the host and curl read not what the model wrote.
test('@lesson a mark at the edge, by the hosted MCP for a host an administrator approved and by curl: the name shown to the release\'s destination alone, once a request; the answer as the model wrote it, rendered in the masker\'s TLS beside the tag of a name it was shown masked, where it comes from; no place of the core holds the name or a word the model wrote; a name of a refused kind isError clear_refused, before the core is asked', WAITS, async (t) => {
    const ORG = 'Halvercombe Lettings';
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    const release = releaseDouble((call) => ({ answer: directWritten(`${ORG} leased it to ${personIn(call.prompt)}, TESTWROTE.`, [1]), json: true }));
    const world = await edgeWorld(t, { double: { names: [...DOUBLE.names, { surface: ORG, category: 'organization' }] }, release });
    await releaseNames(world.h.scratch, PROJECT);
    const { bearer } = await world.mcpToken();
    const ingested = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} leased the Kelmarsh depot from ${ORG}.` } });
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const worker = await world.worker(t);
    await worker.ended(3);
    await world.hostApp(TEST_CLIENT_ID, null, { approval: 'approved' });
    world.model.script = () => undefined;
    const asking = { question: 'Who leased the Kelmarsh depot?', spaces: [SPACE], want: 'answer', consent: { mode: 'clear' } };
    const searched = (clear: readonly string[]) => mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, ...asking, clear } });
    type Told = { readonly text: string; readonly values?: unknown; readonly from?: string; readonly marksUnused?: number };
    const marked = await searched([ORG]);
    const answer = (marked.body as { result: { isError?: boolean; structuredContent: { answer?: Told } } }).result;
    assert.equal(answer.isError, undefined, marked.text);
    const told = answer.structuredContent.answer;
    const person = personIn(release.calls[0]!.prompt);
    assert.deepEqual([told?.text, told?.values, told?.from, told?.marksUnused, release.calls.length, world.model.attempts.length],
        [`${ORG} leased it to ${person}, TESTWROTE.`, [{ tag: person, value: CANARY }], 'memory', 0, 1, 0], `shown once, to the destination alone, rendered for the host: ${marked.text}`);
    // curl, the same mark: a request of its own, its release its own.
    const { bearer: child } = await world.child();
    const curled = await world.curl('POST', `/v1/projects/${PROJECT}/search`, { bearer: child, body: { ...asking, clear: [ORG] } });
    assert.equal(curled.status, 200, curled.text);
    const rest = (JSON.parse(curled.text) as { answer?: Told }).answer;
    assert.deepEqual([rest?.text, rest?.values, rest?.from, release.calls.length], [`${ORG} leased it to ${person}, TESTWROTE.`, [{ tag: person, value: CANARY }], 'memory', 2], curled.text);
    assert.deepEqual([...await world.holding(ORG), ...await world.holding('TESTWROTE')], [], 'no place of the core holds the name or what the model wrote, nor what it sent the masker');
    world.calls.length = 0;
    const card = await searched(['4111 1111 1111 1111']);
    assert.deepEqual([toolSaid(card), world.calls.length, release.calls.length], ['clear_refused', 0, 2], card.text);
});

// @lesson -- red with a released answer's tag no writing holds read as a form two names share with no roots to know it by
// (services/masker/src/edge/render.ts, renderAnswer): a released answer's rendering holds no roots, and the request fails at the edge.
test('@lesson at the edge, a released answer that writes a tag no writing holds -- one its model made up --: the tag beside not_held, the request answered', WAITS, async (t) => {
    const ORG = 'Halvercombe Lettings';
    const made = '[PERSON_0123456789abcdef]';
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} leased it to ${made}, TESTWROTE.`, [1]), json: true }));
    const world = await edgeWorld(t, { double: { names: [...DOUBLE.names, { surface: ORG, category: 'organization' }] }, release });
    await releaseNames(world.h.scratch, PROJECT);
    const { bearer } = await world.mcpToken();
    const ingested = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} leased the Kelmarsh depot from ${ORG}.` } });
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const worker = await world.worker(t);
    await worker.ended(3);
    await world.hostApp(TEST_CLIENT_ID, null, { approval: 'approved' });
    world.model.script = () => undefined;
    const marked = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, question: 'Who leased the Kelmarsh depot?', spaces: [SPACE],
        want: 'answer', consent: { mode: 'clear' }, clear: [ORG] } });
    const answer = (marked.body as { result: { isError?: boolean; structuredContent: { answer?: { readonly text: string; readonly values?: unknown } } } }).result;
    assert.equal(answer.isError, undefined, marked.text);
    assert.deepEqual([answer.structuredContent.answer?.text, answer.structuredContent.answer?.values], [`${ORG} leased it to ${made}, TESTWROTE.`, [{ tag: made, reason: 'not_held' }]], marked.text);
});

// @lesson -- red with what a direct answer's release found of its question lost where it left a part (services/masker/src/calls/
// releaseCall.ts, keepPart; edge/work.ts; services/core/src/answer/serve.ts, part): the host and curl read the agent's answer alone.
test('@lesson at the edge, a direct answer\'s release that answers part of its question tells the core that alone: the agent reads on, masked, and beside its answer the host and curl read what the release found, as its model wrote it, a tag it wrote beside its value; no place of the core holds it', WAITS, async (t) => {
    const ORG = 'Halvercombe Lettings';
    const personIn = (prompt: string) => /^\[1\] [^\n]*?(\[PERSON_[0-9a-f]{16}\])/mu.exec(prompt)?.[1] ?? '[PERSON_absent]';
    let sent = 0;
    const release = releaseDouble((call) => (++sent > 2 ? { failed: 'unavailable' }
        : { answer: directWritten(`${ORG} leased it to ${personIn(call.prompt)}, TESTWROTE.`, [1], 'memory', ['when it was leased']), json: true }));
    const world = await edgeWorld(t, { double: { names: [...DOUBLE.names, { surface: ORG, category: 'organization' }] }, release });
    await releaseNames(world.h.scratch, PROJECT);
    const { bearer } = await world.mcpToken();
    const ingested = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} leased the Kelmarsh depot from ${ORG}.` } });
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const worker = await world.worker(t);
    await worker.ended(3);
    await world.hostApp(TEST_CLIENT_ID, null, { approval: 'approved' });
    world.model.script = () => ({ text: JSON.stringify(answerWritten('TEST-the-agent-read-on', [1])) });
    const asking = { question: 'Who leased the Kelmarsh depot, and when?', spaces: [SPACE], want: 'answer', consent: { mode: 'clear' }, clear: [ORG] };
    type Told = { readonly text: string; readonly part?: unknown; readonly releasedPart?: unknown };
    const marked = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, ...asking } });
    const told = (marked.body as { result: { isError?: boolean; structuredContent: { answer?: Told } } }).result;
    assert.equal(told.isError, undefined, marked.text);
    const person = personIn(release.calls[0]!.prompt);
    const found = { from: 'memory', text: `${ORG} leased it to ${person}, TESTWROTE.`, values: [{ tag: person, value: CANARY }] };
    const answer = told.structuredContent.answer;
    assert.deepEqual([answer?.text, answer?.part, answer?.releasedPart, release.calls.length], ['TEST-the-agent-read-on', undefined, found, 1], marked.text);
    const { bearer: child } = await world.child();
    const curled = await world.curl('POST', `/v1/projects/${PROJECT}/search`, { bearer: child, body: asking });
    assert.equal(curled.status, 200, curled.text);
    const rest = (JSON.parse(curled.text) as { answer?: Told }).answer;
    assert.deepEqual([rest?.text, rest?.part, rest?.releasedPart, release.calls.length], ['TEST-the-agent-read-on', undefined, found, 2], curled.text);
    // A release that fails finds nothing: the agent's answer alone.
    const failed = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, ...asking } });
    const alone = (failed.body as { result: { structuredContent: { answer?: Told } } }).result.structuredContent.answer;
    assert.deepEqual([alone?.text, alone?.part, alone?.releasedPart, release.calls.length], ['TEST-the-agent-read-on', undefined, undefined, 3], failed.text);
    assert.deepEqual([...await world.holding(ORG), ...await world.holding('TESTWROTE')], [], 'no place of the core holds what the release found');
});

// @lesson -- red with a released part opened whatever the member's candidates (services/masker/src/edge/work.ts, releasedPart): a core that
// lists the answer's candidates otherwise than the release picked among tells the reader its answer rests on rows it never rested on.
test('@lesson at the edge a released part opens beside the candidates it picked among alone: a core that hands the member other ones is the masker\'s refusal, the answer never rendered', WAITS, async (t) => {
    const ORG = 'Halvercombe Lettings';
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} leased it.`, [1]), json: true }));
    const world = await edgeWorld(t, { double: { names: [...DOUBLE.names, { surface: ORG, category: 'organization' }] }, release });
    await releaseNames(world.h.scratch, PROJECT);
    const { bearer } = await world.mcpToken();
    const ingested = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} leased the Kelmarsh depot from ${ORG}.` } });
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const worker = await world.worker(t);
    await worker.ended(3);
    world.model.script = () => undefined;
    world.hooks.afterSearch = (answer) => {
        if (!answer.ok || answer.value.answer === undefined || !('released' in answer.value.answer)) return answer;
        const member = answer.value.answer;
        return { ...answer, value: { ...answer.value, answer: { ...member, released: { ...member.released, restsOn: [] } } } };
    };
    const { bearer: child } = await world.child();
    const asking = { question: 'Who leased the Kelmarsh depot?', spaces: [SPACE], want: 'answer', consent: { mode: 'clear' }, clear: [ORG] };
    const curled = await world.curl('POST', `/v1/projects/${PROJECT}/search`, { bearer: child, body: asking });
    world.hooks.afterSearch = undefined;
    assert.equal(release.calls.length, 1, 'released');
    assert.notEqual(curled.status, 200, curled.text);
    assert.equal(lastLine(world).refusal, 'material_unauthentic', JSON.stringify(lastLine(world)));
});

// @lesson -- red with the detail of an answer's refusal left out of the hosted MCP's result (services/masker/src/edge/mcp/server.ts,
// answeredResult): a host's model reads that its answer is down or must wait, and no word of what to do next.
test('@lesson an answer genesysbrain_search cannot give says what to do next in the text a host\'s model reads, as the REST edge says it: its model misconfigured or stopped, isError answer_unavailable, ask_rows and ANSWER_DOWN; its model unavailable, isError unavailable, retry and ANSWER_MODEL_WAIT', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const { bearer: child } = await world.child();
    const asked = { question: `What did ${CANARY} sign?`, spaces: [SPACE], want: 'answer' };
    const cases = [
        [{ misconfigured: 'invalid_api_key' }, 'answer_unavailable', 'ask_rows', ANSWER_DOWN], [{ stop: 'tenant_erased' }, 'answer_unavailable', 'ask_rows', ANSWER_DOWN],
        [{ fail: 'server_error' }, 'unavailable', 'retry', ANSWER_MODEL_WAIT],
    ] as const;
    for (const [outcome, code, action, detail] of cases) {
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? outcome : undefined);
        const called = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, ...asked } });
        const { result } = called.body as { result: { isError?: boolean; content: Array<{ text: string }> } };
        const said = JSON.parse(result.content[0]!.text) as { code?: string; action?: string; detail?: string };
        assert.deepEqual([called.status, result.isError, said.code, said.action, said.detail], [200, true, code, action, detail], `${JSON.stringify(outcome)}: ${called.text}`);
        // The control: the REST edge's refusal of the same request, its detail the same text.
        const rest = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer: child, body: asked, operationId: 'edgeSearch' });
        const body = rest.body as { code?: string; action?: string; detail?: string };
        assert.deepEqual([rest.status, body.code, body.action, body.detail], [503, code, action, detail], `the REST edge, ${JSON.stringify(outcome)}: ${rest.text}`);
    }
    world.model.script = null;
});

test('@lesson a Space its subject may not read is said to the host by its position, in the refusal\'s text: the search\'s first, a later one, several, never the Space and no other member its problem carries; a person\'s name where a Space goes refused by the tool\'s schema, invalid_request, never said back; a refusal about no Space says none, the Space read the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const { sql } = world.h.scratch;
    await sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE_SHUT}, 'A Space of others')`;
    const absent = spaceIdOf('absent');
    const searched = async (spaces: readonly string[]) => {
        const reply = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, question: 'Where is the depot?', spaces } });
        const { result } = reply.body as { result: { isError?: boolean; content: Array<{ text: string }>; structuredContent?: unknown } };
        assert.ok(![SPACE_SHUT, absent, 'zorabel_nuvvik'].some((written) => reply.text.includes(written)), reply.text);
        return [result.isError, result.structuredContent === undefined, JSON.parse(result.content[0]!.text)];
    };
    const refused = { code: 'not_a_member', title: 'Not a member', action: 'ask_admin', retryable: false, nextStep: PROBLEMS.not_a_member.nextStep };
    assert.deepEqual(await searched([SPACE_SHUT]), [true, true, { ...refused, spacePositions: [0] }], 'the first');
    assert.deepEqual(await searched([SPACE, SPACE_SHUT]), [true, true, { ...refused, spacePositions: [1] }], 'a later one');
    assert.deepEqual(await searched([SPACE_SHUT, SPACE, absent]), [true, true, { ...refused, spacePositions: [0, 2] }], 'several');
    const bySchema = {
        code: 'invalid_request', title: 'Invalid request', action: 'fix_request', retryable: false,
        detail: 'the tool\'s arguments do not hold its input schema: $.spaces[2]: does not match ^space_[a-f0-9]{24}$', nextStep: toolArgumentsStep('genesysbrain_search'),
    };
    assert.deepEqual(await searched([SPACE_SHUT, SPACE, 'zorabel_nuvvik']), [true, true, bySchema], 'a person\'s name where a Space goes, by the tool\'s schema');
    world.hooks.afterAdmitSearch = () => ({ ok: false, refusal: { status: 403, code: 'not_a_member', openVersion: 'a'.repeat(32), spacePositions: [1] } });
    assert.deepEqual(await searched([SPACE, SPACE_SHUT]), [true, true, { ...refused, spacePositions: [1] }], 'beside another extra the core\'s refusal carries');
    world.hooks.afterAdmitSearch = undefined;
    await sql`UPDATE core.projects SET status = 'suspended' WHERE project_id = ${PROJECT}`;
    assert.deepEqual(await searched([SPACE]), [true, true, {
        code: 'project_not_active', title: 'The project is not active', action: 'ask_admin', retryable: false, nextStep: PROBLEMS.project_not_active.nextStep,
    }], 'about no Space');
    await sql`UPDATE core.projects SET status = 'active' WHERE project_id = ${PROJECT}`;
    assert.deepEqual((await searched([SPACE])).slice(0, 2), [undefined, false], 'the control');
});

// @lesson -- red with a host whose app keeps no limit limited as its subject's REST child: through the real edge, it takes the child's bucket.
test('@lesson an MCP host with no app\'s limit and its subject\'s REST child, each its own bucket at the edge: the host\'s burst spent leaves the child\'s ingests whole, and the other way; the host past its own burst refused, isError rate_limited (the control)', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: BURST_OF_TWO });
    const { bearer: host } = await world.mcpToken();
    const { bearer: child } = await world.child();
    let notes = 0;
    const byHost = async () => toolSaid(await mcp(world, host, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}, ${notes += 1}.` } }));
    const byChild = async () => (await world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
        bearer: child, body: { memoryId: newMemoryId(), content: `Met ${CANARY}.` }, headers: { 'idempotency-key': randomUUID() }, operationId: 'edgeIngestMemory',
    })).status;
    assert.deepEqual([await byHost(), await byHost(), await byHost()], ['Accepted', 'Accepted', 'rate_limited'], 'the host: its burst of two, then refused (the control)');
    assert.deepEqual([await byChild(), await byChild(), await byChild()], [202, 202, 429], 'the REST child: its own burst, whole');
    world.h.clock.advance(60_000);
    assert.deepEqual([await byChild(), await byChild(), await byChild()], [202, 202, 429], 'a minute on, the child spends its burst first');
    assert.deepEqual([await byHost(), await byHost()], ['Accepted', 'Accepted'], 'the host\'s, whole');
    assert.equal(await jobs(world), 8);
});

/** A JSON-RPC error's problem code, as the hosted MCP answers a refusal of a method no tool's call admits. */
const rpcRefused = (reply: { readonly body: unknown }) => (reply.body as { error?: { data?: { code?: string } } }).error?.data?.code;
/** The id a JSON-RPC message names, or none. */
const rpcIdOf = (reply: { readonly body: unknown }) => (Object.hasOwn(reply.body as object, 'id') ? (reply.body as { id: unknown }).id : 'none');

// @lesson: an app's limit holds the calls of its host that name its project, through the real edge, and those that name none -- its tools'
// listing, the server's description, a notification -- where the caller owns the project.
test('@lesson an app at 1 a minute of a project its caller owns holds every call of its host: tools/list twice, the second 429 with Retry-After; genesysbrain_get_job twice, the second isError rate_limited; server/discover and a notification refused while its token is spent; a minute on, or another app\'s host, the control; one call each, the poll one statement', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await world.hostApp(TEST_CLIENT_ID, 1);
    const { bearer } = await world.mcpToken('owner');
    const counted = async <T>(send: () => Promise<T>) => {
        world.calls.length = 0;
        world.h.log.clear();
        const reply = await send();
        return { reply, calls: world.calls.length, statements: world.statements().length };
    };
    const first = await counted(() => mcp(world, bearer, 'tools/list'));
    assert.deepEqual([first.reply.status, first.calls], [200, 1], 'its tools, the credential\'s read');
    const second = await counted(() => mcp(world, bearer, 'tools/list'));
    assert.deepEqual([second.reply.status, rpcRefused(second.reply), rpcIdOf(second.reply), second.reply.headers['retry-after'], second.calls], [429, 'rate_limited', 1, '60', 1], 'the second within the minute, its request\'s id');
    assert.doesNotMatch(second.reply.text, /genesysbrain_ingest/, 'no tool listed');
    // The controls: another app's host, its own app's bucket; the first host a minute on.
    const otherClient = 'https://another-host.suite.example/client.json';
    await world.hostApp(otherClient, 1);
    const another = await world.mcpToken('owner', { clientId: otherClient });
    assert.equal((await mcp(world, another.bearer, 'tools/list')).status, 200, 'another app\'s host');
    world.h.clock.advance(60_000);
    assert.equal((await mcp(world, bearer, 'tools/list')).status, 200, 'a minute on');
    // The job's state: its ingest a minute on, then two polls within the next minute.
    world.h.clock.advance(60_000);
    const ingested = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.` } });
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const { jobId } = (ingested.body as { result: { structuredContent: { jobId: string } } }).result.structuredContent;
    world.h.clock.advance(60_000);
    const poll = () => counted(() => mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId } }));
    const polled = await poll();
    assert.deepEqual([toolSaid(polled.reply), polled.calls, polled.statements], ['queued', 1, 1], 'the first poll');
    const again = await poll();
    assert.deepEqual([again.reply.status, toolSaid(again.reply), again.calls, again.statements], [200, 'rate_limited', 1, 1], 'the second within the minute');
    // Its token spent: the server's description and a notification, each refused the same, one call each.
    for (const [method, id] of [['server/discover', 1], ['notifications/initialized', null]] as const) {
        const refused = await counted(() => mcp(world, bearer, method, {}, {}, id));
        assert.deepEqual([refused.reply.status, rpcRefused(refused.reply), rpcIdOf(refused.reply), refused.reply.headers['retry-after'], refused.calls], [429, 'rate_limited', id ?? 'none', '60', 1], `${method}: ${refused.reply.text}`);
    }
});

// @lesson: an administrator adds a person unasked, and sets no rate of their host but on the calls that name the administrator's project.
test('@lesson an app at 1 a minute of a project its caller does not own holds the calls that name the project, its ingest and its job\'s state, and no other: tools/list, server/discover and a notification at the host\'s own rate, before its token is spent and after', async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await world.hostApp(TEST_CLIENT_ID, 1);
    const { bearer } = await world.mcpToken();
    const unnamed = async () => [(await mcp(world, bearer, 'tools/list')).status, (await mcp(world, bearer, 'server/discover')).status, (await mcp(world, bearer, 'notifications/initialized', {}, {}, null)).status];
    const ingest = () => mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.` } });
    for (const time of ['first', 'second']) assert.deepEqual(await unnamed(), [200, 200, 202], `${time}: as many as the host's own rate lets through`);
    const ingested = await ingest();
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const { jobId } = (ingested.body as { result: { structuredContent: { jobId: string } } }).result.structuredContent;
    assert.deepEqual([toolSaid(await ingest()), toolSaid(await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId } }))], ['rate_limited', 'rate_limited'], 'the calls that name the project');
    assert.deepEqual(await unnamed(), [200, 200, 202], 'its token spent');
});

// @lesson -- red with a host's calls but its ingest -- its tools' listing, the server's description, a notification, a job's state --
// limited as its subject's REST child, where its app keeps no limit: they take the child's bucket, and a lesson of the ingest alone stays
// green.
test('@lesson an MCP host with no app\'s limit takes its own bucket on every call, its tools\' listing, server/discover, a notification and genesysbrain_get_job as its ingest: its burst spent by them leaves its subject\'s REST child\'s whole, and another host its own', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: BURST_OF_TWO });
    const { bearer: child } = await world.child();
    const { bearer: host } = await world.mcpToken();
    const { bearer: other } = await world.mcpToken(undefined, { clientId: 'https://another-host.suite.example/client.json' });
    const byChild = () => world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
        bearer: child, body: { memoryId: newMemoryId(), content: `Met ${CANARY}.` }, headers: { 'idempotency-key': randomUUID() }, operationId: 'edgeIngestMemory',
    });
    const first = await byChild();
    assert.equal(first.status, 202, 'the REST child: one token of its two');
    const { jobId } = first.body as { jobId: string };
    // The host's own burst of two, spent by its listing and its description; its notification and its poll then refused.
    assert.equal((await mcp(world, host, 'tools/list')).status, 200, 'the host\'s tools');
    assert.equal((await mcp(world, host, 'server/discover')).status, 200, 'the host\'s description');
    const notified = await mcp(world, host, 'notifications/initialized', {}, {}, null);
    assert.deepEqual([notified.status, rpcRefused(notified)], [429, 'rate_limited'], 'its notification: its own bucket spent');
    const polled = await mcp(world, host, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId } });
    assert.deepEqual([polled.status, toolSaid(polled)], [200, 'rate_limited'], 'its poll: its own bucket spent');
    // The REST child's bucket untouched by the host: its second token, then past its own burst.
    assert.deepEqual([(await byChild()).status, (await byChild()).status], [202, 429], 'the REST child\'s second token, then its own burst spent');
    // Another host of the same subject: its own bucket, whole.
    const lists = [];
    for (let i = 0; i < 3; i += 1) lists.push((await mcp(world, other, 'tools/list')).status);
    assert.deepEqual(lists, [200, 200, 429], 'another host: its own burst of two');
});

// @lesson -- red with problems on the wire carrying no step (packages/surface/src/problems.ts, problemOf): at the edge, a REST refusal and the
// hosted MCP's 401 told a caller with no client a code and an action, and what to do next nowhere.
test('@lesson every refusal of the edge carries its code\'s step, read by its code from the table: each code\'s body as the edge makes it, a REST refusal on the wire, and the hosted MCP\'s 401, its challenge kept', WAITS, async (t) => {
    for (const code of Object.keys(PROBLEMS) as ProblemCode[]) assert.equal((edgeProblem(code).body as { nextStep?: unknown }).nextStep, PROBLEMS[code].nextStep, code);
    const world = await edgeWorld(t, { double: DOUBLE });
    const unrouted = await world.request('GET', '/v1/TEST-no-route');
    assert.deepEqual([unrouted.status, (unrouted.body as { nextStep?: unknown }).nextStep], [404, PROBLEMS.not_found.nextStep], unrouted.text);
    const hosted = await mcp(world, undefined, 'tools/list');
    const said = hosted.body as { code?: unknown; nextStep?: unknown };
    assert.deepEqual([hosted.status, hosted.headers['www-authenticate'], said.code, said.nextStep], [401, CHALLENGE, 'unauthorized', PROBLEMS.unauthorized.nextStep], hosted.text);
});

test('the audience both ways at the hosted MCP: a REST child is refused at its credential\'s read, 401 with the challenge and invalid_token, nothing written; a bound credential and no credential 401 before any call, the challenge alone; the MCP host\'s token the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const child = await world.child();
    const call = (bearer: string | undefined) => mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.` } });
    const rest = await call(child.bearer);
    assert.deepEqual([rest.status, (rest.body as { code: string }).code, rest.headers['www-authenticate']], [401, 'unauthorized', REFUSED], rest.text);
    assert.deepEqual(world.calls.map((c) => c.path), ['/v1/edge/credential'], 'refused at its credential\'s read');
    world.calls.length = 0;
    for (const [what, bearer, code] of [['no credential', undefined, 'unauthorized'], ['a bound one', child.mother, 'bound_credential_requires_request_proof']] as const) {
        const reply = await call(bearer);
        assert.deepEqual([reply.status, (reply.body as { code: string }).code, reply.headers['www-authenticate']], [401, code, CHALLENGE], what);
    }
    assert.deepEqual([world.calls.length, await jobs(world)], [0, 0]);
    const token = await world.mcpToken();
    const honest = await call(token.bearer);
    assert.equal((honest.body as { result: { isError?: boolean } }).result.isError, undefined, honest.text);
});

// @lesson -- red with Node's own answer to an Expect at the hosted MCP: 100 Continue at the head, before the edge's refusals, and a host
// with a bound credential invited to send its body.
test('@lesson Expect: 100-continue at the hosted MCP: a bound credential and no credential refused with no 100 Continue, the body never sent; a live MCP host\'s token invited where its body is read, then answered', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { mother } = await world.child();
    const { bearer } = await world.mcpToken();
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } }), 'utf8');
    const head = (credential: string | null) => ['POST /mcp HTTP/1.1', 'host: edge.suite.example', ...(credential === null ? [] : [`authorization: Bearer ${credential}`]),
        'content-type: application/json', `mcp-protocol-version: ${VERSION}`, 'mcp-method: tools/list', `content-length: ${body.length}`, 'expect: 100-continue'];
    for (const [what, credential] of [['a bound credential', mother], ['no credential', null]] as const) {
        const reply = await world.continued(head(credential), body);
        assert.deepEqual([reply.interim, reply.sent, reply.statusLine], [[], false, 'HTTP/1.1 401 Unauthorized'], `${what}: ${reply.text}`);
    }
    assert.equal(world.calls.length, 0, 'no call');
    const honest = await world.continued(head(bearer), body);
    assert.deepEqual([honest.interim, honest.sent, honest.statusLine], [['HTTP/1.1 100 Continue'], true, 'HTTP/1.1 200 OK'], honest.text);
    assert.equal((JSON.parse(honest.text) as { result: { tools: unknown[] } }).result.tools.length, 4, 'the control: its tools');
});

test('MCP-Protocol-Version, Mcp-Method, Mcp-Name and the _meta checked: missing or another, each its JSON-RPC error, before any call; the host\'s own the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const call = { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` } };
    const cases: Array<[string, () => ReturnType<typeof mcp>, number, number]> = [
        ['no MCP-Protocol-Version', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': null }), 400, -32020],
        ['a version it does not speak', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': '2027-01-01' }), 400, -32022],
        ['an older version beside a _meta of today\'s', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': '2025-06-18' }), 400, -32020],
        ['the header not the _meta\'s', () => mcp(world, bearer, 'tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '2025-06-18' } }), 400, -32020],
        ['no client capabilities', () => mcp(world, bearer, 'tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': VERSION } }), 400, -32602],
        ['Mcp-Method another', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-method': 'tools/call' }), 400, -32020],
        ['Mcp-Name another', () => mcp(world, bearer, 'tools/call', call, { 'mcp-name': 'genesysbrain_ingest' }), 400, -32020],
        // The base64 sentinel is Mcp-Name's alone (the transport's): in Mcp-Method or MCP-Protocol-Version it is no value of theirs.
        ['Mcp-Method in the sentinel form', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-method': `=?base64?${Buffer.from('tools/list').toString('base64')}?=` }), 400, -32020],
        ['MCP-Protocol-Version in the sentinel form', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': `=?base64?${Buffer.from(VERSION).toString('base64')}?=` }), 400, -32022],
        ['no such method', () => mcp(world, bearer, 'resources/list'), 404, -32601],
        ['initialize', () => mcp(world, bearer, 'initialize'), 400, -32022],
    ];
    for (const [what, send, status, code] of cases) {
        const reply = await send();
        assert.deepEqual([reply.status, (reply.body as { error?: { code: number } }).error?.code, reply.headers['content-type']], [status, code, 'application/json; charset=utf-8'], `${what}: ${reply.text}`);
    }
    const other = await mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': '2027-01-01' });
    assert.deepEqual((other.body as { error: { data: { supported?: unknown } } }).error.data.supported, MCP_REVISIONS, 'the versions it speaks, never the one asked');
    const servers = (JSON.parse(Buffer.from(mcpViewDocument()).toString('utf8')) as { tools: Array<{ server: string; name: string }> }).tools
        .filter((tool) => tool.name === 'genesysbrain_records').map((tool) => tool.server);
    assert.deepEqual(servers, ['local'], 'the control: a tool of the MCP view, the local server\'s alone');
    const unknownTool = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_records', arguments: {} });
    assert.equal((unknownTool.body as { error: { code: number } }).error.code, -32602, 'a tool the local server holds and the hosted does not is no tool here');
    assert.equal(world.calls.length, 0, 'no call');
    const encoded = await mcp(world, bearer, 'tools/call', call, { 'mcp-name': `=?base64?${Buffer.from('genesysbrain_get_job').toString('base64')}?=` });
    assert.equal(encoded.status, 200, 'Mcp-Name in its base64 sentinel form');
    const honest = await mcp(world, bearer, 'tools/call', call);
    assert.equal(honest.status, 200, honest.text);
});

// @lesson -- red with a -32022 of the hosted MCP whose data names not the version the request named (services/masker/src/edge/mcp/server.ts, the
// MCP-Protocol-Version header's and an initialize's), or a -32020 of a request whose _meta names today's revision, its header missing or another's,
// that names not that revision, in its data and its message.
test('@lesson every refusal of a version at the hosted MCP lists the versions it speaks: -32022 in its data with the one the request named, of a version\'s form, "" where it named none; its message names 2026-07-28; so do a missing MCP-Protocol-Version of a request whose _meta names one, -32020, a header not the _meta\'s, an older one among them, -32020, and a _meta naming no version, -32602', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const versioned: Array<[string, () => ReturnType<typeof mcp>, string, McpRefusal]> = [
        ['a later header', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': '2027-01-01' }), '2027-01-01', MCP_REFUSALS.version],
        ['a header of no version\'s form', () => mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': 'TEST-velmorande' }), '', MCP_REFUSALS.version],
        ['an initialize of an older version', () => mcp(world, bearer, 'initialize', { protocolVersion: '2025-11-25', capabilities: {} }), '2025-11-25', MCP_REFUSALS.initialize],
        ['an initialize naming no version', () => mcp(world, bearer, 'initialize', { capabilities: {} }), '', MCP_REFUSALS.initialize],
    ];
    for (const [what, send, requested, refusal] of versioned) {
        const reply = await send();
        const error = (reply.body as { error: { message: string } }).error;
        assert.deepEqual([reply.status, error], [400, { code: -32022, message: refusal.message, data: { supported: MCP_REVISIONS, requested, nextStep: refusal.nextStep } }], `${what}: ${reply.text}`);
        assert.ok(error.message.includes('2026-07-28'), `${what}: its message names the revision`);
    }
    // The helper's request carries today's _meta: with no header, an initialize among them, it is one of today's that lacks it.
    for (const method of ['tools/list', 'initialize']) {
        const missing = await mcp(world, bearer, method, {}, { 'mcp-protocol-version': null });
        const said = (missing.body as { id?: unknown; error: { code: number; message: string; data: Record<string, unknown> } });
        assert.deepEqual([missing.status, said.id, said.error.code, said.error.data.supported], [400, 1, -32020, MCP_REVISIONS], missing.text);
        assert.ok(said.error.message.includes('2026-07-28'), 'its message names the revision');
        assert.ok(String(said.error.data.nextStep).includes('2026-07-28'), 'its next step names the revision');
    }
    for (const [what, reply, code] of [
        ['a header not the _meta\'s', await mcp(world, bearer, 'tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '2025-06-18' } }), -32020],
        ['an older header beside a _meta of today\'s', await mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': '2025-11-25' }), -32020],
        ['a _meta naming no version', await mcp(world, bearer, 'tools/list', { _meta: { 'io.modelcontextprotocol/clientCapabilities': {} } }), -32602],
    ] as const) {
        const error = (reply.body as { error: { code: number; message: string; data: Record<string, unknown> } }).error;
        assert.deepEqual([reply.status, error.code, error.data.supported], [400, code, MCP_REVISIONS], `${what}: ${reply.text}`);
        assert.ok(error.message.includes('2026-07-28'), `${what}: its message names the revision`);
        assert.ok(String(error.data.nextStep).includes('_meta naming') && String(error.data.nextStep).includes('2026-07-28'), `${what}: its next step, the _meta naming the revision`);
    }
    assert.equal(world.calls.length, 0, 'no call: each refused before the core is asked');
});

// @lesson -- red with a condition of versionRequested taken out (packages/surface/src/problems.ts) -- its type guard, the form's start
// or end anchor, its "" for anything else --: a -32022 saying back an array, a text of the host's or no member at all, where the
// revision's schema needs a string; or with the hosted MCP's read of an initialize's version past params absent or null
// (services/masker/src/edge/mcp/server.ts), an internal error.
test('@lesson the hosted MCP says back "", a string, for a request naming no string of a version\'s form: an initialize with no params, params null or params naming no version, or naming an array of one version, which RegExp.test reads as that version; a version\'s form among other characters -- the array\'s JSON text, a character leading it, one trailing it --, by an initialize and by MCP-Protocol-Version; a version\'s form said back as named by each', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const bare = (body: Record<string, unknown>) => world.request('POST', '/mcp', {
        bearer, headers: { 'mcp-protocol-version': VERSION, 'mcp-method': 'initialize' }, body: { jsonrpc: '2.0', id: 1, method: 'initialize', ...body },
    });
    const named = (version: unknown) => mcp(world, bearer, 'initialize', { protocolVersion: version, capabilities: {} });
    const header = (version: string) => mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': version });
    // In this order, a defect of one condition is red first at its own case: params absent, the type (no case by MCP-Protocol-Version:
    // Node hands the edge a field as one string, a repeated one joined), the form inside a text, its start, its end.
    const versioned: Array<[string, () => ReturnType<typeof mcp>, string, McpRefusal]> = [
        ['an initialize with no params', () => bare({}), '', MCP_REFUSALS.initialize],
        ['an initialize with params null', () => bare({ params: null }), '', MCP_REFUSALS.initialize],
        ['an initialize whose params name no version', () => mcp(world, bearer, 'initialize', { capabilities: {} }), '', MCP_REFUSALS.initialize],
        ['an initialize naming an array of one version', () => named(['2026-07-28']), '', MCP_REFUSALS.initialize],
        ...['["2026-07-28"]', 'x2026-07-28', '2026-07-28x'].flatMap((text): Array<[string, () => ReturnType<typeof mcp>, string, McpRefusal]> => [
            [`an initialize naming ${text}`, () => named(text), '', MCP_REFUSALS.initialize],
            [`MCP-Protocol-Version: ${text}`, () => header(text), '', MCP_REFUSALS.version],
        ]),
        ['an initialize naming 2025-06-18', () => named('2025-06-18'), '2025-06-18', MCP_REFUSALS.initialize],
        ['MCP-Protocol-Version: 2027-01-01', () => header('2027-01-01'), '2027-01-01', MCP_REFUSALS.version],
    ];
    for (const [what, send, requested, refusal] of versioned) {
        const reply = await send();
        assert.deepEqual([reply.status, (reply.body as { error?: unknown }).error], [400, { code: -32022, message: refusal.message, data: { supported: MCP_REVISIONS, requested, nextStep: refusal.nextStep } }], `${what}: ${reply.text}`);
    }
});

// @lesson -- red with a body the edge's reader refused at /mcp answered as a problem of the REST edge's, no message of JSON-RPC's and no next
// step a host reads (services/masker/src/edge/mcp/server.ts, rpcRefusal).
test('@lesson a body the edge\'s reader refuses at /mcp -- one that does not parse, one past its bound -- is JSON-RPC\'s error, the parse error or an invalid request, its problem\'s code and next step in its data, its connection closed where the problem closes it, its line the problem\'s', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const headers = { 'content-type': 'application/json', 'mcp-protocol-version': VERSION, 'mcp-method': 'tools/list' };
    const cases = [
        ['malformed_body', '{"jsonrpc":"2.0","id":1,"method":"tools/list"', 400, -32700],
        ['body_too_large', `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{},"pad":"${'x'.repeat(300 * 1024)}"}}`, 413, -32600],
    ] as const;
    for (const [code, rawBody, status, rpc] of cases) {
        const reply = await world.request('POST', '/mcp', { bearer, headers, rawBody });
        const error = (reply.body as { error?: { code?: number; message?: string; data?: unknown } }).error;
        assert.deepEqual([reply.status, reply.headers['content-type'], error?.code, error?.message, error?.data], [status, 'application/json; charset=utf-8', rpc, PROBLEMS[code].title,
            { code, nextStep: PROBLEMS[code].nextStep }], `${code}: ${reply.text.slice(0, 300)}`);
        assert.deepEqual([lastLine(world).route, lastLine(world).status, lastLine(world).problem, lastLine(world).coreCalls], ['edge_mcp', status, code, 0], `${code}: its line`);
        if (code === 'body_too_large') assert.equal(reply.headers.connection, 'close', 'the connection closed, as the problem closes it');
    }
    assert.equal(world.calls.length, 0, 'no call');
});

/** The names a host writes, in four scripts. */
const SCRIPTS = ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن'];

/** An answer as a host reads it at /mcp: its status, its media, and its JSON-RPC message. */
type RpcRead = { readonly status: number; readonly fields: Readonly<Record<string, string | string[] | undefined>>; readonly body: unknown };

/** The step of a refusal at /mcp the same request may be sent again after, and of a failure's, in the server's own words: its host holds no Idempotency-Key (hostedWrites.test.ts). */
const SENT_AGAIN = `Send the request again in ${EDGE_RETRY_AFTER_SECONDS} seconds: if it was a write, it wrote nothing.`;
const FAILED = 'Ask again later; if it persists, report it to the operator with its requestId.';
const stepAt = (code: keyof typeof PROBLEMS): string => (code === 'unavailable' || code === 'deadline_exceeded' ? SENT_AGAIN : code === 'internal' ? FAILED : PROBLEMS[code].nextStep);

/**
 * A refusal of the edge's at /mcp as a host reads it: JSON-RPC's error of `rpc`, no id unless `id`, the problem's title, and in its data its
 * code, its issues where it has some and its next step; application/json; the masker's line, its last unless given, the problem's, on `route`.
 */
function refusedAsRpc(world: EdgeWorld, what: string, read: RpcRead, expected: { readonly status: number; readonly code: keyof typeof PROBLEMS; readonly rpc: number; readonly route: string; readonly id?: number; readonly issues?: unknown },
    line: Readonly<Record<string, unknown>> = lastLine(world)): void {
    const { status, code, rpc, route, id, issues } = expected;
    const body = read.body as { readonly jsonrpc?: string; readonly id?: unknown; readonly error?: { readonly code?: number; readonly message?: string; readonly data?: unknown } };
    assert.deepEqual([read.status, read.fields['content-type'], body.jsonrpc, Object.hasOwn(body, 'id') ? body.id : 'none', body.error?.code, body.error?.message, body.error?.data],
        [status, 'application/json; charset=utf-8', '2.0', id ?? 'none', rpc, PROBLEMS[code].title, { code, ...(issues === undefined ? {} : { issues }), nextStep: stepAt(code) }],
        `${what}: ${JSON.stringify(read.body)}`);
    assert.deepEqual([line.route, line.status, line.problem], [route, status, code], `${what}: its line`);
}

/** HTTP/1.1 answers as the edge wrote them on one connection, in order: each its status, its fields by name and its body read as JSON. */
function answersIn(bytes: Buffer): RpcRead[] {
    const answers: RpcRead[] = [];
    for (let at = 0; at < bytes.length;) {
        const end = bytes.indexOf('\r\n\r\n', at);
        if (end === -1) break;
        const [statusLine = '', ...lines] = bytes.subarray(at, end).toString('latin1').split('\r\n');
        const fields = Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]));
        const length = Number(fields['content-length'] ?? 0);
        const text = bytes.subarray(end + 4, end + 4 + length).toString('utf8');
        // A refusal's own request, the answer's: held to its header and left out, as the world's request leaves it out.
        const body = text === '' ? undefined : JSON.parse(text, function (name, value: unknown) {
            if (name !== 'requestId') return value;
            assert.equal(value, fields['gb-request-id'], text);
            return undefined;
        }) as unknown;
        answers.push({ status: Number(statusLine.split(' ')[1]), fields, body });
        at = end + 4 + length;
    }
    return answers;
}

/** A connection of the test's own to the edge, by its name over TLS: what it writes as it goes, and its answers once the edge closed it. */
async function connected(world: EdgeWorld): Promise<{ write(bytes: string | Buffer): void; answers(): Promise<RpcRead[]> }> {
    const socket = connectTls({ host: '127.0.0.1', port: world.edgePort, servername: EDGE_HOST, ca: world.edgeCa });
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    const closed = new Promise<void>((resolve, reject) => {
        socket.once('close', () => resolve());
        socket.once('error', reject);
    });
    await new Promise<void>((resolve) => socket.once('secureConnect', () => resolve()));
    return { write: (bytes) => { socket.write(bytes); }, answers: async () => { await closed; return answersIn(Buffer.concat(chunks)); } };
}

/** A POST /mcp as bytes, its transport's headers a host's, then `fields`, and its body whole unless `cut`. */
function rawMcp(bearer: string, message: Readonly<Record<string, unknown>>, fields: readonly string[], cut = 0): Buffer {
    const body = Buffer.from(JSON.stringify(message), 'utf8');
    const head = ['POST /mcp HTTP/1.1', `authorization: Bearer ${bearer}`, 'content-type: application/json', `mcp-protocol-version: ${VERSION}`,
        `mcp-method: ${String(message.method)}`, ...(message.method === 'tools/call' ? [`mcp-name: ${String((message.params as { name: string }).name)}`] : []), ...fields, `content-length: ${body.length}`];
    return Buffer.concat([Buffer.from([...head, '', ''].join('\r\n'), 'latin1'), body.subarray(0, body.length - cut)]);
}

// @lesson -- red with each refusal the edge makes before the hosted MCP at its route answered as a problem of the REST edge's, which no host
// reads as the protocol's: no JSON-RPC error and no next step (services/masker/src/edge/server.ts, answer and the Expect's answer).
test('@lesson every refusal the edge makes before the hosted MCP at its route -- a query parameter it does not take, one repeated, a path under it, a method it does not answer, an Expect it does not meet, a Host or an Authorization sent twice, no Host -- is JSON-RPC\'s error with no id, its problem\'s code, issues and next step in its data, its status and headers kept, Allow among them, its line the problem\'s; written in four scripts, nothing sent back, kept or asked of the core', WAITS, async (t) => {
    // An address's burst past the requests of four scripts: its limit is the next lesson's.
    const world = await edgeWorld(t, { double: DOUBLE, limits: { ...EDGE_LIMITS, perAddress: { perMinute: 6_000, burst: 600 } } });
    const { bearer } = await world.mcpToken();
    const headers = { 'mcp-protocol-version': VERSION, 'mcp-method': 'tools/list' };
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } };
    const unknown = (position: number) => [{ in: 'query', name: '', code: 'unknown_parameter', position, message: unknownParameter(position) }];
    const sent: string[] = [];
    for (const name of SCRIPTS) {
        const written = encodeURIComponent(name);
        for (const [what, query] of [['its name', `${written}=1`], ['its value', `x=${written}`], ['one repeated', `${written}=1&${written}=2`]] as const) {
            const reply = await world.request('POST', `/mcp?${query}`, { bearer, headers, body });
            refusedAsRpc(world, `${name}: a query parameter, ${what}`, { ...reply, fields: reply.headers }, { status: 400, code: 'invalid_request', rpc: -32600, route: 'edge_mcp', issues: unknown(0) });
            sent.push(reply.text);
        }
        for (const path of [`/mcp/${written}`, '/mcp/']) {
            const reply = await world.request('POST', path, { bearer, headers, body });
            refusedAsRpc(world, `${name}: ${path}`, { ...reply, fields: reply.headers }, { status: 404, code: 'not_found', rpc: -32600, route: 'no_route' });
            sent.push(reply.text);
        }
        for (const method of ['GET', 'DELETE', 'PUT']) {
            const reply = await world.request(method, `/mcp?${written}=1`, { bearer, headers: { ...headers, 'x-test': written } });
            refusedAsRpc(world, `${name}: ${method}`, { ...reply, fields: reply.headers }, { status: 405, code: 'method_not_allowed', rpc: -32600, route: 'no_route' });
            assert.equal(reply.headers.allow, 'POST, OPTIONS', `${name}: ${method}, its Allow`);
            sent.push(reply.text);
        }
        const expectation = await world.request('POST', `/mcp?${written}=1`, { bearer, headers: { ...headers, expect: 'TEST-unmet' }, body });
        assert.deepEqual([expectation.status, (expectation.body as { error?: { code?: number; data?: unknown } }).error], [417, { code: -32600, message: PROBLEMS.expectation_failed.title,
            data: { code: 'expectation_failed', nextStep: PROBLEMS.expectation_failed.nextStep } }], `${name}: an Expect it does not meet: ${expectation.text}`);
        sent.push(expectation.text);
        // Two Host fields, two Authorization fields, and an HTTP/1.1 request with no Host: what Node's client would not send.
        for (const [what, fields, issue] of [
            ['two Host fields', [`host: ${EDGE_HOST}`, `host: ${written}.example`], { in: 'header', name: 'host', code: 'repeated_field' }],
            ['two Authorization fields', [`host: ${EDGE_HOST}`, `authorization: Bearer ${written}`], { in: 'header', name: 'authorization', code: 'repeated_field' }],
            ['no Host', [], { in: 'header', name: 'host', code: 'no_host' }],
        ] as const) {
            const connection = await connected(world);
            connection.write(rawMcp(bearer, body, [...fields, 'connection: close']));
            const [reply] = await connection.answers();
            refusedAsRpc(world, `${name}: ${what}`, reply!, { status: 400, code: 'invalid_request', rpc: -32600, route: 'no_route', issues: [issue] });
            sent.push(JSON.stringify(reply));
        }
    }
    assert.deepEqual(SCRIPTS.filter((name) => sent.some((text) => text.includes(name) || text.includes(encodeURIComponent(name)))), [], 'nothing written sent back');
    for (const name of SCRIPTS) assert.deepEqual(await world.holding(name), [], `${name}: nothing written kept`);
    assert.equal(world.calls.length, 0, 'no call: each refused before the core is asked');
    // The controls: the request with no query, at the route itself, answered; OPTIONS answered with its Allow, no refusal.
    assert.equal((await world.request('POST', '/mcp', { bearer, headers, body })).status, 200);
    const options = await world.request('OPTIONS', '/mcp');
    assert.deepEqual([options.status, options.headers.allow, options.text], [204, 'POST, OPTIONS', '']);
});

/** A REST route of the edge's, its problem the control: no JSON-RPC there. */
const restProblem = (reply: { readonly status: number; readonly headers: Readonly<Record<string, unknown>>; readonly body: unknown }) => [reply.status, reply.headers['content-type'], (reply.body as { code?: string }).code];

// @lesson -- red with the edge's limits and its stopping at the hosted MCP's route answered as problems of the REST edge's
// (services/masker/src/edge/server.ts, answer): a host reads no JSON-RPC error and no next step, only a Retry-After.
test('@lesson the edge\'s limits at the hosted MCP\'s route -- the address past its rate, the table of addresses full -- and the edge stopping: JSON-RPC\'s internal error with no id, the problem\'s code and next step in its data, Retry-After kept, the stopping\'s connection closed, its line the problem\'s; a REST route the same refusals as problems, the control', WAITS, async (t) => {
    const perAddress = { perMinute: 60, burst: 2 };
    const limited = await edgeWorld(t, { double: DOUBLE, limits: { ...EDGE_LIMITS, perAddress } });
    const { bearer } = await limited.mcpToken();
    const headers = { 'mcp-protocol-version': VERSION, 'mcp-method': 'tools/list' };
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } };
    assert.deepEqual([(await limited.request('POST', '/mcp', { bearer, headers, body })).status, (await limited.request('POST', '/mcp', { bearer, headers, body })).status], [200, 200], 'the address\'s burst');
    const past = await limited.request('POST', '/mcp', { bearer, headers, body });
    refusedAsRpc(limited, 'the address past its rate', { ...past, fields: past.headers }, { status: 429, code: 'rate_limited', rpc: -32603, route: 'no_route' });
    assert.equal(past.headers['retry-after'], '1', 'its Retry-After');
    assert.deepEqual(restProblem(await limited.request('GET', `/v1/projects/${PROJECT}/spaces`, { bearer })), [429, 'application/problem+json', 'rate_limited'], 'the control: a REST route');
    const full = await edgeWorld(t, { double: DOUBLE, limits: { ...EDGE_LIMITS, addresses: 0 } });
    const fullBearer = (await full.mcpToken()).bearer;
    const unavailable = await full.request('POST', '/mcp', { bearer: fullBearer, headers, body });
    refusedAsRpc(full, 'the table of addresses full', { ...unavailable, fields: unavailable.headers }, { status: 503, code: 'unavailable', rpc: -32603, route: 'no_route' });
    assert.equal(unavailable.headers['retry-after'], String(EDGE_RETRY_AFTER_SECONDS), 'its Retry-After');
    // The edge stopping: a request on a connection whose first is in its work when the masker closes, its answer after that first's.
    const world = await edgeWorld(t, { double: DOUBLE });
    const host = (await world.mcpToken()).bearer;
    let entered!: () => void;
    const inWork = new Promise<void>((resolve) => { entered = resolve; });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    world.hooks.afterAdmit = async (answer) => {
        entered();
        await released;
        return answer;
    };
    const connection = await connected(world);
    const ingest = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.` } } };
    connection.write(rawMcp(host, ingest, [`host: ${EDGE_HOST}`]));
    await inWork;
    void world.masker.close();
    connection.write(rawMcp(host, body, [`host: ${EDGE_HOST}`, 'connection: close']));
    release();
    const [first, stopped] = await connection.answers();
    assert.equal(first?.status, 200, 'the first, in its work, answered');
    // Its line written as it was answered, before the first's.
    const lines = world.maskerLines.filter((line) => line.includes('"masker_edge_answered"')).map((line) => JSON.parse(line) as Record<string, unknown>);
    refusedAsRpc(world, 'the edge stopping', stopped!, { status: 503, code: 'unavailable', rpc: -32603, route: 'no_route' }, lines.find((line) => line.status === 503) ?? {});
    assert.deepEqual([stopped!.fields['retry-after'], stopped!.fields.connection], [String(EDGE_RETRY_AFTER_SECONDS), 'close'], 'its Retry-After, its connection closed');
});

// @lesson -- red with the request's deadline and a failure of the edge's own at the hosted MCP's route answered as problems of the REST
// edge's (services/masker/src/edge/server.ts, handle): no JSON-RPC error, no next step, and no id of the request whose body was read.
test('@lesson the request\'s deadline at the hosted MCP\'s route, before its body was read and after, and a failure of the edge\'s own after it: JSON-RPC\'s internal error naming the request\'s id where its body was read and none before, its problem\'s code and next step in its data, the deadline\'s Retry-After kept, its line the problem\'s', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const ingest = (id: number) => ({ name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}, ${id}.` } });
    // Before its body: its deadline armed, the body not all sent; the deadline passed.
    const arms = world.timer.arms;
    const armed = new Promise<void>((resolve) => {
        Object.defineProperty(arms, 'push', {
            configurable: true, writable: true,
            value: (...items: number[]) => {
                const length = Array.prototype.push.apply(arms, items);
                if (items.includes(EDGE_DEADLINE_MS)) {
                    delete (arms as { push?: unknown }).push;
                    resolve();
                }
                return length;
            },
        });
    });
    const connection = await connected(world);
    connection.write(rawMcp(bearer, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { _meta: META, ...ingest(5) } }, [`host: ${EDGE_HOST}`, 'connection: close'], 1));
    await armed;
    world.timer.fireAll();
    const [early] = await connection.answers();
    refusedAsRpc(world, 'the deadline before the body', early!, { status: 503, code: 'deadline_exceeded', rpc: -32603, route: 'no_route' });
    assert.equal(early!.fields['retry-after'], String(EDGE_RETRY_AFTER_SECONDS), 'its Retry-After');
    // After its body: the call in its work, its admission held; the deadline passed, then a failure of the edge's own.
    for (const [what, id, pass, status, code] of [['the deadline after the body', 7, 'deadline', 503, 'deadline_exceeded'], ['a failure of the edge\'s own', 8, 'failure', 500, 'internal']] as const) {
        let entered!: () => void;
        const inWork = new Promise<void>((resolve) => { entered = resolve; });
        world.hooks.afterAdmit = async (answer) => {
            entered();
            if (pass === 'failure') throw new Error('TEST: a failure of the edge\'s own');
            await new Promise<void>(() => {});
            return answer;
        };
        const reply = mcp(world, bearer, 'tools/call', ingest(id), {}, id);
        await inWork;
        if (pass === 'deadline') world.timer.fireAll();
        const read = await reply;
        refusedAsRpc(world, what, { ...read, fields: read.headers }, { status, code, rpc: -32603, route: 'no_route', id });
        if (pass === 'deadline') assert.equal(read.headers['retry-after'], String(EDGE_RETRY_AFTER_SECONDS), `${what}: its Retry-After`);
    }
    world.hooks.afterAdmit = undefined;
    assert.equal(await jobs(world), 0, 'nothing written');
});

// @lesson -- red with the hosted MCP saying back the name of a tool it does not hold (services/masker/src/edge/mcp/server.ts, callTool), the
// first 64 units of the host's text, and the version a host asked in the error's data.
test('@lesson the hosted MCP names a tool it does not hold, and an argument a tool does not take, each written in four scripts with a value, by its place alone, the next step its cause\'s; a version it does not speak by those it does; no line, call or table keeps what was written', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const job = { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` };
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const value = `${name}-TEST-value`;
        const tool = await mcp(world, bearer, 'tools/call', { name, arguments: { [name]: value } }, { 'mcp-name': `=?base64?${Buffer.from(name).toString('base64')}?=` });
        assert.deepEqual([tool.status, (tool.body as { error?: unknown }).error], [200, { code: -32602, message: MCP_REFUSALS.tool.message, data: { nextStep: MCP_REFUSALS.tool.nextStep } }], `${name}: ${tool.text}`);
        const argument = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { ...job, [name]: value } });
        const result = (argument.body as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
        const said = JSON.parse(result.content[0]!.text) as { code?: string; detail?: string; nextStep?: string };
        assert.deepEqual([result.isError, said.code, said.detail, said.nextStep],
            [true, 'invalid_request', 'the tool\'s arguments do not hold its input schema: $: the member at place 2, from 0, is not allowed', toolArgumentsStep('genesysbrain_get_job')], name);
        for (const reply of [tool, argument]) assert.ok(![name, value].some((text) => reply.text.includes(text)), `${name}: ${reply.text}`);
        assert.deepEqual([...await world.holding(name), ...await world.holding(value)], [], `${name}: nothing written kept`);
    }
    const asked = await mcp(world, bearer, 'tools/list', {}, { 'mcp-protocol-version': 'TEST-velmorande' });
    assert.deepEqual([asked.status, (asked.body as { error?: unknown }).error], [400, { code: -32022, message: MCP_REFUSALS.version.message, data: { supported: MCP_REVISIONS, requested: '', nextStep: MCP_REFUSALS.version.nextStep } }], asked.text);
    assert.equal(world.calls.length, 0, 'no call: each refused before the core is asked');
});

test('an Origin not configured is 403 before anything else, on every method of the route, OPTIONS, GET and DELETE too; none, and one configured, pass; GET and DELETE 405', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, mcpOrigins: ['https://host.suite.example'] });
    const { bearer } = await world.mcpToken();
    const refused = await mcp(world, bearer, 'tools/list', {}, { origin: 'https://elsewhere.example' });
    assert.deepEqual([refused.status, (refused.body as { error?: { code: number } }).error?.code], [403, -32600], refused.text);
    for (const method of ['OPTIONS', 'GET', 'DELETE']) {
        const reply = await world.request(method, '/mcp', { bearer, headers: { origin: 'https://elsewhere.example' } });
        assert.deepEqual([reply.status, (reply.body as { error?: { code: number } }).error?.code, reply.headers.allow], [403, -32600, undefined], `${method}: ${reply.text}`);
    }
    assert.equal(world.calls.length, 0, 'no call');
    assert.equal((await mcp(world, bearer, 'tools/list', {}, { origin: 'https://host.suite.example' })).status, 200);
    assert.equal((await mcp(world, bearer, 'tools/list')).status, 200, 'no Origin: a host that is no browser');
    for (const method of ['GET', 'DELETE']) {
        const reply = await world.request(method, '/mcp', { bearer });
        assert.deepEqual([reply.status, reply.headers.allow], [405, 'POST, OPTIONS'], method);
    }
    const options = await world.request('OPTIONS', '/mcp', { headers: { origin: 'https://host.suite.example' } });
    assert.deepEqual([options.status, options.headers.allow], [204, 'POST, OPTIONS'], 'OPTIONS from an Origin configured');
});

test('@lesson GB-End-User at the hosted MCP, an API key\'s alone and never a host\'s, whatever its value -- an end user\'s id, empty, of no grammar, sent twice --: refused on its headers before its body, as an Origin or a media the server does not take, 400 with JSON-RPC\'s invalid request and no id, on tools/call of genesysbrain_ingest and genesysbrain_search, tools/list and a notification, before any call, any statement and any masking, nothing written; the same calls without it the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const endUser = `eu_${randomBytes(12).toString('hex')}`;
    const ingest = { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.` } };
    const search = { name: 'genesysbrain_search', arguments: { projectId: PROJECT, question: `What did ${CANARY} sign?`, spaces: [SPACE] } };
    const asked: Array<[string, Record<string, unknown>, number | null]> = [['tools/call', ingest, 1], ['tools/call', search, 2], ['tools/list', {}, 3], ['notifications/initialized', {}, null]];
    /** A refusal of the transport's: its status, its media, JSON-RPC's code, whether it names an id, and the line's route, status and calls. */
    const refusal = (reply: { readonly status: number; readonly headers: Readonly<Record<string, unknown>>; readonly body: unknown }) => [reply.status, reply.headers['content-type'],
        (reply.body as { error?: { code?: number } }).error?.code, Object.hasOwn(reply.body as object, 'id'), lastLine(world).route, lastLine(world).status, lastLine(world).coreCalls];
    const refusedHere = [400, 'application/json; charset=utf-8', -32600, false, 'edge_mcp', 400, 0];
    world.h.log.clear();
    for (const value of [endUser, '', 'TEST-user-42']) {
        for (const [method, params, id] of asked) {
            const reply = await mcp(world, bearer, method, params, { 'gb-end-user': value }, id);
            assert.deepEqual(refusal(reply), refusedHere, `${method}, ${JSON.stringify(value)}: ${reply.text}`);
        }
    }
    const message = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, ...ingest } }), 'utf8');
    const head = (...fields: readonly string[]) => ['POST /mcp HTTP/1.1', `host: ${EDGE_HOST}`, `authorization: Bearer ${bearer}`, 'content-type: application/json',
        `mcp-protocol-version: ${VERSION}`, 'mcp-method: tools/call', 'mcp-name: genesysbrain_ingest', ...fields, `content-length: ${message.length}`];
    const twice = await world.raw(Buffer.concat([Buffer.from([...head(`gb-end-user: ${endUser}`, `gb-end-user: ${endUser}`), 'connection: close', '', ''].join('\r\n')), message]));
    assert.deepEqual([twice.statusLine, (JSON.parse(twice.text) as { error?: { code?: number } }).error?.code], ['HTTP/1.1 400 Bad Request', -32600], `sent twice: ${twice.text}`);
    const waits = await world.continued(head(`gb-end-user: ${endUser}`, 'expect: 100-continue'), message);
    assert.deepEqual([waits.interim, waits.sent, waits.statusLine], [[], false, 'HTTP/1.1 400 Bad Request'], `the body never invited: ${waits.text}`);
    assert.deepEqual([world.calls.length, world.statements(), world.ner.calls.length, await jobs(world)], [0, [], 0, 0], 'no call, no statement, nothing masked, nothing written');
    // The controls: the same calls without the header, each answered.
    const ingested = await mcp(world, bearer, 'tools/call', ingest);
    assert.equal(toolSaid(ingested), 'Accepted', ingested.text);
    const found = await mcp(world, bearer, 'tools/call', search);
    const rows = (found.body as { result?: { isError?: boolean; structuredContent?: { data?: unknown } } }).result;
    assert.deepEqual([found.status, rows?.isError, Array.isArray(rows?.structuredContent?.data)], [200, undefined, true], found.text);
    assert.equal(((await mcp(world, bearer, 'tools/list', {}, {}, 3)).body as { result: { tools: unknown[] } }).result.tools.length, 4);
    assert.equal((await mcp(world, bearer, 'notifications/initialized', {}, {}, null)).status, 202);
    assert.deepEqual([world.calls.length > 0, world.statements().length > 0, await jobs(world)], [true, true, 1]);
});

// @lesson -- red with the key, the memory id or a page's provenance taken from the tool's arguments (packages/surface/src/emission.ts, toolInput;
// services/masker/src/edge/mcp/server.ts, callTool): a model writes the ids the core keeps, a name kept as an id as it was written.
test('@lesson the hosted genesysbrain_ingest takes no key, no memory id and no page\'s provenance: each refused by its schema, isError invalid_request, before any call and any masking; without them the server draws both, the memory id a client\'s, and the key goes by its digest alone', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const ingest = (extra: Record<string, unknown> = {}) => mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.`, ...extra } });
    const written = [
        ['a key', { idempotencyKey: randomUUID() }], ['a memory id', { memoryId: newMemoryId() }],
        ['a page', { provenance: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '1', docType: 'pdf' } }],
    ] as const;
    for (const [what, extra] of written) {
        world.calls.length = 0;
        const nerBefore = world.ner.calls.length;
        const result = ((await ingest(extra)).body as { result: { isError?: boolean; content: Array<{ text: string }> } }).result;
        assert.deepEqual([result.isError, JSON.parse(result.content[0]!.text).code], [true, 'invalid_request'], what);
        assert.deepEqual([world.calls.length, world.ner.calls.length - nerBefore], [0, 0], `${what}: no call, no masking`);
    }
    assert.equal(await jobs(world), 0);
    // The control: the write made, its memory's id in its form, its key on the channel by its digest alone.
    world.calls.length = 0;
    const said = ((await ingest()).body as { result: { structuredContent: { status: string; repeated: boolean } } }).result.structuredContent;
    assert.deepEqual([said.status, said.repeated], ['Accepted', false]);
    const [row, ...more] = await world.h.scratch.sql<Array<{ memory_id: string; idempotency_key_digest: string }>>`SELECT memory_id, idempotency_key_digest FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.deepEqual([more, /^[0-7][a-f0-9]{31}$/.test(row!.memory_id)], [[], true], row!.memory_id);
    const digests = world.calls.filter((call) => call.path === '/v1/edge/admission').map((call) => (JSON.parse(call.body.toString('utf8')) as { idempotencyKeyDigest: string }).idempotencyKeyDigest);
    assert.equal(digests.at(-1), row!.idempotency_key_digest);
});

test('a tools/call the core refuses the credential of: 401 with the challenge and invalid_token, and the masker\'s line counts the call it made', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const child = await world.child();
    const reply = await mcp(world, child.bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` } });
    assert.deepEqual([reply.status, reply.headers['www-authenticate']], [401, REFUSED], reply.text);
    assert.deepEqual([world.calls.length, lastLine(world).route, lastLine(world).coreCalls], [1, 'edge_mcp', 1]);
    const token = await world.mcpToken();
    assert.equal((await mcp(world, token.bearer, 'tools/call', { name: 'genesysbrain_get_job', arguments: { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` } })).status, 200, 'the control');
});

// @lesson: the logout's epoch. An MCP host's ingest admitted before a logout everywhere of its
// subject, enqueued after it on its ticket: its subject's epoch refuses it, a dead credential -- the host is told so, 401 with the
// challenge, as at the admission --, and nothing is written.
test('@lesson an MCP host\'s ingest admitted before a logout everywhere and enqueued after it: 401 with the challenge and invalid_token, nothing written', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const subjects = createSubjectSessions({ store: new PostgresSessionStore(world.h.database.db), terminator: world.h.idp.terminator, now: world.h.clock.now });
    world.hooks.beforeEnqueue = async (request) => {
        await subjects.revokeSubject(SUBJECT);
        return request;
    };
    const reply = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.` } });
    assert.deepEqual([reply.status, reply.headers['www-authenticate']], [401, REFUSED], reply.text);
    assert.deepEqual(world.h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.outcome, { reason: 'begun_before_kill' }, 'the core refused it on its subject\'s epoch');
    assert.equal(await jobs(world), 0, 'nothing written');
});

// @lesson: the enqueue's 401 is the channel's -- its ticket refused, or its peer -- never the host's credential, which the admission read
// live one call before. Red with it read as the host's: a 401 with invalid_token, the host told to be authorized again for nothing.
test('@lesson a ticket the core refuses at the enqueue is the channel\'s failure at the hosted MCP: the tool\'s result, isError, unavailable, no 401 and no challenge, the line naming it; the honest ticket the control', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const ingest = () => mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content: `Met ${CANARY}.` } });
    world.hooks.beforeEnqueue = (request) => {
        const [form, payload, mac] = request.ticket.split('.') as [string, string, string];
        return { ...request, ticket: `${form}.${payload}.${mac.startsWith('A') ? 'B' : 'A'}${mac.slice(1)}` };
    };
    const reply = await ingest();
    assert.deepEqual([reply.status, reply.headers['www-authenticate']], [200, undefined], reply.text);
    const result = (reply.body as { result?: { isError?: boolean; content: Array<{ text: string }> } }).result;
    assert.deepEqual([result?.isError, JSON.parse(result?.content[0]?.text ?? '{}').code], [true, 'unavailable'], reply.text);
    assert.deepEqual(world.h.answered.filter((a) => a.path === '/v1/ingest').at(-1)?.outcome, { reason: 'ticket_forged' }, 'the core refused the ticket');
    assert.deepEqual([lastLine(world).status, lastLine(world).refusal, lastLine(world).coreCalls], [200, 'enqueue_unauthorized', world.calls.length], 'the line names it');
    assert.equal(await jobs(world), 0, 'nothing written');
    world.hooks.beforeEnqueue = undefined;
    const honest = (await ingest()).body as { result: { isError?: boolean; structuredContent: { status: string } } };
    assert.deepEqual([honest.result.isError, honest.result.structuredContent.status], [undefined, 'Accepted'], 'the control, the honest ticket');
});

test('a tool\'s refusal is its result with isError, the problem\'s code and action: arguments outside the input schema, a job another\'s, a memory id written', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken();
    const refusedWith = async (name: string, args: Record<string, unknown>) => {
        const reply = await mcp(world, bearer, 'tools/call', { name, arguments: args });
        assert.equal(reply.status, 200, reply.text);
        const result = (reply.body as { result: { isError: boolean; content: Array<{ text: string }> } }).result;
        assert.equal(result.isError, true, reply.text);
        return JSON.parse(result.content[0]!.text) as { code: string; action: string };
    };
    assert.deepEqual(await refusedWith('genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE }), {
        code: 'invalid_request', title: 'Invalid request', action: 'fix_request', retryable: false, detail: 'the tool\'s arguments do not hold its input schema: $: lacks content',
        nextStep: toolArgumentsStep('genesysbrain_ingest'),
    });
    const theirs = await refusedWith('genesysbrain_get_job', { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` }) as { code: string; action: string; nextStep?: string };
    assert.deepEqual([theirs.code, theirs.action, theirs.nextStep], ['job_not_found', 'none', PROBLEMS.job_not_found.nextStep]);
    assert.ok(![JOB_READ, WRITE_RECEIVED, MEMBER_READ].includes(String(theirs.nextStep)), 'its cause\'s, never the operation\'s');
    const reserved = await mcp(world, bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, memoryId: `8${'0'.repeat(31)}`, content: 'x' } });
    assert.equal(JSON.parse((reserved.body as { result: { content: Array<{ text: string }> } }).result.content[0]!.text).code, 'invalid_request', 'the input schema refuses a memory id written');
    assert.equal(await jobs(world), 0);
});

/** The edge's time, which the core's composition behind it reads on the machine's clock: a request's time left and its calls' budgets as one. */
const AT_THE_EDGE: Reading = { machineTimed: true };

/**
 * One world's life at the edge: her page by the REST ingest and again by the hosted MCP, the second page by REST, each written and its
 * stages ended, the step its first stage asks held till then and served; then a search, an answer and rows in clear naming her, by REST
 * and by genesysbrain_search, the host approved for the clear.
 */
/**
 * A phase with the ids of the hosted MCP's write, which are drawn of its world's own text under the masker's key (services/masker/src/edge/mcp/
 * sameCall.ts), each by a name both worlds share, of its length: public as a tag's id is, and what else parts the worlds parts them still.
 */
const drawnAlike = (read: Phase, ids: readonly string[]): Phase =>
    JSON.parse(ids.reduce((text, id, n) => text.replaceAll(id, String(n).padStart(id.length, '0')), JSON.stringify(read))) as Phase;

/** The memory ids of her REST writes, before any the server draws: what lists memories by their ids lists them in one order in both worlds. */
const REST_MEMORIES = ['a', 'b'].map((end) => end.padStart(32, '0')) as [string, string];

async function edgeLifecycleOf(t: TestContext, w: World) {
    const judge = surnameJudge();
    const world = await edgeWorld(t, { double: { names: namesOf(w) }, judge, embeddings: worldsEmbeddings(), random: worldsRandom('two worlds'), harnessDurations: true, relays: true });
    const { bearer } = await world.child();
    const host = await world.mcpToken();
    const worker = await worldsWorker(t, world);
    const rest = (content: string, memoryId: string, key: string) => async () => {
        const reply = await world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, { bearer, body: { memoryId, content }, headers: { 'idempotency-key': key }, operationId: 'edgeIngestMemory' });
        assert.equal(reply.status, 202, reply.text);
    };
    const hosted = (content: string) => async () => {
        const reply = await mcp(world, host.bearer, 'tools/call', { name: 'genesysbrain_ingest', arguments: { projectId: PROJECT, spaceId: SPACE, content } });
        assert.equal(toolSaid(reply), 'Accepted', reply.text);
    };
    const wayIn = await phaseOf(world, worker, AT_THE_EDGE);
    await writtenPage(world, worker, rest(pageOf(w), REST_MEMORIES[0], '00000000-0000-4000-8000-000000000001'), 3);
    await writtenPage(world, worker, hosted(pageOf(w, 'renewed')), 6);
    await writtenPage(world, worker, rest(SECOND_PAGE, REST_MEMORIES[1], '00000000-0000-4000-8000-000000000002'), 9);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const written = await wayIn();
    const linked = { classes: (await classesOf(world)).length, judged: judge.calls.filter((c) => c.kind !== 'identity').length };
    const appId = await world.hostApp(TEST_CLIENT_ID, null);
    await world.h.scratch.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${appId}`;
    world.model.script = answerScript;
    const wayBack = await phaseOf(world, worker, AT_THE_EDGE);
    const called = world.relays!.masker.exchanges.length;
    const shown: unknown[] = [];
    for (const asked of [{}, { want: 'answer' }, { consent: { mode: 'clear' } }]) {
        const reply = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer, body: { question: questionOf(w), spaces: [SPACE], ...asked }, operationId: 'edgeSearch' });
        assert.equal(reply.status, 200, reply.text);
        const tool = await mcp(world, host.bearer, 'tools/call', { name: 'genesysbrain_search', arguments: { projectId: PROJECT, question: questionOf(w), spaces: [SPACE], ...asked } });
        const result = (tool.body as { result: { isError?: boolean; structuredContent: unknown } }).result;
        assert.equal(result.isError, undefined, tool.text);
        shown.splice(0, shown.length, pageValues(reply.body as Parameters<typeof pageValues>[0]), pageValues(result.structuredContent as Parameters<typeof pageValues>[0]));
    }
    const read = await wayBack();
    // The core's calls to the masker on the way back, by their paths.
    const back = world.relays!.masker.exchanges.slice(called).map((exchange) => exchange.target);
    const drawn = [...new Set(world.calls.flatMap((call) => {
        const { audience, idempotencyKeyDigest, source } = JSON.parse(call.body.toString('utf8')) as { audience?: string; idempotencyKeyDigest?: string; source?: { memoryId?: string } };
        return [...(audience === 'edge-mcp' && idempotencyKeyDigest !== undefined ? [idempotencyKeyDigest] : []), ...(source?.memoryId === undefined || REST_MEMORIES.includes(source.memoryId) ? [] : [source.memoryId])];
    }))];
    assert.deepEqual(drawn.map((id) => id.length), [64, 64, 32], 'the hosted write\'s: the key it may have been sent under before, its own, its memory\'s');
    return { compared: { written: drawnAlike(written, drawn), read: drawnAlike(read, drawn) }, rendered: shown, linked, back };
}

// @lesson -- red with a value held too_long at its cap or whole past it, or a slot or a piece the width its value gives
// (services/masker/src/codec/content.ts), or a count, an order, a header or a time that a value's length moves, in the masker's calls to
// the core and the core's to the masker, a row or a statement: the edge masks in the masker what its clients write in clear.
test('@lesson two worlds whose values differ, of other lengths -- her name past a person\'s cap in one, an organization\'s and an amount\'s at their caps in one and a byte past them in the other, a partner\'s and a deposit\'s within their caps, longer in one -- through the edge: her page by the REST ingest and again by the hosted MCP\'s genesysbrain_ingest, a second a judge links to it by her surname, their stages\' brief and the records that read it, the identity step; a search, an answer and rows in clear naming her, by REST and by genesysbrain_search; every exchange between the masker and the core both ways as written, both worlds\' relations and sequences, every column\'s bytes and stored size, every statement\'s parameters as written, the jobs the worker took, the core\'s lines and the masker\'s, the same, but the counts the masker\'s line declares and the ids drawn of the tool\'s write', WAITS, async (t) => {
    const [within, past] = WORLDS;
    assert.deepEqual([standing(within).organization, standing(past).organization, standing(past).amount], [0, 1, 1], 'at and past the families\' caps');
    const a = await seeded('two worlds', () => edgeLifecycleOf(t, within));
    const b = await seeded('two worlds', () => edgeLifecycleOf(t, past));
    // The controls: her page's row rendered in clear at the edge with each world's own values, by REST and by the tool alike.
    const own = [within.person, within.organization, within.amount, within.partner, within.deposit];
    assert.deepEqual([a.rendered, b.rendered], [[own, own], [['too_long', 'too_long', 'too_long', past.partner, past.deposit], ['too_long', 'too_long', 'too_long', past.partner, past.deposit]]]);
    // Her two writings linked and the judge asked in both.
    assert.ok(a.linked.judged > 0, 'the judge asked');
    assert.deepEqual([a.linked, b.linked], [{ classes: 1, judged: a.linked.judged }, { classes: 1, judged: a.linked.judged }]);
    // The instrument reads each part of either phase, the core's calls to the masker among them: on the way back the edge masks the
    // question itself, and the core's calls are the answers' completions, by REST and by the tool.
    const answers = [MASKER_PATHS.completion, MASKER_PATHS.completion];
    assert.deepEqual([a.back, b.back], [answers, answers]);
    for (const [phase, read] of Object.entries(a.compared)) {
        for (const part of ['stored', 'statements', 'lines', 'maskerLines', 'core', 'masker'] as const) {
            assert.ok(JSON.stringify(read[part]).length > 2, `the control: the instrument reads ${phase}'s ${part}`);
        }
    }
    await t.test('the way in: her page by REST and by the hosted MCP, the second, their stages and the identity step', (st) => heldAlike(st, a.compared.written, b.compared.written));
    await t.test('the way back: a search, an answer and rows in clear, by REST and by genesysbrain_search', (st) => heldAlike(st, a.compared.read, b.compared.read));
});
