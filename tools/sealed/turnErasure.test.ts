// A chat's thread in a person's erasure (services/core/src/repositories/storeErasure.ts, messageAfter), on the real path: a page ingested
// and committed; a conversation whose turns name her, one answered masked and one released to its asker. Her erasure by her tags rewrites
// every turn that names her as a passage is rewritten, her handles and pairs out, and retires every answer resting on a write that named
// her, with its thread's later answers (derivedAnswers.ts); a turn's write stays named for its dictionary to be sealed again without her,
// and nothing of the thread holds her after it (holdsPerson); a fact that copies a value of hers loses it as its source does, whatever it
// names. Her erasure by her account takes the threads she wrote, with what they remembered. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { REDACTED } from '../../packages/gbtag/src/index.ts';
import { chatWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { erasePerson, holdsPerson } from '../../services/core/src/repositories/storeErasure.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { openFamilyDictionary } from '../../services/masker/src/codec/gbc1.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { accountErasure, confirmedErasure } from './testing/erasures.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, type SealedWorld } from './testing/world.ts';
import { standsWhole } from './testing/needles.ts';

const WAITS = { timeout: 120_000 };
const ORG = 'Halvercombe Lettings';
const PERSON_NAME = 'Wendeline Okkerby';
const SISTER = 'Ilse Varnholt';
const PAGE = `${ORG} signed the lease of the boathouse with ${PERSON_NAME} on 3 March 2025.`;
const markOf = (names: readonly string[]) => ({ clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) });

type Row = {
    position: number; role: string; text: string; entries: string[]; tags: string[]; erasure_keys: string[]; mention_lookup: Array<{ anchor: string }>; tier3_ns: string | null;
    answer: { member: Record<string, unknown> } | null; results: unknown; released: Uint8Array | null;
};
const thread = async (world: SealedWorld): Promise<Row[]> => [...await world.h.scratch.sql<Row[]>`
    SELECT position, role, text, entries, tags, erasure_keys, mention_lookup, tier3_ns, answer, results, released FROM core.conversation_messages ORDER BY position`];

/** Two turns that name her: the first answered masked, its answer naming her; the second marked, released, her tag among those its model was shown. */
async function aThreadNamingHer(t: TestContext) {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: PERSON_NAME, category: 'person' }] }), release });
    const session = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${person} signed the lease.`, [1])) } : undefined);
    assert.equal((await world.chatted(session, conversationId, { text: `What did ${PERSON_NAME} sign?` })).answer.status, 200);
    assert.equal((await world.chatted(session, conversationId, { text: 'Who signed the lease of the boathouse?', ...markOf([ORG]) }, { consent: 'clear' })).answer.status, 200);
    return { world, person };
}

const holds = (world: SealedWorld, tags: readonly string[], erasureKeys: readonly string[] = []) =>
    world.h.scratch.db.transaction((tx) => holdsPerson(tx, { projectId: PROJECT, tags, erasureKeys, pieceKeys: [] }));

// @lesson -- red with the thread left out of a person's erasure (services/core/src/repositories/storeErasure.ts, erasePersonRows' messages
// and holdsPerson): her tag stays in a turn and its handles after her erasure; or with an answer resting on a write that named her kept
// (derivedAnswers.ts, retireDerived), its member, its results and its released answer with it.
test('@lesson a person\'s erasure rewrites every turn of a thread that names her, its text, her handles and pairs out; retires every answer resting on a write that named her, with every later answer of its thread; names the turn\'s write to seal again; and leaves no message that holds her', WAITS, async (t) => {
    const { world, person } = await aThreadNamingHer(t);
    const before = await thread(world);
    assert.deepEqual(before.map((r) => [r.role, r.tags.includes(person)]), [['turn', true], ['answer', true], ['turn', false], ['answer', true]], 'the control: three name her');
    assert.ok(before[3]!.released !== null && before[0]!.mention_lookup.some((p) => p.anchor === person), 'the control: a released answer, her pairs');
    assert.equal(await holds(world, [person]), true, 'the control: the thread holds her');
    // The answer that names her keeps results, as one whose handles named a computation would.
    await world.h.scratch.sql`UPDATE core.conversation_messages SET results = ${JSON.stringify([{ handle: 'TEST' }])}::text::jsonb WHERE position = 2`;
    const report = await erasePerson(world.h.scratch.db, { projectId: PROJECT, tags: [person], erasureKeys: [], pieceKeys: [] },
        async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); });
    const after = await thread(world);
    assert.equal(report.rewritten.messages, 3);
    for (const [i, row] of after.entries()) {
        const named = before[i]!.tags.includes(person);
        const texts = JSON.stringify([row.text, row.answer, row.tags, row.mention_lookup]);
        assert.ok(!texts.includes(person), `${i}: her tag out of its texts, member, handles and pairs`);
        if (row.role === 'answer') {
            assert.deepEqual([row.text, row.entries, row.answer, row.results, row.released], [RETIRED_NOTES.erased, [], {}, null, null], `${i}: an answer resting on her turn's write, retired`);
            continue;
        }
        if (!named) { assert.deepEqual(row, before[i], `${i}: a turn that does not name her, as it was`); continue; }
        assert.equal(row.text, before[i]!.text.replaceAll(person, REDACTED), `${i}: [REDACTED] in her tag's place`);
        assert.deepEqual(row.entries, before[i]!.entries, `${i}: rewritten by her tag alone, its phrases' entries kept`);
    }
    assert.ok(report.writes.includes(before[0]!.tier3_ns!), 'the turn\'s write named, for its dictionary to be sealed again without her');
    assert.equal(await holds(world, [person]), false, 'nothing of the thread holds her');
});

