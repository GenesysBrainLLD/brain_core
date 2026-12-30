// The channel's bodies as the masker reads them (packages/masker-wire): hand-written and strict, since the masker reaches no package of
// node_modules, zod included (.dependency-cruiser.cjs). A body that is none of the shapes the channel declares -- a member missing or one it does
// not name, a value of no grammar -- is a MalformedCall: no refusal of the closed set, a defect of the core's, a failure of the channel to it.
// What the closed set gives a code of its own is left to the check that owns it: an envelope or a proof of another type goes to the reader of
// packages/seal, a wrap out of its grammar is wrap_malformed, a context with no epoch epoch_context_missing. Read here, the wraps' bytes
// come out of base64url once, in their one spelling. Nothing of what is read is written anywhere.

import { decodeBase64url, isKid, type EcPublicJwk } from '../../../../packages/anchor/src/index.ts';
import {
    AGENT_MOST_STEPS, COMPLETION_PURPOSES, COMPUTE_MOST_VALUES, CONTINUATION_FORM, DOCUMENT_ID, ERASURE_KEY, ERASURE_OPERATION, FIELD_NAME, GENERATING_CALL, LIST_BODY_MOST_BYTES, LIST_PAIRS_MOST,
    MAX_CONVERSATION_ANCHORS, MAX_ERASURE_IDENTITIES, MAX_TEXT_ENTRIES, MEMORY_ID, NAME_ERASURE_KEYS, OPENED_TOOL_NAMES, PIECE_KEY, RELEASED_TAG, RELEASED_TAGS_MOST, RENDERED_OPERATIONS, RESERVED_MEMORY_ID, RESULT_KINDS, RESULT_TAG,
    HISTORY_RENDERED, PAGE_MOST, SEARCH_MOST_ROWS, SESSION_ID, SPEAKERS, STEP_LISTS, TYPE_NAME, isClearRendering, isExitPolicy, isFamilies, isHistoryRendering, isKeptReleased,
    WRITTEN_FORM, isLedgerSummary, isReleasedAnswerMember, isSearchAnswerMember, isVetoes, releasedCited, type LedgerSummary, type ReleasedAnswerMember, type SearchAnswerMember,
    isToolRendering, toolMasks, toolOperationId, toolRenders, toolTagsIn,
    toolReadsCatalog, type ClassesOperation, type ExitFamily, type ExitPolicy, type KnownIdentity, type MaskSession, type OpenedToolName, type ResultKind,
    type CompletionPurpose, type KeptReleased, type SealedRow, type Speaker, type StepInput, type TextInPlace, type Vetoes, FIELD_TYPES, KEY_CUTS, KEY_VALUES_MOST, TYPED_ID, type FieldType, type TypedContract,
    RECORD_MAC, SELECTOR, type RecordBinding,
    isCopiedMaterial, isMaskingProfile, isWordKeys, type MaskingProfile,
} from '../../../../packages/masker-wire/src/index.ts';
import { ecPublicKey } from '../../../../packages/anchor/src/index.ts';
import { holdsRendered } from '../../../../packages/seal/src/index.ts';
import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, isVocabularyEntry, isVocabularyId, tagAt, vocabularyKeysRoom } from '../../../../packages/gbtag/src/index.ts';
import { MAX_EPOCH } from '../codec/gbc1.ts';
import { wrapOf } from '../calls/material.ts';
import type { CompletionCall } from '../calls/completion.ts';
import type { ComputeCall } from '../calls/compute.ts';
import type { DerivedMaskCall, DerivedSourceWriteCall } from '../calls/derivedMask.ts';
import type { TypeMaskCall } from '../calls/typeMask.ts';
import type { EpochResealCall, ResealCall } from '../calls/epochReseal.ts';
import type {
    ErasureForgetCall, ErasureHandlesCall, ErasureIdentityCall, ErasureKeepCall, ErasureKeepPartCall, ErasureOthersCall, ErasureResealCall, ErasureRewriteCall, ErasureValueCall,
} from '../calls/erasure.ts';
import type { IdentityArchivesCall } from '../calls/identityArchives.ts';
import type { IdentityListCall } from '../calls/identityListCall.ts';
import type { IdentityUnlinkedCall } from '../calls/identityUnlinked.ts';
import type { IdentityClassesCall } from '../calls/identityClasses.ts';
import type { IdentityStageCall } from '../calls/identityStage.ts';
import type { IdentityStepCall } from '../calls/identityStep.ts';
import type { IngestFingerprintCall } from '../calls/ingestFingerprint.ts';
import type { TurnFingerprintCall } from '../calls/turnFingerprint.ts';
import type { IngestMaskCall } from '../calls/ingestMask.ts';
import type { KeyMintCall } from '../calls/keyMint.ts';
import type { PlanComputeCall, PlanRenderingCall } from '../calls/planComputeCall.ts';
import type { QuestionMaskCall } from '../calls/questionMask.ts';
import type { TurnMaskCall } from '../calls/turnMask.ts';
import type { HistoryMessage, HistoryRenderCall, ReleaseCall, RenderedResult, ReplyRenderCall, ToolRenderCall } from '../calls/replyRenderCall.ts';
import { canonicalJson } from '../canonicalJson.ts';
import type { ToolMaskCall } from '../calls/toolMask.ts';
import type { QuestionVocabulary } from '../tags/vocabulary.ts';
import { MalformedCall, refused } from '../calls/refusal.ts';
import { SCOPE_ID } from '../custody/gbwrap.ts';
import type { SelfWrap, WrapPurpose } from '../custody/types.ts';
import { NAME_TYPES, TIER12_TYPES, type NameType, type Tier12Type } from '../entities.ts';

type Json = Readonly<Record<string, unknown>>;

const SID = /^[a-f0-9]{64}$/;
const ID = /^[0-9a-f]{16}$/;
/** An identity's commitment, the whole HMAC whose first 8 bytes its id is. */
const COMMITMENT = /^[0-9a-f]{64}$/;
/** A family's id, the memory id of its first row, read in either form as every reader of a row's id reads it (packages/masker-wire, MEMORY_ID). */
const FAMILY = MEMORY_ID;
/** The core's bound on the names it hands in is its own; past this many, a body is no call of its. */
const MOST_KNOWN_IDENTITIES = 1 << 20;
const MOST_LIST_ITEMS = 1 << 20;

const malformed = (): never => { throw new MalformedCall(); };

function objectOf(value: unknown): Json {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Json : malformed();
}

/** An object of these members, the optional ones aside, and of no other. */
function exactly(value: unknown, required: readonly string[], optional: readonly string[] = []): Json {
    const object = objectOf(value);
    for (const name of required) if (!Object.hasOwn(object, name)) malformed();
    for (const name of Object.keys(object)) if (!required.includes(name) && !optional.includes(name)) malformed();
    return object;
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) && value.length <= MOST_LIST_ITEMS ? value : malformed());
const textOf = (value: unknown): string => (typeof value === 'string' ? value : malformed());
const scopeOf = (value: unknown): string => (typeof value === 'string' && SCOPE_ID.test(value) ? value : malformed());
const epochOf = (value: unknown): number | undefined => (Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_EPOCH ? value as number : undefined);

/** A wrap's row and its bytes, read where the calls' material is (calls/material.ts): the edge reads its admission's wraps with it. */
export { wrapOf };

function clientKeyOf(value: unknown): EcPublicJwk {
    const key = exactly(value, ['kty', 'crv', 'x', 'y']);
    return { kty: textOf(key.kty) as 'EC', crv: textOf(key.crv) as 'P-256', x: textOf(key.x), y: textOf(key.y) };
}

/** A call's context: an ingest's, or with `read` a read's, which names its policy beside it (questionContextOf). */
function contextOf(value: unknown, read: readonly string[] = []): IngestMaskCall['context'] {
    const context = exactly(value, ['subject', 'workspace', 'spaces', 'operation', 'phase', 'sid', 'clientKey', ...read], ['currentEpoch']);
    textOf(context.subject);
    const sid = textOf(context.sid);
    if (!SID.test(sid)) malformed();
    return {
        workspace: scopeOf(context.workspace),
        spaces: listOf(context.spaces).map(scopeOf),
        operation: textOf(context.operation),
        phase: textOf(context.phase),
        sid,
        clientKey: clientKeyOf(context.clientKey),
        currentEpoch: epochOf(context.currentEpoch),
    };
}

/** A count the core keeps -- the registry's generation, the project's erasure mark --: a safe integer from 0, or a MalformedCall. */
const countOf = (value: unknown): number => (Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : malformed());

/** A document's session: its id of its grammar, the erasure mark a count, `last` true where present; no other member. The edge's admission's too. */
export function sessionOf(value: unknown): MaskSession {
    const session = exactly(value, ['id', 'erasureMark'], ['last']);
    const id = textOf(session.id);
    if (!SESSION_ID.test(id) || (Object.hasOwn(session, 'last') && session.last !== true)) malformed();
    return { id, erasureMark: countOf(session.erasureMark), ...(session.last === true ? { last: true as const } : {}) };
}

/** The project's masking profile the core hands in, of its wire's form (packages/masker-wire, isMaskingProfile), or a MalformedCall. */
export function profileOfCall(value: unknown): MaskingProfile {
    return isMaskingProfile(value) ? Object.freeze({ version: value.version, off: Object.freeze([...value.off]) }) : malformed();
}

