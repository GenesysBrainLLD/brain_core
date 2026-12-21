// The core's one seal (sealedBytes.ts), with no server: what it seals opens byte for byte under its key and associated data alone, a new IV
// each time, of GCM's 12 bytes and a tag of 16; a byte altered, another key, other associated data or a part of another length opens as none;
// and it is AES-256-GCM as Node writes it, so that either side reads the other's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { SEAL_IV_BYTES, SEAL_TAG_BYTES, openBytes, sealBytes, type SealedBytes } from './sealedBytes.ts';

const keyOf = (label: string) => createHash('sha256').update(`TEST MATERIAL ONLY: ${label}`).digest();
const [KEY, OTHER] = [keyOf('the seal\'s key'), keyOf('another key')];
const FORM = Buffer.from('test1', 'ascii');
const PLAIN = Buffer.from('TEST the bytes a caller seals, é and \u{1F600} among them', 'utf8');

/** `plain` sealed by Node's AES-256-GCM under `key` and `iv` with `associated`, a tag of `tagBytes`: what any other writer of the cipher writes. */
function nodeSealed(key: Buffer, iv: Buffer, associated: Buffer, plain: Buffer, tagBytes = 16): SealedBytes {
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: tagBytes });
    cipher.setAAD(associated);
    return { iv, ciphertext: Buffer.concat([cipher.update(plain), cipher.final()]), tag: cipher.getAuthTag() };
}

test('bytes sealed open to themselves under their key and associated data, a new IV of 12 bytes each time and a tag of 16', () => {
    const sealed = sealBytes(KEY, FORM, PLAIN);
    assert.deepEqual([sealed.iv.length, sealed.tag.length, sealed.ciphertext.length], [SEAL_IV_BYTES, SEAL_TAG_BYTES, PLAIN.length]);
    assert.deepEqual([SEAL_IV_BYTES, SEAL_TAG_BYTES], [12, 16]);
    assert.deepEqual(openBytes(KEY, FORM, sealed), PLAIN);
    assert.deepEqual(openBytes(KEY, FORM, sealBytes(KEY, FORM, Buffer.alloc(0))), Buffer.alloc(0), 'none sealed, none opened');
    assert.equal(new Set(Array.from({ length: 64 }, () => sealBytes(KEY, FORM, PLAIN).iv.toString('hex'))).size, 64, 'a new IV each time');
});

// @lesson -- red with the tag left unchecked, the associated data left out, or a part of another length taken (sealedBytes.ts, openBytes): a
// seal altered, another caller's, or one GCM takes under an IV it was never given opens.
test('a seal altered in any byte, under another key, with other associated data, or of an IV or a tag of another length opens as none', () => {
    const sealed = sealBytes(KEY, FORM, PLAIN);
    for (const part of ['iv', 'ciphertext', 'tag'] as const) {
        for (let i = 0; i < sealed[part].length; i += 1) {
            const altered = Buffer.from(sealed[part]);
            altered[i] = altered[i]! ^ 0x01;
            assert.equal(openBytes(KEY, FORM, { ...sealed, [part]: altered }), null, `${part}, byte ${i}`);
        }
    }
    assert.equal(openBytes(OTHER, FORM, sealed), null, 'another key');
    assert.equal(openBytes(KEY, Buffer.from('test2', 'ascii'), sealed), null, 'other associated data');
    assert.equal(openBytes(KEY, Buffer.alloc(0), sealed), null, 'none');
    // GCM takes an IV of any length, and a tag cut shorter: each a seal Node writes and opens, and not this seal's form.
    assert.equal(openBytes(KEY, FORM, nodeSealed(KEY, randomBytes(8), FORM, PLAIN)), null, 'an IV of 8 bytes');
    assert.equal(openBytes(KEY, FORM, nodeSealed(KEY, randomBytes(16), FORM, PLAIN)), null, 'an IV of 16 bytes');
    assert.equal(openBytes(KEY, FORM, nodeSealed(KEY, randomBytes(12), FORM, PLAIN, 12)), null, 'a tag of 12 bytes');
    assert.deepEqual(openBytes(KEY, FORM, sealed), PLAIN, 'the control');
});

test('the seal is AES-256-GCM as Node writes it: a seal Node writes opens, and one the seal writes Node opens', () => {
    assert.deepEqual(openBytes(KEY, FORM, nodeSealed(KEY, randomBytes(12), FORM, PLAIN)), PLAIN);
    const sealed = sealBytes(KEY, FORM, PLAIN);
    assert.deepEqual(nodeSealed(KEY, sealed.iv, FORM, PLAIN), sealed, 'the same IV, the same ciphertext and tag');
});
