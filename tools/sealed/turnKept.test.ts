// What a chat's thread keeps of an answer (services/core/src/http/turnRoute.ts, answerMessage), on the real path: a page ingested and
// committed; a conversation; a turn sealed by the client and masked once by the masker's real server. A marked turn's answer, released to
// its asker by the release's double, is sealed again by the masker under the Space's epoch and the answer's id (gbc/1, kind 7), which the
// core stores and cannot read, beside the tags and the erasure keys of the names it was shown; an agent's answer keeps the results its
// handles name, as the masker sealed them. A turn its release answers keeps what it asks remembered as any turn does: a step of its agent's
// before the release, or the masked completion its release's model asks after it; its reply rendered again where the write decides
// otherwise than the release sealed it, whatever another turn of its thread writes meanwhile. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { slotTagsIn, type ReleaseRequest } from '../../packages/masker-wire/src/index.ts';
import { chatWritten, directWritten, factsWritten, releaseWritten, valuesWritten, type WrittenFact } from '../../packages/masker-wire/src/testing/steps.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { KEPT_HEAD, REMEMBERS_RULE } from '../../services/core/src/answer/prompts.ts';
import { RELEASED_NOTE } from '../../services/core/src/http/turnRoute.ts';
import { MASKED_TEXT_RULES } from '../../services/core/src/ingest/document/derived.ts';
import { RETIRED_NOTES } from '../../services/core/src/repositories/derivedAnswers.ts';
import { erasePerson } from '../../services/core/src/repositories/storeErasure.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { MAX_EPOCH, openComputationResult, openReleasedAnswer } from '../../services/masker/src/codec/gbc1.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { readRelease } from '../../services/masker/src/server/readers.ts';
import { erasureKey } from '../../services/masker/src/tags/erasure.ts';
import { forgetTagKeys } from '../../services/masker/src/tags/keys.ts';
import { canonicalName } from '../../services/masker/src/tags/normalize.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, type SealedWorld } from './testing/world.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';

const WAITS = { timeout: 120_000 };
const ORG = 'Halvercombe Lettings';
const PERSON_NAME = 'Wendeline Okkerby';
const PAGE = `${ORG} signed the lease of the boathouse with ${PERSON_NAME} on 3 March 2025, at a rent of 1,200 EUR.`;
const QUESTION = 'Who signed the lease of the boathouse?';
/** What the release's model writes beside the name, which the core must never read either. */
const WRITTEN = 'TEST-quillwort-7f3e';
const markOf = (names: readonly string[]) => ({ clear: names, pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(names), 'utf8')) });
const ner = () => nerDouble({ names: [{ surface: ORG, category: 'organization' }, { surface: PERSON_NAME, category: 'person' }] });

type AnswerRow = {
    family_id: string; text: string; tags: string[]; erasure_keys: string[]; piece_keys: string[]; tier3_ns: string | null; results: unknown[] | null; released: Uint8Array | null;
    answer: { member: Record<string, unknown> }; source_writes: string[];
};
const answers = async (world: SealedWorld): Promise<AnswerRow[]> => [...await world.h.scratch.sql<AnswerRow[]>`
    SELECT family_id, text, tags, erasure_keys, piece_keys, tier3_ns, results, released, answer, source_writes FROM core.conversation_messages WHERE role = 'answer' ORDER BY position`];

