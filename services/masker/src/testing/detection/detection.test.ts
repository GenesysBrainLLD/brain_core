// The detection set held well formed without the model: its two parts, dev and held-out (tools/gold/sets.ts), each a set the gold set's
// runner reads (services/masker/src/testing/gold/), their cases and their pinned outcomes; the real model's run is the runner's, in CI
// (services/masker/src/testing/gold/run.ts), part after part. Its texts are written apart from the code, in five classes of value the
// masker can leave in clear, each with as many negative cases as positive ones, the id saying which (`<form>-pos-`, `<form>-neg-`). Dev
// is read and tuned on here; the held-out part is read apart (heldOut.test.ts), closed where its reading is denied, its bytes pinned
// there, so that a change to them is a change of that suite made in the open. Each case pins the types of its spans over no entity too:
// a new span over no entity is a change of its case here, where the gold set does not see one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DETECTION_FORMS, goldSet } from '../../../../../tools/gold/sets.ts';
import { checkCases, checkPinned, readSet, type GoldCase, type ShapeName } from '../gold/gold.ts';

/** The part read here, dev; the held-out part, closed, is read apart (heldOut.test.ts), so that where its reading is denied no suite fails. */
const PARTS = ['detection-dev'] as const;
const read = Object.fromEntries(PARTS.map((name) => [name, readSet(goldSet(name))]));
const cases = (name: (typeof PARTS)[number]) => read[name]!.raw as GoldCase[];


test('each part is well formed, its cases of the five forms, and no id stands twice', () => {
    for (const name of PARTS) assert.deepEqual(checkCases(read[name]!.raw, DETECTION_FORMS), [], name);
    const ids = PARTS.flatMap((name) => cases(name).map((c) => c.id));
    assert.equal(new Set(ids).size, ids.length);
    const texts = PARTS.flatMap((name) => cases(name).map((c) => c.text));
    assert.equal(new Set(texts).size, texts.length, 'no text stands twice in a part; across the two parts: heldOut.test.ts');
});

test('each part is pinned whole, its spans over no entity too, and every residue has its reason', () => {
    for (const name of PARTS) assert.deepEqual(checkPinned(cases(name), read[name]!.pinnedRaw, false, true), [], name);
});

test('every form in each part, as many negative cases as positive ones, the id saying which', () => {
    for (const name of PARTS) {
        for (const form of DETECTION_FORMS) {
            const of = cases(name).filter((c) => c.form === form);
            const positive = of.filter((c) => c.id.startsWith(`${form}-pos-`));
            const negative = of.filter((c) => c.id.startsWith(`${form}-neg-`));
            assert.equal(positive.length + negative.length, of.length, `${name} ${form}: an id says neither`);
            assert.ok(positive.length > 0 && Math.abs(positive.length - negative.length) <= Math.max(1, Math.floor(positive.length / 10)),
                `${name} ${form}: ${positive.length} positive, ${negative.length} negative`);
            assert.ok(positive.every((c) => c.entities.length > 0) && negative.every((c) => c.controls.length > 0), `${name} ${form}`);
        }
    }
});

test('each part holds the layouts the classes were written in: a line break of each kind, a blank line, a tab, both digit systems', () => {
    const layouts: readonly ShapeName[] = ['crlf', 'blank-line', 'tab', 'line-separator', 'paragraph-separator', 'arabic-indic-digit', 'fullwidth-digit'];
    for (const name of PARTS) {
        for (const shape of layouts) assert.ok(cases(name).some((c) => c.shapes.includes(shape) && c.entities.length > 0), `${name}: ${shape}`);
    }
});
