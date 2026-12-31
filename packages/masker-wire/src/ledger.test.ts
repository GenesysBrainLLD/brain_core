// The read ledger's rule as both sides run it (ledger.ts): a row an answer cites is the exact row a reply showed, never a tuple of numbers
// read apart; one document's entry of the first context's list is a point, several its set; the documents of that list an answer rests on
// or names; a released answer's completeness asked again of every tag its prompt showed only narrows; a released answer comes to an answer
// of the memory, beyond it, or none, by its rows and handles alone; and its candidates are every row, partial read, unit and handle.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnswerRestingRow } from './answer.ts';
import {
    CATALOG_SET, CONTEXT_DOCUMENTS, CONTEXT_VERSIONS, LISTED_SET, candidatesOf, isLedgerSummary, listedIn, memoryReads, releasedAnswer, restOf, restOfReleased, restingRows, shownKey, type LedgerRead, type ShownRow,
    type LedgerSummary,
} from './ledger.ts';

const DOC_A = `doc_${'a'.repeat(32)}`;
const DOC_B = `doc_${'b'.repeat(32)}`;
const AMOUNT = '[AMOUNT_0123456789abcdef_1]';
const ADDRESS = '[ADDRESS_0123456789abcdef_2]';
const HANDLE = '[RESULT_0123456789abcdef_1]';
const NONE = { units: [], more: [] } as const;

/** A read of the rule's shape: whole or not, the rows it showed by their keys, the values it held. */
const read = (over: Partial<LedgerRead> & Pick<LedgerRead, 'step' | 'set'>): LedgerRead => ({
    tool: 'records', why: 'not_complete', whole: false, rows: [], values: [], twice: NONE, inClear: false, ...over,
});

const PASSAGE_A1 = { kind: 'passage', documentId: DOC_A, ordinal: 1 } as const;
const LINE_A_1_2 = { kind: 'line', documentId: DOC_A, tableNo: 1, lineNo: 2 } as const;
const LINE_B_3_4 = { kind: 'line', documentId: DOC_B, tableNo: 3, lineNo: 4 } as const;

/** The first search's row, a whole list of records holding the amount, a partial one holding the address, two lines of two tables. */
const SUMMARY: LedgerSummary = {
    reads: [
        read({ step: 0, tool: 'search', set: '#0', why: 'ranked', rows: [shownKey(PASSAGE_A1)], values: [] }),
        read({ step: 1, set: 'records amount', whole: true, rows: [shownKey(LINE_A_1_2)], values: [AMOUNT] }),
        read({ step: 2, set: 'records address', rows: [shownKey(LINE_B_3_4)], values: [ADDRESS], call: { type: 'payment' } }),
    ],
    computations: [{ handle: HANDLE, lines: true, values: [], handles: [], twice: NONE }],
    first: [{ documentId: DOC_A, ordinal: 1 }],
    shown: [PASSAGE_A1, LINE_A_1_2, LINE_B_3_4, { kind: 'brief', documentId: DOC_A }],
};

// @lesson -- red with a row read from its numbers apart (ledger.ts, restingRows): a document, a table and a line each some row's, of no row
// shown together, cite a row no reply showed, as the rows of a prompt's prose read number by number did.
test('@lesson a row an answer cites is the exact row a reply showed or the first search\'s by its number: a document, a table and a line each shown but never together is no row; a step only where it answered in clear', () => {
    assert.deepEqual(restingRows(SUMMARY, [1, { document: DOC_A, table: 1, line: 2 }, { document: DOC_B, table: 3, line: 4 }]),
        [{ documentId: DOC_A, ordinal: 1 }, { documentId: DOC_A, table: 1, line: 2 }, { documentId: DOC_B, table: 3, line: 4 }], 'the control: each row shown');
    assert.deepEqual(restingRows(SUMMARY, [{ document: DOC_A, table: 3, line: 4 }, { document: DOC_B, table: 1, line: 2 }, { document: DOC_A, table: 1, line: 4 }]), [],
        'a document, a table and a line each shown, of no row shown together');
    assert.deepEqual(restingRows(SUMMARY, [2, 0, { document: DOC_B, passage: 1 }, { step: 1 }, { space: 'space-TEST', record: 'rec-TEST' }]), [], 'no row of these');
    const inClear: LedgerSummary = { ...SUMMARY, reads: [...SUMMARY.reads, read({ step: 3, tool: 'private', set: '#3', why: 'cut', whole: true, inClear: true })] };
    assert.deepEqual(restingRows(inClear, [{ step: 3 }, { step: 3 }, 1, 1]), [{ step: 3 }, { documentId: DOC_A, ordinal: 1 }], 'each once, in the order first cited');
});

