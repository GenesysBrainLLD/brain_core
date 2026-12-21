// The computation's forms, the one copy the masker, the surface and the core read: a computation's plan as the core hands the masker one
// (ComputePlan), and a step as a call writes it -- the agent's call of `private` (services/core/src/answer/private.ts), an earlier result
// named by its handle, and each step of a plan an outside agent seals for `private` (tools.ts), an earlier step's result named {"step": n},
// n below the step's own. planHolds and agentStepFaults hold either to the form alone, before the core reads anything: an operation of
// STEP_OPS and the keys it reads, operands of their forms, rows listed, an earlier result's or a table's lines, within the bounds.

import { RESULT_TAG } from './answer.ts';
import { DOCUMENT_ID } from './completion.ts';
import { WHOLE_MOST } from './tools.ts';

export type Comparator = 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'ne';
export const COMPARATORS: readonly Comparator[] = Object.freeze(['gt', 'gte', 'lt', 'lte', 'eq', 'ne']);

/** An operand as a plan writes it: a Tier 3 amount tag, the same with '-' before it (a sign the text writes around it), a plain number, or a number's handle. */
export type Operand = string;

/** An amount's operand: a Tier 3 amount tag of the strict grammar, its namespace and its counter, with one '-' before it at the most. */
export const AMOUNT_OPERAND = /^(-?)\[AMOUNT_([0-9a-f]{16})_([1-9][0-9]{0,5})\]$/;
/** A plain number, which the core computes on alone: a plan of plain numbers alone is no computation of the masker's. */
export const PLAIN_NUMBER = /^-?[0-9][0-9,]*(\.[0-9]+)?$/;
/** The most operands, or listed rows, of a plan, and the most rows a top or a bottom keeps. Provisional, to the final benchmark. */
export const COMPUTE_MOST_VALUES = 2_000;
/** A listed row's public id, 1 to 120 UTF-16 units, and its label, at most 400: what a plan lists of a row beside its value. */
export const ROW_ID_MOST_UNITS = 120;
export const ROW_LABEL_MOST_UNITS = 400;

/** A row a plan lists or the core read of a table's lines: its public id and label, and its value's operand. */
export type ListedRow = { readonly id: string; readonly label: string; readonly value: Operand };

/** The rows of a selection or an aggregate: listed, or an earlier result's, by its handle. */
export type RowsInput = { readonly listed: readonly ListedRow[] } | { readonly result: string };

export const ARITHMETIC_OPS = Object.freeze(['sum', 'mean', 'min', 'max', 'difference', 'ratio', 'product', 'percent_change', 'abs'] as const);
export const AGGREGATE_FNS = Object.freeze(['count', 'sum', 'mean', 'min', 'max'] as const);

/** An operation by its form alone, as the core read the model's call: no member depends on a value, and each is read. */
export type ComputePlan =
    | { readonly op: (typeof ARITHMETIC_OPS)[number]; readonly values: readonly Operand[] }
    | { readonly op: 'filter'; readonly rows: RowsInput; readonly cmp: Comparator; readonly threshold: Operand }
    | { readonly op: 'top' | 'bottom'; readonly rows: RowsInput; readonly n: number }
    | { readonly op: 'argmax' | 'argmin'; readonly rows: RowsInput }
    | { readonly op: 'sort'; readonly rows: RowsInput; readonly order: 'asc' | 'desc' }
    | { readonly op: 'aggregate'; readonly fn: (typeof AGGREGATE_FNS)[number]; readonly rows: RowsInput }
    | { readonly op: 'compare'; readonly a: Operand; readonly cmp: Comparator; readonly b: Operand }
    | { readonly op: 'choose'; readonly condition: string; readonly whenTrue: string; readonly whenFalse: string }
    | { readonly op: 'match'; readonly left: RowsInput; readonly right: RowsInput };

/** The most steps a plan holds. Provisional, to the final benchmark. */
export const PLAN_MOST_STEPS = 16;

