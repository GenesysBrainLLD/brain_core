// The call completion, both ways: a prompt the core composed of masked text for a search's answer -- the direct answer's, or a step of its
// agent's, each held to its strict schema --, which the masker sends to the chat model and whose answer it masks before the core reads a
// word of it, every call carrying the request's binding, its bounded source and the registry's known identities. What comes back holds no
// data of the user in clear: an answer's text masked as its source was, its rows held to their forms, where it says it comes from; a tool's
// call masked member by member (tools.ts); or what the model wrote of no such form, by kind alone; what the model knows as it wrote it.
// Where the request marks names, a step may ask its last answer with them shown (`answer_with_values`), which the release's calls answer
// (index.ts, ReleaseRequest), never a completion. A chat's turn offers its model the remember tool as members of its answer: each fact
// masked as its speaker's write, naming the memory it replaces by the id its turn showed it by, a row's document or a fact's id as its
// thread lists it kept (SHOWN_ID, isShownReplacement); a memory's write names one by its document alone (DOCUMENT_ID, isReplaces). Its
// failures are the masker's refusals (index.ts, MASKER_REFUSALS), its own refusal told apart from a configuration or a stop.

import { tagAt } from '../../gbtag/src/grammar.ts';
import { CLEAR_NAMES_MOST } from '../../seal/src/formats.ts';
import { AGENT_TOOL_NAMES, ANSWER_FROM, type AgentToolName, type AnswerFrom } from './answer.ts';
import { isNameKeyList } from './identity.ts';
import type { Tier3Mark, VocabularyEntries, WireIdentity, WirePair, WireUrlWriting } from './write.ts';

/** A document's id, as the core mints it at the document's first receipt (core.documents.document_id). */
export const DOCUMENT_ID = /^doc_[a-f0-9]{32}$/;
/** Why a write replaces a memory: what it said changed since, or was wrong. */
export const REPLACES_BECAUSE = Object.freeze(['changed', 'wrong'] as const);
export type ReplacesBecause = typeof REPLACES_BECAUSE[number];
/** A memory a write replaces: the document a reader holds of it, why, and the version the caller read where it names one. */
export type Replaces = { readonly document: string; readonly because: ReplacesBecause; readonly version?: number };
/** The most a version's number is: the column's, a Postgres int4 (core.documents.version). */
export const VERSION_MOST = 2_147_483_647;
/** Whether `value` is a replacement as a write names one: its document's id, its why, and a version from 1 where it names one, nothing else. */
export const isReplaces = (value: unknown): value is Replaces => value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every((k) => k === 'document' || k === 'because' || k === 'version')
    && typeof (value as Replaces).document === 'string' && DOCUMENT_ID.test((value as Replaces).document)
    && (REPLACES_BECAUSE as readonly unknown[]).includes((value as Replaces).because)
    && ((value as Replaces).version === undefined || (Number.isSafeInteger((value as Replaces).version) && (value as Replaces).version! >= 1
        && (value as Replaces).version! <= VERSION_MOST));

/**
 * One step's call of the chat model at the most, its attempts within it: the agent's step's budget and the completion's deadline at the
 * masker, past the 20 s of its other calls. A step's call on a prompt of the first context and its steps runs up to 17.5 s at its 99th
 * percentile on the pilot, where a bound of 15 s cuts one in forty. Provisional, as the request's deadline is.
 */
export const AGENT_STEP_MS = 25_000;

/** The most model calls an agent makes, its steps (services/core/src/answer/agent.ts): the last offers the answer alone. */
export const AGENT_MOST_STEPS = 10;

/**
 * A step of an agent's prompt as its model wrote it (services/core/src/answer/agent.ts), sealed for the request: the masker writes it at
 * `at`, a place of the core's prompt in UTF-16 code units, before the model reads the prompt. The core's prompt holds nothing there, so
 * that no text a document or a question writes can stand for a step.
 */
export type PlacedStep = { readonly at: number; readonly step: string };
/** A step sealed as its model wrote it (gbstep/1, the masker's custody): its key's id, its nonce, its ciphertext and its tag, in base64url. */
export const WRITTEN_FORM = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{22}$/u;
/**
 * The bytes a step is sealed at as its model wrote it, whatever its length, the model's part of a released answer's: so that no length of
 * a value it wrote shows. A longer step is placed as a note that says so.
 */
