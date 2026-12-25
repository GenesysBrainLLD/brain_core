// How a reading is made: a list read to its last page and handed as one, a tool's pages and a feed's documents as they came, whoever answers;
// a call refused for the moment alone asked again, and any other refusal kept by what a program acts on; and what two answers' difference is.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Json } from '../../rehearsal/contracts.ts';
import type { Called } from './clients.ts';
import type { Askers } from './people.ts';
import { lineOf } from './differences.ts';
import { answerOf, differing, moved, type Asked } from './readings.ts';

const MADE = { began: '2026-12-23T00:00:00.000Z', ids: {}, people: {}, asked: {}, underWay: [] };

/** Askers whose every call is answered by `answers`, one after the other: the inputs asked, and how long was waited. */
function answering(answers: readonly Called[]): { readonly askers: Askers; readonly asked: Json[]; readonly waited: () => number } {
    const asked: Json[] = [];
    let waited = 0;
    const left = [...answers];
    const call = async (_held: unknown, _operation: string, input: Json): Promise<Called> => { asked.push(input); return left.shift()!; };
    return { asked, waited: () => waited, askers: { clients: { call }, kept: { key: () => ({}) }, clock: { now: () => 0, sleep: async (ms: number) => { waited += ms; } } } as unknown as Askers };
}
const taken = (value: unknown): Called => ({ value, refused: null });
const refused = (problem: Json): Called => ({ value: null, refused: problem });
const of = (operation: string, input: Json = {}): Asked => ({ name: operation, by: 'key a', operation, input });

// @lesson -- red with a list read to its first page alone: what a customer's list holds past a page would be read by no one.
test('@lesson a list is read to its last page, and its items handed as one', async () => {
    const { askers, asked } = answering([taken({ data: [1, 2], nextCursor: 'b' }), taken({ data: [3], nextCursor: 'c' }), taken({ data: [4], nextCursor: null })]);
    assert.deepEqual(await answerOf(askers, MADE, of('listApps', { projectId: 'prj' })), { data: [1, 2, 3, 4] });
    assert.deepEqual(asked, [{ projectId: 'prj' }, { projectId: 'prj', cursor: 'b' }, { projectId: 'prj', cursor: 'c' }]);
});

test('a tool\'s pages are read by the cursor each gives, and kept as they came; one page is kept alone', async () => {
    const pages = answering([taken({ data: { rows: ['a'], next_cursor: ['x', 1] } }), taken({ data: { rows: ['b'], complete: true } })]);
    assert.deepEqual(await answerOf(pages.askers, MADE, of('toolEntity')), [{ data: { rows: ['a'] } }, { data: { rows: ['b'], complete: true } }]);
    assert.deepEqual(pages.asked, [{}, { cursor: ['x', 1] }]);
    assert.deepEqual(await answerOf(answering([taken({ data: { rows: ['a'], complete: true } })]).askers, MADE, of('toolEntity')), { data: { rows: ['a'], complete: true } });
});

test('a feed is read to its head, a document told twice kept twice; its cursor and its pause, no two readings\' alike, are left out', async () => {
    const { askers } = answering([taken({ items: [{ documentId: 'a', stage: 3 }, { documentId: 'b', stage: 3 }], cursor: '1', nextPollMs: 0 }), taken({ items: [{ documentId: 'a', stage: 3 }], cursor: '2', nextPollMs: 1500 })]);
    assert.deepEqual(await answerOf(askers, MADE, of('readChanges')), { items: [{ documentId: 'a', stage: 3 }, { documentId: 'b', stage: 3 }, { documentId: 'a', stage: 3 }] });
});

test('each page of a tool\'s answer is kept without the day it is read on; a tool\'s error is a refusal, its words left out', async () => {
    const paged = answering([taken({ data: { day: '2026-12-23', rows: [1], next_cursor: 'c' } }), taken({ data: { day: '2026-12-24', rows: [2] } })]);
    assert.deepEqual(await answerOf(paged.askers, MADE, of('toolRecords')), [{ data: { rows: [1] } }, { data: { rows: [2] } }]);
    assert.deepEqual(await answerOf(answering([taken({ data: { error: 'some words' } })]).askers, MADE, of('toolRead')), { refused: { code: 'tool_error' } });
});

test('a call refused for the moment alone is asked again after a wait; another refusal is kept by its code, its status, what to do of it and its issues, never by its words', async () => {
    const slow = answering([refused({ code: 'rate_limited', retryable: true }), refused({ code: 'masker_unavailable', retryable: true }), taken({ data: [], nextCursor: null })]);
    assert.deepEqual(await answerOf(slow.askers, MADE, of('listApps')), { data: [] });
    assert.equal(slow.waited(), 10_000);
    const { askers } = answering([refused({ code: 'invalid_request', status: 400, action: 'fix_request', retryable: false, detail: 'some words', issues: [{ path: '/cursor', code: 'invalid_cursor', message: 'more words' }] })]);
    assert.deepEqual(await answerOf(askers, MADE, of('listApps')), { refused: { code: 'invalid_request', status: 400, action: 'fix_request', retryable: false, issues: ['invalid_cursor'] } });
});

