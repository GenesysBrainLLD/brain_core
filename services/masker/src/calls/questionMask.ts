// The call question.mask: a search's envelope admitted (envelope/admission.ts, admitQuestion), its question masked as its project's
// documents were, under the profile the core read for it as every write is, against its registry read and never written, then read by what
// the project's stores show and hold (pipeline/question.ts); its first person as written, no name of the asker's read. Out goes only
// what the core may hold: the masked question, its anchors and its names' keys, the continuation that seals its Tier 3 values, its tags'
// forms and its mark's names (calls/mark.ts) and binds the request -- its phase by what the payload wants, the Spaces the client signed, the
// masked question's digest, a results namespace, the consent its policy narrows family by family (calls/exit.ts) --, its stamp, its counts
// and how many names it marks, and the reply's presentation. In order: the admission and the mark, the content's bound, the epoch, the turn
// (calls/turns.ts), the root under the envelope's workspace, the masking within the core's budget, the lists' bounds. The edge's question
// (edge/work.ts) is masked by the same pipeline, and an answer's there sealed in the same continuation, its request's scope the edge's.

import {
    MAX_ENTITY_ANCHORS, NAME_KEYS_MOST, SEALED_CLEAR, type ExitFamily, type ExitPolicy, type QuestionMaskAnswer, type QuestionMaskRequest, type QuestionWant,
} from '../../../../packages/masker-wire/src/index.ts';
import { thumbprint } from '../../../../packages/anchor/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import type { Random } from '../codec/gbc1.ts';
import { MAX_EPOCH } from '../codec/gbc1.ts';
import type { Clock } from '../custody/cache.ts';
import type { Custody } from '../custody/custody.ts';
import { heldToCaps, questionDigest, sealContinuation, type BoundConsent, type ContinuationBody, type ContinuationPhase } from '../custody/gbcap.ts';
import type { SelfWrap } from '../custody/types.ts';
import { admitQuestion, type AdmissionContext } from '../envelope/admission.ts';
import { maskedOf } from '../envelope/payload.ts';
import { boundConsent, exitsOf } from './exit.ts';
import { markRefusal } from './mark.ts';
import { stampText } from '../maskedBy.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { maskFieldValue, maskQuestion, questionDeps, type AskedField, type MaskedText, type QuestionResult } from '../pipeline/question.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { mintNamespace } from '../tags/namespace.ts';
import type { QuestionVocabulary } from '../tags/vocabulary.ts';
import { maskRefusal, withinModelBounds } from './ingestMask.ts';
import { refused } from './refusal.ts';
import type { Turns } from './turns.ts';
import { openRootHeld } from './wraps.ts';
import type { ReleaseLedger } from './release.ts';

export type QuestionCallDeps = {
    readonly custody: Custody;
    readonly clock: Clock;
    /** The model's port as the interactive queue reaches it (calls/turns.ts, gatedPort). */
    readonly ner: NerPort;
    readonly random: Random;
    /** The interactive calls' turns: a question waits for no ingest's call, only for the runtime's request in flight. */
    readonly turns: Turns;
    /** Whether a release's destination is configured, which a search's mark is shown to: none, a mark is refused. */
    readonly releasing?: boolean;
    /** The requests' releases, what a direct answer's kept of its question among them, which the edge's answer puts beside it (calls/release.ts). */
    readonly releases?: Pick<ReleaseLedger, 'part'>;
};

/** What the server's reader made of the wire's request: the wraps' bytes read, and the vocabulary as the masker reads it. */
export type QuestionMaskCall = Omit<QuestionMaskRequest, 'context' | 'roots' | 'vocabulary'> & {
    readonly context: AdmissionContext & { readonly subject: string; readonly currentEpoch: number | undefined; readonly policy: ExitPolicy };
    readonly roots: readonly SelfWrap[];
    readonly vocabulary: QuestionVocabulary;
};

/** What the call's line reads of a question: counts, never a value (the answer's counts, and the line's own). */
export type QuestionMaskCounts = QuestionMaskAnswer['counts'] & { readonly known: number };

