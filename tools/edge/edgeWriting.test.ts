// Who wrote a row written at the edge, on the real servers and tables: the hosted MCP's ingest tool writes a statement said by the agent
// that calls it unless the call says otherwise, the host on its version by its client's id's digest keyed by its project, so that two
// hosts of one person are told apart, one client is two hosts in two projects, and no client's id, address or plain digest is in a row;
// the REST edge, a member's session's child, writes a person's document by default. A page either publishes, another member reads as the
// sealed ingest's, through the search and every tool; the edge's search narrows by writers and source.
// Every name is invented. Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, hkdfSync, randomUUID } from 'node:crypto';
import { PROBLEMS, toolArgumentsStep } from '../../packages/surface/src/problems.ts';
import { TEST_ADMISSION_TICKET_KEY } from '../../services/core/src/http/testing/admissionTicket.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import { statedIn } from '../sealed/testing/toolRows.ts';
import { OTHER as OTHER_PROJECT, PROJECT, SPACE, SUBJECT, edgeWorld, newMemoryId, type EdgeWorld } from './testing/world.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';

const WAITS = { timeout: 120_000 };
const CANARY = 'Ismay Quorran';
const DOUBLE = { names: [{ surface: CANARY, category: 'person' as const }] };
const VERSION = '2026-07-28';
const META = { 'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
const HOST_A = 'https://host-a.suite.example/client.json';
const HOST_B = 'https://host-b.suite.example/client.json';

type Row = Readonly<Record<string, unknown>> & { readonly text: string };

/** A host's digest as the lesson derives it on its own from a tickets' key: a root by HKDF-SHA256, its HMAC of the project's id, then the client's id. */
const keyedDigest = (ticketKey: Uint8Array, projectId: string, clientId: string): string => {
    const root = Buffer.from(hkdfSync('sha256', ticketKey, Buffer.alloc(0), 'gb/1/host-digest', 32));
    return createHmac('sha256', createHmac('sha256', root).update(projectId, 'utf8').digest()).update(clientId, 'utf8').digest('hex');
};
/** What a host's writes keep in a project of the world, whose core holds the suites' tickets' key; and the six digits its rows show. */
const digestOf = (clientId: string, projectId: string = PROJECT): string => keyedDigest(TEST_ADMISSION_TICKET_KEY, projectId, clientId);
const labelOf = (clientId: string): string => digestOf(clientId).slice(0, 6);

/** A tools/call to /mcp under a host's token, its transport's headers as a host sends them. */
const called = (world: EdgeWorld, bearer: string, name: string, args: Record<string, unknown>) => world.request('POST', '/mcp', {
    bearer, headers: { 'mcp-protocol-version': VERSION, 'mcp-method': 'tools/call', 'mcp-name': name },
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name, arguments: args } },
});

/** A tool's structured result, or its refusal's text. */
const resultOf = (reply: { readonly body: unknown; readonly text: string }) => {
    const { result } = reply.body as { result?: { isError?: boolean; structuredContent?: Record<string, unknown> } };
    assert.ok(result !== undefined && result.isError === undefined, reply.text);
    return result.structuredContent!;
};

