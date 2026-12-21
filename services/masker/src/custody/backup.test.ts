// The backup copy of K_wrap: sealed for a TEST recovery key and opened by it alone, every key and kid of the ring as it was;
// restored on a new masker -- a new custody, from a fresh secret store that holds the restored ring --, which reopens the
// wraps written before; the control, a new masker without the copy, reopens nothing and cannot hold a fresh key under the
// old kid; and a copy refused when malformed, sealed for another recipient, changed in any segment, or restored into
// another environment.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { thumbprint, type EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import { mintTestAnchor } from '../../../../packages/anchor/src/testing/testAnchor.ts';
import {
    BACKUP_FORMAT, BACKUP_TYPE, BackupRefused, MAX_BACKUP_CHARS, backupOf, openBackup, restoredDocument, sealBackup, softwareRecipient,
    type BackupContent,
} from './backup.ts';
import { WRAP_KID_LABEL, WrapRefused } from './gbwrap.ts';
import { freshSymmetricKey, symmetricRing } from './keyring.ts';
import { SecretsRefused, fileSecretStore, parseSecrets, secretsText } from './secretStore.ts';
import { startCustody } from './start.ts';
import { NOW_S, manualClock, storeOf, testMaterial } from './testing/material.ts';

const random = (n: number) => new Uint8Array(randomBytes(n));
const p256 = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const publicJwk = (key: KeyObject): EcPublicJwk => {
    const j = key.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: j.x as string, y: j.y as string };
};

function codeOf(f: () => unknown): string {
    try {
        f();
        return 'opened';
    } catch (error) {
        if (error instanceof BackupRefused || error instanceof WrapRefused || error instanceof SecretsRefused) return error.code;
        throw error;
    }
}

const material = testMaterial(undefined, { wrapKeys: [freshSymmetricKey(WRAP_KID_LABEL, random), freshSymmetricKey(WRAP_KID_LABEL, random)] });
const secrets = parseSecrets(material.text);
const recovery = p256();
const compact = sealBackup(backupOf(secrets, NOW_S), publicJwk(recovery.publicKey));

test('the copy is a JWE compact text, ECDH-ES and A256GCM on P-256 for the recovery key, and opens to the K_wrap ring as it was', () => {
    const parts = compact.split('.');
    assert.equal(parts.length, 5);
    assert.equal(parts[1], '', 'direct key agreement: no wrapped key');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    assert.deepEqual(Object.keys(header).sort(), ['alg', 'cty', 'enc', 'epk', 'kid', 'typ']);
    assert.deepEqual([header.alg, header.enc, header.typ, header.cty, header.kid], ['ECDH-ES', 'A256GCM', BACKUP_TYPE, 'application/json', thumbprint(publicJwk(recovery.publicKey))]);
    assert.deepEqual(Object.keys(header.epk).sort(), ['crv', 'kty', 'x', 'y']);
    const opened = openBackup(compact, softwareRecipient(recovery.privateKey));
    assert.equal(opened.env, 'dev');
    assert.equal(opened.created, NOW_S);
    assert.equal(opened.wrapKeys.current, material.wrapKeys[0].kid);
    assert.deepEqual([...opened.wrapKeys.keys], material.wrapKeys.map((k) => [k.kid, k.key]));
    assert.equal(BACKUP_FORMAT, 'gbbackup/1');
});

