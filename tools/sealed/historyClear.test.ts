// A conversation's history in clear on the real path (services/core/src/http/turnRoute.ts, createHistoryRoute): a page ingested and
// committed; a conversation and its turns written through their routes, masked by the masker's real server; its history asked under a
// history's envelope, its page read in the sealed read's first statement, what its messages name read again in ONE statement with the
// levels and the audit line, and ONE reply.render under the envelope, as a turn asked again renders; opened by the client's own package.
// Invented names only.

import { test, type TestContext } from 'node:test';
import { heldWaitsReach } from '../../services/core/src/repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { callWritten, chatWritten, directWritten, releaseWritten, valuesWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { envelopeProof, generateReplyKey, type KeyHeld } from '../../packages/client/src/index.ts';
import type { HistoryRenderRequest, KeptReleased } from '../../packages/masker-wire/src/index.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { RELEASED_NOTE } from '../../services/core/src/http/turnRoute.ts';
import { ORIGIN, rows } from '../../services/core/src/http/testing/harness.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RECORD, stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { ANSWER_K } from '../../services/core/src/repositories/passageSearch.ts';
import { erasePerson } from '../../services/core/src/repositories/storeErasure.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { resealFamilyDictionary } from '../../services/masker/src/codec/gbc1.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, type SealedWorld } from './testing/world.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';

const WAITS = { timeout: 120_000 };
const PERSON_NAME = 'Wendeline Okkerby';
const ORG = 'Halvercombe Lettings';
const PAGE = `${PERSON_NAME} paid the harbour fee of 1,200 EUR to Brackwater Moorings on 3 March 2025.`;
const QUESTION = `What did ${PERSON_NAME} pay to Brackwater Moorings?`;
/** What the release's model writes beside the name, which the core must never read either. */
const WRITTEN = 'TEST-quillwort-7f3e';
const ner = () => nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] });
const markOf = (names: readonly string[]) => ({ clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) });

type Valued = { readonly tag: string; readonly value?: string; readonly reason?: string };

/** A world with the page ingested and its version's three stages committed, a member's session, and a conversation of hers. */
async function withThePage(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    return { world, session, worker, conversationId: await world.conversation(session), person: tag('PERSON'), amount: tag('AMOUNT') };
}

/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

/** The audit lines of a history served in clear, their counts. */
const historyLines = async (world: SealedWorld) => [...await world.h.scratch.sql<Array<{ path: string; counts: string }>>`
    SELECT target_doc_path AS path, after_state AS counts FROM core.audit_logs WHERE action = 'served_in_clear' AND target_collection = 'history' ORDER BY occurred_at`];

/** A message's values by its tags. */
const valuesOf = (message: Record<string, unknown>) => new Map(((message.values ?? []) as Valued[]).map((v) => [v.tag, v.value ?? v.reason]));

/** A turn's reply rendered in clear: its answer's values by their tags. */
const answerValues = (rendered: unknown) => new Map((((rendered as { answer?: { values?: Valued[] } }).answer?.values) ?? []).map((v) => [v.tag, v.value ?? v.reason]));

/** The model's answer to every question that holds an amount: the page's person and that amount, resting on the first row. */
const amountAnswering = (world: SealedWorld, person: string, amount: string) => {
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const own = /The question: [^\n]*?(\[AMOUNT_[0-9a-f]{16}_\d+\])/u.exec(attempt.prompt)![1]!;
        return { text: JSON.stringify(chatWritten(`${person} paid ${own} to the harbour, as ${amount} says.`, [1])) };
    };
};

/**
 * A world with a page of payments of hers and a table of berths another member wrote and published to the Space, each section's records
 * written by the stages' model, a member's session and a conversation of hers.
 */