/** A world with the page committed, the names' families released where a release is given, a member's session and a conversation of hers. */
async function withThePage(t: TestContext, release?: ReturnType<typeof releaseDouble>) {
    const world = await sealedWorld(t, { ner: ner(), ...(release === undefined ? {} : { release }) });
    const session = await world.signIn();
    if (release !== undefined) await releaseNames(world.h.scratch, PROJECT);
    assert.equal((await world.ingest(session, PAGE)).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const tag = (kind: string) => new RegExp(`\\[${kind}_[0-9a-f]{16}(?:_[0-9]+)?\\]`, 'u').exec(passage!.text)![0];
    return { world, session, worker, conversationId: await world.conversation(session), org: tag('ORGANIZATION'), person: tag('PERSON'), amount: tag('AMOUNT') };
}

/** The Space's epoch key, as the masker opens it: TEST material, the caller's to scrub. */
const epochKey = (world: SealedWorld) => world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');

// @lesson -- red with a released answer kept without what its rows rested on (services/core/src/answer/serve.ts, releaseAt's restedOn): a
// row its kept candidates rest on cited, the turn asked again, though the copy folded into it went.
test('@lesson a marked turn\'s released answer resting on a row folded with a copy of its writer\'s words, asked again once the copy is unpublished, cites the row no longer; asked again before, cited', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const world = await sealedWorld(t, { ner: ner(), release });
    const writer = await world.signIn();
    await releaseNames(world.h.scratch, PROJECT);
    // Its words written twice by one writer, no value of a write among them: one row, the other its copy.
    const written: string[] = [];
    for (const _ of [1, 2]) written.push(((await world.ingest(writer, `${ORG} signed the lease of the boathouse.`, { publishToSpace: true })).body as { readonly documentId: string }).documentId);
    const worker = await world.worker(t);
    await worker.ended(6);
    // A member who reads the page and its copy as published to the Space, neither hers.
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const session = await world.signIn('another');
    const conversationId = await world.conversation(session);
    world.model.script = () => undefined;
    const cited: unknown[] = [];
    world.hooks.beforeRender = (request) => { cited.push((request.rendering as { readonly answer?: { readonly cited: readonly unknown[] } }).answer?.cited ?? null); return request; };
    const turn = { text: QUESTION, ...markOf([ORG]) };
    const first = await world.chatted(session, conversationId, turn, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.deepEqual([(first.result!.answer as { readonly released?: { readonly restsOn: unknown } }).released?.restsOn, release.calls.length],
        [[{ documentId: written[1], ordinal: 1 }], 1], 'the control: released, resting on the row the copy folds into');
    world.h.clock.advance(120_000);
    const asked = () => world.chatted(session, conversationId, turn, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal((await asked()).answer.status, 200);
    assert.deepEqual((cited[0] as unknown[]).map((c) => c !== null), [true], 'asked again, nothing gone: the row cited');
    await world.h.scratch.sql`UPDATE core.documents SET space_publication = NULL WHERE document_id = ${written[0]!}`;
    assert.equal((await asked()).answer.status, 200);
    assert.deepEqual(cited[1], [null], 'the copy folded into it no longer read: the row cited no longer');
});

// @lesson -- red with the released answer's row keeping the step's note alone (services/core/src/http/turnRoute.ts, answerMessage; services/
// masker/src/calls/releaseCall.ts, keptOf; services/core/src/answer/serve.ts, `offered`): the thread loses what its asker was answered, or
// the core keeps it in clear; the reply says the release was offered a tool it never was; or asked again it is presented masked, or released
// again (turnRoute.ts, replayed; services/masker/src/calls/replyRender.ts, keptTail).
test('@lesson a marked turn\'s released answer stays in its thread: sealed again by the masker under the Space\'s epoch and the answer\'s id, one length whatever it holds, which the core stores and cannot read; its row the note, the tags of the names it was shown and their erasure keys; its reply saying no tool was offered; asked again past its continuation\'s life, rendered as first from what its thread kept, released no more', WAITS, async (t) => {
    const texts = [`${ORG} signed it, ${WRITTEN}.`, `${ORG} signed the lease of the boathouse, ${WRITTEN}, as the row says, on its first day.`];
    let n = 0;
    const release = releaseDouble(() => ({ answer: directWritten(texts[n++]!, [1]), json: true }));
    const { world, session, conversationId, org, person } = await withThePage(t, release);
    world.model.script = () => undefined;
    const sent: Array<Awaited<ReturnType<SealedWorld['chatted']>>> = [];
    for (const text of texts) {
        const turn = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' });
        assert.equal(turn.answer.status, 200, JSON.stringify([turn.answer.body, turn.answer.outcome]));
        assert.ok('rendered' in (turn.answer.body as Record<string, unknown>), 'the released answer rendered for its reader beside the reply');
        assert.deepEqual(turn.result!.memory, { offered: false, remembered: [] }, 'released at its direct answer, asking nothing kept: no completion offered the tool');
        sent.push(turn);
    }
    assert.ok(release.calls.length === 2 && release.calls.every((call) => call.prompt.includes(ORG)), 'the name shown once a turn, to the release\'s destination');
    // Asked again past its continuation's life, its first outcome: the answer its thread kept, opened by the masker into its released place
    // as its release sealed it, rendered for the new reply key; nothing released again.
    world.h.clock.advance(120_000);
    const calls = { ...world.calls };
    const again = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear', message: sent[1]!.message, idempotencyKey: sent[1]!.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify([again.answer.body, again.answer.outcome]));
    assert.ok(JSON.stringify(sent[1]!.rendered).includes(WRITTEN), 'the control: its first rendering holds the released text');
    assert.deepEqual([again.result, again.rendered], [sent[1]!.result, sent[1]!.rendered], 'its first outcome, its released answer rendered as first');
    assert.deepEqual([world.calls.turnFingerprint - calls.turnFingerprint, world.calls.render - calls.render, release.calls.length], [1, 1, 2], 'its F and its rendering, no release');
    const rows = await answers(world);
    const [{ ns }] = await world.h.scratch.sql<Array<{ ns: string }>>`SELECT tier3_ns AS ns FROM core.passages`;
    assert.ok(rows.every((row) => row.source_writes.includes(ns)), 'each released answer\'s sources the page\'s write its release was shown');
    const keys = world.rootKeys();
    const key = epochKey(world);
    try {
        for (const [i, row] of rows.entries()) {
            assert.deepEqual([row.text, row.tier3_ns, row.results, row.piece_keys], [RELEASED_NOTE, null, null, []], 'the note, no write of its own, no key of a word');
            assert.ok(row.tags.includes(org) && row.tags.includes(person), 'the tags its model was shown, the name\'s among them, as an erasure finds it');
            assert.deepEqual(row.tags, [...new Set((row.answer.member as { released: { tags: string[] } }).released.tags.filter((tag) => /^\[(?:PERSON|ORGANIZATION|LOCATION)_/u.test(tag)))]);
            const examples = slotTagsIn(MASKED_TEXT_RULES);
            assert.deepEqual((row.answer.member as { released: { tags: string[] } }).released.tags.filter((tag) => examples.includes(tag)), [], 'no example the rules write among its candidates');
            assert.deepEqual(row.erasure_keys, [erasureKey(keys, canonicalName(ORG, 'ORGANIZATION'))], 'and its erasure key, the one a person\'s erasure computes of it');
            assert.ok('released' in row.answer.member, 'its member the released one, its candidates its provenance');
            // Bound to its answer's id, its conversation, the turn it answers, its owner -- her namespace -- and the family it showed.
            const bound = { workspace: PROJECT, space: SPACE, family: row.family_id, conversation: conversationId, message: sent[i]!.message, owner: `subject:${SUBJECT}`, families: ['ORGANIZATION'] as const };
            const opened = openReleasedAnswer(key, bound, row.released!);
            assert.deepEqual([opened.text, opened.from, opened.picks.rows], [texts[i], 'memory', [true]], 'sealed whole: its released place, its text and its picks');
            assert.throws(() => openReleasedAnswer(key, { ...bound, family: rows[1 - i]!.family_id }, row.released!), 'bound to its answer\'s id');
            assert.throws(() => openReleasedAnswer(key, { ...bound, message: sent[1 - i]!.message }, row.released!), 'bound to its turn');
        }
    } finally {
        key.fill(0);
        forgetTagKeys(keys);
    }
    assert.equal(rows[0]!.released!.length, rows[1]!.released!.length, 'one length whatever it holds');
    assert.deepEqual([await world.holding(ORG), await world.holding(WRITTEN)], [[], []], 'no byte the core keeps holds the name or what the model wrote');
});

// @lesson -- red with a released answer asked again opened whatever the levels say now (services/core/src/http/turnRoute.ts, replayed's
// released families): its names in clear once the project forbids their family's clear, or releases it to a model no more.
test('@lesson a marked turn\'s released answer asked again is opened only where the levels read again still let out and release every family its release showed: else presented masked, the name nowhere in its reply', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    world.model.script = () => undefined;
    const first = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.ok(JSON.stringify(first.rendered).includes(WRITTEN), 'the control: its first rendering holds the released text');
    const again = () => world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    world.h.clock.advance(120_000);
    assert.ok(JSON.stringify((await again()).rendered).includes(WRITTEN), 'the control: asked again, the levels as they were, opened');
    for (const [why, column] of [['its clear forbidden', 'clear_policy'], ['its release switched off', 'release_policy']] as const) {
        const [was] = await world.h.scratch.sql.unsafe<Array<{ level: string }>>(`SELECT ${column} AS level FROM core.exit_switches WHERE project_id = $1 AND family = 'ORGANIZATION'`, [PROJECT]);
        assert.ok(was !== undefined, 'the control: the switch\'s row');
        await world.h.scratch.sql.unsafe(`UPDATE core.exit_switches SET ${column} = 'forbidden' WHERE project_id = $1 AND family = 'ORGANIZATION'`, [PROJECT]);
        const asked = await again();
        assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
        assert.ok(!JSON.stringify([asked.answer.body, asked.rendered]).includes(WRITTEN) && !JSON.stringify([asked.answer.body, asked.rendered]).includes(ORG), why);
        await world.h.scratch.sql.unsafe(`UPDATE core.exit_switches SET ${column} = $2 WHERE project_id = $1 AND family = 'ORGANIZATION'`, [PROJECT, was.level]);
    }
});

// @lesson -- red with a released answer a person's erasure took opened as if its thread kept it (services/core/src/http/turnRoute.ts,
// replayed), or kept where it rested on a write that named her (storeErasure.ts, erasePersonRows' walk): asked again in clear, the turn
// fails where it keeps no answer, or answers what was released.
test('@lesson a marked turn\'s released answer resting on a write that named a person is retired by her erasure: asked again in clear, 410 answer_retired, what was released nowhere in its reply', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), json: true }));
    const { world, session, conversationId, person } = await withThePage(t, release);
    world.model.script = () => undefined;
    const first = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    const report = await erasePerson(world.h.scratch.db, { projectId: PROJECT, tags: [person], erasureKeys: [], pieceKeys: [] }, async () => { throw new Error('nothing in clear'); });
    const [kept] = await answers(world);
    assert.ok(report.rewritten.messages > 0 && kept!.released === null && kept!.text === RETIRED_NOTES.erased, 'the control: her erasure retired the answer its thread kept');
    world.h.clock.advance(120_000);
    const again = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.deepEqual([again.answer.status, (again.answer.body as { code?: string }).code], [410, 'answer_retired'], JSON.stringify([again.answer.body, again.answer.outcome]));
    assert.ok(!JSON.stringify([again.answer.body, again.rendered]).includes(WRITTEN), 'what was released nowhere');
});

