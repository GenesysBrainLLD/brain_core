// The cache of opened keys: a hit within the TTL opens nothing again (the real opens counted); another wrap's bytes for a
// warm slot miss and open for real, a re-wrap refreshing the entry and a forged blob under the same kid refused, never
// served; the purpose and the kid are part of a hit, so a retired wrap relabelled as one in service is not served; past
// the TTL a wrap opens again; the sweep drops the expired entries, and a sweeper runs it on a scheduler the suite runs by
// hand; a retired entry is refused to encrypt on a hit as on a miss; what the cache hands out is a copy. No sleep: the
// clock is the suite's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { CACHE_TTL_MS, KeyCache, SWEEP_EVERY_MS, startSweeper } from './cache.ts';
import { WRAP_KID_LABEL, WrapRefused, openSelfWrap, sealSelfWrap } from './gbwrap.ts';
import { freshSymmetricKey } from './keyring.ts';
import { manualClock, manualScheduler, testCustody } from './testing/material.ts';
import type { MintedWrap } from './types.ts';

const random = (n: number) => new Uint8Array(randomBytes(n));

function codeOf(f: () => unknown): string {
    try {
        f();
        return 'opened';
    } catch (error) {
        if (error instanceof WrapRefused) return error.code;
        throw error;
    }
}

const fieldsOf = (w: MintedWrap) => ({ purpose: w.purpose, workspace: w.workspace, space: w.space, recipient: w.kid, counter: w.counter });

test('a hit within the TTL opens nothing again: one real open, then every opening of the same wrap answered by the cache', async () => {
    const { custody, clock } = await testCustody();
    const root = custody.mintWorkspaceRoot('prj_acme');
    const epoch = custody.mintSpaceEpochKey('prj_acme', 'space_ops');
    const keys = custody.openRoot('prj_acme', root);
    const key = custody.openEpochKey('prj_acme', 'space_ops', epoch, 'encrypt');
    assert.deepEqual(custody.counts(), { opened: 2, cached: 0 });
    clock.advance(CACHE_TTL_MS - 1);
    for (let i = 0; i < 5; i++) {
        assert.deepEqual(custody.openRoot('prj_acme', root), keys);
        assert.deepEqual(custody.openEpochKey('prj_acme', 'space_ops', epoch, 'decrypt'), key);
    }
    assert.deepEqual(custody.counts(), { opened: 2, cached: 10 });
});

test('another wrap\'s bytes for a warm slot miss: a re-wrap of the same key opens for real and refreshes the entry; a forged blob under the same kid is refused, never served', async () => {
    const { custody, material } = await testCustody();
    const k = material.wrapKeys[0];
    const root = custody.mintWorkspaceRoot('prj_acme');
    const keys = custody.openRoot('prj_acme', root);
    const again: MintedWrap = { ...root, blob: sealSelfWrap(k.key, fieldsOf(root), openSelfWrap(k.key, fieldsOf(root), root.blob)) };
    assert.deepEqual(custody.openRoot('prj_acme', again), keys, 'the same root under another nonce');
    assert.deepEqual(custody.counts(), { opened: 2, cached: 0 }, 'a miss, opened for real');
    assert.deepEqual(custody.openRoot('prj_acme', again), keys);
    assert.deepEqual(custody.counts(), { opened: 2, cached: 1 }, 'the refreshed entry serves the wrap it was opened from');
    // Every one-byte change of the blob, on the warm slot, under the same purpose and kid: each opened for real and refused.
    for (let at = 0; at < again.blob.length; at++) {
        const forged = Uint8Array.from(again.blob);
        forged[at] ^= 0x80;
        assert.equal(codeOf(() => custody.openRoot('prj_acme', { ...again, blob: forged })), 'wrap_unopenable', `byte ${at}`);
    }
    assert.equal(codeOf(() => custody.openRoot('prj_acme', { ...again, blob: random(60) })), 'wrap_unopenable');
    assert.deepEqual(custody.counts(), { opened: 63, cached: 1 });
    assert.deepEqual(custody.openRoot('prj_acme', again), keys, 'the control: the true wrap is still served');
    assert.deepEqual(custody.counts(), { opened: 63, cached: 2 });
});

test('the purpose and the kid are part of a hit: a retired wrap relabelled as in service, or under the ring\'s other kid, is not served from the cache', async () => {
    const { custody, material } = await testCustody({ wrapKeys: [freshSymmetricKey(WRAP_KID_LABEL, random), freshSymmetricKey(WRAP_KID_LABEL, random)] });
    const [k, other] = material.wrapKeys;
    const secret = random(32);
    const retired: MintedWrap = { workspace: 'prj_acme', purpose: 4, space: 'space_ops', counter: 3, kid: k.kid, blob: new Uint8Array(0) };
    const wrap = { ...retired, blob: sealSelfWrap(k.key, fieldsOf(retired), secret) };
    assert.deepEqual(custody.openEpochKey('prj_acme', 'space_ops', wrap, 'decrypt'), secret);
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', { ...wrap, purpose: 2 }, 'encrypt')), 'wrap_unopenable', 'relabelled as in service');
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', { ...wrap, kid: other.kid }, 'decrypt')), 'wrap_unopenable', 'under the other kid');
    assert.deepEqual(custody.counts(), { opened: 3, cached: 0 }, 'both opened for real');
});

test('past the TTL the entry is dropped where it is read, and the wrap opens for real again; at its last millisecond it still serves', async () => {
    const { custody, clock } = await testCustody();
    const root = custody.mintWorkspaceRoot('prj_acme');
    custody.openRoot('prj_acme', root);
    clock.advance(CACHE_TTL_MS - 1);
    custody.openRoot('prj_acme', root);
    assert.deepEqual(custody.counts(), { opened: 1, cached: 1 });
    clock.advance(1);
    custody.openRoot('prj_acme', root);
    assert.deepEqual(custody.counts(), { opened: 2, cached: 1 }, 'expired at exactly the TTL: opened for real');
    custody.openRoot('prj_acme', root);
    assert.deepEqual(custody.counts(), { opened: 2, cached: 2 }, 'the entry refreshed by that open');
});

