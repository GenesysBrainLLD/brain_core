// What mask() costs past the detection, read as the cost helper reads a cost (services/masker/src/testing/cost.ts): under 8 times
// the cost at a quarter of the length, where a linear cost is 4 times and a quadratic one 16, and under a bound. Each loop that
// could be the square of a text's spans or identities has its own shape here, since through mask() a quadratic term shows only
// once it passes twice the linear part, and a loop may be a small part of mask()'s cost: so each is red for its own reason.
//
// @lesson On the NER's double, each cost here reads linear by the cost helper, or is counted where a ratio cannot see it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLinear, assertLinearAwaited } from '../testing/cost.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { detectAll } from '../detectors/index.ts';
import type { DetectorSpan } from '../detectors/types.ts';
import type { Candidate } from './candidate.ts';
import { corefer } from './coreference.ts';
import { mask, maskDetailed, tagSpans, type MaskDeps, type Planned } from './mask.ts';
import { failedGate } from './gates.ts';
import { choose, type Contender } from './readings.ts';
import { Occupancy } from './occupancy.ts';
import { propagateNames } from './propagation.ts';
import { urlsOf } from './urls.ts';
import { resolveSpans } from './spans.ts';
import { profileOf } from '../categories.ts';
import { ESCAPE } from '../../../../packages/gbtag/src/index.ts';

const CONSONANTS = 'bcdfghjklmnprstvwxyz';
const VOWELS = 'aeiou';

/** A distinct word of six letters, its first a capital: a town no list holds. */
function word(i: number): string {
    let n = i;
    let out = CONSONANTS[n % 20]!.toUpperCase();
    n = Math.floor(n / 20);
    for (let k = 0; k < 5; k++) {
        out += k % 2 === 0 ? VOWELS[n % 5] : CONSONANTS[n % 20];
        n = Math.floor(n / (k % 2 === 0 ? 5 : 20));
    }
    return out;
}

/** A word of four letters, of the most a text of 18,000 characters holds: the shape of the towns' lesson below. */
function shortWord(i: number): string {
    return `${CONSONANTS[i % 20]!.toUpperCase()}${VOWELS[Math.floor(i / 20) % 5]}${CONSONANTS[Math.floor(i / 100) % 20]}${VOWELS[Math.floor(i / 2000) % 5]}`;
}

/** Eight "City" columns of distinct towns, a tab between them, the table detector's to read: `length` characters. */
function towns(length: number): string {
    let text = `${Array.from({ length: 8 }, () => 'City').join('\t')}\n`;
    for (let i = 0; text.length < length; i += 8) text += `${Array.from({ length: 8 }, (_, k) => shortWord(i + k)).join('\t')}\n`;
    return text;
}

const signal = new AbortController().signal;
const deps = (): MaskDeps => ({
    keys: TEST_KEYS, ner: nerDouble({ names: [] }), windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
    findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s),
});

/**
 * A model that reads every word of a window as a town. The double finds each surface it is given by a scan of a window, its own square
 * over thousands of surfaces: no stand-in for a page of thousands of names.
 */
const everyWordATown: NerPort = {
    identity: nerDouble({}).identity, maxChars: nerDouble({}).maxChars,
    detect: async (texts) => texts.map((t) => [...t.matchAll(/\p{L}+/gu)].map((m) => ({ start: m.index, end: m.index + m[0].length, type: 'LOCATION' as const, category: 'city' as const, score: 0.95 }))),
};
const townDeps = (): MaskDeps => ({ ...deps(), ner: everyWordATown });

const ner = (start: number, end: number, type: 'PERSON' | 'ORGANIZATION' | 'LOCATION' = 'LOCATION', score = 0.9): Candidate => ({ start, end, type, source: 'ner', score });
const detector = (start: number, end: number): Candidate => ({ start, end, type: 'IDENTIFIER', source: 'detector', detector: 'iban' });

type Shape = { readonly text: string; readonly spans: readonly Candidate[] };

/** A text of words of five characters, and the spans a shape puts over them, in the order a greedy pass reads worst. */
function words(length: number, spansOf: (start: number, i: number) => readonly Candidate[]): Shape {
    const parts: string[] = [];
    const spans: Candidate[] = [];
    let at = 0;
    for (let i = 0; at < length; i++, at += 6) {
        parts.push(`${word(i).slice(0, 5)} `);
        spans.push(...spansOf(at, i));
    }
    return { text: parts.join(''), spans };
}

