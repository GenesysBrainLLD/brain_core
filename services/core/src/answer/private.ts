// The computation on masked values, as the agent's tool `private`: nothing a model
// provider receives depends on a Tier 3 value. The call is read whole first by its form -- an operation's name, public numbers, tags,
// earlier results' handles, lines of tables named by their filters on public criteria --, every key read or refused by its name before any row or
// value is read. What is public is answered here in clear; an operation on a value goes to the masker, which answers a handle, its kind
// and the size of its public input, and the result sealed, which the request's ledger keeps and no reply carries. The values' writes are
// read under the read rule (storeReads.ts, readNamedWrites); the masker's refusal or its absence ends the call as the route ends one.
// A call is held to public counts before its writes are read and before the masker is called: the writes its tags name, and its body
// with each write as stored, its shape's size (packages/masker-wire, computeBounds.ts), so that no value's length decides whether it answers.

import {
    AGGREGATE_FNS, ARITHMETIC_OPS, COMPARATORS, COMPUTE_MOST_VALUES, LINE_OWN_KEYS, MASKER_CALL_MAX_BYTES, MAX_COMPUTE_WRITES, PLAN_MOST_STEPS, RESULT_TAG, ROW_ID_MOST_UNITS,
    ROW_KEYS, ROW_LABEL_MOST_UNITS, SEALED_CLEAR, STEP_OPS, computeCallCount, exitsOf, isStepName, narrowedPolicy, stepKeys, type Comparator, type ComputePlan,
    type ComputeRequest, type ListedRow, type PlanComputeRequest, type ReplyRenderAnswer, type ResultKind, type RowsInput, type SealedPresentation, type SealedResult,
    type WireWrap,
} from '../../../../packages/masker-wire/src/index.ts';
import { atPlace } from '../../../../packages/surface/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import {
    LINES_AS_ROWS_MOST, readLinesAsRows, readNamedWrites, type ColumnRef, type LineFilter, type LinesAsRows, type StatedLine,
} from '../repositories/storeReads.ts';
import {
    LINE_KEYS, REPLY_CHARACTERS, answer, headThatFits, isObject, lineFilterOf, numbersOf, quoted, refuse, textOf, textsOf, todayOf, weigh, type OpenedToolError, type ReadSet, type ToolError,
} from '../search/tools.ts';
import { saidInOf, type Fragment, type Writer } from '../search/written.ts';
import type { MadeOf, PlanDeps, PrivateDeps, ResultLedger } from './contract.ts';

/** The rows or operands a computation reads at most, and the most a top or a bottom keeps: the masker's bound on a plan. */
export const COMPUTE_MOST = COMPUTE_MOST_VALUES;
/** A row's id and label at the most, in UTF-16 code units: the masker's bounds on a listed row. */
const ID_MOST = ROW_ID_MOST_UNITS;
const LABEL_MOST = ROW_LABEL_MOST_UNITS;
/** The value cells a reply shows of lines taken as rows, as the masked text writes them. */
const FIRST_CELLS = 8;