test('a retired entry is refused to encrypt on a hit as on a miss, and still decrypts from the cache; a retired root is refused to mask from it too', async () => {
    const { custody, material } = await testCustody();
    const k = material.wrapKeys[0];
    const row: MintedWrap = { workspace: 'prj_acme', purpose: 4, space: 'space_ops', counter: 1, kid: k.kid, blob: new Uint8Array(0) };
    const secret = random(32);
    const retired = { ...row, blob: sealSelfWrap(k.key, fieldsOf(row), secret) };
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', retired, 'encrypt')), 'epoch_retired', 'a miss');
    assert.deepEqual(custody.counts(), { opened: 1, cached: 0 });
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', retired, 'encrypt')), 'epoch_retired', 'a hit');
    assert.deepEqual(custody.counts(), { opened: 1, cached: 1 });
    assert.deepEqual(custody.openEpochKey('prj_acme', 'space_ops', retired, 'decrypt'), secret);
    assert.deepEqual(custody.counts(), { opened: 1, cached: 2 });
    const rootRow: MintedWrap = { workspace: 'prj_acme', purpose: 4, space: null, counter: 0, kid: k.kid, blob: new Uint8Array(0) };
    const retiredRoot = { ...rootRow, blob: sealSelfWrap(k.key, fieldsOf(rootRow), random(32)) };
    assert.equal(codeOf(() => custody.openRoot('prj_acme', retiredRoot)), 'epoch_retired');
    assert.equal(codeOf(() => custody.openRoot('prj_acme', retiredRoot)), 'epoch_retired');
    assert.deepEqual(custody.counts(), { opened: 2, cached: 3 }, 'the second from the cache');
});

test('the sweep drops the entries past their TTL and keeps the others; a sweeper runs it every minute on the scheduler given, until stopped', async () => {
    const { custody, clock } = await testCustody();
    for (const ws of ['prj_a', 'prj_b', 'prj_c']) custody.openRoot(ws, custody.mintWorkspaceRoot(ws));
    for (const sp of ['space_a', 'space_b']) custody.openEpochKey('prj_a', sp, custody.mintSpaceEpochKey('prj_a', sp), 'encrypt');
    clock.advance(2 * 60 * 1000);
    const late = custody.mintWorkspaceRoot('prj_late');
    custody.openRoot('prj_late', late);
    clock.advance(CACHE_TTL_MS - 2 * 60 * 1000);
    const scheduler = manualScheduler();
    const swept: number[] = [];
    const sweeper = custody.startSweeper(scheduler, undefined, (dropped) => swept.push(dropped));
    assert.deepEqual(scheduler.periods(), [SWEEP_EVERY_MS]);
    assert.equal(scheduler.run(), 1);
    assert.equal(scheduler.run(), 1);
    assert.deepEqual(swept, [5, 0], 'the five opened five minutes ago, then nothing left');
    custody.openRoot('prj_late', late);
    assert.deepEqual(custody.counts(), { opened: 6, cached: 1 }, 'the one opened later is kept, and serves');
    sweeper.stop();
    assert.equal(scheduler.live(), 0);
    assert.equal(scheduler.run(), 0, 'stopped: nothing runs');
});

test('the cache alone: a hit requires the slot, the purpose, the kid and the very bytes; a blob of another length is a plain miss; values go in and out as copies', () => {
    const clock = manualClock(0);
    const cache = new KeyCache<Uint8Array>(clock, (v) => Uint8Array.from(v));
    const blob = random(60);
    const value = random(32);
    const original = Uint8Array.from(value);
    const presented = { purpose: 2, kid: 'k1', blob: Uint8Array.from(blob) };
    cache.store('ws/sp/0', presented, value);
    value.fill(0);
    const same = { purpose: 2, kid: 'k1', blob };
    assert.deepEqual(cache.lookup('ws/sp/0', same), original, 'stored as a copy: the caller\'s zeroing did not reach it');
    (cache.lookup('ws/sp/0', same) as Uint8Array).fill(1);
    assert.deepEqual(cache.lookup('ws/sp/0', same), original, 'handed out as a copy');
    presented.blob.fill(9);
    assert.deepEqual(cache.lookup('ws/sp/0', same), original, 'the entry keeps its own copy of the blob');
    const flipped = Uint8Array.from(blob);
    flipped[59] ^= 0x01;
    assert.equal(cache.lookup('ws/sp/1', same), undefined, 'another slot');
    assert.equal(cache.lookup('ws/sp/0', { ...same, purpose: 4 }), undefined, 'another purpose');
    assert.equal(cache.lookup('ws/sp/0', { ...same, kid: 'k2' }), undefined, 'another kid');
    assert.equal(cache.lookup('ws/sp/0', { ...same, blob: flipped }), undefined, 'another byte');
    assert.equal(cache.lookup('ws/sp/0', { ...same, blob: blob.subarray(0, 59) }), undefined, 'another length: a plain miss, no throw');
    clock.advance(CACHE_TTL_MS - 1);
    assert.deepEqual(cache.lookup('ws/sp/0', same), original);
    assert.equal(cache.sweep(), 0);
    clock.advance(1);
    assert.equal(cache.sweep(), 1, 'the one entry stored: no miss stored one');
    assert.equal(cache.sweep(), 0, 'nothing left to drop');
    assert.throws(() => startSweeper(() => undefined, manualScheduler(), 0), RangeError);
});
