// A question's and a turn's word of a person's name the project wrote whole, on the real path: the core's routes and the masker's real
// server, the worker beside them. A write names the person whole; a search's question and a chat's turn name one word of the name alone,
// which the model reads not, in a script with capitals or with none -- masked as a person of its own by the keys of its name's words the
// write proposed and the core handed back (core.entity_identity.word_keys). And a shop that a statement's line names, read there by its own words
// alone, before or after a contract says what it is. Every name is invented. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { QuestionMaskAnswer, TurnMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import type { NerPort, NerSpan } from '../../services/masker/src/ner/port.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, sealedWorld } from './testing/world.ts';

// @lesson -- red with a write's identities proposed with no keys of its persons' words, the core keeping or handing none, or a question's
// or a turn's words read by the model alone: "Resi", "نور" and "明" after "Resi Huber", "نور حسن" and "李明" sent in clear, no anchor;
// red with one attributed to the person, a link no word alone makes.
test('@lesson a question\'s and a turn\'s word of a person\'s name the project wrote whole is masked as a person of its own, in any script, read by the model or not', { timeout: 120_000 }, async (t) => {
    const names = ['Resi Huber', 'نور حسن', '李明'];
    const world = await sealedWorld(t, { ner: nerDouble({ names: names.map((surface) => ({ surface, category: 'person' as const })) }) });
    const session = await world.signIn();
    const worker = await world.worker(t);
    assert.equal((await world.ingest(session, 'Resi Huber signed the lease with نور حسن and 李明 on Monday.')).status, 202);
    await worker.settled();
    await worker.atRest();
    const tag = (name: string) => `[PERSON_${world.identityOfName('PERSON', name)}]`;
    let question: QuestionMaskAnswer | null = null;
    world.hooks.onQuestion = (_request, answer) => { question = answer; };
    for (const [asked, word, name] of [['Wer hat Resi besucht?', 'Resi', 'Resi Huber'], ['هل وصلت نور اليوم؟', 'نور', 'نور حسن'], ['明来了吗？', '明', '李明']] as const) {
        await world.searched(session, { question: asked, spaces: [SPACE] });
        const answer = question as QuestionMaskAnswer | null;
        const own = `[PERSON_${world.identityOfName('PERSON', word)}]`;
        assert.deepEqual([answer?.masked, answer?.anchors], [asked.replace(word, own), [own]], `${asked}, not ${tag(name)}`);
    }
    let turn: TurnMaskAnswer | null = null;
    world.hooks.onTurn = (_request, answer) => { turn = answer; };
    const conversationId = await world.conversation(session);
    await world.chatted(session, conversationId, { text: 'Wer hat Resi besucht?' }, { want: 'answer' });
    assert.match((turn as TurnMaskAnswer | null)?.question.masked ?? '', /^Wer hat \[PERSON_[0-9a-f]{16}\] besucht\?$/u, 'a turn masks it, its conversation alone binding it');
});

const SHOP = 'ZORVANE';
/** A model that takes a shop beside CARD for the card's name, reads the shop's words alone as a person's, and in a sentence as a company's. */
const cards = (): NerPort => ({ ...nerDouble(), detect: async (texts) => texts.map((text) => [...text.matchAll(/ZORVANE/gu)].map(({ index: at }): NerSpan => {
    const [type, category] = text === SHOP ? ['PERSON', 'person'] as const : text.startsWith('CARD ', at - 5) ? ['CARD', 'card'] as const : ['ORGANIZATION', 'organization'] as const;
    return { start: at, end: at + SHOP.length, type, category, score: 0.9 } as NerSpan;
})) });

// @lesson -- red with a card's reading claimed whole (calls/ingestMask.ts, sealedIdentities; maskedIngest.ts, proposed): the bank's line says for good that
// the shop is a person, in the contract too; red with a name in the registry under another type than a row's found by no question (nameTags.ts); red with
// a turn told nothing of a name that its asker's view alone shows (turnRoute.ts, shownIdentities): it goes to the core, and to the answering model, in clear.
test('@lesson a shop that a statement\'s line names first is what a contract says it is: hidden in both, its question finds both, and a chat may ask after it before any contract names it', { timeout: 120_000 }, async (t) => {
    const world = await sealedWorld(t, { ner: cards() });
    const session = await world.signIn();
    const worker = await world.worker(t);
    const id = world.identityOfName('ORGANIZATION', SHOP);
    const registered = async () => (await world.h.scratch.sql<Array<{ of: string }>>`SELECT entity_type || ' ' || type_version || ' ' || parts_only AS of FROM core.entity_identity
        WHERE project_id = ${PROJECT} AND entity_id = ${id}`).map((row) => row.of);
    assert.equal((await world.ingest(session, `Statement of March. BY CARD ${SHOP} 9.50.`, { publishToSpace: true })).status, 202);
    await worker.ended(3);
    assert.deepEqual(await registered(), ['PERSON 1 true'], 'by its words alone');
    // A turn that names it: how its question asks, and the list by which the masker was told of it, the project's own names or its asker's view's.
    const turned = async () => {
        let told: readonly unknown[] = [];
        world.hooks.onTurn = (request, answer) => { told = [answer.question.masked, ...[request.knownIdentities, request.shownIdentities ?? []].map((list) => list.filter((k) => k.id === id).map((k) => k.type))]; };
        await world.chatted(session, await world.conversation(session), { text: `What did ${SHOP} sell?` }, { want: 'rows' });
        return told;
    };
    assert.deepEqual(await turned(), [`What did [ORGANIZATION_${id}] sell?`, [], ['PERSON']], 'told by its asker\'s view alone, and read by its own context');
    assert.equal((await world.ingest(session, `${SHOP} sells quills and pays its rent.`, { publishToSpace: true })).status, 202);
    await worker.ended(6);
    assert.deepEqual(await registered(), ['ORGANIZATION 2 false'], 'by the first context');
    assert.deepEqual(await turned(), [`What did [ORGANIZATION_${id}] sell?`, ['ORGANIZATION'], []], 'told by the project\'s names, and not twice');
    const { result } = await world.searched(session, { question: `Did ${SHOP} sell quills by card?`, spaces: [SPACE] }, 'masked');
    const texts = (result as { readonly data: ReadonlyArray<{ readonly text: string }> }).data.map((row) => row.text).sort();
    assert.deepEqual(texts, [`Statement of March. BY CARD [PERSON_${id}] 9.50.`, `[ORGANIZATION_${id}] sells quills and pays its rent.`]);
    assert.deepEqual(await world.holding(SHOP), [], 'nothing in clear in the core');
});
