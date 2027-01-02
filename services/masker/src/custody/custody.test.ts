// The custody's minting and opening, and its rotations: a wrap the masker did not write refused, one sealed by another key
// under the right associated data and the masker's own kid, its own wraps of the same rows opening; a wrap of another
// workspace, Space, epoch, purpose or recipient refused, and a workspace's own wraps opening under it at every epoch
// (0, 1, a large one, MAX_EPOCH); the root minted fresh and handed out as deriveTagKeys of itself, the epoch key fresh
// entropy drawn for it; a retired key opened to decrypt alone; K_wrap's re-wrap, after which every wrap opens under the
// new kid and the old kid's rows can go; the reply signer; the ingress and K_cont rings, and the MACs K_cont's gives a hosted MCP's call.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHmac, randomBytes, verify } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { compileAnchor, memoryAnchorState, verifyCertificate } from '../../../../packages/anchor/src/index.ts';
import { mintTestAnchor } from '../../../../packages/anchor/src/testing/testAnchor.ts';
import { MAX_EPOCH } from '../codec/gbc1.ts';
import { deriveTagKeys, forgetTagKeys } from '../tags/keys.ts';
import { WRAP_KID_LABEL, WrapRefused, openSelfWrap, sealSelfWrap, wrapAssociatedData } from './gbwrap.ts';
import { CONTINUATION_KID_LABEL, freshSymmetricKey, type SymmetricKey } from './keyring.ts';
import { secretsText } from './secretStore.ts';
import { startCustody } from './start.ts';
import { NOW_S, manualClock, storeOf, testCustody, testMaterial, type Material } from './testing/material.ts';
import type { MintedWrap, SelfWrap } from './types.ts';

const random = (n: number) => new Uint8Array(randomBytes(n));
const fresh = (label = WRAP_KID_LABEL) => freshSymmetricKey(label, random);

function codeOf(f: () => unknown): string {
    try {
        f();
        return 'opened';
    } catch (error) {
        if (error instanceof WrapRefused) return error.code;
        throw error;
    }
}

/** A wrap the test seals with the format's sealer under one of the masker's K_wrap: the custody mints no epoch past 0, nor a purpose 4. */
function sealed(key: SymmetricKey, row: Omit<MintedWrap, 'kid' | 'blob'>, secret: Uint8Array = random(32)): { readonly wrap: MintedWrap; readonly secret: Uint8Array } {
    const blob = sealSelfWrap(key.key, { purpose: row.purpose, workspace: row.workspace, space: row.space, recipient: key.kid, counter: row.counter }, secret);
    return { wrap: { ...row, kid: key.kid, blob }, secret };
}

/** A blob AES-256-GCM sealed by a key the masker does not hold, under the right associated data: what an active core can write. */
function foreign(row: { readonly purpose: 1 | 2 | 4; readonly workspace: string; readonly space: string | null; readonly counter: number; readonly kid: string }, secret: Uint8Array): Uint8Array {
    const nonce = random(12);
    const cipher = createCipheriv('aes-256-gcm', random(32), nonce, { authTagLength: 16 });
    cipher.setAAD(wrapAssociatedData({ purpose: row.purpose, workspace: row.workspace, space: row.space, recipient: row.kid, counter: row.counter }));
    return new Uint8Array(Buffer.concat([nonce, cipher.update(secret), cipher.final(), cipher.getAuthTag()]));
}

test('a wrap the masker did not write is refused: a root and an epoch key sealed by another key under the right associated data and the masker\'s own kid', async () => {
    const { custody } = await testCustody();
    const root = random(32);
    const epoch = random(32);
    const kid = custody.wrapKid();
    const rootForged = foreign({ purpose: 1, workspace: 'prj_acme', space: null, counter: 0, kid }, root);
    const epochForged = foreign({ purpose: 2, workspace: 'prj_acme', space: 'space_ops', counter: 0, kid }, epoch);
    assert.equal(codeOf(() => custody.openRoot('prj_acme', { purpose: 1, space: null, counter: 0, kid, blob: rootForged })), 'wrap_unopenable');
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', { purpose: 2, space: 'space_ops', counter: 0, kid, blob: epochForged }, 'decrypt')), 'wrap_unopenable');
    // The control on the masker's side: its own wraps of the same rows open.
    assert.equal(custody.openRoot('prj_acme', custody.mintWorkspaceRoot('prj_acme')).tag.length, 32);
    assert.equal(custody.openEpochKey('prj_acme', 'space_ops', custody.mintSpaceEpochKey('prj_acme', 'space_ops'), 'encrypt').length, 32);
});

