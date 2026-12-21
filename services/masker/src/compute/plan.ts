// The form of a computation's plan (calls/compute.ts), read strictly from the plan and the request's public members alone -- the earlier
// results by their kind and size, the namespaces of the writes and of the question --, before any value is opened: a plan the masker cannot
// read is plan_malformed, whatever the values behind its tags. The form fixes the result's kind and the size of its public input, all the
// answer says beside the sealed result. A plan of plain numbers alone is malformed too, and a count over listed rows, their number: public
// stays public, the core's to compute in clear.

import {
    AGGREGATE_FNS, AMOUNT_OPERAND, ARITHMETIC_OPS, COMPARATORS, COMPUTE_MOST_VALUES, PLAIN_NUMBER, RESULT_TAG, ROW_ID_MOST_UNITS, ROW_LABEL_MOST_UNITS,
    type Comparator, type ResultKind,
} from '../../../../packages/masker-wire/src/index.ts';
import { refused } from '../calls/refusal.ts';

/** An operand by its form: a Tier 3 amount of a namespace and a counter, negated or not; a plain number; a number's earlier result. */
export type FormedOperand =
    | { readonly kind: 'tag'; readonly namespace: string; readonly counter: number; readonly negative: boolean }
    | { readonly kind: 'plain'; readonly value: number }
    | { readonly kind: 'result'; readonly counter: number };

/** A rows input by its form: the operands of the rows a plan lists, in their order, or an earlier rows result and its size. */
export type FormedRows = { readonly kind: 'listed'; readonly values: readonly FormedOperand[] } | { readonly kind: 'result'; readonly counter: number; readonly of: number };

export type Arithmetic = (typeof ARITHMETIC_OPS)[number];
export type Aggregate = (typeof AGGREGATE_FNS)[number];

export type FormedPlan =
    | { readonly op: Arithmetic; readonly values: readonly FormedOperand[] }
    | { readonly op: 'filter'; readonly rows: FormedRows; readonly cmp: Comparator; readonly threshold: FormedOperand }
    | { readonly op: 'top' | 'bottom'; readonly rows: FormedRows; readonly n: number }
    | { readonly op: 'argmax' | 'argmin'; readonly rows: FormedRows }
    | { readonly op: 'sort'; readonly rows: FormedRows; readonly order: 'asc' | 'desc' }
    | { readonly op: 'aggregate'; readonly fn: Aggregate; readonly rows: FormedRows }
    | { readonly op: 'compare'; readonly a: FormedOperand; readonly cmp: Comparator; readonly b: FormedOperand }
    | { readonly op: 'choose'; readonly condition: number; readonly whenTrue: number; readonly whenFalse: number }
    | { readonly op: 'match'; readonly left: FormedRows; readonly right: FormedRows };

/** A plan read: its form, the result's kind and size, the namespaces and the earlier results it names, and how many operands it holds. */
export type Formed = {
    readonly plan: FormedPlan;
    readonly kind: ResultKind;
    readonly of: number;
    readonly namespaces: ReadonlySet<string>;
    readonly handles: ReadonlySet<number>;
    readonly operands: number;
};

/** The earlier results a request hands back, by their handle: the kind and the size each was answered with. */
export type EarlierResult = { readonly handle: string; readonly kind: ResultKind; readonly of: number };

/** What the form is read against: the request's results namespace, the namespaces its operands may name, the earlier results and the counter. */
export type FormContext = { readonly rn: string; readonly namespaces: ReadonlySet<string>; readonly results: readonly EarlierResult[]; readonly counter: number };

/** The largest result's number, the handle's grammar's (RESULT_TAG). */
const MOST_COUNTER = 999_999;
const ARITHMETIC: ReadonlySet<unknown> = new Set(ARITHMETIC_OPS);
const AGGREGATES: ReadonlySet<unknown> = new Set(AGGREGATE_FNS);
const CMPS: ReadonlySet<unknown> = new Set(COMPARATORS);
/** How many values each arithmetic takes: exactly two, exactly one, or one at least. */
const ARITY: Readonly<Partial<Record<Arithmetic, number>>> = Object.freeze({ ratio: 2, percent_change: 2, abs: 1 });
/** Every member of each operation, and none other. */
const MEMBERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
    filter: ['op', 'rows', 'cmp', 'threshold'], top: ['op', 'rows', 'n'], bottom: ['op', 'rows', 'n'], argmax: ['op', 'rows'], argmin: ['op', 'rows'],
    sort: ['op', 'rows', 'order'], aggregate: ['op', 'fn', 'rows'], compare: ['op', 'a', 'cmp', 'b'], choose: ['op', 'condition', 'whenTrue', 'whenFalse'],
    match: ['op', 'left', 'right'],
});

