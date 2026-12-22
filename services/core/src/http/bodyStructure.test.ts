// The count of a JSON text's structure on its bytes (services/core/src/http/bodyStructure.ts), against what JSON.parse makes
// of the same text: its depth and its keys exactly, its values exactly but for one more for each empty container; what a
// string holds -- brackets, commas, colons, escaped quotes and backslashes, characters of several bytes -- counting nothing.
// And the budgets of the masked ingest, the exchange and the rotation, each twice the structure of a body counted here, the
// ingest's a page's at its bounds and taken by the route's own reading. Pure: no server, no database.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXCHANGE_BODY_STRUCTURE } from './authenticationExchange.ts';
import { ROTATION_BODY_STRUCTURE } from './rotationRoute.ts';
import { countStructure, structureOver, twice } from './bodyStructure.ts';
import { INGEST_BODY_STRUCTURE, LARGEST_INGEST_BODY, readIngestBody } from './ingestBody.ts';
import { largestIngest } from './testing/largestIngest.ts';

/** A generator the suite seeds, so that a failure names its case. */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1_664_525 + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

/** Text a string may hold that a careless count would read as structure, or as the string's end. */
const AWKWARD = ['', '[', ']', '{', '}', ',', ':', '"', '\\', '\\"', '"\\', '[{"a":1},]', '\u00e9', '\u{1F600}', '\n\t', '\u2028', 'x'];

/** A JSON value, of a shape and a depth the generator draws. */
function value(next: () => number, depth: number): unknown {
    const draw = next();
    if (depth >= 6 || draw < 0.35) {
        const scalar = next();
        if (scalar < 0.35) return AWKWARD[Math.floor(next() * AWKWARD.length)] + AWKWARD[Math.floor(next() * AWKWARD.length)];
        if (scalar < 0.6) return Math.floor(next() * 2e6) - 1e6;
        if (scalar < 0.75) return next() < 0.5;
        if (scalar < 0.85) return null;
        return next() * 1e12;
    }
    const length = Math.floor(next() * 5);
    if (draw < 0.7) return Array.from({ length }, () => value(next, depth + 1));
    return Object.fromEntries(Array.from({ length }, (_, i) => [`${AWKWARD[Math.floor(next() * AWKWARD.length)]}${i}`, value(next, depth + 1)]));
}

/** What a parse makes of a value: its depth, its values, its keys, and its empty containers. */
function made(of: unknown): { depth: number; values: number; keys: number; empty: number } {
    if (of === null || typeof of !== 'object') return { depth: 0, values: 1, keys: 0, empty: 0 };
    const children = Array.isArray(of) ? of : Object.values(of);
    const inner = children.map(made);
    return {
        depth: 1 + Math.max(0, ...inner.map((each) => each.depth)),
        values: 1 + inner.reduce((sum, each) => sum + each.values, 0),
        keys: (Array.isArray(of) ? 0 : children.length) + inner.reduce((sum, each) => sum + each.keys, 0),
        empty: (children.length === 0 ? 1 : 0) + inner.reduce((sum, each) => sum + each.empty, 0),
    };
}

test('the count on a text\'s bytes is what the parse makes of it: the depth and the keys exactly, the values one more for each empty container', () => {
    const next = seeded(17);
    for (let i = 0; i < 4_000; i++) {
        const drawn = value(next, 0);
        const text = JSON.stringify(drawn, null, next() < 0.3 ? 2 : undefined);
        const parsed = made(JSON.parse(text));
        const { count, over } = countStructure(Buffer.from(text, 'utf8'));
        assert.equal(over, null);
        assert.deepEqual(count, { depth: parsed.depth, values: parsed.values + parsed.empty, keys: parsed.keys }, text);
    }
});

