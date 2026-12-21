// The proofs of a client's key, as a client signs them (docs/architecture/formats/client.md is the normative text; the server's
// readers are packages/seal): the exchange's, a request's, the rotation's two, a key's at its issue, and the envelope's detached one. Each is
// an ES256 JWS, its signature P1363 as WebCrypto gives it, its payload the canonical JSON of its members. The instant is the
// caller's, `iat` in seconds: the client's clock, which it corrects by a stale answer's Date.
//
// THE URL comes from the client's profile's endpoint, which is canonical, and the request's target as it will send it
// (packages/seal/src/htu.ts): one of the configured origins at the server, or the proof names another request. A client
// follows no redirect with a proof, which names the URL it was signed for.

import { canonicalJson } from '../../anchor/src/canonicalJson.ts';
import { EFFECT_HEADERS, EXCHANGE_CLOSURE, EXCHANGE_PROOF_TYP, KEY_PROOF_TYP, REQUEST_PROOF_TYP, ROTATION_PROOF_TYP } from '../../seal/src/formats.ts';
import { htuOf } from '../../seal/src/htu.ts';
import { buffered, digest, toBase64url, utf8 } from './encoding.ts';
import type { KeyHeld, PublicKeyJwk } from './keys.ts';

const ES256 = { name: 'ECDSA', hash: 'SHA-256' } as const;

/** The `typ` of the envelope's detached proof (packages/seal/src/envelopeProof.ts). */
const ENVELOPE_PROOF_TYP = 'gbenv-proof+jws';

async function signature(key: KeyHeld, input: string): Promise<string> {
    return toBase64url(new Uint8Array(await globalThis.crypto.subtle.sign(ES256, key.privateKey, buffered(utf8(input)))));
}

/** A compact proof of `key`: its protected header and its payload, each the canonical JSON of its members, and the signature. */
async function signedProof(key: KeyHeld, header: Readonly<Record<string, unknown>>, payload: Readonly<Record<string, unknown>>): Promise<string> {
    const input = `${toBase64url(utf8(canonicalJson(header)))}.${toBase64url(utf8(canonicalJson(payload)))}`;
    return `${input}.${await signature(key, input)}`;
}

export type ExchangeProofInput = {
    /** The profile's endpoint: a canonical origin. */
    readonly origin: string;
    /** The exchange's target as it will be sent, '/v1/sessions' unless given. */
    readonly target?: string;
    readonly iat: number;
    readonly providerToken: string;
    /** The closure of a compromise: under the proof, exactly when the body asks for it. */
    readonly closeCompromise?: boolean;
};

/** The exchange's proof: `ath` the SHA-256 of the provider's token, no key in its header, which the body presents. */
export async function exchangeProof(key: KeyHeld, input: ExchangeProofInput): Promise<string> {
    return signedProof(key, { alg: 'ES256', typ: EXCHANGE_PROOF_TYP }, {
        htm: 'POST', htu: htuOf(input.origin, input.target ?? '/v1/sessions'), iat: input.iat, ath: await digest(input.providerToken),
        ...(input.closeCompromise === true ? { closure: EXCHANGE_CLOSURE } : {}),
    });
}

export type RequestProofInput = {
    readonly method: string;
    readonly origin: string;
    /** The path and the query, as the client will send them. */
    readonly target: string;
    readonly iat: number;
    readonly bearer: string;
    /** The body's bytes, as they will be sent; none, or empty, and the proof holds no `bh`. */
    readonly body?: Uint8Array | string;
    /** The request's headers, by their lowercase names: those of the effect are what `hh` covers, each value as it will be sent. */
    readonly headers?: Readonly<Record<string, string>>;
};

/** `hh`: the SHA-256 of the canonical JSON of the headers of the effect a request carries, by their lowercase names. */
export function effectHeadersDigest(headers: Readonly<Record<string, string>> = {}): Promise<string> {
    const present: Record<string, string> = {};
    for (const name of EFFECT_HEADERS) {
        const value = headers[name];
        if (value !== undefined) present[name] = value;
    }
    return digest(canonicalJson(present));
}