const malformed = (): never => refused('plan_malformed');
type Json = Readonly<Record<string, unknown>>;
const recordOf = (v: unknown): Json => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Json : malformed());
const exactly = (v: Json, members: readonly string[]): Json => (Object.keys(v).length === members.length && members.every((m) => Object.hasOwn(v, m)) ? v : malformed());

/**
 * The earlier results, before the plan: each of the request's results namespace, else capability_scope_mismatch -- a result of another
 * request is a scope's breach, whatever the plan --; each handle once; the counter above every one of them, within the handle's grammar.
 */
function earlier(context: FormContext): ReadonlyMap<number, EarlierResult> {
    const byCounter = new Map<number, EarlierResult>();
    for (const result of context.results) {
        const handle = RESULT_TAG.exec(result.handle);
        if (handle === null || handle[1] !== context.rn) refused('capability_scope_mismatch');
    }
    for (const result of context.results) {
        const counter = Number(RESULT_TAG.exec(result.handle)![2]);
        if (byCounter.has(counter)) malformed();
        byCounter.set(counter, result);
    }
    if (!Number.isInteger(context.counter) || context.counter < 1 || context.counter > MOST_COUNTER || [...byCounter.keys()].some((c) => c >= context.counter)) malformed();
    return byCounter;
}

