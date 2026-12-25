// What a search's answer carries on the channel both ways, its one copy: what a search wants, a continuation's form, a computation's handle,
// and the answer member a search's reply holds where it asked for an answer or its reason -- written by the core (services/core/src/answer/
// contract.ts, AnswerMember), read by the masker at the edge before it passes it to a client. A module of its own, which index.ts and
// edge.ts both import and neither is imported by: each side of the channel reads it from the one place. Nothing here is a value.

import { parseTags, tagAt } from '../../gbtag/src/grammar.ts';
import { CLEAR_NAMES_MOST } from '../../seal/src/formats.ts';
import type { ExitFamily } from './policy.ts';

/** What a search asks for beside its question: its passages as rows, an answer, from them or from what the model knows, or its reason. */
export type QuestionWant = 'rows' | 'answer' | 'reason';
export const QUESTION_WANTS: readonly QuestionWant[] = Object.freeze(['rows', 'answer', 'reason']);

/** A gbcap/1 continuation's form: four base64url parts apart by dots. Its meaning is the masker's alone. */
export const CONTINUATION_FORM = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+$/;

/**
 * The longest continuation the masker opens, in characters: a question's dictionary within the content's bound fits many times over. A call's
 * body counts one at it, whatever the question's values, which its length follows.
 */
export const MAX_CONTINUATION_CHARS = 1_048_576;

/** A handle, `[RESULT_<namespace>_<n>]`: the request's results namespace (its continuation's), the result's number in its request. */
export const RESULT_TAG = /^\[RESULT_([0-9a-f]{16})_([1-9][0-9]{0,5})\]$/;

/** A result's kind: a number, a yes or no, a set of rows; with the size of its public input, all a model is told of it. */
export type ResultKind = 'number' | 'boolean' | 'rows';
export const RESULT_KINDS: readonly ResultKind[] = Object.freeze(['number', 'boolean', 'rows']);

/**
 * A result as the masker answers it: the handle, its kind and public input's size, all a model sees; the families its plan read, the
 * earlier results' among them, which its sealed context binds; and its content sealed for the core to carry.
 */
export type SealedResult = { readonly handle: string; readonly kind: ResultKind; readonly of: number; readonly families: readonly ExitFamily[]; readonly sealed: string };

/**
 * A row an answer rests on: a passage by its document and ordinal, a record by its Space and id, a table's line by its address; a document by
 * its id, what an agent's first context lists of it -- its title, its kind, its period, its day -- or a reply showed of its brief; a version of
 * the catalog's, by its type's id and its number, what that context lists of it; or a computation the agent's step answered in clear, by that step.
 */
export type AnswerRestingRow =
    | { readonly documentId: string; readonly ordinal: number }
    | { readonly spaceId: string; readonly recordId: string }
    | { readonly documentId: string; readonly table: number; readonly line: number }
    | { readonly documentId: string }
    | { readonly typeId: string; readonly version: number }
    | { readonly step: number };

/** The tools the search's agent calls, in the order its prompt describes them: the opened tools and its own (tools.ts, AGENT_ONLY_TOOLS). */
export const AGENT_TOOL_NAMES = Object.freeze(['records', 'unit_history', 'entity', 'graph', 'read', 'search', 'record_search', 'private'] as const);
export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];
/** The tools a partial read an answer rests on is a read of, every one of the agent's: a computation where its reply shows its rows in part. */
export const PARTIAL_READ_TOOLS = AGENT_TOOL_NAMES;
/**
 * Why a read is partial: a list or a graph never read to a reply that says "complete"; a summary, a first context's list of documents, or a
 * computation's rows, shown in part; a search.
 */
export const PARTIAL_READ_WHYS = Object.freeze(['not_complete', 'cut', 'ranked'] as const);

/** A read an answer rests on that did not read its set whole: the agent's step, 0 the first search and context's; its tool; why; its call but its cursor. */
export type AnswerPartialRead = {
    readonly step: number;
    readonly tool: (typeof PARTIAL_READ_TOOLS)[number];
    readonly why: (typeof PARTIAL_READ_WHYS)[number];
    readonly call?: Readonly<Record<string, unknown>>;
};

