// The call epoch.reseal: a rotation done by hand on test material (custody/testing/rotation.ts: no product method rotates a Space's epoch), then a job's
// ciphertexts brought back under the new epoch: the same values, the same piece numbers and count, the old key opening nothing, a piece taken away refused; a retired wrap decrypts and never
// encrypts; a page's registry kept whole; each refusal with its code; no NER, its port not even handed in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { OBJECT_KIND, blobEpoch, openContent, openFamilyDictionary, openRegistryValue, sealFamilyDictionary, sealRegistryValue, shapeOf } from '../codec/gbc1.ts';
import { sealSelfWrap } from '../custody/gbwrap.ts';
import { rotateEpochByHand } from '../custody/testing/rotation.ts';
import { NAME_TYPES, type FamilyDictionary } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { epochReseal, type EpochResealCall } from './epochReseal.ts';
import { MaskerRefused } from './refusal.ts';
import { MEMORY_ID, SPACE, WORKSPACE, random, sealedWorld, type World } from './testing/world.ts';
import { randomBytes } from 'node:crypto';

const NAMESPACE = 'a1b2c3d4e5f60718';
const ENTITY = '0011223344556677';
const FAMILY = { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: NAMESPACE };
const REGISTRY = { workspace: WORKSPACE, space: SPACE, entity: ENTITY };
const bytes = (text: string) => decodeBase64url(text) as Uint8Array;

/** Amounts enough to cut a dictionary of this cap in pieces, a form beside them. */
const DICTIONARY: FamilyDictionary = {
    tier3: Array.from({ length: 200 }, (_, i) => ({ type: 'AMOUNT' as const, counter: i + 1, value: `$${1000 + i}.00` })),
    forms: [{ id: ENTITY, form: 'Alice Walker' }],
};
/** What the masked text of the dictionary's write shows: the person's tag once, then each amount's. */
const SHAPE = shapeOf([[`[PERSON_${ENTITY}]`, ...DICTIONARY.tier3.map((v) => `[AMOUNT_${NAMESPACE}_${v.counter}]`)].join(' ')], NAMESPACE, false);

/** What a job holds before a rotation, sealed under the Space's epoch 0, and that rotation done by hand. */
function job(world: World) {
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const pieces = sealFamilyDictionary(key, 0, FAMILY, DICTIONARY, SHAPE, random, 1_000);
    const value = sealRegistryValue(key, 0, REGISTRY, 'alice walker', random);
    const rotated = rotateEpochByHand(world.material.wrapKeys[0]!, world.epoch);
    const call: EpochResealCall = {
        workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: NAMESPACE, currentEpoch: 1, from: [rotated.retired], to: [rotated.current],
        dictionary: pieces.map((piece) => encodeBase64url(piece)), values: [{ id: ENTITY, blob: encodeBase64url(value) }],
    };
    return { key, pieces, rotated, call };
}

