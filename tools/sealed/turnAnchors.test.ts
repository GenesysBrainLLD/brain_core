// A partial name in a conversation, on the real path: each turn masked once by the
// masker's real server, its row keeping the lookup pairs of the persons it names; a later turn's masking handed the pairs of its
// conversation's last messages, so that a first name said after the full name earlier in the conversation takes that person's tag, in
// the thread and in the question its search reads. Another conversation's names, or one past its last messages, anchor nothing.
// Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CONVERSATION_ANCHORS, THREAD_MESSAGES, type TurnMaskRequest } from '../../packages/masker-wire/src/index.ts';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { THREAD_CHARACTERS } from '../../services/core/src/http/turnRoute.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { readTurnMask } from '../../services/masker/src/server/readers.ts';
import { sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const FULL = 'Maribel Quanstrom';
const ner = () => nerDouble({ names: [{ surface: FULL, category: 'person' }, { surface: 'Maribel', category: 'person' }, { surface: 'Brackwater Moorings', category: 'organization' }] });

type Row = { conversation_id: string; position: number; text: string; tags: string[]; mention_lookup: Array<{ key: string; anchor: string; component: string }> };
const rows = async (world: SealedWorld): Promise<Row[]> => [...await world.h.scratch.sql<Row[]>`
    SELECT conversation_id, position, text, tags, mention_lookup FROM core.conversation_messages WHERE role = 'turn' ORDER BY conversation_id, position`];
const personIn = (text: string) => /\[PERSON_[0-9a-f]{16}\]/u.exec(text)?.[0] ?? null;

async function withAConversation(t: TestContext) {
    const world = await sealedWorld(t, { ner: ner() });
    const session = await world.signIn();
    const turn = async (conversationId: string, text: string) =>
        assert.equal((await world.chatted(session, conversationId, { text }, { want: 'rows' })).answer.status, 200);
    return { world, session, turn, conversationId: await world.conversation(session) };
}

// @lesson -- red with a turn masked apart from its conversation (services/core/src/repositories/conversationTurns.ts, turnAnchors;
// services/core/src/http/turnRoute.ts, the turn's pairs): a first name said after the full name is a new person to the thread and the search.
test('@lesson a first name said after the full name earlier in its conversation takes that person\'s tag, in the thread and in the question its search reads; the full name\'s turn keeps its pairs, one a component, by its tag', WAITS, async (t) => {
    const { world, turn, conversationId } = await withAConversation(t);
    await turn(conversationId, `${FULL} extended the Corvane study with Brackwater Moorings.`);
    await turn(conversationId, 'What did Maribel decide?');
    const [said, asked] = await rows(world);
    const person = personIn(said!.text)!;
    assert.deepEqual(said!.mention_lookup.map((p) => [p.anchor, p.component]), [[person, 'first'], [person, 'surname']], 'the person\'s pairs alone, by its tag: no organization\'s');
    assert.equal(asked!.text, `What did ${person} decide?`, 'the first name takes its person\'s tag');
    assert.deepEqual([asked!.tags, asked!.mention_lookup], [[person], []], 'its tags hold the person; no pair of its own, no person of its own');
    assert.equal(world.embedded.at(-1), `What did ${person} decide?`, 'the question its search reads, the same tag');
    assert.ok(world.model.attempts.length === 0 && world.calls.turn === 2, 'the control: two turns of rows, one masking each');
    assert.deepEqual(await world.holding('Maribel'), [], 'no name in the core');
});

// @lesson -- red with the anchors read past the reader's conversation or its last messages (conversationTurns.ts, turnAnchors' statement):
// a name another conversation said, or one the model no longer reads, binds a first name the turn's own thread does not hold.
test('@lesson another conversation\'s full name anchors nothing, nor one past its conversation\'s last messages: the first name keeps a person of its own', WAITS, async (t) => {
    const { world, session, turn, conversationId } = await withAConversation(t);
    await turn(conversationId, `${FULL} extended the Corvane study.`);
    const other = await world.conversation(session);
    await turn(other, 'What did Maribel decide?');
    for (let n = 0; n < THREAD_MESSAGES; n++) await turn(conversationId, `A note, the ${n + 1}th.`);
    await turn(conversationId, 'What did Maribel decide?');
    const all = await rows(world);
    const person = personIn(all.find((r) => r.text.endsWith('extended the Corvane study.'))!.text)!;
    const firstNames = all.filter((r) => r.text.startsWith('What did ')).map((r) => personIn(r.text));
    assert.equal(firstNames.length, 2);
    assert.ok(firstNames.every((tag) => tag !== null && tag !== person), `${JSON.stringify(firstNames)} beside ${person}: each its own`);
    // The control: within its last messages, the same turn takes the person.
    await turn(conversationId, `${FULL} came back.`);
    await turn(conversationId, 'What did Maribel decide?');
    assert.equal(personIn((await rows(world)).filter((r) => r.conversation_id === conversationId).at(-1)!.text), person);
});

// @lesson -- red with an answered turn's partial name bound by a message its model no longer reads (services/core/src/http/turnRoute.ts,
// anchorsOf): a first name past the model's last characters takes a person its model, and a fact it remembers, cannot read.
test('@lesson a turn its model answers binds a first name to a person its model reads in its last messages, and to none past their characters; a turn of rows, by its last messages', WAITS, async (t) => {
    const { world, session } = await withAConversation(t);
    const said = { text: 'Noted.', rows: [], from: 'knowledge', remember: [], forget: [] };
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten(said.text, [], [], [], 'knowledge') : { tool: 'answer', call: null, answer: said }) });
    const asked = async (conversationId: string, text: string, want: 'answer' | 'rows' = 'answer') =>
        assert.equal((await world.chatted(session, conversationId, { text }, { want })).answer.status, 200);
    const thread = async (conversationId: string) => [...await world.h.scratch.sql<Array<{ role: string; text: string }>>`
        SELECT role, text FROM core.conversation_messages WHERE conversation_id = ${conversationId} ORDER BY position`];
    const near = await world.conversation(session);
    await asked(near, `${FULL} extended the Corvane study.`);
    await asked(near, 'What did Maribel decide?');
    const far = await world.conversation(session);
    await asked(far, `${FULL} extended the Corvane study.`);
    // A note as long as leaves the model's last characters room for it and its answer, and none for the answer before it.
    const answer = (await thread(far))[1]!.text.length;
    const long = THREAD_CHARACTERS - answer - Math.floor(answer / 2);
    await asked(far, `${`A note: ${'the study runs on. '.repeat(400)}`.slice(0, long - 1)}.`);
    await asked(far, 'What did Maribel decide?');
    await asked(far, 'What did Maribel decide?', 'rows');
    const [nears, fars] = [await thread(near), await thread(far)];
    const person = personIn(nears[0]!.text)!;
    assert.deepEqual([fars[1]!.text, fars[2]!.text.length, fars[3]!.text.length], [said.text, long, answer], 'the control: the full name past the model\'s characters');
    assert.equal(personIn(nears[2]!.text), person, 'within its model\'s last messages: bound');
    assert.ok(personIn(fars[4]!.text) !== null && personIn(fars[4]!.text) !== person, 'past them: a person of its own');
    assert.equal(personIn(fars[6]!.text), person, 'a turn of rows: its last messages\' pairs');
});

