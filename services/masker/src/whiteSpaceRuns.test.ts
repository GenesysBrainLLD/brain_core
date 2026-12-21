// A run of white space read in a time the text's length bounds: a name's canonical (tags/normalize.ts, canonicalName, step 2) and the
// acronym a bracket sets at a name's end (pipeline/propagation.ts, definedAcronym), each on a run of 200,000 characters between two words.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { definedAcronym } from './pipeline/propagation.ts';
import { canonicalName } from './tags/normalize.ts';

/** Every white-space character, as the canonical's `\s` reads it: a line's end among them. */
const WHITE = Array.from({ length: 0x10000 }, (_, c) => String.fromCharCode(c)).filter((c) => /\s/u.test(c));
/** A run of 200,000 of them, each in turn. */
const RUN = Array.from({ length: 200_000 }, (_, i) => WHITE[i % WHITE.length]).join('');
/** What a run read once from each of its places would take is seconds; read once, a millisecond. */
const BOUND_MS = 1_000;

// @lesson -- red with step 2 trimmed by a run anchored at the end and tried from every place (/\s+$/): a word past such a run read it again
// from each of its characters, 30,000 spaces 310 ms, a question of 20,000 units seconds on the question's path.
test('@lesson a canonical of two words across 200,000 white-space characters, line ends among them, is the two words and one space, within its bound', () => {
    const started = performance.now();
    assert.equal(canonicalName(`Wendeline${RUN}Okkerby`, 'PERSON'), 'wendeline okkerby');
    assert.ok(performance.now() - started < BOUND_MS, `${Math.round(performance.now() - started)} ms`);
});

test('every white-space character is taken off a canonical\'s two ends and is one space between its words', () => {
    assert.ok(WHITE.includes('\n') && WHITE.includes(' ') && WHITE.includes('　'), 'the control: line ends and wide spaces among them');
    for (const c of WHITE) assert.equal(canonicalName(`${c}${c}Wendeline${c}${c}Okkerby${c}`, 'PERSON'), 'wendeline okkerby', JSON.stringify(c));
});

// @lesson -- red with the bracket at a name's end read from every place, a run of white space before it (/\s*\(...\)\s*$/): each of the
// run's characters read it again, 30,000 spaces 400 ms.
test('@lesson the acronym a bracket sets at the end of a name holding 200,000 white-space characters is found, within its bound', () => {
    const text = `Kestrel${RUN}Northfield (KN)`;
    const started = performance.now();
    assert.deepEqual(definedAcronym(text, { start: 0, end: text.length }), { start: text.length - 3, end: text.length - 1 });
    assert.ok(performance.now() - started < BOUND_MS, `${Math.round(performance.now() - started)} ms`);
});

// @lesson -- red with a run inside the bracket split between two quantifiers (`\(\s*["“‘'«]?\s*`, `\s*["”’'»]?\s*\)`): every split of the
// run is tried, 20,000 spaces after "(" 321 ms.
test('@lesson an acronym\'s bracket holding 200,000 white-space characters is read within its bound: before the acronym and after it, before a word of no acronym, and with no closing bracket', () => {
    const name = 'Kestrel Northfield ';
    for (const [text, at] of [[`${name}(${RUN}KN${RUN})`, name.length + 1 + RUN.length], [`${name}(${RUN}x)`, null], [`${name}(KN${RUN}`, null]] as const) {
        const started = performance.now();
        assert.deepEqual(definedAcronym(text, { start: 0, end: text.length }), at === null ? undefined : { start: at, end: at + 2 }, text.slice(0, 24));
        assert.ok(performance.now() - started < BOUND_MS, `${Math.round(performance.now() - started)} ms`);
    }
});
