// An administrator's operation and a person's erasure computed with the step's scores (calls/identityClasses.ts), on invented states: a
// link, a veto and an unmerge decide what they write on the classes the scores make, not on the manual links alone; a pair the closure
// names that no step judged is read as not the same, so that an operation unites nothing unjudged; a removal lifts the vetoes of its
// unmerge's cut that stand, and an unmerge's veto said again is written, the administrator's own; an erasure keeps of the state the
// others' types alone, sealed again; with no state, the classes are the manual links'. Two persons' full names with no word in common, a
// pair the step read under another type, are one class after no operation but a link of the two.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StepInput } from '../../../../packages/masker-wire/src/index.ts';
import type { NameType } from '../entities.ts';
import { judgeDouble } from '../judge/testing/judgeDouble.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { openArchive, sealArchive } from '../identity/archives.ts';
import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { sealRegistryValue } from '../codec/gbc1.ts';
import { publishedNames, publishedTexts, shapeOf } from '../identity/names.ts';
import { nodeViews } from '../identity/nodes.ts';
import type { RebuiltPage } from '../identity/pages.ts';
import { YIELD_MS } from '../identity/pace.ts';
import { STATE_KEY, identityStep, type StepState } from '../identity/step.ts';
import { operationOutcomeWork } from '../../../../packages/identity-classes/src/operation.ts';
import { paced } from '../../../../packages/identity-classes/src/paced.ts';
import { identityClassesCall, type IdentityClassesCall } from './identityClasses.ts';
import type { Custody } from '../custody/custody.ts';
import { SPACE, WORKSPACE, sealedWorld } from './testing/world.ts';
import { openRootHeld } from './wraps.ts';
import { PROPOSAL_QUESTION_UNITS } from '../identity/proposals.ts';

const [A, B, C, D] = ['a1', 'b2', 'c3', 'd4'].map((h) => h.repeat(8)) as [string, string, string, string];
const random = (n: number) => new Uint8Array(n).fill(3);
const custody = { openRoot: () => ({ ...TEST_KEYS, tag: TEST_KEYS.tag.slice(), lookup: TEST_KEYS.lookup.slice(), idem: TEST_KEYS.idem.slice(), erase: TEST_KEYS.erase.slice(),
    vocab: TEST_KEYS.vocab.slice(), judge: TEST_KEYS.judge.slice(), archive: TEST_KEYS.archive.slice() }), wrapKid: () => 'k', holdsWrapKey: () => true } as unknown as Custody;
const ROOTS = [{ purpose: 1 as const, space: null, counter: 0, kid: 'k', blob: new Uint8Array(60) }];

function stateOf(scores: ReadonlyArray<readonly [string, string, number]>, types: Record<string, string> = { [A]: 'PERSON', [B]: 'PERSON', [C]: 'PERSON', [D]: 'PERSON' },
    apart: StepState['apart'] = [], keyed: Pick<StepState, 'shapes'> = { shapes: [] }): string {
    const state: StepState = { threshold: 0.5, types: Object.entries(types), scores, apart, ...keyed };
    return sealArchive(TEST_KEYS, random, 'prj_t', 'state', STATE_KEY(TEST_KEYS), state);
}

const DEPS = { custody, random, clock: () => 0, yieldToQuestions: async () => {} };
const SIGNAL = new AbortController().signal;

const call = (state: string | null, operation: IdentityClassesCall['operation'], more: Partial<IdentityClassesCall> = {}): IdentityClassesCall => ({
    workspace: 'prj_t', roots: ROOTS, state, types: [A, B, C, D].map((id) => ({ id, type: 'PERSON' })), inputs: [], version: 2, operation, identities: [], ...more,
});

test('an unmerge parts its members from the class the scores made, and writes a veto between every member and the rest of it', async () => {
    const answer = await identityClassesCall(call(stateOf([[A, B, 0.9]]), { kind: 'unmerge', members: [B] }), DEPS, SIGNAL);
    assert.equal(answer.refusal, null);
    assert.deepEqual(answer.write.vetoes, [[A, B]]);
    assert.deepEqual(answer.links, []);
});

