// What a run of the final proof asks with (run.ts): the clients its options name, the Python SDK's only where an interpreter is named;
// and an ask asked again while the product's refusal says another try may pass, as a person's client asks again, never past its bound.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Answered } from './clients.ts';
import { askedAgain, asksMissing, clientsOf, countAsks, endOf, ReadingsMissing, type AskRecord } from './run.ts';
import { readingKey, type Reading } from './readings.ts';
import type { ProofQuestion } from './questions.ts';

// @lesson -- red with the Python SDK asked of where no interpreter is named (run.ts, clientsOf): a run that ingests its whole corpus and
// then fails at its first ask, its records half written.
test('@lesson the clients that ask are those the options name, every one unless given, the Python SDK\'s only where an interpreter is named', () => {
    assert.deepEqual(clientsOf({ python: '/TEST/python' }), ['cli', 'ts_sdk', 'python_sdk', 'local_mcp', 'hosted_mcp']);
    assert.deepEqual(clientsOf({ python: null }), ['cli', 'ts_sdk', 'local_mcp', 'hosted_mcp']);
    assert.throws(() => clientsOf({ python: null, clients: ['python_sdk'] }), /no interpreter/u, 'asked of by name with none: refused before any ingest');
});

/** An asker's answers in turn: each a refusal of `code`, or an answer where none. */
const answers = (codes: ReadonlyArray<string | null>) => {
    let n = 0;
    return async (): Promise<Answered> => {
        const code = codes[n++] ?? null;
        return { read: { refused: code === null ? null : { code, issue: null }, text: code === null ? 'TEST answered' : '' }, reply: {}, ms: 1 };
    };
};

// @lesson -- red with an ask left at a refusal another try passes (run.ts, askedAgain): a rate's limit, or a part of the product busy for
// now, counted as a refusal no protection serves; red with any refusal asked again: a refusal that lasts asked twelve times over.
test('@lesson an ask is asked again while its refusal is a rate\'s limit or a part unavailable for now, at most its bound; another refusal stands', async () => {
    assert.equal((await askedAgain(answers(['rate_limited', 'unavailable', null]), 12, 0)).read.text, 'TEST answered');
    assert.equal((await askedAgain(answers(['unavailable', 'unavailable', 'unavailable']), 2, 0)).read.refused?.code, 'unavailable', 'its bound reached');
    let asked = 0;
    const counted = async (): Promise<Answered> => { asked += 1; return { read: { refused: { code: 'clear_refused', issue: 'unreleased' }, text: '' }, reply: {}, ms: 1 }; };
    assert.deepEqual([(await askedAgain(counted, 12, 0)).read.refused?.code, asked], ['clear_refused', 1], 'a refusal that lasts asked once');
});

/** One ask's record: its client, reach and mark, the text its reader read, and its answer member. */
const asked = (marked: boolean, text: string, answer: Record<string, unknown> = {}): AskRecord => ({
    client: 'cli', reach: 'clear', question: 'TESTP-1', marked, ms: 1, read: { refused: null, text }, reply: { answer },
});
const QUESTION: ProofQuestion = {
    id: 'TESTP-1', project: 'TESTP', text: 'Who signed with Halvercombe Lettings?', asks: ['who'], names: [{ name: 'Halvercombe Lettings', kind: 'public', type: 'ORGANIZATION' }],
    amounts: [], mark: { name: 'Halvercombe Lettings', kind: 'public' }, expect: [{ value: 'Wendeline Okkerby', kind: 'person', forms: [], document: 'TESTP-d1', line: 1 }], documents: ['TESTP-d1'],
};
const SIGNED = 'Wendeline Okkerby signed.';
const read = (reading: Reading) => new Map([[readingKey('TESTP-1', 'Wendeline Okkerby', SIGNED), reading]]);

// @lesson -- red with a protection drawn from two calls of the model (run.ts, countAsks): a value left out unmarked and shown marked called
// the provider's tags' protection, where nothing traced why the first call left it out.
test('@lesson a value left out unmarked and shown marked serves no protection: two calls of the model never tell one; the comparison is kept beside it', () => {
    const values = countAsks([asked(false, 'TEST no one signed.', { from: 'memory', steps: 0 }), asked(true, SIGNED, { marksUnused: 0, steps: 0 })], [QUESTION], new Set(), read('given')).values;
    const unmarked = values.find((v) => v.marked === false)!;
    assert.deepEqual([unmarked.outcome, unmarked.protection, unmarked.shownMarked, unmarked.cause], ['left_out', 'none', true, 'the direct answer, from memory: does not write it']);
});

