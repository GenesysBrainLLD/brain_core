// The content of a computation's result, object kind 6 of gbc/1 (docs/architecture/formats/codec.md, "A computation's result"): what an operation on Tier 3
// values came to, in a layout whose length is a function of the result's kind and of the size of its public input alone, so that its blob
// tells nothing of a value -- a number, a yes or a no, or a mask and an order over a rows input: every row of the input in its place,
// selected or not, its rank, whether its value was read, the value and its unit, never the rows chosen; and, one fixed byte of every kind,
// the branch a choice took. Then a 0 byte and zeros to a multiple of 32. The parser is strict; nothing logs.

import { UNITS, UNIT_BYTES, readUnitPlace, unitPlace, writeUnit } from '../../../../packages/seal/src/units.ts';
import { refuse } from './refusal.ts';

/** A result's kind, as the channel names it: a number, a yes or no, a set of rows. */
export type ComputedKind = 'number' | 'boolean' | 'rows';

/** The counts every result carries: the operands or rows it rests on not read whole, an earlier result one operand, and all of them. */
export type ComputedCounts = { readonly unread: number; readonly all: number };

/** A number: defined or not, its value (0 when it is not), its unit ('' for none, `%`, a currency's code or sign); a choice's, its branch. */
export type ComputedNumber = ComputedCounts & {
    readonly kind: 'number'; readonly defined: boolean; readonly value: number; readonly unit: string; readonly branch?: ComputedBranch;
};

/** A yes or no, or undefined: a comparison neither side of which could be read, a choice whose condition is undefined; a choice's, its branch. */
export type ComputedBoolean = ComputedCounts & { readonly kind: 'boolean'; readonly state: 'undefined' | 'no' | 'yes'; readonly branch?: ComputedBranch };

/** A row of a rows input, in its place: whether the result selects it, its rank in the result's order (0 when not), its value as read. */
export type ComputedRow = { readonly selected: boolean; readonly rank: number; readonly read: boolean; readonly value: number; readonly unit: string };

/**
 * A mask and an order over a rows input: one row each of its places, `all` the rows of the input the operation read; a choice's, the branch
 * it took, whose input its places are -- none for any other rows result and for a choice whose condition is undefined.
 */
export type ComputedRows = ComputedCounts & { readonly kind: 'rows'; readonly rows: readonly ComputedRow[]; readonly branch?: ComputedBranch };

/** The branch of a choice: its condition's yes or its no. */
export type ComputedBranch = 'whenTrue' | 'whenFalse';

export type ComputationResult = ComputedNumber | ComputedBoolean | ComputedRows;

const COUNTS_BYTES = 8;
const ROW_BYTES = 1 + 4 + 1 + 8 + UNIT_BYTES;
const MOST_COUNT = 2 ** 32 - 1;
const STATES = ['undefined', 'no', 'yes'] as const;
/** Every result's last byte: 0 no branch, 1 a choice's yes, 2 its no. */
const BRANCHES: readonly (ComputedBranch | undefined)[] = [undefined, 'whenTrue', 'whenFalse'];
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Each unit's 8 bytes as two big-endian words, by its place, read once from the units' table (writeUnit): a layout writes a unit by two
 * words at its place, as fast whatever it is, where a copy byte by byte from places that alternate takes longer than from one.
 */
const UNIT_WORDS = new Uint32Array(UNITS.length * 2);
{
    const bytes = new Uint8Array(UNIT_BYTES);
    const view = new DataView(bytes.buffer);
    for (let place = 0; place < UNITS.length; place++) {
        writeUnit(place, bytes, 0);
        UNIT_WORDS[2 * place] = view.getUint32(0);
        UNIT_WORDS[2 * place + 1] = view.getUint32(4);
    }
}

/** The body's bytes of a result, by its kind and the size of its input alone (before its 0 byte and the padding). */
export function resultBodyBytes(kind: ComputedKind, of: number): number {
    switch (kind) {
        case 'number': return 1 + 8 + UNIT_BYTES + COUNTS_BYTES + 1;
        case 'boolean': return 1 + COUNTS_BYTES + 1;
        case 'rows': return COUNTS_BYTES + ROW_BYTES * of + 1;
    }
}