test('B\'s root wrap is refused under A\'s associated data; an epoch wrap of another Space, epoch, purpose or recipient too; A\'s wraps open under A at every epoch', async () => {
    const [k1, k2] = [fresh(), fresh()];
    const { custody } = await testCustody({ wrapKeys: [k1, k2] });
    const rootA = custody.mintWorkspaceRoot('prj_a');
    const rootB = custody.mintWorkspaceRoot('prj_b');
    assert.equal(codeOf(() => custody.openRoot('prj_a', rootB)), 'wrap_unopenable');
    assert.equal(codeOf(() => custody.openRoot('prj_b', rootA)), 'wrap_unopenable');
    assert.equal(codeOf(() => custody.openRoot('prj_a', { ...rootA, counter: 1 })), 'wrap_unopenable', 'another generation');
    assert.equal(codeOf(() => custody.openRoot('prj_a', { ...rootA, kid: k2.kid })), 'wrap_unopenable', 'another recipient: the ring\'s other key');
    assert.equal(codeOf(() => custody.openRoot('prj_a', { ...rootA, purpose: 4 })), 'wrap_unopenable', 'another purpose');
    const [a, b] = [custody.openRoot('prj_a', rootA), custody.openRoot('prj_b', rootB)];
    assert.notDeepEqual(a, b, 'the control: each opens under its own workspace, and they are two roots');
    for (const epoch of [0, 1, 1_000_003, MAX_EPOCH]) {
        const minted = epoch === 0 ? custody.mintSpaceEpochKey('prj_a', 'space_ops') : sealed(k1, { workspace: 'prj_a', purpose: 2, space: 'space_ops', counter: epoch }).wrap;
        const key = custody.openEpochKey('prj_a', 'space_ops', minted, 'encrypt');
        assert.equal(key.length, 32, `epoch ${epoch} opens under A`);
        assert.deepEqual(custody.openEpochKey('prj_a', 'space_ops', minted, 'decrypt'), key);
        const wrap: SelfWrap = minted;
        assert.equal(codeOf(() => custody.openEpochKey('prj_b', 'space_ops', wrap, 'decrypt')), 'wrap_unopenable', `epoch ${epoch}: another workspace`);
        assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_hr', { ...wrap, space: 'space_hr' }, 'decrypt')), 'wrap_unopenable', `epoch ${epoch}: another Space`);
        assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_hr', wrap, 'decrypt')), 'wrap_unopenable', `epoch ${epoch}: the row's Space is not the material's`);
        assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_ops', { ...wrap, counter: epoch === MAX_EPOCH ? epoch - 1 : epoch + 1 }, 'decrypt')), 'wrap_unopenable', `epoch ${epoch}: another epoch`);
        assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_ops', { ...wrap, purpose: 4 }, 'decrypt')), 'wrap_unopenable', `epoch ${epoch}: another purpose`);
        assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_ops', { ...wrap, kid: k2.kid }, 'decrypt')), 'wrap_unopenable', `epoch ${epoch}: another recipient`);
    }
    assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_ops', { ...rootA, space: 'space_ops' }, 'decrypt')), 'wrap_malformed', 'a root is no epoch key');
    assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_ops', { ...custody.mintSpaceEpochKey('prj_a', 'space_ops'), counter: MAX_EPOCH + 1 }, 'decrypt')), 'wrap_malformed');
});