async function withTheTable(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn();
    const paragraphs = Array.from({ length: ANSWER_K }, (_, i) => `${PERSON_NAME} paid Brackwater Moorings the harbour fee of week ${i + 1}.`).join('\n\n');
    assert.equal((await world.ingest(session, paragraphs)).status, 202);
    assert.equal((await world.ingest(await world.signIn('another'), 'Berth | Charge\nB1 | 300 EUR\nB2 | 450 EUR', { publishToSpace: true })).status, 202);
    const transport = providerDouble((sent: Attempt) => (sent.caller.startsWith(RECORDS_CALLER)
        ? { text: JSON.stringify({ records: [{ ...STAGE_RECORD, statement: 'The berth B1 was let for 300 EUR.', passage: Number(/<passage ordinal="(\d+)"/u.exec(sent.prompt)?.[1] ?? 1) }], passages: [] }) }
        : stageAnswer(sent.caller)));
    const worker = await world.worker(t, { models: { transport, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.ended(6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const [table] = await world.h.scratch.sql<Array<{ document_id: string; text: string }>>`SELECT document_id, text FROM core.passages WHERE is_table`;
    const amount = (text: string) => /\[AMOUNT_[0-9a-f]{16}_\d+\]/u.exec(text)![0];
    return { world, session, conversationId: await world.conversation(session), table: table!.document_id, lineAmount: amount(table!.text.split('\n')[1]!) };
}

/** A world whose names' families are released, the release's model answering with the organization's name, a page that names it committed. */
async function withTheRelease(t: TestContext) {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: PERSON_NAME, category: 'person' }] }), release });
    const session = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    assert.equal((await world.ingest(session, `${ORG} signed the lease of the boathouse with ${PERSON_NAME} on 3 March 2025.`)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const conversationId = await world.conversation(session);
    world.model.script = () => undefined;
    const turn = await world.chatted(session, conversationId, { text: 'Who signed the lease of the boathouse?', ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
    assert.ok(JSON.stringify(turn.rendered).includes(WRITTEN), 'the control: its reply rendered what was released');
    return { world, session, worker, conversationId, person: /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0] };
}

/** Whether a history's answer and what its client rendered hold any of `words`. */
const holds = (read: { readonly answer: unknown; readonly page: unknown; readonly rendered: unknown }, words: readonly string[]) => {
    const text = JSON.stringify([read.answer, read.page, read.rendered]);
    return words.some((word) => text.includes(word));
};

// @lesson -- red with a history in clear read as a second path beside a turn asked again's, or its turn's values rendered from no writing
// (turnRoute.ts, createHistoryRoute; storeReads.ts, readAnswerMaterial's own): a turn's amount not held, an answer's person not held, or the
// read costing a statement or a call more than a turn asked again's in clear.
test('@lesson a conversation\'s history in clear: each message\'s values beside its tags, a turn\'s from its own write, an answer\'s from the row it rests on and its turn\'s write; two statements, the page in the first, one reply.render, its audit line naming the history', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    amountAnswering(world, person, amount);
    const asked = `Did ${PERSON_NAME} pay 1,200 EUR to Brackwater Moorings?`;
    assert.equal((await world.chatted(session, conversationId, { text: asked })).answer.status, 200);
    const calls = { ...world.calls };
    world.h.log.clear();
    const trips = world.h.relay!.counts().roundTrips;
    const read = await world.history(session, conversationId);
    assert.equal(read.answer.status, 200, JSON.stringify(read.answer.body));
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.deepEqual([statements(world).length, world.h.relay!.counts().roundTrips - trips], [2, 4], 'the page in the first statement, what it names in a second');
    assert.deepEqual([world.calls.render - calls.render, world.calls.turnFingerprint - calls.turnFingerprint], [1, 0], 'one rendering, nothing masked');
    const [turn, answer] = read.rendered!.data;
    assert.equal(valuesOf(turn!).get(person), PERSON_NAME, 'the turn\'s name, from its own write');
    assert.ok([...valuesOf(turn!).values()].includes('1,200 EUR'), JSON.stringify(turn));
    assert.equal(valuesOf(answer!).get(person), PERSON_NAME, 'the answer\'s name, from the row it rests on');
    assert.equal(valuesOf(answer!).get(amount), '1,200 EUR', 'the row\'s amount');
    assert.ok([...valuesOf(answer!).entries()].filter(([tag]) => tag !== amount && tag.startsWith('[AMOUNT_')).every(([, value]) => value === '1,200 EUR'), 'the turn\'s own amount');
    assert.deepEqual((await historyLines(world)).map((l) => l.counts), ['rows 2 writings 3 results 0'], 'its audit line, the page\'s messages its rows');
    assert.ok(!JSON.stringify(read.page).includes(PERSON_NAME), 'the page masked, the values beside it the masker\'s alone');
});

// @lesson -- red with a page in clear read from the thread's first message whatever its cursor or past its size, or an answer's turn read
// on its page alone (services/core/src/repositories/conversationTurns.ts, historyColumns' turnNamespace): an answer whose turn ends the
// page before renders its turn's own amount not_held, or a page repeats a message.
test('@lesson a conversation\'s history in clear page by page: each page its size from its cursor, two statements, one reply.render and one audit line each; each answer rendered as its turn\'s reply first rendered it, one whose turn ends the page before as well', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    amountAnswering(world, person, amount);
    const firsts = [];
    for (const asked of [`Did ${PERSON_NAME} pay 1,200 EUR to Brackwater Moorings?`, `Was 1,200 EUR the fee ${PERSON_NAME} paid?`]) {
        const turn = await world.chatted(session, conversationId, { text: asked }, { consent: 'clear' });
        assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
        firsts.push(answerValues(turn.rendered));
    }
    assert.ok(firsts.every((values) => [...values.values()].filter((v) => v === '1,200 EUR').length >= 1), 'the control: each reply rendered its amounts');
    const pages = [];
    let cursor: string | undefined;
    do {
        world.h.log.clear();
        const renders = world.calls.render;
        const read = await world.history(session, conversationId, { limit: 3, ...(cursor === undefined ? {} : { cursor }) });
        assert.equal(read.answer.status, 200, JSON.stringify(read.answer.body));
        assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
        assert.deepEqual([statements(world).length, world.calls.render - renders], [2, 1], 'each page: two statements, one rendering');
        pages.push(read.rendered!);
        cursor = read.rendered!.nextCursor ?? undefined;
    } while (cursor !== undefined && pages.length < 4); // four pages at the most: a cursor read as none would page for ever
    assert.deepEqual(pages.map((p) => [p.data.map((m) => m.position), p.nextCursor]), [[[1, 2, 3], '3'], [[4], null]], 'by place, its cursor its last message\'s');
    const answered = pages.flatMap((p) => p.data).filter((m) => m.role === 'answer');
    assert.deepEqual(answered.map((m) => valuesOf(m)), firsts, 'each answer as its turn\'s reply first rendered it');
    const turns = pages.flatMap((p) => p.data).filter((m) => m.role === 'turn');
    assert.deepEqual(turns.map((m) => [...valuesOf(m).values()].filter((v) => v === '1,200 EUR').length), [1, 1], 'each turn by its own write, one whose answer is on the page after as well');
    assert.deepEqual((await historyLines(world)).map((l) => /^rows \d+/u.exec(l.counts)![0]), ['rows 3', 'rows 1'], 'an audit line each page, its messages its rows');
});

// @lesson -- red with a history in clear handing no result its answer's handles name, or one whose computation read rows its reader reads
// no longer (services/core/src/http/turnRoute.ts, historyAnswer; storeReads.ts, readAnswerMaterial): a computation its answer cites renders
// not_held, or renders a sum over a table she reads no more.
test('@lesson an agent\'s answer citing a computation over a table\'s lines renders its result in its history in clear as its reply first did, from the result its thread kept; once its reader reads the table no longer, not_held', WAITS, async (t) => {
    const { world, session, conversationId, table, lineAmount } = await withTheTable(t);
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('not stated', [], [], [], 'unknown')) };
        step += 1;
        if (step === 1) return { text: JSON.stringify(callWritten('records', { type: 'table_line', where: { doc: table } })) };
        if (step === 2) return { text: JSON.stringify(callWritten('private', { op: 'sum', values: [lineAmount, lineAmount] })) };
        const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt)?.[0] ?? '';
        return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: `The berth B1 was let twice, ${handle} in all.`, rows: [{ document: table, table: 1, line: 2 }], from: 'memory', remember: [], forget: [] } }) };
    };
    const first = await world.chatted(session, conversationId, { text: QUESTION }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    const handle = (first.result!.answer as { handles: string[] }).handles[0]!;
    assert.equal(answerValues(first.rendered).get(handle), '600 EUR', 'the control: the result rendered first');
    const read = await world.history(session, conversationId);
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.equal(valuesOf(read.rendered!.data[1]!).get(handle), '600 EUR', 'the result its thread kept');
    // The table's publication withdrawn: its reader reads its lines no longer.
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${table}`;
    const after = await world.history(session, conversationId);
    assert.equal(valuesOf(after.rendered!.data[1]!).get(handle), 'not_held', JSON.stringify(after.rendered));
});

// @lesson -- red with an answer's names read of its sources whatever its reader reads now (turnRoute.ts, historyNames; storeReads.ts,
// readAnswerMaterial under the read rule): a name of another member's page renders once its publication is withdrawn.
test('@lesson a history in clear renders a name only from a source its reader reads now: an answer resting on another member\'s page renders its name not_held once that page\'s publication is withdrawn, her own turn\'s words as she wrote them', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn();
    assert.equal((await world.ingest(await world.signIn('another'), PAGE, { publishToSpace: true })).status, 202);
    await (await world.worker(t)).ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ document_id: string; text: string }>>`SELECT document_id, text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    const [person, amount] = [tag('PERSON'), tag('AMOUNT')];
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${person} paid ${amount}.`, [1])) } : undefined);
    const turn = await world.chatted(session, conversationId, { text: 'Who paid the harbour fee to Brackwater Moorings?' }, { consent: 'clear' });
    assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
    const before = await world.history(session, conversationId);
    assert.equal(valuesOf(before.rendered!.data[1]!).get(person), PERSON_NAME, 'the control: her name, of the page she reads');
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${passage!.document_id}`;
    const after = await world.history(session, conversationId);
    assert.ok(after.rendered !== null, `the client opened it: ${after.refused}`);
    assert.equal(valuesOf(after.rendered!.data[1]!).get(person), 'not_held', 'a page she reads no longer');
    assert.ok([...valuesOf(after.rendered!.data[0]!).values()].includes('Brackwater Moorings'), 'her own turn\'s words');
    assert.ok(!holds(after, [PERSON_NAME]), 'her name nowhere');
});

