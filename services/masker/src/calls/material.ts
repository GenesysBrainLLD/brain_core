// What a call reads of the material the core carries for its sources: a dictionary's pieces as stored, the keys of each Space and epoch its
// sources are under, each opened once from the wrap the masker holds and zeroed by the call (derivedMask.ts, compute.ts), and a name
// identity's canonical from its value (identityStep.ts, identityClasses.ts). A piece or a value no key can vouch for is material_unauthentic;
// a wrap's refusals are the custody's (wraps.ts).

import { decodeBase64url, isKid } from '../../../../packages/anchor/src/index.ts';
import { CodecRefused, blobEpoch, openRegistryValue } from '../codec/gbc1.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap, WrapPurpose } from '../custody/types.ts';
import { refused } from './refusal.ts';
import { openEpochKeyFor, wrapHeld } from './wraps.ts';

/** A wrap's row and its bytes: its grammar's refusal, the rest the custody's own to hold. The edge and a rendering read their wraps with it. */
export function wrapOf(value: unknown): SelfWrap {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) refused('wrap_malformed');
    const row = value as Readonly<Record<string, unknown>>;
    const members = Object.keys(row).sort().join();
    if (members !== 'blob,counter,kid,purpose,space') refused('wrap_malformed');
    const blob = decodeBase64url(row.blob);
    if (blob === null || !isKid(row.kid) || (row.space !== null && typeof row.space !== 'string') || typeof row.counter !== 'number') refused('wrap_malformed');
    return { purpose: row.purpose as WrapPurpose, space: row.space as string | null, counter: row.counter, kid: row.kid, blob };
}

/** A dictionary's pieces as stored, read: their bytes, and the one epoch they are under; or a material no key vouches for. */
export function piecesOf(dictionary: readonly string[]): { readonly bytes: Uint8Array[]; readonly epoch: number } {
    const bytes = dictionary.map((text) => decodeBase64url(text) ?? refused('material_unauthentic'));
    try {
        const epochs = new Set(bytes.map((b) => blobEpoch(b)));
        if (epochs.size !== 1) refused('material_unauthentic');
        return { bytes, epoch: [...epochs][0] as number };
    } catch (error) {
        if (error instanceof CodecRefused) refused('material_unauthentic');
        throw error;
    }
}

/**
 * The keys of a call's source wraps, by Space and epoch: each opened to decrypt, from the wrap the masker holds of that Space and epoch, the
 * first time it is asked for, under the call's workspace; `forget` zeroes them all. The wraps are gathered once, so that a source's epoch
 * costs one lookup, never a pass over every wrap.
 */
export function sourceKeyring(custody: Custody, workspace: string, wraps: readonly SelfWrap[]): { readonly keyOf: (space: string, epoch: number) => Uint8Array; readonly forget: () => void } {
    const bySpace = new Map<string, SelfWrap[]>();
    for (const w of wraps) {
        const at = `${w.space}\u0000${w.counter}`;
        const list = bySpace.get(at);
        if (list === undefined) bySpace.set(at, [w]);
        else list.push(w);
    }
    const keys = new Map<string, Uint8Array>();
    return {
        keyOf(space: string, epoch: number): Uint8Array {
            const at = `${space}\u0000${epoch}`;
            let key = keys.get(at);
            if (key === undefined) {
                key = openEpochKeyFor(custody, workspace, space, wrapHeld(custody, bySpace.get(at) ?? []), 'decrypt');
                keys.set(at, key);
            }
            return key;
        },
        forget(): void {
            for (const key of keys.values()) key.fill(0);
            keys.clear();
        },
    };
}

/**
 * The canonical of each of `identities` that `wanted` holds, opened of its value under its Space's key of the value's epoch, `pace`
 * awaited before each; a value no key vouches for refused material_unauthentic, by the caller's catch of CodecRefused.
 */
export async function openedCanonicals(identities: ReadonlyArray<{ readonly id: string; readonly space: string; readonly value: string }>, workspace: string,
    keyOf: (space: string, epoch: number) => Uint8Array, wanted: (id: string) => boolean, pace: () => Promise<void>): Promise<Map<string, string>> {
    const canonicals = new Map<string, string>();
    for (const identity of identities) {
        if (!wanted(identity.id)) continue;
        await pace();
        const bytes = decodeBase64url(identity.value) ?? refused('material_unauthentic');
        canonicals.set(identity.id, openRegistryValue(keyOf(identity.space, blobEpoch(bytes)), { workspace, space: identity.space, entity: identity.id }, bytes));
    }
    return canonicals;
}
