// The step's equality keys and candidates (identity/keys.ts), on invented names: each key of a canonical as an HMAC, never a word; the
// pairs each rule names -- rare words shared, letters that are another's initials, the same letters, one surname, a short form that is the
// initials of a run --; each name's heaviest partners kept; and a key past its cap never dropped, its partners of most affinity kept.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACE_UNITS } from '../../../../packages/identity-classes/src/paced.ts';
import { whole } from '../../../../packages/identity-classes/src/testing/whole.ts';
import type { NameType } from '../entities.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { judgeMac } from './archives.ts';
import { CANDIDATE_BOUNDS, PACE_STEPS, candidatesOf, keysOf, pairKey, weighed, type CandidateNode } from './keys.ts';

const hex = (n: number) => n.toString(16).padStart(16, '0');
const node = (n: number, canonical: string, type: NameType = 'PERSON', documents: readonly string[] = ['d']): CandidateNode =>
    ({ id: hex(n), type, keys: whole(keysOf(TEST_KEYS, canonical)), documents: new Set(documents), rank: canonical });

test('a name\'s keys are HMACs of its words, its letters, its initials, its runs and a person\'s surname: no key holds a word', () => {
    const k = whole(keysOf(TEST_KEYS, 'mr john of smith'));
    const all = [...k.words.map(([w]) => w), k.letters, ...k.initials, ...k.runs, k.surname, k.shortForm].filter((x): x is string => x !== null);
    assert.ok(all.every((x) => /^[0-9a-f]{64}$/u.test(x)));
    assert.deepEqual(k.words.map(([w]) => w).sort(), ['john', 'smith'].map((w) => judgeMac(TEST_KEYS, 'word', w)).sort(), 'the title and the function word aside');
    assert.equal(k.surname, judgeMac(TEST_KEYS, 'surname', 'smith'));
    assert.equal(k.letters, judgeMac(TEST_KEYS, 'letters', 'mrjohnofsmith'));
    assert.ok(k.initials.includes(judgeMac(TEST_KEYS, 'letters', 'mjos')) && k.initials.includes(judgeMac(TEST_KEYS, 'letters', 'js')), 'with and without the function words');
});

test('a short form: letters of two to ten, one word or every word one letter; an acronym to match initials: two to eight, one word', () => {
    assert.equal(whole(keysOf(TEST_KEYS, 'unhcr')).shortForm, judgeMac(TEST_KEYS, 'letters', 'unhcr'));
    assert.equal(whole(keysOf(TEST_KEYS, 'u n h c r')).shortForm, judgeMac(TEST_KEYS, 'letters', 'unhcr'));
    assert.equal(whole(keysOf(TEST_KEYS, 'united nations')).shortForm, null);
    assert.equal(whole(keysOf(TEST_KEYS, 'unhcr')).acronym, true);
    assert.equal(whole(keysOf(TEST_KEYS, 'abcdefghi')).acronym, false);
});

test('@lesson a name\'s runs are the initials of two or more of its words in a row, a character outside the first plane whole', () => {
    // @lesson -- red with a run's initials cut by units: a name whose words open outside the first plane keys runs no short form writes.
    const runs = ['\u{1D400}b', 'bc', '\u{1D400}bc'].map((r) => judgeMac(TEST_KEYS, 'letters', r)).sort();
    assert.deepEqual(whole(keysOf(TEST_KEYS, '\u{1D400}x b c')).runs, runs);
});

test('@lesson a name\'s keys yield as their work counts: a name of hundreds of words, w² runs of its initials, holds no loop for them all', () => {
    // @lesson -- red with the runs keyed in one go: a name of 512 words, 130,000 runs, holds the step for half a second.
    const work = keysOf(TEST_KEYS, Array.from({ length: 512 }, (_, i) => `w${i}`).join(' '));
    let checkpoints = 0;
    for (let step = work.next(); step.done !== true; step = work.next()) checkpoints += 1;
    assert.ok(checkpoints >= Math.floor((512 * 511) / 2 / PACE_UNITS), `${checkpoints} checkpoints`);
});