test('an unmerge of members of no class with another is refused, writing nothing', async () => {
    const answer = await identityClassesCall(call(stateOf([[A, B, 0.2]]), { kind: 'unmerge', members: [B] }), DEPS, SIGNAL);
    assert.equal(answer.refusal, 'not_one_class');
    assert.deepEqual(answer.write, { vetoes: [], link: null, lifted: [] });
});

test('an operation keeps the step\'s links: a veto on another pair publishes the classes of the scores with it', async () => {
    const answer = await identityClassesCall(call(stateOf([[A, B, 0.9]]), { kind: 'veto', pair: [C, D] }), DEPS, SIGNAL);
    assert.deepEqual(answer.links, [{ id: B, root: A }]);
    assert.deepEqual(answer.write.vetoes, [[C, D]]);
});

test('a link\'s class is checked against the pairs no step judged, read as not the same: an operation unites nothing unjudged', async () => {
    // A and B one by the scores; a link of B and C, a pair never judged between A and C: A stays out of the link's class.
    const answer = await identityClassesCall(call(stateOf([[A, B, 0.9]]), { kind: 'link', pair: [B, C], type: null }), DEPS, SIGNAL);
    assert.equal(answer.refusal, null);
    assert.deepEqual(answer.write.link, { pair: [B, C], type: null });
    assert.deepEqual(answer.links, [{ id: C, root: B }]);
});

test('a removal lifts the vetoes its unmerge wrote that stand, and the scores join what the cut parted; a cut none of which stands, refused', async () => {
    const cut = { kind: 'veto' as const, a: A, b: B, version: 1, type: null, unmerge: true };
    const own = { kind: 'veto' as const, a: C, b: D, version: 1, type: null, unmerge: false };
    const answer = await identityClassesCall(call(stateOf([[A, B, 0.9], [C, D, 0.9]]), { kind: 'removal', unmerge: 1 }, { inputs: [cut, own] }), DEPS, SIGNAL);
    assert.deepEqual(answer.write, { vetoes: [], link: null, lifted: [[A, B]] }, 'the unmerge\'s, not the veto said at its generation');
    assert.deepEqual(answer.links, [{ id: B, root: A }]);
    for (const unmerge of [1, 2]) {
        const none = await identityClassesCall(call(stateOf([]), { kind: 'removal', unmerge }, { inputs: [own] }), DEPS, SIGNAL);
        assert.equal(none.refusal, 'unmerge_not_found');
    }
});

test('a veto on a pair an unmerge vetoed is written, the administrator\'s own; on a pair vetoed so already, nothing', async () => {
    const vetoOf = (unmerge: boolean) => [{ kind: 'veto' as const, a: A, b: B, version: 1, type: null, unmerge }];
    assert.deepEqual((await identityClassesCall(call(null, { kind: 'veto', pair: [B, A] }, { inputs: vetoOf(true) }), DEPS, SIGNAL)).write.vetoes, [[A, B]]);
    assert.deepEqual((await identityClassesCall(call(null, { kind: 'veto', pair: [B, A] }, { inputs: vetoOf(false) }), DEPS, SIGNAL)).write.vetoes, []);
});

test('@lesson an erasure keeps of the state the others\' types and shapes alone, its threshold and nothing else -- no score, pair of names apart nor short form, each read on what may have shown her --, sealed again: the classes the manual links\'', async () => {
    // @lesson -- red with her shape kept, or with a member of the state opened carried on unread: the state sealed again names her, though
    // the erasure takes every row of her -- a state sealed with a list of names beside its members keeps it.
    const shapes = [[A, 1], [B, 2], [C, 0], [D, 1]] as const;
    const state = sealArchive(TEST_KEYS, random, 'prj_t', 'state', STATE_KEY(TEST_KEYS), { threshold: 0.5, types: [A, B, C, D].map((id) => [id, 'PERSON']),
        scores: [[A, B, 0.9], [C, D, 0.9], [A, C, 0]], apart: [[A, C]], shapes: [...shapes], shortForms: [[D, [A, B]]], names: [A, C] });
    const answer = await identityClassesCall(call(state, { kind: 'erasure', identities: [A] }), DEPS, SIGNAL);
    assert.deepEqual(answer.links, [], 'C and D apart until the step reads them again');
    const kept = openArchive(TEST_KEYS, 'prj_t', 'state', STATE_KEY(TEST_KEYS), answer.state!) as StepState;
    assert.deepEqual(Object.keys(kept).sort(), ['apart', 'scores', 'shapes', 'shortForms', 'threshold', 'types'], 'the state\'s members alone');
    assert.deepEqual([kept.threshold, kept.types.map(([id]) => id).sort(), kept.scores, kept.apart, kept.shortForms], [0.5, [B, C, D].sort(), [], [], []]);
    assert.deepEqual(kept.shapes, [[B, 2], [C, 0], [D, 1]], 'what the others\' keys need, none of hers');
});