// @lesson -- red with a released answer in a history in clear opened whatever the levels say now, or not opened at its own place
// (turnRoute.ts, createHistoryRoute's opens, releasedOpens; services/masker/src/calls/replyRender.ts, historyRender's released places): its
// names in clear once the project forbids their family's clear or releases it to a model no more, or what was released lost to its asker.
test('@lesson a marked turn\'s released answer in its history in clear is opened at its own place where the levels read again let out and release every family its release showed, else presented masked, its note alone; the history asked masked opens none, in one statement and no masker call', WAITS, async (t) => {
    const { world, session, conversationId } = await withTheRelease(t);
    const read = await world.history(session, conversationId);
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.equal(read.rendered!.data.length, 2);
    assert.ok(JSON.stringify(read.rendered!.data[1]).includes(WRITTEN) && JSON.stringify(read.rendered!.data[1]).includes(ORG), 'opened at its own place');
    assert.ok(!JSON.stringify(read.rendered!.data[0]).includes(WRITTEN), 'at its own place alone');
    // A core that hands its released place without what its thread kept: refused as the masker reads its body, nothing relayed.
    world.hooks.beforeHistoryRender = (request) => ({ ...request, rendering: { ...request.rendering, messages: request.rendering.messages.map((m) => ('kept' in m ? { answer: m.answer, writings: m.writings, handles: m.handles } : m)) } });
    const unkept = await world.history(session, conversationId);
    assert.deepEqual([unkept.answer.status >= 500, unkept.page, (unkept.answer.outcome as Record<string, unknown>).refusal], [true, null, 'masker_unavailable'], JSON.stringify(unkept.answer.outcome));
    world.hooks.beforeHistoryRender = undefined;
    for (const [why, column] of [['its clear forbidden', 'clear_policy'], ['its release switched off', 'release_policy']] as const) {
        const [was] = await world.h.scratch.sql.unsafe<Array<{ level: string }>>(`SELECT ${column} AS level FROM core.exit_switches WHERE project_id = $1 AND family = 'ORGANIZATION'`, [PROJECT]);
        assert.ok(was !== undefined, 'the control: the switch\'s row');
        await world.h.scratch.sql.unsafe(`UPDATE core.exit_switches SET ${column} = 'forbidden' WHERE project_id = $1 AND family = 'ORGANIZATION'`, [PROJECT]);
        const shut = await world.history(session, conversationId);
        assert.equal(shut.answer.status, 200, JSON.stringify(shut.answer.body));
        assert.ok(shut.rendered !== null, `${why}: the client opened it: ${shut.refused}`);
        assert.deepEqual([shut.page!.data[1]!.text, Object.hasOwn(shut.page!.data[1]!, 'answer')], [RELEASED_NOTE, false], `${why}: its note alone`);
        assert.ok(!holds(shut, [WRITTEN, ORG]), why);
        await world.h.scratch.sql.unsafe(`UPDATE core.exit_switches SET ${column} = $2 WHERE project_id = $1 AND family = 'ORGANIZATION'`, [PROJECT, was.level]);
    }
    world.h.log.clear();
    const renders = world.calls.render;
    const masked = await world.history(session, conversationId, { consent: 'masked' });
    assert.equal(masked.answer.status, 200, JSON.stringify(masked.answer.body));
    assert.deepEqual([statements(world).length, world.calls.render - renders], [1, 0], 'masked: its first statement alone, no masker call');
    assert.deepEqual([masked.page!.data[1]!.text, Object.hasOwn(masked.page!.data[1]!, 'answer')], [RELEASED_NOTE, false], 'masked: its note alone');
    assert.ok(!holds(masked, [WRITTEN, ORG]), 'masked');
});

// @lesson -- red with a released answer a person's erasure took opened as if its thread kept it (turnRoute.ts, createHistoryRoute's opens),
// or kept where it rested on a write that named her (storeErasure.ts, erasePersonRows' walk): the history fails where its thread keeps no
// answer, renders what was released, or presents its released note.
test('@lesson a marked turn\'s released answer resting on a write that named a person is retired by her erasure: its history in clear presents its retired note alone, what was released nowhere', WAITS, async (t) => {
    const { world, session, conversationId, person } = await withTheRelease(t);
    const report = await erasePerson(world.h.scratch.db, { projectId: PROJECT, tags: [person], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('nothing in clear'); });
    const [kept] = await world.h.scratch.sql<Array<{ released: Uint8Array | null; text: string }>>`SELECT released, text FROM core.conversation_messages WHERE role = 'answer'`;
    assert.ok(report.rewritten.messages > 0 && kept!.released === null && kept!.text === RETIRED_NOTES.erased, 'the control: her erasure retired the answer its thread kept');
    const read = await world.history(session, conversationId);
    assert.equal(read.answer.status, 200, JSON.stringify(read.answer.body));
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.deepEqual([read.page!.data[1]!.text, Object.hasOwn(read.page!.data[1]!, 'answer')], [RETIRED_NOTES.erased, false], 'its retired note alone');
    assert.ok(!holds(read, [WRITTEN]), 'what was released nowhere');
});