test('a row is held to its grammar before any key: a malformed row whose kid the masker does not hold is malformed, at every opening', async () => {
    const { custody } = await testCustody();
    const unknown = fresh().kid;
    const root = custody.mintWorkspaceRoot('prj_acme');
    const epoch = custody.mintSpaceEpochKey('prj_acme', 'space_ops');
    const cases: [string, () => unknown][] = [
        ['a root of 61 bytes', () => custody.openRoot('prj_acme', { ...root, kid: unknown, blob: Uint8Array.from([...root.blob, 0]) })],
        ['a root under a workspace out of its grammar', () => custody.openRoot('prj acme', { ...root, kid: unknown })],
        ['an epoch key of 59 bytes', () => custody.openEpochKey('prj_acme', 'space_ops', { ...epoch, kid: unknown, blob: epoch.blob.subarray(0, 59) }, 'decrypt')],
        ['an epoch key whose row names a Space out of its grammar', () => custody.openEpochKey('prj_acme', 'space_ops', { ...epoch, kid: unknown, space: 'space ops' }, 'decrypt')],
        ['an epoch key whose row names no Space', () => custody.openEpochKey('prj_acme', 'space_ops', { ...epoch, kid: unknown, space: null }, 'decrypt')],
        ['a re-wrap of a row of 61 bytes', () => custody.rewrap([{ ...root, kid: unknown, blob: Uint8Array.from([...root.blob, 0]) }])],
    ];
    for (const [name, f] of cases) assert.equal(codeOf(f), 'wrap_malformed', name);
    // The control: the same rows in their grammar, under the kid the masker does not hold, are unknown.
    assert.equal(codeOf(() => custody.openRoot('prj_acme', { ...root, kid: unknown })), 'wrap_key_unknown');
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', { ...epoch, kid: unknown }, 'decrypt')), 'wrap_key_unknown');
    assert.equal(codeOf(() => custody.rewrap([{ ...root, kid: unknown }])), 'wrap_key_unknown');
    assert.equal(custody.counts().opened, 0, 'not one real open');
});

test('a root is minted fresh and handed out as its wrap alone; opened, it is deriveTagKeys of the 32 bytes wrapped; a workspace out of its grammar is refused', async () => {
    const { custody, material } = await testCustody();
    const k = material.wrapKeys[0];
    const minted = custody.mintWorkspaceRoot('prj_acme');
    assert.deepEqual(Object.keys(minted).sort(), ['blob', 'counter', 'kid', 'purpose', 'space', 'workspace']);
    assert.deepEqual({ ...minted, blob: minted.blob.length }, { workspace: 'prj_acme', purpose: 1, space: null, counter: 0, kid: k.kid, blob: 60 });
    assert.equal(custody.wrapKid(), k.kid);
    assert.ok(Object.isFrozen(minted));
    const root = openSelfWrap(k.key, { purpose: 1, workspace: 'prj_acme', space: null, recipient: k.kid, counter: 0 }, minted.blob);
    assert.deepEqual(custody.openRoot('prj_acme', minted), deriveTagKeys(root));
    const again = custody.mintWorkspaceRoot('prj_acme');
    assert.notDeepEqual(custody.openRoot('prj_acme', { ...again, counter: 0 }), deriveTagKeys(root), 'a second minting is another root');
    for (const bad of ['', 'prj acme', 'prj/acme', 'x'.repeat(129)]) assert.equal(codeOf(() => custody.mintWorkspaceRoot(bad)), 'wrap_malformed', JSON.stringify(bad));
    assert.equal(codeOf(() => custody.mintSpaceEpochKey('prj_acme', '')), 'wrap_malformed');
});

test('@lesson the keys an opening hands out are a copy, each of the seven: a call that forgets its keys leaves the next opening whole, K_erase, K_vocab, K_judge and K_archive too', async () => {
    const { custody, material } = await testCustody();
    const k = material.wrapKeys[0];
    const minted = custody.mintWorkspaceRoot('prj_acme');
    const root = openSelfWrap(k.key, { purpose: 1, workspace: 'prj_acme', space: null, recipient: k.kid, counter: 0 }, minted.blob);
    for (let call = 0; call < 2; call += 1) {
        const opened = custody.openRoot('prj_acme', minted);
        assert.deepEqual(opened, deriveTagKeys(root), `opening ${call}, whole`);
        forgetTagKeys(opened);
        assert.deepEqual(Object.entries(opened).map(([name, key]) => [name, key.every((b) => b === 0)]), [['tag', true], ['lookup', true], ['idem', true], ['erase', true], ['vocab', true], ['judge', true], ['archive', true]]);
    }
});

