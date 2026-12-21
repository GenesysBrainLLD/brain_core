// What a release's reading of the read ledger costs the masker (packages/masker-wire, ledger.ts): the rule runs on the ledger the core
// composed, after the destination answered, on the masker's one loop; its time is linear in what the ledger holds, whatever the answer
// rests on, so that no body holds the loop and no time tells a core what the model came to.

import { test } from 'node:test';
import { memoryReads, restOf, shownKey, type LedgerSummary } from '../../../../packages/masker-wire/src/index.ts';
import { assertLinear } from '../testing/cost.ts';

const DOC = `doc_${'a'.repeat(32)}`;
const handle = (i: number) => `[RESULT_0123456789abcdef_${i}]`;

/** A ledger of `n` lines that twenty reads each show, a unit of two lines every ten, and a computation every fifty naming the two before it. */
function ledgerOf(n: number): LedgerSummary {
    const line = (i: number) => ({ documentId: DOC, table: 1, line: i + 1, value: null, day: null });
    const rows = Array.from({ length: n }, (_, i) => shownKey({ kind: 'line', documentId: DOC, tableNo: 1, lineNo: i + 1 }));
    const units = Array.from({ length: n / 10 }, (_, i) => ({ unit: `TEST unit ${i}`, values: [line(i), line(i + 1)] }));
    return {
        reads: Array.from({ length: 20 }, (_, r) => ({
            step: r + 1, tool: 'records' as const, set: `records ${r}`, why: 'not_complete' as const, whole: false, rows, values: [], twice: { units, more: [] }, inClear: false,
        })),
        computations: Array.from({ length: n / 50 }, (_, i) => ({
            handle: handle(i + 1), lines: false, values: [], handles: i < 2 ? [] : [handle(i - 1), handle(i)], twice: { units: [], more: [] },
        })),
        first: [], shown: [],
    };
}

// @lesson -- red with the rule walking every read for each row and value, saying a read's units at each of them, or deciding a computation
// by each of its paths (ledger.ts, restOf, memoryReads): a ledger a core composes holds the masker's loop for seconds, and only where the
// answer rests on its rows or names its handles.
test('@lesson a released answer is read by the ledger\'s rule in time linear in the ledger: its rows, each of many reads, their units, and computations each naming the two before it', () => {
    const answerOn = (n: number) => ({ summary: ledgerOf(n), answer: { text: `TEST it comes to ${handle(n / 50)}.`, rows: Array.from({ length: n }, (_, i) => ({ documentId: DOC, table: 1, line: i + 1 })) } });
    assertLinear('what an answer resting on every line rests on', ({ summary, answer }: ReturnType<typeof answerOn>) => restOf(summary, answer), answerOn, 4_000, 2_000);
    assertLinear('whether a computation of a ladder read the memory', (summary: LedgerSummary) => memoryReads(summary)(handle(summary.computations.length)), ledgerOf, 4_000, 2_000);
});
