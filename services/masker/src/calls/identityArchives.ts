// identity.archives: of a person's erasure, the rows of the identity step's archives that hold what it takes, which only the masker can
// tell, since a row's content is sealed: a judgment or a proposal whose windows were rebuilt from a
// passage the erasure rewrote or a write it sealed again, or whose pair names one of her identities; a node's row of the key index that
// is one of hers. A row that does not open is named too: nothing the masker cannot read is kept. No turn of any model; counts alone logged.

import type { IdentityArchivesAnswer, SealedRow } from '../../../../packages/masker-wire/src/index.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { ArchiveUnopenable, openArchive, type ArchiveKind } from '../identity/archives.ts';
import type { WindowSource } from '../identity/nodes.ts';
import type { IndexRow, JudgmentRow, ProposalRow } from '../identity/step.ts';
import { forgetTagKeys, type TagKeys } from '../tags/keys.ts';
import { openRootHeld } from './wraps.ts';

export type IdentityArchivesCall = {
    readonly workspace: string; readonly roots: readonly SelfWrap[]; readonly identities: readonly string[];
    readonly passages: ReadonlyArray<{ readonly document: string; readonly ordinal: number }>; readonly writes: readonly string[];
    readonly keys: readonly SealedRow[]; readonly judgments: readonly SealedRow[]; readonly proposals: readonly SealedRow[];
};

/** The keys of the rows of `kind` that `holds` says hold her, or that do not open. */
function holding<T>(keys: TagKeys, workspace: string, kind: ArchiveKind, rows: readonly SealedRow[], holds: (row: T) => boolean): string[] {
    return rows.filter((row) => {
        try {
            return holds(openArchive(keys, workspace, kind, row.key, row.sealed) as T);
        } catch (error) {
            if (error instanceof ArchiveUnopenable) return true;
            throw error;
        }
    }).map((row) => row.key).sort();
}

/** Every row of the three archives that holds her: see the head of this file. */
export function identityArchivesCall(call: IdentityArchivesCall, deps: { readonly custody: Custody }): IdentityArchivesAnswer {
    const { workspace } = call;
    const { keys } = openRootHeld(deps.custody, workspace, call.roots);
    try {
        const hers = new Set(call.identities);
        const writes = new Set(call.writes);
        const passages = new Set(call.passages.map((p) => `${p.document}#${p.ordinal}`));
        const touched = (s: WindowSource) => writes.has(s.write) || s.ordinals.some((o) => passages.has(`${s.document}#${o}`));
        return {
            keys: holding<IndexRow>(keys, workspace, 'node', call.keys, (row) => hers.has(row.id)),
            judgments: holding<JudgmentRow>(keys, workspace, 'judgment', call.judgments, (row) => hers.has(row.a) || hers.has(row.b) || row.sources.some(touched)),
            proposals: holding<ProposalRow>(keys, workspace, 'proposal', call.proposals,
                (row) => touched(row.source) || row.pairs.some(([a, b]) => hers.has(a) || hers.has(b))),
        };
    } finally {
        forgetTagKeys(keys);
    }
}
