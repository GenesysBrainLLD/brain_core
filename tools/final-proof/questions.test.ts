// The final proof's questions' file (questions.ts) read as its run reads it: whole, its SHA-256 beside it, and a question that does not
// hold what it says refused by its id and why, so that no run counts against a question its file does not hold as written.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readQuestions, type ProofQuestion } from './questions.ts';

const QUESTION: ProofQuestion = {
    id: 'TEST-1', project: 'TEST', text: 'Who signed the £1,250 lease with Halvercombe Lettings, and when?', asks: ['who', 'when'],
    names: [{ name: 'Halvercombe Lettings', kind: 'public', type: 'ORGANIZATION' }], amounts: ['£1,250'], mark: { name: 'Halvercombe Lettings', kind: 'public' },
    expect: [{ value: 'Wendeline Okkerby', kind: 'person', forms: [], document: 'TEST-d1', line: 2 }, { value: '3 March 2025', kind: 'date', forms: ['2025-03-03'], document: 'TEST-d1', line: 2 }],
    documents: ['TEST-d1'],
};

// @lesson -- red with a question read as its file holds it whatever that is (questions.ts, readQuestions): a mark that is none of the
// question's names, or a value it should show that its own text already writes, counted as if it tested something.
test('@lesson the questions\' file is read whole with its SHA-256, and a question whose names, amounts or mark its text does not hold, or that writes a value it should show, is refused by its id and why', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-questions-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = (questions: readonly unknown[]) => {
        const path = join(dir, `${createHash('sha256').update(JSON.stringify(questions)).digest('hex').slice(0, 8)}.json`);
        writeFileSync(path, JSON.stringify({ questions }));
        return path;
    };
    const honest = file([QUESTION]);
    const read = readQuestions(honest);
    assert.deepEqual(read.questions.map((q) => q.id), ['TEST-1']);
    assert.match(read.sha256, /^[0-9a-f]{64}$/);
    for (const [why, question, said] of [
        ['a name its text does not hold', { ...QUESTION, names: [...QUESTION.names, { name: 'Brackwater Moorings', kind: 'public', type: 'ORGANIZATION' }] }, /the name "Brackwater Moorings" is not in its text/],
        ['an amount its text does not hold', { ...QUESTION, amounts: ['£2,000'] }, /the amount "£2,000" is not in its text/],
        ['a mark that is none of its names', { ...QUESTION, mark: { name: 'Wendeline Okkerby', kind: 'person' } }, /its mark is none of its names/],
        ['a value it writes itself', { ...QUESTION, expect: [{ ...QUESTION.expect[0]!, value: 'Halvercombe Lettings' }] }, /is in its own text/],
        ['no value to show', { ...QUESTION, expect: [] }, /no value it should show/],
        ['an id twice', [QUESTION, QUESTION], /an id twice/],
    ] as const) {
        assert.throws(() => readQuestions(file(Array.isArray(question) ? question : [question])), (error: unknown) => error instanceof Error && error.message.startsWith('question TEST-1: ') && said.test(error.message), why);
    }
});
