// The generator and the derivation of a bearer secret: 32 bytes from the CSPRNG, one SHA-256 of the whole secret
// as it is presented, in lowercase hex. Each writer of one owes two tests of its own on Postgres -- the row read back,
// and the stored hash presented as the bearer refused --: the session's (services/core/src/session/sessions.test.ts)
// and an API key's (services/core/src/repositories/apiKeys.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import crypto, { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { BEARER_SECRET_BYTES, BEARER_SECRET_LENGTH, bearerSecretHash, mintBearerSecret } from './bearerSecret.ts';

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const HEX_DIGEST = /^[a-f0-9]{64}$/;

test('a secret is the bytes node:crypto\'s randomBytes draws, 32 of them, written in base64url with no padding', () => {
    // The module's own import is a live binding to the builtin's export, which syncBuiltinESMExports updates.
    const drawn: number[] = [];
    const real = crypto.randomBytes;
    crypto.randomBytes = ((size: number) => {
        drawn.push(size);
        return Buffer.alloc(size, 0xab);
    }) as typeof crypto.randomBytes;
    syncBuiltinESMExports();
    let secret: string;
    try {
        secret = mintBearerSecret();
    } finally {
        crypto.randomBytes = real;
        syncBuiltinESMExports();
    }
    assert.deepEqual(drawn, [32]);
    assert.equal(BEARER_SECRET_BYTES, 32);
    assert.equal(secret, Buffer.alloc(32, 0xab).toString('base64url'));
    // The control: with the platform's generator back, the same call draws other bytes.
    assert.notEqual(mintBearerSecret(), secret);
});

test('every secret minted is 43 characters of base64url that decode to exactly 32 bytes and encode back to themselves', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
        const secret = mintBearerSecret();
        assert.equal(secret.length, BEARER_SECRET_LENGTH);
        assert.match(secret, BASE64URL);
        const bytes = Buffer.from(secret, 'base64url');
        assert.equal(bytes.length, BEARER_SECRET_BYTES);
        assert.equal(bytes.toString('base64url'), secret);
        seen.add(secret);
    }
    assert.equal(BEARER_SECRET_LENGTH, 43);
    assert.equal(seen.size, 10_000);
});

test('a secret has no digest\'s shape, so a writer that stored it in clear is refused by a hash column\'s format CHECK', () => {
    for (let i = 0; i < 1_000; i++) {
        const secret = mintBearerSecret();
        assert.doesNotMatch(secret, HEX_DIGEST);
        assert.match(bearerSecretHash(secret), HEX_DIGEST);
    }
});

test('the derivation is the SHA-256 of the string\'s UTF-8 encoding, in lowercase hex', () => {
    // FIPS 180-2's own vectors, written out, so that a derivation and a check that share a mistake are both seen wrong.
    assert.equal(bearerSecretHash(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    assert.equal(bearerSecretHash('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    // Past ASCII, the UTF-8 encoding: U+00E9 is the two bytes C3 A9.
    assert.equal(bearerSecretHash('\u00e9'), createHash('sha256').update(Buffer.from([0xc3, 0xa9])).digest('hex'));
    // An unpaired surrogate is encoded as U+FFFD, so two such strings share a digest: no minted secret holds one, being base64url.
    assert.equal(bearerSecretHash('\ud800'), bearerSecretHash('\ufffd'));
    const secret = mintBearerSecret();
    const digest = bearerSecretHash(secret);
    assert.equal(digest, createHash('sha256').update(Buffer.from(secret, 'ascii')).digest('hex'));
    assert.equal(digest, digest.toLowerCase());
    assert.equal(bearerSecretHash(secret), digest);
    assert.notEqual(bearerSecretHash(digest), digest);
});

test('a spelling other than the one minted hashes to another digest, though it decodes to the same bytes', () => {
    const secret = mintBearerSecret();
    const last = secret.at(-1) ?? '';
    // The last character holds 4 bits of the 32nd byte and 2 bits nothing reads: setting those decodes the same.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const other = alphabet[alphabet.indexOf(last) ^ 1];
    const spellings = [`${secret.slice(0, -1)}${other}`, `${secret}=`, ` ${secret}`, `${secret}\n`];
    for (const spelling of spellings) {
        assert.ok(Buffer.from(spelling.trim().replace(/=+$/, ''), 'base64url').equals(Buffer.from(secret, 'base64url')), JSON.stringify(spelling));
        assert.notEqual(bearerSecretHash(spelling), bearerSecretHash(secret), JSON.stringify(spelling));
    }
});
