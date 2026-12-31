// A fact's id (calls/facts.ts, mintFactId): the masker's CSPRNG's sixteen bytes alone, in lowercase hex, its first bit set so that the
// id is of the core's reserved form (packages/masker-wire, RESERVED_MEMORY_ID), which no client's memory id is; nothing else read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESERVED_MEMORY_ID } from '../../../../packages/masker-wire/src/index.ts';
import { factMark, mintFactId } from './facts.ts';

// @lesson -- red with a fact's id read off anything but its draw (facts.ts, mintFactId): a byte of the draw left out, the first byte's
// bits but the reserved one lost, a draw of another length, or another spelling of the bytes.
test('@lesson a fact\'s id is its draw\'s sixteen bytes in lowercase hex, the first byte\'s top bit set and every other bit the draw\'s', () => {
    for (const first of [0x00, 0x01, 0x7f, 0x80, 0xfe, 0xff]) {
        const drawn = Uint8Array.from({ length: 16 }, (_, i) => (i === 0 ? first : (i * 37 + first) & 0xff));
        const asked: number[] = [];
        const id = mintFactId((n) => { asked.push(n); return Uint8Array.from(drawn); });
        assert.deepEqual(asked, [16], 'one draw of sixteen bytes');
        assert.equal(id, Buffer.from([first | 0x80, ...drawn.subarray(1)]).toString('hex'), `the draw's bytes, first ${first}`);
        assert.match(id, RESERVED_MEMORY_ID);
    }
    // Two draws that differ in one bit of any byte, the reserved one aside, give two ids.
    const base = new Uint8Array(16);
    const ids = new Set([mintFactId(() => Uint8Array.from(base))]);
    for (let byte = 0; byte < 16; byte++) {
        for (let bit = 0; bit < 8; bit++) {
            if (byte === 0 && bit === 7) continue;
            const other = Uint8Array.from(base);
            other[byte] = 1 << bit;
            ids.add(mintFactId(() => other));
        }
    }
    assert.equal(ids.size, 1 + 16 * 8 - 1, 'each bit of the draw its own id');
});

// @lesson -- red with a fact's mark taken of anything but its words within its request (facts.ts, factMark): two completions of a turn that
// wrote one fact in the same words told apart, its value masked anew each time; or two requests' same words, or two words, told alike. Red too with a
// name's tag read by its type: one fact, told once by each of two rows' tags of a name, is kept twice.
test('@lesson a fact\'s mark: one for the same words within one request, another for other words or another request, 32 hexadecimal digits, of no word', () => {
    const idem = new Uint8Array(32).fill(7);
    const mark = factMark(idem, 'mid-1', 'The rent is [AMOUNT_aaaaaaaaaaaaaaaa_1].');
    assert.match(mark, /^[0-9a-f]{32}$/u);
    assert.equal(factMark(idem, 'mid-1', 'The rent is [AMOUNT_aaaaaaaaaaaaaaaa_1].'), mark, 'the same words, the same request');
    assert.notEqual(factMark(idem, 'mid-2', 'The rent is [AMOUNT_aaaaaaaaaaaaaaaa_1].'), mark, 'another request');
    assert.notEqual(factMark(idem, 'mid-1', 'The rent is [AMOUNT_aaaaaaaaaaaaaaaa_2].'), mark, 'other words');
    assert.notEqual(factMark(new Uint8Array(32).fill(8), 'mid-1', 'The rent is [AMOUNT_aaaaaaaaaaaaaaaa_1].'), mark, 'another key');
    const paid = (payer: string) => factMark(idem, 'mid-1', `${payer} pays the rent.`);
    assert.equal(paid('[PERSON_0123456789abcdef]'), paid('[ORGANIZATION_0123456789abcdef]'), 'a name under another of its tags');
    assert.notEqual(paid('[PERSON_0123456789abcdef]'), paid('[PERSON_0123456789abcdee]'), 'another name');
    assert.notEqual(factMark(idem, 'mid-1The rent', ' is [AMOUNT_aaaaaaaaaaaaaaaa_1].'), mark, 'its parts by their lengths');
});
