// The array work a call does, counted, never timed: the suites' instrument for the masker's cost lessons. During the call, every element
// the array iterator visits -- a spread, a for-of, Array.from, a Set built from an array -- and every element a copying or a searching
// method of Array.prototype is called over -- concat (its own and its arguments' elements), slice, splice, map, filter, flat, flatMap,
// forEach, some, every, find, findIndex, findLast, findLastIndex, includes, indexOf, lastIndexOf, reduce, reduceRight --, each call adding
// the length of the array it walks: a search that stops early counts its whole array, an upper bound. So a loop that copies or searches a
// list growing with its input shows as the square it is, whatever form writes it, where work.steps sees only the loops the masker counts,
// and the iterator alone sees neither a copy written with concat or slice nor a scan over a copy of the readings' bounds. The methods are put
// back in a finally; each suite file runs in a process of its own.

const WALKERS = ['concat', 'slice', 'splice', 'map', 'filter', 'flat', 'flatMap', 'forEach', 'some', 'every', 'find', 'findIndex', 'findLast',
    'findLastIndex', 'includes', 'indexOf', 'lastIndexOf', 'reduce', 'reduceRight'] as const;

type Walker = (this: unknown[], ...args: unknown[]) => unknown;

/** The elements the arrays of `call` are walked over, by the iterator and by the methods above, while it runs. */
export async function arrayWork(call: () => unknown): Promise<number> {
    const proto = Array.prototype as unknown as Record<string, Walker>;
    const iterator = Array.prototype[Symbol.iterator];
    const originals: Array<readonly [string, Walker]> = [];
    let visited = 0;
    Array.prototype[Symbol.iterator] = function (this: unknown[]) {
        visited += this.length;
        return iterator.call(this);
    } as typeof iterator;
    for (let w = 0; w < WALKERS.length; w++) {
        const name = WALKERS[w] as string;
        const original = proto[name] as Walker;
        originals.push([name, original]);
        proto[name] = function (this: unknown[], ...args: unknown[]) {
            visited += this.length;
            if (name === 'concat') for (let k = 0; k < args.length; k++) if (Array.isArray(args[k])) visited += (args[k] as unknown[]).length;
            return original.apply(this, args);
        };
    }
    try {
        await call();
    } finally {
        Array.prototype[Symbol.iterator] = iterator;
        for (let o = 0; o < originals.length; o++) proto[(originals[o] as readonly [string, Walker])[0]] = (originals[o] as readonly [string, Walker])[1];
    }
    return visited;
}
