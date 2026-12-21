// The rotation of a client's key (docs/architecture/formats/client.md): the old key and the new one each sign the same object, the
// canonical JSON { htm, htu, iat, ath, new_jkt }, `typ` gbrot-proof+jws, each carrying its own `jwk` in the protected header,
// `ath` the SHA-256 of the bearer and `new_jkt` the new key's RFC 7638 thumbprint: the old key's proof names the new key, so a
// captured one rotates to no other, and past its window to none.
// THE REFUSALS, all from the request alone and in memory, before the one statement: no proof of the old key, or none that
// verifies with the key it carries, rotation_requires_old_key_proof; none of the new key, one that verifies under another
// key than the body's, or the old key again, rotation_new_key_unproven; a proof with no `iat`, client_proof_invalid; two proofs
// that do not sign one object, or an object for another request -- another method, URL or bearer, another new key -- or past
// its window, client_proof_stale. Whether the old key is the row's is the statement's: the UPDATE is conditioned on its
// thumbprint, and with another key's proof nothing is written.

import { thumbprint, type EcPublicJwk, ecPublicKey } from '../../anchor/src/index.ts';
import { ROTATION_PROOF_TYP, withinProofWindow } from './formats.ts';
import { htuNamesWithNoQuery } from './htu.ts';
import { sha256Base64url } from './requestProof.ts';
import { readSignedProof, signedProofVerifies, type ProofForm, type SignedProof } from './signedProof.ts';

export { ROTATION_PROOF_TYP } from './formats.ts';

const FORM: ProofForm = {
    typ: ROTATION_PROOF_TYP,
    carriesKey: true,
    required: { htm: 'method', htu: 'url', iat: 'instant', ath: 'digest', new_jkt: 'thumbprint' },
};

/** What a rotation's body presents, each member as it came: nothing about it is trusted yet. */
export type RotationBody = { readonly newClientKey?: unknown; readonly oldKeyProof?: unknown; readonly newKeyProof?: unknown };

/** The request a rotation's proofs are compared with. */
export type RotationUnderProof = { readonly method: string; readonly target: string; readonly bearer: string };

export type RotationRefusal = 'rotation_requires_old_key_proof' | 'rotation_new_key_unproven' | 'client_proof_invalid' | 'client_proof_stale';

export type RotationVerdict =
    | { readonly ok: true; readonly oldThumbprint: string; readonly newKey: EcPublicJwk; readonly newThumbprint: string }
    | { readonly ok: false; readonly refusal: RotationRefusal };

const refused = (refusal: RotationRefusal): RotationVerdict => ({ ok: false, refusal });

/** The two proofs of a rotation, in memory: what the one statement is conditioned on, or why there is no statement. */
export function verifyRotationProofs(body: RotationBody, request: RotationUnderProof, origins: readonly string[], nowMs: number): RotationVerdict {
    const old = readSignedProof(body.oldKeyProof, FORM);
    if (!old.ok && old.why === 'no_iat') return refused('client_proof_invalid');
    if (!old.ok || !signedProofVerifies(old, old.jwk as EcPublicJwk)) return refused('rotation_requires_old_key_proof');
    const newKey = ecPublicKey(body.newClientKey)?.jwk;
    if (newKey === undefined) return refused('rotation_new_key_unproven');
    const fresh = readSignedProof(body.newKeyProof, FORM);
    if (!fresh.ok && fresh.why === 'no_iat') return refused('client_proof_invalid');
    if (!fresh.ok || !signedProofVerifies(fresh, newKey)) return refused('rotation_new_key_unproven');
    const newThumbprint = thumbprint(newKey);
    if (thumbprint(fresh.jwk as EcPublicJwk) !== newThumbprint) return refused('rotation_new_key_unproven');
    if (!sameObject(old, fresh)) return refused('client_proof_stale');
    const { htm, htu, iat, ath, new_jkt: named } = old.payload;
    if (htm !== request.method || !htuNamesWithNoQuery(htu, origins, request.target) || ath !== sha256Base64url(request.bearer) || named !== newThumbprint
        || !withinProofWindow(iat as number, nowMs)) return refused('client_proof_stale');
    const oldThumbprint = thumbprint(old.jwk as EcPublicJwk);
    if (oldThumbprint === newThumbprint) return refused('rotation_new_key_unproven');
    return { ok: true, oldThumbprint, newKey, newThumbprint };
}

/** Whether two proofs sign one object: each payload the canonical JSON of its members, so one text each. */
function sameObject(a: SignedProof, b: SignedProof): boolean {
    const members = Object.keys(a.payload);
    return members.length === Object.keys(b.payload).length && members.every((member) => a.payload[member] === b.payload[member]);
}
