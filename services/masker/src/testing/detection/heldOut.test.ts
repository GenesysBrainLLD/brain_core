// The held-out part of the detection set (tools/gold/sets.ts), closed: read here alone, apart from dev's lessons (detection.test.ts) and the
// gold set's (../gold/gold.test.ts), so that where its reading is denied -- its mode, a sandbox's rule -- or the tree leaves it out, as the
// public snapshot does, this suite's lessons are skipped, saying so, and no suite fails for it. Its lessons are dev's, each of the held-out
// part, and the values read as data that stand in it, which a private dataset holds (../privateTexts.json). Where it is read, as on the
// private repository's CI runner, each runs.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DETECTION_FORMS, goldSet } from '../../../../../tools/gold/sets.ts';
import { checkCases, checkPinned, readSet, type GoldCase, type ShapeName } from '../gold/gold.ts';
import { privateTexts } from '../privateTexts.ts';
import { closedRead } from './closedRead.ts';

/**
 * The digest of the held-out part's cases, every byte of them: their texts, their entities -- the values read as data among
 * them -- and their controls. A change to any is a change of this line.
 */
const HELD_OUT_SHA256 = '912af426d503c7f46dfd4967e3e4b3b6fede11cbf6df13c16962347d2694f3d7';

/** The held-out part, read; where its reading is denied or the tree leaves it out, null, the lesson skipped with why (closedRead.ts). */
const heldOut = (t: TestContext): ReturnType<typeof readSet> | null => closedRead(t, () => readSet(goldSet('detection-held-out')));

test('the held-out part is well formed, its cases of the five forms, and no id or text stands twice, in it or in it and dev', (t) => {
    const read = heldOut(t);
    if (read === null) return;
    assert.deepEqual(checkCases(read.raw, DETECTION_FORMS), []);
    const both = [...(read.raw as GoldCase[]), ...(readSet(goldSet('detection-dev')).raw as GoldCase[])];
    assert.equal(new Set(both.map((c) => c.id)).size, both.length);
    assert.equal(new Set(both.map((c) => c.text)).size, both.length, 'no text stands twice, in a part or across them');
});

test('the held-out part is pinned whole, its spans over no entity too, and every residue has its reason', (t) => {
    const read = heldOut(t);
    if (read === null) return;
    assert.deepEqual(checkPinned(read.raw as GoldCase[], read.pinnedRaw, false, true), []);
});

test('every form in the held-out part, as many negative cases as positive ones, the id saying which', (t) => {
    const read = heldOut(t);
    if (read === null) return;
    const cases = read.raw as GoldCase[];
    for (const form of DETECTION_FORMS) {
        const of = cases.filter((c) => c.form === form);
        const positive = of.filter((c) => c.id.startsWith(`${form}-pos-`));
        const negative = of.filter((c) => c.id.startsWith(`${form}-neg-`));
        assert.equal(positive.length + negative.length, of.length, `${form}: an id says neither`);
        assert.ok(positive.length > 0 && Math.abs(positive.length - negative.length) <= Math.max(1, Math.floor(positive.length / 10)),
            `${form}: ${positive.length} positive, ${negative.length} negative`);
        assert.ok(positive.every((c) => c.entities.length > 0) && negative.every((c) => c.controls.length > 0), form);
    }
});

test('the held-out part holds the layouts the classes were written in: a line break of each kind, a blank line, a tab, both digit systems', (t) => {
    const read = heldOut(t);
    if (read === null) return;
    const layouts: readonly ShapeName[] = ['crlf', 'blank-line', 'tab', 'line-separator', 'paragraph-separator', 'arabic-indic-digit', 'fullwidth-digit'];
    for (const shape of layouts) assert.ok((read.raw as GoldCase[]).some((c) => c.shapes.includes(shape) && c.entities.length > 0), shape);
});

test('the held-out part is the bytes committed, its digest pinned: every case, its text, its entities and its controls', (t) => {
    const read = heldOut(t);
    if (read === null) return;
    assert.equal(createHash('sha256').update(read.casesBytes).digest('hex'), HELD_OUT_SHA256);
});

/** Each value read as data that stands in the held-out part: an entity of its case, its type the given one, no control over it. */
function dataOf(cases: readonly GoldCase[], rows: ReadonlyArray<readonly [string, string, string, string]>): void {
    for (const [, id, surface, type] of rows) {
        const c = cases.find((x) => x.id === id);
        assert.ok(c !== undefined, id);
        const e = c.entities.find((x) => x.surface === surface);
        assert.ok(e !== undefined && e.type === type, `${id}: ${surface} is an entity of type ${type}`);
        assert.ok(!c.controls.some((k) => k.start < e.end && e.start < k.end), `${id}: no control over ${surface}`);
    }
}

test('@lesson the values read as data are entities of their cases in the held-out part: each a datum, its type its category\'s tag type, no control over it', (t) => {
    // The held-out part's eight, which a private dataset holds; the gold set's and dev's: ../gold/gold.test.ts.
    const read = heldOut(t);
    if (read === null) return;
    const DATA = closedRead(t, () => privateTexts().heldOut.data);
    if (DATA === null) return;
    dataOf(read.raw as GoldCase[], DATA);
    assert.equal(DATA.length, 8);
});

test('@lesson the values a blind reading called data are entities of their cases in the held-out part, as the first values are', (t) => {
    // The held-out part's, which a private dataset holds; the gold set's and dev's: ../gold/gold.test.ts.
    const read = heldOut(t);
    if (read === null) return;
    const DATA = closedRead(t, () => privateTexts().heldOut.blind);
    if (DATA === null) return;
    dataOf(read.raw as GoldCase[], DATA);
    assert.equal(DATA.length, 3);
});