/** The plan read, every member of its grammar, every handle an earlier result of the kind its place takes; or plan_malformed. */
export function formOf(plan: unknown, context: FormContext): Formed {
    const results = earlier(context);
    const namespaces = new Set<string>();
    const handles = new Set<number>();
    let operands = 0;
    const handle = (text: unknown, kind: ResultKind): EarlierResult & { readonly counter: number } => {
        const m = typeof text === 'string' ? RESULT_TAG.exec(text) : null;
        const result = m === null || m[1] !== context.rn ? undefined : results.get(Number(m[2]));
        if (result === undefined || result.kind !== kind) malformed();
        handles.add(Number(m![2]));
        operands += 1;
        return { ...result!, counter: Number(m![2]) };
    };
    const operand = (value: unknown): FormedOperand => {
        if (typeof value !== 'string') malformed();
        const tag = AMOUNT_OPERAND.exec(value as string);
        if (tag !== null) {
            if (!context.namespaces.has(tag[2] as string)) malformed();
            namespaces.add(tag[2] as string);
            operands += 1;
            return { kind: 'tag', namespace: tag[2] as string, counter: Number(tag[3]), negative: tag[1] === '-' };
        }
        if (PLAIN_NUMBER.test(value as string)) {
            const number = Number((value as string).replaceAll(',', ''));
            if (!Number.isFinite(number)) malformed();
            operands += 1;
            return { kind: 'plain', value: number + 0 };
        }
        return { kind: 'result', counter: handle(value, 'number').counter };
    };
    const rows = (value: unknown): FormedRows => {
        const input = recordOf(value);
        if (Object.hasOwn(input, 'result')) {
            const r = handle(exactly(input, ['result']).result, 'rows');
            return { kind: 'result', counter: r.counter, of: r.of };
        }
        const listed = exactly(input, ['listed']).listed;
        if (!Array.isArray(listed) || listed.length < 1 || listed.length > COMPUTE_MOST_VALUES) malformed();
        const ids = new Set<string>();
        const values = (listed as unknown[]).map((item) => {
            const row = exactly(recordOf(item), ['id', 'label', 'value']);
            if (typeof row.id !== 'string' || row.id.length < 1 || row.id.length > ROW_ID_MOST_UNITS || ids.has(row.id)) malformed();
            if (typeof row.label !== 'string' || row.label.length > ROW_LABEL_MOST_UNITS) malformed();
            ids.add(row.id as string);
            return operand(row.value);
        });
        return { kind: 'listed', values };
    };
    const cmp = (value: unknown): Comparator => (CMPS.has(value) ? value as Comparator : malformed());
    const sizeOf = (input: FormedRows) => (input.kind === 'listed' ? input.values.length : input.of);

    const p = recordOf(plan);
    const op = p.op;
    let formed: FormedPlan;
    let kind: ResultKind;
    let of: number;
    if (ARITHMETIC.has(op)) {
        const values = exactly(p, ['op', 'values']).values;
        const arity = ARITY[op as Arithmetic];
        if (!Array.isArray(values) || values.length < 1 || values.length > COMPUTE_MOST_VALUES || (arity !== undefined && values.length !== arity)) malformed();
        formed = { op: op as Arithmetic, values: (values as unknown[]).map(operand) };
        [kind, of] = ['number', (values as unknown[]).length];
    } else if (typeof op === 'string' && Object.hasOwn(MEMBERS, op)) {
        exactly(p, MEMBERS[op] as readonly string[]);
        switch (op) {
            case 'filter': {
                const input = rows(p.rows);
                formed = { op, rows: input, cmp: cmp(p.cmp), threshold: operand(p.threshold) };
                [kind, of] = ['rows', sizeOf(input)];
                break;
            }
            case 'top':
            case 'bottom': {
                const input = rows(p.rows);
                if (!Number.isInteger(p.n) || (p.n as number) < 1 || (p.n as number) > COMPUTE_MOST_VALUES) malformed();
                formed = { op, rows: input, n: p.n as number };
                [kind, of] = ['rows', sizeOf(input)];
                break;
            }
            case 'argmax':
            case 'argmin': {
                const input = rows(p.rows);
                formed = { op, rows: input };
                [kind, of] = ['rows', sizeOf(input)];
                break;
            }
            case 'sort': {
                const input = rows(p.rows);
                if (p.order !== 'asc' && p.order !== 'desc') malformed();
                formed = { op, rows: input, order: p.order as 'asc' | 'desc' };
                [kind, of] = ['rows', sizeOf(input)];
                break;
            }
            case 'aggregate': {
                if (!AGGREGATES.has(p.fn)) malformed();
                const input = rows(p.rows);
                formed = { op, fn: p.fn as Aggregate, rows: input };
                [kind, of] = ['number', sizeOf(input)];
                break;
            }
            case 'compare':
                formed = { op, a: operand(p.a), cmp: cmp(p.cmp), b: operand(p.b) };
                [kind, of] = ['boolean', 2];
                break;
            case 'choose': {
                const condition = handle(p.condition, 'boolean');
                const whenTrue = typeof p.whenTrue === 'string' ? RESULT_TAG.exec(p.whenTrue) : null;
                const chosen = whenTrue === null || whenTrue[1] !== context.rn ? undefined : results.get(Number(whenTrue[2]));
                if (chosen === undefined) malformed();
                const yes = handle(p.whenTrue, chosen!.kind);
                const no = handle(p.whenFalse, chosen!.kind);
                formed = { op, condition: condition.counter, whenTrue: yes.counter, whenFalse: no.counter };
                [kind, of] = [chosen!.kind, Math.max(yes.of, no.of)];
                break;
            }
            default: {
                const left = rows(p.left);
                formed = { op: 'match', left, right: rows(p.right) };
                [kind, of] = ['rows', sizeOf(left)];
            }
        }
    } else {
        return malformed();
    }
    if (isPublic(formed)) malformed();
    return { plan: formed, kind, of, namespaces, handles, operands };
}

/**
 * Whether a plan's result is public: it reads plain numbers alone -- listed rows of plain values, plain operands, no tag and no earlier
 * result --, or it counts listed rows, whose number is the listing's whatever their values; a count over an earlier result is a selection's.
 */
function isPublic(plan: FormedPlan): boolean {
    const plain = (o: FormedOperand) => o.kind === 'plain';
    const listedPlain = (r: FormedRows) => r.kind === 'listed' && r.values.every(plain);
    switch (plan.op) {
        case 'filter': return listedPlain(plan.rows) && plain(plan.threshold);
        case 'aggregate': return plan.fn === 'count' ? plan.rows.kind === 'listed' : listedPlain(plan.rows);
        case 'top': case 'bottom': case 'argmax': case 'argmin': case 'sort': return listedPlain(plan.rows);
        case 'compare': return plain(plan.a) && plain(plan.b);
        case 'choose': return false;
        case 'match': return listedPlain(plan.left) && listedPlain(plan.right);
        default: return plan.values.every(plain);
    }
}
