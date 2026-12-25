// What a client makes of a rendering (gbreply/1; docs/architecture/formats/client.md): the places of a masked result a frame renders -- a row's
// text and its brief, an answer's text, a plan's steps, a released answer, a listed identity's forms, the pairs a list holds, the words of
// what displaces a row, the values beside its statement --, each with its distinct tags and handles, held to the frame's places; each
// place's values beside it, as the edge's reply carries them (packages/surface, TagValue); a released answer opened as its model wrote it,
// its candidates picked; and, for a text of the client's own, the values the results it received already carry (render). A tag is one of
// gbtag/1's strict grammar, a pending one none, each once.

import { parseTags } from '../../gbtag/src/grammar.ts';
import { RESULT_TAG, slotTagsIn, stringsOf, toolTagsIn, type ReleasedAnswerMember } from '../../masker-wire/src/answer.ts';
import { RENDERED_OPERATIONS, besideValuesOf } from '../../masker-wire/src/index.ts';
import { OPENED_TOOL_NAMES, toolOperationId, toolRenders } from '../../masker-wire/src/tools.ts';
import { SEALED_CLEAR, holdsRendered, type FrameCode, type ReplyRefusal } from '../../seal/src/formats.ts';
import {
    handleShown, releasedMember as sealedReleasedMember, type FramePair, type FramePlace, type FrameSection, type FrameSlot, type HandleResult, type PairSide, type ReleasedTail,
    type UndefinedResult,
} from '../../seal/src/frame.ts';

/** Why a tag stays a tag beside a rendered reply: its family's exit off, no writing the reader reads holding it, a result not defined, a value past its cap. */
export type HeldReason = Exclude<FrameCode, 'value'>;

/**
 * A tag or a handle beside its value -- a handle's text and its result --, or the code of why it stays a tag: a handle's result not
 * defined with what it read and its branch beside it.
 */
export type TagValue =
    | { readonly tag: string; readonly value: string; readonly result?: HandleResult }
    | { readonly tag: string; readonly reason: HeldReason; readonly result?: UndefinedResult };

/**
 * A pair of identities the judge is unsure of, as a list rendered in clear holds it: the smaller id and the other, the names a link and a
 * veto take, its score and the judge's threshold, and each side's value beside its tag, in that order.
 */
export type UnsurePair = {
    readonly identity: string; readonly other: string; readonly score: number; readonly threshold: number; readonly values: readonly [TagValue, TagValue];
};

/** The mode of a reply rendered and sealed for its reader's reply key, the format's (packages/seal/src/formats.ts). */
export { SEALED_CLEAR };

/** A computation's handle, as a plan's text writes it: a result's id and its place. */
export const HANDLES = /\[RESULT_[0-9a-f]{16}_[1-9][0-9]{0,5}\]/gu;

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The tags and then the handles of a text, each once, in the order they first stand: a pending tag none (packages/masker-wire, slotTagsIn). */
export const tagsIn = slotTagsIn;

/**
 * A place a frame renders: where, its tags and handles; for a plan's steps each handle's kind and size as its step writes them; for a
 * released answer how many candidates of each list its frame picks among.
 */
export type RenderedPlace = {
    readonly place: FramePlace;
    readonly index: number;
    readonly tags: readonly string[];
    readonly handles?: ReadonlyMap<string, { readonly kind: unknown; readonly of: unknown }>;
    readonly candidates?: readonly [number, number, number, number];
};

/** The four lists a released answer's candidates hold, as many as each has: its rows, its reads not whole, its units, its handles. */
function candidatesOf(released: Record<string, unknown>): [number, number, number, number] {
    const length = (list: unknown) => (Array.isArray(list) ? list.length : -1);
    return [length(released.restsOn), length(released.partialReads), length(released.unitsStatedTwice), length(released.handles)];
}

/** The operations whose reply a frame renders by its rows and its answer, the search's places for each: a search's and a turn's. */
const ROWS_RENDERED: ReadonlySet<string> = new Set(RENDERED_OPERATIONS);