// @lesson -- red with a version of the catalog cited read as no row, or as one whatever was listed (ledger.ts, restingRowsOf, restingKey), its
// row refused in a summary (isLedgerSummary) or no candidate of a release (candidatesOf): an answer on the catalog rests on nothing, or on a version
// its first context never listed.
test('@lesson a version of the catalog an answer cites by its type\'s id and number is a row where the first context listed it, resting on that whole read; one it never listed, or of another number, no row; a summary holds it, and a release may rest on it', () => {
    const TYPE = `typ_${'a'.repeat(24)}`;
    const VERSION = { kind: 'type', typeId: TYPE, version: 1 } as const;
    const listed: LedgerSummary = { ...SUMMARY, reads: [...SUMMARY.reads, read({ step: 0, set: CATALOG_SET, why: 'cut', whole: true, rows: [shownKey(VERSION)] })], shown: [...SUMMARY.shown, VERSION] };
    assert.deepEqual(restingRows(listed, [{ type: TYPE, version: 1 }, { type: TYPE, version: 2 }, { type: `typ_${'b'.repeat(24)}`, version: 1 }, { type: TYPE, version: 1 }]),
        [{ typeId: TYPE, version: 1 }], 'the version listed, once; another number and another type none');
    assert.deepEqual(restOf(listed, { text: 'TEST The catalog lists it.', rows: [{ typeId: TYPE, version: 1 }] }),
        { complete: true, partialReads: [], unitsStatedTwice: [], point: false }, 'resting on the catalog, read whole');
    assert.equal(isLedgerSummary(listed), true, 'a summary holding a version');
    for (const [what, row] of [['a version 0', { ...VERSION, version: 0 }], ['a member more', { ...VERSION, typeName: 'survey_item' }], ['no id', { kind: 'type', version: 1 }],
        ['an id of no text', { ...VERSION, typeId: 7 }], ['a version of no whole number', { ...VERSION, version: 1.5 }]] as const) {
        assert.equal(isLedgerSummary({ ...listed, shown: [row] }), false, what);
    }
    assert.deepEqual(candidatesOf(listed, []).restsOn.filter((row) => 'typeId' in row), [{ typeId: TYPE, version: 1 }], 'a release\'s candidate');
});

// @lesson -- red with a document cited by its id read as no row, or as one whatever was shown (ledger.ts, restingRowsOf, restingKey): an answer
// resting on a title its agent's first context listed holds up on nothing, or one citing a document no reply showed holds up.
test('@lesson a document an answer cites by its id is a row where its brief was shown -- as a first context lists it, or a reply showed it -- and rests on the read that showed it; one none showed is no row', () => {
    const listed: LedgerSummary = {
        ...SUMMARY, reads: [read({ step: 0, tool: 'search', set: '#0', why: 'ranked', rows: [shownKey(PASSAGE_A1), shownKey({ kind: 'brief', documentId: DOC_A })] }), ...SUMMARY.reads.slice(1)],
    };
    assert.deepEqual(restingRows(listed, [{ document: DOC_A }, { document: DOC_B }, { document: DOC_A }]), [{ documentId: DOC_A }], 'its brief shown; another\'s not; each once');
    const resting = restOf(listed, { text: 'TEST: the timetable.', rows: [{ documentId: DOC_A }] });
    assert.deepEqual([resting.complete, resting.partialReads], [false, [{ step: 0, tool: 'search', why: 'ranked' }]], 'on step 0\'s read, which is never whole');
});

/** The first context's list as the core froze it, of two documents of more the reader may read: an entry each, its brief and its title's value. */
const DOC_C = `doc_${'c'.repeat(32)}`;
const FEE_A = '[AMOUNT_aaaaaaaaaaaaaaaa_1]';
const FEE_B = '[AMOUNT_bbbbbbbbbbbbbbbb_1]';
const entry = (documentId: string, values: readonly string[], whole = false, title?: string) => read({
    step: 0, set: LISTED_SET, why: 'cut', whole, rows: [shownKey({ kind: 'brief', documentId })], values: [...values], ...(title === undefined ? {} : { title }),
});
const LISTED: LedgerSummary = {
    reads: [read({ step: 0, tool: 'search', set: '#0', why: 'ranked', rows: [shownKey(PASSAGE_A1), shownKey({ kind: 'brief', documentId: DOC_C })], values: [FEE_B] }),
        read({ step: 1, set: 'page', whole: true, rows: [shownKey(PASSAGE_A1)], values: [] }), entry(DOC_A, [FEE_A]), entry(DOC_B, [FEE_B])],
    computations: [{ handle: HANDLE, lines: false, values: [FEE_A], handles: [], twice: NONE }],
    first: [{ documentId: DOC_A, ordinal: 1 }],
    shown: [PASSAGE_A1, { kind: 'brief', documentId: DOC_A }, { kind: 'brief', documentId: DOC_B }, { kind: 'brief', documentId: DOC_C }],
};
const LIST_CUT = { step: 0, tool: 'records', why: 'cut' };
const SEARCH_RANKED = { step: 0, tool: 'search', why: 'ranked' };

