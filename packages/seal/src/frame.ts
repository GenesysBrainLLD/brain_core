// The frame of gbreply/1 (docs/architecture/formats/client.md, "The rendered reply, gbreply/1"): the plaintext a rendering seals for the reply
// key. Each place of the masked result -- a row's text, its brief, an answer's text, a plan's steps, a released answer, a release's part,
// a listed identity's form -- holds its distinct tags and handles beside their values, or the code of why each stays a tag; each slot as
// wide as its family's cap, a handle's result laid out in typed fields at the width its kind and its rows give, and a released answer's
// text, where it comes from and what it rests on at the width its candidates give, whatever the values, so that the frame's length is
// fixed by what the masked result shows. One copy of the layout: the masker writes it, the clients read it, and
// packages/client/vectors.json holds both to it.

import { tagAt } from '../../gbtag/src/grammar.ts';
import { RELEASED_FROM, RELEASED_TEXT_BYTES, RESULT_TAG, type ReleasedAnswerMember, type ReleasedFrom, type ResultKind } from '../../masker-wire/src/answer.ts';
import { FAMILY_CAPS, FRAME_CODES, type FrameCode } from './formats.ts';
import { UNIT_BYTES, unitPlace, writeUnit } from './units.ts';

/**
 * The places of a masked result a frame renders, by their byte from 1: a row's text, a row's brief, an answer's text, a plan's steps, a
 * released answer, a release's part beside an answer, a form of a listed identity, a pair of identities the judge is unsure of, the words
 * of the statement that displaces a row, the values that stand beside a row's statement.
 */
export const FRAME_PLACES = Object.freeze(['text', 'brief', 'answer', 'steps', 'released', 'part', 'form', 'pair', 'now', 'beside'] as const);
export type FramePlace = (typeof FRAME_PLACES)[number];

/** A handle's kind by its byte: none (0) for a handle no result stands behind, then a number, a yes or no, rows. */
const HANDLE_KINDS: readonly (ResultKind | null)[] = [null, 'number', 'boolean', 'rows'];

/** A handle as a frame names it: its result's kind and the size of its public input, none and 0 where no result stands behind it. */
export type FrameHandle = { readonly kind: ResultKind | null; readonly of: number };

/** The branch a choice took, its condition's yes or its no; none for every other result, and for a choice on a condition not defined. */
export type Branch = 'yes' | 'no' | null;

/**
 * A computed result as a frame carries it, defined: the operands or rows it rests on (`all`) and those it could not read (`unread`); a
 * number and its unit, a yes or a no, or each row of its input in its place -- its rank among those it chose, 0 where it chose none, and
 * the value and unit of a row chosen, a row not chosen read back with none, whatever it was given --; and a choice's branch.
 */
export type HandleResult =
    | { readonly kind: 'number'; readonly unread: number; readonly all: number; readonly value: number; readonly unit: string; readonly branch: Branch }
    | { readonly kind: 'boolean'; readonly unread: number; readonly all: number; readonly answer: 'yes' | 'no'; readonly branch: Branch }
    | {
        readonly kind: 'rows'; readonly unread: number; readonly all: number;
        readonly rows: ReadonlyArray<{ readonly rank: number; readonly value: number; readonly unit: string }>; readonly branch: Branch;
    };

/** A result not defined, a number or a yes or no (a rows result always is): what it read, as a defined one counts it, and a choice's branch. */
export type UndefinedResult = { readonly kind: 'number' | 'boolean'; readonly unread: number; readonly all: number; readonly branch: Branch };

/**
 * A slot: the tag or the handle, the code, the value where the code is `value` -- a tag's text, a handle's result --, a handle's counts and
 * branch where it is `undefined`; a handle's kind and size.
 */
export type FrameSlot = {
    readonly tag: string; readonly code: FrameCode; readonly value?: string; readonly result?: HandleResult | UndefinedResult; readonly handle?: FrameHandle;
};

/** Which of each list of a released answer's candidates it rests on and holds, in their order: rows, reads not whole, units stated twice, handles. */
export type ReleasedPicks = { readonly rows: readonly boolean[]; readonly reads: readonly boolean[]; readonly units: readonly boolean[]; readonly handles: readonly boolean[] };

/**
 * A released answer after its slots: where it comes from, whether it is complete, how many units stated twice its computations count where
 * they count more than they show (0 where none), its text as its model wrote it, and its picks among its candidates.
 */
export type ReleasedTail = { readonly from: ReleasedFrom; readonly complete: boolean; readonly total: number; readonly text: string; readonly picks: ReleasedPicks };
/**
 * What a direct answer's release found of its question where it left a part, beside the answer the agent read on to: where it comes from
 * and its text as its model wrote it; its text empty where it found none, or none was kept.
 */
export type ReleasedPart = { readonly from: ReleasedFrom; readonly text: string };
/** The types a pair's side names, by their byte from 1: a name's, the identities the judge reads. */
export const PAIR_TYPES = Object.freeze(['PERSON', 'ORGANIZATION', 'LOCATION'] as const);
export type PairType = (typeof PAIR_TYPES)[number];

