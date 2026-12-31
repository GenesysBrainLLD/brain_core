// The edge's search and the hosted MCP's genesysbrain_search hand question.mask the reader's view, as the sealed route does
// (tools/sealed/readerView.test.ts): the admission reads the summary and the known identities of what the read rule lets the subject
// read, never the project's. On the real masker's edge, the core's internal listener and the worker. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { insertEpochWrap } from '../../services/core/src/repositories/enclaveWraps.ts';
import { KNOWN_IDENTITIES_BOUND } from '../../services/core/src/repositories/sealedIngestFacts.ts';
import { searchWorld } from '../../services/core/src/repositories/testing/searchWorld.ts';
import type { NerPort } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, SUBJECT, edgeWorld, newMemoryId, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 180_000 };
const NAME = 'Merovia Vensel';
const SPACE_B = spaceIdOf('b');
const OTHER = 'other-member';
const SEARCH = `/v1/projects/${PROJECT}/search`;
const VERSION = '2026-07-28';
const META = { 'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

/** A NER port that reads the name, or reads nothing, as a lesson switches it between calls. */
function switchable() {
    const reading = nerDouble({ names: [{ surface: NAME, category: 'person' }] });
    const blind = nerDouble({ names: [] });
    let current: NerPort = blind;
    const port: NerPort = { identity: reading.identity, maxChars: reading.maxChars, detect: (texts, signal) => current.detect(texts, signal) };
    return { port, read: () => { current = reading; }, blind: () => { current = blind; } };
}

/** A page written through the REST edge by `bearer` in `space`: 202. */
async function ingested(world: EdgeWorld, bearer: string, space: string, content: string): Promise<void> {
    const answer = await world.request('POST', `/v1/projects/${PROJECT}/spaces/${space}/memories`, {
        bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content }, operationId: 'edgeIngestMemory',
    });
    assert.equal(answer.status, 202, answer.text);
}

/**
 * Another Space's two pages naming the person: its other member's, private, and the reader's own, written while it was a member there;
 * once their stages committed, the reader is a member no more. The edge's ingest asks no publication.
 */
async function otherSpacePages(world: EdgeWorld, settled: () => Promise<unknown>): Promise<void> {
    await anotherSpace(world, SPACE_B, OTHER);
    await searchWorld(world.h.scratch).member(PROJECT, SPACE_B, SUBJECT);
    await ingested(world, (await world.child(OTHER)).bearer, SPACE_B, `TEST ${NAME} met the auditor at noon.`);
    await ingested(world, (await world.child()).bearer, SPACE_B, `TEST ${NAME} signed the minutes of the canal board.`);
    await settled();
    await world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = now(), deleted_by = 'owner' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE_B} AND subject = ${SUBJECT}`;
}

/** Another Space of the project, `member` its one member, its epoch's key wrapped as the masker minted it. */
async function anotherSpace(world: EdgeWorld, spaceId: string, member: string): Promise<void> {
    const rows = searchWorld(world.h.scratch);
    await rows.space(PROJECT, spaceId);
    await rows.member(PROJECT, spaceId, member);
    const wrap = world.masker.custody.mintSpaceEpochKey(PROJECT, spaceId);
    await insertEpochWrap(world.h.database.db, { projectId: PROJECT, clusterId: spaceId, epoch: wrap.counter, keyId: wrap.kid, ciphertext: wrap.blob });
}

/** A tools/call to the hosted MCP, its transport's headers as a host sends them. */
function toolCall(world: EdgeWorld, bearer: string, name: string, args: Record<string, unknown>) {
    return world.request('POST', '/mcp', {
        bearer, headers: { 'mcp-protocol-version': VERSION, 'mcp-method': 'tools/call', 'mcp-name': name },
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name, arguments: args } },
    });
}

// @lesson -- the edge's admission handed the masker the project's summary and known identities, and a page of a Space the subject may
// not read -- another's, or its own written there before it left -- moved its question and its scores.
test('@lesson the edge: a Space the subject may not read moves neither the masked question nor the rows of the Space it reads', WAITS, async (t) => {
    const ner = switchable();
    const world = await edgeWorld(t, { ner: ner.port });
    const masked: string[] = [];
    world.hooks.beforeSearch = (request) => { masked.push(request.body.question); return request; };
    const worker = await world.worker(t);
    const reader = await world.child();
    ner.blind();
    await ingested(world, reader.bearer, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`);
    await ingested(world, reader.bearer, SPACE, 'TEST The canal ledger lists the keys of the observatory.');
    await worker.settled();
    ner.read();
    const ask = async () => {
        const answer = await world.request('POST', SEARCH, { bearer: reader.bearer, body: { question: `Where is ${NAME}?`, spaces: [SPACE] }, operationId: 'edgeSearch' });
        assert.equal(answer.status, 200, answer.text);
        return JSON.stringify((answer.body as { data: Array<Record<string, unknown>> }).data.map((row) => [row.spaceId, row.documentId, row.ordinal, row.score]));
    };
    const first = await ask();
    assert.equal(await ask(), first, 'the control: the same question, the same answer');
    await otherSpacePages(world, () => worker.settled());
    const refused = await world.request('POST', SEARCH, { bearer: reader.bearer, body: { question: `Where is ${NAME}?`, spaces: [SPACE, SPACE_B] }, operationId: 'edgeSearch' });
    assert.deepEqual([refused.status, (refused.body as { code?: string }).code], [403, 'not_a_member'], 'the control: the subject reads nothing of the other Space');
    const after = await ask();
    assert.equal(masked.at(-1), masked[0], 'the masked question');
    assert.equal(after, first, 'the rows, their order and their scores');
});