test('two names that share their rarer words are candidates, a common word alone is not enough', async () => {
    const names = [node(1, 'alice walker'), node(2, 'walker'), node(3, 'harbour commission', 'ORGANIZATION'), node(4, 'harbour', 'LOCATION'), node(5, 'commission report', 'ORGANIZATION')];
    const { pairs } = await candidatesOf(names);
    assert.ok(pairs.has(pairKey(hex(1), hex(2))));
    assert.ok(pairs.has(pairKey(hex(3), hex(4))), 'a word that is the whole of the lighter name');
});

test('an acronym matches the initials of a longer name; the same letters match; a short form matches the initials of a run', async () => {
    const names = [node(1, 'world health organization', 'ORGANIZATION'), node(2, 'who', 'ORGANIZATION'), node(3, 'w h o', 'ORGANIZATION'),
        node(4, 'the london school of economics', 'ORGANIZATION'), node(5, 'lse', 'ORGANIZATION')];
    const { pairs } = await candidatesOf(names);
    assert.ok(pairs.has(pairKey(hex(1), hex(2))), 'acronym and initials');
    assert.ok(pairs.has(pairKey(hex(2), hex(3))), 'the same letters');
    assert.ok(pairs.has(pairKey(hex(4), hex(5))), 'a run\'s initials, the function words aside');
});

test('persons of one surname are candidates under its cap, whatever else they share; an organization of that word is no person', async () => {
    const names = [node(1, 'anna reed'), node(2, 'bruno reed'), node(3, 'reed', 'ORGANIZATION')];
    const { pairs } = await candidatesOf(names);
    assert.ok(pairs.has(pairKey(hex(1), hex(2))));
});

test('past its cap a surname is never dropped: each person keeps the partners of most affinity through it', async () => {
    const count = CANDIDATE_BOUNDS.surnameNames + 5;
    const names = Array.from({ length: count }, (_, i) => node(i + 1, `given${i} reed`, 'PERSON', i < 3 ? ['d1'] : [`d${i}`]));
    const { pairs } = await candidatesOf(names);
    assert.ok(pairs.has(pairKey(hex(1), hex(2))) && pairs.has(pairKey(hex(1), hex(3))), 'the names of one document first');
    assert.ok(pairs.size > 0 && pairs.size < (count * (count - 1)) / 2);
});

test('each name keeps its heaviest partners by words; a pair stands where either of its names keeps it', async () => {
    const names = [node(1, 'zeta'), ...Array.from({ length: CANDIDATE_BOUNDS.heaviest + 4 }, (_, i) => node(i + 2, `zeta ${'q'.repeat(i + 1)}x`))];
    const { pairs } = await candidatesOf(names);
    for (let i = 2; i < names.length + 1; i++) assert.ok(pairs.has(pairKey(hex(1), hex(i))), 'each longer name keeps the one it contains');
});

test('at a tie of affinity past a cap, and at a tie of weight, the partners kept are those of the names, whatever ids a store gives them', async () => {
    // @lesson -- ids are a store's own: a tie broken by them keeps other partners in two stores of the same documents, other prompts asked.
    const surname = Array.from({ length: CANDIDATE_BOUNDS.surnameNames + 20 }, (_, i) => `given${i} reed`);
    const weighed = ['zeta', ...Array.from({ length: CANDIDATE_BOUNDS.heaviest + 6 }, (_, i) => `zeta x${i}`)];
    for (const names of [surname, weighed]) {
        const kept = async (shift: number) => {
            const nodes = names.map((canonical, i) => node((i * 7 + shift) % names.length + 1, canonical));
            const nameOf = new Map(nodes.map((n) => [n.id, n.rank]));
            const { pairs } = await candidatesOf(nodes);
            return [...pairs].map((k) => k.split(':').map((id) => nameOf.get(id)!).sort().join(' | ')).sort();
        };
        assert.deepEqual(await kept(3), await kept(0), 'the same names\' pairs under other ids');
    }
});

