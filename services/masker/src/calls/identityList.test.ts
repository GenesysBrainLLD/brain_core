// The pairs of a list the judge is unsure of (identityList.ts, unsurePairs), on invented states: those of the calibration's band
// (packages/identity-classes, unsureAt), past the pairs an administrator gave an input on, of two names' types, each the smaller id first,
// nearest the threshold first and then by their ids, whatever the state's order; chosen at one cost whatever the judge is unsure of; each
// side named by its first form in its own first writing (namedPairs), on writings and a state sealed by a test custody; and a record of the
// ends of 0 to 1 the judge's runtime admits, written and read back.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_FAMILIES } from '../../../../packages/masker-wire/src/index.ts';
import { decodeFrame, encodeFrame, type FramePair, type PairSide } from '../../../../packages/seal/src/index.ts';
import { unsureAt } from '../../../../packages/identity-classes/src/classes.ts';
import { sealFamilyDictionary } from '../codec/gbc1.ts';
import { leaving, materialOf } from '../edge/render.ts';
import { sealArchive } from '../identity/archives.ts';
import { STATE_KEY } from '../identity/step.ts';
import { assertAlike } from '../testing/cost.ts';
import { identityForms, namedPairs, unsurePairs } from './identityList.ts';
import { SPACE, WORKSPACE, random, sealedWorld, wireWrap } from './testing/world.ts';
import { openRootHeld } from './wraps.ts';

const [A, B, C, D, E, F] = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'].map((h) => h.repeat(8)) as [string, string, string, string, string, string];
const TYPES = [[A, 'PERSON'], [B, 'PERSON'], [C, 'PERSON'], [D, 'ORGANIZATION'], [E, 'ORGANIZATION'], [F, 'EMAIL']] as const;
const state = (scores: Array<[string, string, number]>, threshold = 0.5) => ({ threshold, types: TYPES.map(([id, type]) => [id, type] as const), scores });
/** A side named by its id alone, a tag not held: what the order's lessons read no further. */
const bare = (id: string): PairSide => ({ id, type: 'PERSON', code: 'not_held' });
/** The pairs held, in their records' order: each its ids and its score. */
const heldOf = (pairs: readonly FramePair[]) => pairs.flatMap((pair) => (pair.held ? [[pair.a.id, pair.b.id, pair.score]] : []));
const chosen = (scores: Array<[string, string, number]>, inputs: Array<[string, string]> = [], count = 100) => unsurePairs(state(scores), inputs, count, bare);

// @lesson -- red with a score of the band left out or one past it kept (identityList.ts, unsure's use): 0.3 or 0.65 listed, 0.45 not.
test('@lesson the pairs of the calibration\'s band, a tie at the threshold among them; none at 0, a pair no evidence or two full names apart gave, nor at 1, a pair a document proves', () => {
    const named = chosen([[A, B, 0.45], [A, C, 0.3], [B, C, 0.65], [D, E, 0.5], [A, D, 0], [B, D, 1], [C, E, 0.55]]);
    assert.deepEqual(heldOf(named.pairs), [[D, E, 0.5], [A, B, 0.45], [C, E, 0.55]]);
    assert.equal(named.of, 3);
});

// @lesson -- red with the inputs read as an order of their own (identityList.ts, given): a pair vetoed the other way round listed.
test('@lesson a pair an administrator gave an input on, a veto or a link, in either order, is not listed', () => {
    const scores: Array<[string, string, number]> = [[A, B, 0.45], [B, C, 0.5], [D, E, 0.55]];
    assert.deepEqual(heldOf(chosen(scores, [[B, A], [D, E]]).pairs).map(([a, b]) => [a, b]), [[B, C]]);
});

// @lesson -- red with the order taken from the state's (identityList.ts, after and the heap): the same pairs in two orders, two lists.
test('@lesson nearest the threshold first, then by the ids, the smaller first in each pair, whatever the state\'s order; a record for each slot asked, none past the pairs', () => {
    // Distances a binary64 holds exactly, 0.0625 each, so that the ids break the tie.
    const scores: Array<[string, string, number]> = [[C, B, 0.5625], [B, A, 0.4375], [E, D, 0.4375], [A, C, 0.5]];
    const once = chosen(scores, [], 6);
    assert.deepEqual(heldOf(once.pairs).map(([a, b]) => [a, b]), [[A, C], [A, B], [B, C], [D, E]]);
    assert.deepEqual(once.pairs.slice(4), [{ held: false }, { held: false }]);
    assert.deepEqual(chosen([...scores].reverse(), [], 6), once);
    assert.deepEqual(heldOf(chosen(scores, [], 2).pairs).map(([a, b]) => [a, b]), [[A, C], [A, B]], 'the first two of four');
});

