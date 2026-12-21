// Two worlds whose names differ, of other lengths, through a chat's turns at the sealed door (tools/sealed/testing/twoWorlds.ts): her
// page written, and a page that names a third party alike in both; a conversation; a turn that names her and the third party, answered
// by the chat model's double, which remembers a fact of the third party in her words, its stages run; a turn that names her by her
// surname alone, which the conversation's anchors bind to her, its summary ranking the third party first and her page's names tied.
// Every relation, statement, exchange with the masker and line the same bytes in both, but what the comparison sets aside: the conversation,
// the turns, the fact, the thread's sealed values and its history read again, masked and in clear, give the core no name, length or count
// of hers. Each world on the same draws, and on its own schedule of the identity runner and the stages. A second lesson: the fact of a
// partner whose name differs between the worlds, the name it keeps of the registry's an id keyed apart as its tag's is. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { envelopeClass } from '../../packages/seal/src/envelopePlaintext.ts';
import type { Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import {
    WORLDS, heldAlike, namesOf, pageOf, phaseOf, questionOf, scheduled, seeded, worldsRandom, worldsVector, worldsWorker, writtenPage, type Order, type Reading, type World,
} from './testing/twoWorlds.ts';
import { sealedWorld } from './testing/world.ts';

const WAITS = { timeout: 300_000 };
/** The sealed door's time, which its listener reads on the harness's clock. */
const SEALED: Reading = { machineTimed: false };

/** A third party both worlds name alike, a page of it, and a fact of it in her words beside the run of them it rests on. */
const THIRD = 'Halloran Tidewater';
const THIRD_PAGE = `${THIRD} paid the deposit of the depot.`;
const [FACT, FACT_SAID] = ['keeps the file of the depot.', 'keeps the file of the depot'] as const;
/** What both worlds' first turn says after their question, so that each world's turn is sealed in one class (packages/seal, envelopeClass). */
const SAID = ` ${THIRD} keeps the file of the depot. I ask it for the file of the depot, which keeps every lease of the wharves of the estuary and their renewals over all the years since the first.`;
/** What a partner paid, said in her first turn where a fact of the partner is remembered: a name that differs between the worlds. */
const PAID = 'paid the deposit of the Kelmarsh depot';
/** World 2 with a partner past a short name's letters, as world 1's is: no question's key tells the two partners' lengths apart. */
const PARTNERED: readonly World[] = Object.freeze([WORLDS[0], { ...WORLDS[1], partner: 'Brackenholt' }]);
/** A world's turns: its question, then her surname alone; with `partner`, her first turn says what the partner paid. */
const turnsOf = (w: World, partner = false) => [`${questionOf(w)}${SAID}${partner ? ` ${w.partner} ${PAID}.` : ''}`, 'And what did Varga pay for it?'];

/** The chat model's double: an answer naming the person its question names, and, at the first turn, a fact of the third party in her words, or of the partner. */
const turnScript = (partner: boolean) => (attempt: Attempt) => {
    if (attempt.purpose !== 'answer') return undefined;
    // Her tag and the third party's as the question writes them: the prompt's shared rules write example tags before both.
    const person = /The question: [^\n]*?(\[PERSON_[0-9a-f]{16}\])/u.exec(attempt.prompt)?.[1] ?? 'nobody';
    const third = /The question: [^\n]*?(\[ORGANIZATION_[0-9a-f]{16}\]) keeps the file/u.exec(attempt.prompt)?.[1] ?? 'nobody';
    const paid = /The question: [^\n]*?(\[ORGANIZATION_[0-9a-f]{16}\]) paid the deposit/u.exec(attempt.prompt)?.[1] ?? 'nobody';
    const [fact, said] = partner ? [`${paid} ${PAID}.`, `${paid} ${PAID}`] : [`${third} ${FACT}`, `${third} ${FACT_SAID}`];
    const facts = attempt.prompt.includes('The question: Who signed') ? [{ fact, said: [said] }] : [];
    return { text: JSON.stringify(chatWritten(`${person} signed the lease.`, [1], facts)) };
};

/** Each summary a phase's read holds, as the comparison reads it by the view's counts: its ranks (tools/sealed/testing/twoWorlds.ts, summaryRead). */
function ranksOf(read: unknown): Array<ReadonlyArray<{ readonly units: number; readonly ids: readonly string[] }>> {
    if (Array.isArray(read)) return read.flatMap(ranksOf);
    if (read === null || typeof read !== 'object') return [];
    const { ranks } = read as { readonly ranks?: unknown };
    return Array.isArray(ranks) ? [ranks] : Object.values(read).flatMap(ranksOf);
}

async function lifeOf(t: TestContext, w: World, order: Order, partner = false) {
    const world = await sealedWorld(t, {
        ner: nerDouble({ names: [...namesOf(w), { surface: 'Varga', category: 'person' }, { surface: THIRD, category: 'organization' }] }), random: worldsRandom('turn worlds'),
        harnessDurations: true, embed: (masked) => worldsVector(masked), relays: true,
    });
    const session = await world.signIn();
    const worker = await worldsWorker(t, world);
    scheduled(world, worker, order);
    for (const [n, [page, memoryId]] of [[pageOf(w), '7a'.repeat(16)], [THIRD_PAGE, '6c'.repeat(16)]].entries()) {
        await writtenPage(world, worker, async () => {
            const answer = await world.ingest(session, page!, { memoryId, idempotencyKey: `00000000-0000-4000-8000-00000000000${n + 1}` });
            assert.equal(answer.status, 202, JSON.stringify(answer.body));
        }, 3 * (n + 1));
    }
    world.model.script = turnScript(partner);
    const turns = await phaseOf(world, worker, SEALED);
    const conversationId = await world.conversation(session);
    const [first, second] = turnsOf(w, partner);
    const turn = async (text: string, message: string, idempotencyKey: string) => {
        const asked = await world.chatted(session, conversationId, { text }, { message, idempotencyKey });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
        return asked.result;
    };
    // The turn that remembers written as a page is, its fact's three stages ended before the step they ask is served; a fact not kept
    // fails here, before a wait for stages that never come.
    await writtenPage(world, worker, async () => {
        const result = await turn(first!, '1a'.repeat(16), '00000000-0000-4000-8000-000000000011');
        assert.equal((result?.memory as { remembered?: unknown[] } | undefined)?.remembered?.length, 1, JSON.stringify(result?.memory));
    }, 9);
    await turn(second!, '1b'.repeat(16), '00000000-0000-4000-8000-000000000012');
    await worker.settled();
    const turned = await turns();
    // Her history read again, masked and in clear: the page in the core's statement, rendered by the masker for her reply key.
    const reading = await phaseOf(world, worker, SEALED);
    const masked = await world.maskedHistory(session, conversationId);
    assert.equal(masked.status, 200, JSON.stringify(masked.body));
    const clear = await world.history(session, conversationId);
    assert.equal(clear.answer.status, 200, JSON.stringify(clear.answer.body));
    const histories = await reading();
    const remembered = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id IS NOT NULL`;
    const thread = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.conversation_messages WHERE role = 'turn' ORDER BY position`;
    const answers = await world.h.scratch.sql<Array<{ text: string; answer: { memory: { remembered: Array<{ text: string }> } } }>>`
        SELECT text, answer FROM core.conversation_messages WHERE role = 'answer' ORDER BY position`;
    return {
        turns: turned, histories, shown: JSON.stringify(clear.rendered), remembered: remembered[0]!.n, bound: thread.map((r) => /\[PERSON_[0-9a-f]{16}\]/u.exec(r.text)?.[0] ?? null),
        third: /\[ORGANIZATION_([0-9a-f]{16})\] keeps the file/u.exec(thread[0]?.text ?? '')?.[1] ?? null,
        partner: /\[ORGANIZATION_([0-9a-f]{16})\] paid the deposit/u.exec(thread[0]?.text ?? '')?.[1] ?? null,
        answered: answers.map((r) => r.text), facts: answers.flatMap((r) => r.answer.memory.remembered.map((f) => f.text)),
    };
}

// @lesson -- red with a name, its length or a count of hers reaching the core through a turn (services/core/src/http/turnRoute.ts, its
// write and its reply; services/masker/src/calls/facts.ts; services/core/src/repositories/maskedIngest.ts, writeTurn): a thread's row,
// a fact, a statement's parameter, an exchange with the masker or a line whose bytes her name's length moves, her history's too (turnRoute.ts,
// createHistoryRoute); and with the worlds read before the fact's stages and the identity step end, or a summary's tie read by its places.
test('@lesson two worlds whose names differ, of other lengths, through a conversation at the sealed door, each world on its own schedule of the identity runner and the stages: her page and a page of a third party alike in both written, a turn that names her and the third party, answered, a fact of the third party in her words remembered and its stages run, a turn that names her by her surname alone bound to her by the conversation, its summary ranking the third party first and her page\'s names tied; every relation, statement, exchange and line the same bytes, but the counts the masker\'s line declares', WAITS, async (t) => {
    const classes = WORLDS.map((w) => turnsOf(w).map((text) => envelopeClass(Buffer.byteLength(JSON.stringify({ text })))));
    assert.ok(classes[0]!.every((c, i) => c === classes[1]![i]) && Buffer.byteLength(turnsOf(WORLDS[0])[0]!) !== Buffer.byteLength(turnsOf(WORLDS[1])[0]!),
        `the control: each turn of other lengths in one class, ${JSON.stringify(classes)}`);
    // Each world on its own schedule: the identity runner let go first in one, the stages in the other.
    const [a, b] = [await seeded('turn worlds', () => lifeOf(t, WORLDS[0], 'runner first')), await seeded('turn worlds', () => lifeOf(t, WORLDS[1], 'stages first'))];
    // The controls: a fact of the third party remembered at the first turn of each world, in her words; each turn answered naming her;
    // the second turn's surname bound to the first turn's person; the first turn's summary one rank, the second's the third party alone
    // first, by more units than her page's names, which tie.
    for (const w of [a, b]) {
        assert.ok(w.remembered === 1 && w.bound.length === 2 && w.bound[0] !== null && w.bound[0] === w.bound[1], JSON.stringify([w.remembered, w.bound]));
        assert.deepEqual(w.facts, [`[ORGANIZATION_${w.third}] ${FACT}`]);
        assert.deepEqual(w.answered, [`${w.bound[0]} signed the lease.`, `${w.bound[0]} signed the lease.`]);
        const summaries = ranksOf(w.turns.masker);
        const later = summaries.find((ranks) => ranks.length > 1);
        assert.ok(summaries.length === 2 && summaries.some((ranks) => ranks.length === 1 && ranks[0]!.ids.length === 4) && later?.length === 2
            && later[0]!.ids.length === 1 && later[0]!.ids[0] === w.third && later[1]!.ids.length === 3 && later[0]!.units > later[1]!.units, JSON.stringify(summaries));
    }
    await t.test('the turns: the thread, the fact, its stages', (st) => heldAlike(st, a.turns, b.turns));
    // Her history, masked and in clear: the control, her name rendered for her in each world, as a person's cap lets it out.
    assert.ok(a.shown.includes(WORLDS[0].person) && (b.shown.includes(WORLDS[1].person) || b.shown.includes('too_long')), JSON.stringify([a.shown, b.shown]));
    await t.test('her history, masked and in clear', (st) => heldAlike(st, a.histories, b.histories));
});

// @lesson -- red with a fact's kept names read as bytes (tools/sealed/testing/twoWorlds.ts, APART: `kept.id`, the id of a tag the masker
// keeps of the registry's for a fact, keyed apart in each world as every tag's id is).
test('@lesson two worlds whose names differ, a fact of a partner whose name differs between them remembered in her words: the name it keeps of the registry\'s an id keyed apart as its tag\'s is; every relation, statement, exchange and line the same bytes, but the counts the masker\'s line declares', WAITS, async (t) => {
    const classes = PARTNERED.map((w) => turnsOf(w, true).map((text) => envelopeClass(Buffer.byteLength(JSON.stringify({ text })))));
    assert.deepEqual(classes[0], classes[1], 'the control: each turn in one class');
    const [a, b] = [await seeded('turn worlds partner', () => lifeOf(t, PARTNERED[0], 'runner first', true)),
        await seeded('turn worlds partner', () => lifeOf(t, PARTNERED[1], 'stages first', true))];
    for (const w of [a, b]) assert.deepEqual([w.remembered, w.facts], [1, [`[ORGANIZATION_${w.partner}] ${PAID}.`]]);
    assert.ok(a.partner !== null && b.partner !== null && a.partner !== b.partner, 'the control: the partner\'s tag an id of its own in each world');
    await t.test('the turns: the thread, the fact, its stages', (st) => heldAlike(st, a.turns, b.turns));
});
