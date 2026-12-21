// The call epoch.reseal: a job's ciphertexts, sealed before a rotation the commit refused them for, opened with the wrap of the epoch they
// are under and sealed again under the current one: the same columns but the epoch, the same pieces and count, the same values. No NER, no
// extraction, no embedding: tags, text and vectors do not depend on the epoch, since the tag key is stable. No envelope either: the scope is
// the call's, the AEAD of every wrap and blob compares it, and the core is trusted for authorization. THE REFUSALS, in their order:
//   - a wrap whose row names another Space than the material's: material_scope_mismatch, read from the columns before any key; no epoch in
//     the core's hand: epoch_context_missing; no wrap under a kid of K_wrap the masker holds: wrap_key_unknown;
//   - `from` to decrypt, its purpose 2 or 4, `to` to encrypt, 2 alone, under the workspace and the Space the call names: a wrap of another
//     scope relabelled to this one opens nothing, wrap_unopenable; a `to` of purpose 4, epoch_retired; `to` of another epoch than the
//     Space's current, epoch_not_current; behind `from`, epoch_rollback; a blob of another epoch than `from`, or one the codec refuses,
//     material_unauthentic: a value no one vouches for is never sealed under the current key, and comes back to the core as a failure.

import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import type { EpochResealAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { CodecRefused, blobEpoch, resealFamilyDictionary, resealRegistryValue, type Random } from '../codec/gbc1.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { openEpochKeyFor, wrapHeld } from './wraps.ts';
import { refused } from './refusal.ts';

/** A write's dictionary to seal again, as the server's reader made it: its scope, its family and namespace, the two epochs' wraps, its pieces. */
export type ResealCall = {
    readonly workspace: string;
    readonly space: string;
    readonly family: string;
    readonly namespace: string;
    readonly currentEpoch: number | undefined;
    readonly from: readonly SelfWrap[];
    readonly to: readonly SelfWrap[];
    readonly dictionary: readonly string[];
};

export type EpochResealCall = ResealCall & { readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }> };

/** A reseal's two keys and their epochs: `from`'s to open what the call carries, `to`'s, the Space's current, to seal it again. */
export type ResealKeys = { readonly fromKey: Uint8Array; readonly toKey: Uint8Array; readonly from: number; readonly to: number };

/** A ciphertext as the wire brings it: bytes in base64url, of the epoch of `from`; or a material no key vouches for. */
export function bytesOf(text: string, epoch: number): Uint8Array {
    const bytes = decodeBase64url(text);
    if (bytes === null || blobEpoch(bytes) !== epoch) refused('material_unauthentic');
    return bytes;
}

/**
 * `seal` run under a reseal's two keys, the refusals in the order this file's head lists them, what the codec refuses in it
 * material_unauthentic; both keys zeroed once it ends, whatever it came to. One copy for each reseal of a write: a rotation's, an erasure's.
 */
export function underResealKeys<T>(call: ResealCall, custody: Custody, seal: (keys: ResealKeys) => T): T {
    const { workspace, space } = call;
    if ([...call.from, ...call.to].some((wrap) => wrap.space !== space)) refused('material_scope_mismatch');
    if (call.currentEpoch === undefined) refused('epoch_context_missing');
    // Every wrap in service of each epoch, one per kid of K_wrap: the masker opens the one it holds, as the first statement's wraps (wraps.ts).
    const from = wrapHeld(custody, call.from);
    const to = wrapHeld(custody, call.to);
    const fromKey = openEpochKeyFor(custody, workspace, space, from, 'decrypt');
    try {
        const toKey = openEpochKeyFor(custody, workspace, space, to, 'encrypt');
        try {
            if (to.counter !== call.currentEpoch) refused('epoch_not_current');
            if (to.counter < from.counter) refused('epoch_rollback');
            return seal({ fromKey, toKey, from: from.counter, to: to.counter });
        } catch (error) {
            if (error instanceof CodecRefused) refused('material_unauthentic');
            throw error;
        } finally {
            toKey.fill(0);
        }
    } finally {
        fromKey.fill(0);
    }
}

export function epochReseal(call: EpochResealCall, deps: { readonly custody: Custody; readonly random: Random }): EpochResealAnswer {
    const { workspace, space } = call;
    return underResealKeys(call, deps.custody, ({ fromKey, toKey, from, to }) => {
        const pieces = resealFamilyDictionary(fromKey, toKey, to, { workspace, space, family: call.family, namespace: call.namespace },
            call.dictionary.map((piece) => bytesOf(piece, from)), deps.random);
        const values = call.values.map(({ id, blob }) => ({
            id,
            blob: encodeBase64url(resealRegistryValue(fromKey, toKey, to, { workspace, space, entity: id }, bytesOf(blob, from), deps.random)),
        }));
        return { epoch: to, dictionary: pieces.map((piece) => encodeBase64url(piece)), values };
    });
}
