// The rings of the masker's symmetric keys: K_wrap seals and authenticates the wraps the masker
// writes for itself (gbwrap/1, purposes 1, 2 and 4, docs/architecture/formats/custody.md), K_cont seals the continuation (gbcap/1). Each
// is 32 random bytes in the masker's secret store, equal across replicas, never in the core, and rotated with a kid: the base64url of an
// HMAC-SHA256 under the key of its ring's label, 43 characters, a key check value that names the key and gives no handle on it, on which
// replicas agree with no registry. The label keeps the two rings apart -- one value put in both shows two kids --, and the secret store
// refuses a kid its key and label do not give (services/masker/src/custody/secretStore.ts). A ring holds the kid the masker seals under
// and every key still accepted: the old K_wrap until its re-wrap is done (services/masker/src/custody/custody.ts, rewrap), the old K_cont
// while a capability sealed under it may live (gbcap.ts); which keys, the secret store's, read at the masker's start.

import { createHmac } from 'node:crypto';
import { encodeBase64url, isKid } from '../../../../packages/anchor/src/index.ts';
import type { Random } from '../codec/gbc1.ts';

/** The length of every symmetric key of the masker. */
export const SYMMETRIC_KEY_BYTES = 32;
/** The label of K_cont's kid. gbcap/1's format names its key by it. */
export const CONTINUATION_KID_LABEL = 'gbcap/1 kid';

/** The kid of a symmetric key: base64url(HMAC-SHA256(key, label)), unpadded, 43 characters. */
export function symmetricKid(key: Uint8Array, label: string): string {
    return encodeBase64url(new Uint8Array(createHmac('sha256', key).update(label, 'utf8').digest()));
}

/** A symmetric key and its kid. */
export type SymmetricKey = { readonly kid: string; readonly key: Uint8Array };

/** A ring: the kid sealed under, and every key accepted, by kid, the current one among them. */
export type SymmetricRing = {
    readonly label: string;
    readonly current: string;
    readonly keys: ReadonlyMap<string, Uint8Array>;
};

/**
 * A ring of keys whose kids their label gives, the current one among them. The secret store checks each kid before it
 * builds one, with its own refusals; a ring that breaks these is a defect of its caller, and throws.
 */
export function symmetricRing(label: string, keys: readonly SymmetricKey[], current: string): SymmetricRing {
    const byKid = new Map<string, Uint8Array>();
    for (const { kid, key } of keys) {
        if (!(key instanceof Uint8Array) || key.length !== SYMMETRIC_KEY_BYTES) throw new TypeError(`a key of the ${label} ring is ${SYMMETRIC_KEY_BYTES} bytes`);
        if (!isKid(kid) || symmetricKid(key, label) !== kid) throw new TypeError(`a key of the ${label} ring is held under its own kid`);
        if (byKid.has(kid)) throw new TypeError(`the ${label} ring holds ${kid} twice`);
        byKid.set(kid, Uint8Array.from(key));
    }
    if (!byKid.has(current)) throw new TypeError(`the current kid of the ${label} ring is one of its keys`);
    return Object.freeze({ label, current, keys: byKid });
}

/** A fresh key of a ring: 32 bytes from `random`, and its kid. */
export function freshSymmetricKey(label: string, random: Random): SymmetricKey {
    const key = random(SYMMETRIC_KEY_BYTES);
    if (!(key instanceof Uint8Array) || key.length !== SYMMETRIC_KEY_BYTES) throw new TypeError(`a source of keys gives ${SYMMETRIC_KEY_BYTES} bytes`);
    return { kid: symmetricKid(key, label), key: Uint8Array.from(key) };
}
