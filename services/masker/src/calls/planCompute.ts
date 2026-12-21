// The call plan.compute: an opened `private` call's plan computed in one call, every step whose result depends on a value, in order, each
// as compute reads and evaluates one (compute/plan.ts, compute/evaluate.ts), an earlier step's result kept inside the call and named by its
// handle. It presents the call's continuation (op `private`, phase `compute`), which binds the workspace, the Spaces and the masked plan by
// its digest: a plan other than the one the call's opening masked, or a step's operation other than its own, is refused before any value is
// read; its writes past the counts the core holds a call to are refused source_too_large first, before any key (compute.ts). It answers
// each step's handle, kind and size, all of which follow from the forms; none is kept past the call. Asked in clear and let out, the steps'
// handles are rendered as the edge renders an answer's -- whole where every family a step read, the earlier steps' among them, may leave --
// and sealed for the reader's reply key beside the reply (gbreply/1); else no result leaves the masker. No model, no turn; its line counts
// the steps' operands, the writes opened, the steps computed and the frame's slots.

import { thumbprint } from '../../../../packages/anchor/src/index.ts';
import { EXIT_FAMILIES, familyExits, type ExitFamily, type ExitPolicy, type PlanComputeAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { encodeFrame, sealRendered, slotOf } from '../../../../packages/seal/src/index.ts';
import type { ComputationResult } from '../codec/result.ts';
import { evaluate } from '../compute/evaluate.ts';
import { formOf, type EarlierResult, type Formed } from '../compute/plan.ts';
import { openContinuation, planDigest, type BoundConsent } from '../custody/gbcap.ts';
import { handleOf } from '../edge/render.ts';
import { amountsOf, materialWithin, operandReader, type ComputeCallDeps, type ComputeCounts } from './compute.ts';
import { sourceKeyring } from './material.ts';
import type { PlanComputeCall } from './planComputeCall.ts';
import { refused } from './refusal.ts';

/** The families a consent bound in clear lets out that the levels read again still do: a later read only narrows. */
function stillOut(consent: BoundConsent, policy: ExitPolicy): ReadonlySet<ExitFamily> {
    const exits = familyExits(policy);
    const bound = new Set(consent.mode === 'clear' ? consent.families : []);
    return new Set(EXIT_FAMILIES.filter((family) => bound.has(family) && exits[family].exit === 'on_request'));
}

/** Whether a computation is the step's own: its operation, or the aggregate a step of that name reads over rows. */
const sameOperation = (plan: unknown, step: unknown): boolean => {
    const asked = (step as { readonly op?: unknown } | null)?.op;
    const computed = plan as { readonly op?: unknown; readonly fn?: unknown } | null;
    return typeof asked === 'string' && (computed?.op === asked || (computed?.op === 'aggregate' && computed.fn === asked));
};

export function planCompute(call: PlanComputeCall, deps: ComputeCallDeps): { readonly answer: PlanComputeAnswer; readonly counts: ComputeCounts & { readonly slots?: number } } {
    materialWithin(call.writes);
    const capability = openContinuation(call.continuation, (kid) => deps.custody.continuationKey(kid), deps.clock(), { op: 'private', ph: 'compute' });
    if (!capability.ok) refused(capability.code);
    const { body } = capability;
    if (body.ws !== call.workspace || planDigest(call.plan) !== body.qd) refused('capability_scope_mismatch');
    // A rendering for a plan whose opening let a family out in clear and for the reply key its envelope named, before any key is opened.
    const { rendering } = call;
    if (rendering !== undefined && body.consent.mode !== 'clear') refused('capability_scope_mismatch');
    if (rendering !== undefined && (body.rpk_fp === undefined || body.rpk_fp !== thumbprint(rendering.replyKey))) refused('reply_key_mismatch');
    const bound = new Set<string | null>(body.sp);
    if (call.writes.some((w) => !bound.has(w.space)) || call.sourceKeys.some((w) => !bound.has(w.space))) refused('material_scope_mismatch');
    if (call.currentEpoch === undefined) refused('epoch_context_missing');
    if (call.currentEpoch < body.epoch) refused('epoch_rollback');
    const own = body.material.namespace;
    // One namespace one write: the plan's own is never a write's, and two writes of one namespace would read either's values.
    const writes = new Map(call.writes.map((w) => [w.namespace, w]));
    if (writes.size !== call.writes.length || writes.has(own) || call.steps.length === 0) refused('plan_malformed');
    // Every step's form first, each naming the steps before it by their handles, before any value is opened.
    const namespaces = new Set([...writes.keys(), own]);
    const answered: Array<EarlierResult & { readonly step: number }> = [];
    const formed: Array<{ readonly step: number; readonly formed: Formed }> = [];
    let last = 0;
    for (const { step, plan } of call.steps) {
        if (!Number.isSafeInteger(step) || step <= last || step > call.plan.length || !sameOperation(plan, call.plan[step - 1])) refused('plan_malformed');
        last = step;
        const form = formOf(plan, { rn: body.rn, namespaces, results: answered, counter: step });
        formed.push({ step, formed: form });
        answered.push({ step, handle: `[RESULT_${body.rn}_${step}]`, kind: form.kind, of: form.of });
    }
    // The handles a rendering's text names are the steps computed, each of its form's kind and size: its frame's widths, fixed before a value.
    const steps = new Map(answered.map((a) => [a.handle, a]));
    if (rendering !== undefined && (rendering.handles.length !== answered.length
        || rendering.handles.some((h) => steps.get(h.handle)?.kind !== h.kind || steps.get(h.handle)?.of !== h.of))) refused('plan_malformed');
    const named = new Set(formed.flatMap(({ formed: form }) => [...form.namespaces]));
    const keyring = sourceKeyring(deps.custody, call.workspace, call.sourceKeys);
    try {
        const { values, sourceWrites } = amountsOf(named, { workspace: call.workspace, question: own, questionValues: body.material.dictionary.tier3, writes, keyring });
        const results = new Map<number, ComputationResult>();
        const operand = operandReader(values, results);
        for (const { step, formed: form } of formed) results.set(step, evaluate(form, { operand, result: (counter) => results.get(counter)! }));
        const answer = { results: answered.map(({ step, handle, kind, of }) => ({ step, handle, kind, of })) };
        const counts = { operands: formed.reduce((n, { formed: form }) => n + form.operands, 0), sourceWrites, results: formed.length };
        if (rendering === undefined) return { answer, counts };
        // What each step read: an amount where it names a tag, and every family an earlier step it names read; and whether it read, itself or
        // through an earlier step, a write the clear does not take, which renders it held at its width.
        const read = new Map<number, ReadonlySet<ExitFamily>>();
        const heldBack = new Set(rendering.heldBack);
        const held = new Map<number, boolean>();
        for (const { step, formed: form } of formed) {
            read.set(step, new Set([...(form.namespaces.size > 0 ? ['AMOUNT' as const] : []), ...[...form.handles].flatMap((counter) => [...read.get(counter) ?? []])]));
            held.set(step, [...form.namespaces].some((ns) => heldBack.has(ns)) || [...form.handles].some((counter) => held.get(counter) === true));
        }
        const out = stillOut(body.consent, rendering.policy);
        const slots = rendering.handles.map(({ handle, kind, of }) => {
            const step = steps.get(handle)!.step;
            if (![...read.get(step)!].every((family) => out.has(family))) return slotOf(handle, { reason: 'not_output' }, { kind, of });
            if (held.get(step) === true) return slotOf(handle, { reason: 'not_held' }, { kind, of });
            return slotOf(handle, handleOf(results.get(step)!), { kind, of });
        });
        const frame = encodeFrame([{ place: 'steps', index: 0, slots }]);
        const rendered = sealRendered({ replyKey: rendering.replyKey, operationId: 'toolPrivate', proof: rendering.proof, result: rendering.result, frame }, deps.custody.currentReplySigner());
        frame.fill(0);
        return { answer: { ...answer, rendered }, counts: { ...counts, slots: slots.length } };
    } finally {
        keyring.forget();
    }
}