// @lesson -- red with the first context's list read as one set whatever an answer rests on of it, its entries counted for what a whole read
// showed, or its warning dropped for one entry (ledger.ts, restOf): an answer resting on one listed document's entry is sent back for nothing a
// tool could add, or taken complete though the list leaves documents out; or one resting on two is taken at once, the list's set unread.
test('@lesson of the first context\'s list where it holds a part of the documents, an answer resting on one document\'s entry -- its address, a value its title writes, a computation on that value -- is partial, the list named, its one partial read a point no read adds to; one resting on two entries rests on the list\'s set, a read to add; an entry counts where no whole read showed what the answer rests on of it', () => {
    const of = (text: string, rows: AnswerRestingRow[], summary = LISTED) => { const { complete, partialReads, point } = restOf(summary, { text, rows }); return { complete, partialReads, point }; };
    const point = { complete: false, partialReads: [LIST_CUT], point: true };
    const set = { complete: false, partialReads: [LIST_CUT], point: false };
    assert.deepEqual([of('TEST', [{ documentId: DOC_A }]), of(`TEST ${FEE_A}`, []), of(`TEST ${HANDLE}`, []), of(`TEST ${FEE_A}`, [{ documentId: DOC_A }])],
        [point, point, point, point], 'its address; its title\'s value; a computation on it; both');
    assert.deepEqual([of('TEST', [{ documentId: DOC_A }, { documentId: DOC_B }]), of(`TEST ${HANDLE}`, [{ documentId: DOC_B }])], [set, set],
        'two entries; an address and a computation on another\'s value: the list\'s set, named once');
    assert.deepEqual(of('TEST', [{ documentId: DOC_A, ordinal: 1 }, { documentId: DOC_A }]), point, 'a passage a whole read showed, and its document\'s entry');
    assert.deepEqual(of(`TEST ${FEE_B}`, [{ documentId: DOC_A }]), { complete: false, partialReads: [LIST_CUT, SEARCH_RANKED], point: false },
        'a value the first search shows and another\'s title writes: two entries, the list and the search named');
    const fees = { ...LISTED, reads: [...LISTED.reads, read({ step: 2, set: 'fees', whole: true, rows: [], values: [FEE_B] })] };
    assert.deepEqual(of(`TEST ${FEE_B}`, [{ documentId: DOC_A }], fees), point, 'that value a whole read showed: one entry');
    assert.deepEqual(of('TEST', [{ documentId: DOC_C }]), { complete: false, partialReads: [SEARCH_RANKED], point: false }, 'a brief no list holds: the search\'s');
    assert.deepEqual(of('TEST', [{ documentId: DOC_A }, { documentId: DOC_C }]), { complete: false, partialReads: [LIST_CUT, SEARCH_RANKED], point: false },
        'one entry, and a brief the search alone showed: each named, a read to add');
    const whole = { ...LISTED, reads: [entry(DOC_A, [FEE_A], true), entry(DOC_B, [FEE_B], true)] };
    assert.deepEqual([of('TEST', [{ documentId: DOC_A }], whole), of('TEST', [{ documentId: DOC_A }, { documentId: DOC_B }], whole)],
        [{ complete: true, partialReads: [], point: false }, { complete: true, partialReads: [], point: false }], 'the control: one entry, and two, of a whole list');
});