/** The precedence over the readings (pipeline/readings.ts) as the resolution runs it: a rule's value first, a name's piece past the gates. */
const asRead = (c: Candidate): Contender => ({
    start: c.start, end: c.end, rank: c.source === 'detector' ? 0 : 2, source: c.source, category: c.type, name: c.source !== 'detector',
    ...(c.source === 'detector' ? { detector: c.detector } : { score: c.score }),
});
const precedence = ({ text, spans }: Shape) => choose(text, spans.map(asRead), (piece) => failedGate(text, piece) === undefined, (loser, piece) => ({ ...loser, ...piece }));

test('mask() reads 18,000 characters of distinct towns in time linear in them, on a model that reads each as a town, and the towns are its identities', async () => {
    const result = await mask(towns(18_000), townDeps(), signal);
    assert.ok(result.anchors.length > 3_000, `the identities the shape holds: ${result.anchors.length}`);
    const quarter = await mask(towns(4_500), townDeps(), signal);
    assert.ok(quarter.anchors.length > 800, `at a quarter of the length: ${quarter.anchors.length}`);
    await assertLinearAwaited('mask() on distinct towns', (text: string) => mask(text, townDeps(), signal), towns, 18_000, 400);
});

test('the tags\' stage reads each tag once: a list of the anchors asked of every tag is the square of the identities', () => {
    const make = (length: number): readonly Planned[] => Array.from({ length: length / 6 }, (_, i) => {
        const canonical = word(i).toLowerCase();
        return { span: ner(i * 6, i * 6 + 5), value: canonical, canonical };
    });
    const saved = (planned: readonly Planned[]) => new Map(planned.map((p) => [p.canonical!, 'LOCATION' as const]));
    assert.equal(tagSpans(make(18_000), saved(make(18_000)), TEST_KEYS, 'a'.repeat(16)).anchors.length, 3_000);
    assertLinear('the tags of distinct towns', (planned: readonly Planned[]) => tagSpans(planned, saved(planned), TEST_KEYS, 'a'.repeat(16)), make, 18_000, 100);
});

test('the greedy pass asks what is taken, whichever pass it is: spans taken before it, and spans it accepted', () => {
    // Accepted: the names alone, none overlapping. Taken: a value beside each name, the names' pass reading all of them.
    assertLinear('the greedy over names', precedence, (length: number) => words(length, (at) => [ner(at, at + 5)]), 18_000, 100);
    assertLinear('the greedy over names beside values', precedence, (length: number) => words(length, (at, i) => (i % 2 === 0 ? [detector(at, at + 5)] : [ner(at, at + 5)])), 18_000, 100);
    const kept = precedence(words(18_000, (at, i) => (i % 2 === 0 ? [detector(at, at + 5)] : [ner(at, at + 5)])));
    assert.equal(kept.spans.length, 3_000, 'each of them stands');
});

test('a loser finds its winners by halves, and the residue is one sweep', () => {
    // Each name loses to a value by one letter: which spans won, whether a value is over it. Each name loses to a longer one:
    // the pieces it leaves. And each name's letters the sweep reads, for what no span covers.
    const toValues = (length: number) => words(length, (at) => [detector(at, at + 2), ner(at, at + 5)]);
    assertLinear('names lost to values', precedence, toValues, 18_000, 100);
    const toNames = (length: number) => words(length, (at) => [ner(at, at + 4), ner(at + 2, at + 5)]);
    assertLinear('names lost to names', precedence, toNames, 18_000, 100);
    const lost = precedence(toValues(18_000));
    assert.deepEqual([lost.dropped, lost.residue], [3_000, 3_000], 'each lost, each leaving letters in clear');
    const pieces = precedence(toNames(18_000));
    assert.equal(pieces.dropped, 3_000);
});

test('the coreference makes its full names and their first writings once a write, so that a partial name costs a lookup: linear in the write\'s names', () => {
    const make = (length: number) => {
        const mentions: string[] = [];
        for (let i = 0, at = 0; at < length; i++, at += 19) mentions.push(`${word(i).toLowerCase()} ${word(i + 7).toLowerCase()}`, word(i + 7).toLowerCase());
        return mentions;
    };
    assert.deepEqual(corefer(make(19)).counts, { linked: 1, ambiguous: 0, unresolved: 0, later: 0, vetoed: 0 });
    assertLinear('partial mentions', (mentions: readonly string[]) => corefer(mentions), make, 18_000, 100);
});

