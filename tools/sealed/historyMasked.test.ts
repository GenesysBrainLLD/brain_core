// A conversation's masked history on the real path (services/core/src/http/historyRoutes.ts, readMaskedHistory): a page ingested and
// committed; a conversation and its turns written through their routes; its history read again page by page, its request's proof over its
// query and the body's reply key, in ONE statement, no masker called, the page encrypted by the core for that key and opened by the
// client's own package. Who reads it: its author alone. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chatWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { CREDENTIAL_LIMITS } from '../../services/core/src/http/credentialLimits.ts';
import { RELEASED_NOTE } from '../../services/core/src/http/turnRoute.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const PERSON_NAME = 'Wendeline Okkerby';
const PAGE = `${PERSON_NAME} paid the harbour fee of 1,200 EUR to Brackwater Moorings on 3 March 2025.`;
const QUESTION = `What did ${PERSON_NAME} pay to Brackwater Moorings?`;
const ner = () => nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] });

type MessageRow = { position: number; role: string; speaker: string | null; text: string; answer: Record<string, unknown> | null; written_at: string };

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

/** The direct answer the chat model's double gives, every call, the facts given remembered, each said as written. */
const answering = (world: SealedWorld, text: string, remember: ReadonlyArray<{ readonly fact: string; readonly said: string }> = []) => {
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten(text, [1], remember.map((f) => ({ fact: f.fact, said: [f.said] })))) } : undefined);
};

/** The thread's messages as its rows keep them, by their place, each its write's instant as a page writes it. */
const thread = async (world: SealedWorld): Promise<MessageRow[]> => [...await world.h.scratch.sql<MessageRow[]>`
    SELECT position, role, speaker, text, answer, pg_catalog.to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS written_at
    FROM core.conversation_messages ORDER BY position`];

/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

/** A message as a page shows it, of its row: a turn's speaker, an answer's member and what its turn remembered, a turn of rows's memory. */
const shown = (row: MessageRow) => {
    const kept = (row.answer ?? {}) as { member?: unknown; memory?: unknown };
    return {
        position: row.position, role: row.role, ...(row.speaker === null ? {} : { speaker: row.speaker }), writtenAt: row.written_at, text: row.text,
        ...(kept.member === undefined ? {} : { answer: kept.member }), ...(kept.memory === undefined ? {} : { memory: kept.memory }),
    };
};

// @lesson -- red with the page read by offset or past its limit, its cursor another than its last message's place, a message's member left
// out or one of another row's, or read in a statement of its own beside the credential's (services/core/src/http/historyRoutes.ts;
// services/core/src/repositories/conversationTurns.ts, historyColumns): a page skips or repeats a message, or the read costs a statement more.
test('@lesson a conversation\'s masked history read page by page: each message by its place, its role, a turn\'s speaker, when it was written, its text masked as the thread keeps it, an answer\'s member and what its turn remembered; its cursor its last message\'s place, none at the end; one statement and two round trips, no masker call, the page encrypted for the body\'s reply key', WAITS, async (t) => {
    const { world, session, worker, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION })).answer.status, 200);
    answering(world, 'Kept.', [{ fact: 'The harbour fee is paid every March.', said: 'the harbour fee is paid every March' }]);
    assert.equal((await world.chatted(session, conversationId, { text: 'Remember that the harbour fee is paid every March.' })).answer.status, 200);
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION }, { want: 'rows' })).answer.status, 200);
    await worker.settled();
    const kept = await thread(world);
    assert.deepEqual(kept.map((r) => [r.position, r.role]), [[1, 'turn'], [2, 'answer'], [3, 'turn'], [4, 'answer'], [5, 'turn']], 'the control: five messages');
    const calls = { ...world.calls };
    const pages = [];
    let cursor: string | undefined;
    do {
        world.h.log.clear();
        const trips = world.h.relay!.counts().roundTrips;
        const read = await world.maskedHistory(session, conversationId, { limit: 2, ...(cursor === undefined ? {} : { cursor }) });
        assert.equal(read.status, 200, JSON.stringify(read.body));
        assert.deepEqual([statements(world).length, world.h.relay!.counts().roundTrips - trips], [1, 2], 'one statement, the credential\'s, its page in it');
        assert.equal(read.outcome?.rows, read.page!.data.length);
        pages.push(read.page!);
        cursor = read.page!.nextCursor ?? undefined;
    } while (cursor !== undefined && pages.length < 4); // four pages at the most: a cursor read as none would page for ever
    assert.deepEqual(pages.map((p) => [p.data.map((m) => m.position), p.nextCursor]), [[[1, 2], '2'], [[3, 4], '4'], [[5], null]], 'by place, its cursor its last message\'s');
    assert.deepEqual(pages.flatMap((p) => p.data), kept.map(shown), 'each message as its thread keeps it');
    const remembered = (pages[1]!.data[1]!.memory as { remembered: Array<{ text: string }> }).remembered;
    assert.deepEqual(remembered.map((r) => r.text), ['The harbour fee is paid every March.'], 'what its turn remembered, on its answer');
    assert.deepEqual(Object.keys(pages[2]!.data[0]!.memory as object).sort(), ['offered', 'remembered'], 'a turn of rows\'s own memory');
    assert.ok(!JSON.stringify(pages).includes(PERSON_NAME), 'masked');
    assert.deepEqual(world.calls, calls, 'no masker call');
    const whole = await world.maskedHistory(session, conversationId);
    assert.deepEqual([whole.page!.data.length, whole.page!.nextCursor], [5, null], 'unsaid, a page of 25 at the most: the whole thread');
});