export const WRITTEN_STEP_BYTES = 8_192;

/**
 * The refusals a completion meets of its chat model, by the outcome of its call: the model's own lasting refusal, which the agent reads as
 * a step declined; another try that may answer, a quota, the deployment's configuration or a model it does not serve, and a tenant's stop.
 * Never one for another: a configuration or a stop is no step declined.
 */
export const MODEL_REFUSALS = Object.freeze(['model_refused', 'model_unavailable', 'model_deferred', 'model_misconfigured', 'model_stopped'] as const);
export type ModelRefusal = (typeof MODEL_REFUSALS)[number];

/**
 * What a completion is for: a search's direct answer, held to its schema; a step of its agent, one JSON object; or the agent's last answer,
 * which a step asked for with the names its request marks (`answer_with_values`), no tool after it. The direct answer and the last answer
 * are the steps the masker may show the marked names at.
 */
export const COMPLETION_PURPOSES = Object.freeze(['answer', 'reason', 'release'] as const);
export type CompletionPurpose = (typeof COMPLETION_PURPOSES)[number];

/** The agent's action that ends its round with an answer its marked names are shown to, offered where its request marks a name. */
export const ANSWER_WITH_VALUES = 'answer_with_values';

/** A JSON schema an answer is held to, with its name: the provider's structured output. */
export type AnswerSchemaWire = { readonly name: string; readonly schema: Readonly<Record<string, unknown>> };

/** A value frozen whole, every object and list it holds: a schema no module can change once sent. */
const frozen = <T>(value: T): T => {
    if (value !== null && typeof value === 'object') for (const held of Object.values(value)) frozen(held);
    return Object.freeze(value);
};

/** An object of the strict schemas: its members all required, no other. */
const strictObject = (properties: Readonly<Record<string, unknown>>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });

/**
 * The direct answer's shape, held strictly: the text, the rows it rests on by their numbers, where it comes from, and each part of the
 * question it leaves unanswered, in the model's words, none where it answers the whole question.
 */
const DIRECT_ANSWER = {
    text: { type: 'string' }, rows: { type: 'array', items: { type: 'integer' } }, from: { type: 'string', enum: [...ANSWER_FROM] },
    unanswered: { type: 'array', items: { type: 'string' } },
};
export const DIRECT_ANSWER_SCHEMA: AnswerSchemaWire = frozen({ name: 'search_answer', schema: strictObject(DIRECT_ANSWER) });

/**
 * The remember tool, as members of the answer a chat's turn's model writes: each fact as its speaker said it or asked it kept, the runs
 * of her words it rests on, and the memory it corrects or changes, by the id its turn showed it by (SHOWN_ID), or none; the memories she
 * asked forgotten, by their ids. Who reads a fact is no word of the model's.
 */
const REMEMBER_MEMBERS = {
    remember: {
        type: 'array',
        items: strictObject({
            fact: { type: 'string' }, said: { type: 'array', items: { type: 'string' } },
            replaces: { anyOf: [{ type: 'null' }, strictObject({ document: { type: 'string' }, because: { type: 'string', enum: [...REPLACES_BECAUSE] } })] },
        }),
    },
    forget: { type: 'array', items: { type: 'string' } },
};
/** A chat's turn's direct answer, the remember tool's members beside the direct answer's. */
export const CHAT_DIRECT_ANSWER_SCHEMA: AnswerSchemaWire = frozen({ name: 'chat_answer', schema: strictObject({ ...DIRECT_ANSWER, ...REMEMBER_MEMBERS }) });

/** An answer of the agent's: its text, its rows each of a row's forms (WrittenRow), where it comes from. */
const AGENT_ANSWER_MEMBERS = {
    text: { type: 'string' },
    rows: {
        type: 'array',
        items: {
            anyOf: [{ type: 'integer' }, strictObject({ document: { type: 'string' }, passage: { type: 'integer' } }), strictObject({ space: { type: 'string' }, record: { type: 'string' } }),
                strictObject({ document: { type: 'string' }, table: { type: 'integer' }, line: { type: 'integer' } }), strictObject({ document: { type: 'string' } }),
                strictObject({ type: { type: 'string' }, version: { type: 'integer' } }), strictObject({ step: { type: 'integer' } })],
        },
    },
    from: { type: 'string', enum: [...ANSWER_FROM] },
};
const AGENT_ANSWER = strictObject(AGENT_ANSWER_MEMBERS);

