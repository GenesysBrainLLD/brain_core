// Two worlds whose page differs only in which payment holds the amount a question names, each amount of one length in both: the question's
// amount set against the rows' by the masker before a model reads a prompt (services/masker/src/calls/completion.ts, amountsFound), at
// the sealed door, for an answer, for its reason and for an answer that marks a name, which its release shows. What the core reads of each
// world is the phase the two worlds' instrument reads (testing/twoWorlds.ts); what each model reads names its own world's row. Needs a
// server: DATABASE_URL, or the pinned one. Every name and number here is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTION_AMOUNTS_HEAD } from '../../packages/masker-wire/src/index.ts';
import { answerWritten, callWritten, directWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import type { Attempt, Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { CLEAR_WIDTH } from '../../packages/seal/src/index.ts';
import { releaseNames } from '../../services/core/src/repositories/testing/releaseSwitches.ts';
import { releaseDouble } from '../../services/masker/src/model/testing/releaseDouble.ts';
import { compared, phaseOf, seeded, surnameJudge, worldsRandom, worldsVector, worldsWorker, writtenPage, type Reading } from './testing/twoWorlds.ts';
import { PROJECT, SPACE, sealedWorld } from './testing/world.ts';

/** Each world's two payments, the amount the question names the first's in one world and the second's in the other. */
const PAID = Object.freeze([['£2,400.00', '£1,180.50'], ['£1,180.50', '£2,400.00']] as const);
const pageOf = ([first, second]: (typeof PAID)[number]): string =>
    `Glenmere Joinery was paid ${first} on 3 March 2025 for the stair rails. Haverley Paints was paid ${second} on 9 March 2025 for the primer.`;
const QUESTION = 'Which supplier was paid £2,400.00, and on which day?';
const NAMES = [{ surface: 'Glenmere Joinery', category: 'organization' as const }, { surface: 'Haverley Paints', category: 'organization' as const }];
/** A mark of the first supplier, as a client seals it: its name and the zeros to CLEAR_WIDTH. */
const MARK = { clear: ['Glenmere Joinery'], pad: '0'.repeat(CLEAR_WIDTH - Buffer.byteLength(JSON.stringify(['Glenmere Joinery']), 'utf8')) };

/** The chat model of both worlds, which reads no prompt: a direct answer of no row, then the agent's search and its answer, again until taken. */
function script(): (attempt: Attempt) => Outcome | undefined {
    const steps = [callWritten('search', { query: 'the payments of March 2025' }), answerWritten('A supplier was paid it in March 2025.', [1])];
    let step = 0;
    return (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(directWritten('The rows do not say which.', [], 'unknown')) }
        : { text: JSON.stringify(steps[Math.min(step++, steps.length - 1)]) });
}

const SEALED: Reading = { machineTimed: false };

/** A world's answers: its page written, its stages ended, then the question asked for an answer and for its reason. */
async function lifeOf(t: TestContext, paid: (typeof PAID)[number]) {
    return seeded('amount worlds', async () => {
        const release = releaseDouble(() => ({ answer: directWritten('Glenmere Joinery was paid it.', [1]), json: true }));
        const world = await sealedWorld(t, { double: { names: NAMES }, judge: surnameJudge(), random: worldsRandom('amount worlds'), harnessDurations: true,
            embed: (masked) => worldsVector(masked), relays: true, release });
        await releaseNames(world.h.scratch, PROJECT);
        const session = await world.signIn();
        const worker = await worldsWorker(t, world);
        await writtenPage(world, worker, async () => {
            assert.equal((await world.ingest(session, pageOf(paid), { memoryId: '7a'.repeat(16), idempotencyKey: '00000000-0000-4000-8000-000000000001' })).status, 202);
        }, 3);
        world.model.script = script();
        const asked = world.model.attempts.length;
        const composed: string[] = [];
        world.hooks.onCompletion = (request) => { composed.push(request.model.prompt); };
        const back = await phaseOf(world, worker, SEALED);
        for (const want of ['answer', 'reason'] as const) await world.searched(session, { question: QUESTION, spaces: [SPACE], want });
        await world.searched(session, { question: QUESTION, spaces: [SPACE], want: 'answer', ...MARK });
        const read = await back();
        const [page] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
        return { read, composed, prompts: world.model.attempts.slice(asked).map((a) => a.prompt), shown: release.calls.map((c) => c.prompt), page: page!.text };
    });
}

// @lesson -- red with the comparison's answer handed to the core (services/masker/src/calls/completion.ts, completion), written where the
// core composes the prompt, or a count of it on the masker's line: what the core reads of the two worlds parts by which row holds the amount;
// and red with a direct release's prompt leaving no place (services/core/src/answer/serve.ts): its destination reads no row's amount.
test('@lesson two worlds whose page differs only in which payment holds the amount the question names: the core reads the same of both -- the prompts it composes, the steps it is handed, its statements and lines, the masker\'s --, and the model, the release\'s destination too, reads at the amounts\' place the tag of its own world\'s row', { timeout: 300_000 }, async (t) => {
    const [a, b] = [await lifeOf(t, PAID[0]), await lifeOf(t, PAID[1])];
    // The controls: the agent ran, every prompt the core composed left the place after its head, and the model read its world's row there.
    assert.ok(a.prompts.length >= 3 && a.composed.length === a.prompts.length, `${a.prompts.length} prompts`);
    const amounts = (page: string) => page.match(/\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/gu) ?? [];
    assert.deepEqual([amounts(a.page).length, amounts(b.page)], [2, amounts(a.page)], 'the same tags in both worlds\' page');
    const after = (prompt: string) => prompt.slice(prompt.indexOf(QUESTION_AMOUNTS_HEAD) + QUESTION_AMOUNTS_HEAD.length).split('\n\n')[0]!;
    const lines = (prompt: string) => after(prompt).split('\n');
    assert.ok(a.composed.every((prompt) => prompt.includes(`${QUESTION_AMOUNTS_HEAD}\n\n`)), 'the core writes nothing at the place');
    const [first, second] = amounts(a.page) as [string, string];
    for (const [world, row] of [[a, first], [b, second]] as const) {
        assert.ok(world.prompts.every((prompt) => lines(prompt).some((line) => line.endsWith(`: ${row}`))), `the model reads ${row}: ${world.prompts.map(after).join(' | ')}`);
        assert.ok(world.shown.length === 1 && lines(world.shown[0]!).some((line) => line.endsWith(`: ${row}`)), `the release's destination reads ${row}`);
    }
    for (const part of ['stored', 'statements', 'lines', 'maskerLines', 'masker'] as const) assert.ok(JSON.stringify(a.read[part]).length > 2, `the control: the instrument reads ${part}`);
    // The worlds' names are one, so are their tags' ids: what the core read is the same, nothing parted, but what any two runs draw apart.
    const { partings, apart } = compared(a.read, b.read);
    t.diagnostic(`apart: ${JSON.stringify([...apart])}`);
    assert.deepEqual(partings, [], 'what the core read of the two worlds\' answers');
});