test('an epoch key is fresh entropy drawn for it, never a function of the root: the key opened is the 32 bytes the source gave, and two mintings differ', async () => {
    const draws: Uint8Array[] = [];
    const recording = (n: number) => {
        const b = random(n);
        draws.push(Uint8Array.from(b));
        return b;
    };
    const { custody } = await testCustody({ random: recording });
    custody.mintWorkspaceRoot('prj_acme');
    draws.length = 0;
    const minted = custody.mintSpaceEpochKey('prj_acme', 'space_ops');
    assert.deepEqual(draws.map((d) => d.length), [32, 12], 'the key, then the nonce');
    assert.deepEqual({ ...minted, blob: minted.blob.length, kid: undefined }, { workspace: 'prj_acme', purpose: 2, space: 'space_ops', counter: 0, kid: undefined, blob: 60 });
    assert.deepEqual(custody.openEpochKey('prj_acme', 'space_ops', minted, 'encrypt'), draws[0]);
    assert.deepEqual(minted.blob.subarray(0, 12), draws[1]);
    const other = custody.mintSpaceEpochKey('prj_acme', 'space_ops');
    assert.notDeepEqual(custody.openEpochKey('prj_acme', 'space_ops', other, 'encrypt'), draws[0], 'the same workspace and Space, another key');
});

test('a retired key decrypts and never encrypts: a retired epoch key opened to decrypt, refused to encrypt; a retired root refused to mask; authenticity first', async () => {
    const { custody, material } = await testCustody();
    const k = material.wrapKeys[0];
    const epoch = sealed(k, { workspace: 'prj_acme', purpose: 4, space: 'space_ops', counter: 3 });
    assert.deepEqual(custody.openEpochKey('prj_acme', 'space_ops', epoch.wrap, 'decrypt'), epoch.secret);
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', epoch.wrap, 'encrypt')), 'epoch_retired');
    const root = sealed(k, { workspace: 'prj_acme', purpose: 4, space: null, counter: 2 });
    assert.equal(codeOf(() => custody.openRoot('prj_acme', root.wrap)), 'epoch_retired');
    // A purpose 4 the masker did not write is unopenable, not retired: epoch_retired always names a wrap it wrote.
    assert.equal(codeOf(() => custody.openRoot('prj_acme', { ...root.wrap, blob: foreign({ ...root.wrap, purpose: 4 }, random(32)) })), 'wrap_unopenable');
    assert.equal(codeOf(() => custody.openEpochKey('prj_acme', 'space_ops', { ...epoch.wrap, blob: foreign({ ...epoch.wrap, purpose: 4 }, random(32)) }, 'encrypt')), 'wrap_unopenable');
    // The control: an epoch key in service serves both uses.
    const live = custody.mintSpaceEpochKey('prj_acme', 'space_ops');
    assert.deepEqual(custody.openEpochKey('prj_acme', 'space_ops', live, 'decrypt'), custody.openEpochKey('prj_acme', 'space_ops', live, 'encrypt'));
});

test('K_wrap\'s rotation: every wrap given, purposes 1, 2 and 4, opened under the key its kid names and sealed again under the current one; then each opens under the new kid alone', async () => {
    const anchor = mintTestAnchor();
    const [old, next] = [fresh(), fresh()];
    const before = (await testCustody({ anchor, wrapKeys: [old] })).custody;
    const root = before.mintWorkspaceRoot('prj_acme');
    const epoch = before.mintSpaceEpochKey('prj_acme', 'space_ops');
    const retired = sealed(old, { workspace: 'prj_acme', purpose: 4, space: 'space_ops', counter: 7 });
    const keys = { root: before.openRoot('prj_acme', root), epoch: before.openEpochKey('prj_acme', 'space_ops', epoch, 'encrypt') };
    const during = (await testCustody({ anchor, wrapKeys: [next, old] })).custody;
    const rewrapped = during.rewrap([root, epoch, retired.wrap]);
    assert.deepEqual(rewrapped.map((w) => [w.workspace, w.purpose, w.space, w.counter, w.kid]),
        [['prj_acme', 1, null, 0, next.kid], ['prj_acme', 2, 'space_ops', 0, next.kid], ['prj_acme', 4, 'space_ops', 7, next.kid]]);
    assert.equal(rewrapped.every((w, i) => Buffer.compare(w.blob, [root, epoch, retired.wrap][i].blob) !== 0), true, 'sealed again');
    // After the rotation the ring holds the new key alone: the re-wrapped open to the same keys, the old rows are unknown.
    const after = (await testCustody({ anchor, wrapKeys: [next] })).custody;
    assert.deepEqual(after.openRoot('prj_acme', rewrapped[0]), keys.root);
    assert.deepEqual(after.openEpochKey('prj_acme', 'space_ops', rewrapped[1], 'encrypt'), keys.epoch);
    assert.deepEqual(after.openEpochKey('prj_acme', 'space_ops', rewrapped[2], 'decrypt'), retired.secret);
    assert.equal(codeOf(() => after.openRoot('prj_acme', root)), 'wrap_key_unknown');
    assert.equal(codeOf(() => after.openEpochKey('prj_acme', 'space_ops', epoch, 'encrypt')), 'wrap_key_unknown');
    // A wrap already under the current kid comes back as it was; a batch with a wrap that does not open returns nothing.
    assert.deepEqual(during.rewrap([rewrapped[0]])[0].blob, rewrapped[0].blob);
    const forged: MintedWrap = { ...root, blob: foreign({ ...root, purpose: 1 }, random(32)) };
    assert.equal(codeOf(() => during.rewrap([root, forged])), 'wrap_unopenable');
    assert.equal(codeOf(() => during.rewrap([{ ...root, workspace: 'prj_other' }])), 'wrap_unopenable', 'a row relabelled to another workspace');
});

