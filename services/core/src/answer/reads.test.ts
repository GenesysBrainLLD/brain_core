// The reads of a request and an answer's completeness (reads.ts), on replies of the tools' shapes and the sets their tools hand the store,
// with no store: a read whole in its tool's own words -- a list from its first page through each next cursor to "complete", its pages one
// set where their conditions are as the store reads them alike, a graph by its "complete", an identity's summary that cuts none of its
// lists, a computation on lines whose reply shows its rows whole, a search never --; an answer of the memory resting on the reads that
// showed its rows and its values, on what its handles' computations read and on each computation answered in clear; each partial set
// named once, by its first read. Every text here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReadSet } from '../search/tools.ts';
import type { PromptRow } from './prompts.ts';
import { candidatesOf, isReleasedAnswerMember } from '../../../../packages/masker-wire/src/index.ts';
import { ReadLedger, RowParts, ShownRows, keepShown, namedBy, setKeyOf, shownBy, shownKey, shownWith, stillReads, type ReadSets } from './reads.ts';

const DOC = 'doc_5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b';
const PERSON = '[PERSON_4b5c6d7e8f9a0b1c]';
const FEE = (n: number) => `[AMOUNT_7c8d9e0f1a2b3c4d_${n}]`;
const OWN = '[AMOUNT_0f1e2d3c4b5a6978_1]';
const FIRST: PromptRow[] = [{ documentId: DOC, page: 1, ordinal: 1, text: `${PERSON} paid ${FEE(9)} for the slipway.`, brief: { title: 'Slipway fees' }, written: '2026-11-30 #1 by person',
    day: null, alsoSaid: [], displaced: null, beside: [], moved: [] }];
const ledger = (entities: ConstructorParameters<typeof ReadLedger>[1] = []) => new ReadLedger(FIRST, entities);
/** What an answer rests on says of its completeness: complete, and its partial reads. */
const wholeOf = (read: ReadLedger, answer: Parameters<ReadLedger['restOf']>[0]) => {
    const { complete, partialReads } = read.restOf(answer);
    return { complete, partialReads };
};
const SEARCH_0 = { step: 0, tool: 'search', why: 'ranked' };

const fees = { tool: 'records', type: 'fee', where: { participant: PERSON } };
const page1 = { type: 'fee', total: 3, returned: 2, complete: false, next_cursor: ['space-a', 'r2'], rows: [{ id: ['space-a', 'r1'], fields: { fee: FEE(1) } }, { id: ['space-a', 'r2'], fields: { fee: FEE(2) } }] };
const page2 = { type: 'fee', total: 3, returned: 1, complete: true, rows: [{ id: ['space-a', 'r3'], fields: { fee: FEE(3) } }] };
const R1 = { spaceId: 'space-a', recordId: 'r1' };
const R3 = { spaceId: 'space-a', recordId: 'r3' };
const call = (c: Record<string, unknown>) => { const { tool: _, ...asked } = c; return asked; };
const FEES_READ = { step: 1, tool: 'records', why: 'not_complete', call: { type: 'fee', where: { participant: PERSON } } };
/** The sets a call read, as its tool would hand them to the store: its own, none for a read that is a set of its own, and its places' lines. */
const sets = (set: ReadSet | null, lines: ReadSets['lines'] = {}): ReadSets => ({ set, lines });
const records = (conditions: Record<string, unknown>): ReadSets => sets({ read: 'records', conditions });
/** The set `fees` reads, as its parser hands it to the store. */
const FEES = records({ typeName: 'fee', participant: PERSON });
const pageOf = (document: string, n: number): ReadSets => sets({ read: 'page', conditions: { documentIds: [document], pages: [n] } });
/** The lines of the document DOC, as a computation's place hands them to the store. */
const DOC_LINES: ReadSet = { read: 'lines', conditions: { documentIds: [DOC] } };
/** A set of fees read whole on one page, whose rows write fees the first search does not. */
const wholeFees = () => {
    const read = ledger();
    read.keep(1, 'records', { type: 'fee', where: { doc: DOC } }, { type: 'fee', total: 1, returned: 1, complete: true, rows: [{ id: ['space-a', 'r7'], fields: { fee: FEE(7) } }] },
        records({ typeName: 'fee', documentIds: [DOC] }));
    return read;
};
const R7 = { spaceId: 'space-a', recordId: 'r7' };

// @lesson -- a list is read whole from its first page through the cursor each page gave, to a reply that says "complete": a set read on
// its first page alone, or from a cursor no reply of it gave, is not; read again from its first page and on, it is.
test('@lesson a list is whole only from its first page, each next page by the cursor the one before gave, to a reply that says "complete"', () => {
    const one = ledger();
    one.keep(1, 'records', call(fees), page1, FEES);
    assert.deepEqual(wholeOf(one, { text: 'Two fees.', rows: [R1] }), { complete: false, partialReads: [FEES_READ] });
    one.keep(2, 'records', { ...call(fees), cursor: ['space-a', 'r2'] }, page2, FEES);
    assert.deepEqual(wholeOf(one, { text: 'Three fees.', rows: [R1, R3] }), { complete: true, partialReads: [] });
    // A page from a cursor no page of the set gave, which says "complete": the set's head unread.
    const skipped = ledger();
    skipped.keep(1, 'records', { ...call(fees), cursor: ['space-a', 'r2'] }, page2, FEES);
    assert.deepEqual(wholeOf(skipped, { text: 'One fee.', rows: [R3] }).complete, false);
    // The same conditions handed in another order are one set; another condition is another.
    const reordered = ledger();
    reordered.keep(1, 'records', call(fees), page1, FEES);
    reordered.keep(2, 'records', { where: { participant: PERSON }, type: 'fee', cursor: ['space-a', 'r2'] }, page2, records({ participant: PERSON, typeName: 'fee' }));
    assert.equal(wholeOf(reordered, { text: 'Three fees.', rows: [R1] }).complete, true);
    const other = ledger();
    other.keep(1, 'records', call(fees), page1, FEES);
    other.keep(2, 'records', { type: 'fee', where: { participant: '[PERSON_0000000000000001]' }, cursor: ['space-a', 'r2'] }, page2,
        records({ typeName: 'fee', participant: '[PERSON_0000000000000001]' }));
    assert.equal(wholeOf(other, { text: 'Two fees.', rows: [R1] }).complete, false);
});

