// A chat's turn on the real path (services/core/src/http/turnRoute.ts): a page ingested and committed by the worker; a conversation created
// through its route; a turn sealed by the client, masked ONCE by the masker's real server (turn.mask) for the thread and for its question;
// its search, its answer by the chat model's double through the masker's completion, the conversation's last messages in its prompt; and
// ONE write of the turn and its answer, which holds the Space's deletion counter as a deletion moves it. What a turn writes and reads, what
// it costs, what it answers asked again, and what a deletion or an erasure met during it leaves: nothing. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { KeyHeld } from '../../packages/client/src/index.ts';
import { MAX_CONTENT_UNITS } from '../../packages/masker-wire/src/index.ts';
import { QUOTA_SPENT } from '../../packages/surface/src/index.ts';
import { callWritten, chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { ModelCallDeferred } from '../../packages/model-client/src/index.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { THREAD_HEAD } from '../../services/core/src/answer/prompts.ts';
import type { ComputationTool } from '../../services/core/src/answer/serve.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { ANSWER_K } from '../../services/core/src/repositories/passageSearch.ts';
import { todayOf } from '../../services/core/src/search/tools.ts';
import { vectorOf } from '../../services/core/src/embedding/testing/transport.ts';
import { EMBEDDING_DIMENSIONS } from '../../services/core/src/schema/columns.ts';
import { THREAD_TEXT_MOST } from '../../services/core/src/schema/conversations.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { MaskerRefused, MaskerUnavailable } from '../../services/core/src/masker/channel.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, SUBJECT, newMemoryId, sealedWorld, turnTarget, type SealedWorld, type TurnOver } from './testing/world.ts';
import { BERTH_TYPE, FEE_WRITTEN, berthFeePage, berthModels, berthPage, feesBeside, type FeeRow } from './testing/worker.ts';
import { generateReplyKey } from '../../packages/client/src/index.ts';
import { honestHeader, sealEnvelope as sealByHand } from '../../services/masker/src/envelope/testing/seal.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';

const WAITS = { timeout: 120_000 };
const PERSON_NAME = 'Wendeline Okkerby';
const PAGE = `${PERSON_NAME} paid the harbour fee of 1,200 EUR to Brackwater Moorings on 3 March 2025.`;
const QUESTION = `What did ${PERSON_NAME} pay to Brackwater Moorings?`;
const ner = () => nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] });

type Session = { readonly bearer: string; readonly key: KeyHeld };
type MessageRow = {
    position: number; role: string; family_id: string; speaker: string | null; actor_kind: string | null; text: string; tags: string[]; tier3_ns: string | null;
    answer: Record<string, unknown> | null; source_writes: string[]; source_versions: string[];
};

