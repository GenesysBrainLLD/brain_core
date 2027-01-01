// The call tool.mask: an opened tool's envelope admitted (envelope/admission.ts, admitTool), its call read by its entry
// (packages/masker-wire/src/tools.ts) -- every member held to its kind and grammar by the payload's reader -- and handed back masked, so
// that the core runs the tool on no text an outside agent wrote in clear. An identity, a tag as a reply writes it as written and any other
// text masked as question.mask masks a question, handed on as no text where its masking is no whole tag; words, a column's name and a plan's
// texts masked the same way, and what a filter asks of a field or of a column as its rows write it -- the reader's view's vocabulary, the
// registry read and never written --; every other member as written, its grammar holding no text, and the Spaces as the payload names them,
// the core's to decide. A name where the call names the catalog is held to the catalog the core read: one it does not hold marks its member,
// and the call goes back as its type alone, nothing masked. A plan's call goes back with its continuation, for its computation alone, which
// renders its handles where it let a family out in clear; no other's does, nothing rehydrated. Every call goes back with the reply's
// presentation of its consent, each family's exit by the call's policy (calls/exit.ts): a plan's rendered in clear, another tool's masked all
// the same.

import {
    OPENED_TOOLS, SEALED_CLEAR, TOOL_MOST_TEXTS, toolComputes, toolNameMembers, toolReadsCatalog, type OpenedTool, type OpenedToolName,
    type ToolMaskAnswer, type ToolMaskCounts, type ToolMember,
} from '../../../../packages/masker-wire/src/index.ts';
import { thumbprint } from '../../../../packages/anchor/src/index.ts';
import { MAX_EPOCH } from '../codec/gbc1.ts';
import { planDigest, sealContinuation } from '../custody/gbcap.ts';
import { admitTool, type AdmittedTool } from '../envelope/admission.ts';
import { maskedOf } from '../envelope/payload.ts';
import { boundConsent, exitsOf, type Exits } from './exit.ts';
import { mintNamespace } from '../tags/namespace.ts';
import type { QuestionVocabulary } from '../tags/vocabulary.ts';
import type { SelfWrap } from '../custody/types.ts';
import { maskQuestionTexts, type QuestionCallDeps, type QuestionMaskCall, type ToolText } from './questionMask.ts';
import { refused } from './refusal.ts';
import { fieldsOf, walk, type Names, type Take } from './toolMembers.ts';

/** What the server's reader made of the wire's request: a question's, its vocabulary none for a tool whose call masks nothing. */
export type ToolMaskCall = Omit<QuestionMaskCall, 'vocabulary' | 'context'> & {
    readonly context: QuestionMaskCall['context'] & { readonly operation: OpenedToolName };
    readonly roots: readonly SelfWrap[];
    readonly vocabulary: QuestionVocabulary | null;
    /** The catalog's types by name, each with its fields' names: none for a tool whose call names no catalog's name. */
    readonly catalog: ReadonlyMap<string, ReadonlySet<string>> | null;
};

/**
 * A plan's continuation (gbcap/1, op `private`, phase `compute`): the call's envelope, scope and reply key, the masked plan's digest, a
 * results namespace of its own and the consent the request's exits bind, for the plan's computation and its rendering in clear alone. Its
 * material no value: a plan masks its rows' and lines' words, never an operand. The key's copy zeroed once sealed.
 */
function planContinuation(call: ToolMaskCall, admitted: AdmittedTool, plan: unknown, deps: QuestionCallDeps, exits: Exits): { readonly continuation: string; readonly results: string } {
    const epoch = call.context.currentEpoch;
    if (epoch === undefined || !Number.isInteger(epoch) || epoch < 0 || epoch > MAX_EPOCH) refused('epoch_context_missing');
    const results = mintNamespace(deps.random);
    const effective = boundConsent(exits);
    const key = deps.custody.currentContinuationKey();
    try {
        return {
            continuation: sealContinuation(key, {
                mid: admitted.header.mid, ws: admitted.workspace, sp: admitted.payload.spaces,
                consent: effective.consent, ...(effective.reason === undefined ? {} : { reason: effective.reason }),
                ...(admitted.header.rpk === undefined ? {} : { rpk_fp: thumbprint(admitted.header.rpk) }), sid: admitted.header.sid, sub: call.context.subject,
                epoch: epoch!, qd: planDigest(plan), rn: results, material: { namespace: mintNamespace(deps.random), dictionary: { tier3: [], forms: [] } },
            }, deps.clock(), deps.random, 'compute', 'private'),
            results,
        };
    } finally {
        key.key.fill(0);
    }
}