test('a name\'s weights are summed lightest first, whatever the order of its words\' keys: every order of the same words sums to the same bits', () => {
    // @lesson -- summed in the keys' order, a store's own, (0.1 + 0.2) + 0.3 and 0.1 + (0.2 + 0.3) differ in their last bits, and a containment at its bound with them.
    const idf = new Map([['w1', 0.3], ['w2', 0.1], ['w3', 0.2], ['w4', 2.25], ['w5', 0.001], ['w6', 5.5]]);
    const orders = (rest: readonly string[]): string[][] => (rest.length === 0 ? [[]] : rest.flatMap((w) => orders(rest.filter((x) => x !== w)).map((o) => [w, ...o])));
    const sums = new Set(orders([...idf.keys()]).map((o) => weighed(o.map((w) => [w, true] as const), idf, false).reduce((s, [, x]) => s + x, 0)));
    assert.equal(sums.size, 1, `${sums.size} sums of the same six weights`);
    assert.deepEqual(weighed([['w1', false], ['w2', true], ['w3', true]], idf, true), [['w2', 0.1], ['w3', 0.2]], 'the long words alone, lightest first');
});

test('the candidates sum each name\'s weights lightest first: the same names, their words\' keys in other orders, keep the same partners at a tie of weight', async () => {
    // @lesson -- summed in the keys' order, a store's own, a name keeps other partners at a tie of weight from one store to another: a hub that
    // holds the words of fourteen groups keeps 12 of their 182 names, each group's three words of three weights.
    type Words = ReadonlyArray<readonly [string, boolean]>;
    const nodeOf = (id: string, name: string, words: Words): CandidateNode => ({ id, type: 'ORGANIZATION', documents: new Set([name]), rank: name,
        keys: { words, letters: null, acronym: false, initials: [], runs: [], surname: null, shortForm: null } });
    const shuffled = <T>(items: readonly T[], seed: { s: number }): T[] => {
        const out = [...items];
        for (let i = out.length - 1; i > 0; i--) {
            seed.s = (seed.s * 1103515245 + 12345) % 2147483648;
            const j = seed.s % (i + 1);
            [out[i], out[j]] = [out[j]!, out[i]!];
        }
        return out;
    };
    const hubPartners = async (s: number) => {
        const seed = { s };
        const hubWords: Array<readonly [string, boolean]> = [];
        const nodes: CandidateNode[] = [];
        for (let k = 0; k < 14; k++) {
            const own = [[`a${k}`, true], [`b${k}`, true], [`c${k}`, true]] as const;
            hubWords.push(...own);
            for (let j = 0; j < 13; j++) nodes.push(nodeOf(hex(nodes.length + 1), `group ${k} name ${j}`, shuffled(own, seed)));
            for (const [w, more] of [['a', 1], ['b', 3], ['c', 5]] as const) {
                for (let e = 0; e < more; e++) nodes.push(nodeOf(hex(nodes.length + 1), `extra ${w} ${k}.${e}`, [[`${w}${k}`, true]]));
            }
        }
        const hub = nodeOf('f'.repeat(16), 'hub', shuffled(hubWords, seed));
        const name = new Map([hub, ...nodes].map((x) => [x.id, x.rank]));
        return [...(await candidatesOf([hub, ...nodes])).pairs].filter((p) => p.includes(hub.id)).map((p) => p.split(':').map((x) => name.get(x)!).sort().join(' | ')).sort();
    };
    const first = await hubPartners(1);
    assert.equal(first.length, CANDIDATE_BOUNDS.heaviest, 'the hub\'s heaviest partners, each group\'s names keeping their own');
    for (const s of [2, 3, 4, 5, 6]) assert.deepEqual(await hubPartners(s), first, `the hub's partners, every name's words in another order (${s})`);
});

