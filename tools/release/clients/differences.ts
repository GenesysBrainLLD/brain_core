// Where two values differ, each place by itself: what a comparison that failed is told by (reporter.ts), so that a person accepts each thing
// that changed, and never the comparison whole (verdict.ts). A difference is a place and what is there, the lesson's expectation first:
//
//   jobs[2]: state: 'done' -> 'ended'     two values where one was expected
//   jobs[2]: + more: 1                    a member, or an element, that was not expected
//   jobs[2]: - state: 'done'              one that was, and is not there
//
// Two lists are set side by side as they differ least, so that what is put in or taken out is one difference, and not each that comes after
// it; and so are two texts, by their lines. Of two long lines only what lies between their like ends is written, `...` for those. Two errors
// are always said, alike as they may be: a run sends one from a process to another without its own members, and a code that changed is one.

import { inspect, isDeepStrictEqual, types } from 'node:util';

type Plain = Readonly<Record<string, unknown>>;

/** One place where two values differ, and what is there. */
export type Difference = { readonly at: string; readonly what: string };
type Say = (difference: Difference) => void;

const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value) && Object.prototype.toString.call(value) === '[object Object]';
const shown = (value: unknown): string => inspect(value, { depth: null, breakLength: Infinity, compact: true, maxArrayLength: null, maxStringLength: null });

/** How much a value holds: itself, and all that is in it. */
const weightOf = (value: unknown): number => (Array.isArray(value) || isPlain(value) ? Object.values(value).reduce((sum: number, one) => sum + weightOf(one), 1) : 1);

/** The most pairs two lists are tried in: longer ones are set side by side by their places. */
const MOST_PAIRS = 40_000;

/** Whether an error is in a value, and whether two values are the same for all that a run sends of them. */
const holdsError = (value: unknown): boolean => types.isNativeError(value) || ((Array.isArray(value) || isPlain(value)) && Object.values(value).some(holdsError));
const same = (mine: unknown, theirs: unknown): boolean => isDeepStrictEqual(mine, theirs) && !holdsError(mine);

/** How many elements two lists have alike at their beginning, and how many of the others at their end. */
function alike(mine: readonly unknown[], theirs: readonly unknown[]): readonly [number, number] {
    const most = Math.min(mine.length, theirs.length);
    let [head, tail] = [0, 0];
    while (head < most && same(mine[head], theirs[head])) head += 1;
    while (tail < most - head && same(mine[mine.length - 1 - tail], theirs[theirs.length - 1 - tail])) tail += 1;
    return [head, tail];
}

/** The longest text that a difference writes whole; and what stands for a like end of a longer one, no sign of an entry's (verdict.ts). */
const WHOLE_TEXT = 100;
const LIKE = '...';

/** Two texts, one of them longer than that, by the words and the signs between their like ends. */
function between(mine: string, theirs: string): readonly [string, string] {
    const [one, other] = [mine, theirs].map((text) => text.split(/(?<=\W)|(?=\W)/u)) as [string[], string[]];
    const [head, tail] = alike(one, other);
    const of = (pieces: readonly string[]): string => {
        const unlike = pieces.slice(head, pieces.length - tail).join('');
        return unlike === '' && head + tail > 0 ? LIKE : `${head > 0 ? LIKE : ''}${unlike}${tail > 0 ? LIKE : ''}`;
    };
    return [of(one), of(other)];
}

/** Two lists' elements side by side, by their places, -1 where one has none: as they differ least, their like ends apart. */
function paired(mine: readonly unknown[], theirs: readonly unknown[]): ReadonlyArray<readonly [number, number]> {
    const [head, tail] = alike(mine, theirs);
    const [n, m] = [mine.length - head - tail, theirs.length - head - tail];
    if (n * m > MOST_PAIRS) return Array.from({ length: Math.max(n, m) }, (_, i) => [i < n ? head + i : -1, i < m ? head + i : -1] as const);
    // The least that the elements from i and from j on differ by, from the last ones back.
    const least = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    const step = (i: number, j: number): ReadonlyArray<readonly [number, readonly [number, number]]> => [
        ...(i < n && j < m ? [[least[i + 1]![j + 1]! + told(mine[head + i], theirs[head + j], '', '', null), [1, 1]] as const] : []),
        ...(i < n ? [[least[i + 1]![j]! + weightOf(mine[head + i]), [1, 0]] as const] : []),
        ...(j < m ? [[least[i]![j + 1]! + weightOf(theirs[head + j]), [0, 1]] as const] : []),
    ];
    const best = new Map<string, readonly [number, number]>();
    for (let i = n; i >= 0; i -= 1) {
        for (let j = m; j >= 0; j -= 1) {
            const [first, ...others] = step(i, j);
            if (first === undefined) continue;
            const [weight, by] = others.reduce((one, other) => (other[0] < one[0] ? other : one), first);
            least[i]![j] = weight;
            best.set(`${i} ${j}`, by);
        }
    }
    const pairs: (readonly [number, number])[] = [];
    for (let [i, j] = [0, 0]; i < n || j < m;) {
        const [one, other] = best.get(`${i} ${j}`)!;
        pairs.push([one === 1 ? head + i : -1, other === 1 ? head + j : -1]);
        [i, j] = [i + one, j + other];
    }
    return pairs;
}

/** What differs between two values, the ones a place holds under a name or by themselves, each difference said, and how much of the two it is. */
function told(mine: unknown, theirs: unknown, at: string, name: string, say: Say | null): number {
    if (same(mine, theirs)) return 0;
    const named = name === '' ? '' : `${name}: `;
    const here = name === '' ? at : at === '' ? name : `${at}.${name}`;
    const alone = (sign: '+' | '-', of: string, value: unknown): number => {
        say?.({ at: here, what: `${sign} ${of}${shown(value)}` });
        return weightOf(value);
    };
    if (isPlain(mine) && isPlain(theirs)) {
        return [...new Set([...Object.keys(theirs), ...Object.keys(mine)])].reduce((sum, member) => sum + (!Object.hasOwn(theirs, member) ? alone('+', `${member}: `, mine[member])
            : !Object.hasOwn(mine, member) ? alone('-', `${member}: `, theirs[member]) : told(mine[member], theirs[member], here, member, say)), 0);
    }
    if (typeof mine === 'string' && typeof theirs === 'string' && /\n/.test(mine + theirs)) return told(mine.split('\n'), theirs.split('\n'), at, name, say);
    if (Array.isArray(mine) && Array.isArray(theirs)) {
        return paired(mine, theirs).reduce((sum, [i, j]) => sum + (j === -1 ? alone('+', '', mine[i]) : i === -1 ? alone('-', '', theirs[j]) : told(mine[i], theirs[j], `${here}[${j}]`, '', say)), 0);
    }
    if (types.isNativeError(mine) && types.isNativeError(theirs)) {
        say?.({ at, what: `${named}[${String(theirs)}] -> [${String(mine)}], and no run tells the members of an error` });
        return 1;
    }
    const [is, was] = typeof mine === 'string' && typeof theirs === 'string' && Math.max(mine.length, theirs.length) > WHOLE_TEXT ? between(mine, theirs) : [mine, theirs];
    say?.({ at, what: `${named}${shown(was)} -> ${shown(is)}` });
    return weightOf(mine) + weightOf(theirs);
}

/** Where a value differs from the one that was expected, each place by itself; none where it cannot be told. */
export function differences(value: unknown, expected: unknown): readonly Difference[] {
    const found: Difference[] = [];
    told(value, expected, '', '', (one) => { found.push(one); });
    return found;
}