const codeOf = (world: World, call: EpochResealCall) => {
    try {
        epochReseal(call, { custody: world.custody, random });
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
};

test('the same columns but the epoch: the same values, the same pieces and count, under the current key; the old key, which the member removed holds, opens nothing', async () => {
    const world = await sealedWorld();
    const { key, pieces, rotated, call } = job(world);
    assert.ok(pieces.length > 1, `in pieces: ${pieces.length}`);
    const answer = epochReseal(call, { custody: world.custody, random });
    assert.equal(answer.epoch, 1);
    assert.equal(answer.dictionary.length, pieces.length, 'as many pieces');
    answer.dictionary.forEach((piece, i) => {
        assert.equal(blobEpoch(bytes(piece)), 1);
        assert.equal(bytes(piece).length, pieces[i]!.length, `piece ${i + 1}: of the same length`);
    });
    const newKey = world.custody.openEpochKey(WORKSPACE, SPACE, rotated.current, 'decrypt');
    const opened = openFamilyDictionary(newKey, FAMILY, answer.dictionary.map(bytes));
    assert.deepEqual(opened, openFamilyDictionary(key, FAMILY, pieces), 'the same values');
    assert.equal(openRegistryValue(newKey, REGISTRY, bytes(answer.values[0]!.blob)), 'alice walker');
    assert.equal(answer.values[0]!.id, ENTITY);
    assert.throws(() => openFamilyDictionary(key, FAMILY, answer.dictionary.map(bytes)), /material_unauthentic/, 'the old key');
    assert.throws(() => openRegistryValue(key, REGISTRY, bytes(answer.values[0]!.blob)), /material_unauthentic/, 'the old key');
    // A piece's order and count stay bound: one taken away, or two swapped, is refused, its values unresolved and never wrong.
    assert.throws(() => openFamilyDictionary(newKey, FAMILY, answer.dictionary.slice(1).map(bytes)), /material_unauthentic/);
    assert.throws(() => openFamilyDictionary(newKey, FAMILY, [...answer.dictionary].reverse().map(bytes)), /material_unauthentic/);
    // And resealed again by the same way, a second rotation: the chain the worker's two retries can make.
    const second = rotateEpochByHand(world.material.wrapKeys[0]!, rotated.current);
    const again = epochReseal({ ...call, currentEpoch: 2, from: [second.retired], to: [second.current], dictionary: answer.dictionary, values: answer.values }, { custody: world.custody, random });
    assert.equal(again.epoch, 2);
    assert.deepEqual(openFamilyDictionary(world.custody.openEpochKey(WORKSPACE, SPACE, second.current, 'decrypt'), FAMILY, again.dictionary.map(bytes)), opened);
});

// @lesson -- a rotation that read a page's dictionary as one with no registry would lose where each of its tags stood, which no source keeps.
test('@lesson a rotation keeps a page\'s registry: its occurrences and its pairs, a name\'s and a value\'s, cut across the forms\' pieces, open under the new epoch as the codec sealed them', async () => {
    const world = await sealedWorld();
    const { rotated, call } = job(world);
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const surfaces = Array.from({ length: 40 }, (_, k) => ({ id: ENTITY, form: `Alice Walker of ward ${k}` }));
    const page: FamilyDictionary = {
        tier3: DICTIONARY.tier3.slice(0, 3), forms: surfaces,
        // The identity read as each name type at one place or another.
        occurrences: [...surfaces.map((_, k) => ({ id: ENTITY, place: k, linked: k % 3 === 0, detected: NAME_TYPES[k % 3]! })), { id: ENTITY, place: 7, linked: true, detected: 'PERSON' }],
        // A writing in place of a name and one in place of an e-mail, in the codec's order.
        urlWritings: [identify(TEST_KEYS, 'PERSON', 'alice walker').id, identify(TEST_KEYS, 'EMAIL', 'alice@example.com').id].sort().map((inPlaceOf) => ({ writing: ENTITY, inPlaceOf })),
    };
    const masked = [...(page.occurrences ?? []).map(() => `[PERSON_${ENTITY}]`), ...page.tier3.map((v) => `[AMOUNT_${NAMESPACE}_${v.counter}]`)].join(' ');
    const pieces = sealFamilyDictionary(key, 0, FAMILY, page, shapeOf([masked], NAMESPACE, true), random, 1_000);
    const answer = epochReseal({ ...call, dictionary: pieces.map((piece) => encodeBase64url(piece)) }, { custody: world.custody, random });
    const newKey = world.custody.openEpochKey(WORKSPACE, SPACE, rotated.current, 'decrypt');
    const opened = openFamilyDictionary(newKey, FAMILY, answer.dictionary.map(bytes));
    assert.ok(pieces.length > 2, `the forms in pieces: ${pieces.length}`);
    assert.deepEqual(opened, openFamilyDictionary(key, FAMILY, pieces));
    assert.deepEqual([opened.occurrences, opened.urlWritings], [page.occurrences, page.urlWritings], 'both runs, whole');
    // Each forms piece's content, byte for byte.
    const count = pieces.length;
    pieces.slice(0, -1).forEach((piece, i) => assert.deepEqual(openContent(newKey, OBJECT_KIND.familyForms, FAMILY, bytes(answer.dictionary[i]!), { number: i + 1, count }),
        openContent(key, OBJECT_KIND.familyForms, FAMILY, piece, { number: i + 1, count }), `piece ${i + 1}`));
});

test('from a wrap still in service too: a rotation whose old wrap has not been retired yet decrypts as well', async () => {
    const world = await sealedWorld();
    const { rotated, call } = job(world);
    assert.equal(codeOf(world, { ...call, from: [world.epoch], to: [rotated.current] }), 'answered');
});

test('each refusal, by its code: the scope, the wraps, the epoch, the material', async () => {
    const world = await sealedWorld();
    const { rotated, call, pieces } = job(world);
    const wrapKey = world.material.wrapKeys[0]!;
    const otherSpace = world.custody.mintSpaceEpochKey(WORKSPACE, 'space_hr');
    const otherWorkspace = world.custody.mintSpaceEpochKey('prj_b', SPACE);
    const cases: ReadonlyArray<readonly [string, string, EpochResealCall]> = [
        ['a material of another Space than its wraps\'', 'material_scope_mismatch', { ...call, space: 'space_hr' }],
        ['`to` a wrap whose row names another Space', 'material_scope_mismatch', { ...call, to: [otherSpace] }],
        ['`from` a wrap whose row names another Space', 'material_scope_mismatch', { ...call, from: [otherSpace] }],
        ['a wrap of another Space, relabelled to this one', 'wrap_unopenable', { ...call, from: [{ ...otherSpace, space: SPACE }] }],
        ['a wrap of another workspace', 'wrap_unopenable', { ...call, from: [otherWorkspace] }],
        ['a wrap of this Space under a workspace not its own', 'wrap_unopenable', { ...call, workspace: 'prj_b' }],
        ['a wrap the masker did not write', 'wrap_unopenable', { ...call, to: [{ ...rotated.current, blob: new Uint8Array(randomBytes(60)) }] }],
        ['a root brought as an epoch key', 'wrap_malformed', { ...call, from: [{ ...world.root, space: SPACE }] }],
        ['towards a retired wrap', 'epoch_retired', { ...call, to: [rotated.retired] }],
        ['no epoch in the core\'s hand', 'epoch_context_missing', { ...call, currentEpoch: undefined }],
        ['towards another epoch than the current', 'epoch_not_current', { ...call, currentEpoch: 2 }],
        ['backwards: the old wrap in service, the new one as the source', 'epoch_rollback', { ...call, currentEpoch: 0, from: [rotated.current], to: [world.epoch] }],
        ['a blob of another epoch than the source', 'material_unauthentic', { ...call, from: [rotated.current], to: [rotated.current] }],
        ['a piece taken away', 'material_unauthentic', { ...call, dictionary: call.dictionary.slice(1) }],
        ['two pieces swapped', 'material_unauthentic', { ...call, dictionary: [...call.dictionary].reverse() }],
        ['no piece at all', 'material_unauthentic', { ...call, dictionary: [] }],
        ['another family\'s', 'material_unauthentic', { ...call, family: 'f'.repeat(32) }],
        ['another write\'s namespace', 'material_unauthentic', { ...call, namespace: 'f'.repeat(16) }],
        ['a value of another entity', 'material_unauthentic', { ...call, values: [{ id: '7766554433221100', blob: call.values[0]!.blob }] }],
        ['a blob that is no base64url', 'material_unauthentic', { ...call, dictionary: ['***'] }],
        ['a blob cut short', 'material_unauthentic', { ...call, dictionary: [encodeBase64url(pieces[0]!.subarray(0, 40)), ...call.dictionary.slice(1)] }],
        ['a bit changed', 'material_unauthentic', { ...call, values: [{ id: ENTITY, blob: encodeBase64url(Buffer.from(bytes(call.values[0]!.blob)).map((b, i) => (i === 40 ? b ^ 1 : b))) }] }],
    ];
    for (const [name, code, wrong] of cases) assert.equal(codeOf(world, wrong), code, name);
    assert.equal(codeOf(world, call), 'answered', 'the control: the call they all change');
    // A retired root stays no epoch key, and another purpose fails its AEAD.
    const asRetiredRoot = sealSelfWrap(wrapKey.key, { purpose: 4, workspace: WORKSPACE, space: null, recipient: wrapKey.kid, counter: 0 }, new Uint8Array(randomBytes(32)));
    assert.equal(codeOf(world, { ...call, from: [{ purpose: 4, space: SPACE, counter: 0, kid: wrapKey.kid, blob: asRetiredRoot }] }), 'wrap_unopenable');
});

test('no NER, no model: the call is handed none, and a resealing of a job costs two opens and its AES-GCM', async () => {
    const world = await sealedWorld();
    const { call } = job(world);
    const before = world.custody.counts();
    const answer = epochReseal(call, { custody: world.custody, random });
    assert.equal(answer.values.length, 1);
    assert.equal(world.custody.counts().opened - before.opened, 2, 'the two wraps');
    assert.equal(epochReseal.length, 2, 'its call and its custody: there is no model in what it takes');
});
