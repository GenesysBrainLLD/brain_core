// A chat's facts at the edge (tools/edge/testing/world.ts, the core's composition behind it): a turn said at the core's sealed door
// remembers a fact, and the edge reads it as any memory, by the search's statement and rule -- published, every member of the Space;
// kept private, its asker alone; a reader of no Space of it refused --; and two worlds whose names differ, of other lengths, through a
// page written at the edge, a turn that names her and remembers a fact her row names, and the edge's search that finds it: every
// relation, statement, exchange and line the same bytes, but what twoWorlds.ts sets aside. The chat model is the lessons' double.
// Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import type { Attempt } from '../../packages/model-client/src/testing/transport.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import {
    WORLDS, heldAlike, namesOf, pageOf, phaseOf, questionOf, scheduled, seeded, worldsEmbeddings, worldsRandom, worldsWorker, writtenPage, type Order, type Reading, type World,
} from '../sealed/testing/twoWorlds.ts';
import { PROJECT, SPACE, SUBJECT, edgeWorld, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 300_000 };
const PERSON_NAME = 'Ilse Varnholt';
const PAGE = `${PERSON_NAME} rents the boathouse of the Kelmarsh depot from 3 March 2025.`;
/** The edge's time, and the sealed door's in this composition: the core's routes behind both read the machine's clock. */
const AT_THE_EDGE: Reading = { machineTimed: true };

/** A page written at the edge by the member's child credential, 202 asserted. */
async function ingested(world: EdgeWorld, bearer: string, content: string, memoryId: string, key: string) {
    const reply = await world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, { bearer, body: { memoryId, content }, headers: { 'idempotency-key': key }, operationId: 'edgeIngestMemory' });
    assert.equal(reply.status, 202, reply.text);
}

/** The edge's search of `question` by `bearer`: its status, and the documents of its rows. */
async function searchedAt(world: EdgeWorld, bearer: string, question: string) {
    const reply = await world.request('POST', `/v1/projects/${PROJECT}/search`, { bearer, body: { question, spaces: [SPACE] }, operationId: 'edgeSearch' });
    return { status: reply.status, documents: reply.status === 200 ? (reply.body as { data: Array<{ documentId: string }> }).data.map((r) => r.documentId) : [] };
}