/** A side of a pair: its identity's id, its type, and its value or the code of why it stays a tag, as a slot's. */
export type PairSide = { readonly id: string; readonly type: PairType; readonly code: Exclude<FrameCode, 'undefined'>; readonly value?: string };

/**
 * A pair of identities the judge is unsure of, or none past them: how many it is unsure of in all, the threshold and the pair's score, its
 * sides, the smaller id first.
 */
export type FramePair = { readonly held: false }
    | { readonly held: true; readonly of: number; readonly threshold: number; readonly score: number; readonly a: PairSide; readonly b: PairSide };

export type FrameSection = {
    readonly place: FramePlace; readonly index: number; readonly slots: readonly FrameSlot[]; readonly released?: ReleasedTail; readonly part?: ReleasedPart;
    readonly pair?: FramePair;
};

/** A released answer's bytes before its text: its from, its completeness, its total; and its text's length. */
const RELEASED_HEAD = 1 + 1 + 4 + 2;
/** The counts of its four lists of candidates. */
const RELEASED_COUNTS = 4 * 2;
const pickLists = (picks: ReleasedPicks) => [picks.rows, picks.reads, picks.units, picks.handles] as const;

/** A released answer's bytes after its slots: its head, its text at RELEASED_TEXT_BYTES, its counts and a byte for each candidate. */
export const releasedBytes = (picks: ReleasedPicks): number => RELEASED_HEAD + RELEASED_TEXT_BYTES + RELEASED_COUNTS + pickLists(picks).reduce((n, list) => n + list.length, 0);

/** A release's part's bytes after its slots, whatever it holds: its from, its text's length, its text at RELEASED_TEXT_BYTES. */
export const PART_BYTES = 1 + 2 + RELEASED_TEXT_BYTES;

/** A side's value at the widest cap of a name's family, whatever its type: no type moves a pair's bytes. */
const PAIR_VALUE_BYTES = Math.max(...PAIR_TYPES.map((type) => FAMILY_CAPS[type] as number));

/** A side's bytes: its id, its type, its code, its value's length and its value at PAIR_VALUE_BYTES. */
const SIDE_BYTES = 16 + 1 + 1 + 2 + PAIR_VALUE_BYTES;

/** A pair's bytes after its section's head, whatever it holds: whether one is held, how many, the threshold, the score and its sides. */
export const PAIR_BYTES = 1 + 4 + 8 + 8 + 2 * SIDE_BYTES;

const HEX16 = /^[0-9a-f]{16}$/;
const isScore = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1 && minusZero(n) === 0;

/** Whether a side holds its rules: an id, a type of a name, a code of a tag's but undefined, a value where it says one, at most its family's cap. */
function holdsSide(side: PairSide): boolean {
    const code = side.code as FrameCode;
    if (!HEX16.test(side.id) || !(PAIR_TYPES as readonly string[]).includes(side.type) || code === 'undefined' || !FRAME_CODES.includes(code)) return false;
    if (side.code !== 'value') return side.value === undefined;
    const bytes = side.value === undefined ? 0 : encoder.encode(side.value).length;
    return bytes >= 1 && bytes <= (FAMILY_CAPS[side.type] as number);
}

/** Whether a pair holds its rules: none, or how many the judge is unsure of from one, a threshold and a score of 0 to 1, two sides apart in order. */
function holdsPair(pair: FramePair): boolean {
    if (!pair.held) return Object.keys(pair).length === 1;
    return isCount(pair.of) && pair.of >= 1 && isScore(pair.threshold) && isScore(pair.score) && holdsSide(pair.a) && holdsSide(pair.b) && pair.a.id < pair.b.id;
}

/** Whether a release's part holds its rules: from one of RELEASED_FROM, a text of RELEASED_TEXT_BYTES at most; none the memory's. */
function holdsPart(part: ReleasedPart): boolean {
    const bytes = encoder.encode(part.text).length;
    return (RELEASED_FROM as readonly unknown[]).includes(part.from) && bytes <= RELEASED_TEXT_BYTES && (bytes > 0 || part.from === 'memory');
}

/**
 * Whether a released answer holds its rules: from one of RELEASED_FROM; complete only for the memory's, resting on no read that is not
 * whole; a text of one byte to RELEASED_TEXT_BYTES; a row, a read or a unit picked only by an answer of the memory, which rests on a row or
 * a handle; a total only past the units picked; each list within 16 bits.
 */
function holdsReleased(tail: ReleasedTail): boolean {
    const memory = tail.from === 'memory';
    const count = (list: readonly boolean[]) => list.filter((pick) => pick).length;
    const { rows, reads, units, handles } = tail.picks;
    const bytes = encoder.encode(tail.text).length;
    return (RELEASED_FROM as readonly unknown[]).includes(tail.from)
        && (!tail.complete || (memory && count(reads) === 0)) && bytes >= 1 && bytes <= RELEASED_TEXT_BYTES
        && (memory || count(rows) + count(reads) + count(units) === 0)
        && (!memory || count(rows) + count(handles) > 0)
        && Number.isInteger(tail.total) && tail.total >= 0 && tail.total <= 0xffffffff && (tail.total === 0 || (count(units) > 0 && tail.total > count(units)))
        && pickLists(tail.picks).every((list) => list.length <= 0xffff);
}

