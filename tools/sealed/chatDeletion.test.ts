// A conversation's deletion on the real path (services/core/src/http/chatDeletionRoutes.ts, services/core/src/repositories/chatDeletions.ts):
// its thread, the facts its turns remembered with every row of theirs, and every answer derived from them in any thread, retired with every
// later answer of its thread; its facts' ids' rows taken; another's rows untouched; its author's or an administrator's alone. A turn in flight in
// the Space writes nothing it took; the ingest and the stages never wait on its counter. What it costs, on the server's log and the relay.
// Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { ANSWER_K } from '../../services/core/src/repositories/passageSearch.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { deadLeft, itemsHolding, statisticsHolding } from '../../services/core/src/repositories/testing/residue.ts';
import { lockWaits, reachedBy, upkeepServed } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { berthModels, berthPage } from './testing/worker.ts';
import { PROJECT, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 240_000 };
const PERSON_NAME = 'Wendeline Okkerby';
const PAGE = `${PERSON_NAME} paid the harbour fee of 1,200 EUR to Brackwater Moorings on 3 March 2025.`;
/** What the first conversation's turn remembers, in its speaker's words, and a word the page never holds. */
const FACT = 'the quorvantine boathouse key hangs by the door';
const FACT_WORD = 'quorvantine';
const ner = () => nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] });

type Asker = { readonly bearer: string; readonly key: Parameters<SealedWorld['conversation']>[0]['key'] };

/** The chat model's double: a direct answer resting on the search's first row, with the facts given, said as written, every call. */
const answering = (world: SealedWorld, text: string, facts: readonly string[] = []) => {
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten(text, [1], facts.map((f) => ({ fact: `${f[0]!.toUpperCase()}${f.slice(1)}.`, said: [f] })))) } : undefined);
};

type Message = { conversation_id: string; position: number; role: string; text: string; answer: unknown; source_writes: string[]; tags: string[] };
const messagesOf = async (world: SealedWorld): Promise<Message[]> => [...await world.h.scratch.sql<Message[]>`
    SELECT conversation_id, position, role, text, answer, source_writes, tags FROM core.conversation_messages ORDER BY conversation_id, position`];

/**
 * A world with the page and its stages, a member who keeps a fact in a first conversation and asks about it in a second, which rests on it,
 * a turn after; another member's conversation, which rests on the page alone.
 */
async function withAFact(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const other = await world.signIn('another-member');
    await rows(world.h).member(PROJECT, SPACE, 'another-member');
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    // Private: its facts its author's alone, so that the other member's search never shows them.
    const first = await world.conversation(member, { private: true });
    answering(world, 'Noted.', [FACT]);
    const kept = await world.chatted(member, first, { text: `Remember that ${FACT}.` });
    assert.equal(kept.answer.status, 200, JSON.stringify(kept.answer.body));
    const fact = (kept.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    const second = await world.conversation(member);
    answering(world, 'It hangs by the door.');
    assert.equal((await world.chatted(member, second, { text: 'Where does the boathouse key hang?' })).answer.status, 200);
    answering(world, 'By the door, as said.');
    assert.equal((await world.chatted(member, second, { text: 'And again?' })).answer.status, 200);
    const third = await world.conversation(other);
    answering(world, 'The harbour fee.');
    assert.equal((await world.chatted(other, third, { text: `What did ${PERSON_NAME} pay?` })).answer.status, 200);
    const [{ ns }] = await world.h.scratch.sql<Array<{ ns: string }>>`SELECT p.tier3_ns AS ns FROM core.passages p JOIN core.documents d
        ON d.project_id = p.project_id AND d.document_id = p.document_id WHERE d.source_doc = ${`mem_${fact}`} LIMIT 1`;
    const resting = (await messagesOf(world)).filter((m) => m.conversation_id === second && m.role === 'answer');
    assert.ok(resting[0]!.source_writes.includes(ns), 'the control: the second conversation\'s answer rests on the fact\'s write');
    return { world, worker, member, other, first, second, third, fact };
}

const counterOf = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ counter: string }>>`
    SELECT counter::text FROM core.deletion_counters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`)[0]!.counter;

/** The writes of `namespaces` still there, each with the pieces of its dictionary, whose values it seals. */
const writesOf = async (world: SealedWorld, namespaces: readonly string[]) => [...await world.h.scratch.sql<Array<{ ns: string; pieces: number }>>`
    SELECT n.ns, (SELECT count(*)::int FROM core.family_tier3_dictionaries d WHERE d.project_id = n.project_id AND d.ns = n.ns) AS pieces
    FROM core.tier3_namespaces n WHERE n.project_id = ${PROJECT} AND n.ns = ANY (${[...namespaces]}::text[]) ORDER BY n.ns`];

