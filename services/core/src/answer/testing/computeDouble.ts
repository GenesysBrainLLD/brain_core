// A double of the masker's `compute` for the computation's lessons (services/core/src/answer/private.test.ts): it records each request,
// refuses what the masker refuses by the form -- a listed input of no row, a plan of plain numbers alone -- and answers by the plan's
// form, the handle of the request's number, the kind and the size the form fixes, its `sealed` the result computed on a world's values,
// a map of tags to numbers that is TEST material. A lesson makes it refuse, go away, or answer a size the form does not fix.

import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../../masker/channel.ts';
import type { ComputeRequest, MaskerRefusal, Operand, ResultKind, RowsInput, SealedResult } from '../../../../../packages/masker-wire/src/index.ts';

/** What the double holds in a sealed result: a number, a yes or no, or the rows kept, each with its value; null where undefined. */
type Content = { readonly number: number | null } | { readonly boolean: boolean | null } | { readonly rows: ReadonlyArray<{ readonly id: string; readonly value: number | null }> };

export type ComputeDouble = Pick<MaskerChannel, 'compute'> & {
    readonly requests: ComputeRequest[];
    readonly budgets: Array<number | undefined>;
    /** How the next calls go: answered, refused with a code, unanswered, or answered with the selection's size as `of`. */
    behaviour: 'answer' | MaskerRefusal | 'unavailable' | 'selection-size';
};

const open = (result: SealedResult): Content => JSON.parse(Buffer.from(result.sealed, 'base64url').toString('utf8')) as Content;