// @lesson -- red with a release's versions read by no one (services/core/src/answer/serve.ts, restedVersions): the answer a marked turn's thread
// keeps, released by its agent resting on a version of the catalog, holds none among its sources, and outlives a deletion that withdraws it.
test('@lesson a marked turn\'s answer its agent\'s release rests on a version of the catalog keeps that version among its sources, as an agent\'s own answer does', WAITS, async (t) => {
    let typeId = '';
    const release = releaseDouble(() => ({ answer: releaseWritten(`${ORG} signed it, of the catalog's agreements.`, [1, { type: typeId, version: 1 }]), json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    const [agreement] = await world.h.scratch.sql<Array<{ type_id: string }>>`SELECT type_id FROM core.record_types WHERE project_id = ${PROJECT}
        AND type_name = 'agreement' AND version = 1`;
    typeId = agreement!.type_id;
    world.model.script = (attempt) => (attempt.purpose === 'reason' ? { text: JSON.stringify(valuesWritten()) } : undefined);
    const asked = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear', want: 'reason' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.deepEqual(release.calls.map((call) => call.schema.name), ['chat_release_last_answer'], 'the control: its agent\'s last answer released');
    const [kept] = await world.h.scratch.sql<Array<{ source_types: string[]; released: Uint8Array | null }>>`SELECT source_types, released FROM core.conversation_messages
        WHERE conversation_id = ${conversationId} AND role = 'answer'`;
    assert.deepEqual([kept!.released !== null, kept!.source_types], [true, [`${typeId}:1`]], 'released, the version among its sources');
});

// @lesson -- red with a turn released at its direct answer keeping nothing it asked remembered, asking a completion whatever it asks, failed
// whole by that completion's model unavailable after its names were shown, or written past an alarm there (services/core/src/answer/serve.ts,
// rememberedAfter, keepsNothing; services/masker/src/calls/releaseCall.ts, `remembers`; turnRoute.ts, its reply rendered again after the write).
test('@lesson a marked turn that asks to remember, answered by its release at its direct answer: the release\'s model says the turn asks it, a masked completion offered the tool keeps the fact in her words, written as any turn\'s; her reply lists it, rendered again once the write wrote it, the released answer opened in it; a marked turn that asks nothing pays no call more; that completion\'s model unavailable keeps nothing, its line naming it; an alarm there ends the turn, nothing written', WAITS, async (t) => {
    const asks = (prompt: string) => /The question: [^\n]*Remember that/u.test(prompt);
    const release = releaseDouble((call) => ({ answer: { ...directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), remembers: asks(call.prompt) }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    // The Space rotated past its page's epoch: the answer its thread keeps is sealed under a key no writing of its reply is under.
    await world.rotate();
    const fact = 'The boathouse key hangs by the door.';
    let declines = false;
    let fails = false;
    world.model.script = (attempt) => (attempt.purpose !== 'answer' ? undefined : fails ? { fail: 'TEST: unavailable' } : declines ? { declined: 'TEST: declined' }
        : { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact, said: ['the boathouse key hangs by the door'] }])) });
    const bound = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id = ${conversationId}`)[0]!.n;
    const before = { ...world.calls };
    const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.ok(asked.rendered !== null && JSON.stringify(asked.rendered).includes(WRITTEN), 'her reply opened, the released answer in it');
    assert.deepEqual([release.calls[0]!.schema.name, release.calls[0]!.prompt.includes(REMEMBERS_RULE)], ['chat_release_answer', true], 'her release asked whether her turn asks to keep anything');
    const memory = asked.result!.memory as { readonly offered: boolean; readonly remembered: ReadonlyArray<{ readonly text: string; readonly published: boolean; readonly readers: string }> };
    assert.deepEqual([memory.offered, memory.remembered.map((r) => [r.text, r.published, r.readers]), Object.hasOwn(memory, 'released')], [true, [[fact, true, 'members']], false],
        'her fact kept in her words, as any turn keeps one');
    assert.equal(await bound(), 1, 'written, bound to her turn');
    const [row] = await world.h.scratch.sql<Array<{ memory: unknown }>>`SELECT answer -> 'memory' AS memory FROM core.conversation_messages WHERE role = 'answer'`;
    assert.deepEqual(row!.memory, memory, 'her row the same');
    assert.deepEqual([world.calls.release - before.release, world.calls.completion - before.completion, world.calls.render - before.render], [1, 1, 1],
        'its release, the masked completion that keeps her fact, and her reply rendered again for it');
    const plain = { ...world.calls };
    const other = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(other.answer.status, 200, JSON.stringify([other.answer.body, other.answer.outcome]));
    assert.deepEqual(other.result!.memory, { offered: false, remembered: [] }, 'a turn that asks nothing keeps nothing');
    assert.deepEqual([world.calls.release - plain.release, world.calls.completion - plain.completion, world.calls.render - plain.render], [1, 0, 0], 'and pays no call more');
    assert.equal(await bound(), 1);
    // The masked completion its model declines, or that fails: the turn answered by its release all the same, nothing kept, and where it
    // failed its reply saying no tool was offered.
    declines = true;
    const declined = await world.chatted(session, conversationId, { text: `Remember that the boathouse is blue. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(declined.answer.status, 200, JSON.stringify([declined.answer.body, declined.answer.outcome]));
    assert.deepEqual([JSON.stringify(declined.rendered).includes(WRITTEN), declined.result!.memory], [true, { offered: true, remembered: [] }], 'released, its fact declined');
    fails = true;
    const failed = await world.chatted(session, conversationId, { text: `Remember that the boathouse is green. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(failed.answer.status, 200, JSON.stringify([failed.answer.body, failed.answer.outcome]));
    assert.deepEqual([JSON.stringify(failed.rendered).includes(WRITTEN), failed.result!.memory], [true, { offered: false, remembered: [] }], 'released, its completion failed: no tool offered');
    assert.equal((failed.answer.outcome as Record<string, unknown>).rememberFailed, 'model_unavailable', 'the failure on its line');
    assert.equal(await bound(), 1);
    // An alarm at that completion -- its call bound to another Space than its envelope -- ends the turn as any step's does: nothing written.
    [declines, fails] = [false, false];
    const messages = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.conversation_messages WHERE conversation_id = ${conversationId}`)[0]!.n;
    const written = await messages();
    world.hooks.beforeCompletion = (request) => ({ ...request, space: spaceIdOf('other') });
    const alarmed = await world.chatted(session, conversationId, { text: `Remember that the boathouse is red. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear' });
    world.hooks.beforeCompletion = undefined;
    assert.deepEqual([alarmed.answer.status >= 500, (alarmed.answer.outcome as Record<string, unknown>).maskerRefusal, await messages(), await bound()], [true, 'capability_scope_mismatch', written, 1],
        JSON.stringify([alarmed.answer.status, alarmed.answer.outcome]));
});

// @lesson -- red with a turn released at its direct answer proposing nothing its asker asks forgotten (prompts.ts, REMEMBERS_RULE's forgetting;
// serve.ts, rememberedAfter; turnRoute.ts, proposedOf): the release's model told that a turn asking to forget asks the tool, the masked completion
// after it proposes the fact by the id its thread lists, her reply lists it, and the turn deletes nothing.
test('@lesson a marked turn that asks to forget a fact its thread kept, answered by its release at its direct answer: the masked completion offered the tool proposes the fact by its id, her reply lists it, nothing deleted', WAITS, async (t) => {
    const asks = (prompt: string) => /The question: [^\n]*Forget/u.test(prompt);
    const release = releaseDouble((call) => ({ answer: { ...directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), remembers: asks(call.prompt) }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    world.model.script = (attempt) => (attempt.purpose !== 'answer' ? undefined
        : { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact: 'The boathouse key hangs by the door.', said: ['the boathouse key hangs by the door'] }])) });
    const kept = await world.chatted(session, conversationId, { text: 'Remember that the boathouse key hangs by the door.' });
    assert.equal(kept.answer.status, 200, JSON.stringify([kept.answer.body, kept.answer.outcome]));
    const fact = (kept.result!.memory as { readonly remembered: ReadonlyArray<{ readonly memoryId: string }> }).remembered[0]!.memoryId;
    world.model.script = (attempt) => (attempt.purpose !== 'answer' ? undefined : { text: JSON.stringify(chatWritten('Forgotten.', [1], [], [fact])) });
    const before = { ...world.calls };
    const asked = await world.chatted(session, conversationId, { text: `Forget where the boathouse key hangs. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.ok(asked.rendered !== null && JSON.stringify(asked.rendered).includes(WRITTEN), 'her reply opened, the released answer in it');
    assert.ok(release.calls.at(-1)!.prompt.includes('or to forget something kept'), 'her release asked whether her turn asks to forget');
    assert.deepEqual([world.calls.release - before.release, world.calls.completion - before.completion], [1, 1], 'its release, and the masked completion offered the tool');
    const memory = asked.result!.memory as { readonly forget?: ReadonlyArray<{ readonly id: string; readonly forgetBy: string }> };
    assert.deepEqual(memory.forget?.map((p) => [p.id, p.forgetBy]), [[fact, 'you']], 'the fact proposed by the id her thread lists, hers to forget');
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    assert.equal(n, 1, 'nothing deleted');
});

// @lesson -- red with a marked turn's release at its direct answer, or the masked completion after it, showing a fact its thread lists by its
// document's id where its search shows it too (services/core/src/answer/serve.ts, `numbered`): two ids of one memory in one prompt, its thread's
// and its row's.
test('@lesson a marked turn\'s release and the masked completion its release asks after it show a fact its thread lists, which its search shows too, by the fact\'s id alone, the release at its direct answer', WAITS, async (t) => {
    const asks = (prompt: string) => /The question: [^\n]*Forget/u.test(prompt);
    const release = releaseDouble((call) => ({ answer: { ...directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), remembers: asks(call.prompt) }, json: true }));
    const { world, session, worker, conversationId } = await withThePage(t, release);
    world.model.script = (attempt) => (attempt.purpose !== 'answer' ? undefined
        : { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact: 'The boathouse key hangs by the door.', said: ['the boathouse key hangs by the door'] }])) });
    const kept = await world.chatted(session, conversationId, { text: 'Remember that the boathouse key hangs by the door.' });
    assert.equal(kept.answer.status, 200, JSON.stringify([kept.answer.body, kept.answer.outcome]));
    const fact = (kept.result!.memory as { readonly remembered: ReadonlyArray<{ readonly memoryId: string }> }).remembered[0]!.memoryId;
    await worker.settled();
    const [{ document_id: documentId }] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${fact}`}`;
    world.model.script = (attempt) => (attempt.purpose !== 'answer' ? undefined : { text: JSON.stringify(chatWritten('Forgotten.', [1], [], [fact])) });
    const asked = await world.chatted(session, conversationId, { text: `Forget where the boathouse key hangs. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    const shown: ReadonlyArray<readonly [string, string]> = [['its release', release.calls.at(-1)!.prompt], ['the completion after it', world.model.attempts.at(-1)!.prompt]];
    for (const [what, prompt] of shown) {
        assert.ok(prompt.includes(`document ${fact}, page`) || prompt.includes(`document ${documentId}, page`), `the control: ${what} shows the fact's row`);
        assert.ok(prompt.includes(`document ${fact}, page`) && !prompt.includes(documentId), `${what}: the fact's row by its id alone`);
    }
});

/** The release's double on REMEMBERS_RULE: the question asks to keep something, and no step its prompt shows kept or forgot anything. */
const leftToKeep = (prompt: string) => /The question: [^\n]*Remember that/u.test(prompt) && !/Your answer: [^\n]*"(?:remember|forget)":\[[^\]]/u.test(prompt);