// @lesson -- red with an answer's tags read off its text alone (services/core/src/http/turnRoute.ts, answerMessage; services/core/src/schema/
// conversations.ts, conversation_messages_tags_hold_chk): an answer that names her only in a fact it remembered keeps her tag after her erasure.
test('@lesson an answer that names her only in what it remembered is found by her erasure as one whose text names her: rewritten, and nothing of the thread holds her after it', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }, { surface: SISTER, category: 'person' }] }) });
    const session = await world.signIn();
    const sister = `[PERSON_${world.identityOfName('PERSON', SISTER)}]`;
    const conversationId = await world.conversation(session);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [], [{ fact: `${sister} rents the boathouse.`, said: [`${sister} rents the boathouse`] }])) } : undefined);
    const asked = await world.chatted(session, conversationId, { text: `${PERSON_NAME} told me her sister ${SISTER} rents the boathouse. Remember that.` });
    assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    const [, answer] = await thread(world);
    assert.ok(!answer!.text.includes(sister) && JSON.stringify(answer!.answer).includes(sister), 'the control: the answer names her in what it remembered alone');
    assert.ok(answer!.tags.includes(sister), 'its tags hold her');
    const report = await erasePerson(world.h.scratch.db, { projectId: PROJECT, tags: [sister], erasureKeys: [], pieceKeys: [] },
        async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); });
    assert.equal(report.rewritten.messages, 2);
    assert.ok(!JSON.stringify(await thread(world)).includes(sister), 'her tag out of every message');
    assert.equal(await holds(world, [sister]), false);
    // The bound itself: an answer whose member or memory names an identity its tags lack is no row.
    await assert.rejects(world.h.scratch.sql`UPDATE core.conversation_messages SET answer = ${JSON.stringify({ member: { text: 'Noted.' }, memory: { remembered: [{ text: sister }] } })}::text::jsonb
        WHERE role = 'answer'`, /conversation_messages_tags_hold_chk/u);
});