// @lesson -- red with a list's set keyed on its call as written (reads.ts): two cell conditions on one column are one, the last, so
// a narrower read makes a partial one whole; a column with a tab before it is the column. A set is keyed by every condition its tool handed
// the store, as the store reads it (storeReads.ts): a text it lowers in another case, a column with spaces around it, a set in another order
// or repeated, a computation's labels, are one set; a tag in another case, two conditions on one column, a tab around a column, a list of
// names in another order, the same conditions of another read, are two. Red with a text keyed otherwise than it is asked (repositories/nameTags.ts, askedAlike): of more names than
// are asked under every tag, two texts that find other rows are one set, and a list never read to its end is taken for whole; or a column's name, of which the very tag is read.
test('@lesson a set is keyed by every condition its tool hands the store, as the store reads them: one set whatever spelling it reads alike, two where it reads two', () => {
    const DOC_B = 'doc_00000000000000000000000000000b0b';
    const lines = (conditions: Record<string, unknown>): ReadSet => ({ read: 'table_line', conditions });
    const fee = (conditions: Record<string, unknown>): ReadSet => ({ read: 'records', conditions: { typeName: 'fee', ...conditions } });
    /** So many names beside each other; and the reads that ask such a text, each with the one or the other. */
    const board = (names: number) => Array.from({ length: names }, (_, n) => `[PERSON_${String(n + 1).repeat(16)}]`).join(', ');
    const texts = (what: string, one: string, other: string) => ([['a field\'s value', (text) => fee({ fieldEquals: [{ field: 'board', value: text }] })], ['a part of a field', (text) => fee({ fieldHolds: [{ field: 'board', text }] })],
        ['a role', (text) => fee({ role: text })], ['words of a line', (text) => lines({ containsAll: [text] })], ['words one of which', (text) => lines({ containsAny: ['lot', text] })],
        ['a cell\'s text', (text) => lines({ cells: [{ column: 'Board', texts: [text] }] })], ['a graph\'s role', (text) => ({ read: 'graph', conditions: { start: PERSON, depth: 1, roles: [text] } })],
    ] as ReadonlyArray<readonly [string, (text: string) => ReadSet]>).map(([where, asking]): [string, ReadSet, ReadSet] => [`${what}: ${where}`, asking(one), asking(other)]);
    const alike: Array<[string, ReadSet, ReadSet]> = [
        ['documents in another order, repeated', fee({ documentIds: [DOC, DOC_B] }), fee({ documentIds: [DOC_B, DOC, DOC] })],
        ['a role in another case', fee({ participant: PERSON, role: 'Director' }), fee({ participant: PERSON, role: 'director' })],
        ['a field\'s value in another case', fee({ fieldEquals: [{ field: 'kind', value: 'Lease' }] }), fee({ fieldEquals: [{ field: 'kind', value: 'lease' }] })],
        ['a part of a field in another case', fee({ fieldHolds: [{ field: 'note', text: 'Fee' }] }), fee({ fieldHolds: [{ field: 'note', text: 'fee' }] })],
        ['two fields in another order', fee({ fieldEquals: [{ field: 'kind', value: 'lease' }, { field: 'year', value: '2020' }] }),
            fee({ fieldEquals: [{ field: 'year', value: '2020' }, { field: 'kind', value: 'lease' }] })],
        ['a page repeated', lines({ pages: [2] }), lines({ pages: [2, 2] })],
        ['words in another case', lines({ containsAll: ['Lot'] }), lines({ containsAll: ['lot'] })],
        ['words one of which, in another order', lines({ containsAny: ['lot', 'Item'] }), lines({ containsAny: ['item', 'lot'] })],
        ['a column with spaces around it, in another case, its texts in another case and order',
            lines({ cells: [{ column: 'Item', texts: ['Lot 7', 'lot 8'] }] }), lines({ cells: [{ column: '  item ', texts: ['LOT 8', 'lot 7', 'Lot 7'] }] })],
        ['two columns in another order', lines({ cells: [{ column: 'Item', texts: ['7'] }, { column: 'Lot', texts: ['a'] }] }),
            lines({ cells: [{ column: 'lot', texts: ['A'] }, { column: 'item', texts: ['7'] }] })],
        ['a name under another of its tags', fee({ participant: PERSON, fieldHolds: [{ field: 'note', text: `for ${PERSON}` }] }),
            fee({ participant: PERSON.replace('PERSON', 'LOCATION'), fieldHolds: [{ field: 'note', text: `for ${PERSON.replace('PERSON', 'ORGANIZATION')}` }] })],
        ['a graph\'s roles in another case and order, repeated', { read: 'graph', conditions: { start: PERSON, depth: 1, roles: ['Director', 'chair'] } },
            { read: 'graph', conditions: { start: PERSON, depth: 1, roles: ['chair', 'director', 'chair'] } }],
        ['a computation\'s value column with spaces around it, its labels aside', { read: 'lines', conditions: { documentIds: [DOC], value: { names: ['Fee'] } } },
            { read: 'lines', conditions: { documentIds: [DOC], value: { names: [' fee'] }, labels: [{ names: ['Lot'] }] } }],
        ...texts('three names, two of them under other tags', board(3), board(3).replaceAll('PERSON', 'LOCATION').replace('LOCATION', 'ORGANIZATION')),
        ['an identity under another of its tags', { read: 'entity', conditions: { tag: PERSON, list: 'records' } }, { read: 'entity', conditions: { tag: PERSON.replace('PERSON', 'LOCATION'), list: 'records' } }],
        ['a graph\'s start under another of its tags', { read: 'graph', conditions: { start: PERSON, depth: 1 } }, { read: 'graph', conditions: { start: PERSON.replace('PERSON', 'ORGANIZATION'), depth: 1 } }],
        ['a name mentioned under another of its tags', fee({ mentions: PERSON }), fee({ mentions: PERSON.replace('PERSON', 'ORGANIZATION') })],
    ];
    for (const [what, first, then] of alike) {
        assert.equal(setKeyOf(first), setKeyOf(then), what);
        const read = ledger();
        read.keep(1, 'records', {}, page1, sets(first));
        read.keep(2, 'records', { cursor: ['space-a', 'r2'] }, page2, sets(then));
        assert.deepEqual(wholeOf(read, { text: 'Three fees.', rows: [R1] }), { complete: true, partialReads: [] }, what);
    }
    const apart: Array<[string, ReadSet, ReadSet]> = [
        ['a tag in another case', fee({ participant: PERSON }), fee({ participant: PERSON.toLowerCase() })],
        ['two conditions on one column, the narrower set', lines({ cells: [{ column: 'Code', texts: ['Amber', 'Birch'] }] }),
            lines({ cells: [{ column: 'Code', texts: ['Amber'] }, { column: ' code ', texts: ['Amber', 'Birch'] }] })],
        ['a column with a tab before it, which btrim leaves', lines({ cells: [{ column: 'Item', texts: ['7'] }] }), lines({ cells: [{ column: '\tItem', texts: ['7'] }] })],
        ['a computation\'s value names in another order, the first a table writes taken', { read: 'lines', conditions: { value: { names: ['Fee', 'Amount'] } } },
            { read: 'lines', conditions: { value: { names: ['Amount', 'Fee'] } } }],
        ['the same conditions, of another read', lines({ documentIds: [DOC], pages: [2] }), { read: 'page', conditions: { documentIds: [DOC], pages: [2] } }],
        ...texts('four names, one of them under another tag', board(4), board(4).replace('PERSON', 'LOCATION')),
        ...(['value', 'unit'] as const).map((column): [string, ReadSet, ReadSet] => [`a computation's ${column} by another tag of its column's name`, { read: 'lines', conditions: { [column]: { names: [PERSON] } } },
            { read: 'lines', conditions: { [column]: { names: [PERSON.replace('PERSON', 'LOCATION')] } } }]),
        ['a cell by another tag of its column\'s name', lines({ cells: [{ column: PERSON, texts: ['7'] }] }), lines({ cells: [{ column: PERSON.replace('PERSON', 'LOCATION'), texts: ['7'] }] })],
    ];
    for (const [what, first, then] of apart) {
        assert.notEqual(setKeyOf(first), setKeyOf(then), what);
        const read = ledger();
        read.keep(1, 'records', {}, page1, sets(first));
        read.keep(2, 'records', { cursor: ['space-a', 'r2'] }, page2, sets(then));
        assert.equal(wholeOf(read, { text: 'Three fees.', rows: [R1] }).complete, false, what);
    }
    // The narrower set read whole on its first page leaves the wider one read in part: the answer resting on the wider's row names it.
    const narrower = ledger();
    const wide = { type: 'table_line', where: { cell: { Code: ['Amber', 'Birch'] } } };
    narrower.keep(1, 'records', wide, page1, sets(apart[1]![1]));
    narrower.keep(2, 'records', { type: 'table_line', where: { cell: { Code: 'Amber', ' code ': ['Amber', 'Birch'] } } }, page2, sets(apart[1]![2]));
    assert.deepEqual(wholeOf(narrower, { text: 'Two rows.', rows: [R1] }), { complete: false, partialReads: [{ step: 1, tool: 'records', why: 'not_complete', call: wide }] });
    // A graph's spellings so handed: one set, named by its first read, where the answer rests on the edge both showed.
    const met = { start: PERSON, depth: 1, complete: false, hops: [{ depth: 1, shown: [{ record: ['space-a', 'g1'], participants: [] }] }] };
    const graph = ledger();
    graph.keep(1, 'graph', { start: PERSON, roles: ['Director', 'chair'] }, met, sets(alike[10]![1]));
    graph.keep(2, 'graph', { start: ` ${PERSON}`, roles: [' chair', 'director'] }, met, sets(alike[10]![2]));
    assert.deepEqual(wholeOf(graph, { text: 'They met.', rows: [{ spaceId: 'space-a', recordId: 'g1' }] }).partialReads.map((read) => read.step), [1], 'one set, named by its first read');
});