/** A step's schema, of its tools, `answer`, and the further actions given; a chat's turn's, its answer holding the remember tool's members. */
const stepSchema = (name: string, actions: readonly string[], answer: Readonly<Record<string, unknown>> = AGENT_ANSWER): AnswerSchemaWire => frozen({
    name,
    schema: strictObject({ tool: { type: 'string', enum: [...AGENT_TOOL_NAMES, 'answer', ...actions] }, call: { type: ['string', 'null'] }, answer: { anyOf: [{ type: 'null' }, answer] } }),
});

/**
 * A step of the agent's, held strictly as the direct answer is: the tool it calls, or `answer`; a tool's keys as one JSON object written as
 * a text, which no strict schema could hold, their members free (tools.ts); or the answer. Where its request marks a name and none was
 * shown yet, `answer_with_values` too (AGENT_STEP_VALUES_SCHEMA), its call and its answer null.
 */
export const AGENT_STEP_SCHEMA: AnswerSchemaWire = stepSchema('search_agent_step', []);
export const AGENT_STEP_VALUES_SCHEMA: AnswerSchemaWire = stepSchema('search_agent_step', [ANSWER_WITH_VALUES]);
const CHAT_AGENT_ANSWER = strictObject({ ...AGENT_ANSWER_MEMBERS, ...REMEMBER_MEMBERS });
export const CHAT_AGENT_STEP_SCHEMA: AnswerSchemaWire = stepSchema('chat_agent_step', [], CHAT_AGENT_ANSWER);
export const CHAT_AGENT_STEP_VALUES_SCHEMA: AnswerSchemaWire = stepSchema('chat_agent_step', [ANSWER_WITH_VALUES], CHAT_AGENT_ANSWER);

/** The agent's last answer, its marked names shown: the answer alone, no tool. */
export const RELEASE_ANSWER_SCHEMA: AnswerSchemaWire = frozen({ name: 'search_release_answer', schema: AGENT_ANSWER });

/**
 * A chat's turn's release, offered no tool, says beside its answer whether the turn asks to keep or to forget anything (`remembers`): the
 * masked completion that keeps it runs only where it does (services/core/src/answer/serve.ts), the turn that asks nothing paying no call more.
 */
const REMEMBERS = { remembers: { type: 'boolean' } };
export const CHAT_RELEASE_DIRECT_SCHEMA: AnswerSchemaWire = frozen({ name: 'chat_release_answer', schema: strictObject({ ...DIRECT_ANSWER, ...REMEMBERS }) });
export const CHAT_RELEASE_ANSWER_SCHEMA: AnswerSchemaWire = frozen({ name: 'chat_release_last_answer', schema: strictObject({ ...AGENT_ANSWER_MEMBERS, ...REMEMBERS }) });

/** The prompt and how the masker sends it: its purpose, its cache breaks (the model client's), and the project the call is for. */
export type CompletionModelCall = {
    readonly purpose: CompletionPurpose;
    readonly prompt: string;
    readonly cacheBreaks: readonly number[];
    readonly project: { readonly id: string; readonly incarnation: string };
    /** The agent's steps its prompt shows, each at its place, in their order, as its model wrote it, sealed for the request: none for a direct answer. */
    readonly written?: readonly PlacedStep[];
    /** Whether the step's prompt offers the answer its request's marked names are shown to (answer_with_values): an agent's step alone. */
    readonly values?: true;
    /** Whether it offers a chat's turn's model the remember tool: its schema the chat's, and its request's facts' sealing (CompletionRequest, facts). */
    readonly remember?: true;
    /**
     * Where the masked question writes an amount, or a percentage in clear: the place of the prompt, past every step's, where the masker
     * writes before the model reads it, of each one, the tags of the amounts of the source's texts equal to it (QUESTION_AMOUNTS_HEAD).
     */
    readonly amountsAt?: number;
    /**
     * A release's, where its reader reads its chat's thread masked alone (services/core/src/http/turnRoute.ts, ownWordsOf): the parts of its
     * prompt it shows as written, in order and apart -- the thread's lines, what a masked completion of the turn wrote --, no tag admitted
     * and no marked name shown in one; and with them every step its model wrote that the masker places in it.
     */
    readonly keptMasked?: readonly { readonly from: number; readonly to: number }[];
};

