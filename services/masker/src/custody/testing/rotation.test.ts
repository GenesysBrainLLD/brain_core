// The rotation by hand the suites that rotate an epoch run on: a new epoch key of fresh entropy in service at the next counter,
// the old one wrapped again as purpose 4, the same key, to decrypt alone. No product method does this.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WrapRefused } from '../gbwrap.ts';
import { testCustody } from './material.ts';
import { rotateEpochByHand } from './rotation.ts';

const codeOf = (run: () => unknown) => {
    try {
        run();
        return 'opened';
    } catch (error) {
        if (error instanceof WrapRefused) return error.code;
        throw error;
    }
};

test('the new epoch\'s key is another, of fresh entropy, at the next counter; the old one, the same key, decrypts and never encrypts', async () => {
    const { custody, material } = await testCustody();
    const wrapKey = material.wrapKeys[0]!;
    const minted = custody.mintSpaceEpochKey('prj_a', 'space_a');
    const old = Uint8Array.from(custody.openEpochKey('prj_a', 'space_a', minted, 'decrypt'));
    const { current, retired } = rotateEpochByHand(wrapKey, minted);
    assert.deepEqual([current.purpose, current.counter, retired.purpose, retired.counter], [2, 1, 4, 0]);
    const fresh = custody.openEpochKey('prj_a', 'space_a', current, 'encrypt');
    assert.equal(fresh.length, 32);
    assert.notDeepEqual(fresh, old, 'another key, no function of the old');
    assert.deepEqual(custody.openEpochKey('prj_a', 'space_a', retired, 'decrypt'), old);
    assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_a', retired, 'encrypt')), 'epoch_retired');
    assert.equal(codeOf(() => custody.openEpochKey('prj_b', 'space_a', current, 'decrypt')), 'wrap_unopenable');
    // Again, from what a rotation left: the counters go on.
    const again = rotateEpochByHand(wrapKey, current);
    assert.deepEqual([again.current.counter, again.retired.counter], [2, 1]);
    assert.throws(() => rotateEpochByHand({ kid: 'x'.repeat(43), key: wrapKey.key }, minted), TypeError);
});

test('no product module rotates an epoch: the custody mints an epoch key at 0 alone', () => {
    const custody = readFileSync(join(import.meta.dirname, '..', 'custody.ts'), 'utf8');
    assert.ok(!/rotateEpoch|retireEpoch/.test(custody));
    assert.ok(custody.includes('counter: 0, kid, blob'), 'a minting writes epoch 0');
});