// @lesson -- red with a thread's message read by her tags alone (storeErasure.ts, the messages' statement and holdsPerson): a released
// answer that showed her name, found by its erasure key, keeps it sealed after her erasure.
test('@lesson a released answer found by the erasure key of a name it was shown is cleared by that name\'s erasure, the masker asked to rewrite its texts, and nothing holds the key after it', WAITS, async (t) => {
    const { world } = await aThreadNamingHer(t);
    const [released] = (await thread(world)).filter((r) => r.released !== null);
    const [key] = released!.erasure_keys;
    assert.ok(key !== undefined && await holds(world, [], [key]), 'the control: held by its key');
    // A turn that holds the name in clear, as a profile leaving names in clear would write it: its key among its own, its entries its text's.
    await world.h.scratch.sql`UPDATE core.conversation_messages SET erasure_keys = ARRAY[${key!}]::text[] WHERE position = 1`;
    const [turn] = (await thread(world)).filter((r) => r.position === 1);
    assert.ok(turn!.entries.length > 0, 'the control: a turn\'s entries');
    const asked: string[][] = [];
    const report = await erasePerson(world.h.scratch.db, { projectId: PROJECT, tags: [], erasureKeys: [key!], pieceKeys: [] },
        async (texts) => { asked.push(texts.map(({ text }) => text)); return texts.map(({ text }, i) => ({ text, pieceKeys: [], entries: [`entry ${i}`] })); });
    const rows = await thread(world);
    const [turnAfter, after] = [rows.find((r) => r.position === 1)!, rows.find((r) => r.position === 4)!];
    assert.deepEqual([report.rewritten.messages, after.released, after.erasure_keys, report.redacted.erasureKeys], [2, null, [], [key]]);
    assert.ok(asked.some((texts) => texts[0] === released!.text) && asked.some((texts) => texts[0] === turn!.text), 'the masker asked to rewrite their texts');
    assert.deepEqual([turnAfter.entries, turnAfter.erasure_keys, after.entries], [['entry 0'], [], []], 'a turn\'s text the masker rewrote: its entries those the masker answered; an answer keeps none');
    assert.equal(await holds(world, [], [key!]), false);
});

/** A turn's dictionary opened as the masker seals it, under the Space's epoch key: the test's own fixture alone. */
const dictionaryOf = async (world: SealedWorld, familyId: string) => {
    const [row] = await world.h.scratch.sql<Array<{ ns: string; hex: string[] }>>`
        SELECT ns, array_agg(encode(ciphertext, 'hex') ORDER BY piece) AS hex FROM core.family_tier3_dictionaries WHERE memory_id = ${familyId} GROUP BY ns`;
    const key = world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');
    try {
        return JSON.stringify(openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family: familyId, namespace: row!.ns }, row!.hex.map((h) => Buffer.from(h, 'hex'))));
    } finally {
        key.fill(0);
    }
};

