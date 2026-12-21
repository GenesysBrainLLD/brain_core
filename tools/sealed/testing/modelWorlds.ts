// Two worlds that differ only in the user's data their pages hold -- a person's name, an email address and an amount, each of other
// lengths --, which the chat model writes in clear: the direct answer, the agent's search, a tool's filter, a graph's call and an answer
// sent back each writing them, at the sealed door and at the edge; beside what the model knows and no page holds, the same in both. What
// the core reads of each world's answers is the phase the two worlds' instrument reads (twoWorlds.ts), with the prompts the core composed
// and the replies it sent. The lessons of the masker's completion read it (tools/sealed/twoWorlds.test.ts), and so can a run on the real
// NER, handed in as `ner`. Every name and number here is invented, but the public figure's name the model knows.

import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletionRequest } from '../../../packages/masker-wire/src/index.ts';
import type { NerPort } from '../../../services/masker/src/ner/port.ts';
import type { Attempt, Outcome } from '../../../packages/model-client/src/testing/transport.ts';
import { PROJECT as EDGE_PROJECT, SPACE as EDGE_SPACE, edgeWorld } from '../../edge/testing/world.ts';
import { phaseOf, seeded, surnameJudge, worldsEmbeddings, worldsRandom, worldsVector, worldsWorker, writtenPage, type Phase, type Reading } from './twoWorlds.ts';
import { SPACE, sealedWorld } from './world.ts';
import { answerWritten, callWritten, directWritten } from '../../../packages/masker-wire/src/testing/steps.ts';

export const MODEL_WORLDS = Object.freeze([
    { person: 'Maribel Quanstrom', email: 'maribel@quanstrom.example', amount: 'EUR 1,200' },
    { person: 'Halloran Montgomery Tidewater-Smythe', email: 'h.tidewater-smythe@harbour-office.example', amount: 'EUR 1,234,567.89' },
] as const);
export type ModelWorld = (typeof MODEL_WORLDS)[number];

/** What the model knows and no page holds, the same in both worlds: a name, an email address and an amount, which stay as it writes them. */
export const KNOWN_TO_THE_MODEL = Object.freeze({ person: 'Sergio Mattarella', email: 'press@quirinale.example', amount: 'EUR 3,000' });

/** A world's page, the user's data: its person, her address and what she paid; and the question both worlds ask of it. */
export const modelPageOf = (m: ModelWorld): string => `${m.person} of ${m.email} paid ${m.amount} for the lease of the Kelmarsh depot.`;
const QUESTION = 'Who paid for the lease of the Kelmarsh depot, and how much?';

/** The names the NER's double reads: the page's, and the model's own. */
export const modelNamesOf = (m: ModelWorld) => [m, KNOWN_TO_THE_MODEL].flatMap((v) => [{ surface: v.person, category: 'person' as const }, { surface: v.email, category: 'email' as const }]);

/**
 * The chat model of a world: a direct answer that writes the page's values in clear, and what it knows, stated; then the agent's steps, an
 * answer before any read, sent back, a search's query, a filter's identities and words, a graph's start and roles, each writing them, and the
 * same answer again until taken.
 */
export function modelScript(m: ModelWorld): (attempt: Attempt) => Outcome | undefined {
    const k = KNOWN_TO_THE_MODEL;
    const written = `${m.person} (${m.email}) paid ${m.amount}; ${k.person} of ${k.email} said ${k.amount}.`;
    const answer = answerWritten(written, [1]);
    const steps = [
        answer,
        callWritten('search', { query: `what ${m.person} of ${m.email} paid, ${m.amount}, beside ${k.person} of ${k.email} and ${k.amount}` }),
        callWritten('records', { type: 'event', where: { participant: m.email, mentions: m.person, contains_any: [m.amount] } }),
        callWritten('graph', { start: m.person, depth: 1, roles: [m.email, m.amount] }),
        answer,
    ];
    let step = 0;
    return (attempt) => (attempt.purpose === 'answer'
        ? { text: JSON.stringify(directWritten(written, [1])) }
        : { text: JSON.stringify(steps[Math.min(step++, steps.length - 1)]) });
}

/**
 * What a world's answers left: the phase the core read; the prompts it composed, each step its model wrote a place, and those the model read,
 * each step as it wrote it; the replies it sent, as the client opened them; the agent's steps.
 */
export type ModelLife = {
    readonly read: Phase; readonly composed: readonly string[]; readonly prompts: readonly string[]; readonly replies: readonly string[]; readonly steps: number;
};

