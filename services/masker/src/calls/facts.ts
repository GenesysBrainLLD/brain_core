// The facts a chat's turn remembers (packages/masker-wire, RememberedFact), masked in the call that masks its answer, as its answer is: each
// fact the model wrote, its words held to its speaker's (said.ts), masked as a derived text from the request's sources (pipeline/derived.ts),
// the same tags its answer keeps; then made a write of its own -- each Tier 3 tag of another write moved into its namespace with the value
// the request holds of it, none past its cap, its mark naming the tag it copies, so that an erasure that takes the value there takes the
// copy, whatever the fact names; the names it keeps of the registry's its anchors, its dictionary a derived write's as its
// answer's, no registry of its mentions, its identities and values sealed under the Space's current epoch, its family an id of the core's
// reserved form minted here --, so that a member who reads the fact and not the thread reads it whole. The clear never leaves the masker.
// A fact its masking refuses, or that holds a tag no source shows, is not remembered, by its place and its reason, never the answer's refusal.

import { createHmac } from 'node:crypto';
import { oneWriting, parseTags, type Tier3Type } from '../../../../packages/gbtag/src/index.ts';
import {
    type FactNotKept, type KnownIdentity, type MaskingProfile, type RememberedFact, type Replaces, type Speaker, type Tier3Mark, type Vetoes,
} from '../../../../packages/masker-wire/src/index.ts';
import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { shapeOf } from '../codec/content.ts';
import { sealFamilyDictionary, type Random } from '../codec/gbc1.ts';
import { CodecRefused } from '../codec/refusal.ts';
import type { SelfWrap } from '../custody/types.ts';
import type { DisplayForm, HeldValue, NameType } from '../entities.ts';
import { stampText } from '../maskedBy.ts';
import { maskDerived, type DerivedResult, type DerivedSource, type RequestMasking } from '../pipeline/derived.ts';
import type { MaskDeps } from '../pipeline/mask.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { forgetTagKeys, type TagKeys } from '../tags/keys.ts';
import { maskedTextEntries } from '../tags/vocabulary.ts';
import type { QuestionCallDeps } from './questionMask.ts';
import { maskRefusal, pastWriteBounds, sealedIdentities } from './ingestMask.ts';
import { MaskerRefused } from './refusal.ts';
import { openEpochKeyToSeal, openRootHeld } from './wraps.ts';

/** What a completion's call holds that its facts' masking reads: its scope, its roots, the registry's known identities, vetoes and generation. */
export type FactsCall = {
    readonly workspace: string; readonly space: string; readonly roots: readonly SelfWrap[]; readonly knownIdentities: readonly KnownIdentity[];
    readonly vetoes: Vetoes; readonly registryGeneration: number; readonly profile: MaskingProfile;
};

/**
 * What a fact is sealed with, as the server's reader made the request's: the Space's epoch keys read, its current epoch, the turn's speaker;
 * her earlier turns and the offers of the reply she answers, which its words are held to (said.ts); the turn's tags marked a person's.
 */
export type FactSealingCall = {
    readonly epochKeys: readonly SelfWrap[]; readonly currentEpoch: number; readonly speaker: Speaker;
    readonly spoken: { readonly turns: readonly string[]; readonly offers: readonly string[] }; readonly personal: readonly string[];
};

/** A fact as the model wrote it: its place in its list, from 1, its words, tags among them, the runs of its speaker's words it rests on, and the memory it replaces. */
export type AskedFact = { readonly place: number; readonly fact: string; readonly said: readonly string[]; readonly replaces: Replaces | null };

/** What the request holds of its names and values: each identity's forms and each Tier 3 tag's value, its sources' and its question's. */
export type HeldClear = { readonly forms: readonly DisplayForm[]; readonly values: ReadonlyArray<{ readonly tag: string; readonly value: string }> };

/**
 * What a fact is masked from, as its answer is: the request's sources and question with their forms, the user's values a model's words
 * map back to (heldBy), each Tier 3 tag the request holds with its type and value, none where it is past its family's cap, and whether
 * it is a person's: the turn's as its masking marked it, any other's held so, its erasure taking it from the fact as from its source.
 */
export type FactSource = {
    readonly source: DerivedSource; readonly held: RequestMasking['held'];
    readonly values: ReadonlyMap<string, { readonly type: Tier3Type; readonly value: string | null; readonly personal: boolean }>;
};

/** The refusals of a fact's masking for what its words hold, which the same words meet again: that fact is not remembered, the others are. */
const FACT_REFUSALS: ReadonlySet<string> = new Set(['mask_input_refused', 'ner_refused', 'content_too_complex']);

