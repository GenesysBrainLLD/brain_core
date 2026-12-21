import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CANONICAL_BYTES } from '../codec/content.ts';
import { utf8Length } from './largeValue.ts';

test('the bound is of bytes of UTF-8, not of characters: 342 euro signs are 1,026 bytes, past it, and 341 are 1,023', () => {
    const euro = String.fromCodePoint(0x20ac);
    assert.equal(CANONICAL_BYTES, 1024);
    assert.deepEqual([utf8Length(euro), utf8Length(euro.repeat(342)), utf8Length(euro.repeat(341))], [3, 1026, 1023]);
});