/** A value of a unit stated twice, as the answer member names it: its line's document, table and line, its cell as written, its document's day. */
export type AnswerStatedLine = { readonly documentId: string; readonly table: number; readonly line: number; readonly value: string | null; readonly day: string | null };

/** A unit whose lines give values no proof orders, in a computation an answer rests on, which took none of them: each value, how many in all. */
export type AnswerUnitStatedTwice = { readonly unit: string; readonly values: readonly AnswerStatedLine[]; readonly valuesTotal?: number };

/**
 * Why a search that asked for an answer ends with none, each the one check that ended it: its model declined; its time ran out; its last
 * step held no answer read; its answer said it came from the memory and rests on no row shown nor a computation that read the memory; or it
 * wrote a tag or a handle nothing its model read or computed holds, or a tag copied wrong. No word of the memory nor of the answer.
 */
export const NO_ANSWER_CAUSES = Object.freeze(['model_declined', 'time_ran_out', 'no_usable_step', 'no_supported_answer', 'unheld_forms'] as const);
export type NoAnswerCause = (typeof NO_ANSWER_CAUSES)[number];

/** What a client does next, by the cause, of the problems' actions: the question in other words, where its model declined it; else asked again. */
export const NO_ANSWER_ACTIONS: Readonly<Record<NoAnswerCause, 'fix_request' | 'retry'>> = Object.freeze({
    model_declined: 'fix_request', time_ran_out: 'retry', no_usable_step: 'retry', no_supported_answer: 'retry', unheld_forms: 'retry',
});

/** The answer member's text where no answer came, by its cause: what happened and what to do next, for a person to read. */
export const NO_ANSWER_TEXTS: Readonly<Record<NoAnswerCause, string>> = Object.freeze({
    model_declined: 'No answer: the model declined to answer this question. Ask it in other words, or read the rows the search found.',
    time_ran_out: "No answer: the request's time ran out before the model answered. Ask again, or read the rows the search found.",
    no_usable_step: "No answer: the model's last step held no answer that could be read. Ask again, or read the rows the search found.",
    no_supported_answer: 'No answer: the model said its answer came from the memory, and no row the search showed nor a computation that read the memory '
        + 'holds it up. Ask again, or read the rows the search found.',
    unheld_forms: "No answer: the model's answer wrote a tag or a computation's handle that nothing it read or computed holds, or a tag copied wrong. "
        + 'Ask again, or read the rows the search found.',
});

/** Why no answer came and what to do next, on the member that says so. */
export type NoAnswer = { readonly cause: NoAnswerCause; readonly action: 'fix_request' | 'retry' };

/**
 * Where an answer says it comes from, as the model writes it in its `from`: the rows it lists (`memory`), what the model knows from its
 * training (`knowledge`), or neither (`unknown`). The memory's only where those rows resolve to rows the request showed, or its handles
 * name computations of the request that read the memory.
 */
export const ANSWER_FROM = Object.freeze(['memory', 'knowledge', 'unknown'] as const);
export type AnswerFrom = (typeof ANSWER_FROM)[number];

/** The answer member of a search's reply: masked, its handles where computed values stand. */
export type SearchAnswerMember = {
    readonly want: 'answer' | 'reason';
    readonly text: string;
    readonly stated: boolean;
    readonly complete: boolean;
    readonly partialReads: readonly AnswerPartialRead[];
    readonly reasoned: boolean;
    readonly steps: number;
    readonly restsOn: readonly AnswerRestingRow[];
    readonly handles: readonly string[];
    /** Where its model's answer says it comes from, the memory's exactly where it is stated; absent where no answer came. */
    readonly from?: AnswerFrom;
    /** Where a computation the answer rests on named a unit stated twice: each such unit, never empty where present. */
    readonly unitsStatedTwice?: readonly AnswerUnitStatedTwice[];
    /** Where those computations count more such units than they show: how many in all, more than those given. */
    readonly unitsStatedTwiceTotal?: number;
    /** Where no answer came: why, and what to do next; the text says both, never a word on the memory. */
    readonly noAnswer?: NoAnswer;
    /** Where its request marks names: how many no completion showed its model, never which. */
    readonly marksUnused?: number;
    /**
     * Where its request marks names and the model shown them at the direct answer came to no answer of the whole question: the tags of the
     * prompt it was shown, the slots of the rendering's part, where the masker seals what it found of the question or nothing (docs/architecture/formats/client.md).
     */
    readonly part?: { readonly tags: readonly string[] };
};