/** A state where the judge read A, a surname, as B's and as C's: `scores` of B and C beside A's, the short form kept. */
const surnamed = (bc: number, ac: number) => sealArchive(TEST_KEYS, random, 'prj_t', 'state', STATE_KEY(TEST_KEYS), {
    threshold: 0.5, types: [A, B, C, D].map((id) => [id, 'PERSON']), scores: [[A, B, 0.9], [A, C, ac], [B, C, bc]], apart: [], shapes: [], shortForms: [[A, [B, C]]] });

test('@lesson an operation reads a surname\'s two persons on its own inputs: an administrator\'s link makes them one, whom it joins; read apart, it joins neither; a veto parts them alone, the margin giving it', async () => {
    // @lesson -- red with the short forms unread by an operation: the surname the judge reads as both's goes to Tadeo by the margin, a class
    // the step after it never publishes; red with the step's readings held apart in the state: the link leaves it alone until the next step;
    // red with a veto read as the judge's reading apart: the surname is no one's on an administrator's word alone.
    const linked = await identityClassesCall(call(surnamed(0.1, 0.6), { kind: 'link', pair: [B, C], type: null }), DEPS, SIGNAL);
    assert.deepEqual(linked.links, [{ id: B, root: A }, { id: C, root: A }]);
    const apart = await identityClassesCall(call(surnamed(0.1, 0.6), { kind: 'veto', pair: [C, D] }), DEPS, SIGNAL);
    assert.deepEqual(apart.links, [], 'read as both\'s, the two read apart: no one\'s');
    const vetoed = await identityClassesCall(call(surnamed(0.9, 0.7), { kind: 'veto', pair: [B, C] }), DEPS, SIGNAL);
    assert.deepEqual(vetoed.links, [{ id: B, root: A }], 'the two parted by the veto alone: the margin gives it');
    const before = await identityClassesCall(call(surnamed(0.9, 0.7), { kind: 'veto', pair: [C, D] }), DEPS, SIGNAL);
    assert.deepEqual(before.links, [{ id: B, root: A }, { id: C, root: A }], 'the control: the two read as one, one class');
});

test('with no state the classes are the manual links\', and no score is read', async () => {
    const inputs = [{ kind: 'link' as const, a: A, b: B, version: 1, type: null, unmerge: false }];
    const answer = await identityClassesCall(call(null, { kind: 'veto', pair: [C, D] }, { inputs }), DEPS, SIGNAL);
    assert.deepEqual(answer.links, [{ id: B, root: A }]);
    assert.equal(answer.state, null);
});