// @lesson -- red with a remembered fact read at the edge past the rule a memory is read by (services/core/src/http/turnRoute.ts, who
// reads a fact; the edge's search): a private fact found by another member, or a fact by a reader of no Space of it.
test('@lesson a fact a turn remembered is read at the edge as any memory: published, by every member of the Space; kept private, by its asker alone; by a reader of no Space of it, never', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: { names: [{ surface: PERSON_NAME, category: 'person' }] } });
    const worker = await world.worker(t);
    const { bearer } = await world.child();
    await ingested(world, bearer, PAGE, '7a'.repeat(16), randomUUID());
    await worker.settled();
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    const asker = await world.h.signIn(SUBJECT);
    // Each fact her words: her turn says it of her name, the fact of its tag.
    const remembered = async (conversationId: string, what: string) => {
        const fact = `${person} ${what}`;
        world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten('Noted.', [1], [{ fact, said: [fact] }])) } : undefined);
        const reply = await world.chatted(asker, conversationId, `${PERSON_NAME} ${what} Remember that.`);
        const [kept] = (reply.memory as { remembered: Array<{ memoryId: string; published: boolean }> }).remembered;
        return kept!;
    };
    const published = await remembered(await world.conversation(asker), 'rents the boathouse each spring.');
    const kept = await remembered(await world.conversation(asker, { private: true }), 'keeps the keys of the boathouse.');
    assert.deepEqual([published.published, kept.published], [true, false], 'the control: one published, one kept private');
    await worker.settled();
    const documentOf = async (memoryId: string) => (await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source_doc = ${`mem_${memoryId}`}`)[0]!.id;
    const [shared, own] = [await documentOf(published.memoryId), await documentOf(kept.memoryId)];
    const question = `What does ${PERSON_NAME} do at the boathouse?`;
    const mine = await searchedAt(world, bearer, question);
    assert.ok(mine.status === 200 && mine.documents.includes(shared) && mine.documents.includes(own), `its asker reads both: ${JSON.stringify(mine)}`);
    await rows(world.h).member(PROJECT, SPACE, 'another');
    const theirs = await searchedAt(world, (await world.child('another')).bearer, question);
    assert.ok(theirs.status === 200 && theirs.documents.includes(shared) && !theirs.documents.includes(own), `another member reads the published one alone: ${JSON.stringify(theirs)}`);
    const stranger = await searchedAt(world, (await world.child('stranger')).bearer, question);
    assert.equal(stranger.status, 403, 'a reader of no Space of it refused');
});

/** A fact of the first turn's words, and the run of them it rests on. */
const FACT = 'The file of the depot keeps every lease of the wharves of the estuary.';
const FACT_SAID = 'the file of the depot, which keeps every lease of the wharves of the estuary';
/** What both worlds' first turn says after their question, so that each world's turn is sealed in one class (packages/seal, envelopeClass). */
const SAID = ' I ask it for the file of the depot, which keeps every lease of the wharves of the estuary and their renewals over all the years since the first.';

/**
 * The chat model's double: an answer naming the person its question names, and a fact it remembers in her words.
 */
const turnScript = (attempt: Attempt) => {
    if (attempt.purpose !== 'answer') return undefined;
    // Her tag as the question writes it: the prompt's shared rules write example tags before it.
    const person = /The question: [^\n]*?(\[PERSON_[0-9a-f]{16}\])/u.exec(attempt.prompt)?.[1] ?? 'nobody';
    return { text: JSON.stringify(chatWritten(`${person} signed the lease.`, [1], [{ fact: FACT, said: [FACT_SAID] }])) };
};

/**
 * One world's life on its own schedule of the identity runner and the stages: her page written at the edge; a turn at the sealed door that
 * remembers a fact of hers, its stages run; the edge's search that finds it.
 */
async function lifeOf(t: TestContext, w: World, order: Order) {
    const world = await edgeWorld(t, { double: { names: namesOf(w) }, embeddings: worldsEmbeddings(), random: worldsRandom('edge chat worlds'), harnessDurations: true, relays: true });
    const { bearer } = await world.child();
    const worker = await worldsWorker(t, world);
    scheduled(world, worker, order);
    await writtenPage(world, worker, () => ingested(world, bearer, pageOf(w), '7a'.repeat(16), '00000000-0000-4000-8000-000000000001'), 3);
    const asker = await world.h.signIn(SUBJECT);
    world.model.script = turnScript;
    const said = await phaseOf(world, worker, AT_THE_EDGE);
    const conversationId = await world.conversation(asker);
    let reply: Record<string, unknown> = {};
    // The turn that remembers written as a page is, its fact's three stages ended before the step they ask is served; a fact not kept
    // fails here, before a wait for stages that never come.
    await writtenPage(world, worker, async () => {
        reply = await world.chatted(asker, conversationId, `${questionOf(w)}${SAID}`, { message: '1a'.repeat(16), idempotencyKey: '00000000-0000-4000-8000-000000000011' });
        assert.equal((reply.memory as { remembered?: unknown[] } | undefined)?.remembered?.length, 1, JSON.stringify(reply.memory));
    }, 6);
    const remembered = (reply.memory as { remembered: Array<{ memoryId: string }> }).remembered;
    const turned = await said();
    const back = await phaseOf(world, worker, AT_THE_EDGE);
    const found = await searchedAt(world, bearer, questionOf(w));
    const [fact] = await world.h.scratch.sql<Array<{ id: string }>>`SELECT document_id AS id FROM core.documents WHERE source = 'said'`;
    return {
        remembered: remembered.length, found: found.status === 200 && found.documents.includes(fact!.id), phases: { turned, read: await back() },
        named: (reply.memory as { remembered: Array<{ text: string }> }).remembered.every((r) => r.text === FACT),
    };
}

// @lesson -- red with a name, its length or a count of hers reaching the core through a turn's fact read at the edge (services/core/src/
// http/turnRoute.ts, services/masker/src/calls/facts.ts, the edge's search): a row, a statement's parameter, an exchange or a line whose
// bytes her name's length moves; and with the worlds read before both the fact's stages and the identity step end.
test('@lesson two worlds whose names differ, of other lengths, each on its own schedule of the identity runner and the stages, through a page written at the edge, a turn at the sealed door that names her and remembers a fact of her words, and the edge\'s search that finds it: every relation, statement, exchange and line the same bytes, but the counts the masker\'s line declares', WAITS, async (t) => {
    // Each world on its own schedule: the identity runner let go first in one, the fact's stages in the other.
    const [a, b] = [await seeded('edge chat worlds', () => lifeOf(t, WORLDS[0], 'runner first')), await seeded('edge chat worlds', () => lifeOf(t, WORLDS[1], 'stages first'))];
    for (const w of [a, b]) assert.deepEqual([w.remembered, w.named, w.found], [1, true, true], 'the controls: a fact of her words remembered in each world, and found at the edge');
    await t.test('the turn and the fact\'s stages', (st) => heldAlike(st, a.phases.turned, b.phases.turned));
    await t.test('the edge\'s search that finds it', (st) => heldAlike(st, a.phases.read, b.phases.read));
});