test('a list that never ends stops the reading, and is never taken for whole', async () => {
    await assert.rejects(answerOf(answering(Array.from({ length: 80 }, (_, i) => taken({ data: [i], nextCursor: `${i}` }))).askers, MADE, of('listApps')), /its pages do not end/);
});

test('the audit is held to the lines it had before, each reading in clear writing one more; any other answer to the whole of it, but for what no two readings agree on, in the one kept too', () => {
    const was = { data: [{ id: 1, a: 'x' }, { id: 2 }] };
    const said = (operation: string, is: unknown, before: unknown = was) => differing(of(operation), before, is).map(lineOf);
    assert.deepEqual(said('audits', { data: [{ id: 1, a: 'x' }, { id: 2 }, { id: 3 }] }), []);
    assert.deepEqual(said('audits', { data: [{ id: 1, a: 'y' }, { id: 3 }] }), ['data[0].a: was "x", is "y"', 'data[1]: was {"id":2}, is nothing']);
    assert.equal(said('listApps', { data: [{ id: 1, a: 'x' }, { id: 2 }, { id: 3 }] }).length, 1);
    assert.deepEqual(said('listIdentities', { generation: 8, data: [] }, { generation: 7, data: [] }), []);
    // Answered then and refused now is one difference, and not one a member; a list an answer holds by that name is no refusal.
    assert.deepEqual(said('getErasure', { refused: { code: 'erasure_not_found' } }, { state: 'erased', attempts: 1 }), ['the answer: was {"state":"erased","attempts":1}, is {"refused":{"code":"erasure_not_found"}}']);
    assert.deepEqual(said('linkIdentities', { refused: [], moved: 2 }, { refused: [{ a: 1 }], moved: 1 }), ['refused[0]: was {"a":1}, is nothing', 'moved: was 1, is 2']);
    // A sum's result is named by a tag drawn at each call; the figure it gives back is held.
    const sum = (tag: string, of: number, value: string) => ({ data: { steps: [{ result: tag, of }], values: [{ tag, value }] } });
    assert.deepEqual(said('toolPrivate', sum('b', 1, '35'), sum('a', 1, '35')), []);
    assert.deepEqual(said('toolPrivate', sum('b', 1, '36'), sum('a', 2, '35')), ['data.steps[0].of: was 2, is 1', 'data.values[0].value: was "35", is "36"']);
});

test('beside a little written, what an answer held must stand: neither a row more where a list grows, nor a count, nor an answer that ranks is told; a refusal that came or went is, and a row more anywhere else', () => {
    const said = (operation: string, was: unknown, is: unknown, input = {}) => moved({ ...of(operation), input }, was, is).map(lineOf);
    const row = (identity: string, documents: number, members: readonly string[]) => ({ identity, documents, unsureOf: documents, members });
    assert.deepEqual(said('listIdentities', { data: [row('a', 1, ['a']), row('c', 1, ['c'])] }, { data: [row('a', 2, ['a']), row('b', 1, ['b']), row('c', 1, ['c'])] }), []);
    assert.deepEqual(said('listIdentities', { data: [row('a', 1, ['a', 'c'])] }, { data: [row('a', 1, ['a'])] }), ['data[0].members[1]: was "c", is nothing']);
    assert.deepEqual(said('listIdentities', { data: [row('a', 1, ['a'])] }, { data: [row('a', 1, ['a', 'c'])] }), ['data[0].members[1]: was nothing, is "c"']);
    assert.deepEqual(said('listIdentities', { data: [{ values: ['a'] }] }, { data: [{ values: ['a', 'b'] }] }), []);
    // One new beside one written in a form more: the list goes by their ids, drawn at random.
    const written = (one: ReturnType<typeof row>, ...values: readonly string[]) => ({ ...one, values });
    assert.deepEqual(said('listIdentities', { data: [written(row('b', 1, ['b']), 'B')] }, { data: [written(row('a', 1, ['a']), 'A'), written(row('b', 2, ['b']), 'B', 'b')] }), []);
    assert.deepEqual(said('listMembers', { data: ['a'] }, { data: ['a', 'b'] }), ['data[1]: was nothing, is "b"']);
    // A conversation's list says the place of its thread's last message, which a turn more moves.
    const thread = (lastPosition: number) => ({ conversationId: 'conv', lastPosition });
    assert.deepEqual([said('listConversations', { data: [thread(4)] }, { data: [thread(6)] }), said('listConversations', { data: [thread(4)] }, { data: [] }).length], [[], 1]);
    assert.deepEqual(said('toolRead', { data: { passages: ['x'] } }, { data: { passages: ['x', 'x'] } }), ['data.passages[1]: was nothing, is "x"']);
    assert.deepEqual([said('search', { data: [1] }, { data: [2] }), said('toolRecords', { data: [1] }, { data: [2] }, { type: 'event' })], [[], []]);
    assert.deepEqual(said('toolRecords', { data: [1] }, { data: [2] }, { type: 'berth_inspection' }), ['data[0]: was 1, is 2']);
    assert.deepEqual(said('search', { refused: { code: 'not_a_member' } }, { data: [1] }), ['the answer: was {"refused":{"code":"not_a_member"}}, is {"data":[1]}']);
});
