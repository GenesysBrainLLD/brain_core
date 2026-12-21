// An envelope's plaintext (envelopePlaintext.ts): the content padded to its class, its length inside, which the clients write and the
// masker's opener reads; and the bytes a compact envelope of a class takes at its most, what a sealed route's bound holds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENVELOPE_LENGTH_BYTES, envelopeClass, envelopeContentOf, envelopePlaintext } from './envelopePlaintext.ts';
import { ENVELOPE_PROTECTED_MAX_CHARACTERS, envelopeBytesOf } from './gbenv.ts';

const bytesOf = (length: number, fill = 0x61): Uint8Array => new Uint8Array(length).fill(fill);

test('@lesson a content\'s class is the least power of two that holds it: two contents within one class seal to one length, a byte past it to twice its room', () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 64, 65, 128, 129, 2 ** 20, 2 ** 20 + 1].map(envelopeClass), [1, 1, 2, 4, 4, 8, 64, 128, 128, 256, 2 ** 20, 2 ** 21]);
    assert.deepEqual([65, 100, 128].map((n) => envelopePlaintext(bytesOf(n)).length), [132, 132, 132], 'one class, one length');
    assert.equal(envelopePlaintext(bytesOf(129)).length, 260, 'the next class');
    assert.deepEqual([...envelopePlaintext(Uint8Array.of(7, 8, 9))], [0, 0, 0, 3, 7, 8, 9, 0], 'its length, big-endian, the content, zeros to its class');
    for (const bad of [-1, 1.5, 2 ** 32, Number.NaN]) assert.throws(() => envelopeClass(bad), RangeError, String(bad));
});

test('@lesson the opener reads back every content as it was sealed, whatever its length within its class', () => {
    for (let n = 0; n <= 300; n++) {
        const content = bytesOf(n, (n % 255) + 1);
        assert.deepEqual(envelopeContentOf(envelopePlaintext(content)), content, `${n} bytes`);
    }
    const large = bytesOf(70_000, 0x7a);
    assert.deepEqual(envelopeContentOf(envelopePlaintext(large)), large);
});

test('@lesson a plaintext no client seals is refused, null: too short for its length, a length past its room, a room past its content\'s class or of none, a byte past the content not zero', () => {
    const honest = envelopePlaintext(Uint8Array.of(7, 8, 9));
    assert.deepEqual(envelopeContentOf(honest), Uint8Array.of(7, 8, 9), 'the control');
    const changed = (at: number, value: number) => {
        const out = honest.slice();
        out[at] = value;
        return out;
    };
    const framed = (length: number, room: readonly number[]) => Uint8Array.of(0, 0, 0, length, ...room);
    assert.equal(envelopeContentOf(Uint8Array.of(0, 0, 3)), null, 'shorter than its length');
    assert.equal(envelopeContentOf(framed(5, [7, 8, 9, 0])), null, 'a length past its room');
    assert.equal(envelopeContentOf(framed(3, [7, 8, 9, 0, 0, 0, 0, 0])), null, 'a room twice its content\'s class');
    assert.equal(envelopeContentOf(framed(3, [7, 8, 9])), null, 'a room of no class: no padding');
    assert.equal(envelopeContentOf(framed(3, [7, 8, 9, 0, 0])), null, 'a room of no power of two');
    assert.equal(envelopeContentOf(changed(ENVELOPE_LENGTH_BYTES + 3, 1)), null, 'a byte past the content');
    assert.deepEqual(envelopeContentOf(Uint8Array.of(0, 0, 0, 1, 7)), Uint8Array.of(7), 'a content of one byte, its class one: no padding');
    const wide = envelopePlaintext(bytesOf(70_000));
    wide[wide.length - 1] = 1;
    assert.equal(envelopeContentOf(wide), null, 'its last byte');
});

test('@lesson the opener reads every byte of the room, whatever the content\'s length within it: its work is its class\'s', () => {
    const reads = (length: number): number => {
        let read = 0;
        const plaintext = envelopePlaintext(bytesOf(length));
        const counted = new Proxy(plaintext, {
            get(target, key) {
                if (typeof key === 'string' && /^\d+$/.test(key)) read += 1;
                const value = Reflect.get(target, key, target) as unknown;
                return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
            },
        });
        assert.ok(envelopeContentOf(counted) !== null, `${length} bytes`);
        return read;
    };
    assert.deepEqual([65, 66, 100, 127, 128].map(reads), [128, 128, 128, 128, 128], 'the room of 128, every length within it');
    assert.equal(reads(129), 256, 'the next class, its room');
});

test('@lesson the most bytes a compact envelope of a class takes: its protected segment at its most, the base64url of its IV, its padded plaintext and its tag, four dots', () => {
    assert.equal(envelopeBytesOf(1), ENVELOPE_PROTECTED_MAX_CHARACTERS + 4 + 16 + Math.ceil((4 + 1) * 4 / 3) + 22);
    assert.equal(envelopeBytesOf(2 ** 18), 21_848 + 4 + 16 + 349_531 + 22);
});