/** The change row of the fact `fact`'s document, by that document's id, read while it stands: what a follower of its Space is told of it. */
async function factChanges(world: Awaited<ReturnType<typeof aThread>>['world'], fact: string): Promise<() => Promise<string | null>> {
    const [{ document_id: documentId }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    return async () => (await world.h.scratch.sql<Array<{ change: string }>>`SELECT change FROM core.document_changes WHERE document_id = ${documentId}`)[0]?.change ?? null;
}

// @lesson -- red with the thread, its turns' writes and their sealed values, the facts and their ids' rows, the answers derived from them or their
// later answers left, another's rows changed, the counter left unmoved, or the masker not told (chatDeletions.ts, deleteConversation;
// chatDeletionRoutes.ts); and with the tombstone taken out of its deletion of a fact (chatDeletions.ts, documentsDeleted's `tombstones`;
// storeErasure.ts, deleteSource): the fact's change row stays as its last stage left it, and its follower never learns that it is gone.
test('@lesson a conversation\'s deletion takes its thread, its turns\' writes with their sealed values and the facts its turns remembered with their ids\' rows, retires every answer derived from them in another thread with its later answers; their ids, of the core\'s form, no client may name; another\'s rows stay as they were', WAITS, async (t) => {
    const { world, member, first, second, third, fact } = await withAFact(t);
    const changed = await factChanges(world, fact);
    assert.notEqual(await changed(), null, 'the control: the fact staged, its change row written');
    const before = await messagesOf(world);
    const [{ turns }] = await world.h.scratch.sql<Array<{ turns: string[] }>>`SELECT array_agg(tier3_ns) AS turns FROM core.conversation_messages
        WHERE conversation_id = ${first} AND tier3_ns IS NOT NULL`;
    assert.ok((await writesOf(world, turns)).length > 0, 'the control: its turns\' writes there, their values sealed');
    const counter = await counterOf(world);
    let told = 0;
    world.hooks.beforeErasureForget = async () => { told += 1; };
    const deleted = await world.deleted(member, first);
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.deepEqual([deleted.outcome?.facts, deleted.outcome?.retired], [1, 2], 'one fact taken, the two answers of the second conversation retired');
    assert.equal(told, 1, 'the masker told once it committed');
    assert.equal(BigInt(await counterOf(world)), BigInt(counter) + 1n, 'the Space\'s counter moved');
    const after = await messagesOf(world);
    assert.deepEqual(after.filter((m) => m.conversation_id === first), [], 'the thread gone');
    assert.deepEqual(await writesOf(world, turns), [], 'its turns\' writes gone, the dictionaries that sealed their values with them');
    assert.deepEqual(after.filter((m) => m.conversation_id === third), before.filter((m) => m.conversation_id === third), 'another\'s thread as it was');
    assert.deepEqual(after.filter((m) => m.conversation_id === second).map((m) => [m.position, m.role, m.role === 'answer' ? m.text : 'turn', m.role === 'answer' ? m.answer : null]),
        [[1, 'turn', 'turn', null], [2, 'answer', RETIRED_NOTES.deleted, {}], [3, 'turn', 'turn', null], [4, 'answer', RETIRED_NOTES.deleted, {}]], 'its answers retired, its turns kept');
    assert.deepEqual(after.filter((m) => m.conversation_id === second && m.role === 'turn'), before.filter((m) => m.conversation_id === second && m.role === 'turn'));
    const [{ documents }] = await world.h.scratch.sql<Array<{ documents: number }>>`SELECT count(*)::int AS documents FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    assert.equal(documents, 0, 'the fact\'s document gone');
    assert.equal(await changed(), 'deleted', 'its change row its tombstone');
    assert.equal((await world.h.scratch.sql`SELECT conversation_id FROM core.memory_ids WHERE memory_id = ${fact}`).length, 0, 'its id\'s row taken, its writer and its turn with it');
    const again = await world.ingest(member, `The ${FACT_WORD} key again.`, { memoryId: fact });
    assert.deepEqual([again.status, again.body.code], [400, 'memory_id_reserved'], 'of the core\'s form: a client naming it refused before any statement');
    assert.deepEqual(await world.holding(FACT_WORD), [], 'no row, line or answer of the core holds the fact\'s words');
    const [{ conversations }] = await world.h.scratch.sql<Array<{ conversations: number }>>`SELECT count(*)::int AS conversations FROM core.conversations WHERE conversation_id = ${first}`;
    assert.equal(conversations, 0);
});

// @lesson -- red with another member's deletion admitted, an administrator's refused, or its audit line missing or written for an author's own
// (chatDeletionRoutes.ts, the owner check; chatDeletions.ts, conversationHeld's line).
test('@lesson who deletes a conversation: its author, or the project\'s owner or an administrator, whose deletion of another\'s writes its line, and of another\'s turn its own; another member finds none, 404; asked again, 404', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const other = await world.signIn('another-member');
    await rows(world.h).member(PROJECT, SPACE, 'another-member');
    const owner = await world.signIn('owner');
    await apiKeyWorld(world.h.scratch).admin(PROJECT, 'an-administrator', 'owner');
    const administrator = await world.signIn('an-administrator');
    const hers = await world.conversation(member);
    const mine = await world.conversation(member);
    const theirs = await world.conversation(other);
    const refused = await world.deleted(other, hers);
    assert.deepEqual([refused.status, refused.body.code], [404, 'conversation_not_found']);
    const lines = async () => [...await world.h.scratch.sql<Array<{ actor_id: string; kind: string }>>`SELECT actor_id, kind FROM core.deletion_audits ORDER BY occurred_at`];
    assert.equal((await world.deleted(member, mine)).status, 204, 'its author');
    assert.deepEqual(await lines(), [], 'an author\'s deletion of her own writes no line');
    assert.equal((await world.deleted(owner, hers)).status, 204, 'the project\'s owner');
    assert.deepEqual(await lines(), [{ actor_id: 'owner', kind: 'conversation' }]);
    assert.equal((await world.deleted(administrator, theirs)).status, 204, 'an administrator of the project, its owner not');
    assert.deepEqual(await lines(), [{ actor_id: 'owner', kind: 'conversation' }, { actor_id: 'an-administrator', kind: 'conversation' }]);
    const turned = await world.conversation(other);
    answering(world, 'Asked.');
    const turn = await world.chatted(other, turned, { text: 'Was the harbour fee paid?' });
    assert.equal((await world.deleted(administrator, turned, { message: turn.message })).status, 204, 'another\'s turn, by an administrator');
    assert.deepEqual((await lines()).slice(2), [{ actor_id: 'an-administrator', kind: 'message' }]);
    assert.deepEqual([(await world.deleted(member, hers)).status, (await world.deleted(member, hers)).body.code], [404, 'conversation_not_found'], 'asked again');
});

// @lesson -- red with the counter moved in a statement that also reads what the deletion takes, or after the conversation's lock: the turn's
// answer written while the deletion waited is then not walked (chatDeletions.ts, counterMoved first and alone).
test('@lesson a turn\'s write that held the counter first commits before the deletion reads: the answer it wrote, resting on the fact, is walked and retired', WAITS, async (t) => {
    const { world, member, first, second, fact } = await withAFact(t);
    const [{ ns }] = await world.h.scratch.sql<Array<{ ns: string }>>`SELECT p.tier3_ns AS ns FROM core.passages p JOIN core.documents d
        ON d.project_id = p.project_id AND d.document_id = p.document_id WHERE d.source_doc = ${`mem_${fact}`} LIMIT 1`;
    let release: () => void = () => {};
    let holding: () => void = () => {};
    const held = new Promise<void>((resolve) => { holding = resolve; });
    // A turn's write as it stands: the counter held FOR SHARE, its answer written in the same transaction, resting on the fact.
    const write = world.h.scratch.sql.begin(async (q) => {
        await q`SELECT counter FROM core.deletion_counters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} FOR SHARE`;
        await q`INSERT INTO core.conversation_messages ${q({ project_id: PROJECT, cluster_id: SPACE, conversation_id: second, position: 9, role: 'answer',
            family_id: `8${'0'.repeat(31)}`, text: 'Written while it waited.', answer: q.json({ member: { text: 'Written while it waited.' } }), source_writes: [ns] } as never)}`;
        holding();
        await new Promise<void>((resolve) => { release = resolve; });
    });
    await reachedBy(held, write, 'the turn\'s write holding the counter');
    const deletion = world.deleted(member, first);
    await lockWaits(t, world.h.scratch, 1, 'the deletion\'s counter behind the turn\'s write', deletion);
    release();
    await write;
    assert.equal((await deletion).status, 204);
    const [written] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${second} AND position = 9`;
    assert.equal(written!.text, RETIRED_NOTES.deleted, 'the answer written while the deletion waited is walked');
});

