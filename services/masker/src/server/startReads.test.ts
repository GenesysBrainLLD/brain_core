// What the masker's start reads of the runtime's languages: nothing. Its tables of every language -- the compact scales, a list's
// conjunctions -- are data (detectors/cldrTables.ts), so that no start of the process, nor of a suite that starts it, reads every language
// again. The runtime's constructors of those readings are counted as the server's modules load, in this file's own process, which imports no
// module of the masker before.

import { test } from 'node:test';
import assert from 'node:assert/strict';

// @lesson -- red with a table of every language read as its module loads (detectors/compactScales.ts, pipeline/alone.ts): each start of the
// masker some 300 ms longer on this Mac, and the product's lessons that start it again and again past their bound on a slower runner.
test('@lesson the masker\'s server modules read no language\'s CLDR as they load: no number format of a compact notation, no list format, no language\'s name', async () => {
    const made = { compact: 0, lists: 0, names: 0 };
    const real = { NumberFormat: Intl.NumberFormat, ListFormat: Intl.ListFormat, DisplayNames: Intl.DisplayNames };
    const counted = <T extends object>(target: T, count: (args: unknown[]) => void): T => new Proxy(target, {
        construct(constructor, args, newTarget) {
            count(args);
            return Reflect.construct(constructor as unknown as new (...a: unknown[]) => object, args, newTarget) as object;
        },
    });
    Object.assign(Intl, {
        NumberFormat: counted(real.NumberFormat, (args) => { if ((args[1] as Intl.NumberFormatOptions | undefined)?.notation === 'compact') made.compact += 1; }),
        ListFormat: counted(real.ListFormat, () => { made.lists += 1; }),
        DisplayNames: counted(real.DisplayNames, () => { made.names += 1; }),
    });
    try {
        await import('./compose.ts');
    } finally {
        Object.assign(Intl, real);
    }
    assert.deepEqual(made, { compact: 0, lists: 0, names: 0 });
});
