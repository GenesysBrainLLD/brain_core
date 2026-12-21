import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Prng } from '../testing/corpus/prng.ts';
import { assertLinear } from '../testing/cost.ts';
import { SpansInOrder } from './inOrder.ts';

type Kept = { readonly start: number; readonly end: number; readonly id: number };
type Rule = (span: Kept) => (kept: Kept) => boolean;

/** What the amount's rule is, a span kept staying, and the address's, the longer staying. */
const RULES: ReadonlyArray<readonly [string, Rule]> = [
    ['the first stays', () => () => false],
    ['the longer stays', (span) => (kept) => kept.end - kept.start < span.end - span.start],
];

/** The oracle: each span asked of every span kept, those it overlaps taken out, the whole sorted at the end. */
function firstForm(spans: readonly Kept[], rule: Rule): Kept[] {
    const kept: Kept[] = [];
    for (const span of spans) {
        const over = kept.filter((s) => s.start < span.end && span.start < s.end);
        if (!over.every(rule(span))) continue;
        for (const s of over) kept.splice(kept.indexOf(s), 1);
        kept.push(span);
    }
    return kept.sort((a, b) => a.start - b.start);
}

function inOrder(spans: readonly Kept[], rule: Rule): Kept[] {
    const kept = new SpansInOrder<Kept>();
    for (const span of spans) kept.add(span, rule(span));
    return kept.inOrder();
}

test('what is kept is the oracle\'s, byte for byte: passes of spans in the text\'s order, as a pattern gives them, and spans in any order, nested, touching, on one start', () => {
    const prng = new Prng('the spans kept in order against the first form');
    const below = (n: number) => prng.next() % n;
    /** A pass: spans apart, ascending, as a global pattern's matches stand. */
    const pass = (from: number, reach: number, id: { n: number }) => {
        const spans: Kept[] = [];
        for (let at = from + below(reach); at < 400; at += 1 + below(reach)) {
            const end = at + 1 + below(1 + below(40));
            spans.push({ start: at, end, id: id.n++ });
            at = end;
        }
        return spans;
    };
    let compared = 0;
    let longer = 0;
    for (let round = 0; round < 4_000; round++) {
        const id = { n: 0 };
        let spans: Kept[] = [];
        for (let k = 0, passes = 1 + below(9); k < passes; k++) spans.push(...pass(below(20), 1 + below(30), id));
        // A quarter of the rounds in any order, which no pattern of a detector gives and the rule holds all the same.
        if (round % 4 === 0) spans = spans.map((span) => [prng.next(), span] as const).sort((a, b) => a[0] - b[0]).map(([, span]) => span);
        for (const [name, rule] of RULES) {
            const got = inOrder(spans, rule);
            assert.deepEqual(got, firstForm(spans, rule), `${name}: ${JSON.stringify(spans)}`);
            for (let k = 1; k < got.length; k++) assert.ok(got[k - 1]!.end <= got[k]!.start, 'apart, by start');
            compared += 1;
            if (name === 'the longer stays' && got.length !== firstForm(spans, RULES[0]![1]).length) longer += 1;
        }
    }
    assert.ok(compared === 8_000 && longer > 1_000, `the comparison read a span taking another's place: ${longer} of ${compared}`);
});

test('a pass costs what is kept and what it finds: nine passes over spans at every place of a text, each asked of none but its neighbours', () => {
    // Asked of every span kept, as the oracle asks, this is the square of the spans: 16 times at four times their number.
    const passes = (length: number) => {
        const spans: Kept[] = [];
        for (let pass = 0; pass < 9; pass++) for (let at = pass; at + 2 <= length; at += 12) spans.push({ start: at, end: at + 1 + (pass % 2), id: spans.length });
        return spans;
    };
    for (const [name, rule] of RULES) assertLinear(name, (spans: readonly Kept[]) => inOrder(spans, rule), passes, 288_000, Infinity);
});
