// The stable keys: HKDF-SHA256 from the workspace's root under one label each, checked against RFC 5869's definition computed apart from
// node:crypto's HKDF; distinct, deterministic, keyed by the root; K_idem under gb/1/idem, K_erase and K_vocab under labels of their own;
// the root refused unless it is exactly 32 bytes, and taken in every form of 32 bytes all the same; a call's keys forgotten, written over with zeros.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { ROOT_BYTES, TAG_KEY_LABELS, deriveTagKeys, forgetTagKeys } from './keys.ts';
import { TEST_KEYS, TEST_ROOT } from './testing/testKeys.ts';

/** RFC 5869 for one block of SHA-256: PRK = HMAC(salt, IKM), OKM = HMAC(PRK, info || 0x01); an empty salt. */
function hkdf32(ikm: Uint8Array, info: string): Buffer {
    const prk = createHmac('sha256', Buffer.alloc(0)).update(ikm).digest();
    return createHmac('sha256', prk).update(Buffer.concat([Buffer.from(info, 'utf8'), Buffer.from([1])])).digest();
}

test('each key is RFC 5869\'s HKDF-SHA256 of the root under its label, with an empty salt, 32 bytes', () => {
    for (const name of ['tag', 'lookup', 'idem', 'erase', 'vocab'] as const) {
        assert.equal(Buffer.from(TEST_KEYS[name]).toString('hex'), hkdf32(TEST_ROOT, TAG_KEY_LABELS[name]).toString('hex'), name);
        assert.equal(TEST_KEYS[name].byteLength, 32);
    }
});

test('an empty salt is the RFC\'s default, a hash-length of zeros', () => {
    const zeros = createHmac('sha256', Buffer.alloc(32)).update(TEST_ROOT).digest();
    const empty = createHmac('sha256', Buffer.alloc(0)).update(TEST_ROOT).digest();
    assert.deepEqual(zeros, empty);
});

test('K_idem is under gb/1/idem, K_erase, K_vocab, K_judge and K_archive under labels of their own, and the seven labels and keys are distinct', () => {
    assert.equal(TAG_KEY_LABELS.idem, 'gb/1/idem');
    assert.deepEqual(TAG_KEY_LABELS, {
        tag: 'gb/1/tag', lookup: 'gb/1/lookup', idem: 'gb/1/idem', erase: 'gb/1/erase', vocab: 'gb/1/vocab', judge: 'gb/1/judge', archive: 'gb/1/archive',
    });
    const keys = new Set(Object.keys(TAG_KEY_LABELS).map((name) => Buffer.from(TEST_KEYS[name as keyof typeof TAG_KEY_LABELS]).toString('hex')));
    assert.equal(keys.size, 7);
});

test('the keys are a function of the root: the same root the same keys, another root other keys', () => {
    assert.deepEqual(deriveTagKeys(Uint8Array.from(TEST_ROOT)), TEST_KEYS);
    const other = deriveTagKeys(Uint8Array.from({ length: 32 }, (_, i) => 31 - i));
    for (const name of ['tag', 'lookup', 'idem', 'erase', 'vocab', 'judge', 'archive'] as const) assert.notDeepEqual(other[name], TEST_KEYS[name]);
});

test('the test root is the bytes 0 to 31, and its keys are derived from it', () => {
    assert.equal(ROOT_BYTES, 32);
    assert.deepEqual([...TEST_ROOT], Array.from({ length: 32 }, (_, i) => i));
    assert.deepEqual(TEST_KEYS, deriveTagKeys(TEST_ROOT));
});

test('a root that is not exactly 32 bytes is refused; one that is, in any form of bytes, is taken', () => {
    for (const root of [new Uint8Array(0), new Uint8Array(31), new Uint8Array(33), new Uint8Array(64)]) {
        assert.throws(() => deriveTagKeys(root), RangeError, String(root.byteLength));
    }
    for (const notBytes of ['0'.repeat(32), Array.from({ length: 32 }, () => 0), new Uint16Array(16), null]) {
        assert.throws(() => deriveTagKeys(notBytes as unknown as Uint8Array), RangeError);
    }
    assert.equal(deriveTagKeys(Buffer.alloc(32)).tag.byteLength, 32);
    assert.equal(deriveTagKeys(new Uint8Array(new ArrayBuffer(40), 8, 32)).lookup.byteLength, 32);
    assert.equal(deriveTagKeys(new Uint8Array(32).fill(0xff)).idem.byteLength, 32);
});

test('@lesson a call\'s keys forgotten are all five written over with zeros, K_erase and K_vocab with the others', () => {
    const keys = deriveTagKeys(Uint8Array.from({ length: 32 }, (_, i) => i * 3));
    for (const name of ['tag', 'lookup', 'idem', 'erase', 'vocab'] as const) assert.ok(keys[name].some((b) => b !== 0), name);
    forgetTagKeys(keys);
    for (const name of ['tag', 'lookup', 'idem', 'erase', 'vocab'] as const) assert.ok(keys[name].every((b) => b === 0), name);
    assert.ok(TEST_KEYS.erase.some((b) => b !== 0), 'the test keys, another copy, untouched');
});
