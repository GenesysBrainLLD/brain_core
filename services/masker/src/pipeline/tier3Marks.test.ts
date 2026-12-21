// Which Tier 3 values are personal, through mask() (the masker says which, the core's writer says whose): a date of birth, a personal date
// and an age are, by what they are; an amount, a street, a postcode and an address are not known to be, and the writer attributes them.
// Each Tier 3 tag once, in the order it first stands; one value read as an age at one place and as an amount at another is one tag, a
// person's; a value the profile releases is no tag, and no mark. Every value here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { profileOf, TAG_TYPE, type Category, type Profile, type Reading } from '../categories.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { mask, personalOver, type MaskDeps, type MaskResult } from './mask.ts';
import { arrayWork } from './testing/arrayWork.ts';

type Given = { readonly surface: string; readonly category: Reading; readonly nth?: number; readonly score?: number };

/** A port that reads, in each text, the surfaces given as the categories given: at their nth occurrence, or at every one. */
function port(given: readonly Given[]): NerPort {
    const base = nerDouble();
    return {
        identity: base.identity, maxChars: base.maxChars,
        detect: async (texts) => texts.map((text) => given.flatMap((g) => {
            const out: NerSpan[] = [];
            let k = 0;
            for (let at = text.indexOf(g.surface); at >= 0; at = text.indexOf(g.surface, at + 1), k++) {
                if (g.nth === undefined || g.nth === k) out.push({ start: at, end: at + g.surface.length, type: TAG_TYPE[g.category], category: g.category, score: g.score ?? 0.9 });
            }
            return out;
        }).sort((a, b) => a.start - b.start || a.end - b.end)),
    };
}
const signal = () => new AbortController().signal;
const deps = (ner: NerPort, profile?: Profile): MaskDeps => ({
    keys: TEST_KEYS, ner, windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(5),
    findNames: (p, text, s) => detectWindowed(p, text, WINDOW_PLAN, s), ...(profile === undefined ? {} : { profile }),
});
const run = (text: string, given: readonly Given[], profile?: Profile): Promise<MaskResult> => mask(text, deps(port(given), profile), signal());
/** The marks with each tag written by its type and counter, the namespace aside. */
const marks = (r: MaskResult) => r.tier3Tags.map((m) => {
    const t = parseTags(m.tag)[0];
    assert.ok(t !== undefined && t.kind === 'tier3' && t.namespace === r.namespace, m.tag);
    return `${t.type}_${t.counter}:${m.personal}`;
});

test('@lesson a date of birth, a personal date and an age are a person\'s; an amount, a street, a postcode and an address are not known to be', async () => {
    const text = 'Quenmere was born 3 March 1980. She married on 12 May 2019, aged 41. The bill was 2,300 pounds. She lives at 14 Velt Lane. Code QX4 7TP. Office: 9 Ashby Road, Torvale.';
    const given: Given[] = [
        { surface: '3 March 1980', category: 'dob' }, { surface: '12 May 2019', category: 'personal_date' }, { surface: '41', category: 'age' },
        { surface: '2,300 pounds', category: 'amount' }, { surface: '14 Velt Lane', category: 'street' }, { surface: 'QX4 7TP', category: 'postcode' },
        { surface: '9 Ashby Road, Torvale', category: 'address' },
    ];
    const result = await run(text, given);
    assert.deepEqual(marks(result), ['DOB_1:true', 'DOB_2:true', 'AMOUNT_1:true', 'AMOUNT_2:false', 'ADDRESS_1:false', 'ADDRESS_2:false', 'ADDRESS_3:false']);
    // Every Tier 3 tag of the masked text is marked, and nothing else is.
    const tier3 = parseTags(result.masked).filter((t) => t.kind === 'tier3').map((t) => result.masked.slice(t.start, t.end));
    assert.deepEqual(result.tier3Tags.map((m) => m.tag), [...new Set(tier3)]);
});

test('one value read as an age at one place and as an amount at another is one tag, a person\'s; each tag once, in the order it first stands', async () => {
    const text = 'The fee was 41 and 41 again, then 52. Velt, 41, signed.';
    const result = await run(text, [{ surface: '41', category: 'amount', nth: 0 }, { surface: '41', category: 'amount', nth: 1 }, { surface: '52', category: 'amount' },
        { surface: '41', category: 'age', nth: 2 }]);
    assert.deepEqual(marks(result), ['AMOUNT_1:true', 'AMOUNT_2:false']);
});

test('a value the profile releases is no tag, and takes no mark; the marks are tags and booleans, never a value', async () => {
    const text = 'Aged 41, Quenmere paid 2,300 pounds.';
    const given: Given[] = [{ surface: '41', category: 'age' }, { surface: '2,300 pounds', category: 'amount' }];
    const off = (...c: Category[]) => profileOf(c);
    const released = await run(text, given, off('age'));
    assert.deepEqual(marks(released), ['AMOUNT_1:false']);
    assert.ok(released.masked.includes('41'));
    const none = await run(text, given, off('age', 'amount'));
    assert.deepEqual(none.tier3Tags, []);
    const all = await run(text, given);
    assert.deepEqual(marks(all), ['AMOUNT_1:true', 'AMOUNT_2:false']);
    for (const m of all.tier3Tags) assert.deepEqual(Object.keys(m).sort(), ['personal', 'tag']);
    assert.ok(!JSON.stringify(all.tier3Tags).includes('41') && !JSON.stringify(all.tier3Tags).includes('2,300'));
});

