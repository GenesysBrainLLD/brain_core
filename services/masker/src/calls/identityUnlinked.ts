// identity.unlinked: of a person's erasure, the identities the identity step read beside her class and did not link -- a name of hers the
// judge read below its threshold, or another's --, which only the masker can tell, the pairs a step read being sealed in its generation's
// state: each identity that a score of every state given pairs with one of hers and that is none of hers. The core proposes them as
// candidates an administrator confirms, never erased unconfirmed. No turn of any model; counts alone logged.

import type { IdentityUnlinkedAnswer } from '../../../../packages/masker-wire/src/index.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { ArchiveUnopenable, openArchive } from '../identity/archives.ts';
import { STATE_KEY, type StepState } from '../identity/step.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { refused } from './refusal.ts';
import { openRootHeld } from './wraps.ts';

export type IdentityUnlinkedCall = {
    readonly workspace: string; readonly roots: readonly SelfWrap[]; readonly identities: readonly string[]; readonly states: readonly string[];
};

/** The identities unlinked beside hers in every state, opened under the workspace's root; material_unauthentic for a state that does not open. */
export function identityUnlinkedCall(call: IdentityUnlinkedCall, deps: { readonly custody: Custody }): IdentityUnlinkedAnswer {
    const { workspace } = call;
    const { keys } = openRootHeld(deps.custody, workspace, call.roots);
    try {
        const hers = new Set(call.identities);
        const reads: Array<ReadonlySet<string>> = [];
        for (const sealed of call.states) {
            let state: StepState;
            try {
                state = openArchive(keys, workspace, 'state', STATE_KEY(keys), sealed) as StepState;
            } catch (error) {
                if (error instanceof ArchiveUnopenable) refused('material_unauthentic');
                throw error;
            }
            const read = new Set<string>();
            for (const [a, b] of state.scores) {
                if (hers.has(a) && !hers.has(b)) read.add(b);
                else if (hers.has(b) && !hers.has(a)) read.add(a);
            }
            reads.push(read);
        }
        const [first, ...rest] = reads;
        return { unlinked: [...(first ?? [])].filter((id) => rest.every((read) => read.has(id))).sort() };
    } finally {
        forgetTagKeys(keys);
    }
}