// @lesson -- red with a fact's names masked otherwise than its answer's (services/masker/src/calls/facts.ts, factOf, the request's sources
// and their forms): a fact of a person a partial name bound, its tag written as her first name alone, masked as a person of its own.
test('@lesson a fact the model remembers of a person a partial name bound is masked as her, by her fullest form, whatever turn named her last', WAITS, async (t) => {
    const { world, session } = await withAConversation(t);
    const conversationId = await world.conversation(session);
    let remember: Array<{ fact: string; said: string[]; replaces: null }> = [];
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? chatWritten('Noted.', [], [], [], 'knowledge')
        : { tool: 'answer', call: null, answer: { text: 'Noted.', rows: [], from: 'knowledge', remember, forget: [] } }) });
    const asked = async (text: string) => assert.equal((await world.chatted(session, conversationId, { text })).answer.status, 200);
    await asked(`${FULL} extended the Corvane study.`);
    await asked('What did Maribel decide?');
    const thread = await rows(world);
    const person = personIn(thread[0]!.text)!;
    assert.equal(personIn(thread[1]!.text), person, 'the control: the first name bound to her');
    // Her name as her earlier turns wrote it, what she decided as she says it now.
    remember = [{ fact: `${person} decided to quit the Corvane study.`, said: [person, 'decided to quit the Corvane study'], replaces: null }];
    await asked('Remember that she decided to quit the Corvane study.');
    const [last] = await world.h.scratch.sql<Array<{ answer: { memory: { remembered: Array<{ text: string }> } } }>>`
        SELECT answer FROM core.conversation_messages WHERE role = 'answer' ORDER BY position DESC LIMIT 1`;
    assert.deepEqual(last!.answer.memory.remembered.map((r) => r.text), [`${person} decided to quit the Corvane study.`]);
});

// @lesson -- red with a turn's anchors read loosely by the masker (services/masker/src/server/readers.ts, readTurnMask's `anchors`): a pair
// of another shape, one twice, or past its last messages' bound, binds a partial name on what no row of its conversation holds.
test('@lesson the masker reads a turn\'s anchors as the core sends them: each a pair\'s key and a person\'s id, of their grammar, each once, at most its last messages\' pairs', WAITS, async (t) => {
    const { world, turn, conversationId } = await withAConversation(t);
    await turn(conversationId, `${FULL} extended the Corvane study.`);
    let sent: TurnMaskRequest | null = null;
    world.hooks.beforeTurn = (request) => { sent = request; return request; };
    await turn(conversationId, 'What did Maribel decide?');
    const body = JSON.parse(JSON.stringify(sent)) as TurnMaskRequest;
    assert.equal(readTurnMask(body).anchors.length, 2, 'the control: the full name\'s two pairs, read as sent');
    const [pair] = body.anchors;
    for (const [what, anchors] of [['a key of no grammar', [{ ...pair!, key: 'ml1_x' }]], ['an id of no grammar', [{ ...pair!, id: 'PERSON_0' }]], ['a member beside', [{ ...pair!, component: 'first' }]],
        ['a pair twice', [pair!, pair!]], ['past the bound', Array.from({ length: MAX_CONVERSATION_ANCHORS + 1 }, (_, n) => ({ key: `ml1_${n.toString(16).padStart(64, '0')}`, id: pair!.id }))],
        ['none at all', undefined]] as const) {
        assert.throws(() => readTurnMask({ ...body, anchors } as never), what);
    }
});