/** The project's vetoes the core hands in, of their wire's form (packages/masker-wire, isVetoes), or a MalformedCall. */
export function vetoesOf(value: unknown): Vetoes {
    return isVetoes(value) ? { pairs: value.pairs.map(([a, b]) => [a, b] as const), past: value.past } : malformed();
}

/** The name identities the core hands in, each an id and a name's type, or a MalformedCall. */
export function knownOf(value: unknown): readonly KnownIdentity[] {
    const list = listOf(value);
    if (list.length > MOST_KNOWN_IDENTITIES) malformed();
    return list.map((item) => {
        const known = exactly(item, ['id', 'type'], ['words']);
        const id = textOf(known.id);
        if (!ID.test(id) || !NAME_TYPES.includes(known.type as NameType)) malformed();
        // A person's name's word keys (packages/masker-wire, isWordKeys), a person's alone.
        if (Object.hasOwn(known, 'words') && (known.type !== 'PERSON' || !isWordKeys(known.words))) malformed();
        return { id, type: known.type as NameType, ...(Object.hasOwn(known, 'words') ? { words: [...known.words as string[]] } : {}) };
    });
}

/** A typed write's contract as the core carried it: the type's id, version and name, its fields each a name, a kind, required and a default, its key's with the values stored. */
function contractOf(value: unknown): TypedContract {
    const contract = exactly(value, ['typeId', 'version', 'typeName', 'fields'], ['key']);
    const typeId = textOf(contract.typeId);
    const typeName = textOf(contract.typeName);
    if (!TYPED_ID.test(typeId) || !TYPE_NAME.test(typeName)) malformed();
    const fields = listOf(contract.fields).map((item) => {
        const field = exactly(item, ['name', 'type', 'required'], ['default']);
        const name = textOf(field.name);
        if (!FIELD_NAME.test(name) || !(FIELD_TYPES as readonly unknown[]).includes(field.type) || typeof field.required !== 'boolean') malformed();
        return { name, type: field.type as FieldType, required: field.required as boolean, ...(Object.hasOwn(field, 'default') ? { default: field.default } : {}) };
    });
    const key = Object.hasOwn(contract, 'key') ? listOf(contract.key).map((item) => {
        const { field, stored, cut } = exactly(item, ['field', 'stored'], ['cut']);
        const values = listOf(stored);
        const known = KEY_CUTS.find((one) => one === cut);
        if (!fields.some(({ name }) => name === field) || values.length > KEY_VALUES_MOST || known !== cut) malformed();
        return { field: textOf(field), stored: values.map(textOf), ...(known === undefined ? {} : { cut: known }) };
    }) : undefined;
    return { typeId, version: countOf(contract.version), typeName, fields, ...(key === undefined ? {} : { key }) };
}

