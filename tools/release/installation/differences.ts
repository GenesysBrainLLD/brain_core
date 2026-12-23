// Two readings of one thing, compared member by member: each place that is not as it was, and how -- gone, new or other. A list's items
// meet by what they hold, so that one taken from its middle is said once, where it stood, and not at every place after it.

import { asJson } from '../../rehearsal/contracts.ts';

/** A place of an answer that is not as it was: its path, what stood there and what stands there now, `undefined` for nothing. */
export type Difference = { readonly place: string; readonly was: unknown; readonly is: unknown };

const same = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** A value with each object's members in one order: an answer does not promise theirs. */
export function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).filter(([, held]) => held !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, held]) => [name, canonical(held)]));
}

/** How many members two items have alike, none where either is no object. */
const alike = (a: unknown, b: unknown): number => Object.entries(asJson(a)).filter(([name, held]) => held !== undefined && same(held, asJson(b)[name])).length;

/** The places of two runs, `a` of one list and `b` of another, that meet in the order of both: of all the ways, one that weighs the most, two places whose weight is 0 never meeting. */
function meeting(a: readonly number[], b: readonly number[], weight: (i: number, j: number) => number): ReadonlyArray<readonly [number, number]> {
    const most = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    const met = (x: number, y: number): number => { const w = weight(a[x]!, b[y]!); return w === 0 ? 0 : w + most[x + 1]![y + 1]!; };
    for (let x = a.length - 1; x >= 0; x -= 1) for (let y = b.length - 1; y >= 0; y -= 1) most[x]![y] = Math.max(met(x, y), most[x + 1]![y]!, most[x]![y + 1]!);
    const places: Array<readonly [number, number]> = [];
    for (let [x, y] = [0, 0]; x < a.length && y < b.length;) {
        if (most[x]![y]! > 0 && most[x]![y] === met(x, y)) places.push([x++, y++]);
        else if (most[x + 1]![y]! >= most[x]![y + 1]!) x += 1;
        else y += 1;
    }
    return places;
}

/**
 * How two lists' items meet: those equal in both, in their order; between two of them, those with the most members alike, so that one
 * changed beside one put there or taken away is not taken for it; and what is left there by its place.
 */
function paired(was: readonly unknown[], is: readonly unknown[]): ReadonlyArray<readonly [number | null, number | null]> {
    const [a, b] = [was.map((item) => JSON.stringify(canonical(item))), is.map((item) => JSON.stringify(canonical(item)))];
    const pairs: Array<readonly [number | null, number | null]> = [];
    const meet = (gone: readonly number[], come: readonly number[], [weight, ...rest]: ReadonlyArray<(i: number, j: number) => number>): void => {
        if (weight === undefined) {
            for (let k = 0; k < Math.max(gone.length, come.length); k += 1) pairs.push([gone[k] ?? null, come[k] ?? null]);
            return;
        }
        let [x, y] = [0, 0];
        for (const [nextX, nextY] of meeting(gone, come, weight)) {
            meet(gone.slice(x, nextX), come.slice(y, nextY), rest);
            pairs.push([gone[nextX]!, come[nextY]!]);
            [x, y] = [nextX + 1, nextY + 1];
        }
        meet(gone.slice(x), come.slice(y), rest);
    };
    meet([...a.keys()], [...b.keys()], [(i, j) => (a[i] === b[j] ? 1 : 0), (i, j) => alike(was[i], is[j])]);
    return pairs;
}

/** Each place of `is` that is not as `was` has it, by its path under `place`. */
export function differences(was: unknown, is: unknown, place = ''): readonly Difference[] {
    if (same(was, is)) return [];
    if (Array.isArray(was) && Array.isArray(is)) {
        return paired(was, is).flatMap(([i, j]) => (i === null || j === null
            ? [{ place: `${place}[${String(i ?? j)}]`, was: i === null ? undefined : was[i], is: j === null ? undefined : is[j] }] : differences(was[i], is[j], `${place}[${i}]`)));
    }
    const isObject = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value);
    if (isObject(was) && isObject(is)) {
        const [before, now] = [asJson(was), asJson(is)];
        return [...new Set([...Object.keys(before), ...Object.keys(now)])].flatMap((name) => differences(before[name], now[name], place === '' ? name : `${place}.${name}`));
    }
    return [{ place, was, is }];
}

/** A value as a line says it, cut: every text the program writes is invented, and no answer it keeps holds a secret. */
const said = (value: unknown): string => {
    const text = value === undefined ? 'nothing' : JSON.stringify(value);
    return text.length > 160 ? `${text.slice(0, 157)}...` : text;
};

export const lineOf = ({ place, was, is }: Difference): string => `${place === '' ? 'the answer' : place}: was ${said(was)}, is ${said(is)}`;
