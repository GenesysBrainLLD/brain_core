// A runtime of Unicode 18.0, emulated on this one of 17.0 as far as one code point goes, for the suites that prove what
// gbtag/1 reads does not move with the runtime's tables (packages/gbtag/src/unicode.ts).

const cp = (n: number) => String.fromCodePoint(n);

/**
 * Runs `f` as on Unicode 18.0 as far as U+209D goes, which 18.0 assigns and 17.0 does not: its NFKC is "w", and a
 * pattern that reads a property sees U+1D62 in its place, one unit for one, a letter (Lm) of 17.0 as U+209D is of 18.0.
 * Its limit, which no pattern of the masker meets: such a pattern that also writes U+209D out sees U+1D62 there.
 */
export function onUnicode18<T>(f: () => T): T {
    const normalize = String.prototype.normalize;
    const exec = RegExp.prototype.exec;
    const later = function (this: string, form?: string): string {
        const out = normalize.call(this, form);
        return form === 'NFKC' || form === 'NFKD' ? out.replaceAll(cp(0x209d), 'w') : out;
    };
    const laterExec = function (this: RegExp, input: string): RegExpExecArray | null {
        const readsProperties = this.source.includes(String.raw`\p{`) || this.source.includes(String.raw`\P{`);
        return exec.call(this, readsProperties ? String(input).replaceAll(cp(0x209d), cp(0x1d62)) : input);
    };
    const restore = () => {
        Object.defineProperty(String.prototype, 'normalize', { value: normalize, configurable: true, writable: true });
        Object.defineProperty(RegExp.prototype, 'exec', { value: exec, configurable: true, writable: true });
    };
    Object.defineProperty(String.prototype, 'normalize', { value: later, configurable: true, writable: true });
    Object.defineProperty(RegExp.prototype, 'exec', { value: laterExec, configurable: true, writable: true });
    let result: T;
    try {
        result = f();
    } catch (error) {
        restore();
        throw error;
    }
    // A promise is read under 18.0 until it settles: mask() awaits its model between the stages.
    if (result instanceof Promise) return result.finally(restore) as T;
    restore();
    return result;
}