// @lesson -- red with a history in clear answered for a reader other than its conversation's author, or its envelope's conversation not
// held to its path (sealedRead.ts, the conversation's members; turnRoute.ts, createHistoryRoute): another member reads a thread, one who
// lost its Space reads it, or an envelope sealed for one conversation reads another.
test('@lesson who reads a history in clear: its author; another member reads it as none, 404 at its first statement; a member who lost its Space 403 not_a_member; an administrator\'s session 403 data_session_required at its first statement; an envelope sealed for another conversation or another Space 400 before any statement; none calls the masker', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    amountAnswering(world, person, amount);
    assert.equal((await world.chatted(session, conversationId, { text: `Did ${PERSON_NAME} pay 1,200 EUR?` })).answer.status, 200);
    const renders = world.calls.render;
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const another = await world.signIn('another');
    const refusal = async (read: Promise<{ readonly answer: { readonly status: number; readonly body: { readonly code?: string } }; readonly page: unknown }>) => {
        world.h.log.clear();
        const { answer, page } = await read;
        assert.equal(page, null);
        return [answer.status, answer.body.code, statements(world).length];
    };
    assert.deepEqual(await refusal(world.history(another, conversationId)), [404, 'conversation_not_found', 1], 'another member\'s');
    const admin = await world.h.signIn(SUBJECT, { use: 'admin' });
    assert.deepEqual(await refusal(world.history(admin, conversationId)), [403, 'data_session_required', 1], 'an administrator\'s session');
    const other = `conv_${'0'.repeat(24)}`;
    assert.deepEqual(await refusal(world.history(session, conversationId, { envelope: { conversation: { conv: other, csp: SPACE } } })), [400, 'envelope_header_mismatch', 0], 'another conversation');
    assert.deepEqual(await refusal(world.history(session, conversationId, { envelope: { conversation: { conv: conversationId, csp: spaceIdOf('other') } } })), [400, 'envelope_header_mismatch', 0], 'another Space');
    const hers = await world.conversation(another);
    assert.equal((await world.chatted(another, hers, { text: `Did ${PERSON_NAME} pay 1,200 EUR?` })).answer.status, 200);
    assert.equal((await world.history(another, hers)).rendered!.data.length, 2, 'the control: she reads her own while a member');
    await world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = pg_catalog.now(), deleted_by = 'owner' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} AND subject = 'another'`;
    const renderedBefore = world.calls.render;
    assert.deepEqual(await refusal(world.history(another, hers)), [403, 'not_a_member', 1], 'a member who lost its Space');
    assert.deepEqual([world.calls.render - renderedBefore, (await world.history(session, conversationId)).rendered!.data.length], [0, 2], 'none calls the masker; the control: its author reads it');
    assert.equal(world.calls.render - renders, 2, 'the masker called for the two reads its authors made alone');
});

// @lesson -- red with the masker rendering a history's page as the core hands it whatever it holds (services/masker/src/server/readers.ts,
// historyRenderedOf; replyRender.ts, historyRender; envelope/admission.ts, admitHistory): it signs a page holding a value a core wrote
// there, renders a message by another's rendering, or seals the values for a key, a conversation or a consent the envelope does not bind.
test('@lesson the masker renders a history\'s page as the core found it alone, for the key and the conversation its envelope binds, asked in clear: a core that hands it an envelope of another Space\'s conversation or one asked masked, a message holding values, values at the page\'s top, a rendering of another length than the page, an answer\'s rendering at a turn\'s place, or another reply key, is refused, nothing relayed, the request\'s audit line named on the route\'s line; the control rendered', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    amountAnswering(world, person, amount);
    assert.equal((await world.chatted(session, conversationId, { text: `Did ${PERSON_NAME} pay 1,200 EUR?` })).answer.status, 200);
    const written = 'TEST Ravel Quintavalle';
    const pairs = [{ tag: person, value: written }];
    type Page = { readonly data: ReadonlyArray<Record<string, unknown>> };
    const changed = (result: string, change: (page: Page) => unknown) => JSON.stringify(change(JSON.parse(result) as Page));
    const other = (await generateReplyKey()).publicJwk as HistoryRenderRequest['replyKey'];
    // Envelopes a client sealed and proved by hand, which the core's entry never lets through: the masker reads its own header all the same.
    const sealedBy = async (over: Record<string, unknown>) => {
        const envelope = await world.seal(session.bearer, {}, {
            operation: 'history', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'clear' }, conversation: { conv: conversationId, csp: SPACE }, ...over,
        });
        const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: `/v1/projects/${PROJECT}/spaces/${SPACE}/conversations/${conversationId}/history` });
        return (r: HistoryRenderRequest): HistoryRenderRequest => ({ ...r, envelope, proof });
    };
    const [elsewhere, maskedAsked] = [await sealedBy({ conversation: { conv: conversationId, csp: spaceIdOf('other') } }), await sealedBy({ consent: { mode: 'masked' } })];
    const cases: ReadonlyArray<readonly [string, (request: HistoryRenderRequest) => HistoryRenderRequest, string | null]> = [
        ['an envelope whose conversation\'s Space is not its own', elsewhere, 'scope_mismatch'],
        ['an envelope asked masked', maskedAsked, 'capability_scope_mismatch'],
        ['a message holding values', (r) => ({ ...r, result: changed(r.result, (page) => ({ ...page, data: page.data.map((m) => ({ ...m, values: pairs })) })) }), null],
        ['values at the page\'s top', (r) => ({ ...r, result: changed(r.result, (page) => ({ ...page, values: pairs })) }), null],
        ['a rendering of another length', (r) => ({ ...r, rendering: { ...r.rendering, messages: r.rendering.messages.slice(0, 1) } }), null],
        ['an answer\'s rendering at a turn\'s place', (r) => ({ ...r, rendering: { ...r.rendering, messages: [r.rendering.messages[1]!, r.rendering.messages[1]!] } }), null],
        ['another reply key', (r) => ({ ...r, replyKey: other }), 'reply_key_mismatch'],
    ];
    for (const [what, change, code] of cases) {
        world.hooks.beforeHistoryRender = change;
        const renders = world.calls.render;
        const lines = (await historyLines(world)).length;
        const read = await world.history(session, conversationId);
        assert.ok(read.answer.status >= 500 && read.page === null && !JSON.stringify(read.answer.body).includes(written), `${what}: ${read.answer.status} ${JSON.stringify(read.answer.body)}`);
        const outcome = read.answer.outcome as Record<string, unknown>;
        assert.deepEqual([world.calls.render - renders, code === null ? outcome.refusal : outcome.maskerRefusal, typeof outcome.released], [1, code ?? 'masker_unavailable', 'string'], `${what}: ${JSON.stringify(outcome)}`);
        assert.equal((await historyLines(world)).length - lines, 1, `${what}: the line released before the rendering`);
    }
    world.hooks.beforeHistoryRender = undefined;
    const control = await world.history(session, conversationId);
    assert.ok(control.rendered !== null && valuesOf(control.rendered.data[1]!).get(person) === PERSON_NAME, `the control: ${JSON.stringify(control.answer.body)}`);
});

// @lesson -- red with an answer's rows handed on of any version its page's answers saw (turnRoute.ts, historyAnswer's versions): an answer
// renders its row's values from a text it never read, the version a later answer of its page read.
test('@lesson a history in clear renders an answer\'s row of the version it read alone: its page written again since, the row\'s name not_held, while a later answer of the same page resting on the new version renders it, as a turn asked again reads each', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const own = await world.ingest(session, PAGE);
    assert.equal(own.status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    const conversationId = await world.conversation(session);
    // Its answer names the person and the amount its first row writes, of the version its search found.
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const row = /^\[1\] document [^\n]*$/mu.exec(attempt.prompt)![0];
        return { text: JSON.stringify(chatWritten(`${/\[PERSON_[0-9a-f]{16}\]/u.exec(row)![0]} paid ${/\[AMOUNT_[0-9a-f]{16}_\d+\]/u.exec(row)![0]}.`, [1])) };
    };
    const turn = await world.chatted(session, conversationId, { text: 'Who paid the harbour fee to Brackwater Moorings?' }, { consent: 'clear' });
    assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
    assert.equal(valuesOf((await world.history(session, conversationId)).rendered!.data[1]!).get(tag('PERSON')), PERSON_NAME, 'the control: the row of the version it read');
    assert.equal((await world.ingest(session, `${PAGE} Paid in full.`, { memoryId: own.memoryId })).status, 202);
    await worker.ended(6);
    const [{ version }] = await world.h.scratch.sql<Array<{ version: number }>>`SELECT version FROM core.documents`;
    assert.equal(version, 2, 'the control: her page written again');
    const again = await world.chatted(session, conversationId, { text: 'And who paid it in full?' }, { consent: 'clear' });
    assert.equal(again.answer.status, 200, JSON.stringify([again.answer.body, again.answer.outcome]));
    const after = await world.history(session, conversationId);
    assert.ok(after.rendered !== null, `the client opened it: ${after.refused}`);
    assert.deepEqual([valuesOf(after.rendered!.data[1]!).get(tag('PERSON')), valuesOf(after.rendered!.data[3]!).get(tag('PERSON'))], ['not_held', PERSON_NAME],
        'the first answer\'s row of a version past the one it read, the second\'s of the version it read');
});

// @lesson -- red with a card's evidence read whatever its version (turnRoute.ts, historyAnswer's cards; storeReads.ts, readAnswerMaterial's
// cardRows): an answer of a page holds a card through its row's text of a version a later answer of the page read, which it never did.
test('@lesson a history in clear holds a card an answer names to its own rows at the version it read: its page written again since with the card, the first answer\'s card not held as its first reply rendered it, a later answer of the same page resting on the new version holding it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const own = await world.ingest(session, PAGE);
    assert.equal(own.status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const card = '[CARD_*1111]';
    const conversationId = await world.conversation(session);
    // Each answer rests on its first row and writes the card, whichever version its row is of.
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${person} paid with ${card}.`, [1])) } : undefined);
    const first = await world.chatted(session, conversationId, { text: 'Did I pay the harbour fee with the card 4111 1111 1111 1111?' }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.equal(answerValues(first.rendered).get(card), 'not_held', 'the control: its row of the version it read holds no card');
    assert.equal((await world.ingest(session, `${PAGE} Paid with the card 4111 1111 1111 1111.`, { memoryId: own.memoryId })).status, 202);
    await worker.ended(6);
    const second = await world.chatted(session, conversationId, { text: 'And did I pay it in full with the card 4111 1111 1111 1111?' }, { consent: 'clear' });
    assert.equal(second.answer.status, 200, JSON.stringify([second.answer.body, second.answer.outcome]));
    assert.equal(answerValues(second.rendered).get(card), '**** 1111', 'the control: its row of the new version holds the card');
    const read = await world.history(session, conversationId);
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.deepEqual([valuesOf(read.rendered!.data[1]!).get(card), valuesOf(read.rendered!.data[3]!).get(card)], ['not_held', '**** 1111'], 'each as its first reply rendered it');
});