// @lesson -- red with an answer naming none of the facts its thread listed its completions (turnRoute.ts, answerMessage), or with a walk that
// reads not the facts among what a deletion takes (derivedAnswers.ts; storeErasure.ts, deleteDocuments): no write or version names a fact before
// its stages, so that the answer that read it on its thread's list keeps its words once the fact is deleted.
test('@lesson an answer whose thread listed it a fact not yet staged names the fact among its sources: the fact\'s deletion retires it, the answer that lists the fact keeping its text without it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    // The fact's stages never run: its document stays at its receipt, no page or version of it staged.
    await worker.close();
    const id = await world.conversation(member);
    answering(world, 'Noted.', [FACT]);
    const kept = await world.chatted(member, id, { text: `Remember that ${FACT}.` });
    assert.equal(kept.answer.status, 200, JSON.stringify(kept.answer.body));
    const fact = (kept.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    let listed = false;
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        listed ||= attempt.prompt.includes(`Kept, its id ${fact}: `);
        return { text: JSON.stringify(chatWritten(`The ${FACT_WORD} key hangs by the door.`, [1])) };
    };
    assert.equal((await world.chatted(member, id, { text: 'Where does the boathouse key hang?' })).answer.status, 200);
    assert.ok(listed, 'the control: the second turn\'s model read the fact on its thread\'s list');
    const [doc] = await world.h.scratch.sql<Array<{ id: string; version: number }>>`SELECT document_id AS id, version FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    assert.equal(doc!.version, 0, 'the control: the fact is not staged');
    const [reader] = await world.h.scratch.sql<Array<{ facts: unknown }>>`SELECT pg_catalog.to_jsonb(m) -> 'source_facts' AS facts FROM core.conversation_messages m
        WHERE m.conversation_id = ${id} AND m.position = 4`;
    assert.deepEqual(reader!.facts, [fact], 'the answer that read the fact names it');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: doc!.id }), { erased: true });
    const after = (await messagesOf(world)).filter((m) => m.conversation_id === id);
    assert.deepEqual(after.map((m) => [m.position, m.role, m.role === 'answer' ? m.text : '']), [[1, 'turn', ''], [2, 'answer', 'Noted.'], [3, 'turn', ''], [4, 'answer', RETIRED_NOTES.deleted]]);
    assert.deepEqual(after.filter((m) => m.role === 'answer').map((m) => JSON.stringify(m.answer).includes(FACT_WORD)), [false, false], 'no answer keeps the fact\'s words');
});

// @lesson -- red with the turn's write reading the counter under no lock, or the deletion moving none (chatDeletions.ts; maskedIngest.ts,
// writeTurn's held_counter): a turn that read the fact before the deletion writes its answer after it.
test('@lesson a turn in flight in the Space when a conversation is deleted writes nothing, 503; asked again, it answers on what is left', WAITS, async (t) => {
    const { world, member, first, second } = await withAFact(t);
    answering(world, 'It hangs by the door.');
    // The deletion through the composition's own route, so that the turn's answer is the world's next.
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        const deleted = await world.h.request('DELETE', `/v1/projects/${PROJECT}/spaces/${SPACE}/conversations/${first}`, { headers: { authorization: `Bearer ${member.bearer}` } });
        assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    };
    const before = (await messagesOf(world)).filter((m) => m.conversation_id === second).length;
    const refused = await world.chatted(member, second, { text: 'Where is the boathouse key?' });
    assert.deepEqual([refused.answer.status, refused.answer.outcome?.failure], [503, 'deletion_meanwhile'], JSON.stringify(refused.answer.body));
    assert.equal((await messagesOf(world)).filter((m) => m.conversation_id === second).length, before, 'nothing written');
    const retried = await world.chatted(member, second, { text: 'Where is the boathouse key?' }, { message: refused.message, idempotencyKey: refused.idempotencyKey });
    assert.equal(retried.answer.status, 200, JSON.stringify(retried.answer.body));
});

// @lesson -- red with a deletion holding the Space's row, a document's or a stage's lock its stage waits on: the ingest and the stages never
// read the counter, and a deletion holding it holds none of them.
test('@lesson a deletion holding the Space\'s counter holds neither the ingest nor the stages: a page sent meanwhile is received and staged', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const worker = await world.worker(t);
    let release: () => void = () => {};
    let holding: () => void = () => {};
    const held = new Promise<void>((resolve) => { holding = resolve; });
    const deletion = world.h.scratch.sql.begin(async (q) => {
        await q`UPDATE core.deletion_counters SET counter = counter + 1 WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
        holding();
        await new Promise<void>((resolve) => { release = resolve; });
    });
    await reachedBy(held, deletion, 'the deletion holding the counter');
    assert.equal((await world.ingest(member, PAGE)).status, 202, 'received while the counter is held');
    await worker.ended(3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    release();
    await deletion;
});

// @lesson -- red with a statement or a round trip more on the deletion's path than counted here, or a call of the masker more (chatDeletions.ts).
test('@lesson what a conversation\'s deletion costs: its facts\' statement, then one transaction of 13 statements between its BEGIN and its COMMIT, its facts\' settling after its commit and one call of the masker', WAITS, async (t) => {
    const { world, member, first } = await withAFact(t);
    world.h.log.clear();
    const relay = world.h.relay!.counts();
    const deleted = await world.deleted(member, first);
    assert.equal(deleted.status, 204);
    const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
    t.diagnostic(JSON.stringify(statements.map((s) => s.slice(0, 60))));
    assert.equal(statements.length, 17, JSON.stringify(statements.map((s) => s.slice(0, 80))));
    assert.equal(world.h.relay!.counts().roundTrips - relay.roundTrips, 32);
});

// @lesson -- red with the upkeep not asked of a table or of the Space the deletion wrote (chatDeletions.ts, CHAT_ROOTS): a dead version, an
// index entry or a statistic keeps the fact's words.
test('@lesson after a conversation\'s deletion and its upkeep, no row version, index entry, dead item or statistic of core holds the fact\'s words', WAITS, async (t) => {
    const { world, member, first } = await withAFact(t);
    assert.equal((await world.deleted(member, first)).status, 204);
    await upkeepServed(t, world.h.scratch);
    await world.h.scratch.sql`ANALYZE`;
    const tables = (await world.h.scratch.sql<Array<{ relname: string }>>`SELECT relname FROM pg_catalog.pg_class WHERE relnamespace = 'core'::regnamespace AND relkind = 'r'`)
        .map((r) => r.relname);
    assert.deepEqual(await statisticsHolding(world.h.scratch, [FACT_WORD]), [], 'no statistic');
    // The asks' rows and the Space's counter hold targets' names and counts alone: no table of what the deletion took.
    assert.deepEqual(await deadLeft(world.h.scratch, tables.filter((table) => table !== 'upkeep_asks' && table !== 'deletion_counters')), {}, 'no dead version, no dead item');
    assert.deepEqual(await itemsHolding(world.h.scratch, tables, [FACT_WORD]), [], 'no row version nor index entry');
});

type Row = Record<string, unknown>;
const threadRows = async (world: SealedWorld, conversationId: string): Promise<Row[]> => [...await world.h.scratch.sql<Row[]>`
    SELECT * FROM core.conversation_messages WHERE conversation_id = ${conversationId} ORDER BY position`];

/** The columns a tombstone holds: its place, its role, its turn's id and its key's digest. Every other one empty: none, '' or a list of nothing. */
const TOMBSTONE_HOLDS = ['project_id', 'cluster_id', 'conversation_id', 'position', 'role', 'family_id', 'idempotency_key_digest'];
const emptyValue = (value: unknown): boolean => value === null || value === '' || (Array.isArray(value) && value.length === 0);

/** A member's conversation of three turns, the first remembering the fact, and another of hers resting on it: the turns as sent. */
async function aThread(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const thread = await world.conversation(member, { private: true });
    answering(world, 'Noted.', [FACT]);
    const first = await world.chatted(member, thread, { text: `Remember that ${FACT}.` });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const fact = (first.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    answering(world, 'It hangs by the door.');
    const second = await world.chatted(member, thread, { text: 'Where does the boathouse key hang?' });
    answering(world, 'By the door, as said.');
    const third = await world.chatted(member, thread, { text: 'And again?' });
    assert.deepEqual([second.answer.status, third.answer.status], [200, 200]);
    const elsewhere = await world.conversation(member);
    answering(world, 'By the door.');
    const resting = await world.chatted(member, elsewhere, { text: 'Where is the boathouse key?' });
    assert.equal(resting.answer.status, 200);
    return { world, worker, member, thread, elsewhere, first, second, third, resting, fact };
}

// @lesson -- red with the turn's answer, its write and its sealed values, its facts or a later answer of its thread left, an answer before it
// taken, the tombstone holding more than its id, its key's digest and its place, or another thread resting on its fact kept (chatDeletions.ts,
// deleteMessage).
test('@lesson a turn\'s deletion takes the turn, its answer, its write with its sealed values, and its facts; a tombstone of its id, its key\'s digest and its place alone stays; every later answer of its thread and every answer resting on what it took is retired', WAITS, async (t) => {
    const { world, member, thread, elsewhere, first, fact } = await aThread(t);
    const changed = await factChanges(world, fact);
    assert.notEqual(await changed(), null, 'the control: the fact staged, its change row written');
    const before = await threadRows(world, thread);
    const write = before.find((m) => m.position === 1)!.tier3_ns as string;
    assert.equal((await writesOf(world, [write])).length, 1, 'the control: its write there');
    const deleted = await world.deleted(member, thread, { message: first.message });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.deepEqual([deleted.outcome?.facts, deleted.outcome?.retired], [1, 3], 'its fact; the two later answers of its thread and the other thread\'s');
    const after = await threadRows(world, thread);
    const tombstone = after.find((m) => m.position === 1)!;
    assert.deepEqual(TOMBSTONE_HOLDS.map((column) => tombstone[column]), [before[0]!.project_id, before[0]!.cluster_id, thread, 1, 'gone', first.message, before[0]!.idempotency_key_digest]);
    assert.deepEqual(Object.keys(tombstone).filter((column) => !TOMBSTONE_HOLDS.includes(column) && !emptyValue(tombstone[column])), [],
        'its id, its key\'s digest and its place alone: no other column holds anything, no instant among them');
    assert.equal(after.find((m) => m.position === 2), undefined, 'its answer gone');
    assert.deepEqual(await writesOf(world, [write]), [], 'its write gone, with the dictionary that sealed its values');
    assert.deepEqual(after.filter((m) => m.role === 'turn'), before.filter((m) => m.role === 'turn' && m.position !== 1), 'the later turns kept as they were');
    assert.deepEqual(after.filter((m) => m.role === 'answer').map((m) => [m.position, m.text]), [[4, RETIRED_NOTES.deleted], [6, RETIRED_NOTES.deleted]]);
    assert.deepEqual((await threadRows(world, elsewhere)).filter((m) => m.role === 'answer').map((m) => m.text), [RETIRED_NOTES.deleted], 'the other thread\'s answer resting on its fact');
    const [{ documents }] = await world.h.scratch.sql<Array<{ documents: number }>>`SELECT count(*)::int AS documents FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    assert.equal(documents, 0, 'its fact gone');
    assert.equal(await changed(), 'deleted', 'its change row its tombstone');
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.memory_ids WHERE memory_id = ${fact}`).length, 0, 'its id\'s row with it');
    assert.deepEqual(await world.holding(FACT_WORD), [], 'no row, line or answer holds the fact\'s words');
});

