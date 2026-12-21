// The classes of a project's identities (classes.ts), on invented scores: each case a lesson -- transitivity, partial names, a type and
// a title, the bridges, the chains and the clique, the cap, a tie, the manual links and the vetoes, an unmerge, the bound -- and, on
// random invented inputs, the same classes for the same inputs in any order, byte for byte, and no class across a veto, two types or a
// pair read as not the same but through a manual link. A judge here is a function of a pair, run to the closure's fixed point as the
// judge's step will run it. The classes computed paced are the classes computed whole, to the bit, every loop of their work counts its
// units, the bridges' pairs among them one by one, and a class's bridges whose pairs pass the bound of a union all stay alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALIBRATION_STEP, CLASS_BOUNDS, classesWork, unmergeVetoes, unsureAt, type ClassInputs, type Classes, type JudgedPair, type ManualLink, type PairInput } from './classes.ts';
import { settledWork } from './operation.ts';
import { classesOf, settled as operationSettled } from './testing/whole.ts';
import { paced } from './paced.ts';

const P = { ...CLASS_BOUNDS, threshold: 0.5 };
const id = (n: number): string => n.toString(16).padStart(16, '0');
const typed = (ids: readonly string[], type = 'PERSON'): Map<string, string> => new Map(ids.map((x) => [x, type]));
const judgedPairs = (scores: Record<string, number>, names: Record<string, string>): JudgedPair[] =>
    Object.entries(scores).map(([k, score]) => { const [a, b] = k.split('-') as [string, string]; return { a: names[a]!, b: names[b]!, score }; });

/** The classes as member lists, for a lesson's eye. */
const groups = (r: Classes): string[][] => r.classes.map((c) => [...c.members]);

/** The closure run to its fixed point: every pair it needs judged by `judge`, then run again, until it needs none. */
function settled(input: ClassInputs, judge: (a: string, b: string) => number, rounds = 50): Classes & { readonly judged: readonly JudgedPair[] } {
    let scores = [...input.scores];
    for (let i = 0; i < rounds; i++) {
        const r = classesOf({ ...input, scores }, P);
        if (r.needs.length === 0) return { ...r, judged: scores };
        scores = [...scores, ...r.needs.map(([a, b]) => ({ a, b, score: judge(a, b) }))];
    }
    throw new Error('the closure did not settle');
}

/** Named identities, each 16 hex in the order of the names. */
function named(...names: string[]): Record<string, string> {
    return Object.fromEntries(names.map((n, i) => [n, id(i + 1)]));
}

