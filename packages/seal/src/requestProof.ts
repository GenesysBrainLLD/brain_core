// The proof of a request with no envelope (docs/architecture/formats/client.md): `GB-Request-Proof`, an ES256 JWS
// of the client's key, its public `jwk` in the protected header, `typ` gbreq-proof+jws, over the canonical JSON { htm, htu, iat, ath,
// bh, hh }. A profile of ours, not DPoP: it covers more -- the query in `htu`, the body in `bh`, the headers of the effect in `hh` --,
// and it holds no state against a repeat: within its 60 s it repeats the same request, as the format declares.
// THE VERIFIER, one for the sessions and the API keys, in this order, from the request alone and in memory, before any statement: a
// proof that does not read as the form says is client_proof_invalid; one for another request -- another method, URL, bearer, body or
// header, or past its window --, which its payload says without its signature, client_proof_stale; a signature that does not verify
// with the `jwk` it carries, client_proof_invalid. Whether that `jwk` is the credential's is the statement's, which reads nothing and
// writes nothing for another key (services/core/src/session/ports.ts, SessionProof): what comes out is the thumbprint it is conditioned on.

import { createHash } from 'node:crypto';
import { canonicalJson, encodeBase64url, thumbprint, type EcPublicJwk } from '../../anchor/src/index.ts';
import { EFFECT_HEADERS, REQUEST_PROOF_TYP, withinProofWindow } from './formats.ts';
import { htuNames } from './htu.ts';
import { readSignedProof, signedProofVerifies, type ProofForm } from './signedProof.ts';

export { REQUEST_PROOF_TYP } from './formats.ts';

const FORM: ProofForm = {
    typ: REQUEST_PROOF_TYP,
    carriesKey: true,
    required: { htm: 'method', htu: 'url', iat: 'instant', ath: 'digest', hh: 'digest' },
    optional: { bh: 'digest' },
};

/** The SHA-256 in base64url: `ath` of a bearer, `bh` of a body's bytes, `eu` of GB-End-User. */
export function sha256Base64url(value: string | Uint8Array): string {
    return encodeBase64url(createHash('sha256').update(value).digest());
}

/**
 * `hh`: the SHA-256 in base64url of the canonical JSON of an object of the headers of the effect a request carries, by
 * their lowercase names, each value as received; the empty object's when it carries none. A header's value that is no
 * text, which Node hands for no header of these, reads as absent.
 */
export function effectHeadersDigest(headers: Readonly<Record<string, string | readonly string[] | undefined>>): string {
    const present: Record<string, string> = {};
    for (const name of EFFECT_HEADERS) {
        const value = headers[name];
        if (typeof value === 'string') present[name] = value;
    }
    return sha256Base64url(canonicalJson(present));
}

/** The request a proof is compared with: as it came, never normalized. */
export type RequestUnderProof = {
    readonly method: string;
    /** The request target as received, its query and its slashes as the client sent them. */
    readonly target: string;
    /** The bearer the request presents. */
    readonly bearer: string;
    /** The body's bytes as they came; undefined when none was sent. */
    readonly body: Uint8Array | undefined;
    /** The request's headers, as Node parsed them. */
    readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
};

export type RequestProofRefusal = 'client_proof_invalid' | 'client_proof_stale';

export type RequestProofVerdict =
    | { readonly ok: true; readonly jwk: EcPublicJwk; readonly thumbprint: string }
    | { readonly ok: false; readonly refusal: RequestProofRefusal };

/** A proof the header carried, against the request, the configured origins and the instant: its form, its request, then its signature. */
export function verifyRequestProof(proof: unknown, request: RequestUnderProof, origins: readonly string[], nowMs: number): RequestProofVerdict {
    const read = readSignedProof(proof, FORM);
    if (!read.ok) return { ok: false, refusal: 'client_proof_invalid' };
    const { htm, htu, iat, ath, bh, hh } = read.payload;
    const forAnotherRequest = htm !== request.method || !htuNames(htu, origins, request.target) || ath !== sha256Base64url(request.bearer)
        || bh !== (request.body === undefined ? undefined : sha256Base64url(request.body)) || hh !== effectHeadersDigest(request.headers)
        || !withinProofWindow(iat as number, nowMs);
    if (forAnotherRequest) return { ok: false, refusal: 'client_proof_stale' };
    const jwk = read.jwk as EcPublicJwk;
    if (!signedProofVerifies(read, jwk)) return { ok: false, refusal: 'client_proof_invalid' };
    return { ok: true, jwk, thumbprint: thumbprint(jwk) };
}

/** What a request's proof signs for, as its payload says it: the method, the URL with its query, and the instant it was made at. */
export type SignedRequest = { readonly htm: string; readonly htu: string; readonly iat: number };

/**
 * What a request's proof signs for, read as its form says, where it carries the key of `keyThumbprint`, signs `body`'s bytes (`bh`) and
 * verifies with that key; null otherwise: what the masker reads of a request the core verified whole, held to the request it renders before
 * it takes a value off its body -- a reply key it seals for.
 */
export function signedRequestOf(proof: unknown, body: Uint8Array, keyThumbprint: string): SignedRequest | null {
    const read = readSignedProof(proof, FORM);
    if (!read.ok) return null;
    const jwk = read.jwk as EcPublicJwk;
    if (thumbprint(jwk) !== keyThumbprint || read.payload.bh !== sha256Base64url(body) || !signedProofVerifies(read, jwk)) return null;
    const { htm, htu, iat } = read.payload;
    return { htm: htm as string, htu: htu as string, iat: iat as number };
}
