// Which wrap of what the core carries the masker opens. The core carries every wrap in service, one per kid of K_wrap, and the masker
// opens the one it holds the key of, its current kid first: the masker names nothing, so a rotation of K_wrap costs the core no knowledge
// of it and no round trip more, and during one, with old and new rows side by side, a replica holding either opens what it holds. A list
// with no kid the masker holds is wrap_key_unknown. What was brought stays unjudged but for what it opens: the opening is under the
// envelope's scope, and the custody's AEAD is the comparison.

import { MAX_EPOCH } from '../codec/gbc1.ts';
import type { Custody } from '../custody/custody.ts';
import { WrapRefused } from '../custody/gbwrap.ts';
import type { SelfWrap } from '../custody/types.ts';
import type { TagKeys } from '../tags/keys.ts';
import { refused } from './refusal.ts';

/** The wrap of the list the masker holds the key of, its current kid first. */
export function wrapHeld(custody: Custody, wraps: readonly SelfWrap[]): SelfWrap {
    const current = custody.wrapKid();
    return wraps.find((w) => w.kid === current) ?? wraps.find((w) => custody.holdsWrapKey(w.kid)) ?? refused('wrap_key_unknown');
}

/** A custody's refusal as the channel's: its four codes are the channel's own (packages/masker-wire). */
function underCustody<T>(open: () => T): T {
    try {
        return open();
    } catch (error) {
        if (error instanceof WrapRefused) refused(error.code);
        throw error;
    }
}

/** The stable keys of the workspace the envelope names, from the root the masker holds, and that root's generation: the call zeroes the copy. */
export function openRootHeld(custody: Custody, workspace: string, roots: readonly SelfWrap[]): { readonly keys: TagKeys; readonly generation: number } {
    const wrap = wrapHeld(custody, roots);
    return { keys: underCustody(() => custody.openRoot(workspace, wrap)), generation: wrap.counter };
}

/**
 * The Space's epoch key to seal under, from the wrap the masker holds, only of the epoch the context says is current and only in service.
 * The refusals in their order: a context with no epoch reads no wrap; then the wrap must be authentic before its counter or its
 * purpose is judged, so that epoch_not_current and epoch_retired always name a wrap the masker wrote.
 */
export function openEpochKeyToSeal(custody: Custody, workspace: string, space: string, wraps: readonly SelfWrap[], currentEpoch: number | undefined): { readonly key: Uint8Array; readonly epoch: number } {
    if (currentEpoch === undefined || !Number.isInteger(currentEpoch) || currentEpoch < 0 || currentEpoch > MAX_EPOCH) refused('epoch_context_missing');
    const wrap = wrapHeld(custody, wraps);
    const key = underCustody(() => custody.openEpochKey(workspace, space, wrap, 'encrypt'));
    if (wrap.counter !== currentEpoch) {
        key.fill(0);
        refused('epoch_not_current');
    }
    return { key, epoch: wrap.counter };
}

/** A wrap of a reseal, opened as what it is opened for: `from` to decrypt, `to` to encrypt. */
export function openEpochKeyFor(custody: Custody, workspace: string, space: string, wrap: SelfWrap, use: 'encrypt' | 'decrypt'): Uint8Array {
    return underCustody(() => custody.openEpochKey(workspace, space, wrap, use));
}
