// The double refuses what the real model refuses and fails as it fails (the double's header says what each
// behaviour mirrors): a suite on a double that read a text the model would refuse would prove nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NER_MODEL } from '../model.ts';
import { NerRefused, NerTimedOut, NerUnavailable } from '../port.ts';
import { nerDouble } from './nerDouble.ts';

const never = new AbortController().signal;
const alice = { surface: 'Alice Walker', category: 'person' as const };

test('a text longer than maxChars is refused, never read short: the name before the limit is not given either', async () => {
    const double = nerDouble({ names: [alice] });
    assert.equal(double.maxChars, NER_MODEL.limits.maxChars, 'the runtime\'s limit by default');
    const long = `Alice Walker ${'x'.repeat(double.maxChars)}`;
    await assert.rejects(double.detect([long], never), NerRefused);
    await assert.rejects(double.detect(['Alice Walker paid.', long], never), NerRefused, 'a refusal holds for the whole call');
    const fits = `Alice Walker ${'x'.repeat(double.maxChars - 'Alice Walker '.length)}`;
    assert.equal(fits.length, double.maxChars);
    assert.deepEqual((await double.detect([fits], never))[0].map((s) => [s.start, s.end]), [[0, 12]], 'at the limit, read whole');
});

test('a lone surrogate is refused, a surrogate pair is read, and offsets are UTF-16 code units', async () => {
    const double = nerDouble({ names: [alice] });
    for (const lone of [String.fromCharCode(0xd800), String.fromCharCode(0xdc00), `${String.fromCharCode(0xdbff)}x`]) {
        await assert.rejects(double.detect([`Alice Walker ${lone}`], never), NerRefused);
    }
    const emoji = String.fromCodePoint(0x1f600);
    const [spans] = await double.detect([`${emoji} Alice Walker`], never);
    assert.deepEqual(spans.map((s) => [s.start, s.end]), [[3, 15]], 'after one emoji, three units in');
});

test('offsets are the text\'s after a letter whose lowercase is longer: the real model\'s spans on three texts', async () => {
    // @lesson -- the double gives the text's offsets, not its lowercase's: "İ" (U+0130) lowercases into two units, so after it an
    // index of the lowercase is one unit past the text's, and the word check would read a name's own first letter as the letter
    // before it. Each pair is the real model's: on "İ met Alice Walker." it gives PERSON [6, 18]; the other two texts are controls.
    const double = nerDouble({ names: [alice] });
    const measured: ReadonlyArray<readonly [string, readonly [number, number]]> = [
        [`${String.fromCodePoint(0x130)} met Alice Walker.`, [6, 18]],
        ['I met Alice Walker.', [6, 18]],
        [`${String.fromCodePoint(0x1f600)} met Alice Walker.`, [7, 19]],
    ];
    for (const [text, real] of measured) {
        const [spans] = await double.detect([text], never);
        assert.deepEqual(spans.map((s) => [s.start, s.end, s.type]), [[...real, 'PERSON']], JSON.stringify(text));
        assert.equal(text.slice(real[0], real[1]), 'Alice Walker');
    }
});

test('two names after several letters whose lowercase is longer, each at its offsets; a surface that expands is found too', async () => {
    const dotted = String.fromCodePoint(0x130);
    const double = nerDouble({ names: [alice, { surface: 'Bob Stone', category: 'person' }, { surface: `${dotted}zmir`, category: 'city' }] });
    const text = `${dotted}${dotted}: Alice Walker and ${dotted} Bob Stone met in ${dotted}zmir today.`;
    const [spans] = await double.detect([text], never);
    assert.deepEqual(spans.map((s) => text.slice(s.start, s.end)), ['Alice Walker', 'Bob Stone', `${dotted}zmir`]);
    assert.deepEqual(spans.map((s) => [s.start, s.end]), [[4, 16], [23, 32], [40, 45]]);
    // Half of a letter's lowercase is no match: "i" is inside the lowercase of "İ", never a name of the text.
    const [half] = await nerDouble({ names: [{ surface: 'i', category: 'person' }] }).detect([`${dotted} met.`], never);
    assert.deepEqual(half, []);
});

