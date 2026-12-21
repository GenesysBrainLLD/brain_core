// The measures a computation's call is held to (computeBounds.ts): its count in public measures -- no fewer bytes than the channel
// writes of its body, each write as stored, the same whatever its writes' values and its continuation's --; MAX_COMPUTE_WRITES writes of
// pages within the masker's body beside a call's least; and the masker's reading of its writes' bytes off their pieces' texts. Every
// value is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCallCount, computeMaterialSize } from './computeBounds.ts';
import { MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES, MAX_WRITE_DICTIONARY_BYTES } from './derivedBounds.ts';
import {
    MASKER_CALL_MAX_BYTES, MAX_COMPUTE_DICTIONARY_BYTES, MAX_COMPUTE_WRITES, MAX_CONTINUATION_CHARS, type ComputeRequest, type DerivedSourceWrite, type PlanComputeRequest,
    type WireWrap,
} from './index.ts';

/** A dictionary of `pieces` pieces of 18,000 bytes as base64url text, each of `letter`: what its write's shape alone sizes, whatever its values. */
const dictionaryOf = (pieces: number, letter = 'A') => Array<string>(pieces).fill(letter.repeat(Math.ceil((MAX_DICTIONARY_PIECE_BYTES * 4) / 3)));
/** A dictionary at the most a stored write takes: MAX_DICTIONARY_PIECES pieces. */
const MOST = dictionaryOf(MAX_DICTIONARY_PIECES);
const WRAP: WireWrap = { purpose: 2, space: 'space_ops', counter: 3, kid: `${'k'.repeat(42)}A`, blob: 'B'.repeat(80) };
const ns = (n: number) => `ab${n.toString(16).padStart(14, '0')}`;
const write = (n: number, dictionary: readonly string[]): DerivedSourceWrite => ({ memoryId: `${ns(n)}${'0'.repeat(16)}`, namespace: ns(n), space: 'space_ops', dictionary });
/** The longest continuation the masker opens, of a continuation's four parts. */
const LONGEST = ['h', 'n', 'c'.repeat(MAX_CONTINUATION_CHARS - 6), 't'].join('.');

/** An agent's computation summing one fee of each of `writes`, a label beside each. */
const compute = (writes: readonly DerivedSourceWrite[], continuation: string): ComputeRequest => ({
    workspace: 'prj_ops', continuation, currentEpoch: 3, epochKeys: [WRAP], sourceKeys: [WRAP], writes, results: [], counter: 1,
    plan: { op: 'aggregate', fn: 'sum', rows: { listed: writes.map((w, i) => ({ id: `lot ${i}`, label: 'café €', value: `[AMOUNT_${w.namespace}_1]` })) } },
});
/** An opened plan's computation of one step, the same sum. */
const plan = (writes: readonly DerivedSourceWrite[], continuation: string): PlanComputeRequest => ({
    workspace: 'prj_ops', continuation, currentEpoch: 3, sourceKeys: [WRAP], writes, plan: [{ op: 'sum', rows: { value: 'Fee' } }],
    steps: [{ step: 1, plan: compute(writes, continuation).plan }],
});

// @lesson -- red with a continuation counted at its own length (computeCallCount), which its question's values move, or a write counted
// past or short of its pieces as stored, which its shape alone sizes: two maps of values under the same tags counted apart.
test('@lesson a computation\'s call counted in public measures: the same count whatever its writes\' values and its continuation\'s, each write as stored, and no fewer bytes than the channel writes', () => {
    for (const call of [compute, plan]) {
        const one = call([write(1, dictionaryOf(2, 'A')), write(2, dictionaryOf(1, 'A'))], 'h.n.c.t');
        const other = call([write(1, dictionaryOf(2, 'Z')), write(2, dictionaryOf(1, 'Z'))], LONGEST);
        assert.deepEqual(computeCallCount(one), computeCallCount(other), 'two maps of values under the same tags, one count');
        const fullest = other;
        const sent = Buffer.byteLength(JSON.stringify(fullest), 'utf8');
        const { writes, bodyBytes } = computeCallCount(fullest);
        assert.equal(writes, 2);
        assert.ok(bodyBytes >= sent && bodyBytes - sent <= 1, `${bodyBytes} against ${sent}: no fewer, a comma more in the writes' list`);
    }
    // No write: the call's members as sent, the continuation at its longest.
    const none = compute([], LONGEST);
    assert.equal(computeCallCount(none).bodyBytes, Buffer.byteLength(JSON.stringify(none), 'utf8'));
});

test('MAX_COMPUTE_WRITES writes of pages of two pieces fit the masker\'s body beside a computation\'s least members; the masker\'s guard on their bytes is MAX_COMPUTE_WRITES of the most', () => {
    const at = compute(Array.from({ length: MAX_COMPUTE_WRITES }, (_, n) => write(n, dictionaryOf(2))), LONGEST);
    assert.ok(computeCallCount(at).bodyBytes <= MASKER_CALL_MAX_BYTES, `${computeCallCount(at).bodyBytes} within ${MASKER_CALL_MAX_BYTES}`);
    assert.equal(MAX_COMPUTE_DICTIONARY_BYTES, MAX_COMPUTE_WRITES * MAX_WRITE_DICTIONARY_BYTES);
    const most = Array.from({ length: MAX_COMPUTE_WRITES }, (_, n) => write(n, MOST));
    assert.deepEqual(computeMaterialSize(most), { writes: MAX_COMPUTE_WRITES, dictionaryBytes: MAX_COMPUTE_DICTIONARY_BYTES }, 'read off the pieces\' texts');
    assert.deepEqual(computeMaterialSize([write(1, ['AAAA', 'AAAAAAA']), write(2, [])]), { writes: 2, dictionaryBytes: 8 }, 'three bytes in four characters, piece by piece');
});