// @lesson -- red with the documents of the first context's list an answer names or rests on read as its rows alone, every one the list holds,
// or an id sought in one form alone, as written or folded (ledger.ts, listedIn, ID_AS_WRITTEN, ID_FOLDED): a listed document's id -- in
// another case or width, its `_` escaped as a markdown writer does, beside a superscript NFKC writes as a digit -- or its title's value in an
// answer leaves its sources short of it; or every listed document's deletion retires it.
test('@lesson the documents of the first context\'s list an answer rests on or names: by its address, a value its title writes, a computation on that value, its id written in its text in any case or width, its `_` escaped or not, beside any character that is no hex digit as written; each once, in the list\'s order; never a document no list holds, nor an id inside a longer run of letters or digits', () => {
    const named = (text: string, rows: AnswerRestingRow[] = []) => listedIn(LISTED, { text, rows });
    assert.deepEqual([named('TEST', [{ documentId: DOC_A }]), named(`TEST ${FEE_B}`), named(`TEST ${HANDLE}`), named(`TEST: the timetable is ${DOC_B}.`)],
        [[DOC_A], [DOC_B], [DOC_A], [DOC_B]], 'its address; a title\'s value; a computation on one; its id');
    assert.deepEqual(named(`TEST (${DOC_B}) and ${DOC_A}`, [{ documentId: DOC_A }]), [DOC_A, DOC_B], 'each once, in the list\'s order');
    const wide = [...DOC_B].map((c) => String.fromCodePoint(c.codePointAt(0)! + 0xfee0)).join('');
    assert.deepEqual([named(`TEST: the document ${DOC_B.toUpperCase()}.`), named(`TEST: the document ${DOC_B.replace('_', '\\_')}.`),
        named(`TEST: the document ${DOC_B.toUpperCase().replace('_', '\\_')}.`), named(`TEST: the document ${wide}.`)], [[DOC_B], [DOC_B], [DOC_B], [DOC_B]],
        'its id in capitals; its `_` escaped as markdown writes it; both; in full-width forms');
    // Its neighbours as the text writes them: a superscript, a circled or a full-width digit, an ordinal, a ligature are no hex digits of it.
    const beside = [`${DOC_B}\u00b9`, `\u00b2${DOC_B}`, `\ufb00${DOC_B}`, `${DOC_B}\u2460`, `${DOC_B}\uff11`, `${DOC_B}\u00aa`, `${DOC_B.toUpperCase()}\u00b2`,
        `${DOC_B.replace('_', '\\_')}\u2460`];
    assert.deepEqual(beside.map((id) => named(`TEST: the document ${id}.`)), beside.map(() => [DOC_B]), 'beside a character NFKC writes as a letter or a digit');
    assert.deepEqual([named('TEST', [{ documentId: DOC_C }]), named(`TEST ${DOC_C}`), named(`TEST ${DOC_A}0 ${DOC_A}f x${DOC_B} 9${DOC_A} _${DOC_B} ${DOC_A.slice(0, -1)}`),
        named('TEST', [{ documentId: DOC_A, ordinal: 1 }])], [[], [], [], []], 'a brief no list holds; an id inside a longer run; a passage of a listed document');
});

// @lesson -- red with a listed title's card read as no part of its value (ledger.ts, listedIn, partsIn): an answer that copies the card's tag
// a title writes, its last four digits in the masked text itself, while it rests on another row, keeps its sources short of that document.
test('@lesson a card\'s tag a listed title writes, its last four digits, names that document where an answer writes it, and every listed title that writes it; another card\'s none, a person\'s tag, an opaque id, none', () => {
    const titled = { ...LISTED, reads: [entry(DOC_A, [], false, 'Rota paid by [CARD_*1111]'), entry(DOC_B, [], false, 'Dues paid by [CARD_*1111]'),
        entry(DOC_C, [], false, 'Rota of [PERSON_aaaaaaaaaaaaaaaa], paid by [CARD_*2222]')] };
    const named = (text: string) => listedIn(titled, { text, rows: [] });
    assert.deepEqual([named('TEST: it was paid by [CARD_*1111].'), named('TEST: [PERSON_aaaaaaaaaaaaaaaa] keeps it.'), named('TEST: paid by [CARD_*3333].')],
        [[DOC_A, DOC_B], [], []], 'that card\'s two titles; a person\'s tag; another card');
});