test('the propagation reads a text\'s runs once: each surface tried where its first run stands, never over the whole text', () => {
    const make = (length: number): Shape => {
        const parts: string[] = [];
        const spans: Candidate[] = [];
        let at = 0;
        for (let i = 0; at < length; i++) {
            const name = word(i);
            parts.push(`${name} `);
            spans.push(ner(at, at + name.length));
            at += name.length + 1;
        }
        return { text: parts.join(''), spans };
    };
    const repeated = (shape: Shape) => ({ text: `${shape.text}${shape.text}`, spans: shape.spans });
    assert.equal(propagateNames(repeated(make(70)).text, make(70).spans).length, make(70).spans.length, 'the control: each surface found where the model left it');
    // Read at 72,000 characters, not 18,000: the product of the surfaces and the length is small at 18,000, once warm.
    assertLinear('distinct surfaces', ({ text, spans }: Shape) => propagateNames(text, spans), make, 72_000, 100);
    assertLinear('distinct surfaces, each found again', ({ text, spans }: Shape) => propagateNames(text, spans), (length: number) => repeated(make(length / 2)), 72_000, 400);
    // With a character past Latin-1, as a typographic apostrophe is: the engine reads a text of one byte a character for the
    // characters pinned looks for at once, and such a text hides a scan for each name.
    const typographic = (length: number): Shape => { const shape = make(length); return { text: `${shape.text}\u2019`, spans: shape.spans }; };
    assertLinear('the stages together', ({ text, spans }: Shape) => resolveSpans(text, [], spans.map((s) => ({ start: s.start, end: s.end, type: 'LOCATION', category: 'city', score: 0.9 }))), typographic, 72_000, 400);
});

// Surfaces that share a first run, or their first words, each tried where its own runs stand: tried at every place of what they
// share, each would read the whole text once past mostTries, and one whose first word holds no run always. Read at 288,000
// characters, where a linear cost's quarter already pays the collector's copies too: at 72,000 the whole does and its quarter
// does not, and a linear cost can read past 8 times its quarter under load.
const thatShare: Readonly<Record<string, (i: number) => string>> = {
    'a saint\'s town': (i) => `St. ${word(i)}`, 'a title': (i) => `Dr. ${word(i)} ${word(i + 3)}`, 'an Irish directory': (i) => `O'${word(i)} ${word(i + 3)}`,
    'a first name of two runs': (i) => `Mary-Jane ${word(i)}`, 'a surname first': (i) => `Smith, ${word(i)}`, 'an institution': (i) => `University of ${word(i)}`,
    'two first names': (i) => `John Ronald ${word(i)}`, 'six words in common': (i) => `Aaa Bbb Ccc Ddd Eee Fff ${word(i)}`,
    'a mark before a first word': (i) => `(St. ${word(i)}`, 'a first word that holds no run': (i) => `& ${word(i)}`, 'a bullet in the span': (i) => `- ${word(i)} ${word(i + 3)}`,
};
const ofSurfaces = (name: (i: number) => string) => (length: number): Shape => {
    const parts: string[] = [];
    const spans: Candidate[] = [];
    let at = 0;
    for (let i = 0; at < length; i++) {
        const surface = name(i);
        parts.push(`${surface} `);
        spans.push(ner(at, at + surface.length, 'PERSON'));
        at += surface.length + 1;
    }
    return { text: parts.join(''), spans };
};
// Surfaces that share every run, each with what no other holds, so that their number grows with the text and nothing else bounds
// it: keyed by their runs alone, a square of the text, though only where the model marks each of them.
const aMark = (i: number) => String.fromCodePoint(0x2500 + (i % 256));
const twoMarks = (i: number) => `${aMark(i)}${aMark(Math.floor(i / 256))}`;
// What a word's other form spells as a sign and a mark.
const SIGNS = '\u2260\u226e\u226f\u2204\u2209\u220c\u2224\u2226\u2241\u2244\u2247\u2249\u2262\u226d\u2270\u2271\u2274\u2275\u2278\u2279\u2280\u2281\u2284\u2285\u2288\u2289\u22ac\u22ad\u22ae\u22af\u22e0\u22e1\u22e2\u22e3\u22ea\u22eb\u22ec\u22ed';
const threeSigns = (i: number) => `${SIGNS[i % 38]}${SIGNS[Math.floor(i / 38) % 38]}${SIGNS[Math.floor(i / 1_444) % 38]}`;
const spelled = (first: string, one: string, other: string, places: number) => (i: number) => {
    let word = first;
    for (let bit = 0; bit < places; bit++) word += (i >> bit) & 1 ? other : one;
    return word;
};
const ofOneKey: Readonly<Record<string, (i: number) => string>> = {
    'two marks between its runs': (i) => `Aaa${twoMarks(i)}Bbb`, 'two marks after its runs': (i) => `Zed${twoMarks(i)}`, 'two marks before its runs': (i) => `${twoMarks(i)}Zed`,
    'a word of marks before its runs': (i) => `${twoMarks(i)} Zed`, 'a word of marks after its runs': (i) => `Zed ${twoMarks(i)}`, 'signs another form spells otherwise': (i) => `${threeSigns(i)}Zed`,
    'spellings a pattern reads as one, the long s': spelled('S', 's', '\u017f', 15), 'spellings a pattern parts, the dotless i': spelled('K', 'i', '\u0131', 15), 'spellings a pattern parts, the sharp s': spelled('K', 'ss', '\u00df', 12),
    // Words whose two forms read otherwise: a key of a name each, which a surface asked to read one key of its whole would lose.
    'a name, then a word whose forms read otherwise': (i) => `${word(i)} \u1fb3\u0316`, 'a name that closes with it': (i) => `${word(i)}\u1fb3\u0316`,
    'a name that opens with it': (i) => `\u0391\u0316\u0345${word(i)}`, 'a sign before a name': (i) => `\u0385\u0316${word(i)}`, 'a word of it before a name': (i) => `\u0385\u0316 ${word(i)}`,
};
for (const [name, surface] of Object.entries(ofOneKey)) {
    test(`surfaces that share every run, each tried where it stands whole: ${name}`, () => {
        assert.deepEqual(propagateNames(`${surface(1)} and ${surface(1)}.`, [ner(0, surface(1).length, 'PERSON')]).map((s) => s.start), [surface(1).length + 5], 'the control: a surface found where it stands');
        assertLinear(name, ({ text, spans }: Shape) => propagateNames(text, spans), ofSurfaces(surface), 108_000, Infinity);
    });
}