test('an operation\'s closures take their pace as their work paces alone: a link on a state of 2,999 scores', async () => {
    // @lesson -- an operation computed whole holds the masker's event loop for each of its closures, up to three: 0.58 to 0.63 s each at
    // 10,000 identities with 40,000 scores on the Mac mini. Here a clock that passes YIELD_MS at each reading: every checkpoint yields.
    const ids = Array.from({ length: 2_000 }, (_, i) => (i + 1).toString(16).padStart(16, '0'));
    const scores = ids.slice(1).flatMap((id, i): Array<[string, string, number]> => [[ids[i]!, id, i % 7 === 0 ? 0.2 : 0.9], ...(i % 2 === 0 ? [[ids[0]!, id, 0.3] as [string, string, number]] : [])]);
    const types = Object.fromEntries(ids.map((id) => [id, 'PERSON']));
    const operation = { kind: 'link' as const, pair: [ids[0]!, ids[1_999]!] as [string, string], type: null };
    let [t, yields] = [0, 0];
    const deps = { custody, random, clock: () => (t += YIELD_MS), yieldToQuestions: async () => { yields += 1; } };
    const answer = await identityClassesCall(call(stateOf(scores, types), operation, { types: ids.map((id) => ({ id, type: 'PERSON' })) }), deps, SIGNAL);
    let alone = 0;
    const outcome = await paced(operationOutcomeWork({ types: new Map(Object.entries(types)), scores: scores.map(([a, b, score]) => ({ a, b, score })), apart: [],
        threshold: 0.5, inputs: [], version: 2, operation }), async () => { alone += 1; });
    assert.ok(scores.length >= 2_900 && alone >= 10, `the control: ${scores.length} scores, ${alone} checkpoints of its work alone`);
    // And the keys of the classes it leaves, as the step's rule computes them alone (identity/names.ts).
    const roots = new Map(outcome.links.map((l) => [l.id, l.root]));
    await publishedNames(TEST_KEYS, 2, ids.map((id) => ({ id, type: 'PERSON', shape: 0 })), new Map(), (id) => roots.get(id) ?? id, async () => { alone += 1; });
    assert.deepEqual([yields, answer.links], [alone, outcome.links]);
});

test('an operation past its deadline ends at its next checkpoint, taking no turn more', async () => {
    const ids = Array.from({ length: 2_000 }, (_, i) => (i + 1).toString(16).padStart(16, '0'));
    const scores = ids.slice(1).map((id, i): [string, string, number] => [ids[i]!, id, 0.9]);
    const types = Object.fromEntries(ids.map((id) => [id, 'PERSON']));
    const ended = new AbortController();
    let [t, yields] = [0, 0];
    const deps = { custody, random, clock: () => (t += YIELD_MS), yieldToQuestions: async () => { if (++yields === 3) ended.abort(); } };
    const operation = { kind: 'link' as const, pair: [ids[0]!, ids[1_999]!] as [string, string], type: null };
    await assert.rejects(identityClassesCall(call(stateOf(scores, types), operation, { types: ids.map((id) => ({ id, type: 'PERSON' })) }), deps, ended.signal),
        (error: unknown) => error instanceof Error && error.name === 'AbortError');
    assert.equal(yields, 3);
});

test('@lesson an operation\'s keys take as many checkpoints whatever its names write: long names against letters and names of neither, persons of one word against three, short against long', async () => {
    // @lesson -- red with a long name's claims walked over every letters published, or a person's over its runs or the longest surname: the
    // call's work and its checkpoints would follow how many of a project's names are letters and how many words their surnames hold.
    const world = await sealedWorld();
    const sealing = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const { keys } = openRootHeld(world.custody, WORKSPACE, [world.root]);
    const word = (i: number) => Array.from({ length: 5 }, (_, k) => String.fromCharCode(97 + (Math.floor(i / 26 ** k) % 26))).join('');
    // Of the same nodes, types and classes: 400 organizations' names of two words, or 150 letters, 150 names of six long words and 100 of
    // one long word, neither letters nor long; 1,200 persons' surnames alone, or two initials and a long hyphened surname, three keys each.
    const body = (mix: number, i: number) => (mix === 0 ? `a ${word(i)}` : i < 150 ? `ab${word(i)}` : i < 300
        ? [0, 1, 2, 3, 4, 5].map((k) => `${String.fromCharCode(97 + k)}${word(i)}${'y'.repeat(14)}`).join(' ') : `Unbroken${word(i)}xx`);
    const namedOf = (mix: number) => [...Array.from({ length: 400 }, (_, i) => [body(mix, i), 'ORGANIZATION'] as const),
        ...Array.from({ length: 1_200 }, (_, i) => [mix === 1 ? `A. B. Vilo-${word(i)}${'z'.repeat(20)}` : `Vilo${word(i)}`, 'PERSON'] as const)]
        .map(([form, type]) => ({ form, type, canonical: canonicalName(form, type), id: identify(keys, type, canonicalName(form, type)).id }));
    const counted = async (mix: number) => {
        const named = namedOf(mix);
        const state = sealArchive(keys, random, WORKSPACE, 'state', STATE_KEY(keys), { threshold: 0.5, types: named.map((n) => [n.id, n.type]),
            scores: [], apart: [], shapes: named.map((n) => [n.id, shapeOf(n.canonical, n.type, [n.form])]) } satisfies StepState);
        const identities = named.map((n) => ({ id: n.id, type: n.type, space: SPACE, wraps: [world.epoch],
            value: encodeBase64url(sealRegistryValue(sealing, world.epoch.counter, { workspace: WORKSPACE, space: SPACE, entity: n.id }, n.canonical, random)) }));
        let [t, yields] = [0, 0];
        const deps = { custody: world.custody, random, clock: () => (t += YIELD_MS), yieldToQuestions: async () => { yields += 1; } };
        const answer = await identityClassesCall({ workspace: WORKSPACE, roots: [world.root], state, inputs: [], version: 2, identities,
            types: named.map((n) => ({ id: n.id, type: n.type })), operation: { kind: 'veto', pair: [named[398]!.id, named[399]!.id] } }, deps, SIGNAL);
        return { yields, keys: answer.names.length, links: answer.links.length };
    };
    const written = (mix: number) => namedOf(mix).flatMap((n) => publishedTexts(n.canonical, n.type, shapeOf(n.canonical, n.type, [n.form]))).map((x) => x.slice(0, 4));
    assert.deepEqual([0, 1].map((mix) => ['O|a|', 'P|s|', 'P|i|'].map((kind) => written(mix).filter((x) => x === kind).length)), [[0, 1_200, 0], [150, 1_200, 2_400]],
        'the control: no letters and every person a surname alone, against letters and every person with its initials too');
    const [long, mixed] = [await counted(0), await counted(1)];
    assert.ok(long.yields > 20, `the control: ${long.yields} checkpoints`);
    assert.deepEqual(mixed, long);
});

