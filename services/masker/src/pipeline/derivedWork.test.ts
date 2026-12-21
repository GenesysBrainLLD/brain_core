// What the masking of a derived text costs in its own loops, counted (pipeline/derived.ts, maskDerivedDetailed's work: a step each element
// a loop visits), never timed: each shape's steps at N and at 2N, the ratio held under 3, as a linear loop doubles and a square quadruples.
// Each shape a loop a square of its input would cost: N occurrences of one form, F forms sharing a first word, N texts of one reading each,
// N identifiers, N readings beside N tags, N readings asked of a source of S units, N persons sharing a given name or each of two, F forms
// and N writings of one identity, a run of parts a hyphen joins, N full names of one person weighed against her names; each red on its loop
// written as the square. The keys the call gives back too, and its array work, which no step counts (pipeline/testing/arrayWork.ts): a
// list's keys copied at each identifier would be N(N-1)/2 elements, with concat or a scan over a copy of the readings' bounds.
//
// @lesson Each written as the square: 1,600 occurrences of one form cost 1,279,200 comparisons of stretches, N(N-1)/2; 200 forms sharing a
// first word over 200 of its occurrences 40,000 tries; 100 texts 5,050 searches for their segment and 10,000 visits in the writer.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { identify } from '../tags/identity.ts';
import { canonicalName } from '../tags/normalize.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { maskDerivedDetailed, type DerivedSource, type DerivedText } from './derived.ts';
import type { MaskDeps } from './mask.ts';
import { arrayWork } from './testing/arrayWork.ts';

/** Under it, the steps at 2N against those at N: a linear loop's 2, n log n's a little more; a square's 4. */
const RATIO = 3;

const signal = () => new AbortController().signal;
const deps = (names: readonly DoubleName[], overlapping = false): MaskDeps => ({
    keys: TEST_KEYS, ner: nerDouble({ names, overlapping }), findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s),
    windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n: number) => new Uint8Array(n).fill(9), knownTypes: new Map(),
});

/** A distinct invented word of five letters, its first a capital, for each number. */
function word(i: number): string {
    const letters = 'bcdfghjklmnpqrstvwxz';
    const vowels = 'aeiou';
    return `${letters[i % 20]!.toUpperCase()}${vowels[Math.floor(i / 20) % 5]}${letters[Math.floor(i / 100) % 20]}${vowels[Math.floor(i / 2000) % 5]}${letters[Math.floor(i / 10000) % 20]}`;
}

/** The id of a person of the source, from a number: 16 lowercase hex. */
const idOf = (i: number) => i.toString(16).padStart(16, '0');

/** The steps one masking takes. */
async function steps(source: DerivedSource, derived: readonly DerivedText[], names: readonly DoubleName[] = []): Promise<{ readonly steps: number; readonly result: Awaited<ReturnType<typeof maskDerivedDetailed>>['result'] }> {
    const { work, result } = await maskDerivedDetailed(source, derived, deps(names), signal());
    return { steps: work.steps, result };
}

/** The ratio of a shape's steps at 2N to its steps at N. */
async function ratio(n: number, shape: (n: number) => Promise<number>): Promise<number> {
    return (await shape(2 * n)) / (await shape(n));
}

test('@lesson N occurrences of one form: each found asked of the stretches taken as an occupancy, never of every stretch kept', async () => {
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: [{ id: '1111111111111111', form: 'Q' }] };
    const shape = async (n: number) => {
        const r = await steps(source, [{ text: Array.from({ length: n }, () => 'Q').join(' ') }]);
        assert.equal(r.result.counts.matched, n);
        return r.steps;
    };
    assert.ok(await ratio(400, shape) < RATIO);
});