// @lesson -- each tool's own word: a graph whole where its reply says "complete"; an identity's summary where it cuts none of its lists; a
// search and a search of records never; a computation on lines of tables where its reply shows its rows whole.
test('@lesson whole in each tool\'s own words: a graph by its "complete", an identity\'s summary that cuts none of its lists, a search never, a computation on lines whose reply shows its rows', () => {
    const edge = (complete: boolean) => ({ start: PERSON, depth: 1, complete, hops: [{ depth: 1, shown: [{ record: ['space-a', 'g1'], participants: [] }] }] });
    const G1 = { spaceId: 'space-a', recordId: 'g1' };
    for (const complete of [true, false]) {
        const read = ledger();
        read.keep(1, 'graph', { start: PERSON, depth: 1 }, edge(complete), sets({ read: 'graph', conditions: { start: PERSON, depth: 1 } }));
        assert.deepEqual(wholeOf(read, { text: 'They signed.', rows: [G1] }),
            complete ? { complete: true, partialReads: [] } : { complete: false, partialReads: [{ step: 1, tool: 'graph', why: 'not_complete', call: { start: PERSON, depth: 1 } }] });
    }
    // A summary whose role writes the value the answer writes: the answer rests on it.
    const summary = (over: Record<string, unknown>) => ({ tag: PERSON, found: true, places: [{ document: DOC, passages: 1, records: 0 }], places_total: 1,
        roles: [{ role: 'payer', paid: FEE(3) }], roles_total: 1, ...over });
    const cuts = [{ places_total: 21 }, { roles_total: 3 }, { written_as_one_with_total: 9 }, { likely_same_entity_total: 9 }, { shares_one_word_total: 5 },
        { more_candidates: 'every candidate, a page at a time' }];
    const whole = ledger();
    whole.keep(1, 'entity', { tag: PERSON }, summary({}), sets({ read: 'entity', conditions: { tag: PERSON } }));
    assert.deepEqual(wholeOf(whole, { text: `Paid ${FEE(3)}.`, rows: [] }), { complete: true, partialReads: [] }, 'a summary that cuts nothing: whole');
    for (const cut of cuts) {
        const read = ledger();
        read.keep(1, 'entity', { tag: PERSON }, summary(cut), sets({ read: 'entity', conditions: { tag: PERSON } }));
        assert.deepEqual(wholeOf(read, { text: `Paid ${FEE(3)}.`, rows: [] }).partialReads, [{ step: 1, tool: 'entity', why: 'cut', call: { tag: PERSON } }], JSON.stringify(cut));
    }
    for (const tool of ['search', 'record_search'] as const) {
        const read = ledger();
        read.keep(1, tool, { query: 'slipway fees' }, tool === 'search' ? { rows: [{ documentId: DOC, ordinal: 4, brief: null }] } : { complete: false, records: [{ id: ['space-a', 'r9'] }] },
            sets(null));
        const row = tool === 'search' ? { documentId: DOC, ordinal: 4 } : { spaceId: 'space-a', recordId: 'r9' };
        assert.deepEqual(wholeOf(read, { text: 'A fee.', rows: [row] }), { complete: false, partialReads: [{ step: 1, tool, why: 'ranked' }] }, tool);
    }
    const counted = ledger();
    counted.keep(1, 'private', { op: 'count', rows: { doc: DOC } }, { value: 4, public: true, lines: { rows: { lines_taken: 4 } } }, sets(null, { rows: DOC_LINES }));
    assert.deepEqual(wholeOf(counted, { text: 'Four lines.', rows: [{ step: 1 }] }), { complete: true, partialReads: [] }, 'a count of lines, every one read, cited by its step');
});

// @lesson -- red with a computation answered in clear read whole whatever its reply shows (reads.ts): a selection of 600 lines whose reply
// shows 138 makes its answer complete. A computation in clear is a read an answer cites by its step: whole where its reply shows its rows
// whole, else named with its call; an answer citing another read is not held to it.
test('@lesson a computation answered in clear is a read an answer cites by its step: a reply that shows a part of its rows ("rows_total") is partial, named with its call', () => {
    const selection = { op: 'filter', rows: { doc: DOC, value: 'Qty', label: 'Item' }, cmp: 'gt', threshold: 10 };
    const cut = { rows: [{ id: `${DOC}/1/2`, label: 'Item 1', value: 12 }], public: true, rows_total: 600, rows_note: 'narrow the rows', lines: { rows: { lines_taken: 600 } } };
    const SELECTION_READ = { step: 2, tool: 'private', why: 'cut', call: selection };
    const read = wholeFees();
    const SELECTED = sets(null, { rows: { read: 'lines', conditions: { documentIds: [DOC], value: { names: ['Qty'] }, labels: [{ names: ['Item'] }] } } });
    read.keep(2, 'private', selection, cut, SELECTED);
    assert.equal(read.answeredInClear(2), true);
    assert.deepEqual([read.answeredInClear(1), read.answeredInClear(3)], [false, false], 'a list, a step not taken');
    assert.deepEqual(wholeOf(read, { text: 'Item 1 and others.', rows: [{ step: 2 }] }), { complete: false, partialReads: [SELECTION_READ] }, 'cited');
    assert.deepEqual(wholeOf(read, { text: 'One fee.', rows: [R7] }), { complete: true, partialReads: [] }, 'a whole read\'s row cited, the selection not');
    assert.deepEqual(wholeOf(read, { text: 'One fee.', rows: [{ step: 1 }] }), { complete: false, partialReads: [] }, 'a list\'s step: no computation in clear, no read');
    const shown = wholeFees();
    shown.keep(2, 'private', selection, { ...cut, rows_total: undefined, rows_note: undefined }, SELECTED);
    assert.deepEqual(wholeOf(shown, { text: 'Item 1.', rows: [{ step: 2 }] }), { complete: true, partialReads: [] }, 'every row shown');
});

// @lesson -- a row stands in a whole read where one read that showed it is whole; shown by searches alone, each is named; the first search,
// read 0, holds the rows the answer cites by number, and a passage a page read whole showed too stands in that page.
test('@lesson a row stands in a whole read where any read that showed it is whole; shown by searches alone, each is named, the first search as step 0', () => {
    const read = ledger();
    const P1 = { documentId: DOC, ordinal: 1 };
    assert.deepEqual(wholeOf(read, { text: 'A fee.', rows: [P1] }), { complete: false, partialReads: [SEARCH_0] });
    read.keep(1, 'search', { query: 'slipway' }, { rows: [{ documentId: DOC, ordinal: 1, brief: null }] }, sets(null));
    assert.deepEqual(wholeOf(read, { text: 'A fee.', rows: [P1] }).partialReads, [SEARCH_0, { step: 1, tool: 'search', why: 'ranked' }]);
    read.keep(2, 'read', { doc: DOC, passage: 1 }, { document: DOC, page: 1, last_page: 2, complete: true, passages: [{ passage: 1, text: 'The slipway.' }] }, pageOf(DOC, 1));
    assert.deepEqual(wholeOf(read, { text: 'A fee.', rows: [P1] }), { complete: true, partialReads: [] }, 'its page read whole');
});