// The facts a lesson's model keeps, and the answer of an agent's step that keeps or forgets some, which a step after it reads as its own.
const KEY = { fact: 'The boathouse key hangs by the door.', said: ['the boathouse key hangs by the door'] };
const GATE = { fact: 'The gate code is blue.', said: ['the gate code is blue'] };
const stepAnswer = (remember: readonly unknown[], forget: readonly string[] = [], from = 'memory') => ({
    tool: 'answer', call: null, answer: { text: from === 'memory' ? 'The lease was signed on 3 March 2025.' : 'The memory does not say.', rows: from === 'memory' ? [1] : [], from, remember: factsWritten(remember as WrittenFact[]), forget },
});

// @lesson -- red with a turn keeping one step's facts alone, a later step's in place of an earlier's, or a fact two steps keep in the same
// words kept twice (services/core/src/answer/serve.ts, withFacts): what its asker asked kept or forgotten lost where its agent's steps
// handle it in parts.
test('@lesson a turn whose agent\'s steps each keep or forget part of what its asker asks keeps every fact and proposes forgotten every memory they handle, a fact two steps keep in the same words once', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    let steps: unknown[] = [];
    world.model.script = (attempt) => (attempt.purpose !== 'reason' ? undefined : { text: JSON.stringify(steps.shift() ?? stepAnswer([])) });
    const written = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id = ${conversationId}`)[0]!.n;
    const ask = async (text: string, two: unknown[]) => {
        steps = two;
        const asked = await world.chatted(session, conversationId, { text }, { want: 'reason' });
        assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
        assert.equal(steps.length, 0, 'the control: both steps asked');
        return asked.result!.memory as { remembered: Array<{ memoryId: string; text: string }>; forget?: unknown };
    };
    const parts = await ask(`Remember that the boathouse key hangs by the door and that the gate code is blue. ${QUESTION}`, [stepAnswer([KEY]), stepAnswer([GATE])]);
    assert.deepEqual([parts.remembered.map((r) => r.text).sort(), await written()], [[KEY.fact, GATE.fact], 2], 'each step\'s fact kept');
    const shed = { fact: 'The shed is green.', said: ['the shed is green'] };
    const again = await ask(`Remember that the shed is green and that the boathouse key hangs by the door. ${QUESTION}`, [stepAnswer([shed]), stepAnswer([shed, KEY])]);
    assert.deepEqual([again.remembered.map((r) => r.text).sort(), await written()], [[KEY.fact, shed.fact], 4], 'a fact two steps keep in the same words once');
    const key = parts.remembered.find((r) => r.text === KEY.fact)!.memoryId;
    const mill = { fact: 'The mill is shut.', said: ['the mill is shut'] };
    const forgets = await ask(`Forget where the boathouse key hangs, and remember that the mill is shut. ${QUESTION}`, [stepAnswer([], [key]), stepAnswer([mill])]);
    assert.deepEqual([forgets.remembered.map((r) => r.text), (forgets.forget as ReadonlyArray<{ id: string; forgetBy: string }>).map((p) => [p.id, p.forgetBy])],
        [[mill.fact], [[key, 'you']]], 'a step\'s forget proposed beside a later step\'s fact');
});

// @lesson -- red with facts told apart by their masked text, or by place, not by their words' marks (services/masker/src/calls/completion.ts,
// factMark's `sameAs`; serve.ts, withFacts): a fact holding a value kept twice where two steps wrote it in the same words, a fact one step
// left unsaid and the next kept told not kept beside its memory and offered again, or two facts of no form told as one.
test('@lesson an agent\'s steps writing a fact holding an amount in the same words keep it once; a fact one step left unsaid and the next kept is told kept alone; two facts of no form, one a step, both told', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    let steps: unknown[] = [];
    world.model.script = (attempt) => (attempt.purpose !== 'reason' ? undefined : { text: JSON.stringify(steps.shift() ?? stepAnswer([])) });
    const written = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id = ${conversationId}`)[0]!.n;
    const ask = async (text: string, two: unknown[]) => {
        steps = two;
        const asked = await world.chatted(session, conversationId, { text }, { want: 'reason' });
        assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
        assert.equal(steps.length, 0, 'the control: both steps asked');
        return asked.result!.memory as { remembered: Array<{ text: string }>; notKept?: Array<{ place: number; why: string }> };
    };
    const rent = { fact: 'The boathouse rent is 1,200 EUR.', said: ['the boathouse rent is 1,200 EUR'] };
    const amount = await ask(`Remember that the boathouse rent is 1,200 EUR. ${QUESTION}`, [stepAnswer([rent]), stepAnswer([rent])]);
    assert.deepEqual([amount.remembered.length, /\[AMOUNT_[0-9a-f]{16}_1\]/u.test(amount.remembered[0]?.text ?? ''), await written()], [1, true, 1], 'the amount\'s fact kept once');
    const unsaid = await ask(`Remember that the boathouse key hangs by the door. ${QUESTION}`, [stepAnswer([{ fact: KEY.fact, said: ['the boathouse key hangs'] }]), stepAnswer([KEY])]);
    assert.deepEqual([unsaid.remembered.map((r) => r.text), unsaid.notKept ?? [], await written()], [[KEY.fact], [], 2], 'kept, and not told not kept');
    const forms = await ask(`Remember that the shed is green and the mill is shut. ${QUESTION}`,
        [stepAnswer([{ fact: 'The shed is green.', said: 'the shed is green' }]), stepAnswer([{ fact: 'The mill is shut.', said: 'the mill is shut' }])]);
    assert.deepEqual((forms.notKept ?? []).map((f) => f.why), ['form', 'form'], 'each told');
});

// @lesson -- red with a later completion of a turn not told what an earlier one kept (services/core/src/answer/serve.ts, the agent's first
// context's `kept`, rememberedAfter's; prompts.ts, KEPT_HEAD): a fact kept again in other words, by the agent after a masked direct answer,
// or by the remember completion after a step and its release.
test('@lesson a fact a turn kept is told every later completion of it, which keeps it not again: the agent after a masked direct answer that kept it, the remember completion after a step that kept it and a release that asks the rest', WAITS, async (t) => {
    const told = (prompt: string, fact: string) => prompt.includes(KEPT_HEAD) && prompt.includes(`- ${fact}`);
    const other = { fact: 'the boathouse key hangs by the door', said: ['the boathouse key hangs by the door'] };
    {
        const { world, session, conversationId } = await withThePage(t);
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('The memory does not say.', [], [KEY], [], 'unknown')) };
            if (attempt.purpose !== 'reason') return undefined;
            return { text: JSON.stringify(stepAnswer(told(attempt.prompt, KEY.fact) ? [] : [other])) };
        };
        const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}` });
        assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
        const memory = asked.result!.memory as { remembered: Array<{ text: string }> };
        assert.ok(world.model.attempts.some((a) => a.purpose === 'reason'), 'the control: its agent read on after the direct answer');
        assert.deepEqual(memory.remembered.map((r) => r.text), [KEY.fact], 'the direct answer\'s fact, once');
    }
    {
        const release = releaseDouble(() => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: true }, json: true }));
        const { world, session, conversationId } = await withThePage(t, release);
        const steps: unknown[] = [stepAnswer([KEY], [], 'knowledge')];
        let toldAfter = false;
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') {
                toldAfter = told(attempt.prompt, KEY.fact);
                return { text: JSON.stringify(chatWritten('Noted.', [1], toldAfter ? [GATE] : [other, GATE])) };
            }
            return attempt.purpose === 'reason' ? { text: JSON.stringify(steps.shift() ?? valuesWritten()) } : undefined;
        };
        const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door and that the gate code is blue. ${QUESTION}`, ...markOf([ORG]) },
            { consent: 'clear', want: 'reason' });
        assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
        const memory = asked.result!.memory as { remembered: Array<{ text: string }> };
        assert.deepEqual([toldAfter, memory.remembered.map((r) => r.text)], [true, [KEY.fact, GATE.fact]], 'the step\'s fact told the completion after the release, kept once beside the rest');
    }
});

