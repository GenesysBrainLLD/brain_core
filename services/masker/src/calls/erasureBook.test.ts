// The books of a person's erasure's operations (calls/erasureBook.ts): each part of an operation held once, one sent again counted once; its last
// call takes the book whole and once, or is refused step_parts_missing -- a part missing, a count past its parts, an operation of another kind or
// none registered, put down by a forgetting of its workspace or past HELD_MS --; every book together within the bound, past which a part is
// refused masker_busy. A clock of the suite's own; every id is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { HELD_MS, createBooks } from './erasureBook.ts';
import { MaskerRefused } from './refusal.ts';

const [WS, ELSEWHERE] = ['prj_a', 'prj_b'];
const [OP, OTHER] = ['0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f', '1e1e1e1e-1e1e-4e1e-9e1e-1e1e1e1e1e1e'];

/** A call's refusal by its code, or 'answered'. */
const codeOf = (run: () => unknown): string => {
    try {
        run();
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
};

/** A book of what its parts read, each part's number once it is read into it. */
type Read = { readonly read: number[] };

// @lesson -- red with a part counted each time it is sent, or read again (erasureBook.ts, part, read: a set of the parts held), or a book taken with a part
// missing, past its count, or twice (take): a part the core sent again after a lost answer made the masker answer an operation some of whose keys it never read.
test('@lesson a book holds each part of its operation once, one sent again read once; its last call takes it whole and once; a part missing, a count past its parts, another kind, no registration: step_parts_missing', () => {
    const books = createBooks(() => 0);
    books.open(WS, OP, 'keep', { read: [] }, 10);
    books.open(WS, OP, 'keep', { read: [99] }, 10);
    const send = (operation: string, part: number) => {
        const book = books.part<Read>(WS, operation, 'keep', part, 1);
        book?.read.push(part);
        return books.read(WS, operation, part);
    };
    assert.deepEqual([send(OP, 1), send(OP, 2), send(OP, 2), send(OP, 3)], [1, 2, 2, 3], 'part 2 sent again, held once');
    assert.deepEqual(books.take<Read>(WS, OP, 'keep', 3).read, [1, 2, 3], 'each part read once, the registration sent twice held once');
    assert.equal(codeOf(() => books.take(WS, OP, 'keep', 3)), 'step_parts_missing', 'answered once');
    assert.equal(codeOf(() => send(OP, 4)), 'step_parts_missing', 'no part after its last call');
    for (const [what, parts, take] of [['a part missing', [1, 3], 3], ['a part past its count', [1, 3], 2], ['fewer parts than held', [1, 2], 1]] as const) {
        books.open(WS, OTHER, 'keep', { read: [] }, 10);
        for (const part of parts) send(OTHER, part);
        assert.equal(codeOf(() => books.take(WS, OTHER, 'keep', take)), 'step_parts_missing', what);
        assert.equal(codeOf(() => books.take(WS, OTHER, 'keep', parts.length)), 'step_parts_missing', `${what}: put down at its last call`);
    }
    books.open(WS, OP, 'others', { read: [] }, 10);
    assert.deepEqual([codeOf(() => books.part(WS, OP, 'keep', 1, 1)), codeOf(() => books.take(WS, OP, 'keep', 0))], ['step_parts_missing', 'step_parts_missing'], 'another kind');
    assert.deepEqual([codeOf(() => books.part(WS, OTHER, 'keep', 1, 1)), codeOf(() => books.part(ELSEWHERE, OP, 'others', 1, 1))], ['step_parts_missing', 'step_parts_missing'],
        'none registered, or of another workspace');
    books.open(WS, OP, 'others', { read: [] }, 10);
    assert.equal(codeOf(() => books.take(WS, OP, 'others', 0)), 'answered', 'the control: none of its parts sent, taken');
});

// @lesson -- red with a book held past its time (erasureBook.ts, expired, armed) or past a forgetting of its workspace (forget): what an erasure's parts
// found of a project, keys of its names among them, outlived her erasure in the masker's memory, or a core gone.
test('@lesson a book goes HELD_MS after its registration or its last part, or with a forgetting of its workspace, and no other\'s: its parts and its last call then refused step_parts_missing', async () => {
    let now = 0;
    const books = createBooks(() => now);
    books.open(WS, OP, 'keep', { read: [] }, 10);
    now = HELD_MS - 1;
    assert.notEqual(books.part(WS, OP, 'keep', 1, 1), null);
    assert.equal(books.read(WS, OP, 1), 1, 'within its time');
    now += HELD_MS - 1;
    assert.equal(codeOf(() => books.take(WS, OP, 'keep', 1)), 'answered', 'its time counted again from its last part');
    books.open(WS, OP, 'keep', { read: [] }, 10);
    now += HELD_MS + 1;
    assert.equal(codeOf(() => books.part(WS, OP, 'keep', 1, 1)), 'step_parts_missing', 'past its time');
    books.open(WS, OP, 'keep', { read: [] }, 10);
    books.open(WS, OTHER, 'others', { read: [] }, 10);
    books.open(ELSEWHERE, OP, 'keep', { read: [] }, 10);
    assert.deepEqual([books.forget(WS), books.forget(WS)], [2, 0]);
    assert.deepEqual([codeOf(() => books.take(WS, OP, 'keep', 0)), codeOf(() => books.take(WS, OTHER, 'others', 0)), codeOf(() => books.take(ELSEWHERE, OP, 'keep', 0))],
        ['step_parts_missing', 'step_parts_missing', 'answered'], 'its workspace\'s alone');
    // Its timer puts it down with no call to come, its bytes with it: the clock stands, and a book as large is held after it.
    const timed = createBooks(() => 0, 100, 20);
    timed.open(WS, OP, 'keep', { read: [] }, 60);
    assert.equal(codeOf(() => timed.open(WS, OTHER, 'keep', { read: [] }, 60)), 'masker_busy', 'the control: both past the bound');
    await sleep(60);
    assert.equal(codeOf(() => timed.open(WS, OTHER, 'keep', { read: [] }, 60)), 'answered', 'the first gone at its timer');
});

// @lesson -- red with books bounded by none (erasureBook.ts, grown): a core that registers operations and never ends them holds the masker's memory.
test('@lesson every book together holds the bound\'s bytes at the most: a registration or a part past it refused masker_busy, nothing of it held; a book taken or put down frees its bytes', () => {
    const books = createBooks(() => 0, 100);
    books.open(WS, OP, 'others', { read: [] }, 60);
    assert.equal(codeOf(() => books.open(WS, OTHER, 'keep', { read: [] }, 41)), 'masker_busy');
    assert.equal(codeOf(() => books.take(WS, OTHER, 'keep', 0)), 'step_parts_missing', 'nothing of it held');
    assert.equal(codeOf(() => books.part(WS, OP, 'others', 1, 41)), 'masker_busy', 'a part past it');
    assert.notEqual(books.part(WS, OP, 'others', 1, 40), null, 'at the bound, the part refused not held: read');
    books.take(WS, OP, 'others', 0);
    assert.equal(codeOf(() => books.open(WS, OTHER, 'keep', { read: [] }, 100)), 'answered', 'its bytes freed once taken');
    books.forget(WS);
    assert.equal(codeOf(() => books.open(ELSEWHERE, OP, 'keep', { read: [] }, 100)), 'answered', 'and once put down');
});
