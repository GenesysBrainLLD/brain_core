// identity.step: a slice of a project's identity step, on what the core carries of its documents present -- each write's dictionary under
// its epoch's wraps, each passage's masked text, each name identity's sealed canonical, the administrators' inputs, the archives' rows --,
// opened here and forgotten with the call: the pages rebuilt, the step run on them (identity/step.ts), the answer the rows it adds and, once
// done, the generation to publish. No envelope: the call names its workspace, which every wrap's and blob's associated data compares, and
// the core is trusted for authorization, as for epoch.reseal. It takes the judge's turns, never the NER's, and logs counts alone.

import type { IdentityStepAnswer, IdentityStepRequest } from '../../../../packages/masker-wire/src/index.ts';
import { CodecRefused, openFamilyRegistry, type Random } from '../codec/gbc1.ts';
import type { Custody } from '../custody/custody.ts';
import type { SelfWrap } from '../custody/types.ts';
import { PACE_MENTIONS, questionsPace } from '../identity/pace.ts';
import { rebuiltPages, type StepPassage, type WriteRegistry } from '../identity/pages.ts';
import { identityStep, type StepDeps } from '../identity/step.ts';
import { JudgeTimedOut, JudgeUnavailable, type JudgePort } from '../judge/port.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { openedCanonicals, piecesOf, sourceKeyring } from './material.ts';
import { refused } from './refusal.ts';
import { openRootHeld } from './wraps.ts';

/** A write as the server's reader made it: its columns, its wraps read, its pieces as text. */
export type StepWriteCall = {
    readonly namespace: string; readonly space: string; readonly family: string; readonly epoch: number;
    readonly wraps: readonly SelfWrap[]; readonly dictionary: readonly string[];
};

/** A name's identity as the reader made it: its saved type, its Space, its sealed canonical and the wraps of that value's epoch. */
export type StepIdentityCall = { readonly id: string; readonly type: string; readonly space: string; readonly value: string; readonly wraps: readonly SelfWrap[] };

/** A slice's call as the server's reader made it: the wire's request, its roots, writes and identities read, its parts staged or none. */
export type IdentityStepCall = Pick<IdentityStepRequest, 'workspace' | 'budgetMs' | 'generation' | 'documents' | 'passages' | 'types' | 'inputs' | 'keys'
    | 'judgments' | 'proposals'> & {
    readonly roots: readonly SelfWrap[];
    readonly writes: readonly StepWriteCall[];
    readonly identities: readonly StepIdentityCall[];
    /** The parts sent before the call (identityStage.ts): the step reads a call whose parts are put before its lists, none left. */
    readonly staged: { readonly slice: string; readonly parts: number } | null;
};

export type IdentityStepCallDeps = {
    readonly custody: Custody; readonly random: Random; readonly clock: () => number; readonly judge: JudgePort;
    readonly yieldToQuestions: StepDeps['yieldToQuestions'];
};

/**
 * The slice: each write's registry opened under its Space's key of its pieces' epoch, the epoch the row names or material_unauthentic;
 * each canonical under its value's; the pages rebuilt of the passages of the documents present; then the step. Every key it opened zeroed.
 * The work ahead of the step paces itself as the step does: a pace at each registry and canonical, every PACE_MENTIONS passages read.
 */
export async function identityStepCall(call: IdentityStepCall, deps: IdentityStepCallDeps, signal: AbortSignal): Promise<IdentityStepAnswer> {
    const { workspace } = call;
    if (call.writes.some((w) => w.wraps.some((wrap) => wrap.space !== w.space)) || call.identities.some((i) => i.wraps.some((wrap) => wrap.space !== i.space))) {
        refused('material_scope_mismatch');
    }
    const { keys } = openRootHeld(deps.custody, workspace, call.roots);
    const keyring = sourceKeyring(deps.custody, workspace, [...call.writes.flatMap((w) => w.wraps), ...call.identities.flatMap((i) => i.wraps)]);
    const pace = questionsPace(deps, signal);
    try {
        const registries = new Map<string, WriteRegistry>();
        for (const write of call.writes) {
            await pace();
            const { bytes, epoch } = piecesOf(write.dictionary);
            if (epoch !== write.epoch) refused('material_unauthentic');
            const opened = openFamilyRegistry(keyring.keyOf(write.space, epoch), { workspace, space: write.space, family: write.family, namespace: write.namespace }, bytes);
            registries.set(write.namespace, { forms: opened.forms, occurrences: opened.occurrences ?? [] });
        }
        const canonicals = await openedCanonicals(call.identities, workspace, keyring.keyOf, () => true, pace);
        const present = new Set(call.documents.map((d) => `${d.id}@${d.version}`));
        const passages: StepPassage[] = [];
        const read = new Set<string>();
        for (const [n, p] of call.passages.entries()) {
            if (present.has(`${p.document}@${p.version}`)) {
                passages.push({ document: p.document, version: p.version, page: p.page, ordinal: p.ordinal, write: p.namespace, text: p.text });
                read.add(`${p.document}@${p.version}#${p.ordinal}`);
            }
            if ((n + 1) % PACE_MENTIONS === 0) await pace();
        }
        const { pages, unread } = await rebuiltPages(passages, registries, pace, canonicals);
        const outcome = await identityStep({
            workspace, keys, pages, pagesUnread: unread,
            present: { documents: present, writes: new Set(call.writes.map((w) => w.namespace)), passages: read },
            canonicals, types: new Map(call.types.map((t) => [t.id, t.type])), inputs: call.inputs,
            index: call.keys, judgments: call.judgments, proposals: call.proposals, budgetMs: call.budgetMs, generation: call.generation,
        }, { judge: deps.judge, random: deps.random, clock: deps.clock, yieldToQuestions: deps.yieldToQuestions }, signal);
        return outcome;
    } catch (error) {
        if (error instanceof CodecRefused) refused('material_unauthentic');
        if (error instanceof JudgeUnavailable) refused('judge_unavailable');
        if (error instanceof JudgeTimedOut) refused('judge_timeout');
        throw error;
    } finally {
        keyring.forget();
        forgetTagKeys(keys);
    }
}