/** A request's proof, GB-Request-Proof: the public `jwk` in its protected header. */
export async function requestProof(key: KeyHeld, input: RequestProofInput): Promise<string> {
    const body = typeof input.body === 'string' ? utf8(input.body) : input.body;
    return signedProof(key, { alg: 'ES256', jwk: key.publicJwk, typ: REQUEST_PROOF_TYP }, {
        htm: input.method, htu: htuOf(input.origin, input.target), iat: input.iat, ath: await digest(input.bearer), hh: await effectHeadersDigest(input.headers),
        ...(body === undefined || body.length === 0 ? {} : { bh: await digest(body) }),
    });
}

export type RotationProofInput = {
    readonly origin: string;
    /** The rotation's target, '/v1/sessions/current/rotations' unless given. */
    readonly target?: string;
    readonly iat: number;
    readonly bearer: string;
};

/** A rotation's body: the new key, and each key's proof over the one object, the old key's naming the new one. */
export type RotationRequest = { readonly newClientKey: PublicKeyJwk; readonly oldKeyProof: string; readonly newKeyProof: string };

/** The two proofs of a rotation, ready for its body. */
export async function rotationProofs(oldKey: KeyHeld, newKey: KeyHeld, input: RotationProofInput): Promise<RotationRequest> {
    const object = {
        htm: 'POST', htu: htuOf(input.origin, input.target ?? '/v1/sessions/current/rotations'), iat: input.iat, ath: await digest(input.bearer), new_jkt: newKey.thumbprint,
    };
    return {
        newClientKey: newKey.publicJwk,
        oldKeyProof: await signedProof(oldKey, { alg: 'ES256', jwk: oldKey.publicJwk, typ: ROTATION_PROOF_TYP }, object),
        newKeyProof: await signedProof(newKey, { alg: 'ES256', jwk: newKey.publicJwk, typ: ROTATION_PROOF_TYP }, object),
    };
}

export type KeyProofInput = {
    /** The binding request's method, 'POST' unless given. */
    readonly method?: string;
    readonly origin: string;
    /** The binding request's target as it will be sent, its query included: a dry run is another request. */
    readonly target: string;
    readonly iat: number;
    /** The bearer of the session that asks for the binding. */
    readonly bearer: string;
};

/**
 * A key's proof at its issue, its rotation or its adoption, the body's `clientKeyProof`: signed by the key the body binds, which
 * its header does not carry, over the request that binds it (docs/architecture/formats/client.md, "The proof of a key at its issue").
 */
export async function keyProof(key: KeyHeld, input: KeyProofInput): Promise<string> {
    return signedProof(key, { alg: 'ES256', typ: KEY_PROOF_TYP }, {
        htm: input.method ?? 'POST', htu: htuOf(input.origin, input.target), iat: input.iat, ath: await digest(input.bearer),
    });
}

export type EnvelopeProofInput = {
    readonly origin: string;
    /** The sealed route's path: a sealed route declares no query. */
    readonly target: string;
    /** GB-End-User, when the request sends it: `eu` exactly then. */
    readonly endUser?: string;
};

/**
 * The envelope's detached proof, GB-Envelope-Proof, `<protected>..<signature>`, over the exact bytes of the compact
 * envelope: its header holds `kid`, `htu` and, exactly with GB-End-User, `eu`; the envelope's own header does not change.
 */
export async function envelopeProof(key: KeyHeld, envelope: string, input: EnvelopeProofInput): Promise<string> {
    const header = {
        alg: 'ES256', typ: ENVELOPE_PROOF_TYP, kid: key.thumbprint, htu: htuOf(input.origin, input.target),
        ...(input.endUser === undefined ? {} : { eu: await digest(input.endUser) }),
    };
    const protectedSegment = toBase64url(utf8(canonicalJson(header)));
    return `${protectedSegment}..${await signature(key, `${protectedSegment}.${toBase64url(utf8(envelope))}`)}`;
}