/** A world with the page ingested and its version's three stages committed, a member's session, and a conversation of hers. */
async function withThePage(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; ordinal: number; text: string }>>`SELECT document_id, ordinal, text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    const conversationId = await world.conversation(session);
    return { world, session, worker, conversationId, passage: passage!, person: tag('PERSON'), amount: tag('AMOUNT') };
}

/** The direct answer the chat model's double gives, every call, the remember tool's members beside it: the facts given, each said as written, none asked forgotten. */
const answering = (world: SealedWorld, text: string, remember: ReadonlyArray<{ readonly fact: string }> = [], forget: readonly string[] = []) => {
    const facts = remember.map((f) => ({ ...f, said: [f.fact] }));
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(text, [1], facts, forget)) } : undefined);
};

/** The masker's calls a step made, by kind: those whose count moved, by how many. */
const moved = (world: SealedWorld, before: SealedWorld['calls']) => Object.entries(world.calls).filter(([kind, n]) => n !== before[kind as keyof typeof before])
    .map(([kind, n]) => [kind, n - before[kind as keyof typeof before]]);
/** The audit lines of rows served in clear. */
const servedInClear = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ n: number }>>`
    SELECT pg_catalog.count(*)::int AS n FROM core.audit_logs WHERE action = 'served_in_clear'`)[0]!.n;

const messages = async (world: SealedWorld): Promise<MessageRow[]> => [...await world.h.scratch.sql<MessageRow[]>`
    SELECT position, role, family_id, speaker, actor_kind, text, tags, tier3_ns, answer, source_writes, source_versions FROM core.conversation_messages ORDER BY position`];
/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

test('@lesson a member\'s turn end to end: masked once, its rows and its answer, the turn and the answer written in one statement, its values sealed; no name in the core, and the reply names its conversation and its turn', WAITS, async (t) => {
    const { world, session, conversationId, passage, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    const before = { ...world.calls };
    const { answer, message, result } = await world.chatted(session, conversationId, { text: QUESTION });
    assert.equal(answer.status, 200, JSON.stringify([answer.body, answer.outcome]));
    assert.deepEqual([world.calls.turn - before.turn, world.calls.question - before.question, world.calls.mask - before.mask, world.calls.completion - before.completion], [1, 0, 0, 1],
        'one detection, turn.mask, and the answer\'s completion: no question.mask, no ingest\'s masking');
    assert.equal(result!.conversationId, conversationId);
    assert.equal(result!.message, message);
    assert.deepEqual((result!.data as Array<{ documentId: string }>).map((row) => row.documentId), [passage.document_id]);
    assert.equal((result!.answer as { text: string }).text, `${person} paid ${amount}.`);
    const rows = await messages(world);
    assert.deepEqual(rows.map((r) => [r.position, r.role, r.speaker, r.actor_kind]), [[1, 'turn', 'person', 'subject'], [2, 'answer', null, null]]);
    assert.equal(rows[0]!.family_id, message, 'the turn\'s row is its own id');
    assert.match(rows[1]!.family_id, /^[89a-f][0-9a-f]{31}$/u, 'an answer\'s id of the core\'s reserved form');
    assert.ok(!rows[0]!.text.includes(PERSON_NAME) && rows[0]!.text.includes(person), rows[0]!.text);
    assert.deepEqual(rows[0]!.tags, [...new Set(rows[0]!.text.match(/\[(?:PERSON|ORGANIZATION|LOCATION)_[0-9a-f]{16}\]/gu))], 'the turn\'s identities, as an erasure finds it');
    assert.ok(rows[0]!.tags.includes(person), 'the same identity as the page\'s');
    assert.equal((rows[1]!.answer as { member: { text: string } }).member.text, `${person} paid ${amount}.`, 'the answer\'s member as its reply held it');
    const [ns] = await world.h.scratch.sql<Array<{ owner_kind: string; memory_id: string; pieces: number }>>`
        SELECT n.owner_kind, n.memory_id, (SELECT count(*)::int FROM core.family_tier3_dictionaries d WHERE d.project_id = n.project_id AND d.ns = n.ns) AS pieces
        FROM core.tier3_namespaces n WHERE n.ns = ${rows[0]!.tier3_ns!}`;
    assert.deepEqual([ns!.owner_kind, ns!.memory_id], ['message', message], 'the turn\'s values sealed under its own namespace, a message\'s');
    assert.ok(ns!.pieces >= 1, 'its dictionary kept');
    const [conversation] = await world.h.scratch.sql<Array<{ last_position: number }>>`SELECT last_position FROM core.conversations WHERE conversation_id = ${conversationId}`;
    assert.equal(conversation!.last_position, 2);
    // The answer's sources, as a derived write names its own: the page's write, its brief's and the turn's, and the version its search read.
    const [page] = await world.h.scratch.sql<Array<{ ns: string; brief: string; version: number }>>`
        SELECT p.tier3_ns AS ns, d.brief_ns AS brief, d.version FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id`;
    assert.deepEqual([rows[1]!.source_writes, rows[1]!.source_versions], [[page!.ns, page!.brief, rows[0]!.tier3_ns!].sort(), [`${passage.document_id}:${page!.version}`]],
        'its sources');
    assert.deepEqual([rows[0]!.source_writes, rows[0]!.source_versions], [[], []], 'a turn\'s none');
    await assert.rejects(world.h.scratch.sql`UPDATE core.conversation_messages SET source_writes = ${[page!.ns]} WHERE position = 1`, (error: { code?: string }) => error.code === '23514',
        'sources an answer\'s alone');
    assert.deepEqual(await world.holding(PERSON_NAME), [], 'no name in the core\'s rows, its lines, the masker\'s, or the answers');
});

test('@lesson want rows calls no model of ours: the turn alone is written, its rows answered, no answer', WAITS, async (t) => {
    const { world, session, conversationId, passage } = await withThePage(t);
    const { answer, result } = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows' });
    assert.equal(answer.status, 200, JSON.stringify([answer.body, answer.outcome]));
    assert.deepEqual([world.model.attempts.length, world.calls.completion], [0, 0], 'no chat model, no completion');
    assert.deepEqual(Object.keys(result!).sort(), ['conversationId', 'data', 'memory', 'message', 'partial', 'presentation']);
    assert.deepEqual(result!.memory, { offered: false, remembered: [] }, 'no tool, nothing remembered');
    assert.deepEqual((result!.data as Array<{ documentId: string }>).map((row) => row.documentId), [passage.document_id]);
    assert.deepEqual((await messages(world)).map((r) => [r.position, r.role]), [[1, 'turn']]);
});

test('@lesson the second turn\'s model reads the conversation: the first turn masked and its answer, before its question, in the direct answer\'s prompt', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION })).answer.status, 200);
    const [first] = await messages(world);
    const prompts = world.model.attempts.length;
    assert.equal((await world.chatted(session, conversationId, { text: 'And when was that?' })).answer.status, 200);
    const prompt = world.model.attempts[prompts]!.prompt;
    const thread = prompt.indexOf(THREAD_HEAD);
    assert.ok(thread > 0 && prompt.indexOf(`Turn: ${first!.text}`) > thread && prompt.indexOf(`Answer: ${person} paid ${amount}.`) > thread, prompt);
    assert.ok(prompt.indexOf('The question: ') > prompt.indexOf(`Answer: ${person} paid ${amount}.`), 'the conversation before the question');
    assert.ok(!prompt.includes(PERSON_NAME), 'masked as stored');
    const written = await messages(world);
    assert.deepEqual(written.map((r) => r.position), [1, 2, 3, 4]);
    assert.ok(written[3]!.source_writes.includes(first!.tier3_ns!) && written[3]!.source_writes.includes(written[2]!.tier3_ns!),
        'the second answer\'s sources its thread\'s turn and its own');
});

test('@lesson a conversation is its author\'s: another member\'s turn in it is 404 conversation_not_found, nothing written, no masker called', WAITS, async (t) => {
    const { world, conversationId } = await withThePage(t);
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const another = await world.signIn('another');
    const before = world.calls.turn;
    const { answer } = await world.chatted(another, conversationId, { text: QUESTION });
    assert.equal(answer.status, 404, JSON.stringify(answer.body));
    assert.equal(answer.body.code, 'conversation_not_found');
    assert.equal(world.calls.turn, before, 'refused before any masking');
    assert.deepEqual(await messages(world), []);
});

// @lesson -- red with a turn asked again answered as its row's member alone, its rows not read again (services/core/src/http/turnRoute.ts,
// replayed): a retry after its first reply was lost gets no row; and with its rows read in a statement of their own, or the reader's view
// read for it, a statement more (services/core/src/repositories/conversationTurns.ts, turnOfOperation's rows).
test('@lesson a turn asked again with its key and the same request, its first reply never read and its envelope sealed again past its life, answers its first outcome: its rows read again, its answer and what it remembered, as first presented; F the masker\'s again, no NER, no vector, no model, nothing written twice, its first statement alone though the reader\'s view moved', WAITS, async (t) => {
    const { world, session, worker, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    const first = await world.chatted(session, conversationId, { text: QUESTION });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    assert.ok((first.result!.data as unknown[]).length > 0, 'the control: its reply showed a row');
    // The reader's view moved since: another page written and staged, which no masking of a turn asked again reads.
    assert.equal((await world.ingest(session, 'Brackwater Moorings closed its winter berths on 1 November 2025.')).status, 202);
    await worker.ended(6);
    // The first reply never read: its client seals the same turn again, its envelope's life past, under a new reply key.
    world.h.clock.advance(61_000);
    const calls = { ...world.calls };
    const before = [world.ner.calls.length, world.embedded.length, world.model.attempts.length];
    world.h.log.clear();
    const trips = world.h.relay!.counts().roundTrips;
    const again = await world.chatted(session, conversationId, { text: QUESTION }, { message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(again.result, first.result, 'its first outcome: its rows, its answer, what it remembered, its presentation');
    assert.equal(again.answer.outcome?.repeated, true);
    assert.deepEqual(moved(world, calls), [['turnFingerprint', 1]], 'F alone: no masking, no completion');
    assert.deepEqual([world.ner.calls.length, world.embedded.length, world.model.attempts.length], before, 'no NER, no vector, no model');
    assert.deepEqual([statements(world).length, world.h.relay!.counts().roundTrips - trips], [1, 2], 'its first statement, its rows read again in it: no reader\'s view');
    assert.deepEqual((await messages(world)).map((r) => r.position), [1, 2], 'nothing written twice');
});

// @lesson -- red with a turn's rows kept without what stood beside them (turnRoute.ts, its shown rows; passageSearch.ts, shownRowsColumn): a
// turn asked again showed a displaced row as standing, or one writer's words said twice as one said once.
test('@lesson a turn asked again shows its rows as first shown: a row displaced by the memory that replaced it, with that memory\'s words, and one writer\'s equal words one row with the other days it said them, read again in its first statement alone', WAITS, async (t) => {
    const { world, session, worker, conversationId, passage } = await withThePage(t);
    const berths = 'Brackwater Moorings closed its winter berths on 1 November 2025.';
    for (const text of [berths, berths]) assert.equal((await world.ingest(session, text)).status, 202);
    const replacing = await world.ingest(session, 'Brackwater Moorings never had that rent.', { replaces: { document: passage.document_id, because: 'wrong' } });
    assert.equal(replacing.status, 202, JSON.stringify(replacing.body));
    await worker.ended(12);
    answering(world, 'TEST no answer.');
    const first = await world.chatted(session, conversationId, { text: QUESTION });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    type Row = { readonly documentId: string; readonly displaced: { readonly by: string } | null; readonly alsoSaid: readonly unknown[] };
    const data = first.result!.data as readonly Row[];
    assert.deepEqual([data.find((r) => r.documentId === passage.document_id)?.displaced?.by, data.some((r) => r.alsoSaid?.length === 1)],
        [(replacing.body as { readonly documentId: string }).documentId, true], 'the control: a row displaced, a row said twice');
    world.h.clock.advance(61_000);
    world.h.log.clear();
    const again = await world.chatted(session, conversationId, { text: QUESTION }, { message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(again.result, first.result, 'its first outcome, what stood beside its rows among it');
    assert.equal(statements(world).length, 1, 'its first statement alone');
});

// @lesson -- red with a turn asked again in clear naming none of the copies its rows folded (turnRoute.ts, replayNames): its rows read again
// in clear lost the other days their writers said their words.
test('@lesson a turn of rows asked again in clear keeps beside each row the other days its writer said its words, as first shown', WAITS, async (t) => {
    const { world, session, worker, conversationId } = await withThePage(t);
    const berths = 'Brackwater Moorings closed its winter berths on 1 November 2025.';
    for (const text of [berths, berths]) assert.equal((await world.ingest(session, text)).status, 202);
    await worker.ended(9);
    const asked = { text: 'When did Brackwater Moorings close its winter berths?' };
    const said = (result: Record<string, unknown> | null) => (result!.data as ReadonlyArray<{ readonly alsoSaid?: readonly unknown[] }>).map((r) => r.alsoSaid?.length ?? 0);
    const first = await world.chatted(session, conversationId, asked, { want: 'rows', consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    assert.ok(said(first.result).includes(1), 'the control: a row with the other day its writer said its words');
    world.h.clock.advance(61_000);
    const again = await world.chatted(session, conversationId, asked, { want: 'rows', consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(said(again.result), said(first.result), 'read again in clear, the other days kept');
});

/** A world whose two writers, its member and an app, each wrote the office of berth one, a state's unit: two statements, each beside the other. */
async function berthWorld(t: TestContext, options: { readonly computation?: ComputationTool } = {}) {
    const world = await sealedWorld(t, { ner: ner(), ...options });
    const session = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(session, berthPage('west', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    assert.equal((await world.ingest(key, berthPage('east', '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    await worker.settled();
    return { world, session, conversationId: await world.conversation(session) };
}
/** The values each row of a turn's result carries beside it, undecided: a list a row, the lists sorted, so that no row's place counts. */
const undecidedOf = (result: Record<string, unknown> | null) => (result!.data as ReadonlyArray<{ readonly undecided?: ReadonlyArray<{ readonly value: string }> }>)
    .map((r) => r.undecided?.map((u) => u.value) ?? []).sort();
const BERTH_QUESTION = { text: 'Which hut is the office of berth one?' };

// @lesson -- red with a turn's rows kept without what stood beside their statements in their units (turnRoute.ts, its shown rows' beside;
// passageSearch.ts, shownRowsColumn; storeReads.ts, besideShownAgain): a turn asked again showed a contested value as the unit's one.
test('@lesson a turn asked again shows what stood beside its rows as first shown: two writers\' offices of one berth, each row carrying the other, undecided, read again in its first statement alone', WAITS, async (t) => {
    const { world, session, conversationId } = await berthWorld(t);
    answering(world, 'TEST no answer.');
    const first = await world.chatted(session, conversationId, BERTH_QUESTION);
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    assert.deepEqual(undecidedOf(first.result), [['east hut'], ['west hut']], 'the control: each row carries the other');
    world.h.clock.advance(61_000);
    world.h.log.clear();
    const again = await world.chatted(session, conversationId, BERTH_QUESTION, { message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(again.result, first.result, 'its first outcome, what stood beside its rows among it');
    assert.equal(statements(world).length, 1, 'its first statement alone');
});

// @lesson -- red with a turn asked again in clear naming none of the documents of what stood beside its rows (turnRoute.ts, replayNames):
// its rows read again in clear lost what stood beside them.
test('@lesson a turn of rows asked again in clear keeps beside its rows what stood beside them as first shown: their documents read again at the versions shown', WAITS, async (t) => {
    const { world, session, conversationId } = await berthWorld(t);
    const first = await world.chatted(session, conversationId, BERTH_QUESTION, { want: 'rows', consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    assert.deepEqual(undecidedOf(first.result), [['east hut'], ['west hut']], 'the control: each row carries the other');
    world.h.clock.advance(61_000);
    const again = await world.chatted(session, conversationId, BERTH_QUESTION, { want: 'rows', consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(undecidedOf(again.result), undecidedOf(first.result), 'what stood beside its rows, read again in clear');
});

/** Each row's fee beside its statement in a turn's reply as its client renders it (feesBeside), by its text. */
const feesOf = (result: unknown) => feesBeside((result as { readonly data: readonly FeeRow[] }).data);

// @lesson -- red with a turn asked again in clear reading the records of what stood beside its rows no more (turnRoute.ts, replayNames'
// `beside`; storeReads.ts, readAnswerMaterial's `besideRead`; the replay's rows in clear): a rival's fee read again as its tag.
test('@lesson a turn of rows asked again in clear renders beside its rows what stood beside them as first: another writer\'s fee by its record\'s writes, read again', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(session, berthFeePage('USD 120.00', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    assert.equal((await world.ingest(key, berthFeePage(null, '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    await worker.settled();
    const conversationId = await world.conversation(session);
    const asked = { text: 'What is the fee of berth one?' };
    const first = await world.chatted(session, conversationId, asked, { want: 'rows', consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const shown = feesOf(first.rendered);
    const [rateFee, amountFee] = [shown.amount?.beside[0], shown.rate?.beside[0]];
    assert.deepEqual(shown, { amount: { beside: [rateFee], values: [{ tag: rateFee, value: FEE_WRITTEN }] },
        rate: { beside: [amountFee], values: [{ tag: amountFee, value: 'USD 120.00' }] } }, 'the control: each row its rival\'s fee in clear');
    world.h.clock.advance(61_000);
    const again = await world.chatted(session, conversationId, asked, { want: 'rows', consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(feesOf(again.rendered), shown, 'read again in clear, each by its record\'s writes');
});

// @lesson -- red with a turn's prompts or its agent's tools reading another day than the one the turn took (serve.ts, the request's day;
// answer/tools.ts, the tools'): its clock past midnight, its agent's tool read the next day while its prompts said the first, or none.
test('@lesson a turn reads at the one day it took, in UTC: its direct prompt and every step of its agent say it before the question, and its agent\'s tool reads at it once the clock passed midnight', WAITS, async (t) => {
    const { world, conversationId } = await berthWorld(t);
    const dayAt = () => new Date(world.h.clock.now()).toISOString().slice(0, 10);
    const day = dayAt();
    // Its turn asked 20 s before midnight, by a session signed in then.
    world.h.clock.advance(Date.parse(`${day}T23:59:40Z`) - world.h.clock.now());
    const session = await world.signIn();
    let steps = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown')) };
        steps += 1;
        if (steps > 1) return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The memory does not say.', rows: [], from: 'unknown', remember: [], forget: [] } }) };
        // Its first step asks a tool once the clock passed midnight.
        world.h.clock.advance(40_000);
        return { text: JSON.stringify(callWritten('records', { type: BERTH_TYPE })) };
    };
    const asked = world.model.attempts.length;
    const turn = await world.chatted(session, conversationId, BERTH_QUESTION);
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    const prompts = world.model.attempts.slice(asked).map((a) => a.prompt);
    assert.notEqual(dayAt(), day, 'the control: the clock past midnight');
    assert.deepEqual(prompts.map((p) => p.includes(`The memory is read at ${day} (UTC).\nThe question: `)), prompts.map(() => true), 'each prompt says the day the turn took');
    const replied = prompts.at(-1)!;
    assert.deepEqual([replied.includes(`"day":"${day}"`), replied.includes(`"day":"${dayAt()}"`)], [true, false], 'its tool read at that day');
});

// @lesson -- red with the agent's computation handed its turn's clock alone (serve.ts, the computation's `day`): past midnight it would read
// a unit's lines the next day while the turn's prompts and its other tools said the first.
test('@lesson a turn\'s agent past midnight computes at the day its turn took: its computation is handed that day, not the clock\'s', WAITS, async (t) => {
    const handed: string[] = [];
    const { world, conversationId } = await berthWorld(t, { computation: async (deps) => { handed.push(todayOf(deps)); return { error: 'no computation here' }; } });
    const day = new Date(world.h.clock.now()).toISOString().slice(0, 10);
    // Its turn asked 2 s before midnight, by a session signed in then: a computation needs time left of its turn.
    world.h.clock.advance(Date.parse(`${day}T23:59:58Z`) - world.h.clock.now());
    const session = await world.signIn();
    let steps = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown')) };
        if (steps++ > 0) return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The memory does not say.', rows: [], from: 'unknown', remember: [], forget: [] } }) };
        // Its first step computes once the clock passed midnight.
        world.h.clock.advance(3_000);
        return { text: JSON.stringify(callWritten('private', { op: 'sum', rows: { doc: [`doc_${'0'.repeat(32)}`], value: 'Value', distinct: 'Lot' } })) };
    };
    const turn = await world.chatted(session, conversationId, BERTH_QUESTION);
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    assert.notEqual(new Date(world.h.clock.now()).toISOString().slice(0, 10), day, 'the control: the clock past midnight');
    assert.deepEqual(handed, [day], 'its computation handed the day its turn took');
});

// @lesson -- red with an agent's search or record_search reading the clock's day where its turn took one (answer/tools.ts, their day): past
// midnight, a change said for the next day read as one that holds, the row it closes displaced, its record in front.
test('@lesson a turn\'s agent past midnight searches at the day its turn took: a change said for the next day still to come, the row it would displace standing, its record planned', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const day = new Date(world.h.clock.now()).toISOString().slice(0, 10);
    const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    for (const [office, since] of [['west', '2026-03-02'], ['east', next]] as const) {
        assert.equal((await world.ingest(writer, berthPage(office, since), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    }
    await worker.settled();
    const conversationId = await world.conversation(writer);
    world.h.clock.advance(Date.parse(`${day}T23:59:40Z`) - world.h.clock.now());
    const session = await world.signIn();
    const calls = [callWritten('search', { query: 'the office of berth one' }), callWritten('record_search', { query: 'the office of berth one' })];
    let steps = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('The rows do not say.', [], [], [], 'unknown')) };
        // Its first step's tool runs once the clock passed midnight.
        if (steps === 0) world.h.clock.advance(40_000);
        const step = calls[steps++] ?? { tool: 'answer', call: null, answer: { text: 'The memory does not say.', rows: [], from: 'unknown', remember: [], forget: [] } };
        return { text: JSON.stringify(step) };
    };
    const asked = world.model.attempts.length;
    const turn = await world.chatted(session, conversationId, BERTH_QUESTION);
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    const replies = world.model.attempts.slice(asked).at(-1)!.prompt;
    assert.deepEqual([replies.includes('"standing":"planned"'), replies.includes('"standing":"front"')], [true, true], 'record_search marks each at the turn\'s day: one planned, one in front');
    assert.deepEqual([replies.includes('"displaced":{'), replies.includes('"standing":"earlier"')], [false, false], 'nothing of the next day');
});

// @lesson -- red with what stands beside a row, a fact its thread lists, shown by its document's id (serve.ts, `numbered`; passageSearch.ts,
// searchPassagesAnswering's `memories`): one memory under two ids in one prompt.
test('@lesson a fact its thread lists that stands beside a row is shown by its id where the row says what stands beside it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const member = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(key, berthPage('east', '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    await worker.settled();
    const thread = await world.conversation(member);
    const said = berthPage('west', '2026-03-02').slice(0, -1);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [], [{ fact: `${said}.`, said: [said] }])) } : undefined);
    const first = await world.chatted(member, thread, { text: `Remember that ${said}.` });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const fact = (first.result!.memory as { remembered: Array<{ memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    const [{ document_id: documentId }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    answering(world, 'TEST no answer.');
    const asked = await world.chatted(member, thread, BERTH_QUESTION);
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const prompt = world.model.attempts.at(-1)!.prompt;
    assert.ok(prompt.includes(`beside it in front, undecided: office "west hut", document ${fact}, its day`), 'the rival shown by the fact\'s id');
    assert.ok(!prompt.includes(documentId), 'its document\'s id nowhere');
});

// @lesson -- red with F leaving out a part of what a turn asks, or the replay answering before it compares F (turnRoute.ts, replayed;
// services/masker/src/envelope/fingerprint.ts): another request under the turn's key and id answered as the first.
test('@lesson a turn\'s key and id asked again with another request -- another text, speaker, want, consent, gesture or zone -- is 422 idempotency_key_reused after the masker\'s F alone, nothing masked or written; its key naming another turn is 422 before any call, its id under another key 409', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    const first = await world.chatted(session, conversationId, { text: QUESTION });
    assert.equal(first.answer.status, 200);
    const same = { message: first.message, idempotencyKey: first.idempotencyKey };
    const others: ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>, TurnOver]> = [
        ['another text', { text: 'What did Brackwater Moorings charge?' }, same], ['another speaker', { text: QUESTION, speaker: 'agent' }, same],
        ['another want', { text: QUESTION }, { ...same, want: 'reason' }], ['another consent', { text: QUESTION }, { ...same, consent: 'clear' }],
        ['a gesture', { text: QUESTION }, { ...same, publish: '9'.repeat(32) }], ['a zone', { text: QUESTION }, { ...same, zone: 540 }],
    ];
    for (const [what, payload, over] of others) {
        const calls = { ...world.calls };
        const other = await world.chatted(session, conversationId, payload, over);
        assert.deepEqual([other.answer.status, other.answer.body.code], [422, 'idempotency_key_reused'], what);
        assert.deepEqual(moved(world, calls), [['turnFingerprint', 1]], `${what}: F alone`);
    }
    const calls = { ...world.calls };
    const other = await world.chatted(session, conversationId, { text: QUESTION }, { idempotencyKey: first.idempotencyKey });
    assert.deepEqual([other.answer.status, other.answer.body.code], [422, 'idempotency_key_reused']);
    const taken = await world.chatted(session, conversationId, { text: QUESTION }, { message: first.message });
    assert.deepEqual([taken.answer.status, taken.answer.body.code], [409, 'memory_id_taken']);
    assert.deepEqual(moved(world, calls), [], 'both refused before any call');
    assert.deepEqual((await messages(world)).map((r) => r.position), [1, 2]);
});

// @lesson -- red with the masker's absence after a turn's write answered `masker_unavailable` (turnRoute.ts, writtenAlready), at its rendering or
// at any call of the turn asked again: its next step says that nothing was written, and whoever asks anew has two turns.
test('@lesson a turn of rows asked in clear whose masker is gone once its write committed is refused unavailable, its next step the same key the same turn, its cause on the line; asked again under its key, refused so while the masker is gone, then answered: one turn in its history', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const gone = () => { throw new MaskerUnavailable(); };
    const refusedAs = ({ status, body, headers, outcome }: Awaited<ReturnType<typeof world.chatted>>['answer']) =>
        [status, body.code, body.action, body.nextStep, headers.get('retry-after') !== null, (outcome as Record<string, unknown>).refusal];
    const written = [503, 'unavailable', 'retry', 'Ask again after Retry-After: a write sent again as it was, under the same Idempotency-Key, is the same write.', true, 'masker_unavailable'];
    // The control: a masker gone before the write, of which nothing is written, as its own code says.
    world.hooks.beforeTurn = gone;
    const before = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', consent: 'clear' });
    assert.deepEqual(refusedAs(before.answer), [503, 'masker_unavailable', 'retry', 'Ask again after Retry-After: nothing was written.', true, 'masker_unavailable']);
    assert.deepEqual(await messages(world), []);
    world.hooks.beforeTurn = undefined;
    world.hooks.beforeRender = gone;
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', consent: 'clear' });
    assert.deepEqual(refusedAs(first.answer), written, 'at its rendering');
    assert.deepEqual((await messages(world)).map((r) => [r.position, r.family_id]), [[1, first.message]], 'the control: the turn is written');
    const again = () => world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.deepEqual(refusedAs((await again()).answer), written, 'at the rendering of the turn asked again');
    world.hooks.beforeRender = () => { throw new MaskerRefused('masker_busy'); };
    assert.deepEqual(refusedAs((await again()).answer), [...written.slice(0, -1), 'masker_busy'], 'by a masker that answers that it is busy');
    world.hooks.beforeRender = gone;
    world.hooks.beforeTurnFingerprint = gone;
    assert.deepEqual(refusedAs((await again()).answer), written, 'at its fingerprint');
    world.hooks.beforeTurnFingerprint = undefined;
    world.hooks.beforeRender = undefined;
    const answered = await again();
    assert.equal(answered.answer.status, 200, JSON.stringify(answered.answer.body));
    assert.equal((answered.result!.presentation as { effective: string }).effective, 'app_encrypted.v1');
    assert.deepEqual((await world.history(session, conversationId)).page!.data.map((m) => [m.position, m.role]), [[1, 'turn']], 'one turn in its history');
});

// @lesson -- red with a turn asked again answered masked whatever its consent (turnRoute.ts, replayed): a retry after its rendering failed,
// its write committed, loses its values and its audit line.
test('@lesson a turn of rows asked in clear whose rendering failed once its write committed, asked again, answers its rows in clear: read again with their writings, rendered under its envelope, its audit line written; the masker\'s F and its rendering, nothing written twice', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    world.hooks.beforeRender = () => {
        world.hooks.beforeRender = undefined;
        throw new MaskerUnavailable();
    };
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', consent: 'clear' });
    assert.equal(first.answer.status, 503, JSON.stringify(first.answer.body));
    assert.deepEqual((await messages(world)).map((r) => r.position), [1], 'the control: its write committed before its rendering');
    const lines = await servedInClear(world);
    const calls = { ...world.calls };
    world.h.log.clear();
    const trips = world.h.relay!.counts().roundTrips;
    const again = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual([statements(world).length, world.h.relay!.counts().roundTrips - trips], [2, 4],
        'its first statement, and its rows read again in clear with their material, the levels and the audit line');
    assert.equal((again.result!.presentation as { effective: string }).effective, 'app_encrypted.v1');
    const [row] = (again.rendered as { data: Array<{ values?: Array<{ value?: string }> }> }).data;
    assert.ok(row?.values?.some((v) => v.value === PERSON_NAME), JSON.stringify(again.rendered));
    assert.deepEqual(moved(world, calls), [['turnFingerprint', 1], ['render', 1]]);
    assert.equal(await servedInClear(world), lines + 1, 'its audit line, before a value opens');
    assert.deepEqual((await messages(world)).map((r) => r.position), [1]);
});

// @lesson -- red with an answer asked again in clear rendering held what its first send rendered (turnRoute.ts, replayed and replayedRead):
// its turn's own values, which its continuation gave, its write's; a card a row it showed holds; a form two names share, by the roots.
test('@lesson an answer asked in clear, asked again past its continuation\'s life, renders as it first did: its rows\' values and its answer\'s, the row it rests on, a card a row holds, and the turn\'s own amount from the turn\'s write', WAITS, async (t) => {
    const { world, session, worker, conversationId, person } = await withThePage(t);
    assert.equal((await world.ingest(session, `${PERSON_NAME} paid Brackwater Moorings with the card 4111 1111 1111 1111.`)).status, 202);
    await worker.ended(6);
    const asked = `Did ${PERSON_NAME} pay 1,200 EUR to Brackwater Moorings?`;
    // Its answer writes the person by the row it rests on, the amount by the question's own tag, and the card a row holds.
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const own = /The question: [^\n]*?(\[AMOUNT_[0-9a-f]{16}_\d+\])/u.exec(attempt.prompt)![1]!;
        return { text: JSON.stringify(chatWritten(`${person} paid ${own} with [CARD_*1111].`, [1])) };
    };
    const first = await world.chatted(session, conversationId, { text: asked }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    const shown = JSON.stringify(first.rendered);
    assert.ok([PERSON_NAME, '1,200 EUR', '**** 1111'].every((value) => shown.includes(`"value":"${value}"`)), `the control: each rendered first: ${shown}`);
    world.h.clock.advance(120_000);
    const calls = { ...world.calls };
    const again = await world.chatted(session, conversationId, { text: asked }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(again.rendered, first.rendered, 'its rows and its answer, their values as first rendered');
    assert.deepEqual(moved(world, calls), [['turnFingerprint', 1], ['render', 1]]);
});

test('@lesson an answer that writes a form two pages each write for a person of their own, its tag the masker\'s for the shared form, asked again in clear renders it as it first did: by the workspace\'s roots', WAITS, async (t) => {
    const [one, two, shared] = ['Wendeline Okkerby', 'Jasper Okkerby', 'Dr Okkerby'];
    const world = await sealedWorld(t, { ner: nerDouble({ names: [one, two, shared].map((surface) => ({ surface, category: 'person' as const })) }) });
    const session = await world.signIn();
    for (const page of [`${one} signed the lease of the Kelmarsh depot. ${shared} paid the fee.`, `${two} signed the deed of the Halvern yard. ${shared} paid the rent.`]) {
        assert.equal((await world.ingest(session, page)).status, 202);
    }
    await (await world.worker(t)).ended(6);
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${shared} paid the fee.`, [1])) } : undefined);
    const question = 'Who paid the fee of the Kelmarsh depot?';
    const first = await world.chatted(session, conversationId, { text: question }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    assert.ok(JSON.stringify(first.rendered).includes(`"value":"${shared}"`), `the control: the shared form rendered first: ${JSON.stringify(first.rendered)}`);
    const again = await world.chatted(session, conversationId, { text: question }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(again.rendered, first.rendered);
});