// @lesson -- red with a turn's values left out of a person's erasure (services/core/src/http/turnRoute.ts, the turn's attribution;
// services/core/src/repositories/storeErasure.ts, messageValues; derivedAnswers.ts, retireDerived): her amount stays in the turn's dictionary
// sealed again, in its text, in an answer that cites it, or in the result computed of it; or another person's amount goes.
test('@lesson a person\'s erasure takes her values from the thread: her turn keeps no value of hers in its text or its dictionary sealed again, the answer to it and every later answer, which read it, retired, none of the results it computed nor a value it cites left; another person\'s value stays', WAITS, async (t) => {
    const [HERS, OTHERS] = ['Marlen Corvin', 'Ilse Varnholt'];
    const BORN = '4 May 1961';
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: HERS, category: 'person' }, { surface: OTHERS, category: 'person' }, { surface: BORN, category: 'dob' }] }) });
    const session = await world.signIn();
    const conversationId = await world.conversation(session);
    // The double, through its agent: twice the amount its question writes, its answer naming the result alone; asked of the first debt,
    // the first turn's amount by its tag, as the thread shows it.
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('not stated', [], [], [], 'knowledge')) };
        const answer = (text: string) => ({ text: JSON.stringify({ tool: 'answer', call: null, answer: { text, rows: [], from: 'knowledge', remember: [], forget: [] } }) });
        const amount = /\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/u.exec(/The question: ([^\n]*)/u.exec(attempt.prompt)?.[1] ?? '')?.[0];
        if (amount === undefined) return answer(`The first is ${/Turn: [^\n]*?(\[AMOUNT_[0-9a-f]{16}_[0-9]+\])/u.exec(attempt.prompt)?.[1] ?? 'none'}.`);
        // Its own step's result, which its prompt writes past its question: the thread's earlier answers stand before it.
        const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt.slice(attempt.prompt.indexOf('The question: ')))?.[0];
        if (handle === undefined) return { text: JSON.stringify({ tool: 'private', call: JSON.stringify({ op: 'sum', values: [amount, amount] }), answer: null }) };
        return answer(`Twice is ${handle}.`);
    };
    const hers = await world.chatted(session, conversationId, { text: `${HERS}, born ${BORN}, owes 127.48 EUR for the kiln. What is twice that?` });
    const others = await world.chatted(session, conversationId, { text: `${OTHERS} owes 88.10 EUR for the glaze. What is twice that?` });
    const later = await world.chatted(session, conversationId, { text: 'And the first debt?' });
    assert.deepEqual([hers.answer.status, others.answer.status, later.answer.status], [200, 200, 200]);
    const before = await thread(world);
    const amount = /\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/u.exec(before[0]!.text)![0];
    const born = /\[DOB_[0-9a-f]{16}_[0-9]+\]/u.exec(before[0]!.text)![0];
    const her = `[PERSON_${world.identityOfName('PERSON', HERS)}]`;
    const attribution = async () => (await world.h.scratch.sql<Array<{ value_subjects: unknown }>>`SELECT value_subjects FROM core.conversation_messages WHERE position = 1`)[0]!.value_subjects;
    assert.deepEqual(await attribution(), { [born]: [her] }, 'her turn keeps whose value its write marked a person\'s is, as a page does');
    assert.deepEqual([before[1]!.tags, before[5]!.tags, before[5]!.text], [[], [], `The first is ${amount}.`], 'the controls: the answers name no one, the last cites her amount');
    assert.ok(before[1]!.results !== null && before[3]!.results !== null, 'the controls: both answers keep a result');
    assert.ok(standsWhole(await dictionaryOf(world, hers.message), '127.48') && standsWhole(await dictionaryOf(world, others.message), '88.10'), 'the controls: both values sealed');
    const { runner } = await confirmedErasure(t, world, [world.identityOfName('PERSON', HERS)]);
    assert.equal(await runner.pass(), 1);
    const after = await thread(world);
    assert.ok(!after[0]!.text.includes(amount) && !after[0]!.text.includes(born), 'her values out of her turn\'s text');
    assert.deepEqual(await attribution(), {}, 'and out of its attribution');
    assert.deepEqual([after[1]!.results, after[1]!.released], [null, null], 'the results the answer to her turn computed, cleared');
    assert.deepEqual([after[1]!.text, after[3]!.text, after[5]!.text], [RETIRED_NOTES.erased, RETIRED_NOTES.erased, RETIRED_NOTES.erased], 'the answer to her turn and every later one, which read it, retired');
    const [sealedHers, sealedOthers] = [await dictionaryOf(world, hers.message), await dictionaryOf(world, others.message)];
    assert.ok(!standsWhole(sealedHers, '127.48') && !standsWhole(sealedHers, '1961') && !sealedHers.includes('Marlen'), `her turn's dictionary sealed again without her name and her values: ${sealedHers}`);
    assert.ok(standsWhole(sealedOthers, '88.10'), 'another person\'s value stays');
    assert.deepEqual(after[2], before[2], 'the other person\'s turn as it was');
});

