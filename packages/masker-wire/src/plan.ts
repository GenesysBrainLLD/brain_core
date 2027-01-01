// The computation's forms, the one copy the masker, the surface and the core read: a computation's plan as the core hands the masker one
// (ComputePlan), and a step as a call writes it -- the agent's call of `private` (services/core/src/answer/private.ts), an earlier result
// named by its handle, and each step of a plan an outside agent seals for `private` (tools.ts), an earlier step's result named {"step": n},
// n below the step's own. planFault and agentStepFaults hold either to the form alone, before the core reads anything: an operation of
// STEP_OPS and the keys it reads, operands of their forms, rows listed, an earlier result's or a table's lines, within the bounds.

import { RESULT_TAG } from './answer.ts';
import { DOCUMENT_ID } from './completion.ts';
import { firstItem, firstMember, inside, strangerIn, unless, type FormFault } from './formFault.ts';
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
/** The furthest cell of a line a column's place names, from the line's first or from its last. */
export const COLUMN_MOST = 199;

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

/** Every key a step's operation reads, whichever it is. */
const STEP_KEYS: ReadonlySet<string> = new Set(STEP_OPS.flatMap((op) => [...stepKeys(op, true), ...stepKeys(op, false)]));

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
/** An earlier result off its name: at a member beside `step`, or whole. */
const earlierFault = (value: unknown, earlier: Earlier): FormFault | null => (isRecord(value) ? strangerIn(value, (name) => name === 'step') : null) ?? unless(earlier(value));
const operandFault = (value: unknown, earlier: Earlier): FormFault | null => (operand(value, earlier) ? null : earlierFault(value, earlier));
const whole = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= WHOLE_MOST;
const word = (value: unknown): boolean => isText(value) && value !== '';
/** A column: its name as a table's first line writes it, a list of names, or a cell's place, 1 the first after the line's first, -1 the last. */
const columnPlace = (value: unknown): boolean => Number.isSafeInteger(value) && value !== 0 && Math.abs(value as number) <= COLUMN_MOST;
const document = (value: unknown): boolean => isText(value) && DOCUMENT_ID.test(value);

/** One value of a form, or a list of them, one at the least: off as a whole, or at the first item off the form. */
const oneOrMore = (value: unknown, one: (item: unknown) => boolean): FormFault | null => (one(value) ? null
    : !Array.isArray(value) || value.length < 1 ? unless(false) : firstItem(value, (item) => unless(one(item))));
const columnFault = (value: unknown): FormFault | null => (columnPlace(value) ? null : oneOrMore(value, word));

const isLineKey = (key: string): boolean => LINE_FILTERS.includes(key) || LINE_OWN_KEYS.includes(key);

/** A table's lines as a step names them: the census's filters and the lines' own keys, each of its form, and nothing else. */
function linesFault(value: Readonly<Record<string, unknown>>): FormFault | null {
    return strangerIn(value, isLineKey) ?? firstMember(value, (held, key) => {
        switch (key) {
            case 'doc': return oneOrMore(held, document);
            case 'from': case 'to': return unless(whole(held));
            case 'contains': case 'contains_any': return oneOrMore(held, word);
            case 'cell': return !isRecord(held) || Object.keys(held).length < 1 ? unless(false)
                : strangerIn(held, (name) => name !== '') ?? firstMember(held, (text) => (plainJson(text) ? null : oneOrMore(text, word)));
            case 'value': case 'distinct': return columnFault(held);
            case 'label': return columnFault(held) === null ? null : Array.isArray(held) && held.length >= 1 ? firstItem(held, columnFault) : unless(false);
            // `page`, `table`, `lines` and `skip`.
            default: return oneOrMore(held, whole);
        }
    });
}

/** A step's rows: an earlier result's, a table's lines, or rows listed, each its three keys, its id once and within its bound. */
function rowsFault(value: unknown, earlier: Earlier): FormFault | null {
    if (isStepName(value) || isText(value)) return unless(earlier(value));
    if (isRecord(value)) return Object.hasOwn(value, 'step') && !Object.keys(value).some(isLineKey) ? earlierFault(value, earlier) : linesFault(value);
    if (!Array.isArray(value) || value.length > COMPUTE_MOST_VALUES) return unless(false);
    const ids = new Set<unknown>();
    return firstItem(value, (row) => {
        if (!isRecord(row)) return unless(false);
        const stranger = strangerIn(row, (key) => ROW_KEYS.includes(key));
        if (stranger !== null) return stranger;
        const id = row.id;
        if (!isText(id) || id.length < 1 || id.length > ROW_ID_MOST_UNITS || ids.has(id)) return inside('id', unless(false));
        ids.add(id);
        return inside('label', unless(isText(row.label) && row.label.length <= ROW_LABEL_MOST_UNITS)) ?? inside('value', operandFault(row.value, earlier));
    });
}