export function readIngestMask(body: unknown): IngestMaskCall {
    const call = exactly(body, ['envelope', 'proof', 'context', 'roots', 'epochKeys', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile'], ['session', 'contract', 'copied']);
    return {
        envelope: textOf(call.envelope),
        proof: textOf(call.proof),
        context: contextOf(call.context),
        knownIdentities: knownOf(call.knownIdentities),
        vetoes: vetoesOf(call.vetoes),
        registryGeneration: countOf(call.registryGeneration),
        profile: profileOfCall(call.profile),
        ...(Object.hasOwn(call, 'session') ? { session: sessionOf(call.session) } : {}),
        ...(Object.hasOwn(call, 'contract') ? { contract: contractOf(call.contract) } : {}),
        // What the core read for the write's copied tags: its writings and wraps as a rendering's are, opened only as the masking makes a value.
        ...(Object.hasOwn(call, 'copied') ? { copied: isCopiedMaterial(call.copied) ? call.copied : malformed() } : {}),
        roots: listOf(call.roots).map(wrapOf),
        epochKeys: listOf(call.epochKeys).map(wrapOf),
    };
}

export function readIngestFingerprint(body: unknown): IngestFingerprintCall {
    const call = exactly(body, ['envelope', 'proof', 'context', 'roots']);
    return { envelope: textOf(call.envelope), proof: textOf(call.proof), context: contextOf(call.context), roots: listOf(call.roots).map(wrapOf) };
}

/** A turn's fingerprint's body: an ingest's fingerprint's, its context a question's, the policy its exits are read under. */
export function readTurnFingerprint(body: unknown): TurnFingerprintCall {
    const call = exactly(body, ['envelope', 'proof', 'context', 'roots']);
    return { envelope: textOf(call.envelope), proof: textOf(call.proof), context: questionContextOf(call.context), roots: listOf(call.roots).map(wrapOf) };
}

/** The members of a reseal of a write's dictionary, a rotation's and an erasure's: the scope, the family, its namespace, the wraps, the pieces. */
const RESEAL_MEMBERS = ['workspace', 'space', 'family', 'namespace', 'from', 'to', 'dictionary'];

/** Those members read, each in its grammar; a context with no epoch is the call's to refuse, epoch_context_missing. */
function resealOf(call: Json): ResealCall {
    const family = textOf(call.family);
    const namespace = textOf(call.namespace);
    if (!FAMILY.test(family) || !ID.test(namespace)) malformed();
    return {
        workspace: scopeOf(call.workspace),
        space: scopeOf(call.space),
        family,
        namespace,
        currentEpoch: epochOf(call.currentEpoch),
        from: listOf(call.from).map(wrapOf),
        to: listOf(call.to).map(wrapOf),
        dictionary: listOf(call.dictionary).map(textOf),
    };
}

export function readEpochReseal(body: unknown): EpochResealCall {
    const call = exactly(body, [...RESEAL_MEMBERS, 'values'], ['currentEpoch']);
    return {
        ...resealOf(call),
        values: listOf(call.values).map((item) => {
            const value = exactly(item, ['id', 'blob']);
            const id = textOf(value.id);
            if (!ID.test(id)) malformed();
            return { id, blob: textOf(value.blob) };
        }),
    };
}

/**
 * An erasure's reseal: a rotation's members, her ids, MAX_ERASURE_IDENTITIES at the most, the Tier 3 tags whose values go and those given again,
 * each a strict tag of the call's namespace whole (packages/gbtag, tagAt), read into its type and counter; each id and tag once in its list.
 */
export function readErasureReseal(body: unknown): ErasureResealCall {
    const call = exactly(body, [...RESEAL_MEMBERS, 'identities', 'tier3Tags', 'again'], ['currentEpoch']);
    const read = resealOf(call);
    const identities = listOf(call.identities).map(textOf);
    const tags = listOf(call.tier3Tags).map(textOf);
    const again = listOf(call.again).map(textOf);
    const once = (list: readonly string[]) => new Set(list).size === list.length;
    if (identities.length > MAX_ERASURE_IDENTITIES || !identities.every((id) => ID.test(id)) || !once(identities) || !once(tags) || !once(again)) malformed();
    const valueOf = (text: string) => {
        const tag = tagAt(text, 0);
        const whole = tag !== null && tag.kind === 'tier3' && tag.end === text.length && tag.namespace === read.namespace;
        return whole ? { type: tag.type, counter: tag.counter } : malformed();
    };
    return { ...read, identities, tier3: tags.map(valueOf), again: again.map(valueOf) };
}

/**
 * A derived masking's or a completion's source: its texts with their MAC, each text naming one list of entries of their grammar, each once,
 * at most one text's, every list named; its writes each a family, a namespace, a Space and its pieces as text, their bytes the call's to read.
 */
function sourceTextsOf(source: Json) {
    const texts = listOf(source.texts).map(textOf);
    const macs = listOf(source.macs).map((item) => {
        const entries = listOf(item).map(textOf);
        if (entries.length > MAX_TEXT_ENTRIES || !entries.every(isVocabularyEntry) || new Set(entries).size !== entries.length) malformed();
        return entries;
    });
    const macOf = listOf(source.macOf).map(countOf);
    if (macOf.length !== texts.length || macOf.some((at) => at >= macs.length) || new Set(macOf).size !== macs.length) malformed();
    const records = Object.hasOwn(source, 'records') ? listOf(source.records).map((item): RecordBinding => {
        const r = exactly(item, ['at', 'space', 'write', 'version', 'ordinal', 'mac']);
        const at = countOf(r.at);
        const [write, version, mac] = [textOf(r.write), textOf(r.version), textOf(r.mac)];
        if (at >= texts.length || !NAMESPACE.test(write) || !SELECTOR.test(version) || !RECORD_MAC.test(mac)) malformed();
        return { at, space: scopeOf(r.space), write, version, ordinal: countOf(r.ordinal), mac };
    }) : undefined;
    if (records !== undefined && new Set(records.map((r) => r.at)).size !== records.length) malformed();
    return { texts, macs, macOf, writes: listOf(source.writes).map(sourceWriteOf), ...(records === undefined ? {} : { records }) };
}

/** A type's masking: its scope, its roots, the registry's identities, vetoes and generation, and its texts, each derived text's form. */
export function readTypeMask(body: unknown): TypeMaskCall {
    const call = exactly(body, ['workspace', 'roots', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'derived']);
    return {
        workspace: scopeOf(call.workspace),
        roots: listOf(call.roots).map(wrapOf),
        knownIdentities: knownOf(call.knownIdentities),
        vetoes: vetoesOf(call.vetoes),
        registryGeneration: countOf(call.registryGeneration),
        profile: profileOfCall(call.profile),
        derived: derivedTextsOf(call.derived),
    };
}

/** Derived texts, each `{ text }` or `{ identifiers }` exactly. */
function derivedTextsOf(value: unknown): Array<{ readonly text: string } | { readonly identifiers: readonly string[] }> {
    return listOf(value).map((item) => {
        const derived = objectOf(item);
        if (Object.hasOwn(derived, 'text')) return { text: textOf(exactly(item, ['text']).text) };
        return { identifiers: listOf(exactly(item, ['identifiers']).identifiers).map(textOf) };
    });
}

/**
 * A derived masking's body: the scope in its grammars, the family a memory id, the generating call's id in its own; the source (sourceTextsOf)
 * and its context; the derived texts, each a text or a list of identifiers. A context with no epoch: epoch_context_missing, the call's.
 */
export function readDerivedMask(body: unknown): DerivedMaskCall {
    const call = exactly(body, ['workspace', 'space', 'family', 'roots', 'epochKeys', 'sourceKeys', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'call', 'source', 'derived'],
        ['currentEpoch']);
    const family = textOf(call.family);
    const generating = textOf(call.call);
    if (!FAMILY.test(family) || !GENERATING_CALL.test(generating)) malformed();
    const source = exactly(call.source, ['texts', 'writes', 'macs', 'macOf'], ['context', 'records']);
    const { texts, macs, macOf, writes } = sourceTextsOf(source);
    // The context is a stretch of one of the source's texts, never a text of its own.
    const context = Object.hasOwn(source, 'context') ? textOf(source.context) : undefined;
    if (context !== undefined && (context === '' || !texts.some((text) => text.includes(context)))) malformed();
    return {
        workspace: scopeOf(call.workspace),
        space: scopeOf(call.space),
        family,
        currentEpoch: epochOf(call.currentEpoch),
        roots: listOf(call.roots).map(wrapOf),
        epochKeys: listOf(call.epochKeys).map(wrapOf),
        sourceKeys: listOf(call.sourceKeys).map(wrapOf),
        knownIdentities: knownOf(call.knownIdentities),
        vetoes: vetoesOf(call.vetoes),
        registryGeneration: countOf(call.registryGeneration),
        profile: profileOfCall(call.profile),
        call: generating,
        source: { texts, macs, macOf, ...(context === undefined ? {} : { context }), writes },
        derived: derivedTextsOf(call.derived),
    };
}

/**
 * A completion's body: the scope in its grammars, the request's continuation in its form and its masked question; the source
 * (sourceTextsOf); the model's call, its purpose one of the completion's, its prompt, its breaks whole numbers rising and its project's id
 * and incarnation, its places within the prompt; the catalog's names, none for the direct answer, which calls no tool.
 */
export function readCompletion(body: unknown): CompletionCall {
    const call = exactly(body, ['workspace', 'space', 'roots', 'sourceKeys', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'request', 'source', 'model', 'catalog'], ['facts']);
    const request = exactly(call.request, ['continuation', 'question']);
    const continuation = textOf(request.continuation);
    if (!CONTINUATION_FORM.test(continuation)) malformed();
    const model = exactly(call.model, ['purpose', 'prompt', 'cacheBreaks', 'project'], ['written', 'values', 'amountsAt', 'remember', 'keptMasked']);
    const purpose = (COMPLETION_PURPOSES as readonly unknown[]).includes(model.purpose) ? model.purpose as CompletionPurpose : malformed();
    const cacheBreaks = listOf(model.cacheBreaks).map(countOf);
    if (cacheBreaks.some((at, i) => i > 0 && at <= cacheBreaks[i - 1]!)) malformed();
    const project = exactly(model.project, ['id', 'incarnation']);
    if ((purpose === 'answer') !== (call.catalog === null)) malformed();
    // The offer of the answer the marked names are shown to: an agent's step's alone, said true or not said.
    if (model.values !== undefined && (model.values !== true || purpose !== 'reason')) malformed();
    // A chat's turn's remember tool: offered, said true, with what its facts are sealed with, never at a release; neither, or both.
    if (model.remember !== undefined && (model.remember !== true || purpose === 'release')) malformed();
    if ((model.remember === true) !== (call.facts !== undefined)) malformed();
    const facts = call.facts === undefined ? undefined : (() => {
        const f = exactly(call.facts, ['epochKeys', 'currentEpoch', 'speaker', 'spoken', 'personal']);
        const currentEpoch = countOf(f.currentEpoch);
        if (currentEpoch > MAX_EPOCH || !(SPEAKERS as readonly unknown[]).includes(f.speaker)) malformed();
        const spoken = exactly(f.spoken, ['turns', 'offers']);
        // The turn's tags marked a person's: each a Tier 3 tag whole, of its grammar.
        const personal = listOf(f.personal).map(textOf);
        if (personal.some((tag) => { const read = tagAt(tag, 0); return read === null || read.kind !== 'tier3' || read.end !== tag.length; })) malformed();
        return {
            epochKeys: listOf(f.epochKeys).map(wrapOf), currentEpoch, speaker: f.speaker as Speaker,
            spoken: { turns: listOf(spoken.turns).map(textOf), offers: listOf(spoken.offers).map(textOf) }, personal,
        };
    })();
    // An agent's steps as written, sealed, each at its place: as many as its steps at the most, of the sealing's form, their places in
    // their order within the prompt and none inside a character; none for a direct answer.
    const prompt = textOf(model.prompt);
    const written = model.written === undefined ? undefined : listOf(model.written).map((placed) => {
        const { at, step } = exactly(placed, ['at', 'step']);
        return { at: countOf(at), step: textOf(step) };
    });
    const inside = (at: number) => prompt.charCodeAt(at - 1) >= 0xd800 && prompt.charCodeAt(at - 1) <= 0xdbff;
    if (written !== undefined && (purpose === 'answer' || written.length > AGENT_MOST_STEPS || written.some(({ at, step }, i) => !WRITTEN_FORM.test(step)
        || at > prompt.length || (i > 0 && at <= written[i - 1]!.at) || inside(at)))) malformed();
    // The place of the question's amounts: within the prompt, past every step's, never inside a character.
    const amountsAt = model.amountsAt === undefined ? undefined : countOf(model.amountsAt);
    if (amountsAt !== undefined && (amountsAt > prompt.length || inside(amountsAt) || (written ?? []).some(({ at }) => at >= amountsAt))) malformed();
    // The parts a release shows as written, never an agent's step's, which shows no name: one at the least, each within the prompt and of one
    // character at the least, neither end inside a character, in order and apart; what the masker writes inside one, it takes with it.
    if (model.keptMasked !== undefined && (!Array.isArray(model.keptMasked) || model.keptMasked.length === 0)) malformed();
    const keptMasked = model.keptMasked === undefined ? undefined : (model.keptMasked as unknown[]).map((part) => {
        const kept = exactly(part, ['from', 'to']);
        return { from: countOf(kept.from), to: countOf(kept.to) };
    });
    if (keptMasked !== undefined && (purpose === 'reason' || keptMasked.some((part, n) => part.from >= part.to || part.to > prompt.length || inside(part.from)
        || inside(part.to) || (n > 0 && part.from < keptMasked[n - 1]!.to)))) malformed();
    return {
        workspace: scopeOf(call.workspace),
        space: scopeOf(call.space),
        roots: listOf(call.roots).map(wrapOf),
        sourceKeys: listOf(call.sourceKeys).map(wrapOf),
        knownIdentities: knownOf(call.knownIdentities),
        vetoes: vetoesOf(call.vetoes),
        registryGeneration: countOf(call.registryGeneration),
        profile: profileOfCall(call.profile),
        request: { continuation, question: textOf(request.question) },
        source: sourceTextsOf(exactly(call.source, ['texts', 'writes', 'macs', 'macOf'], ['records'])),
        model: {
            purpose, prompt, cacheBreaks, project: { id: textOf(project.id), incarnation: textOf(project.incarnation) }, ...(written === undefined ? {} : { written }),
            ...(model.values === true ? { values: true as const } : {}), ...(amountsAt === undefined ? {} : { amountsAt }), ...(facts === undefined ? {} : { remember: true as const }),
            ...(keptMasked === undefined ? {} : { keptMasked }),
        },
        catalog: call.catalog === null ? null : catalogOf(call.catalog),
        ...(facts === undefined ? {} : { facts }),
    };
}

/** A write a source comes from: its family, its namespace, its Space, and its dictionary's pieces as text, their bytes the call's to read. */
function sourceWriteOf(item: unknown): DerivedSourceWriteCall {
    const write = exactly(item, ['memoryId', 'namespace', 'space', 'dictionary']);
    const memoryId = textOf(write.memoryId);
    const namespace = textOf(write.namespace);
    if (!FAMILY.test(memoryId) || !ID.test(namespace)) malformed();
    return { memoryId, namespace, space: scopeOf(write.space), dictionary: listOf(write.dictionary).map(textOf) };
}

/**
 * A computation's body: the workspace in its grammar, the continuation a text, the wraps, the writes as a source's, each earlier result its
 * handle of RESULT_TAG's grammar, a kind, a size and its sealed bytes; the counter a count; the plan an object, whose form is the call's to
 * read (plan_malformed). A context with no epoch: epoch_context_missing, the call's.
 */
export function readCompute(body: unknown): ComputeCall {
    const call = exactly(body, ['workspace', 'continuation', 'epochKeys', 'sourceKeys', 'writes', 'results', 'counter', 'plan'], ['currentEpoch']);
    return {
        workspace: scopeOf(call.workspace),
        continuation: textOf(call.continuation),
        currentEpoch: epochOf(call.currentEpoch),
        epochKeys: listOf(call.epochKeys).map(wrapOf),
        sourceKeys: listOf(call.sourceKeys).map(wrapOf),
        writes: listOf(call.writes).map(sourceWriteOf),
        results: listOf(call.results).map((item) => {
            const result = exactly(item, ['handle', 'kind', 'of', 'families', 'sealed']);
            const handle = textOf(result.handle);
            const sealed = decodeBase64url(result.sealed);
            if (!RESULT_TAG.test(handle) || !(RESULT_KINDS as readonly unknown[]).includes(result.kind) || !isFamilies(result.families) || sealed === null) malformed();
            return { handle, kind: result.kind as ResultKind, of: countOf(result.of), families: result.families as readonly ExitFamily[], sealed: sealed as Uint8Array };
        }),
        counter: countOf(call.counter),
        plan: objectOf(call.plan),
    };
}

/**
 * A plan's computation's body: the workspace in its grammar, the continuation a text, the wraps, the writes as a source's, the masked plan a
 * list, and each step its number and its computation's plan an object, whose form is the call's to read (plan_malformed). A context with
 * no epoch: epoch_context_missing, the call's.
 */
export function readPlanCompute(body: unknown): PlanComputeCall {
    const call = exactly(body, ['workspace', 'continuation', 'sourceKeys', 'writes', 'plan', 'steps'], ['currentEpoch', 'rendering']);
    return {
        ...(call.rendering === undefined ? {} : { rendering: planRenderingOf(call.rendering) }),
        workspace: scopeOf(call.workspace),
        continuation: textOf(call.continuation),
        currentEpoch: epochOf(call.currentEpoch),
        sourceKeys: listOf(call.sourceKeys).map(wrapOf),
        writes: listOf(call.writes).map(sourceWriteOf),
        plan: listOf(call.plan),
        steps: listOf(call.steps).map((item) => {
            const step = exactly(item, ['step', 'plan']);
            return { step: countOf(step.step), plan: objectOf(step.plan) };
        }),
    };
}

/** The most characters of a proof header's value the core relays for a rendering's head to bind: a detached proof's, far under it. */
const MOST_PROOF_CHARACTERS = 4096;

/**
 * A plan's rendering: a reply key in the anchor's one grammar, the proof a text within its bound, the levels a policy, the namespaces held
 * back each once, and the reply's text a plan's holding no member a rendering gives, its steps' handles read off it -- each once, in order.
 */
function planRenderingOf(value: unknown): PlanRenderingCall {
    const call = exactly(value, ['replyKey', 'proof', 'result', 'policy', 'heldBack']);
    const heldBack = listOf(call.heldBack).map((ns) => (typeof ns === 'string' && ID.test(ns) ? ns : malformed()));
    if (new Set(heldBack).size !== heldBack.length) malformed();
    const proof = textOf(call.proof);
    const replyKey = ecPublicKey(call.replyKey);
    if (proof === '' || proof.length > MOST_PROOF_CHARACTERS || replyKey === null || !isExitPolicy(call.policy)) malformed();
    const result = textOf(call.result);
    let read: unknown;
    try {
        read = JSON.parse(result);
    } catch {
        malformed();
    }
    if (holdsRendered(read)) malformed();
    const handles = new Map<string, { readonly handle: string; readonly kind: ResultKind; readonly of: number }>();
    for (const item of listOf(objectOf(objectOf(read).data).steps)) {
        const step = objectOf(item);
        // A step holds a handle where its result is one, whatever else it writes, as a client reads it: of a kind and a count, the same each step.
        if (typeof step.result !== 'string' || !RESULT_TAG.test(step.result)) continue;
        if (!(RESULT_KINDS as readonly unknown[]).includes(step.kind)) malformed();
        const handle = { handle: step.result, kind: step.kind as ResultKind, of: countOf(step.of) };
        const seen = handles.get(handle.handle);
        if (seen !== undefined && (seen.kind !== handle.kind || seen.of !== handle.of)) malformed();
        handles.set(handle.handle, handle);
    }
    return { replyKey: replyKey!.jwk, proof, result, policy: call.policy as ExitPolicy, handles: [...handles.values()], heldBack };
}

/**
 * A release's body: a completion's, beside it the tags the core wrote its audit line of, each once and a name's, the read ledger frozen, the
 * answer's candidates of their shapes, and the reply it completes -- a rendering's members but its continuation, its masked result's answer
 * the released member of exactly these candidates and its rendering cited by each candidate row -- or the edge.
 */
export function readRelease(body: unknown): ReleaseCall {
    const { release, ...completion } = objectOf(body);
    const call = readCompletion(completion);
    // The release remembers nothing: no tool is offered to its model.
    if (call.facts !== undefined) malformed();
    const r = exactly(release, ['tags', 'ledger', 'candidates', 'reply'], ['keep', 'remembers']);
    // A chat's turn offered the remember tool asks its release's model whether the turn asks to keep anything: true alone, and beside a keeping.
    if (r.remembers !== undefined && (r.remembers !== true || r.keep === undefined)) malformed();
    // A chat's turn's: what its released answer is kept under, the answer's id of the core's reserved form and its conversation's owner, a
    // text; never at the edge, which serves no turn.
    const keep = r.keep === undefined ? undefined : (() => {
        const k = exactly(r.keep, ['epochKeys', 'currentEpoch', 'answerId', 'owner']);
        const currentEpoch = countOf(k.currentEpoch);
        if (currentEpoch > MAX_EPOCH || typeof k.answerId !== 'string' || !RESERVED_MEMORY_ID.test(k.answerId) || textOf(k.owner) === '') malformed();
        return { epochKeys: listOf(k.epochKeys).map(wrapOf), currentEpoch, answerId: k.answerId as string, owner: k.owner as string };
    })();
    const tags = listOf(r.tags);
    if (tags.length < 1 || tags.length > RELEASED_TAGS_MOST || !tags.every((tag) => typeof tag === 'string' && RELEASED_TAG.test(tag)) || new Set(tags).size !== tags.length
        || !isLedgerSummary(r.ledger)) malformed();
    const candidates = objectOf(r.candidates);
    const member = { want: 'answer', reasoned: false, steps: 0, marksUnused: 0, released: candidates };
    if (!isReleasedAnswerMember(member)) malformed();
    const released = member.released as ReleaseCall['release']['candidates'];
    const reply = objectOf(r.reply);
    if (Object.keys(reply).length === 1 && reply.edge === true) {
        if (keep !== undefined) malformed();
        return { ...call, release: { tags: tags as string[], ledger: r.ledger as LedgerSummary, candidates: released, reply: { edge: true } } };
    }
    const { call: sealed, member: answer } = renderedOf({ ...reply, continuation: call.request.continuation }, true);
    if (canonicalJson((answer as ReleasedAnswerMember).released) !== canonicalJson(released)) malformed();
    const { continuation: _continuation, read, ...rest } = sealed as Extract<ReplyRenderCall, { readonly continuation: string }>;
    return {
        ...call, release: {
            tags: tags as string[], ledger: r.ledger as LedgerSummary, candidates: released, reply: { ...rest, read: { data: read.data } }, ...(keep === undefined ? {} : { keep }),
            ...(r.remembers === true ? { remembers: true as const } : {}),
        },
    };
}

/**
 * A rendering's body: a continuation of its form, or a turn's envelope and its context; a reply key of the anchor's grammar, the proof
 * within its bound, the operation; its masked result holding no member a rendering gives, its rows objects, at most a search's; a rendering
 * of the edge's shape for them (isClearRendering); the answer's handles, within a computation's bound, each of its result's kind and size.
 */
export function readReplyRender(body: unknown): ReplyRenderCall | HistoryRenderCall | ToolRenderCall {
    const op = body !== null && typeof body === 'object' ? (body as Readonly<Record<string, unknown>>).operationId : undefined;
    const tool = OPENED_TOOL_NAMES.find((name) => toolRenders(name) && toolOperationId(name) === op);
    if (tool !== undefined) return toolRenderedOf(body, tool);
    return op === HISTORY_RENDERED ? historyRenderedOf(body) : renderedOf(body, false).call;
}

/** Each handle of a member's, once, of a result's kind and a size within a computation's bound, of the kind and size its rendering hands. */
function handlesOf(list: unknown, cited: SearchAnswerMember, results: ReadonlyArray<{ readonly handle: string; readonly kind: ResultKind; readonly of: number }>) {
    const handles = listOf(list).map((item) => {
        const h = exactly(item, ['handle', 'kind', 'of']);
        if (typeof h.handle !== 'string' || !RESULT_TAG.test(h.handle) || !(RESULT_KINDS as readonly unknown[]).includes(h.kind) || countOf(h.of) > COMPUTE_MOST_VALUES) malformed();
        return { handle: h.handle as string, kind: h.kind as ResultKind, of: h.of as number };
    });
    const sealed = new Map(results.map((r) => [r.handle, r]));
    if (new Set(handles.map((h) => h.handle)).size !== handles.length || handles.some((h) => {
        const result = sealed.get(h.handle);
        return !cited.handles.includes(h.handle) || (result !== undefined && (result.kind !== h.kind || result.of !== h.of));
    })) malformed();
    return handles;
}

/**
 * A history's page's rendering: its envelope and its context, a reply key of the anchor's grammar, the proof within its bound; its masked
 * page holding no member a rendering gives, PAGE_MOST messages at the most, each an object of a text, its member a masked answer's or a
 * released one's; a rendering of a history's shape for them (isHistoryRendering), each answer's handles its member's, of its results'.
 */
function historyRenderedOf(body: unknown): HistoryRenderCall {
    const call = exactly(body, ['envelope', 'context', 'replyKey', 'proof', 'operationId', 'result', 'rendering']);
    const proof = textOf(call.proof);
    const replyKey = ecPublicKey(call.replyKey);
    if (proof === '' || proof.length > MOST_PROOF_CHARACTERS || replyKey === null) malformed();
    const result = textOf(call.result);
    let read: unknown;
    try {
        read = JSON.parse(result);
    } catch {
        malformed();
    }
    const shaped = objectOf(read);
    const data = listOf(shaped.data);
    if (data.length > PAGE_MOST || holdsRendered(shaped)) malformed();
    const messages = data.map((item): HistoryMessage & { readonly cited: SearchAnswerMember | null; readonly released: boolean } => {
        const message = objectOf(item);
        const { answer } = message;
        if (typeof message.text !== 'string') malformed();
        if (answer === undefined) return { text: message.text as string, cited: null, released: false };
        if (isReleasedAnswerMember(answer)) return { text: message.text as string, answer, cited: releasedCited(answer), released: true };
        if (!isSearchAnswerMember(answer)) malformed();
        return { text: message.text as string, answer: answer as SearchAnswerMember, cited: answer as SearchAnswerMember, released: false };
    });
    const { rendering } = call;
    if (!isHistoryRendering(rendering, messages)) return malformed();
    // Each answer's handles of its own member, of the kind and size of the result its rendering hands for it: refused before any value opens.
    rendering.messages.forEach((item, at) => {
        if ('answer' in item) handlesOf(item.handles, messages[at]!.cited!, item.answer.results);
    });
    return {
        envelope: textOf(call.envelope), context: questionContextOf(call.context), replyKey: replyKey!.jwk, proof, operationId: HISTORY_RENDERED, result, rendering,
        read: { data: messages.map(({ text, answer }) => ({ text, ...(answer === undefined ? {} : { answer }) })) },
    };
}

/**
 * An opened tool's reply's rendering: its envelope and its context, the operation the tool's own; a reply key of the anchor's grammar, the
 * proof within its bound; its masked reply holding no member a rendering gives and a tag at the least, which alone asks a rendering; a
 * rendering of a tool's shape for its tags (isToolRendering).
 */
function toolRenderedOf(body: unknown, tool: OpenedToolName): ToolRenderCall {
    const call = exactly(body, ['envelope', 'context', 'replyKey', 'proof', 'operationId', 'result', 'rendering']);
    const proof = textOf(call.proof);
    const replyKey = ecPublicKey(call.replyKey);
    const context = questionContextOf(call.context);
    if (proof === '' || proof.length > MOST_PROOF_CHARACTERS || replyKey === null || context.operation !== tool) malformed();
    const result = textOf(call.result);
    let read: unknown;
    try {
        read = JSON.parse(result);
    } catch {
        malformed();
    }
    const shaped = objectOf(read);
    const tags = toolTagsIn(shaped.data);
    const { rendering } = call;
    if (tags.length === 0 || holdsRendered(shaped) || !isToolRendering(rendering, tags)) return malformed();
    return { envelope: textOf(call.envelope), context: { ...context, operation: tool }, tool, replyKey: replyKey!.jwk, proof, operationId: toolOperationId(tool), result, tags, rendering };
}

/**
 * A rendering's body as readReplyRender reads it, its answer a masked member; or, of a release's reply (`released`), of a turn asked again
 * whose answer was released, or of a released turn's reply rendered again after its write, the released member, its rendering cited by
 * each candidate row and its handles among the candidates'.
 */
function renderedOf(body: unknown, released: boolean): { readonly call: ReplyRenderCall; readonly member: unknown } {
    // A turn asked again is rendered under its envelope, a turn's reply alone: its continuation's life was its first send's.
    const enveloped = body !== null && typeof body === 'object' && Object.hasOwn(body, 'envelope');
    const call = exactly(body, [...(enveloped ? ['envelope', 'context'] : ['continuation']), 'replyKey', 'proof', 'operationId', 'result', 'rendering'],
        ['handles', ...(released ? [] : ['kept'])]);
    const continuation = enveloped ? null : textOf(call.continuation);
    // Where its answer was released, the answer its thread kept, beside what it is bound to (isKeptReleased), its blob base64url.
    const kept = call.kept === undefined ? undefined : (() => {
        if (!isKeptReleased(call.kept) || decodeBase64url(call.kept.blob) === null) malformed();
        return call.kept as KeptReleased;
    })();
    const bound = continuation === null ? { envelope: textOf(call.envelope), context: questionContextOf(call.context), ...(kept === undefined ? {} : { kept }) }
        : { continuation, ...(kept === undefined ? {} : { kept }) };
    const ofRelease = released || kept !== undefined;
    const proof = textOf(call.proof);
    const replyKey = ecPublicKey(call.replyKey);
    const operationId = RENDERED_OPERATIONS.find((op) => op === call.operationId);
    // What a thread kept, a turn's alone: its released answer opened again, asked again or once its write decided what its reply says.
    if ((continuation === null ? operationId !== 'sendMessage' : !CONTINUATION_FORM.test(continuation)) || proof === '' || proof.length > MOST_PROOF_CHARACTERS
        || replyKey === null || operationId === undefined || (kept !== undefined && operationId !== 'sendMessage')) malformed();
    const result = textOf(call.result);
    let read: unknown;
    try {
        read = JSON.parse(result);
    } catch {
        malformed();
    }
    const shaped = objectOf(read);
    const data = listOf(shaped.data);
    if (data.length > SEARCH_MOST_ROWS || !data.every((row) => row !== null && typeof row === 'object' && !Array.isArray(row)) || holdsRendered(shaped)) malformed();
    if (ofRelease ? !isReleasedAnswerMember(shaped.answer) : shaped.answer !== undefined && !isSearchAnswerMember(shaped.answer)) malformed();
    const answer = ofRelease ? undefined : shaped.answer as RenderedResult['answer'];
    // What the rendering is cited by: the masked answer's rows, handles and text; a released answer's candidates, its tags its text.
    const candidates = ofRelease ? (shaped.answer as ReleasedAnswerMember).released : undefined;
    const cited = candidates === undefined ? answer : releasedCited(shaped.answer as ReleasedAnswerMember);
    const { rendering } = call;
    if (!isClearRendering(rendering, data as ReadonlyArray<Readonly<Record<string, unknown>>>, cited)) return malformed();
    // An answer's handles, each its member's once, of a result's kind and a size within a computation's bound: none for rows.
    const handles = call.handles === undefined ? [] : listOf(call.handles).map((item) => {
        const h = exactly(item, ['handle', 'kind', 'of']);
        if (typeof h.handle !== 'string' || !RESULT_TAG.test(h.handle) || !(RESULT_KINDS as readonly unknown[]).includes(h.kind) || countOf(h.of) > COMPUTE_MOST_VALUES) malformed();
        return { handle: h.handle as string, kind: h.kind as ResultKind, of: h.of as number };
    });
    // Each of the kind and size of the sealed result the rendering hands for it, which its context binds: one named otherwise is refused
    // before any value opens, whatever its result.
    const sealed = new Map((rendering.answer?.results ?? []).map((r) => [r.handle, r]));
    const unlike = (h: { readonly handle: string; readonly kind: ResultKind; readonly of: number }) => {
        const result = sealed.get(h.handle);
        return result !== undefined && (result.kind !== h.kind || result.of !== h.of);
    };
    if ((cited === undefined) !== (call.handles === undefined) || new Set(handles.map((h) => h.handle)).size !== handles.length
        || handles.some((h) => !cited!.handles.includes(h.handle) || unlike(h))) malformed();
    return {
        call: {
            ...bound, replyKey: replyKey!.jwk, proof, operationId: operationId!, result, rendering, handles,
            read: { data: data as RenderedResult['data'], ...(answer === undefined ? {} : { answer }), ...(kept === undefined ? {} : { released: shaped.answer as ReleasedAnswerMember }) },
        },
        member: shaped.answer,
    };
}

/** The members an erasure's identity has whatever its canonical comes in: what the registry holds of it. */
const REGISTERED = ['id', 'type', 'commitment'];

/** Those members read, each in its grammar: an id, a type of Tier 1 or 2, a commitment. */
function registeredOf(identity: Json): Pick<ErasureIdentityCall, 'id' | 'type' | 'commitment'> {
    const id = textOf(identity.id);
    const commitment = textOf(identity.commitment);
    if (!ID.test(id) || !TIER12_TYPES.includes(identity.type as Tier12Type) || !COMMITMENT.test(commitment)) malformed();
    return { id, type: identity.type as Tier12Type, commitment };
}

/** An identity with its value in a Space, exactly its six members: the Space, its value as text and its wraps beside what the registry holds. */
function valueIdentityOf(item: unknown): ErasureValueCall {
    const identity = exactly(item, [...REGISTERED, 'space', 'value', 'wraps']);
    return { ...registeredOf(identity), space: scopeOf(identity.space), value: textOf(identity.value), wraps: listOf(identity.wraps).map(wrapOf) };
}

/** An identity of hers: one with its value, or exactly what the registry holds and, as text, its canonical as a purge kept it; never both. */
function herIdentityOf(item: unknown): ErasureIdentityCall {
    if (!Object.hasOwn(objectOf(item), 'kept')) return valueIdentityOf(item);
    const identity = exactly(item, [...REGISTERED, 'kept']);
    return { ...registeredOf(identity), kept: textOf(identity.kept) };
}

/**
 * A confirmation's members and a keeping's: the workspace and the roots, and the identities, MAX_ERASURE_IDENTITIES at the most, each with its value or
 * its kept canonical; each id once, as the registry holds one row of it, so that no two lists of an answer share a padding key; what the bytes of a
 * value or of a kept canonical are is the call's to read.
 */
function confirmationOf(call: Json) {
    const identities = listOf(call.identities);
    if (identities.length > MAX_ERASURE_IDENTITIES) malformed();
    const read = { workspace: scopeOf(call.workspace), roots: listOf(call.roots).map(wrapOf), identities: identities.map(herIdentityOf) };
    if (new Set(read.identities.map((identity) => identity.id)).size !== read.identities.length) malformed();
    return read;
}

/** A confirmation's body: her identities, each with its value or its kept canonical. */
export function readErasureHandles(body: unknown): ErasureHandlesCall {
    return confirmationOf(exactly(body, ['workspace', 'roots', 'identities']));
}

/** An erasure's operation as its body names it (ERASURE_OPERATION), and a part's place among its parts, or how many parts from 1 it sent: none past STEP_PARTS_MOST. */
const operationOf = (value: unknown): string => (ERASURE_OPERATION.test(textOf(value)) ? textOf(value) : malformed());
const partOf = (value: unknown, least: number): number => (Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= STEP_PARTS_MOST ? value as number : malformed());

/**
 * A keeping's part: its operation and its place; part 0 the names, each with its value or its kept canonical, and the roots, no key nor text; a part from 1 the keys
 * of the project's texts, each a name's or a piece's, each once, and the texts its administrators wrote, each a text, as many as the body's bound holds, no root nor name.
 */
export function readErasureKeepPart(body: unknown): ErasureKeepPartCall {
    const call = exactly(body, ['workspace', 'operation', 'part', 'roots', 'identities', 'keys', 'texts']);
    const keys = listOf(call.keys).map(textOf);
    if (!keys.every((key) => ERASURE_KEY.test(key) || PIECE_KEY.test(key)) || new Set(keys).size !== keys.length) malformed();
    const part = { ...confirmationOf(call), operation: operationOf(call.operation), part: partOf(call.part, 0), keys, texts: listOf(call.texts).map(textOf) };
    if (part.part === 0 ? part.keys.length + part.texts.length > 0 : part.roots.length + part.identities.length > 0) malformed();
    return part;
}

/** A keeping's last call: its workspace, its operation, and how many parts from 1 it sent. */
export function readErasureKeep(body: unknown): ErasureKeepCall {
    const call = exactly(body, ['workspace', 'operation', 'parts']);
    return { workspace: scopeOf(call.workspace), operation: operationOf(call.operation), parts: partOf(call.parts, 0) };
}

/**
 * A rewrite's body: the workspace, the roots, her erasure keys, 1 to NAME_ERASURE_KEYS for each of her names, 1 to MAX_ERASURE_IDENTITIES, of their grammar, each once, the other names'
 * keys of that grammar, each once and none of hers, whether the texts are unkeyed, and they, each with what stands beside it, or, none of either, a reading's operation
 * and how many parts from 1 it sent; how long a text may be is the call's to read, content_too_long.
 */
export function readErasureRewrite(body: unknown): ErasureRewriteCall {
    const call = exactly(body, ['workspace', 'roots', 'erasureKeys', 'names', 'others', 'unkeyed', 'texts', 'staged']);
    const erasureKeys = listOf(call.erasureKeys).map(textOf);
    const names = Number.isSafeInteger(call.names) && (call.names as number) >= 1 && (call.names as number) <= MAX_ERASURE_IDENTITIES ? call.names as number : malformed();
    if (erasureKeys.length < names || erasureKeys.length > NAME_ERASURE_KEYS * names || !erasureKeys.every((key) => ERASURE_KEY.test(key))
        || new Set(erasureKeys).size !== erasureKeys.length) malformed();
    const others = listOf(call.others).map(textOf);
    if (!others.every((key) => ERASURE_KEY.test(key) && !erasureKeys.includes(key)) || new Set(others).size !== others.length) malformed();
    const unkeyed = typeof call.unkeyed === 'boolean' ? call.unkeyed : malformed();
    const texts = listOf(call.texts).map(placeOf);
    let staged: ErasureRewriteCall['staged'] = null;
    if (call.staged !== null) {
        const named = exactly(call.staged, ['operation', 'parts']);
        staged = { operation: operationOf(named.operation), parts: partOf(named.parts, 0) };
        if (texts.length + others.length > 0) malformed();
    }
    return { workspace: scopeOf(call.workspace), roots: listOf(call.roots).map(wrapOf), erasureKeys, names, others, unkeyed, texts, staged };
}

/** A text in its place: exactly what stands before it, it, and what stands after it, each a text. */
function placeOf(item: unknown): TextInPlace {
    const place = exactly(item, ['before', 'text', 'after']);
    return { before: textOf(place.before), text: textOf(place.text), after: textOf(place.after) };
}

/**
 * A reading of the other names' part: its operation and its place; part 0 the roots and the texts, each with what stands beside it, no key; a part from 1 some of the
 * project's names' keys of their grammar, each once, no root nor text.
 */
export function readErasureOthers(body: unknown): ErasureOthersCall {
    const call = exactly(body, ['workspace', 'operation', 'part', 'roots', 'texts', 'keys']);
    const keys = listOf(call.keys).map(textOf);
    if (!keys.every((key) => ERASURE_KEY.test(key)) || new Set(keys).size !== keys.length) malformed();
    const part = { workspace: scopeOf(call.workspace), operation: operationOf(call.operation), part: partOf(call.part, 0), roots: listOf(call.roots).map(wrapOf), keys,
        texts: listOf(call.texts).map(placeOf) };
    if (part.part === 0 ? part.keys.length > 0 : part.roots.length + part.texts.length > 0) malformed();
    return part;
}

/** A forgetting's body: its workspace in its grammar, and no other member. */
export function readErasureForget(body: unknown): ErasureForgetCall {
    return { workspace: scopeOf(exactly(body, ['workspace']).workspace) };
}

/** A mint's body: its workspace a text and its Space a text or null; their grammars are the call's own refusal (calls/keyMint.ts). */
export function readKeyMint(body: unknown): KeyMintCall {
    const call = exactly(body, ['workspace', 'space']);
    return { workspace: textOf(call.workspace), space: call.space === null ? null : textOf(call.space) };
}

/** A read's context, a question's or a tool's: an ingest's members, the subject, and the policy its request's first statement read, its locale beside it. */
function questionContextOf(value: unknown): QuestionMaskCall['context'] {
    const read = contextOf(value, ['policy']);
    const context = value as Json;
    const { locale, ...policy } = exactly(context.policy, ['locale', 'forbidden', 'released', 'key', 'app', 'host']);
    return { ...read, subject: textOf(context.subject), policy: locale === 'en' && isExitPolicy(policy) ? policy : malformed() };
}

/**
 * The project's clear vocabulary as the core hands it: entries and ids of gbtag's grammar, each once in its list, within their counts' bounds.
 * Each of one length, the counts bound its bytes too (gbtag's vocabularyBytes). Anything else is the core's defect, a MalformedCall.
 */
export function vocabularyOfCall(value: unknown): QuestionVocabulary {
    const summary = exactly(value, ['entries', 'keys', 'ids']);
    const setOf = (list: unknown, most: number, isOne: (item: unknown) => item is string): ReadonlySet<string> => {
        const items = listOf(list);
        if (items.length > most) malformed();
        const set = new Set<string>();
        for (const item of items) set.add(isOne(item) ? item : malformed());
        return set.size === items.length ? set : malformed();
    };
    const entries = setOf(summary.entries, VOCABULARY_MOST_ENTRIES, isVocabularyEntry);
    return { entries, keys: setOf(summary.keys, vocabularyKeysRoom(entries.size), isVocabularyEntry), ids: setOf(summary.ids, VOCABULARY_MOST_IDS, isVocabularyId) };
}

/** A question's body: an ingest's envelope, proof and context, the roots, the registry read and its generation, the masking profile and the vocabulary. */
export function readQuestionMask(body: unknown): QuestionMaskCall {
    const call = exactly(body, ['envelope', 'proof', 'context', 'roots', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'vocabulary'], []);
    return {
        envelope: textOf(call.envelope),
        proof: textOf(call.proof),
        context: questionContextOf(call.context),
        roots: listOf(call.roots).map(wrapOf),
        knownIdentities: knownOf(call.knownIdentities),
        vetoes: vetoesOf(call.vetoes),
        registryGeneration: countOf(call.registryGeneration),
        profile: profileOfCall(call.profile),
        vocabulary: vocabularyOfCall(call.vocabulary),
    };
}

/** A turn's body: a question's, and the wraps of its Space's current epoch the write is sealed under. */
export function readTurnMask(body: unknown): TurnMaskCall {
    const call = exactly(body, ['envelope', 'proof', 'context', 'roots', 'epochKeys', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'vocabulary', 'anchors'], ['publish', 'shownIdentities']);
    // Its conversation's anchors: at most its last messages' pairs, each a pair's key and a person's id, each pair once.
    const anchors = listOf(call.anchors).map((item) => {
        const a = exactly(item, ['key', 'id']);
        if (typeof a.key !== 'string' || !/^ml1_[0-9a-f]{64}$/.test(a.key) || typeof a.id !== 'string' || !/^[0-9a-f]{16}$/.test(a.id)) malformed();
        return { key: a.key as string, id: a.id as string };
    });
    if (anchors.length > MAX_CONVERSATION_ANCHORS || new Set(anchors.map((a) => `${a.key}:${a.id}`)).size !== anchors.length) malformed();
    // The fact its gesture names, as its write holds it: its id of the reserved form, its namespace, its masked text, its dictionary's pieces.
    const publish = call.publish === undefined ? undefined : (() => {
        const p = exactly(call.publish, ['memoryId', 'namespace', 'text', 'dictionary']);
        const [memoryId, namespace, text] = [textOf(p.memoryId), textOf(p.namespace), textOf(p.text)];
        if (!RESERVED_MEMORY_ID.test(memoryId) || !/^[0-9a-f]{16}$/.test(namespace)) malformed();
        return { memoryId, namespace, text, dictionary: listOf(p.dictionary).map(textOf) };
    })();
    return {
        anchors, ...(publish === undefined ? {} : { publish }),
        envelope: textOf(call.envelope),
        proof: textOf(call.proof),
        context: questionContextOf(call.context),
        roots: listOf(call.roots).map(wrapOf),
        epochKeys: listOf(call.epochKeys).map(wrapOf),
        knownIdentities: knownOf(call.knownIdentities),
        ...(call.shownIdentities === undefined ? {} : { shownIdentities: knownOf(call.shownIdentities) }),
        vetoes: vetoesOf(call.vetoes),
        registryGeneration: countOf(call.registryGeneration),
        profile: profileOfCall(call.profile),
        vocabulary: vocabularyOfCall(call.vocabulary),
    };
}

/** The catalog's names as the core read them: each type's name of its form once, with its fields' names, each of their form once. */
function catalogOf(value: unknown): ReadonlyMap<string, ReadonlySet<string>> {
    const catalog = new Map<string, ReadonlySet<string>>();
    for (const item of listOf(value)) {
        const named = exactly(item, ['type', 'fields']);
        const type = textOf(named.type);
        const fields = listOf(named.fields).map(textOf);
        if (!TYPE_NAME.test(type) || catalog.has(type) || !fields.every((field) => FIELD_NAME.test(field)) || new Set(fields).size !== fields.length) malformed();
        catalog.set(type, new Set(fields));
    }
    return catalog;
}

/**
 * An opened tool's body: a question's, its context's operation an opened tool's name, its vocabulary none where the tool's entry masks
 * nothing and present where it may mask, its catalog present where its call names the catalog and none elsewhere: anything else is the
 * core's defect.
 */
export function readToolMask(body: unknown): ToolMaskCall {
    const call = exactly(body, ['envelope', 'proof', 'context', 'roots', 'knownIdentities', 'vetoes', 'registryGeneration', 'profile', 'vocabulary', 'catalog'], []);
    const context = questionContextOf(call.context);
    const tool = (OPENED_TOOL_NAMES as readonly string[]).includes(context.operation) ? context.operation as OpenedToolName : malformed();
    if ((call.vocabulary === null) === toolMasks(tool) || (call.catalog === null) === toolReadsCatalog(tool)) malformed();
    return {
        envelope: textOf(call.envelope),
        proof: textOf(call.proof),
        context: { ...context, operation: tool },
        roots: listOf(call.roots).map(wrapOf),
        knownIdentities: knownOf(call.knownIdentities),
        vetoes: vetoesOf(call.vetoes),
        registryGeneration: countOf(call.registryGeneration),
        profile: profileOfCall(call.profile),
        vocabulary: call.vocabulary === null ? null : vocabularyOfCall(call.vocabulary),
        catalog: call.catalog === null ? null : catalogOf(call.catalog),
    };
}

const HEX64 = /^[0-9a-f]{64}$/;
const NAMESPACE = /^[0-9a-f]{16}$/;
const idOf = (value: unknown): string => (typeof value === 'string' && ID.test(value) ? value : malformed());
const pairOf = (value: unknown): readonly [string, string] => {
    const pair = listOf(value);
    if (pair.length !== 2) malformed();
    const [a, b] = [idOf(pair[0]), idOf(pair[1])];
    return a < b ? [a, b] : malformed();
};
const rowsOf = (value: unknown): readonly SealedRow[] => {
    const rows = listOf(value).map((item) => {
        const row = exactly(item, ['key', 'sealed']);
        const key = textOf(row.key);
        return HEX64.test(key) ? { key, sealed: textOf(row.sealed) } : malformed();
    });
    return new Set(rows.map((r) => r.key)).size === rows.length ? rows : malformed();
};
const inputsOf = (value: unknown): readonly StepInput[] => listOf(value).map((item) => {
    const input = exactly(item, ['kind', 'a', 'b', 'version', 'type', 'unmerge']);
    const [a, b] = pairOf([input.a, input.b]);
    if (input.kind !== 'veto' && input.kind !== 'link') malformed();
    if (!Number.isSafeInteger(input.version) || (input.version as number) < 1) malformed();
    const type = input.type === null ? null : textOf(input.type);
    if ((input.kind === 'veto' && type !== null) || typeof input.unmerge !== 'boolean' || (input.kind === 'link' && input.unmerge)) malformed();
    return { kind: input.kind as StepInput['kind'], a, b, version: input.version as number, type, unmerge: input.unmerge as boolean };
});
const typesOf = (value: unknown): ReadonlyArray<{ readonly id: string; readonly type: string }> => listOf(value).map((item) => {
    const t = exactly(item, ['id', 'type']);
    if (!TIER12_TYPES.includes(t.type as Tier12Type)) malformed();
    return { id: idOf(t.id), type: t.type as string };
});

/** The longest a slice's budget may be: the longest a timer waits. */
const STEP_BUDGET_MOST_MS = 2 ** 31 - 1;

/** A slice's lease, which names its parts: the UUID its runner holds. */
const SLICE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The most parts a slice's call names: its inputs past what the masker holds (STEP_INPUTS_MOST_BYTES) are never sent. */
const STEP_PARTS_MOST = 1 << 16;

/** Name identities as a slice and an operation carry them: each its id, a name's type, its Space, its value and that value's wraps. */
const nameIdentitiesOf = (list: unknown): IdentityStepCall['identities'] => listOf(list).map((item) => {
    const i = exactly(item, ['id', 'type', 'space', 'value', 'wraps']);
    if (!NAME_TYPES.includes(i.type as NameType)) malformed();
    return { id: idOf(i.id), type: i.type as string, space: scopeOf(i.space), value: textOf(i.value), wraps: listOf(i.wraps).map(wrapOf) };
});

/** A slice's lists, as its call and each of its parts carry them, each item read as the step reads it. */
function stepListsOf(call: Json): Pick<IdentityStepCall, typeof STEP_LISTS[number]> {
    return {
        documents: listOf(call.documents).map((item) => {
            const d = exactly(item, ['id', 'version']);
            const id = textOf(d.id);
            if (!DOCUMENT_ID.test(id)) malformed();
            return { id, version: countOf(d.version) };
        }),
        writes: listOf(call.writes).map((item) => {
            const w = exactly(item, ['namespace', 'space', 'family', 'epoch', 'wraps', 'dictionary']);
            const namespace = textOf(w.namespace);
            const family = textOf(w.family);
            if (!NAMESPACE.test(namespace) || !FAMILY.test(family)) malformed();
            return { namespace, space: scopeOf(w.space), family, epoch: epochOf(w.epoch) ?? malformed(), wraps: listOf(w.wraps).map(wrapOf), dictionary: listOf(w.dictionary).map(textOf) };
        }),
        passages: listOf(call.passages).map((item) => {
            const p = exactly(item, ['document', 'version', 'page', 'ordinal', 'namespace', 'text']);
            const document = textOf(p.document);
            const namespace = textOf(p.namespace);
            if (!DOCUMENT_ID.test(document) || !NAMESPACE.test(namespace)) malformed();
            return { document, version: countOf(p.version), page: countOf(p.page), ordinal: countOf(p.ordinal), namespace, text: textOf(p.text) };
        }),
        identities: nameIdentitiesOf(call.identities),
        types: typesOf(call.types),
        inputs: inputsOf(call.inputs),
        keys: rowsOf(call.keys), judgments: rowsOf(call.judgments), proposals: rowsOf(call.proposals),
    };
}

/**
 * A slice's body: the workspace and its roots, the model's budget, the generation it publishes, the documents present and of them their
 * writes, passages and name identities, the types the inputs name, the inputs, the archives' rows, and its lease with the parts sent
 * before it; each blob's bytes the call's to read.
 */
export function readIdentityStep(body: unknown): IdentityStepCall {
    const call = exactly(body, ['workspace', 'roots', 'budgetMs', 'generation', ...STEP_LISTS, 'staged']);
    if (!Number.isSafeInteger(call.budgetMs) || (call.budgetMs as number) < 1 || (call.budgetMs as number) > STEP_BUDGET_MOST_MS) malformed();
    if (!Number.isSafeInteger(call.generation) || (call.generation as number) < 1) malformed();
    const named = exactly(call.staged, ['slice', 'parts']);
    const slice = textOf(named.slice);
    if (!SLICE.test(slice) || !Number.isSafeInteger(named.parts) || (named.parts as number) < 0 || (named.parts as number) > STEP_PARTS_MOST) malformed();
    return { workspace: scopeOf(call.workspace), roots: listOf(call.roots).map(wrapOf), budgetMs: call.budgetMs as number, generation: call.generation as number,
        ...stepListsOf(call), staged: { slice, parts: named.parts as number } };
}

/** A part of a slice's inputs: its workspace, its slice's lease and its place, and some of each list's items; a part 0, the lease's registration, none. */
export function readIdentityStage(body: unknown): IdentityStageCall {
    const call = exactly(body, ['workspace', 'slice', 'part', ...STEP_LISTS]);
    const slice = textOf(call.slice);
    if (!SLICE.test(slice) || !Number.isSafeInteger(call.part) || (call.part as number) < 0 || (call.part as number) > STEP_PARTS_MOST) malformed();
    const part = { workspace: scopeOf(call.workspace), slice, part: call.part as number, ...stepListsOf(call) };
    if (part.part === 0 && STEP_LISTS.some((name) => part[name].length > 0)) malformed();
    return part;
}

/**
 * An operation's body: the workspace and its roots, the generation's state or none, the types, the inputs, the version, the operation, the
 * name identities with their values, and the lease and the parts some of them were sent in before it, or none.
 */
export function readIdentityClasses(body: unknown): IdentityClassesCall & { readonly staged: { readonly slice: string; readonly parts: number } | null } {
    const call = exactly(body, ['workspace', 'roots', 'state', 'types', 'inputs', 'version', 'operation', 'identities', 'staged']);
    let staged: { readonly slice: string; readonly parts: number } | null = null;
    if (call.staged !== null) {
        const named = exactly(call.staged, ['slice', 'parts']);
        const slice = textOf(named.slice);
        if (!SLICE.test(slice) || !Number.isSafeInteger(named.parts) || (named.parts as number) < 1 || (named.parts as number) > STEP_PARTS_MOST) malformed();
        staged = { slice, parts: named.parts as number };
    }
    const op = objectOf(call.operation);
    let operation: ClassesOperation;
    if (op.kind === 'link') {
        const link = exactly(op, ['kind', 'pair', 'type']);
        operation = { kind: 'link', pair: pairOf(link.pair), type: link.type === null ? null : TIER12_TYPES.includes(link.type as Tier12Type) ? link.type as string : malformed() };
    } else if (op.kind === 'veto') {
        operation = { kind: 'veto', pair: pairOf(exactly(op, ['kind', 'pair']).pair) };
    } else if (op.kind === 'unmerge') {
        const members = listOf(exactly(op, ['kind', 'members']).members).map(idOf);
        if (members.length === 0 || new Set(members).size !== members.length) malformed();
        operation = { kind: 'unmerge', members };
    } else if (op.kind === 'removal') {
        const { unmerge } = exactly(op, ['kind', 'unmerge']);
        if (!Number.isSafeInteger(unmerge) || (unmerge as number) < 1) malformed();
        operation = { kind: 'removal', unmerge: unmerge as number };
    } else if (op.kind === 'erasure') {
        const identities = listOf(exactly(op, ['kind', 'identities']).identities).map(idOf);
        if (identities.length > MAX_ERASURE_IDENTITIES) malformed();
        operation = { kind: 'erasure', identities };
    } else {
        return malformed();
    }
    if (!Number.isSafeInteger(call.version) || (call.version as number) < 1) malformed();
    return {
        workspace: scopeOf(call.workspace), roots: listOf(call.roots).map(wrapOf), state: call.state === null ? null : textOf(call.state),
        types: typesOf(call.types), inputs: inputsOf(call.inputs), version: call.version as number, operation, identities: nameIdentitiesOf(call.identities), staged,
    };
}

/** An erasure's candidates the step read: the workspace and its roots, her class's identities, and one state or two, each sealed. */
export function readIdentityUnlinked(body: unknown): IdentityUnlinkedCall {
    const call = exactly(body, ['workspace', 'roots', 'identities', 'states']);
    const identities = listOf(call.identities).map(idOf);
    const states = listOf(call.states).map(textOf);
    if (identities.length === 0 || identities.length > MAX_ERASURE_IDENTITIES || new Set(identities).size !== identities.length
        || states.length === 0 || states.length > 2) malformed();
    return { workspace: scopeOf(call.workspace), roots: listOf(call.roots).map(wrapOf), identities, states };
}

/** A key's thumbprint, the SHA-256 of its JWK in base64url. */
const THUMBPRINT = /^[A-Za-z0-9_-]{43}$/;

/**
 * A list's page to render: the workspace, the request's proof within its bound, its body's bytes within the core's bound and the thumbprint
 * the core verified the proof with; the masked page, holding no member a rendering gives, each identity of it an id, a type of a tag and its
 * slots; for each identity, one namespace a slot; the material as a rendering of no row carries it (packages/masker-wire, isClearRendering).
 */
export function readIdentityList(body: unknown): IdentityListCall {
    const call = exactly(body, ['workspace', 'proof', 'body', 'clientKey', 'result', 'forms', 'rendering', 'pairs']);
    const proof = textOf(call.proof);
    const bytes = decodeBase64url(textOf(call.body));
    const clientKey = textOf(call.clientKey);
    if (proof === '' || proof.length > MOST_PROOF_CHARACTERS || bytes === null || bytes.length === 0 || bytes.length > LIST_BODY_MOST_BYTES || !THUMBPRINT.test(clientKey)) malformed();
    const result = textOf(call.result);
    let read: unknown;
    try {
        read = JSON.parse(result);
    } catch {
        malformed();
    }
    const shaped = objectOf(read);
    if (holdsRendered(shaped)) malformed();
    const page = listOf(shaped.data).map((item) => {
        const listed = objectOf(item);
        const id = textOf(listed.identity);
        const type = textOf(listed.type);
        if (!ID.test(id) || !(TIER12_TYPES as readonly string[]).includes(type)) malformed();
        return { id, type: type as Tier12Type, forms: countOf(listed.forms) };
    });
    const forms = listOf(call.forms).map((list) => listOf(list).map((namespace) => (typeof namespace === 'string' && ID.test(namespace) ? namespace : malformed())));
    if (forms.length !== page.length || forms.some((list, i) => list.length !== page[i]!.forms) || !isClearRendering(call.rendering, [], undefined)) malformed();
    const pairs = pairsOf(call.pairs);
    if (countOf(shaped.pairs) !== (pairs?.count ?? 0)) malformed();
    return { workspace: scopeOf(call.workspace), proof, body: bytes!, clientKey, result, page, forms, rendering: call.rendering as IdentityListCall['rendering'], pairs };
}

/** Two ids of a pair, the smaller first: what a list's inputs and first writings name. */
const idPairOf = (value: unknown, ordered: boolean): readonly [string, string] => {
    const [a, b] = listOf(value);
    if (typeof a !== 'string' || typeof b !== 'string' || !ID.test(a) || !ID.test(b) || listOf(value).length !== 2 || (ordered && !(a < b))) malformed();
    return [a as string, b as string];
};

/** A list's pairs' material: none, or how many from 1 to a page's, the sealed state, its roots, the inputs' pairs in order, a name's first writing once. */
function pairsOf(value: unknown): IdentityListCall['pairs'] {
    if (value === null) return null;
    const pairs = exactly(value, ['count', 'state', 'roots', 'inputs', 'firsts']);
    const count = countOf(pairs.count);
    const firsts = listOf(pairs.firsts).map((item) => idPairOf(item, false));
    if (count === 0 || count > LIST_PAIRS_MOST || new Set(firsts.map(([id]) => id)).size !== firsts.length) malformed();
    return { count, state: textOf(pairs.state), roots: listOf(pairs.roots).map(wrapOf), inputs: listOf(pairs.inputs).map((item) => idPairOf(item, true)), firsts: new Map(firsts) };
}

/** The judge's runtime asked: a body of no member. */
export function readIdentityRuntime(body: unknown): void {
    exactly(body, []);
}

/** An erasure's rows to find: the workspace and its roots, her identities, the passages and writes it touched, and the archives' rows. */
export function readIdentityArchives(body: unknown): IdentityArchivesCall {
    const call = exactly(body, ['workspace', 'roots', 'identities', 'passages', 'writes', 'keys', 'judgments', 'proposals']);
    const identities = listOf(call.identities).map(idOf);
    if (identities.length > MAX_ERASURE_IDENTITIES) malformed();
    return {
        workspace: scopeOf(call.workspace), roots: listOf(call.roots).map(wrapOf), identities,
        passages: listOf(call.passages).map((item) => {
            const p = exactly(item, ['document', 'ordinal']);
            const document = textOf(p.document);
            return DOCUMENT_ID.test(document) ? { document, ordinal: countOf(p.ordinal) } : malformed();
        }),
        writes: listOf(call.writes).map((w) => (typeof w === 'string' && NAMESPACE.test(w) ? w : malformed())),
        keys: rowsOf(call.keys), judgments: rowsOf(call.judgments), proposals: rowsOf(call.proposals),
    };
}