// @lesson -- red with a fact's copied value marked otherwise than its turn's masking marked it (services/masker/src/calls/facts.ts, moved;
// services/core/src/http/turnRoute.ts, the turn's marks sent with its facts), or her value left in it after her erasure.
test('@lesson a person\'s erasure takes her values from a fact that copies them: the fact a memory of its own, its value marked hers as her turn\'s masking marked it, its text and its dictionary sealed again without them; another person\'s fact keeps its value', WAITS, async (t) => {
    const [HERS, OTHERS] = ['Marlen Corvin', 'Ilse Varnholt'];
    const BORN = '4 May 1961';
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: HERS, category: 'person' }, { surface: OTHERS, category: 'person' }, { surface: BORN, category: 'dob' }] }) });
    const session = await world.signIn();
    const worker = await world.worker(t);
    const conversationId = await world.conversation(session);
    // The double remembers the question as its speaker wrote it, masked as the prompt shows it: her words alone.
    world.model.script = (attempt) => {
        const question = /The question: ([^\n]*)/u.exec(attempt.prompt)?.[1] ?? '';
        const fact = question.replace(/ Remember that\.$/u, '');
        return attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [], [{ fact, said: [fact] }], [], 'knowledge')) } : undefined;
    };
    const hers = await world.chatted(session, conversationId, { text: `${HERS}, born ${BORN}, owes 127.48 EUR for the kiln. Remember that.` });
    const others = await world.chatted(session, conversationId, { text: `${OTHERS} owes 88.10 EUR for the glaze. Remember that.` });
    assert.deepEqual([hers.answer.status, others.answer.status], [200, 200], JSON.stringify([hers.answer.body, others.answer.body]));
    const [herFact, otherFact] = [hers, others].map((turn) => (turn.result!.memory as { remembered: Array<{ memoryId: string; text: string }> }).remembered[0]!);
    assert.ok(herFact !== undefined && otherFact !== undefined, 'each turn remembered its fact');
    await worker.settled();
    const passageOf = async (memoryId: string) => (await world.h.scratch.sql<Array<{ text: string }>>`
        SELECT p.text FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id WHERE d.source_doc = ${`mem_${memoryId}`}`)
        .map((row) => row.text).join('\n');
    const born = /\[DOB_[0-9a-f]{16}_[0-9]+\]/u.exec(herFact.text)?.[0];
    assert.ok(born !== undefined && (await passageOf(herFact.memoryId)).includes(born), `the fact holds her date of birth by its own tag: ${herFact.text}`);
    assert.ok(standsWhole(await dictionaryOf(world, herFact.memoryId), '1961') && standsWhole(await dictionaryOf(world, otherFact.memoryId), '88.10'), 'the controls: both values sealed');
    const personalOf = async (memoryId: string) => (await world.h.scratch.sql<Array<{ personal_tags: string[] }>>`
        SELECT p.personal_tags FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id WHERE d.source_doc = ${`mem_${memoryId}`}`)
        .flatMap((row) => row.personal_tags);
    assert.deepEqual(await personalOf(herFact.memoryId), [born], 'its date of birth a person\'s as her turn\'s masking marked it, its amount not');
    const { runner } = await confirmedErasure(t, world, [world.identityOfName('PERSON', HERS)]);
    assert.equal(await runner.pass(), 1);
    const sealedHers = await dictionaryOf(world, herFact.memoryId);
    assert.ok(!standsWhole(sealedHers, '1961') && !sealedHers.includes('Marlen'), `her fact's dictionary sealed again without her name and her date of birth: ${sealedHers}`);
    assert.ok(!(await passageOf(herFact.memoryId)).includes(born), 'her date of birth out of her fact\'s text');
    assert.ok(standsWhole(await dictionaryOf(world, otherFact.memoryId), '88.10'), 'another person\'s value stays');
});


