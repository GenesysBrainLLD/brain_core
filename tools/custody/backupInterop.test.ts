// The masker's backup copy (services/masker/src/custody/backup.ts) against a JOSE library: jose 6.2.12 opens the copy the
// masker sealed, its header and its payload as the masker wrote them, and the masker's opener opens a copy jose sealed;
// each refuses under another recipient key (the control), and the masker's opener refuses a jose copy whose payload is
// not the canonical JSON of its document, or whose header holds a member the format does not name. The copy is built on
// node:crypto alone, the Concat KDF of RFC 7518 section 4.6 by hand: this is what holds it to the standard. It lives
// under tools/ because jose is a package no module of the masker may reach (gate 2, masker-reaches-no-package), and gate
// 2 cruises the three roots a deployable lives in, not tools/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { CompactEncrypt, compactDecrypt } from 'jose';
import { thumbprint, type EcPublicJwk } from '../../packages/anchor/src/index.ts';
import { canonicalJson } from '../../services/masker/src/canonicalJson.ts';
import { BACKUP_TYPE, BackupRefused, backupOf, openBackup, sealBackup, softwareRecipient } from '../../services/masker/src/custody/backup.ts';
import { parseSecrets } from '../../services/masker/src/custody/secretStore.ts';
import { NOW_S, testMaterial } from '../../services/masker/src/custody/testing/material.ts';

const p256 = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const publicJwk = (key: KeyObject): EcPublicJwk => {
    const j = key.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: j.x as string, y: j.y as string };
};
const secrets = parseSecrets(testMaterial().text);
const recovery = p256();
const header = { alg: 'ECDH-ES', enc: 'A256GCM', typ: BACKUP_TYPE, cty: 'application/json', kid: thumbprint(publicJwk(recovery.publicKey)) } as const;

/** The payload the masker seals, read back by jose: the canonical JSON of the document. */
async function maskerPayload(): Promise<Uint8Array> {
    return (await compactDecrypt(sealBackup(backupOf(secrets, NOW_S), publicJwk(recovery.publicKey)), recovery.privateKey)).plaintext;
}

function codeOf(f: () => unknown): string {
    try {
        f();
        return 'opened';
    } catch (error) {
        if (error instanceof BackupRefused) return error.code;
        throw error;
    }
}

test('jose opens the masker\'s copy: the header as the masker sealed it, the payload the canonical JSON of the K_wrap ring', async () => {
    const compact = sealBackup(backupOf(secrets, NOW_S), publicJwk(recovery.publicKey));
    const { plaintext, protectedHeader } = await compactDecrypt(compact, recovery.privateKey);
    assert.deepEqual({ ...protectedHeader, epk: undefined }, { ...header, epk: undefined });
    const text = new TextDecoder().decode(plaintext);
    const payload = JSON.parse(text);
    assert.equal(canonicalJson(payload), text);
    assert.equal(payload.wrapKeys.current, secrets.wrapKeys.current);
    await assert.rejects(compactDecrypt(compact, p256().privateKey), 'the control: jose opens it with the recovery key alone');
});

test('the masker opens a copy jose sealed, under the recovery key alone', async () => {
    const jwe = await new CompactEncrypt(await maskerPayload()).setProtectedHeader(header).encrypt(recovery.publicKey);
    const opened = openBackup(jwe, softwareRecipient(recovery.privateKey));
    assert.equal(opened.env, secrets.env);
    assert.equal(opened.created, NOW_S);
    assert.deepEqual([...opened.wrapKeys.keys], [...secrets.wrapKeys.keys]);
    assert.equal(codeOf(() => openBackup(jwe, softwareRecipient(p256().privateKey))), 'backup_key_unknown');
});

// @lesson -- a copy that carried X25519 keys would restore keys the masker does not hold: a gbbackup/1 copy holds K_wrap's ring alone.
test('@lesson a copy holds K_wrap\'s ring alone: jose reads the masker\'s payload as exactly created, env, format and wrapKeys, and the masker refuses a copy jose sealed whose payload holds X25519 keys besides', async () => {
    const text = new TextDecoder().decode(await maskerPayload());
    const payload = JSON.parse(text) as Record<string, unknown>;
    assert.deepEqual(Object.keys(payload).sort(), ['created', 'env', 'format', 'wrapKeys']);
    const { x, d } = generateKeyPairSync('x25519').privateKey.export({ format: 'jwk' });
    const kid = createHash('sha256').update(canonicalJson({ crv: 'X25519', kty: 'OKP', x })).digest('base64url');
    const held = canonicalJson({ ...payload, wrapX25519: [{ jwk: { crv: 'X25519', d, kty: 'OKP', x }, kid, state: 'in_service' }] });
    const sealed = (plaintext: string) => new CompactEncrypt(new TextEncoder().encode(plaintext)).setProtectedHeader(header).encrypt(recovery.publicKey);
    const [heldJwe, ringJwe] = [await sealed(held), await sealed(text)];
    const recipient = softwareRecipient(recovery.privateKey);
    assert.equal(codeOf(() => openBackup(heldJwe, recipient)), 'backup_malformed', 'a payload that holds X25519 keys besides');
    assert.equal(codeOf(() => openBackup(ringJwe, recipient)), 'opened', 'the control: the same copy, K_wrap\'s ring alone');
});

test('the masker refuses a jose copy whose payload is not canonical JSON, or whose header holds a member the format does not name', async () => {
    const payload = await maskerPayload();
    const loose = new TextEncoder().encode(JSON.stringify(JSON.parse(new TextDecoder().decode(payload)), null, 2));
    const recipient = softwareRecipient(recovery.privateKey);
    const looseJwe = await new CompactEncrypt(loose).setProtectedHeader(header).encrypt(recovery.publicKey);
    assert.equal(codeOf(() => openBackup(looseJwe, recipient)), 'backup_malformed', 'whitespace in the payload: another text of the document');
    const widened = await new CompactEncrypt(payload).setProtectedHeader({ ...header, note: 'x' }).encrypt(recovery.publicKey);
    assert.equal(codeOf(() => openBackup(widened, recipient)), 'backup_malformed', 'a member the header does not name');
    const plain = await new CompactEncrypt(payload).setProtectedHeader(header).encrypt(recovery.publicKey);
    assert.equal(codeOf(() => openBackup(plain, recipient)), 'opened', 'the control: the same payload and header open');
    // @lesson -- authentic under its tag, a payload holding what no document holds is a refusal of the format's, backup_malformed,
    // never a raw TypeError or RangeError of the canonical writer.
    const encoder = new TextEncoder();
    const infinite = await new CompactEncrypt(encoder.encode('{"created":1e999}')).setProtectedHeader(header).encrypt(recovery.publicKey);
    assert.equal(codeOf(() => openBackup(infinite, recipient)), 'backup_malformed', 'a number past a double');
    const deep = await new CompactEncrypt(encoder.encode(`${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}`)).setProtectedHeader(header).encrypt(recovery.publicKey);
    assert.equal(codeOf(() => openBackup(deep, recipient)), 'backup_malformed', 'a nesting past a document\'s');
});