/** The patterns a call compiles to read the whole text, their edges being read by one pattern where a surface is tried at its places. */
function scansOf(call: () => unknown): string[] {
    const sources: string[] = [];
    const realRegExp = globalThis.RegExp;
    globalThis.RegExp = new Proxy(realRegExp, {
        construct(target, args, newTarget) {
            sources.push(String(args[0]));
            return Reflect.construct(target, args, newTarget);
        },
    });
    try {
        call();
    } finally {
        globalThis.RegExp = realRegExp;
    }
    return sources.filter((source) => source.includes('\\p{L}'));
}

test('a place asks a trail\'s own leads: asked of every trail, surfaces with marks on one side read every length of one by every length of the other, at each place', () => {
    // Read over the marks, the places and the length staying: four times the marks are some more of what a place reads, never sixty-four times.
    const ofMarks = (reading: number): Shape => {
        const marks = reading / 720;
        const surfaces = [...Array.from({ length: marks + 1 }, (_, n) => `${'.'.repeat(n)}Zed`), ...Array.from({ length: marks }, (_, n) => `Zed${'.'.repeat(n + 1)}`)];
        const spans: Candidate[] = [];
        let written = '';
        for (const surface of surfaces) {
            spans.push({ start: written.length, end: written.length + surface.length, type: 'PERSON', source: 'ner', score: 0.9 });
            written += `${surface} x `;
        }
        const place = ` ${'.'.repeat(marks)}Zed${'.'.repeat(marks)}`;
        const body = written + place.repeat(600);
        return { text: body + ' and so on'.repeat(Math.ceil(Math.max(0, 144_000 - body.length) / 10)), spans };
    };
    assertLinear('marks of every length on either side', ({ text, spans }: Shape) => propagateNames(text, spans), ofMarks, 72_000, Infinity);
});

test('a surface that stands in more places than a scan would cost is scanned: what counts the scans below reads one', () => {
    const text = 'Bede Hale and '.repeat(40);
    assert.equal(scansOf(() => propagateNames(text, [ner(0, 9, 'LOCATION')])).length, 1);
});

for (const [name, surface] of Object.entries(ofOneKey)) {
    // Read by what is compiled, since a ratio does not always see it: a scan of a pattern that opens with a rare mark costs less than
    // its compile, which is linear in the surfaces, 0.5 ms each, so a scan for each surface can read under 8 times its cost at a quarter.
    test(`surfaces that share every run are each tried where they stand, none by a scan of the text: ${name}`, () => {
        const { text, spans } = ofSurfaces(surface)(3_000);
        const scans = scansOf(() => propagateNames(text, spans));
        // What does stand everywhere is scanned: a person's first and last names, and the one language the spellings read.
        assert.ok(scans.length <= 2, `${name}: ${scans.length} of ${spans.length} surfaces scanned the text`);
    });
}