// @lesson -- red with the host left off the ingest's ticket (services/core/src/http/edgeRoutes.ts, `hc`) or off the job's and the version's
// columns, and with the hosted door's default taken out (services/masker/src/edge/mcp/server.ts, MCP_WRITING): two hosts of one person
// read as one, or her agent's statement as her own document.
test('@lesson the hosted MCP\'s ingest writes a statement said by the agent that calls it, its host on the version by its client\'s digest: two hosts of one person told apart, no client\'s id in a row; the REST edge writes a person\'s document', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const a = await world.mcpToken(SUBJECT, { clientId: HOST_A });
    const b = await world.mcpToken(SUBJECT, { clientId: HOST_B });
    const { bearer: child } = await world.child();
    for (const [bearer, marker] of [[a.bearer, 'MARKHOSTA'], [b.bearer, 'MARKHOSTB']] as const) {
        const reply = await called(world, bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell ${marker} twice.` });
        assert.equal(resultOf(reply).status, 'Accepted', reply.text);
    }
    const person = await called(world, a.bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell MARKHOSTPERSON twice.`, speaker: 'person' });
    assert.equal(resultOf(person).status, 'Accepted', person.text);
    const rest = await world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
        bearer: child, body: { memoryId: newMemoryId(), content: `${CANARY} rang the Pellow bell MARKREST twice.` }, headers: { 'idempotency-key': randomUUID() }, operationId: 'edgeIngestMemory',
    });
    assert.equal(rest.status, 202, rest.text);
    const worker = await world.worker(t);
    await worker.ended(12);
    const found = resultOf(await called(world, a.bearer, 'genesysbrain_search', { projectId: PROJECT, question: `${CANARY} rang the Pellow bell`, spaces: [SPACE] }));
    const rows = found.data as Row[];
    const by = (marker: string) => rows.find((row) => row.text.includes(marker))!;
    const who = (row: Row) => [row.speaker, row.source, row.mine, row.app, row.host];
    assert.deepEqual(who(by('MARKHOSTA')), ['agent', 'said', true, null, labelOf(HOST_A)], 'said by her agent, host A');
    assert.deepEqual(who(by('MARKHOSTB')), ['agent', 'said', true, null, labelOf(HOST_B)], 'host B, told apart');
    assert.notEqual(by('MARKHOSTA').host, by('MARKHOSTB').host);
    assert.deepEqual(who(by('MARKHOSTPERSON')), ['person', 'said', true, null, labelOf(HOST_A)], 'a person\'s own words relayed, as the call declares');
    assert.deepEqual(who(by('MARKREST')), ['person', 'document', true, null, null], 'the REST edge: a person\'s document');
    const [versions] = await world.h.scratch.sql<Array<{ hosts: string[] }>>`SELECT array_agg(DISTINCT host) FILTER (WHERE host IS NOT NULL) AS hosts FROM core.documents`;
    assert.deepEqual([...versions!.hosts].sort(), [digestOf(HOST_A), digestOf(HOST_B)].sort(), 'each version its host\'s digest');
    for (const id of [HOST_A, HOST_B, 'host-a.suite.example']) assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.documents WHERE host LIKE ${`%${id}%`}`).length, 0, `no ${id} in a row`);
    assert.ok(![HOST_A, HOST_B].some((id) => JSON.stringify(found).includes(id)), 'nor in a reply');
});

// The speaker's zone a host gives the hosted MCP's ingest tool, carried through the edge's body to the receipt of its statement said; one
// past its bounds refused by the tool's schema before the core is asked. @lesson -- red with the edge's body taking no zone
// (services/masker/src/edge/request.ts, EDGE_MEMBERS): the host's zone refused.
test('@lesson the hosted MCP\'s ingest carries the zone its host gives through the edge\'s body, its receipt\'s; one past its bounds refused by the tool\'s schema, the core not asked', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const a = await world.mcpToken(SUBJECT, { clientId: HOST_A });
    const reply = await called(world, a.bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell MARKZONE.`, zone: -480 });
    assert.equal(resultOf(reply).status, 'Accepted', reply.text);
    const zones = await world.h.scratch.sql<Array<{ zone: number | null }>>`SELECT zone FROM core.document_receipts`;
    assert.deepEqual(zones.map((receipt) => receipt.zone), [-480]);
    world.calls.length = 0;
    const off = await called(world, a.bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell MARKZONE.`, zone: 841 });
    const { result } = off.body as { result?: { isError?: boolean } };
    assert.ok(result?.isError === true && off.text.includes('invalid_request') && off.text.includes('zone'), off.text);
    assert.equal(world.calls.length, 0, 'the core not asked');
});

// @lesson -- red with a host's digest the plain SHA-256 of its client's id, or with its project left out of its key (services/core/src/http/
// admissionTicket.ts, hostDigestOf): a reader who holds a list of clients matches one to a row, and one client reads as one host everywhere.
test('@lesson a host\'s digest is keyed by its project at its admission: the HMAC-SHA256 of its client\'s id under its project\'s key, derived from the tickets\' key, whole on its job and its version, by six digits on its rows; one client two digests in two projects, neither its plain SHA-256 nor what another key derives; two calls, one statement each', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    await searchWorld(world.h.scratch).member(OTHER_PROJECT, SPACE, SUBJECT);
    const { bearer } = await world.mcpToken(SUBJECT, { clientId: HOST_A });
    const question = `${CANARY} rang the Pellow bell`;
    for (const projectId of [PROJECT, OTHER_PROJECT]) {
        world.calls.length = 0;
        world.h.log.clear();
        const reply = await called(world, bearer, 'genesysbrain_ingest', { projectId, spaceId: SPACE, content: `${question} MARKKEYED twice.` });
        assert.equal(resultOf(reply).status, 'Accepted', reply.text);
        assert.deepEqual([world.calls.map((call) => call.path), world.statements().length], [['/v1/edge/admission', '/v1/ingest'], 2], 'the digest in memory');
    }
    type Kept = Array<{ project_id: string; host: string }>;
    const byProject = (rows: Kept) => new Map(rows.map((row) => [row.project_id, row.host]));
    const jobs = byProject(await world.h.scratch.sql<Kept>`SELECT project_id, host FROM core.ingest_jobs WHERE host IS NOT NULL`);
    const worker = await world.worker(t);
    await worker.ended(6);
    const versions = byProject(await world.h.scratch.sql<Kept>`SELECT project_id, host FROM core.documents WHERE host IS NOT NULL`);
    const plain = createHash('sha256').update(HOST_A, 'utf8').digest('hex');
    const anotherKey = createHash('sha256').update('TEST MATERIAL ONLY: another core\'s tickets\' key').digest();
    for (const projectId of [PROJECT, OTHER_PROJECT]) {
        const kept = versions.get(projectId)!;
        assert.deepEqual([jobs.get(projectId), kept], [digestOf(HOST_A, projectId), digestOf(HOST_A, projectId)], 'the HMAC under its project\'s key, whole');
        // A reader without the key matches no client it knows to the row: neither its plain SHA-256 nor a digest under another key is it.
        assert.ok(kept !== plain && kept !== keyedDigest(anotherKey, projectId, HOST_A), 'none a reader without the key derives');
        const rows = resultOf(await called(world, bearer, 'genesysbrain_search', { projectId, question, spaces: [SPACE] })).data as Row[];
        assert.deepEqual(rows.map((row) => row.host), [kept.slice(0, 6)], 'shown by six digits');
    }
    assert.notEqual(versions.get(PROJECT), versions.get(OTHER_PROJECT), 'one client, two hosts in two projects');
});

// @lesson -- red with the edge's filters dropped on their way (services/masker/src/edge/request.ts, SEARCH_MEMBERS; work.ts, the core's body;
// services/core/src/http/edgeSearchRoutes.ts, filtersOf): the REST search and the hosted MCP's search tool read every writer's rows.
test('@lesson the edge\'s search, REST and the hosted MCP\'s tool, narrows to the writers and the source it names; a filter off its form refused by its place with the form it takes, never its value', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const host = await world.mcpToken(SUBJECT, { clientId: HOST_A });
    const { bearer: child } = await world.child();
    assert.equal(resultOf(await called(world, host.bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell MARKSAID twice.` })).status, 'Accepted');
    const rest = await world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
        bearer: child, body: { memoryId: newMemoryId(), content: `${CANARY} rang the Pellow bell MARKDOC twice.` }, headers: { 'idempotency-key': randomUUID() }, operationId: 'edgeIngestMemory',
    });
    assert.equal(rest.status, 202, rest.text);
    const worker = await world.worker(t);
    await worker.ended(6);
    const question = `${CANARY} rang the Pellow bell`;
    const markers = (rows: readonly Row[]) => rows.map((row) => /MARK[A-Z]+/u.exec(row.text)![0]).sort();
    const viaTool = async (filters: Record<string, unknown>) => markers(resultOf(await called(world, host.bearer, 'genesysbrain_search', { projectId: PROJECT, question, spaces: [SPACE], ...filters })).data as Row[]);
    const viaRest = async (filters: Record<string, unknown>) => {
        const reply = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer: child, body: { question, spaces: [SPACE], ...filters }, operationId: 'edgeSearch' });
        assert.equal(reply.status, 200, reply.text);
        return markers((reply.body as { data: Row[] }).data);
    };
    for (const read of [viaTool, viaRest]) {
        assert.deepEqual(await read({}), ['MARKDOC', 'MARKSAID']);
        assert.deepEqual(await read({ writers: ['mine'], source: 'said' }), ['MARKSAID'], 'what she said, through her agent');
        assert.deepEqual(await read({ source: 'document' }), ['MARKDOC']);
        assert.deepEqual(await read({ writers: [`app_${'e'.repeat(24)}`] }), [], 'no app wrote here');
    }
    // The hosted tool's refusal of a filter off its form: by its place and its form, the tool called again by its schema, never the value.
    const offTool = await called(world, host.bearer, 'genesysbrain_search', { projectId: PROJECT, question, spaces: [SPACE], writers: ['Ismay'] });
    const refusal = JSON.parse((offTool.body as { result: { content: Array<{ text: string }> } }).result.content[0]!.text) as { code: string; detail: string; nextStep?: string };
    assert.deepEqual([refusal.code, refusal.nextStep], ['invalid_request', toolArgumentsStep('genesysbrain_search')], offTool.text);
    assert.ok(refusal.detail.includes('$.writers[0]') && !offTool.text.includes('Ismay'), offTool.text);
    // A call the edge's reader refuses says the tool called again by its schema; one the masker refuses its code's step; never the
    // operation's, nor the value.
    const toFix: ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>, string, string]> = [
        ['genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: '' }, 'invalid_request', toolArgumentsStep('genesysbrain_ingest')],
        ['genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} `.repeat(3000) }, 'content_too_long', PROBLEMS.content_too_long.nextStep],
        ['genesysbrain_search', { projectId: PROJECT, question: `${CANARY} `.repeat(3000), spaces: [SPACE] }, 'content_too_long', PROBLEMS.content_too_long.nextStep],
    ];
    for (const [name, args, code, step] of toFix) {
        const reply = await called(world, host.bearer, name, args);
        const said = JSON.parse((reply.body as { result: { content: Array<{ text: string }> } }).result.content[0]!.text) as { code: string; nextStep?: string };
        assert.deepEqual([said.code, said.nextStep], [code, step], reply.text.slice(0, 400));
        assert.ok(!reply.text.includes(CANARY), `${name}: ${reply.text.slice(0, 400)}`);
    }
    for (const [filters, issue] of [[{ writers: ['mine', 'Ismay'] }, '/writers/1'], [{ writers: [] }, '/writers'], [{ source: 'Ismay' }, '/source']] as const) {
        const refused = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer: child, body: { question, spaces: [SPACE], ...filters }, operationId: 'edgeSearch' });
        const { code, issues } = refused.body as { code: string; issues: Array<{ path: string; message?: string }> };
        assert.deepEqual([refused.status, code, issues.map((i) => i.path)], [400, 'invalid_request', [issue]], refused.text);
        assert.ok(typeof issues[0]!.message === 'string' && !refused.text.includes('Ismay'), refused.text);
    }
});

