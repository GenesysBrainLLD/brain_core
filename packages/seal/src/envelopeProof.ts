// The detached proof of an envelope: `GB-Envelope-Proof`, a JWS ES256 of the client's key over the exact bytes of the compact
// envelope, written `<protected>..<signature>` (RFC 7515, Appendix F). Its protected header is
// { alg: ES256, typ: gbenv-proof+jws, kid: the key's RFC 7638 thumbprint, htu: the public origin and the path, eu: the
// SHA-256 of GB-End-User, exactly when that header is sent }, and it covers the envelope whole, so `sid`, the scope, the
// consent, `rpk`, `mid` and `exp` too. The core verifies it in memory with the key its session's row holds, and the masker
// again with the key the core brought: one copy of the check.

import { verify, type KeyObject } from 'node:crypto';
import { canonicalJson, decodeBase64url, ecPublicKey, encodeBase64url, isKid, type EcPublicJwk } from '../../anchor/src/index.ts';

export const ENVELOPE_PROOF_TYP = 'gbenv-proof+jws';

/** A P1363 signature on P-256. */
export const ES256_SIGNATURE_BYTES = 64;

export type EnvelopeProofHeader = {
    readonly alg: 'ES256';
    readonly typ: typeof ENVELOPE_PROOF_TYP;
    readonly kid: string;
    readonly htu: string;
    readonly eu?: string;
};

export type EnvelopeProofRead =
    | { readonly ok: true; readonly header: EnvelopeProofHeader; readonly protectedSegment: string; readonly signature: Uint8Array }
    | { readonly ok: false };

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** `eu`: the SHA-256 of the header's value, in base64url. */
const DIGEST = /^[A-Za-z0-9_-]{43}$/;

/**
 * A detached proof read from the request alone: the JWS's form, its protected header the canonical JSON of what it parses to, its `typ`,
 * a `kid` of a thumbprint's shape and an `htu`. Anything else reads as none, which the core answers client_proof_invalid, before any statement.
 */
export function readEnvelopeProof(proof: unknown): EnvelopeProofRead {
    if (typeof proof !== 'string') return { ok: false };
    const parts = proof.split('.');
    if (parts.length !== 3 || parts[1] !== '') return { ok: false };
    const [protectedSegment, , signatureSegment] = parts as [string, string, string];
    const protectedBytes = decodeBase64url(protectedSegment);
    const signature = decodeBase64url(signatureSegment, ES256_SIGNATURE_BYTES);
    if (protectedBytes === null || signature === null || protectedBytes.length === 0) return { ok: false };
    let h: Record<string, unknown>;
    try {
        const text = decoder.decode(protectedBytes);
        const parsed: unknown = JSON.parse(text);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed) || canonicalJson(parsed) !== text) return { ok: false };
        h = parsed as Record<string, unknown>;
    } catch {
        return { ok: false };
    }
    if (Object.keys(h).some((member) => !['alg', 'typ', 'kid', 'htu', 'eu'].includes(member))) return { ok: false };
    if (h.alg !== 'ES256' || h.typ !== ENVELOPE_PROOF_TYP || !isKid(h.kid) || typeof h.htu !== 'string' || h.htu === '') return { ok: false };
    if (h.eu !== undefined && (typeof h.eu !== 'string' || !DIGEST.test(h.eu) || decodeBase64url(h.eu, 32) === null)) return { ok: false };
    const header: EnvelopeProofHeader = Object.freeze({ alg: 'ES256', typ: ENVELOPE_PROOF_TYP, kid: h.kid, htu: h.htu, ...(h.eu === undefined ? {} : { eu: h.eu as string }) });
    return { ok: true, header, protectedSegment, signature };
}

/** Whether a read proof's signature verifies over the envelope's bytes under `jwk`, a key already held to its one grammar. */
export function envelopeProofVerifies(read: Extract<EnvelopeProofRead, { readonly ok: true }>, envelope: string, jwk: EcPublicJwk): boolean {
    const key: KeyObject | undefined = ecPublicKey(jwk)?.key;
    if (key === undefined) return false;
    const input = Buffer.from(`${read.protectedSegment}.${encodeBase64url(Buffer.from(envelope, 'utf8'))}`, 'utf8');
    return verify('sha256', input, { key, dsaEncoding: 'ieee-p1363' }, read.signature);
}