/**
 * A world whose first search shows ANSWER_K paragraphs of a page, each naming the question's words, and never a second document's table
 * whose words the question names none of, hers or `another`'s published; the table's section's record lets its berth for a value of its write.
 */
async function withTheTable(t: TestContext, tableBy: 'her' | 'another' = 'her') {
    const world = await sealedWorld(t, { ner: ner() });
    if (tableBy === 'another') await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn();
    const paragraphs = Array.from({ length: ANSWER_K }, (_, i) => `${PERSON_NAME} paid Brackwater Moorings the harbour fee of week ${i + 1}.`).join('\n\n');
    assert.equal((await world.ingest(session, paragraphs)).status, 202);
    const writer = tableBy === 'her' ? session : await world.signIn('another');
    assert.equal((await world.ingest(writer, 'Berth | Charge\nB1 | 300 EUR\nB2 | 450 EUR', tableBy === 'her' ? {} : { publishToSpace: true })).status, 202);
    // Each section's records, as the stages' model writes them: the berth let for the charge, written in clear, which the record's write masks.
    const transport = providerDouble((sent: Attempt) => (sent.caller.startsWith(RECORDS_CALLER)
        ? { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: 'The berth B1 was let for 300 EUR.', passage: Number(/<passage ordinal="(\d+)"/u.exec(sent.prompt)?.[1] ?? 1) }], passages: [] }) }
        : stageAnswer(sent.caller)));
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.ended(6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const [table] = await world.h.scratch.sql<Array<{ document_id: string; text: string }>>`SELECT document_id, text FROM core.passages WHERE is_table`;
    const [record] = await world.h.scratch.sql<Array<{ memory_id: string; content: string }>>`SELECT memory_id, content FROM core.memories WHERE document_id = ${table!.document_id}`;
    const amount = (text: string) => /\[AMOUNT_[0-9a-f]{16}_\d+\]/u.exec(text)![0];
    return {
        world, session, conversationId: await world.conversation(session), table: table!.document_id, record: record!.memory_id,
        recordAmount: amount(record!.content), lineAmount: amount(table!.text.split('\n')[1]!),
    };
}