// @lesson -- red with the first context's titles read in no answer's text (ledger.ts, listedIn), compared as written, folded short of the caseless
// match -- the lower map alone or the upper first, no NFKC before or after them, ignorables kept, CommonMark's escapes unread --, sought word
// by word or past its start, or masked where a release showed a name -- one alone of two shown --: an answer copying a listed title outlives
// that document's deletion; or one of no character ties all.
test('@lesson a listed document whose title an answer writes, each folded alike, is among those it names, whatever its script and wherever it stands: another case, an accent composed otherwise, ß, ẞ and SS, a Greek capital written composed or not, invisible characters, CommonMark\'s escapes, a sentence with no spaces, full-width or compatibility forms; in a release, its title as its model read it, every name in clear; a paraphrase, a language\'s own case, another apostrophe or spacing between scripts none, as declared; a one-word title in any word; a title of no character none', () => {
    const named = (title: string, text: string, shown: ReadonlyArray<{ readonly tag: string; readonly name: string }> = []) =>
        listedIn({ ...LISTED, reads: [entry(DOC_A, [], false, title), entry(DOC_B, [], false, 'Kiosk price list')] }, { text, rows: [] }, shown);
    const cases: ReadonlyArray<readonly [string, string, readonly string[], string]> = [
        ['Café Straße timetable', 'TEST: the CAFE\u0301 STRASSE TIMETABLE is open.', [DOC_A], 'another case, an accent composed otherwise, ß as SS'],
        ['Winter ferry timetable', 'WINTER FERRY TIMETABLE: the one asked for.', [DOC_A], 'at the very start of the answer'],
        ['Δρομολόγια πρωΐ', 'TEST: ΔΡΟΜΟΛΌΓΙΑ ΠΡΩ\u03aa\u0301.', [DOC_A], 'a Greek capital the case maps write decomposed, written composed'],
        ['Δρομολόγια πρωΐ', `TEST: ${'Δρομολόγια πρωΐ'.toUpperCase()}.`, [DOC_A], 'the title\'s own capitals'],
        ['Fer\u00adry rota', 'TEST: the ferry rota.', [DOC_A], 'a soft hyphen in the title'],
        ['Ferry rota', 'TEST: the fer\u00adry ro\u200bta, \u200fseen.', [DOC_A], 'a soft hyphen, a zero-width space and a direction mark in the answer'],
        ['برنامه\u200cی کشتی', 'TEST: برنامهی کشتی.', [DOC_A], 'a zero-width non-joiner in a Persian title'],
        ['Q3 *draft* timetable', 'TEST: the Q3 \\*DRAFT\\* TIMETABLE.', [DOC_A], 'CommonMark\'s escape of *'],
        ['[Draft] ferry rota', 'TEST: \\[Draft\\] ferry rota.', [DOC_A], 'and of brackets'],
        ['C# style guide', 'TEST: the C\\# style guide.', [DOC_A], 'and of #'],
        ['Fees | Q3 <draft> ~ v2', 'TEST: FEES \\| Q3 \\<DRAFT\\> \\~ V2.', [DOC_A], 'and of |, < and ~'],
        ['C:\\docs\\ferry', 'TEST: the file C:docsferry.', [], 'a backslash before a letter, no escape'],
        ...['[PERSON\\_aaaaaaaaaaaaaaaa]', '\\[ORGANIZATION\\_aaaaaaaaaaaaaaaa\\]', '[PERSON_AAAAAAAAAAAAAAAA]', '[LOCATION_aaaaaaaa\u200baaaaaaaa]'].map((tag) =>
            ['Rota of [PERSON_aaaaaaaaaaaaaaaa]', `TEST: the rota of ${tag}.`, [DOC_A], `a name's tag escaped, in capitals or cut by what is not seen: ${tag}`] as const),
        ['İzmir feribot tarifesi', 'TEST: İZMİR FERİBOT TARİFESİ.', [], 'Turkic capitals, the language\'s own I and İ: declared'],
        ["Mike's notes", 'TEST: Mike\u2019s notes.', [], 'a typographic apostrophe against a straight one: declared'],
        ['Ferry 时刻表 2026', 'TEST：Ferry时刻表2026已更新。', [], 'spacing between scripts: declared'],
        ['\u200b', 'TEST: the ferry rota of the quay.', [], 'a title of an invisible character alone'],
        ['Straße', 'TEST: DIE STRAẞE.', [DOC_A], 'the capital sharp s'],
        ['Λιμάνι και οδός', 'TEST: ΛΙΜΆΝΙ ΚΑΙ ΟΔΌΣ.', [DOC_A], 'a final sigma'],
        ['冬季渡轮时刻表', 'TEST：这份文件就是冬季渡轮时刻表，请查看。', [DOC_A], 'a script of no spaces, inside a longer sentence'],
        ['冬の時刻表', 'TEST：港で冬の時刻表を見た。', [DOC_A], 'and another'],
        ['ＦＥＲＲＹ\u3000ＲＯＴＡ', 'TEST: the ferry rota of the quay.', [DOC_A], 'full-width forms and an ideographic space'],
        ['Oﬃce hours', 'TEST: the office hours are posted.', [DOC_A], 'a ligature'],
        ['\u{1d405}\u{1d41e}\u{1d42b}\u{1d42b}\u{1d432} \u{1d42b}\u{1d428}\u{1d42d}\u{1d41a}', 'TEST: the FERRY ROTA.', [DOC_A], 'mathematical bold letters, no case map of their own'],
        ['Winter ferry timetable', 'TEST: the timetable of the ferries in winter.', [], 'a paraphrase: the declared residual'],
        ['Timetable', 'TEST: the bus timetable is late.', [DOC_A], 'a one-word title in any word that writes it: the cautious tie'],
        ['', 'TEST: the ferry rota of the quay.', [], 'an empty title'],
        ['\u3000', 'TEST: the ferry rota of the quay.', [], 'a title of one ideographic space, a space once folded'],
        ['\u3000 \u00a0', 'TEST: the ferry rota of the quay.', [], 'a title of white space alone'],
        ['Kiosk', 'TEST: the KIOSK PRICE LIST.', [DOC_A, DOC_B], 'each listed document its text writes, in the list\'s order'],
    ];
    for (const [title, text, expected, what] of cases) assert.deepEqual(named(title, text), expected, what);
    const rota = 'Ferry rota of [PERSON_aaaaaaaaaaaaaaaa]';
    const shown = [{ tag: '[PERSON_aaaaaaaaaaaaaaaa]', name: 'Isbeth Varnholm' }];
    assert.deepEqual([named(rota, 'TEST: the FERRY ROTA OF ISBETH VARNHOLM.', shown), named(rota, 'TEST: the FERRY ROTA OF ISBETH VARNHOLM.'),
        named(rota, 'TEST: the ferry rota of [PERSON_aaaaaaaaaaaaaaaa].')], [[DOC_A], [], [DOC_A]], 'in clear as a release showed it; as masked where none was shown');
    assert.deepEqual([named(rota, 'TEST: the ferry rota of [ORGANIZATION_aaaaaaaaaaaaaaaa].'), named(rota, 'TEST: the ferry rota of [PERSON_aaaaaaaaaaaaaaab].')], [[DOC_A], []], 'under another of the name\'s tags; another name');
    const two = 'Rota of [PERSON_aaaaaaaaaaaaaaaa] and [ORGANIZATION_bbbbbbbbbbbbbbbb]';
    const both = [...shown, { tag: '[ORGANIZATION_bbbbbbbbbbbbbbbb]', name: 'Halvercombe Lettings' }];
    assert.deepEqual(named(two, 'TEST: the ROTA OF ISBETH VARNHOLM AND HALVERCOMBE LETTINGS.', both), [DOC_A], 'two names shown, each in its tag\'s place');
});