/** The padded content's bytes: the body, its 0 byte, zeros to the next multiple of 32 -- each a function of the kind and the size alone. */
export const resultContentBytes = (kind: ComputedKind, of: number): number => Math.ceil((resultBodyBytes(kind, of) + 1) / 32) * 32;

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MOST_COUNT;

/** A unit's place in the units' table (packages/seal/src/units.ts), by the same steps whatever it is: none, `%`, a currency's code, `$` or `¥`. */
function placeOf(unit: unknown): number {
    const place = typeof unit === 'string' ? unitPlace(unit) : -1;
    if (place < 0) refuse('bad_result', 'a unit is none, %, a currency\'s code, $ or ¥');
    return place;
}

function countsOf(result: ComputedCounts, most: number): void {
    if (!isCount(result.unread) || !isCount(result.all) || result.unread > result.all || result.all > most) refuse('bad_result', 'the counts: unread up to all');
}

/**
 * A value as the layout holds it: finite, and +0 for -0, so that a result has one encoding. It is read once into a float, which every check
 * after reads: a number held as a small integer or boxed is read otherwise by a step its shape decides, at each check.
 */
const VALUE = new Float64Array(1);
function valueOf(value: unknown): number {
    if (typeof value !== 'number') refuse('bad_result', 'a value is a finite number');
    VALUE[0] = value as number;
    const read = VALUE[0] as number;
    if (!Number.isFinite(read)) refuse('bad_result', 'a value is a finite number');
    return read + 0;
}

/** A boolean's state byte, 0 undefined, 1 no, 2 yes, by arithmetic over its three names: no search a state decides. */
function stateOf(state: unknown): number {
    const no = +(state === 'no');
    const yes = +(state === 'yes');
    if (+(state === 'undefined') + no + yes !== 1) refuse('bad_result', 'a boolean is undefined, no or yes');
    return no + 2 * yes;
}

/** A result's branch byte, 0 none, 1 a choice's yes, 2 its no, by arithmetic over its names. */
function markOf(branch: unknown): number {
    const yes = +(branch === 'whenTrue');
    const no = +(branch === 'whenFalse');
    if (+(branch === undefined) + yes + no !== 1) refuse('bad_result', 'a branch is a choice\'s yes or its no');
    return yes + 2 * no;
}

/**
 * A result's padded content, of exactly resultContentBytes(kind, of): what the computation hands the codec, checked whole. Every field is
 * written by the same steps whatever it holds, a flag as its 0 or 1, and a field that breaks the layout is weighed by arithmetic and refused
 * after, so that the time its layout takes follows no value, flag or unit.
 */
export function encodeResult(result: ComputationResult, of: number): Uint8Array {
    if (!isCount(of)) refuse('bad_result', 'the size of the input is a count');
    const out = new Uint8Array(resultContentBytes(result.kind, of));
    const view = new DataView(out.buffer);
    let at = 0;
    const counts = () => {
        view.setUint32(at, result.unread);
        view.setUint32(at + 4, result.all);
        at += COUNTS_BYTES;
    };
    // A unit written by its place, two words, which it hands back.
    const unit = (text: string): number => {
        const place = placeOf(text);
        view.setUint32(at, UNIT_WORDS[2 * place] as number);
        view.setUint32(at + 4, UNIT_WORDS[2 * place + 1] as number);
        at += UNIT_BYTES;
        return place;
    };
    const branch = () => {
        out[at] = markOf(result.branch);
    };
    switch (result.kind) {
        case 'number': {
            countsOf(result, MOST_COUNT);
            const defined = +(result.defined === true);
            const value = valueOf(result.value);
            out[at] = defined;
            view.setFloat64(at + 1, value);
            at += 9;
            const none = (1 - defined) & (+(value !== 0) | +(unit(result.unit) !== 0));
            if (none !== 0) refuse('bad_result', 'an undefined number holds 0 and no unit');
            counts();
            branch();
            break;
        }
        case 'boolean': {
            countsOf(result, MOST_COUNT);
            out[at] = stateOf(result.state);
            at += 1;
            counts();
            branch();
            break;
        }
        case 'rows': {
            if (!Array.isArray(result.rows) || result.rows.length !== of) refuse('bad_result', `a rows result holds its ${of} input rows`);
            countsOf(result, of);
            counts();
            checkRanks(result.rows);
            let held = 0;
            for (let k = 0; k < of; k++) {
                // Every field of every row read once, whatever it holds; a row not read holds 0 and no unit, refused after the last.
                const { selected, rank, read, value, unit: written } = result.rows[k] as ComputedRow;
                const r = +read;
                out[at] = +selected;
                view.setUint32(at + 1, rank);
                out[at + 5] = r;
                const number = valueOf(value);
                view.setFloat64(at + 6, number);
                at += 14;
                held |= (1 - r) & (+(number !== 0) | +(unit(written) !== 0));
            }
            if (held !== 0) refuse('bad_result', 'a row not read holds 0 and no unit');
            branch();
            break;
        }
        default: refuse('bad_result', 'a result is a number, a boolean or rows');
    }
    return out;
}

