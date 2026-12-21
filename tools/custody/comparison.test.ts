// The masker's comparison of two wraps (services/masker/src/custody/custody.ts, holdsSameKey), seen from outside: its
// answer is node:crypto's timingSafeEqual's own, called once on the two keys it opened, and no buffer that held one of
// them -- the AEAD's own (gbwrap.ts, gcmOpen), the copies, the two compared -- still holds it once it answers. What its
// doc says, held so that no decoy passes: timingSafeEqual called on other data beside a comparison in variable time, a
// copy zeroed in the key's place, the buffers the AEAD hands back left holding the keys. It watches timingSafeEqual and
// createDecipheriv through node:module's syncBuiltinESMExports, which reaches the masker's imports of them, and
// Uint8Array's set, which every copy of a key goes through. It lives under tools/ because node:module is a module no
// module of the masker may reach, its suites included (gate 2, masker-loads-no-module-by-name). Every key here is minted
// by the suite for the suite: test material only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { WRAP_KID_LABEL, sealSelfWrap } from '../../services/masker/src/custody/gbwrap.ts';
import { freshSymmetricKey, type SymmetricKey } from '../../services/masker/src/custody/keyring.ts';
import { testCustody } from '../../services/masker/src/custody/testing/material.ts';
import type { MintedWrap } from '../../services/masker/src/custody/types.ts';

const random = (n: number) => new Uint8Array(randomBytes(n));
const hex = (b: NodeJS.ArrayBufferView) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('hex');
/** A root retired at generation 2: a row a rotation run again compares. */
const ROW = { workspace: 'prj-comparison', purpose: 4, space: null, counter: 2 } as const;

function seal(key: SymmetricKey, secret: Uint8Array): MintedWrap {
    return { ...ROW, kid: key.kid, blob: sealSelfWrap(key.key, { ...ROW, recipient: key.kid }, secret) };
}

/** node:crypto as its CommonJS face, whose members syncBuiltinESMExports copies into every module's named imports. */
const crypto = createRequire(import.meta.url)('node:crypto') as typeof import('node:crypto');

async function custodyOfTwoKeys() {
    const old = freshSymmetricKey(WRAP_KID_LABEL, random);
    const current = freshSymmetricKey(WRAP_KID_LABEL, random);
    return { old, current, custody: (await testCustody({ wrapKeys: [current, old] })).custody };
}

test('@lesson the comparison\'s answer is timingSafeEqual\'s own, on the two keys it opened, once per answer, and the two it compared hold zeros when it answers', async () => {
    const { old, current, custody } = await custodyOfTwoKeys();
    const [secret, other] = [random(32), random(32)];
    const [wrap, twin, another] = [seal(old, secret), seal(current, secret), seal(current, other)];
    const sealed = [wrap, twin, another].map((w) => hex(w.blob));
    // timingSafeEqual answers the opposite of the truth, and keeps what it is handed and what that held: an answer that is
    // its answer flips, and a comparison that calls it as a decoy and answers otherwise does not.
    const timingSafeEqual = crypto.timingSafeEqual;
    const handed: { arrays: NodeJS.ArrayBufferView[]; held: string[] }[] = [];
    crypto.timingSafeEqual = ((a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
        handed.push({ arrays: [a, b], held: [hex(a), hex(b)] });
        return !timingSafeEqual(a, b);
    }) as typeof timingSafeEqual;
    syncBuiltinESMExports();
    let answers: boolean[];
    try {
        answers = [custody.holdsSameKey(wrap, twin), custody.holdsSameKey(wrap, another)];
    } finally {
        crypto.timingSafeEqual = timingSafeEqual;
        syncBuiltinESMExports();
    }
    assert.deepEqual(answers, [false, true], 'each answer is the one timingSafeEqual gave, the truth inverted');
    assert.deepEqual(handed.map((h) => h.held), [[hex(secret), hex(secret)], [hex(secret), hex(other)]], 'handed the two keys opened, once per answer');
    assert.deepEqual(handed.flatMap((h) => h.arrays).map(hex), new Array(4).fill('00'.repeat(32)), 'the very arrays compared hold zeros once it has answered');
    assert.deepEqual([wrap, twin, another].map((w) => hex(w.blob)), sealed, 'the caller\'s bytes untouched');
    // The control, timingSafeEqual itself again: the truth.
    assert.deepEqual([custody.holdsSameKey(wrap, twin), custody.holdsSameKey(wrap, another)], [true, false]);
});

test('@lesson no buffer that held one of the two keys still holds it once the comparison answers: the AEAD\'s own, every copy, the two compared', async () => {
    const { old, current, custody } = await custodyOfTwoKeys();
    const secret = random(32);
    const [wrap, twin] = [seal(old, secret), seal(current, secret)];
    // Each buffer kept with whether it held the key when it was seen: what each decipher hands back, and each array bytes
    // are copied into.
    const seen: { readonly buffer: Uint8Array; readonly heldKey: boolean }[] = [];
    const keep = (buffer: Uint8Array) => { seen.push({ buffer, heldKey: hex(buffer).includes(hex(secret)) }); };
    const createDecipheriv = crypto.createDecipheriv;
    crypto.createDecipheriv = ((...args: Parameters<typeof createDecipheriv>) => {
        const decipher = createDecipheriv(...args);
        const update = decipher.update.bind(decipher) as (data: NodeJS.ArrayBufferView) => Buffer;
        const final = decipher.final.bind(decipher) as () => Buffer;
        Object.assign(decipher, {
            update: (data: NodeJS.ArrayBufferView) => { const out = update(data); keep(out); return out; },
            final: () => { const out = final(); keep(out); return out; },
        });
        return decipher;
    }) as typeof createDecipheriv;
    const set = Uint8Array.prototype.set;
    Uint8Array.prototype.set = function (this: Uint8Array, ...args: Parameters<Uint8Array['set']>) {
        const done = set.apply(this, args);
        keep(this);
        return done;
    } as typeof set;
    syncBuiltinESMExports();
    let same: boolean;
    try {
        same = custody.holdsSameKey(wrap, twin);
    } finally {
        Uint8Array.prototype.set = set;
        crypto.createDecipheriv = createDecipheriv;
        syncBuiltinESMExports();
    }
    assert.equal(same, true);
    // The control: the suite saw each key in the decipher's buffer and in its copy, while they held it.
    assert.ok(seen.filter((s) => s.heldKey).length >= 4, `the buffers that held the key, seen: ${seen.filter((s) => s.heldKey).length}`);
    assert.deepEqual(seen.filter((s) => hex(s.buffer).includes(hex(secret))).map((s) => s.buffer.length), [], 'none holds the key once the comparison has answered');
});