/** The agent's script: the direct answer none, then `steps` in order, then its answer -- `text` given the handle its computation returned -- resting on `rows`. */
const agentAnswering = (world: SealedWorld, steps: readonly unknown[], text: (handle: string) => string, rows: readonly unknown[]) => {
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('not stated', [], [], [], 'unknown')) };
        step += 1;
        if (step <= steps.length) return { text: JSON.stringify(steps[step - 1]) };
        const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt)?.[0] ?? '';
        return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: text(handle), rows, from: 'memory', remember: [], forget: [] } }) };
    };
};

// @lesson -- red with a turn asked again in clear reading again its rows' displacing links as far as they are read (turnRoute.ts,
// replayNames's links; passageSearch.ts, allowedFound's whole chain): a row handed on displaced by an earlier link, or standing.
test('@lesson a turn of rows asked again in clear once the last link of a row\'s chain is no longer published hands on no row that chain displaced, nor that link\'s own row, nothing of it in the reply; the control, the first two displaced by the last', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    for (const [office, since] of [['west', '2026-03-02'], ['east', '2026-03-05'], ['north', '2026-03-09']] as const) {
        assert.equal((await world.ingest(key, berthPage(office, since), { publishToSpace: true, source: 'said' })).status, 202);
    }
    await worker.settled();
    const conversationId = await world.conversation(session);
    const [west, east, north] = await Promise.all(['west', 'east', 'north'].map(async (office) => (await world.h.scratch.sql<Array<{ document_id: string }>>`
        SELECT document_id FROM core.passages WHERE text LIKE ${`%the ${office} hut%`}`)[0]!.document_id));
    const displaced = (result: Record<string, unknown> | null) => Object.fromEntries((result!.data as ReadonlyArray<{ readonly documentId: string;
        readonly displaced: { readonly by: string } | null }>).map((row) => [row.documentId, row.displaced?.by ?? null]));
    const first = await world.chatted(session, conversationId, BERTH_QUESTION, { want: 'rows', consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify(first.answer.body));
    assert.deepEqual(displaced(first.result), { [west!]: north, [east!]: north, [north!]: null }, 'the control: the first two displaced by the last');
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${north!}`;
    await world.h.scratch.sql`UPDATE core.memories SET space_publication = NULL WHERE document_id = ${north!}`;
    world.h.clock.advance(61_000);
    const again = await world.chatted(session, conversationId, BERTH_QUESTION, { want: 'rows', consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(displaced(again.result), {}, 'the last link no longer read: no row its chain displaced, nor its own');
    assert.ok(!JSON.stringify(again.result).includes(north!), 'nothing of the link no longer read');
});

// @lesson -- red with a turn asked again holding the rows its answer rests on to their own addresses alone (turnRoute.ts, the answer's
// restedOn and replayNames; http/clearRendering.ts, answerMemberOf): a record its answer rests on cited where what it was shown beside is gone.
test('@lesson an agent\'s answer in clear resting on a record its unit\'s history showed beside another writer\'s value, asked again or read on its history\'s page once that value is unpublished, cites the record no longer: no writing for it in its rendering; before, as first cited', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    const worker = await world.worker(t, { models: berthModels() });
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    // The turn's rows, each a fee its question names; the two writers' offices no row of it, its agent's history alone showing them.
    const fees = Array.from({ length: ANSWER_K }, (_, i) => `${PERSON_NAME} paid Brackwater Moorings the harbour fee of week ${i + 1}.`).join('\n\n');
    assert.equal((await world.ingest(writer, fees, { publishToSpace: true })).status, 202);
    assert.equal((await world.ingest(writer, berthPage('west', '2026-03-02'), { publishToSpace: true, speaker: 'person', source: 'said' })).status, 202);
    assert.equal((await world.ingest(key, berthPage('east', '2026-03-05'), { publishToSpace: true, source: 'said' })).status, 202);
    await worker.settled();
    // A member who reads the two offices as published to the Space, neither hers.
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn('another');
    const conversationId = await world.conversation(session);
    const [own] = await world.h.scratch.sql<Array<{ cluster_id: string; memory_id: string }>>`SELECT cluster_id, memory_id FROM core.memories WHERE extracted_fields ->> 'office' = 'west hut'`;
    const [rival] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.memories WHERE extracted_fields ->> 'office' = 'east hut'`;
    agentAnswering(world, [callWritten('unit_history', { record: [own!.cluster_id, own!.memory_id] })], () => 'The office of berth one is the west hut, or the east hut by another writer.',
        [{ space: own!.cluster_id, record: own!.memory_id }]);
    const cited: unknown[] = [];
    world.hooks.beforeRender = (request) => { cited.push((request.rendering as { readonly answer?: { readonly cited: readonly unknown[] } }).answer?.cited ?? null); return request; };
    // The answer's message of a history's page, as its rendering cites its rows.
    const paged: unknown[] = [];
    world.hooks.beforeHistoryRender = (request) => {
        paged.push(request.rendering.messages.flatMap((m) => ('answer' in m ? [m.answer.cited] : [])));
        return request;
    };
    const page = async () => assert.equal((await world.history(session, conversationId)).answer.status, 200);
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.ok(!JSON.stringify(first.result!.data).includes(rival!.document_id), 'the control: the other writer\'s office no row of the turn\'s, nor beside one');
    assert.deepEqual([(first.result!.answer as { readonly restsOn: unknown }).restsOn, (cited[0] as unknown[]).map((c) => c !== null)],
        [[{ spaceId: own!.cluster_id, recordId: own!.memory_id }], [true]], 'the control: resting on the record, its writing cited');
    world.h.clock.advance(120_000);
    const asked = () => world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal((await asked()).answer.status, 200);
    await page();
    assert.deepEqual([cited[1], paged[0]], [cited[0], [cited[0]]], 'asked again and on its history\'s page, nothing gone: as first cited');
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${rival!.document_id}`;
    await world.h.scratch.sql`UPDATE core.memories SET space_publication = NULL WHERE document_id = ${rival!.document_id}`;
    assert.equal((await asked()).answer.status, 200);
    await page();
    assert.deepEqual([cited[2], paged[1]], [[null], [[null]]], 'the other writer\'s value no longer read: the record cited no longer, asked again or on its page');
});

// @lesson -- red with a turn asked again reading again none of the passages its answer's rows rested on (turnRoute.ts, replayNames's rested
// passages): a row its agent's own search found, folded with a copy, cited though the copy went, or cited no longer though it stayed.
test('@lesson an agent\'s answer in clear resting on a row its own search found, folded with a copy of its writer\'s words, asked again once the copy is unpublished, cites the row no longer; asked again before, as first cited', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const writer = await world.signIn();
    // The turn's rows, each a fee its question names; the depot's words, written twice, are no row of it.
    const fees = Array.from({ length: ANSWER_K }, (_, i) => `${PERSON_NAME} paid Brackwater Moorings the harbour fee of week ${i + 1}.`).join('\n\n');
    const depot = 'The Kelmarsh depot opens at seven.';
    assert.equal((await world.ingest(writer, fees, { publishToSpace: true })).status, 202);
    const written: string[] = [];
    for (const _ of [1, 2]) written.push(((await world.ingest(writer, depot, { publishToSpace: true })).body as { readonly documentId: string }).documentId);
    const worker = await world.worker(t);
    await worker.ended(9);
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn('another');
    const conversationId = await world.conversation(session);
    agentAnswering(world, [callWritten('search', { query: 'Kelmarsh depot' })], () => depot, [{ document: written[1], passage: 1 }]);
    const cited: unknown[] = [];
    world.hooks.beforeRender = (request) => { cited.push((request.rendering as { readonly answer?: { readonly cited: readonly unknown[] } }).answer?.cited ?? null); return request; };
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.ok(!(first.result!.data as Array<{ documentId: string }>).some((r) => written.includes(r.documentId)), 'the control: no row of the turn\'s the depot\'s');
    assert.deepEqual([(first.result!.answer as { readonly restsOn: unknown }).restsOn, (cited[0] as unknown[]).map((c) => c !== null)],
        [[{ documentId: written[1], ordinal: 1 }], [true]], 'the control: resting on the row its search found, its writing cited');
    world.h.clock.advance(120_000);
    const asked = () => world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal((await asked()).answer.status, 200);
    assert.deepEqual(cited[1], cited[0], 'asked again, nothing gone: as first cited');
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${written[0]!}`;
    assert.equal((await asked()).answer.status, 200);
    assert.deepEqual(cited[2], [null], 'the copy folded into it no longer read: the row cited no longer');
});

