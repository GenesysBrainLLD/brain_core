// What stands past a deletion (standing.ts), each part of it read before and after: a reading that has lost a thing, gained one or changed
// one turns its own condition red and no other; what the deletion takes -- a document, the units its records stated, the answers it was
// shown to -- turns none.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RETIRED_NOTES } from '../../../services/core/src/repositories/derivedAnswers.ts';
import { lastRetired, standsPast, type Gone, type Standing } from './standing.ts';

const [GONE, KEPT, HIS] = ['doc_gone', 'doc_kept', 'doc_his'];
const ANSWER = { want: 'answer', text: 'The renewal.' };
const turn = (position: number, text = 'Who signed it?') => ({ position, role: 'turn', writtenAt: `at ${position}`, text });
const answer = (position: number, text = 'The renewal.') => ({ position, role: 'answer', writtenAt: `at ${position}`, text, answer: ANSWER });
const retired = (position: number, text = RETIRED_NOTES.deleted) => ({ position, role: 'answer', writtenAt: `at ${position}`, text });
/** The document that went, by a deletion. */
const DELETED: Gone = { document: GONE, because: 'deleted' };

const BEFORE: Standing = {
    feed: new Map([[GONE, { change: 'stage' }], [KEPT, { change: 'stage' }], [HIS, { change: 'stage' }]]),
    pages: new Map([[GONE, ['a page']], [KEPT, ['another']], [HIS, ['his']]]), units: new Map([['its unit', 1], ['a unit', 2], ['one more', 3]]),
    threads: new Map([['conversation', [turn(1), answer(2)]], ['elsewhere', [turn(1), answer(2)]]]), its: ['its unit'],
};
const AFTER: Standing = {
    feed: new Map([[GONE, { change: 'deleted' }], [KEPT, { change: 'stage' }], [HIS, { change: 'stage' }]]), pages: new Map([[KEPT, ['another']], [HIS, ['his']]]), units: new Map([['a unit', 2], ['one more', 3]]),
    threads: new Map([['conversation', [turn(1), retired(2)]], ['elsewhere', [turn(1), answer(2)]]]), its: [],
};
const [FEED, PAGES, UNITS, TURNS] = ['every other document as it was in the feed', 'every other that stands as its pages read', "every unit that is none of its records'", 'every turn as it was, and every answer not shown it'];

const without = <T>(held: ReadonlyMap<string, T>, name: string): Map<string, T> => new Map([...held].filter(([key]) => key !== name));
const broken = (after: Partial<Standing>, before: Partial<Standing> = {}, gone: Gone | null = DELETED, shown?: readonly string[]): readonly string[] =>
    Object.entries(standsPast({ ...BEFORE, ...before }, { ...AFTER, ...after }, gone, shown)).filter(([, ok]) => !ok).map(([name]) => name);

test('a deletion that takes a document, the units its records stated and the answer shown its words leaves all the rest as it was', () => {
    assert.deepEqual(broken({}), []);
    assert.deepEqual(broken({ pages: new Map([...AFTER.pages, [GONE, ['struck']]]), units: new Map([...AFTER.units, ['its unit', 9], ['its other', 1]]), its: ['its unit', 'its other'] }), [], 'one rewritten in its place, and its units with it');
    assert.deepEqual(broken(BEFORE, {}, null), [], 'nothing went, and nothing changed');
});

test('a document of the feed lost, gained or changed is told, and the one that went among them', () => {
    assert.deepEqual([
        broken({ feed: without(AFTER.feed, KEPT) }), broken({ feed: new Map([...AFTER.feed, ['doc_new', {}]]) }), broken({ feed: new Map([...AFTER.feed, [KEPT, { change: 'deleted' }]]) }), broken({ feed: without(AFTER.feed, GONE) }),
    ], Array(4).fill([FEED]), 'the row of what went stays, and says so');
});

test('a page of a document that stands lost or changed is told, and a reading of one document proves nothing', () => {
    assert.deepEqual([broken({ pages: new Map([...AFTER.pages, [KEPT, []]]) }), broken({ pages: new Map([...AFTER.pages, ['doc_new', ['new']]]) }), broken({ pages: new Map([[HIS, ['his']]]) })], Array(3).fill([PAGES]));
});