for (const [name, surface] of Object.entries(thatShare)) {
    test(`surfaces that share what comes first, each tried where its own runs stand: ${name}`, () => {
        assert.deepEqual(propagateNames(`${surface(1)} and ${surface(1)}.`, [ner(0, surface(1).length, 'PERSON')]).map((s) => s.start), [surface(1).length + 5], 'the control: a surface found where the model left it');
        assertLinear(name, ({ text, spans }: Shape) => propagateNames(text, spans), ofSurfaces(surface), 288_000, Infinity);
    });
}

test('mask() builds no map of the clear offsets: only the measures read it, and it would cost each call a list of the text\'s length', async () => {
    // Read by what is built, never by what it costs: linear, it shows in no ratio. 33 to 61 ms and about 60 MiB a call at
    // 7.8 million characters, 5% of mask() on prose.
    const text = 'Alice Walker paid $5.00 in Leeds. '.repeat(100);
    const realArray = globalThis.Array;
    const listsOfTheText = async (call: () => Promise<unknown>) => {
        const lengths: number[] = [];
        globalThis.Array = new Proxy(realArray, {
            construct(target, args, newTarget) {
                if (typeof args[0] === 'number' && args[0] >= text.length) lengths.push(args[0]);
                return Reflect.construct(target, args, newTarget);
            },
        });
        try {
            await call();
        } finally {
            globalThis.Array = realArray;
        }
        return lengths;
    };
    assert.deepEqual(await listsOfTheText(() => mask(text, deps(), signal)), []);
    assert.deepEqual(await listsOfTheText(() => maskDetailed(text, deps(), signal)), [text.length + 1], 'the control: the measures\' call builds it');
    assert.deepEqual(await mask(text, deps(), signal), (await maskDetailed(text, deps(), signal)).result, 'the same result');
});

// Costs of the resolution on every write, under the default, each the square of a text where its values are asked one by one.
const SYLLABLES = 'bcdfghjklmnprstvwxz';
/** A word of its own for each i: "Xaxaxa". */
function nameOf(i: number): string {
    let n = i;
    let out = SYLLABLES[n % 19]!.toUpperCase();
    n = Math.floor(n / 19);
    for (let k = 0; k < 5; k++) {
        out += k % 2 === 0 ? 'aeiou'[n % 5] : SYLLABLES[n % 19];
        n = Math.floor(n / (k % 2 === 0 ? 5 : 19));
    }
    return out;
}
type Lines = { readonly text: string; readonly ner: readonly NerSpan[]; readonly detectors: readonly DetectorSpan[] };

test('@lesson the known rests of the addresses read whole are found in one pass: asked of every part and the whole text for each, they would be the square of the addresses', () => {
    // A line the model reads whole as an address, no part read inside it, its rest holding a digit: at 18,000 characters the resolution
    // took 14.7 times its cost at a quarter of them.
    const lines = (length: number): Lines => {
        let text = '';
        const ner: NerSpan[] = [];
        for (let i = 0; text.length < length; i++) {
            const surface = `${nameOf(i)} ${i}A`;
            ner.push({ start: text.length, end: text.length + surface.length, type: 'ADDRESS', category: 'address', score: 0.8 });
            text += `${surface}\n`;
        }
        return { text, ner, detectors: [] };
    };
    assertLinear('the rests of addresses read whole', (r: Lines) => resolveSpans(r.text, r.detectors, r.ner), lines, 18_000, 100);
});

test('@lesson a model value asks the rules of its category by one search: asked of every rule, sums the rule and the model both read would be the square of them', () => {
    // One sum a line, read by the amount rule and by the model: each model value asked every rule's value of its category whether it lay
    // under it, 3.6 to 3.8 times the cost at each doubling of the sums.
    const sums = (length: number): Lines => {
        let text = '';
        for (let i = 0; text.length < length; i++) text += `$${(i % 9000) + 1000}.${String(i % 100).padStart(2, '0')}\n`;
        const detectors = detectAll(text);
        const ner: NerSpan[] = detectors.map((d) => ({ start: d.start, end: d.end, type: 'AMOUNT', category: 'amount', score: 0.9 }));
        return { text, ner, detectors };
    };
    assertLinear('sums the rule and the model read', (r: Lines) => resolveSpans(r.text, r.detectors, r.ner), sums, 72_000, 400);
});