/** A rendering's values beside its answer's tags and handles, by tag: each value, or why none. */
const answerValues = (rendered: unknown) => new Map(((rendered as { answer?: { values?: Array<{ tag: string; value?: string; reason?: string }> } }).answer?.values ?? [])
    .map((v) => [v.tag, v.value ?? v.reason]));

/**
 * The turn asked in clear and answered by the agent as scripted, then asked again past its continuation's life: both sends, the statements,
 * round trips and masker calls of the second.
 */
async function askedTwice(world: SealedWorld, session: Session, conversationId: string) {
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.ok(!(first.result!.data as Array<{ isTable: boolean }>).some((row) => row.isTable), 'the control: the table\'s row never shown');
    world.h.clock.advance(120_000);
    const calls = { ...world.calls };
    world.h.log.clear();
    const trips = world.h.relay!.counts().roundTrips;
    const again = await world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify([again.answer.body, again.answer.outcome]));
    return { first, again, cost: [statements(world).length, world.h.relay!.counts().roundTrips - trips, moved(world, calls)] };
}

// @lesson -- red with a turn asked again in clear reading the rows its reply showed alone for its answer (services/core/src/http/turnRoute.ts,
// replayNames): a record its agent's answer rests on renders not_held.
test('@lesson an agent\'s answer in clear resting on a record, asked again past its continuation\'s life, renders the record\'s value as it first did, read again by its first send\'s statement after its model: 2 statements, its F and its rendering', WAITS, async (t) => {
    const { world, session, conversationId, record, recordAmount } = await withTheTable(t);
    // The record's statement, its amount among its words, read in its unit's history: a records row names a record by its id alone.
    agentAnswering(world, [callWritten('unit_history', { record: [SPACE, record] })], () => `The berth was let for ${recordAmount}.`, [{ space: SPACE, record }]);
    const { first, again, cost } = await askedTwice(world, session, conversationId);
    assert.equal(answerValues(first.rendered).get(recordAmount), '300 EUR', 'the control: the record\'s value rendered first');
    assert.deepEqual(again.rendered, first.rendered, 'its rows and its answer, the record\'s value among them, as first rendered');
    assert.deepEqual(cost, [2, 4, [['turnFingerprint', 1], ['render', 1]]]);
});