// @lesson -- red with a step's fact taken for all its turn asks before the release, or a remember completion that writes no answer read as
// one that kept nothing (serve.ts, releaseAt's `remembers`, withFacts, rememberedAfter's REMEMBER_UNUSABLE): a fact its asker asked kept lost,
// or a request to remember lost with no word on its line.
test('@lesson a marked turn whose agent\'s step kept part of what its asker asks before its release: the remember completion its release\'s model asks keeps the rest, the step\'s fact not twice; one that writes no answer keeps nothing, its line saying so', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: true }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    let steps: unknown[] = [];
    let after: 'facts' | 'unusable' = 'facts';
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: after === 'facts' ? JSON.stringify(chatWritten('Noted.', [1], [KEY, GATE])) : 'Noted, I will keep it.' };
        return attempt.purpose === 'reason' ? { text: JSON.stringify(steps.shift() ?? valuesWritten()) } : undefined;
    };
    const written = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id = ${conversationId}`)[0]!.n;
    steps = [stepAnswer([KEY], [], 'knowledge')];
    const before = { ...world.calls };
    const rest = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door and that the gate code is blue. ${QUESTION}`, ...markOf([ORG]) },
        { consent: 'clear', want: 'reason' });
    assert.equal(rest.answer.status, 200, JSON.stringify([rest.answer.body, rest.answer.outcome]));
    const memory = rest.result!.memory as { offered: boolean; remembered: Array<{ text: string }> };
    assert.deepEqual([memory.remembered.map((r) => r.text).sort(), await written(), world.calls.release - before.release], [[KEY.fact, GATE.fact], 2, 1],
        'the step\'s fact and the rest, each once');
    after = 'unusable';
    steps = [stepAnswer([], [], 'knowledge')];
    const unusable = await world.chatted(session, conversationId, { text: `Remember that the shed is green. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear', want: 'reason' });
    assert.equal(unusable.answer.status, 200, JSON.stringify([unusable.answer.body, unusable.answer.outcome]));
    assert.deepEqual([unusable.result!.memory, (unusable.answer.outcome as Record<string, unknown>).rememberFailed, await written()],
        [{ offered: true, remembered: [] }, 'model_unusable', 2], 'nothing kept, the tool offered, the failure on its line');
});

// @lesson -- red with a remember completion's failure after a release taking back what its turn's steps told (serve.ts, rememberedAfter's
// `offered` and `agentText`): a fact a step kept after reading an agent's text published to the Space, its thread left unmarked.
test('@lesson a marked turn whose agent\'s step kept a fact after reading an agent\'s text, its remember completion after the release unavailable: the fact kept private, the thread marked, the tool said offered, the failure on its line', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: true }, json: true }));
    const { world, session, worker } = await withThePage(t, release);
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(key, `${ORG} signed the lease of the boathouse, its agent wrote.`, { publishToSpace: true })).status, 202);
    await worker.settled();
    const turn = async (fails: boolean) => {
        const conversationId = await world.conversation(session);
        const steps: unknown[] = [stepAnswer([KEY], [], 'knowledge')];
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? (fails ? { fail: 'TEST: unavailable' } : { text: JSON.stringify(chatWritten('Noted.', [1], [GATE])) })
            : attempt.purpose === 'reason' ? { text: JSON.stringify(steps.shift() ?? valuesWritten()) } : undefined);
        const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door and that the gate code is blue. ${QUESTION}`, ...markOf([ORG]) },
            { consent: 'clear', want: 'reason' });
        assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
        const [{ marked }] = await world.h.scratch.sql<Array<{ marked: boolean }>>`SELECT agent_text AS marked FROM core.conversations WHERE conversation_id = ${conversationId}`;
        const memory = asked.result!.memory as { offered: boolean; remembered: Array<{ text: string; published: boolean; keptPrivate?: string }> };
        return { memory, marked, failed: (asked.answer.outcome as Record<string, unknown>).rememberFailed ?? null };
    };
    const control = await turn(false);
    assert.deepEqual([control.memory.offered, control.memory.remembered.map((r) => [r.text, r.published, r.keptPrivate]), control.marked],
        [true, [[KEY.fact, false, 'agent_text'], [GATE.fact, false, 'agent_text']], true], 'the control: both kept private, the thread marked');
    const failed = await turn(true);
    assert.deepEqual([failed.memory.offered, failed.memory.remembered.map((r) => [r.text, r.published, r.keptPrivate]), failed.marked, failed.failed],
        [true, [[KEY.fact, false, 'agent_text']], true, 'model_unavailable'], 'the step\'s fact kept private, the thread marked, the failure on its line');
});

// @lesson -- red with an agent's released turn keeping nothing its asker asked remembered where no step of it did (serve.ts,
// rememberedAfter at the agent's release): her fact lost, though her release said her turn asked it; or, that completion failing, her reply
// saying the tool was offered, as if its model kept nothing by choice, because a step before it was.
test('@lesson an agent\'s marked turn whose steps remembered nothing, its release saying the turn asks to keep a fact: the masked completion offered the tool after it keeps it, as at the direct answer; that completion\'s model unavailable, her reply says no tool was offered, though her steps were', WAITS, async (t) => {
    const release = releaseDouble((call) => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: /The question: [^\n]*Remember that/u.test(call.prompt) }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    const fact = 'The boathouse key hangs by the door.';
    world.model.script = (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact, said: ['the boathouse key hangs by the door'] }])) } : attempt.purpose === 'reason' ? { text: JSON.stringify(valuesWritten()) } : undefined);
    const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear', want: 'reason' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.equal(release.calls.length, 1, 'the control: its agent asked its release at once');
    assert.deepEqual([release.calls[0]!.schema.name, release.calls[0]!.prompt.includes(REMEMBERS_RULE)], ['chat_release_last_answer', true], 'its release asked whether her turn asks to keep anything');
    const memory = asked.result!.memory as { readonly offered: boolean; readonly remembered: ReadonlyArray<{ readonly text: string }> };
    assert.deepEqual([memory.offered, memory.remembered.map((r) => r.text)], [true, [fact]]);
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id = ${conversationId}`;
    assert.equal(n, 1);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { fail: 'TEST: unavailable' } : attempt.purpose === 'reason' ? { text: JSON.stringify(valuesWritten()) } : undefined);
    const failed = await world.chatted(session, conversationId, { text: `Remember that the boathouse is green. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear', want: 'reason' });
    assert.equal(failed.answer.status, 200, JSON.stringify([failed.answer.body, failed.answer.outcome]));
    assert.deepEqual([failed.result!.memory, (failed.answer.outcome as Record<string, unknown>).rememberFailed], [{ offered: false, remembered: [] }, 'model_unavailable']);
});

// @lesson -- red with a release's ask read loosely (services/masker/src/calls/releaseCall.ts, writtenAnswer's `remembers`): an answer
// whose model wrote no boolean taken as one, its turn answered by the release and asked a completion on a word of no form.
test('@lesson a release whose model writes its ask of no form answers not: the turn reads on masked, its agent offered the tool keeping her fact', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: { ...directWritten(`${ORG} signed it, ${WRITTEN}.`, [1]), remembers: 'yes' }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    const fact = 'The boathouse key hangs by the door.';
    world.model.script = (attempt) => (attempt.purpose === 'reason' ? { text: JSON.stringify({ tool: 'answer', call: null, answer: {
        text: 'Noted.', rows: [], from: 'knowledge', remember: factsWritten([{ fact, said: ['the boathouse key hangs by the door'] }]), forget: [] } }) } : undefined);
    const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}`, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.equal(release.calls.length, 1, 'the control: its release was asked');
    assert.ok(!JSON.stringify([asked.answer.body, asked.rendered]).includes(WRITTEN), 'what its release wrote nowhere');
    const memory = asked.result!.memory as { readonly offered: boolean; readonly remembered: ReadonlyArray<{ readonly text: string }> };
    assert.deepEqual([memory.offered, memory.remembered.map((r) => r.text)], [true, [fact]], 'kept by its agent\'s masked answer');
});

// @lesson -- red with a released turn dropping a fact a step of its agent remembered before its release (services/core/src/answer/serve.ts,
// toldOf), or its reply left as its release sealed it on the mark its first statement read once another turn of its thread moved it
// (turnRoute.ts, the reply rendered again): her fact lost, or told published where her row keeps it private.
test('@lesson two turns of one thread: her marked turn, a step of its agent remembering a fact before its release answers, keeps it, private once an agent\'s turn marked the thread before her write, and asks no completion more where its release\'s model reads the step kept it; her reply, rendered again for what the write decided, says so and opens, her row the same, the fact written, her history in clear opening the answer', WAITS, async (t) => {
    const release = releaseDouble((call) => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: leftToKeep(call.prompt) }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    const fact = 'The boathouse key hangs by the door.';
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('Noted.', [1])) };
        step += 1;
        return { text: JSON.stringify(step > 1 ? valuesWritten() : { tool: 'answer', call: null, answer: {
            text: 'The memory does not say.', rows: [], from: 'knowledge', remember: [{ fact, said: ['the boathouse key hangs by the door'], replaces: null }], forget: [] } }) };
    };
    const remembered: number[] = [];
    world.hooks.onTurn = async () => {
        world.hooks.onTurn = undefined;
        const other = await world.chatted(session, conversationId, { text: 'The boathouse is blue, the agent notes.', speaker: 'agent' });
        assert.equal(other.answer.status, 200, JSON.stringify(other.answer.body));
        world.hooks.onCompletion = (_request, answer) => { if (answer.step.kind === 'answer') remembered.push(answer.step.remembered?.length ?? 0); };
    };
    const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}`, ...markOf([ORG]) },
        { consent: 'clear', want: 'reason' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.deepEqual([remembered, release.calls.length], [[1], 1], 'the control: a step of her agent remembered the fact, then her release answered');
    const [{ marked }] = await world.h.scratch.sql<Array<{ marked: boolean }>>`SELECT agent_text AS marked FROM core.conversations WHERE conversation_id = ${conversationId}`;
    assert.equal(marked, true, 'the control: the agent\'s turn marked the thread before her write');
    assert.ok(asked.rendered !== null && JSON.stringify(asked.rendered).includes(ORG), 'her reply opened, rendered again for what the write decided');
    const memory = asked.result!.memory as { readonly offered: boolean; readonly remembered: ReadonlyArray<Record<string, unknown>> };
    assert.deepEqual([memory.offered, memory.remembered.map(({ memoryId: _id, ...kept }) => kept)],
        [true, [{ text: fact, published: false, readers: 'you', keptPrivate: 'agent_text', ifPublished: 'members' }]], 'kept, private by the mark the write held');
    const [row] = await world.h.scratch.sql<Array<{ memory: unknown }>>`
        SELECT answer -> 'memory' AS memory FROM core.conversation_messages WHERE conversation_id = ${conversationId} AND role = 'answer' ORDER BY position DESC LIMIT 1`;
    assert.deepEqual(row!.memory, asked.result!.memory, 'her row the same');
    const [{ bound }] = await world.h.scratch.sql<Array<{ bound: number }>>`SELECT count(*)::int AS bound FROM core.memory_ids WHERE conversation_id = ${conversationId}`;
    assert.equal(bound, 1, 'the fact written');
    const read = await world.history(session, conversationId);
    assert.ok(read.rendered !== null && JSON.stringify(read.rendered.data.at(-1)).includes(ORG), `her history in clear opens her released answer: ${read.refused}`);
});