// @lesson -- red with a turn's deletion taking the message at the place after it for its answer whatever its role (chatDeletions.ts,
// deleteMessage's `answer` and `ofTurn`): after a turn of rows, which has none, the next turn stands there, deleted or its identities born.
test('@lesson a turn of rows, which has no answer, deleted: the next turn, at the place after it, kept as it was, and none of its identities added to the day\'s batch', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const thread = await world.conversation(member, { private: true });
    const rowsTurn = await world.chatted(member, thread, { text: 'What was paid at the harbour?' }, { want: 'rows' });
    assert.equal(rowsTurn.answer.status, 200, JSON.stringify(rowsTurn.answer.body));
    answering(world, 'The harbour fee.');
    assert.equal((await world.chatted(member, thread, { text: `What did ${PERSON_NAME} pay?` })).answer.status, 200);
    const before = await threadRows(world, thread);
    assert.deepEqual(before.map((m) => [m.position, m.role]), [[1, 'turn'], [2, 'turn'], [3, 'answer']], 'the control: the next turn at the place after it');
    assert.deepEqual([(before[0]!.tags as string[]).length, (before[1]!.tags as string[]).length > 0], [0, true], 'the control: the next turn alone names her');
    assert.equal((await world.deleted(member, thread, { message: rowsTurn.message })).status, 204);
    const after = await threadRows(world, thread);
    assert.deepEqual(after.find((m) => m.position === 2), before[1], 'the next turn as it was');
    assert.deepEqual(after.filter((m) => m.role === 'answer').map((m) => [m.position, m.text]), [[3, RETIRED_NOTES.deleted]], 'its answer retired, a later answer of the thread');
    const batch = await world.h.scratch.sql<Array<{ id: string }>>`SELECT identity_id AS id FROM core.retiring_identities WHERE project_id = ${PROJECT}`;
    assert.deepEqual(batch.map((c) => c.id), [], 'no candidate: the turn deleted named none');
});

// @lesson -- red with a tombstone read as a free id or as any taken one (conversationTurns.ts, turnOfMessage; turnRoute.ts): its turn asked
// again late would be written anew, or answered 409.
test('@lesson a deleted turn asked again late under its key is answered gone, 410 message_deleted, nothing written; its id under another key, 409 memory_id_taken', WAITS, async (t) => {
    const { world, member, thread, first } = await aThread(t);
    assert.equal((await world.deleted(member, thread, { message: first.message })).status, 204);
    const before = await threadRows(world, thread);
    const late = await world.chatted(member, thread, { text: `Remember that ${FACT}.` }, { message: first.message, idempotencyKey: first.idempotencyKey });
    assert.deepEqual([late.answer.status, late.answer.body.code], [410, 'message_deleted'], JSON.stringify(late.answer.body));
    const other = await world.chatted(member, thread, { text: 'Another turn.' }, { message: first.message });
    assert.deepEqual([other.answer.status, other.answer.body.code], [409, 'memory_id_taken']);
    assert.deepEqual(await threadRows(world, thread), before, 'nothing written');
});

// @lesson -- red with a tombstone read by a history's page or by a later turn's thread (conversationTurns.ts, historyColumns, turnColumns).
test('@lesson a turn\'s tombstone is no message of its thread: its history skips its place, and the next turn\'s model reads no line of it', WAITS, async (t) => {
    const { world, member, thread, first } = await aThread(t);
    assert.equal((await world.deleted(member, thread, { message: first.message })).status, 204);
    const page = await world.maskedHistory(member, thread);
    assert.equal(page.status, 200);
    assert.deepEqual(page.page!.data.map((m) => [m.position, m.role]), [[3, 'turn'], [4, 'answer'], [5, 'turn'], [6, 'answer']], 'the places left, the tombstone\'s skipped');
    answering(world, 'Fine.');
    assert.equal((await world.chatted(member, thread, { text: 'One more.' })).answer.status, 200);
    const prompt = world.model.attempts.at(-1)!.prompt;
    assert.equal(prompt.split('\n').filter((line) => /^(Turn|Answer): /u.test(line)).length, 4, 'the four messages left, no line for the tombstone');
});

// @lesson -- red with a turn asked again whose answer was retired answered from what its row no longer holds (turnRoute.ts, replayed): a
// TypeError, 500, or an empty answer as its outcome.
test('@lesson a turn whose answer was retired, asked again under its key, is answered 410 answer_retired', WAITS, async (t) => {
    const { world, member, thread, elsewhere, resting } = await aThread(t);
    assert.equal((await world.deleted(member, thread)).status, 204);
    assert.deepEqual((await threadRows(world, elsewhere)).filter((m) => m.role === 'answer').map((m) => m.text), [RETIRED_NOTES.deleted], 'the control: its answer retired');
    const again = await world.chatted(member, elsewhere, { text: 'Where is the boathouse key?' }, { message: resting.message, idempotencyKey: resting.idempotencyKey });
    assert.deepEqual([again.answer.status, again.answer.body.code], [410, 'answer_retired'], JSON.stringify(again.answer.body));
});

// @lesson -- red with an id no turn of the conversation holds, or an answer's, taken for a turn (chatDeletions.ts, deleteMessage's turn read).
test('@lesson a turn\'s deletion of an id its conversation holds as no turn is 404 message_not_found, its counter moved back with the rollback', WAITS, async (t) => {
    const { world, member, thread, first } = await aThread(t);
    const counter = await counterOf(world);
    const none = await world.deleted(member, thread, { message: `0${'a'.repeat(31)}` });
    assert.deepEqual([none.status, none.body.code], [404, 'message_not_found']);
    assert.equal(await counterOf(world), counter, 'nothing taken, the counter as it was');
    assert.equal((await world.deleted(member, thread, { message: first.message })).status, 204);
    assert.deepEqual([(await world.deleted(member, thread, { message: first.message })).status], [404], 'asked again: a tombstone is no turn');
});

// @lesson -- red with a statement or a round trip more on a turn's deletion than counted here (chatDeletions.ts, deleteMessage).
test('@lesson what a turn\'s deletion costs: its facts\' statement, then one transaction of 14 statements between its BEGIN and its COMMIT, and its facts\' settling after its commit', WAITS, async (t) => {
    const { world, member, thread, first } = await aThread(t);
    world.h.log.clear();
    const relay = world.h.relay!.counts();
    assert.equal((await world.deleted(member, thread, { message: first.message })).status, 204);
    const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
    assert.equal(statements.length, 18, JSON.stringify(statements.map((s) => s.slice(0, 80))));
    assert.equal(world.h.relay!.counts().roundTrips - relay.roundTrips, 34);
});