// @lesson -- red with a turn asked again in clear reading the rows its reply showed alone for its answer (turnRoute.ts, replayNames): a
// table's line its agent's answer rests on, of a passage its reply did not show, renders not_held.
test('@lesson an agent\'s answer in clear resting on a table\'s line its reply did not show, asked again, renders the line\'s value as it first did', WAITS, async (t) => {
    const { world, session, conversationId, table, lineAmount } = await withTheTable(t);
    agentAnswering(world, [callWritten('records', { type: 'table_line', where: { doc: table } })], () => `The berth B1 was let for ${lineAmount}.`,
        [{ document: table, table: 1, line: 2 }]);
    const { first, again, cost } = await askedTwice(world, session, conversationId);
    assert.equal(answerValues(first.rendered).get(lineAmount), '300 EUR', 'the control: the line\'s value rendered first');
    assert.deepEqual(again.rendered, first.rendered);
    assert.deepEqual(cost.slice(0, 2), [2, 4]);
});

// @lesson -- red with a turn asked again in clear reading the rows its reply showed alone for its answer (turnRoute.ts, replayNames): a
// passage its agent's search found, which its reply did not show, renders not_held where its answer rests on it.
test('@lesson an agent\'s answer in clear resting on a passage its own search found and its reply did not show, asked again, renders its value as it first did', WAITS, async (t) => {
    const { world, session, conversationId, table, lineAmount } = await withTheTable(t);
    agentAnswering(world, [callWritten('search', { query: 'Berth Charge' })], () => `The berth B1 was let for ${lineAmount}.`, [{ document: table, passage: 1 }]);
    const { first, again } = await askedTwice(world, session, conversationId);
    assert.equal(answerValues(first.rendered).get(lineAmount), '300 EUR', 'the control: the passage\'s value rendered first');
    assert.deepEqual(again.rendered, first.rendered);
});

// @lesson -- red with a turn asked again keeping no result its answer's handles name, or rendering none (turnRoute.ts, replayed; services/
// masker/src/edge/render.ts, renderAnswer's results under a turn asked again): a computation its answer cites renders not_held.
test('@lesson an agent\'s answer in clear citing a computation over a table\'s lines, asked again past its continuation\'s life, renders its result as it first did, from the result its thread kept', WAITS, async (t) => {
    const { world, session, conversationId, table, lineAmount } = await withTheTable(t);
    agentAnswering(world, [callWritten('records', { type: 'table_line', where: { doc: table } }), callWritten('private', { op: 'sum', values: [lineAmount, lineAmount] })],
        (handle) => `The berth B1 was let twice, ${handle} in all.`, [{ document: table, table: 1, line: 2 }]);
    const { first, again } = await askedTwice(world, session, conversationId);
    const handle = (first.result!.answer as { handles: string[] }).handles[0]!;
    assert.equal(answerValues(first.rendered).get(handle), '600 EUR', 'the control: the result rendered first');
    assert.deepEqual(again.rendered, first.rendered);
});

// @lesson -- red with a turn asked again handing a result whose computation read rows its reader reads no longer (turnRoute.ts, replayNames,
// its results' reads; storeReads.ts, readAnswerMaterial): a sum over a table's lines rendered once the table is another's.
test('@lesson a turn asked again renders no result whose computation read a table its reader reads no longer', WAITS, async (t) => {
    const { world, session, conversationId, table, lineAmount } = await withTheTable(t, 'another');
    agentAnswering(world, [callWritten('records', { type: 'table_line', where: { doc: table } }), callWritten('private', { op: 'sum', values: [lineAmount, lineAmount] })],
        (handle) => `The berth B1 was let twice, ${handle} in all.`, [{ document: table, table: 1, line: 2 }]);
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    const handle = (first.result!.answer as { handles: string[] }).handles[0]!;
    assert.equal(answerValues(first.rendered).get(handle), '600 EUR', 'the control: the result rendered first');
    // The table's publication withdrawn: its reader reads its lines no longer.
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${table}`;
    world.h.clock.advance(120_000);
    const again = await world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify([again.answer.body, again.answer.outcome]));
    assert.equal(answerValues(again.rendered).get(handle), 'not_held', JSON.stringify(again.rendered));
});

// @lesson -- red with a turn asked again reading its rows by their addresses alone, of any version, under no rule or in no order
// (services/core/src/repositories/passageSearch.ts, shownOf): a page written again since, or a row its reader reads no longer, comes back.
test('@lesson a turn asked again reads the rows its reply showed as its reader reads them now, in their first order: a page written again since is no row, nor one whose publication was withdrawn', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn();
    const another = await world.signIn('another');
    const own = await world.ingest(session, PAGE);
    assert.equal(own.status, 202);
    assert.equal((await world.ingest(another, `${PERSON_NAME} paid the mooring fee of 300 EUR to Brackwater Moorings in April 2025.`, { publishToSpace: true })).status, 202);
    const worker = await world.worker(t);
    await worker.ended(6);
    const conversationId = await world.conversation(session);
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows' });
    const shown = (first.result!.data as Array<{ documentId: string }>).map((row) => row.documentId);
    assert.equal(new Set(shown).size, 2, 'the control: both pages shown');
    const asked = () => world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.deepEqual((await asked()).result, first.result, 'both, in their first order');
    assert.equal((await world.ingest(session, `${PAGE} Paid in full.`, { memoryId: own.memoryId })).status, 202);
    await worker.ended(9);
    const [mine] = await world.h.scratch.sql<Array<{ document_id: string; version: number }>>`SELECT document_id, version FROM core.documents WHERE owner_id = ${SUBJECT}`;
    assert.equal(mine!.version, 2, 'the control: her page at a version past the one shown');
    const after = (await asked()).result!.data as Array<{ documentId: string }>;
    assert.deepEqual(after.map((row) => row.documentId), shown.filter((id) => id !== mine!.document_id), 'her row of the version past, no row');
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE owner_id = 'another'`;
    const withdrawn = await asked();
    assert.equal(withdrawn.answer.status, 200, JSON.stringify(withdrawn.answer.body));
    assert.deepEqual(withdrawn.result!.data, [], 'the other\'s, read no longer');
    assert.deepEqual((await messages(world)).map((r) => r.position), [1]);
});