test('transitivity: B accepted with A and with C, A read apart from C; the closure asks A with C, and B chooses one class or abstains', () => {
    const n = named('A', 'B', 'C');
    const types = typed(Object.values(n));
    const asked = classesOf({ types, scores: judgedPairs({ 'A-B': 0.9, 'B-C': 0.6 }, n), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual(asked.needs, [[n.A, n.C]], 'the closure names the pair it still needs');
    const chosen = classesOf({ types, scores: judgedPairs({ 'A-B': 0.9, 'B-C': 0.6, 'A-C': 0.1 }, n), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual([groups(chosen), chosen.needs], [[[n.A, n.B]], []], 'by the margin, B goes with A, and C stays apart');
    const abstained = classesOf({ types, scores: judgedPairs({ 'A-B': 0.9, 'B-C': 0.8, 'A-C': 0.1 }, n), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual(groups(abstained), [], 'within the margin, B abstains: no class links A and C');
});

test('the closure names a pair of a node\'s two partners that no union asks: the one that would make it a bridge', () => {
    const n = named('A', 'B', 'C', 'D');
    const r = classesOf({ types: typed(Object.values(n)), scores: judgedPairs({ 'A-D': 0.95, 'A-B': 0.9, 'B-C': 0.6, 'C-D': 0.1 }, n), vetoes: [], links: [], apart: [] }, P);
    // The union of A's class with C is refused at D and C, read apart, before it asks A with C: B's partners ask it.
    assert.deepEqual(r.needs, [[n.A, n.C], [n.B, n.D]]);
});

test('two partial names accepted together, each with its full name: both become bridges and the two persons stay apart', () => {
    const n = named('AliceRossi', 'Rossi', 'Neri', 'BrunoNeri');
    const types = typed(Object.values(n));
    const scores = judgedPairs({ 'AliceRossi-Rossi': 0.9, 'Rossi-Neri': 0.8, 'Neri-BrunoNeri': 0.9 }, n);
    assert.deepEqual(classesOf({ types, scores, vetoes: [], links: [], apart: [] }, P).needs, [[n.AliceRossi, n.Neri], [n.AliceRossi, n.BrunoNeri], [n.Rossi, n.BrunoNeri]],
        'a bridge\'s partners, and every pair of the two classes step A would unite');
    const r = settled({ types, scores, vetoes: [], links: [], apart: [] }, () => 0.1);
    assert.deepEqual(groups(r), [[n.AliceRossi, n.Rossi], [n.Neri, n.BrunoNeri]]);
});

test('a surname saved as an organization stays out of the person\'s class: a type is a hard prohibition, an accepted pair no edge', () => {
    const n = named('AliceRossi', 'Rossi');
    const types = new Map([[n.AliceRossi, 'PERSON'], [n.Rossi, 'ORGANIZATION']]);
    const r = classesOf({ types, scores: judgedPairs({ 'AliceRossi-Rossi': 0.95 }, n), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual([groups(r), r.needs], [[], []]);
});

test('a title the lexicon lacks: accepted with two persons the judge reads apart, it is a bridge, and never links them', () => {
    const n = named('AliceRossi', 'BeatriceRossi', 'PresidenteRossi');
    const types = typed(Object.values(n));
    const scores = judgedPairs({ 'AliceRossi-PresidenteRossi': 0.7, 'BeatriceRossi-PresidenteRossi': 0.72, 'AliceRossi-BeatriceRossi': 0.2 }, n);
    assert.deepEqual(groups(classesOf({ types, scores, vetoes: [], links: [], apart: [] }, P)), [], 'within the margin it abstains');
    const leaning = judgedPairs({ 'AliceRossi-PresidenteRossi': 0.95, 'BeatriceRossi-PresidenteRossi': 0.7, 'AliceRossi-BeatriceRossi': 0.2 }, n);
    assert.deepEqual(groups(classesOf({ types, scores: leaning, vetoes: [], links: [], apart: [] }, P)), [[n.AliceRossi, n.PresidenteRossi]]);
});

test('what a union refused is never joined later: the same incompatible pair blocks every union between the two classes', () => {
    const n = named('X', 'Y', 'Z', 'W');
    const types = typed(Object.values(n));
    const scores = judgedPairs({ 'X-Z': 0.9, 'Z-W': 0.9, 'W-Y': 0.9, 'X-Y': 0.1, 'X-W': 0.9, 'Z-Y': 0.9 }, n);
    const r = settled({ types, scores, vetoes: [], links: [], apart: [] }, (a, b) => (pairOf(a, b, n.X, n.Y) ? 0.1 : 0.9));
    assert.ok(r.classes.every((c) => !(c.members.includes(n.X) && c.members.includes(n.Y))), 'X and Y in no class together');
});

function pairOf(a: string, b: string, x: string, y: string): boolean {
    return (a === x && b === y) || (a === y && b === x);
}

test('bridges abstain within the margin, choose past it, and stay alone with no class open to them or beside an incompatible bridge', () => {
    const n = named('A', 'A2', 'B', 'C', 'C2', 'D1', 'D2', 'E', 'F', 'G', 'H');
    const types = typed(Object.values(n));
    const hand = (x: string, y: string, version: number): ManualLink => ({ a: n[x]!, b: n[y]!, version, type: null });
    // Abstaining and choosing are the transitivity lesson's. B, accepted with A and C, is read apart from a member of each class.
    const closed = classesOf({ types, scores: judgedPairs({ 'A-B': 0.9, 'B-C': 0.9, 'A-C': 0.1, 'A2-B': 0.1, 'B-C2': 0.1 }, n), vetoes: [], links: [hand('A', 'A2', 1), hand('C', 'C2', 2)], apart: [] }, P);
    assert.deepEqual([groups(closed), closed.needs], [[[n.A, n.A2], [n.C, n.C2]], []], 'no class is open to B: it stays alone');
    // E and F each choose the class of D1 and D2 by the margin: read apart from each other, both stay alone; read alike, both enter.
    const scores = { 'D1-E': 0.9, 'D2-E': 0.9, 'E-G': 0.6, 'D1-G': 0.1, 'D2-G': 0.1, 'D1-F': 0.9, 'D2-F': 0.9, 'F-H': 0.6, 'D1-H': 0.1, 'D2-H': 0.1 };
    const apart = classesOf({ types, scores: judgedPairs({ ...scores, 'E-F': 0.1 }, n), vetoes: [], links: [hand('D1', 'D2', 1)], apart: [] }, P);
    assert.deepEqual([groups(apart), apart.needs], [[[n.D1, n.D2]], []]);
    const alike = settled({ types, scores: judgedPairs({ ...scores, 'E-F': 0.9 }, n), vetoes: [], links: [hand('D1', 'D2', 1)], apart: [] }, () => 0.1);
    assert.deepEqual(groups(alike), [[n.D1, n.D2, n.E, n.F]]);
});

test('two classes of one score for a bridge are a tie: it abstains; a vetoed pair is no partner, so a veto can leave no bridge', () => {
    const n = named('A', 'B', 'C');
    const types = typed(Object.values(n));
    const tie = classesOf({ types, scores: judgedPairs({ 'A-B': 0.8, 'B-C': 0.8, 'A-C': 0.1 }, n), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual(groups(tie), [], 'a tie never links');
    const vetoed = classesOf({ types, scores: judgedPairs({ 'A-B': 0.9, 'B-C': 0.6, 'A-C': 0.1 }, n), vetoes: [{ a: n.A, b: n.B, version: 1 }], links: [], apart: [] }, P);
    assert.deepEqual(groups(vetoed), [[n.B, n.C]], 'B, accepted with C alone, is no bridge, and joins C');
});

test('a score at the threshold is a tie: it never links, reads the pair as not the same, and makes no partner', () => {
    const n = named('A', 'B', 'C', 'D');
    const types = typed(Object.values(n));
    assert.deepEqual(groups(classesOf({ types, scores: judgedPairs({ 'A-B': 0.5 }, n), vetoes: [], links: [], apart: [] }, P)), []);
    const r = classesOf({ types, scores: judgedPairs({ 'A-B': 0.9, 'B-C': 0.9, 'A-C': 0.5 }, n), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual(groups(r), [], 'A and C at the threshold are incompatible: B, a bridge in a tie, abstains');
    // A partner at the threshold would make A a bridge, C read apart from B: A would abstain between B and D, and no class would form.
    const partner = classesOf({ types, scores: judgedPairs({ 'A-B': 0.9, 'A-D': 0.9, 'A-C': 0.5, 'B-C': 0.1 }, n), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual([groups(partner), partner.needs], [[[n.A, n.B, n.D]], [[n.B, n.D]]], 'A, at the threshold with C, is no bridge: A, B and D one class');
});

test('a chain of 10 forms, one of 15 and a clique of 12 are each one class, its root the smallest id', () => {
    for (const [what, size, clique] of [['a chain of 10', 10, false], ['a chain of 15', 15, false], ['a clique of 12', 12, true]] as const) {
        const ids = Array.from({ length: size }, (_, i) => id(100 + i));
        const scores: JudgedPair[] = [];
        for (let i = 0; i < size; i++) for (let j = i + 1; j < size; j++) if (clique || j === i + 1) scores.push({ a: ids[i]!, b: ids[j]!, score: 0.9 });
        const r = settled({ types: typed(ids), scores, vetoes: [], links: [], apart: [] }, () => 0.9);
        assert.deepEqual(groups(r), [ids], what);
        assert.equal(r.classes[0]!.root, ids[0], what);
    }
});

test('an identity of more than eight accepted partners is a hub: never tried as a bridge, its unions checked against whole classes', () => {
    const hub = id(1);
    const spokes = Array.from({ length: 9 }, (_, i) => id(10 + i));
    const scores: JudgedPair[] = spokes.map((s, i) => ({ a: hub, b: s, score: 0.9 - i * 0.01 }));
    // Two spokes read apart from each other: a bridge would abstain or choose; a hub takes the first and step A keeps the second out.
    scores.push({ a: spokes[0]!, b: spokes[1]!, score: 0.1 });
    const r = classesOf({ types: typed([hub, ...spokes]), scores, vetoes: [], links: [], apart: [] }, P);
    assert.ok(r.needs.every(([a, b]) => a !== hub && b !== hub), 'a hub\'s partners are not paired for a bridge\'s closure');
    const settledHub = settled({ types: typed([hub, ...spokes]), scores, vetoes: [], links: [], apart: [] }, (a, b) => (pairOf(a, b, spokes[0]!, spokes[1]!) ? 0.1 : 0.9));
    assert.equal(settledHub.classes.length, 1);
    assert.ok(settledHub.classes[0]!.members.includes(hub) && settledHub.classes[0]!.members.includes(spokes[0]!) && !settledHub.classes[0]!.members.includes(spokes[1]!));
});

test('a union of more than 256 pairs is refused, and asks no pair of the closure; one of 256 is made, its pairs asked', () => {
    const left = Array.from({ length: 17 }, (_, i) => id(0x100 + i));
    const right = Array.from({ length: 16 }, (_, i) => id(0x200 + i));
    const scores: JudgedPair[] = [];
    for (const side of [left, right]) for (let i = 0; i < side.length; i++) for (let j = i + 1; j < side.length; j++) scores.push({ a: side[i]!, b: side[j]!, score: 0.9 });
    scores.push({ a: left[0]!, b: right[0]!, score: 0.6 });
    const r = classesOf({ types: typed([...left, ...right]), scores, vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual([groups(r), r.needs.length], [[left, right], 0]);
    assert.deepEqual(Object.keys(r).sort(), ['classes', 'links', 'needs', 'refused'], 'the classes, their links, the refusals and the pairs needed: no count a reader does not take');
    const fits = classesOf({ types: typed([...left.slice(0, 16), ...right]), scores: scores.filter((s) => s.a !== left[16] && s.b !== left[16]), vetoes: [], links: [], apart: [] }, P);
    assert.deepEqual([groups(fits).length, fits.needs.length], [1, 255], '16 by 16 is 256 pairs: within the cap, one class, its pairs asked');
});

test('@lesson two persons\' full names with no word in common, a pair the inputs name apart, are one class through no score: along their own pair, through a third or as a bridge\'s choice; within what a link by hand made they are, and two organizations so named are read by their score', () => {
    // @lesson -- red with the pair read only where a score of its own says not the same: a score read when one of the two was of another type,
    // or none, unites them along their pair or through a third.
    const n = named('IvaraNeld', 'OstenVark', 'IvaraVark');
    const types = typed(Object.values(n));
    const apart = [[n.IvaraNeld, n.OstenVark]] as const;
    assert.deepEqual(groups(classesOf({ types, scores: judgedPairs({ 'IvaraNeld-OstenVark': 0.9 }, n), vetoes: [], links: [], apart }, P)), [], 'their own pair');
    const third = classesOf({ types, scores: judgedPairs({ 'IvaraNeld-IvaraVark': 0.95, 'OstenVark-IvaraVark': 0.6 }, n), vetoes: [], links: [], apart }, P);
    assert.deepEqual([groups(third), third.needs], [[[n.IvaraNeld, n.IvaraVark]], []], 'a third, a bridge between them: it chooses one, and the closure asks nothing');
    const hub = classesOf({ types, scores: judgedPairs({ 'IvaraNeld-IvaraVark': 0.9, 'OstenVark-IvaraVark': 0.9 }, n), vetoes: [], links: [{ a: n.IvaraVark, b: n.IvaraNeld, version: 1, type: null }], apart }, P);
    assert.deepEqual(groups(hub), [[n.IvaraNeld, n.IvaraVark]], 'a third linked by hand to one: the other joins it through no score');
    assert.deepEqual(groups(classesOf({ types, scores: [], vetoes: [], links: [{ a: n.IvaraNeld, b: n.OstenVark, version: 1, type: null }], apart }, P)), [[n.IvaraNeld, n.OstenVark]], 'a link of the two');
    assert.deepEqual(groups(classesOf({ types: typed(Object.values(n), 'ORGANIZATION'), scores: judgedPairs({ 'IvaraNeld-OstenVark': 0.9 }, n), vetoes: [], links: [], apart }, P)),
        [[n.IvaraNeld, n.OstenVark]], 'two organizations');
    const typedByHand = classesOf({ types, scores: judgedPairs({ 'IvaraNeld-OstenVark': 0.9 }, n), vetoes: [], links: [{ a: n.IvaraNeld, b: n.IvaraVark, version: 1, type: 'ORGANIZATION' }], apart }, P);
    assert.deepEqual(groups(typedByHand), [[n.IvaraNeld, n.IvaraVark]], 'her class an organization\'s: of another type than his, no union');
    assert.throws(() => classesOf({ types, scores: [], vetoes: [], links: [], apart: [[n.IvaraNeld, id(99)]] }, P), TypeError, 'a pair naming an identity of no type');
});

test('a manual link holds against a pair read as not the same and against the type, whose class\'s type keeps a third form of another type out', () => {
    const n = named('Rossi', 'AliceRossi', 'ARossi', 'RossiSpa');
    const types = new Map([[n.Rossi, 'ORGANIZATION'], [n.AliceRossi, 'PERSON'], [n.ARossi, 'PERSON'], [n.RossiSpa, 'ORGANIZATION']]);
    const against = classesOf({ types: typed([n.AliceRossi, n.ARossi]), scores: judgedPairs({ 'AliceRossi-ARossi': 0.1 }, n), vetoes: [], links: [{ a: n.AliceRossi, b: n.ARossi, version: 1, type: null }], apart: [] }, P);
    assert.deepEqual(groups(against), [[n.AliceRossi, n.ARossi]], 'against a pair read as not the same');
    const link: ManualLink = { a: n.Rossi, b: n.AliceRossi, version: 1, type: 'PERSON' };
    const scores = judgedPairs({ 'AliceRossi-ARossi': 0.9, 'Rossi-RossiSpa': 0.9, 'Rossi-ARossi': 0.8, 'AliceRossi-RossiSpa': 0.6, 'ARossi-RossiSpa': 0.6 }, n);
    const r = settled({ types, scores, vetoes: [], links: [link], apart: [] }, () => 0.6);
    assert.deepEqual(r.classes, [{ root: n.Rossi, type: 'PERSON', members: [n.Rossi, n.AliceRossi, n.ARossi] }], 'a person joins; the organization stays out');
    const untyped = classesOf({ types, scores: [], vetoes: [], links: [{ ...link, type: null }], apart: [] }, P);
    assert.deepEqual([groups(untyped), untyped.refused], [[], [{ a: n.Rossi, b: n.AliceRossi, version: 1, why: 'type' }]], 'across two types a link names one');
    const third = classesOf({ types, scores: [], vetoes: [], links: [{ ...link, type: 'LOCATION' }], apart: [] }, P);
    assert.deepEqual(third.refused.map((x) => x.why), ['type'], 'one of the two');
});

test('a type a link named across two types is no type where its two sides come to be of one: their class is theirs, the link holding', () => {
    const n = named('A', 'D', 'F');
    const types = new Map([[n.A, 'PERSON'], [n.D, 'ORGANIZATION'], [n.F, 'ORGANIZATION']]);
    const links: ManualLink[] = [{ a: n.A, b: n.D, version: 1, type: 'PERSON' }, { a: n.D, b: n.F, version: 2, type: 'PERSON' }];
    assert.deepEqual(classesOf({ types, scores: [], vetoes: [], links, apart: [] }, P).classes, [{ root: n.A, type: 'PERSON', members: [n.A, n.D, n.F] }]);
    const parted = classesOf({ types, scores: [], vetoes: [{ a: n.A, b: n.D, version: 3 }, { a: n.A, b: n.F, version: 3 }], links, apart: [] }, P);
    assert.deepEqual([parted.classes, parted.refused], [[{ root: n.D, type: 'ORGANIZATION', members: [n.D, n.F] }], []], 'A parted from the two: their link holds, of their own type');
    const within = classesOf({ types, scores: [], vetoes: [], links: [...links, { a: n.A, b: n.F, version: 3, type: 'ORGANIZATION' }], apart: [] }, P);
    assert.deepEqual([within.classes, within.refused], [[{ root: n.A, type: 'PERSON', members: [n.A, n.D, n.F] }], []], 'a link within one class, whatever it named, refuses nothing');
});

test('a veto and a manual link on one pair do not stand together: the newer replaces the older, each in turn', () => {
    const n = named('A', 'B');
    const types = typed(Object.values(n));
    const veto: PairInput = { a: n.A, b: n.B, version: 1 };
    const link: ManualLink = { a: n.B, b: n.A, version: 2, type: null };
    assert.deepEqual(groups(classesOf({ types, scores: [], vetoes: [veto], links: [link], apart: [] }, P)), [[n.A, n.B]], 'the link is newer');
    assert.deepEqual(groups(classesOf({ types, scores: [], vetoes: [{ ...veto, version: 3 }], links: [link], apart: [] }, P)), [], 'the veto is newer');
});

test('manual links that meet a veto apply in the state\'s order, version then id: the first that would hold the vetoed pair is refused, and each after it that would', () => {
    const n = named('A', 'B', 'C', 'D');
    const types = typed(Object.values(n));
    const veto: PairInput = { a: n.A, b: n.C, version: 3 };
    const links: ManualLink[] = [
        { a: n.A, b: n.B, version: 1, type: null }, { a: n.B, b: n.C, version: 2, type: null },
        { a: n.C, b: n.D, version: 4, type: null }, { a: n.D, b: n.B, version: 5, type: null },
    ];
    const r = classesOf({ types, scores: [], vetoes: [veto], links, apart: [] }, P);
    assert.deepEqual(groups(r), [[n.A, n.B], [n.C, n.D]]);
    assert.deepEqual(r.refused, [{ a: n.B, b: n.C, version: 2, why: 'veto' }, { a: n.B, b: n.D, version: 5, why: 'veto' }]);
    const swapped = classesOf({ types, scores: [], vetoes: [veto], links: [{ ...links[0]!, version: 2 }, { ...links[1]!, version: 1 }], apart: [] }, P);
    assert.deepEqual([groups(swapped), swapped.refused.map((x) => [x.a, x.b])], [[[n.B, n.C]], [[n.A, n.B]]], 'the order is the state\'s');
    const sameVersion = classesOf({ types, scores: [], vetoes: [veto], links: [{ ...links[1]!, version: 1 }, links[0]!], apart: [] }, P);
    assert.deepEqual(groups(sameVersion), [[n.A, n.B]], 'at one version, the smaller id first');
});

test('an unmerge writes a veto between every pair of its two parts: with one veto alone the members would come together another way', () => {
    const ids = [id(1), id(2), id(3), id(4)];
    const types = typed(ids);
    const scores: JudgedPair[] = [{ a: ids[1]!, b: ids[3]!, score: 0.95 }, { a: ids[0]!, b: ids[1]!, score: 0.9 }, { a: ids[2]!, b: ids[3]!, score: 0.9 }];
    const judge = () => 0.9;
    const vetoes = unmergeVetoes([ids[0]!, ids[1]!], [ids[2]!, ids[3]!]);
    assert.deepEqual(vetoes, [[ids[0], ids[2]], [ids[0], ids[3]], [ids[1], ids[2]], [ids[1], ids[3]]]);
    const all = settled({ types, scores, vetoes: vetoes.map(([a, b]) => ({ a, b, version: 1 })), links: [], apart: [] }, judge);
    assert.deepEqual(groups(all), [[ids[0], ids[1]], [ids[2], ids[3]]]);
    const one = settled({ types, scores, vetoes: [{ a: ids[0]!, b: ids[2]!, version: 1 }], links: [], apart: [] }, judge);
    assert.notDeepEqual(groups(one), groups(all), 'one veto alone leaves the two parts to recompose');
    assert.throws(() => unmergeVetoes([ids[0]!], [ids[0]!, ids[1]!]), /two parts/);
});

test('a run names at most needsMost pairs for the closure, the first in its order, and its classes are those of a run that names them all', () => {
    // @lesson -- a run keeps no more of the pairs a bridge's choice asks of its partner classes' members than needsMost: at 10,000 bridges
    // of classes of 64 they are 5,040,000, 1.4 GiB of heap and a stretch of 41 ms, the cap on names notwithstanding.
    const ids = Array.from({ length: 21 }, (_, i) => id(i + 1));
    const input: ClassInputs = { types: typed(ids), scores: ids.slice(1).map((x) => ({ a: ids[0]!, b: x, score: 0.9 })), vetoes: [], links: [], apart: [] };
    const all = classesOf(input, P);
    const bounded = classesOf(input, { ...P, needsMost: 50 });
    assert.deepEqual([all.needs.length, groups(all)], [190, [ids]], 'the control: one class, each pair of its twenty leaves named');
    assert.deepEqual([bounded.needs.length, groups(bounded), bounded.links], [50, groups(all), all.links], 'fifty named, the same classes');
    const named = new Set(all.needs.map(([a, b]) => `${a}:${b}`));
    assert.ok(bounded.needs.every(([a, b]) => named.has(`${a}:${b}`)), 'each a pair the whole run names');
});

test('a class holds at most 257 identities: a manual link past it is refused and said', () => {
    const ids = Array.from({ length: 258 }, (_, i) => id(0x1000 + i));
    const links: ManualLink[] = ids.slice(1).map((x, i) => ({ a: ids[0]!, b: x, version: i + 1, type: null }));
    const r = classesOf({ types: typed(ids), scores: [], vetoes: [], links, apart: [] }, P);
    assert.deepEqual([r.classes.length, r.classes[0]!.members.length, r.links.length], [1, 257, 256]);
    assert.deepEqual(r.refused, [{ a: ids[0], b: ids[257], version: 257, why: 'size' }]);
});

/** A small generator of the same stream for the same seed. */
function stream(seed: number): () => number {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; s ^= s >>> 12; return (s >>> 0) / 0x1_0000_0000; };
}

function shuffled<T>(xs: readonly T[], next: () => number): T[] {
    const out = [...xs];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
    return out;
}

function randomInputs(next: () => number): ClassInputs {
    const ids = Array.from({ length: 6 + Math.floor(next() * 20) }, (_, i) => id(0x10000 + Math.floor(next() * 0xfff) * 64 + i));
    const kinds = ['PERSON', 'ORGANIZATION', 'LOCATION'];
    const types = new Map(ids.map((x) => [x, kinds[Math.floor(next() * (next() < 0.8 ? 1 : 3))]!]));
    const pick = () => { const a = ids[Math.floor(next() * ids.length)]!; let b = a; while (b === a) b = ids[Math.floor(next() * ids.length)]!; return [a, b] as const; };
    const scores = Array.from({ length: Math.floor(next() * 40) }, () => { const [a, b] = pick(); return { a, b, score: Math.round(next() * 20) / 20 }; });
    const vetoes = Array.from({ length: Math.floor(next() * 4) }, (_, i) => { const [a, b] = pick(); return { a, b, version: 1 + Math.floor(next() * 8) * 2 + (i % 2) }; });
    const links = Array.from({ length: Math.floor(next() * 8) }, () => {
        const [a, b] = pick();
        return { a, b, version: 1 + Math.floor(next() * 16), type: types.get(a) !== types.get(b) ? (next() < 0.5 ? types.get(a)! : types.get(b)!) : null };
    });
    const apart = Array.from({ length: Math.floor(next() * 6) }, () => pick());
    return { types, scores, vetoes, links, apart };
}

test('on random invented inputs, the same inputs in any order give the same classes, byte for byte (G1)', () => {
    const next = stream(244);
    for (let round = 0; round < 300; round++) {
        const input = randomInputs(next);
        const once = JSON.stringify(classesOf(input, P));
        const types = new Map(shuffled([...input.types], next));
        const again = {
            types, scores: shuffled(input.scores, next).map((s) => ({ ...s, a: s.b, b: s.a })),
            vetoes: shuffled(input.vetoes, next), links: shuffled(input.links, next).map((l) => ({ ...l, a: l.b, b: l.a })),
            apart: shuffled(input.apart, next).map(([a, b]) => [b, a] as const),
        };
        assert.equal(JSON.stringify(classesOf(again, P)), once, `round ${round}`);
    }
});

test('on random invented inputs at the closure\'s fixed point, no class holds a vetoed pair, two types, two persons\' names apart or a pair read as not the same but through a manual link (G2)', () => {
    const next = stream(215);
    for (let round = 0; round < 300; round++) {
        const input = randomInputs(next);
        const judge = (a: string, b: string) => (Number.parseInt(a.slice(-4), 16) * 31 + Number.parseInt(b.slice(-4), 16) * 17) % 20 / 20;
        const r = settled(input, judge);
        const last = new Map<string, { kind: 'veto' | 'link'; version: number }>();
        for (const v of input.vetoes) { const k = [v.a, v.b].sort().join(); if (!last.has(k) || last.get(k)!.version <= v.version) last.set(k, { kind: 'veto', version: v.version }); }
        for (const l of input.links) { const k = [l.a, l.b].sort().join(); if (!last.has(k) || last.get(k)!.version < l.version) last.set(k, { kind: 'link', version: l.version }); }
        // What the manual links joined, as the function applied them: the classes of the links it did not refuse, alone.
        const refusedKeys = new Set(r.refused.map((x) => [x.a, x.b].join()));
        const handLinks = input.links.filter((l) => last.get([l.a, l.b].sort().join())?.kind === 'link' && !refusedKeys.has([l.a, l.b].sort().join()));
        const hand = classesOf({ types: input.types, scores: [], vetoes: [], links: handLinks.map((l) => ({ ...l })), apart: [] }, P);
        const handOf = new Map(hand.classes.flatMap((c) => c.members.map((m) => [m, c] as const)));
        const scores = new Map<string, number>();
        for (const s of r.judged) { const k = [s.a, s.b].sort().join(); scores.set(k, Math.min(scores.get(k) ?? 1, s.score)); }
        const apart = new Set(input.apart.map((pair) => [...pair].sort().join()));
        for (const c of r.classes) {
            for (let i = 0; i < c.members.length; i++) {
                for (let j = i + 1; j < c.members.length; j++) {
                    const [x, y] = [c.members[i]!, c.members[j]!];
                    const k = [x, y].sort().join();
                    assert.notEqual(last.get(k)?.kind, 'veto', `round ${round}: a vetoed pair in a class`);
                    if (handOf.get(x) !== undefined && handOf.get(x) === handOf.get(y)) continue;
                    const tx = handOf.get(x)?.type ?? input.types.get(x);
                    const ty = handOf.get(y)?.type ?? input.types.get(y);
                    assert.equal(tx, ty, `round ${round}: two types in a class not linked by hand`);
                    assert.ok(tx !== 'PERSON' || !apart.has(k), `round ${round}: two persons' names apart in a class not linked by hand`);
                    const s = scores.get(k);
                    assert.ok(s !== undefined && s > P.threshold, `round ${round}: a pair unjudged or read as not the same in a class not linked by hand`);
                }
            }
        }
    }
});

/** A project of `size` identities whose pairs stand near each other in the ids' order, so that chains, bridges, hubs and unions form. */
function largeInputs(next: () => number, size: number): ClassInputs {
    const ids = Array.from({ length: size }, (_, i) => id(0x100000 + i * 7));
    const types = new Map(ids.map((x) => [x, next() < 0.9 ? 'PERSON' : 'ORGANIZATION']));
    const near = () => {
        const i = Math.floor(next() * size);
        let j = i;
        while (j === i) j = Math.min(size - 1, Math.max(0, i + Math.floor(next() * 21) - 10));
        return [ids[i]!, ids[j]!] as const;
    };
    const scores = Array.from({ length: size * 4 }, () => { const [a, b] = near(); return { a, b, score: Math.round(next() * 20) / 20 }; });
    const vetoes = Array.from({ length: size / 10 }, (_, i) => { const [a, b] = near(); return { a, b, version: 1 + i }; });
    const links = Array.from({ length: size / 10 }, (_, i) => {
        const [a, b] = near();
        return { a, b, version: 1 + i, type: types.get(a) !== types.get(b) ? types.get(a)! : null };
    });
    return { types, scores, vetoes, links, apart: [] };
}

/** A pace that gives the event loop a turn, as the identity step's does once its time is spent. */
const turn = () => new Promise<void>((resolve) => { setImmediate(resolve); });

test('on seeded random inputs, the classes computed paced are the classes computed whole, to the bit, and so is the closure settled', async () => {
    const next = stream(281);
    const inputs = [...Array.from({ length: 300 }, () => randomInputs(next)), ...[2_000, 4_000].map((size) => largeInputs(next, size))];
    for (const [k, input] of inputs.entries()) {
        const whole = classesOf(input, P);
        const stepped = await paced(classesWork(input, P), turn);
        assert.deepEqual(stepped, whole, `input ${k}`);
        assert.equal(JSON.stringify(stepped), JSON.stringify(whole), `input ${k}, its bytes`);
        assert.deepEqual(await paced(settledWork(input, P.threshold), turn), operationSettled(input, P.threshold), `input ${k}, settled`);
    }
});

/** Tadeo and Teodora, a surname S each may be and "Mr" Tadeo's, as the judge reads them: the surname as both's past the margin. */
const VILLASECA = named('S', 'Tadeo', 'Teodora', 'Mr');
const villaseca = (scores: Record<string, number>, more: Partial<ClassInputs> = {}): ClassInputs => ({
    types: typed(Object.values(VILLASECA)), scores: judgedPairs({ 'S-Tadeo': 0.9, 'S-Teodora': 0.6, 'Tadeo-Teodora': 0.1, ...scores }, VILLASECA), vetoes: [], links: [],
    apart: [], shortForms: [{ id: VILLASECA.S!, names: [VILLASECA.Tadeo!, VILLASECA.Teodora!, VILLASECA.Mr!] }], ...more,
});

test('@lesson a short form accepted with two names it may stand for that are incompatible is accepted with none: no class takes it, whatever the margin', () => {
    // @lesson -- red with the short forms unread: the surname, a bridge past the margin, goes with Tadeo, Teodora's mentions with it.
    const n = VILLASECA;
    assert.deepEqual(groups(classesOf(villaseca({}), P)), []);
    assert.deepEqual(groups(classesOf({ ...villaseca({}), shortForms: [] }, P)), [[n.S, n.Tadeo]], 'the control: unread, the margin gives it to Tadeo');
    assert.deepEqual(groups(classesOf(villaseca({ 'S-Teodora': 0.1 }), P)), [[n.S, n.Tadeo]], 'the control: read as one person\'s alone, it joins him');
});

test('@lesson a name read as the same as a short form no one\'s and as one of its persons is no bridge between them: it goes with the person', () => {
    // @lesson -- red with the short form no one's still accepted with a name not among its persons: "Mr Villaseca", read as Tadeo's and as
    // the surname's within the margin, is a bridge and stays alone, a join to Tadeo lost.
    const n = VILLASECA;
    const forms = [{ id: n.S!, names: [n.Tadeo!, n.Teodora!, n.Mr!] }, { id: n.Mr!, names: [n.S!, n.Tadeo!, n.Teodora!] }];
    const scores = { 'Mr-Tadeo': 0.9, 'Mr-S': 0.8, 'Mr-Teodora': 0.1 };
    assert.deepEqual(groups(classesOf(villaseca(scores, { shortForms: forms }), P)), [[n.Tadeo, n.Mr]]);
    assert.deepEqual(groups(classesOf(villaseca({ ...scores, 'S-Teodora': 0.1 }, { shortForms: forms }), P)), [[n.S, n.Tadeo, n.Mr]],
        'the control: the surname read as Tadeo\'s alone, one class');
});

test('@lesson a short form\'s two persons the judge reads as one are no two for it where an administrator\'s veto parts them: the veto parts them alone, the margin giving the form; and one where an administrator linked them, whom it joins', () => {
    // @lesson -- red with a veto read as the judge's reading apart (classes.ts, parted): the surname, read as both's, is no one's on an
    // administrator's word alone; red with a link by hand read as two persons: the surname of the one person the administrator linked is no one's.
    const n = VILLASECA;
    assert.deepEqual(groups(classesOf(villaseca({ 'Tadeo-Teodora': 0.9 }, { vetoes: [{ a: n.Tadeo!, b: n.Teodora!, version: 1 }] }), P)), [[n.S, n.Tadeo]]);
    assert.deepEqual(groups(classesOf(villaseca({}, { links: [{ a: n.Tadeo!, b: n.Teodora!, version: 1, type: null }] }), P)), [[n.S, n.Tadeo, n.Teodora]]);
});

test('@lesson a short form\'s two persons whose full names the masker reads apart, though the judge reads them as one, are two for it: it is no one\'s', () => {
    // @lesson -- red with two persons' full names with no word in common read as nothing by the rule (classes.ts, parted): the surname, read
    // as both's, goes by the margin to Tadeo, Teodora's mentions with it, though no class may ever hold the two.
    const n = VILLASECA;
    assert.deepEqual(groups(classesOf(villaseca({ 'Tadeo-Teodora': 0.9 }, { apart: [[n.Tadeo!, n.Teodora!]] }), P)), []);
    assert.deepEqual(groups(classesOf(villaseca({ 'Tadeo-Teodora': 0.9 }, { apart: [[n.Tadeo!, n.Teodora!]], shortForms: [] }), P)), [[n.S, n.Tadeo]],
        'the control: unread, the margin gives it to Tadeo');
});

test('@lesson a score at the threshold reads a short form\'s two persons apart and is no reading of it as one\'s: it is no one\'s, and joins none of them it is read so with', () => {
    // @lesson -- red with a score at the threshold read as the same: the two persons one, or Teodora read as its own, the surname joins.
    const n = VILLASECA;
    assert.deepEqual(groups(classesOf(villaseca({ 'Tadeo-Teodora': P.threshold }), P)), []);
    assert.deepEqual(groups(classesOf(villaseca({ 'S-Teodora': P.threshold }), P)), [[n.S, n.Tadeo]], 'Teodora at the threshold: Tadeo\'s alone');
});

test('@lesson a short form an administrator linked by hand is the link\'s, though the judge reads it as two persons\'', () => {
    // @lesson -- red with a short form linked by hand read as no one's: its pairs refused, a name the judge reads as the same as it alone is
    // kept from the class the link made.
    const n = VILLASECA;
    const linked = villaseca({ 'Mr-Tadeo': 0.9, 'Mr-S': 0.8, 'Mr-Teodora': 0.1 }, { links: [{ a: n.S!, b: n.Tadeo!, version: 1, type: null }] });
    assert.deepEqual(groups(classesOf(linked, P)), [[n.S, n.Tadeo, n.Mr]]);
    const read = villaseca({ 'Mr-S': 0.9, 'Mr-Teodora': 0.1 }, { links: [{ a: n.S!, b: n.Tadeo!, version: 1, type: null }] });
    assert.deepEqual(groups(classesOf(read, P)), [[n.S, n.Tadeo, n.Mr]], 'a name read as the same as it alone follows it into the class the link made');
});

test('@lesson short forms an administrator linked to one another are the link\'s, as any name linked by hand: the classes give them as their scores read them', () => {
    // @lesson -- red with short forms linked by hand read as one form: the link of the surname and "Mr Villaseca", read as Tadeo's and within
    // the margin as Teodora's, is no one's, the administrator's link read as nothing.
    const n = VILLASECA;
    const forms = [{ id: n.S!, names: [n.Tadeo!, n.Teodora!, n.Mr!] }, { id: n.Mr!, names: [n.S!, n.Tadeo!, n.Teodora!] }];
    const linked = villaseca({ 'Mr-Tadeo': 0.9, 'Mr-Teodora': 0.6 }, { shortForms: forms, links: [{ a: n.S!, b: n.Mr!, version: 1, type: null }] });
    assert.deepEqual(groups(classesOf(linked, P)), [[n.S, n.Tadeo, n.Mr]]);
    assert.deepEqual(groups(classesOf({ ...linked, shortForms: [] }, P)), [[n.S, n.Tadeo, n.Mr]], 'the control: unread, the same classes');
});

/** Tadeo's and Teodora's whole names, the surname S holding both's mentions, "Mr" and "T." Tadeo's, as a judge of the truth reads them: each a
 * short form of every other, as a whole name may be read past its first unit (services/masker/src/identity/shortForms.ts). */
const WHOLE = named('S', 'Tadeo', 'Teodora', 'Mr', 'T');
const whole = (more: Partial<ClassInputs> = {}): ClassInputs => {
    const all = Object.values(WHOLE);
    const scores = { 'S-Tadeo': 0.9, 'S-Teodora': 0.9, 'S-Mr': 0.9, 'S-T': 0.9, 'Tadeo-Mr': 0.9, 'Tadeo-T': 0.9, 'Mr-T': 0.9, 'Teodora-Tadeo': 0.1, 'Teodora-Mr': 0.1, 'Teodora-T': 0.1 };
    return { types: typed(all), scores: judgedPairs(scores, WHOLE), vetoes: [], links: [], apart: [], shortForms: all.map((id) => ({ id, names: all.filter((x) => x !== id) })), ...more };
};

test('@lesson a whole name read as a short form keeps its own writings whatever an administrator links or vetoes: linked by hand to the surname, or read as the same as two names a veto parts', () => {
    // @lesson -- red with the short forms of a class linked by hand read as one (classes.ts): Tadeo Villaseca, linked to the surname, is no
    // one's with it, "Mr Villaseca" and "T. Villaseca" lost; red with a veto read as the judge's reading apart: the surname's veto against
    // "Mr Villaseca" makes Tadeo no one's, both lost again.
    const n = WHOLE;
    assert.deepEqual(groups(classesOf(whole(), P)), [[n.Tadeo, n.Mr, n.T]], 'the control: the surname, read as both persons\', no one\'s');
    assert.deepEqual(groups(classesOf(whole({ links: [{ a: n.S!, b: n.Tadeo!, version: 1, type: null }] }), P)), [[n.S, n.Tadeo, n.Mr, n.T]]);
    assert.deepEqual(groups(classesOf(whole({ vetoes: [{ a: n.S!, b: n.Mr!, version: 1 }] }), P)), [[n.Tadeo, n.Mr, n.T]]);
});

test('@lesson a short form\'s names are read on the types the classes read: a name the registry saved as an organization\'s, linked by hand into a person\'s class, is one of a surname\'s persons', () => {
    // @lesson -- red with the names read on the registry's types: Neris, read as Alma's and within the margin as Alan Neris's, whom a link
    // makes a person, goes with Alma, Alan's mentions with her.
    const n = named('Neris', 'Alma', 'AlanNeris', 'AlanRiva');
    const types = new Map([[n.Neris!, 'PERSON'], [n.Alma!, 'PERSON'], [n.AlanNeris!, 'ORGANIZATION'], [n.AlanRiva!, 'PERSON']]);
    const input = (links: ClassInputs['links']): ClassInputs => ({
        types, scores: judgedPairs({ 'Neris-Alma': 0.96, 'Neris-AlanNeris': 0.61, 'Alma-AlanNeris': 0.1 }, n), vetoes: [], links, apart: [],
        shortForms: [{ id: n.Neris!, names: [n.Alma!, n.AlanNeris!] }],
    });
    assert.deepEqual(groups(classesOf(input([{ a: n.AlanNeris!, b: n.AlanRiva!, version: 1, type: 'PERSON' }]), P)), [[n.AlanNeris, n.AlanRiva]]);
    assert.deepEqual(groups(classesOf(input([]), P)), [[n.Neris, n.Alma]], 'the control: an organization\'s name, read as no person\'s');
    const bodies = named('Acme', 'AcmeOne', 'AcmeTwo');
    const body: ClassInputs = { types: typed(Object.values(bodies), 'ORGANIZATION'), scores: judgedPairs({ 'Acme-AcmeOne': 0.96, 'Acme-AcmeTwo': 0.61, 'AcmeOne-AcmeTwo': 0.1 }, bodies),
        vetoes: [], links: [], apart: [], shortForms: [{ id: bodies.Acme!, names: [bodies.AcmeOne!, bodies.AcmeTwo!] }] };
    assert.deepEqual(groups(classesOf(body, P)), [[bodies.Acme, bodies.AcmeOne]], 'a form of bodies, read by no person\'s rule: the margin gives it');
});

test('@lesson a short form\'s search for two of its names read apart ends at the first pair: 200 names read apart two by two yield as one pair asks', async () => {
    // @lesson -- red with every pair read past the first: the pairs of 200 names, read whole, yield as their square asks.
    const names = Array.from({ length: 200 }, (_, k) => id(1_000 + k));
    const form = id(1);
    const scores = [...names.map((h) => ({ a: form, b: h, score: 0.9 })), ...names.flatMap((h, i) => names.slice(i + 1, i + 2).map((g) => ({ a: h, b: g, score: 0.1 })))];
    const input: ClassInputs = { types: typed([form, ...names]), scores, vetoes: [], links: [], apart: [], shortForms: [{ id: form, names }] };
    let paces = 0;
    const out = await paced(classesWork(input, P), async () => { paces += 1; });
    assert.equal(out.links.some((l) => l.id === form || l.root === form), false, 'the control: the form no one\'s');
    assert.equal(paces, 8);
});

test('@lesson 48 short forms an administrator linked into one class are the link\'s, read as two persons\' each: the class joins the person past the margin', async () => {
    // @lesson -- red with a short form linked by hand read by the rule: each of the forms, read as both persons', is no one's with the class.
    const forms = Array.from({ length: 48 }, (_, k) => id(100 + k));
    const [a, b] = [id(1), id(2)];
    const input: ClassInputs = {
        types: typed([a, b, ...forms]), scores: [{ a, b, score: 0.1 }, ...forms.flatMap((f) => [{ a: f, b: a, score: 0.9 }, { a: f, b, score: 0.6 }])], vetoes: [],
        links: forms.slice(1).map((f, k) => ({ a: forms[k]!, b: f, version: 1 + k, type: null })), apart: [], shortForms: forms.map((f) => ({ id: f, names: [a, b] })),
    };
    assert.deepEqual(groups(await paced(classesWork(input, P), async () => {})), [[a, ...forms].sort()]);
});

test('two projects\' classes computed paced at once, their checkpoints taking turns, are each project\'s classes computed whole', async () => {
    // A computation that kept anything of its own outside its call, a count or a cache, would read another's between two of its
    // checkpoints.
    const next = stream(282);
    const [x, y] = [largeInputs(next, 4_000), largeInputs(next, 3_000)];
    let turns = 0;
    const counted = async () => { turns += 1; await turn(); };
    const [px, py] = await Promise.all([paced(classesWork(x, P), counted), paced(classesWork(y, P), counted)]);
    assert.ok(turns >= 20, `the control: the two took ${turns} turns`);
    assert.deepEqual([px, py], [classesOf(x, P), classesOf(y, P)]);
});

/** Every part of the classes' work past PACE_UNITS units: hand classes of the type their link names, vetoes, pairs of names apart, stars of bridges, chains. */
function everyPart(): ClassInputs {
    const types = new Map<string, string>();
    const scores: JudgedPair[] = [];
    const links: ManualLink[] = [];
    const vetoes: PairInput[] = [];
    let next = 0x100000;
    const fresh = (type = 'PERSON') => { const x = id(next++); types.set(x, type); return x; };
    const persons = Array.from({ length: 4_200 }, (_, i) => {
        const [p, o] = [fresh(), fresh('ORGANIZATION')];
        links.push({ a: p, b: o, version: 1 + i, type: 'PERSON' });
        return p;
    });
    persons.forEach((p, i) => vetoes.push({ a: p, b: persons[(i + 1) % persons.length]!, version: 4_201 + i }));
    const apart = persons.map((p, i) => [p, persons[(i + 2) % persons.length]!] as const);
    // A star: five bridges, each accepted with its centre and with a name of its own read apart from the centre, so that all five choose it.
    for (let i = 0; i < 500; i++) {
        const centre = fresh();
        for (let k = 0; k < 5; k++) {
            const [b, c] = [fresh(), fresh()];
            scores.push({ a: centre, b, score: 0.9 }, { a: b, b: c, score: 0.6 }, { a: centre, b: c, score: 0.1 });
        }
    }
    // A chain of four, and a short form each may stand for, read as the same as its first two.
    const shortForms: Array<{ id: string; names: string[] }> = [];
    for (let i = 0; i < 1_400; i++) {
        const chain = [fresh(), fresh(), fresh(), fresh()];
        for (let k = 0; k < 3; k++) scores.push({ a: chain[k]!, b: chain[k + 1]!, score: 0.9 });
        const form = fresh();
        scores.push({ a: form, b: chain[0]!, score: 0.9 }, { a: form, b: chain[1]!, score: 0.9 });
        shortForms.push({ id: form, names: chain });
    }
    return { types, scores, vetoes, links, apart, shortForms };
}

test('every loop of the classes\' work counts its units: on hand classes, vetoes, pairs of names apart, stars of bridges, chains and their short forms, each part past PACE_UNITS of them, 1,601 checkpoints', async () => {
    // @lesson -- a loop or a helper that counts no unit is one stretch no checkpoint cuts, as long as the project's identities or scores:
    // each part's share of these checkpoints goes with its own.
    const input = everyPart();
    let checkpoints = 0;
    const r = await paced(classesWork(input, P), async () => { checkpoints += 1; });
    assert.deepEqual([r.classes.length, r.needs.length, r.links.length], [6_100, 12_000, 12_300], 'the control: hand classes, stars, chains and their short forms, and the pairs they need');
    assert.equal(checkpoints, 1_601);
});

test('the closure settled paces its rounds on one count of units: on the same project, its two rounds and the pairs read as not the same between them, 3,398 checkpoints', async () => {
    // @lesson -- the identity step past its rounds settles the closure in its turn: a round's classes, or the pairs read between two
    // rounds, that pace on no count of the settling's hold the event loop as long as they take.
    let checkpoints = 0;
    const r = await paced(settledWork(everyPart(), P.threshold), async () => { checkpoints += 1; });
    assert.deepEqual(r.needs, [], 'the control: settled');
    assert.equal(checkpoints, 3_398);
});

/** `n` bridges that all choose one class: each accepted with its centre and with a name the centre is read apart from. */
function bridgesOfOne(n: number): ClassInputs {
    const types = typed(Array.from({ length: n + 2 }, (_, i) => id(i)));
    const scores: JudgedPair[] = [{ a: id(0), b: id(1), score: 0 }];
    for (let i = 2; i < n + 2; i++) scores.push({ a: id(i), b: id(0), score: 0.95 }, { a: id(i), b: id(1), score: 0.6 });
    return { types, scores, vetoes: [], links: [], apart: [] };
}

test('the bridges a class takes have their pairs among them bounded as a union\'s: past unionPairs every one of them stays alone, and names no pair of the closure', () => {
    // @lesson -- the bridges' pairs of a class are bounded on their own: those of 2,000 bridges choosing one class are 1,999,000 pairs, 622
    // MiB of heap and 1.2 s of the event loop in one stretch, a work quadratic in a class's bridges the bound of 20,000 names leaves free.
    const at = classesOf(bridgesOfOne(23), P);
    assert.deepEqual([at.needs.length, at.classes[0]?.members.length], [253, 24], 'at the bound, 253 pairs: taken, their pairs asked');
    for (const n of [24, 250, 2_000]) {
        const past = classesOf(bridgesOfOne(n), P);
        assert.deepEqual([past.needs.length, past.classes.length], [0, 0], `${n} bridges: alone, the class refused, no pair asked`);
    }
});

test('the bridges\' pairs count one unit each where the closure reads them: 2,000 bridges of one class and a hundred classes at the bound, 983 checkpoints', async () => {
    // @lesson -- each pair of a class's bridges is a unit where the loop reads it: counted before the loop, at one checkpoint, they are one
    // stretch of the event loop.
    const many = bridgesOfOne(2_000);
    const types = new Map(many.types);
    const scores = [...many.scores];
    for (let c = 0; c < 100; c++) {
        const base = 0x10000 + c * 64;
        for (let i = 0; i < 25; i++) types.set(id(base + i), 'PERSON');
        scores.push({ a: id(base), b: id(base + 1), score: 0 });
        for (let i = 2; i < 25; i++) scores.push({ a: id(base + i), b: id(base), score: 0.95 }, { a: id(base + i), b: id(base + 1), score: 0.6 });
    }
    let checkpoints = 0;
    const r = await paced(classesWork({ types, scores, vetoes: [], links: [], apart: [] }, P), async () => { checkpoints += 1; });
    assert.deepEqual([r.needs.length, r.classes.length], [25_300, 100], 'the control: a hundred classes at the bound taken, the 2,000 alone');
    assert.equal(checkpoints, 983);
});

// @lesson -- red with the band read off a number of its own, with a bound read the other way, or with its ends summed in binary64 alone
// (classes.ts, unsureAt): a tie at the step below counted, a score a step above left out, 0.2 unsure at 0.3 and 0.8 not at 0.7.
test('@lesson the judge is unsure of a pair its calibration\'s grid decides otherwise a step on either side of the threshold: above a step below it, at most a step above, a tie among them, at every threshold of the grid', () => {
    assert.equal(CALIBRATION_STEP, 0.1);
    const at = (threshold: number) => [0, 0.2, 0.3, 0.4, 0.40000001, 0.45, 0.5, 0.55, 0.6, 0.60000001, 0.7, 0.8, 1].filter(unsureAt(threshold));
    assert.deepEqual(at(0.5), [0.40000001, 0.45, 0.5, 0.55, 0.6]);
    assert.deepEqual(at(0.6), [0.55, 0.6, 0.60000001, 0.7]);
    assert.deepEqual([at(0.3), at(0.7)], [[0.3, 0.4], [0.60000001, 0.7, 0.8]], 'the grid\'s ends');
    // As the classes read a score: above the threshold accepts, at it or below not; so the grid's thresholds a step away decide it so too,
    // each threshold of the grid (0.3 to 0.7) against its neighbours as the grid writes them, every score in hundredths.
    for (const [threshold, below, above] of [[0.3, 0.2, 0.4], [0.4, 0.3, 0.5], [0.5, 0.4, 0.6], [0.6, 0.5, 0.7], [0.7, 0.6, 0.8]] as const) {
        for (let k = 0; k <= 100; k++) {
            const score = k / 100;
            assert.equal(unsureAt(threshold)(score), (score > below) !== (score > above), `${score} at ${threshold}`);
        }
    }
});