/** A question's masking, an envelope's or the edge's: its workspace and its text, and what the core carried for them. */
export type QuestionMasking = {
    readonly workspace: string;
    readonly question: string;
    readonly roots: readonly SelfWrap[];
    readonly knownIdentities: QuestionMaskCall['knownIdentities'];
    /** The project's vetoes the core read beside the generation (packages/masker-wire, Vetoes). */
    readonly vetoes: QuestionMaskCall['vetoes'];
    readonly registryGeneration: number;
    /** The project's masking profile the core handed the call: what the masking runs under and stamps. */
    readonly profile: QuestionMaskCall['profile'];
    readonly vocabulary: QuestionVocabulary;
};

/** The question's own bound, before any other check of the call's and before the model's turn. */
export function boundQuestion(question: string): void {
    if (!withinModelBounds(question)) refused('content_too_long');
}

/** What a continuation binds of its request beside the question's own: its envelope and scope, its consent, credential, subject and epoch. */
export type ContinuationScope = Omit<ContinuationBody, 'iat' | 'jti' | 'qd' | 'rn' | 'material'>;

/**
 * The question's continuation, sealed under K_cont's current key for `phase`: the request's scope, the masked question's digest, a results
 * namespace of its own and the question's material held to its caps, padded to the widest its masked text allows; the key's copy zeroed.
 */
export function sealedContinuation(deps: QuestionCallDeps, scope: ContinuationScope, result: Pick<QuestionResult, 'masked' | 'namespace' | 'dictionary'>, phase: ContinuationPhase,
    op: 'search' | 'chat' = 'search'): string {
    const { held, widest } = heldToCaps(result.masked, result.namespace, result.dictionary);
    const key = deps.custody.currentContinuationKey();
    try {
        return sealContinuation(key, { ...scope, qd: questionDigest(result.masked), rn: mintNamespace(deps.random), material: held }, deps.clock(), deps.random, phase, op, widest);
    } finally {
        key.key.fill(0);
    }
}

/** The question masked in an interactive turn: its root opened under its workspace, the masking within the signal, the lists' bounds. */
async function maskedQuestion(input: QuestionMasking, deps: QuestionCallDeps, signal: AbortSignal) {
    const turn = await deps.turns.take(signal);
    try {
        const { keys, generation } = openRootHeld(deps.custody, input.workspace, input.roots);
        try {
            const knownTypes = new Map(input.knownIdentities.map((k) => [k.id, k.type]));
            const result = await maskedOf('search', { question: input.question }, maskQuestion(input.question, questionDeps(productMaskDeps({
                keys, ner: deps.ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: input.vetoes, registryGeneration: input.registryGeneration, profile: input.profile,
            }), input.knownIdentities, input.vocabulary), { vocabulary: input.vocabulary }, signal).catch((error: unknown) => maskRefusal(error, signal)));
            if (result.anchors.length > MAX_ENTITY_ANCHORS || result.nameKeys.length > NAME_KEYS_MOST) refused('too_many_identities');
            return { result, counts: { ...result.counts, known: knownTypes.size } };
        } finally {
            forgetTagKeys(keys);
        }
    } finally {
        turn();
    }
}

/**
 * A port that sends the texts of the detect calls made before its next microtask in one call of the model, each text once, and hands each call
 * its own answers: texts masked together read the model once where each would have read it alone.
 */
function together(port: NerPort): NerPort {
    let waiting: Array<{ readonly texts: readonly string[]; readonly resolve: (answers: readonly (readonly NerSpan[])[]) => void; readonly reject: (error: unknown) => void }> = [];
    const send = (signal: AbortSignal) => {
        const calls = waiting;
        waiting = [];
        const texts = [...new Set(calls.flatMap((call) => call.texts))];
        port.detect(texts, signal).then((answers) => {
            const of = new Map(texts.map((text, at) => [text, answers[at]!]));
            for (const call of calls) call.resolve(call.texts.map((text) => of.get(text)!));
        }, (error: unknown) => { for (const call of calls) call.reject(error); });
    };
    return {
        identity: port.identity, maxChars: port.maxChars,
        detect: (texts, signal) => new Promise((resolve, reject) => {
            if (waiting.length === 0) queueMicrotask(() => send(signal));
            waiting.push({ texts, resolve, reject });
        }),
    };
}