/** A fact's id: 16 bytes of the masker's CSPRNG in lowercase hex, its first digit 8 to f, the core's reserved form, no client's. */
export function mintFactId(random: Random): string {
    const bytes = random(16);
    bytes[0] = bytes[0]! | 0x80;
    return Buffer.from(bytes).toString('hex');
}

/**
 * A mark of a fact's words as its model wrote them (CompletionStep, `sameAs`): HMAC-SHA256 under K_idem over its form's name, the request's
 * id and the words, a name under any of its tags alike, each with its length before it, its first 16 bytes; the same for the same words within one
 * request alone.
 */
export function factMark(idem: Uint8Array, mid: string, words: string): string {
    const mac = createHmac('sha256', idem);
    for (const part of ['gbsame/1', mid, oneWriting(words)]) {
        const bytes = Buffer.from(part, 'utf8');
        mac.update(`${bytes.byteLength}:`);
        mac.update(bytes);
    }
    return mac.digest('hex').slice(0, 32);
}

/** F of a fact: HMAC-SHA256 under K_idem over its form's name, its id and its masked text, each with its length before it. */
export function factFingerprint(idem: Uint8Array, memoryId: string, masked: string): string {
    const mac = createHmac('sha256', idem);
    for (const part of ['gbfact/2', memoryId, masked]) {
        const bytes = Buffer.from(part, 'utf8');
        mac.update(`${bytes.byteLength}:`);
        mac.update(bytes);
    }
    return mac.digest('hex');
}

/** What a fact's masking and sealing read, made once a call: its scope, its root's keys and mask's dependencies, the Space's epoch key. */
export type FactSealer = {
    readonly workspace: string; readonly space: string; readonly keys: TagKeys; readonly maskDeps: MaskDeps; readonly key: Uint8Array; readonly epoch: number; readonly random: Random;
};

/**
 * A derived text's Tier 3 tags of other writes, moved into its own namespace past the counters `from` its text shows, the same tag one new
 * tag: its text so written, the values moved and their marks, each naming the tag it copies; null where it holds one whose value the
 * request holds not.
 */
function moved(masked: string, namespace: string, from: number, values: FactSource['values']): { readonly text: string; readonly values: readonly HeldValue[]; readonly tags: readonly Tier3Mark[] } | null {
    let counter = from;
    const named = new Map<string, string>();
    const out: HeldValue[] = [];
    const marks: Tier3Mark[] = [];
    let text = '';
    let at = 0;
    for (const tag of parseTags(masked)) {
        if (tag.kind !== 'tier3' || tag.namespace === namespace) continue;
        const written = masked.slice(tag.start, tag.end);
        if (!named.has(written)) {
            const held = values.get(written);
            if (held === undefined) return null;
            counter += 1;
            named.set(written, `[${tag.type}_${namespace}_${counter}]`);
            out.push({ type: tag.type, counter, value: held.value });
            marks.push({ tag: named.get(written)!, personal: held.personal, copies: written });
        }
        text += masked.slice(at, tag.start) + named.get(written)!;
        at = tag.end;
    }
    return { text: text + masked.slice(at), values: out, tags: marks };
}

/**
 * A fact masked as its answer is and sealed as its speaker's write, in the turn its caller holds: its place in the list its model wrote and
 * why where it is not kept -- its words refused for what they hold, a tag or a handle no source shows, past the anchors a write holds or
 * the pieces a dictionary does --, never a refusal of the call. Its words are within the masker's bound, the answer's (completion.ts).
 */
