// A project its account is closing, `read_only`, through every route of its content on the real path: each read that calls no model answers as
// it did while the project was active -- the feed, the Spaces, the types, the conversations and their history, masked and in clear, and each
// opened tool but the search by words --, and each that asks a model or writes is refused in the words that say what is still read
// (PROJECT_READ_ONLY), nothing written and no model asked. Every name here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { envelopeProof, generateReplyKey, openReply } from '../../packages/client/src/index.ts';
import { OPENED_TOOL_NAMES, toolEmbeds, toolOperationId, type OpenedToolName } from '../../packages/masker-wire/src/index.ts';
import { PROJECT_READ_ONLY } from '../../packages/surface/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { catalogOf, documentOf } from './testing/toolRows.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, toolTarget } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const NAME = 'Ilvana Torsk';
const DOC = `doc_${'1'.repeat(32)}`;
const CONTENT = `/v1/projects/${PROJECT}`;

// @lesson -- red with callsNoModel left out of any route's declaration (services/core/src/http: sealedRead.ts, toolRoute.ts, feedRoute.ts,
// spacesRoute.ts, typeRoutes.ts, conversationListRoute.ts, conversationRoutes.ts): what a closing account came to take away is refused it; and
// with it said by one that asks a model or writes.
test('@lesson a read-only project: each read that calls no model answers as before, a search, an answer, a write, a conversation made or deleted is refused in its words, nothing written and no model asked', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: NAME, category: 'person' }] }) });
    await catalogOf(world, PROJECT);
    const session = await world.signIn();
    const person = `[PERSON_${world.identityOfName('PERSON', NAME)}]`;
    const [lease] = await documentOf(world, PROJECT, {
        id: DOC, space: SPACE, owner: 'owner', passages: [{ page: 1, text: `${person} signed the lease of the depot.` }],
        records: [{ type: 'agreement', statement: `${person} leased the depot.`, fields: { parties: [person], object: 'the depot' }, participants: [[person, 'tenant']], passage: 1 }],
    });
    const conversation = await world.conversation(session);
    assert.equal((await world.chatted(session, conversation, { text: `What did ${NAME} sign?` }, { want: 'rows' })).answer.status, 200);

    const payloads: Readonly<Record<OpenedToolName, Readonly<Record<string, unknown>>>> = {
        records: { type: 'agreement' }, unit_history: { record: [SPACE, lease] }, entity: { tag: NAME }, read: { doc: DOC, page: 1 },
        record_search: { query: NAME }, private: { steps: [{ op: 'count', rows: { doc: DOC, contains: 'depot' } }] },
    };
    type Said = { readonly status: number; readonly code?: unknown; readonly detail?: unknown; readonly data?: unknown };
    const refusalOf = (status: number, body: unknown): Said => ({ status, code: (body as { code?: unknown }).code, detail: (body as { detail?: unknown }).detail });
    const sealed = async (target: string, operationId: string, operation: 'search' | OpenedToolName, payload: unknown): Promise<Said> => {
        const replyKey = await generateReplyKey();
        const envelope = await world.seal(session.bearer, payload, { operation, idempotencyKey: undefined, replyKey: replyKey.publicJwk });
        const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target });
        const answer = await world.post({ bearer: session.bearer, envelope, proof, target, idempotencyKey: null });
        if (answer.status !== 200) return refusalOf(answer.status, answer.body);
        const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId, proof, rendering: { signingKey: world.signingKey } });
        assert.ok(reply.ok, JSON.stringify(reply));
        return { status: 200, data: (JSON.parse(new TextDecoder().decode(reply.plaintext)) as { data: unknown }).data };
    };
    const tool = (name: OpenedToolName) => sealed(toolTarget(name), toolOperationId(name), name, { spaces: [SPACE], ...payloads[name] });
    const plain = async (method: 'GET' | 'POST', path: string, body?: unknown): Promise<Said> => {
        const reply = await world.h.request(method, `${CONTENT}${path}`, { headers: { authorization: `Bearer ${session.bearer}` }, ...(body === undefined ? {} : { body }) });
        const { data, items } = reply.body as { data?: unknown; items?: unknown };
        return reply.status === 200 ? { status: 200, data: data ?? items } : refusalOf(reply.status, reply.body);
    };
    const pages = async (read: 'maskedHistory' | 'history'): Promise<Said> => {
        const got = await world[read](session, conversation);
        const [status, body] = 'answer' in got ? [got.answer.status, got.answer.body] : [got.status, got.body];
        return status === 200 ? { status, data: 'rendered' in got ? got.rendered?.data : got.page?.data } : refusalOf(status, body);
    };
    const reads: ReadonlyArray<readonly [string, () => Promise<Said>]> = [
        ...OPENED_TOOL_NAMES.filter((name) => !toolEmbeds(name)).map((name) => [name, () => tool(name)] as const),
        ['the feed', () => plain('POST', '/changes', { spaces: [SPACE] })], ['the Spaces', () => plain('GET', '/spaces')], ['the types', () => plain('GET', '/types')],
        ['the conversations', () => plain('GET', '/conversations')], ['a history, masked', () => pages('maskedHistory')], ['a history, in clear', () => pages('history')],
    ];
    const asked = async () => { const said = new Map<string, Said>(); for (const [what, read] of reads) said.set(what, await read()); return said; };
    const statusTo = async (status: string) => { await world.h.scratch.sql`UPDATE core.projects SET status = ${status} WHERE project_id = ${PROJECT}`; };

    const active = await asked();
    for (const [what, said] of active) {
        assert.equal(said.status, 200, `the control, ${what}: ${JSON.stringify(said)}`);
        assert.ok(!Array.isArray(said.data) || said.data.length > 0 || what === 'the feed', `the control, ${what} holds something`);
    }
    await statusTo('read_only');
    assert.deepEqual(await asked(), active, 'each read as the active project answered it');

    const kept = async () => {
        const [row] = await world.h.scratch.sql<Array<Record<string, number>>>`SELECT (SELECT count(*) FROM core.conversations)::int AS conversations,
            (SELECT count(*) FROM core.conversation_messages)::int AS messages, (SELECT count(*) FROM core.ingest_jobs)::int AS jobs`;
        return [row, world.embedded.length, world.model.attempts.length];
    };
    const before = await kept();
    const refused: Said = { status: 403, code: 'project_not_active', detail: PROJECT_READ_ONLY };
    const chatted = async () => { const { answer } = await world.chatted(session, conversation, { text: 'What was signed?' }); return refusalOf(answer.status, answer.body); };
    const ingested = async () => { const answer = await world.ingest(session, 'The depot is shut.'); return refusalOf(answer.status, answer.body); };
    const removed = async () => { const answer = await world.deleted(session, conversation); return refusalOf(answer.status, answer.body); };
    const made = async () => {
        const reply = await world.h.request('POST', `${CONTENT}/spaces/${SPACE}/conversations`, { headers: { authorization: `Bearer ${session.bearer}`, 'idempotency-key': randomUUID() }, body: {} });
        return refusalOf(reply.status, reply.body);
    };
    const refusals: ReadonlyArray<readonly [string, () => Promise<Said>]> = [
        ['the search', () => sealed(SEARCH_TARGET, 'search', 'search', { question: `What did ${NAME} sign?`, spaces: [SPACE] })],
        ...OPENED_TOOL_NAMES.filter(toolEmbeds).map((name) => [name, () => tool(name)] as const),
        ['a turn', chatted], ['a write', ingested], ['a conversation made', made], ['a conversation deleted', removed],
    ];
    for (const [what, call] of refusals) assert.deepEqual(await call(), refused, what);
    assert.deepEqual(await kept(), before, 'nothing written, no model asked');

    await statusTo('suspended');
    for (const [what, read] of [...reads, ...refusals]) {
        const said = await read();
        assert.ok(said.status === 403 || (Array.isArray(said.data) && said.data.length === 0), `suspended, ${what}: ${said.status}, no word of its content`);
        assert.equal(said.detail, undefined, `suspended, ${what}: no word of a read-only project`);
    }
    await statusTo('active');
    for (const [what, call] of refusals.slice(0, -1).filter(([name]) => name !== 'a turn' && name !== 'a conversation made')) assert.ok((await call()).status < 300, `active again, ${what}`);
});