// @lesson -- red with the values an answer's text writes left out (reads.ts, restOf): an amount only the first search showed makes an
// answer complete where it lists no row, or a whole read's row. Each value the text writes stands in the reads that showed it, as a
// computation's do: the same answer listing no row or the first search's row is as partial; a value a whole read showed, complete.
test('@lesson each value an answer writes stands in the reads that showed it: one only the first search showed names it, whatever rows the answer lists', () => {
    const paid = `${PERSON} paid ${FEE(9)}.`;
    for (const rows of [[], [{ documentId: DOC, ordinal: 1 }], [R7]]) {
        assert.deepEqual(wholeOf(wholeFees(), { text: paid, rows }), { complete: false, partialReads: [SEARCH_0] }, JSON.stringify(rows));
    }
    assert.deepEqual(wholeOf(wholeFees(), { text: `${PERSON} paid ${FEE(7)}.`, rows: [] }), { complete: true, partialReads: [] }, 'a value a whole read showed');
    assert.deepEqual(wholeOf(wholeFees(), { text: `${PERSON} paid ${OWN}.`, rows: [R7] }), { complete: true, partialReads: [] }, 'the question\'s own value: no read');
});

// @lesson -- red with the values the first search's rows say hold now left out of what it showed (reads.ts, ReadLedger): an amount its model read off a
// line under a row, and wrote, rests on no read, and an answer listing a whole read's row alone is said complete.
test('@lesson a value an answer writes off what a first search\'s row says holds now stands in that search: the answer is partial, the search named', () => {
    const moved = { field: 'fee', value: FEE(9), now: [{ value: FEE(8), by: DOC, day: '2026-11-05', bound: false, writer: 'person' }], since: null, notCompared: true, never: false, ended: null, lastDay: null,
        displacing: false, fact: null };
    const read = new ReadLedger([{ ...FIRST[0]!, moved: [moved] }]);
    read.keep(1, 'read', { doc: DOC, passage: 1 }, { document: DOC, page: 1, last_page: 2, complete: true, passages: [{ passage: 1, text: 'The slipway.' }] }, pageOf(DOC, 1));
    const rows = [{ documentId: DOC, ordinal: 1 }];
    assert.deepEqual([wholeOf(read, { text: `Now ${FEE(8)}.`, rows }), wholeOf(read, { text: 'Now more.', rows })],
        [{ complete: false, partialReads: [SEARCH_0] }, { complete: true, partialReads: [] }]);
});

// @lesson -- red with the values of the first search read off its rows and not off the text their prompt shows of them (reads.ts, ReadLedger): a value of a
// line left out for want of room, which no model read, said to stand in that search; one a row says stands beside it, or displaces it, in none.
test('@lesson the first search holds the values its prompt\'s text writes of its rows: one that stands beside a row, one of the words that displace it, none of a line left out for want of room', () => {
    const now = (value: string) => ({ field: 'fee', value: 'free', now: [{ value, by: DOC, day: '2026-11-05', bound: false, writer: 'person' }], since: null, notCompared: true, never: false, ended: null, lastDay: null,
        displacing: false, fact: null });
    const read = (row: Partial<(typeof FIRST)[number]>) => {
        const whole = new ReadLedger([{ ...FIRST[0]!, ...row }]);
        whole.keep(1, 'read', { doc: DOC, passage: 1 }, { document: DOC, page: 1, last_page: 2, complete: true, passages: [{ passage: 1, text: 'The slipway.' }] }, pageOf(DOC, 1));
        return wholeOf(whole, { text: `Now ${FEE(8)}.`, rows: [{ documentId: DOC, ordinal: 1 }] }).partialReads;
    };
    const source = { by: DOC, day: '2026-11-05', writer: 'person' };
    assert.deepEqual([read({}), read({ beside: [{ ...source, why: 'undecided', field: 'fee', value: FEE(8) }] }), read({ displaced: { ...source, now: `It is ${FEE(8)} now.` } })],
        [[], [SEARCH_0], [SEARCH_0]], 'the control, no line of it; beside the row; in the words that displace it');
    const full = Array.from({ length: 200 }, (_, at) => now(`${at}`));
    assert.deepEqual([read({ moved: [now(FEE(8)), ...full] }), read({ moved: [...full, now(FEE(8))] })], [[SEARCH_0], []], 'a line it had room for; one it left out');
});

// @lesson -- red with an answer drawn from the first search complete after one whole read (reads.ts, restOf): the direct answer's ledger
// holds the first search alone, which is never whole, and the answer of the memory it rests on is never complete.
test('@lesson the direct answer\'s ledger holds the first search alone: an answer on its rows is never complete, the first search named', () => {
    assert.deepEqual(wholeOf(new ReadLedger(FIRST), { text: 'A fee.', rows: [{ documentId: DOC, ordinal: 1 }] }), { complete: false, partialReads: [SEARCH_0] });
    assert.deepEqual(wholeOf(wholeFees(), { text: 'One fee.', rows: [R7] }), { complete: true, partialReads: [] }, 'a whole read\'s row');
});

// @lesson -- red with the first context's list of documents read with the first search, which is never whole, or in no read, whole whatever
// it leaves out or never, its titles' values left out, keyed as the first search, one set whatever an answer rests on of it, or its warning
// dropped for one entry (reads.ts, constructor; packages/masker-wire, ledger.ts, restOf): an answer resting on one listed document's entry is
// taken complete, or sent back, where the reader may read more documents than the list holds; or a listed title rests on no read.
test('@lesson the first context\'s list of documents is a read of its own at step 0, a read of each document\'s entry: an answer resting on it is as complete as the rest of what it rests on where the list holds every document the reader may read; else partial, the list named apart from the first search, on one entry a point no read adds to, on several the list\'s set; the second read keeps a listed row where it still reads the document', () => {
    const listed = 'doc_0a1b2c3d4e5f60718293a4b5c6d7e8f9';
    const other = 'doc_1b2c3d4e5f60718293a4b5c6d7e8f90a';
    const documents = [{ documentId: listed, title: `Harbour dues of ${FEE(4)}`, kind: 'ledger' }, { documentId: other, title: `Mooring fees of ${FEE(5)}`, kind: 'ledger' }];
    const LISTED_0 = { step: 0, tool: 'records', why: 'cut' };
    const pointOf = (read: ReadLedger, answer: Parameters<ReadLedger['restOf']>[0]) => ({ ...wholeOf(read, answer), point: read.restOf(answer).point });
    const whole = new ReadLedger(FIRST, [], { documents, documentsTotal: 2 });
    const at = { complete: true, partialReads: [], point: false };
    assert.deepEqual([pointOf(whole, { text: 'The harbour dues.', rows: [{ documentId: listed }] }), pointOf(whole, { text: `Dues of ${FEE(4)}.`, rows: [] }),
        pointOf(whole, { text: 'Two ledgers.', rows: [{ documentId: listed }, { documentId: other }] })], [at, at, at], 'every document listed: its address; a value its title writes; two entries');
    const cut = new ReadLedger(FIRST, [], { documents, documentsTotal: 41 });
    const point = { complete: false, partialReads: [LISTED_0], point: true };
    const set = { complete: false, partialReads: [LISTED_0], point: false };
    assert.deepEqual([pointOf(cut, { text: 'The harbour dues.', rows: [{ documentId: listed }] }), pointOf(cut, { text: `Dues of ${FEE(4)}.`, rows: [{ documentId: listed }] })],
        [point, point], 'one entry, the reader reading more: its address; and its title\'s value');
    assert.deepEqual([pointOf(cut, { text: 'Two ledgers.', rows: [{ documentId: listed }, { documentId: other }] }), pointOf(cut, { text: `Dues of ${FEE(4)}, fees of ${FEE(5)}.`, rows: [] })],
        [set, set], 'two entries; values two titles write: the list\'s set');
    assert.deepEqual(pointOf(cut, { text: `Paid ${FEE(9)}, dues of ${FEE(4)}.`, rows: [] }), { complete: false, partialReads: [SEARCH_0, LISTED_0], point: false },
        'a value of the first search and one of a title: each read named apart');
    // The entries an answer rests on are those no whole read of its own showed: a value another title writes that a whole read showed is no second.
    const read = new ReadLedger(FIRST, [], { documents, documentsTotal: 41 });
    read.keep(1, 'records', { type: 'fee', where: { doc: other } }, { type: 'fee', total: 1, returned: 1, complete: true, rows: [{ id: ['space-a', 'r5'], fields: { fee: FEE(5) } }] },
        records({ typeName: 'fee', documentIds: [other] }));
    assert.deepEqual(pointOf(read, { text: `The dues; fees of ${FEE(5)}.`, rows: [{ documentId: listed }] }), point, 'one entry and a whole read');
    assert.deepEqual(wholeOf(new ReadLedger(FIRST), { text: 'The harbour dues.', rows: [{ documentId: listed }] }), { complete: false, partialReads: [] },
        'the control: listed by none, it rests on no read');
    // A brief the first search's row shows and the list lists too: whole where the list is, else named with the first search.
    const both = [{ documentId: DOC, title: 'Slipway fees', kind: null }];
    assert.deepEqual([1, 2].map((documentsTotal) => pointOf(new ReadLedger(FIRST, [], { documents: both, documentsTotal }), { text: 'The slipway fees.', rows: [{ documentId: DOC }] })),
        [at, { complete: false, partialReads: [SEARCH_0, LISTED_0], point: false }], 'a brief the first search showed too');
    const briefs = new Map([[listed, { space: 'space-a', writing: null, clear: true, version: 1 }]]);
    const still = stillReads({ passages: new Map(), lines: new Map(), records: new Map(), supports: new Set(), documents: new Map(), briefs }, new ShownRows());
    assert.deepEqual([still({ documentId: listed }), still({ documentId: DOC })], [true, false], 'a document the second read still reads, and one it does not');
});