/** A page of one passage naming the names given, each where its form stands, for the identity step to read. */
function pageOf(n: number, names: ReadonlyArray<{ readonly id: string; readonly form: string; readonly detected?: NameType }>): RebuiltPage {
    const document = `doc_${String(n).repeat(32)}`;
    let text = 'Present: ';
    const mentions = names.map((x) => {
        const start = text.length;
        text += `${x.form}; `;
        return { id: x.id, document, page: 1, start, end: start + x.form.length, surface: x.form, detected: x.detected ?? 'PERSON' as const };
    });
    return { document, version: 1, page: 1, write: String(n).repeat(16), text, passages: [{ ordinal: 1, start: 0, end: text.length }], mentions,
        surfaces: new Map(names.map((x) => [x.id, [x.form]])), short: new Map(),
        proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
}

type Named = { readonly id: string; readonly form: string; readonly detected: NameType };
const linkOf = (a: string, b: string, version: number, type: string | null): StepInput =>
    ({ kind: 'link', a: a < b ? a : b, b: a < b ? b : a, version, type, unmerge: false });

/**
 * The step's state where Ivara Neld was read under an organization's type -- an administrator's link of hers to Luma Works, an
 * organization's, at version 1 -- and the judge reads every pair a page names as one: her pair with Osten Vark, two persons' full names
 * with no word in common, judged then, as the pages' other pairs.
 */
async function readUnderAnotherType(names: readonly Named[], pages: readonly (readonly Named[])[]): Promise<{ readonly state: string; readonly inputs: StepInput[] }> {
    const [neld, , luma] = names as [Named, Named, Named];
    const inputs = [linkOf(neld.id, luma.id, 1, 'ORGANIZATION')];
    const rebuilt = pages.map((p, i) => pageOf(i + 1, p));
    const out = await identityStep({
        workspace: 'prj_t', keys: TEST_KEYS, pages: rebuilt, pagesUnread: 0,
        present: { documents: new Set(rebuilt.map((p) => `${p.document}@1`)), writes: new Set(rebuilt.map((p) => p.write)), passages: new Set(rebuilt.map((p) => `${p.document}@1#1`)) },
        canonicals: new Map(names.map((x) => [x.id, canonicalName(x.form, x.detected)])), types: new Map(), inputs, index: [], judgments: [], proposals: [], budgetMs: 1e9,
        generation: 1,
    }, { judge: judgeDouble({ score: () => 0.99, reply: () => '{"groups": [[1, 2]]}' }), random, clock: () => 0, yieldToQuestions: async () => {} }, SIGNAL);
    return { state: out.publication!.state, inputs };
}

const NAMES = (minted: boolean): Named[] => [['Ivara Neld', 'PERSON'], ['Osten Vark', 'PERSON'], ['Luma Works', 'ORGANIZATION'], ['Osten Drae', 'PERSON']].map(([form, type], i) =>
    ({ form: form!, detected: type as NameType, id: minted ? identify(TEST_KEYS, type as NameType, canonicalName(form!, type as NameType)).id : [A, B, C, D][i]! }));
const rootOf = (links: ReadonlyArray<{ readonly id: string; readonly root: string }>, id: string) => links.find((l) => l.id === id)?.root ?? id;

for (const minted of [false, true]) {
    for (const kind of ['veto', 'unmerge'] as const) {
        test(`@lesson two persons' full names with no word in common, judged while one was an organization's, are one class after no ${kind} that gives her back a person's type, ids ${minted ? 'the canonicals\' own' : 'invented'}`, async () => {
            // @lesson -- red with the veto read on the types of the step alone: the score its judge read under the organization's type joins them.
            const [neld, vark, luma] = NAMES(minted) as [Named, Named, Named];
            const { state, inputs } = await readUnderAnotherType([neld, vark, luma], [[neld, vark], [luma]]);
            const opened = openArchive(TEST_KEYS, 'prj_t', 'state', STATE_KEY(TEST_KEYS), state) as StepState;
            const pair = [neld.id, vark.id].sort() as [string, string];
            assert.ok(opened.scores.some(([a, b, score]) => a === pair[0] && b === pair[1] && score > opened.threshold), 'the control: judged as one, under her organization\'s type');
            assert.deepEqual(opened.apart, [pair], 'and kept apart, whatever its types');
            const operation = kind === 'veto' ? { kind, pair: [neld.id, luma.id] as [string, string] } : { kind, members: [neld.id] };
            const types = [neld, vark, luma].map((x) => ({ id: x.id, type: x.detected }));
            const answer = await identityClassesCall(call(state, operation, { inputs, types }), DEPS, SIGNAL);
            assert.equal(answer.refusal, null);
            assert.notEqual(rootOf(answer.links, neld.id), rootOf(answer.links, vark.id), 'Ivara Neld and Osten Vark one class');
            // Only a link of the two makes them one.
            const linked = await identityClassesCall(call(state, { kind: 'link', pair, type: null }, { inputs: [...inputs, ...answer.write.vetoes.map(([a, b]) => ({ kind: 'veto' as const, a, b, version: 2, type: null, unmerge: kind === 'unmerge' }))], types, version: 3 }), DEPS, SIGNAL);
            assert.equal(rootOf(linked.links, neld.id), rootOf(linked.links, vark.id), 'a link of the two');
        });
    }
}

test('@lesson the classes an operation starts from hold no two persons\' full names with no word in common: an unmerge of one from the other, no class holding them, is refused', async () => {
    // @lesson -- red with the pairs of names apart left out of the classes before the operation: the score read under the organization's type
    // makes them one class there, and the unmerge cuts it.
    const [neld, vark, luma] = NAMES(false) as [Named, Named, Named];
    const { state, inputs } = await readUnderAnotherType([neld, vark, luma], [[neld, vark], [luma]]);
    const later: StepInput[] = [...inputs, { kind: 'veto', a: neld.id, b: luma.id, version: 2, type: null, unmerge: false }];
    const answer = await identityClassesCall(call(state, { kind: 'unmerge', members: [vark.id] }, { inputs: later, types: [neld, vark, luma].map((x) => ({ id: x.id, type: x.detected })), version: 3 }), DEPS, SIGNAL);
    assert.equal(answer.refusal, 'not_one_class');
});

test('@lesson a removal that lifts an unmerge\'s cut, its link to an organization vetoed since, leaves two persons\' full names with no word in common two classes', async () => {
    // @lesson -- red with the veto read on the types of the step alone: the cut lifted, the score read under the organization's type joins them.
    const [neld, vark, luma] = NAMES(false) as [Named, Named, Named];
    const { state, inputs } = await readUnderAnotherType([neld, vark, luma], [[neld, vark], [luma]]);
    const later: StepInput[] = [...inputs, { kind: 'veto', a: neld.id, b: luma.id, version: 2, type: null, unmerge: false }, { kind: 'veto', a: neld.id, b: vark.id, version: 3, type: null, unmerge: true }];
    const answer = await identityClassesCall(call(state, { kind: 'removal', unmerge: 3 }, { inputs: later, types: [neld, vark, luma].map((x) => ({ id: x.id, type: x.detected })), version: 4 }), DEPS, SIGNAL);
    assert.deepEqual(answer.write.lifted, [[neld.id, vark.id]], 'the control: the cut lifted');
    assert.notEqual(rootOf(answer.links, neld.id), rootOf(answer.links, vark.id));
});

test('@lesson a link of two other names that makes her class a person\'s leaves two persons\' full names with no word in common two classes', async () => {
    // @lesson -- red with the veto read on the types of the step alone: her class a person's, the scores read under the organization's type join them.
    const [neld, vark, luma, drae] = NAMES(false) as [Named, Named, Named, Named];
    const { state, inputs } = await readUnderAnotherType([neld, vark, luma, drae], [[neld, vark], [vark, luma], [vark, drae]]);
    const types = [neld, vark, luma, drae].map((x) => ({ id: x.id, type: x.detected }));
    const answer = await identityClassesCall(call(state, { kind: 'link', pair: [luma.id, drae.id], type: 'PERSON' }, { inputs, types }), DEPS, SIGNAL);
    assert.equal(answer.refusal, null);
    assert.equal(rootOf(answer.links, neld.id), rootOf(answer.links, drae.id), 'the control: her class, Luma Works\' and Osten Drae\'s, a person\'s');
    assert.notEqual(rootOf(answer.links, neld.id), rootOf(answer.links, vark.id));
});

test('@lesson each operation publishes the keys the step\'s rule gives of the classes it leaves, from its state and the values: a link, a type\'s change, a veto, an unmerge, its removal, an erasure', async () => {
    // @lesson -- red with the keys computed without what the state keeps of the pages, the shapes, or without the
    // canonicals the values give: a class an operation makes or parts would publish keys of what it is not, or not of what it is.
    const world = await sealedWorld();
    const { keys } = openRootHeld(world.custody, WORKSPACE, [world.root]);
    const sealing = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const named = ([['Department for Harbour and Tides', 'ORGANIZATION'], ['DHT', 'ORGANIZATION'], ['Orrin Halvey', 'PERSON'], ['O. Halvey', 'PERSON'],
        ['Kate Moss', 'PERSON'], ['Ines Varga', 'PERSON'], ['Wren Ostby-Kole', 'PERSON']] as const).map(([form, type]) =>
        ({ form, type, canonical: canonicalName(form, type), id: identify(keys, type, canonicalName(form, type)).id }));
    const [long, short, liam, initial, kate, ann, rain] = named as [typeof named[0], typeof named[0], typeof named[0], typeof named[0], typeof named[0], typeof named[0], typeof named[0]];
    const text = 'The Department for Harbour and Tides (DHT) wrote to Orrin Halvey. O. Halvey, Kate Moss, Ines Varga and Wren Ostby-Kole replied.';
    const document = `doc_${'1'.repeat(32)}`;
    const mentions = named.map((n) => ({ id: n.id, document, page: 1, start: text.indexOf(n.form), end: text.indexOf(n.form) + n.form.length, surface: n.form, detected: n.type }))
        .sort((x, y) => x.start - y.start);
    const page: RebuiltPage = { document, version: 1, page: 1, write: '1'.repeat(16), text, passages: [{ ordinal: 1, start: 0, end: text.length }], mentions,
        surfaces: new Map(named.map((n) => [n.id, [n.form]])), short: new Map(),
        proposal: { end: text.length, room: PROPOSAL_QUESTION_UNITS, values: mentions.map((m) => ({ ...m, name: true })) } };
    const canonicals = new Map(named.map((n) => [n.id, n.canonical]));
    // The step: the judge reads Orrin Halvey and O. Halvey as one, every other pair apart; the document defines DHT.
    const halvey = (t: string) => /^Name [12]: Orrin Halvey$/mu.test(t) && /^Name [12]: O\. Halvey$/mu.test(t);
    const step = await identityStep({
        workspace: WORKSPACE, keys, pages: [page], pagesUnread: 0, canonicals, types: new Map(), inputs: [], index: [], judgments: [], proposals: [], budgetMs: 1e9,
        generation: 1, present: { documents: new Set([`${document}@1`]), writes: new Set([page.write]), passages: new Set([`${document}@1#1`]) },
    }, { judge: judgeDouble({ score: (t) => (halvey(t) ? 0.9 : 0.1), reply: () => '{"groups": [[1, 2, 3, 4, 5, 6, 7]]}' }), random, clock: () => 0, yieldToQuestions: async () => {} }, SIGNAL);
    const state = step.publication!.state;
    assert.deepEqual([rootOf(step.publication!.links, short.id), rootOf(step.publication!.links, initial.id)], [[long.id, short.id].sort()[0], [liam.id, initial.id].sort()[0]],
        'the control: the definition and the judge\'s one pair, the classes');
    // What the step's rule publishes of given classes, read again of the pages: the nodes' shapes, a node erased left out.
    const views = await nodeViews([page]);
    const shapes = new Map([...views.values()].map((v) => [v.id, shapeOf(canonicals.get(v.id)!, v.type, v.forms)] as const));
    const expected = (generation: number, links: ReadonlyArray<{ readonly id: string; readonly root: string }>, without: ReadonlySet<string> = new Set()) =>
        publishedNames(keys, generation, [...views.values()].filter((v) => !without.has(v.id)).map((v) => ({ id: v.id, type: v.type, shape: shapes.get(v.id)! })), canonicals,
            (id) => rootOf(links, id));
    assert.deepEqual(step.publication!.names, await expected(1, step.publication!.links), 'the control: the step\'s own keys');
    const identities = named.map((n) => ({ id: n.id, type: n.type, space: SPACE, wraps: [world.epoch],
        value: encodeBase64url(sealRegistryValue(sealing, world.epoch.counter, { workspace: WORKSPACE, space: SPACE, entity: n.id }, n.canonical, random)) }));
    const deps = { custody: world.custody, random, clock: () => 0, yieldToQuestions: async () => {} };
    const operate = (operation: IdentityClassesCall['operation'], inputs: StepInput[] = [], version = 2) => identityClassesCall({
        workspace: WORKSPACE, roots: [world.root], state, inputs, version, operation, identities,
        types: named.map((n) => ({ id: n.id, type: n.type })),
    }, deps, SIGNAL);
    const unmergeAt = (v: number): StepInput[] => [[initial.id, liam.id].sort() as [string, string]].map(([a, b]) => ({ kind: 'veto', a, b, version: v, type: null, unmerge: true }));
    const cases: ReadonlyArray<readonly [string, Promise<Awaited<ReturnType<typeof operate>>>, ReadonlySet<string>, number]> = [
        ['a link', operate({ kind: 'link', pair: [kate.id, ann.id], type: null }), new Set(), 2],
        ['a type\'s change', operate({ kind: 'link', pair: [rain.id, long.id], type: 'PERSON' }, [linkOf(rain.id, long.id, 1, 'ORGANIZATION')]), new Set(), 2],
        ['a veto', operate({ kind: 'veto', pair: [liam.id, initial.id] }), new Set(), 2],
        ['an unmerge', operate({ kind: 'unmerge', members: [initial.id] }), new Set(), 2],
        ['its removal', operate({ kind: 'removal', unmerge: 2 }, unmergeAt(2), 3), new Set(), 3],
        ['an erasure of a person', operate({ kind: 'erasure', identities: [liam.id, initial.id] }), new Set([liam.id, initial.id]), 2],
        ['an erasure of a defined short form', operate({ kind: 'erasure', identities: [short.id] }), new Set([short.id]), 2],
    ];
    for (const [name, answered, erased, generation] of cases) {
        const answer = await answered;
        assert.equal(answer.refusal, null, name);
        assert.deepEqual(answer.names, await expected(generation, answer.links, erased), name);
        assert.ok(answer.names.every((n) => !erased.has(n.entity)), `${name}: no row names an identity erased`);
    }
    assert.notDeepEqual((await cases[2]![1]).names, await expected(2, step.publication!.links), 'the control: a veto that parts a class moves its keys');
});
