// Two readings of one thing, compared member by member: each place that is not as it was, and how -- gone, new or other. A list is
// compared by the places of its items, so that one taken from its middle is said once, where it stood, and not at every place after it.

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

/** How two lists' items meet: the longest run of items equal in both, in their order, what is left between two of them paired by its place. */
function paired(was: readonly unknown[], is: readonly unknown[]): ReadonlyArray<readonly [number | null, number | null]> {
    const [a, b] = [was.map((item) => JSON.stringify(canonical(item))), is.map((item) => JSON.stringify(canonical(item)))];
    const longest = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) longest[i]![j] = a[i] === b[j] ? longest[i + 1]![j + 1]! + 1 : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!);
    const pairs: Array<readonly [number | null, number | null]> = [];
    let [gone, come]: [number[], number[]] = [[], []];
    const meet = () => {
        for (let k = 0; k < Math.max(gone.length, come.length); k += 1) pairs.push([gone[k] ?? null, come[k] ?? null]);
        [gone, come] = [[], []];
    };
    for (let [i, j] = [0, 0]; i < a.length || j < b.length;) {
        if (i < a.length && j < b.length && a[i] === b[j]) {
            meet();
            [i, j] = [i + 1, j + 1];
        } else if (j === b.length || (i < a.length && longest[i + 1]![j]! >= longest[i]![j + 1]!)) gone.push(i++);
        else come.push(j++);
    }
    meet();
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