/**
 * The bytes of the text of a released answer: its model's answer, in a frame's place of this width whatever it holds, fixed before any
 * value is read. An answer past it is none: its release could not answer.
 */
export const RELEASED_TEXT_BYTES = 8_192;

/**
 * Where a released answer comes from, by its byte in the frame: the memory, or what its model knows of the names it was shown. A release
 * whose model does not know, or that comes to no answer, seals none: it answers that it could not, and its request reads on, masked.
 */
export const RELEASED_FROM = Object.freeze(['memory', 'knowledge'] as const);
export type ReleasedFrom = (typeof RELEASED_FROM)[number];

/**
 * What a released answer may rest on and hold, which the core knows before a value opens and its frame picks among (docs/architecture/formats/client.md,
 * "The released answer"): each distinct tag and handle of the prompt its model was shown, the frame's slots; every row it may rest on;
 * every read that is not whole; every unit stated twice; every handle a computation of the request returned. Each once.
 */
export type ReleasedCandidates = {
    readonly tags: readonly string[];
    readonly restsOn: readonly AnswerRestingRow[];
    readonly partialReads: readonly AnswerPartialRead[];
    readonly unitsStatedTwice: readonly AnswerUnitStatedTwice[];
    readonly handles: readonly string[];
};

/**
 * A released answer's member as the core writes it, before a value opens: what it asked, its steps, how many marked names no step showed
 * its model, and its candidates; its text, where it comes from and what it rests on are in the frame sealed for its reader alone.
 */