export async function toolMask(call: ToolMaskCall, deps: QuestionCallDeps, signal: AbortSignal): Promise<{ readonly answer: ToolMaskAnswer; readonly counts: ToolMaskCounts }> {
    const admitted = admitTool(call, { custody: deps.custody, clock: deps.clock }, call.context.operation);
    const entry = OPENED_TOOLS[admitted.tool].members as Readonly<Record<string, ToolMember>>;
    // The request's exits decided once: a plan's computation renders in clear, which its continuation binds; no other tool renders.
    const exits = exitsOf(admitted.consent.mode, call.context.policy, SEALED_CLEAR, toolComputes(admitted.tool));
    // A tool whose call names the catalog is sent the catalog the core read: one that came with none is the core's defect.
    if (toolReadsCatalog(admitted.tool) && call.catalog === null) throw new Error('a tool\'s call names the catalog and its masking was handed none');
    const typed = call.catalog === null ? null : fieldsOf(admitted.payload.call, entry, call.catalog);
    const names: Names = { fields: typed?.fields ?? new Set(), unknown: new Set(typed !== null && typed.fields === null ? [typed.member] : []) };
    const texts: ToolText[] = [];
    let masked: readonly string[] = [];
    const take: Take = (text, { field, part, within } = {}) => {
        const of = field === undefined ? undefined : { type: admitted.payload.call[typed!.member] as string, field, ...(part === undefined ? {} : { part }) };
        const at = texts.push({ text, ...(of === undefined ? {} : { of }), ...(within === undefined ? {} : { within }) }) - 1;
        return () => masked[at]!;
    };
    const built = names.unknown.size > 0 ? [] : Object.entries(admitted.payload.call).map(([name, value]) => [name, walk(value, entry[name]!, take, names, name)] as const);
    if (names.unknown.size > 0) {
        // Nothing of a call naming what the catalog does not hold reaches the core but its type, one the catalog holds, and the members marked.
        const kept = typed !== null && typed.fields !== null ? { [typed.member]: admitted.payload.call[typed.member] } : {};
        const zero: ToolMaskCounts = { texts: 0, readings: 0, masked: 0 };
        const unknown = toolNameMembers(admitted.tool).filter((path) => names.unknown.has(path));
        return { answer: { call: kept, spaces: admitted.payload.spaces, counts: zero, unknown, presentation: exits.presentation }, counts: zero };
    }
    if (texts.length > ((OPENED_TOOLS[admitted.tool] as OpenedTool).mostTexts ?? TOOL_MOST_TEXTS)) refused('content_too_long');
    let counts: ToolMaskCounts = { texts: 0, readings: 0, masked: 0 };
    if (texts.length > 0) {
        // A tool whose entry masks nothing is sent no vocabulary: one that came with a text to mask and none is the core's defect.
        if (call.vocabulary === null) throw new Error('a tool\'s call holds a text to mask and its masking was handed no vocabulary');
        const done = await maskedOf(admitted.tool, admitted.payload.call, maskQuestionTexts(texts, {
            workspace: admitted.workspace, roots: call.roots, knownIdentities: call.knownIdentities, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile,
            vocabulary: call.vocabulary,
        }, deps, signal));
        masked = done.masked;
        counts = { texts: texts.length, readings: done.readings, masked: done.tagged };
    }
    const handed = Object.fromEntries(built.map(([name, value]) => [name, value()]));
    const answer: ToolMaskAnswer = {
        call: handed, spaces: admitted.payload.spaces, counts, unknown: [], presentation: exits.presentation,
        ...(toolComputes(admitted.tool) ? { computation: planContinuation(call, admitted, handed.steps, deps, exits) } : {}),
    };
    return { answer, counts };
}