// @lesson -- red with the page held to no reader in SQL, or the route answering another's conversation (historyRoutes.ts; conversationTurns.ts,
// mineOf): a member reads another member's thread, or tells it from one of no one by its answer.
test('@lesson a conversation is its author\'s: another member reads it as none, 404 conversation_not_found, as she reads a conversation of no one; nothing of it in her answer', WAITS, async (t) => {
    const { world, session, conversationId, person, amount } = await withThePage(t);
    answering(world, `${person} paid ${amount}.`);
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION })).answer.status, 200);
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const another = await world.signIn('another');
    for (const conversation of [conversationId, `conv_${'0'.repeat(24)}`]) {
        const read = await world.maskedHistory(another, conversation);
        assert.deepEqual([read.status, read.body.code, read.page], [404, 'conversation_not_found', null], conversation);
    }
    const hers = await world.maskedHistory(session, conversationId);
    assert.deepEqual([hers.status, hers.page!.data.length], [200, 2], 'the control: its author reads it');
});

// @lesson -- red with the gate on the conversation's Space skipped, or a key's operation not held to history (historyRoutes.ts,
// conversationRoutes.ts, readRefusal): a reader who lost the Space, or a key given no history, reads the thread.
test('@lesson who reads a history: its author while she reads its Space, a member who lost it reads none of it; a key with its operation history, of the namespace that wrote it, one without it refused operation_not_permitted', WAITS, async (t) => {
    const { world, person, amount } = await withThePage(t);
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const member = await world.signIn('another');
    const hers = await world.conversation(member);
    answering(world, `${person} paid ${amount}.`);
    assert.equal((await world.chatted(member, hers, { text: QUESTION })).answer.status, 200);
    assert.equal((await world.maskedHistory(member, hers)).page!.data.length, 2, 'the control: she reads it while a member');
    await world.h.scratch.sql`UPDATE core.cluster_members SET deleted_at = pg_catalog.now(), deleted_by = 'owner' WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} AND subject = 'another'`;
    const lost = await world.maskedHistory(member, hers);
    assert.deepEqual([lost.status, lost.body.code, lost.page], [403, 'not_a_member', null]);
    assert.ok(!JSON.stringify(lost.body).includes(person), 'nothing of the thread');
    const keyed = await world.issueKey({ operations: ['search', 'chat', 'history'] });
    const its = await world.conversation(keyed);
    answering(world, `${person} paid ${amount}.`);
    assert.equal((await world.chatted(keyed, its, { text: QUESTION })).answer.status, 200);
    const read = await world.maskedHistory(keyed, its);
    assert.deepEqual([read.status, read.page!.data.map((m) => [m.role, m.speaker ?? null])], [200, [['turn', 'agent'], ['answer', null]]], 'a key reads its app\'s');
    const sister = await world.issueKey({ operations: ['history'] });
    assert.deepEqual((await world.maskedHistory(sister, its)).page!.data.length, 2, 'another key of the app, its namespace the same');
    const narrow = await world.issueKey({ operations: ['search', 'chat'] });
    const refused = await world.maskedHistory(narrow, its);
    assert.deepEqual([refused.status, refused.body.code], [403, 'operation_not_permitted']);
});

// @lesson -- red with a cursor no page wrote read as a place (historyRoutes.ts, isHistoryCursor): a client's arithmetic pages the thread.
test('@lesson a cursor no page wrote is refused 400 invalid_request, issue invalid_cursor, before any statement', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    for (const cursor of ['0', '01', '-1', '2147483648', 'two', '1.5']) {
        world.h.log.clear();
        const read = await world.maskedHistory(session, conversationId, { cursor });
        assert.deepEqual([read.status, read.body.code, (read.body.issues as Array<{ code: string }>)[0]!.code], [400, 'invalid_request', 'invalid_cursor'], cursor);
        assert.equal(statements(world).length, 0, `${cursor}: before any statement`);
    }
    assert.equal((await world.maskedHistory(session, conversationId, { cursor: '2147483647' })).status, 200, 'the last place a thread holds');
});

