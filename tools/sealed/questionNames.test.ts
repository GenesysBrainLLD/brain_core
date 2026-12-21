// A question's and a turn's word of a person's name the project wrote whole, on the real path: the core's routes and the masker's real
// server, the worker beside them. A write names the person whole; a search's question and a chat's turn name one word of the name alone,
// which the model reads not, in a script with capitals or with none -- masked as a person of its own by the keys of its name's words the
// write proposed and the core handed back (core.entity_identity.word_keys). Every name is invented. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { QuestionMaskAnswer, TurnMaskAnswer } from '../../packages/masker-wire/src/index.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { SPACE, sealedWorld } from './testing/world.ts';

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
