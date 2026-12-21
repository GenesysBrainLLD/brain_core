// The Tier 3 namespace: 64 random bits per write of a family, from the randomness and from nothing else. Two writes
// are two namespaces -- the same memory id in two Spaces, a reingestion of one family -- from the CSPRNG and from an
// injected source; with injected bytes the namespace is those bytes, whatever the write; the draw is refused unless it
// is exactly 8 bytes, and taken in every form of 8 bytes, zeros included.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { NAMESPACE_BYTES, mintNamespace } from './namespace.ts';

type Write = { readonly project: string; readonly space: string; readonly memoryId: string };

/** A write of a family, as the pipeline mints its namespace: from the CSPRNG, the write's own fields never read. */
function familyWrite(write: Write): string {
    return mintNamespace(randomBytes);
}

const MEMORY_ID = 'abcdef00000000000000000000000001';
const SPACE_A: Write = { project: 'prj_p', space: 'space_aaaaaaaaaaaaaaaaaaaaaaaa', memoryId: MEMORY_ID };
const SPACE_B: Write = { ...SPACE_A, space: 'space_bbbbbbbbbbbbbbbbbbbbbbbb' };

test('two writes, two namespaces: the same memory id in two Spaces, and a reingestion of one family', () => {
    const first = familyWrite(SPACE_A);
    const otherSpace = familyWrite(SPACE_B);
    const reingestion = familyWrite(SPACE_A);
    assert.equal(new Set([first, otherSpace, reingestion]).size, 3);
    for (const ns of [first, otherSpace, reingestion]) assert.match(ns, /^[0-9a-f]{16}$/u);
});

test('the CSPRNG\'s namespaces are distinct: 10,000 writes of one family, 10,000 namespaces', () => {
    const seen = new Set(Array.from({ length: 10_000 }, () => familyWrite(SPACE_A)));
    assert.equal(seen.size, 10_000);
});

test('from an injected source, the namespace is the bytes drawn, 8 of them, whatever the write', () => {
    let counter = 0n;
    const asked: number[] = [];
    const source = (bytes: number) => {
        asked.push(bytes);
        counter += 1n;
        const out = Buffer.alloc(bytes);
        out.writeBigUInt64BE(counter);
        return out;
    };
    assert.deepEqual([mintNamespace(source), mintNamespace(source)], ['0000000000000001', '0000000000000002']);
    assert.deepEqual(asked, [NAMESPACE_BYTES, NAMESPACE_BYTES]);
    assert.equal(NAMESPACE_BYTES, 8);
    const fixed = Uint8Array.from([0x05, 0x1b, 0xdf, 0x69, 0x68, 0x70, 0xec, 0x9e]);
    assert.equal(mintNamespace(() => fixed), '051bdf696870ec9e');
});

test('a draw that is not exactly 8 bytes is refused; one that is, in any form of bytes, is taken', () => {
    for (const draw of [new Uint8Array(7), new Uint8Array(9), new Uint8Array(0)]) {
        assert.throws(() => mintNamespace(() => draw), RangeError, String(draw.byteLength));
    }
    assert.throws(() => mintNamespace(() => [1, 2, 3, 4, 5, 6, 7, 8] as unknown as Uint8Array), RangeError);
    assert.throws(() => mintNamespace(() => '0000000000000000' as unknown as Uint8Array), RangeError);
    assert.equal(mintNamespace(() => new Uint8Array(8)), '0000000000000000');
    assert.equal(mintNamespace(() => Buffer.from('ffffffffffffffff', 'hex')), 'ffffffffffffffff');
    const view = new Uint8Array(Uint8Array.from([9, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9]).buffer, 2, 8);
    assert.equal(mintNamespace(() => view), '0102030405060708');
});
