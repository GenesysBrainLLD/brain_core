// The bench's count of the step's sealed rows (archiveBytes.ts): each row's bytes under a padding to 32 and under the masker's, the
// lengths each shows, from contents' lengths alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentBytes, kindBytes } from './archiveBytes.ts';

test('a kind\'s rows are counted under both paddings, with the lengths each shows', () => {
    assert.deepEqual(kindBytes([10, 40, 70, 200]), { rows: 4, bytes32: 4 * 29 + 32 + 64 + 96 + 224, bytes: 4 * 29 + 64 + 64 + 128 + 256, lengths32: 4, lengths: 3 });
    assert.deepEqual(kindBytes([]), { rows: 0, bytes32: 0, bytes: 0, lengths32: 0, lengths: 0 });
    assert.equal(contentBytes({ a: 'é' }), 4 + 10);
});