// @lesson -- red with a write's masking reading the names inside its values (pipeline/derived.ts, namesInside, namesIn), which a request's
// masking alone asks (holdsWhole): the towns the NER reads inside N addresses cost a stage's write about ten steps each, for nothing read.
test('@lesson a write\'s masking reads no name inside its values, which a request\'s alone asks: the towns the NER reads inside N addresses cost it a step each, the reading\'s own, and the same masked text', async () => {
    for (const n of [1, 10, 40]) {
        const towns = Array.from({ length: n }, (_, i) => `${word(i)}mere`);
        const addresses = towns.map((town, i) => `${i + 1} Lantern Row, ${town}`);
        const reads: DoubleName[] = [...addresses.map((surface) => ({ surface, category: 'address' as const, score: 0.95 })), ...towns.map((town) => nameOf(town, 'LOCATION'))];
        const derived = [{ text: addresses.map((address) => `Leased at ${address}.`).join(' ') }];
        const [inside, alone] = await Promise.all([true, false].map((overlapping) => maskDerivedDetailed({ texts: ['Minutes.'], forms: [] }, derived, deps(reads, overlapping), signal())));
        assert.deepEqual([inside!.work.steps - alone!.work.steps, inside!.result.derived], [n, alone!.result.derived], `${n} addresses`);
    }
});

test('@lesson F forms sharing a first word, over N of its occurrences: each occurrence walks the forms\' tree from it, never tries each form', async () => {
    const shape = async (n: number) => {
        const source: DerivedSource = { texts: [Array.from({ length: n }, (_, i) => `[PERSON_${idOf(i + 1)}]`).join(' ')], forms: Array.from({ length: n }, (_, i) => ({ id: idOf(i + 1), form: `Zelra ${word(i)}` })) };
        const r = await steps(source, [{ text: Array.from({ length: n }, () => 'Zelra').join(' ') }]);
        assert.equal(r.result.counts.matched, 0);
        return r.steps;
    };
    assert.ok(await ratio(150, shape) < RATIO);
});

test('@lesson N texts of one reading each: each reading\'s text found by halves, and each text\'s decisions read once', async () => {
    const source: DerivedSource = { texts: ['Minutes.'], forms: [] };
    const shape = async (n: number) => {
        const r = await steps(source, Array.from({ length: n }, () => ({ text: 'Zelra signs.' })), [nameOf('Zelra', 'PERSON')]);
        assert.equal(r.result.counts.masked, n);
        return r.steps;
    };
    assert.ok(await ratio(150, shape) < RATIO);
});

test('@lesson N identifiers of one reading each: each identifier\'s decisions read once', async () => {
    const source: DerivedSource = { texts: ['Minutes.'], forms: [] };
    const shape = async (n: number) => {
        const r = await steps(source, [{ identifiers: Array.from({ length: n }, () => 'zelraFee') }], [nameOf('Zelra', 'PERSON')]);
        assert.equal(r.result.counts.holdsMasked, n);
        return r.steps;
    };
    assert.ok(await ratio(150, shape) < RATIO);
});

test('@lesson N readings beside N tags in one text: the stretches a reading touches found by halves, never filtered from every stretch kept', async () => {
    const tag = '[PERSON_1111111111111111]';
    const source: DerivedSource = { texts: [`${tag} signed.`], forms: [{ id: '1111111111111111', form: 'Zelra' }] };
    const shape = async (n: number) => {
        const r = await steps(source, [{ text: Array.from({ length: n }, () => `${tag} Holdings.`).join(' ') }], [nameOf('Zelra Holdings', 'ORGANIZATION')]);
        assert.equal(r.result.counts.kept, n);
        return r.steps;
    };
    assert.ok(await ratio(200, shape) < RATIO);
});

test('@lesson N readings asked of a source of S units: rule 2 asks the source of them all at once, read once, never each reading the source whole', async () => {
    const shape = async (n: number) => {
        // The source's words, 50 a reading, none of them a reading's.
        const source: DerivedSource = { texts: [Array.from({ length: 50 * n }, (_, i) => word(i + 4000).toLowerCase()).join(' ')], forms: [] };
        const names = Array.from({ length: n }, (_, i) => `${word(i)} ${word(i + 1)}`);
        const r = await steps(source, [{ text: names.map((name) => `${name} signs.`).join(' ') }], names.map((name) => nameOf(name, 'PERSON')));
        assert.equal(r.result.counts.masked, n);
        return r.steps;
    };
    assert.ok(await ratio(60, shape) < RATIO);
});