test('every loop of the candidates\' work paces itself: on persons who share surnames, names of words, letters and short forms, 344 paces', async () => {
    // @lesson -- a loop that counts no step is one stretch no question cuts, the partners' lists of 5,000 persons 60 ms of it: each loop's
    // share of these paces goes with its own.
    const syllables = ['ka', 'lo', 'mi', 'ne', 'ru', 'ta', 'vo', 'zi', 'pe', 'du'];
    const word = (i: number) => `${syllables[i % 10]}${syllables[Math.floor(i / 10) % 10]}${syllables[Math.floor(i / 100) % 10]}`;
    const surnames = ['wren', 'cole', 'hart', 'lowe', 'nash', 'pike', 'rook', 'shaw', 'tate', 'vane', 'webb', 'york', 'abel', 'bray', 'cobb', 'dorn', 'eyre', 'finn', 'gage', 'holt'];
    const names: Array<readonly [string, NameType]> = [
        ...Array.from({ length: 300 }, (_, i) => [`${word(i)} reed`, 'PERSON'] as const),
        ...Array.from({ length: 600 }, (_, i) => [`${word(i)} ${word(i + 300)} ${surnames[i % 20]}`, 'PERSON'] as const),
        ...Array.from({ length: 300 }, (_, i) => [`acme holdings ${word(i)}`, 'ORGANIZATION'] as const),
        ...Array.from({ length: 120 }, (_, i) => [`a h ${word(i)}`, 'ORGANIZATION'] as const),
        ...Array.from({ length: 120 }, () => ['ahk', 'ORGANIZATION'] as const),
    ];
    let paces = 0;
    await candidatesOf(names.map(([canonical, type], i) => node(i + 1, canonical, type, [`d${i % 7}`])), async () => { paces += 1; });
    assert.equal(paces, 344, 'a pace every PACE_STEPS steps of the indexes, the weights, the words, the letters, the partners\' lists, the keys, the surnames, the short forms and the documents two names share');
});

// @lesson -- red with an affinity's walk over the two's documents or keys counted nowhere: 50 persons of one surname past its cap, in
// the same 100 documents, read 245,000 documents' memberships between two paces of the candidates.
test('@lesson the affinity of a surname\'s persons past its cap counts its walk over their documents and keys: a pace every PACE_STEPS of them', async () => {
    let checks = 0;
    const shared = new Set(Array.from({ length: 100 }, (_, i) => `d${i}`));
    const counted = new Proxy(shared, {
        get: (set, name) => {
            if (name === 'has') return (d: string) => { checks += 1; return set.has(d); };
            const value: unknown = Reflect.get(set, name, set);
            return typeof value === 'function' ? value.bind(set) : value;
        },
    });
    const names = Array.from({ length: CANDIDATE_BOUNDS.surnameNames + 10 }, (_, i) => ({ ...node(i + 1, `person${i} wren`), documents: counted as ReadonlySet<string> }));
    let paces = 0;
    await candidatesOf(names, async () => { paces += 1; });
    assert.ok(checks >= names.length * (names.length - 1) * 100, `the control: every pair's documents walked, ${checks}`);
    assert.ok(paces >= Math.floor(checks / PACE_STEPS), `paces ${paces} for ${checks} documents' memberships`);
});

test('the candidates\' work paces itself: on a surname thousands of persons share, the step can yield every PACE_STEPS steps', async () => {
    const names = Array.from({ length: 2_000 }, (_, i) => node(i + 1, `person${i} wren`));
    let paces = 0;
    const { pairs } = await candidatesOf(names, async () => { paces += 1; });
    assert.ok(pairs.size <= 2_000 * CANDIDATE_BOUNDS.partnersPastCap, `the control: the surname past its cap, ${pairs.size} pairs`);
    assert.ok(paces >= Math.floor((2_000 * 1_999) / PACE_STEPS), `paces ${paces}`);
});