// @lesson -- red with an answer's cards held to the rows its turn's reply showed not read, or to every row of its page (turnRoute.ts,
// historyNames' shown, historyAnswer's cards): a card its first reply rendered not held, or one it did not rendered.
test('@lesson a history in clear renders a card an answer names as its first reply did: held by a row its turn\'s reply showed, though it rests on another; not held where no row of its own holds it, though a row of another answer\'s on its page does', WAITS, async (t) => {
    const { world, session, worker, conversationId, person } = await withThePage(t);
    const card = '[CARD_*1111]';
    // Its answer rests on the row that holds no card, and writes the card its question or its rows name.
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const rowsOf = [...attempt.prompt.matchAll(/^\[(\d+)\] document [^\n]*$/gmu)];
        const plain = rowsOf.find((m) => !m[0].includes(card)) ?? rowsOf[0]!;
        return { text: JSON.stringify(chatWritten(`${person} paid with ${card}.`, [Number(plain[1])])) };
    };
    const first = await world.chatted(session, conversationId, { text: 'Did I pay the harbour fee with the card 4111 1111 1111 1111?' }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.equal(answerValues(first.rendered).get(card), 'not_held', 'the control: no row of its own holds the card');
    assert.equal((await world.ingest(session, `${PERSON_NAME} paid Brackwater Moorings with the card 4111 1111 1111 1111.`)).status, 202);
    await worker.ended(6);
    const second = await world.chatted(session, conversationId, { text: `How did ${PERSON_NAME} pay Brackwater Moorings?` }, { consent: 'clear' });
    assert.equal(second.answer.status, 200, JSON.stringify([second.answer.body, second.answer.outcome]));
    assert.equal(answerValues(second.rendered).get(card), '**** 1111', 'the control: a row its reply showed holds it');
    const read = await world.history(session, conversationId);
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.deepEqual([valuesOf(read.rendered!.data[1]!).get(card), valuesOf(read.rendered!.data[3]!).get(card)], ['not_held', '**** 1111'], 'each as its first reply rendered it');
});

// @lesson -- red with the levels its second statement reads again ignored (turnRoute.ts, createHistoryRoute's narrowedPolicy over the
// material's policy): a released answer's family switched off between the page's statement and the one that reads the levels again, opened.
test('@lesson a history in clear opens a released answer by the levels its second statement reads: its family switched off once its page was read, before the statement that reads them again, its note alone, nothing of it in clear', WAITS, async (t) => {
    const { world, session, conversationId } = await withTheRelease(t);
    // Its second statement writes its audit line, and takes its snapshot once it holds its locks: held behind the audit's table, its page read.
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const barrier = world.h.scratch.sql.begin(async (tx) => {
        await tx`LOCK TABLE core.audit_logs IN SHARE MODE`;
        taken();
        await released;
    });
    await reachedBy(held, barrier, 'the barrier on the audit\'s table');
    const before = world.h.log.statements().length;
    const reading = world.history(session, conversationId);
    // Its first statement, which reads its page, logged; then a statement waiting behind the audit's table, its second's, which writes the
    // audit line and takes its snapshot once it holds its locks: the levels narrowed between the two.
    const page = (s: string) => s.includes('conversation_messages');
    await world.h.log.until((statements) => statements.slice(before).some(page));
    await heldWaitsReach(t, world.h.scratch.sql, world.h.scratch.name, 1, 'its second statement, behind the audit\'s table', reading);
    const pageRead = world.h.log.statements().slice(before).filter(page).length;
    await world.h.scratch.sql`UPDATE core.exit_switches SET release_policy = 'forbidden' WHERE project_id = ${PROJECT} AND family = 'ORGANIZATION'`;
    release();
    await barrier;
    const read = await reading;
    assert.equal(pageRead, 1, 'the control: its page read before the levels narrowed, its second statement behind the barrier');
    assert.equal(read.answer.status, 200, JSON.stringify([read.answer.body, read.answer.outcome]));
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.deepEqual([read.page!.data[1]!.text, Object.hasOwn(read.page!.data[1]!, 'answer')], [RELEASED_NOTE, false], 'its note alone');
    assert.ok(!holds(read, [WRITTEN, ORG]), 'nothing of it in clear');
});

// @lesson -- red with a released answer's wraps read of the epochs its page's writings name alone (turnRoute.ts, createHistoryRoute's
// `wraps`): its turn's write moved to a later epoch than the answer was kept under, the page fails where its reader should open it.
test('@lesson a history in clear opens a released answer kept under an epoch its turn\'s write has since left, its dictionary moved to the next by the codec as a rekey moves it: the wraps of both epochs handed, the answer opened', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }] }), release });
    const session = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    assert.equal((await world.ingest(session, `${ORG} signed the lease of the boathouse.`)).status, 202);
    await (await world.worker(t)).ended(3);
    const conversationId = await world.conversation(session);
    await world.rotate();
    const kept = world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');
    const turn = await world.chatted(session, conversationId, { text: 'Who signed the lease of the boathouse?', ...markOf([ORG]) }, { consent: 'clear' });
    assert.ok(turn.answer.status === 200 && JSON.stringify(turn.rendered).includes(WRITTEN), 'the control: released, kept under the epoch then current');
    const current = await world.rotate();
    const next = world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');
    try {
        await world.h.scratch.sql.begin(async (q) => {
            const parts = await q<Array<{ ns: string; memory_id: string; piece: number; ciphertext: Uint8Array }>>`
                SELECT d.ns, d.memory_id, d.piece, d.ciphertext FROM core.family_tier3_dictionaries d JOIN core.conversation_messages m ON d.project_id = m.project_id AND d.ns = m.tier3_ns
                WHERE m.conversation_id = ${conversationId} AND m.role = 'turn' ORDER BY d.piece`;
            assert.ok(parts.length > 0, 'the control: its turn\'s dictionary');
            const moved = resealFamilyDictionary(kept, next, current, { workspace: PROJECT, space: SPACE, family: parts[0]!.memory_id, namespace: parts[0]!.ns },
                parts.map((p) => p.ciphertext), randomBytes);
            for (const [i, p] of parts.entries()) await q`UPDATE core.family_tier3_dictionaries SET ciphertext = ${Buffer.from(moved[i]!)} WHERE project_id = ${PROJECT} AND ns = ${p.ns} AND piece = ${p.piece}`;
        });
    } finally {
        kept.fill(0);
        next.fill(0);
    }
    const read = await world.history(session, conversationId, { limit: 1, cursor: '1' });
    assert.equal(read.answer.status, 200, JSON.stringify([read.answer.body, read.answer.outcome]));
    assert.ok(read.rendered !== null && JSON.stringify(read.rendered).includes(WRITTEN), `opened: ${read.refused}`);
});