/**
 * The words the masker writes at the place of the question's amounts beside the tags, which the words before the place give the model once
 * (QUESTION_AMOUNTS_HEAD): a question's amount none is where every number the rows write was read, or where some were not; one not read;
 * the line of the tags whose values hold a number not read as an amount; the rows writing numbers outside their tags.
 */
export const AMOUNTS_WORDS = Object.freeze({ none: 'none', partly: 'not among those read', unread: 'unread', inClear: 'numbers in clear' } as const);

/** A number written whole, its minus before it, and its percent sign, a space between them or none: the signs the masker's reader of amounts reads. */
const CLEAR_PERCENTAGE = /(?<![\p{N}.,])[-\u2212]?\p{N}[\p{N}.,]*\p{Zs}?[%\ufe6a\uff05]/gu;

/**
 * The percentages a masked question writes in clear, each once, as written: "4.5%". A text masked by a version that read a percentage as an
 * amount holds one under an amount's tag, so the masker compares each with the rows' amounts as it does an amount the question's tag hides.
 */
export const clearPercentages = (question: string): readonly string[] => [...new Set(question.match(CLEAR_PERCENTAGE))];

/**
 * What a prompt says before the place where the masker writes the amounts equal to the question's: the core writes it, and the masker
 * after it a line for each of the question's amounts and, once, what it could not read, which the core never reads.
 */
export const QUESTION_AMOUNTS_HEAD = 'Each amount the question writes, with the amounts of the rows shown so far equal to it -- the same number, sign and scale, '
    + 'the same currency where both write one, a percentage only a percentage --, as the memory compared them, by their tags; where none is: '
    + `"${AMOUNTS_WORDS.none}" if it read every number the rows write, else "${AMOUNTS_WORDS.partly}"; "${AMOUNTS_WORDS.unread}" where it could `
    + `not read the question's own; then, once, after "${AMOUNTS_WORDS.unread}:", the tags holding numbers it could not read as amounts, and `
    + `"${AMOUNTS_WORDS.inClear}" where the rows write numbers outside any tag: those rows you read yourself:`;

/**
 * A row an answer rests on, as the model wrote it and the masker held it to its form: a row of the first search by its number; a passage, a record of a Space
 * the request binds, a table's line, each by its address; a document by its id, what an agent's first context lists of it or a reply showed of its brief; a
 * version of the catalog by its type's id and number, as that context lists it; or a step that answered a computation in clear.
 */
export type WrittenRow =
    | number
    | { readonly document: string; readonly passage: number }
    | { readonly space: string; readonly record: string }
    | { readonly document: string; readonly table: number; readonly line: number }
    | { readonly document: string }
    | { readonly type: string; readonly version: number }
    | { readonly step: number };

/**
 * What an answer's masking wrote [REDACTED] in place of a form the model wrote: each handle of another request and each tag no source shows
 * and the registry does not know, as written, their grammars holding no text; and how many forms of a tag it copied wrong.
 */
export type CompletionFaults = { readonly handles: readonly string[]; readonly tags: readonly string[]; readonly forms: number };

/**
 * A completion's step, masked: an answer, a direct answer's with each part it leaves unanswered, and the tags its masking wrote, in its text
 * or a part, for the model's words in clear the sources hold (`sourced`); a tool's call, a search's with its names' keys; a call held back by
 * its paths; a tool none names, masked; `values`, the agent asking for its marked names; or `unusable`: of no form, past its bounds, refused.
 */