/** What a turn remembered as its thread keeps it: its answer's message's memory in its history, masked, and in clear. */
async function memoryInHistory(world: SealedWorld, session: Awaited<ReturnType<SealedWorld['signIn']>>, conversationId: string) {
    const masked = await world.maskedHistory(session, conversationId);
    const clear = await world.history(session, conversationId);
    const last = (page: { readonly data: ReadonlyArray<Record<string, unknown>> } | null) => page?.data.filter((m) => m.memory !== undefined).at(-1)?.memory;
    return { masked: last(masked.page), clear: last(clear.page) };
}

// @lesson -- red with a fact its agent's later step writes again naming the memory it replaces dropped whole (services/core/src/answer/
// serve.ts, withFacts): the turn kept the fact and bound nothing, though a step named the memory it replaces.
test('@lesson a fact two steps of a turn\'s agent keep in the same words, the later naming the memory it replaces: kept once and bound, which its reply and its history masked and in clear say alike', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const [page] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents`;
    const replaces = { document: page!.document_id, because: 'changed' };
    const steps: unknown[] = [stepAnswer([KEY]), stepAnswer([{ ...KEY, replaces }])];
    world.model.script = (attempt) => (attempt.purpose !== 'reason' ? undefined : { text: JSON.stringify(steps.shift() ?? stepAnswer([])) });
    const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}` }, { want: 'reason' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.equal(steps.length, 0, 'the control: both steps asked');
    const memory = asked.result!.memory as { readonly remembered: ReadonlyArray<{ readonly memoryId: string; readonly text: string; readonly replaces?: unknown; readonly replacement?: string }> };
    assert.deepEqual(memory.remembered.map((r) => [r.text, r.replaces, r.replacement]), [[KEY.fact, replaces, 'bound']]);
    const [job] = await world.h.scratch.sql<Array<{ document: string | null }>>`SELECT replaces_document AS document FROM core.ingest_jobs WHERE memory_id = ${memory.remembered[0]!.memoryId}`;
    assert.equal(job!.document, page!.document_id, 'its write bound it');
    assert.deepEqual(await memoryInHistory(world, session, conversationId), { masked: asked.result!.memory, clear: asked.result!.memory });
});

// @lesson -- red with the completion after a release keeping its facts without the memory each replaces (serve.ts, rememberedAfter; the
// turn's facts, turnRoute.ts): a marked turn its release answered replaced nothing its asker asked replaced.
test('@lesson a marked turn its release answers, whose remember completion after it names the memory a fact replaces: bound, which its reply and its history masked and in clear say alike', WAITS, async (t) => {
    const release = releaseDouble((call) => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: leftToKeep(call.prompt) }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    const [page] = await world.h.scratch.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents`;
    const replaces = { document: page!.document_id, because: 'wrong' };
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('Noted.', [1], [{ ...KEY, replaces }])) };
        if (attempt.purpose !== 'reason') return undefined;
        step += 1;
        return { text: JSON.stringify(step > 1 ? valuesWritten() : stepAnswer([], [], 'knowledge')) };
    };
    const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}`, ...markOf([ORG]) },
        { consent: 'clear', want: 'reason' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.equal(release.calls.length, 1, 'the control: her release answered');
    const memory = asked.result!.memory as { readonly remembered: ReadonlyArray<{ readonly text: string; readonly replaces?: unknown; readonly replacement?: string }> };
    assert.deepEqual(memory.remembered.map((r) => [r.text, r.replaces, r.replacement]), [[KEY.fact, replaces, 'bound']]);
    assert.deepEqual(await memoryInHistory(world, session, conversationId), { masked: asked.result!.memory, clear: asked.result!.memory });
});

