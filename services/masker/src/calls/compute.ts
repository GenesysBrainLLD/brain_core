// The call compute: an operation on Tier 3 values, by a plan the core read the form of, answered
// with an opaque handle, the result's kind and the size of its public input, and its content sealed under the request's first Space's
// current epoch (codec/result.ts). Nothing it answers or refuses depends on a value: the answer's members but `sealed` follow from the
// plan's form alone, `sealed`'s length from its kind and size, and every refusal is met before a value is read -- its writes past the
// counts the core holds a call to, source_too_large, before any key; the continuation (phase `answer`), the workspace, the Spaces of the
// writes and keys, the epoch, then the plan's form, plan_malformed -- or is a material's own, never a value's: a surface the amount reader
// cannot read is a value left out and counted. It opens the namespaces the plan names and only those, the question's values from the
// continuation, and the earlier results it names. No model, no turn; its line counts the plan.

import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { EXIT_FAMILIES, MAX_COMPUTE_DICTIONARY_BYTES, MAX_COMPUTE_WRITES, computeMaterialSize, type ComputeAnswer, type ExitFamily, type ResultKind } from '../../../../packages/masker-wire/src/index.ts';
import { CodecRefused, blobEpoch, openComputationResult, openFamilyValues, sealComputationResult, type Random } from '../codec/gbc1.ts';
import type { ComputationResult } from '../codec/result.ts';
import { readAmount, UNREAD, type AmountReading } from '../compute/amounts.ts';
import { evaluate } from '../compute/evaluate.ts';
import { formOf, type FormedOperand } from '../compute/plan.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import type { FamilyDictionary } from '../entities.ts';
import { ANSWERING, openContinuation } from '../custody/gbcap.ts';
import type { SelfWrap } from '../custody/types.ts';
import type { DerivedSourceWriteCall } from './derivedMask.ts';
import { piecesOf, sourceKeyring } from './material.ts';
import { refused } from './refusal.ts';
import { openEpochKeyToSeal } from './wraps.ts';

/** An earlier result as the server's reader made it: its handle, kind and size, the families it read, and its sealed bytes. */
export type EarlierResultCall = { readonly handle: string; readonly kind: ResultKind; readonly of: number; readonly families: readonly ExitFamily[]; readonly sealed: Uint8Array };

export type ComputeCall = {
    readonly workspace: string;
    readonly continuation: string;
    readonly currentEpoch: number | undefined;
    readonly epochKeys: readonly SelfWrap[];
    readonly sourceKeys: readonly SelfWrap[];
    readonly writes: readonly DerivedSourceWriteCall[];
    readonly results: readonly EarlierResultCall[];
    readonly counter: number;
    /** The plan as the core sent it: its form is the call's to read (compute/plan.ts), plan_malformed. */
    readonly plan: unknown;
};

export type ComputeCallDeps = { readonly custody: Custody; readonly clock: Clock; readonly random: Random };

/** What the call's line reads of a computation: the plan's counts, never a value -- its operands, the writes and the earlier results it opened. */
export type ComputeCounts = { readonly operands: number; readonly sourceWrites: number; readonly results: number };

/**
 * A computation's writes within the counts the core holds a call to (packages/masker-wire, computeBounds.ts), before any key: their number,
 * and their dictionaries' bytes read off the pieces' texts, never decoded. Past either, source_too_large, a guard no call the core packs reaches.
 */
export function materialWithin(writes: readonly DerivedSourceWriteCall[]): void {
    const { writes: count, dictionaryBytes } = computeMaterialSize(writes);
    if (count > MAX_COMPUTE_WRITES || dictionaryBytes > MAX_COMPUTE_DICTIONARY_BYTES) refused('source_too_large');
}

/** A codec's refusal of a source or an earlier result as the channel's: a material no key vouches for. */
function opened<T>(open: () => T): T {
    try {
        return open();
    } catch (error) {
        if (error instanceof CodecRefused) refused('material_unauthentic');
        throw error;
    }
}

/**
 * The amounts of the namespaces a computation names, and only those: the question's from its continuation, a write's from its dictionary's
 * values, no form read (codec/gbc1.ts, openFamilyValues), each opened under its Space's key. By their tag's namespace and counter; how many
 * writes were opened.
 */
