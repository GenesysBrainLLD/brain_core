// What the masker seals for one request, to read again itself, the core carrying it and opening none of it: gbrel/1, a released answer's
// frame, for the masker's own edge, which renders it in its TLS (calls/releaseCall.ts; edge/work.ts); gbstep/1, an agent's step as its
// model wrote it, for the masker to place in the request's later prompts (calls/completion.ts). AES-256-GCM under K_cont's current key
// (keyring.ts), a new 12-byte nonce each, its associated data the profile, the key's kid and the request's envelope id, so that it opens for
// that request and that use alone; four base64url parts, unpadded, apart by dots: the kid, the nonce, the ciphertext, the tag. Its length is
// what it seals'. Nothing here logs, nor keeps a key past a call: an opening zeroes the copy it was handed.

import { createCipheriv, createDecipheriv } from 'node:crypto';
import { decodeBase64url, encodeBase64url, isKid } from '../../../../packages/anchor/src/index.ts';
import type { Random } from '../codec/gbc1.ts';
import type { ContinuationKey } from './custody.ts';

/** What a request's sealing is for: a released answer's frame, or a step as its model wrote it. */
type Profile = 'gbrel/1' | 'gbstep/1';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

const associated = (profile: Profile, kid: string, mid: string): Uint8Array => new TextEncoder().encode(`${profile} ${kid} ${mid}`);

/** A released answer's frame sealed for the request `mid` under `key`, K_cont's current. */
export const sealReleased = (key: ContinuationKey, mid: string, frame: Uint8Array, random: Random): string => sealFor('gbrel/1', key, mid, frame, random);
/** The frame sealed for the request `mid`, opened under the key its kid names; null for one of no form, of no key, or that does not authenticate. */
export const openReleased = (sealed: string, keyOf: (kid: string) => Uint8Array | null, mid: string): Uint8Array | null => openFor('gbrel/1', sealed, keyOf, mid);
/** An agent's step as its model wrote it, sealed for the request `mid` under `key`, K_cont's current. */
export const sealWritten = (key: ContinuationKey, mid: string, step: string, random: Random): string => sealFor('gbstep/1', key, mid, new TextEncoder().encode(step), random);
/** A step sealed for the request `mid` as its model wrote it, opened; null for one of no form, of no key, or that does not authenticate. */
export function openWritten(sealed: string, keyOf: (kid: string) => Uint8Array | null, mid: string): string | null {
    const opened = openFor('gbstep/1', sealed, keyOf, mid);
    return opened === null ? null : new TextDecoder('utf-8', { fatal: true }).decode(opened);
}

function sealFor(profile: Profile, key: ContinuationKey, mid: string, frame: Uint8Array, random: Random): string {
    const nonce = random(NONCE_BYTES);
    if (!(nonce instanceof Uint8Array) || nonce.length !== NONCE_BYTES) throw new TypeError(`a nonce is ${NONCE_BYTES} random bytes`);
    const cipher = createCipheriv('aes-256-gcm', key.key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(associated(profile, key.kid, mid));
    const sealed = Buffer.concat([cipher.update(frame), cipher.final()]);
    return [encodeBase64url(new TextEncoder().encode(key.kid)), encodeBase64url(nonce), encodeBase64url(new Uint8Array(sealed)), encodeBase64url(new Uint8Array(cipher.getAuthTag()))].join('.');
}

function openFor(profile: Profile, sealed: string, keyOf: (kid: string) => Uint8Array | null, mid: string): Uint8Array | null {
    const parts = sealed.split('.');
    if (parts.length !== 4) return null;
    const [kidBytes, nonce, ciphertext, tag] = parts.map((part) => decodeBase64url(part));
    if (kidBytes === null || kidBytes === undefined || nonce === null || nonce === undefined || ciphertext === null || ciphertext === undefined || tag === null || tag === undefined
        || nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) return null;
    const kid = new TextDecoder().decode(kidBytes);
    if (!isKid(kid)) return null;
    const key = keyOf(kid);
    if (key === null) return null;
    try {
        const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
        decipher.setAAD(associated(profile, kid, mid));
        decipher.setAuthTag(tag);
        return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
    } catch {
        return null;
    } finally {
        key.fill(0);
    }
}