// @lesson -- red with a kept fact's id refused as the memory a fact replaces where the completion after a release or an agent's answer step
// names it (packages/masker-wire, isShownReplacement; the masker's rememberOf), or left out of the ids those completions were shown
// (turnRoute.ts, shownOf): her correction of a fact said earlier, in a marked turn or by her agent, kept beside it, replacing nothing.
test('@lesson a fact kept earlier in the thread, corrected by its id as the thread lists it, by the completion after a marked turn\'s release and then by an agent\'s answer step: each correction bound, its reply and its history masked and in clear saying so', WAITS, async (t) => {
    const release = releaseDouble((call) => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: leftToKeep(call.prompt) }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [1], [KEY])) } : undefined);
    const first = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}` });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    type Kept = { readonly memoryId: string; readonly text: string; readonly replaces?: unknown; readonly replacement?: string };
    const key = (first.result!.memory as { readonly remembered: readonly Kept[] }).remembered[0]!.memoryId;
    const listed: string[] = [];
    const told = (prompt: string, fact: string) => { if (prompt.includes(`Kept, its id ${fact}: `)) listed.push(fact); };
    // In a marked turn: its agent's first step an answer of the model's knowledge, its second asks for the names, released; the masked
    // completion after the release names the fact it corrects by its id.
    const SHED = { fact: 'The boathouse key hangs in the shed.', said: ['the boathouse key hangs in the shed'] };
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') {
            told(attempt.prompt, key);
            return { text: JSON.stringify(chatWritten('Noted.', [1], [{ ...SHED, replaces: { document: key, because: 'wrong' } }])) };
        }
        if (attempt.purpose !== 'reason') return undefined;
        step += 1;
        return { text: JSON.stringify(step > 1 ? valuesWritten() : stepAnswer([], [], 'knowledge')) };
    };
    const released = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs in the shed. ${QUESTION}`, ...markOf([ORG]) },
        { consent: 'clear', want: 'reason' });
    assert.equal(released.answer.status, 200, JSON.stringify([released.answer.body, released.answer.outcome]));
    assert.equal(release.calls.length, 1, 'the control: her release answered');
    const shed = released.result!.memory as { readonly remembered: readonly Kept[] };
    assert.deepEqual(shed.remembered.map((r) => [r.text, r.replaces, r.replacement]), [[SHED.fact, { document: key, because: 'wrong' }, 'bound']], 'after the release');
    assert.deepEqual(await memoryInHistory(world, session, conversationId), { masked: released.result!.memory, clear: released.result!.memory });
    // Her agent's answer step names the correction it corrects in turn, by its id.
    const PORCH = { fact: 'The boathouse key hangs on the porch.', said: ['the boathouse key hangs on the porch'] };
    const corrected = shed.remembered[0]!.memoryId;
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        told(attempt.prompt, corrected);
        return { text: JSON.stringify(stepAnswer([{ ...PORCH, replaces: { document: corrected, because: 'changed' } }])) };
    };
    const agent = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs on the porch. ${QUESTION}` }, { want: 'reason' });
    assert.equal(agent.answer.status, 200, JSON.stringify([agent.answer.body, agent.answer.outcome]));
    const porch = agent.result!.memory as { readonly remembered: readonly Kept[] };
    assert.deepEqual(porch.remembered.map((r) => [r.text, r.replaces, r.replacement]), [[PORCH.fact, { document: corrected, because: 'changed' }, 'bound']], 'by her agent\'s step');
    assert.deepEqual(await memoryInHistory(world, session, conversationId), { masked: agent.result!.memory, clear: agent.result!.memory });
    assert.deepEqual([...new Set(listed)], [key, corrected], 'the control: each completion\'s thread listed the fact it corrects, by its id');
});

// @lesson -- red with a step that handled nothing of what its turn asks kept taken for one that did (services/core/src/answer/serve.ts,
// completeOn's `handled`): her fact lost where her agent's answer step kept, refused and forgot none before its release; or a step that
// refused a fact, or asked a memory forgotten, before the release told again beside what the completion after it does.
test('@lesson three marked turns of one thread, each an agent\'s answer step sent back, then its release reading what is left to keep: a step that handled nothing leaves her fact to the masked completion after the release, which keeps it; a step that refused a fact, or asked a memory forgotten, handled it, and no completion asks it again, her reply telling it once', WAITS, async (t) => {
    const release = releaseDouble((call) => ({ answer: { ...releaseWritten(`${ORG} signed it.`, [1]), remembers: leftToKeep(call.prompt) }, json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    const fact = 'The boathouse key hangs by the door.';
    const question = `Remember that the boathouse key hangs by the door. ${QUESTION}`;
    // Each turn: its agent's first step an answer of the model's knowledge, sent back for its reads (agent.ts, AGENT_LEAST_READS), the tool's
    // members as `tool` writes them; its second asks for the names, released; a masked completion after the release keeps the fact.
    const turn = async (tool: { readonly remember: readonly unknown[]; readonly forget: readonly string[] }) => {
        let step = 0;
        const after = { completions: 0 };
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') {
                after.completions += 1;
                return { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact, said: ['the boathouse key hangs by the door'] }])) };
            }
            if (attempt.purpose !== 'reason') return undefined;
            step += 1;
            return { text: JSON.stringify(step > 1 ? valuesWritten() : { tool: 'answer', call: null, answer: { text: 'The memory does not say.', rows: [], from: 'knowledge', ...tool } }) };
        };
        const releases = release.calls.length;
        const asked = await world.chatted(session, conversationId, { text: question, ...markOf([ORG]) }, { consent: 'clear', want: 'reason' });
        assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
        assert.deepEqual([step, release.calls.length - releases], [2, 1], 'the control: two steps of her agent, then her release answered');
        return { memory: asked.result!.memory as Readonly<Record<string, unknown>>, completions: after.completions, message: asked.message };
    };
    const bound = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id = ${conversationId}`)[0]!.n;
    const nothing = await turn({ remember: [], forget: [] });
    const kept = nothing.memory.remembered as ReadonlyArray<{ readonly memoryId: string; readonly text: string }>;
    assert.deepEqual([nothing.completions, kept.map((k) => k.text), await bound()], [1, [fact], 1], 'a step that handled nothing: the completion after the release keeps her fact');
    const refused = await turn({ remember: factsWritten([{ fact: 'The boathouse is painted purple.', said: ['the boathouse is painted purple'] }]), forget: [] });
    assert.deepEqual([refused.completions, refused.memory.remembered, (refused.memory.notKept as readonly unknown[]).length, await bound()], [0, [], 1, 1],
        'a step that refused a fact unsaid handled it: no completion after the release, the refusal told once, nothing written');
    const forgot = await turn({ remember: [], forget: [kept[0]!.memoryId] });
    assert.deepEqual([forgot.completions, forgot.memory.remembered, (forgot.memory.forget as ReadonlyArray<{ id: string; forgetBy: string }>).map((p) => [p.id, p.forgetBy]), await bound()],
        [0, [], [[kept[0]!.memoryId, 'you']], 1], 'a step that asked her fact forgotten handled it: no completion after the release, the fact proposed, nothing deleted');
    const documents = async () => (await world.h.scratch.sql<Array<{ documents: number }>>`SELECT count(*)::int AS documents FROM core.documents WHERE source_doc = ${`mem_${kept[0]!.memoryId}`}`)[0]!.documents;
    assert.equal(await documents(), 1, 'her fact\'s memory kept until she confirms');
    const confirmed = await world.forgot(session, conversationId, forgot.message, [kept[0]!.memoryId]);
    assert.deepEqual([confirmed.status, confirmed.body, await documents(), await bound()], [200, { forgotten: [kept[0]!.memoryId], notForgotten: [] }, 0, 0], 'confirmed: deleted, its id\'s row with it');
});

// @lesson -- red with a later step that handled nothing taking the place of one that did (services/core/src/answer/serve.ts, completeOn's
// `handled`): her fact, kept by her agent's answer step sent back, lost at its next answer, which keeps, refuses and forgets none.
test('@lesson an agent\'s turn whose answer step keeps her fact and is sent back for its first search, its next answer keeping, refusing and forgetting none: her fact kept, written once', WAITS, async (t) => {
    const { world, session, conversationId } = await withThePage(t);
    const fact = 'The boathouse key hangs by the door.';
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        step += 1;
        const remember = step === 1 ? factsWritten([{ fact, said: ['the boathouse key hangs by the door'] }]) : [];
        return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: 'The lease was signed on 3 March 2025.', rows: [1], from: 'memory', remember, forget: [] } }) };
    };
    const asked = await world.chatted(session, conversationId, { text: `Remember that the boathouse key hangs by the door. ${QUESTION}` }, { want: 'reason' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.equal(step, 2, 'the control: her agent\'s first answer sent back, its second taken');
    const memory = asked.result!.memory as { readonly remembered: ReadonlyArray<{ readonly text: string }> };
    const [{ n }] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memory_ids WHERE conversation_id = ${conversationId}`;
    assert.deepEqual([memory.remembered.map((r) => r.text), n], [[fact], 1]);
});

// @lesson -- red with a turn released off the record asked whether it remembers (serve.ts, releaseAt's `remembers`): no turn of it keeps anything.
test('@lesson a marked turn released in a conversation off the record says it is off the record, its release never asked whether the turn asks to keep anything', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const { world, session } = await withThePage(t, release);
    const conversationId = await world.conversation(session, { offRecord: true });
    world.model.script = () => undefined;
    const asked = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(asked.answer.status, 200, JSON.stringify([asked.answer.body, asked.answer.outcome]));
    assert.equal(release.calls.length, 1, 'the control: released');
    assert.equal(release.calls[0]!.schema.name, 'search_answer', 'its release asked as a search\'s, no `remembers`');
    assert.deepEqual(asked.result!.memory, { offered: false, offRecord: true, remembered: [] });
});

/** A result of the thread's as its row keeps it, and opened by the masker's key, which the core has not: its handle, its kind and what it came to. */
type KeptResult = { handle: string; kind: 'number'; of: number; families: never[]; sealed: string };
function openedResult(world: SealedWorld, result: KeptResult) {
    const [, namespace, counter] = /^\[RESULT_([0-9a-f]{16})_([0-9]+)\]$/u.exec(result.handle)!;
    const key = epochKey(world);
    try {
        const opened = openComputationResult(key, { workspace: PROJECT, space: SPACE, namespace: namespace!, counter: Number(counter), kind: result.kind, of: result.of, families: result.families },
            Buffer.from(result.sealed, 'base64url'));
        return opened.kind === 'number' ? [opened.defined, opened.value, opened.unit] : opened;
    } finally {
        key.fill(0);
    }
}

// @lesson -- red with an answer's results left in its request (services/core/src/answer/serve.ts, served's `handled`; turnRoute.ts,
// answerMessage): the history could not render the values its answer computed.
test('@lesson an agent\'s answer keeps the results its handles name, each as the masker sealed it under the Space\'s epoch, beside its handle, kind and size, masked or in clear: the core stores them and reads none', WAITS, async (t) => {
    for (const consent of ['masked', 'clear'] as const) {
        const { world, session, conversationId, person, amount } = await withThePage(t);
        let step = 0;
        world.model.script = (attempt) => {
            if (attempt.purpose === 'answer') return { text: JSON.stringify(chatWritten('not stated', [], [], [], 'knowledge')) };
            step += 1;
            if (step === 1) return { text: JSON.stringify({ tool: 'private', call: JSON.stringify({ op: 'sum', values: [amount, amount] }), answer: null }) };
            const handle = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(attempt.prompt)?.[0] ?? '[RESULT_0000000000000000_9]';
            return { text: JSON.stringify({ tool: 'answer', call: null, answer: { text: `${person} paid twice, ${handle} in all.`, rows: [1], from: 'memory', remember: [], forget: [] } }) };
        };
        const { answer, result } = await world.chatted(session, conversationId, { text: `What did ${PERSON_NAME} pay twice?` }, { consent });
        assert.equal(answer.status, 200, JSON.stringify([answer.body, answer.outcome]));
        const handles = (result!.answer as { handles: string[] }).handles;
        assert.equal(handles.length, 1, `${consent}: the control, its answer cites one computation`);
        const [row] = await answers(world);
        const results = row!.results as KeptResult[];
        assert.deepEqual(results.map((r) => [r.handle, r.kind]), [[handles[0], 'number']], `${consent}: its handle's result, its kind`);
        assert.deepEqual(openedResult(world, results[0]!), [true, 2400, 'EUR'], `${consent}: the sum, opened by the masker's key alone`);
        assert.deepEqual(await world.holding(PERSON_NAME), [], 'no name in the core');
    }
});

