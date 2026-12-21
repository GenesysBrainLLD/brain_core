// The bound on a JSON text's structure, counted on its bytes: its depth and its containers, the brackets inside a string no structure of its, an escape read as one; a text at the bound passes and one past it does
// not. What a text that is no JSON comes to is its parse's to say.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { structureWithin } from './structure.ts';

const within = (text: string, depth: number, containers: number) => structureWithin(Buffer.from(text, 'utf8'), depth, containers);

test('the depth and the containers, each at its bound and past it', () => {
    assert.equal(within('[[[]]]', 3, 10), true);
    assert.equal(within('[[[]]]', 2, 10), false);
    assert.equal(within('{"a":{"b":[1,2]}}', 3, 10), true);
    assert.equal(within('{"a":{"b":[1,2]}}', 2, 10), false);
    assert.equal(within('[[],[],[]]', 2, 4), true);
    assert.equal(within('[[],[],[]]', 2, 3), false);
    assert.equal(within('1', 0, 0), true);
    assert.equal(within('{"a":1}', 0, 0), false);
});

test('what stands in a string is its words: brackets, an escaped quote, a backslash before the quote that ends it', () => {
    assert.equal(within('"[[[[{{{{"', 0, 0), true);
    assert.equal(within('{"a":"[[[[{{{{"}', 1, 1), true);
    assert.equal(within(String.raw`{"a":"\"[[["}`, 1, 1), true);
    assert.equal(within(String.raw`{"a":"\\"}`, 1, 1), true);
    // The string ended, a list counts again: a quote escaped did not end it, a backslash escaped did not escape it.
    assert.equal(within(String.raw`{"a":"\\","b":[]}`, 1, 1), false);
    assert.equal(within(String.raw`{"a":"\\","b":[]}`, 2, 2), true);
});