// @lesson -- red with the first context's catalog read as its list of documents is (reads.ts, CATALOG_CALL): both cut, an answer resting on an
// entry of each names one partial read twice, and a release's candidates hold it twice, which the masker refuses whole (isReleasedAnswerMember).
test('@lesson the first context\'s catalog is a read of its own beside its list of documents: both cut, an answer resting on an entry of each names the two, and a release\'s candidates hold each once', () => {
    const listed = 'doc_0a1b2c3d4e5f60718293a4b5c6d7e8f9';
    const version = { typeId: `typ_${'a'.repeat(24)}`, version: 1 };
    const read = new ReadLedger(FIRST, [], { documents: [{ documentId: listed, title: 'Harbour dues', kind: 'ledger' }], documentsTotal: 41, versions: [version], versionsTotal: 11 });
    const [LISTED_0, CATALOG_0] = [{ step: 0, tool: 'records', why: 'cut' }, { step: 0, tool: 'records', why: 'cut', call: { catalog: true } }];
    assert.deepEqual(wholeOf(read, { text: 'The harbour dues, of the catalog.', rows: [{ documentId: listed }, version] }), { complete: false, partialReads: [LISTED_0, CATALOG_0] });
    const candidates = candidatesOf(read.summary([]), []);
    assert.deepEqual(candidates.partialReads, [SEARCH_0, LISTED_0, CATALOG_0], 'each read once');
    const released = { tags: ['[ORGANIZATION_0123456789abcdef]'], restsOn: candidates.restsOn, partialReads: candidates.partialReads, unitsStatedTwice: [], handles: [] };
    assert.ok(isReleasedAnswerMember({ want: 'answer', reasoned: false, steps: 0, marksUnused: 0, released }), 'the masker reads them');
});

// @lesson -- red with a brief the first context listed told apart from one a reply showed by nothing (reads.ts, ShownRows, list): an answer's
// sources take every listed brief, rested on or not, or none a reply showed.
test('@lesson a brief the first context lists is a row shown, listed until a reply shows it; one a reply showed first is no listed one, and keeps its place', () => {
    const shown = new ShownRows();
    const brief = (documentId: string) => ({ kind: 'brief', documentId } as const);
    shown.add(brief(DOC));
    shown.list(brief(DOC));
    shown.list(brief('doc_b'));
    assert.deepEqual([shown.has(brief('doc_b')), shown.listed(brief('doc_b')), shown.listed(brief(DOC))], [true, true, false]);
    keepShown({ rows: [{ documentId: 'doc_b', ordinal: 1, brief: { title: 'TEST B' } }] }, shown);
    assert.equal(shown.listed(brief('doc_b')), false, 'a reply showed it');
    assert.deepEqual(shown.rows.map(shownKey), [brief(DOC), brief('doc_b'), { kind: 'passage', documentId: 'doc_b', ordinal: 1 } as const].map(shownKey), 'each in the order first shown');
});

// @lesson -- red with the first context's summaries kept out of the request's reads (reads.ts, constructor): an answer resting on a summary
// cut by its places is never told so. Each summary is a read at step 0, whole unless it cuts a list, named by that step where the agent
// reads the same identity again.
test('@lesson the first context\'s summary of each entity is a read at step 0: a cut one named, by step 0, where the agent reads the identity again', () => {
    const cut = { tag: PERSON, found: true, places: [{ document: DOC, passages: 1, records: 0 }], places_total: 25, roles: [{ role: 'payer', paid: FEE(3) }], roles_total: 1 };
    const SUMMARY = { read: 'entity', conditions: { tag: PERSON } };
    const read = ledger([{ tag: PERSON, summary: cut, set: SUMMARY }]);
    assert.equal(read.reads, 0, 'no read of the agent\'s');
    read.keep(1, 'entity', { tag: ` ${PERSON}` }, cut, sets(SUMMARY));
    const SUMMARY_0 = { step: 0, tool: 'entity', why: 'cut', call: { tag: PERSON } };
    assert.deepEqual(wholeOf(read, { text: `Paid ${FEE(3)}.`, rows: [] }).partialReads, [SUMMARY_0]);
    const whole = ledger([{ tag: PERSON, summary: { ...cut, places_total: 1 }, set: SUMMARY }]);
    assert.deepEqual(wholeOf(whole, { text: `Paid ${FEE(3)}.`, rows: [] }), { complete: true, partialReads: [] });
    const refused = ledger([{ tag: PERSON, summary: { error: `no such tag; it paid ${FEE(3)}` }, set: null }]);
    assert.deepEqual(wholeOf(refused, { text: `Paid ${FEE(3)}.`, rows: [] }), { complete: false, partialReads: [] }, 'a refused summary reads nothing');
});

// @lesson -- a handle rests on its computation: whole where it took lines of tables; else where each value its call names stands in a
// whole read, and through each earlier handle it names; the question's own value rests on no read; a value shown by a partial read names it.
test('@lesson a handle rests on what its computation read: its lines, the reads its values stood in, its earlier handles; the question\'s own value on no read', () => {
    const H = (n: number) => `[RESULT_aa00bb11cc22dd33_${n}]`;
    const sealed = (n: number) => ({ result: H(n), kind: 'number', of: 2, note: 'cite its handle' });
    const onLines = ledger();
    onLines.keep(1, 'private', { op: 'sum', rows: { doc: DOC, value: 'Fee' } }, { ...sealed(1), lines: { rows: { lines_taken: 2 } } },
        sets(null, { rows: { read: 'lines', conditions: { documentIds: [DOC], value: { names: ['Fee'] } } } }));
    assert.deepEqual(wholeOf(onLines, { text: `The fees come to ${H(1)}.`, rows: [] }), { complete: true, partialReads: [] });
    const onValues = ledger();
    onValues.keep(1, 'records', call(fees), page1, FEES);
    onValues.keep(2, 'private', { op: 'sum', values: [FEE(1), FEE(2)] }, sealed(1), sets(null));
    assert.deepEqual(wholeOf(onValues, { text: `They come to ${H(1)}.`, rows: [] }), { complete: false, partialReads: [FEES_READ] }, 'values of a set read in part');
    onValues.keep(3, 'records', { ...call(fees), cursor: ['space-a', 'r2'] }, page2, FEES);
    assert.deepEqual(wholeOf(onValues, { text: `They come to ${H(1)}.`, rows: [] }), { complete: true, partialReads: [] }, 'the set read on');
    // Through an earlier handle: the comparison of the sum with the question's own value rests on what the sum read.
    onValues.keep(4, 'private', { op: 'compare', a: H(1), cmp: 'gt', b: OWN }, { ...sealed(2), kind: 'boolean' }, sets(null));
    assert.deepEqual(wholeOf(onValues, { text: `Whether more: ${H(2)}.`, rows: [] }), { complete: true, partialReads: [] });
    const own = ledger();
    own.keep(1, 'private', { op: 'compare', a: OWN, cmp: 'gt', b: '100' }, { ...sealed(1), kind: 'boolean' }, sets(null));
    assert.deepEqual(wholeOf(own, { text: `Whether more: ${H(1)}.`, rows: [] }), { complete: false, partialReads: [] }, 'the question\'s own value: no read');
    // A value only the first search showed: the first search named.
    const first = ledger();
    first.keep(1, 'private', { op: 'abs', values: [FEE(9)] }, sealed(1), sets(null));
    assert.deepEqual(wholeOf(first, { text: `${H(1)}.`, rows: [] }), { complete: false, partialReads: [SEARCH_0] });
});