// @lesson -- red with a summary of any number of reads of the first context's list (ledger.ts, isLedgerSummary): a core broken into lists
// more documents than that list may hold, and a release tells it as many back, beside its bit.
test('@lesson a summary holds at most CONTEXT_DOCUMENTS reads of the first context\'s list: as many read, one more none; reads of another set beside them uncounted', () => {
    const entries = (n: number) => Array.from({ length: n }, (_, i) => entry(`doc_${i.toString(16).padStart(32, '0')}`, []));
    const read = (n: number, beside: readonly LedgerRead[] = []) => isLedgerSummary({ ...SUMMARY, reads: [...entries(n), ...beside] });
    assert.deepEqual([read(CONTEXT_DOCUMENTS), read(CONTEXT_DOCUMENTS + 1), read(CONTEXT_DOCUMENTS, SUMMARY.reads)], [true, false, true]);
});

// @lesson -- red with a summary of any number of the catalog's versions (ledger.ts, isLedgerSummary): a core broken into lists more versions
// than the first context lists, and a release tells as many back.
test('@lesson a summary holds one read of the first context\'s catalog and at most CONTEXT_VERSIONS versions shown: as many, one more none, a second read none', () => {
    const versions = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'type', typeId: `typ_${i.toString(16).padStart(24, '0')}`, version: 1 }) as const);
    const catalog = (shown: readonly ShownRow[], reads = 1) => isLedgerSummary({
        ...SUMMARY, shown: [...SUMMARY.shown, ...shown],
        reads: [...SUMMARY.reads, ...Array.from({ length: reads }, () => read({ step: 0, set: CATALOG_SET, why: 'cut', whole: false, rows: shown.map(shownKey) }))],
    });
    assert.deepEqual([catalog(versions(CONTEXT_VERSIONS)), catalog(versions(CONTEXT_VERSIONS + 1)), catalog(versions(1), 2)], [true, false, false]);
    assert.equal(isLedgerSummary({ ...SUMMARY, shown: [...SUMMARY.shown, ...versions(CONTEXT_VERSIONS + 1)] }), false, 'versions shown past it, whatever the read');
    const past = read({ step: 0, set: CATALOG_SET, why: 'cut', whole: false, rows: versions(CONTEXT_VERSIONS + 1).map(shownKey) });
    assert.equal(isLedgerSummary({ ...SUMMARY, shown: [...SUMMARY.shown, ...versions(CONTEXT_VERSIONS)], reads: [...SUMMARY.reads, past] }), false, 'a read past it, whatever is shown');
});

