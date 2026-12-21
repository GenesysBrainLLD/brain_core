// What the call identity.list reads (identityList.ts), as the channel's reader reads it (server/readers.ts): in a module of its own, so that
// the reader and the call reach it, and neither the other.

import type { ClearRendering, ExitFamily } from '../../../../packages/masker-wire/src/index.ts';
import type { SelfWrap } from '../custody/types.ts';

/** An identity of the page as its masked result names it: its id, its type, and how many form slots its rendering holds. */
export type ListedSlots = { readonly id: string; readonly type: ExitFamily; readonly forms: number };

/** What a list's pairs are read off: the sealed state, its roots, the pairs given an input, each name's first writing by its id. */
export type ListPairs = {
    readonly state: string; readonly roots: readonly SelfWrap[]; readonly inputs: ReadonlyArray<readonly [string, string]>; readonly firsts: ReadonlyMap<string, string>;
};

/** The call as its reader read it: the body's bytes decoded, the page's identities off the masked result, one list of namespaces each. */
export type IdentityListCall = {
    readonly workspace: string;
    readonly proof: string;
    readonly body: Uint8Array;
    readonly clientKey: string;
    readonly result: string;
    readonly page: readonly ListedSlots[];
    readonly forms: ReadonlyArray<readonly string[]>;
    readonly rendering: ClearRendering;
    /** Asked with pairs where a state is kept: how many, and what they are read off. */
    readonly pairs: (ListPairs & { readonly count: number }) | null;
};