/** A clear text of a tool's call, the field of a type that a filter asks it of, where one does, and whether the store looks for it inside what a row holds (calls/toolMembers.ts). */
export type ToolText = { readonly text: string; readonly of?: AskedField; readonly within?: true };

/**
 * Texts masked each as a question is, one asked of a field as the field's rows write it, in one interactive turn and under one opening of the
 * root, the model's readings of all of them asked together: an opened tool's clear words (calls/toolMask.ts), whose bound, every text's
 * together, is one question's. One that the store looks for `within` a row's text asks a rare name by its letters, and so does every other text of
 * the call that writes that name: beside the letters its tag would tell the core whose it is. What each became, in order, and the readings counted.
 */
export async function maskQuestionTexts(texts: readonly ToolText[], input: Omit<QuestionMasking, 'question'>, deps: QuestionCallDeps, signal: AbortSignal): Promise<{
    readonly masked: readonly string[]; readonly readings: number; readonly tagged: number;
}> {
    boundQuestion(texts.map(({ text }) => text).join('\n'));
    const turn = await deps.turns.take(signal);
    try {
        const { keys, generation } = openRootHeld(deps.custody, input.workspace, input.roots);
        try {
            const knownTypes = new Map(input.knownIdentities.map((k) => [k.id, k.type]));
            const ner = together(deps.ner);
            const maskDeps = questionDeps(productMaskDeps({
                keys, ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: input.vetoes, registryGeneration: input.registryGeneration, profile: input.profile,
            }), input.knownIdentities, input.vocabulary);
            const read = ({ text, of }: ToolText, vocabulary: QuestionVocabulary): Promise<MaskedText> => (of === undefined
                ? maskQuestion(text, maskDeps, { vocabulary }, signal).then(({ masked, counts }) => ({ masked, readings: counts.readings, tagged: counts.masked }))
                : maskFieldValue(of, text, maskDeps, vocabulary, signal)).catch((error: unknown) => maskRefusal(error, signal));
            const { names: _, ...unnamed } = input.vocabulary;
            const both = new Set(texts.map(({ within }) => within === true)).size > 1;
            const [byTag, byLetters] = await Promise.all([Promise.all(texts.map((one) => (both || one.within !== true ? read(one, input.vocabulary) : undefined))),
                Promise.all(texts.map((one) => (both || one.within === true ? read(one, unnamed) : undefined)))]);
            const idsOf = (one: MaskedText | undefined) => parseTags(one?.masked ?? '').flatMap((tag) => (tag.kind === 'tier12' ? [tag.id] : []));
            const lettered = new Set(both ? texts.flatMap(({ within }, at) => (within === true ? idsOf(byTag[at]).filter((id) => !idsOf(byLetters[at]).includes(id)) : [])) : []);
            const results = texts.map(({ within }, at) => (within === true || idsOf(byTag[at]).some((id) => lettered.has(id)) ? byLetters[at]! : byTag[at]!));
            return {
                masked: results.map((result) => result.masked),
                readings: results.reduce((n, result) => n + result.readings, 0), tagged: results.reduce((n, result) => n + result.tagged, 0),
            };
        } finally {
            forgetTagKeys(keys);
        }
    } finally {
        turn();
    }
}

/**
 * The question masked with no envelope, for the edge (services/masker/src/edge/), which reads it in clear on TLS: the bound, the turn and
 * the masking question.mask runs, one pipeline. For rows no continuation, the edge answering in the masker's own process; for an answer or
 * its reason (`answering`, the edge request's scope) one of the phase `answer`, sealed as question.mask seals it, which the agent presents.
 */