test('@lesson N persons sharing a given name, and N readings of it: the pieces\' rule asked once a writing, each step counted, never every owner copied for each reading', async () => {
    const shape = async (n: number) => {
        // N persons "Ann <surname>", each shown; N readings of "Ann" alone: a piece they all share, each. Copied for each reading, the owners
        // would cost N times N, and no step of it would be counted.
        const source: DerivedSource = { texts: [Array.from({ length: n }, (_, i) => `[PERSON_${idOf(i + 1)}]`).join(' ')], forms: Array.from({ length: n }, (_, i) => ({ id: idOf(i + 1), form: `Ann ${word(i)}` })) };
        const r = await steps(source, [{ text: Array.from({ length: n }, () => 'Ann signed.').join(' ') }], [nameOf('Ann', 'PERSON')]);
        assert.equal(r.result.counts.sharedPieces, n);
        return r.steps;
    };
    assert.ok(await ratio(200, shape) < RATIO);
});

test('@lesson N persons sharing each of two given names, and N distinct writings of the two: the pieces\' rule asked once a set of words, whatever their order and repetition', async () => {
    const shape = async (n: number) => {
        // N persons "Ann <surname>" and N "Bob <surname>", each shown; N/5 readings, each a different sequence of twelve of the two names
        // (asked once a writing, each would walk the N owners of its rarest word).
        const forms = [...Array.from({ length: n }, (_, i) => ({ id: idOf(i + 1), form: `Ann ${word(i)}` })), ...Array.from({ length: n }, (_, i) => ({ id: idOf(n + i + 1), form: `Bob ${word(n + i)}` }))];
        const source: DerivedSource = { texts: [forms.map((f) => `[PERSON_${f.id}]`).join(' ')], forms };
        const writings = Array.from({ length: n / 5 }, (_, j) => Array.from({ length: 12 }, (_, b) => (((j + 1) >> b) & 1 ? 'Bob' : 'Ann')).join(' '));
        const r = await steps(source, [{ text: writings.map((w) => `${w} signed.`).join(' ') }], writings.map((w) => nameOf(w, 'PERSON')));
        assert.equal(r.result.counts.sharedPieces, n / 5);
        return r.steps;
    };
    assert.ok(await ratio(500, shape) < RATIO);
});

test('@lesson F forms of one identity: each surface kept once by a set, never looked for in the identity\'s list', async () => {
    const shape = async (n: number) => {
        const source: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: Array.from({ length: n }, (_, i) => ({ id: '1111111111111111', form: `Zelra ${word(i)}` })) };
        return (await steps(source, [{ text: 'Minutes.' }])).steps;
    };
    assert.ok(await ratio(400, shape) < RATIO);
});

test('@lesson N writings of one identity in a derived text: each kept once among its own writings by a set, never looked for in their list', async () => {
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: [{ id: '1111111111111111', form: 'Zelra Quenwin' }] };
    // The name in N cases, one letter's case a bit of the writing's number: N writings, each its own.
    const cased = (i: number) => [...'zelraquenwin'].map((c, k) => ((i >> k) & 1) === 1 ? c.toUpperCase() : c).join('').replace(/^(.{5})/u, '$1 ');
    const shape = async (n: number) => {
        const r = await steps(source, [{ text: Array.from({ length: n }, (_, i) => cased(i)).join(', ') }]);
        assert.equal(r.result.counts.matched, n);
        assert.equal(r.result.dictionary.forms.length, n, 'each writing its own form, the source\'s one of them');
        return r.steps;
    };
    assert.ok(await ratio(200, shape) < RATIO);
});

