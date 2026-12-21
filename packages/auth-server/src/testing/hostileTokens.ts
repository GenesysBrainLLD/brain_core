// Key material and tokens for the suites — including the ones a real provider can never mint.
//
// WHY THIS EXISTS AT ALL, AND WHY IT USES NO LIBRARY. A live identity provider is the weakest possible test
// subject for a verifier: it only issues tokens that are correct. What proves a verifier is the expired one, the
// one minted for another audience, the one whose `alg` was rewritten to `none`, the one signed with a key that is
// not in the published set; no product installed yields those, so they are minted here. With the platform's own
// primitives — node:crypto and base64url by hand — never with the library the verifier uses, which the boundary
// rule `oidc-only-behind-the-server-barrier` forbids this file: if the forgeries and the verification shared an
// implementation, a bug in that implementation would cancel itself out and every suite would still be green.

import { Buffer } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import type { SigningAlgorithm } from '../signingAlgorithms.ts';

const { subtle } = webcrypto;

/** WebCrypto parameters per JWS algorithm. The table the fixtures and RFC 7518 agree on. */
const WEB_CRYPTO: Record<SigningAlgorithm, {
    readonly generate: webcrypto.RsaHashedKeyGenParams | webcrypto.EcKeyGenParams;
    readonly sign: webcrypto.AlgorithmIdentifier | webcrypto.RsaPssParams | webcrypto.EcdsaParams;
}> = {
    RS256: { generate: rsa('RSASSA-PKCS1-v1_5', 'SHA-256'), sign: { name: 'RSASSA-PKCS1-v1_5' } },
    RS384: { generate: rsa('RSASSA-PKCS1-v1_5', 'SHA-384'), sign: { name: 'RSASSA-PKCS1-v1_5' } },
    RS512: { generate: rsa('RSASSA-PKCS1-v1_5', 'SHA-512'), sign: { name: 'RSASSA-PKCS1-v1_5' } },
    // RFC 7518 fixes the PSS salt at the hash length, which is also what a provider uses.
    PS256: { generate: rsa('RSA-PSS', 'SHA-256'), sign: { name: 'RSA-PSS', saltLength: 32 } },
    PS384: { generate: rsa('RSA-PSS', 'SHA-384'), sign: { name: 'RSA-PSS', saltLength: 48 } },
    PS512: { generate: rsa('RSA-PSS', 'SHA-512'), sign: { name: 'RSA-PSS', saltLength: 64 } },
    ES256: { generate: { name: 'ECDSA', namedCurve: 'P-256' }, sign: { name: 'ECDSA', hash: 'SHA-256' } },
    ES384: { generate: { name: 'ECDSA', namedCurve: 'P-384' }, sign: { name: 'ECDSA', hash: 'SHA-384' } },
    ES512: { generate: { name: 'ECDSA', namedCurve: 'P-521' }, sign: { name: 'ECDSA', hash: 'SHA-512' } },
};

function rsa(name: string, hash: string): webcrypto.RsaHashedKeyGenParams {
    return { name, hash, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
}

export type JsonObject = Record<string, unknown>;

export type SigningKeyFixture = {
    readonly algorithm: SigningAlgorithm;
    readonly keyId: string;
    /** The public key as the provider would publish it, `kid` included. */
    readonly publicJwk: JsonObject;
    readonly privateKey: InstanceType<typeof CryptoKey>;
};

function segment(value: JsonObject): string {
    return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export async function generateSigningKey(
    algorithm: SigningAlgorithm,
    keyId: string,
): Promise<SigningKeyFixture> {
    const params = WEB_CRYPTO[algorithm];
    const pair = await subtle.generateKey(params.generate, true, ['sign', 'verify']);
    const publicJwk = await subtle.exportKey('jwk', pair.publicKey) as JsonObject;
    return {
        algorithm,
        keyId,
        publicJwk: { ...publicJwk, kid: keyId },
        privateKey: pair.privateKey,
    };
}

/** A key-set document holding exactly these keys, in this order. */
export function keySetDocument(...fixtures: readonly SigningKeyFixture[]): JsonObject {
    return { keys: fixtures.map((f) => f.publicJwk) };
}

/**
 * A token signed with a fixture's private key. `header` is merged over `{ alg, kid }`, so a
 * suite can rewrite either one — which is how the algorithm-confusion and unknown-key-id
 * forgeries are built.
 */
export async function mintToken(
    fixture: SigningKeyFixture,
    claims: JsonObject,
    header: JsonObject = {},
): Promise<string> {
    const signingInput = `${segment({ alg: fixture.algorithm, kid: fixture.keyId, ...header })}`
        + `.${segment(claims)}`;
    const signature = await subtle.sign(
        WEB_CRYPTO[fixture.algorithm].sign,
        fixture.privateKey,
        Buffer.from(signingInput, 'utf8'),
    );
    return `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
}

/** The same header and claims, signed with a key the published set does not hold. */
export async function mintTokenSignedByAnotherKey(
    publishedAs: SigningKeyFixture,
    signedWith: SigningKeyFixture,
    claims: JsonObject,
): Promise<string> {
    const signingInput = `${segment({ alg: publishedAs.algorithm, kid: publishedAs.keyId })}`
        + `.${segment(claims)}`;
    const signature = await subtle.sign(
        WEB_CRYPTO[signedWith.algorithm].sign,
        signedWith.privateKey,
        Buffer.from(signingInput, 'utf8'),
    );
    return `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
}

/**
 * `alg: none` with an empty signature — the forgery that asks a verifier to skip the one
 * step it exists for.
 */
export function mintUnsignedToken(claims: JsonObject, header: JsonObject = {}): string {
    return `${segment({ alg: 'none', kid: 'k1', ...header })}.${segment(claims)}.`;
}

/**
 * HS256 over the signing input, with arbitrary bytes as the shared secret. The classic confusion: the attacker
 * takes the PUBLIC key — which is published, by definition — and uses it as an HMAC secret, betting the verifier
 * will let the token's own header decide whether the key is public or shared.
 */
export async function mintHmacToken(
    secret: Uint8Array,
    claims: JsonObject,
    header: JsonObject = {},
): Promise<string> {
    const key = await subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signingInput = `${segment({ alg: 'HS256', kid: 'k1', ...header })}.${segment(claims)}`;
    const signature = await subtle.sign('HMAC', key, Buffer.from(signingInput, 'utf8'));
    return `${signingInput}.${Buffer.from(signature).toString('base64url')}`;
}

/** The published modulus of an RSA fixture, as the bytes an attacker would reach for. */
export function publicKeyBytes(fixture: SigningKeyFixture): Uint8Array {
    const modulus = fixture.publicJwk.n;
    if (typeof modulus !== 'string') throw new Error('fixture is not an RSA key');
    return new Uint8Array(Buffer.from(modulus, 'base64url'));
}
