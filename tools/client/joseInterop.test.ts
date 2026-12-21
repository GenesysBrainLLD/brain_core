// The client's formats under a JOSE library neither wrote them nor shares a line with them: jose, which only the identity
// barrier may import in the product (.dependency-cruiser.cjs, oidc-only-behind-the-server-barrier), so this suite lives here,
// outside the four services' reach, as tools/custody/backupInterop.test.ts does. The envelope the TypeScript package seals
// opens under jose; the file's, packages/client/vectors.json's, which the Python twin writes byte for byte
// (packages/anchor/python/client_vectors_test.py), opens under the same opener: so Python's does. Each proof verifies under
// it, the detached one over the envelope's bytes; an envelope jose seals, its header in jose's own spelling, the server's reader
// refuses, a header being its canonical JSON alone; what jose opens is the payload padded to its class, read here by docs/architecture/formats/client.md's words alone.
// And the reply the core encrypts, gbcrep/1: the file's honest replies, which the core's encryptor writes byte for byte
// (packages/client/src/vectors.test.ts), open under jose, and a reply jose encrypts with the profile's header opens under the client's opener.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompactEncrypt, compactDecrypt, compactVerify, flattenedVerify, importJWK } from 'jose';
import { generateClientKey, importClientKey, envelopeProof, exchangeProof, openReply, requestProof, rotationProofs, sealEnvelope, type PrivateKeyJwk } from '../../packages/client/src/index.ts';
import { importAgreementKey } from '../../packages/client/src/testing/keys.ts';
import { readEnvelope } from '../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';

type VectorKey = PrivateKeyJwk & { readonly thumbprint: string };
const vectors = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'packages', 'client', 'vectors.json'), 'utf8')) as {
    keys: Record<string, VectorKey>;
    envelopes: Array<{ name: string; payload: string; compact: string }>;
    requestProofs: Array<{ name: string; compact: string }>;
    exchangeProofs: Array<{ name: string; compact: string }>;
    rotationProofs: Array<{ name: string; oldKeyProof: string; newKeyProof: string }>;
    envelopeProofs: Array<{ name: string; envelope: string; compact: string }>;
    replies: { honest: Array<{ name: string; replyKey: string; operationId: string; proof: string; plaintext: string; compact: string }> };
};
const ingress = vectors.keys.ingress as VectorKey;
const client = vectors.keys.client as VectorKey;
const OPENER = { keyManagementAlgorithms: ['ECDH-ES'], contentEncryptionAlgorithms: ['A256GCM'] };
const decoder = new TextDecoder();

/** The payload a plaintext holds, by docs/architecture/formats/client.md's words: its length in 4 bytes, the payload, zeros to the least power of two that holds it. */
function unpadded(plaintext: Uint8Array): string {
    const length = new DataView(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength).getUint32(0);
    let room = 1;
    while (room < length) room *= 2;
    assert.equal(plaintext.length, 4 + room, 'the payload padded to its class');
    assert.ok(plaintext.subarray(4 + length).every((byte) => byte === 0), 'zeros past the payload');
    return decoder.decode(plaintext.subarray(4, 4 + length));
}

/** A payload padded by the same words: what a client seals. */
function padded(payload: string): Uint8Array {
    const bytes = new TextEncoder().encode(payload);
    let room = 1;
    while (room < bytes.length) room *= 2;
    const out = new Uint8Array(4 + room);
    new DataView(out.buffer).setUint32(0, bytes.length);
    out.set(bytes, 4);
    return out;
}

/** What the masker's opener does of an envelope, under a library that shares nothing with the sealer. */
async function opened(compact: string): Promise<string> {
    const { plaintext } = await compactDecrypt(compact, await importJWK(ingress, 'ECDH-ES'), OPENER);
    return unpadded(plaintext);
}

test('the TypeScript package\'s envelope opens under jose; a changed header, which the AEAD covers, does not', async () => {
    const payload = '{"content":"TEST: café","memoryId":"0123456789abcdef0123456789abcdef"}';
    const compact = await sealEnvelope({
        ingressKey: { kid: ingress.thumbprint, jwk: { kty: ingress.kty, crv: ingress.crv, x: ingress.x, y: ingress.y } }, workspace: projectIdOf('demo'), spaces: [spaceIdOf('s1')],
        bearer: `gbs_${'A'.repeat(43)}`, operation: 'ingest', consent: { mode: 'masked' }, idempotencyKey: '00000000-0000-4000-8000-000000000001', iat: 1_800_000_000, payload,
    });
    assert.equal(await opened(compact), payload);
    const [head, ...rest] = compact.split('.');
    const changed = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(head as string, 'base64url').toString('utf8')), sp: [spaceIdOf('s2')] })).toString('base64url');
    await assert.rejects(opened([changed, ...rest].join('.')));
});

test('every envelope of the vectors, which the Python twin writes byte for byte, opens under the same opener', async () => {
    assert.ok(vectors.envelopes.length > 0);
    for (const { name, payload, compact } of vectors.envelopes) assert.equal(await opened(compact), payload, name);
});