// @lesson -- red with a set named by the earliest of the reads an answer rests on (reads.ts, restOf): an answer resting on a row its second
// page alone showed names that page's step. A partial set is named once, by its first read, its step and its call, whichever page showed the
// row; reads that are not of the memory -- a refusal, a computation on plain numbers alone -- are no reads.
test('@lesson a partial set is named once, by its first read, whichever of its pages showed the row; a refusal and a computation on plain numbers alone are no reads', () => {
    const read = ledger();
    read.keep(1, 'records', call(fees), page1, FEES);
    read.keep(2, 'private', { op: 'sum', values: [1, 2] }, { value: 3, public: true }, sets(null));
    read.keep(3, 'records', call(fees), { error: 'unknown filter' }, sets(null));
    read.keep(4, 'records', call(fees), page1, FEES);
    assert.equal(read.reads, 2);
    assert.deepEqual(wholeOf(read, { text: 'Two fees.', rows: [R1] }).partialReads, [FEES_READ]);
    const later = ledger();
    later.keep(1, 'records', call(fees), page1, FEES);
    later.keep(2, 'records', { ...call(fees), cursor: ['space-a', 'r2'] }, { ...page2, complete: false, next_cursor: ['space-a', 'r3'] }, FEES);
    assert.deepEqual(wholeOf(later, { text: 'A third fee.', rows: [R3] }).partialReads, [FEES_READ], 'a row of the second page alone');
});

// @lesson -- red with a unit's row read as a record's (reads.ts, shownBy): a records reply's row is a unit's, which names its records by its
// front's values, its occurrence and the newest of each list behind it; a unit's row given in parts names them once its parts are joined.
test('@lesson a unit\'s row shows the records it names, its front\'s, its occurrence\'s and each list\'s newest; in parts, once joined', () => {
    const at = (memoryId: string) => ({ kind: 'record', clusterId: 'space-a', memoryId });
    const row = { unit: { berth: 'one' }, front: { status: [{ value: 'closed', day: '2040-03-05', day_is: 'stated', said_by: [{ id: ['space-a', 'r2'] }] }] },
        occurrence: { status: 'held', day: null, count: [1, 1], said_by: [{ id: ['space-a', 'r3'] }] }, sources: 2, next_change: null,
        earlier: { count: 4, newest: [['space-a', 'r1'], ['space-a', 'r0']] } };
    assert.deepEqual(shownBy({ type: 'survey_item', returned: 1, complete: true, day: '2040-03-10', rows: [row] }), [at('r2'), at('r3'), at('r1'), at('r0')]);
    const text = JSON.stringify(row);
    const piece = (from: number, to: number) => ({ type: 'survey_item', returned: 0, complete: to === text.length, day: '2040-03-10', rows: [],
        part: { row: [`typ_${'0a'.repeat(12)}`, 'f'.repeat(32), 3], from, characters: text.length, text: text.slice(from, to) } });
    const parts = new RowParts();
    assert.deepEqual(shownBy(piece(0, 20), parts), [], 'a first part shows none');
    assert.deepEqual(shownBy(piece(20, text.length), parts), [at('r2'), at('r3'), at('r1'), at('r0')], 'its last part, its records');
});

// @lesson -- red with a row given in parts, or a page's table line, left out of the rows a reply shows (reads.ts, shownBy): a row read
// whole in parts stands only in a partial read. A row given in parts is shown by the reply that holds its last part, as its list writes it
// -- a record, a table's line, an identity's passage, a page's passage --; a page shows the lines of its tables, each by its number, a
// table given in parts too once its parts are joined; an identity's list read on from its cursor is whole.
test('@lesson a row given in parts is shown by its last part, a page shows its tables\' lines, an identity\'s list and a page read on are whole', () => {
    const part = (from: number, text: string, characters: number, more: boolean) => ({ type: 'fee', total: 1, returned: 0, complete: !more,
        ...(more ? { next_cursor: ['space-a', 'r5', from + text.length, '0123456789abcdef'] } : {}), rows: [], part: { row: ['space-a', 'r5'], from, characters, text } });
    const R5 = { spaceId: 'space-a', recordId: 'r5' };
    const parts = ledger();
    const ALL_FEES = records({ typeName: 'fee' });
    parts.keep(1, 'records', { type: 'fee' }, part(0, '{"id":', 12, true), ALL_FEES);
    assert.deepEqual(shownBy(part(0, '{"id":', 12, true)), [], 'a first part shows no row');
    parts.keep(2, 'records', { type: 'fee', cursor: ['space-a', 'r5', 6, '0123456789abcdef'] }, part(6, '["a"]}', 12, false), ALL_FEES);
    assert.deepEqual(wholeOf(parts, { text: 'A fee.', rows: [R5] }), { complete: true, partialReads: [] }, 'a row read whole in parts');
    const table = { document: DOC, page: 2, last_page: 2, complete: true, passages: [{ passage: 4, table: 1, lines: ['2: Lot 7 | 10', '3: Lot 8 | 12'] }] };
    const page = ledger();
    page.keep(1, 'records', { type: 'table_line', where: { doc: DOC } }, { type: 'table_line', total: 9, returned: 1, complete: false, next_cursor: [DOC, 1, 3],
        rows: [{ document: DOC, table: 1, line: 3, cells: ['Lot 8', '12'] }] }, sets({ read: 'table_line', conditions: { documentIds: [DOC] } }));
    page.keep(2, 'read', { doc: DOC, page: 2 }, table, pageOf(DOC, 2));
    assert.deepEqual(wholeOf(page, { text: 'Lot 8.', rows: [{ documentId: DOC, table: 1, line: 3 }] }), { complete: true, partialReads: [] }, 'a line its page shows whole');
    const list = (cursor: boolean) => ({ tag: PERSON, list: 'records', total: 30, returned: 25, complete: cursor, ...(cursor ? {} : { next_cursor: ['space-a', 'r25'] }),
        records: [{ id: ['space-a', cursor ? 'r26' : 'r1'] }] });
    const identity = ledger();
    const RECORDS_OF = sets({ read: 'entity', conditions: { tag: PERSON, list: 'records' } });
    identity.keep(1, 'entity', { tag: PERSON, list: 'records' }, list(false), RECORDS_OF);
    assert.equal(wholeOf(identity, { text: 'Records.', rows: [R1] }).complete, false, 'an identity\'s first page');
    identity.keep(2, 'entity', { tag: PERSON, list: 'records', cursor: ['space-a', 'r25'] }, list(true), RECORDS_OF);
    assert.equal(wholeOf(identity, { text: 'Records.', rows: [R1] }).complete, true, 'read on to its end');
    const passage = (from: number, more: boolean) => ({ document: DOC, page: 2, last_page: 2, complete: !more, ...(more ? { next_cursor: [4, 19, '0123456789abcdef'] } : {}),
        passages: [], part: { row: [4], from, characters: 24, text: more ? '{"passage":4,"text"' : ':"x"}' } });
    const byPassage = ledger();
    byPassage.keep(1, 'read', { doc: DOC, passage: 4 }, passage(0, true), pageOf(DOC, 2));
    byPassage.keep(2, 'read', { doc: DOC, page: 2, cursor: [4, 19, '0123456789abcdef'] }, passage(19, false), pageOf(DOC, 2));
    assert.deepEqual(wholeOf(byPassage, { text: 'The slipway.', rows: [{ documentId: DOC, ordinal: 4 }] }), { complete: true, partialReads: [] }, 'a page read by its passage, then by its number');
    // A table's line and an identity's passage given in parts: each shown by its last part alone.
    const linePart = (from: number, text: string, last: boolean) => ({ type: 'table_line', total: 1, returned: 0, complete: last, rows: [],
        part: { row: [DOC, 1, 9], from, characters: 10, text } });
    assert.deepEqual([shownBy(linePart(0, '{"cells":', false)), shownBy(linePart(9, '}', true))], [[], [{ kind: 'line', documentId: DOC, tableNo: 1, lineNo: 9 }]]);
    const passagePart = (from: number, text: string, last: boolean) => ({ tag: PERSON, list: 'passages', total: 1, returned: 0, complete: last, passages: [],
        part: { row: [DOC, 6], from, characters: 10, text } });
    assert.deepEqual([shownBy(passagePart(0, '{"text":', false)), shownBy(passagePart(8, '1}', true))], [[], [{ kind: 'passage', documentId: DOC, ordinal: 6 }]]);
    // A page whose table comes in parts shows its lines once its parts are joined, through the ledger and through the rows an agent keeps.
    const tableRow = JSON.stringify({ passage: 4, table: 1, lines: ['2: Lot 7 | 10', '3: Lot 8 | 12'] });
    const tablePart = (from: number, to: number) => ({ document: DOC, page: 2, last_page: 2, complete: to === tableRow.length, passages: [],
        ...(to === tableRow.length ? {} : { next_cursor: [4, to, '0123456789abcdef'] }), part: { row: [4], from, characters: tableRow.length, text: tableRow.slice(from, to) } });
    const L3 = { documentId: DOC, table: 1, line: 3 };
    const joined = ledger();
    joined.keep(1, 'read', { doc: DOC, page: 2 }, tablePart(0, 20), pageOf(DOC, 2));
    joined.keep(2, 'read', { doc: DOC, page: 2, cursor: [4, 20, '0123456789abcdef'] }, tablePart(20, tableRow.length), pageOf(DOC, 2));
    assert.deepEqual(wholeOf(joined, { text: 'Lot 8.', rows: [L3] }), { complete: true, partialReads: [] }, 'a line of a table given in parts');
    const kept = new ShownRows();
    keepShown(tablePart(0, 20), kept);
    keepShown(tablePart(20, tableRow.length), kept);
    assert.equal(kept.has({ kind: 'line', documentId: DOC, tableNo: 1, lineNo: 3 }), true, 'kept for the answer');
    assert.deepEqual(shownBy(tablePart(20, tableRow.length)), [{ kind: 'passage', documentId: DOC, ordinal: 4 }], 'unjoined: the passage alone');
});

