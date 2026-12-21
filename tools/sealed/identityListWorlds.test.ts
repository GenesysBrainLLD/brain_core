// Two worlds whose pages differ only in their names, of other lengths, compared by what the core reads of an administrator's list of
// their identities (tools/sealed/testing/twoWorlds.ts): asked masked, and in clear with pairs, at the sealed door, on the real core, masker
// and worker. In one world the judge is unsure of her two writings and her name is within a person's cap; in the other it is sure they are
// two persons and her name is past the cap. The core reads the same of both -- its statements, its lines, the masker's, every exchange and
// every row --: it learns no name, no length and no count of the pairs. Every name is invented. Needs a server: DATABASE_URL.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateReplyKey, openReply } from '../../packages/client/src/index.ts';
import { FAMILY_CAPS } from '../../packages/seal/src/formats.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { heldAlike, phaseOf, seeded, worldsRandom, worldsVector, worldsWorker, writtenPage, type Reading } from './testing/twoWorlds.ts';
import { PROJECT, sealedWorld } from './testing/world.ts';

const WAITS = { timeout: 300_000 };
/** The sealed door's time, which its listener reads on the harness's clock. */
const SEALED: Reading = { machineTimed: false };
const TARGET = `/v1/projects/${PROJECT}/identity-lists`;
const PAIRS = 3;

/**
 * A world's persons: her full name, her initial and surname on a page of its own, and another person. Their ids stand in one order in both
 * worlds, the other's, hers, then her initial's, under the seed's keys: a page's order is its ids', public as its tags, which the instrument
 * reads by position.
 */
type Names = { readonly her: string; readonly initial: string; readonly other: string };
const WITHIN: Names = { her: 'Greta Lindqvist', initial: 'G. Lindqvist', other: 'Oskar Brandt' };
const PAST: Names = { her: 'Gertrude Wilhelmina Annelise Margarethe Charlotte Mathilde Lindqvist', initial: 'G. Lindqvist', other: 'Olaf Brandt' };

/** The judge of both worlds: unsure of a pair whose names write Greta, sure of any other that they are two persons. */
const judge = () => judgeDouble({ score: (text) => (/\bGreta\b/u.test(text) ? 0.45 : 0.1) });

const pagesOf = (n: Names) => [`${n.her} chaired the board.`, `${n.initial} signed the minutes.`, `${n.other} kept the minutes.`];

/** One world's life: its three pages written, their stages ended and the identity step served; then the list, masked and in clear. */
async function lifeOf(t: TestContext, n: Names) {
    const names = [n.her, n.initial, n.other].map((surface) => ({ surface, category: 'person' as const }));
    const world = await sealedWorld(t, { ner: nerDouble({ names }), judge: judge(), random: worldsRandom('list worlds'), harnessDurations: true, embed: (masked) => worldsVector(masked), relays: true });
    const session = await world.signIn();
    const worker = await worldsWorker(t, world);
    for (const [k, text] of pagesOf(n).entries()) {
        const memoryId = `${k + 1}c`.repeat(16);
        await writtenPage(world, worker, async () => {
            const answer = await world.ingest(session, text, { memoryId, idempotencyKey: `00000000-0000-4000-8000-00000000000${k + 1}` });
            assert.equal(answer.status, 202, JSON.stringify(answer.body));
        }, 3 * (k + 1));
    }
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const owner = await world.h.signIn('owner');
    const listing = await phaseOf(world, worker, SEALED);
    const frames: unknown[] = [];
    for (const [mode, pairs] of [['masked', 0], ['clear', PAIRS]] as const) {
        const replyKey = await generateReplyKey();
        const { status, text, proof } = await world.proven(owner.bearer, TARGET, { replyKey: replyKey.publicJwk, consent: { mode }, pairs });
        assert.equal(status, 200, text);
        const opened = await openReply(text, { replyKey, operationId: 'listIdentities', proof, rendering: { signingKey: world.signingKey } });
        assert.ok(opened.ok, JSON.stringify(opened));
        frames.push(opened.frame);
    }
    const listed = await listing();
    const ids = { her: world.identityOfName('PERSON', n.her), initial: world.identityOfName('PERSON', n.initial), other: world.identityOfName('PERSON', n.other) };
    return { listed, frames, ids };
}

// @lesson -- red with a pair's record written only where one is held (services/masker/src/calls/identityList.ts, pairRecords), or the
// masker's line counting the pairs held (identityList, its counts): the rendering's length, or a line, that the names move.
test('@lesson two worlds whose pages differ only in their names -- her name within a person\'s cap in one and past it in the other, the judge unsure of her two writings in one and sure in the other --: the core reads the same of an administrator\'s list of both, masked and in clear with pairs', WAITS, async (t) => {
    assert.ok(Buffer.byteLength(WITHIN.her) <= (FAMILY_CAPS.PERSON as number) && Buffer.byteLength(PAST.her) > (FAMILY_CAPS.PERSON as number), 'the control: within and past the cap');
    const [a, b] = [await seeded('list worlds', () => lifeOf(t, WITHIN)), await seeded('list worlds', () => lifeOf(t, PAST))];
    await t.test('the list, masked and in clear with pairs', (st) => heldAlike(st, a.listed, b.listed));
    // The controls: what the administrator reads parts the worlds -- her form a value in one and too_long in the other, a pair held in
    // one and none in the other.
    type Section = { readonly place: string; readonly slots: ReadonlyArray<{ readonly tag: string; readonly code: string; readonly value?: string }>; readonly pair?: { readonly held: boolean } };
    const hers = (w: typeof a) => ((w.frames[1] ?? []) as Section[]).filter((s) => s.place === 'form' && s.slots[0]!.tag === `[PERSON_${w.ids.her}]`).map((s) => s.slots[0]!.value ?? s.slots[0]!.code);
    const held = (w: typeof a) => ((w.frames[1] ?? []) as Section[]).filter((s) => s.place === 'pair').map((s) => s.pair!.held);
    assert.deepEqual([hers(a), hers(b)], [[WITHIN.her], ['too_long']]);
    assert.deepEqual([held(a), held(b)], [[true, false, false], [false, false, false]]);
    assert.equal(a.frames[0], null, 'the control: no rendering masked');
    const order = (w: typeof a) => Object.entries(w.ids).sort(([, x], [, y]) => (x < y ? -1 : 1)).map(([who]) => who);
    assert.deepEqual([order(a), order(b)], [['other', 'her', 'initial'], ['other', 'her', 'initial']], 'the control: the ids in one order');
    for (const part of ['stored', 'statements', 'lines', 'maskerLines', 'masker', 'door'] as const) {
        assert.ok(JSON.stringify(a.listed[part]).length > 2, `the control: the instrument reads the list's ${part}`);
    }
});
