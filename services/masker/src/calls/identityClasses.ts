// identity.classes: an administrator's operation on a project's classes, or a person's erasure, computed with the function and the scores
// the step computed with: the generation's sealed state, which only the masker opens, gives each node's detected type, each pair's score,
// each pair of two full names with no word in common, which no union of persons crosses whatever the operation makes of the types, each
// person's short form with its names, and what the keys need of the pages; the core hands the inputs, the types and the values. The outcome
// is one function of them (packages/identity-classes/src/operation.ts), so that a manual input keeps the step's state and invalidates none
// of its judgments, its closures paced as the step's work is, ended at the first checkpoint past its deadline; and the generation's keys
// the step's rule on the classes it leaves (identity/names.ts), each node's canonical opened of its value. An erasure keeps of the state
// only the others' types and what their keys need, sealed again. No turn of any model.

import { operationOutcomeWork } from '../../../../packages/identity-classes/src/operation.ts';
import { paced } from '../../../../packages/identity-classes/src/paced.ts';
import type { ClassesOperation, IdentityClassesAnswer, StepIdentity, StepInput } from '../../../../packages/masker-wire/src/index.ts';
import { CodecRefused, type Random } from '../codec/gbc1.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { ArchiveUnopenable, openArchive, sealArchive } from '../identity/archives.ts';
import { publishedNames } from '../identity/names.ts';
import { questionsPace } from '../identity/pace.ts';
import { STATE_KEY, type StepDeps, type StepState } from '../identity/step.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { openedCanonicals, sourceKeyring } from './material.ts';
import { refused } from './refusal.ts';
import { openRootHeld } from './wraps.ts';

export type IdentityClassesCall = {
    readonly workspace: string; readonly roots: readonly SelfWrap[]; readonly state: string | null;
    readonly types: ReadonlyArray<{ readonly id: string; readonly type: string }>;
    readonly inputs: readonly StepInput[]; readonly version: number; readonly operation: ClassesOperation;
    readonly identities: ReadonlyArray<Omit<StepIdentity, 'wraps' | 'type'> & { readonly type: string; readonly wraps: readonly SelfWrap[] }>;
};

export type IdentityClassesCallDeps = {
    readonly custody: Custody; readonly random: Random; readonly clock: () => number; readonly yieldToQuestions: StepDeps['yieldToQuestions'];
};

/**
 * The operation's outcome on the state opened under the workspace's root, the state the generation it publishes keeps and its keys;
 * material_unauthentic for a state or a value that does not open, material_scope_mismatch for a value's wrap of another Space.
 */
export async function identityClassesCall(call: IdentityClassesCall, deps: IdentityClassesCallDeps, signal: AbortSignal): Promise<IdentityClassesAnswer> {
    const { workspace, operation } = call;
    if (call.identities.some((i) => i.wraps.some((wrap) => wrap.space !== i.space))) refused('material_scope_mismatch');
    const { keys } = openRootHeld(deps.custody, workspace, call.roots);
    const keyring = sourceKeyring(deps.custody, workspace, call.identities.flatMap((i) => i.wraps));
    try {
        let state: StepState | null = null;
        if (call.state !== null) {
            try {
                state = openArchive(keys, workspace, 'state', STATE_KEY(keys), call.state) as StepState;
            } catch (error) {
                if (error instanceof ArchiveUnopenable) refused('material_unauthentic');
                throw error;
            }
        }
        // An erasure keeps of the state her types and shapes no more, and no score, pair of names apart nor short form, each read on what may
        // have shown her: its classes are the manual links' until the step it asks reads them again. The others' types and shapes stay.
        const erased = new Set(operation.kind === 'erasure' ? operation.identities : []);
        const kept: StepState | null = state === null || erased.size === 0 ? state : {
            threshold: state.threshold, types: state.types.filter(([id]) => !erased.has(id)), scores: [], apart: [], shapes: state.shapes.filter(([id]) => !erased.has(id)),
            shortForms: [],
        };
        const pace = questionsPace(deps, signal);
        const checked = async () => { signal.throwIfAborted(); await pace(); };
        const outcome = await paced(operationOutcomeWork({
            types: new Map<string, string>([...call.types.map((t) => [t.id, t.type] as const), ...(kept?.types ?? [])]),
            scores: (kept?.scores ?? []).map(([a, b, score]) => ({ a, b, score })), apart: kept === null ? [] : kept.apart,
            shortForms: (kept?.shortForms ?? []).map(([id, names]) => ({ id, names })),
            // With no state there is no score, so no pair passes any threshold: the classes are the manual links'.
            threshold: state?.threshold ?? Number.MAX_VALUE,
            inputs: call.inputs, version: call.version, operation,
        }), checked);
        if (outcome.refusal !== null) return { ...outcome, state: call.state, names: [] };
        // The keys the step would publish of these classes: each node the state holds, its canonical opened of its value; none with no state.
        const nodes = new Map(kept?.types ?? []);
        const canonicals = await openedCanonicals(call.identities, workspace, keyring.keyOf, (id) => nodes.has(id), checked);
        const shapes = new Map(kept?.shapes ?? []);
        const roots = new Map(outcome.links.map((l) => [l.id, l.root]));
        const names = kept === null ? [] : await publishedNames(keys, call.version, [...nodes].map(([id, type]) => ({ id, type, shape: shapes.get(id) ?? 0 })), canonicals,
            (id) => roots.get(id) ?? id, checked);
        return { ...outcome, state: kept === null ? null : erased.size === 0 ? call.state : sealArchive(keys, deps.random, workspace, 'state', STATE_KEY(keys), kept), names };
    } catch (error) {
        if (error instanceof CodecRefused) refused('material_unauthentic');
        throw error;
    } finally {
        keyring.forget();
        forgetTagKeys(keys);
    }
}