// @lesson -- red with a released answer's completeness asked of its text alone (ledger.ts, restOfReleased): a value its prompt showed it,
// which only a partial read holds, leaves it complete -- a model shown a name writes it, and may write a value where a tag stood.
test('@lesson a released answer\'s completeness is asked of its text and of every tag its prompt showed, the second only narrowing: a value only a partial read holds names that read; one a whole read holds changes nothing', () => {
    const answer = { text: 'TEST: it was paid.', rows: [{ documentId: DOC_A, table: 1, line: 2 }] };
    assert.equal(restOf(SUMMARY, answer).complete, true, 'the control: of its text alone, on a whole read');
    const { point: _point, ...alone } = restOf(SUMMARY, answer);
    assert.deepEqual(restOfReleased(SUMMARY, answer, [AMOUNT]), alone, 'a tag a whole read holds');
    const narrowed = restOfReleased(SUMMARY, answer, [ADDRESS, AMOUNT]);
    assert.deepEqual([narrowed.complete, narrowed.partialReads], [false, [{ step: 2, tool: 'records', why: 'not_complete', call: { type: 'payment' } }]], 'narrowed, the read named');
});

// @lesson -- red with a released answer of the memory taken on its word (ledger.ts, releasedAnswer): one resting on nothing shown would read as
// the memory's, and a handle of another request as one of this. Red too with one that says its model does not know read as an answer: its
// release seals it where its request could read on, masked.
test('@lesson a released answer comes to the memory\'s where its rows or its handles that read the memory hold it up, else to none; to what its model knows as written, resting on nothing, its handles the request\'s; one that says its model does not know, or a text of no visible character, none', () => {
    const returned = new Set([HANDLE]);
    const memory = releasedAnswer(SUMMARY, { text: `TEST: ${HANDLE} in all.`, rows: [{ document: DOC_A, table: 1, line: 2 }], from: 'memory' }, [], returned);
    assert.deepEqual([memory?.from, memory?.complete, memory?.restsOn, memory?.handles], ['memory', true, [{ documentId: DOC_A, table: 1, line: 2 }], [HANDLE]]);
    assert.equal(releasedAnswer(SUMMARY, { text: 'TEST: it was paid.', rows: [{ document: DOC_A, table: 3, line: 4 }], from: 'memory' }, [], returned), null,
        'the memory\'s on no row shown');
    const beyond = releasedAnswer(SUMMARY, { text: `TEST: ${HANDLE} and [RESULT_fedcba9876543210_1].`, rows: [1], from: 'knowledge' }, [], returned);
    assert.deepEqual([beyond?.from, beyond?.restsOn, beyond?.handles, beyond?.complete], ['knowledge', [], [HANDLE], false]);
    assert.equal(releasedAnswer(SUMMARY, { text: ' ​\n', rows: [1], from: 'memory' }, [], returned), null);
    assert.equal(releasedAnswer(SUMMARY, { text: `TEST: I do not know what ${HANDLE} holds.`, rows: [1], from: 'unknown' }, [], returned), null, 'its model not knowing');
});

test('the candidates of a released answer: every row a reply showed but a brief, the first search\'s first, a step answered in clear; every set not read whole, by its first read; every unit; the handles given', () => {
    const twice = { units: [{ unit: 'TEST Lot 7', values: [{ documentId: DOC_A, table: 1, line: 2, value: null, day: null }, { documentId: DOC_B, table: 3, line: 4, value: null, day: '2026-01-15' }] }],
        more: [] };
    const summary: LedgerSummary = {
        ...SUMMARY,
        reads: [...SUMMARY.reads, read({ step: 3, set: 'records address', call: { type: 'payment', cursor: 'x' } }), read({ step: 4, tool: 'private', set: '#4', why: 'cut', whole: true, inClear: true, twice })],
    };
    assert.deepEqual(candidatesOf(summary, [HANDLE, HANDLE]), {
        restsOn: [{ documentId: DOC_A, ordinal: 1 }, { documentId: DOC_A, table: 1, line: 2 }, { documentId: DOC_B, table: 3, line: 4 }, { step: 4 }],
        partialReads: [{ step: 0, tool: 'search', why: 'ranked' }, { step: 2, tool: 'records', why: 'not_complete', call: { type: 'payment' } }],
        unitsStatedTwice: twice.units, handles: [HANDLE],
    });
});