// @lesson -- red with a unit stated twice kept by the computation alone (reads.ts): the answer that rests on it says nothing of its values.
// The answer gives each unit stated twice of a computation it rests on -- through its handle, its step in clear or a line the notice named
// --, each value as its line writes it and its document's day, and how many units the computations count where more than they show, each
// set of lines once; none of a computation it does not rest on. The units' lines are rows an answer may cite, never a search's.
test('@lesson an answer gives each unit stated twice of a computation it rests on, through its handle, its step or a named line, with the units counted; none of another computation', () => {
    const line = (document: string, value: string, day: string | null) => ({ document, table: 1, line: 2, value, day });
    const TWICE = { unit: 'Lot 7', values: [line('doc_b', FEE(2), '2026-01-15'), line('doc_a', FEE(1), null)] };
    const stated = { unit: 'Lot 7', values: [{ documentId: 'doc_b', table: 1, line: 2, value: FEE(2), day: '2026-01-15' },
        { documentId: 'doc_a', table: 1, line: 2, value: FEE(1), day: null }] };
    const H = '[RESULT_aa00bb11cc22dd33_1]';
    const summed = { result: H, kind: 'number', of: 2, lines: { rows: { lines_taken: 2, units_stated_twice: [TWICE] } }, note: 'cite its handle' };
    const sum = { op: 'sum', rows: { doc: ['doc_a', 'doc_b'], value: 'Fee', distinct: 'Lot' } };
    /** The lines `sum` reads, as its place hands them to the store. */
    const SUM_LINES: ReadSet = { read: 'lines', conditions: { documentIds: ['doc_a', 'doc_b'], value: { names: ['Fee'] }, unit: { names: ['Lot'] } } };
    const through = ledger();
    through.keep(1, 'private', sum, summed, sets(null, { rows: SUM_LINES }));
    assert.deepEqual(through.restOf({ text: `The fees come to ${H}.`, rows: [] }), { complete: true, partialReads: [], unitsStatedTwice: [stated], point: false }, 'through its handle');
    through.keep(2, 'records', call(fees), page2, FEES);
    assert.deepEqual(through.restOf({ text: 'One fee.', rows: [R3] }).unitsStatedTwice, [], 'an answer resting elsewhere');
    // A computation in clear, cited by its step; an answer citing another read alone gives none of its units.
    const clear = wholeFees();
    clear.keep(2, 'private', { op: 'sum', rows: { doc: DOC, value: 'Qty', distinct: 'Lot' } }, { value: 12, public: true, lines: { rows: { lines_taken: 2, units_stated_twice: [TWICE] } } },
        sets(null, { rows: { read: 'lines', conditions: { documentIds: [DOC], value: { names: ['Qty'] }, unit: { names: ['Lot'] } } } }));
    assert.deepEqual(clear.restOf({ text: 'The lots come to 12.', rows: [R7, { step: 2 }] }).unitsStatedTwice, [stated], 'in clear, cited');
    assert.deepEqual(clear.restOf({ text: 'One fee.', rows: [R7] }).unitsStatedTwice, [], 'in clear, not cited');
    // The unit's lines are rows an answer may cite, resting on the computation that named them.
    const L = { documentId: 'doc_a', table: 1, line: 2 };
    assert.deepEqual(wholeOf(through, { text: 'Lot 7 was paid twice.', rows: [L] }), { complete: true, partialReads: [] }, 'a line the notice named');
    assert.deepEqual(namedBy(summed), [{ kind: 'line', documentId: 'doc_b', tableNo: 1, lineNo: 2 }, { kind: 'line', documentId: 'doc_a', tableNo: 1, lineNo: 2 }]);
    const kept = new ShownRows();
    keepShown(summed, kept);
    assert.deepEqual([kept.has({ kind: 'line', ...{ documentId: 'doc_a', tableNo: 1, lineNo: 2 } }), kept.rows], [true, []], 'citable, no search\'s source');
    // Past the units a computation's reply shows: how many they count, each set of lines read once.
    const many = ledger();
    const counted = { ...summed, lines: { rows: { lines_taken: 9, units_stated_twice: [TWICE], units_stated_twice_total: 7 } } };
    many.keep(1, 'private', sum, counted, sets(null, { rows: SUM_LINES }));
    const H2 = '[RESULT_aa00bb11cc22dd33_2]';
    many.keep(2, 'private', { op: 'abs', values: [H] }, { result: H2, kind: 'number', of: 1, note: 'cite its handle' }, sets(null));
    const total = many.restOf({ text: `${H} and ${H2}.`, rows: [] });
    assert.deepEqual([total.unitsStatedTwice.length, total.unitsStatedTwiceTotal], [1, 7]);
    assert.equal(many.restOf({ text: `${H}, ${FEE(2)} of it.`, rows: [] }).unitsStatedTwiceTotal, 7, 'a computation reached through its handle and a value its read showed, counted once');
    assert.equal(through.restOf({ text: `${H}.`, rows: [] }).unitsStatedTwiceTotal, undefined, 'none past those shown');
    // Two computations of the same lines, as their places handed them to the store the labels aside, and a match of those lines with
    // themselves: counted once; other lines, apart; a place no set was told of, apart from every other.
    const lines = { doc: ['doc_a', 'doc_b'], value: 'Fee', distinct: 'Lot' };
    const reply = (n: number) => ({ result: `[RESULT_aa00bb11cc22dd33_${n}]`, kind: 'number', of: 9, lines: { rows: { lines_taken: 9, units_stated_twice: [TWICE], units_stated_twice_total: 7 } }, note: 'x' });
    const same = ledger();
    same.keep(1, 'private', { op: 'sum', rows: lines }, reply(1), sets(null, { rows: SUM_LINES }));
    same.keep(2, 'private', { op: 'max', rows: { ...lines, value: ' fee', label: 'Lot', doc: ['doc_b', 'doc_a'] } }, reply(2), sets(null, {
        rows: { read: 'lines', conditions: { documentIds: ['doc_b', 'doc_a'], value: { names: [' fee'] }, unit: { names: ['Lot'] }, labels: [{ names: ['Lot'] }] } },
    }));
    assert.equal(same.restOf({ text: '[RESULT_aa00bb11cc22dd33_1] and [RESULT_aa00bb11cc22dd33_2].', rows: [] }).unitsStatedTwiceTotal, 7, 'the same lines twice');
    const match = ledger();
    match.keep(1, 'private', { op: 'match', left: lines, right: lines }, { ...reply(1), lines: { left: reply(1).lines.rows, right: reply(1).lines.rows } },
        sets(null, { left: SUM_LINES, right: SUM_LINES }));
    assert.equal(match.restOf({ text: '[RESULT_aa00bb11cc22dd33_1].', rows: [] }).unitsStatedTwiceTotal, 7, 'a match of the same lines');
    const apart = ledger();
    apart.keep(1, 'private', { op: 'sum', rows: lines }, reply(1), sets(null, { rows: SUM_LINES }));
    apart.keep(2, 'private', { op: 'sum', rows: { ...lines, doc: ['doc_a', 'doc_b', 'doc_c'] } }, reply(2),
        sets(null, { rows: { read: 'lines', conditions: { ...SUM_LINES.conditions, documentIds: ['doc_a', 'doc_b', 'doc_c'] } } }));
    assert.equal(apart.restOf({ text: '[RESULT_aa00bb11cc22dd33_1] and [RESULT_aa00bb11cc22dd33_2].', rows: [] }).unitsStatedTwiceTotal, 13, 'other lines: each counted');
    const untold = ledger();
    untold.keep(1, 'private', { op: 'sum', rows: lines }, reply(1), sets(null));
    untold.keep(2, 'private', { op: 'sum', rows: lines }, reply(2), sets(null));
    assert.equal(untold.restOf({ text: '[RESULT_aa00bb11cc22dd33_1] and [RESULT_aa00bb11cc22dd33_2].', rows: [] }).unitsStatedTwiceTotal, 13, 'no set told: each counted');
    // Two cell conditions on one column a place handed the store are two, never the last: another set of lines from the one written alone.
    const cells = (texts: Array<[string, string[]]>): ReadSets => sets(null, { rows: { read: 'lines', conditions: { ...SUM_LINES.conditions,
        cells: texts.map(([column, list]) => ({ column, texts: list })) } } });
    const collided = ledger();
    collided.keep(1, 'private', { op: 'sum', rows: { ...lines, cell: { Lot: ['7', '8'] } } }, reply(1), cells([['Lot', ['7', '8']]]));
    collided.keep(2, 'private', { op: 'sum', rows: { ...lines, cell: { Lot: '7', ' lot ': ['7', '8'] } } }, reply(2), cells([['Lot', ['7']], [' lot ', ['7', '8']]]));
    assert.equal(collided.restOf({ text: '[RESULT_aa00bb11cc22dd33_1] and [RESULT_aa00bb11cc22dd33_2].', rows: [] }).unitsStatedTwiceTotal, 13, 'two conditions on one column');
    assert.deepEqual(shownBy(summed), [], 'the units\' lines are no rows a reply shows');
});

