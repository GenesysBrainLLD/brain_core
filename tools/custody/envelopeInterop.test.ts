// The envelope gbenv/1 against a JOSE library: jose 6.2.12 seals with ECDH-ES and A256GCM, the masker's opener opens it, and jose opens what the masker's suites seal, each by RFC 7518 section 4.6 written
// by another hand; another key, or a header rewritten, opens nothing (the control). The masker is built on node:crypto alone, the Concat KDF by hand: this is what holds it to the standard. A header in jose's
// spelling is no header the reader takes, which holds it to its canonical JSON. The plaintext jose seals is the padded content (packages/seal, envelopePlaintext), and the opener opens the
// clients' vectors to their payloads. It lives under tools/ because jose is a package no module of the masker may reach (gate 2, masker-reaches-no-package).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateKey, generateKeyPairSync, randomUUID, type JsonWebKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompactEncrypt, compactDecrypt } from 'jose';
import { canonicalHeaderJson } from '../../packages/anchor/src/canonicalJson.ts';
import { envelopePlaintext, readEnvelope } from '../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { openEnvelopeContent } from '../../services/masker/src/envelope/open.ts';
import { sealEnvelope, sealToKey } from '../../services/masker/src/envelope/testing/seal.ts';

const header = {
    typ: 'gb-sealed+jwe', cty: 'application/json', alg: 'ECDH-ES', enc: 'A256GCM', v: 1, ws: projectIdOf('acme'), sp: [spaceIdOf('ops')], sid: 'a'.repeat(64), op: 'ingest', ph: 'create',
    consent: { mode: 'masked' }, idk: randomUUID(), mid: randomUUID(), iat: 1_800_000_000, exp: 1_800_000_060,
};
const CLEAR = new TextEncoder().encode('{"memoryId":"0123456789abcdef0123456789abcdef","content":"café"}');

test('the masker opens what jose sealed, under the header jose wrote; jose opens what the suites seal; another key opens neither', async () => {
    const ingress = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const to = sealToKey(ingress.publicKey);
    const fromJose = await new CompactEncrypt(envelopePlaintext(CLEAR)).setProtectedHeader({ ...header, kid: to.kid }).encrypt(ingress.publicKey);
    assert.deepEqual(readEnvelope(fromJose), { ok: false, code: 'envelope_malformed' }, 'jose\'s spelling of the header, not its canonical JSON');
    // The opener under the standard, on jose's segments as the reader would hand them were the header canonical.
    const [joseSegment, , iv, ciphertext, tag] = fromJose.split('.') as [string, string, string, string, string];
    const read = { ok: true as const, header: JSON.parse(Buffer.from(joseSegment, 'base64url').toString('utf8')), protectedSegment: joseSegment,
        iv: new Uint8Array(Buffer.from(iv, 'base64url')), ciphertext: new Uint8Array(Buffer.from(ciphertext, 'base64url')), tag: new Uint8Array(Buffer.from(tag, 'base64url')) };
    assert.deepEqual(openEnvelopeContent(read, ingress.privateKey), CLEAR);
    assert.equal(openEnvelopeContent(read, stranger.privateKey), null, 'another key');
    const ours = sealEnvelope({ to, header, raw: CLEAR });
    const opened = await compactDecrypt(ours, ingress.privateKey);
    assert.deepEqual(new Uint8Array(opened.plaintext), envelopePlaintext(CLEAR), 'the content padded to its class, its length inside');
    assert.equal(opened.protectedHeader.ws, projectIdOf('acme'));
    await assert.rejects(() => compactDecrypt(ours, stranger.privateKey));
    // A header the suites sealed, its Space rewritten by the core in the canonical spelling: the reader takes it, and the protected
    // segment being the associated data, the tag fails, for both.
    const [segment, ...rest] = ours.split('.');
    const rewritten = [Buffer.from(canonicalHeaderJson({ ...JSON.parse(Buffer.from(segment!, 'base64url').toString('utf8')), sp: [spaceIdOf('hr')] }), 'utf8').toString('base64url'), ...rest].join('.');
    const moved = readEnvelope(rewritten);
    assert.ok(moved.ok);
    assert.equal(openEnvelopeContent(moved, ingress.privateKey), null);
    await assert.rejects(() => compactDecrypt(rewritten, ingress.privateKey));
});

test('@lesson the masker opens what jose sealed only as a client pads it: the bare content, or one padded past its class, is no plaintext it reads', async () => {
    const ingress = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const to = sealToKey(ingress.publicKey);
    const opening = async (plaintext: Uint8Array) => {
        const [segment, , iv, ciphertext, tag] = (await new CompactEncrypt(plaintext).setProtectedHeader({ ...header, kid: to.kid }).encrypt(ingress.publicKey)).split('.') as [string, string, string, string, string];
        const read = { ok: true as const, header: JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')), protectedSegment: segment,
            iv: new Uint8Array(Buffer.from(iv, 'base64url')), ciphertext: new Uint8Array(Buffer.from(ciphertext, 'base64url')), tag: new Uint8Array(Buffer.from(tag, 'base64url')) };
        return openEnvelopeContent(read, ingress.privateKey);
    };
    assert.deepEqual(await opening(envelopePlaintext(CLEAR)), CLEAR, 'the control');
    assert.equal(await opening(CLEAR), null, 'the bare content');
    const wider = new Uint8Array(4 + 2 * (envelopePlaintext(CLEAR).length - 4));
    wider.set(envelopePlaintext(CLEAR));
    assert.equal(await opening(wider), null, 'a room past its class');
});

test('@lesson the masker opens the clients\' vectors to their payloads, each sealed by the vectors\' writer as both clients seal it', () => {
    const vectors = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'packages', 'client', 'vectors.json'), 'utf8')) as {
        readonly keys: Readonly<Record<string, JsonWebKey>>; readonly envelopes: ReadonlyArray<{ readonly name: string; readonly payload: string; readonly compact: string }>;
    };
    const ingress = createPrivateKey({ key: { ...vectors.keys.ingress, kty: 'EC', crv: 'P-256' } as JsonWebKey, format: 'jwk' });
    assert.ok(vectors.envelopes.length >= 4);
    for (const c of vectors.envelopes) {
        const read = readEnvelope(c.compact);
        assert.ok(read.ok, c.name);
        assert.equal(new TextDecoder().decode(openEnvelopeContent(read, ingress) ?? new Uint8Array()), c.payload, c.name);
    }
});