test('what a string holds counts nothing: brackets, commas and colons inside one, its escaped quotes and backslashes, its characters of several bytes', () => {
    const cases: Array<[string, { depth: number; values: number; keys: number }]> = [
        ['"[[[[{{{{,,,,::::"', { depth: 0, values: 1, keys: 0 }],
        ['["\\"[[[", "\\\\", "\\\\\\"]]]"]', { depth: 1, values: 4, keys: 0 }],
        ['{"a\\":{":"},:[","\\\\":"\\\\\\\\\\""}', { depth: 1, values: 3, keys: 2 }],
        ['["\u00e9\u{1F600}[{", "\u2028,:"]', { depth: 1, values: 3, keys: 0 }],
        ['  [ 1 , [ 2 , { "x" : [ ] } ] ]  ', { depth: 4, values: 7, keys: 1 }],
    ];
    for (const [text, expected] of cases) {
        JSON.parse(text);
        assert.deepEqual(countStructure(Buffer.from(text, 'utf8')).count, expected, text);
    }
});

test('the count stops at the first bound a text passes, and a prefix never counts more than the whole', () => {
    const deep = Buffer.from(`${'['.repeat(5_000_000)}0${']'.repeat(5_000_000)}`);
    const budget = { depth: 8, values: 100, keys: 10 };
    const { count, over } = countStructure(deep, budget);
    assert.equal(over, 'depth');
    assert.deepEqual(count, { depth: 9, values: 10, keys: 0 }, 'stopped at the ninth bracket');
    assert.equal(structureOver(Buffer.from(`[${'0,'.repeat(200)}0]`), budget), 'values');
    assert.equal(structureOver(Buffer.from(`{${Array.from({ length: 11 }, (_, i) => `"k${i}":0`).join(',')}}`), budget), 'keys');
    assert.equal(structureOver(Buffer.from('[[[[[[[[0]]]]]]]]'), budget), null, 'eight deep, at the bound');
    // A text the parse refuses, cut anywhere: each prefix counts no more than the whole.
    const text = Buffer.from('{"a":[1,{"b":"[,:"},[[2]]],"c":{"d":[3,4]}}');
    const whole = countStructure(text).count;
    for (let end = 0; end <= text.length; end++) {
        const prefix = countStructure(text.subarray(0, end)).count;
        assert.ok(prefix.depth <= whole.depth && prefix.values <= whole.values && prefix.keys <= whole.keys, `prefix of ${end} bytes`);
    }
});

test('an ingest\'s budget is twice a page\'s at its bounds: each list of its source at its own, what was sealed at its own, taken by the route\'s reading and within the budget', () => {
    const largest = largestIngest();
    const read = readIngestBody(largest);
    assert.ok(read.ok, JSON.stringify(read.ok ? null : read.answer.body));
    const bytes = Buffer.from(JSON.stringify(largest));
    assert.deepEqual(countStructure(bytes).count, LARGEST_INGEST_BODY);
    assert.deepEqual(INGEST_BODY_STRUCTURE, twice(LARGEST_INGEST_BODY));
    assert.equal(structureOver(bytes, INGEST_BODY_STRUCTURE), null);
});

test('the exchange\'s budget is twice its largest valid shape\'s, the rotation\'s its one\'s', () => {
    const key = { kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) };
    const exchange = Buffer.from(JSON.stringify({ providerToken: 'x'.repeat(4_096), clientKey: key, nonceSalt: 's'.repeat(22), proof: 'p'.repeat(400), closeCompromise: true, use: 'admin' }));
    assert.deepEqual(countStructure(exchange).count, { depth: 2, values: 11, keys: 10 });
    assert.deepEqual(EXCHANGE_BODY_STRUCTURE, twice({ depth: 2, values: 11, keys: 10 }));
    const rotation = Buffer.from(JSON.stringify({ newClientKey: key, oldKeyProof: 'p'.repeat(600), newKeyProof: 'p'.repeat(600) }));
    assert.deepEqual(countStructure(rotation).count, { depth: 2, values: 8, keys: 7 });
    assert.deepEqual(ROTATION_BODY_STRUCTURE, twice({ depth: 2, values: 8, keys: 7 }));
});