// @lesson -- red with a count past those a set shows read as any number (ledger.ts, isLedgerSummary): each is held to the 32 bits a
// released answer's frame carries; their total, which the reader lets through, is caught where the masker seals (releaseCall.ts).
test('@lesson a summary is read with each count past those a set shows a whole number of 32 bits: past it, or below zero, no summary', () => {
    const counted = (more: number) => ({ ...SUMMARY, reads: [read({ step: 1, set: 'records amount', twice: { units: [], more: [['L', more]] } })] });
    assert.deepEqual([0, 0xffff_ffff, 0x1_0000_0000, -1, 1.5].map((more) => isLedgerSummary(counted(more))), [true, true, false, false, false]);
});

// @lesson -- red with a summary read loosely (ledger.ts, isLedgerSummary): a release's body that holds a row, a read, a unit or a
// computation of no form reaches the destination, the picks made of what no reply showed.
test('@lesson a summary is read exactly: each row of its kind\'s members, each read of a tool and a why of theirs, each unit of a unit\'s form, each computation by its handle; any member more, none', () => {
    assert.equal(isLedgerSummary(SUMMARY), true, 'the control');
    const twice = { units: [{ unit: 'TEST Lot 7', taken: { documentId: DOC_A, table: 1, line: 2, value: null }, others: [] }], more: [] };
    for (const [what, summary] of [
        ['a row of a member more', { ...SUMMARY, shown: [{ ...PASSAGE_A1, text: 'TEST' }] }],
        ['a line of no line\'s place', { ...SUMMARY, shown: [{ kind: 'line', documentId: DOC_A, tableNo: 1 }] }],
        ['a row of no kind\'s', { ...SUMMARY, shown: [{ kind: 'page', documentId: DOC_A }] }],
        ['a read of no tool\'s', { ...SUMMARY, reads: [{ ...SUMMARY.reads[0]!, tool: 'shell' }] }],
        ['a read of no why\'s', { ...SUMMARY, reads: [{ ...SUMMARY.reads[0]!, why: 'because' }] }],
        ['a read of a member more', { ...SUMMARY, reads: [{ ...SUMMARY.reads[0]!, cursor: 'x' }] }],
        ['a title on a read of no list', { ...SUMMARY, reads: [{ ...SUMMARY.reads[0]!, title: 'TEST' }] }],
        ['a title of no text', { ...SUMMARY, reads: [{ ...entry(DOC_A, []), title: 7 }] }],
        ['a unit of no other', { ...SUMMARY, reads: [{ ...SUMMARY.reads[0]!, twice }] }],
        ['a computation of no handle\'s form', { ...SUMMARY, computations: [{ ...SUMMARY.computations[0]!, handle: 'TEST' }] }],
        ['a computation of a member more', { ...SUMMARY, computations: [{ ...SUMMARY.computations[0]!, rows: [] }] }],
        ['a branch of a member more', { ...SUMMARY, computations: [{ ...SUMMARY.computations[0]!, branches: [{ values: [], handles: [], rows: [] }] }] }],
        ['a first row of a member more', { ...SUMMARY, first: [{ documentId: DOC_A, ordinal: 1, text: 'TEST' }] }],
        ['a units\' record of a member more', { ...SUMMARY, reads: [{ ...SUMMARY.reads[0]!, twice: { ...NONE, past: 1 } }] }],
        ['a read of no step', { ...SUMMARY, reads: [{ ...SUMMARY.reads[0]!, step: -1 }] }],
        ['a summary of a member more', { ...SUMMARY, steps: 3 }],
    ] as const) assert.equal(isLedgerSummary(summary), false, what);
    assert.equal(isLedgerSummary({ ...SUMMARY, reads: [...SUMMARY.reads, entry(DOC_A, [], false, 'TEST title')] }), true, 'the control: a title on a read of the list');
});

// @lesson -- red with a computation read the memory by the first read's values alone (ledger.ts, memoryReads): an amount a later read showed,
// which a computation computes with, holds nothing up.
test('@lesson a computation reads the memory by a value any read showed, a later one\'s as the first search\'s; by a value no read showed, or the question\'s own, none', () => {
    const later = '[AMOUNT_fedcba9876543210_3]';
    const summary: LedgerSummary = { ...SUMMARY, reads: [...SUMMARY.reads, read({ step: 3, set: 'records fee', rows: [], values: [later] })], computations: [
        { handle: '[RESULT_0123456789abcdef_2]', lines: false, values: [later], handles: [], twice: NONE },
        { handle: '[RESULT_0123456789abcdef_3]', lines: false, values: ['[AMOUNT_aaaaaaaaaaaaaaaa_9]'], handles: [], twice: NONE },
    ] };
    const reads = memoryReads(summary);
    assert.deepEqual([reads('[RESULT_0123456789abcdef_2]'), reads('[RESULT_0123456789abcdef_3]')], [true, false]);
});