export async function maskQuestionWithoutEnvelope(input: QuestionMasking, deps: QuestionCallDeps, signal: AbortSignal, answering?: ContinuationScope): Promise<{
    readonly masked: string; readonly nameKeys: readonly string[]; readonly continuation: string | null; readonly counts: QuestionMaskCounts;
}> {
    boundQuestion(input.question);
    const { result, counts } = await maskedQuestion(input, deps, signal);
    return {
        masked: result.masked, nameKeys: result.nameKeys.map((k) => k.key),
        continuation: answering === undefined ? null : sealedContinuation(deps, answering, result, 'answer'), counts,
    };
}

/**
 * A search's mark held before any model reads a word, or its refusal: for an answer or its reason, asked in clear, to a masker that
 * releases, in a project whose switches release a name's family, where the policy is read already (`released`); then each name of a kind
 * shown (calls/mark.ts). The request's conditions first: where no release could be, nothing is told of what the names are. Its names, or none.
 */
export function heldMark(clear: readonly string[] | undefined, want: QuestionWant, mode: 'masked' | 'clear', releasing: boolean,
    released?: readonly ExitFamily[]): readonly string[] | undefined {
    if (clear === undefined) return undefined;
    if (want === 'rows') refused('clear_rows');
    if (mode !== 'clear') refused('clear_masked');
    if (!releasing) refused('clear_unconfigured');
    if (released?.length === 0) refused('clear_unreleased');
    const kind = markRefusal(clear);
    if (kind !== null) refused(kind);
    return clear;
}

/** The families a mark's names may tie to: those the consent a continuation binds lets out that the project's switches release. */
export const markFamilies = (consent: BoundConsent, released: readonly ExitFamily[]): readonly ExitFamily[] => (consent.mode === 'clear' ? consent.families.filter((f) => released.includes(f)) : []);

export async function questionMask(call: QuestionMaskCall, deps: QuestionCallDeps, signal: AbortSignal): Promise<{ readonly answer: QuestionMaskAnswer; readonly counts: QuestionMaskCounts }> {
    const admitted = admitQuestion(call, { custody: deps.custody, clock: deps.clock });
    const marked = heldMark(admitted.payload.clear, admitted.options.want, admitted.consent.mode, deps.releasing === true, call.context.policy.released);
    boundQuestion(admitted.payload.question);
    const epoch = call.context.currentEpoch;
    if (epoch === undefined || !Number.isInteger(epoch) || epoch < 0 || epoch > MAX_EPOCH) refused('epoch_context_missing');
    const { result, counts } = await maskedQuestion({
        workspace: admitted.workspace, question: admitted.payload.question, roots: call.roots,
        knownIdentities: call.knownIdentities, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile, vocabulary: call.vocabulary,
    }, deps, signal);
    // The request's exits decided once: the reply's presentation and the consent its continuation binds.
    const exits = exitsOf(admitted.consent.mode, call.context.policy, SEALED_CLEAR, true);
    const effective = boundConsent(exits);
    // A search for rows is rehydrated once; an answer or its reason works for its own deadline, its calls of the masker presenting it.
    const phase = admitted.options.want === 'rows' ? 'rehydrate' : 'answer';
    const continuation = sealedContinuation(deps, {
        mid: admitted.header.mid, ws: admitted.workspace, sp: admitted.options.spaces,
        consent: effective.consent, ...(effective.reason === undefined ? {} : { reason: effective.reason }),
        ...(admitted.header.rpk === undefined ? {} : { rpk_fp: thumbprint(admitted.header.rpk) }),
        sid: admitted.header.sid, sub: call.context.subject, epoch: epoch!,
        ...(marked === undefined ? {} : { cl: marked, cf: markFamilies(effective.consent, call.context.policy.released), ei: admitted.header.iat }),
    }, result, phase);
    const answer: QuestionMaskAnswer = {
        masked: result.masked,
        anchors: result.anchors,
        nameKeys: result.nameKeys,
        continuation,
        epoch: epoch!,
        maskedBy: stampText(result.maskedBy),
        counts: result.counts,
        options: admitted.options,
        presentation: exits.presentation,
        marks: marked?.length ?? 0,
    };
    return { answer, counts };
}
