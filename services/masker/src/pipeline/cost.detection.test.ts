// What the detection costs on a text of any length: a call's rules hold the masker's one thread, where its deadline's timer
// cannot fire, and they bound no text themselves -- the content's bounds stand before them, at the masking's admission
// (calls/ingestMask.ts, maskWithoutEnvelope), and the lengths here are past those bounds on purpose. Read as the cost helper
// reads a cost (services/masker/src/testing/cost.ts): the ratio alone, under 8 times the cost at a quarter of the length, where
// a linear cost is 4 times and a quadratic one 16, the process's clock and never a machine's speed; so no bound. Each shape
// stands at a length where a square would be unmistakable, a square beside a linear cost showing only past twice the linear part.
// @lesson What this measures: the amount rule on sums, in each of its three passes and on currency codes before their numbers;
// and the whole detection, and mask() past it, on the lines an export writes on one line: names with a legal form, a statement's
// row, sums, city, state and ZIP lines, postcodes and named ZIP codes. A rule's cost can be a square on such lines, one line each,
// where prose reads linear.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectAmounts } from '../detectors/amount.ts';
import { detectAll } from '../detectors/index.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import type { NerPort } from '../ner/port.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { assertLinear, assertLinearAwaited } from '../testing/cost.ts';
import { mask, type MaskDeps } from './mask.ts';

const CONSONANTS = 'bcdfghjklmnprstvwxyz';
const VOWELS = 'aeiou';

/** A distinct word of six letters, its first a capital. */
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

/** A text of at least `length` characters, each piece written for its index. */
const pieces = (piece: (i: number) => string) => (length: number): string => {
    const parts: string[] = [];
    for (let i = 0, n = 0; n < length; i++) {
        const part = piece(i);
        parts.push(part);
        n += part.length;
    }
    return parts.join('');
};

const signal = new AbortController().signal;
const deps = (): MaskDeps => ({
    keys: TEST_KEYS, ner: nerDouble({ names: [] }), windowPlan: WINDOW_PLAN, rootGeneration: 0, random: (n) => new Uint8Array(n).fill(7),
    findNames: (port: NerPort, text: string, s: AbortSignal) => detectWindowed(port, text, WINDOW_PLAN, s),
});

const linear = <T>(label: string, run: (input: T) => unknown, make: (length: number) => T, length: number) => assertLinear(label, run, make, length, Infinity);

test('the amount asks of a sum what stands beside it, in whichever pass it is found: asking every sum found would be the square of a text\'s sums', () => {
    assert.equal(detectAmounts('$1 '.repeat(5)).length, 5, 'each a sum, the control');
    linear('sums written as money', detectAmounts, pieces(() => '$1 '), 72_000);
    linear('codes before their numbers', detectAmounts, pieces((i) => `EUR ${i}.00 `), 288_000);
    linear('rates, the second pass', detectAmounts, pieces(() => '100 a year '), 72_000);
    linear('after money words, the third', detectAmounts, pieces(() => 'Paid out: 250.00 Money in 7.40 '), 72_000);
    linear('the three in turn', detectAmounts, pieces(() => '$1 100 a year fee 1,000.00 '), 72_000);
});

test('the whole of the detection, and mask() past it, on the lines a member\'s export writes', async () => {
    linear('every detector on names and forms', detectAll, pieces((i) => `${word(i)} ${word(i + 3)} Ltd, `), 72_000);
    linear('every detector on a statement on one line', detectAll, pieces((i) => `01 Jan 2024  ${word(i).toUpperCase()} LTD  12.50  1,000.00 `), 72_000);
    linear('every detector on an export of sums', detectAll, pieces(() => '$1 '), 72_000);
    await assertLinearAwaited('mask() on names and forms', (text: string) => mask(text, deps(), signal), pieces((i) => `${word(i)} ${word(i + 3)} Ltd, `), 72_000, Infinity);
    await assertLinearAwaited('mask() on an export', (text: string) => mask(text, deps(), signal), pieces((i) => `${word(i)} Inc;Leeds;`), 72_000, Infinity);
    linear('every detector on city, state and ZIP lines', detectAll, pieces((i) => `${word(i)}, IL ${String(60000 + (i % 30000))} `), 288_000);
    linear('every detector on postcodes and named ZIP codes', detectAll, pieces((i) => `${word(i)} SW1A 1AA zip code is 02108 `), 288_000);
});