test('shownBy: a search\'s passages and their briefs, records, a table\'s lines, a page\'s and an identity\'s passages, a graph\'s records; a refusal none', () => {
    assert.deepEqual(shownBy({ rows: [{ documentId: DOC, ordinal: 2, brief: { title: 'x' } }, { documentId: DOC, ordinal: 3, brief: null }] }),
        [{ kind: 'passage', documentId: DOC, ordinal: 2 }, { kind: 'brief', documentId: DOC }, { kind: 'passage', documentId: DOC, ordinal: 3 }]);
    assert.deepEqual(shownBy({ type: 'table_line', rows: [{ document: DOC, table: 1, line: 4 }] }), [{ kind: 'line', documentId: DOC, tableNo: 1, lineNo: 4 }]);
    assert.deepEqual(shownBy({ type: 'fee', rows: [{ id: ['s', 'r'] }] }), [{ kind: 'record', clusterId: 's', memoryId: 'r' }]);
    assert.deepEqual(shownBy({ tag: PERSON, list: 'passages', passages: [{ document: DOC, passage: 5 }] }), [{ kind: 'passage', documentId: DOC, ordinal: 5 }]);
    assert.deepEqual(shownBy({ hops: [{ shown: [{ record: ['s', 'g'] }] }] }), [{ kind: 'record', clusterId: 's', memoryId: 'g' }]);
    assert.deepEqual(shownBy({ error: 'no', rows: [{ id: ['s', 'r'] }] }), []);
});

// @lesson -- red with what holds now, or what says that a value ended, as a record's mark names it to the model, left out of what the record's showing
// rests on (reads.ts, marksOf), or the first of the rows its reply shows (shownWith): the record that states it no source of the next completion, and
// neither a source of the answer, which outlives it.
test('@lesson a record whose mark says what of it no longer holds rests on each record and document that states what holds now, each a row its reply shows, and on each that says a value ended: in record_search, an identity\'s list and a graph', () => {
    const [LATER, ENDING, REPLACING] = ['doc_0a1b2c3d4e5f60718293a4b5c6d7e8f9', 'doc_1b2c3d4e5f60718293a4b5c6d7e8f90a', 'doc_2c3d4e5f60718293a4b5c6d7e8f90a1b'];
    const mark = { standing: 'front', no_longer_holds: [{ field: 'office', value: 'room 4', now: [{ value: 'room 9', document: LATER, record: ['s', 'now'], day: '2026-11-05', writer: 'person' }] },
        { field: 'floor', value: '1', ended: '2026-11-07', last_day: '2026-11-06', proved_by: [{ document: ENDING, record: ['s', 'end'] }, { document: REPLACING }] }] };
    const [older, holds, end] = ['old', 'now', 'end'].map((memoryId) => ({ kind: 'record', clusterId: 's', memoryId }));
    const expected = [{ row: older, support: [holds, end], documents: [[LATER, null], [ENDING, null], [REPLACING, null]] }, { row: holds, support: [], documents: [] }];
    for (const reply of [{ best: 12, records: [{ id: ['s', 'old'], ...mark }] }, { tag: PERSON, list: 'records', records: [{ id: ['s', 'old'], ...mark }] },
        { hops: [{ shown: [{ record: ['s', 'old'], ...mark }] }] }]) assert.deepEqual(shownWith(reply), expected, JSON.stringify(Object.keys(reply)));
});