// @lesson -- red with publishToSpace refused at the edge (services/masker/src/edge/request.ts, EDGE_MEMBERS) or dropped on its way to the
// core: a page published at the REST edge, or by the hosted MCP's tool, stays its writer's, read by no other member.
test('@lesson a page published at the REST edge, and by the hosted MCP\'s ingest tool, is read by another member as a sealed ingest\'s is, its writer told as declared, the host\'s person\'s agent by the host\'s digest; one not published by none', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const OTHER = 'TEST-member-quorrell';
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, OTHER);
    const host = await world.mcpToken(SUBJECT, { clientId: HOST_A });
    const { bearer: child } = await world.child();
    for (const [marker, publish] of [['MARKMCPPUB', true], ['MARKMCPOWN', false]] as const) {
        const said = await called(world, host.bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell ${marker} twice.`, ...(publish ? { publishToSpace: true } : {}) });
        assert.equal(resultOf(said).status, 'Accepted', said.text);
    }
    for (const [marker, publish] of [['MARKRESTPUB', true], ['MARKRESTOWN', false]] as const) {
        const rest = await world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
            bearer: child, body: { memoryId: newMemoryId(), content: `${CANARY} rang the Pellow bell ${marker} twice.`, ...(publish ? { publishToSpace: true } : {}) },
            headers: { 'idempotency-key': randomUUID() }, operationId: 'edgeIngestMemory',
        });
        assert.equal(rest.status, 202, rest.text);
    }
    const worker = await world.worker(t);
    await worker.ended(12);
    const question = `${CANARY} rang the Pellow bell`;
    const { bearer: theirs } = await world.child(OTHER);
    const read = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer: theirs, body: { question, spaces: [SPACE] }, operationId: 'edgeSearch' });
    assert.equal(read.status, 200, read.text);
    const rows = (read.body as { data: Row[] }).data;
    const who = (marker: string) => { const row = rows.find((r) => r.text.includes(marker)); return row === undefined ? null : [row.speaker, row.source, row.mine, row.host]; };
    assert.deepEqual(who('MARKMCPPUB'), ['agent', 'said', false, labelOf(HOST_A)], 'published by the host\'s tool');
    assert.deepEqual(who('MARKRESTPUB'), ['person', 'document', false, null], 'published at the REST edge');
    assert.deepEqual([who('MARKMCPOWN'), who('MARKRESTOWN')], [null, null], 'neither unpublished page');
    const [published] = await world.h.scratch.sql<Array<{ n: string }>>`SELECT count(*) AS n FROM core.documents WHERE space_publication IS NOT NULL`;
    assert.equal(Number(published!.n), 2, 'two publications, as the sealed ingest writes them');
    // What the other member's model reads of them: the host's person's agent, by the host's digest, and a person.
    let step = 0;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? undefined
        : { text: JSON.stringify(step++ === 0 ? callWritten('search', { query: 'the Pellow bell' }) : answerWritten('not stated', [], 'unknown')) });
    const reasoned = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer: theirs, body: { question, spaces: [SPACE], want: 'reason' }, operationId: 'edgeSearch' });
    assert.equal(reasoned.status, 200, reasoned.text);
    const first = world.model.attempts[0]!.prompt;
    assert.match(first, new RegExp(`written \\d{4}-\\d{2}-\\d{2} #\\d+ by person's agent via ${labelOf(HOST_A)}`, 'u'));
    assert.match(first, /written \d{4}-\d{2}-\d{2} #\d+ by person\b(?!')/u);
    for (const word of [HOST_A, 'host-a.suite.example', OTHER]) assert.ok(world.model.attempts.every((a) => !a.prompt.includes(word)), word);
});

const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
/** A row's writing as a reader receives it: its receipt by its form, the instant or the day alone; its place in its day; who wrote it. */
const writingOf = (row: Readonly<Record<string, unknown>> | undefined, at: unknown) => (row === undefined ? null
    : [INSTANT.test(String(at)) ? 'instant' : DAY.test(String(at)) ? 'day' : at, row.order, row.speaker, row.source, row.mine, row.app, row.host]);

// @lesson -- red with a tool's rows read with the host left off (services/core/src/search/tools.ts, writingOf), with the hosted MCP's
// publication dropped (services/masker/src/edge/mcp/server.ts), or with another member's row read with its instant
// (services/core/src/search/written.ts): a host's row read through a tool says no host, reaches no other member, or tells its instant.
test('@lesson two hosts of one person write through the hosted MCP\'s ingest tool, each row read back by the search and by every tool -- the entity\'s passages, the records, the nearest records, a page read --: by her, hers with its instant and its place in its day; by another member at each door, the published alone, by its day and its place among what that member reads; each host by six digits of its own', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const READER = 'TEST-member-quorrell';
    await searchWorld(world.h.scratch).member(PROJECT, SPACE, READER);
    const a = await world.mcpToken(SUBJECT, { clientId: HOST_A });
    const b = await world.mcpToken(SUBJECT, { clientId: HOST_B });
    // In their order, so that each holds its place in the day: through each host, a page published and a page her own.
    const pages = [[a, 'MARKAPUB', HOST_A, true], [a, 'MARKAOWN', HOST_A, false], [b, 'MARKBPUB', HOST_B, true], [b, 'MARKBOWN', HOST_B, false]] as const;
    for (const [host, marker, , publish] of pages) {
        const said = await called(world, host.bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell ${marker} twice.`, ...(publish ? { publishToSpace: true } : {}) });
        assert.equal(resultOf(said).status, 'Accepted', said.text);
    }
    // Each page's version gives one record of its own, a unit of its own: its statement and its meeting's name naming its page's marker.
    const transport = providerDouble((sent: Attempt) => {
        if (!sent.caller.startsWith(RECORDS_CALLER)) return stageAnswer(sent.caller);
        const marker = /MARK[A-Z]+/u.exec(sent.prompt)?.[0] ?? 'MARKNONE';
        return { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: `A meeting ${marker} took place.`, fields: { ...STAGE_RECORD.fields, name: `the meeting ${marker}` } }], passages: [] }) };
    });
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.ended(3 * pages.length);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    assert.notEqual(labelOf(HOST_A), labelOf(HOST_B), 'two hosts, two labels');
    const question = `${CANARY} rang the Pellow bell`;
    const viaHost = async (bearer: string) => resultOf(await called(world, bearer, 'genesysbrain_search', { projectId: PROJECT, question, spaces: [SPACE] })).data as Row[];
    const viaRest = async (bearer: string) => {
        const reply = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer, body: { question, spaces: [SPACE] }, operationId: 'edgeSearch' });
        assert.equal(reply.status, 200, reply.text);
        return (reply.body as { data: Row[] }).data;
    };
    const searched = (rows: readonly Row[], marker: string) => { const row = rows.find((r) => r.text.includes(marker)); return writingOf(row, row?.writtenAt); };
    const herSearch = await viaHost(a.bearer);
    const tag = /\[PERSON_[0-9a-f]+\]/u.exec(JSON.stringify(herSearch))![0];
    type ToolRow = Readonly<Record<string, unknown>>;
    /**
     * Every tool's reply to a reader, whole, and what each tool says of the page that holds a marker: the records' by the record its unit's
     * row says states it.
     */
    const throughTools = async (asker: Parameters<EdgeWorld['tool']>[0]) => {
        const passages = (await world.tool(asker, 'entity', { tag, list: 'passages' })).passages as ToolRow[];
        const records = (await world.tool(asker, 'records', { type: 'event' })).rows as ToolRow[];
        const nearest = (await world.tool(asker, 'record_search', { query: 'A meeting took place' })).records as ToolRow[];
        const read = await Promise.all(passages.map((passage) => world.tool(asker, 'read', { doc: String(passage.document), page: 1 })));
        const of = (rows: readonly ToolRow[], marker: string) => { const row = rows.find((r) => JSON.stringify(r).includes(marker)); return writingOf(row, row?.written_at); };
        return { replies: JSON.stringify([passages, records, nearest, read]),
            by: (marker: string) => ({ entity: of(passages, marker), records: of(statedIn(records), marker), nearest: of(nearest, marker), read: of(read, marker) }) };
    };
    // Hers, whichever host wrote it: its instant, its place among her four, its host's label; a page read holds its one version.
    const hers = await throughTools(await world.h.signIn(SUBJECT));
    pages.forEach(([, marker, host], at) => {
        const who = ['agent', 'said', true, null, labelOf(host)];
        assert.deepEqual(searched(herSearch, marker), ['instant', at + 1, ...who], `${marker}: her search`);
        assert.deepEqual(hers.by(marker), { entity: ['instant', at + 1, ...who], records: ['instant', at + 1, ...who], nearest: ['instant', at + 1, ...who], read: ['instant', 1, ...who] }, `${marker}: her tools`);
    });
    // Another member at the REST edge, through a host of their own and through every tool: the published pages, by their day and their place
    // among the two that member reads; no private row and no instant in any reply.
    const { bearer: child } = await world.child(READER);
    const { bearer: theirHost } = await world.mcpToken(READER, { clientId: 'https://host-c.suite.example/client.json' });
    const theirs = await throughTools(await world.h.signIn(READER));
    const searches = [await viaRest(child), await viaHost(theirHost)];
    for (const [marker, host, place] of [['MARKAPUB', HOST_A, 1], ['MARKBPUB', HOST_B, 2]] as const) {
        const who = ['day', place, 'agent', 'said', false, null, labelOf(host)];
        for (const rows of searches) assert.deepEqual(searched(rows, marker), who, `${marker}: another member's search`);
        assert.deepEqual(theirs.by(marker), { entity: who, records: who, nearest: who, read: ['day', 1, ...who.slice(2)] }, `${marker}: another member's tools`);
    }
    for (const reply of [theirs.replies, ...searches.map((rows) => JSON.stringify(rows))]) {
        assert.ok(!/MARK[AB]OWN/u.test(reply) && !/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u.test(reply), `no private row, no instant: ${reply.slice(0, 400)}`);
    }
});

// @lesson -- red without replaces taken by the hosted ingest's schema and on its way to the edge (services/masker/src/edge/mcp/server.ts,
// readEdgeIngest), or without the 202's replacement in the tool's result: a host's model replaced nothing, or read no word of it.
test('@lesson the hosted MCP\'s ingest writes a memory that replaces another: bound, which its result says; a memory none holds not bound', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE });
    const { bearer } = await world.mcpToken(SUBJECT, { clientId: HOST_A });
    const worker = await world.worker(t);
    const first = resultOf(await called(world, bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: 'TEST The Pellow bell rings at noon.' }));
    await worker.ended(3);
    const document = String(first.documentId);
    const replacing = resultOf(await called(world, bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: 'TEST The Pellow bell rings at one.',
        replaces: { document, because: 'changed' } }));
    assert.deepEqual([replacing.status, replacing.replacement], ['Accepted', 'bound']);
    const none = resultOf(await called(world, bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: 'TEST The Pellow bell is mended.',
        replaces: { document: `doc_${'0'.repeat(32)}`, because: 'wrong' } }));
    assert.equal(none.replacement, 'unbound');
    const [job] = await world.h.scratch.sql<Array<{ replaces_document: string }>>`SELECT replaces_document FROM core.ingest_jobs WHERE job_id = ${String(replacing.jobId)}`;
    assert.equal(job?.replaces_document, document);
});
