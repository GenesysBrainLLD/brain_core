// The stable keys of the tag schema gbtag/1, derived from the workspace's root, which only the masker holds, by HKDF-SHA256 (RFC 5869:
// the root the input key material, an empty salt, the label the info, 32 bytes) under one label each, so that no key opens another's
// domain: K_tag the identities' commitments and ids (identity.ts); K_lookup the ml1_ keys (mentionLookup.ts); K_idem an operation's
// idempotency fingerprint; K_erase the keys of the names a profile leaves in clear (erasure.ts), apart from every tag's and
// lookup's; K_vocab the entries of a project's clear vocabulary (vocabulary.ts), so that only the masker makes one; K_judge the keys of
// the identity step's archives' rows and K_archive their seal (services/masker/src/identity/archives.ts). The epoch keys are no function
// of the root: fresh entropy per Space, so that a member removed who kept the root does not derive the next one.

import { hkdfSync } from 'node:crypto';

/** The seven stable keys of a workspace, 32 bytes each. */
export type TagKeys = {
    readonly tag: Uint8Array; readonly lookup: Uint8Array; readonly idem: Uint8Array; readonly erase: Uint8Array; readonly vocab: Uint8Array;
    readonly judge: Uint8Array; readonly archive: Uint8Array;
};

/** The HKDF info of each key: a change of one is a new schema, since every tag, lookup key or erasure key under it would change. */
export const TAG_KEY_LABELS = Object.freeze({
    tag: 'gb/1/tag', lookup: 'gb/1/lookup', idem: 'gb/1/idem', erase: 'gb/1/erase', vocab: 'gb/1/vocab', judge: 'gb/1/judge', archive: 'gb/1/archive',
} as const);

/** The length of a workspace's root, and of each key derived from it. */
export const ROOT_BYTES = 32;
const KEY_BYTES = 32;

/** The stable keys of the workspace whose root this is. A root that is not exactly 32 bytes is refused. */
export function deriveTagKeys(root: Uint8Array): TagKeys {
    if (!(root instanceof Uint8Array) || root.byteLength !== ROOT_BYTES) {
        throw new RangeError(`a workspace root is exactly ${ROOT_BYTES} bytes`);
    }
    const derive = (label: string) => new Uint8Array(hkdfSync('sha256', root, new Uint8Array(0), label, KEY_BYTES));
    return Object.freeze({
        tag: derive(TAG_KEY_LABELS.tag), lookup: derive(TAG_KEY_LABELS.lookup), idem: derive(TAG_KEY_LABELS.idem), erase: derive(TAG_KEY_LABELS.erase),
        vocab: derive(TAG_KEY_LABELS.vocab), judge: derive(TAG_KEY_LABELS.judge), archive: derive(TAG_KEY_LABELS.archive),
    });
}

/** Every key's bytes written over with zeros: a call that opened a root ends so, holding none of its keys past its answer. */
export function forgetTagKeys(keys: TagKeys): void {
    keys.tag.fill(0);
    keys.lookup.fill(0);
    keys.idem.fill(0);
    keys.erase.fill(0);
    keys.vocab.fill(0);
    keys.judge.fill(0);
    keys.archive.fill(0);
}