test('@lesson one value read as an age and, surer, as an amount at one place: the amount\'s tag, a person\'s, the age that lost the stretch read', async () => {
    const text = 'The tenant, aged 34, signed the lease.';
    const amountWins = await run(text, [{ surface: '34', category: 'age', score: 0.6 }, { surface: '34', category: 'amount', score: 0.8 }]);
    assert.match(amountWins.masked, /aged \[AMOUNT_[0-9a-f]{16}_1\],/u);
    assert.deepEqual(marks(amountWins), ['AMOUNT_1:true']);
    const ageWins = await run(text, [{ surface: '34', category: 'age', score: 0.8 }, { surface: '34', category: 'amount', score: 0.6 }]);
    assert.deepEqual(marks(ageWins), ['AMOUNT_1:true']);
    // The control: an amount alone at its place, no personal reading over it.
    assert.deepEqual(marks(await run('The tenant paid 34 pounds.', [{ surface: '34 pounds', category: 'amount' }])), ['AMOUNT_1:false']);
});

test('@lesson a personal reading that only overlaps a value marks it not: a date of birth read one word too long, over a street\'s number', async () => {
    const text = 'Born on 4 March 1970 at 12 Elm Road, Quenmere.';
    const at = (s: string) => text.indexOf(s);
    const spans: NerSpan[] = [
        { start: at('4 March 1970'), end: at('4 March 1970') + 12, type: 'DOB', category: 'dob', score: 0.9 },
        { start: at('1970 at 12'), end: at('12 Elm') + 2, type: 'DOB', category: 'personal_date', score: 0.4 },
        { start: at('12 Elm Road'), end: at('12 Elm Road') + 11, type: 'ADDRESS', category: 'street', score: 0.9 },
    ];
    const ner: NerPort = { ...nerDouble(), detect: async (texts) => texts.map((t) => (t === text ? spans : [])) };
    const r = await mask(text, deps(ner), signal());
    assert.deepEqual(marks(r).filter((m) => m.startsWith('ADDRESS')), ['ADDRESS_1:false'], 'the street is no person\'s by a date read across its number');
    assert.ok(marks(r).some((m) => m.startsWith('DOB') && m.endsWith(':true')));
});

/** A reading of a category over [start, end), its every read of `start` or `end` counted in `reads`. */
function counted(start: number, end: number, category: Reading, reads: { n: number }) {
    return { get start() { reads.n += 1; return start; }, get end() { reads.n += 1; return end; }, category };
}

test('@lesson a span asks the personal readings two bounds, never each of them: the readings\' starts and ends it reads, counted on the readings, and its array work, at N and at 2N', async () => {
    // N ages, none over a span's value: every span asks, and none is found. Asked of each personal reading, the spans of a list of N
    // identifiers, each holding an age, read N times N of them -- on the readings' getters, or, where a scan reads a copy of their bounds,
    // which the getters never see, in the call's array work.
    const shape = (n: number) => {
        const r = { n: 0 };
        const readings = Array.from({ length: n }, (_, i) => counted(10 * i, 10 * i + 2, 'age', r));
        const spans = Array.from({ length: n }, (_, i) => ({ start: 10 * i + 4, end: 10 * i + 8 }));
        const ask = () => {
            const over = personalOver(spans, readings);
            let found = 0;
            for (let i = 0; i < n; i++) if (over(i)) found += 1;
            return found;
        };
        return { r, ask };
    };
    const reads = (n: number): number => {
        const { r, ask } = shape(n);
        assert.equal(ask(), 0);
        return r.n;
    };
    const work = (n: number): Promise<number> => {
        const { ask } = shape(n);
        return arrayWork(ask);
    };
    const readRatio = reads(800) / reads(400);
    assert.ok(readRatio < 3, `${readRatio}: a linear read doubles, n log n a little more, a square quadruples`);
    const workRatio = (await work(800)) / (await work(400));
    assert.ok(workRatio < 3, `${workRatio}: the array work`);
});

test('a span is a person\'s where a personal reading stands over it or inside it, as asking each reading says, never where one only overlaps it: random readings and spans', () => {
    // Every pair the brute force asks, on random intervals of a short text, so that nesting, ties of starts and ends, and overlaps all occur.
    let seed = 7;
    const next = (k: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
    const categories: Reading[] = ['age', 'dob', 'amount', 'personal_date', 'street'];
    for (let round = 0; round < 300; round++) {
        const readings = Array.from({ length: next(12) }, () => { const start = next(40); return { start, end: start + 1 + next(12), category: categories[next(categories.length)] as Reading }; });
        const spans = Array.from({ length: 1 + next(12) }, () => { const start = next(40); return { start, end: start + 1 + next(12) }; });
        const personal = readings.filter((r) => r.category === 'age' || r.category === 'dob' || r.category === 'personal_date');
        const over = personalOver(spans, readings);
        spans.forEach((span, i) => {
            const asked = personal.some((r) => (r.start <= span.start && span.end <= r.end) || (span.start <= r.start && r.end <= span.end));
            assert.equal(over(i), asked, JSON.stringify({ round, span, readings }));
        });
        assert.equal(over(spans.length), false, 'a span past the last is none');
    }
});