test('@lesson a run of N parts a hyphen joins before a name: read back once from the name, never again from each of its starts', async () => {
    const source: DerivedSource = { texts: ['[PERSON_1111111111111111] signed.'], forms: [{ id: '1111111111111111', form: 'Zelra' }] };
    const shape = async (n: number) => {
        // Parts in lower case, so that the name, capitalised, takes none: the run is read, and left as written.
        const run = Array.from({ length: n }, (_, i) => word(i).toLowerCase()).join('-');
        const r = await steps(source, [{ text: `${run}-Zelra signed; ${run}- Zelra signed.` }]);
        assert.equal(r.result.counts.matched, 2);
        return r.steps;
    };
    assert.ok(await ratio(400, shape) < RATIO);
});

test('@lesson N full names of one person, each holding her surname: her surname found once a person, among F forms of hers, never once a name', async () => {
    // Her name of twelve words, after F names of one word of hers; N distinct readings of six of her words, her surname among them, each
    // taking her tag. Found once a reading, among her forms, her surname would cost N times F.
    const twelve = Array.from({ length: 12 }, (_, i) => word(i));
    const her = twelve.join(' ');
    const id = identify(TEST_KEYS, 'PERSON', canonicalName(her, 'PERSON')).id;
    const sixes: string[] = [];
    for (let chosen = 0; chosen < 1 << 11; chosen++) {
        const five = twelve.slice(0, 11).filter((_, i) => (chosen >> i) & 1);
        if (five.length === 5) sixes.push([...five, twelve[11]].join(' '));
    }
    const shape = async (n: number) => {
        const forms = [...Array.from({ length: n }, (_, k) => ({ id, form: word(1000 + k) })), { id, form: her }];
        const writings = sixes.slice(0, n);
        const r = await steps({ texts: [`[PERSON_${id}] signed.`], forms }, [{ text: writings.map((w) => `${w}.`).join(' ') }], writings.map((w) => nameOf(w, 'PERSON')));
        assert.equal(r.result.counts.pieces, n);
        return r.steps;
    };
    assert.ok(await ratio(200, shape) < RATIO);
});

/** The array work of one masking (pipeline/testing/arrayWork.ts): what no step of the masker's may hide. */
const worked = (source: DerivedSource, derived: readonly DerivedText[], d: MaskDeps = deps([])): Promise<number> =>
    arrayWork(() => maskDerivedDetailed(source, derived, d, signal()));

test('@lesson N identifiers of a list: their keys gathered in one buffer, never the list copied at each identifier -- the array work and the steps of the call, counted', async () => {
    // N identifiers that hold nothing a model reads. With the list copied at each identifier the elements iterated grow 3.41 and 3.62 times
    // at each doubling from 128; one buffer, twice. The array work sees a copy written in any form; the call's own count, a copy counted as
    // every loop is.
    const source: DerivedSource = { texts: ['A generic source.'], forms: [] };
    const derived = (n: number): DerivedText[] => [{ identifiers: Array.from({ length: n }, () => 'plain_item') }];
    assert.ok(await ratio(256, (n) => worked(source, derived(n))) < RATIO, 'the array work of the call');
    assert.ok(await ratio(256, async (n) => (await steps(source, derived(n))).steps) < RATIO, 'the steps the call counts');
});

/** N invented names of two words of five letters, each its own: "Babab Bacab", then the next. */
const twoWordNames = (n: number): string[] => Array.from({ length: n }, (_, i) => `${word(i)} ${word(i + 20000)}`);

/**
 * A port that reads every two words of five letters, in any case, as a person, in one pass over each text: linear, as a model's call is, so
 * that the call's array work is the masker's alone (the double asks each name it is given of each text).
 */