test('the reply-signing key: the key in service that signs, ES256 in the IEEE P1363 form, verified with its certified key; the others still certified sign nothing', async () => {
    const both = (signer?: number) => testCustody({ inService: { 'reply-sign-p256': 2 }, signer, terms: (key, i) => (key.use === 'reply-sign-p256' ? { ver: i + 1, minVer: 1 } : {}) });
    const { custody, material } = await both();
    const verified = (m: Material) => {
        const anchor = compileAnchor(m.anchor.spec);
        return m.document.certificates.flatMap((c) => {
            try {
                return [verifyCertificate(anchor, memoryAnchorState(), c, { env: 'dev', use: 'reply-sign-p256', now: NOW_S })];
            } catch {
                return [];
            }
        });
    };
    const [older, newer] = verified(material);
    const signer = custody.currentReplySigner();
    assert.equal(signer.kid, newer.kid, 'the last in service signs unless the store names another');
    const head = new TextEncoder().encode('a reply head');
    const signature = signer.sign(head);
    assert.equal(signature.length, 64);
    const keyOf = (v: typeof newer) => ({ key: v.pub as never, format: 'jwk' as const, dsaEncoding: 'ieee-p1363' as const });
    assert.equal(verify('sha256', head, keyOf(newer), signature), true);
    assert.equal(verify('sha256', head, keyOf(older), signature), false);
    const first = await both(0);
    assert.equal(first.custody.currentReplySigner().kid, verified(first.material)[0].kid, 'the store names the signer');
});

test('the ingress keys, in service and retired, by kid; K_cont\'s ring, the current key and one still accepted; what it hands out are copies', async () => {
    const [current, old] = [fresh(CONTINUATION_KID_LABEL), fresh(CONTINUATION_KID_LABEL)];
    const { custody, material } = await testCustody({ retired: { 'ingress-p256': 1 }, continuationKeys: [current, old] });
    const [live, retired] = material.document.keys['ingress-p256'];
    assert.equal(custody.ingressKey(live.kid)?.state, 'in_service');
    assert.equal(custody.ingressKey(retired.kid)?.state, 'retired');
    // @lesson a retired key no certificate vouches for is known by its kid alone, its private key never handed out.
    assert.deepEqual(custody.ingressKey(retired.kid), { kid: retired.kid, state: 'retired' });
    assert.equal(custody.ingressKey('A'.repeat(43)), null);
    assert.deepEqual(custody.currentContinuationKey(), { kid: current.kid, key: current.key });
    assert.deepEqual(custody.continuationKey(old.kid), old.key);
    assert.equal(custody.continuationKey(fresh(CONTINUATION_KID_LABEL).kid), null);
    custody.currentContinuationKey().key.fill(0);
    assert.deepEqual(custody.continuationKey(current.kid), current.key, 'a caller that zeroes its copy zeroes nothing else');
});