// @lesson -- red with the edge's vocabulary handed on without the names' types (packages/masker-wire/src/edge.ts; services/masker/src/edge/search.ts): of a project of
// more names than an admission hands with their words, a rare one that the model misses in a question is asked by its word, in clear.
test('@lesson the edge and the hosted MCP: a name rarer than every one that an admission hands takes its tag in the question', WAITS, async (t) => {
    const ner = switchable();
    const world = await edgeWorld(t, { ner: ner.port });
    const masked: string[] = [];
    world.hooks.beforeSearch = (request) => { masked.push(request.body.question); return request; };
    const worker = await world.worker(t);
    const reader = await world.child(), { bearer } = await world.mcpToken();
    ner.read();
    await ingested(world, reader.bearer, SPACE, `TEST ${NAME} kept the canal ledger of the observatory.`);
    await worker.settled();
    ner.blind();
    const { sql } = world.h.scratch, id = sql`pg_catalog.lpad(pg_catalog.to_hex(n), 16, '0')`, most = KNOWN_IDENTITIES_BOUND + 1;
    const [rare] = await sql<Array<{ id: string }>>`SELECT entity_id AS id FROM core.entity_identity WHERE project_id = ${PROJECT}`;
    await sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) SELECT ${PROJECT}, ${id}, 'name', 'LOCATION', pg_catalog.repeat(${id}, 4)
        FROM pg_catalog.generate_series(1, ${most}::int) AS n`;
    await sql`INSERT INTO core.vocabulary_counts (project_id, kind, space_id, owner_kind, owner_id, value, units) SELECT p.project_id, p.kind, p.space_id, p.owner_kind, p.owner_id, ${id}, 9
        FROM core.vocabulary_parts p, pg_catalog.generate_series(1, ${most}::int) AS n WHERE p.project_id = ${PROJECT} AND p.kind <> 'catalog'`;
    await sql`UPDATE core.vocabulary_parts SET generation = pg_catalog.nextval('core.vocabulary_generations') WHERE project_id = ${PROJECT}`;
    const question = `Where is ${NAME}?`;
    const answer = await world.request('POST', SEARCH, { bearer: reader.bearer, body: { question, spaces: [SPACE] }, operationId: 'edgeSearch' });
    assert.equal(answer.status, 200, answer.text);
    const called = await toolCall(world, bearer, 'genesysbrain_search', { projectId: PROJECT, question, spaces: [SPACE] });
    assert.equal((called.body as { result?: { isError?: boolean } }).result?.isError, undefined, called.text);
    assert.deepEqual(masked, [question, question].map((text) => text.replace(NAME, `[PERSON_${rare!.id}]`)));
});

// @lesson -- the hosted MCP's search reaches the same admission, and moved as the edge did.
test('@lesson the hosted MCP\'s genesysbrain_search: a Space the subject may not read moves neither the masked question nor the rows the tool answers', WAITS, async (t) => {
    const ner = switchable();
    const world = await edgeWorld(t, { ner: ner.port });
    const masked: string[] = [];
    world.hooks.beforeSearch = (request) => { masked.push(request.body.question); return request; };
    const worker = await world.worker(t);
    const { bearer } = await world.mcpToken();
    ner.blind();
    for (const content of [`TEST ${NAME} kept the canal ledger of the observatory.`, 'TEST The canal ledger lists the keys of the observatory.']) {
        const called = await toolCall(world, bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content });
        assert.equal((called.body as { result?: { isError?: boolean } }).result?.isError, undefined, called.text);
    }
    await worker.settled();
    ner.read();
    const search = async () => {
        const answer = await toolCall(world, bearer, 'genesysbrain_search', { projectId: PROJECT, question: `Where is ${NAME}?`, spaces: [SPACE] });
        const { result } = answer.body as { result?: { isError?: boolean; structuredContent?: { data: Array<Record<string, unknown>> } } };
        assert.ok(result !== undefined && result.isError === undefined, answer.text);
        return JSON.stringify(result.structuredContent!.data.map((row) => [row.spaceId, row.documentId, row.ordinal, row.score]));
    };
    const first = await search();
    assert.equal(await search(), first, 'the control: the same question, the same answer');
    await otherSpacePages(world, () => worker.settled());
    const after = await search();
    assert.equal(masked.at(-1), masked[0], 'the masked question');
    assert.equal(after, first, 'the rows, their order and their scores');
});

/** The reader's two pages, the name in clear in one, then another member's private page of another Space naming it, masked there. */
async function namedElsewhereFirst(world: EdgeWorld, ner: ReturnType<typeof switchable>, settled: () => Promise<unknown>, write: (content: string) => Promise<void>) {
    ner.blind();
    await write(`TEST ${NAME} kept the canal ledger of the observatory.`);
    await write('TEST The canal ledger lists the keys of the observatory.');
    await settled();
    ner.read();
    await anotherSpace(world, SPACE_B, OTHER);
    await ingested(world, (await world.child(OTHER)).bearer, SPACE_B, `TEST ${NAME} met the auditor at noon.`);
    await settled();
    const inB = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.cluster_id = ${SPACE_B}`;
    assert.deepEqual(inB.map((row) => /\[PERSON_[0-9a-f]{16}\]/u.test(row.text)), [true], 'the control: the other Space\'s private page holds the name masked');
}

