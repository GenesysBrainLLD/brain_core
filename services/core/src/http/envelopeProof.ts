// The detached proof of an envelope, `GB-Envelope-Proof`, as the core holds a sealed route to it (packages/seal/src/envelopeProof.ts is
// the format; the masker verifies the signature again, with the key the core brings it). What the request alone decides comes first,
// before any statement, each refusal its own code; `htu` is compared with the configured origins, never `Host` nor `X-Forwarded-*`, which
// a relay writes (packages/seal/src/htu.ts). The signature depends on the row, so it comes after the statement that reads the credential
// and its keys, and a proof no key of it verifies is the uniform `unauthorized`, its reason client_proof_invalid. Under a session, the kid
// names the row's current key or, inside a rotation's overlap, its previous one, so that an honest client whose clock runs a few seconds
// ahead keeps an envelope in flight; under an API key, the statement reads the one key by the bearer's digest, its thumbprint compared with
// that kid in memory (repositories/apiKeys.ts, keyRefused), and the signature is verified with that key alone, its thumbprint compared
// nowhere else in the core. The cases are the lessons' (envelopeProof.test.ts).

import type { IncomingHttpHeaders } from 'node:http';
import { ENVELOPE_SKEW_SECONDS, KEY_OVERLAP_SECONDS, envelopeProofVerifies, htuNamesWithNoQuery, readEnvelopeProof, sha256Base64url, type EnvelopeProofRead } from '../../../../packages/seal/src/index.ts';
import type { EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import type { SessionKeys } from '../session/ports.ts';

/** The header an envelope's proof travels in, as Node names it. */
export const ENVELOPE_PROOF_HEADER = 'gb-envelope-proof';

/** The header that names an app's end user, which `eu` covers. */
const END_USER_HEADER = 'gb-end-user';

export type EnvelopeProofRefusal = 'client_proof_missing' | 'client_proof_invalid' | 'client_proof_stale' | 'end_user_mismatch';

/** A proof read and held to the request. */
export type EnvelopeProofHeld = Extract<EnvelopeProofRead, { readonly ok: true }>;

/**
 * The refusals decided from the request alone (above): the code, or the proof read, for the signature to be verified once
 * the statement has returned the keys. `origins` are the configured canonical origins; `target` the request's as received.
 */
export function refusedEnvelopeProof(input: { readonly headers: IncomingHttpHeaders; readonly target: string; readonly origins: readonly string[] }):
    | { readonly refusal: EnvelopeProofRefusal }
    | { readonly read: EnvelopeProofHeld } {
    const proof = input.headers[ENVELOPE_PROOF_HEADER];
    if (proof === undefined || proof === '') return { refusal: 'client_proof_missing' };
    const read = readEnvelopeProof(proof);
    if (!read.ok) return { refusal: 'client_proof_invalid' };
    const endUser = input.headers[END_USER_HEADER];
    if ((endUser === undefined) !== (read.header.eu === undefined) || (typeof endUser === 'string' && read.header.eu !== sha256Base64url(endUser))) return { refusal: 'end_user_mismatch' };
    if (!htuNamesWithNoQuery(read.header.htu, input.origins, input.target)) return { refusal: 'client_proof_stale' };
    return { read };
}

/**
 * The row's key that verifies this proof: the current one, or the previous one for an envelope sealed before the rotation, its `iat` not
 * past it but for the tolerance, within the overlap; or null, the route's 401 unauthorized, its reason client_proof_invalid. `envelopeIat`
 * is the envelope's own, in seconds, which the proof covers; `nowMs` the core's instant, the one its statement read the row at.
 */
export function verifiedEnvelopeKey(read: EnvelopeProofHeld, envelope: string, envelopeIat: number, keys: SessionKeys, nowMs: number): EcPublicJwk | null {
    const kid = read.header.kid;
    if (keys.clientKeyJwk !== null && keys.clientKeyThumbprint === kid) return envelopeProofVerifies(read, envelope, keys.clientKeyJwk) ? keys.clientKeyJwk : null;
    if (keys.previousKeyJwk === null || keys.previousKeyThumbprint !== kid || keys.previousKeyUntil === null) return null;
    const until = keys.previousKeyUntil.getTime();
    const rotatedAt = until - KEY_OVERLAP_SECONDS * 1000;
    if (nowMs > until || envelopeIat * 1000 > rotatedAt + ENVELOPE_SKEW_SECONDS * 1000) return null;
    return envelopeProofVerifies(read, envelope, keys.previousKeyJwk) ? keys.previousKeyJwk : null;
}

/**
 * The one key an API key's statement read by the bearer's digest, its thumbprint compared with the proof's kid in memory once (repositories/
 * apiKeys.ts, keyRefused), held to the proof's signature alone. Null is the route's 401 unauthorized, its reason client_proof_invalid.
 */
export function verifiedChosenKey(read: EnvelopeProofHeld, envelope: string, chosen: EcPublicJwk): EcPublicJwk | null {
    return envelopeProofVerifies(read, envelope, chosen) ? chosen : null;
}