// @lesson -- red with a turn asked again keeping each row's place in its day as its first statement ranked it among every row it read
// (services/core/src/http/turnRoute.ts, dayOrdersAmong): a row its reader reads no longer still counts before the others of its day.
test('@lesson a row its reader reads no longer, asked again, leaves the rows of its day after it their places as a read of them alone gives them: the second of the day the first', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn();
    const another = await world.signIn('another');
    assert.equal((await world.ingest(another, `${PERSON_NAME} paid the mooring fee of 300 EUR to Brackwater Moorings in April 2025.`, { publishToSpace: true })).status, 202);
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    await (await world.worker(t)).ended(6);
    const conversationId = await world.conversation(session);
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows' });
    const placed = (result: Record<string, unknown> | null) => (result!.data as Array<{ mine: boolean; order: number }>).map((row) => [row.mine, row.order]).sort();
    assert.deepEqual(placed(first.result), [[false, 1], [true, 2]], 'the control: the other\'s page the first of the day, hers the second');
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE owner_id = 'another'`;
    const again = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify(again.answer.body));
    assert.deepEqual(placed(again.result), [[true, 1]], 'hers alone, the first of the day it is read in');
});

// @lesson -- red with a thread's row that may hold no F, no rows shown or no answer (services/core/src/schema/conversations.ts, the turn's
// and the key's CHECKs): a turn asked again would find nothing to compare or read again, an answer's row nothing to replay.
test('@lesson a turn\'s row holds its F and the list of rows its reply showed, an answer\'s neither but its own answer: the thread\'s CHECKs refuse every other row', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION })).answer.status, 200);
    const code = (update: Promise<unknown>) => update.then(() => 'written', (error: { code?: string }) => error.code);
    const q = world.h.scratch.sql;
    assert.deepEqual(await Promise.all([
        code(q`UPDATE core.conversation_messages SET request_fingerprint = NULL WHERE role = 'turn'`),
        code(q`UPDATE core.conversation_messages SET shown = NULL WHERE role = 'turn'`),
        code(q`UPDATE core.conversation_messages SET request_fingerprint = ${'F'.repeat(64)} WHERE role = 'turn'`),
        code(q`UPDATE core.conversation_messages SET shown = '{}'::jsonb WHERE role = 'turn'`),
        code(q`UPDATE core.conversation_messages SET request_fingerprint = ${'a'.repeat(64)} WHERE role = 'answer'`),
        code(q`UPDATE core.conversation_messages SET shown = '[]'::jsonb WHERE role = 'answer'`),
        code(q`UPDATE core.conversation_messages SET answer = NULL WHERE role = 'answer'`),
    ]), ['23514', '23514', '23514', '23514', '23514', '23514', '23514']);
    assert.equal(await code(q`UPDATE core.conversation_messages SET shown = '[]'::jsonb WHERE role = 'turn'`), 'written', 'the control: a turn whose reply showed no row');
});

// @lesson -- red with a turn that lost its race to another of its operation or id answered as a conflict (services/core/src/http/
// turnRoute.ts, writeRefused): a retry sent while the first send still ran is told its key or its id is taken.
test('@lesson two sends of one turn at once: one writes, the other answers 503 to be asked again, nothing written twice, and asked again it answers as stored; one key under two ids, or one id under two keys, the same, then as their first statement says', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const send = (over: TurnOver) => world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', ...over });
    /** Two sends whose first statements both run before either writes: each held at its masking until the other reaches it. */
    const atOnce = async (a: TurnOver, b: TurnOver) => {
        let arrived = 0;
        let open: () => void = () => {};
        const both = new Promise<void>((resolve) => { open = resolve; });
        world.hooks.onTurn = async () => {
            arrived += 1;
            if (arrived === 2) { world.hooks.onTurn = undefined; open(); }
            await both;
        };
        // Their codes, not their outcomes: the world pairs a request with the first line written after it starts.
        return (await Promise.all([send(a), send(b)])).map((s) => [s.answer.status, s.answer.body.code ?? null]).sort();
    };
    const statuses = async (...overs: TurnOver[]) => { const out: number[] = []; for (const over of overs) out.push((await send(over)).answer.status); return out.sort(); };
    const [key, message] = [randomUUID(), newMemoryId()];
    assert.deepEqual(await atOnce({ idempotencyKey: key, message }, { idempotencyKey: key, message }), [[200, null], [503, 'unavailable']]);
    const again = await send({ idempotencyKey: key, message });
    assert.deepEqual([again.answer.status, again.answer.outcome?.repeated], [200, true], 'asked again, as stored');
    const [one, other] = [newMemoryId(), newMemoryId()];
    const shared = randomUUID();
    assert.deepEqual(await atOnce({ idempotencyKey: shared, message: one }, { idempotencyKey: shared, message: other }), [[200, null], [503, 'unavailable']]);
    assert.deepEqual(await statuses({ idempotencyKey: shared, message: one }, { idempotencyKey: shared, message: other }), [200, 422], 'its key names the other turn');
    const id = newMemoryId();
    const [first, second] = [randomUUID(), randomUUID()];
    assert.deepEqual(await atOnce({ idempotencyKey: first, message: id }, { idempotencyKey: second, message: id }), [[200, null], [503, 'unavailable']]);
    assert.deepEqual(await statuses({ idempotencyKey: first, message: id }, { idempotencyKey: second, message: id }), [200, 409], 'its id taken under the other key');
    assert.deepEqual((await messages(world)).map((r) => r.position), [1, 2, 3], 'one turn a race');
});

// @lesson -- red with a turn whose masked text no thread holds written after its search and its model (turnRoute.ts, THREAD_TEXT_MOST): its
// write refused by the row's bound, 500, the vector and the model paid.
test('@lesson a turn whose tags make its masked text longer than a thread holds is refused as the masker refuses a text past its bound, before its search and its model, nothing written; an answer its completion admits, a thread holds', WAITS, async (t) => {
    const { world, session, conversationId, person } = await withThePage(t);
    assert.equal(THREAD_TEXT_MOST, MAX_CONTENT_UNITS, 'the bound of a model\'s masked text, the thread\'s');
    const said = `${PERSON_NAME} paid. `;
    const text = said.repeat(Math.ceil((THREAD_TEXT_MOST + 1) / (said.length + person.length - PERSON_NAME.length))).trim();
    assert.ok(text.length < THREAD_TEXT_MOST && text.replaceAll(PERSON_NAME, person).length > THREAD_TEXT_MOST, 'the control: the masker admits it, its tags make it longer');
    const before = { ...world.calls, embedded: world.embedded.length, attempts: world.model.attempts.length };
    const turn = await world.chatted(session, conversationId, { text });
    assert.deepEqual([turn.answer.status, turn.answer.body.code], [413, 'content_too_long'], JSON.stringify(turn.answer.body));
    assert.deepEqual([world.calls.turn - before.turn, world.embedded.length, world.model.attempts.length], [1, before.embedded, before.attempts], 'masked once; no search, no model');
    assert.deepEqual(await messages(world), [], 'nothing written');
});

// @lesson -- red with an answer its masking made longer than a thread holds written (turnRoute.ts, the answer's bound): its write refused
// by the row's bound, 500, after its model was paid.
test('@lesson an answer within the masker\'s bound that its masking makes longer than a thread holds -- an amount its model wrote in clear masked again under its tag -- is refused content_too_long before the write, nothing written', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const tail = ' The fee was 1,200 EUR, 1,200 EUR in all.';
    const sentence = 'The harbour fee is paid each spring. ';
    const text = `${sentence.repeat(Math.floor((THREAD_TEXT_MOST - 10 - tail.length) / sentence.length)).trimEnd()}${tail}`;
    assert.ok(text.length <= MAX_CONTENT_UNITS && text.length + 2 * 18 > THREAD_TEXT_MOST, `the control: within the masker's bound, ${text.length}`);
    answering(world, text);
    const before = world.model.attempts.length;
    const answered = await world.chatted(session, conversationId, { text: QUESTION });
    assert.deepEqual([answered.answer.status, answered.answer.body.code, world.model.attempts.length - before], [413, 'content_too_long', 1], JSON.stringify(answered.answer.body));
    assert.deepEqual(await messages(world), [], 'nothing written');
});

test('@lesson a deletion in the Space during the turn: its counter moved since the first statement, the write writes nothing and answers 503; the turn asked again pays the model again and writes', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        await world.h.scratch.sql`UPDATE core.deletion_counters SET counter = counter + 1 WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
    };
    const refused = await world.chatted(session, conversationId, { text: QUESTION });
    assert.deepEqual([refused.answer.status, refused.answer.body.code, refused.answer.outcome?.failure], [503, 'unavailable', 'deletion_meanwhile']);
    assert.deepEqual(await messages(world), [], 'nothing written');
    const asked = world.model.attempts.length;
    const retried = await world.chatted(session, conversationId, { text: QUESTION }, { message: refused.message, idempotencyKey: refused.idempotencyKey });
    assert.equal(retried.answer.status, 200, JSON.stringify(retried.answer.body));
    assert.equal(world.model.attempts.length, asked + 1, 'the model asked again');
    assert.deepEqual((await messages(world)).map((r) => r.position), [1, 2]);
});

test('@lesson a deletion holding the Space\'s counter when the turn writes: refused at once, 503, nothing written; once it ends, the turn asked again writes', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    let release: () => void = () => {};
    let held: Promise<unknown> = Promise.resolve();
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        let locked: () => void = () => {};
        const holding = new Promise<void>((resolve) => { locked = resolve; });
        held = world.h.scratch.sql.begin(async (q) => {
            await q`SELECT counter FROM core.deletion_counters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} FOR UPDATE`;
            locked();
            await new Promise<void>((resolve) => { release = resolve; });
        });
        await reachedBy(holding, held, 'the counter taken');
    };
    const started = Date.now();
    const refused = await world.chatted(session, conversationId, { text: QUESTION });
    assert.deepEqual([refused.answer.status, refused.answer.outcome?.failure], [503, 'deletion_meanwhile'], JSON.stringify(refused.answer.body));
    assert.ok(Date.now() - started < 30_000, 'at once, never waiting for the deletion');
    release();
    await held;
    assert.deepEqual(await messages(world), []);
    const retried = await world.chatted(session, conversationId, { text: QUESTION }, { message: refused.message, idempotencyKey: refused.idempotencyKey });
    assert.equal(retried.answer.status, 200, JSON.stringify(retried.answer.body));
});

test('@lesson a person\'s erasure during the turn: the project\'s mark moved, the write writes nothing and answers 503', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        await world.h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${PROJECT}`;
    };
    const refused = await world.chatted(session, conversationId, { text: QUESTION });
    assert.deepEqual([refused.answer.status, refused.answer.outcome?.failure], [503, 'erasure_meanwhile']);
    assert.deepEqual(await messages(world), []);
});

test('@lesson a key alone speaks as its app\'s agent: its turn written so; declaring a person, refused 400 speaker_undeclarable, nothing written', WAITS, async (t) => {
    const { world, session } = await withThePage(t);
    void session;
    const key = await world.issueKey({ operations: ['search', 'chat', 'ingest'] });
    const conversationId = await world.conversation(key);
    const agent = await world.chatted(key, conversationId, { text: QUESTION }, { want: 'rows' });
    assert.equal(agent.answer.status, 200, JSON.stringify(agent.answer.body));
    const person = await world.chatted(key, conversationId, { text: QUESTION, speaker: 'person' }, { want: 'rows', idempotencyKey: randomUUID() });
    assert.deepEqual([person.answer.status, person.answer.body.code], [400, 'invalid_request']);
    assert.deepEqual((await messages(world)).map((r) => [r.position, r.speaker, r.actor_kind]), [[1, 'agent', 'api_key']]);
});

