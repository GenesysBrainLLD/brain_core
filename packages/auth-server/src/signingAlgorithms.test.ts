// @lesson — `keyTypeMatches` has a test of its own: through parseKeySet alone, its body replaced by `return true` is green.
//
// There it is REDUNDANT: the library's own key import refuses the mismatched key and the pair ends up absent either way.
// Same refusal, same reason, nothing red. The end-to-end property is pinned twice over; WHICH layer enforces it is pinned
// here, for this package does not rest on a library's internal behaviour for a key-type check, and deleting the function
// is red here instead of nowhere.
//
// It is also the table that the end-to-end round trip in oidcVerifier.test.ts proves is
// correct: a wrong row there would make the key set hold no pair for that algorithm.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    SIGNING_ALGORITHMS, SUPPORTED_ALGORITHMS, isSigningAlgorithm, keyTypeMatches,
} from './signingAlgorithms.ts';

test('an RSA algorithm takes an RSA key and nothing else', () => {
    for (const algorithm of ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512'] as const) {
        assert.equal(keyTypeMatches(algorithm, 'RSA', undefined), true);
        // The curve is irrelevant for RSA and must not become a reason to refuse one.
        assert.equal(keyTypeMatches(algorithm, 'RSA', 'P-256'), true);
        for (const kty of ['EC', 'OKP', 'oct', 'AKP', '', undefined, null, 42]) {
            assert.equal(keyTypeMatches(algorithm, kty, undefined), false, `${algorithm} with kty ${String(kty)}`);
        }
    }
});

test('an ECDSA algorithm takes one curve, and only that curve', () => {
    const curves = { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' } as const;
    for (const [algorithm, curve] of Object.entries(curves)) {
        assert.equal(keyTypeMatches(algorithm as keyof typeof curves, 'EC', curve), true);
        for (const other of ['P-256', 'P-384', 'P-521', 'secp256k1', '', undefined]) {
            if (other === curve) continue;
            assert.equal(
                keyTypeMatches(algorithm as keyof typeof curves, 'EC', other), false,
                `${algorithm} must not accept ${String(other)}`,
            );
        }
        assert.equal(keyTypeMatches(algorithm as keyof typeof curves, 'RSA', curve), false);
    }
});

test('the table and the supported list cannot drift apart', () => {
    assert.deepEqual([...SUPPORTED_ALGORITHMS].sort(), Object.keys(SIGNING_ALGORITHMS).sort());
    assert.equal(SUPPORTED_ALGORITHMS.length, 9);
});

test('nothing outside the table is an algorithm', () => {
    for (const algorithm of SUPPORTED_ALGORITHMS) assert.equal(isSigningAlgorithm(algorithm), true);
    for (const other of [
        'none', 'None', 'HS256', 'HS384', 'HS512', 'EdDSA', 'Ed25519', 'rs256', 'RS255',
        '', ' RS256', 'RS256 ', 42, null, undefined, {}, ['RS256'],
        // Inherited members are not table entries: `Object.hasOwn`, not `in`.
        'toString', 'constructor', '__proto__', 'hasOwnProperty',
    ]) {
        assert.equal(isSigningAlgorithm(other), false, `${String(other)} must not be an algorithm`);
    }
});

test('every algorithm names a key type, and accepts the key it names', () => {
    for (const [algorithm, requirement] of Object.entries(SIGNING_ALGORITHMS)) {
        // Read as the widened row rather than the literal one: the union of literal
        // types has no common `crv`, and the point here is to walk the table as data.
        const row: { readonly kty: string; readonly crv?: string } = requirement;
        assert.ok(row.kty, `${algorithm} declares no key type`);
        assert.equal(keyTypeMatches(algorithm as never, row.kty, row.crv), true);
    }
});