// @lesson -- red with a call's MAC under a key of K_cont itself, which seals the continuations, or under its kid's label; with an old key's left out, or
// the current one's not the first; or with the others as the ring lists them, the key before the current the last of many, where a few are looked under.
test('@lesson a hosted MCP\'s call\'s MACs: one by each key of K_cont\'s ring, the current one\'s first wherever the ring lists it, then the nearest to it, each under that key\'s own HMAC of gbcall/1 key; the same of every custody of one ring', async () => {
    const [oldest, old, current, next, last] = Array.from({ length: 5 }, () => fresh(CONTINUATION_KID_LABEL)) as [SymmetricKey, SymmetricKey, SymmetricKey, SymmetricKey, SymmetricKey];
    const hmac = (key: Uint8Array, message: string) => new Uint8Array(createHmac('sha256', key).update(message, 'utf8').digest());
    const call = '["TEST é"]';
    for (const [listed, expected] of [[[oldest, old, current, next, last], [current, old, next, oldest, last]], [[oldest, old, current], [current, old, oldest]], [[current, old, oldest], [current, old, oldest]]] as const) {
        const material = testMaterial(mintTestAnchor(), { continuationKeys: listed });
        const text = secretsText({ ...material.document, continuationKeys: { ...material.document.continuationKeys, current: current.kid } });
        const held = () => startCustody({ store: storeOf(text), anchor: material.anchor.spec, clock: manualClock() });
        const [one, another] = [await held(), await held()];
        assert.deepEqual(one.callMacs(call), expected.map(({ key }) => hmac(hmac(key, 'gbcall/1 key'), call)));
        assert.deepEqual(another.callMacs(call), one.callMacs(call));
    }
});

test('@lesson an epoch key opens under the material\'s Space alone: none is malformed, and the Space "null" holds a slot of its own', async () => {
    // Opened under no Space, a retired root would pass the row's check, its associated data a root's empty Space, and come
    // back from openEpochKey as an epoch key, its raw bytes; and a slot joined with slashes would make a null Space and the
    // Space "null" one slot, so a later presentation for "null" would be served the root from the cache.
    const { custody, material } = await testCustody();
    const k = material.wrapKeys[0];
    const retiredRoot: SelfWrap = {
        purpose: 4, space: null, counter: 7, kid: k.kid,
        blob: sealSelfWrap(k.key, { purpose: 4, workspace: 'prj_a', space: null, recipient: k.kid, counter: 7 }, random(32)),
    };
    assert.equal(codeOf(() => custody.openEpochKey('prj_a', null as unknown as string, { ...retiredRoot, space: 'null' }, 'decrypt')), 'wrap_malformed');
    assert.equal(codeOf(() => custody.openEpochKey('prj_a', null as unknown as string, retiredRoot, 'decrypt')), 'wrap_malformed');
    // The control: the Space whose id is "null" is a Space like another, its own epoch key opens, cold and warm.
    const ofNull = custody.mintSpaceEpochKey('prj_a', 'null');
    const key = custody.openEpochKey('prj_a', 'null', ofNull, 'decrypt');
    assert.deepEqual(custody.openEpochKey('prj_a', 'null', ofNull, 'decrypt'), key);
    // The retired root, relabelled as that Space's retired key at its counter, opens neither cold nor after a warm slot.
    assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'null', { ...retiredRoot, space: 'null' }, 'decrypt')), 'wrap_unopenable');
    assert.equal(codeOf(() => custody.openRoot('prj_a', retiredRoot)), 'epoch_retired', 'the root is a retired root, and does not mask');
});

test('@lesson each column of a row is read once: the purpose judged is the purpose opened', async () => {
    // A row is read once and judged on what was read: a column read again after the AEAD may answer otherwise, and a
    // retired key would then encrypt. An object answers twice here; the core's wire answers once, and is held the same.
    const { custody, material } = await testCustody();
    const k = material.wrapKeys[0];
    const blob = sealSelfWrap(k.key, { purpose: 4, workspace: 'prj_a', space: 'space_ops', recipient: k.kid, counter: 3 }, random(32));
    let reads = 0;
    const shifty = { get purpose() { reads += 1; return reads === 1 ? 4 : 2; }, space: 'space_ops', counter: 3, kid: k.kid, blob } as unknown as SelfWrap;
    assert.equal(codeOf(() => custody.openEpochKey('prj_a', 'space_ops', shifty, 'encrypt')), 'epoch_retired');
    assert.equal(reads, 1, 'the purpose is read once');
});