test('@lesson what a turn costs: the turn detected once; rows, 3 statements -- its first, the search\'s, its write -- once the reader\'s view is kept, 1 masker call and 1 vector; an answer the rows state the same 3 and 1 completion more; asked again, its first statement and its F', WAITS, async (t) => {
    const { world, session, worker, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    // A turn first, which reads the reader's view the turns after it keep.
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows' })).answer.status, 200);
    const counted = async (want: 'rows' | 'answer') => {
        world.h.log.clear();
        const [detections, embedded, calls] = [world.ner.calls.filter((c) => c.kind === 'detect').length, world.embedded.length, { ...world.calls }];
        const turn = await world.chatted(session, conversationId, { text: QUESTION }, { want });
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        return {
            turn, statements: statements(world).length, detections: world.ner.calls.filter((c) => c.kind === 'detect').length - detections, vectors: world.embedded.length - embedded,
            masker: Object.entries(world.calls).filter(([kind, n]) => n !== calls[kind as keyof typeof calls]).map(([kind, n]) => [kind, n - calls[kind as keyof typeof calls]]),
        };
    };
    const rows = await counted('rows');
    assert.deepEqual([rows.statements, rows.detections, rows.vectors, rows.masker], [3, 1, 1, [['turn', 1]]], 'rows: the first statement, the search\'s, the write');
    const answer = await counted('answer');
    assert.deepEqual([answer.statements, answer.detections, answer.vectors, answer.masker], [3, 2, 1, [['completion', 1], ['turn', 1]]],
        'an answer the rows state: no statement more, the completion its one masker call more, which masks what the model wrote');
    world.h.log.clear();
    const calls = { ...world.calls };
    const again = await world.chatted(session, conversationId, { text: QUESTION }, { message: answer.turn.message, idempotencyKey: answer.turn.idempotencyKey });
    assert.equal(again.answer.status, 200);
    assert.deepEqual([statements(world).length, moved(world, calls)], [1, [['turnFingerprint', 1]]], 'asked again: its first statement, its rows read again in it, and its F');
    // A turn that remembers a fact, its speaker's zone in its header or none: the same statements, round trips and calls.
    const said = 'I moved the boat to the south berth.';
    // The worker stopped first: a fact's stages call the masker too, as soon as its turn commits. A turn of rows then reads the view the page's
    // stages left: none of what is counted is theirs.
    await worker.settled();
    await worker.close();
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows' })).answer.status, 200);
    const remembering = async (zone?: number) => {
        answering(world, `${person} paid ${amount}.`, [{ fact: said }]);
        world.h.log.clear();
        const [trips, before] = [world.h.relay!.counts().roundTrips, { ...world.calls }];
        const turn = await world.chatted(session, conversationId, { text: `${said} Remember that.` }, zone === undefined ? {} : { zone });
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        assert.equal((turn.result!.memory as { remembered: unknown[] }).remembered.length, 1, 'the fact remembered');
        return [statements(world).length, world.h.relay!.counts().roundTrips - trips, moved(world, before)];
    };
    const unzoned = await remembering();
    assert.deepEqual(unzoned, [3, 6, [['completion', 1], ['turn', 1]]], 'remembering a fact: the same statements and masker calls as answering');
    assert.deepEqual(await remembering(540), unzoned, 'a zone east of UTC: the same cost');
    assert.deepEqual(await remembering(-480), unzoned, 'a zone west of UTC: the same cost');
});

// A turn's zone in its header (packages/seal, readEnvelope): one past UTC-12 or UTC+14, a fraction or no number refused 400 zone_invalid
// before any statement, no masker called, nothing written. @lesson -- red with the core's route answering the reader's refusal as any
// envelope's (problem.ts, refusedEnvelope): envelope_invalid.
// @lesson -- red with the vector's failure answered by its name alone, or the turn written before its search failed (turnRoute.ts): a spent quota is
// 500 internal, or a turn with no reply.
test('@lesson a turn whose vector\'s quota is spent, or its answer\'s model\'s, is 503 unavailable, its detail saying who renews it, nothing written; asked again once it is renewed, it is answered', WAITS, async (t) => {
    let spent = true;
    const quota = () => new ModelCallDeferred({ status: 429, code: 'insufficient_quota' });
    const world = await sealedWorld(t, { ner: ner(), embed: (masked) => (spent ? Promise.reject(quota()) : Promise.resolve(vectorOf(masked, EMBEDDING_DIMENSIONS))) });
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    const seen = async (want: 'rows' | 'answer') => {
        const { answer } = await world.chatted(session, conversationId, { text: QUESTION }, { want });
        return [answer.status, answer.body.code, answer.body.detail];
    };
    assert.deepEqual(await seen('rows'), [503, 'unavailable', QUOTA_SPENT], 'its vector\'s');
    spent = false;
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { defer: null } : undefined);
    assert.deepEqual(await seen('answer'), [503, 'unavailable', QUOTA_SPENT], 'its answer\'s model\'s');
    assert.deepEqual(await messages(world), []);
    world.model.script = null;
    assert.equal((await seen('rows'))[0], 200, 'the control: renewed, the turn is taken');
});

test('@lesson a turn\'s zone off its bounds, a fraction or no number is refused 400 zone_invalid before any statement, no masker called, nothing written', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const before = world.calls.turn;
    const [{ sid }] = await world.h.scratch.sql<Array<{ sid: string }>>`SELECT token_hash AS sid FROM core.authentication_sessions WHERE subject = ${SUBJECT} LIMIT 1`;
    const now = Math.floor(world.h.clock.now() / 1000);
    const replyKey = (await generateReplyKey()).publicJwk;
    world.h.log.clear();
    for (const zone of [841, -721, 540.5, '540', null]) {
        const idk = randomUUID();
        const envelope = sealByHand({ to: world.ingress, payload: { text: QUESTION }, header: {
            ...honestHeader({ ws: PROJECT, sp: [SPACE], sid, idk, now, op: 'chat' }), rpk: replyKey, conv: conversationId, csp: SPACE, msg: newMemoryId(), want: 'rows', zone,
        } });
        const reply = await world.post({ bearer: session.bearer, envelope, idempotencyKey: idk, target: turnTarget(conversationId), key: session.key });
        assert.deepEqual([reply.status, reply.body.code, (reply.outcome as { refusal?: string }).refusal], [400, 'zone_invalid', 'zone_invalid'], JSON.stringify(zone));
    }
    assert.deepEqual([statements(world).length, world.calls.turn - before], [0, 0], 'no statement, no masker called');
    assert.deepEqual(await messages(world), []);
    // The control: the same turn sealed with its zone within them.
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', zone: -720 })).answer.status, 200);
});

test('@lesson an envelope sealed for another conversation, another Space or another key is refused 400 before any statement, no masker called', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const before = world.calls.turn;
    const other = `conv_${'0'.repeat(24)}`;
    const elsewhere = await world.chatted(session, conversationId, { text: QUESTION }, { envelope: { conversation: { conv: other, csp: SPACE, msg: '1'.repeat(32), want: 'answer' } } });
    assert.deepEqual([elsewhere.answer.status, elsewhere.answer.body.code], [400, 'envelope_header_mismatch'], 'another conversation');
    const space = await world.chatted(session, conversationId, { text: QUESTION }, { envelope: { conversation: { conv: conversationId, csp: spaceIdOf('other'), msg: '1'.repeat(32), want: 'answer' } } });
    assert.deepEqual([space.answer.status, space.answer.body.code], [400, 'envelope_header_mismatch'], 'another Space');
    const key = await world.chatted(session, conversationId, { text: QUESTION }, { envelope: { idempotencyKey: randomUUID() } });
    assert.deepEqual([key.answer.status, key.answer.body.code], [400, 'idempotency_key_mismatch'], 'the envelope\'s key not the header\'s');
    assert.equal(world.calls.turn, before);
    assert.deepEqual(await messages(world), []);
});

test('@lesson the question the model reads is the turn as the thread keeps it: its values under the write\'s own tags, one namespace', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    const asked = await world.chatted(session, conversationId, { text: `Did ${PERSON_NAME} pay 1,200 EUR to Brackwater Moorings on 3 March 2025?` });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [turn] = await messages(world);
    assert.match(turn!.text, /\[AMOUNT_[0-9a-f]{16}_\d+\]/u, 'the control: a value of the turn\'s own namespace');
    assert.ok(world.model.attempts.at(-1)!.prompt.includes(`The question: ${turn!.text}`), world.model.attempts.at(-1)!.prompt);
});

test('@lesson a turn asked in clear is rendered by the masker under the turn\'s continuation, sealed for its reader beside the encrypted reply', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const before = world.calls.render;
    const asked = await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows', consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    assert.ok('rendered' in (asked.answer.body as Record<string, unknown>), 'its rendering beside the reply');
    assert.equal(world.calls.render - before, 1);
    assert.equal((asked.result!.presentation as { effective: string }).effective, 'app_encrypted.v1');
});

// @lesson -- red with a turn's write reading its Space under no lock or as live whatever its mark (services/core/src/repositories/
// maskedIngest.ts, writeTurn's `space`): a turn masked before its Space's deletion writes its thread into a Space marked deleted.
test('@lesson the deletion of the turn\'s Space through its route during the turn: marked after the turn\'s first statement, the write writes nothing and the turn reads it as none, 404', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    const admin = await world.h.signIn('owner', { use: 'admin' });
    let deleted: Awaited<ReturnType<typeof world.h.request>> | undefined;
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        deleted = await world.h.request('DELETE', `/v1/projects/${PROJECT}/spaces/${SPACE}`, { headers: { authorization: `Bearer ${admin.bearer}` } });
    };
    const refused = await world.chatted(session, conversationId, { text: QUESTION });
    assert.equal(deleted?.status, 204, JSON.stringify(deleted?.body));
    assert.deepEqual([refused.answer.status, refused.answer.body.code], [404, 'space_not_found'], JSON.stringify(refused.answer.body));
    assert.deepEqual(await messages(world), [], 'nothing written');
});
