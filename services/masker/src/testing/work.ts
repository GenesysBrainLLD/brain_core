// TEST MATERIAL ONLY. The work a piece of code does, counted rather than timed, for the lessons that a layout or a computation takes the
// same steps whatever it holds (calls/replyRender.test.ts, compute/evaluate.test.ts): a machine's time is no property of the code, the
// work is. Every call of the builtins a layout or a computation reaches is counted, each callback they run, and every read of a row's
// fields; the spy itself calls none of them.

type Counts = Record<string, number>;
export type { Counts };

/** The builtins whose calls and callbacks the work is counted by. */
const SPIED: ReadonlyArray<readonly [object, string, string]> = [
    ...['filter', 'map', 'sort', 'every', 'some', 'forEach', 'reduce', 'find', 'findIndex', 'indexOf', 'includes', 'push', 'slice', 'flatMap', 'concat', 'join']
        .map((name) => [Array.prototype, name, `Array.${name}`] as const),
    ...['set', 'subarray', 'indexOf', 'some', 'fill', 'every', 'sort'].map((name) => [Object.getPrototypeOf(Uint8Array.prototype) as object, name, `TypedArray.${name}`] as const),
    ...['add', 'has'].map((name) => [Set.prototype, name, `Set.${name}`] as const),
    ...['set', 'get', 'has'].map((name) => [Map.prototype, name, `Map.${name}`] as const),
    [TextEncoder.prototype, 'encode', 'TextEncoder.encode'], [TextDecoder.prototype, 'decode', 'TextDecoder.decode'],
    [String.prototype, 'charCodeAt', 'String.charCodeAt'], [Number, 'isFinite', 'Number.isFinite'], [Number, 'isInteger', 'Number.isInteger'], [Object, 'is', 'Object.is'],
    [Math, 'min', 'Math.min'], [Math, 'max', 'Math.max'], [Math, 'abs', 'Math.abs'],
];

/** `run` with every spied builtin counting its calls and its callbacks' runs into `counts`; each restored after. */
export function counted<T>(counts: Counts, run: () => T): T {
    const bump = (label: string): void => { counts[label] = (counts[label] ?? 0) + 1; };
    const originals: Array<readonly [object, string, unknown]> = [];
    for (const [proto, name, label] of SPIED) {
        const original = (proto as Record<string, (...args: unknown[]) => unknown>)[name] as (...args: unknown[]) => unknown;
        originals[originals.length] = [proto, name, original];
        (proto as Record<string, unknown>)[name] = function spied(this: unknown, ...args: unknown[]): unknown {
            bump(label);
            for (let i = 0; i < args.length; i++) {
                const given = args[i];
                if (typeof given === 'function') args[i] = function callback(this: unknown, ...inner: unknown[]): unknown { bump(`${label} callback`); return (given as (...a: unknown[]) => unknown).apply(this, inner); };
            }
            return original.apply(this, args);
        };
    }
    try {
        return run();
    } finally {
        for (let i = originals.length - 1; i >= 0; i--) {
            const [proto, name, original] = originals[i] as readonly [object, string, unknown];
            (proto as Record<string, unknown>)[name] = original;
        }
    }
}

/** Each row wrapped to count the reads of its fields, by its place: what the work reads of every row. */
export function watched<R extends object>(rows: readonly R[], reads: number[]): R[] {
    const out: R[] = [];
    for (let i = 0; i < rows.length; i++) {
        reads[i] = 0;
        out[out.length] = new Proxy(rows[i] as R, { get: (target, key, receiver) => { reads[i] = (reads[i] as number) + 1; return Reflect.get(target, key, receiver); } });
    }
    return out;
}