export function amountsOf(namespaces: ReadonlySet<string>, from: {
    readonly workspace: string; readonly question: string; readonly questionValues: FamilyDictionary['tier3'];
    readonly writes: ReadonlyMap<string, DerivedSourceWriteCall>; readonly keyring: ReturnType<typeof sourceKeyring>;
}): { readonly values: ReadonlyMap<string, string>; readonly sourceWrites: number } {
    const values = new Map<string, string>();
    let sourceWrites = 0;
    for (const namespace of namespaces) {
        let tier3 = from.questionValues;
        if (namespace !== from.question) {
            const write = from.writes.get(namespace)!;
            const { bytes, epoch: at } = piecesOf(write.dictionary);
            const key = from.keyring.keyOf(write.space, at);
            tier3 = opened(() => openFamilyValues(key, { workspace: from.workspace, space: write.space, family: write.memoryId, namespace }, bytes));
            sourceWrites += 1;
        }
        // An amount past its family's cap, held as too_long, is no operand's: it reads as unread, as one the write holds not.
        for (const value of tier3) if (value.type === 'AMOUNT' && value.value !== null) values.set(`${namespace}_${value.counter}`, value.value);
    }
    return { values, sourceWrites };
}

/** An operand's value as read: a plain number's, an amount's tag's surface read as an amount, a number's earlier result; unread where none. */
export const operandReader = (values: ReadonlyMap<string, string>, earlier: ReadonlyMap<number, ComputationResult>) => (o: FormedOperand): AmountReading => {
    if (o.kind === 'plain') return { read: true, value: o.value, unit: '' };
    if (o.kind === 'tag') {
        const surface = values.get(`${o.namespace}_${o.counter}`);
        return surface === undefined ? UNREAD : readAmount(surface);
    }
    const result = earlier.get(o.counter)!;
    return result.kind === 'number' && result.defined ? { read: true, value: result.value, unit: result.unit } : UNREAD;
};

export function compute(call: ComputeCall, deps: ComputeCallDeps): { readonly answer: ComputeAnswer; readonly counts: ComputeCounts } {
    materialWithin(call.writes);
    const capability = openContinuation(call.continuation, (kid) => deps.custody.continuationKey(kid), deps.clock(), { op: ANSWERING, ph: 'answer' });
    if (!capability.ok) refused(capability.code);
    const { body } = capability;
    if (body.ws !== call.workspace) refused('capability_scope_mismatch');
    const space = body.sp[0] as string;
    const bound = new Set<string | null>(body.sp);
    if (call.writes.some((w) => !bound.has(w.space)) || call.sourceKeys.some((w) => !bound.has(w.space)) || call.epochKeys.some((w) => w.space !== space)) {
        refused('material_scope_mismatch');
    }
    if (call.currentEpoch === undefined) refused('epoch_context_missing');
    if (call.currentEpoch < body.epoch) refused('epoch_rollback');
    const question = body.material.namespace;
    // One namespace one write: the question's is never a write's, and two writes of one namespace would read either's values.
    const writes = new Map(call.writes.map((w) => [w.namespace, w]));
    if (writes.size !== call.writes.length || writes.has(question)) refused('plan_malformed');
    const formed = formOf(call.plan, { rn: body.rn, namespaces: new Set([...writes.keys(), question]), results: call.results, counter: call.counter });

    const { key: sealKey, epoch } = openEpochKeyToSeal(deps.custody, call.workspace, space, call.epochKeys, call.currentEpoch);
    const keyring = sourceKeyring(deps.custody, call.workspace, call.sourceKeys);
    try {
        const { values, sourceWrites } = amountsOf(formed.namespaces, { workspace: call.workspace, question, questionValues: body.material.dictionary.tier3, writes, keyring });
        // The earlier results it names, each under its own context, the families it read among it: a kind, a size or families other than
        // its own fail its tag. What this one read: an amount where an operand is a tag, and every family a result it names read.
        const earlier = new Map<number, ComputationResult>();
        const read = new Set<ExitFamily>(formed.namespaces.size > 0 ? ['AMOUNT'] : []);
        for (const result of call.results) {
            const counter = Number(result.handle.slice(result.handle.lastIndexOf('_') + 1, -1));
            if (!formed.handles.has(counter)) continue;
            const context = { workspace: call.workspace, space, namespace: body.rn, counter, kind: result.kind, of: result.of, families: result.families };
            const at = opened(() => blobEpoch(result.sealed));
            earlier.set(counter, opened(() => openComputationResult(keyring.keyOf(space, at), context, result.sealed)));
            for (const family of result.families) read.add(family);
        }
        const families = EXIT_FAMILIES.filter((family) => read.has(family));
        const content = evaluate(formed, { operand: operandReader(values, earlier), result: (counter) => earlier.get(counter)! });
        const context = { workspace: call.workspace, space, namespace: body.rn, counter: call.counter, kind: formed.kind, of: formed.of, families };
        const sealed = sealComputationResult(sealKey, epoch, context, content, deps.random);
        return {
            answer: { handle: `[RESULT_${body.rn}_${call.counter}]`, kind: formed.kind, of: formed.of, families, sealed: encodeBase64url(sealed) },
            counts: { operands: formed.operands, sourceWrites, results: earlier.size },
        };
    } finally {
        sealKey.fill(0);
        keyring.forget();
    }
}
