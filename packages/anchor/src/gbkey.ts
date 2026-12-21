// gbkey/1, the format: the certificate of one of the masker's two public keys, both P-256 -- the key a client seals its envelope to and
// the key that signs a reply's head --, signed by the offline main root Rp, and the revocation of Rp, signed by the recovery root Rr.
// Each is two base64url segments joined by one dot: the canonical JSON of its body, and the root's ECDSA
// P-256 signature over those bytes in the IEEE P1363 form. A payload is refused unless writing its parsed body again gives the very bytes
// read, so no two parsers read one payload two ways; a P-256 key is held below the field's prime and on the curve here, before any
// library is asked, since the libraries part ways past the prime. The normative text is docs/architecture/formats/anchor.md, with the vectors both
// verifiers are held to (packages/anchor/vectors.json); the verifier is packages/anchor/src/verify.ts, the Python twin
// packages/anchor/python/genesysbrain_anchor/.

import { createHash, createPublicKey, type KeyObject } from 'node:crypto';
import { withinDepth } from './jsonDepth.ts';
import { canonicalJson } from './canonicalJson.ts';

export { canonicalJson };

/** The format's name, in every certificate's body. */
export const CERTIFICATE_TYPE = 'gbkey/1';
/** The name of a main root's revocation, the one thing a recovery root signs. */
export const REVOCATION_TYPE = 'gbkey-revocation/1';

export const ENVS = Object.freeze(['prod', 'staging', 'dev'] as const);
export type Env = (typeof ENVS)[number];

/** The masker's two keys: the one a client seals its envelope to, and the one that signs a reply's head. */
export const USES = Object.freeze(['ingress-p256', 'reply-sign-p256'] as const);
export type Use = (typeof USES)[number];

/** Where the rollback state is kept: one slot per environment and use. */
export type Slot = `${Env}/${Use}`;

/** The public JWK of a P-256 key, its RFC 7638 members alone: the one kind of key gbkey/1 certifies. */
export type EcPublicJwk = { readonly kty: 'EC'; readonly crv: 'P-256'; readonly x: string; readonly y: string };

export type CertificateBody = {
    readonly typ: typeof CERTIFICATE_TYPE;
    /** The kid of the root that signs, the RFC 7638 thumbprint of its public key. */
    readonly iss: string;
    readonly env: Env;
    readonly use: Use;
    /** The RFC 7638 thumbprint of `pub`. */
    readonly kid: string;
    readonly pub: EcPublicJwk;
    /** Grows by one for each certificate of an (env, use). */
    readonly ver: number;
    /** The lowest version still acceptable when this certificate was signed. */
    readonly min_ver: number;
    /** Seconds since the Unix epoch: valid from nbf, until exp excluded. */
    readonly nbf: number;
    readonly exp: number;
    /** The kid this key replaces, or null. */
    readonly replaces: string | null;
};

export type RevocationBody = {
    readonly typ: typeof REVOCATION_TYPE;
    /** The recovery root that signs. */
    readonly iss: string;
    /** The main root revoked. */
    readonly revokes: string;
};

/** The format's refusal codes for a certificate or a revocation, and the one for a reply key no certificate names. */
export type AnchorCode =
    | 'anchor_malformed'
    | 'anchor_root_unknown'
    | 'anchor_root_revoked'
    | 'anchor_signature_invalid'
    | 'anchor_env_mismatch'
    | 'anchor_use_mismatch'
    | 'anchor_not_yet_valid'
    | 'anchor_expired'
    | 'anchor_kid_mismatch'
    | 'anchor_rollback'
    | 'reply_signing_key_unknown';

/** A certificate, a revocation or a key a client will not trust, with its code. */
export class AnchorRefused extends Error {
    readonly code: AnchorCode;
    constructor(code: AnchorCode, detail: string) {
        super(`${code}: ${detail}`);
        this.name = 'AnchorRefused';
        this.code = code;
    }
}

export function refuse(code: AnchorCode, detail: string): never {
    throw new AnchorRefused(code, detail);
}

/** The most bytes a payload may hold; a certificate's is about 420. Past it the verifier parses nothing. */
export const MAX_PAYLOAD_BYTES = 2048;
/** The largest version: an integer every language holds exactly, as the masker's epochs are. */
export const MAX_VERSION = 2 ** 31 - 1;
/** The largest instant, in seconds: the largest integer a JavaScript number holds exactly. */
export const MAX_INSTANT = Number.MAX_SAFE_INTEGER;
/** A signature in the IEEE P1363 form, r and s of P-256. */
export const SIGNATURE_BYTES = 64;