export type CompletionStep =
    | {
        readonly kind: 'answer'; readonly text: string; readonly rows: readonly WrittenRow[]; readonly from: AnswerFrom; readonly faults: CompletionFaults;
        readonly unanswered?: readonly string[];
        readonly sourced?: readonly string[];
        /** A chat's turn's: each fact its model remembered, masked and sealed as its speaker's write; the memories asked forgotten. */
        readonly remembered?: readonly RememberedFact[];
        readonly forget?: readonly string[];
        /** A chat's turn's: each fact its model wrote and the masker did not keep, by its place in the model's list and why. */
        readonly notKept?: readonly FactNotKept[];
        /**
         * A chat's turn's: beside each place of the list its model wrote, from 1, a mark of its words under the masker's key and the request,
         * the same where two of the request's completions wrote the same words, and of no word the core reads.
         */
        readonly sameAs?: readonly string[];
    }
    | { readonly kind: 'call'; readonly tool: AgentToolName; readonly call: Readonly<Record<string, unknown>>; readonly nameKeys: readonly string[] }
    | { readonly kind: 'held'; readonly tool: AgentToolName; readonly strays: readonly string[]; readonly malformed: readonly string[]; readonly uncatalogued: readonly string[] }
    | { readonly kind: 'unknown_tool'; readonly tool: string }
    | { readonly kind: 'values' }
    | { readonly kind: 'unusable'; readonly why: 'form' | 'length' | 'text' };

export type CompletionAnswer = {
    readonly step: CompletionStep;
    /** The requests the chat model was sent for it: an answer that is not JSON asked for once more, a cache's refusal sent again. */
    readonly asks: number;
    /** An agent's step as its model wrote it -- a call, an answer, a tool of no name --, sealed for the request: a later prompt places it. */
    readonly written?: string;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTexts = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText);
const isPlace = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const holdsExactly = (value: Readonly<Record<string, unknown>>, members: readonly string[]) =>
    members.every((name) => Object.hasOwn(value, name)) && Object.keys(value).every((name) => members.includes(name));

/** A written row of one of its seven forms, exactly its members, its places and versions from 1 and its ids texts. */
function isWrittenRow(row: unknown): boolean {
    if (isPlace(row)) return true;
    if (!isRecord(row)) return false;
    if (holdsExactly(row, ['step'])) return isPlace(row.step);
    if (holdsExactly(row, ['document'])) return isText(row.document);
    if (holdsExactly(row, ['type', 'version'])) return isText(row.type) && isPlace(row.version);
    if (holdsExactly(row, ['document', 'passage'])) return isText(row.document) && isPlace(row.passage);
    if (holdsExactly(row, ['space', 'record'])) return isText(row.space) && isText(row.record);
    return holdsExactly(row, ['document', 'table', 'line']) && isText(row.document) && isPlace(row.table) && isPlace(row.line);
}

const isTool = (value: unknown): value is AgentToolName => (AGENT_TOOL_NAMES as readonly unknown[]).includes(value);

/** A tag of gbtag/1's strict grammar, a name's or a value's, that a text writes. */
const isTagIn = (tag: string, text: string): boolean => {
    const read = tagAt(tag, 0);
    return read !== null && read.end === tag.length && (read.kind === 'tier12' || read.kind === 'tier3') && text.includes(tag);
};

/** A step as the channel's reader holds it: exactly the members of its kind, each of its type. */
function isStep(step: unknown): step is CompletionStep {
    if (!isRecord(step)) return false;
    switch (step.kind) {
        case 'answer': {
            const { faults, sourced, unanswered, remembered, forget, notKept } = step;
            const parts = Object.hasOwn(step, 'unanswered');
            const tagged = Object.hasOwn(step, 'sourced');
            const facts = Object.hasOwn(step, 'remembered');
            const dropped = facts && Object.hasOwn(step, 'notKept');
            const marked = facts && Object.hasOwn(step, 'sameAs');
            // A tag named the sources' stands in the text or in a part it leaves, each read as a text before it.
            const written = (tag: string): boolean => [step.text as string, ...(parts ? unanswered as readonly string[] : [])].some((words) => isTagIn(tag, words));
            return holdsExactly(step, ['kind', 'text', 'rows', 'from', 'faults', ...(parts ? ['unanswered'] : []), ...(tagged ? ['sourced'] : []), ...(facts ? ['remembered', 'forget'] : []),
                ...(dropped ? ['notKept'] : []), ...(marked ? ['sameAs'] : [])])
                && (!facts || Array.isArray(remembered) && remembered.every(isRememberedFact) && isTexts(forget)) && isText(step.text)
                && (!dropped || Array.isArray(notKept) && notKept.length > 0 && notKept.every(isNotKept))
                && (!marked || isMarks(step.sameAs, [...remembered as RememberedFact[], ...(dropped ? notKept as FactNotKept[] : [])]))
                && Array.isArray(step.rows) && step.rows.every(isWrittenRow) && (ANSWER_FROM as readonly unknown[]).includes(step.from) && isRecord(faults)
                && holdsExactly(faults, ['handles', 'tags', 'forms']) && isTexts(faults.handles) && isTexts(faults.tags) && isCount(faults.forms) && (!parts || isTexts(unanswered))
                && (!tagged || isTexts(sourced) && sourced.length > 0 && new Set(sourced).size === sourced.length && sourced.every(written));
        }
        case 'call': return holdsExactly(step, ['kind', 'tool', 'call', 'nameKeys']) && isTool(step.tool) && isRecord(step.call) && isNameKeyList(step.nameKeys)
            && (step.tool === 'search' || step.nameKeys.length === 0);
        case 'held': return holdsExactly(step, ['kind', 'tool', 'strays', 'malformed', 'uncatalogued']) && isTool(step.tool) && isTexts(step.strays)
            && isTexts(step.malformed) && isTexts(step.uncatalogued) && step.strays.length + step.malformed.length + step.uncatalogued.length > 0;
        case 'unknown_tool': return holdsExactly(step, ['kind', 'tool']) && isText(step.tool);
        case 'values': return holdsExactly(step, ['kind']);
        case 'unusable': return holdsExactly(step, ['kind', 'why']) && (step.why === 'form' || step.why === 'length' || step.why === 'text');
        default: return false;
    }
}

