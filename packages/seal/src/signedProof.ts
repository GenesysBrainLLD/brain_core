// A proof signed by a client's key, an attached compact JWS (RFC 7515), as the server reads it from the request alone: the common
// form of the request's proof, the exchange's, a key's and the rotation's two (docs/architecture/formats/client.md). NOTHING HERE LOOKS AT THE
// REQUEST OR AT A ROW: whether a proof is for this request is its form's module's, and whether its key is the credential's the statement's.
// STRICT ON THE FORM, as the anchor's formats are: three segments of base64url in their one spelling; a protected header of exactly
// the members the proof's form names, `alg` ES256 and its `typ`; a `jwk`, where the form carries one, held to the one grammar of a
// P-256 public key (packages/anchor, ecPublicKey) -- a coordinate with its unused bits set imports as the same key under another
// thumbprint, so it is the grammar, not the import, that refuses it; a payload of exactly the proof's members, each in its own grammar,
// and written as the canonical JSON of what it parses to, byte for byte, so that no two parsers read one proof two ways. The members
// are held before anything recurses: a body of the exchange's bound can nest some thousands deep, and the canonical writer recurses.

import { verify } from 'node:crypto';
import { canonicalJson, decodeBase64url, ecPublicKey, isKid, type EcPublicJwk } from '../../anchor/src/index.ts';
import { ES256_SIGNATURE_BYTES } from './envelopeProof.ts';
import { EXCHANGE_CLOSURE } from './formats.ts';

/** What a payload's member is held to. */
export type MemberGrammar = 'method' | 'url' | 'instant' | 'digest' | 'thumbprint' | 'closure';

/** What a proof's form holds: its `typ`, whether its header carries the key, and its payload's members, each required or not. */
export type ProofForm = {
    readonly typ: string;
    readonly carriesKey: boolean;
    readonly required: Readonly<Record<string, MemberGrammar>>;
    readonly optional?: Readonly<Record<string, MemberGrammar>>;
};

/** A proof read: its payload, its key where it carries one, and what its signature is over. */
export type SignedProof = {
    readonly ok: true;
    readonly payload: Readonly<Record<string, string | number>>;
    readonly jwk: EcPublicJwk | null;
    readonly signingInput: Buffer;
    readonly signature: Uint8Array;
};

/** Why it reads as no proof: in its form, or, in a form all but its `iat`, with no `iat` (what a rotation answers apart). */
export type UnreadProof = { readonly ok: false; readonly why: 'malformed' | 'no_iat' };

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

function parsedJson(bytes: Uint8Array): unknown {
    try {
        return JSON.parse(decoder.decode(bytes));
    } catch {
        return undefined;
    }
}

/** The SHA-256 digest a member holds: the base64url of 32 bytes, in its one spelling. */
const isDigest = (value: unknown): boolean => typeof value === 'string' && decodeBase64url(value, 32) !== null;

function holds(grammar: MemberGrammar, value: unknown): boolean {
    switch (grammar) {
        case 'method': return typeof value === 'string' && /^[A-Z]{1,16}$/.test(value);
        case 'url': return typeof value === 'string' && value !== '';
        case 'instant': return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
        case 'digest': return isDigest(value);
        case 'thumbprint': return isKid(value);
        case 'closure': return value === EXCHANGE_CLOSURE;
    }
}

/** A compact proof of `form`, read from the request alone: nothing is verified here but its form. */
export function readSignedProof(compact: unknown, form: ProofForm): SignedProof | UnreadProof {
    const malformed: UnreadProof = { ok: false, why: 'malformed' };
    if (typeof compact !== 'string') return malformed;
    const segments = compact.split('.');
    if (segments.length !== 3) return malformed;
    const [protectedSegment, payloadSegment, signatureSegment] = segments as [string, string, string];
    const protectedBytes = decodeBase64url(protectedSegment);
    const payloadBytes = decodeBase64url(payloadSegment);
    const signature = decodeBase64url(signatureSegment, ES256_SIGNATURE_BYTES);
    if (protectedBytes === null || payloadBytes === null || signature === null || protectedBytes.length === 0 || payloadBytes.length === 0) return malformed;
    const header = parsedJson(protectedBytes);
    if (!isObject(header)) return malformed;
    const members = form.carriesKey ? ['alg', 'jwk', 'typ'] : ['alg', 'typ'];
    if (Object.keys(header).sort().join(',') !== members.join(',') || header.alg !== 'ES256' || header.typ !== form.typ) return malformed;
    let jwk: EcPublicJwk | null = null;
    if (form.carriesKey) {
        const key = ecPublicKey(header.jwk);
        if (key === null) return malformed;
        jwk = key.jwk;
    }
    const payload = parsedJson(payloadBytes);
    if (!isObject(payload)) return malformed;
    const optional = form.optional ?? {};
    for (const [member, value] of Object.entries(payload)) {
        const grammar = Object.hasOwn(form.required, member) ? form.required[member] : Object.hasOwn(optional, member) ? optional[member] : undefined;
        if (grammar === undefined || !holds(grammar, value)) return malformed;
    }
    const absent = Object.keys(form.required).filter((member) => !Object.hasOwn(payload, member));
    let canonical: string;
    try {
        canonical = canonicalJson(payload);
    } catch {
        return malformed;
    }
    if (!Buffer.from(canonical, 'utf8').equals(payloadBytes)) return malformed;
    if (absent.length > 0) return { ok: false, why: absent.length === 1 && absent[0] === 'iat' ? 'no_iat' : 'malformed' };
    return {
        ok: true, payload: Object.freeze(payload as Record<string, string | number>), jwk, signature,
        signingInput: Buffer.from(`${protectedSegment}.${payloadSegment}`, 'ascii'),
    };
}

/** Whether a read proof's signature verifies under `jwk`, a key already held to its one grammar. */
export function signedProofVerifies(read: SignedProof, jwk: EcPublicJwk): boolean {
    const key = ecPublicKey(jwk)?.key;
    return key !== undefined && verify('sha256', read.signingInput, { key, dsaEncoding: 'ieee-p1363' }, read.signature);
}