export async function factOf(place: number, text: string, from: FactSource, sealer: FactSealer, signal: AbortSignal, replaces: Replaces | null = null): Promise<RememberedFact | FactNotKept> {
    const { workspace, space, keys, maskDeps, key, epoch, random } = sealer;
    let result: DerivedResult;
    try {
        result = await maskDerived(from.source, [{ text }], maskDeps, signal, { held: from.held }).catch((error: unknown) => maskRefusal(error, signal));
    } catch (error) {
        if (error instanceof MaskerRefused && FACT_REFUSALS.has(error.code)) return { place, why: error.code as FactNotKept['why'] };
        throw error;
    }
    const derived = result.derived[0];
    const faults = result.faults[0];
    if (derived === undefined || !('masked' in derived)) return { place, why: 'form' };
    if (faults !== undefined && faults !== null && faults.tags.length + faults.handles.length > 0) return { place, why: 'tag_not_held' };
    // A value or a name its masking leaves as written, as no data of the user's, is hers in another form than her turn's: kept, it would stand
    // in clear where no erasure reaches it. Not kept, and its text not returned.
    if (result.counts.asWritten > 0) return { place, why: 'mask_input_refused' };
    // Its own values as its text shows them: a value the masking minted and then read as the user's tag stands in no slot of the fact.
    const shows = new Set(parseTags(derived.masked).map((tag) => derived.masked.slice(tag.start, tag.end)));
    const mine = result.dictionary.tier3.filter((v) => shows.has(`[${v.type}_${result.namespace}_${v.counter}]`));
    const own = moved(derived.masked, result.namespace, mine.reduce((most, v) => Math.max(most, v.counter), 0), from.values);
    if (own === null) return { place, why: 'tag_not_held' };
    if (pastWriteBounds({ anchors: result.anchors, mentionLookup: [], urlWritings: [] })) return { place, why: 'too_many_identities' };
    const memoryId = mintFactId(random);
    const dictionary = { tier3: [...mine, ...own.values], forms: result.dictionary.forms };
    let pieces: Uint8Array[];
    try {
        pieces = sealFamilyDictionary(key, epoch, { workspace, space, family: memoryId, namespace: result.namespace }, dictionary, shapeOf([own.text], result.namespace, false), random);
    } catch (error) {
        if (error instanceof CodecRefused && error.code === 'too_many_pieces') return { place, why: 'dictionary_too_large' };
        throw error;
    }
    const { identities, values } = sealedIdentities(key, epoch, { workspace, space }, result.identities, random);
    const proposed = new Set(identities.map((i) => i.id));
    // The names it keeps of the registry's, which its sources tagged: anchors it proposes not, each once, its type as a tag of it writes it,
    // since two sources may write one name under two types, one of them before a context gave it its own.
    const kept = [...new Map(result.anchors.flatMap((anchor) => parseTags(anchor)).flatMap((tag) => (
        tag.kind === 'tier12' && !proposed.has(tag.id) ? [[tag.id, { id: tag.id, type: tag.type }] as const] : []))).values()];
    const tier3Tags: Tier3Mark[] = [...result.tier3Tags.filter((mark) => shows.has(mark.tag)), ...own.tags];
    const { vocabulary, uncounted } = maskedTextEntries(keys, own.text);
    return {
        place, memoryId, masked: own.text, vocabulary, uncountedEntries: uncounted, namespace: result.namespace, anchors: result.anchors, kept, mentionLookup: [],
        urlWritings: [], identities, dictionary: pieces.map((piece) => encodeBase64url(piece)), values, erasureKeys: derived.erasureKeys, pieceKeys: derived.pieceKeys,
        tier3Tags, epoch, maskedBy: stampText(result.maskedBy), fingerprint: factFingerprint(keys.idem, memoryId, own.text), redactedLarge: result.counts.redactedLarge,
        replaces,
    };
}

/** Each fact remembered, and each not kept by its place and why, as factOf answers them. */
export type Remembered = { readonly remembered: readonly RememberedFact[]; readonly notKept: readonly FactNotKept[] };

/** Each fact masked and sealed as its speaker's write, in the interactive class's turn: one not kept answered by its place, never the answer's refusal. */
export async function rememberedFacts(call: FactsCall, sealing: FactSealingCall, asked: readonly AskedFact[], from: FactSource,
    deps: Pick<QuestionCallDeps, 'custody' | 'ner' | 'random' | 'turns'>, signal: AbortSignal): Promise<Remembered> {
    if (asked.length === 0) return { remembered: [], notKept: [] };
    const remembered: RememberedFact[] = [];
    const notKept: FactNotKept[] = [];
    const turn = await deps.turns.take(signal);
    try {
        const { keys, generation } = openRootHeld(deps.custody, call.workspace, call.roots);
        try {
            const { key, epoch } = openEpochKeyToSeal(deps.custody, call.workspace, call.space, sealing.epochKeys, sealing.currentEpoch);
            try {
                const knownTypes = new Map<string, NameType>(call.knownIdentities.map((k) => [k.id, k.type]));
                const maskDeps = productMaskDeps({
                    keys, ner: deps.ner, random: deps.random, rootGeneration: generation, knownTypes, vetoes: call.vetoes, registryGeneration: call.registryGeneration, profile: call.profile,
                });
                const sealer: FactSealer = { workspace: call.workspace, space: call.space, keys, maskDeps, key, epoch, random: deps.random };
                for (const fact of asked) {
                    const made = await factOf(fact.place, fact.fact, from, sealer, signal, fact.replaces);
                    if ('memoryId' in made) remembered.push(made);
                    else notKept.push(made);
                }
            } finally {
                key.fill(0);
            }
        } finally {
            forgetTagKeys(keys);
        }
    } finally {
        turn();
    }
    return { remembered, notKept };
}
