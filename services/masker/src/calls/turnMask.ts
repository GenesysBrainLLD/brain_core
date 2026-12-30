// The call turn.mask: a chat's turn (packages/masker-wire, TurnMaskRequest), admitted (envelope/admission.ts, admitTurn), its mark held
// before any model reads a word, its text read ONCE (pipeline/mask.ts, planWhole; pipeline/question.ts, askedPlan) for its two uses, in one
// interactive turn: the write the thread keeps, masked and sealed as an ingest's is under the Space's current epoch, its family the turn's
// own id; and the question its search reads, reconciled with the reader's view (pipeline/question.ts, questionOfPlan) and holding the
// write's own tags, so that a value the answer copies from the question is the write's and renders wherever the thread does. In the same
// turn, the fact its envelope's gesture names, its dictionary opened and its text masked again as its speaker's write (facts.ts); and F of
// what it asks, which its row keeps (envelope/fingerprint.ts). Then the continuation, operation chat, its phase by what the turn wants. A
// refusal is one code; nothing is stored, and nothing is logged but counts.

import {
    MAX_ENTITY_ANCHORS, NAME_KEYS_MOST, SEALED_CLEAR, type ExitPolicy, type TurnMaskAnswer, type TurnMaskRequest,
} from '../../../../packages/masker-wire/src/index.ts';
import { encodeBase64url, thumbprint } from '../../../../packages/anchor/src/index.ts';
import { MAX_EPOCH } from '../codec/gbc1.ts';
import type { SelfWrap } from '../custody/types.ts';
import { admitTurn, type AdmissionContext } from '../envelope/admission.ts';
import { idempotencyFingerprint, turnFingerprintInput } from '../envelope/fingerprint.ts';
import { stampText } from '../maskedBy.ts';
import { planWhole, writeOfPlan, type MaskDeps } from '../pipeline/mask.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { askedPlan, questionDeps, questionOfPlan, type WrittenTags } from '../pipeline/question.ts';
import type { Identity } from '../tags/identity.ts';
import { forgetTagKeys } from '../tags/keys.ts';
import { maskedTextEntries, type QuestionVocabulary } from '../tags/vocabulary.ts';
import { boundConsent, exitsOf } from './exit.ts';
import { factSourceOf, sourceHeld } from './completion.ts';
import { factOf } from './facts.ts';
import { maskRefusal, pastWriteBounds, sealDictionary, sealedIdentities } from './ingestMask.ts';
import { boundQuestion, heldMark, markFamilies, sealedContinuation, type QuestionCallDeps } from './questionMask.ts';
import { refused } from './refusal.ts';
import { openEpochKeyToSeal, openRootHeld } from './wraps.ts';

/** What the server's reader made of the wire's request: the wraps' bytes read, and the vocabulary as the masker reads it. */
export type TurnMaskCall = Omit<TurnMaskRequest, 'context' | 'roots' | 'epochKeys' | 'vocabulary'> & {
    readonly context: AdmissionContext & { readonly subject: string; readonly currentEpoch: number | undefined; readonly policy: ExitPolicy };
    readonly roots: readonly SelfWrap[];
    readonly epochKeys: readonly SelfWrap[];
    readonly vocabulary: QuestionVocabulary;
};

/** What the call's line reads of a turn: counts, never a value. */
export type TurnMaskCounts = {
    readonly identities: number; readonly tier3: number; readonly pieces: number; readonly known: number; readonly readings: number; readonly masked: number;
};