/** 1 where a flag is true, 0 for any other value: one comparison, no branch on which it is. */
const bit = (flag: unknown): number => +(flag === true);

/**
 * The ranks of a rows result: 0 where a row is not selected, the selected ones 1 to their count each once; a selected row was read. Every
 * row read by the same steps whatever it selected -- its flags and rank folded into counts by arithmetic, refused once after each pass, no
 * list of the selected made --, so that opening a result takes its size's time alone.
 */
function checkRanks(rows: readonly ComputedRow[]): void {
    let selected = 0;
    let typed = 1;
    for (const { selected: chosen, read, rank } of rows) {
        typed &= (bit(chosen) | +(chosen === false)) & (bit(read) | +(read === false)) & +isCount(rank);
        selected += bit(chosen);
    }
    if (typed === 0) refuse('bad_result', 'a row\'s flags and rank');
    const seen = new Uint32Array(rows.length + 1);
    let placed = 1;
    for (const { selected: chosen, read, rank } of rows) {
        const ranked = bit(chosen) & bit(read) & +(rank >= 1) & +(rank <= selected);
        // Every row counted at one place: a selected row's rank where it is one, 0 for any other row.
        const at = rank & (0 - ranked);
        placed &= ranked | ((1 - bit(chosen)) & +(rank === 0));
        seen[at] = (seen[at] as number) + 1;
    }
    if (placed === 0) refuse('bad_result', 'a rank is its place among the rows selected');
    let once = 1;
    for (let rank = 1; rank <= rows.length; rank++) once &= +(seen[rank] === +(rank <= selected));
    if (once === 0) refuse('bad_result', 'two rows of one rank');
}

/**
 * A unit read back at `at`, by its place in the units' table, found by the same steps whatever it is: the table's own text, none built. Bytes
 * of no unit are refused as they break the layout, a byte after the unit's end, a text that is no UTF-8, or one of no unit.
 */
function readUnit(content: Uint8Array, at: number): string {
    const place = readUnitPlace(content, at);
    if (place >= 0) return UNITS[place] as string;
    const bytes = content.subarray(at, at + UNIT_BYTES);
    const end = bytes.indexOf(0);
    if (end >= 0 && bytes.subarray(end).some((b) => b !== 0)) refuse('bad_result', 'a unit\'s bytes after its end');
    try {
        decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
    } catch {
        return refuse('invalid_utf8', 'a unit that is not UTF-8');
    }
    return refuse('bad_result', 'a unit is none, %, a currency\'s code, $ or ¥');
}