test('@lesson the known rests that share a first word are asked by their length: "Flat 1" to "Flat N", each asked at every "Flat", would be their square', () => {
    // Each rest a line's "Flat <i>": asked one by one at every occurrence of their first word, the rests would cost their square.
    const lines = (length: number): Lines => {
        let text = '';
        const ner: NerSpan[] = [];
        for (let i = 0; text.length < length; i++) {
            const street = `${nameOf(i)} Street`;
            const line = `Flat ${i}, ${street}, Leeds`;
            const at = text.length;
            ner.push({ start: at, end: at + line.length, type: 'ADDRESS', category: 'address', score: 0.8 });
            ner.push({ start: at + line.indexOf(street), end: at + line.indexOf(street) + street.length, type: 'ADDRESS', category: 'street', score: 0.8 });
            ner.push({ start: at + line.length - 5, end: at + line.length, type: 'LOCATION', category: 'city', score: 0.8 });
            text += `${line}\n`;
        }
        return { text, ner, detectors: [] };
    };
    assertLinear('the rests that share a first word', (r: Lines) => resolveSpans(r.text, r.detectors, r.ner), lines, 72_000, 400);
});

test('@lesson the values a released reading may hold that share a first word are asked by their length: asked one by one at its every occurrence, they would be their square', () => {
    // With the organizations switched off, a masked account "ACC <n>" a line and an organization's name holding it, released: asked one
    // by one, each value would be read at every "ACC" of the released names.
    const lines = (length: number): Lines => {
        let text = '';
        const ner: NerSpan[] = [];
        for (let i = 0; text.length < length; i++) {
            // One long prefix: each value asked one by one compares it whole before the digit that tells it apart.
            const account = `ACC ${String(i).padStart(12, '0')}`;
            const org = `${nameOf(i)} LTD ${account} TREASURY`;
            const line = `Pay ${account} now. Ref: ${org}.`;
            const at = text.length;
            ner.push({ start: at + 4, end: at + 4 + account.length, type: 'IDENTIFIER', category: 'bank_account', score: 0.9 });
            const o = at + line.indexOf(org);
            ner.push({ start: o, end: o + org.length, type: 'ORGANIZATION', category: 'organization', score: 0.6 });
            text += `${line}\n`;
        }
        return { text, ner, detectors: [] };
    };
    const ctx = { profile: profileOf(['organization']), knownName: () => undefined };
    assertLinear('the held values that share a first word', (r: Lines) => resolveSpans(r.text, r.detectors, r.ner, ctx), lines, 144_000, 800);
});

// THE MASKER'S OWN COST UNDER THE DEFAULT: what only a write with a URL, a bracket or a longer occurrence over a shorter reading needs,
// no other write pays for. Counted here, never timed: what a write without them does not do.

/** How many times `run` calls a prototype's method, the call counted where `when` says so; the method given back after. */
function calls<T extends object>(target: T, method: keyof T, run: () => void, when: (self: unknown, args: readonly unknown[]) => boolean = () => true): number {
    const original = target[method] as unknown as (...args: unknown[]) => unknown;
    let count = 0;
    (target as Record<keyof T, unknown>)[method] = function (this: unknown, ...args: unknown[]) {
        if (when(this, args)) count++;
        return original.apply(this, args);
    };
    try {
        run();
    } finally {
        (target as Record<keyof T, unknown>)[method] = original;
    }
    return count;
}

/** How many patterns `run` compiles: every RegExp it constructs, a literal none. */
function patternsCompiled(run: () => void): number {
    const original = globalThis.RegExp;
    let count = 0;
    globalThis.RegExp = class extends original {
        constructor(...args: ConstructorParameters<typeof RegExp>) {
            super(...args);
            count++;
        }
    } as typeof RegExp;
    try {
        run();
    } finally {
        globalThis.RegExp = original;
    }
    return count;
}

test('@lesson the carry compiles no pattern for a surface met once, nor for a shorter one at a longer name\'s start: where a span taken starts, an occurrence that cannot reach past it is not read', () => {
    // Where a span taken starts, an occurrence is read only where it can reach past the longest span taken there (reachesPast): else a
    // full name met once would compile its pattern at its own span, and its first name another.
    let text = '';
    const spans: Candidate[] = [];
    for (let i = 0; i < 200; i++) {
        const name = `${word(i)} ${word(i + 1000)}`;
        const at = text.length + 'Signed by '.length;
        text += `Signed by ${name}. `;
        spans.push(ner(at, at + name.length, 'PERSON'));
    }
    assert.equal(patternsCompiled(() => propagateNames(text, spans)), 0);
    // Its controls: a name written again is read, its pattern compiled; and a court's name read whole once is still carried over the town
    // the model read alone inside it at another occurrence.
    const again = `${text}And ${word(3)} ${word(1003)} again.`;
    assert.ok(patternsCompiled(() => propagateNames(again, spans)) > 0);
    const court = 'Varkely Regional Court ruled. The Varkely Regional Court agreed.';
    const town = court.lastIndexOf('Varkely');
    const carried = propagateNames(court, [ner(0, 22, 'ORGANIZATION'), ner(town, town + 7, 'LOCATION')]);
    assert.deepEqual(carried.map((c) => court.slice(c.start, c.end)), ['Varkely Regional Court']);
});