// @lesson -- red with a fact's copy of a value left out of its source's erasure (services/masker/src/calls/facts.ts, moved's marks;
// services/core/src/ingest/document/subjects.ts, writtenCopies; services/core/src/repositories/storeErasure.ts, copiesOf): a fact that
// copies her date of birth and names her not -- said, adopted, or private and published by its asker's gesture -- keeps it after her
// erasure, in its text, its dictionary and what another member reads in clear; or another person's value a fact copies goes.
test('@lesson a person\'s erasure takes her value from every fact that copies it, whatever the fact names, as from its source: one she said, one she adopted from an offer, a private one and the copy her gesture published, each its text and its dictionary sealed again without it; another person\'s value a fact copies stays', WAITS, async (t) => {
    const [HERS, OTHERS, BORN, OTHER_BORN] = ['Marlen Corvin', 'Ilse Varnholt', '4 May 1961', '2 June 1950'];
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: HERS, category: 'person' }, { surface: OTHERS, category: 'person' },
        { surface: BORN, category: 'dob' }, { surface: OTHER_BORN, category: 'dob' }] }) });
    const session = await world.signIn();
    const worker = await world.worker(t);
    // The double remembers the date of birth its question writes as "My <kin> was born on <it>", naming no one; a question that names no
    // kin is offered "She was born on <it>", which the asker's next turn adopts.
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'answer') return undefined;
        const question = /The question: ([^\n]*)/u.exec(attempt.prompt)?.[1] ?? '';
        const born = /\[DOB_[0-9a-f]{16}_[0-9]+\]/u.exec(question)?.[0];
        const kin = /^My (\w+)/u.exec(question)?.[1];
        const offer = /Offered to keep, where the asker says so: ([^\n]*)/u.exec(attempt.prompt)?.[1];
        const facts = born === undefined ? (offer === undefined ? [] : [{ fact: offer, said: [offer, 'Yes, keep that'] }])
            : kin === undefined ? [{ fact: `She was born on ${born}.`, said: [question] }] : [{ fact: `My ${kin} was born on ${born}.`, said: [`My ${kin}`, `was born on ${born}`] }];
        return { text: JSON.stringify(chatWritten('Noted.', [], facts, [], 'knowledge')) };
    };
    type Memory = { remembered: Array<{ memoryId: string; text: string }>; publication?: { memoryId: string } };
    const memoryOf = (turn: Awaited<ReturnType<SealedWorld['chatted']>>) => {
        assert.equal(turn.answer.status, 200, JSON.stringify(turn.answer.body));
        return turn.result!.memory as Memory;
    };
    const said = await world.conversation(session);
    const [hersSaid] = memoryOf(await world.chatted(session, said, { text: `My mother ${HERS} was born on ${BORN}. Remember that.` })).remembered;
    const [othersSaid] = memoryOf(await world.chatted(session, said, { text: `My aunt ${OTHERS} was born on ${OTHER_BORN}. Remember that.` })).remembered;
    const adopting = await world.conversation(session);
    assert.deepEqual(memoryOf(await world.chatted(session, adopting, { text: `${HERS} was born on ${BORN}.` })).remembered, [], 'the control: offered, not kept');
    const [adopted] = memoryOf(await world.chatted(session, adopting, { text: 'Yes, keep that.' })).remembered;
    const marked = await world.conversation(session);
    await world.h.scratch.sql`UPDATE core.conversations SET agent_text = true WHERE conversation_id = ${marked}`;
    const [kept] = memoryOf(await world.chatted(session, marked, { text: `My mother ${HERS} was born on ${BORN}. Remember that.` })).remembered;
    await worker.settled();
    const copy = memoryOf(await world.chatted(session, marked, { text: 'Share it.' }, { want: 'rows', publish: kept!.memoryId })).publication;
    await worker.settled();
    const hers = [hersSaid, adopted, kept, copy];
    assert.ok(hers.every((fact) => fact !== undefined) && othersSaid !== undefined, 'the controls: each fact kept, and the copy published');
    const passageOf = async (memoryId: string) => (await world.h.scratch.sql<Array<{ text: string; tags: string[]; copied_from: string[] }>>`
        SELECT p.text, p.tags, p.copied_from FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id
        WHERE d.source_doc = ${`mem_${memoryId}`}`)[0]!;
    const [turnText] = (await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE position = 1 AND role = 'turn'
        AND conversation_id = ${said}`).map((row) => row.text);
    const before = await Promise.all(hers.map((fact) => passageOf(fact!.memoryId)));
    assert.ok(before.every((p) => p.tags.length === 0 && /\[DOB_[0-9a-f]{16}_1\]/u.test(p.text)), `the controls: no fact names her, each holds a date of birth: ${JSON.stringify(before)}`);
    assert.deepEqual(before[0]!.copied_from, [/\[DOB_[0-9a-f]{16}_[0-9]+\]/u.exec(turnText!)![0]], 'the fact she said keeps the tag of her turn\'s value it copies');
    for (const fact of hers) assert.ok(standsWhole(await dictionaryOf(world, fact!.memoryId), '1961'), 'the controls: each sealed with her date of birth');
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const another = await world.signIn('another');
    const read = async () => JSON.stringify((await world.searched(another, { question: 'When was my mother born?', spaces: [SPACE], want: 'rows' }, 'clear')).result);
    assert.ok((await read()).includes(BORN), 'the control: another member reads her date of birth in clear');
    const { runner } = await confirmedErasure(t, world, [world.identityOfName('PERSON', HERS)]);
    assert.equal(await runner.pass(), 1);
    for (const [i, fact] of hers.entries()) {
        const after = await passageOf(fact!.memoryId);
        assert.equal(after.text, before[i]!.text.replace(/\[DOB_[0-9a-f]{16}_1\]/u, REDACTED), `${i}: her date of birth out of the fact's text`);
        assert.deepEqual(after.copied_from, [], `${i}: and out of what it copies`);
        const sealed = await dictionaryOf(world, fact!.memoryId);
        assert.ok(!standsWhole(sealed, '1961'), `${i}: its dictionary sealed again without it: ${sealed}`);
    }
    assert.ok(!standsWhole(await read(), '1961'), 'another member reads it nowhere');
    const othersAfter = await passageOf(othersSaid!.memoryId);
    assert.ok(/\[DOB_[0-9a-f]{16}_1\]/u.test(othersAfter.text) && standsWhole(await dictionaryOf(world, othersSaid!.memoryId), '1950'), 'another person\'s value a fact copies stays');
});

