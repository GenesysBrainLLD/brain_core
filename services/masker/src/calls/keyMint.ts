// The call keys.mint: a new workspace's root, or a new Space's first epoch key, minted by the custody (custody.ts, mintWorkspaceRoot and
// mintSpaceEpochKey) and answered as its wrap alone, for the core to store beside the row it creates in the same transaction. The key never
// leaves the masker unwrapped, and the core, which cannot open the wrap, chooses nothing of it: the masker mints the secret, the core names
// the scope. THE REFUSALS, before anything is minted: a workspace outside the authority's grammar of a project's id (packages/masker-wire,
// PROJECT_ID), or a Space outside a Space's (the wrap's own grammar, custody/gbwrap.ts, SCOPE_ID), is scope_malformed, the code the
// channel has for a scope it cannot take. What the custody refuses past them is its own code, read into the channel's here.
//
// No lock and no table: what was minted before is the core's to know, which refuses a second minting of a counter in its store
// (services/core/src/repositories/enclaveWraps.ts, WrapAlreadyMinted). A creation the core loses to another discards its wrap unstored;
// a minted wrap no row holds opens nothing, its workspace's AAD naming a project that never was.

import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { PROJECT_ID, type KeyMintAnswer } from '../../../../packages/masker-wire/src/index.ts';
import type { Custody } from '../custody/custody.ts';
import { SCOPE_ID, WrapRefused } from '../custody/gbwrap.ts';
import { refused } from './refusal.ts';

export type KeyMintCall = { readonly workspace: string; readonly space: string | null };

export function keyMint(call: KeyMintCall, deps: { readonly custody: Custody }): KeyMintAnswer {
    const { workspace, space } = call;
    if (!PROJECT_ID.test(workspace) || (space !== null && !SCOPE_ID.test(space))) refused('scope_malformed');
    let wrap;
    try {
        wrap = space === null ? deps.custody.mintWorkspaceRoot(workspace) : deps.custody.mintSpaceEpochKey(workspace, space);
    } catch (error) {
        if (error instanceof WrapRefused) refused(error.code);
        throw error;
    }
    return { purpose: wrap.purpose as 1 | 2, space: wrap.space, counter: wrap.counter, kid: wrap.kid, blob: encodeBase64url(wrap.blob) };
}