// @lesson -- red with a kept answer opened past its binding (services/masker/src/calls/replyRender.ts, keptTail; services/masker/src/codec/
// gbc1.ts, kind 7): a core that hands a page or a turn asked again another row's block under this row's ids, another conversation's, its
// owner said otherwise or a family more, or one no level releases, has it opened, as a turn asked again another row's block with its ids;
// or a legitimate reread under a new session refused. At a page a row's ids are the core's word.
test('@lesson a released answer its thread kept opens only as it was bound: a core that hands a page, or a turn asked again, another row\'s block under this row\'s ids, another conversation\'s, its owner said otherwise or a family more is refused by the masker, nothing relayed, as a page one whose family its levels no longer release and a turn asked again another row\'s block with its own ids; read again in a new session, it opens', WAITS, async (t) => {
    const { world, session, worker, conversationId } = await withTheRelease(t);
    const again = 'Who signed the lease of the boathouse, again?';
    const second = await world.chatted(session, conversationId, { text: again, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(second.answer.status, 200, JSON.stringify([second.answer.body, second.answer.outcome]));
    const other = await world.conversation(session);
    assert.equal((await world.chatted(session, other, { text: again, ...markOf([ORG]) }, { consent: 'clear' })).answer.status, 200);
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat', 'history'] });
    assert.equal((await world.ingest(key, `${ORG} signed the lease of the boathouse.`)).status, 202);
    await worker.ended(6);
    const apps = await world.conversation(key);
    assert.equal((await world.chatted(key, apps, { text: again, ...markOf([ORG]) }, { consent: 'clear' })).answer.status, 200);
    // What each page hands the masker of its released answers, as the core composes it.
    const keptIn = async (asker: { readonly bearer: string; readonly key: KeyHeld }, id: string) => {
        let kept: KeptReleased[] = [];
        world.hooks.onHistoryRendered = (request) => { kept = request.rendering.messages.flatMap((m) => ('kept' in m && m.kept !== undefined ? [m.kept] : [])); };
        const read = await world.history(asker, id);
        world.hooks.onHistoryRendered = undefined;
        assert.ok(read.rendered !== null && JSON.stringify(read.rendered).includes(WRITTEN), `the control: the page opens its released answers: ${read.refused}`);
        return kept;
    };
    const [first, own] = await keptIn(session, conversationId);
    const [hers] = await keptIn(session, other);
    const [app] = await keptIn(key, apps);
    assert.ok(first !== undefined && own !== undefined && hers !== undefined && app !== undefined, 'the control: each released answer handed');
    const refusal = (read: { readonly answer: { readonly status: number; readonly outcome?: unknown } }) => [read.answer.status >= 500,
        (read.answer.outcome as Record<string, unknown> | undefined)?.maskerRefusal];
    // Her page, its core handing her second released answer another block, or its levels no longer releasing its family.
    const page = async (change: (request: HistoryRenderRequest) => HistoryRenderRequest) => {
        world.hooks.beforeHistoryRender = change;
        const read = await world.history(session, conversationId);
        world.hooks.beforeHistoryRender = undefined;
        assert.equal(read.page, null, 'nothing relayed');
        return read;
    };
    const swapped = (swap: (kept: KeptReleased) => KeptReleased) => (request: HistoryRenderRequest) => ({
        ...request, rendering: { ...request.rendering, messages: request.rendering.messages.map((m) => ('kept' in m && m.kept?.answer === own.answer ? { ...m, kept: swap(m.kept) } : m)) },
    });
    for (const [what, swap] of [['another row\'s block under its own ids', (kept: KeptReleased) => ({ ...kept, blob: first.blob })], ['another conversation\'s', () => hers],
        ['another app\'s conversation\'s', () => app], ['another owner said', (kept: KeptReleased) => ({ ...kept, owner: app.owner })],
        ['a family more', (kept: KeptReleased) => ({ ...kept, families: [...kept.families, 'LOCATION' as const] })]] as const) {
        assert.deepEqual(refusal(await page(swapped(swap))), [true, 'material_unauthentic'], `a page: ${what}`);
    }
    const unreleased = await page((request) => ({ ...request, rendering: { ...request.rendering, policy: { ...request.rendering.policy, released: request.rendering.policy.released.filter((f) => f !== 'ORGANIZATION') } } }));
    assert.deepEqual(refusal(unreleased), [true, 'capability_scope_mismatch'], 'a page: its family released no more');
    // Her second turn asked again past its continuation's life, its core handing it another block.
    world.h.clock.advance(120_000);
    const replay = async (swap?: (kept: KeptReleased) => KeptReleased) => {
        world.hooks.beforeRender = swap === undefined ? undefined : (request) => ({ ...request, kept: swap(request.kept!) });
        const read = await world.chatted(session, conversationId, { text: again, ...markOf([ORG]) }, { consent: 'clear', message: second.message, idempotencyKey: second.idempotencyKey });
        world.hooks.beforeRender = undefined;
        return read;
    };
    const opened = await replay();
    assert.ok(opened.answer.status === 200 && JSON.stringify(opened.rendered).includes(WRITTEN), `the control: asked again, it opens: ${JSON.stringify(opened.answer.outcome)}`);
    for (const [what, swap] of [['another row\'s block under its own ids', (kept: KeptReleased) => ({ ...kept, blob: first.blob })], ['another row\'s block and ids', () => first],
        ['another row\'s block and ids under this turn\'s', (kept: KeptReleased) => ({ ...first, message: kept.message })], ['another conversation\'s', () => hers],
        ['another app\'s conversation\'s', () => app], ['another owner said', (kept: KeptReleased) => ({ ...kept, owner: app.owner })],
        ['a family more', (kept: KeptReleased) => ({ ...kept, families: [...kept.families, 'LOCATION' as const] })]] as const) {
        assert.deepEqual(refusal(await replay(swap)), [true, 'material_unauthentic'], `asked again: ${what}`);
    }
    // Read again in a new session of hers: it opens.
    const later = await world.signIn();
    const reread = await world.history(later, conversationId);
    assert.ok(reread.rendered !== null && JSON.stringify(reread.rendered).includes(WRITTEN), `a new session reads it again: ${reread.refused}`);
});

// @lesson -- red with a key's history refused where its chat is admitted (conversationRoutes.ts, readRefusal; sealedRead.ts), or any of its
// thread handed in clear where its reader reads none of its own rows (turnRoute.ts, createHistoryRoute's ownWords): a key of its app that
// reads the Space alone reads another key's words and released answer there, which the read rule never lets it read.
test('@lesson a key reads its app\'s conversations wherever its chat is admitted, in either cone: one with the Space in its read cone alone reads the thread masked, and in clear nothing of it whatever its cone\'s level -- its turns\' words not held, a released answer presented masked --, as the read rule reads none of its app\'s private rows there; its own conversation there alike; the app\'s key of the Space, a read cone elsewhere, the control', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: PERSON_NAME, category: 'person' }] }), release });
    await releaseNames(world.h.scratch, PROJECT);
    const keyed = (over: Parameters<SealedWorld['issueKey']>[0] = {}) => world.issueKey({ operations: ['ingest', 'search', 'chat', 'history'], ...over });
    const writer = await keyed({ readSpaceIds: [spaceIdOf('elsewhere')] });
    assert.equal((await world.ingest(writer, `${ORG} signed the lease of the boathouse with ${PERSON_NAME} on 3 March 2025.`)).status, 202);
    await (await world.worker(t)).ended(3);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [1])) } : undefined);
    const conversationId = await world.conversation(writer);
    const asked = `Did ${PERSON_NAME} sign the lease of the boathouse?`;
    const turn = await world.chatted(writer, conversationId, { text: asked, ...markOf([ORG]) }, { consent: 'clear' });
    assert.ok(turn.answer.status === 200 && JSON.stringify(turn.rendered).includes(WRITTEN), `the control: its reply released: ${JSON.stringify(turn.answer.outcome)}`);
    const clear = async (key: Awaited<ReturnType<typeof keyed>>, id: string) => {
        const read = await world.history(key, id);
        assert.ok(read.rendered !== null, `the client opened it: ${read.refused} ${JSON.stringify(read.answer.body)}`);
        return { words: [...valuesOf(read.rendered!.data[0]!).values()], read };
    };
    const own = await clear(writer, conversationId);
    assert.ok(own.words.includes(PERSON_NAME) && holds(own.read, [WRITTEN]), 'the control: the app\'s key of the Space reads its words and its released answer');
    for (const readClearPolicy of ['forbidden', 'on_request'] as const) {
        const reader = await keyed({ spaceIds: [spaceIdOf('elsewhere')], readSpaceIds: [SPACE], readClearPolicy });
        const masked = await world.maskedHistory(reader, conversationId);
        assert.deepEqual([masked.status, masked.page?.data.length], [200, 2], `${readClearPolicy}: the thread, masked`);
        const held = await clear(reader, conversationId);
        assert.ok(held.words.length > 0 && held.words.every((w) => w === 'not_held') && !holds(held.read, [PERSON_NAME, ORG, WRITTEN]),
            `${readClearPolicy}: nothing of it in clear: ${JSON.stringify(held.words)}`);
    }
    const reader = await keyed({ spaceIds: [spaceIdOf('elsewhere')], readSpaceIds: [SPACE] });
    const its = await world.conversation(reader);
    assert.equal((await world.chatted(reader, its, { text: asked })).answer.status, 200);
    const alike = await clear(reader, its);
    assert.deepEqual([(await world.maskedHistory(reader, its)).status, alike.words.length > 0 && alike.words.every((w) => w === 'not_held'), holds(alike.read, [PERSON_NAME])],
        [200, true, false], 'its own conversation there alike');
});