/** The length of the base64url text of MAX_PAYLOAD_BYTES: a longer segment decodes to more, and is refused before it is decoded. */
const MAX_PAYLOAD_CHARS = Math.ceil((MAX_PAYLOAD_BYTES * 4) / 3);
/** P-256's field prime, big-endian: a coordinate is below it, so one point has one text. */
const P256_FIELD_PRIME = Buffer.from('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff', 'hex');

const BASE64URL = /^[A-Za-z0-9_-]*$/;
const KID = /^[A-Za-z0-9_-]{43}$/;

/** Base64url without padding, as RFC 7515 writes it. */
export function encodeBase64url(bytes: Uint8Array): string {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64url');
}

/**
 * The bytes of a base64url text, or null: only the alphabet, no padding, and the one spelling of its bytes -- unused
 * low bits of the last character are zero --, so one value has one text. With `length`, exactly that many bytes.
 */
export function decodeBase64url(text: unknown, length?: number): Uint8Array | null {
    if (typeof text !== 'string' || !BASE64URL.test(text) || text.length % 4 === 1) return null;
    const bytes = new Uint8Array(Buffer.from(text, 'base64url'));
    if (encodeBase64url(bytes) !== text) return null;
    if (length !== undefined && bytes.length !== length) return null;
    return bytes;
}

/** Whether a text is a kid: the base64url of 32 bytes, an RFC 7638 thumbprint's shape. */
export function isKid(text: unknown): text is string {
    return typeof text === 'string' && KID.test(text) && decodeBase64url(text, 32) !== null;
}

/** The RFC 7638 thumbprint of a P-256 public key: the SHA-256 of its required members' canonical JSON, in base64url. */
export function thumbprint(jwk: EcPublicJwk): string {
    return createHash('sha256').update(canonicalJson({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }), 'utf8').digest('base64url');
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** How deep a body nests: a certificate's object, then its key's. A payload nested deeper is no body's, refused before it is parsed
 * (withinDepth), so that neither a parse nor the canonical writer of either twin recurses past it. */
export const MAX_NESTING = 2;

/** The depth of the deepest object or list in a parsed value, its own the first, counted without recursion, stopping past `most`. */
export function nesting(value: unknown, most: number): number {
    let deepest = 0;
    const stack: Array<readonly [unknown, number]> = [[value, 1]];
    while (stack.length > 0) {
        const [v, depth] = stack.pop() as readonly [unknown, number];
        if (v === null || typeof v !== 'object') continue;
        deepest = Math.max(deepest, depth);
        if (deepest > most) return deepest;
        for (const child of Object.values(v as Record<string, unknown>)) stack.push([child, depth + 1]);
    }
    return deepest;
}

/** A signed document's two parts: its payload's bytes, parsed and held canonical, and the signature's 64 bytes. */
type Signed = { readonly value: Record<string, unknown>; readonly payload: Uint8Array; readonly signature: Uint8Array };

function signedParts(compact: unknown): Signed {
    if (typeof compact !== 'string') refuse('anchor_malformed', 'a signed document is a string');
    const parts = compact.split('.');
    if (parts.length !== 2) refuse('anchor_malformed', 'a signed document is two base64url segments joined by one dot');
    if (parts[0].length > MAX_PAYLOAD_CHARS) refuse('anchor_malformed', `the payload is past ${MAX_PAYLOAD_BYTES} bytes`);
    const payload = decodeBase64url(parts[0]);
    if (payload === null || payload.length === 0) refuse('anchor_malformed', 'the payload is not base64url as RFC 7515 writes it');
    const signature = decodeBase64url(parts[1], SIGNATURE_BYTES);
    if (signature === null) refuse('anchor_malformed', `the signature is not the base64url of ${SIGNATURE_BYTES} bytes`);
    let text: string;
    try {
        text = decoder.decode(payload);
    } catch {
        refuse('anchor_malformed', 'the payload is not JSON in UTF-8');
    }
    if (!withinDepth(text, MAX_NESTING)) refuse('anchor_malformed', `a body nests at most ${MAX_NESTING} objects`);
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        refuse('anchor_malformed', 'the payload is not JSON in UTF-8');
    }
    let again: string;
    try {
        again = canonicalJson(value);
    } catch (error) {
        refuse('anchor_malformed', (error as Error).message);
    }
    if (!Buffer.from(again, 'utf8').equals(payload)) refuse('anchor_malformed', 'the payload is not the canonical JSON of its body');
    if (value === null || typeof value !== 'object') refuse('anchor_malformed', 'a body is an object');
    return { value: value as Record<string, unknown>, payload, signature };
}