/** A row of a rows result: its rank, its value, its unit. */
const ROW_BYTES = 4 + 8 + UNIT_BYTES;
/** The counts every result starts with, its unread and its all. */
const COUNTS_BYTES = 8;
const BRANCHES = [null, 'yes', 'no'] as const;
const ANSWERS = ['no', 'yes'] as const;

/** A handle's width: the bytes of its result's fields -- the counts, then a number and its unit, a yes or no, or its rows -- and its branch. */
export function handleWidth(handle: FrameHandle): number {
    switch (handle.kind) {
        case null: return 0;
        case 'number': return COUNTS_BYTES + 8 + UNIT_BYTES + 1;
        case 'boolean': return COUNTS_BYTES + 1 + 1;
        case 'rows': return COUNTS_BYTES + ROW_BYTES * handle.of + 1;
    }
}

/** Where a result's branch stands among its `width` bytes: its last. */
const branchAt = (width: number): number => width - 1;

/** A number as a result shows it, with its unit: a percent's beside it, any other after a space; ECMAScript's shortest form of its value. */
const numberShown = (value: number, unit: string): string => (unit === '' ? String(value) : unit === '%' ? `${value}%` : `${value} ${unit}`);

/** What a result's text says after its value: what it did not read, and a choice's branch, in that order. */
function notesOf(result: HandleResult): string[] {
    return [...(result.unread === 0 ? [] : [`${result.all - result.unread} of ${result.all} read`]), ...(result.branch === null ? [] : [`the condition's ${result.branch}`])];
}

/**
 * A result as a person reads it, the text the edge and a client show: a number and its unit, or yes or no; the values of the rows chosen
 * in their rank's order, or none, and how many of how many; then what it did not read and a choice's branch.
 */
export function handleShown(result: HandleResult): string {
    const notes = notesOf(result);
    const after = notes.length === 0 ? '' : ` (${notes.join(', ')})`;
    switch (result.kind) {
        case 'number': return `${numberShown(result.value, result.unit)}${after}`;
        case 'boolean': return `${result.answer}${after}`;
        case 'rows': {
            const chosen = result.rows.filter((row) => row.rank > 0).sort((a, b) => a.rank - b.rank);
            return `${chosen.length === 0 ? 'none' : chosen.map((row) => numberShown(row.value, row.unit)).join('; ')} (${[`${chosen.length} of ${result.rows.length} rows`, ...notes].join(', ')})`;
        }
    }
}

/** The family a tag's text names, the whole text one tag of gbtag/1's strict grammar: its type, a card's CARD; none for any other text. */
export function familyOf(tag: string): string | null {
    const read = tagAt(tag, 0);
    if (read === null || read.end !== tag.length || read.kind === 'pending') return null;
    return read.kind === 'card' ? 'CARD' : read.type;
}

const isHandle = (tag: string): boolean => RESULT_TAG.test(tag);