// @lesson -- red with a released answer's member in a masked page (historyRoutes.ts, pageMessage): its candidates read beside a note whose
// answer no masked page opens, and a page in clear would expect a released place of one the levels shut.
test('@lesson a released answer is its thread\'s note alone in a masked page: no member, nothing it was answered, which goes to its reader sealed; what its turn remembered beside it', WAITS, async (t) => {
    const org = 'Halvercombe Lettings';
    const written = 'TEST-quillwort-7f3e';
    const release = releaseDouble(() => ({ answer: directWritten(`${org} signed it, ${written}.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: org, category: 'organization' }, { surface: PERSON_NAME, category: 'person' }] }), release });
    const session = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    assert.equal((await world.ingest(session, `${org} signed the lease of the boathouse with ${PERSON_NAME} on 3 March 2025.`)).status, 202);
    await (await world.worker(t)).ended(3);
    const conversationId = await world.conversation(session);
    world.model.script = () => undefined;
    const mark = { clear: [org], pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify([org]), 'utf8')) };
    const turn = await world.chatted(session, conversationId, { text: 'Who signed the lease of the boathouse?', ...mark }, { consent: 'clear' });
    assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
    assert.ok(JSON.stringify(turn.rendered).includes(written), 'the control: its reply rendered what was released');
    const read = await world.maskedHistory(session, conversationId);
    const [, answer] = read.page!.data;
    assert.deepEqual([answer!.role, answer!.text, Object.hasOwn(answer!, 'answer')], ['answer', RELEASED_NOTE, false], 'its note alone');
    assert.deepEqual(answer!.memory, turn.result!.memory, 'what its turn remembered, as its reply said it');
    assert.ok(![org, written].some((word) => JSON.stringify(read.page).includes(word)), 'nothing released');
});

// @lesson -- red with the credential's use, the body's reply key, the end user it names or the reader's burst not held (historyRoutes.ts;
// conversationRoutes.ts, conversationCaller): an administrator's session reads a thread, a page is encrypted for no key a client holds, an
// end user is named where no key is, or a reader pages past her burst.
test('@lesson the masked history refuses an administrator\'s session 403 data_session_required at its one statement, a reply key not of its form 400 reply_key_invalid before any statement, an end user beside a session or of no form 400, and a reader past her burst 429 rate_limited before any statement', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: ner(), limits: { ...CREDENTIAL_LIMITS, search: { burst: 2, perSecond: 1 / 60 } } });
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    const admin = await world.h.signIn(SUBJECT, { use: 'admin' });
    world.h.log.clear();
    const refused = await world.maskedHistory(admin, conversationId);
    assert.deepEqual([refused.status, refused.body.code, statements(world).length], [403, 'data_session_required', 1], 'an administrator\'s session');
    const target = `/v1/projects/${PROJECT}/spaces/${SPACE}/conversations/${conversationId}/history/masked`;
    world.h.log.clear();
    const offForm = await world.proven(session.bearer, target, { replyKey: { kty: 'EC', crv: 'P-256', x: 'AA', y: 'AA' } });
    assert.deepEqual([offForm.status, (JSON.parse(offForm.text) as { code: string }).code, statements(world).length], [400, 'reply_key_invalid', 0], 'a reply key not of its form');
    const headed = await world.maskedHistory(session, conversationId, { endUser: 'TEST-end-user' });
    assert.deepEqual([headed.status, (headed.body.issues as Array<{ code: string }>)[0]!.code], [400, 'end_user_of_a_key'], 'an end user named beside a session');
    const keyed = await world.issueKey({ operations: ['search', 'chat', 'history'] });
    const malformed = await world.maskedHistory(keyed, conversationId, { endUser: 'TEST end user' });
    assert.deepEqual([malformed.status, (malformed.body.issues as Array<{ code: string }>)[0]!.code], [400, 'malformed_end_user'], 'an end user of no form');
    assert.equal((await world.maskedHistory(session, conversationId)).status, 200, 'the control: the second read of her burst');
    world.h.log.clear();
    const past = await world.maskedHistory(session, conversationId);
    assert.deepEqual([past.status, past.body.code, statements(world).length], [429, 'rate_limited', 0], 'past her burst');
});