test('every proof of the vectors verifies under jose, the detached one over the envelope\'s bytes; the TypeScript package\'s too', async () => {
    const clientKey = await importJWK({ kty: client.kty, crv: client.crv, x: client.x, y: client.y }, 'ES256');
    const options = { algorithms: ['ES256'] };
    for (const { name, compact } of [...vectors.requestProofs, ...vectors.exchangeProofs]) await assert.doesNotReject(compactVerify(compact, clientKey, options), name);
    const next = vectors.keys.next as VectorKey;
    const nextKey = await importJWK({ kty: next.kty, crv: next.crv, x: next.x, y: next.y }, 'ES256');
    for (const { name, oldKeyProof, newKeyProof } of vectors.rotationProofs) {
        await assert.doesNotReject(compactVerify(oldKeyProof, clientKey, options), name);
        await assert.doesNotReject(compactVerify(newKeyProof, nextKey, options), name);
    }
    const detached = (proof: string, envelope: string) => {
        const [protectedSegment, , signature] = proof.split('.');
        return flattenedVerify({ protected: protectedSegment as string, signature: signature as string, payload: Buffer.from(envelope, 'utf8').toString('base64url') }, clientKey, options);
    };
    for (const { name, envelope, compact } of vectors.envelopeProofs) await assert.doesNotReject(detached(compact, envelope), name);
    const key = await importClientKey(client);
    const origin = 'https://api.example.test';
    const bearer = `gbs_${'A'.repeat(43)}`;
    const iat = 1_800_000_000;
    await assert.doesNotReject(compactVerify(await requestProof(key, { method: 'GET', origin, target: '/v1/credentials/current', iat, bearer }), clientKey, options));
    await assert.doesNotReject(compactVerify(await exchangeProof(key, { origin, iat, providerToken: 'TEST' }), clientKey, options));
    const fresh = await generateClientKey();
    await assert.doesNotReject(compactVerify((await rotationProofs(key, fresh, { origin, iat, bearer })).oldKeyProof, clientKey, options));
    await assert.doesNotReject(detached(await envelopeProof(key, 'A.B.C', { origin, target: '/v1/projects/p/search', endUser: 'user-42' }), 'A.B.C'));
});

test('an envelope jose seals, its header in jose\'s spelling and not its canonical JSON, the server\'s reader refuses; jose opens it, the control', async () => {
    const header = {
        typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, kid: ingress.thumbprint, ws: projectIdOf('demo'), sp: [spaceIdOf('s1')], sid: 'a'.repeat(64), op: 'ingest', ph: 'create',
        consent: { mode: 'masked' }, mid: '00112233-4455-4677-8899-aabbccddeeff', iat: 1_800_000_000, exp: 1_800_000_060,
    };
    const compact = await new CompactEncrypt(padded('TEST')).setProtectedHeader(header)
        .encrypt(await importJWK({ kty: ingress.kty, crv: ingress.crv, x: ingress.x, y: ingress.y }, 'ECDH-ES'));
    assert.deepEqual(readEnvelope(compact), { ok: false, code: 'envelope_malformed' });
    assert.equal(await opened(compact), 'TEST');
});

test('every honest reply of the vectors opens under jose to its plaintext; a reply jose encrypts with the profile\'s header opens under the client\'s opener, and one with a member more does not', async () => {
    assert.ok(vectors.replies.honest.length > 0);
    for (const { name, replyKey, plaintext, compact } of vectors.replies.honest) {
        const opened = await compactDecrypt(compact, await importJWK(vectors.keys[replyKey] as VectorKey, 'ECDH-ES'), OPENER);
        assert.equal(decoder.decode(opened.plaintext), plaintext, name);
        assert.equal(opened.protectedHeader.typ, 'gbcrep+jwe', name);
    }
    const reply = vectors.keys.reply as VectorKey;
    const proof = 'TEST.request.proof';
    const header = {
        alg: 'ECDH-ES', enc: 'A256GCM', typ: 'gbcrep+jwe', cty: 'application/json', kid: reply.thumbprint, gbr: 'gbcrep/1', op: 'createEdgeToken',
        rqh: createHash('sha256').update(proof).digest('base64url'),
    };
    const replyPublic = await importJWK({ kty: reply.kty, crv: reply.crv, x: reply.x, y: reply.y }, 'ECDH-ES');
    const encrypted = (protectedHeader: typeof header & { readonly note?: string }) => new CompactEncrypt(new TextEncoder().encode('{"token":"TEST"}')).setProtectedHeader(protectedHeader).encrypt(replyPublic);
    const expected = { replyKey: await importAgreementKey(reply), operationId: 'createEdgeToken', proof };
    // jose writes epk itself, after the members it is given: the header's bytes in another order than the core's, read as they came.
    const opened = await openReply(JSON.stringify({ reply: await encrypted(header) }), expected);
    assert.ok(opened.ok && decoder.decode(opened.plaintext) === '{"token":"TEST"}');
    assert.deepEqual(await openReply(JSON.stringify({ reply: await encrypted({ ...header, note: 'TEST' }) }), expected), { ok: false, code: 'reply_malformed' });
});