export type ReleasedAnswerMember = {
    readonly want: 'answer' | 'reason';
    readonly reasoned: boolean;
    readonly steps: number;
    readonly marksUnused: number;
    readonly released: ReleasedCandidates;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPlace = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const holdsExactly = (value: Readonly<Record<string, unknown>>, members: readonly string[]) =>
    members.every((name) => Object.hasOwn(value, name)) && Object.keys(value).every((name) => members.includes(name));

/** A resting row of one of its six shapes, exactly its members, each place, version and step from 1. */
function isRestingRow(row: unknown): boolean {
    if (!isRecord(row)) return false;
    if (holdsExactly(row, ['step'])) return isPlace(row.step);
    if (holdsExactly(row, ['documentId'])) return typeof row.documentId === 'string';
    if (holdsExactly(row, ['typeId', 'version'])) return typeof row.typeId === 'string' && isPlace(row.version);
    if (holdsExactly(row, ['documentId', 'ordinal'])) return typeof row.documentId === 'string' && isPlace(row.ordinal);
    if (holdsExactly(row, ['spaceId', 'recordId'])) return typeof row.spaceId === 'string' && typeof row.recordId === 'string';
    return holdsExactly(row, ['documentId', 'table', 'line']) && typeof row.documentId === 'string' && isPlace(row.table) && isPlace(row.line);
}

/** A partial read of one of its two shapes, exactly its members: its step a whole number from 0, its tool and why of their lists, its call an object. */
function isPartialRead(read: unknown): boolean {
    if (!isRecord(read)) return false;
    const members = Object.hasOwn(read, 'call') ? ['step', 'tool', 'why', 'call'] : ['step', 'tool', 'why'];
    return holdsExactly(read, members) && typeof read.step === 'number' && Number.isSafeInteger(read.step) && read.step >= 0
        && (PARTIAL_READ_TOOLS as readonly unknown[]).includes(read.tool) && (PARTIAL_READ_WHYS as readonly unknown[]).includes(read.why)
        && (!Object.hasOwn(read, 'call') || isRecord(read.call));
}

/** A value of a unit stated twice, exactly its members: a document's id, a table's and a line's place from 1, its cell and its day each a text or none. */
const isStatedLine = (line: unknown): boolean => isRecord(line) && holdsExactly(line, ['documentId', 'table', 'line', 'value', 'day'])
    && typeof line.documentId === 'string' && isPlace(line.table) && isPlace(line.line) && (line.value === null || typeof line.value === 'string')
    && (line.day === null || typeof line.day === 'string');

/** A unit stated twice, exactly its members: its text, two values at least, and how many where more than shown. */
export function isUnitStatedTwice(unit: unknown): boolean {
    if (!isRecord(unit)) return false;
    const members = Object.hasOwn(unit, 'valuesTotal') ? ['unit', 'values', 'valuesTotal'] : ['unit', 'values'];
    return holdsExactly(unit, members) && typeof unit.unit === 'string' && Array.isArray(unit.values) && unit.values.length > 1
        && unit.values.every(isStatedLine) && (!Object.hasOwn(unit, 'valuesTotal') || (isPlace(unit.valuesTotal) && unit.valuesTotal > unit.values.length));
}

/** Why no answer came, exactly its two members: a cause of the list, and the action its cause names. */
const isNoAnswer = (value: unknown): boolean => isRecord(value) && holdsExactly(value, ['cause', 'action'])
    && (NO_ANSWER_CAUSES as readonly unknown[]).includes(value.cause) && value.action === NO_ANSWER_ACTIONS[value.cause as NoAnswerCause];

/** How many marked names no step showed its model: from none to the most a mark holds. */
const isMarksUnused = (value: unknown): boolean => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= CLEAR_NAMES_MOST;

/**
 * The answer member as a reader holds it: exactly its nine members; where an answer came, where its model says it comes from, the memory's
 * exactly where it is stated; its units stated twice where it has any and their total; why no answer came where none did -- its text then
 * that cause's, stated false, resting on nothing --; a release's part's tags only where names are marked, each once; each of its type.
 */
export function isSearchAnswerMember(value: unknown): value is SearchAnswerMember {
    const members = ['want', 'text', 'stated', 'complete', 'partialReads', 'reasoned', 'steps', 'restsOn', 'handles'];
    if (!isRecord(value)) return false;
    const twice = Object.hasOwn(value, 'unitsStatedTwice') ? [...members, 'unitsStatedTwice', ...(Object.hasOwn(value, 'unitsStatedTwiceTotal') ? ['unitsStatedTwiceTotal'] : [])] : members;
    const answered = Object.hasOwn(value, 'noAnswer') ? [...twice, 'noAnswer'] : [...twice, 'from'];
    const marked = Object.hasOwn(value, 'marksUnused') ? [...answered, 'marksUnused', ...(Object.hasOwn(value, 'part') ? ['part'] : [])] : answered;
    if (!holdsExactly(value, marked)) return false;
    if (Object.hasOwn(value, 'marksUnused') && !isMarksUnused(value.marksUnused)) return false;
    const { part } = value;
    if (Object.hasOwn(value, 'part') && !(isRecord(part) && holdsExactly(part, ['tags']) && Array.isArray(part.tags) && part.tags.length > 0 && distinct(part.tags, isSlotTag))) return false;
    if (Object.hasOwn(value, 'from') && !((ANSWER_FROM as readonly unknown[]).includes(value.from) && value.stated === (value.from === 'memory'))) return false;
    if (Object.hasOwn(value, 'unitsStatedTwice') && !(Array.isArray(value.unitsStatedTwice) && value.unitsStatedTwice.length > 0 && value.unitsStatedTwice.every(isUnitStatedTwice))) return false;
    if (Object.hasOwn(value, 'unitsStatedTwiceTotal') && !(isPlace(value.unitsStatedTwiceTotal) && value.unitsStatedTwiceTotal > (value.unitsStatedTwice as readonly unknown[]).length)) return false;
    const { handles } = value;
    const typed = (value.want === 'answer' || value.want === 'reason') && typeof value.text === 'string' && typeof value.stated === 'boolean'
        && typeof value.complete === 'boolean' && Array.isArray(value.partialReads) && value.partialReads.every(isPartialRead) && typeof value.reasoned === 'boolean'
        && typeof value.steps === 'number' && Number.isSafeInteger(value.steps) && value.steps >= 0
        && Array.isArray(value.restsOn) && value.restsOn.every(isRestingRow)
        && Array.isArray(handles) && handles.every((h) => typeof h === 'string' && RESULT_TAG.test(h)) && new Set(handles).size === handles.length;
    if (!typed || !Object.hasOwn(value, 'noAnswer')) return typed;
    const none = value.noAnswer;
    return isNoAnswer(none) && value.text === NO_ANSWER_TEXTS[(none as NoAnswer).cause] && value.stated === false && (value.restsOn as unknown[]).length === 0
        && (handles as unknown[]).length === 0;
}

/** A tag of gbtag/1's strict grammar, a pending one none, or a handle: what a frame's slot is of. */
const isSlotTag = (value: unknown): value is string => {
    if (typeof value !== 'string') return false;
    if (RESULT_TAG.test(value)) return true;
    const read = tagAt(value, 0);
    return read !== null && read.end === value.length && read.kind !== 'pending';
};

/** A list each of whose items `holds` and none of which is written twice. */
const distinct = (list: unknown, holds: (item: unknown) => boolean): boolean => Array.isArray(list) && list.every(holds)
    && new Set(list.map((item) => JSON.stringify(item))).size === list.length;

/**
 * A released answer's member as a reader holds it: exactly its five members, each of its type, its candidates each once -- its tags of
 * gbtag/1's grammar or handles, its rows, reads and units of the answer member's shapes, its handles among its tags.
 */
export function isReleasedAnswerMember(value: unknown): value is ReleasedAnswerMember {
    if (!isRecord(value) || !holdsExactly(value, ['want', 'reasoned', 'steps', 'marksUnused', 'released'])) return false;
    const { released } = value;
    if (!isRecord(released) || !holdsExactly(released, ['tags', 'restsOn', 'partialReads', 'unitsStatedTwice', 'handles'])) return false;
    const tags = new Set(Array.isArray(released.tags) ? released.tags : []);
    return (value.want === 'answer' || value.want === 'reason') && typeof value.reasoned === 'boolean'
        && typeof value.steps === 'number' && Number.isSafeInteger(value.steps) && value.steps >= 0 && isMarksUnused(value.marksUnused)
        && distinct(released.tags, isSlotTag) && distinct(released.restsOn, isRestingRow) && distinct(released.partialReads, isPartialRead)
        && distinct(released.unitsStatedTwice, isUnitStatedTwice)
        && distinct(released.handles, (h) => typeof h === 'string' && RESULT_TAG.test(h) && tags.has(h));
}

/** A computation's handle wherever it stands in a text (RESULT_TAG). */
const HANDLES = new RegExp(RESULT_TAG.source.replace(/^\^/, '').replace(/\$$/, ''), 'gu');

/** The tags of gbtag/1's strict grammar a text writes, a pending one none, and its handles, each once, in the order they first stand: a frame's slots of it. */
export function slotTagsIn(text: string): string[] {
    const found: Array<readonly [number, string]> = [];
    for (const tag of parseTags(text)) if (tag.kind !== 'pending') found.push([tag.start, text.slice(tag.start, tag.end)]);
    for (const match of text.matchAll(HANDLES)) found.push([match.index, match[0]]);
    found.sort((a, b) => a[0] - b[0]);
    return [...new Set(found.map(([, tag]) => tag))];
}

/**
 * Every string a member holds, in the order a walk of its values finds them: a string, an array's items, an object's members' values;
 * read off a stack of what is still to read, its next on top, so that no depth runs out.
 */
export function stringsOf(member: unknown): string[] {
    const found: string[] = [];
    const held: unknown[] = [member];
    while (held.length > 0) {
        const value = held.pop();
        const inner = typeof value === 'string' ? null : Array.isArray(value) ? value : value !== null && typeof value === 'object' ? Object.values(value) : [];
        if (inner === null) found.push(value as string);
        else for (let at = inner.length - 1; at >= 0; at -= 1) held.push(inner[at]);
    }
    return found;
}

/**
 * The tags of an opened tool's reply its rendering in clear gives a slot each (tools.ts, toolRenders): those of every string its data holds,
 * a row's part as its text writes them, each once in the order a walk finds them; none of a call the tool refused, or of no object.
 */
export const toolTagsIn = (data: unknown): string[] => (data === null || typeof data !== 'object' || Object.hasOwn(data, 'error') ? [] : [...new Set(stringsOf(data).flatMap(slotTagsIn))]);