/** A plain number as an operand writes it, and as the masker reads one: digits, ',' between them, a '.' before the decimals. */
const PLAIN_NUMBER = /^-?[0-9][0-9,]*(\.[0-9]+)?$/;
/** A JSON number an operand may be: one JavaScript writes in plain digits, which the masker's grammar reads. */
const PLAIN_JSON = /^-?[0-9]+(\.[0-9]+)?$/;
const AMOUNT = '\\[AMOUNT_([0-9a-f]{16})_[1-9][0-9]{0,5}\\]';
/** An amount's tag as an operand: the tag, or '-' and the tag, a sign the text writes around it. */
const AMOUNT_OPERAND = new RegExp(`^-?${AMOUNT}$`);
/** A cell in brackets around an amount's tag or a plain number, the way accounts write a negative: read as '-' and what it holds. */
const BRACKETED = new RegExp(`^\\(\\s*(${AMOUNT}|[0-9][0-9,]*(?:\\.[0-9]+)?)\\s*\\)$`);
const NOT_AN_AMOUNT = /^-?\[(?:ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\]$/;

/** The keys a table's lines take as a computation's rows: the census's filters, and the lines' own (packages/masker-wire/src/plan.ts). */
const LINE_STEP_KEYS: readonly string[] = [...LINE_KEYS, ...LINE_OWN_KEYS];

const OF = '"of" is no key of a call: a reply says it of a result, the size of the input it was computed on; a call names a result by its handle';
const NOTE = 'you never see what a result holds: cite its handle where its content belongs';
const LINES_NOTE = 'lines_taken are the rows the computation read; a line whose value\'s cell holds no amount\'s tag and no plain number is left out, and so '
    + 'is each line of a unit "distinct" names but the latest stated of the one value its lines hold on "day" by their sources\' proof, a unit stated twice '
    + 'giving none and a unit whose values hold from a later day none; so are the lines of a table whose first line names no such column, and the lines of '
    + 'another number of cells than that line';
const TWICE_NOTE = 'units_stated_twice: a unit whose lines give values no proof orders on "day" -- two documents\' values stand beside each other until the '
    + 'period one of them covers, after the other\'s, has passed --: none of its lines is taken; give each value with its document and its day, as its line '
    + 'writes it';
const LABELLED_NOTE = 'units_labelled_twice: a unit of one value whose lines show other labels: its latest stated line is taken, with its labels; each '
    + 'line says what it holds -- "taken", "same", the value taken under other labels, or "superseded", a value the taken one superseded, never the unit\'s '
    + 'value --; give each line\'s labels with its document and its day, as its line writes them';

// ------------------------------------------------------------------------------------------------------------- the call's form

type Place = 'rows' | 'left' | 'right';
/**
 * An operand read by its form: its text as the plan writes it, and what it is -- a plain number, an amount's tag, a number's handle --; a
 * tag with where it stands in the call, which a refusal names in its place.
 */
type Operand =
    | { readonly form: 'plain'; readonly text: string; readonly number: number }
    | { readonly form: 'tag'; readonly text: string; readonly tag: string; readonly namespace: string; readonly at: string }
    | { readonly form: 'result'; readonly text: string; readonly result: SealedResult };
/** A row a computation reads: its id, its label and its value; a line of a table's, where it is written beside it, which no reply shows. */
type Listed = { readonly id: string; readonly label: string; readonly value: Operand; readonly saidIn?: Fragment };
/** Table lines taken as rows, as the call writes them: the census's filters, read with the reader's documents, and the read's own keys. */
type LinesAsked = { readonly where: Record<string, unknown>; readonly own: Omit<LinesAsRows, keyof LineFilter> };
type RowsAsked =
    | { readonly form: 'listed'; readonly rows: readonly Listed[] }
    | { readonly form: 'result'; readonly result: SealedResult }
    | { readonly form: 'lines'; readonly lines: LinesAsked };
type Asked =
    | { readonly op: (typeof ARITHMETIC_OPS)[number]; readonly values: readonly Operand[] }
    | { readonly op: 'aggregate'; readonly fn: (typeof AGGREGATE_FNS)[number]; readonly rows: RowsAsked }
    | { readonly op: 'filter'; readonly rows: RowsAsked; readonly cmp: Comparator; readonly threshold: Operand }
    | { readonly op: 'top' | 'bottom'; readonly rows: RowsAsked; readonly n: number }
    | { readonly op: 'argmax' | 'argmin'; readonly rows: RowsAsked }
    | { readonly op: 'sort'; readonly rows: RowsAsked; readonly order: 'asc' | 'desc' }
    | { readonly op: 'compare'; readonly a: Operand; readonly cmp: Comparator; readonly b: Operand }
    | { readonly op: 'choose'; readonly condition: SealedResult; readonly whenTrue: SealedResult; readonly whenFalse: SealedResult }
    | { readonly op: 'match'; readonly left: RowsAsked; readonly right: RowsAsked };

/** Where a value stands in a call, as a refusal names it in its place: its key, and its place in the key's list where it is one. */
const standing = (key: string, at?: number): string => (at === undefined ? `"${key}"` : `"${key}" ${atPlace(at)},`);

/** A handle the request's ledger holds, of the kind its place takes; one it does not, refused by where it stands, never as written. */
function resultOf(value: unknown, key: string, ledger: ResultLedger, kind: ResultKind | null, at?: number): SealedResult {
    if (typeof value !== 'string' || !RESULT_TAG.test(value)) return refuse(`"${key}" takes a result's handle, as a reply gave it`);
    const result = ledger.results.get(value);
    if (result === undefined) return refuse(`${standing(key, at)} names no result of this request`);
    if (kind !== null && result.kind !== kind) refuse(`${standing(key, at)} names a result of kind "${result.kind}": "${key}" takes one of kind "${kind}"`);
    return result;
}

/** An operand: an amount's tag ('-' before it allowed), a plain number in a JSON number or a text, or a number's handle; `at` its place in a list. */
function operandOf(value: unknown, key: string, ledger: ResultLedger, at?: number): Operand {
    if (typeof value === 'number') {
        const text = String(value);
        if (!Number.isFinite(value) || !PLAIN_JSON.test(text)) refuse(`"${key}" takes a plain number written in decimal digits`);
        return { form: 'plain', text, number: value };
    }
    if (typeof value === 'string') {
        if (RESULT_TAG.test(value)) return { form: 'result', text: value, result: resultOf(value, key, ledger, 'number', at) };
        const tag = AMOUNT_OPERAND.exec(value);
        if (tag !== null) return { form: 'tag', text: value, tag: value.replace(/^-/, ''), namespace: tag[1]!, at: standing(key, at) };
        if (NOT_AN_AMOUNT.test(value)) refuse(`${standing(key, at)} is an address's or a date's tag: no operation reads one`);
        if (PLAIN_NUMBER.test(value)) return { form: 'plain', text: value, number: Number(value.replaceAll(',', '')) };
    }
    return refuse(`"${key}" takes an operand: an amount's tag as the text writes it, a "-" before it allowed, a plain number, or a number's handle`);
}

/** A column as a call's table lines name it: its name as the table's first line writes it, a list of names, or a cell's place. */
function columnOf(value: unknown, key: string): ColumnRef {
    if (typeof value === 'string' || (Array.isArray(value) && value.every((v) => typeof v === 'string'))) return { names: textsOf(value, key) };
    if (Number.isSafeInteger(value) && value !== 0 && Math.abs(value as number) < 200) return { position: value as number };
    return refuse(`"${key}" takes a column's name as the table's first line writes it, a list of names for tables that name it otherwise, or a cell's place: `
        + '1 the first cell after the line\'s first, -1 the last');
}

/** The columns a reader sees beside each row: one or a list, each a column's name or a cell's place. */
function labelsOf(value: unknown): ColumnRef[] {
    const list = Array.isArray(value) ? value : [value];
    if (list.length === 0) refuse('"label" takes a column, or a list of columns: each its name or a cell\'s place');
    return list.map((column) => (typeof column === 'string' ? { names: [textOf(column, 'label')] } : columnOf(column, 'label')));
}

/** A line's number in its table: a whole number from 1. */
function lineOf(value: unknown, key: string): number {
    const [n] = numbersOf(value, key);
    if (Array.isArray(value)) refuse(`"${key}" takes one line's number`);
    return n!;
}

/** Lines of tables as rows, by their form: every key the read takes, read or refused by its name; the documents are read later. */
function linesAskedOf(value: Record<string, unknown>, place: Place, counted: boolean): LinesAsked {
    if (Object.hasOwn(value, 'of')) refuse(OF);
    const unknown = Object.keys(value).find((key) => !LINE_STEP_KEYS.includes(key));
    if (unknown !== undefined) refuse(`unknown key "${unknown}" in the lines of "${place}": a table's lines take ${quoted(LINE_STEP_KEYS)}`);
    if (value.value === undefined && !counted) {
        refuse(`the lines of "${place}" name their value's column: "value", its name as the table's first line writes it, a list of names, or a cell's place`);
    }
    if (value.lines !== undefined && (value.from !== undefined || value.to !== undefined)) refuse(`the lines of "${place}" take "lines" or "from" and "to", never both`);
    const from = value.from === undefined ? undefined : lineOf(value.from, 'from');
    const to = value.to === undefined ? undefined : lineOf(value.to, 'to');
    if (from !== undefined && to !== undefined && from > to) refuse(`"from" is past "to" in the lines of "${place}"`);
    const own = {
        ...(value.value === undefined ? {} : { value: columnOf(value.value, 'value') }),
        ...(value.label === undefined ? {} : { labels: labelsOf(value.label) }),
        ...(value.distinct === undefined ? {} : { unit: columnOf(value.distinct, 'distinct') }),
        ...(value.lines === undefined ? {} : { lines: numbersOf(value.lines, 'lines') }),
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
        ...(value.skip === undefined ? {} : { skip: numbersOf(value.skip, 'skip') }),
    };
    return { where: Object.fromEntries(Object.entries(value).filter(([key]) => LINE_KEYS.includes(key))), own };
}

/** A text a row's id or label holds: a string the stores can hold, within its bound. */
function rowText(value: unknown, key: string, place: Place, most: number, empty: boolean): string {
    if (typeof value !== 'string' || (!empty && value === '') || value.length > most || holdsUnstorableCharacter(value)) {
        return refuse(`a row's "${key}" in "${place}" takes a text of ${empty ? 0 : 1} to ${most} characters`);
    }
    return value;
}

/** The rows of a selection or an aggregate: a list of rows, a rows result's handle, or lines of tables as rows. */
function rowsOf(value: unknown, place: Place, ledger: ResultLedger, counted: boolean): RowsAsked {
    if (typeof value === 'string') return { form: 'result', result: resultOf(value, place, ledger, 'rows') };
    if (isObject(value)) return { form: 'lines', lines: linesAskedOf(value, place, counted) };
    if (!Array.isArray(value)) {
        return refuse(`"${place}" takes a list of rows {"id", "label", "value"}, a rows result's handle, or lines of tables as rows `
            + `{${quoted(LINE_KEYS)}, "value": the value's column}`);
    }
    if (value.length > COMPUTE_MOST) refuse(`"${place}" lists at most ${COMPUTE_MOST.toLocaleString('en-US')} rows`);
    const ids = new Set<string>();
    return {
        form: 'listed',
        rows: value.map((row, at) => {
            if (!isObject(row)) return refuse(`a row of "${place}" is {"id", "label", "value"}`);
            if (Object.hasOwn(row, 'of')) refuse(OF);
            const unknown = Object.keys(row).find((key) => !ROW_KEYS.includes(key));
            if (unknown !== undefined) refuse(`unknown key "${unknown}" in a row of "${place}": a row takes ${quoted(ROW_KEYS)}`);
            const missing = ROW_KEYS.find((key) => row[key] === undefined);
            if (missing !== undefined) refuse(`a row of "${place}" takes ${quoted(ROW_KEYS)}: "${missing}" is missing`);
            const id = rowText(row.id, 'id', place, ID_MOST, false);
            if (ids.has(id)) refuse(`the id "${id}" stands twice in "${place}": each row has its own`);
            ids.add(id);
            return { id, label: rowText(row.label, 'label', place, LABEL_MOST, true), value: operandOf(row.value, `value" of a row of "${place}`, ledger, at) };
        }),
    };
}

/** One of a closed set of words a key takes. */
function oneOf<T extends string>(value: unknown, key: string, words: readonly T[]): T {
    if (typeof value !== 'string' || !(words as readonly string[]).includes(value)) return refuse(`"${key}" takes one of ${quoted(words)}`);
    return value as T;
}

/** The call read whole by its form, each key read or refused by its name, no row and no value read. */
function readCall(call: unknown, ledger: ResultLedger): Asked {
    if (!isObject(call)) return refuse('the computation takes an object: {"op": the operation, and the keys it reads}');
    if (Object.hasOwn(call, 'of')) refuse(OF);
    const op = oneOf(call.op, 'op', STEP_OPS);
    const both = (ARITHMETIC_OPS as readonly string[]).includes(op) && (AGGREGATE_FNS as readonly string[]).includes(op);
    if (both && call.values !== undefined && call.rows !== undefined) refuse(`"${op}" takes "values" or "rows", never both`);
    if (both && call.values === undefined && call.rows === undefined) refuse(`"${op}" takes "values", a list of operands, or "rows": one of them`);
    const overValues = (ARITHMETIC_OPS as readonly string[]).includes(op) && !(both && call.rows !== undefined);
    const keys = stepKeys(op, overValues);
    for (const key of Object.keys(call)) {
        if (keys.includes(key)) continue;
        if (LINE_STEP_KEYS.includes(key) && !overValues && op !== 'compare' && op !== 'choose') {
            refuse(`"${key}" is a key of the lines named as rows: it goes inside ${op === 'match' ? '"left" or "right"' : '"rows"'}`);
        }
        refuse(`unknown key "${key}": "${op}" takes ${quoted(keys)}`);
    }
    const missing = keys.find((key) => call[key] === undefined);
    if (missing !== undefined) refuse(`"${op}" takes ${quoted(keys)}: "${missing}" is missing`);
    if (overValues) {
        const values = call.values;
        if (!Array.isArray(values) || values.length === 0) return refuse('"values" takes a list of operands, one at least');
        if (values.length > COMPUTE_MOST) refuse(`"values" lists at most ${COMPUTE_MOST.toLocaleString('en-US')} operands`);
        const counted = op === 'ratio' || op === 'percent_change' ? 2 : op === 'abs' ? 1 : null;
        if (counted !== null && values.length !== counted) refuse(`"${op}" takes ${counted === 2 ? 'two operands' : 'one operand'} in "values"`);
        return { op: op as (typeof ARITHMETIC_OPS)[number], values: values.map((v, at) => operandOf(v, 'values', ledger, at)) };
    }
    switch (op) {
        case 'filter':
            return { op, rows: rowsOf(call.rows, 'rows', ledger, false), cmp: oneOf(call.cmp, 'cmp', COMPARATORS), threshold: operandOf(call.threshold, 'threshold', ledger) };
        case 'top': case 'bottom': {
            const n = call.n;
            if (!Number.isSafeInteger(n) || (n as number) < 1 || (n as number) > COMPUTE_MOST) refuse(`"n" takes a whole number from 1 to ${COMPUTE_MOST.toLocaleString('en-US')}`);
            return { op, rows: rowsOf(call.rows, 'rows', ledger, false), n: n as number };
        }
        case 'argmax': case 'argmin':
            return { op, rows: rowsOf(call.rows, 'rows', ledger, false) };
        case 'sort':
            return { op, rows: rowsOf(call.rows, 'rows', ledger, false), order: oneOf(call.order, 'order', ['asc', 'desc'] as const) };
        case 'compare':
            return { op, a: operandOf(call.a, 'a', ledger), cmp: oneOf(call.cmp, 'cmp', COMPARATORS), b: operandOf(call.b, 'b', ledger) };
        case 'choose': {
            const condition = resultOf(call.condition, 'condition', ledger, 'boolean');
            const whenTrue = resultOf(call.when_true, 'when_true', ledger, null);
            const whenFalse = resultOf(call.when_false, 'when_false', ledger, null);
            if (whenTrue.kind !== whenFalse.kind) refuse(`"when_true" and "when_false" take results of one kind: "${whenTrue.kind}" and "${whenFalse.kind}"`);
            return { op, condition, whenTrue, whenFalse };
        }
        case 'match':
            return { op, left: rowsOf(call.left, 'left', ledger, false), right: rowsOf(call.right, 'right', ledger, false) };
        default:
            return { op: 'aggregate', fn: op as (typeof AGGREGATE_FNS)[number], rows: rowsOf(call.rows, 'rows', ledger, op === 'count') };
    }
}

// ------------------------------------------------------------------------------------------------------------- the rows of table lines

/**
 * A value of a unit stated twice, as a reply names it: its latest stated line's document, table and line, its cell, a name in it by the tag that its reader
 * is shown it by, its document's day.
 */
export type StatedLineSaid = { readonly document: string; readonly table: number; readonly line: number; readonly value: string | null; readonly day: string | null };
/** A unit whose lines give values no proof orders: its text, a name in it so too, each value, the latest stated first, how many where more than shown. */
export type UnitStatedTwice = { readonly unit: string; readonly values: readonly StatedLineSaid[]; readonly values_total?: number };
/**
 * A unit of one value whose lines show other labels: its text, a name in it so too, each labels' latest line with them and what it holds, the one taken first,
 * how many where more.
 */
export type UnitLabelledTwice = {
    readonly unit: string; readonly lines: ReadonlyArray<StatedLineSaid & { readonly labels: readonly string[]; readonly holds: 'taken' | 'same' | 'superseded' }>;
    readonly lines_total?: number;
};

/** What a reply says of table lines read as rows: its counts, the value cells taken first as written, and what the counts mean. */
export type LinesSaid = {
    readonly lines_taken: number;
    /** The day a unit's lines are read on, where "distinct" names one: what holds of it, then. */
    readonly day?: string;
    readonly lines_without_a_value?: number;
    readonly lines_repeating_a_unit?: number;
    readonly lines_of_a_later_day?: number;
    readonly tables_with_no_such_column?: number;
    readonly their_first_lines?: string[][];
    readonly lines_of_another_shape?: number;
    readonly first_cells_taken?: string[];
    readonly units_stated_twice?: UnitStatedTwice[];
    readonly units_stated_twice_total?: number;
    readonly units_labelled_twice?: UnitLabelledTwice[];
    readonly units_labelled_twice_total?: number;
    readonly lines_note: string;
    readonly twice_note?: string;
    readonly labelled_note?: string;
};

const lineSaid = (line: StatedLine): StatedLineSaid => ({ document: line.documentId, table: line.tableNo, line: line.lineNo, value: line.cell, day: line.day });

/** A row's value read off its cell, `at` where the cell stands: an amount's tag or a plain number, a sign or the brackets accounts write around a negative; or none. */
function cellOperand(cell: string | null, at: string): Operand | null {
    const text = (cell ?? '').trim();
    const bracketed = BRACKETED.exec(text);
    const written = bracketed === null ? text : `-${bracketed[1]!}`;
    const tag = AMOUNT_OPERAND.exec(written);
    if (tag !== null) return { form: 'tag', text: written, tag: written.replace(/^-/, ''), namespace: tag[1]!, at };
    if (PLAIN_NUMBER.test(written)) return { form: 'plain', text: written, number: Number(written.replaceAll(',', '')) };
    return null;
}

/** A label within its bound: cut at a whole character. */
function bounded(label: string): string {
    if (label.length <= LABEL_MOST) return label;
    const end = /[\uD800-\uDBFF]/.test(label[LABEL_MOST - 1]!) ? LABEL_MOST - 1 : LABEL_MOST;
    return label.slice(0, end);
}

/** Where each of some lines or first lines is written, as the reply that shows them tells it: those of a row the call lists, none. */
const saidOf = (lines: ReadonlyArray<{ readonly saidIn?: Fragment }>): Fragment[] => lines.flatMap((line) => (line.saidIn === undefined ? [] : [line.saidIn]));

type ReadRows = {
    readonly rows: readonly Listed[]; readonly said?: LinesSaid; readonly count?: number;
    /** What `said` shows of the lines, as the reply tells it: its first cells', its units' stated or labelled twice and its tables' first lines; and what its result is made of. */
    readonly shown?: readonly Fragment[]; readonly madeOf?: MadeOf;
    /** The documents of the lines taken, and of every line read, by the version read. */
    readonly documents?: ReadonlyArray<readonly [string, number]>; readonly matched?: ReadonlyArray<readonly [string, number]>;
};

/** Told of the set of lines each place of a computation hands the store, before the store reads it (search/tools.ts, ReadSet). */
export type OnLines = (place: Place, set: ReadSet) => void;

/** The rows a call takes from table lines: the reader's documents checked, the lines read under the read rule, each value's cell read as an operand. */
async function linesOf(deps: PrivateDeps, asked: LinesAsked, place: Place, counted: boolean, onLines: OnLines | undefined): Promise<ReadRows> {
    const filter = await lineFilterOf(deps.db, deps.read, asked.where);
    onLines?.(place, { read: 'lines', conditions: { ...filter, ...asked.own } });
    const day = deps.day;
    const { rows, counts } = await readLinesAsRows(deps.db, { ...deps.read, ...filter, ...asked.own, day, ...(deps.onShown === undefined ? {} : { saidIn: true as const }) });
    const valued = asked.own.value !== undefined;
    if (valued && rows.length > LINES_AS_ROWS_MOST) {
        refuse(`the lines of "${place}" are ${counts.taken.toLocaleString('en-US')}, past the ${COMPUTE_MOST.toLocaleString('en-US')} a computation reads: `
            + `narrow them (${quoted(['doc', 'page', 'table', 'cell', 'lines', 'from', 'to'])})`);
    }
    const listed: Listed[] = [];
    const cells: string[] = [];
    // Where a line shown is written; and the writes of those whose value the result is made of: none of a count's, which holds that they are there and no more.
    const writtenIn = (line: Writer & { readonly documentId: string; readonly version?: number; readonly write?: string | null }): Fragment =>
        (line.version === undefined ? line : saidInOf({ ...line, version: line.version }, line.write ?? null));
    const writes = new Set<string>();
    // Where each cell stands, which a refusal of its tag names: one text for every line of the read.
    const at = `a cell of the lines of "${place}"`;
    for (const line of valued ? rows : []) {
        const value = cellOperand(line.value, at);
        if (value === null) continue;
        listed.push({ id: `${line.documentId}/${line.tableNo}/${line.lineNo}`, label: bounded(line.labels.join(' | ')), value, saidIn: writtenIn(line) });
        if (!counted && line.write !== null) writes.add(line.write);
        if (cells.length < FIRST_CELLS) cells.push(line.value!);
    }
    const without = valued ? rows.length - listed.length : 0;
    const twice = (counts.statedTwice ?? []).map((unit): UnitStatedTwice => ({
        unit: unit.unit, values: unit.values.map(lineSaid), ...(unit.valuesTotal > unit.values.length ? { values_total: unit.valuesTotal } : {}),
    }));
    const labelled = (counts.labelledTwice ?? []).map((unit): UnitLabelledTwice => ({
        unit: unit.unit, lines: unit.lines.map((line) => ({ ...lineSaid(line), labels: line.labels.map(bounded), holds: line.holds })),
        ...(unit.linesTotal > unit.lines.length ? { lines_total: unit.linesTotal } : {}),
    }));
    const said: LinesSaid = {
        lines_taken: valued ? listed.length : counts.taken,
        ...(asked.own.unit === undefined ? {} : { day }),
        ...(without > 0 ? { lines_without_a_value: without } : {}),
        ...(counts.repeated > 0 ? { lines_repeating_a_unit: counts.repeated } : {}),
        ...(counts.later > 0 ? { lines_of_a_later_day: counts.later } : {}),
        ...(counts.tablesWithout > 0 ? { tables_with_no_such_column: counts.tablesWithout, their_first_lines: (counts.headsWithout ?? []).map((h) => h.head) } : {}),
        ...(counts.otherShape > 0 ? { lines_of_another_shape: counts.otherShape } : {}),
        ...(cells.length > 0 ? { first_cells_taken: cells } : {}),
        ...(twice.length > 0 ? { units_stated_twice: twice, ...(counts.unitsStatedTwice > twice.length ? { units_stated_twice_total: counts.unitsStatedTwice } : {}) } : {}),
        ...(labelled.length > 0 ? { units_labelled_twice: labelled, ...(counts.unitsLabelledTwice > labelled.length ? { units_labelled_twice_total: counts.unitsLabelledTwice } : {}) } : {}),
        lines_note: LINES_NOTE,
        ...(twice.length > 0 ? { twice_note: TWICE_NOTE } : {}),
        ...(labelled.length > 0 ? { labelled_note: LABELLED_NOTE } : {}),
    };
    const taken = new Map<string, number>();
    for (const line of rows) taken.set(line.documentId, line.version);
    const matched = counts.matched ?? [];
    const shown = [...saidOf(listed.slice(0, cells.length)), ...(counts.statedTwice ?? []).flatMap((unit) => unit.values.map(writtenIn)),
        ...(counts.labelledTwice ?? []).flatMap((unit) => unit.lines.map(writtenIn)), ...saidOf(counts.headsWithout ?? [])];
    return { rows: listed, said, ...(counted && !valued ? { count: counts.taken } : {}), documents: [...taken], matched, shown,
        madeOf: { versions: counts.beside === null ? matched : [...matched, ...counts.beside], writes: [...writes] } };
}

// ------------------------------------------------------------------------------------------------------------- public stays public

/** What a reply says of a result computed on public numbers alone: its value, or its rows, in clear. */
export type PublicReply =
    | { readonly value: number | boolean | null; readonly public: true; readonly undefined_because?: string; readonly lines?: Partial<Record<Place, LinesSaid>> }
    | { readonly rows: ListedRow[]; readonly public: true; readonly rows_total?: number; readonly rows_note?: string; readonly lines?: Partial<Record<Place, LinesSaid>> };

/** What a reply says of a sealed result: its handle, its kind, the size of its public input, what was read of table lines, and the note. */
export type SealedReply = {
    readonly result: string; readonly kind: ResultKind; readonly of: number; readonly lines?: Partial<Record<Place, LinesSaid>>; readonly note: string;
};

export type PrivateReply = PublicReply | SealedReply;

const holds = (a: number, cmp: Comparator, b: number): boolean => (cmp === 'gt' ? a > b : cmp === 'gte' ? a >= b : cmp === 'lt' ? a < b
    : cmp === 'lte' ? a <= b : cmp === 'eq' ? a === b : a !== b);
const plainOf = (operand: Operand): number => (operand as Extract<Operand, { form: 'plain' }>).number;

/** An arithmetic operation's value on plain numbers, as the masker computes it on values; undefined where it is, with why. */
function arithmetic(op: string, xs: readonly number[]): { readonly value: number | null; readonly why?: string } {
    const sum = xs.reduce((a, b) => a + b, 0);
    const value = op === 'sum' ? sum : op === 'product' ? xs.reduce((a, b) => a * b, 1) : op === 'mean' ? (xs.length === 0 ? null : sum / xs.length)
        : op === 'min' ? (xs.length === 0 ? null : Math.min(...xs)) : op === 'max' ? (xs.length === 0 ? null : Math.max(...xs))
            : op === 'difference' ? xs[0]! - xs.slice(1).reduce((a, b) => a + b, 0) : op === 'ratio' ? (xs[1] === 0 ? null : xs[0]! / xs[1]!)
                : op === 'percent_change' ? (xs[0] === 0 ? null : ((xs[1]! - xs[0]!) / Math.abs(xs[0]!)) * 100) : Math.abs(xs[0]!);
    if (value === null) return { value: null, why: op === 'ratio' ? 'a division by zero' : op === 'percent_change' ? 'a change from zero' : `the ${op} of no value` };
    return Number.isFinite(value) ? { value } : { value: null, why: 'a value past a double\'s range' };
}

/** The rows a selection keeps on public values, in its order: the input's, a top's from the largest, a bottom's from the smallest, a sort's. */
function selected(asked: Extract<Asked, { op: 'filter' | 'top' | 'bottom' | 'argmax' | 'argmin' | 'sort' | 'match' }>, rows: readonly Listed[], right: readonly Listed[]): Listed[] {
    const by = (desc: boolean) => [...rows].sort((a, b) => (desc ? plainOf(b.value) - plainOf(a.value) : plainOf(a.value) - plainOf(b.value)));
    switch (asked.op) {
        case 'filter': return rows.filter((row) => holds(plainOf(row.value), asked.cmp, plainOf(asked.threshold)));
        case 'top': return by(true).slice(0, asked.n);
        case 'bottom': return by(false).slice(0, asked.n);
        case 'argmax': return by(true).slice(0, 1);
        case 'argmin': return by(false).slice(0, 1);
        case 'sort': return by(asked.order === 'desc');
        default: return rows.filter((row) => right.some((other) => plainOf(other.value) === plainOf(row.value)));
    }
}

/** A public result's rows, as many as a reply holds, their number said where some are left out; `onShown` told of the rows shown. */
function publicRows(rows: readonly Listed[], lines: Partial<Record<Place, LinesSaid>> | undefined, onShown: PrivateDeps['onShown']): PublicReply {
    const all = rows.map((row): ListedRow => ({ id: row.id, label: row.label, value: row.value.text }));
    const reply = (shown: ListedRow[]): PublicReply => ({
        rows: shown, public: true,
        ...(shown.length < all.length ? { rows_total: all.length, rows_note: 'the rows past a reply\'s characters are not shown: narrow the rows to read them' } : {}),
        ...(lines === undefined ? {} : { lines }),
    });
    const shown = headThatFits(all, (head) => weigh(reply([...head])) <= REPLY_CHARACTERS);
    onShown?.(saidOf(rows.slice(0, shown.length)));
    return reply(shown);
}

// ------------------------------------------------------------------------------------------------------------- the tool

/** The rows input of a plan, and its public size: a list's length, a result's own. */
const rowsInput = (rows: RowsAsked, read: ReadRows | undefined): { readonly input: RowsInput; readonly of: number } => (rows.form === 'result'
    ? { input: { result: rows.result.handle }, of: rows.result.of }
    : { input: { listed: listedOf(rows.form === 'listed' ? rows.rows : read!.rows) }, of: (rows.form === 'listed' ? rows.rows : read!.rows).length });
const listedOf = (rows: readonly Listed[]): ListedRow[] => rows.map((row) => ({ id: row.id, label: row.label, value: row.value.text }));

/** The plan of a call read, its result's kind and the size of its public input fixed by its form alone, as the masker answers them. */
function planOf(asked: Asked, read: Partial<Record<Place, ReadRows>>): { readonly plan: ComputePlan; readonly kind: ResultKind; readonly of: number } {
    switch (asked.op) {
        case 'aggregate': {
            const rows = rowsInput(asked.rows, read.rows);
            return { plan: { op: 'aggregate', fn: asked.fn, rows: rows.input }, kind: 'number', of: rows.of };
        }
        case 'filter': {
            const rows = rowsInput(asked.rows, read.rows);
            return { plan: { op: 'filter', rows: rows.input, cmp: asked.cmp, threshold: asked.threshold.text }, kind: 'rows', of: rows.of };
        }
        case 'top': case 'bottom': {
            const rows = rowsInput(asked.rows, read.rows);
            return { plan: { op: asked.op, rows: rows.input, n: asked.n }, kind: 'rows', of: rows.of };
        }
        case 'argmax': case 'argmin': {
            const rows = rowsInput(asked.rows, read.rows);
            return { plan: { op: asked.op, rows: rows.input }, kind: 'rows', of: rows.of };
        }
        case 'sort': {
            const rows = rowsInput(asked.rows, read.rows);
            return { plan: { op: 'sort', rows: rows.input, order: asked.order }, kind: 'rows', of: rows.of };
        }
        case 'compare':
            return { plan: { op: 'compare', a: asked.a.text, cmp: asked.cmp, b: asked.b.text }, kind: 'boolean', of: 2 };
        case 'choose':
            return {
                plan: { op: 'choose', condition: asked.condition.handle, whenTrue: asked.whenTrue.handle, whenFalse: asked.whenFalse.handle },
                kind: asked.whenTrue.kind, of: Math.max(asked.whenTrue.of, asked.whenFalse.of),
            };
        case 'match': {
            const left = rowsInput(asked.left, read.left);
            return { plan: { op: 'match', left: left.input, right: rowsInput(asked.right, read.right).input }, kind: 'rows', of: left.of };
        }
        default:
            return { plan: { op: asked.op, values: asked.values.map((v) => v.text) }, kind: 'number', of: asked.values.length };
    }
}

/** Every operand of a call, its rows' values with them, in the call's order: lines not read yet hold none. */
function operandsIn(asked: Asked, read: Partial<Record<Place, ReadRows>>): Operand[] {
    const rows = (input: RowsAsked, place: Place) => (input.form === 'listed' ? input.rows : input.form === 'lines' ? read[place]?.rows ?? [] : []).map((row) => row.value);
    switch (asked.op) {
        case 'aggregate': case 'top': case 'bottom': case 'argmax': case 'argmin': case 'sort': return rows(asked.rows, 'rows');
        case 'filter': return [...rows(asked.rows, 'rows'), asked.threshold];
        case 'compare': return [asked.a, asked.b];
        case 'choose': return [];
        case 'match': return [...rows(asked.left, 'left'), ...rows(asked.right, 'right')];
        default: return [...asked.values];
    }
}

/** The earlier results a call names, each once, in the call's order. */
function resultsIn(asked: Asked, operands: readonly Operand[]): SealedResult[] {
    const inputs = asked.op === 'match' ? [asked.left, asked.right] : 'rows' in asked ? [asked.rows] : [];
    const named = [
        ...inputs.flatMap((input) => (input.form === 'result' ? [input.result] : [])),
        ...(asked.op === 'choose' ? [asked.condition, asked.whenTrue, asked.whenFalse] : []),
        ...operands.flatMap((operand) => (operand.form === 'result' ? [operand.result] : [])),
    ];
    return [...new Map(named.map((result) => [result.handle, result])).values()];
}

/** A public result: the operation on plain numbers alone, or a count no value decides, computed here; `onShown` told of the rows it shows, or whose value it is. */
function publicResult(asked: Asked, read: Partial<Record<Place, ReadRows>>, lines: Partial<Record<Place, LinesSaid>> | undefined, onShown: PrivateDeps['onShown']): PublicReply {
    const withLines = <R extends PublicReply>(reply: R): R => (lines === undefined ? reply : { ...reply, lines });
    if (asked.op === 'aggregate' && asked.fn === 'count') {
        const rows = asked.rows;
        return withLines({ value: rows.form === 'listed' ? rows.rows.length : read.rows!.count ?? read.rows!.rows.length, public: true });
    }
    if (asked.op === 'compare') return withLines({ value: holds(plainOf(asked.a), asked.cmp, plainOf(asked.b)), public: true });
    if (asked.op === 'aggregate' || (ARITHMETIC_OPS as readonly string[]).includes(asked.op)) {
        const xs = operandsIn(asked, read).map(plainOf);
        const { value, why } = arithmetic(asked.op === 'aggregate' ? asked.fn : asked.op, xs);
        // The greatest or the least of some lines' values is a cell of theirs: told as one shown, by each line that holds it.
        if (asked.op === 'aggregate' && (asked.fn === 'max' || asked.fn === 'min')) onShown?.(saidOf((read.rows?.rows ?? []).filter((row) => plainOf(row.value) === value)));
        return withLines({ value, public: true, ...(why === undefined ? {} : { undefined_because: why }) });
    }
    const of = (input: RowsAsked, place: Place) => (input.form === 'listed' ? input.rows : read[place]!.rows);
    const selection = asked as Extract<Asked, { op: 'filter' | 'top' | 'bottom' | 'argmax' | 'argmin' | 'sort' | 'match' }>;
    return publicRows(selected(selection, of(selection.op === 'match' ? selection.left : selection.rows, selection.op === 'match' ? 'left' : 'rows'),
        selection.op === 'match' ? of(selection.right, 'right') : []), lines, onShown);
}

/**
 * Whether a call is public: a count of rows no result holds; a selection or a match of no rows, listed or of table lines, whose result is
 * none whatever a value holds; or an operation every operand of which is a plain number, and no result.
 */
function isPublic(asked: Asked, operands: readonly Operand[], read: Partial<Record<Place, ReadRows>>): boolean {
    if (asked.op === 'choose') return false;
    if (asked.op === 'aggregate' && asked.fn === 'count') return asked.rows.form !== 'result';
    const inputs: Array<[RowsAsked, Place]> = asked.op === 'match' ? [[asked.left, 'left'], [asked.right, 'right']] : 'rows' in asked ? [[asked.rows, 'rows']] : [];
    const none = ([input, place]: [RowsAsked, Place]) => input.form !== 'result' && (input.form === 'listed' ? input.rows : read[place]!.rows).length === 0;
    if (asked.op !== 'aggregate' && inputs.some(none)) return true;
    return inputs.every(([input]) => input.form !== 'result') && operands.every((operand) => operand.form === 'plain');
}

/** The wraps of two lists, each once. */
const unionOfWraps = (a: readonly WireWrap[], b: readonly WireWrap[]): WireWrap[] =>
    [...new Map([...a, ...b].map((w) => [`${w.purpose}\u0000${w.space}\u0000${w.counter}\u0000${w.kid}`, w])).values()];

/** The writes a call's operands name, by namespace in the order named, each with where its first tag stands; the question's own aside, its values the continuation's. */
function tagsOf(operands: readonly Operand[], questionNamespace: string | null): Map<string, string> {
    const tags = new Map<string, string>();
    for (const o of operands) if (o.form === 'tag' && o.namespace !== questionNamespace && !tags.has(o.namespace)) tags.set(o.namespace, o.at);
    return tags;
}

/**
 * The writes a call names, with those its plan's earlier steps named, within MAX_COMPUTE_WRITES: refused by their number alone, which the
 * tags tell, before a write is read -- never by what a write holds.
 */
function writesWithin(tags: ReadonlyMap<string, string>, deps: PrivateDeps): void {
    const earlier = deps.deferred?.tags;
    const named = earlier === undefined ? tags.size : new Set([...earlier.keys(), ...tags.keys()]).size;
    if (named <= MAX_COMPUTE_WRITES) return;
    const of = `the values ${earlier === undefined ? 'it names' : 'the steps name'} are of ${named.toLocaleString('en-US')} writes (a tag's 16 hex digits after its type name its write)`;
    refuse(earlier === undefined
        ? `${of}, past the ${MAX_COMPUTE_WRITES} one computation reads: compute on the values of at most ${MAX_COMPUTE_WRITES} writes a call, then on their results`
        : `${of}, past the ${MAX_COMPUTE_WRITES} one plan reads: narrow the steps' values or rows`);
}

/**
 * The writes the tags name, each by where a tag of it stands, read once under the read rule; a tag of no write the reader may read refused
 * by where it stands, never as written, after the audit line a read in clear wrote is named (`onReleased`): the route's line names it beside
 * the tool's refusal.
 */
async function writesOf(db: PrivateDeps['db'], read: PrivateDeps['read'], tags: ReadonlyMap<string, string>,
    clear?: Parameters<typeof readNamedWrites>[2], onReleased?: (id: string) => void): Promise<Awaited<ReturnType<typeof readNamedWrites>>> {
    if (tags.size === 0) return { writes: [], sourceKeys: [] };
    const material = await readNamedWrites(db, { ...read, namespaces: [...tags.keys()] }, clear);
    if (material.release !== undefined && material.release.released !== null) onReleased?.(material.release.released);
    const held = new Set(material.writes.map((write) => write.namespace));
    const stray = [...tags].find(([namespace]) => !held.has(namespace));
    if (stray !== undefined) refuse(`${stray[1]} holds a tag that stands in nothing this reader may read`);
    return material;
}

/** What a call whose body passes the masker's in public counts is told: its writes counted each as stored, never by the values they hold. */
const bodyPast = (writes: number, what: string, narrow: string): string => `${what}, and the ${writes.toLocaleString('en-US')} writes they name each counted as `
    + `stored, are past what one call of the computation carries: ${narrow}`;

/**
 * The tool `private`: a call read whole, its rows of table lines read, a public result answered in clear, or the masker's computation on
 * the writes the plan's tags name and the earlier results it names, its sealed result into the ledger and its handle, kind and size in
 * the reply. A call it cannot read is `{ error }`, saying only what the form says, with its code where it is an opened plan's step; the masker's
 * refusal or absence is thrown, never a reply.
 */
export function privateTool(deps: PrivateDeps, ledger: ResultLedger, call: unknown, onLines?: OnLines): Promise<PrivateReply | ToolError> {
    return answer(async () => {
        const asked = readCall(call, ledger);
        // The writes the call's own tags name, before any statement: its form's count alone. A count of rows is public by its form, and
        // reads no write whatever its rows' values.
        const counted = asked.op === 'aggregate' && asked.fn === 'count' && asked.rows.form !== 'result';
        if (!counted) writesWithin(tagsOf(operandsIn(asked, {}), deps.questionNamespace), deps);
        const read: Partial<Record<Place, ReadRows>> = {};
        const inputs: Array<[Place, RowsAsked]> = asked.op === 'match' ? [['left', asked.left], ['right', asked.right]] : 'rows' in asked ? [['rows', asked.rows]] : [];
        for (const [place, input] of inputs) {
            if (input.form === 'lines') read[place] = await linesOf(deps, input.lines, place, asked.op === 'aggregate' && asked.fn === 'count', onLines);
        }
        const lines = inputs.some(([place]) => read[place] !== undefined)
            ? Object.fromEntries(inputs.flatMap(([place]) => (read[place]?.said === undefined ? [] : [[place, read[place]!.said!]]))) as Partial<Record<Place, LinesSaid>>
            : undefined;
        // Every document whose lines the computation read, public or not, by the version read: an answer's counts are held to them.
        for (const rows of Object.values(read)) for (const [documentId, version] of rows?.matched ?? []) if (!ledger.lines.has(documentId)) ledger.lines.set(documentId, version);
        // What the reply shows of its lines and what its result is made of, told once it is written; those of an earlier result it computes on were told with
        // that one's reply.
        const linesShown = () => { for (const rows of Object.values(read)) { deps.onShown?.(rows?.shown ?? []); if (rows?.madeOf !== undefined) deps.onMadeOf?.(rows.madeOf); } };
        const operands = operandsIn(asked, read);
        if (isPublic(asked, operands, read)) {
            const reply = publicResult(asked, read, lines, deps.onShown);
            linesShown();
            return reply;
        }
        // The writes the plan's tags name, the lines' with them, counted before any is read, then read under the read rule; a plan's step
        // adds its own to the plan's, whose writes are read once after its last step.
        const tags = tagsOf(operands, deps.questionNamespace);
        writesWithin(tags, deps);
        if (deps.deferred !== undefined) for (const [namespace, at] of tags) if (!deps.deferred.tags.has(namespace)) deps.deferred.tags.set(namespace, `step ${deps.deferred.step}: ${at}`);
        // An agent computes with what it was shown, what stands beside a row among it, whoever wrote it: its tags' writes by the rule alone. The
        // request's filters narrow the lines its rows take.
        const material = deps.deferred === undefined ? await writesOf(deps.db, { reader: deps.read.reader, scope: deps.read.scope }, tags) : { writes: [], sourceKeys: [] };
        const results = resultsIn(asked, operands);
        const { plan, kind, of } = planOf(asked, read);
        const counter = ledger.next();
        const request: ComputeRequest = {
            workspace: deps.workspace, continuation: deps.continuation, currentEpoch: deps.sealing.currentEpoch, epochKeys: deps.sealing.epochKeys,
            sourceKeys: unionOfWraps(material.sourceKeys, results.length === 0 ? [] : deps.sealing.epochKeys), writes: material.writes, results, counter, plan,
        };
        // The call's body in public counts, before the masker's own bound refuses it: a plan counts its one call after its last step.
        if (deps.deferred === undefined && computeCallCount(request).bodyBytes > MASKER_CALL_MAX_BYTES) {
            refuse(bodyPast(material.writes.length, 'its rows and values', `narrow its rows, or compute it in parts, then on their results`));
        }
        const budget = Math.floor(deps.budgetMs());
        // The request's time gone before the call: ended as the route ends a budget run out, never a reply.
        if (!(budget >= 1)) throw new MaskerRefused('deadline_passed');
        const answered = deps.deferred === undefined ? await deps.masker.compute(request, deps.signal, deps.traceId, budget) : deps.deferred.compute(request, { kind, of });
        // A kind, a size or a number other than the form's is the masker's failure, never a value: no reply carries it.
        if (RESULT_TAG.exec(answered.handle)?.[2] !== String(counter) || answered.kind !== kind || answered.of !== of) throw new MaskerUnavailable();
        ledger.results.set(answered.handle, answered);
        ledger.writes.set(answered.handle, [...new Set([...tags.keys(), ...results.flatMap((result) => ledger.writes.get(result.handle) ?? [])])]);
        const documents = new Map<string, number>();
        for (const [documentId, version] of [...Object.values(read).flatMap((rows) => rows?.documents ?? []), ...results.flatMap((result) => ledger.documents.get(result.handle) ?? [])]) {
            documents.set(documentId, version);
        }
        ledger.documents.set(answered.handle, [...documents]);
        linesShown();
        return { result: answered.handle, kind, of, ...(lines === undefined ? {} : { lines }), note: NOTE } satisfies SealedReply;
    }, deps.deferred === undefined ? {} : { opened: true });
}

// ------------------------------------------------------------------------------------------------------------- a plan

// An opened `private` call (packages/masker-wire/src/tools.ts): a plan of steps, each run as the agent's call is, an earlier step written
// in for {"step": n} -- its handle where it depends on a value, its value or rows where it is public. The writes every step's operands name
// are counted step by step and read once after the last step's form; the steps that depend on a value go to the masker together, in one
// plan.compute call, counted first.

/** A step's answer: its result's handle where it depends on a value, or its value or rows in clear, and what its lines read. */
export type StepReply = ({ readonly step: number } & Omit<SealedReply, 'note'>) | ({ readonly step: number } & PublicReply);
export type PlanReply = { readonly steps: readonly StepReply[]; readonly note: string };

const PLAN_NOTE = 'a step\'s "result" is a handle: a citation of a result no call opens, of its kind and of the size of its public input; a public step\'s '
    + 'value or rows are in clear; no result lives past this call';

/** A step's outcome, for the steps after it: a handle and the form's kind and size, or a public reply. */
type Outcome = { readonly sealed: SealedResult } | { readonly public: PublicReply };

/** A step with each earlier step it names written in: a handle where that step depends on a value, a value or rows where it is public. */
function writtenIn(step: Readonly<Record<string, unknown>>, at: number, outcomes: readonly Outcome[]): Record<string, unknown> {
    const named = (value: unknown, key: string): unknown => {
        if (!isStepName(value)) return value;
        const outcome = outcomes[value.step - 1]!;
        if ('sealed' in outcome) return outcome.sealed.handle;
        const reply = outcome.public;
        if ('rows' in reply) {
            if (reply.rows_total !== undefined) refuse(`step ${at}: "${key}" names step ${value.step}, whose rows are past a reply's characters: name its rows anew`);
            return reply.rows;
        }
        if (typeof reply.value !== 'number') refuse(`step ${at}: "${key}" names step ${value.step}, whose result is ${reply.value === null ? 'undefined' : 'a yes or no'}: no operand`);
        return reply.value;
    };
    const listed = (rows: readonly unknown[], key: string) => rows.map((row) => (isObject(row) && row.value !== undefined ? { ...row, value: named(row.value, key) } : row));
    return Object.fromEntries(Object.entries(step).map(([key, held]) => [key, !Array.isArray(held) ? named(held, key)
        : key === 'values' ? held.map((v) => named(v, key)) : key === 'rows' || key === 'left' || key === 'right' ? listed(held, key) : held]));
}

/** A plan's reply within a reply's characters: the public steps' rows that fit, in their order, the rest counted. */
function fitted(steps: readonly StepReply[]): PlanReply {
    const empty = steps.map((s) => ('rows' in s ? { ...s, rows: [], rows_total: s.rows_total ?? s.rows.length } : s));
    let room = REPLY_CHARACTERS - weigh({ steps: empty, note: PLAN_NOTE });
    return {
        steps: steps.map((s) => {
            if (!('rows' in s)) return s;
            const shown = headThatFits(s.rows, (head) => weigh(head) <= room);
            room -= weigh(shown);
            return shown.length === s.rows.length ? s : { ...s, rows: shown, rows_total: s.rows_total ?? s.rows.length };
        }),
        note: PLAN_NOTE,
    };
}

/**
 * What a plan asked in clear hands its route: its reply's presentation, narrowed by the levels read again, and its audit line's id, as soon
 * as they are read; once computed, the reply's text, which the rendering's head binds, and the rendering where a family is still let out.
 */
export type PlanSealed = { readonly told: SealedPresentation; readonly released?: string; readonly text?: string; readonly rendered?: ReplyRenderAnswer };

/**
 * An opened `private` call's plan: each step read and run in order as the agent's call is, its earlier steps written in, a choice on a public
 * condition the step it chooses; the writes its tags name read once, which releases it asked in clear; the steps on a value computed, and
 * rendered in clear, in one call (PlanSealed). A step it cannot read is its refusal, naming the step; the masker's refusal or absence is thrown.
 */
export function planTool(deps: PlanDeps, call: { readonly steps?: unknown }): Promise<{ readonly reply: PlanReply | ToolError; readonly maskerCalls: number; readonly sealed?: PlanSealed }> {
    let maskerCalls = 0;
    let sealed: PlanSealed | undefined;
    const replied = answer(async (): Promise<PlanReply> => {
        // The plan's day, taken once: each of its steps reads its lines on it, whatever the clock says when the step runs.
        const day = todayOf({ now: deps.now });
        const steps = call.steps;
        if (!Array.isArray(steps) || steps.length === 0 || steps.length > PLAN_MOST_STEPS) return refuse(`"steps" takes 1 to ${PLAN_MOST_STEPS} steps`);
        const ledger = {
            results: new Map<string, SealedResult>(), writes: new Map<string, readonly string[]>(), documents: new Map<string, ReadonlyArray<readonly [string, number]>>(),
            lines: new Map<string, number>(), at: 0, next() { return this.at; },
        };
        const deferred: Array<{ readonly step: number; readonly request: ComputeRequest; readonly kind: ResultKind; readonly of: number }> = [];
        const tags = new Map<string, string>();
        const outcomes: Outcome[] = [];
        const replies: StepReply[] = [];
        for (const [index, raw] of steps.entries()) {
            const at = index + 1;
            if (!isObject(raw)) return refuse(`step ${at} takes an object: {"op": the operation, and the keys it reads}`);
            // A choice whose condition is public is the step it chooses, its result public or a handle as that step's.
            if (raw.op === 'choose' && isStepName(raw.condition) && 'public' in outcomes[raw.condition.step - 1]!) {
                const condition = (outcomes[raw.condition.step - 1] as { public: PublicReply }).public;
                if (!('value' in condition) || typeof condition.value !== 'boolean') return refuse(`step ${at}: "condition" names a step whose result is no yes or no`);
                const chosen = (condition.value ? raw.when_true : raw.when_false) as { readonly step: number };
                outcomes.push(outcomes[chosen.step - 1]!);
                replies.push({ ...replies[chosen.step - 1]!, step: at });
                continue;
            }
            ledger.at = at;
            const reply: PrivateReply | ToolError = await privateTool({
                db: deps.db, read: deps.read, day, workspace: deps.workspace, continuation: deps.computation.continuation, questionNamespace: null,
                sealing: { currentEpoch: deps.currentEpoch, epochKeys: [] }, masker: { compute: () => Promise.reject(new MaskerUnavailable()) }, signal: deps.signal,
                budgetMs: deps.budgetMs, deferred: {
                    step: at,
                    compute: (request, form) => {
                        deferred.push({ step: at, request, ...form });
                        return { handle: `[RESULT_${deps.computation.results}_${at}]`, kind: form.kind, of: form.of, families: [], sealed: '' };
                    },
                    // The steps' tags so far: a step counts its writes with them, and the plan reads them once, after its last step.
                    tags,
                },
            }, ledger, writtenIn(raw, at, outcomes));
            if ('error' in reply) return refuse(`step ${at}: ${reply.error}`, (reply as OpenedToolError).code);
            if ('result' in reply) {
                const sealed = ledger.results.get(reply.result)!;
                outcomes.push({ sealed });
                const { note: _, ...said } = reply;
                replies.push({ step: at, ...said });
            } else {
                outcomes.push({ public: reply });
                replies.push({ step: at, ...reply });
            }
        }
        const clear = deps.clear === undefined || deferred.length === 0 ? undefined : deps.clear;
        // Each result asked in clear by the writes it read, its own and its inputs': the audit counts those the clear lets out.
        const results = deferred.map(({ step }) => ledger.writes.get(`[RESULT_${deps.computation.results}_${step}]`) ?? []);
        const material = await writesOf(deps.db, deps.read, tags, clear === undefined ? undefined : { read: { ...clear.read, at: deps.now() }, results }, deps.onReleased);
        const plan = fitted(replies);
        // Asked in clear, the reply's text before the call that renders its handles, its presentation narrowed by the levels read again.
        let rendering: PlanComputeRequest['rendering'];
        let text: string | undefined;
        if (clear !== undefined) {
            const release = material.release;
            if (release === undefined) throw new Error('a plan asked in clear computes a value and read no write');
            const told = exitsOf('clear', narrowedPolicy(clear.policy, release.policy), SEALED_CLEAR, true).presentation;
            text = JSON.stringify({ data: plan, presentation: told });
            sealed = { told, ...(release.released === null ? {} : { released: release.released }) };
            if (told.effective === SEALED_CLEAR) rendering = { replyKey: clear.replyKey, proof: clear.proof, result: text, policy: release.policy, heldBack: material.heldBack ?? [] };
        }
        if (deferred.length > 0) {
            const request: PlanComputeRequest = {
                workspace: deps.workspace, continuation: deps.computation.continuation, currentEpoch: deps.currentEpoch, sourceKeys: material.sourceKeys,
                writes: material.writes, plan: steps, steps: deferred.map(({ step, request: asked }) => ({ step, plan: asked.plan })),
                ...(rendering === undefined ? {} : { rendering }),
            };
            // The call's body in public counts, before the masker's own bound refuses it.
            if (computeCallCount(request).bodyBytes > MASKER_CALL_MAX_BYTES) refuse(bodyPast(material.writes.length, 'the steps that depend on a value', 'narrow their rows'));
            const budget = Math.floor(deps.budgetMs());
            // The request's time gone before the call: ended as the route ends a budget run out, never a reply.
            if (!(budget >= 1)) throw new MaskerRefused('deadline_passed');
            maskerCalls += 1;
            const computed = await deps.masker.planCompute(request, deps.signal, deps.traceId, budget);
            // A step, a kind, a size or a number other than the form's is the masker's failure, never a value: no reply carries it.
            const right = computed.results.length === deferred.length && computed.results.every((r, i) => r.step === deferred[i]!.step
                && RESULT_TAG.exec(r.handle)?.[1] === deps.computation.results && RESULT_TAG.exec(r.handle)?.[2] === String(r.step) && r.kind === deferred[i]!.kind && r.of === deferred[i]!.of)
                && (computed.rendered === undefined) === (rendering === undefined);
            if (!right) throw new MaskerUnavailable();
            if (sealed !== undefined && text !== undefined) sealed = { ...sealed, text, ...(computed.rendered === undefined ? {} : { rendered: computed.rendered }) };
        }
        return plan;
    }, { opened: true });
    return replied.then((reply) => ({ reply, maskerCalls, ...(sealed === undefined ? {} : { sealed }) }));
}