// @lesson -- the copy is K_wrap's, the one key whose loss loses every root and epoch key the masker wrapped: restored, it is all a new
// masker takes from it, its own keys and certificates beside it.
test('@lesson restored on a new masker, a copy of K_wrap\'s ring alone reopens the wraps written before, the new masker\'s own keys and certificates beside it; a new masker without it reopens nothing, and holds no fresh key under the old kid', async () => {
    const anchor = mintTestAnchor();
    const a = testMaterial(anchor);
    const clock = manualClock();
    const before = await startCustody({ store: storeOf(a.text), anchor: anchor.spec, clock });
    const root = before.mintWorkspaceRoot('prj_acme');
    const epoch = before.mintSpaceEpochKey('prj_acme', 'space_ops');
    const keys = { root: before.openRoot('prj_acme', root), epoch: before.openEpochKey('prj_acme', 'space_ops', epoch, 'encrypt') };
    const copy = sealBackup(backupOf(parseSecrets(a.text), NOW_S), publicJwk(recovery.publicKey));

    // The masker is lost. The new one: fresh ingress and reply-signing keys, certified, a fresh K_cont, and the K_wrap ring from the copy.
    const content = openBackup(copy, softwareRecipient(recovery.privateKey));
    const b = testMaterial(anchor);
    const restored = restoredDocument(b.document, content);
    assert.deepEqual({ ...restored, wrapKeys: b.document.wrapKeys }, b.document, 'the copy\'s ring, and nothing else, in place of the new masker\'s');
    const dir = mkdtempSync(join(tmpdir(), 'gbbackup-'));
    try {
        const path = join(dir, 'secrets.json');
        writeFileSync(path, secretsText(restored));
        chmodSync(path, 0o600);
        const after = await startCustody({ store: fileSecretStore(path), anchor: anchor.spec, clock });
        assert.equal(after.wrapKid(), before.wrapKid());
        assert.deepEqual(after.openRoot('prj_acme', root), keys.root);
        assert.deepEqual(after.openEpochKey('prj_acme', 'space_ops', epoch, 'encrypt'), keys.epoch);
        assert.notEqual(after.currentReplySigner().kid, before.currentReplySigner().kid, 'a new masker indeed: its own reply key');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }

    // The control: a new masker without the copy, its own fresh K_wrap, reopens none of them.
    const without = await startCustody({ store: storeOf(testMaterial(anchor).text), anchor: anchor.spec, clock });
    assert.equal(codeOf(() => without.openRoot('prj_acme', root)), 'wrap_key_unknown');
    assert.equal(codeOf(() => without.openEpochKey('prj_acme', 'space_ops', epoch, 'encrypt')), 'wrap_key_unknown');
    // Nor can it hold a fresh key under the old kid: the kid is the key's, and the store refuses the pairing.
    const forged = JSON.parse(testMaterial(anchor).text);
    forged.wrapKeys = { current: before.wrapKid(), keys: [{ kid: before.wrapKid(), key: Buffer.from(random(32)).toString('base64url') }] };
    assert.equal(codeOf(() => parseSecrets(JSON.stringify(forged))), 'secrets_kid_mismatch');
});

test('a copy for another recipient is unknown to a recovery key; one whose agreement is not the copy\'s does not open', () => {
    assert.equal(codeOf(() => openBackup(compact, softwareRecipient(p256().privateKey))), 'backup_key_unknown');
    const impostor = softwareRecipient(p256().privateKey);
    assert.equal(codeOf(() => openBackup(compact, { kid: softwareRecipient(recovery.privateKey).kid, agree: impostor.agree })), 'backup_unopenable');
    assert.equal(codeOf(() => openBackup(compact, softwareRecipient(recovery.privateKey))), 'opened', 'the control');
});

test('a copy changed in any segment is refused: the header rewritten or widened, the nonce, the ciphertext or the tag changed, the segments miscounted', () => {
    const [h, , n, c, t] = compact.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const flip = (segment: string) => {
        const b = Buffer.from(segment, 'base64url');
        b[0] ^= 0x01;
        return b.toString('base64url');
    };
    const recipient = softwareRecipient(recovery.privateKey);
    const cases: [string, string, string][] = [
        ['the header in another order: the same members, another text, and the header is the associated data', [enc(Object.fromEntries(Object.entries(header).reverse())), '', n, c, t].join('.'), 'backup_unopenable'],
        ['a member more in the header', [enc({ ...header, zip: 'DEF' }), '', n, c, t].join('.'), 'backup_malformed'],
        ['another typ', [enc({ ...header, typ: 'JWE' }), '', n, c, t].join('.'), 'backup_malformed'],
        ['another alg', [enc({ ...header, alg: 'ECDH-ES+A256KW' }), '', n, c, t].join('.'), 'backup_malformed'],
        ['an epk off the curve', [enc({ ...header, epk: { ...header.epk, y: Buffer.alloc(32, 2).toString('base64url') } }), '', n, c, t].join('.'), 'backup_malformed'],
        ['a wrapped key where there is none', [h, 'AAAA', n, c, t].join('.'), 'backup_malformed'],
        ['four segments', [h, '', n, c].join('.'), 'backup_malformed'],
        ['the nonce changed', [h, '', flip(n), c, t].join('.'), 'backup_unopenable'],
        ['the ciphertext changed', [h, '', n, flip(c), t].join('.'), 'backup_unopenable'],
        ['the tag changed', [h, '', n, c, flip(t)].join('.'), 'backup_unopenable'],
        ['a nonce of 11 bytes', [h, '', Buffer.alloc(11).toString('base64url'), c, t].join('.'), 'backup_malformed'],
    ];
    for (const [name, text, code] of cases) assert.equal(codeOf(() => openBackup(text, recipient)), code, name);
});

test('a copy restored into a masker of another environment is refused', () => {
    const content = openBackup(compact, softwareRecipient(recovery.privateKey));
    const prod = testMaterial(undefined, { env: 'prod' }).document;
    assert.equal(codeOf(() => restoredDocument(prod, content)), 'backup_env_mismatch');
    assert.equal(restoredDocument(material.document, content).wrapKeys.current, content.wrapKeys.current, 'the control: its own environment');
});