/** A slot's width: its family's cap, or its handle's; none for a text that is neither a tag nor a handle. */
function widthOf(tag: string, handle: FrameHandle | undefined): number | null {
    if (isHandle(tag)) return handle === undefined ? null : handleWidth(handle);
    const family = familyOf(tag);
    return family === null || handle !== undefined ? null : FAMILY_CAPS[family] ?? null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
/** A value a result holds: finite, never -0, so that a result has one encoding; read by arithmetic whatever number it is. */
const isValue = (n: unknown): n is number => typeof n === 'number' && (+Number.isFinite(n) & (1 - minusZero(n))) === 1;

/** The eight bytes a number's bits are read through. */
const BITS = new DataView(new ArrayBuffer(8));
/** 1 for -0, 0 for any other number: its bits compared with the sign's alone, the same steps whatever it is. */
function minusZero(n: number): number {
    BITS.setFloat64(0, n);
    return +(((BITS.getUint32(0) ^ 0x80000000) | BITS.getUint32(4)) === 0);
}
/** The counts of a result and its branch, as every result holds them: unread up to all, a branch of the three. */
const holdsCounts = (result: { readonly unread: unknown; readonly all: unknown; readonly branch: unknown }): boolean => isCount(result.unread) && isCount(result.all)
    && result.unread <= result.all && (BRANCHES as readonly unknown[]).includes(result.branch);

/**
 * Whether a unit is one a frame holds: written, one of the units' table (units.ts), found by the same steps whatever it is; read back, the
 * text its bytes were read as (readUnit).
 */
const isUnit = (unit: unknown, read: boolean): boolean => typeof unit === 'string' && (read || unitPlace(unit) >= 0);

/**
 * Whether `result` is one the layout holds for `handle`: its kind, its counts and branch, its fields, its rows each in their place and ranked
 * once; `read`, one read back from a frame, whose rows not chosen hold no value and no unit.
 */
function holdsResult(result: HandleResult, handle: FrameHandle, read: boolean): boolean {
    if (result.kind !== handle.kind || !holdsCounts(result)) return false;
    switch (result.kind) {
        case 'number': return isValue(result.value) && isUnit(result.unit, read);
        case 'boolean': return result.answer === 'yes' || result.answer === 'no';
        case 'rows': return result.all <= handle.of && result.rows.length === handle.of && rowsHold(result.rows, read);
    }
}

/**
 * Whether a rows result's rows hold the layout -- each rank a count, the chosen ones 1 to their count each once, every row a value and a unit,
 * none where one read back was not chosen --, by the same steps for every row whatever it chose: one pass over the rows, each rank read and
 * checked once, its verdict folded by arithmetic, and one over the ranks, no list of the chosen made, so that a frame takes its size's time.
 */
function rowsHold(rows: HandleResultRows, read: boolean): boolean {
    let chosen = 0;
    let held = 1;
    const back = +read;
    const seen = new Uint32Array(rows.length + 1);
    for (const { rank, value, unit } of rows) {
        const counted = isCount(rank);
        const named = isUnit(unit, read);
        // A rank or unit of no layout read as none, its row refused by `held`, so that the arithmetic below runs on counts and texts alone.
        const at = counted ? rank : 0;
        const ranked = +(at !== 0);
        held &= +counted & +isValue(value) & +named & (ranked | (1 - back) | (+(value === 0) & +((named ? unit : '').length === 0)));
        chosen += ranked;
        // A rank past those chosen is counted at a place none may hold, one past the rows leaves a chosen place empty: both refused below.
        const place = at & (0 - +(at <= rows.length));
        seen[place] = (seen[place] as number) + 1;
    }
    for (let rank = 1; rank <= rows.length; rank++) held &= +(seen[rank] === +(rank <= chosen));
    return held === 1;
}

type HandleResultRows = Extract<HandleResult, { readonly kind: 'rows' }>['rows'];

/** Whether `result` is a result not defined the layout holds for `handle`: of a number or a yes or no, its kind's, its counts and branch alone. */
const holdsUndefined = (result: UndefinedResult, handle: FrameHandle): boolean => (handle.kind === 'number' || handle.kind === 'boolean')
    && result.kind === handle.kind && holdsCounts(result) && Object.keys(result).length === 4;

/**
 * A value as a slot holds it: a tag's UTF-8, too_long where it is past its slot's width, which no value moves; a handle's result whole, or,
 * not defined, its counts and branch.
 */
export function slotOf(
    tag: string,
    rendered: { readonly value: string } | { readonly result: HandleResult } | { readonly reason: Exclude<FrameCode, 'value' | 'undefined'> }
        | { readonly reason: 'undefined'; readonly result: UndefinedResult },
    handle?: FrameHandle,
): FrameSlot {
    const width = widthOf(tag, handle);
    if (width === null) throw new TypeError(`no tag or handle of a frame: ${tag}`);
    const base = handle === undefined ? { tag } : { tag, handle };
    if ('reason' in rendered) {
        if (rendered.reason !== 'undefined') return { ...base, code: rendered.reason };
        if (handle === undefined || !('result' in rendered) || !holdsUndefined(rendered.result, handle)) throw new TypeError(`a result not defined of no layout: ${tag}`);
        return { ...base, code: 'undefined', result: rendered.result };
    }
    if ('result' in rendered) {
        if (handle === undefined || !holdsResult(rendered.result, handle, false)) throw new TypeError(`a handle's result of no layout: ${tag}`);
        return { ...base, code: 'value', result: rendered.result };
    }
    if (handle !== undefined) throw new TypeError(`a handle's value is its result: ${tag}`);
    return encoder.encode(rendered.value).length > width ? { ...base, code: 'too_long' } : { ...base, code: 'value', value: rendered.value };
}

/** The bytes a slot takes, whatever its value: its tag, its code, a tag's length or a handle's kind and size, and its width. */
function slotBytes(tag: string, handle: FrameHandle | undefined): number {
    const width = widthOf(tag, handle);
    if (width === null) throw new TypeError(`no tag or handle of a frame: ${tag}`);
    return 1 + tag.length + 1 + (handle === undefined ? 2 : 1 + 4) + width;
}

/** A frame's length, of its places, their tags and handles and a released answer's candidates alone: what the core counts before a value opens. */
export function frameBytes(sections: ReadonlyArray<{
    readonly slots: ReadonlyArray<Pick<FrameSlot, 'tag' | 'handle'>>; readonly released?: Pick<ReleasedTail, 'picks'>; readonly part?: unknown; readonly pair?: unknown;
}>): number {
    return sections.reduce((n, section) => n + 5 + section.slots.reduce((m, slot) => m + slotBytes(slot.tag, slot.handle), 0)
        + (section.released === undefined ? 0 : releasedBytes(section.released.picks)) + (section.part === undefined ? 0 : PART_BYTES)
        + (section.pair === undefined ? 0 : PAIR_BYTES), 0);
}

/**
 * Whether `sections` are in the frame's order, a place and its index once each: by place, then by index; a release's part's index 0 alone. A
 * released answer's index is its place's: a search's and a turn's 0, a history's its message's, which its reader holds to the masked result.
 */
function inOrder(sections: readonly FrameSection[]): boolean {
    return sections.every((s, i) => {
        if (s.place === 'part' && s.index !== 0) return false;
        if (i === 0) return true;
        const last = sections[i - 1] as FrameSection;
        const [a, b] = [FRAME_PLACES.indexOf(last.place), FRAME_PLACES.indexOf(s.place)];
        return a < b || (a === b && last.index < s.index);
    });
}

/** A result's fields written at `at` of `out`, `width` its handle's: the counts first, its branch last; a result not defined its counts and branch alone. */
function writeResult(out: Uint8Array, view: DataView, at: number, width: number, result: HandleResult | UndefinedResult, defined: boolean): void {
    view.setUint32(at, result.unread);
    view.setUint32(at + 4, result.all);
    out[at + branchAt(width)] = BRANCHES.indexOf(result.branch);
    if (!defined) return;
    let next = at + COUNTS_BYTES;
    const unit = (text: string) => {
        writeUnit(unitPlace(text), out, next);
        next += UNIT_BYTES;
    };
    const whole = result as HandleResult;
    switch (whole.kind) {
        case 'number':
            view.setFloat64(next, whole.value);
            next += 8;
            unit(whole.unit);
            return;
        case 'boolean':
            out[next] = ANSWERS.indexOf(whole.answer);
            return;
        case 'rows':
            // Every row's value and unit written in its place's order, the unit's 8 bytes copied from the units' table, a row not chosen's
            // bytes then masked to none, +0 and no unit: the same steps and the same writes whatever rows the result chose and their units.
            for (const { rank, value, unit: written } of whole.rows) {
                const kept = 0xff & (0 - +(rank !== 0));
                view.setUint32(next, rank);
                view.setFloat64(next + 4, value);
                writeUnit(unitPlace(written), out, next + 12);
                for (let k = next + 4; k < next + ROW_BYTES; k++) out[k] = (out[k] as number) & kept;
                next += ROW_BYTES;
            }
    }
}

/** The frame of `sections`, each slot at its width; a TypeError for one that breaks the layout's rules, none of which a value decides. */
export function encodeFrame(sections: readonly FrameSection[]): Uint8Array {
    if (!inOrder(sections)) throw new TypeError('a frame\'s places in their order, each once');
    const out = new Uint8Array(frameBytes(sections));
    const view = new DataView(out.buffer);
    let at = 0;
    for (const section of sections) {
        if (!Number.isInteger(section.index) || section.index < 0 || section.index > 0xffff || section.slots.length > 0xffff) throw new TypeError('a place\'s index and slots fit 16 bits');
        out[at] = FRAME_PLACES.indexOf(section.place) + 1;
        view.setUint16(at + 1, section.index);
        view.setUint16(at + 3, section.slots.length);
        at += 5;
        const tags = new Set<string>();
        for (const slot of section.slots) {
            const width = widthOf(slot.tag, slot.handle) as number;
            if (tags.has(slot.tag) || slot.tag.length > 0xff) throw new TypeError('a place\'s tags each once');
            tags.add(slot.tag);
            out[at] = slot.tag.length;
            out.set(encoder.encode(slot.tag), at + 1);
            at += 1 + slot.tag.length;
            out[at] = FRAME_CODES.indexOf(slot.code);
            at += 1;
            if (slot.handle === undefined) {
                const value = slot.code === 'value' && slot.value !== undefined ? encoder.encode(slot.value) : null;
                if ((slot.code === 'value') !== (value !== null && value.length > 0) || (value !== null && value.length > width) || slot.result !== undefined
                    || slot.code === 'undefined') throw new TypeError(`a slot's value: ${slot.tag}`);
                view.setUint16(at, value?.length ?? 0);
                if (value !== null) out.set(value, at + 2);
                at += 2 + width;
                continue;
            }
            const { handle } = slot;
            if (handle.kind === null && (slot.code !== 'not_held' || handle.of !== 0)) throw new TypeError('a handle of no result stays a tag, not_held');
            const carries = slot.code === 'value' || slot.code === 'undefined';
            if (slot.code === 'too_long' || carries !== (slot.result !== undefined) || slot.value !== undefined
                || (slot.code === 'value' && !holdsResult(slot.result as HandleResult, handle, false))
                || (slot.code === 'undefined' && !holdsUndefined(slot.result as UndefinedResult, handle))) throw new TypeError(`a handle's result: ${slot.tag}`);
            out[at] = HANDLE_KINDS.indexOf(handle.kind);
            view.setUint32(at + 1, handle.of);
            at += 5;
            if (slot.result !== undefined) writeResult(out, view, at, width, slot.result, slot.code === 'value');
            at += width;
        }
        if ((section.place === 'released') !== (section.released !== undefined)) throw new TypeError('a released answer\'s place, and it alone, holds its text');
        if ((section.place === 'part') !== (section.part !== undefined)) throw new TypeError('a release\'s part\'s place, and it alone, holds its part');
        if ((section.place === 'pair') !== (section.pair !== undefined) || (section.pair !== undefined && section.slots.length !== 0)) {
            throw new TypeError('a pair\'s place, and it alone, holds a pair, and no slot');
        }
        if (section.released !== undefined) at = writeReleased(out, view, at, section.released);
        if (section.part !== undefined) at = writePart(out, view, at, section.part);
        if (section.pair !== undefined) at = writePair(out, view, at, section.pair);
    }
    return out;
}

/** A released answer written at `at` of `out`: its head, its text and the zeros after it, its counts, its picks; where the next section starts. */
function writeReleased(out: Uint8Array, view: DataView, at: number, tail: ReleasedTail): number {
    if (!holdsReleased(tail)) throw new TypeError('a released answer of no layout');
    const text = encoder.encode(tail.text);
    out[at] = RELEASED_FROM.indexOf(tail.from);
    out[at + 1] = tail.complete ? 1 : 0;
    view.setUint32(at + 2, tail.total);
    view.setUint16(at + 6, text.length);
    out.set(text, at + RELEASED_HEAD);
    let next = at + RELEASED_HEAD + RELEASED_TEXT_BYTES;
    for (const list of pickLists(tail.picks)) {
        view.setUint16(next, list.length);
        next += 2;
    }
    for (const list of pickLists(tail.picks)) for (const pick of list) out[next++] = pick ? 1 : 0;
    return next;
}

/** A release's part written at `at` of `out`: its from, its text's length, its text and the zeros after it; where the next section starts. */
function writePart(out: Uint8Array, view: DataView, at: number, part: ReleasedPart): number {
    if (!holdsPart(part)) throw new TypeError('a release\'s part of no layout');
    const text = encoder.encode(part.text);
    out[at] = RELEASED_FROM.indexOf(part.from);
    view.setUint16(at + 1, text.length);
    out.set(text, at + 3);
    return at + PART_BYTES;
}

/** A pair written at `at` of `out`: none all zeros; else whether held, how many, the threshold, the score, each side; where the next section starts. */
function writePair(out: Uint8Array, view: DataView, at: number, pair: FramePair): number {
    if (!holdsPair(pair)) throw new TypeError('a pair of no layout');
    if (!pair.held) return at + PAIR_BYTES;
    out[at] = 1;
    view.setUint32(at + 1, pair.of);
    view.setFloat64(at + 5, pair.threshold);
    view.setFloat64(at + 13, pair.score);
    [pair.a, pair.b].forEach((side, k) => {
        const from = at + 21 + k * SIDE_BYTES;
        out.set(encoder.encode(side.id), from);
        out[from + 16] = PAIR_TYPES.indexOf(side.type) + 1;
        out[from + 17] = FRAME_CODES.indexOf(side.code);
        const value = side.value === undefined ? new Uint8Array() : encoder.encode(side.value);
        view.setUint16(from + 18, value.length);
        out.set(value, from + 20);
    });
    return at + PAIR_BYTES;
}

/** A side read back from `at`, strictly: an id of lowercase hex, a type and a code of their lists, a value of its length and zeros after it; null otherwise. */
function readSide(bytes: Uint8Array, view: DataView, at: number): PairSide | null {
    const id = String.fromCharCode(...bytes.subarray(at, at + 16));
    const type = PAIR_TYPES[(bytes[at + 16] as number) - 1];
    const code = FRAME_CODES[bytes[at + 17] as number];
    const length = view.getUint16(at + 18);
    if (type === undefined || code === undefined || code === 'undefined' || length > PAIR_VALUE_BYTES || (code === 'value') !== (length > 0)) return null;
    if (bytes.subarray(at + 20 + length, at + SIDE_BYTES).some((b) => b !== 0)) return null;
    let value: string | undefined;
    if (code === 'value') {
        try {
            value = decoder.decode(bytes.subarray(at + 20, at + 20 + length));
        } catch {
            return null;
        }
    }
    const side: PairSide = { id, type, code, ...(value === undefined ? {} : { value }) };
    return holdsSide(side) ? side : null;
}

/** A pair read back from `at`, strictly: none every byte zero, else held, its counts, its threshold, its score and its sides holding its rules; null otherwise. */
function readPair(bytes: Uint8Array, view: DataView, at: number): FramePair | null {
    if (at + PAIR_BYTES > bytes.length) return null;
    const held = bytes[at] as number;
    if (held === 0) return bytes.subarray(at, at + PAIR_BYTES).some((b) => b !== 0) ? null : { held: false };
    if (held !== 1) return null;
    const a = readSide(bytes, view, at + 21);
    const b = readSide(bytes, view, at + 21 + SIDE_BYTES);
    if (a === null || b === null) return null;
    const pair: FramePair = { held: true, of: view.getUint32(at + 1), threshold: view.getFloat64(at + 5), score: view.getFloat64(at + 13), a, b };
    return holdsPair(pair) ? pair : null;
}

/** A unit read back: its UTF-8 up to its first 0, nothing but zeros after it; null for one that breaks that. */
function readUnit(bytes: Uint8Array): string | null {
    const end = bytes.indexOf(0);
    if (end >= 0 && bytes.subarray(end).some((b) => b !== 0)) return null;
    try {
        return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
    } catch {
        return null;
    }
}

/** A handle's result read back from its `width` bytes at `at`, strictly; null for any field that breaks the layout. */
function readResult(bytes: Uint8Array, view: DataView, at: number, handle: FrameHandle): HandleResult | null {
    if (handle.kind === null) return null;
    const unread = view.getUint32(at);
    const all = view.getUint32(at + 4);
    const branch = BRANCHES[bytes[at + branchAt(handleWidth(handle))] as number];
    if (branch === undefined) return null;
    let next = at + COUNTS_BYTES;
    let result: HandleResult;
    switch (handle.kind) {
        case 'number': {
            const unit = readUnit(bytes.subarray(next + 8, next + 8 + UNIT_BYTES));
            if (unit === null) return null;
            result = { kind: 'number', unread, all, value: view.getFloat64(next), unit, branch };
            break;
        }
        case 'boolean': {
            const answer = ANSWERS[bytes[next] as number];
            if (answer === undefined) return null;
            result = { kind: 'boolean', unread, all, answer, branch };
            break;
        }
        case 'rows': {
            const rows: Array<{ rank: number; value: number; unit: string }> = [];
            for (let n = 0; n < handle.of; n++, next += ROW_BYTES) {
                const unit = readUnit(bytes.subarray(next + 12, next + 12 + UNIT_BYTES));
                if (unit === null) return null;
                rows.push({ rank: view.getUint32(next), value: view.getFloat64(next + 4), unit });
            }
            result = { kind: 'rows', unread, all, rows, branch };
            break;
        }
    }
    return holdsResult(result, handle, true) ? result : null;
}

/** A result not defined read back from its `width` bytes at `at`: its counts and its branch, every field between them zero; null otherwise. */
function readUndefined(bytes: Uint8Array, view: DataView, at: number, handle: FrameHandle): UndefinedResult | null {
    if (handle.kind !== 'number' && handle.kind !== 'boolean') return null;
    const width = handleWidth(handle);
    const branch = BRANCHES[bytes[at + branchAt(width)] as number];
    if (branch === undefined || bytes.subarray(at + COUNTS_BYTES, at + branchAt(width)).some((b) => b !== 0)) return null;
    const result = { kind: handle.kind, unread: view.getUint32(at), all: view.getUint32(at + 4), branch };
    return holdsUndefined(result, handle) ? result : null;
}

/**
 * A frame read back, strictly: its places in order, each slot's tag one of gbtag/1's grammar or a handle, its code one of the set, a tag's
 * never undefined, a tag's value where the code says so alone, UTF-8 within its width, zeros after it; a handle's result of its layout at
 * `value`, its counts and branch alone at `undefined`, zeros otherwise, never too_long; nothing past the last slot. Null otherwise.
 */
export function decodeFrame(bytes: Uint8Array): FrameSection[] | null {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sections: FrameSection[] = [];
    let at = 0;
    const has = (n: number) => at + n <= bytes.length;
    while (at < bytes.length) {
        if (!has(5)) return null;
        const place = FRAME_PLACES[(bytes[at] as number) - 1];
        const index = view.getUint16(at + 1);
        const count = view.getUint16(at + 3);
        at += 5;
        if (place === undefined) return null;
        const slots: FrameSlot[] = [];
        const tags = new Set<string>();
        for (let n = 0; n < count; n++) {
            if (!has(1)) return null;
            const tagLength = bytes[at] as number;
            if (!has(1 + tagLength + 1)) return null;
            let tag: string;
            try {
                tag = decoder.decode(bytes.subarray(at + 1, at + 1 + tagLength));
            } catch {
                return null;
            }
            at += 1 + tagLength;
            const code = FRAME_CODES[bytes[at] as number];
            at += 1;
            if (code === undefined || tags.has(tag)) return null;
            tags.add(tag);
            if (isHandle(tag)) {
                if (!has(5)) return null;
                const kind = HANDLE_KINDS[bytes[at] as number];
                if (kind === undefined) return null;
                const handle: FrameHandle = { kind, of: view.getUint32(at + 1) };
                at += 5;
                if ((kind === null && (handle.of !== 0 || code !== 'not_held')) || code === 'too_long') return null;
                const width = handleWidth(handle);
                if (!has(width)) return null;
                let result: HandleResult | UndefinedResult | null = null;
                if (code === 'value' || code === 'undefined') {
                    result = code === 'value' ? readResult(bytes, view, at, handle) : readUndefined(bytes, view, at, handle);
                    if (result === null) return null;
                } else if (bytes.subarray(at, at + width).some((b) => b !== 0)) return null;
                at += width;
                slots.push({ tag, code, ...(result === null ? {} : { result }), handle });
                continue;
            }
            if (familyOf(tag) === null || code === 'undefined' || !has(2)) return null;
            const length = view.getUint16(at);
            at += 2;
            const width = widthOf(tag, undefined) as number;
            if (!has(width) || length > width || (code === 'value') !== (length > 0)) return null;
            if (bytes.subarray(at + length, at + width).some((b) => b !== 0)) return null;
            let value: string | undefined;
            if (code === 'value') {
                try {
                    value = decoder.decode(bytes.subarray(at, at + length));
                } catch {
                    return null;
                }
            }
            at += width;
            slots.push({ tag, code, ...(value === undefined ? {} : { value }) });
        }
        if (place === 'pair') {
            const pair = count === 0 ? readPair(bytes, view, at) : null;
            if (pair === null) return null;
            at += PAIR_BYTES;
            sections.push({ place, index, slots, pair });
            continue;
        }
        if (place === 'part') {
            const part = readPart(bytes, view, at);
            if (part === null) return null;
            at += PART_BYTES;
            sections.push({ place, index, slots, part });
            continue;
        }
        if (place !== 'released') {
            sections.push({ place, index, slots });
            continue;
        }
        const read = readReleased(bytes, view, at);
        if (read === null) return null;
        at = read.next;
        sections.push({ place, index, slots, released: read.tail });
    }
    return inOrder(sections) ? sections : null;
}

/** A release's part read back from `at`, strictly: its from of its list, its text UTF-8 of its length and zeros after it, holding its rules; null otherwise. */
function readPart(bytes: Uint8Array, view: DataView, at: number): ReleasedPart | null {
    if (at + PART_BYTES > bytes.length) return null;
    const from = RELEASED_FROM[bytes[at] as number];
    const length = view.getUint16(at + 1);
    if (length > RELEASED_TEXT_BYTES || bytes.subarray(at + 3 + length, at + PART_BYTES).some((b) => b !== 0)) return null;
    let text: string;
    try {
        text = decoder.decode(bytes.subarray(at + 3, at + 3 + length));
    } catch {
        return null;
    }
    const part = { from: from as ReleasedFrom, text };
    return holdsPart(part) ? part : null;
}

/**
 * A released answer read back from `at`, strictly: its from of its list, its completeness a 0 or a 1, its text UTF-8 of its length and
 * zeros after it, its counts and a 0 or a 1 for each pick, within the frame, holding its rules; null otherwise.
 */
function readReleased(bytes: Uint8Array, view: DataView, at: number): { readonly tail: ReleasedTail; readonly next: number } | null {
    if (at + RELEASED_HEAD + RELEASED_TEXT_BYTES + RELEASED_COUNTS > bytes.length) return null;
    const from = RELEASED_FROM[bytes[at] as number];
    const completeByte = bytes[at + 1] as number;
    const total = view.getUint32(at + 2);
    const length = view.getUint16(at + 6);
    if (from === undefined || completeByte > 1 || length > RELEASED_TEXT_BYTES) return null;
    const textAt = at + RELEASED_HEAD;
    if (bytes.subarray(textAt + length, textAt + RELEASED_TEXT_BYTES).some((b) => b !== 0)) return null;
    let text: string;
    try {
        text = decoder.decode(bytes.subarray(textAt, textAt + length));
    } catch {
        return null;
    }
    let next = textAt + RELEASED_TEXT_BYTES;
    const counts = [0, 1, 2, 3].map((k) => view.getUint16(next + 2 * k));
    next += RELEASED_COUNTS;
    if (next + counts.reduce((n, k) => n + k, 0) > bytes.length) return null;
    const lists: boolean[][] = [];
    for (const count of counts) {
        const list: boolean[] = [];
        for (let k = 0; k < count; k++, next++) {
            const pick = bytes[next] as number;
            if (pick > 1) return null;
            list.push(pick === 1);
        }
        lists.push(list);
    }
    const [rows, reads, units, handles] = lists as [boolean[], boolean[], boolean[], boolean[]];
    const tail: ReleasedTail = { from, complete: completeByte === 1, total, text, picks: { rows, reads, units, handles } };
    return holdsReleased(tail) ? { tail, next } : null;
}

/**
 * A released answer's member as its reader reads it (docs/architecture/formats/client.md, "The released answer"), but the values its reader puts
 * beside its text's tags: its text, stated where the memory's, its completeness, the candidates its part picks in their order, where it
 * comes from, and the member's want, reasoned, steps and marks unused.
 */
export function releasedMember(member: ReleasedAnswerMember, tail: ReleasedTail): Readonly<Record<string, unknown>> & { readonly text: string } {
    const picked = <T>(list: readonly T[], picks: readonly boolean[]): T[] => list.filter((_, at) => picks[at] === true);
    const { released: candidates } = member;
    const units = picked(candidates.unitsStatedTwice, tail.picks.units);
    return {
        want: member.want, text: tail.text, stated: tail.from === 'memory', complete: tail.complete,
        partialReads: picked(candidates.partialReads, tail.picks.reads), reasoned: member.reasoned, steps: member.steps,
        restsOn: picked(candidates.restsOn, tail.picks.rows), handles: picked(candidates.handles, tail.picks.handles), from: tail.from,
        ...(units.length === 0 ? {} : { unitsStatedTwice: units, ...(tail.total === 0 ? {} : { unitsStatedTwiceTotal: tail.total }) }),
        marksUnused: member.marksUnused,
    };
}
