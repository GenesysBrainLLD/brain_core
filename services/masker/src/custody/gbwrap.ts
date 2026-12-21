// gbwrap/1, the format of a key the masker wraps for itself under K_wrap: a workspace's root,
// a Space's epoch key in service, a root or an epoch key retired. The format is written out in docs/architecture/formats/custody.md, with its
// vectors in vectors.json, so that another implementation can be written from those two alone. One copy of each constant lives here.
//
// Every wrap is AES-256-GCM under K_wrap, 32 random bytes in the masker's secret store (keyring.ts), so a wrap opens only if the
// masker wrote it: sealed to a public key, anyone holding it, an active core among them, could mint a root of its own.
// The associated data is rebuilt from the row and never stored -- the label, the purpose, the workspace, the Space, K_wrap's kid,
// the counter in 4 bytes --, and the workspace is the envelope's, never one the core names, so a wrap of another workspace fails
// the tag. A field out of its grammar is refused before any key is touched.

import { createCipheriv, createDecipheriv } from 'node:crypto';
import { decodeBase64url, isKid } from '../../../../packages/anchor/src/index.ts';
import { MAX_EPOCH, systemRandom, type Random } from '../codec/gbc1.ts';
import { symmetricKid } from './keyring.ts';
import { WRAP_PURPOSE, type WrapPurpose } from './types.ts';

/** The first field of every associated data: the format's name. */
export const WRAP_LABEL = 'gbwrap/1';
/** The label of K_wrap's kid (keyring.ts): the recipient of every wrap is that kid. */
export const WRAP_KID_LABEL = 'gbwrap/1 kid';
/** What a wrap seals: a root or an epoch key. */
export const SECRET_BYTES = 32;
export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;
/** The recipient in the associated data: a kid decoded. */
export const RECIPIENT_BYTES = 32;
/** A wrap: the nonce, the sealed secret, the tag. */
export const SELF_WRAP_BYTES = NONCE_BYTES + SECRET_BYTES + TAG_BYTES;
/** A workspace (a project's id) and a Space (a cluster's id), as the envelope's `ws` and `sp` name them. */
export const SCOPE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The refusals of a wrap, and the one of a retired key brought to encrypt or to mask. */
export type WrapCode = 'wrap_unopenable' | 'wrap_key_unknown' | 'wrap_malformed' | 'epoch_retired';

/** A wrap the masker will not seal, open or use, with its code. */
export class WrapRefused extends Error {
    readonly code: WrapCode;
    constructor(code: WrapCode, detail: string) {
        super(`${code}: ${detail}`);
        this.name = 'WrapRefused';
        this.code = code;
    }
}

export function refuseWrap(code: WrapCode, detail: string): never {
    throw new WrapRefused(code, detail);
}

/** The columns of a wrap's row the associated data is rebuilt from, the workspace the masker works under among them. */
export type WrapFields = {
    readonly purpose: WrapPurpose;
    readonly workspace: string;
    /** The Space of an epoch key; null for a root. */
    readonly space: string | null;
    /** The kid of the K_wrap the wrap is sealed under. */
    readonly recipient: string;
    /** The epoch, or a root's generation, in [0, MAX_EPOCH]. */
    readonly counter: number;
};

const LABEL_BYTES = new TextEncoder().encode(WRAP_LABEL);
const EMPTY = new Uint8Array(0);

function concat(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}

/** One field: its length in two bytes, big-endian, then its bytes (gbc/1's form, services/masker/src/codec/gbc1.ts). */
function field(bytes: Uint8Array): Uint8Array {
    return concat([Uint8Array.of(bytes.length >>> 8, bytes.length & 0xff), bytes]);
}

function u32(n: number): Uint8Array {
    return Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}

function scopeId(name: string, value: unknown): Uint8Array {
    if (typeof value !== 'string' || !SCOPE_ID.test(value)) refuseWrap('wrap_malformed', `${name} is 1 to 128 characters of [A-Za-z0-9_-]`);
    return new TextEncoder().encode(value);
}

type Checked = { readonly purpose: WrapPurpose; readonly workspace: Uint8Array; readonly space: Uint8Array; readonly recipient: Uint8Array; readonly counter: number };