// @lesson -- red with a turn's thread shown in clear to its release where its reader reads it masked alone, or a step's copy of it, its own
// or the core's reply's (services/core/src/http/turnRoute.ts, threadOf's `inClear`; serve.ts, releaseAt's `keptMasked`; prompts.ts, the
// steps' part; services/masker/src/calls/completion.ts, placed; release.ts): a key of its app that reads the Space alone shown, in another
// key's turn or in a copy of it, the name its question marks, or tying a name through that turn.
test('@lesson a key with the Space in its read cone alone, its marked turn in its app\'s conversation released, at the direct answer or at its agent\'s last: its release\'s prompt shows the name its question marks there and nowhere in the thread, another key\'s turn as written, its tags in place; a name that turn alone holds ties nothing, its mark unused; the app\'s key of the Space, the control, shown both in the thread', WAITS, async (t) => {
    const third = 'Corvane Ashby';
    const answered = `${ORG} signed it, ${WRITTEN}.`;
    const release = releaseDouble((call) => ({
        answer: { ...(call.schema.name === 'chat_release_last_answer' ? releaseWritten(answered, []) : directWritten(answered, [])), remembers: false }, json: true,
    }));
    const world = await sealedWorld(t, {
        ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: PERSON_NAME, category: 'person' }, { surface: third, category: 'person' }] }), release,
    });
    await releaseNames(world.h.scratch, PROJECT);
    const keyed = (over: Parameters<SealedWorld['issueKey']>[0] = {}) => world.issueKey({ operations: ['ingest', 'search', 'chat', 'history'], ...over });
    const writer = await keyed({ readSpaceIds: [spaceIdOf('elsewhere')] });
    assert.equal((await world.ingest(writer, `${ORG} signed the lease of the boathouse with ${PERSON_NAME} on 3 March 2025.`)).status, 202);
    await (await world.worker(t)).ended(3);
    // Its agent's first step, where asked, copies its thread's first turn: into an answer of what it knows, which is sent back; as the name
    // of a tool none names; or as a key a search takes not -- the core's reply quoting it.
    let copying: 'answer' | 'tool' | 'key' | null = null;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('Noted.', [])) };
        if (attempt.purpose !== 'reason') return undefined;
        const line = /^Turn: (Did [^\n]*keeps the file\.)$/mu.exec(attempt.prompt)?.[1];
        const how = copying;
        if (how === null || line === undefined) return { text: JSON.stringify(valuesWritten()) };
        copying = null;
        return { text: JSON.stringify(how === 'answer' ? { tool: 'answer', call: null, answer: { text: `The conversation says: ${line}`, rows: [], from: 'knowledge', remember: [], forget: [] } }
            : how === 'tool' ? { tool: line, call: null, answer: null } : { tool: 'search', call: JSON.stringify({ query: 'the lease', [line]: 1 }), answer: null }) };
    };
    // An app's conversation whose first turn, its key of the Space's, names the organization and a third name no row holds.
    const threadOfTheApp = async () => {
        const id = await world.conversation(writer);
        const said = await world.chatted(writer, id, { text: `Did ${ORG} sign the lease of the boathouse? ${third} keeps the file.` });
        assert.equal(said.answer.status, 200, JSON.stringify(said.answer.body));
        return id;
    };
    // The thread its release's prompt shows, from its head to the question; a turn's prompt, or none where no name tied, and its marks unused.
    const threadIn = (prompt: string) => prompt.slice(prompt.indexOf('The conversation so far'), prompt.indexOf('The question: '));
    const ask = async (key: Awaited<ReturnType<typeof keyed>>, id: string, text: string, marks: readonly string[], want: 'answer' | 'reason' = 'answer') => {
        const before = release.calls.length;
        const turn = await world.chatted(key, id, { text, ...markOf(marks) }, { consent: 'clear', want });
        assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
        return { prompt: release.calls.length === before ? null : release.calls.at(-1)!.prompt, unused: (turn.result!.answer as { marksUnused?: number }).marksUnused };
    };
    const tags = (text: string) => text.match(/\[(?:ORGANIZATION|PERSON)_[0-9a-f]{16}\]/gu) ?? [];
    const reader = await keyed({ spaceIds: [spaceIdOf('elsewhere')], readSpaceIds: [SPACE], readClearPolicy: 'on_request' });
    const its = await threadOfTheApp();
    for (const want of ['answer', 'reason'] as const) {
        const masked = await ask(reader, its, `What did ${ORG} sign?`, [ORG], want);
        assert.ok(masked.prompt !== null && masked.prompt.includes(`The question: What did ${ORG} sign?`), `the control, ${want}: its question ties the name, released`);
        const kept = threadIn(masked.prompt);
        assert.ok(!kept.includes(ORG) && !kept.includes(third) && tags(kept).length >= 2, `${want}: the thread as written, its tags in place: ${kept}`);
    }
    copying = 'answer';
    const copied = await ask(reader, its, `What did ${ORG} sign?`, [ORG], 'reason');
    const copy = /The conversation says: [^\n]*/u.exec(copied.prompt ?? '')?.[0] ?? '';
    assert.ok(copying === null && copied.prompt !== null && copied.prompt.includes(`The question: What did ${ORG} sign?`), 'the control: its step copied the thread, released');
    assert.ok(copy !== '' && !copy.includes(ORG) && !copy.includes(third) && tags(copy).length >= 2, `a step's copy of the thread as written, its tags in place: ${copy}`);
    const stepsIn = (prompt: string) => prompt.slice(prompt.indexOf('The steps so far:'), prompt.indexOf('This is your last answer'));
    for (const how of ['tool', 'key'] as const) {
        const fresh = await threadOfTheApp();
        copying = how;
        const quoted = await ask(reader, fresh, `What did ${ORG} sign?`, [ORG], 'reason');
        const steps = stepsIn(quoted.prompt ?? '');
        assert.ok(copying === null && steps.includes('Its reply') && steps.includes('keeps the file'), `the control, ${how}: the core's reply quotes its step: ${steps}`);
        assert.ok(!steps.includes(ORG) && !steps.includes(third), `${how}: its steps as written, the core's reply among them: ${steps}`);
    }
    const alone = await ask(reader, its, 'Who keeps the file?', [third]);
    assert.deepEqual([alone.prompt, alone.unused], [null, 1], 'a name the thread alone holds ties nothing');
    const ours = await threadOfTheApp();
    const shown = await ask(writer, ours, 'Who keeps the file?', [third]);
    assert.ok(shown.prompt !== null && threadIn(shown.prompt).includes(third), `the control: its thread ties the name and shows it: ${threadIn(shown.prompt ?? '')}`);
    const own = await ask(writer, ours, `What did ${ORG} sign?`, [ORG], 'reason');
    assert.ok(own.prompt !== null && threadIn(own.prompt).includes(ORG) && !tags(threadIn(own.prompt)).some((tag) => tag.startsWith('[ORGANIZATION_')),
        `the control: its thread shown the name its question marks: ${threadIn(own.prompt ?? '')}`);
});

