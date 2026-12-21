// An API key's bearer as a request presents it, with no server: the bearer's shape, which a statement is sent for alone;
// and the proof a statement compares, the bearer's digest and the thumbprint of the client's key it is bound to. The key's
// row, the schema's derivation of the thumbprint and the two tests a bearer secret's first writer owes are on Postgres
// (services/core/src/repositories/apiKeys.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { bearerSecretHash, mintBearerSecret } from '../bearer/bearerSecret.ts';
import { API_KEY_BEARER_PREFIX, isApiKeyBearer, mintApiKeyBearer, proveApiKey } from './apiKeys.ts';

/** RFC 9449's example `jkt`: the thumbprint its tokens bind to the P-256 key of its proofs. */
const RFC9449_JKT = '0ZcOCORZNYy-DWpqq30jZyJGHTN0d2HglBV3uiguA4I';

test('a key\'s bearer is gbk_ and the session\'s secret: 43 base64url characters that decode to 32 bytes, a new one each time', () => {
    assert.equal(API_KEY_BEARER_PREFIX, 'gbk_');
    const seen = new Set<string>();
    for (let i = 0; i < 1_000; i++) {
        const bearer = mintApiKeyBearer();
        assert.match(bearer, /^gbk_[A-Za-z0-9_-]{43}$/);
        assert.equal(Buffer.from(bearer.slice(4), 'base64url').length, 32);
        assert.ok(isApiKeyBearer(bearer));
        seen.add(bearer);
    }
    assert.equal(seen.size, 1_000);
});

test('only a key\'s shape is a key: a session\'s bearer, a digest, the secret alone and every other spelling are refused unread', () => {
    const bearer = mintApiKeyBearer();
    const secret = bearer.slice(4);
    for (const other of [
        `gbs_${secret}`, secret, bearerSecretHash(bearer), `GBK_${secret}`, `gbk-${secret}`, `gbk_gbk_${secret}`, `${bearer}=`,
        `${bearer} `, ` ${bearer}`, `${bearer}A`, bearer.slice(0, -1), `gbk_${Buffer.from(secret, 'base64url').toString('base64')}`,
        `gbk_${secret.slice(0, -1)}+`, `gbk_${secret.slice(0, -1)}${String.fromCharCode(0xe9)}`, '', 'gbk_',
    ]) {
        assert.equal(isApiKeyBearer(other), false, JSON.stringify(other));
        assert.equal(proveApiKey(other, RFC9449_JKT, 0), null, JSON.stringify(other));
    }
    assert.equal(isApiKeyBearer(42 as unknown as string), false, 'a value that is no string');
    // The control: the bearer itself, and a session secret given the key's prefix, are of the shape.
    assert.ok(isApiKeyBearer(bearer));
    assert.ok(isApiKeyBearer(`gbk_${mintBearerSecret()}`));
});

test('a proof is the digest of the whole bearer, computed here on its own, and the thumbprint the request\'s proof verified with', () => {
    const bearer = mintApiKeyBearer();
    const proof = proveApiKey(bearer, RFC9449_JKT, 1_700_000_000_000);
    assert.ok(proof !== null);
    assert.equal(proof.tokenHash, createHash('sha256').update(Buffer.from(bearer, 'ascii')).digest('hex'));
    assert.notEqual(proof.tokenHash, createHash('sha256').update(Buffer.from(bearer.slice(4), 'ascii')).digest('hex'), 'the prefix is hashed with the secret');
    assert.equal(proof.thumbprint, RFC9449_JKT);
    assert.equal(proof.at, 1_700_000_000_000);
    assert.ok(Object.isFrozen(proof));
    assert.ok(!Object.values(proof).includes(bearer), 'the bearer is in no member of the proof');
});

test('no proof without a thumbprint of a thumbprint\'s shape: a request whose proof verified nothing presents no key that could hold', () => {
    const bearer = mintApiKeyBearer();
    for (const thumbprint of [null, '', RFC9449_JKT.slice(0, -1), `${RFC9449_JKT}A`, `${RFC9449_JKT.slice(0, -1)}+`, `${RFC9449_JKT.slice(0, -1)}=`,
        Buffer.from(RFC9449_JKT, 'base64url').toString('hex')]) {
        assert.equal(proveApiKey(bearer, thumbprint, 0), null, JSON.stringify(thumbprint));
    }
    assert.notEqual(proveApiKey(bearer, RFC9449_JKT, 0), null, 'the control');
});

test('an instant that is not epoch milliseconds is a fault, and no proof is made on it', () => {
    const bearer = mintApiKeyBearer();
    for (const at of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2]) {
        assert.throws(() => proveApiKey(bearer, RFC9449_JKT, at), TypeError, String(at));
    }
    assert.notEqual(proveApiKey(bearer, RFC9449_JKT, 0), null, 'the control: the epoch itself is an instant');
});