/** The fields of a wrap, each in its grammar, or wrap_malformed; nothing here touches a key. */
function checkFields(fields: WrapFields): Checked {
    if (fields === null || typeof fields !== 'object') refuseWrap('wrap_malformed', 'the fields of a wrap are an object');
    const purpose = fields.purpose;
    if (purpose !== 1 && purpose !== 2 && purpose !== 4) refuseWrap('wrap_malformed', `no purpose ${String(purpose)}`);
    const workspace = scopeId('the workspace', fields.workspace);
    let space: Uint8Array = EMPTY;
    if (fields.space === null) {
        if (purpose === WRAP_PURPOSE.epoch) refuseWrap('wrap_malformed', `a wrap of purpose ${purpose} names its Space`);
    } else {
        if (purpose === WRAP_PURPOSE.root) refuseWrap('wrap_malformed', 'a root names no Space');
        space = scopeId('the Space', fields.space);
    }
    const recipient = isKid(fields.recipient) ? decodeBase64url(fields.recipient, RECIPIENT_BYTES) : null;
    if (recipient === null) refuseWrap('wrap_malformed', `the recipient is a kid, the base64url of ${RECIPIENT_BYTES} bytes`);
    const counter = fields.counter;
    if (typeof counter !== 'number' || !Number.isInteger(counter) || counter < 0 || counter > MAX_EPOCH) {
        refuseWrap('wrap_malformed', `the counter is an integer in [0, ${MAX_EPOCH}]`);
    }
    return { purpose, workspace, space, recipient, counter };
}

/** The fields of a wrap held to their grammar, or wrap_malformed: what the custody checks before it touches a key or its cache. */
export function assertWrapFields(fields: WrapFields): void {
    checkFields(fields);
}

/**
 * The associated data of a wrap, rebuilt from its row and never stored: every field a big-endian u16 length and its
 * bytes, in this order: `gbwrap/1`, the purpose, the workspace, the Space (empty for a root), the recipient, the counter.
 */
export function wrapAssociatedData(fields: WrapFields): Uint8Array {
    const f = checkFields(fields);
    return concat([
        field(LABEL_BYTES),
        field(Uint8Array.of(f.purpose)),
        field(f.workspace),
        field(f.space),
        field(f.recipient),
        field(u32(f.counter)),
    ]);
}

function gcmSeal(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Uint8Array {
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(aad);
    return concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

/**
 * The plaintext of `sealed` (ciphertext and tag), or null when the tag does not verify. The decipher's own buffers, which
 * hold the plaintext -- a key, whatever the purpose -- or what an unverified tag left of it, are zeroed once copied out,
 * so the copy returned is the only one, its caller's to zero or keep.
 */
function gcmOpen(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Uint8Array | null {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    const parts: Uint8Array[] = [];
    try {
        parts.push(decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)));
        parts.push(decipher.final());
        return concat(parts);
    } catch {
        return null;
    } finally {
        for (const part of parts) part.fill(0);
    }
}

function checkSecret(secret: unknown): Uint8Array {
    if (!(secret instanceof Uint8Array) || secret.length !== SECRET_BYTES) refuseWrap('wrap_malformed', `a wrap seals ${SECRET_BYTES} bytes`);
    return secret;
}

function draw(random: Random): Uint8Array {
    const nonce = random(NONCE_BYTES);
    if (!(nonce instanceof Uint8Array) || nonce.length !== NONCE_BYTES) throw new TypeError(`a source of nonces gives ${NONCE_BYTES} bytes`);
    return nonce;
}

/**
 * A secret sealed for the masker itself (purpose 1, 2 or 4) under K_wrap, whose kid the recipient must be: nonce (12) ||
 * ciphertext (32) || tag (16), 60 bytes.
 */
export function sealSelfWrap(wrapKey: Uint8Array, fields: WrapFields, secret: Uint8Array, random: Random = systemRandom): Uint8Array {
    const aad = wrapAssociatedData(fields);
    if (!(wrapKey instanceof Uint8Array) || wrapKey.length !== SECRET_BYTES || symmetricKid(wrapKey, WRAP_KID_LABEL) !== fields.recipient) {
        refuseWrap('wrap_malformed', 'a self wrap is sealed under the K_wrap its recipient names');
    }
    const nonce = draw(random);
    return concat([nonce, gcmSeal(wrapKey, nonce, checkSecret(secret), aad)]);
}

/** The secret of a self wrap (purpose 1, 2 or 4), opened under K_wrap and the associated data of `fields`. */
export function openSelfWrap(wrapKey: Uint8Array, fields: WrapFields, blob: Uint8Array): Uint8Array {
    const aad = wrapAssociatedData(fields);
    if (!(blob instanceof Uint8Array) || blob.length !== SELF_WRAP_BYTES) refuseWrap('wrap_malformed', `a wrap of purpose ${fields.purpose} is ${SELF_WRAP_BYTES} bytes`);
    const secret = gcmOpen(wrapKey, blob.subarray(0, NONCE_BYTES), blob.subarray(NONCE_BYTES), aad);
    if (secret === null) refuseWrap('wrap_unopenable', 'the tag does not verify under this key and these fields');
    return secret;
}
