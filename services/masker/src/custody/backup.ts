// The backup copy of K_wrap: sealed for an offline recovery key, the
// sealed copy and the recovery key's private half in two separate custodies, its restore proven on a new masker. Losing K_wrap loses
// every root and epoch key the masker wrapped under it, purposes 1, 2 and 4, and with them the rehydration of every ciphertext it
// wrote. The copy is a JWE compact text (RFC 7516), ECDH-ES with direct key agreement and A256GCM on P-256 (RFC 7518, 4.6 and 5.3), so
// the recovery key can live in a hardware token as the anchor's roots do and a JOSE library opens it
// (tools/custody/backupInterop.test.ts); it is built on node:crypto and packages/seal's Concat KDF. Its protected header is exactly
// alg, enc, epk, kid (the recovery key's RFC 7638 thumbprint), typ (BACKUP_TYPE) and cty; its payload the canonical JSON of
// BACKUP_FORMAT's document: the environment, when it was sealed, and the K_wrap ring in the secret store's own form, each kid checked
// again on the way back. The recovery key agrees, never handed over: openBackup takes it as a function from the copy's ephemeral key to
// the shared secret, so a token that does ECDH inside itself opens a copy (softwareRecipient: a key in memory). No module logs.

import { createCipheriv, createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { ENVS, decodeBase64url, ecPublicKey, encodeBase64url, thumbprint, type EcPublicJwk, type Env } from '../../../../packages/anchor/src/index.ts';
import { canonicalJson } from '../canonicalJson.ts';
import { systemRandom, type Random } from '../codec/gbc1.ts';
import { concatKdf } from '../../../../packages/seal/src/index.ts';
import { WRAP_KID_LABEL } from './gbwrap.ts';
import type { SymmetricRing } from './keyring.ts';
import { SecretsRefused, readRing, ringDocumentOf, type MaskerSecrets, type SecretsDocument } from './secretStore.ts';

/** The protected header's `typ`: what the JWE is. */
export const BACKUP_TYPE = 'gb-masker-backup+jwe';
/** The payload's `format`. */
export const BACKUP_FORMAT = 'gbbackup/1';
const ALG = 'ECDH-ES';
const ENC = 'A256GCM';
const CTY = 'application/json';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/**
 * The longest compact text an opener reads, and so the longest a sealer writes: a copy of a ring of a few keys is a few
 * kilobytes, and one of hundreds of keys passes the bound, which sealBackup refuses, returning no text.
 */
export const MAX_BACKUP_CHARS = 1 << 16;

/** What a copy holds. */
export type BackupContent = {
    readonly env: Env;
    /** When it was sealed, in seconds since the Unix epoch. */
    readonly created: number;
    readonly wrapKeys: SymmetricRing;
};

export type BackupCode = 'backup_malformed' | 'backup_key_unknown' | 'backup_unopenable' | 'backup_env_mismatch';

/** A copy that will not be sealed, opened or restored, with its code. */
export class BackupRefused extends Error {
    readonly code: BackupCode;
    constructor(code: BackupCode, detail: string) {
        super(`${code}: ${detail}`);
        this.name = 'BackupRefused';
        this.code = code;
    }
}

function refuse(code: BackupCode, detail: string): never {
    throw new BackupRefused(code, detail);
}

/** The recovery key, as an opener needs it: its kid, and an agreement with an ephemeral P-256 public key. */
export type BackupRecipient = { readonly kid: string; readonly agree: (ephemeral: KeyObject) => Uint8Array };

function isP256(key: KeyObject, type: 'public' | 'private'): boolean {
    return key.type === type && key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1';
}

function publicJwkOf(key: KeyObject): EcPublicJwk {
    const j = key.export({ format: 'jwk' });
    return { kty: 'EC', crv: 'P-256', x: j.x as string, y: j.y as string };
}

/** What a copy of these secrets holds: the K_wrap ring, sealed at `created`. */
export function backupOf(secrets: MaskerSecrets, created: number): BackupContent {
    return { env: secrets.env, created, wrapKeys: secrets.wrapKeys };
}

function payloadOf(content: BackupContent): string {
    if (!Number.isSafeInteger(content.created) || content.created < 0) throw new TypeError('a copy is sealed at a whole number of seconds');
    return canonicalJson({ format: BACKUP_FORMAT, env: content.env, created: content.created, wrapKeys: ringDocumentOf(content.wrapKeys) });
}

/** The copy sealed for the recovery key's public half: a JWE compact text, ECDH-ES and A256GCM on P-256. */
export function sealBackup(content: BackupContent, recipient: EcPublicJwk, options: { readonly random?: Random; readonly ephemeral?: KeyObject } = {}): string {
    // The recovery key in the anchor's grammar of a P-256 key, before the library: node:crypto takes a coordinate padded,
    // in base64's other alphabet or with a leading zero byte as the same key, and a kid thumbprinted from the text given
    // would name no recovery key, so the copy would never open.
    const recipientKey = ecPublicKey(recipient);
    if (recipientKey === null) refuse('backup_malformed', 'the recovery key is a P-256 key in the anchor\'s grammar: its JWK exactly crv, kty, x and y, each coordinate 32 bytes in its one spelling, a point of the curve');
    const ephemeral = options.ephemeral ?? generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    if (!isP256(ephemeral, 'private')) throw new TypeError('the ephemeral key is a P-256 private key');
    const header = canonicalJson({
        alg: ALG, enc: ENC, typ: BACKUP_TYPE, cty: CTY, kid: thumbprint(recipientKey.jwk),
        epk: publicJwkOf(createPublicKey(ephemeral)),
    });
    const protectedHeader = encodeBase64url(new TextEncoder().encode(header));
    const nonce = (options.random ?? systemRandom)(NONCE_BYTES);
    if (!(nonce instanceof Uint8Array) || nonce.length !== NONCE_BYTES) throw new TypeError(`a source of nonces gives ${NONCE_BYTES} bytes`);
    // The writer refuses what its reader refuses, by the reader's own checks: the payload as openBackup reads it, then the
    // copy's length against the one bound the opener reads.
    const payload = new TextEncoder().encode(payloadOf(content));
    contentOf(payload);
    const cipher = createCipheriv('aes-256-gcm', concatKdf(new Uint8Array(diffieHellman({ privateKey: ephemeral, publicKey: recipientKey.key }))), nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(new TextEncoder().encode(protectedHeader));
    const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
    const compact = [protectedHeader, '', encodeBase64url(nonce), encodeBase64url(ciphertext), encodeBase64url(cipher.getAuthTag())].join('.');
    if (compact.length > MAX_BACKUP_CHARS) refuse('backup_malformed', `the copy would be ${compact.length} characters, past the ${MAX_BACKUP_CHARS} an opener reads`);
    return compact;
}

/** The recovery key in memory, for development and the suites: in production it stays in its token, which agrees for it. */
export function softwareRecipient(privateKey: KeyObject): BackupRecipient {
    if (!isP256(privateKey, 'private')) throw new TypeError('a recovery key is a P-256 private key');
    return {
        kid: thumbprint(publicJwkOf(createPublicKey(privateKey))),
        agree: (ephemeral) => new Uint8Array(diffieHellman({ privateKey, publicKey: ephemeral })),
    };
}

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** How deep a gbbackup/1 payload nests: the document, its ring, the ring's list of keys, an entry. */
const MAX_NESTING = 4;

/** The depth of the deepest object or list in a parsed value, counted without recursion, stopping past MAX_NESTING. */
function nesting(value: unknown): number {
    let deepest = 0;
    const stack: Array<readonly [unknown, number]> = [[value, 1]];
    while (stack.length > 0) {
        const [v, depth] = stack.pop() as readonly [unknown, number];
        if (v === null || typeof v !== 'object') continue;
        deepest = Math.max(deepest, depth);
        if (deepest > MAX_NESTING) return deepest;
        for (const child of Object.values(v as Record<string, unknown>)) stack.push([child, depth + 1]);
    }
    return deepest;
}

function jsonOf(bytes: Uint8Array, what: string): Record<string, unknown> {
    let value: unknown;
    try {
        value = JSON.parse(strict.decode(bytes));
    } catch {
        refuse('backup_malformed', `${what} is not JSON in UTF-8`);
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) refuse('backup_malformed', `${what} is an object`);
    return value as Record<string, unknown>;
}

function exactly(value: Record<string, unknown>, names: readonly string[], what: string): void {
    const have = Object.keys(value).sort();
    if (have.length !== names.length || have.some((k, i) => k !== [...names].sort()[i])) refuse('backup_malformed', `${what} holds exactly ${names.join(', ')}`);
}

/** The content of a copy, opened through the recipient's agreement, every entry checked; or a BackupRefused. */
export function openBackup(compact: string, recipient: BackupRecipient): BackupContent {
    if (typeof compact !== 'string' || compact.length > MAX_BACKUP_CHARS) refuse('backup_malformed', `a copy is a JWE compact text of at most ${MAX_BACKUP_CHARS} characters`);
    const parts = compact.split('.');
    if (parts.length !== 5 || parts[1] !== '') refuse('backup_malformed', 'a copy is five segments, the second empty: ECDH-ES agrees on the key, it wraps none');
    const headerBytes = decodeBase64url(parts[0]);
    if (headerBytes === null) refuse('backup_malformed', 'the protected header is not base64url as RFC 7515 writes it');
    const header = jsonOf(headerBytes, 'the protected header');
    exactly(header, ['alg', 'cty', 'enc', 'epk', 'kid', 'typ'], 'the protected header');
    if (header.alg !== ALG || header.enc !== ENC || header.typ !== BACKUP_TYPE || header.cty !== CTY) {
        refuse('backup_malformed', `a copy is ${ALG} and ${ENC}, typ ${BACKUP_TYPE}, cty ${CTY}`);
    }
    if (header.kid !== recipient.kid) refuse('backup_key_unknown', `the copy is sealed for ${String(header.kid)}, not for this recovery key`);
    // The ephemeral key in the anchor's grammar of a P-256 key, as the recipient is at sealing.
    const epk = ecPublicKey(header.epk);
    if (epk === null) refuse('backup_malformed', 'epk is a P-256 public JWK in the anchor\'s grammar: exactly crv, kty, x and y, each coordinate 32 bytes in its one spelling, a point of the curve');
    const ephemeral = epk.key;
    const nonce = decodeBase64url(parts[2], NONCE_BYTES);
    const ciphertext = decodeBase64url(parts[3]);
    const tag = decodeBase64url(parts[4], TAG_BYTES);
    if (nonce === null || ciphertext === null || ciphertext.length === 0 || tag === null) refuse('backup_malformed', 'the nonce, the ciphertext or the tag is not base64url of its length');
    let plaintext: Uint8Array;
    try {
        const decipher = createDecipheriv('aes-256-gcm', concatKdf(recipient.agree(ephemeral)), nonce, { authTagLength: TAG_BYTES });
        decipher.setAAD(new TextEncoder().encode(parts[0]));
        decipher.setAuthTag(tag);
        plaintext = new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
    } catch {
        refuse('backup_unopenable', 'the tag does not verify under this recovery key');
    }
    return contentOf(plaintext);
}

/** The content a payload holds, every entry checked as an opener checks it, or a BackupRefused: the sealer runs it too. */
function contentOf(plaintext: Uint8Array): BackupContent {
    const payload = jsonOf(plaintext, 'the payload');
    // A copy authentic under its tag may still hold what no document holds -- a number past a double, as 1e999 reads, or a
    // nesting past a document's --, which the recursive canonical writer would throw on with no code of the format's.
    if (nesting(payload) > MAX_NESTING) refuse('backup_malformed', `a payload nests at most ${MAX_NESTING} levels`);
    let canonical: string;
    try {
        canonical = canonicalJson(payload);
    } catch {
        refuse('backup_malformed', 'the payload holds a value no document holds');
    }
    if (canonical !== strict.decode(plaintext)) refuse('backup_malformed', 'the payload is not the canonical JSON of its document');
    exactly(payload, ['created', 'env', 'format', 'wrapKeys'], 'the payload');
    if (payload.format !== BACKUP_FORMAT) refuse('backup_malformed', `the payload's format is ${BACKUP_FORMAT}`);
    if (!ENVS.includes(payload.env as Env)) refuse('backup_malformed', `the payload's env is one of ${ENVS.join(', ')}`);
    if (typeof payload.created !== 'number' || !Number.isSafeInteger(payload.created) || payload.created < 0) refuse('backup_malformed', 'created is a whole number of seconds');
    try {
        return { env: payload.env as Env, created: payload.created, wrapKeys: readRing(payload.wrapKeys, WRAP_KID_LABEL, 'wrapKeys') };
    } catch (error) {
        if (error instanceof SecretsRefused) refuse('backup_malformed', error.message);
        throw error;
    }
}

/** A new masker's document with the restored K_wrap ring in place of its own: the rest -- its key pairs, K_cont, its certificates -- is its own. */
export function restoredDocument(fresh: SecretsDocument, content: BackupContent): SecretsDocument {
    if (fresh.env !== content.env) refuse('backup_env_mismatch', `a copy of ${content.env} restored into ${fresh.env}`);
    return { ...fresh, wrapKeys: ringDocumentOf(content.wrapKeys) };
}