/** The chat model's double: a direct answer on the first row, asking forgotten the ids given, every call. */
const forgetting = (world: SealedWorld, ids: readonly string[]) => {
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Forgotten.', [1], [], ids)) } : undefined);
};
const documentsOf = async (world: SealedWorld, fact: string) => (await world.h.scratch.sql<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM core.documents WHERE source_doc = ${`mem_${fact}`}`)[0]!.n;

// @lesson -- red with a turn that deletes what its model names forgotten, or proposes it not, or with a confirmation that deletes it not, its walk
// left out, the masker not told, another reader admitted, or the kept fact's id never shown to the model (turnRoute.ts, proposedOf;
// chatDeletionRoutes.ts and chatDeletions.ts, forgetProposed; prompts.ts, threadLines).
test('@lesson a turn\'s model proposes forgotten its asker\'s fact by the id its thread shows it kept, the turn deleting nothing; confirmed by her client, the fact is deleted as a memory with every answer derived from it, in this thread and another, its proposing answer among them', WAITS, async (t) => {
    const { world, member, thread, elsewhere, fact } = await aThread(t);
    const changed = await factChanges(world, fact);
    assert.notEqual(await changed(), null, 'the control: the fact staged, its change row written');
    const counter = await counterOf(world);
    forgetting(world, [fact]);
    const asked = await world.chatted(member, thread, { text: 'Forget where the boathouse key hangs.' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const prompt = world.model.attempts.at(-1)!.prompt;
    assert.ok(prompt.includes(`Kept, its id ${fact}: `), 'the model shown the kept fact by its id');
    const proposed = (asked.result!.memory as { forget?: Array<{ id: string; text: string; forgetBy: string }> }).forget;
    assert.deepEqual(proposed?.map((p) => [p.id, p.forgetBy]), [[fact, 'you']], 'proposed, hers to forget');
    assert.ok(proposed![0]!.text.includes(FACT_WORD), 'with what it says');
    assert.deepEqual([await documentsOf(world, fact), await counterOf(world)], [1, counter], 'the turn deleted nothing, nor moved its Space\'s counter');
    // The project's owner, who administers it, confirms nothing in another's conversation: she is not its asker.
    const owner = await world.signIn('owner');
    const notHers = await world.forgot(owner, thread, asked.message, [fact]);
    assert.deepEqual([notHers.status, notHers.body.code, await documentsOf(world, fact)], [404, 'conversation_not_found', 1], 'another\'s conversation: none');
    let told = 0;
    world.hooks.beforeErasureForget = async () => { told += 1; };
    const confirmed = await world.forgot(member, thread, asked.message, [fact]);
    assert.deepEqual([confirmed.status, confirmed.body, told], [200, { forgotten: [fact], notForgotten: [] }, 1], 'forgotten, the masker told once');
    assert.equal(await documentsOf(world, fact), 0, 'its memory deleted');
    assert.equal(await changed(), 'deleted', 'its change row its tombstone');
    assert.deepEqual((await threadRows(world, elsewhere)).filter((m) => m.role === 'answer').map((m) => m.text), [RETIRED_NOTES.deleted], 'the other thread\'s answer resting on it retired');
    assert.equal((await threadRows(world, thread)).filter((m) => m.role === 'answer').at(-1)!.text, RETIRED_NOTES.deleted, 'its proposing answer, which rested on it, retired');
    // Her turn that said it stays, her words: what went is the fact, and every answer derived from it.
    assert.deepEqual(await world.holding(FACT_WORD), ['core.conversation_messages'], 'her own turn alone holds its words');
    const holding = await world.h.scratch.sql<Array<{ role: string }>>`SELECT role FROM core.conversation_messages WHERE pg_catalog.strpos(text, ${FACT_WORD}) > 0 OR pg_catalog.strpos(answer::text, ${FACT_WORD}) > 0`;
    assert.deepEqual(holding.map((m) => m.role), ['turn']);
    const again = await world.forgot(member, thread, asked.message, [fact]);
    assert.deepEqual([again.status, again.body.code], [410, 'answer_retired'], 'confirmed again: its answer retired');
});

// @lesson -- red with a fact its thread lists shown in its direct prompt by its document's id where the search shows it too (prompts.ts,
// numberedRows; serve.ts, `numbered`; passageSearch.ts, searchPassagesAnswering's `memories`), its document's id proposed beside it or for
// it, or the fact proposed twice (turnRoute.ts, proposedOf).
for (const both of [true, false]) {
    test(`@lesson a fact its thread lists, which its search shows too, is shown in its direct prompt by its id alone; its model naming ${both ? 'its document\'s id with it' : 'its document\'s id for it'}, the turn proposes the fact once by its id, and its receipt lists that id alone`, WAITS, async (t) => {
        const { world, member, thread, fact } = await aThread(t);
        const [{ document_id: documentId }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
        forgetting(world, both ? [fact, documentId] : [documentId]);
        const asked = await world.chatted(member, thread, { text: 'Forget where the boathouse key hangs.' });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        const prompt = world.model.attempts.at(-1)!.prompt;
        assert.ok(prompt.includes(`document ${fact}, page`) || prompt.includes(`document ${documentId}, page`), 'the control: the search shows the fact');
        assert.ok(prompt.includes(`document ${fact}, page`) && !prompt.includes(documentId), 'its row shown by the fact\'s id alone, its document\'s nowhere');
        const proposed = (asked.result!.memory as { forget?: Array<{ id: string; forgetBy: string }> }).forget ?? [];
        assert.deepEqual(proposed.map((p) => [p.id, p.forgetBy]), [[fact, 'you']], 'proposed once, by its id');
        assert.equal(await documentsOf(world, fact), 1, 'nothing deleted before its asker confirms');
        const confirmed = await world.forgot(member, thread, asked.message, proposed.map((p) => p.id));
        assert.deepEqual([confirmed.status, confirmed.body], [200, { forgotten: [fact], notForgotten: [] }], 'its receipt lists its id alone');
        assert.equal(await documentsOf(world, fact), 0, 'its memory deleted');
    });
}

// @lesson -- red with what displaces a row, a fact its thread lists, shown by its document's id (serve.ts, `numbered`; passageSearch.ts,
// searchPassagesAnswering's `memories`), or its document's id named forgotten and proposed not (turnRoute.ts, proposedOf).
test('@lesson a fact its thread lists that displaces a row is shown by its id where the row says what displaces it; its model naming that document\'s id, the turn proposes the fact once by its id', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const page = await world.ingest(member, PAGE);
    assert.equal(page.status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const thread = await world.conversation(member, { private: true });
    const replaces = { document: (page.body as { readonly documentId: string }).documentId, because: 'wrong' };
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact: `${FACT[0]!.toUpperCase()}${FACT.slice(1)}.`, said: [FACT], replaces }])) } : undefined);
    const first = await world.chatted(member, thread, { text: `Remember that ${FACT}.` });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const fact = (first.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    const [{ document_id: documentId }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    forgetting(world, [documentId]);
    const asked = await world.chatted(member, thread, { text: 'Forget what the harbour fee was.' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const prompt = world.model.attempts.at(-1)!.prompt;
    assert.ok(prompt.includes(`displaced by document ${fact}, its day`) && !prompt.includes(documentId), 'what displaces the row shown by the fact\'s id alone');
    const proposed = (asked.result!.memory as { forget?: Array<{ id: string; forgetBy: string }> }).forget ?? [];
    assert.deepEqual(proposed.map((p) => [p.id, p.forgetBy]), [[fact, 'you']], 'proposed once, by its id');
});

// @lesson -- red with the document that displaces a row, named forgotten, proposed not (turnRoute.ts, proposedOf): what holds now kept against
// its asker's word where its search showed it only as what displaces a row.
test('@lesson a page that displaces a row, no row of its own, named forgotten by its model, is proposed with its own words, hers to forget', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const page = await world.ingest(member, PAGE);
    assert.equal(page.status, 202);
    // Pages of the question's words enough to fill a search's rows, the displacing page writing none of them.
    for (let n = 1; n < ANSWER_K; n++) assert.equal((await world.ingest(member, `The harbour fee of berth ${n} was paid in March.`)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const replacing = await world.ingest(member, 'Nothing was ever paid there.', { replaces: { document: (page.body as { readonly documentId: string }).documentId, because: 'wrong' } });
    assert.equal(replacing.status, 202, JSON.stringify(replacing.body));
    await worker.settled();
    const by = (replacing.body as { readonly documentId: string }).documentId;
    const thread = await world.conversation(member, { private: true });
    forgetting(world, [by]);
    const asked = await world.chatted(member, thread, { text: 'Forget what the harbour fee was.' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const prompt = world.model.attempts.at(-1)!.prompt;
    assert.deepEqual([prompt.includes(`displaced by document ${by}, its day`), prompt.includes(`document ${by}, page`)], [true, false],
        'the control: a row displaced by that page, no row of its own');
    const proposed = (asked.result!.memory as { forget?: Array<{ id: string; text: string; forgetBy: string }> }).forget ?? [];
    assert.deepEqual(proposed.map((p) => [p.id, p.text, p.forgetBy]), [[by, 'Nothing was ever paid there.', 'you']]);
});

// @lesson -- red with the copies a row folded left out of what its answer read (answer/tools.ts, foundVersions; the turn's source_versions): a
// copy deleted, the answer that showed its day kept.
test('@lesson a copy of a row\'s words its writer wrote, folded into the row an answer rests on, deleted: the answer is retired', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const worker = await world.worker(t);
    for (const n of [3, 6]) {
        assert.equal((await world.ingest(member, 'The boathouse opens at seven every morning.')).status, 202);
        await worker.ended(n);
    }
    const thread = await world.conversation(member);
    answering(world, 'At seven.');
    const asked = await world.chatted(member, thread, { text: 'When does the boathouse open?' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const copy = (asked.result!.data as Array<{ readonly alsoSaid?: ReadonlyArray<{ readonly documentId: string }> }>)[0]?.alsoSaid?.[0]?.documentId;
    assert.ok(copy !== undefined, 'the control: the row folds a copy');
    assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: copy }), { erased: true });
    const answers = (await messagesOf(world)).filter((m) => m.conversation_id === thread && m.role === 'answer');
    assert.deepEqual(answers.map((m) => m.text), [RETIRED_NOTES.deleted]);
});

/** The chat model's double: a direct answer on the first row, asking forgotten what `named` reads of its prompt, every call. */
const forgettingOf = (world: SealedWorld, named: (prompt: string) => readonly string[]) => {
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Forgotten.', [1], [], named(attempt.prompt))) } : undefined);
};
/** The id a direct prompt shows its first row by. */
const firstRow = (prompt: string): string => /\[1\] document (\S+), page/u.exec(prompt)?.[1] ?? '';
type Proposed = { readonly id: string; readonly text: string; readonly forgetBy: string };
const proposedBy = (turn: Awaited<ReturnType<SealedWorld['chatted']>>): readonly Proposed[] => (turn.result!.memory as { forget?: Proposed[] }).forget ?? [];
type ShownRow = { readonly documentId: string; readonly text: string; readonly alsoSaid: ReadonlyArray<{ readonly documentId: string }> };
const documentsHeld = async (world: SealedWorld, ids: readonly string[]) => (await world.h.scratch.sql<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM core.documents WHERE document_id = ANY (${[...ids]}::text[])`)[0]!.n;