const SELECTIONS = ['filter', 'top', 'bottom', 'argmax', 'argmin', 'sort'] as const;
/** Every operation a step names: the arithmetic, the aggregates, the selections, a comparison, a choice and a match. */
export const STEP_OPS: readonly string[] = Object.freeze([...new Set<string>([...ARITHMETIC_OPS, ...AGGREGATE_FNS, ...SELECTIONS, 'compare', 'choose', 'match'])]);
/** The census's filters of lines, as a read of table lines and a step's lines name them. */
export const LINE_FILTERS: readonly string[] = Object.freeze(['doc', 'page', 'table', 'contains', 'contains_any', 'cell']);
/** What a step's lines name beside the census's filters: the value's column, the labels', the unit's, and which lines. */
export const LINE_OWN_KEYS: readonly string[] = Object.freeze(['value', 'label', 'distinct', 'lines', 'from', 'to', 'skip']);
/** A listed row's keys, each present. */
export const ROW_KEYS: readonly string[] = Object.freeze(['id', 'label', 'value']);

/** Whether an operation of both kinds -- `sum`, `mean`, `min`, `max` -- reads values: given no rows. Every other arithmetic does. */
export const readsValues = (op: string, step: Readonly<Record<string, unknown>>): boolean =>
    (ARITHMETIC_OPS as readonly string[]).includes(op) && !((AGGREGATE_FNS as readonly string[]).includes(op) && step.rows !== undefined);