/**
 * A fact a chat's turn remembered, as the masker answers it: masked as an ingest masks its speaker's write -- its own namespace, dictionary,
 * identities and values, sealed under the Space's epoch, its family its id, of the core's reserved form, the masker's minting --, a memory of
 * one page; its place in its model's list; F under K_idem, over its id and its text.
 */
export type RememberedFact = {
    readonly place: number; readonly memoryId: string; readonly masked: string;
    /** The names it keeps of the registry's, which its sources tagged: anchors it does not propose, each its id and its tag's type. */
    readonly kept: ReadonlyArray<{ readonly id: string; readonly type: string }>; readonly vocabulary: VocabularyEntries; readonly uncountedEntries: readonly string[];
    readonly namespace: string; readonly anchors: readonly string[]; readonly mentionLookup: readonly WirePair[]; readonly urlWritings: readonly WireUrlWriting[];
    readonly identities: readonly WireIdentity[]; readonly dictionary: readonly string[]; readonly values: ReadonlyArray<{ readonly id: string; readonly blob: string }>;
    readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly tier3Tags: readonly Tier3Mark[]; readonly epoch: number;
    readonly maskedBy: string; readonly fingerprint: string; readonly redactedLarge: number;
    /** The memory it replaces, as its model named it by the id its turn showed it by and why (isShownReplacement), none where it names none. */
    readonly replaces: Replaces | null;
};

/** A memory id of the reserved form, the core's and the masker's minting alone: a fact a turn remembered, an answer's family. */
export const RESERVED_MEMORY_ID = /^[89a-f][0-9a-f]{31}$/;

/** A memory's id as a turn shows it its model: a row's document (DOCUMENT_ID), or a fact's id as its thread lists it kept (RESERVED_MEMORY_ID). */
export const SHOWN_ID = new RegExp(`^(?:${DOCUMENT_ID.source.slice(1, -1)}|${RESERVED_MEMORY_ID.source.slice(1, -1)})$`);

/**
 * A turn's fact's replacement as its model names it: the id its turn showed the memory by and why, exactly; no version, which its model
 * reads not and the core binds (services/core/src/http/turnRoute.ts).
 */
export const isShownReplacement = (value: unknown): value is Replaces => isRecord(value) && holdsExactly(value, ['document', 'because'])
    && isText(value.document) && SHOWN_ID.test(value.document) && (REPLACES_BECAUSE as readonly unknown[]).includes(value.because);

/** A client's memory id, the one form a write binds: its first digit 0 to 7. A memory id of the reserved form is refused, memory_id_reserved. */
export const CLIENT_MEMORY_ID = /^[0-7][a-f0-9]{31}$/;

/**
 * Why a fact its model wrote was not kept: it rests on no words of its speaker's, or adds a word to them -- offered to her, its text masked
 * as the answer is --; it is of no form or of no words; its masking refused its words for what they hold, as a masking refuses a text; it
 * holds a tag or a handle no source shows; it is past a write's anchors, or its dictionary past its pieces.
 */
