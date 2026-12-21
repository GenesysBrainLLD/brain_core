// TEST MATERIAL ONLY. A signer of proofs in any form, the honest and the hostile, for the suites of the proofs' readers and of
// the routes that read them: a member taken out or changed, a payload in another spelling, a private part in the `jwk`, a
// signature of another key. The honest client is packages/client, on WebCrypto: this shares no line with it, and what a
// suite needs here is what no client would write. A key made here is a test's, in its memory.

import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { canonicalJson, thumbprint, type EcPublicJwk } from '../../../anchor/src/index.ts';
import { KEY_PROOF_TYP, REQUEST_PROOF_TYP, ROTATION_PROOF_TYP, effectHeadersDigest, sha256Base64url } from '../index.ts';

/** A P-256 key pair of a test's: the private half, the public JWK with exactly its RFC 7638 members, its thumbprint, and `d`. */
export type TestKey = { readonly privateKey: KeyObject; readonly jwk: EcPublicJwk; readonly thumbprint: string; readonly d: string };

export function newTestKey(): TestKey {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const { x, y } = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
    const jwk: EcPublicJwk = Object.freeze({ kty: 'EC', crv: 'P-256', x, y });
    return Object.freeze({ privateKey, jwk, thumbprint: thumbprint(jwk), d: (privateKey.export({ format: 'jwk' }) as { d: string }).d });
}

const segment = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');

/** A compact JWS over a header and a payload as they are given: an object's the canonical JSON, a text its own bytes, whatever it holds. */
export function signedCompact(key: Pick<TestKey, 'privateKey'>, header: unknown, payload: unknown): string {
    const text = (value: unknown) => (typeof value === 'string' ? value : canonicalJson(value));
    const input = `${segment(typeof header === 'string' ? header : JSON.stringify(header))}.${segment(text(payload))}`;
    return `${input}.${sign('sha256', Buffer.from(input, 'ascii'), { key: key.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

/** What a request's proof says of its request: every member by default the honest one. */
export type RequestProofMembers = {
    readonly method: string;
    /** The whole URL: an origin of the configured ones and the target as sent. */
    readonly htu: string;
    readonly iat: number;
    readonly bearer: string;
    readonly body?: Uint8Array | string;
    readonly headers?: Readonly<Record<string, string>>;
};

/** A request's proof in the form the server reads, with `change` applied to its header and its payload: a hostile one's door. */
export function requestProofOf(key: TestKey, members: RequestProofMembers, change: { readonly header?: (header: Record<string, unknown>) => unknown; readonly payload?: (payload: Record<string, unknown>) => unknown } = {}): string {
    const header = { alg: 'ES256', jwk: key.jwk, typ: REQUEST_PROOF_TYP };
    const payload: Record<string, unknown> = {
        htm: members.method, htu: members.htu, iat: members.iat, ath: sha256Base64url(members.bearer), hh: effectHeadersDigest(members.headers ?? {}),
        ...(members.body === undefined ? {} : { bh: sha256Base64url(members.body) }),
    };
    return signedCompact(key, change.header?.(header) ?? header, change.payload?.(payload) ?? payload);
}

/** What a rotation's proof signs. */
export type RotationObject = { readonly htu: string; readonly iat?: number; readonly bearer: string; readonly newThumbprint: string; readonly method?: string };

/** One proof of a rotation, of `key`, over the object given, with `change` applied. */
export function rotationProofOf(key: TestKey, object: RotationObject, change: { readonly header?: (header: Record<string, unknown>) => unknown; readonly payload?: (payload: Record<string, unknown>) => unknown } = {}): string {
    const header = { alg: 'ES256', jwk: key.jwk, typ: ROTATION_PROOF_TYP };
    const payload: Record<string, unknown> = {
        htm: object.method ?? 'POST', htu: object.htu, ath: sha256Base64url(object.bearer), new_jkt: object.newThumbprint, ...(object.iat === undefined ? {} : { iat: object.iat }),
    };
    return signedCompact(key, change.header?.(header) ?? header, change.payload?.(payload) ?? payload);
}

/** What a key's proof at its issue signs: the request that binds it. */
export type KeyProofObject = { readonly method?: string; readonly htu: string; readonly iat: number; readonly bearer: string };

/** The proof that `key` is held, for the request that binds it (packages/seal/src/keyProof.ts), with `change` applied. */
export function keyProofOf(key: Pick<TestKey, 'privateKey'>, object: KeyProofObject, change: { readonly header?: (header: Record<string, unknown>) => unknown; readonly payload?: (payload: Record<string, unknown>) => unknown } = {}): string {
    const header = { alg: 'ES256', typ: KEY_PROOF_TYP };
    const payload: Record<string, unknown> = { htm: object.method ?? 'POST', htu: object.htu, iat: object.iat, ath: sha256Base64url(object.bearer) };
    return signedCompact(key, change.header?.(header) ?? header, change.payload?.(payload) ?? payload);
}