// @lesson -- red with an omission no tag serves set against the reader's key under a reach that masks (run.ts, countAsks; count.ts,
// protectionOf): a value written in another case, or left out, under a masking key, a cone's default or an unknown host, called protected.
test('@lesson under every reach that masks, marked and unmarked, a value shown in another case or left out serves no protection; a tag left serves the reader\'s key', () => {
    const TAG = '[PERSON_0123456789abcdef]';
    const lower = 'wendeline okkerby signed.';
    const readings = new Map<string, Reading>([[readingKey('TESTP-1', 'Wendeline Okkerby', lower), 'given'], [readingKey('TESTP-1', 'Wendeline Okkerby', `${TAG} signed.`), 'given']]);
    for (const reach of ['levels_mask', 'cone_default', 'host_unknown'] as const) {
        for (const marked of [false, true]) {
            const ask = (text: string, answer: Record<string, unknown> = {}): AskRecord => ({ ...asked(marked, text, { steps: 0, ...answer }), reach });
            const values = countAsks([ask(lower), ask('No one signed.'), ask(`${TAG} signed.`, { values: [{ tag: TAG, value: 'Wendeline Okkerby' }] })], [QUESTION], new Set(), readings).values;
            assert.deepEqual(values.map((v) => [v.outcome, v.protection]), [['shown_otherwise', 'none'], ['left_out', 'none'], ['tag_left', 'reader_within_key']], `${reach} ${marked ? 'marked' : 'unmarked'}`);
        }
    }
});

// @lesson -- red with a value counted shown on its words alone (run.ts, countAsks, ReadingsMissing): an answer that names it among others it
// leaves unresolved credited, or one with no reading counted at all.
test('@lesson a value that stands in an answer counts as its reading says, its cause beside it; with no reading the count refuses, naming each value to read', () => {
    const among = countAsks([asked(false, SIGNED, { reasoned: true, steps: 3, from: 'memory' })], [QUESTION], new Set(), read('among_others')).values[0]!;
    assert.deepEqual([among.outcome, among.reading, among.cause], ['left_out', 'among_others', 'the agent\'s answer, from memory: names it among others it leaves unresolved']);
    assert.throws(() => countAsks([asked(false, SIGNED)], [QUESTION], new Set(), new Map()), (error: unknown) => error instanceof ReadingsMissing
        && error.items.length === 1 && error.items[0]!.key === readingKey('TESTP-1', 'Wendeline Okkerby', SIGNED) && error.items[0]!.answer === SIGNED);
    assert.equal(countAsks([asked(false, 'No one signed.')], [QUESTION], new Set(), new Map()).values[0]!.outcome, 'left_out', 'nothing stands: nothing to read');
});

// @lesson -- red with a run's records counted where they are not whole (run.ts, again, asksMissing): an asker's asks missing, or one twice,
// counted as the run.
test('@lesson a run is counted again only on its whole records: each client, reach, question and mark once', () => {
    const whole = (['host_approved', 'host_unknown'] as const).flatMap((reach) => [false, true].map((marked) => ({ client: 'hosted_mcp' as const, reach, question: 'TESTP-1', marked })));
    assert.deepEqual(asksMissing(whole, [QUESTION], ['hosted_mcp']), []);
    assert.deepEqual(asksMissing(whole.slice(1), [QUESTION], ['hosted_mcp']), ['hosted_mcp host_approved TESTP-1 unmarked (0 times)']);
    assert.deepEqual(asksMissing([...whole, whole[0]!], [QUESTION], ['hosted_mcp']), ['hosted_mcp host_approved TESTP-1 unmarked (2 times)']);
});

// @lesson -- red with an answer whose model was shown its mark named the masked one's, or the masked answer after a release that could
// not answer named the release's (run.ts, endOf): an omission's cause is the check that ended its answer, read off the member alone.
test('@lesson an answer is the release\'s where its member says its model was shown the mark, at the direct answer or at an agent\'s step; after a release that could not answer, the masked one\'s', () => {
    const member = (answer: Record<string, unknown>) => ({ answer: { from: 'memory', ...answer } });
    assert.equal(endOf(member({ steps: 0, reasoned: false, marksUnused: 0 }), true), 'the release at the direct answer, from memory');
    assert.equal(endOf(member({ steps: 3, reasoned: true, marksUnused: 0 }), true), 'the release at an agent\'s step, from memory');
    assert.equal(endOf(member({ steps: 2, reasoned: true, marksUnused: 1 }), true), 'the agent\'s answer, from memory', 'read on, masked, after a release that could not answer');
    assert.equal(endOf(member({ steps: 0, reasoned: false, marksUnused: 1 }), true), 'the direct answer, from memory', 'a mark tied to no row: no release');
    assert.equal(endOf(member({ steps: 0, reasoned: false }), false), 'the direct answer, from memory', 'unmarked');
});