// @lesson -- red with a writer's conversations left out of her account's erasure (services/core/src/repositories/writerRows.ts, conversations): her turns, their answers and
// their dictionaries stay; or with a turn in flight let write into a thread that is gone: its rows and its fact come back behind the erasure.
test('@lesson a person\'s erasure by her account takes her conversations as the door wrote them -- each turn and answer, its write and its dictionary, and the facts she had remembered, published or private, with what their stages wrote --; a turn of hers masked before and written after writes nothing, refused at once, 503, and asked again finds none, 404; another member\'s thread and fact stay as they were', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: SISTER, category: 'person' }] }) });
    const session = await world.signIn();
    const { sql } = world.h.scratch;
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const another = await world.signIn('another');
    const worker = await world.worker(t);
    // The double remembers its question as its speaker wrote it.
    world.model.script = (attempt) => {
        const fact = (/The question: ([^\n]*)/u.exec(attempt.prompt)?.[1] ?? '').replace(/ Remember that\.$/u, '');
        return attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [], [{ fact, said: [fact] }], [], 'knowledge')) } : undefined;
    };
    const [open, kept, theirs] = [await world.conversation(session), await world.conversation(session, { private: true }), await world.conversation(another)];
    for (const [who, conversation, text] of [[session, open, 'I sold the kiln to pay for my teeth. Remember that.'], [session, kept, `My sister ${SISTER} rents the boathouse. Remember that.`],
        [another, theirs, `${SISTER} paid the mooring fee. Remember that.`]] as const) {
        const told = await world.chatted(who, conversation, { text });
        assert.equal(told.answer.status, 200, JSON.stringify(told.answer.body));
        assert.equal((told.result!.memory as { remembered: unknown[] }).remembered.length, 1, 'the control: its fact kept');
    }
    await worker.settled();
    // Another member's answers that were shown a fact of hers, published to the Space, go with it (derivedAnswers.ts): retired, every other row of theirs kept.
    const herSources = await sql<Array<{ version: string; ns: string | null }>>`SELECT d.document_id || ':' || d.version AS version, p.tier3_ns AS ns FROM core.documents d
        LEFT JOIN core.passages p USING (project_id, document_id) WHERE d.owner_id = ${SUBJECT}`;
    const restingOnHer = (await sql<Array<{ position: number }>>`SELECT position FROM core.conversation_messages WHERE conversation_id = ${theirs} AND role = 'answer'
        AND (source_versions && ${herSources.map((x) => x.version)}::text[] OR source_writes && ${herSources.flatMap((x) => (x.ns === null ? [] : [x.ns]))}::text[])`).map((m) => m.position);
    // Their conversation's row as it was but for its generation, which a walk retiring an answer of the thread moves (derivedAnswers.ts, walkOf).
    const others = async () => [await sql`SELECT pg_catalog.to_jsonb(c) - 'generation' AS c FROM core.conversations c WHERE conversation_id = ${theirs}`,
        await sql`SELECT * FROM core.conversation_messages WHERE conversation_id = ${theirs} AND NOT (position = ANY (${restingOnHer})) ORDER BY position`,
        await sql`SELECT p.* FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.owner_id = 'another'`,
        await sql`SELECT x.* FROM core.family_tier3_dictionaries x JOIN core.conversation_messages m ON m.tier3_ns = x.ns WHERE m.conversation_id = ${theirs}`].map((r) => JSON.stringify(r));
    const before = await others();
    const generation = async () => Number((await sql<Array<{ g: string }>>`SELECT generation::text AS g FROM core.conversations WHERE conversation_id = ${theirs}`)[0]!.g);
    const generationBefore = await generation();
    const left = async () => {
        const [row] = await sql<Array<{ left: number[] }>>`SELECT ARRAY[(SELECT count(*) FROM core.conversations WHERE owner_id <> 'another'), (SELECT count(*) FROM core.conversation_messages m
                JOIN core.conversations c USING (project_id, cluster_id, conversation_id) WHERE c.owner_id <> 'another'), (SELECT count(*) FROM core.tier3_namespaces n WHERE n.owner_kind = 'message'
                AND NOT EXISTS (SELECT 1 FROM core.conversation_messages m WHERE m.tier3_ns = n.ns)), (SELECT count(*) FROM core.memory_ids WHERE owner_id <> 'another'),
            (SELECT count(*) FROM core.documents WHERE owner_id <> 'another'), (SELECT count(*) FROM core.memories WHERE owner_id <> 'another'), (SELECT count(*) FROM core.ingest_jobs WHERE owner_id <> 'another')]::int[] AS left`;
        return row!.left;
    };
    assert.ok((await left()).every((n, i) => (i === 2 ? n === 0 : n > 0)), `the controls: her conversations, messages, ids, facts, records and jobs: ${(await left()).join()}`);
    const { runner, nextDue, finished } = await accountErasure(t, world, SUBJECT);
    // Her next turn masked, its first statement past, as the erasure's first pass takes her conversations.
    world.hooks.onTurn = async () => { world.hooks.onTurn = undefined; assert.equal(await runner.pass(), 1); };
    const late = await world.chatted(session, open, { text: 'I also sold the boat. Remember that.' });
    assert.deepEqual([late.answer.status, (late.answer.body as { code?: string }).code], [503, 'unavailable'], 'the turn in flight, refused at once: her documents\' part moved the Space\'s counter');
    const again = await world.chatted(session, open, { text: 'I also sold the boat. Remember that.' });
    assert.deepEqual([again.answer.status, (again.answer.body as { code?: string }).code], [404, 'conversation_not_found'], 'asked again, its thread gone');
    assert.deepEqual(await left(), [0, 0, 0, 0, 0, 0, 0]);
    await nextDue();
    assert.equal(await runner.pass(), 1);
    await worker.settled();
    assert.deepEqual([await finished(), await left(), await others()], [true, [0, 0, 0, 0, 0, 0, 0], before], 'ended, another member\'s rows as they were');
    assert.deepEqual((await sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE conversation_id = ${theirs} AND position = ANY (${restingOnHer})`)
        .map((m) => m.text), restingOnHer.map(() => RETIRED_NOTES.deleted), 'another member\'s answers that were shown a fact of hers, retired');
    assert.deepEqual([restingOnHer.length > 0, await generation() > generationBefore], [true, true], 'their thread\'s generation moved, an answer of it retired');
});