function pairPort(): NerPort {
    const base = nerDouble();
    return {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((t) => {
            const out: NerSpan[] = [];
            for (const m of t.matchAll(/\b[A-Za-z]{5} [A-Za-z]{5}\b/gu)) out.push({ start: m.index as number, end: (m.index as number) + m[0].length, type: 'PERSON', category: 'person', score: 0.9 });
            return out;
        }),
    };
}
const pairDeps = (): MaskDeps => ({ ...deps([]), ner: pairPort() });

test('@lesson N identifiers each holding a name in clear, each its own: each one\'s keys put in its list once and read once, every step and the array work of the keys counted', async () => {
    // Its own name each, so that the list gathers 3N keys: a gathering that searched or copied them at each key would be N times N. At 800,
    // where such a search rises above the call's linear array work (3.31 at 400, 3.58 at 800, measured; 2.00 without it).
    const shape = (count: (source: DerivedSource, derived: DerivedText[]) => Promise<number>) => async (n: number) => {
        const names = twoWordNames(n);
        const source: DerivedSource = { texts: [`Minutes: ${names.map((name) => `${name} signed.`).join(' ')}`], forms: [] };
        return count(source, [{ identifiers: names.map((name) => `${name.toLowerCase().replace(' ', '_')}_fee`) }]);
    };
    const check = await maskDerivedDetailed({ texts: ['Minutes: Babab Bacab signed.'], forms: [] }, [{ identifiers: ['babab_bacab_fee'] }], pairDeps(), signal());
    assert.equal(check.result.counts.holdsClear, 1, 'the shape keeps its name in clear, by rule 2');
    assert.equal(check.result.derived[0]?.pieceKeys.length, 2);
    assert.ok(await ratio(800, shape(async (source, derived) => (await maskDerivedDetailed(source, derived, pairDeps(), signal())).work.steps)) < RATIO, 'the steps');
    assert.ok(await ratio(800, shape((source, derived) => worked(source, derived, pairDeps()))) < RATIO, 'the array work');
});

test('@lesson a text of N names in clear, each its own: its keys gathered once each, every step and the array work counted', async () => {
    const shape = (count: (source: DerivedSource, derived: DerivedText[]) => Promise<number>) => async (n: number) => {
        const names = twoWordNames(n);
        const source: DerivedSource = { texts: [`Minutes: ${names.map((name) => `${name} signed.`).join(' ')}`], forms: [] };
        return count(source, [{ text: names.map((name) => `${name} approved.`).join(' ') }]);
    };
    const one = await maskDerivedDetailed({ texts: ['Minutes: Babab Bacab signed.'], forms: [] }, [{ text: 'Babab Bacab approved.' }], pairDeps(), signal());
    assert.equal((one.result.derived[0] as { masked: string }).masked, 'Babab Bacab approved.', 'rule 2: in clear, as the source shows it');
    assert.ok(await ratio(800, shape(async (source, derived) => (await maskDerivedDetailed(source, derived, pairDeps(), signal())).work.steps)) < RATIO, 'the steps');
    assert.ok(await ratio(800, shape((source, derived) => worked(source, derived, pairDeps()))) < RATIO, 'the array work');
});

test('@lesson N identifiers each holding an age: each span asks the personal readings two bounds, never each of them, every step and the array work counted', async () => {
    const source: DerivedSource = { texts: ['A generic source.'], forms: [] };
    const ages = [{ surface: '34', category: 'age' as const }];
    const derived = (n: number): DerivedText[] => [{ identifiers: Array.from({ length: n }, () => 'tenant_age_34') }];
    const shape = async (n: number) => {
        const r = await steps(source, derived(n), ages);
        // Each identifier's age is masked material, a personal reading over its own span: the identifiers' plan asks personalOver of each.
        assert.equal(r.result.counts.holdsMasked, n);
        return r.steps;
    };
    assert.ok(await ratio(200, shape) < RATIO, 'the steps');
    // The array work at 800, where a scan of the readings over a copy of their bounds rises above the call's linear work.
    assert.ok(await ratio(800, (n) => worked(source, derived(n), deps(ages))) < RATIO, 'the array work');
});