/** The administrator's list of identities, whose rendering holds each identity's forms and the pairs the judge is unsure of. */
const LIST = 'listIdentities';

/** The opened tools whose reply a frame renders whole, one section of the distinct tags its data holds, by their operations (tools.ts, toolRenders). */
const TOOLS_RENDERED: ReadonlySet<string> = new Set(OPENED_TOOL_NAMES.filter(toolRenders).map((name) => toolOperationId(name)));

/** A conversation's history in clear, whose rendering holds each message's text and each released answer it opens, at the message's place. */
const HISTORY = 'readHistory';

/** A conversation's two histories, whose masked page holds no member a rendering gives. */
const HISTORIES: ReadonlySet<string> = new Set([HISTORY, 'readMaskedHistory']);

/** The places of a history's page: each message's text, then each released answer it opens, each at its message's place in the page. */
function historyPlaces(data: readonly unknown[]): RenderedPlace[] {
    const texts: RenderedPlace[] = [];
    const released: RenderedPlace[] = [];
    data.forEach((message, index) => {
        if (!isObject(message)) return;
        if (typeof message.text === 'string') texts.push({ place: 'text', index, tags: tagsIn(message.text) });
        const answer = message.answer;
        if (isObject(answer) && isObject(answer.released) && Array.isArray(answer.released.tags)) {
            released.push({ place: 'released', index, tags: answer.released.tags.filter((tag): tag is string => typeof tag === 'string'), candidates: candidatesOf(answer.released) });
        }
    });
    return [...texts, ...released];
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** How many form sections a listed identity takes: its `forms`, a row of no count none. */
const formsOf = (row: unknown): number => (isObject(row) && isCount(row.forms) ? row.forms : 0);

/** How many sections a list's frame holds: its identities' forms, then its pairs; counted before a place is made, so that no count makes one past the frame. */
const listSections = (result: Record<string, unknown>): number => (Array.isArray(result.data) ? result.data : []).reduce((n: number, row) => n + formsOf(row), 0)
    + (isCount(result.pairs) ? result.pairs : 0);

/**
 * The places of a masked result a frame renders, in the frame's order: a search's or a turn's rows' texts, then briefs, where a row holds one,
 * its answer's text, then each displaced row's words of what displaces it, then each row's values beside its statement, where one holds a
 * value; a plan's steps, where one's result is a handle; a list's identities' forms, `forms` of them an identity, each its `tag`, its own first (ownTags), then its `pairs`.
 */
export function placesOf(operationId: string, result: unknown): RenderedPlace[] {
    if (!isObject(result)) return [];
    if (operationId === HISTORY) return historyPlaces(Array.isArray(result.data) ? result.data : []);
    if (operationId === LIST) {
        const places: RenderedPlace[] = [];
        for (const row of Array.isArray(result.data) ? (result.data as unknown[]) : []) {
            for (let n = formsOf(row); n > 0; n -= 1) places.push({ place: 'form', index: places.length, tags: [(row as { readonly tag: string }).tag] });
        }
        for (let index = 0; index < (isCount(result.pairs) ? result.pairs : 0); index += 1) places.push({ place: 'pair', index, tags: [] });
        return places;
    }
    if (ROWS_RENDERED.has(operationId)) {
        const rows = Array.isArray(result.data) ? result.data : [];
        const texts: RenderedPlace[] = [];
        const briefs: RenderedPlace[] = [];
        const nows: RenderedPlace[] = [];
        const besides: RenderedPlace[] = [];
        rows.forEach((row, index) => {
            if (!isObject(row)) return;
            if (typeof row.text === 'string') texts.push({ place: 'text', index, tags: tagsIn(row.text) });
            if (row.brief !== undefined && row.brief !== null) briefs.push({ place: 'brief', index, tags: [...new Set(stringsOf(row.brief).flatMap(tagsIn))] });
            if (isObject(row.displaced) && typeof row.displaced.now === 'string') nows.push({ place: 'now', index, tags: tagsIn(row.displaced.now) });
            const beside = besideValuesOf(row).filter((value): value is string => value !== null);
            if (beside.length > 0) besides.push({ place: 'beside', index, tags: [...new Set(beside.flatMap(tagsIn))] });
        });
        const answer = isObject(result.answer) && typeof result.answer.text === 'string' ? [{ place: 'answer' as const, index: 0, tags: tagsIn(result.answer.text) }] : [];
        const released = isObject(result.answer) && isObject(result.answer.released) && Array.isArray(result.answer.released.tags)
            ? [{ place: 'released' as const, index: 0, tags: result.answer.released.tags.filter((tag): tag is string => typeof tag === 'string'),
                candidates: candidatesOf(result.answer.released) }] : [];
        const part = isObject(result.answer) && isObject(result.answer.part) && Array.isArray(result.answer.part.tags)
            ? [{ place: 'part' as const, index: 0, tags: result.answer.part.tags.filter((tag): tag is string => typeof tag === 'string') }] : [];
        return [...texts, ...briefs, ...answer, ...released, ...part, ...nows, ...besides];
    }
    if (operationId === 'toolPrivate' && isObject(result.data) && Array.isArray(result.data.steps)) {
        // A handle of the kind and size every step that holds it writes; one two steps write otherwise, or none writes, matches no section.
        const handles = new Map<string, { kind: unknown; of: unknown }>();
        for (const step of result.data.steps) {
            if (!isObject(step) || typeof step.result !== 'string' || !RESULT_TAG.test(step.result)) continue;
            const seen = handles.get(step.result);
            handles.set(step.result, seen === undefined || (seen.kind === step.kind && seen.of === step.of) ? { kind: step.kind, of: step.of } : { kind: undefined, of: undefined });
        }
        return handles.size === 0 ? [] : [{ place: 'steps', index: 0, tags: [...handles.keys()], handles }];
    }
    if (TOOLS_RENDERED.has(operationId)) {
        const tags = toolTagsIn(result.data);
        return tags.length === 0 ? [] : [{ place: 'text', index: 0, tags }];
    }
    return [];
}

/** A slot as a reply carries it beside its tag: a handle's result, and the text it shows, as the edge shows it (handleShown); one not defined, its counts. */
function valueOf(slot: FrameSlot): TagValue {
    if (slot.code !== 'value') return slot.result === undefined ? { tag: slot.tag, reason: slot.code } : { tag: slot.tag, reason: slot.code, result: slot.result as UndefinedResult };
    if (slot.result === undefined) return { tag: slot.tag, value: slot.value as string };
    const result = slot.result as HandleResult;
    return { tag: slot.tag, value: handleShown(result), result };
}

/** The opened tools' operations, whose data a plan's rendering puts its values beside. */
const TOOLS: ReadonlySet<string> = new Set(OPENED_TOOL_NAMES.map((name) => toolOperationId(name)));

/** The members only a list's rendering gives at its top: the pairs the judge is unsure of, and how many it is unsure of in all. */
const LIST_MEMBERS: readonly string[] = Object.freeze(['unsure', 'unsureOf']);

/**
 * Whether the masked result of the search, of a turn, of an opened tool or of a list holds a member only a rendering gives (holdsRendered),
 * a list's pairs at its top among them; another's none.
 */
const holdsRendering = (operationId: string, result: unknown): boolean => (ROWS_RENDERED.has(operationId) || operationId === LIST || TOOLS.has(operationId)
    || HISTORIES.has(operationId)) && (holdsRendered(result) || (operationId === LIST && isObject(result) && LIST_MEMBERS.some((member) => Object.hasOwn(result, member))));

/**
 * The members of a released answer its rendering alone gives: those the declaration gives an answer (packages/surface, SearchAnswer) and not a
 * released one (ReleasedSearchAnswer), but the two whose presence refuses the reply (holdsRendered). The masker signs what a released answer
 * says; what the core writes under one of these is none of it.
 */
const RELEASED_BY_RENDERING: ReadonlySet<string> = new Set([
    'text', 'stated', 'from', 'complete', 'partialReads', 'restsOn', 'handles', 'unitsStatedTwice', 'unitsStatedTwiceTotal', 'noAnswer', 'part',
]);

/** The operations a reply rendered carries a frame beside whatever it found: the masker renders a search's, a turn's, a list's and a history's every time. */
const RENDERED_ALWAYS: ReadonlySet<string> = new Set([...RENDERED_OPERATIONS, LIST, HISTORY]);

/** Whether a frame's section is the place: where it is, its tags each once, a plan's handles each of the kind and size its step writes. */
function holds(section: FrameSection, place: RenderedPlace): boolean {
    if (section.place !== place.place || section.index !== place.index || section.slots.length !== place.tags.length) return false;
    if (place.candidates !== undefined) {
        const picks = section.released?.picks;
        if (picks === undefined || [picks.rows, picks.reads, picks.units, picks.handles].some((list, at) => list.length !== place.candidates![at])) return false;
    }
    const tags = new Set(place.tags);
    return section.slots.every((slot) => {
        if (!tags.has(slot.tag)) return false;
        const step = place.handles?.get(slot.tag);
        return step === undefined || (slot.handle !== undefined && slot.handle.kind === step.kind && slot.handle.of === step.of);
    });
}

/** A listed identity's own tag, `[<type>_<identity>]`, its type and its id each a text; none for a row of no such pair. */
const ownTag = (row: Record<string, unknown>): string | null => (typeof row.type === 'string' && typeof row.identity === 'string' ? `[${row.type}_${row.identity}]` : null);

/**
 * Whether each identity of a list's page holds its own tag (ownTag), whatever its forms and whether a frame is beside it: another's, or a
 * row of no type or id, is no page of the core's, masked or in clear.
 */
const ownTags = (result: unknown): boolean => !isObject(result) || !Array.isArray(result.data)
    || result.data.every((row) => !isObject(row) || (ownTag(row) !== null && row.tag === ownTag(row)));

/**
 * The masked result beside its frame, or the code that refuses them: a member a rendering gives, or a listed identity's tag not its own,
 * refused; a reply rendered (`app_encrypted.v1`) with a frame of its places exactly, a search's, a turn's and a list's whatever they found,
 * a plan of no handle none; another mode none. Each place's values from its section alone, a row's text's, its brief's, an answer's, a step's, a form's.
 */
export function rendered(operationId: string, result: unknown, frame: readonly FrameSection[] | null):
    { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly code: ReplyRefusal } {
    if (holdsRendering(operationId, result) || (operationId === LIST && !ownTags(result))) return { ok: false, code: 'reply_malformed' };
    const clear = isObject(result) && isObject(result.presentation) && result.presentation.effective === SEALED_CLEAR;
    if (frame === null) {
        const unframed = clear && (RENDERED_ALWAYS.has(operationId) || placesOf(operationId, result).length > 0);
        return unframed ? { ok: false, code: 'reply_malformed' } : { ok: true, result };
    }
    if (!clear) return { ok: false, code: 'reply_malformed' };
    if (operationId === LIST && listSections(result) !== frame.length) return { ok: false, code: 'reply_not_for_result' };
    const places = placesOf(operationId, result);
    if (frame.length !== places.length || frame.some((section, at) => !holds(section, places[at] as RenderedPlace))) return { ok: false, code: 'reply_not_for_result' };
    const values = (place: FramePlace, index: number) => frame.find((s) => s.place === place && s.index === index)?.slots.map(valueOf);
    const r = result as Record<string, unknown>;
    if (operationId === LIST) return listOpened(r, frame);
    if (operationId === HISTORY) {
        // Each message its text's values; a released answer it opens, the member opened by its released place (releasedOpened).
        const messages = (Array.isArray(r.data) ? r.data : []).map((message: unknown, index) => {
            if (!isObject(message)) return message;
            const opened = frame.find((s) => s.place === 'released' && s.index === index);
            return { ...message, values: values('text', index) ?? [], ...(opened === undefined ? {} : { answer: releasedOpened(message.answer as ReleasedAnswerMember, opened) }) };
        });
        return { ok: true, result: { ...r, data: messages } };
    }
    if (operationId === 'toolPrivate') {
        // A plan's data that is no object, which holds no place, gives the values alone.
        const data = isObject(r.data) ? r.data : {};
        return { ok: true, result: { ...r, data: { ...data, values: values('steps', 0) ?? [] } } };
    }
    // A tool's reply its one section renders, its values beside its rows as a plan's are beside its steps.
    if (TOOLS_RENDERED.has(operationId)) return { ok: true, result: { ...r, data: { ...(isObject(r.data) ? r.data : {}), values: values('text', 0) ?? [] } } };
    const data = (Array.isArray(r.data) ? r.data : []).map((row: unknown, index) => {
        if (!isObject(row)) return row;
        const text = values('text', index);
        const brief = values('brief', index);
        const now = values('now', index);
        const beside = values('beside', index);
        return { ...row, ...(text === undefined ? {} : { values: text }), ...(brief === undefined ? {} : { briefValues: brief }), ...(now === undefined ? {} : { nowValues: now }),
            ...(beside === undefined ? {} : { besideValues: beside }) };
    });
    const answer = values('answer', 0);
    const released = frame.find((s) => s.place === 'released');
    if (released !== undefined) return { ok: true, result: { ...r, data, answer: releasedOpened(r.answer as ReleasedAnswerMember, released) } };
    const part = frame.find((s) => s.place === 'part');
    if (answer === undefined && part === undefined) return { ok: true, result: { ...r, data } };
    return { ok: true, result: { ...r, data, answer: answerOpened(r.answer as Record<string, unknown>, answer, part) } };
}

/** A side of a pair beside its tag, `[TYPE_<id>]`: its value, or the code of why it stays a tag. */
function sideValue(side: PairSide): TagValue {
    const tag = `[${side.type}_${side.id}]`;
    return side.code === 'value' ? { tag, value: side.value as string } : { tag, reason: side.code };
}

/**
 * A list rendered, its frame already its places: each identity's forms' values as its `values`; of records read, those held as `unsure` and
 * how many the judge is unsure of in all as `unsureOf`, 0 where none is held, and neither where no record is. Its records the masker's
 * places exactly or none: those held first, each of one count, which is no fewer than they are -- else reply_not_for_result.
 */
function listOpened(result: Record<string, unknown>, frame: readonly FrameSection[]):
    { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly code: ReplyRefusal } {
    const records = frame.flatMap((section) => (section.pair === undefined ? [] : [section.pair]));
    const held = records.filter((pair): pair is Extract<FramePair, { readonly held: true }> => pair.held);
    const of = held[0]?.of ?? 0;
    if (records.slice(held.length).some((pair) => pair.held) || held.some((pair) => pair.of !== of) || of < held.length) return { ok: false, code: 'reply_not_for_result' };
    const forms = frame.filter((section) => section.place === 'form');
    let at = 0;
    const data = (Array.isArray(result.data) ? result.data : []).map((row: unknown) => {
        if (!isObject(row)) return row;
        const taken = forms.slice(at, at + formsOf(row));
        at += taken.length;
        return { ...row, values: taken.flatMap((section) => section.slots.map(valueOf)) };
    });
    const unsure: UnsurePair[] = held.map((pair) => ({ identity: pair.a.id, other: pair.b.id, score: pair.score, threshold: pair.threshold, values: [sideValue(pair.a), sideValue(pair.b)] }));
    return { ok: true, result: { ...result, data, ...(records.length === 0 ? {} : { unsure, unsureOf: of }) } };
}

/**
 * An answer as its reader reads it: its values beside its tags; the place of a release's part, the core's member, giving way to what the
 * release found of the question, as its model wrote it, beside each distinct tag of its text its slot's value or reason, else not_held --
 * nothing where it found none.
 */
function answerOpened(member: Record<string, unknown>, values: TagValue[] | undefined, part: FrameSection | undefined): Record<string, unknown> {
    const { part: _place, ...opened } = member;
    const found = part?.part;
    const slots = new Map((part?.slots ?? []).map((slot) => [slot.tag, valueOf(slot)]));
    const releasedPart = found === undefined || found.text === '' ? {}
        : { releasedPart: { from: found.from, text: found.text, values: tagsIn(found.text).map((tag): TagValue => slots.get(tag) ?? { tag, reason: 'not_held' }) } };
    return { ...(part === undefined ? member : opened), ...(values === undefined ? {} : { values }), ...releasedPart };
}

/**
 * A released answer as its reader reads it (packages/seal, releasedMember), and beside each distinct tag and handle of its text, in the order
 * it first stands, its slot's value or reason, else not_held. A member of the core's no answer of today has, as a later release may add one,
 * as it came; one its rendering alone gives (RELEASED_BY_RENDERING) left out, whether the rendering gives it or not.
 */
function releasedOpened(member: ReleasedAnswerMember, section: FrameSection): Record<string, unknown> {
    const opened = sealedReleasedMember(member, section.released as ReleasedTail);
    const added = Object.entries(member).filter(([name]) => name !== 'released' && !RELEASED_BY_RENDERING.has(name));
    const slots = new Map(section.slots.map((slot) => [slot.tag, valueOf(slot)]));
    return { ...opened, ...Object.fromEntries(added), values: tagsIn(opened.text).map((tag): TagValue => slots.get(tag) ?? { tag, reason: 'not_held' }) };
}

/**
 * The values a rendered result carries, in the frame's order of places: every row's text's -- a listed identity's forms' --, then every
 * row's brief's, an answer's, a plan's steps', then the sides of a list's pairs, then the words of what displaces each row, then the values
 * beside each row's statement.
 */
function carried(result: unknown): TagValue[] {
    if (!isObject(result)) return [];
    const rows = (Array.isArray(result.data) ? result.data : []).filter(isObject);
    const lists: unknown[] = [...rows.map((row) => row.values), ...rows.map((row) => row.briefValues)];
    if (isObject(result.answer)) lists.push(result.answer.values);
    if (isObject(result.data)) lists.push(result.data.values);
    if (Array.isArray(result.unsure)) lists.push(...result.unsure.filter(isObject).map((pair) => pair.values));
    lists.push(...rows.map((row) => row.nowValues), ...rows.map((row) => row.besideValues));
    return lists.flatMap((list) => (Array.isArray(list) ? list.filter((v): v is TagValue => isObject(v) && typeof v.tag === 'string') : []));
}

/**
 * A text of the client's own beside the values the rendered results it received carry: each distinct tag and handle of
 * the text, in the order it first stands, with the first value one of them carries for it, else the first reason one gives, else
 * not_held -- no result it received holds that tag. No request: the values are those already received.
 */
export function render(text: string, received: readonly unknown[]): TagValue[] {
    const all = received.flatMap(carried);
    return tagsIn(text).map((tag) => {
        const given = all.filter((v) => v.tag === tag);
        return given.find((v) => 'value' in v) ?? given[0] ?? { tag, reason: 'not_held' };
    });
}

/** What a person reads beside a tag no writing the search may read holds -- a value only another Space of the reader holds among them. */
export const NOT_HELD_WORDS = '(not available in this search)';

/**
 * A text with each tag beside a value shown in its place, a tag no writing the search may read holds with the words that say so, and every
 * other tag as it stands: what a person reads.
 */
export function shownText(text: string, values: readonly TagValue[]): string {
    const shown = new Map(values.flatMap((v) => ('value' in v ? [[v.tag, v.value] as const] : v.reason === 'not_held' ? [[v.tag, `${v.tag} ${NOT_HELD_WORDS}`] as const] : [])));
    let out = '';
    let from = 0;
    const spans: Array<readonly [number, number, string]> = [];
    for (const tag of parseTags(text)) if (tag.kind !== 'pending') spans.push([tag.start, tag.end, text.slice(tag.start, tag.end)]);
    for (const match of text.matchAll(HANDLES)) spans.push([match.index, match.index + match[0].length, match[0]]);
    spans.sort((a, b) => a[0] - b[0]);
    for (const [start, end, tag] of spans) {
        if (start < from) continue;
        out += text.slice(from, start) + (shown.get(tag) ?? tag);
        from = end;
    }
    return out + text.slice(from);
}