// @lesson -- red with an answer of a page handed the writes of the page's other turns (turnRoute.ts, historyAnswer's pageOwn): a value an
// answer copied of an earlier turn renders where the page reads that turn's write, which neither its first reply nor a turn asked again renders.
test('@lesson an answer renders the same on any page: a value it copied of an earlier turn, held by no source of its own, not held whether that turn is on its page or not, as its first reply rendered it', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    let earlier = '';
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const asked = /The question: [^\n]*?(\[AMOUNT_[0-9a-f]{16}_\d+\])/u.exec(attempt.prompt)?.[1];
        if (asked !== undefined && earlier === '') earlier = asked;
        return { text: JSON.stringify(chatWritten(asked !== undefined ? `${person} paid ${amount}.` : `${person} paid ${earlier} before.`, [1])) };
    };
    assert.equal((await world.chatted(session, conversationId, { text: `Did ${PERSON_NAME} pay 1,200 EUR?` }, { consent: 'clear' })).answer.status, 200);
    const second = await world.chatted(session, conversationId, { text: `And what did ${PERSON_NAME} pay before?` }, { consent: 'clear' });
    assert.equal(second.answer.status, 200, JSON.stringify([second.answer.body, second.answer.outcome]));
    assert.ok(earlier !== '' && (second.result!.answer as { text: string }).text.includes(earlier), 'the control: the second answer copies the first turn\'s amount');
    assert.equal(answerValues(second.rendered).get(earlier), 'not_held', 'the control: its first reply held it to no source of its own');
    const whole = await world.history(session, conversationId);
    const alone = await world.history(session, conversationId, { cursor: '3' });
    const after = await world.history(session, conversationId, { cursor: '1' });
    assert.deepEqual([valuesOf(whole.rendered!.data[3]!).get(earlier), valuesOf(alone.rendered!.data[0]!).get(earlier), valuesOf(after.rendered!.data[2]!).get(earlier)],
        ['not_held', 'not_held', 'not_held'], 'on its page with that turn, alone, and on a page whose first answer\'s turn is that turn');
    assert.equal(valuesOf(whole.rendered!.data[0]!).get(earlier), '1,200 EUR', 'the control: the earlier turn renders its own');
});

// @lesson -- red with a turn of a history rendered by its page's other writings (services/masker/src/calls/replyRender.ts, historyRender's
// rows): a turn whose own write the core hands not takes its values of another turn's write that names the same.
test('@lesson the masker renders a turn of a history by its own write alone: one whose write the core hands not renders its names not held, though another turn of its page names the same by its own; the control rendered by its own', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    amountAnswering(world, person, amount);
    for (const text of [`Did ${PERSON_NAME} pay 1,200 EUR?`, `Did ${PERSON_NAME} pay 1,200 EUR in March?`]) {
        assert.equal((await world.chatted(session, conversationId, { text })).answer.status, 200);
    }
    const control = await world.history(session, conversationId);
    const [first, third] = [valuesOf(control.rendered!.data[0]!), valuesOf(control.rendered!.data[2]!)];
    const shared = [...first.keys()].filter((tag) => first.get(tag) === PERSON_NAME && third.get(tag) === PERSON_NAME);
    assert.equal(shared.length, 1, 'the control: both turns name her by one tag, each by its own write');
    // Its write handed not, the turn's row still its own: no answer's writings name it either, as the masker admits a rendering.
    world.hooks.beforeHistoryRender = (r) => {
        const gone = (r.rendering.messages[2] as { readonly text: string | null }).text;
        return { ...r, rendering: { ...r.rendering, writings: r.rendering.writings.filter((w) => w.namespace !== gone),
            messages: r.rendering.messages.map((m) => ('writings' in m ? { ...m, writings: m.writings.filter((ns) => ns !== gone) } : m)) } };
    };
    const read = await world.history(session, conversationId);
    world.hooks.beforeHistoryRender = undefined;
    assert.ok(read.rendered !== null, `the client opened it: ${read.refused}`);
    assert.deepEqual([valuesOf(read.rendered!.data[0]!).get(shared[0]!), valuesOf(read.rendered!.data[2]!).get(shared[0]!)], [PERSON_NAME, 'not_held']);
});