/** The keys an operation reads, by its name and whether it reads values. */
export function stepKeys(op: string, overValues: boolean): readonly string[] {
    if (overValues) return ['op', 'values'];
    switch (op) {
        case 'filter': return ['op', 'rows', 'cmp', 'threshold'];
        case 'top': case 'bottom': return ['op', 'rows', 'n'];
        case 'sort': return ['op', 'rows', 'order'];
        case 'compare': return ['op', 'a', 'cmp', 'b'];
        case 'choose': return ['op', 'condition', 'when_true', 'when_false'];
        case 'match': return ['op', 'left', 'right'];
        default: return ['op', 'rows'];
    }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
/** An earlier step's result as a later step names it: exactly {"step": n}. */
export const isStepName = (value: unknown): value is { readonly step: number } => isRecord(value) && Object.keys(value).length === 1 && Number.isSafeInteger(value.step);
/** How a step names an earlier result: a plan's step by {"step": n}, n below its own; the agent's one step by a handle its request returned. */
type Earlier = (value: unknown) => boolean;
const stepBefore = (at: number): Earlier => (value) => isStepName(value) && value.step >= 1 && value.step < at;
const byHandle: Earlier = (value) => isText(value) && RESULT_TAG.test(value);
/** A JSON number as a plain number: one JavaScript writes in plain digits. */
const plainJson = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && /^-?[0-9]+(\.[0-9]+)?$/.test(String(value));
const operand = (value: unknown, earlier: Earlier): boolean => (isText(value) && !RESULT_TAG.test(value) && (AMOUNT_OPERAND.test(value) || PLAIN_NUMBER.test(value)))
    || plainJson(value) || earlier(value);
const whole = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= WHOLE_MOST;
const wholes = (value: unknown): boolean => whole(value) || (Array.isArray(value) && value.length >= 1 && value.every(whole));
const word = (value: unknown): boolean => isText(value) && value !== '';
const words = (value: unknown): boolean => word(value) || (Array.isArray(value) && value.length >= 1 && value.every(word));
/** A column: its name as a table's first line writes it, a list of names, or a cell's place, 1 the first after the line's first, -1 the last. */
const column = (value: unknown): boolean => words(value) || (Number.isSafeInteger(value) && value !== 0 && Math.abs(value as number) < 200);
const document = (value: unknown): boolean => isText(value) && DOCUMENT_ID.test(value);

/** A table's lines as a step names them: the census's filters and the lines' own keys, each of its form, and nothing else. */
function linesHold(value: Readonly<Record<string, unknown>>): boolean {
    return Object.entries(value).every(([key, held]) => {
        switch (key) {
            case 'doc': return document(held) || (Array.isArray(held) && held.length >= 1 && held.every(document));
            case 'page': case 'table': case 'lines': case 'skip': return wholes(held);
            case 'from': case 'to': return whole(held);
            case 'contains': case 'contains_any': return words(held);
            case 'cell': return isRecord(held) && Object.keys(held).length >= 1 && Object.entries(held).every(([name, text]) => name !== '' && (words(text) || plainJson(text)));
            case 'value': case 'distinct': return column(held);
            case 'label': return column(held) || (Array.isArray(held) && held.length >= 1 && held.every(column));
            default: return false;
        }
    });
}

/** A step's rows: an earlier result's, a table's lines, or rows listed, each its three keys, its id once and within its bound. */
function rowsHold(value: unknown, earlier: Earlier): boolean {
    if (isStepName(value) || isText(value)) return earlier(value);
    if (isRecord(value)) return linesHold(value);
    if (!Array.isArray(value) || value.length > COMPUTE_MOST_VALUES) return false;
    const ids = new Set<unknown>(value.map((row) => (isRecord(row) ? row.id : null)));
    return ids.size === value.length && value.every((row) => isRecord(row) && Object.keys(row).length === ROW_KEYS.length && ROW_KEYS.every((key) => Object.hasOwn(row, key))
        && isText(row.id) && row.id.length >= 1 && row.id.length <= ROW_ID_MOST_UNITS && isText(row.label) && row.label.length <= ROW_LABEL_MOST_UNITS && operand(row.value, earlier));
}

/** Whether one key a step's operation reads holds its form, an earlier result named as `earlier` reads it. */
function keyHolds(op: string, key: string, value: unknown, earlier: Earlier): boolean {
    switch (key) {
        case 'op': return true;
        case 'values': {
            const arity = op === 'ratio' || op === 'percent_change' ? 2 : op === 'abs' ? 1 : null;
            return Array.isArray(value) && value.length >= 1 && value.length <= COMPUTE_MOST_VALUES && (arity === null || value.length === arity) && value.every((v) => operand(v, earlier));
        }
        case 'rows': case 'left': case 'right': return rowsHold(value, earlier);
        case 'cmp': return (COMPARATORS as readonly unknown[]).includes(value);
        case 'threshold': case 'a': case 'b': return operand(value, earlier);
        case 'n': return Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= COMPUTE_MOST_VALUES;
        case 'order': return value === 'asc' || value === 'desc';
        case 'condition': case 'when_true': case 'when_false': return earlier(value);
        default: return false;
    }
}

/**
 * The keys of a step that hold no form of its operation's: those its operation does not read (`strays`), and those it reads, missing or of
 * another form (`malformed`); its operation's own where it names none of STEP_OPS, and both of an operation that reads values or rows
 * where the step gives both or neither. None of either, the step holds.
 */
function faultsOf(step: Readonly<Record<string, unknown>>, earlier: Earlier): { readonly strays: readonly string[]; readonly malformed: readonly string[] } {
    if (!isText(step.op) || !STEP_OPS.includes(step.op)) return { strays: [], malformed: ['op'] };
    const op = step.op;
    const both = (ARITHMETIC_OPS as readonly string[]).includes(op) && (AGGREGATE_FNS as readonly string[]).includes(op);
    if (both && (step.values === undefined) === (step.rows === undefined)) return { strays: [], malformed: ['values', 'rows'] };
    const keys = stepKeys(op, readsValues(op, step));
    return {
        strays: Object.keys(step).filter((key) => !keys.includes(key)),
        malformed: keys.filter((key) => step[key] === undefined || !keyHolds(op, key, step[key], earlier)),
    };
}

/** A step held to its form, an earlier result named as `earlier` reads it: an operation and exactly the keys it reads, each of its form. */
function stepHolds(step: unknown, earlier: Earlier): boolean {
    if (!isRecord(step)) return false;
    const { strays, malformed } = faultsOf(step, earlier);
    return strays.length === 0 && malformed.length === 0;
}

/** Whether a plan's steps hold to their form: one to PLAN_MOST_STEPS, each a step of its form naming only steps before it. */
export const planHolds = (steps: unknown): steps is readonly Readonly<Record<string, unknown>>[] =>
    Array.isArray(steps) && steps.length >= 1 && steps.length <= PLAN_MOST_STEPS && steps.every((step, i) => stepHolds(step, stepBefore(i + 1)));

/** The keys of the agent's call of `private`, its tool's name aside, that hold no step's form, an earlier result named by its handle. */
export const agentStepFaults = (step: Readonly<Record<string, unknown>>) => faultsOf(step, byHandle);