// @lesson -- red with a row's copies left out of what its answer proposes (turnRoute.ts, proposedOf): the same words its writer wrote again,
// which its model is never shown, kept after its asker confirmed every id her answer proposed.
test('@lesson a turn whose model names a row forgotten proposes it with each copy its writer wrote of its words, each by its own id, with the row\'s words, hers to forget, deleting none; her client confirms them in one call: the memories deleted, a copy that is a document of pages not_found, the answer retired', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const worker = await world.worker(t);
    const words = 'The boathouse opens at seven every morning.';
    // A document of pages, then the same words twice as memories: the last the row, the others its copies.
    const paged = 'pdf_5e55105e55105e54';
    assert.equal((await world.ingest(member, words, { provenance: { sourceDoc: paged, pageNumber: '1', docType: 'pdf' }, documentPage: `${paged}/1` })).status, 202);
    await worker.settled();
    for (let n = 0; n < 2; n++) {
        assert.equal((await world.ingest(member, words)).status, 202);
        await worker.settled();
    }
    const [{ id: pages }] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source_doc = ${paged}`;
    const thread = await world.conversation(member);
    forgettingOf(world, (prompt) => [firstRow(prompt)]);
    const asked = await world.chatted(member, thread, { text: 'Forget when the boathouse opens.' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [row] = asked.result!.data as ShownRow[];
    const copies = row!.alsoSaid.map((c) => c.documentId);
    assert.deepEqual([copies.length, copies.includes(pages)], [2, true], 'the control: the row folds a memory and the document of pages');
    assert.deepEqual(proposedBy(asked).map((p) => [p.id, p.text, p.forgetBy]), [row!.documentId, ...copies].map((id) => [id, row!.text, 'you']), 'the row, then each copy');
    assert.equal(await documentsHeld(world, [row!.documentId, ...copies]), 3, 'the turn deleted none');
    const confirmed = await world.forgot(member, thread, asked.message, proposedBy(asked).map((p) => p.id));
    assert.deepEqual([confirmed.status, confirmed.body], [200, { forgotten: [row!.documentId, ...copies].filter((id) => id !== pages), notForgotten: [{ id: pages, why: 'not_found' }] }]);
    assert.deepEqual([await documentsHeld(world, [row!.documentId, ...copies]), await documentsHeld(world, [pages])], [1, 1], 'the memories deleted, the document of pages kept');
    assert.deepEqual((await threadRows(world, thread)).filter((m) => m.role === 'answer').map((m) => m.text), [RETIRED_NOTES.deleted], 'the proposing answer retired');
});

// @lesson -- red with a row's copy proposed by its document where its thread lists it as a fact (passageSearch.ts, the fold's `sourceDoc` and
// searchPassagesAnswering's `memories`; turnRoute.ts, proposedOf): one memory under two ids, the one its thread lists never proposed.
test('@lesson a fact its asker kept twice in the same words is a row and its copy: its model naming the row, the turn proposes both, each by the id its thread lists it by, and her confirmation forgets both', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const worker = await world.worker(t);
    const thread = await world.conversation(member, { private: true });
    const facts: string[] = [];
    for (let n = 0; n < 2; n++) {
        answering(world, 'Noted.', [FACT]);
        const kept = await world.chatted(member, thread, { text: `Remember that ${FACT}.` });
        assert.equal(kept.answer.status, 200, JSON.stringify(kept.answer.body));
        facts.push((kept.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId);
        await worker.settled();
    }
    forgettingOf(world, (prompt) => [firstRow(prompt)]);
    const asked = await world.chatted(member, thread, { text: 'Forget where the boathouse key hangs.' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [row] = asked.result!.data as ShownRow[];
    assert.equal(row!.alsoSaid.length, 1, 'the control: one row of the two facts, its copy the other');
    assert.ok(facts.includes(firstRow(world.model.attempts.at(-1)!.prompt)), 'the control: the row shown by its fact\'s id');
    assert.deepEqual(proposedBy(asked).map((p) => p.id).sort(), [...facts].sort(), 'both, each by its fact\'s id');
    const confirmed = await world.forgot(member, thread, asked.message, proposedBy(asked).map((p) => p.id));
    assert.deepEqual([confirmed.status, [...confirmed.body.forgotten as string[]].sort(), confirmed.body.notForgotten], [200, [...facts].sort(), []]);
    assert.deepEqual([await documentsOf(world, facts[0]!), await documentsOf(world, facts[1]!)], [0, 0], 'both memories deleted');
});

// @lesson -- red with a document beside a row its model names proposed not, or as the row's writer's (turnRoute.ts, proposedOf; prompts.ts,
// REMEMBER_RULES): another writer's rival statement, which its asker asked forgotten, left out of what her answer proposes.
test('@lesson a document beside a row its model names is proposed with the value it stands with: another writer\'s to a member, its author\'s or an administrator\'s, her confirmation of it not_permitted; the project\'s owner\'s, confirmed in one call with the row and its copy, every one deleted; no turn deletes any, nor costs a statement or a round trip more', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const owner = await world.signIn('owner');
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    const published = { publishToSpace: true, speaker: 'person', source: 'said' };
    // The member's office of berth one written twice, a row and its copy; the app's beside it; and pages of the question's words enough to
    // fill a search's rows, of which the app's page writes none: it stands beside a row, no row of its own.
    for (let n = 0; n < 2; n++) assert.equal((await world.ingest(member, berthPage('west', '2026-03-02'), published)).status, 202);
    const east = await world.ingest(key, berthPage('east', '2026-03-05'), { publishToSpace: true, source: 'said' });
    assert.equal(east.status, 202, JSON.stringify(east.body));
    for (let n = 1; n < ANSWER_K; n++) assert.equal((await world.ingest(member, `TEST What stands beside the west gate ${n} is a bench.`, published)).status, 202);
    await worker.settled();
    const rival = (east.body as { readonly documentId: string }).documentId;
    const question = { text: 'Forget what stands beside the west.' };
    forgettingOf(world, () => [rival]);
    const thread = await world.conversation(member);
    const asked = await world.chatted(member, thread, question);
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const prompt = world.model.attempts.at(-1)!.prompt;
    assert.deepEqual([prompt.includes(`undecided: office "east hut", document ${rival}, its day`), prompt.includes(`document ${rival}, page`)], [true, false],
        'the control: the app\'s page beside a row, no row of its own');
    assert.deepEqual(proposedBy(asked).map((p) => [p.id, p.text, p.forgetBy]), [[rival, 'east hut', 'its_author_or_an_administrator']], 'another writer\'s, the value it stands with');
    assert.equal(await documentsHeld(world, [rival]), 1, 'the turn deleted none');
    const refused = await world.forgot(member, thread, asked.message, [rival]);
    assert.deepEqual([refused.status, refused.body, await documentsHeld(world, [rival])], [200, { forgotten: [], notForgotten: [{ id: rival, why: 'not_permitted' }] }, 1],
        'not hers: refused not_permitted, kept');
    // The project's owner, who administers it: what a turn that proposes costs, beside one that proposes nothing, its view read once before.
    const counted = async (act: () => Promise<Awaited<ReturnType<SealedWorld['chatted']>>>) => {
        world.h.log.clear();
        const relay = world.h.relay!.counts();
        const turn = await act();
        const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
        return { turn, statements: statements.length, roundTrips: world.h.relay!.counts().roundTrips - relay.roundTrips };
    };
    const [warm, aside, owners] = [await world.conversation(owner), await world.conversation(owner), await world.conversation(owner)];
    answering(world, 'Noted.');
    assert.equal((await world.chatted(owner, warm, question)).answer.status, 200);
    const plain = await counted(() => world.chatted(owner, aside, question));
    const west = /\[\d+\] document (\S+), page \d+, passage \d+: [^\n]*west hut/u;
    forgettingOf(world, (shown) => [west.exec(shown)?.[1] ?? '', rival]);
    const proposing = await counted(() => world.chatted(owner, owners, question));
    t.diagnostic(JSON.stringify({ plain: [plain.statements, plain.roundTrips], proposing: [proposing.statements, proposing.roundTrips] }));
    assert.deepEqual([proposing.statements, proposing.roundTrips], [plain.statements, plain.roundTrips], 'the turn that proposes costs what a turn costs');
    const row = (proposing.turn.result!.data as ShownRow[]).find((r) => r.text.includes('west hut'))!;
    const all = [row.documentId, ...row.alsoSaid.map((c) => c.documentId), rival];
    assert.deepEqual(proposedBy(proposing.turn).map((p) => [p.id, p.forgetBy]), all.map((id) => [id, 'you']), 'the row, its copy and the app\'s page, hers');
    assert.equal(await documentsHeld(world, all), 3, 'the turn deleted none');
    const confirmed = await world.forgot(owner, owners, proposing.turn.message, all);
    assert.deepEqual([confirmed.status, confirmed.body, await documentsHeld(world, all)], [200, { forgotten: all, notForgotten: [] }, 0], 'every one deleted in one call');
});

// @lesson -- red with another's fact proposed as a member's to forget, or forgotten for her (chatDeletions.ts, forgetProposed's `permitted`; turnRoute.ts,
// proposedOf's forgetBy), refused to the project's owner, a document of pages forgotten as a memory (`mem_` sources alone), or an id the owner's model
// was shown no row or line of proposed (turnRoute.ts, proposedOf).
test('@lesson another member\'s fact a member\'s turn proposes forgotten is its author\'s or an administrator\'s to forget, and her confirmation forgets it not, not_permitted; the project\'s owner\'s turn proposes it as hers and her confirmation forgets it, not a document of pages, nor another\'s private fact her model was never shown, which no turn proposes', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const other = await world.signIn('another-member');
    await rows(world.h).member(PROJECT, SPACE, 'another-member');
    const owner = await world.signIn('owner');
    const worker = await world.worker(t);
    const theirs = await world.conversation(other);
    answering(world, 'Noted.', [FACT]);
    const kept = await world.chatted(other, theirs, { text: `Remember that ${FACT}.` });
    assert.equal(kept.answer.status, 200, JSON.stringify(kept.answer.body));
    const fact = (kept.result!.memory as { remembered: Array<{ memoryId: string; published: boolean }> }).remembered[0]!;
    assert.equal(fact.published, true, 'the control: published to the Space\'s members');
    await worker.settled();
    const [{ document_id: documentId }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${fact.memoryId}`}`;
    forgetting(world, [documentId]);
    const members = await world.conversation(member);
    const refused = await world.chatted(member, members, { text: 'Forget the boathouse key.' });
    const offered = (refused.result!.memory as { forget?: Array<{ id: string; forgetBy: string }> }).forget;
    assert.deepEqual(offered?.map((p) => [p.id, p.forgetBy]), [[documentId, 'its_author_or_an_administrator']], 'who may forget it said');
    const notHers = await world.forgot(member, members, refused.message, [documentId]);
    assert.deepEqual([notHers.status, notHers.body], [200, { forgotten: [], notForgotten: [{ id: documentId, why: 'not_permitted' }] }]);
    assert.equal(await documentsOf(world, fact.memoryId), 1, 'another\'s fact stays');
    // A document of pages, which no memory is: its page sent alone, as a client sends a document's.
    const paged = 'pdf_5e55105e55105e53';
    assert.equal((await world.ingest(owner, 'TEST A page of the harbour\'s register.', {
        provenance: { sourceDoc: paged, pageNumber: '1', docType: 'pdf' }, documentPage: `${paged}/1` })).status, 202);
    await worker.settled();
    const [{ document_id: pages }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${paged}`;
    // Another member's private fact: no read of the owner's shows it.
    answering(world, 'Noted.', ['the quorvantine vault code is in the drawer']);
    const secret = await world.chatted(other, await world.conversation(other, { private: true }), { text: 'Remember that the quorvantine vault code is in the drawer.' });
    const hidden = (secret.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    forgetting(world, [documentId, pages, hidden]);
    const owners = await world.conversation(owner);
    const asked = await world.chatted(owner, owners, { text: 'Forget the boathouse key and the harbour\'s register.' });
    const proposals = (asked.result!.memory as { forget?: Array<{ id: string; forgetBy: string }> }).forget ?? [];
    assert.deepEqual(proposals.filter((p) => p.id === documentId).map((p) => p.forgetBy), ['you'], 'hers to forget, she owning the project');
    assert.ok(!proposals.some((p) => p.id === hidden), 'a fact her model was never shown is not proposed');
    assert.ok(proposals.some((p) => p.id === pages), 'the document of pages, among her rows, proposed with the fact');
    const forgot = await world.forgot(owner, owners, asked.message, [documentId, pages, hidden]);
    assert.deepEqual([forgot.status, forgot.body], [200, { forgotten: [documentId], notForgotten: [{ id: pages, why: 'not_found' }, { id: hidden, why: 'not_proposed' }] }]);
    assert.equal(await documentsOf(world, fact.memoryId), 0, 'the project\'s owner forgets it');
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.documents WHERE document_id = ${pages}`;
    assert.equal(n, 1, 'the document of pages stays');
    assert.equal(await documentsOf(world, hidden), 1, 'the private fact her model was never shown stays');
});

// @lesson -- red with a turn that proposes forgetting at a statement more than any turn, or a confirmation of one statement or round trip more
// (turnRoute.ts, proposedOf; chatDeletions.ts, forgetProposed).
test('@lesson what forgetting costs: the turn that proposes it, what a turn costs; its confirmation, its facts\' statement, then one transaction, its facts\' settling after its commit and one call of the masker; one that forgets nothing, no transaction of its own past its counter\'s', WAITS, async (t) => {
    const { world, member, thread, fact } = await aThread(t);
    const counted = async (act: () => Promise<unknown>) => {
        world.h.log.clear();
        const relay = world.h.relay!.counts();
        await act();
        const statements = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
        return { statements: statements.length, roundTrips: world.h.relay!.counts().roundTrips - relay.roundTrips, texts: statements.map((s) => s.slice(0, 60)) };
    };
    // A turn that proposes nothing, in a thread of its own, so that the thread's window keeps the fact on its list.
    answering(world, 'Noted.');
    const aside = await world.conversation(member);
    const plain = await counted(() => world.chatted(member, aside, { text: 'Where does the boathouse key hang?' }));
    forgetting(world, [fact]);
    let asked: Awaited<ReturnType<SealedWorld['chatted']>> | null = null;
    const proposing = await counted(async () => { asked = await world.chatted(member, thread, { text: 'Forget where the boathouse key hangs.' }); });
    t.diagnostic(JSON.stringify({ plain, proposing }));
    assert.deepEqual([proposing.statements, proposing.roundTrips], [plain.statements, plain.roundTrips], 'the turn that proposes costs what a turn costs');
    assert.equal(((asked!.result!.memory as { forget?: unknown[] }).forget ?? []).length, 1, 'the control: the fact proposed');
    const refused = await counted(() => world.forgot(member, thread, asked!.message, [`8${'0'.repeat(31)}`]));
    const confirmed = await counted(() => world.forgot(member, thread, asked!.message, [fact]));
    t.diagnostic(JSON.stringify({ refused, confirmed }));
    assert.deepEqual([refused.statements, refused.roundTrips], [5, 8], JSON.stringify(refused.texts));
    assert.deepEqual([confirmed.statements, confirmed.roundTrips], [16, 30], JSON.stringify(confirmed.texts));
});

/** A world with the page and its stages, and a member's conversation whose one turn keeps a fact, which no answer rests on. */
async function aFactAlone(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    assert.equal((await world.ingest(member, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const thread = await world.conversation(member, { private: true });
    answering(world, 'Noted.', [FACT]);
    const first = await world.chatted(member, thread, { text: `Remember that ${FACT}.` });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const fact = (first.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    return { world, worker, member, thread, first, fact };
}

/** A word of the page alone, in clear in its passage: no fact and no answer of the threads holds it. */
const PAGE_WORD = 'harbour';

// @lesson -- red with the upkeep not asked of a table a turn's deletion, a fact's forgetting or a document's deletion wrote (chatDeletions.ts,
// CHAT_ROOTS; storeErasure.ts, deleteSource's roots, the threads' where it retired an answer or took a fact's listing): a dead version, an index
// entry or a statistic keeps the words they took.
test('@lesson after a turn\'s deletion, a fact\'s forgetting, a page\'s deletion that retires the answers resting on it and a fact\'s deletion that takes its listing alone, and the upkeep of each, no row version, index entry, dead item or statistic of core holds the words they took; her own turn that said a fact keeps them, alive', WAITS, async (t) => {
    for (const how of ['turn', 'fact', 'page', 'listed'] as const) {
        const { world, worker, member, thread, first, fact } = how === 'listed' ? await aFactAlone(t) : await aThread(t);
        if (how === 'turn') assert.equal((await world.deleted(member, thread, { message: first.message })).status, 204);
        else if (how === 'fact') {
            forgetting(world, [fact]);
            const asked = await world.chatted(member, thread, { text: 'Forget where the boathouse key hangs.' });
            assert.equal(asked.answer.status, 200);
            assert.equal((await world.forgot(member, thread, asked.message, [fact])).status, 200);
        } else {
            // A document deleted at a request: the page, whose answers it retires, or the fact, whose listing it takes, no answer resting on it.
            const [doc] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE (source_doc = ${`mem_${fact}`}) = ${how === 'listed'}`;
            assert.deepEqual(await eraseDocument(world.h.scratch.db, { projectId: PROJECT, documentId: doc!.id }), { erased: true });
            const messages = await messagesOf(world);
            assert.equal(messages.some((m) => m.text === RETIRED_NOTES.deleted), how === 'page', `${how}: the control, an answer retired or none`);
            assert.ok(how === 'page' || messages.every((m) => !JSON.stringify(m.answer).includes(fact)), 'listed: the control, its listing taken');
        }
        // The identity step each asks served first, its archives' upkeep asked with it.
        await worker.atRest();
        await upkeepServed(t, world.h.scratch);
        await world.h.scratch.sql`ANALYZE`;
        const tables = (await world.h.scratch.sql<Array<{ relname: string }>>`SELECT relname FROM pg_catalog.pg_class WHERE relnamespace = 'core'::regnamespace AND relkind = 'r'`)
            .map((r) => r.relname);
        assert.deepEqual(await deadLeft(world.h.scratch, tables.filter((table) => table !== 'upkeep_asks' && table !== 'deletion_counters')), {}, `${how}: no dead version, no dead item`);
        // A fact taken, her turn that said it stays: its row alone holds the words, live, as she wrote them; no answer's listing. A page taken, none.
        const word = how === 'page' ? PAGE_WORD : FACT_WORD;
        const kept = how === 'turn' || how === 'page' ? [] : ['turn'];
        const holding = (await world.h.scratch.sql<Array<{ role: string }>>`SELECT m.role FROM core.conversation_messages m
            WHERE pg_catalog.strpos(m::text, ${word}) > 0 ORDER BY m.conversation_id, m.position`).map((m) => m.role);
        assert.deepEqual(holding, kept, `${how}: the turn that said it, alone`);
        const statistics = (await statisticsHolding(world.h.scratch, [word])).filter((at) => kept.length === 0 || !at.startsWith('conversation_messages.'));
        assert.deepEqual(statistics, [], `${how}: no statistic, but the live turn's own`);
        const items = await itemsHolding(world.h.scratch, tables.filter((table) => kept.length === 0 || table !== 'conversation_messages'), [word]);
        assert.deepEqual(items, [], `${how}: no row version nor index entry`);
    }
});