function exactMembers(value: Record<string, unknown>, names: readonly string[], what: string): void {
    const have = Object.keys(value).sort();
    const want = [...names].sort();
    if (have.length !== want.length || have.some((k, i) => k !== want[i])) refuse('anchor_malformed', `${what} holds exactly ${want.join(', ')}`);
}

function integerIn(value: unknown, low: number, high: number, name: string): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < low || value > high) refuse('anchor_malformed', `${name} is an integer in [${low}, ${high}]`);
    return value;
}

/** A coordinate of P-256: 32 bytes, below the field's prime. */
function coordinate(text: unknown): boolean {
    const bytes = decodeBase64url(text, 32);
    return bytes !== null && Buffer.compare(Buffer.from(bytes), P256_FIELD_PRIME) < 0;
}

/**
 * The P-256 public key a JWK holds, or null: exactly its RFC 7638 members, each coordinate 32 bytes in base64url's one spelling, below the
 * field's prime, the point on the curve. Checked before node:crypto, which imports a coordinate padded, in base64's other alphabet, with a
 * newline, an unused bit set or a leading zero byte as the same key: the one grammar of a P-256 key, in both twins, wherever one enters.
 */
export function ecPublicKey(value: unknown): { readonly jwk: EcPublicJwk; readonly key: KeyObject } | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const jwk = value as Record<string, unknown>;
    if (Object.keys(jwk).sort().join(',') !== 'crv,kty,x,y' || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !coordinate(jwk.x) || !coordinate(jwk.y)) return null;
    const ec: EcPublicJwk = { kty: 'EC', crv: 'P-256', x: jwk.x as string, y: jwk.y as string };
    try {
        return { jwk: ec, key: createPublicKey({ key: ec, format: 'jwk' }) };
    } catch {
        return null;
    }
}

const CERTIFICATE_MEMBERS = ['typ', 'iss', 'env', 'use', 'kid', 'pub', 'ver', 'min_ver', 'nbf', 'exp', 'replaces'] as const;

/** A certificate's body, its payload and its signature, read strictly: anything else is `anchor_malformed`. */
export function parseCertificate(compact: unknown): { readonly body: CertificateBody; readonly payload: Uint8Array; readonly signature: Uint8Array } {
    const { value, payload, signature } = signedParts(compact);
    exactMembers(value, CERTIFICATE_MEMBERS, 'a certificate');
    if (value.typ !== CERTIFICATE_TYPE) refuse('anchor_malformed', `a certificate's typ is ${CERTIFICATE_TYPE}`);
    if (!isKid(value.iss)) refuse('anchor_malformed', 'iss is a kid');
    if (!ENVS.includes(value.env as Env)) refuse('anchor_malformed', `env is one of ${ENVS.join(', ')}`);
    if (!USES.includes(value.use as Use)) refuse('anchor_malformed', `use is one of ${USES.join(', ')}`);
    if (!isKid(value.kid)) refuse('anchor_malformed', 'kid is a kid');
    const pub = ecPublicKey(value.pub);
    if (pub === null) refuse('anchor_malformed', 'pub is an EC P-256 JWK of exactly its members, 32-byte coordinates in their one spelling below the field\'s prime, a point of the curve');
    const ver = integerIn(value.ver, 1, MAX_VERSION, 'ver');
    const minVer = integerIn(value.min_ver, 1, ver, 'min_ver');
    const nbf = integerIn(value.nbf, 0, MAX_INSTANT, 'nbf');
    const exp = integerIn(value.exp, nbf + 1, MAX_INSTANT, 'exp');
    if (value.replaces !== null && (!isKid(value.replaces) || value.replaces === value.kid)) refuse('anchor_malformed', 'replaces is null or another kid');
    const body: CertificateBody = {
        typ: CERTIFICATE_TYPE, iss: value.iss, env: value.env as Env, use: value.use as Use, kid: value.kid, pub: pub.jwk,
        ver, min_ver: minVer, nbf, exp, replaces: value.replaces as string | null,
    };
    return { body, payload, signature };
}

/** A revocation's body, its payload and its signature, read strictly. */
export function parseRevocation(compact: unknown): { readonly body: RevocationBody; readonly payload: Uint8Array; readonly signature: Uint8Array } {
    const { value, payload, signature } = signedParts(compact);
    exactMembers(value, ['typ', 'iss', 'revokes'], 'a revocation');
    if (value.typ !== REVOCATION_TYPE) refuse('anchor_malformed', `a revocation's typ is ${REVOCATION_TYPE}`);
    if (!isKid(value.iss) || !isKid(value.revokes) || value.iss === value.revokes) refuse('anchor_malformed', 'iss and revokes are two kids');
    return { body: { typ: REVOCATION_TYPE, iss: value.iss, revokes: value.revokes }, payload, signature };
}