test('@lesson a URL costs no name\'s canonical where none can be found there: no name masked outside the write\'s URLs, no name in the registry', () => {
    // Else every stretch of two to sixteen words of every URL would take three canonicals in every round of the resolution, whatever
    // could match them: about a millisecond a write with URLs. Counted by the canonicals' normalization of the text.
    const url = `https://example.org/${Array.from({ length: 24 }, (_, i) => word(i).toLowerCase()).join('-')}`;
    const text = `See ${url} today.`;
    const plain = 'See the page today.';
    const normalized = (t: string) => {
        const rules = detectAll(t);
        return calls(String.prototype, 'normalize', () => resolveSpans(t, rules, []));
    };
    assert.ok(normalized(text) - normalized(plain) <= 8, `${normalized(text) - normalized(plain)} normalizations more for the URL`);
    // Its control: a name masked outside the URL is looked for in it, and found.
    const named = `Marlow Quennick wrote. See https://example.org/people/marlow-quennick today.`;
    const found = resolveSpans(named, detectAll(named), [{ start: 0, end: 15, type: 'PERSON', category: 'person', score: 0.9 }]);
    assert.ok(found.spans.some((s) => named.slice(s.start, s.end) === 'marlow-quennick'));
    // Where a name can be found, a stretch's canonicals are made once a write: the same URL written eight times costs them once. Counted by
    // the normalizations of the URL's own stretches, its words joined two to sixteen at a time.
    const name: NerSpan = { start: 0, end: 15, type: 'PERSON', category: 'person', score: 0.9 };
    const words = Array.from({ length: 24 }, (_, i) => word(i).toLowerCase());
    const stretches = new Set<string>();
    for (let n = 2; n <= 16; n++) for (let w = 0; w + n <= words.length; w++) stretches.add(words.slice(w, w + n).join(' '));
    const canonicalized = (t: string) => {
        const rules = detectAll(t);
        return calls(String.prototype, 'normalize', () => resolveSpans(t, rules, [name]), (self) => stretches.has(String(self)));
    };
    const once = canonicalized(`Marlow Quennick wrote. See ${url} today.`);
    assert.ok(once > 0);
    assert.equal(canonicalized(`Marlow Quennick wrote. See ${Array.from({ length: 8 }, () => url).join(' and ')} today.`), once);
});

test('@lesson a text with no scheme\'s slashes and no "www." is read for no URL', () => {
    // What every URL holds is looked for first (urls.ts, URL_MARK): the URLs' pattern, a look behind and sixteen characters at every
    // letter, reads no text without it.
    const text = `${'Nothing here links anywhere, not even example.org or a/b/c paths. '.repeat(60)}`;
    const scans = (t: string) => calls(RegExp.prototype, Symbol.matchAll as unknown as keyof RegExp, () => urlsOf(t), (self) => (self as RegExp).source.includes('[Ww][Ww][Ww]'));
    assert.equal(scans(text), 0);
    assert.deepEqual(urlsOf(text), []);
    // Its control: a text with a URL is read.
    assert.equal(scans(`${text} https://example.org/x`), 1);
});

test('the readings of the URLs\' own text read the write\'s escapes once more only where there are some', () => {
    // Each read of the escapes (escapePositions) adds the second unit of every doubled escape to a set of its own: counted at one escape.
    const url = 'https://example.org/quennick-vale';
    const text = `${'Plain words here. '.repeat(300)}${ESCAPE}${ESCAPE} noted, see ${url} today.`;
    const at = text.indexOf(ESCAPE) + 1;
    const reads = (ner: readonly NerSpan[]) => calls(Set.prototype, 'add', () => resolveSpans(text, [], ner), (_self, args) => args[0] === at);
    const inUrl = text.indexOf('quennick');
    const fromUrl: NerSpan = { start: inUrl, end: inUrl + 'quennick-vale'.length, type: 'PERSON', category: 'person', score: 0.9, fromUrl: true };
    const without = reads([]);
    assert.ok(without >= 1, 'the escapes are read');
    assert.equal(reads([fromUrl]) - without, 1);
});