// @lesson -- red with a pair of an identity of no name's type listed (identityList.ts, named): a record of no type it can hold.
test('@lesson a pair naming an identity of no name\'s type, or one the state types not, is not listed', () => {
    assert.deepEqual(heldOf(chosen([[A, F, 0.5], [A, '0f'.repeat(8), 0.5], [A, B, 0.5]]).pairs).map(([a, b]) => [a, b]), [[A, B]]);
});

/** A draw of its own seed, so that a run reads the same states. */
function drawn(seed: number): () => number {
    let at = seed >>> 0;
    return () => {
        at = (at + 0x6d2b79f5) >>> 0;
        let t = Math.imul(at ^ (at >>> 15), at | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// @lesson -- red with the heap keeping other pairs than the order's first, or in another order (identityList.ts, unsurePairs, after and sink):
// a state whose nearest pairs the heap lets go of, or ties of a distance it reads otherwise than the full sort.
test('@lesson the records are the first `count` of every pair the judge is unsure of sorted whole, nearest the threshold first and then by their ids, on random states of ties, inputs and ids of no name', () => {
    const draw = drawn(20_261_209);
    const ids = Array.from({ length: 40 }, (_, k) => k.toString(16).padStart(16, '0'));
    const types = ids.map((id, k) => [id, k % 9 === 0 ? 'EMAIL' : k % 2 === 0 ? 'PERSON' : 'ORGANIZATION'] as const);
    const unsure = unsureAt(0.5);
    for (let round = 0; round < 200; round++) {
        const pick = () => ids[Math.floor(draw() * ids.length)]!;
        // Scores of few distinct values, so that ties at a distance are many and the ids decide them.
        const scores = Array.from({ length: 1 + Math.floor(draw() * 120) }, (): [string, string, number] => [pick(), pick(), [0.35, 0.45, 0.5, 0.55, 0.6, 0.65][Math.floor(draw() * 6)]!]);
        const inputs = Array.from({ length: Math.floor(draw() * 8) }, (): [string, string] => [pick(), pick()]);
        const count = 1 + Math.floor(draw() * 30);
        const kinds = new Map<string, string>(types);
        const given = new Set(inputs.map(([x, y]) => [x, y].sort().join()));
        const sorted = scores.filter(([x, y, score]) => unsure(score) && !given.has([x, y].sort().join()) && kinds.get(x) !== 'EMAIL' && kinds.get(y) !== 'EMAIL')
            .map(([x, y, score]) => (x < y ? [x, y, score] : [y, x, score]) as [string, string, number])
            .sort((p, q) => Math.abs(p[2] - 0.5) - Math.abs(q[2] - 0.5) || (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] < q[1] ? -1 : p[1] > q[1] ? 1 : 0));
        const named = unsurePairs({ threshold: 0.5, types, scores }, inputs, count, bare);
        assert.deepEqual([named.of, heldOf(named.pairs), named.pairs.length], [sorted.length, sorted.slice(0, count), count], `round ${round}`);
    }
});

/** The persons of the cost's states, and an input an administrator gave on a pair of a quarter of them: a score's test reads sets that hold some. */
const PERSONS = Array.from({ length: 2_000 }, (_, k) => (k * 7_919).toString(16).padStart(16, '0'));
const INPUTS = PERSONS.slice(0, PERSONS.length / 4).map((id, k): [string, string] => [id, PERSONS[(k * 37 + 11) % PERSONS.length]!]);

/** A state of `size` scores over the same pairs of PERSONS and the same digits: none of the band (0.11 to 0.29) from 0.1, all of it (0.41 to 0.59) from 0.4. */
function stateOf(size: number, from: number) {
    const draw = drawn(size);
    const ids = PERSONS;
    const pairs = new Map<string, [string, string, number]>();
    while (pairs.size < size) {
        const [x, y] = [ids[Math.floor(draw() * ids.length)]!, ids[Math.floor(draw() * ids.length)]!];
        if (x !== y) pairs.set([x, y].sort().join(), [x, y, Number((from + (1 + Math.floor(draw() * 19)) / 100).toFixed(2))]);
    }
    return { threshold: 0.5, types: ids.map((id) => [id, 'PERSON'] as const), scores: [...pairs.values()] };
}

// @lesson -- red with a score's tests stopped at its first failing one, or the pairs kept sorted whole (identityList.ts, unsurePairs): a
// state none of whose scores the judge is unsure of costs a fraction of one all of whose it is.
test('@lesson the pairs of a state are chosen at one cost whatever the judge is unsure of: 100,000 scores none of the band against all of it, the same pairs, types and digits', () => {
    const [none, all] = [stateOf(100_000, 0.1), stateOf(100_000, 0.4)];
    const band = unsureAt(0.5);
    assert.deepEqual([none, all].map((s) => s.scores.filter(([, , score]) => band(score)).length), [0, 100_000], 'the control: none of the band, all of it');
    assert.equal(JSON.stringify(none).length, JSON.stringify(all).length, 'the control: the two states of one length');
    assertAlike('100,000 scores, none of the band against all of it', (s: ReturnType<typeof stateOf>) => unsurePairs(s, INPUTS, 100, bare), [none, all], 500);
});

// @lesson -- red with a slot of no pair naming no side (identityList.ts, unsurePairs): a list none of whose slots holds a pair names fewer
// sides than one all of whose slots do.
test('@lesson each slot asked names two sides, a pair\'s or none\'s: as many sides named on a state none of whose pairs the judge is unsure of as on one all of whose it is, a slot in part held among them', () => {
    const named = (s: ReturnType<typeof stateOf>, count: number) => {
        let sides = 0;
        unsurePairs(s, [], count, (id) => { sides += 1; return bare(id); });
        return sides;
    };
    assert.deepEqual([named(stateOf(100, 0.1), 100), named(stateOf(100, 0.4), 100), named(stateOf(40, 0.4), 100)], [200, 200, 200]);
});

// @lesson -- red with a side named off another writing than its own first, by another form than its first there, or held to its cap by
// another measure than its UTF-8 bytes (identityList.ts, firstForms and sideOf): a side named by a form its first writing does not begin. Red with a side or
// a form let out by the type its tag says alone (sideOf, identityForms): a name that its project keeps as another's.
test('@lesson a pair\'s sides are named by each name\'s first form in its own first writing, not a later form nor another writing\'s; a value at its family\'s cap in UTF-8 bytes named, one past it in bytes and within it in characters too_long; one whose project holds it under a family that stays, or under none yet, not_output, beside its forms too', async () => {
    const world = await sealedWorld();
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'encrypt');
    const [W1, W2, W3, W4] = ['1a', '2b', '3c', '4d'].map((h) => h.repeat(8)) as [string, string, string, string];
    /** A writing of `forms`, each name of `type` standing as often as it has forms. */
    const writing = (namespace: string, forms: ReadonlyArray<readonly [string, string]>, type: 'PERSON' | 'ORGANIZATION' = 'PERSON') => {
        const names = [...new Set(forms.map(([id]) => id))].sort().map((id) => ({ id, type, stands: forms.filter(([of]) => of === id).length }));
        const family = namespace.repeat(2);
        const pieces = sealFamilyDictionary(key, world.epoch.counter, { workspace: WORKSPACE, space: SPACE, family, namespace },
            { tier3: [], forms: forms.map(([id, form]) => ({ id, form })) }, { names, tier3: [], page: false }, random);
        return { namespace, family, space: SPACE, pieces: pieces.map((piece) => Buffer.from(piece).toString('base64url')) };
    };
    // A's first writing holds a later form of A and a form of B, whose first writing is W2; C's first form is at a person's cap, 64 bytes;
    // D's, 33 characters of two bytes each, is held by a writing that read D as an organization, whose cap of 128 bytes holds its 66.
    const writings = [
        writing(W1, [[A, 'Greta Lindqvist'], [A, 'G. Lindqvist'], [B, 'Bo Ek']]), writing(W2, [[B, 'Bosse Ekberg']]), writing(W3, [[C, 'x'.repeat(64)]]),
        writing(W4, [[D, '\u00e9'.repeat(33)]], 'ORGANIZATION'),
    ];
    const { keys } = openRootHeld(world.custody, WORKSPACE, [world.root]);
    const types = [A, B, C, D].map((id) => [id, 'PERSON'] as const);
    const sealed = sealArchive(keys, random, WORKSPACE, 'state', STATE_KEY(keys), { threshold: 0.5, types, scores: [[A, B, 0.45], [C, D, 0.5]], apart: [], shapes: [] });
    const out = new Set(EXIT_FAMILIES);
    const material = materialOf({ custody: world.custody, workspace: WORKSPACE, spaces: [SPACE], out }, { writings, wraps: [wireWrap(world.epoch)] });
    try {
        const firsts = new Map([[A, W1], [B, W2], [C, W3], [D, W4]]);
        const named = namedPairs(world.custody, WORKSPACE, { state: sealed, roots: [world.root], inputs: [], firsts }, 2, material, leaving(out, []));
        const side = (id: string, value: string | null): PairSide => (value === null ? { id, type: 'PERSON', code: 'too_long' } : { id, type: 'PERSON', code: 'value', value });
        assert.deepEqual(named.pairs, [
            { held: true, of: 2, threshold: 0.5, score: 0.5, a: side(C, 'x'.repeat(64)), b: side(D, null) },
            { held: true, of: 2, threshold: 0.5, score: 0.45, a: side(A, 'Greta Lindqvist'), b: side(B, 'Bosse Ekberg') },
        ]);
        // The judge read A and B as persons; their project holds A as an organization by now, and says no type of B yet: what leaves asks those too.
        const [some, kept] = [new Set([...out].filter((family) => family !== 'ORGANIZATION')), { code: 'not_output', type: 'PERSON' } as const];
        const since = namedPairs(world.custody, WORKSPACE, { state: sealed, roots: [world.root], inputs: [], firsts }, 2, material, leaving(some, [[A, 'ORGANIZATION'], [B, null], [C, 'PERSON']]));
        assert.deepEqual(since.pairs.flatMap((pair) => (pair.held ? [pair.a, pair.b] : [])), [side(C, 'x'.repeat(64)), side(D, null), { id: A, ...kept }, { id: B, ...kept }]);
        const shown = leaving(out, [[A, 'ORGANIZATION'], [B, null]]);
        const forms = (leaves: typeof shown) => [A, B].map((id, i) => identityForms({ id, type: 'PERSON', forms: 1 }, [[W1, W2][i]!], material, leaves).map((form) => ('value' in form ? form.value : form.reason)));
        assert.deepEqual([forms(shown), forms(leaving(some, [[A, 'ORGANIZATION'], [B, null]])), forms(leaving(some, []))], [[['Greta Lindqvist'], ['Bosse Ekberg']], [['not_output'], ['not_output']], [['Greta Lindqvist'], ['Bosse Ekberg']]]);
    } finally {
        material.forget();
    }
});

// @lesson -- red with a pair's threshold or score held only inside 0 to 1 (packages/seal/src/frame.ts, isScore): a record the judge's
// runtime admits, a score of 1 at a threshold near 1 or of 0 near 0, refused at its writing.
test('@lesson a pair a document proves, its score 1, at a threshold near 1 the judge\'s runtime admits, and one of score 0 near 0: kept, written and read back as kept', () => {
    for (const [threshold, score] of [[0.95, 1], [0.05, 0]] as const) {
        const named = unsurePairs(state([[A, B, score]], threshold), [], 1, bare);
        const [pair] = named.pairs;
        assert.deepEqual(pair, { held: true, of: 1, threshold, score, a: bare(A), b: bare(B) }, `${score} at ${threshold} kept`);
        let frame: Uint8Array | null = null;
        assert.doesNotThrow(() => { frame = encodeFrame([{ place: 'pair', index: 0, slots: [], pair: pair! }]); }, `${score} at ${threshold} written`);
        assert.deepEqual(decodeFrame(frame!), [{ place: 'pair', index: 0, slots: [], pair }], `${score} at ${threshold} read back`);
    }
});
