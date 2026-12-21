// The core's one authenticated seal of bytes, AES-256-GCM, for the texts it seals for itself -- the OAuth state cookie (oauth/stateCookie.ts)
// and a follower's cursor (feedCursor.ts) --: a new IV of 12 bytes for each sealing, GCM's own length, drawn at random, and a tag of 16, its
// whole; the key and the associated data its caller's, named at each call. What a caller keeps is its own: its form, its key's derivation and
// rotation, and the parsing of what it opens. A seal altered in any byte, or opened under another key or with other associated data, opens as none.

import { Buffer } from 'node:buffer';
import { createCipheriv, createDecipheriv, randomBytes, type KeyObject } from 'node:crypto';

/** The IV's bytes: GCM's own length, which no derivation of it needs, a new one at random for each sealing. */
export const SEAL_IV_BYTES = 12;
/** The tag's bytes: GCM's whole, never one cut shorter. */
export const SEAL_TAG_BYTES = 16;

/** A sealing's three parts, which its caller lays out in its own form. */
export type SealedBytes = { readonly iv: Buffer; readonly ciphertext: Buffer; readonly tag: Buffer };

/** `plain` sealed under `key`, `associated` authenticated beside it: a new IV, the ciphertext and its tag. */
export function sealBytes(key: KeyObject | Buffer, associated: Buffer, plain: Buffer): SealedBytes {
    const iv = randomBytes(SEAL_IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: SEAL_TAG_BYTES });
    cipher.setAAD(associated);
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
    return { iv, ciphertext, tag: cipher.getAuthTag() };
}

/** The bytes `sealed` holds, opened under `key` with `associated`: none where its IV or tag is not of its length, or any of it not that key's sealing with that data. */
export function openBytes(key: KeyObject | Buffer, associated: Buffer, sealed: SealedBytes): Buffer | null {
    if (sealed.iv.length !== SEAL_IV_BYTES || sealed.tag.length !== SEAL_TAG_BYTES) return null;
    try {
        const decipher = createDecipheriv('aes-256-gcm', key, sealed.iv, { authTagLength: SEAL_TAG_BYTES });
        decipher.setAAD(associated);
        decipher.setAuthTag(sealed.tag);
        return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
    } catch {
        return null;
    }
}