test('every occurrence of a surface by default, in any case and as a whole word; the first only when asked', async () => {
    const text = 'Alice Walker met Bob. alice walker left. ALICE WALKER paid. Alice Walkers is another word.';
    const every = (await nerDouble({ names: [alice] }).detect([text], never))[0];
    assert.deepEqual(every.map((s) => text.slice(s.start, s.end)), ['Alice Walker', 'alice walker', 'ALICE WALKER']);
    const first = (await nerDouble({ names: [alice], occurrences: 'first' }).detect([text], never))[0];
    assert.deepEqual(first.map((s) => s.start), [0]);
    const nested = (await nerDouble({ names: [{ surface: 'Alice', category: 'person' }, alice] }).detect(['Alice Walker and Alice'], never))[0];
    assert.deepEqual(nested.map((s) => [s.start, s.end]), [[0, 12], [17, 22]], 'the longer surface first, the shorter elsewhere');
});

test('an aborted call rejects with NerTimedOut, at the abort, also when the double hangs; unavailable rejects every call', async () => {
    const aborted = AbortSignal.abort();
    await assert.rejects(nerDouble({ names: [alice] }).detect(['Alice Walker'], aborted), NerTimedOut);
    const stop = new AbortController();
    const hanging = nerDouble({ fail: 'hang' }).detect(['acme'], stop.signal);
    let settled = false;
    hanging.catch(() => {}).finally(() => { settled = true; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(settled, false, 'nothing before the abort');
    stop.abort();
    await assert.rejects(hanging, NerTimedOut);
    const down = nerDouble({ fail: 'unavailable', names: [alice] });
    await assert.rejects(down.detect(['Alice Walker'], never), NerUnavailable);
    assert.deepEqual(await nerDouble().detect([], never), [], 'nothing asked, nothing answered');
});

test('each span carries its reading and that reading\'s tag type; every reading of one stretch when asked, as the runtime gives them', async () => {
    const names = [{ surface: 'Jordan', category: 'person' as const }, { surface: 'Jordan', category: 'country' as const, score: 0.8 }, { surface: '£1,240', category: 'amount' as const }];
    const text = 'Jordan paid £1,240.';
    // By default one span per stretch, as a test means the surfaces it gives: the first given of one length.
    assert.deepEqual((await nerDouble({ names }).detect([text], never))[0], [
        { start: 0, end: 6, type: 'PERSON', category: 'person', score: 0.99 }, { start: 12, end: 18, type: 'AMOUNT', category: 'amount', score: 0.99 }]);
    assert.deepEqual((await nerDouble({ names, overlapping: true }).detect([text], never))[0], [
        { start: 0, end: 6, type: 'PERSON', category: 'person', score: 0.99 }, { start: 0, end: 6, type: 'LOCATION', category: 'country', score: 0.8 },
        { start: 12, end: 18, type: 'AMOUNT', category: 'amount', score: 0.99 }]);
    // One reading over one stretch once, every reading or not.
    const twice = [{ surface: 'Jordan', category: 'person' as const }, { surface: 'Jordan', category: 'person' as const }];
    assert.equal((await nerDouble({ names: twice, overlapping: true }).detect([text], never))[0]!.length, 1);
});

test('@lesson the double refuses a reading under its reading\'s threshold, as the adapter refuses the runtime\'s answer that holds one', async () => {
    // A date of birth at 0.85 is under its label's 0.9: the runtime never gives it and the adapter refuses an answer that holds it
    // (ner/adapter.ts), so a double that gave it would let a lesson hold what the product never meets.
    const text = 'She was born on 14 March 1985.';
    const at = (score: number) => nerDouble({ names: [{ surface: '14 March 1985', category: 'dob', score }] }).detect([text], never);
    await assert.rejects(at(0.85), NerUnavailable, 'under the threshold');
    await assert.rejects(nerDouble({ names: [{ surface: '14 March 1985', category: 'dob', score: 0.9 }, { surface: 'Leeds', category: 'city', score: 0.1 }] }).detect([text, 'Leeds'], never),
        NerUnavailable, 'one reading under its threshold, in one text, refuses the whole call, as one answer of the runtime');
    // Past 1 it is refused too, as the adapter refuses it.
    await assert.rejects(at(1.5), NerUnavailable, 'past 1');
    // At the threshold and past it, up to 1, the reading is read; a reading the text does not hold is no answer, whatever its score.
    assert.deepEqual((await at(0.9))[0]!.map((s) => [s.category, s.score]), [['dob', 0.9]]);
    assert.deepEqual(await nerDouble({ names: [{ surface: 'Nowhere', category: 'dob', score: 0.1 }] }).detect([text], never), [[]]);
});

test('the double is deterministic: the same call, the same answer', async () => {
    const double = nerDouble({ names: [alice, { surface: 'Acme Inc', category: 'organization', score: 0.7 }] });
    const text = 'Acme Inc hired Alice Walker; Alice Walker thanked Acme Inc.';
    assert.deepEqual(await double.detect([text, text], never), await double.detect([text, text], never));
});