// @lesson -- with the subject's view read before the other Space's page, the lessons above serve the entry kept for it, and a call site
// that handed the read the project's parts went unseen: red with the edge's summary read of every part of the project.
test('@lesson the edge, asked first after another Space\'s private page named the name: the name the subject\'s own pages show in clear stays clear', WAITS, async (t) => {
    const ner = switchable();
    const world = await edgeWorld(t, { ner: ner.port });
    const masked: string[] = [];
    world.hooks.beforeSearch = (request) => { masked.push(request.body.question); return request; };
    const worker = await world.worker(t);
    const reader = await world.child();
    await namedElsewhereFirst(world, ner, () => worker.settled(), (content) => ingested(world, reader.bearer, SPACE, content));
    const answer = await world.request('POST', SEARCH, { bearer: reader.bearer, body: { question: `Where is ${NAME}?`, spaces: [SPACE] }, operationId: 'edgeSearch' });
    assert.equal(answer.status, 200, answer.text);
    assert.equal(masked.at(-1), `Where is ${NAME}?`, 'the masked question');
});

// @lesson -- the same for the hosted MCP's search, whose admission is the edge's: red with the same mutant.
test('@lesson the hosted MCP, asked first after another Space\'s private page named the name: the name the subject\'s own pages show in clear stays clear', WAITS, async (t) => {
    const ner = switchable();
    const world = await edgeWorld(t, { ner: ner.port });
    const masked: string[] = [];
    world.hooks.beforeSearch = (request) => { masked.push(request.body.question); return request; };
    const worker = await world.worker(t);
    const { bearer } = await world.mcpToken();
    await namedElsewhereFirst(world, ner, () => worker.settled(), async (content) => {
        const called = await toolCall(world, bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content });
        assert.equal((called.body as { result?: { isError?: boolean } }).result?.isError, undefined, called.text);
    });
    const answer = await toolCall(world, bearer, 'genesysbrain_search', { projectId: PROJECT, question: `Where is ${NAME}?`, spaces: [SPACE] });
    const { result } = answer.body as { result?: { isError?: boolean } };
    assert.ok(result !== undefined && result.isError === undefined, answer.text);
    assert.equal(masked.at(-1), `Where is ${NAME}?`, 'the masked question');
});