/** Where one key a step's operation reads is off its form, an earlier result named as `earlier` reads it; null where it holds. */
function keyFault(op: string, key: string, value: unknown, earlier: Earlier): FormFault | null {
    switch (key) {
        case 'op': return null;
        case 'values': {
            const arity = op === 'ratio' || op === 'percent_change' ? 2 : op === 'abs' ? 1 : null;
            return Array.isArray(value) && value.length >= 1 && value.length <= COMPUTE_MOST_VALUES && (arity === null || value.length === arity)
                ? firstItem(value, (one) => operandFault(one, earlier)) : unless(false);
        }
        case 'rows': case 'left': case 'right': return rowsFault(value, earlier);
        case 'cmp': return unless((COMPARATORS as readonly unknown[]).includes(value));
        case 'threshold': case 'a': case 'b': return operandFault(value, earlier);
        case 'n': return unless(Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= COMPUTE_MOST_VALUES);
        case 'order': return unless(value === 'asc' || value === 'desc');
        case 'condition': case 'when_true': case 'when_false': return earlierFault(value, earlier);
        default: return unless(false);
    }
}

/** Whether a step names an operation that reads values or rows and gives both or neither: which of its keys are off, no one key says. */
const bothOrNeither = (op: string, step: Readonly<Record<string, unknown>>): boolean => (ARITHMETIC_OPS as readonly string[]).includes(op)
    && (AGGREGATE_FNS as readonly string[]).includes(op) && (step.values === undefined) === (step.rows === undefined);

/**
 * The keys of a step that hold no form of its operation's: those its operation does not read (`strays`), and those it reads, missing or of
 * another form (`malformed`); its operation's own where it names none of STEP_OPS, and both of an operation that reads values or rows
 * where the step gives both or neither. None of either, the step holds.
 */
function faultsOf(step: Readonly<Record<string, unknown>>, earlier: Earlier): { readonly strays: readonly string[]; readonly malformed: readonly string[] } {
    if (!isText(step.op) || !STEP_OPS.includes(step.op)) return { strays: [], malformed: ['op'] };
    const op = step.op;
    if (bothOrNeither(op, step)) return { strays: [], malformed: ['values', 'rows'] };
    const keys = stepKeys(op, readsValues(op, step));
    return {
        strays: Object.keys(step).filter((key) => !keys.includes(key)),
        malformed: keys.filter((key) => step[key] === undefined || keyFault(op, key, step[key], earlier) !== null),
    };
}

/** Where a step is off its form, an earlier result named as `earlier` reads it: an operation and exactly the keys it reads, each of its form. */
function stepFault(step: unknown, earlier: Earlier): FormFault | null {
    if (!isRecord(step)) return unless(false);
    // A name no operation reads before the operation it may be the name of: `operation` in the place of `op`.
    const unknown = strangerIn(step, (key) => STEP_KEYS.has(key));
    if (unknown !== null) return unknown;
    if (!isText(step.op) || !STEP_OPS.includes(step.op)) return inside('op', unless(false));
    const op = step.op;
    if (bothOrNeither(op, step)) return unless(false);
    const keys = stepKeys(op, readsValues(op, step));
    const stranger = strangerIn(step, (key) => keys.includes(key));
    if (stranger !== null) return stranger;
    for (const key of keys) {
        const fault = inside(key, keyFault(op, key, step[key], earlier));
        if (fault !== null) return fault;
    }
    return null;
}

/** Where a plan's steps are off their form: one to PLAN_MOST_STEPS, each a step of its form naming only steps before it; null where they hold. */
export const planFault = (steps: unknown): FormFault | null => (!Array.isArray(steps) || steps.length < 1 || steps.length > PLAN_MOST_STEPS ? unless(false)
    : firstItem(steps, (step, i) => stepFault(step, stepBefore(i + 1))));

/** The keys of the agent's call of `private`, its tool's name aside, that hold no step's form, an earlier result named by its handle. */
export const agentStepFaults = (step: Readonly<Record<string, unknown>>) => faultsOf(step, byHandle);