export async function turnMask(call: TurnMaskCall, deps: QuestionCallDeps, signal: AbortSignal): Promise<{ readonly answer: TurnMaskAnswer; readonly counts: TurnMaskCounts }> {
    const admitted = admitTurn(call, { custody: deps.custody, clock: deps.clock });
    const { header, payload, workspace, space } = admitted;
    const marked = heldMark(payload.clear, header.want, admitted.consent.mode, deps.releasing === true, call.context.policy.released);
    boundQuestion(payload.text);
    const current = call.context.currentEpoch;
    if (current === undefined || !Number.isInteger(current) || current < 0 || current > MAX_EPOCH) refused('epoch_context_missing');
    const knownTypes = new Map(call.knownIdentities.map((k) => [k.id, k.type]));
    const turn = await deps.turns.take(signal);
    let done: Omit<TurnMaskAnswer, 'question' | 'presentation' | 'marks' | 'fingerprint'> & { readonly question: ReturnType<typeof questionOfPlan> };
    let fingerprint: string;
    let counts: TurnMaskCounts;
    try {
        const { keys, generation } = openRootHeld(deps.custody, workspace, call.roots);
        try {
            fingerprint = idempotencyFingerprint(keys.idem, turnFingerprintInput(admitted));
            const { key, epoch } = openEpochKeyToSeal(deps.custody, workspace, space, call.epochKeys, current);
            try {
                // A turn is a question (pipeline/question.ts, questionDeps): its words read as a question's.
                const maskDeps: MaskDeps = { ...questionDeps(productMaskDeps({
                    keys, ner: deps.ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: call.vetoes, registryGeneration: call.registryGeneration,
                    profile: call.profile, anchors: call.anchors,
                }), call.knownIdentities, call.vocabulary), shownTypes: new Map((call.shownIdentities ?? []).map((k) => [k.id, k.type])) };
                // One plan, as the question asks it, for the write too: a word that takes the tag the stores hold is that tag in both.
                const asked = await planWhole(payload.text, maskDeps, signal).then((plan) => askedPlan(plan, maskDeps, { vocabulary: call.vocabulary }, signal))
                    .catch((error: unknown) => maskRefusal(error, signal));
                const { result, tagged, tier3 } = writeOfPlan(asked.plan, maskDeps);
                if (pastWriteBounds(result)) refused('too_many_identities');
                const pieces = sealDictionary(result, key, epoch, { workspace, space, family: header.msg }, deps.random);
                const { identities, values } = sealedIdentities(key, epoch, { workspace, space }, result.identities, deps.random);
                const { vocabulary, uncounted } = maskedTextEntries(keys, result.masked);
                // The question holds the write's tags: each span the plan masked by the tag the write gave it, its values the write's numbers.
                const written: WrittenTags = {
                    namespace: result.namespace, tagOf: new Map(asked.plan.planned.map((p, at) => [p, tagged[at]!.tag])),
                    identities: new Map(result.identities.map((i): [string, Identity] => [i.id, i])), tier3,
                };
                const question = questionOfPlan(asked, maskDeps, { vocabulary: call.vocabulary }, written);
                if (question.anchors.length > MAX_ENTITY_ANCHORS || question.nameKeys.length > NAME_KEYS_MOST) refused('too_many_identities');
                // The fact its asker's gesture names, and no other: its dictionary opened, its text masked again under a family of its own.
                const published = call.publish === undefined ? undefined : await (async () => {
                    const source = call.publish!;
                    if (source.memoryId !== header.pub) refused('material_scope_mismatch');
                    const write = { memoryId: source.memoryId, namespace: source.namespace, space, dictionary: source.dictionary };
                    const held = sourceHeld({ workspace, sourceKeys: call.epochKeys, source: { writes: [write] } }, deps);
                    const factDeps = productMaskDeps({ keys, ner: deps.ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile });
                    const copied = await factOf(1, source.text, factSourceOf({ source: { texts: [source.text], writes: [], macs: [], macOf: [] } }, { joined: { texts: [], forms: [] }, values: [], long: [] }, held, null),
                        { workspace, space, keys, maskDeps: factDeps, key, epoch, random: deps.random }, signal);
                    return 'memoryId' in copied ? copied : null;
                })();
                done = {
                    write: {
                        masked: result.masked, vocabulary, uncountedEntries: uncounted, namespace: result.namespace, anchors: result.anchors, mentionLookup: result.mentionLookup,
                        urlWritings: result.urlWritings, identities, dictionary: pieces.map((piece) => encodeBase64url(piece)), values, erasureKeys: result.erasureKeys,
                        pieceKeys: result.pieceKeys, tier3Tags: result.tier3Tags, redactedLarge: result.counts.redactedLarge,
                        ...(payload.speaker === undefined ? {} : { speaker: payload.speaker }),
                    },
                    question, epoch, maskedBy: stampText(result.maskedBy), ...(published === undefined ? {} : { published }),
                };
                counts = {
                    identities: identities.length, tier3: result.dictionary.tier3.length, pieces: pieces.length, known: knownTypes.size,
                    readings: question.counts.readings, masked: question.counts.masked,
                };
            } finally {
                key.fill(0);
            }
        } finally {
            forgetTagKeys(keys);
        }
    } finally {
        turn();
    }
    // The request's exits decided once, and the continuation its answer works under: a turn's, its phase by what it wants.
    const exits = exitsOf(admitted.consent.mode, call.context.policy, SEALED_CLEAR, true);
    const effective = boundConsent(exits);
    const continuation = sealedContinuation(deps, {
        mid: header.mid, ws: workspace, sp: [space],
        consent: effective.consent, ...(effective.reason === undefined ? {} : { reason: effective.reason }),
        ...(header.rpk === undefined ? {} : { rpk_fp: thumbprint(header.rpk) }), sid: header.sid, sub: call.context.subject, cv: header.conv, mg: header.msg, epoch: done.epoch,
        ...(marked === undefined ? {} : { cl: marked, cf: markFamilies(effective.consent, call.context.policy.released), ei: header.iat }),
    }, done.question, header.want === 'rows' ? 'rehydrate' : 'answer', 'chat');
    const { question } = done;
    return {
        answer: {
            write: done.write,
            question: { masked: question.masked, anchors: question.anchors, nameKeys: question.nameKeys, continuation, counts: question.counts },
            epoch: done.epoch, maskedBy: done.maskedBy, presentation: exits.presentation, marks: marked?.length ?? 0, fingerprint,
            ...(done.published === undefined ? {} : { published: done.published }),
        },
        counts,
    };
}
