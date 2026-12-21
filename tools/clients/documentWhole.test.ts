// The check after a document's run: the SDK returns a document as done, and the CLI forgets
// its plan, only when the pages admitted are the document whole -- every page given admitted once, in its order, under the memory id it
// was given, each under a job of its own. The check before the run (resumptionProblem, held by the common vectors and tools/clients/documentPlans.test.ts) leaves no
// real run that reaches this one: these lessons hold the rule itself, each way a run could come back short. Its Python twin is
// sdk_test.py's Whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wholeProblem, type DocumentPageAdmitted } from '../../packages/sdk/src/index.ts';

const ids = [1, 2, 3].map((n) => `0123456789abcdef0123456789ab000${n}`);
const given = ['TEST one.', 'TEST two.', 'TEST three.'].map((content, i) => ({ content, number: i + 1, memoryId: ids[i]! }));
const admitted = (number: number, memoryId = ids[number - 1]!): DocumentPageAdmitted => ({
    number, memoryId, idempotencyKey: `TEST-page-key-000${number}-planned`, jobId: `job_${String(number).repeat(32)}`, repeated: false, attempts: 1,
});

test('the document whole: every page given admitted once, in its order, under the memory id given for it; and pages given as text alone', () => {
    assert.equal(wholeProblem(given, [1, 2, 3].map((n) => admitted(n))), null);
    assert.equal(wholeProblem(given.map((p) => p.content), [1, 2, 3].map((n) => admitted(n))), null, 'no memory id given: the numbers alone');
});

// @lesson -- red with a page named by its number (packages/sdk/src/client.ts, wholeProblem): what a refusal says is where a page stands,
// as its Python twin says it, never a value given.
test('@lesson a document come back short is not whole, each way said by the place of a page and never its number: a page missing, a page twice, out of order, under another memory id, two pages under one job', () => {
    for (const [what, pages, said] of [
        ['page two missing', [admitted(1), admitted(3)], '2 pages admitted of the 3 given'],
        ['page one twice in place of page two', [admitted(1), admitted(1), admitted(3)], 'the page at place 1, from 0, admitted under another number'],
        ['pages two and three swapped', [admitted(1), admitted(3), admitted(2)], 'the page at place 1, from 0, admitted under another number'],
        ['a page more', [admitted(1), admitted(2), admitted(3), admitted(3)], '4 pages admitted of the 3 given'],
        ['page three under another memory id', [admitted(1), admitted(2), admitted(3, '7fedcba9876543210fedcba987654321')], 'the page at place 2, from 0, admitted under a memory id it was not given'],
        ['pages one and two under one job', [admitted(1), { ...admitted(2), jobId: admitted(1).jobId }, admitted(3)], 'the pages admitted at places 0 and 1, from 0, hold one job'],
    ] as const) {
        assert.equal(wholeProblem(given, pages), said, what);
    }
});
