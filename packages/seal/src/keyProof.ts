// The proof that a client holds the key a credential is bound to, at the credential's issue: an API key's issue, its rotation
// and its adoption bind the client's key the body presents, `clientKey`, and the body carries its proof, `clientKeyProof`, an
// ES256 JWS of that key, `typ` gbkey-proof+jws, over the canonical JSON { htm, htu, iat, ath } of the request that binds it:
// `ath` the SHA-256 of the bearer of the session that asks, `htu` the whole URL as sent, its query included, a dry run being
// another request (htuNames, htu.ts). The key is the body's and the header carries none, as in the exchange's proof: a proof
// verifies under the key it is presented with, or it proves nothing. So nobody binds a key it does not hold, and a captured
// request binds no other key: changing the body's key breaks this proof, and the request's own proof covers the body's bytes (`bh`).
//
// READ AND VERIFIED BY THE PROOFS' ONE READER (signedProof.ts), in a form of its own: the exchange's members, under a `typ` that
// keeps a proof of one form from passing for the other's. Every failure is one answer at the route: the key is unproven.

import type { EcPublicJwk } from '../../anchor/src/index.ts';
import { KEY_PROOF_TYP, withinProofWindow } from './formats.ts';
import { htuNames } from './htu.ts';
import { sha256Base64url } from './requestProof.ts';
import { readSignedProof, signedProofVerifies, type ProofForm } from './signedProof.ts';

export { KEY_PROOF_TYP } from './formats.ts';

const FORM: ProofForm = { typ: KEY_PROOF_TYP, carriesKey: false, required: { htm: 'method', htu: 'url', iat: 'instant', ath: 'digest' } };

/** The request a key's proof is compared with: as it came, never normalized, and the key its body presents. */
export type KeyBindingUnderProof = {
    readonly method: string;
    /** The request target as received, its query included. */
    readonly target: string;
    /** The bearer of the session that asks. */
    readonly bearer: string;
    /** The key the body presents, held to its one grammar already. */
    readonly clientKey: EcPublicJwk;
};

/** Whether `proof` holds for this binding: its form, its method, URL, bearer and window, then its signature under the body's key, in memory. */
export function clientKeyProofHolds(proof: unknown, binding: KeyBindingUnderProof, origins: readonly string[], nowMs: number): boolean {
    const read = readSignedProof(proof, FORM);
    if (!read.ok) return false;
    const { htm, htu, iat, ath } = read.payload;
    return htm === binding.method && htuNames(htu, origins, binding.target) && ath === sha256Base64url(binding.bearer)
        && withinProofWindow(iat as number, nowMs) && signedProofVerifies(read, binding.clientKey);
}