test('@lesson the masker says whether two wraps of one row\'s identity, under two kids, hold one key -- purposes 1, 2 and 4, a retired root among them --, and says nothing else: no key, nothing cached, every use still refused to a retired key', async () => {
    // K_wrap's rotation, run again over a row already under the new kid, cannot tell from the core whether that row is a
    // re-wrap or another key; read through openRoot, a retired root would be refused for use and the rotation would stop.
    const old = fresh();
    const current = fresh();
    const { custody } = await testCustody({ wrapKeys: [current, old] });
    const row = (purpose: 1 | 2 | 4, space: string | null) => ({ workspace: 'prj-same-key', purpose, space, counter: 7 });
    const cases = [[1, null], [2, 'space-same-key'], [4, null], [4, 'space-same-key']] as const;
    const rewrapped: MintedWrap[] = [];
    for (const [purpose, space] of cases) {
        const { wrap } = sealed(old, row(purpose, space));
        const [twin] = custody.rewrap([wrap]);
        rewrapped.push(twin);
        const answer = custody.holdsSameKey(wrap, twin);
        assert.equal(typeof answer, 'boolean', 'the answer alone');
        assert.equal(answer, true, `a re-wrap of purpose ${purpose}${space === null ? '' : ' in a Space'}`);
        assert.equal(custody.holdsSameKey(twin, wrap), true, 'either way round');
        // The permission: another key at the same identity under the new kid, sealed as the masker seals.
        assert.equal(custody.holdsSameKey(wrap, sealed(current, row(purpose, space)).wrap), false, `another key at purpose ${purpose}'s identity`);
    }
    const [root, , retiredRoot, retiredEpoch] = rewrapped;
    const [oldRoot] = [sealed(old, row(1, null)).wrap];
    // Refused, each with its code: two identities, one kid, bytes the masker did not write, a kid it does not hold.
    assert.equal(codeOf(() => custody.holdsSameKey(oldRoot, { ...root, counter: 8 })), 'wrap_malformed', 'another counter is another row');
    assert.equal(codeOf(() => custody.holdsSameKey(oldRoot, { ...root, workspace: 'prj-other' })), 'wrap_malformed', 'another workspace');
    assert.equal(codeOf(() => custody.holdsSameKey(root, root)), 'wrap_malformed', 'two wraps of one kid');
    assert.equal(codeOf(() => custody.holdsSameKey(oldRoot, { ...root, blob: random(60) })), 'wrap_unopenable', 'a twin the masker did not write');
    assert.equal(codeOf(() => custody.holdsSameKey(oldRoot, { ...root, kid: fresh().kid })), 'wrap_key_unknown');
    // Nothing cached: the comparison opens for real, and a masking opening after it opens for real too.
    const before = custody.counts();
    custody.holdsSameKey(oldRoot, sealed(current, row(1, null)).wrap);
    assert.deepEqual(custody.counts(), { opened: before.opened + 2, cached: before.cached });
    custody.openRoot('prj-same-key', root);
    assert.deepEqual(custody.counts(), { opened: before.opened + 3, cached: before.cached }, 'the root\'s slot held nothing of the comparison');
    // The uses are still refused to a retired key after any comparison of it.
    assert.equal(codeOf(() => custody.openRoot('prj-same-key', retiredRoot)), 'epoch_retired');
    assert.equal(codeOf(() => custody.openEpochKey('prj-same-key', 'space-same-key', retiredEpoch, 'encrypt')), 'epoch_retired');
    assert.equal(codeOf(() => custody.openEpochKey('prj-same-key', 'space-same-key', retiredEpoch, 'decrypt')), 'opened', 'the control: a retired epoch key decrypts');
});

test('no masking path reaches the comparison: no module of the masker but the custody names holdsSameKey, and the custody calls it nowhere', () => {
    // Its caller is K_wrap's rotation, which tools/custody/chain.test.ts drives, never a masking path.
    const root = join(import.meta.dirname, '..');
    const modules = readdirSync(root, { recursive: true }).map(String)
        .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.split('/').includes('testing'));
    assert.ok(modules.includes('pipeline/mask.ts') && modules.includes('custody/custody.ts'), 'the masker\'s modules are read');
    assert.deepEqual(modules.filter((f) => readFileSync(join(root, f), 'utf8').includes('holdsSameKey')), ['custody/custody.ts']);
    const source = readFileSync(join(import.meta.dirname, 'custody.ts'), 'utf8');
    assert.equal((source.match(/holdsSameKey\(wrap: MintedWrap, other: MintedWrap\): boolean/g) ?? []).length, 2, 'its declaration and its definition');
    assert.equal(/\.holdsSameKey\(/.test(source), false, 'and no call');
});