export const FACT_NOT_KEPT = Object.freeze(['not_said', 'form', 'empty', 'mask_input_refused', 'ner_refused', 'content_too_complex', 'tag_not_held',
    'too_many_identities', 'dictionary_too_large'] as const);
export type FactNotKeptWhy = (typeof FACT_NOT_KEPT)[number];

/** A mark of a fact's words (CompletionStep, `sameAs`): 32 hexadecimal digits. */
export const FACT_MARK = /^[0-9a-f]{32}$/;
/** The marks of a step's facts: each of its form, one for every place any of `facts` holds. */
const isMarks = (marks: unknown, facts: ReadonlyArray<{ readonly place: number }>): boolean => isTexts(marks) && marks.every((m) => FACT_MARK.test(m))
    && facts.every((f) => f.place <= marks.length);

/** A fact not kept: its place in the list its model wrote, from 1, why, and the text it is offered with, where it is offered. */
export type FactNotKept = { readonly place: number; readonly why: FactNotKeptWhy; readonly text?: string };

const isNotKept = (value: unknown): boolean => isRecord(value) && (FACT_NOT_KEPT as readonly unknown[]).includes(value.why) && isPlace(value.place)
    && (holdsExactly(value, ['place', 'why']) || value.why === 'not_said' && holdsExactly(value, ['place', 'why', 'text']) && isText(value.text));

/** The members a fact holds, exactly. */
const FACT_MEMBERS = ['place', 'memoryId', 'masked', 'kept', 'vocabulary', 'uncountedEntries', 'namespace', 'anchors', 'mentionLookup', 'urlWritings', 'identities',
    'dictionary', 'values', 'erasureKeys', 'pieceKeys', 'tier3Tags', 'epoch', 'maskedBy', 'fingerprint', 'redactedLarge', 'replaces'];
/** A fact as the channel's reader holds it: its members, its id of the reserved form, its texts' and lists' types; the core's contract reads the rest. */
export const isRememberedFact = (fact: unknown): boolean => isRecord(fact) && holdsExactly(fact, FACT_MEMBERS) && isPlace(fact.place) && isText(fact.memoryId) && RESERVED_MEMORY_ID.test(fact.memoryId)
    && isText(fact.masked) && Array.isArray(fact.kept) && fact.kept.every((k: unknown) => isRecord(k) && holdsExactly(k, ['id', 'type']) && isText(k.id) && isText(k.type))
    && isTexts(fact.uncountedEntries) && isTexts(fact.anchors) && isTexts(fact.dictionary)
    && isTexts(fact.erasureKeys) && isTexts(fact.pieceKeys) && Array.isArray(fact.identities) && Array.isArray(fact.values) && Array.isArray(fact.tier3Tags)
    && Array.isArray(fact.mentionLookup) && Array.isArray(fact.urlWritings) && isRecord(fact.vocabulary) && isCount(fact.epoch) && isText(fact.maskedBy)
    && isText(fact.fingerprint) && isCount(fact.redactedLarge) && (fact.replaces === null || isShownReplacement(fact.replaces));

/** A name's tag of a release, of the strict grammar: a person's, an organization's or a place's. */
export const RELEASED_TAG = /^\[(?:PERSON|ORGANIZATION|LOCATION)_[0-9a-f]{16}\]$/;
/**
 * A destination's name, as the release's settings give it, held to this at the masker's start, and as a release's admission and the
 * masker's lines carry it: a lowercase identifier, which holds no address and no key.
 */
export const RELEASE_DESTINATION = /^[a-z][a-z0-9._-]{0,63}$/;
/** The most tags a release shows: each marked name's, of a name's three types at the most. */
export const RELEASED_TAGS_MOST = 3 * CLEAR_NAMES_MOST;

/** The completion's answer as the core reads it: exactly its step and how many requests it sent, one at least; and a step as written, sealed. */
export function isCompletionAnswer(body: unknown): body is CompletionAnswer {
    if (!isRecord(body) || !isStep(body.step) || !isPlace(body.asks)) return false;
    if (holdsExactly(body, ['step', 'asks'])) return true;
    return holdsExactly(body, ['step', 'asks', 'written']) && isText(body.written) && WRITTEN_FORM.test(body.written);
}