test('@lesson a recovery key out of the anchor\'s grammar of a P-256 key is refused at sealing, and no text comes back: six spellings of one key; the canonical one seals and opens', () => {
    // node:crypto takes each spelling as the same key (measured on both runtimes), and a kid thumbprinted from the text
    // given would name no recovery key: the copy would seal, and never open (backup_key_unknown). The recipient is read
    // through the anchor's one grammar of a P-256 key (packages/anchor/src/gbkey.ts, ecPublicKey).
    let key = p256();
    while (!/[-_]/.test(publicJwk(key.publicKey).x)) key = p256();
    const jwk = publicJwk(key.publicKey);
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const spellings: Record<string, EcPublicJwk> = {
        'x padded with =': { ...jwk, x: `${jwk.x}=` },
        'x\'s last character with an unused bit set': { ...jwk, x: `${jwk.x.slice(0, -1)}${ALPHABET[ALPHABET.indexOf(jwk.x.at(-1) as string) | 1]}` },
        'x in base64\'s other alphabet': { ...jwk, x: jwk.x.replaceAll('-', '+').replaceAll('_', '/') },
        'x with a leading zero byte, 33 bytes': { ...jwk, x: Buffer.concat([Buffer.of(0), Buffer.from(jwk.x, 'base64url')]).toString('base64url') },
        'x with a newline at its end': { ...jwk, x: `${jwk.x}\n` },
        'y padded with =': { ...jwk, y: `${jwk.y}=` },
    };
    const content = backupOf(secrets, NOW_S);
    for (const [name, spelled] of Object.entries(spellings)) {
        assert.notDeepEqual(spelled, jwk, name);
        assert.equal(codeOf(() => sealBackup(content, spelled)), 'backup_malformed', name);
    }
    // The control: the key in its one spelling seals, and its recovery key opens the copy.
    const sealed = sealBackup(content, jwk);
    assert.deepEqual([...openBackup(sealed, softwareRecipient(key.privateKey)).wrapKeys.keys], [...secrets.wrapKeys.keys]);
});

test('@lesson a copy the masker seals always reopens: the largest ring that seals opens again, and one key more is refused at sealing, no text returned', () => {
    // A ring of 500 keys sealed to 71,551 characters, past MAX_BACKUP_CHARS, which the opener refused. The bound is the
    // opener's, read by the sealer on the copy it would return.
    const keys = Array.from({ length: 520 }, () => freshSymmetricKey(WRAP_KID_LABEL, random));
    const recipient = publicJwk(recovery.publicKey);
    const withKeys = (n: number): BackupContent => ({ ...backupOf(secrets, NOW_S), wrapKeys: symmetricRing(WRAP_KID_LABEL, keys.slice(0, n), keys[0].kid) });
    const seals = (n: number) => codeOf(() => sealBackup(withKeys(n), recipient)) === 'opened';
    let low = 1;
    let high = keys.length;
    assert.ok(seals(low) && !seals(high), 'one key seals, 520 do not');
    while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (seals(mid)) low = mid;
        else high = mid;
    }
    // The round trip at the bound: the largest copy that seals is within one key's entry of it, and opens.
    const largest = sealBackup(withKeys(low), recipient);
    assert.ok(largest.length <= MAX_BACKUP_CHARS && largest.length > MAX_BACKUP_CHARS - 160, `${largest.length} characters, ${low} keys`);
    assert.deepEqual([...openBackup(largest, softwareRecipient(recovery.privateKey)).wrapKeys.keys.keys()], keys.slice(0, low).map((k) => k.kid));
    // One key past it: refused at sealing, and no text comes back.
    let returned: string | undefined;
    assert.equal(codeOf(() => { returned = sealBackup(withKeys(high), recipient); }), 'backup_malformed');
    assert.equal(returned, undefined);
});

test('a sealer refuses what its opener refuses, by the opener\'s own checks: a content of no environment the format names, or a K_wrap ring whose current kid is none of its keys', () => {
    const content = backupOf(secrets, NOW_S);
    const recipient = publicJwk(recovery.publicKey);
    assert.equal(codeOf(() => sealBackup({ ...content, env: 'production' as never }, recipient)), 'backup_malformed');
    assert.equal(codeOf(() => sealBackup({ ...content, wrapKeys: { ...content.wrapKeys, current: 'A'.repeat(43) } }, recipient)), 'backup_malformed');
    assert.equal(codeOf(() => openBackup(sealBackup(content, recipient), softwareRecipient(recovery.privateKey))), 'opened', 'the control');
});