/** A result's padded content read back, strictly: its length the one of its kind and size, each field of its layout, the padding zeros. */
export function decodeResult(content: Uint8Array, kind: ComputedKind, of: number): ComputationResult {
    if (!isCount(of)) refuse('bad_result', 'the size of the input is a count');
    const expected = resultContentBytes(kind, of);
    if (content.length < expected) refuse('truncated', `a ${kind} result of ${of} is ${expected} bytes`);
    if (content.length > expected) refuse('padding_too_long', `a ${kind} result of ${of} is ${expected} bytes`);
    const body = resultBodyBytes(kind, of);
    if (content.subarray(body).some((b) => b !== 0)) refuse('nonzero_padding', 'its 0 byte and the padding');
    const view = new DataView(content.buffer, content.byteOffset, content.byteLength);
    let at = 0;
    const counts = (): ComputedCounts => {
        const read = { unread: view.getUint32(at), all: view.getUint32(at + 4) };
        at += COUNTS_BYTES;
        return read;
    };
    const finite = (offset: number) => {
        const value = view.getFloat64(offset);
        if (!Number.isFinite(value)) refuse('bad_result', 'a value is a finite number');
        return value;
    };
    // The branch a result's last byte names, as its member: none where it names none.
    const branch = (): { readonly branch?: ComputedBranch } => {
        const mark = content[at] as number;
        if (mark >= BRANCHES.length) refuse('bad_result', 'a branch mark of no value');
        const named = BRANCHES[mark];
        return named === undefined ? {} : { branch: named };
    };
    switch (kind) {
        case 'number': {
            const state = content[0] as number;
            if (state > 1) refuse('bad_result', 'a number is defined or not');
            const value = finite(1);
            const unit = readUnit(content, 9);
            if (state === 0 && (value !== 0 || unit !== '')) refuse('bad_result', 'an undefined number holds 0 and no unit');
            at = 9 + UNIT_BYTES;
            const read = counts();
            countsOf(read, MOST_COUNT);
            return { kind, defined: state === 1, value, unit, ...read, ...branch() };
        }
        case 'boolean': {
            const state = STATES[content[0] as number];
            if (state === undefined) refuse('bad_result', 'a boolean is undefined, no or yes');
            at = 1;
            const read = counts();
            countsOf(read, MOST_COUNT);
            return { kind, state, ...read, ...branch() };
        }
        case 'rows': {
            const read = counts();
            countsOf(read, of);
            const rows: ComputedRow[] = [];
            let defects = 0;
            for (let i = 0; i < of; i++, at += ROW_BYTES) {
                const selected = content[at] as number;
                const flag = content[at + 5] as number;
                const value = view.getFloat64(at + 6);
                const place = readUnitPlace(content, at + 14);
                defects |= defectsOf(selected, flag, value, place);
                // Flags and unit read from their tables at the place their bytes give, none for a unit of no place, which is refused below.
                rows.push({ selected: FLAGS[selected & 1] as boolean, rank: view.getUint32(at + 1), read: FLAGS[flag & 1] as boolean, value, unit: UNITS[place & ~(place >> 31)] as string });
            }
            if (defects !== 0) refuseRow(content, view, of);
            checkRanks(rows);
            return { kind, ...read, rows, ...branch() };
        }
    }
}

/** A row's flags by their byte. */
const FLAGS = [false, true] as const;

/**
 * What a row of a rows result breaks, by arithmetic, the same steps whatever it holds: 0 where it holds the layout, else 1 for a flag past
 * 1, 2 for a value not finite, 4 for a unit of no place, 8 for a row not read that holds a value or a unit.
 */
const defectsOf = (selected: number, flag: number, value: number, place: number): number => +((selected | flag) > 1) | (+!Number.isFinite(value) << 1)
    | ((place >>> 31) << 2) | ((+(flag === 0) & (+(value !== 0) | +(place !== 0))) << 3);

/** The refusal of a rows result's first row that breaks its layout, by the first of the breaks defectsOf names it with. */
function refuseRow(content: Uint8Array, view: DataView, of: number): never {
    for (let i = 0, at = COUNTS_BYTES; i < of; i++, at += ROW_BYTES) {
        const defects = defectsOf(content[at] as number, content[at + 5] as number, view.getFloat64(at + 6), readUnitPlace(content, at + 14));
        if ((defects & 1) !== 0) refuse('bad_result', 'a row\'s flags are 0 or 1');
        if ((defects & 2) !== 0) refuse('bad_result', 'a value is a finite number');
        if ((defects & 4) !== 0) readUnit(content, at + 14);
        if ((defects & 8) !== 0) refuse('bad_result', 'a row not read holds 0 and no unit');
    }
    return refuse('bad_result', 'a row breaks the layout');
}