// @lesson -- red with a released answer's results left in its request (services/core/src/answer/serve.ts, releaseAt's `handled`): the
// history cannot render what the release's model was shown computed.
test('@lesson an agent\'s released answer keeps the results its candidates name, as the masker sealed them', WAITS, async (t) => {
    let shown = '';
    const release = releaseDouble((call) => { shown = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(call.prompt)?.[0] ?? ''; return { answer: releaseWritten(`${ORG} paid ${shown}.`, [1]), json: true }; });
    const { world, session, conversationId, amount } = await withThePage(t, release);
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        step += 1;
        return { text: JSON.stringify(step === 1 ? { tool: 'private', call: JSON.stringify({ op: 'sum', values: [amount, amount] }), answer: null } : valuesWritten()) };
    };
    const { answer, result } = await world.chatted(session, conversationId, { text: `What did ${ORG} pay twice?`, ...markOf([ORG]) }, { consent: 'clear', want: 'reason' });
    assert.equal(answer.status, 200, JSON.stringify([answer.body, answer.outcome]));
    assert.match(shown, /^\[RESULT_/u, 'the control: the release\'s model was shown the computation');
    assert.deepEqual(result!.memory, { offered: true, remembered: [] }, 'its steps offered the tool, its release none, the turn asking nothing kept');
    const [row] = await answers(world);
    assert.deepEqual([row!.text, (row!.results as KeptResult[]).map((r) => r.handle)], [RELEASED_NOTE, [shown]], 'the released answer, and the result its model was shown');
    assert.deepEqual(openedResult(world, (row!.results as KeptResult[])[0]!), [true, 2400, 'EUR']);
});

// @lesson -- red with a released answer asked again presented masked, or the result its candidate names held as none (services/core/src/
// http/turnRoute.ts, replayed; services/masker/src/calls/replyRender.ts, keptTail; edge/render.ts, a turn asked again's results).
test('@lesson an agent\'s released answer whose model was shown a computation, asked again past its continuation\'s life, renders as it first did: its released place and the computation\'s value, from what its thread kept, computed and released no more', WAITS, async (t) => {
    let shown = '';
    const release = releaseDouble((call) => { shown = /\[RESULT_[0-9a-f]{16}_1\]/u.exec(call.prompt)?.[0] ?? ''; return { answer: releaseWritten(`${ORG} paid ${shown}.`, [1]), json: true }; });
    const { world, session, conversationId, amount } = await withThePage(t, release);
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose !== 'reason') return undefined;
        step += 1;
        return { text: JSON.stringify(step === 1 ? { tool: 'private', call: JSON.stringify({ op: 'sum', values: [amount, amount] }), answer: null } : valuesWritten()) };
    };
    const asked = { text: `What did ${ORG} pay twice?`, ...markOf([ORG]) };
    const first = await world.chatted(session, conversationId, asked, { consent: 'clear', want: 'reason' });
    assert.equal(first.answer.status, 200, JSON.stringify([first.answer.body, first.answer.outcome]));
    assert.ok(JSON.stringify(first.rendered).includes(`"tag":"${shown}","value"`), `the control: the computation's value rendered first: ${JSON.stringify(first.rendered)}`);
    world.h.clock.advance(120_000);
    const calls = { ...world.calls };
    const again = await world.chatted(session, conversationId, asked, { consent: 'clear', want: 'reason', message: first.message, idempotencyKey: first.idempotencyKey });
    assert.equal(again.answer.status, 200, JSON.stringify([again.answer.body, again.answer.outcome]));
    assert.deepEqual([again.result, again.rendered], [first.result, first.rendered], 'its first outcome, its released place and the computation\'s value as first rendered');
    assert.deepEqual([world.calls.render - calls.render, world.calls.compute - calls.compute, release.calls.length], [1, 0, 1], 'its rendering alone: nothing computed or released again');
});

// @lesson -- red with a turn's rows taken for an agent's text where no completion of ours read them (services/core/src/http/turnRoute.ts,
// exposed): a turn released at its direct answer, its rows read by the release's model alone, flags its conversation.
test('@lesson a marked turn released at its direct answer flags nothing, an agent\'s row among its rows: no completion of ours read them', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const { world, session, worker, conversationId } = await withThePage(t, release);
    const key = await world.issueKey({ operations: ['ingest', 'search', 'chat'] });
    assert.equal((await world.ingest(key, `${ORG} signed the lease of the boathouse, its agent wrote.`, { publishToSpace: true })).status, 202);
    await worker.settled();
    world.model.script = () => undefined;
    const { answer, result } = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const [{ agents }] = await world.h.scratch.sql<Array<{ agents: number }>>`SELECT count(*)::int AS agents FROM core.documents WHERE owner_kind = 'app'`;
    assert.ok(agents === 1 && (result!.data as unknown[]).length === 2, 'the control: its rows, the agent\'s among them');
    const [{ flag }] = await world.h.scratch.sql<Array<{ flag: boolean }>>`SELECT agent_text AS flag FROM core.conversations WHERE conversation_id = ${conversationId}`;
    assert.equal(flag, false);
});

// @lesson -- red with a release's answer read whatever the thread asked of it (services/core/src/answer/serve.ts, releaseAt): a turn whose
// released answer the masker did not keep writes its row with nothing of it, or one it kept unasked rides to a search's reply.
test('@lesson a turn\'s release the masker answers without what its thread keeps is the masker\'s failure: 503, nothing written', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    world.model.script = () => undefined;
    world.hooks.releaseAnswered = (answer) => ('rendered' in answer ? { rendered: answer.rendered } : answer);
    const { answer } = await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' });
    assert.deepEqual([answer.status, world.calls.release], [503, 1]);
    const [{ rows }] = await world.h.scratch.sql<Array<{ rows: number }>>`SELECT count(*)::int AS rows FROM core.conversation_messages`;
    assert.equal(rows, 0, 'nothing written');
});

// @lesson -- red with a turn's keeping read loosely by the masker (services/masker/src/server/readers.ts, readRelease's `keep` and
// `remembers`): a keeping at the edge, which serves no turn, an answer's id of a client's form or an epoch past the codec's bound seals what
// no thread reads; a turn's ask of its release's model with no keeping beside it is a search's asked as a chat's.
test('@lesson the masker reads a turn\'s keeping on the sealed door alone: its epoch\'s wraps, its epoch within the codec\'s bound, its answer\'s id of the core\'s reserved form, its owner a text, nothing beside; and whether its turn asks to keep anything, true alone, beside a keeping', WAITS, async (t) => {
    const release = releaseDouble(() => ({ answer: directWritten(`${ORG} signed it.`, [1]), json: true }));
    const { world, session, conversationId } = await withThePage(t, release);
    world.model.script = () => undefined;
    let sent: ReleaseRequest | null = null;
    world.hooks.beforeRelease = (request) => { sent = request; return request; };
    assert.equal((await world.chatted(session, conversationId, { text: QUESTION, ...markOf([ORG]) }, { consent: 'clear' })).answer.status, 200);
    const body = JSON.parse(JSON.stringify(sent)) as { release: Record<string, unknown> & { keep: Record<string, unknown> } };
    const [row] = await answers(world);
    assert.deepEqual([readRelease(body).release.keep?.answerId, readRelease(body).release.keep?.owner], [row!.family_id, `subject:${SUBJECT}`],
        'the control: read as the core sent it, its answer\'s id the row\'s, its owner her namespace');
    assert.equal(readRelease(body).release.remembers, true, 'the control: a turn offered the remember tool asks its release whether it asks to keep anything');
    for (const [what, keep] of [['a client\'s id', { ...body.release.keep, answerId: '1'.repeat(32) }], ['an epoch past the bound', { ...body.release.keep, currentEpoch: MAX_EPOCH + 1 }],
        ['a member beside', { ...body.release.keep, extra: 1 }], ['no wraps', { answerId: body.release.keep.answerId, currentEpoch: body.release.keep.currentEpoch, owner: body.release.keep.owner }],
        ['no owner', { epochKeys: body.release.keep.epochKeys, answerId: body.release.keep.answerId, currentEpoch: body.release.keep.currentEpoch }],
        ['an owner of no text', { ...body.release.keep, owner: 1 }], ['an empty owner', { ...body.release.keep, owner: '' }]] as const) {
        assert.throws(() => readRelease({ ...body, release: { ...body.release, keep } }), what);
    }
    const { keep: _keep, remembers: _remembers, ...unkept } = body.release;
    assert.equal(readRelease({ ...body, release: { ...unkept, reply: { edge: true } } }).release.keep, undefined, 'the control: at the edge, no keeping');
    assert.throws(() => readRelease({ ...body, release: { ...body.release, reply: { edge: true } } }), 'a keeping at the edge');
    assert.throws(() => readRelease({ ...body, release: { ...unkept, remembers: true, reply: { edge: true } } }), 'an ask with no keeping beside it');
    assert.throws(() => readRelease({ ...body, release: { ...body.release, remembers: false } }), 'an ask of another form than true');
});