const SEALED: Reading = { machineTimed: false };
const AT_THE_EDGE: Reading = { machineTimed: true };

/** A world's answers at the sealed door: its page written, its stages ended; then the question asked for an answer and for its reason. */
export async function sealedModelLife(t: TestContext, m: ModelWorld, ner?: NerPort): Promise<ModelLife> {
    return seeded('model worlds', () => sealedLife(t, m, ner));
}

async function sealedLife(t: TestContext, m: ModelWorld, ner?: NerPort): Promise<ModelLife> {
    const world = await sealedWorld(t, { ...(ner === undefined ? { double: { names: modelNamesOf(m) } } : { ner }), judge: surnameJudge(), random: worldsRandom('model worlds'),
        harnessDurations: true, embed: (masked) => worldsVector(masked), relays: true });
    const session = await world.signIn();
    const worker = await worldsWorker(t, world);
    await writtenPage(world, worker, async () => {
        assert.equal((await world.ingest(session, modelPageOf(m), { memoryId: '7a'.repeat(16), idempotencyKey: '00000000-0000-4000-8000-000000000001' })).status, 202);
    }, 3);
    world.model.script = modelScript(m);
    const asked = world.model.attempts.length;
    const composed: string[] = [];
    world.hooks.onCompletion = (request) => { composed.push(request.model.prompt); };
    const back = await phaseOf(world, worker, SEALED);
    const answered = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer' });
    const reasoned = await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'reason' });
    const read = await back();
    const prompts = world.model.attempts.slice(asked).map((a) => a.prompt);
    return {
        read, composed, prompts, replies: [answered.body, answered.plaintext, reasoned.body, reasoned.plaintext],
        steps: Number((reasoned.result as { answer?: { steps?: number } }).answer?.steps ?? 0),
    };
}

/** A world's answers at the edge, by REST: its page written there, its stages ended; then the question asked for an answer and its reason. */
export async function edgeModelLife(t: TestContext, m: ModelWorld, ner?: NerPort): Promise<ModelLife> {
    return seeded('model worlds', () => edgeLife(t, m, ner));
}

async function edgeLife(t: TestContext, m: ModelWorld, ner?: NerPort): Promise<ModelLife> {
    const world = await edgeWorld(t, { ...(ner === undefined ? { double: { names: modelNamesOf(m) } } : { ner }), judge: surnameJudge(), embeddings: worldsEmbeddings(),
        random: worldsRandom('model worlds'), harnessDurations: true, relays: true });
    const { bearer } = await world.child();
    const worker = await worldsWorker(t, world);
    await writtenPage(world, worker, async () => {
        const reply = await world.request('POST', `/v1/projects/${EDGE_PROJECT}/spaces/${EDGE_SPACE}/memories`, {
            bearer, body: { memoryId: '7a'.repeat(16), content: modelPageOf(m) }, headers: { 'idempotency-key': '00000000-0000-4000-8000-000000000001' }, operationId: 'edgeIngestMemory',
        });
        assert.equal(reply.status, 202, reply.text);
    }, 3);
    world.model.script = modelScript(m);
    const asked = world.model.attempts.length;
    const called = world.coreCalls.length;
    const back = await phaseOf(world, worker, AT_THE_EDGE);
    const search = (want: 'answer' | 'reason') => world.request('POST', `/v1/projects/${EDGE_PROJECT}/search`, { bearer, body: { question: QUESTION, spaces: [EDGE_SPACE], want }, operationId: 'edgeSearch' });
    const reply = await search('answer');
    assert.equal(reply.status, 200, reply.text);
    const reasoned = await search('reason');
    assert.equal(reasoned.status, 200, reasoned.text);
    const read = await back();
    const prompts = world.model.attempts.slice(asked).map((a) => a.prompt);
    const composed = world.coreCalls.slice(called).flatMap((call) => (call.name === 'completion' ? [(call.request as CompletionRequest).model.prompt] : []));
    return { read, composed, prompts, replies: [reply.text, reasoned.text], steps: Number((reasoned.body as { answer?: { steps?: number } }).answer?.steps ?? 0) };
}

/** Each of a world's values the texts hold, in clear -- none, where no data of the user's reached them unmasked --; or of what the model knows. */
export const clearIn = (m: { readonly person: string; readonly email: string; readonly amount: string }, texts: readonly string[]): string[] =>
    [m.person, m.email, m.amount].filter((value) => texts.some((text) => text.includes(value)));