test('@lesson the precedence\'s occupancy writes no edges: only the carry asks what runs through a position or ends a span', () => {
    // The edges are two arrays more, five bytes a unit, that only the carry reads.
    const precedence = new Occupancy(16);
    precedence.add({ start: 2, end: 6 });
    assert.throws(() => precedence.runsThrough(3), /without its edges/u);
    assert.throws(() => precedence.holdsOnlyInside({ start: 1, end: 8 }), /without its edges/u);
    const carry = new Occupancy(16, { edges: true });
    carry.add({ start: 2, end: 6 });
    assert.deepEqual([carry.runsThrough(3), carry.runsThrough(2), carry.longestFrom(2), carry.holdsOnlyInside({ start: 1, end: 8 })], [true, false, 6, true]);
    // The precedence builds its occupancies without them: one Int32Array of the text's length a pass, never two.
    const length = 4000;
    const readings = Array.from({ length: 200 }, (_, i) => ({ start: i * 20, end: i * 20 + 10, rank: 2 as const, source: 'ner' as const, score: 0.9, category: 'city' }));
    const original = globalThis.Int32Array;
    let long = 0;
    globalThis.Int32Array = class extends original {
        constructor(n: number) {
            super(n);
            if (typeof n === 'number' && n >= length / 2) long++;
        }
    } as unknown as Int32ArrayConstructor;
    try {
        choose('x'.repeat(length), readings, () => false, (r) => r);
    } finally {
        globalThis.Int32Array = original;
    }
    assert.equal(long, 1, `${long} Int32Arrays of the text's length for one pass`);
});

test('@lesson the scan of a URL\'s words takes its occupancy without edges: one Int32Array of the text\'s length, never two', () => {
    // The precedence's lesson above holds for the scan too. Counted against the same text with no name the scan can look for, which runs
    // no scan.
    const pad = 'Plain words of no name here. '.repeat(200);
    const url = 'See https://example.org/people/marlow-quennick today.';
    const longArrays = (text: string, ner: readonly NerSpan[]) => {
        const original = globalThis.Int32Array;
        let long = 0;
        globalThis.Int32Array = class extends original {
            constructor(n: number) {
                super(n);
                if (typeof n === 'number' && n >= text.length) long++;
            }
        } as unknown as Int32ArrayConstructor;
        try {
            resolveSpans(text, detectAll(text), ner);
        } finally {
            globalThis.Int32Array = original;
        }
        return long;
    };
    const scanned = longArrays(`Marlow Quennick wrote. ${pad}${url}`, [{ start: 0, end: 15, type: 'PERSON', category: 'person', score: 0.9 }]);
    const unscanned = longArrays(`Brightvale wrote here. ${pad}${url}`, []);
    assert.equal(scanned - unscanned, 1, `${scanned - unscanned} Int32Arrays of the text's length for the scan`);
});

test('@lesson a write with no URL builds no map of its identities\' writings: only a span inside a URL takes its writing\'s identity', async () => {
    // Counted by the writings it adds, each span's own text; its control, the same name inside a URL.
    const named = (): MaskDeps => ({ ...deps(), ner: nerDouble({ names: [{ surface: 'Velora Quist', category: 'person' }] }) });
    const writings = async (text: string) => {
        const add = Set.prototype.add;
        let count = 0;
        Set.prototype.add = function (this: Set<unknown>, value: unknown) {
            if (value === 'Velora Quist') count++;
            return add.call(this, value);
        };
        try {
            await mask(text, named(), signal);
        } finally {
            Set.prototype.add = add;
        }
        return count;
    };
    assert.equal(await writings('Velora Quist signed. Velora Quist left.'), 0);
    assert.ok(await writings('Velora Quist signed. See https://example.org/people/Velora-Quist today.') > 0);
});

test('@lesson a text with no bracket looks for no acronym\'s definition', () => {
    // A definition opens with a bracket: a text with none sorts no names for it and looks at no organization's name for one.
    let text = '';
    const spans: Candidate[] = [];
    for (let i = 0; i < 100; i++) {
        const name = `${word(i)} Holdings`;
        spans.push(ner(text.length, text.length + name.length, 'ORGANIZATION'));
        text += `${name} paid. `;
    }
    const definitions = (t: string) => calls(RegExp.prototype, 'exec', () => propagateNames(t, spans), (self) => (self as RegExp).source.includes('[Tt]he\\s+)?(\\p{Lu}'));
    assert.equal(definitions(text), 0);
    // Its control: with a bracket, each name is looked at.
    assert.ok(definitions(`${text}(Note)`) >= 100);
});