test("a unit of another document's lost, gained or changed is told, whatever became of those its own records stated", () => {
    assert.deepEqual([
        broken({ units: without(AFTER.units, 'a unit') }), broken({ units: new Map([...AFTER.units, ['a new one', 1]]) }), broken({ units: new Map([...AFTER.units, ['a unit', 7]]) }), broken({ units: new Map() }, { units: new Map([['its unit', 1]]) }),
    ], Array(4).fill([UNITS]));
});

test('a turn changed, an answer lost, and one retired that was shown nothing of what went are told', () => {
    const threads = (thread: string, messages: ReturnType<typeof turn>[]) => ({ threads: new Map([...AFTER.threads, [thread, messages]]) });
    assert.deepEqual([
        broken(threads('conversation', [turn(1, 'Another?'), retired(2)])), broken(threads('conversation', [turn(1)])), broken(threads('conversation', [turn(1), answer(2, 'The memory does not say.')])), broken(threads('conversation', [{ ...turn(1), text: RETIRED_NOTES.deleted }, retired(2)])),
        broken(threads('conversation', [turn(1), { ...retired(2), answer: ANSWER } as never])), broken(threads('conversation', [turn(1), retired(3)])), broken(threads('elsewhere', [turn(1), retired(2)])), broken({ threads: without(AFTER.threads, 'elsewhere') }),
        broken(threads('conversation', [...(AFTER.threads.get('conversation') ?? []) as ReturnType<typeof turn>[], turn(3)])),
    ], Array(9).fill([TURNS]), 'an answer keeps its place, its time and its note alone');
    assert.deepEqual([broken({ threads: new Map(BEFORE.threads) }), broken({ feed: BEFORE.feed, threads: new Map(BEFORE.threads).set('conversation', [turn(1), retired(2)]) }, {}, null)], [[], [TURNS]], 'one not retired is asked of elsewhere; where nothing of its went, none is');
    assert.deepEqual(broken({ threads: new Map([...AFTER.threads, ['conversation', []]]) }, { threads: new Map([...BEFORE.threads, ['conversation', []]]) }), [TURNS], 'a thread with no turn proves nothing');
});

test('the last answer of a thread is retired where it was there and only its note stands in its place', () => {
    const of = (before: Partial<Standing>, after: Partial<Standing>) => Object.values(lastRetired({ ...BEFORE, ...before }, { ...AFTER, ...after }, 'conversation', 'deleted'));
    const thread = (...messages: object[]) => ({ threads: new Map([['conversation', messages as never]]) });
    assert.deepEqual([of({}, {}), of(thread(turn(1), { ...answer(2), answer: undefined }), {}), of({}, BEFORE), of({}, thread(turn(1))), of(thread(), thread())], [[true, true], [false, true], [true, false], [true, false], [false, false]]);
});

test('an answer retired is held to the note of the act that retired it: a deletion\'s past a deletion, an erasure\'s past an erasure', () => {
    const erasedThread = { threads: new Map([...AFTER.threads, ['conversation', [turn(1), retired(2, RETIRED_NOTES.erased)]]]) };
    assert.deepEqual([broken(erasedThread), broken(erasedThread, {}, { document: GONE, because: 'erased' }), broken({}, {}, { document: GONE, because: 'erased' })], [[TURNS], [], [TURNS]],
        'past a deletion, an erasure\'s note is told; past an erasure, it stands, and a deletion\'s is told');
    const last = (after: Partial<Standing>, because: Gone['because']) => lastRetired(BEFORE, { ...AFTER, ...after }, 'conversation', because)['its answer retired'];
    assert.deepEqual([last(erasedThread, 'erased'), last(erasedThread, 'deleted'), last({}, 'erased')], [true, false, false]);
});

test('an answer goes with what went only in a thread the deletion names as one that may have been shown it', () => {
    assert.deepEqual([broken({}, {}, DELETED, ['conversation']), broken({}, {}, DELETED, []), broken({}, {}, DELETED, ['elsewhere'])], [[], [TURNS], [TURNS]]);
    assert.deepEqual(broken({ threads: new Map(BEFORE.threads) }, {}, DELETED, []), [], 'none retired, where none may go');
});