/** A double of the results namespace `rn`, on `values`: a tag's number in this world; a tag it does not hold reads as no value. */
export function computeDouble(rn: string, values: ReadonlyMap<string, number> = new Map()): ComputeDouble {
    const double: ComputeDouble = {
        requests: [], budgets: [], behaviour: 'answer',
        compute(request, _signal, _traceId, budgetMs) {
            double.requests.push(request);
            double.budgets.push(budgetMs);
            if (double.behaviour === 'unavailable') return Promise.reject(new MaskerUnavailable());
            if (double.behaviour !== 'answer' && double.behaviour !== 'selection-size') return Promise.reject(new MaskerRefused(double.behaviour));
            // What the masker refuses by the plan's form: a listed input of no row, and a plan of plain numbers alone, the core's to compute.
            const plan = request.plan;
            const inputs = 'rows' in plan ? [plan.rows] : 'left' in plan ? [plan.left, plan.right] : [];
            const operands = ('values' in plan ? plan.values : 'a' in plan ? [plan.a, plan.b] : []).concat('threshold' in plan ? [plan.threshold] : [],
                inputs.flatMap((input) => ('listed' in input ? input.listed.map((row) => row.value) : [])));
            const plain = (text: string) => /^-?[0-9][0-9,]*(\.[0-9]+)?$/.test(text);
            if (inputs.some((input) => 'listed' in input && input.listed.length === 0)
                || (plan.op !== 'choose' && inputs.every((input) => 'listed' in input) && operands.every(plain))) return Promise.reject(new MaskerRefused('plan_malformed'));
            const results = new Map(request.results.map((r) => [r.handle, r]));
            const operand = (text: Operand): number | null => {
                if (results.has(text)) return (open(results.get(text)!) as { number: number | null }).number;
                const negative = text.startsWith('-') && text.length > 1 && text[1] === '[';
                const tag = negative ? text.slice(1) : text;
                if (tag.startsWith('[AMOUNT_')) return values.has(tag) ? (negative ? -values.get(tag)! : values.get(tag)!) : null;
                return Number(text.replaceAll(',', ''));
            };
            const rowsOf = (input: RowsInput) => ('listed' in input ? input.listed.map((row) => ({ id: row.id, value: operand(row.value) }))
                : (open(results.get(input.result)!) as { rows: Array<{ id: string; value: number | null }> }).rows);
            const sizeOf = (input: RowsInput) => ('listed' in input ? input.listed.length : results.get(input.result)!.of);
            const read = (rows: ReadonlyArray<{ id: string; value: number | null }>) => rows.filter((row) => row.value !== null) as Array<{ id: string; value: number }>;
            const numbers = (xs: ReadonlyArray<number | null>) => xs.filter((x): x is number => x !== null);
            let kind: ResultKind;
            let of: number;
            let content: Content;
            const arithmetic = (op: string, xs: number[]): number | null => (op === 'count' ? xs.length : xs.length === 0 && op !== 'sum' ? null
                : op === 'sum' ? xs.reduce((a, b) => a + b, 0) : op === 'mean' ? xs.reduce((a, b) => a + b, 0) / xs.length : op === 'min' ? Math.min(...xs)
                    : op === 'max' ? Math.max(...xs) : op === 'product' ? xs.reduce((a, b) => a * b, 1) : op === 'difference' ? xs[0]! - xs.slice(1).reduce((a, b) => a + b, 0)
                        : op === 'ratio' ? (xs[1] === 0 ? null : xs[0]! / xs[1]!) : op === 'percent_change' ? (xs[0] === 0 ? null : ((xs[1]! - xs[0]!) / Math.abs(xs[0]!)) * 100) : Math.abs(xs[0]!));
            switch (plan.op) {
                case 'aggregate': {
                    const rows = rowsOf(plan.rows);
                    [kind, of] = ['number', sizeOf(plan.rows)];
                    content = { number: plan.fn === 'count' ? rows.length : arithmetic(plan.fn, read(rows).map((r) => r.value)) };
                    break;
                }
                case 'filter': case 'top': case 'bottom': case 'argmax': case 'argmin': case 'sort': {
                    const rows = read(rowsOf(plan.rows));
                    const by = (desc: boolean) => [...rows].sort((a, b) => (desc ? b.value - a.value : a.value - b.value));
                    const threshold = plan.op === 'filter' ? operand(plan.threshold) : null;
                    const kept = plan.op === 'filter' ? rows.filter((r) => threshold !== null && compare(r.value, plan.cmp, threshold))
                        : plan.op === 'top' ? by(true).slice(0, plan.n) : plan.op === 'bottom' ? by(false).slice(0, plan.n)
                            : plan.op === 'argmax' ? by(true).slice(0, 1) : plan.op === 'argmin' ? by(false).slice(0, 1) : by((plan as { order: string }).order === 'desc');
                    [kind, of, content] = ['rows', sizeOf(plan.rows), { rows: kept }];
                    break;
                }
                case 'match': {
                    const right = numbers(rowsOf(plan.right).map((r) => r.value));
                    [kind, of, content] = ['rows', sizeOf(plan.left), { rows: read(rowsOf(plan.left)).filter((r) => right.includes(r.value)) }];
                    break;
                }
                case 'compare': {
                    const [a, b] = [operand(plan.a), operand(plan.b)];
                    [kind, of, content] = ['boolean', 2, { boolean: a === null || b === null ? null : compare(a, plan.cmp, b) }];
                    break;
                }
                case 'choose': {
                    const condition = (open(results.get(plan.condition)!) as { boolean: boolean | null }).boolean;
                    const [yes, no] = [results.get(plan.whenTrue)!, results.get(plan.whenFalse)!];
                    [kind, of, content] = [yes.kind, Math.max(yes.of, no.of), condition === null ? { number: null } : open(condition ? yes : no)];
                    break;
                }
                default:
                    [kind, of, content] = ['number', plan.values.length, { number: arithmetic(plan.op, numbers(plan.values.map(operand))) }];
            }
            if (double.behaviour === 'selection-size' && 'rows' in content) of = content.rows.length;
            // The families it read, as the masker writes them: an amount where an operand is a tag, and those of the results it names.
            const named = request.results.filter((r) => JSON.stringify(plan).includes(r.handle));
            const amounts = operands.some((text) => text.replace(/^-/, '').startsWith('[AMOUNT_')) || named.some((r) => r.families.includes('AMOUNT'));
            return Promise.resolve({ handle: `[RESULT_${rn}_${request.counter}]`, kind, of, families: amounts ? ['AMOUNT'] : [], sealed: Buffer.from(JSON.stringify(content)).toString('base64url') });
        },
    };
    return double;
}

function compare(a: number, cmp: string, b: number): boolean {
    return cmp === 'gt' ? a > b : cmp === 'gte' ? a >= b : cmp === 'lt' ? a < b : cmp === 'lte' ? a <= b : cmp === 'eq' ? a === b : a !== b;
}

/** What a double's sealed result holds, for a lesson's positive control: the instrument sees a channel that carries it. */
export function openedByTheDouble(result: SealedResult): Content {
    return open(result);
}
