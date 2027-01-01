// TEST payloads that break the masker's readers' conditions one at a time (services/masker/src/envelope/payload.ts, packages/masker-wire/src/plan.ts,
// services/masker/src/calls/mark.ts): each with the place a refusal names, the words that say that very condition, and the same payload put
// right as those words say. A value off one condition alone has every other thing its form asks, so that words which leave the condition out tell
// whoever wrote it a form that it has already. Written from the readers, by hand, a condition a line.

import { DOCUMENT, MEMORY, SPACE } from './wrongPayloads.ts';

/** A payload off one condition: of which operation, what it breaks, the payload, or its bytes where JSON.stringify writes no such thing; where; the words; and the payload put right. */
export type Condition = {
    readonly of: string; readonly what: string; readonly off: unknown; readonly path: string; readonly position?: number; readonly says: RegExp; readonly mended: unknown;
};

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const many = (n: number, of: (i: number) => unknown): unknown[] => Array.from({ length: n }, (_, i) => of(i));
const EMOJI = '\u{1F9FE}';
const HEX = 'a'.repeat(32);

/** The conditions of one place: the payload a value is put in, each value off one, its words, and the value put right. */
type Broken = readonly [what: string, value: unknown, says: RegExp, mended: unknown, under?: string, position?: number];
const at = (of: string, path: string, put: (value: unknown) => unknown, broken: readonly Broken[]): Condition[] => broken.map(([what, value, says, mended, under = '', position]) => ({
    of, what: `${path}: ${what}`, off: put(value), path: `${path}${under}`, says, mended: put(mended), ...(position === undefined ? {} : { position }),
}));
/** A payload with one member given, or left out where the value is undefined. */
const member = (base: Readonly<Record<string, unknown>>, name: string) => (value: unknown): unknown => {
    const { [name]: _given, ...rest } = base;
    return value === undefined ? rest : { ...rest, [name]: value };
};
const oneOf = (...values: readonly string[]): RegExp => new RegExp(`^One of ${values.join(', ')}$`, 'u');
const NAMED = /1 to 63 lowercase letters, digits and _, a letter first/u;

// ---------------------------------------------------------------- a write

const write = { memoryId: MEMORY, content: 'The depot moved.' };
const page = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2', docType: 'pdf' };
const paged = (provenance: unknown): unknown => ({ ...write, provenance });
const whole = { ...page, version: HEX, pages: '1-3' };
const replaced = { document: DOCUMENT, because: 'changed' };
const type = { id: `typ_${'3d'.repeat(12)}`, version: 1 };
const typed = { memoryId: MEMORY, type, records: [{ berth: 'Berth 5' }] };
const inRecord = (record: unknown): unknown => ({ ...typed, records: [record] });

const WRITES: readonly Condition[] = [
    { of: 'ingest', what: 'JSON of no object', off: [write], path: '', says: /^A JSON object/u, mended: write },
    { of: 'ingest', what: 'bytes that are no UTF-8', off: Uint8Array.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]), path: '', says: /in UTF-8/u, mended: write },
    { of: 'ingest', what: 'a byte-order mark', off: bytes(`\uFEFF${JSON.stringify(write)}`), path: '', says: /no byte-order mark/u, mended: write },
    { of: 'ingest', what: 'more lists than it holds', off: { ...typed, records: many(480, () => Object.fromEntries(many(9, (i) => [`berths_${i}`, ['a']]) as Array<[string, unknown]>)) }, path: '', says: /at most 4,096 objects and lists/u,
        mended: { ...typed, records: many(400, () => Object.fromEntries(many(9, (i) => [`berths_${i}`, ['a']]) as Array<[string, unknown]>)) } },
    { of: 'ingest', what: 'deeper than it reads', off: bytes(`${JSON.stringify(write).slice(0, -1)},"records":${'['.repeat(32)}${']'.repeat(32)}}`), path: '', says: /32 levels deep at the most/u, mended: write },
    { of: 'ingest', what: 'a member it does not declare', off: { ...write, title: 'a' }, path: '', position: 2, says: /is none the object declares$/u, mended: write },
    ...at('ingest', '/memoryId', member(write, 'memoryId'), [['31 digits', MEMORY.slice(1), /^32 lowercase hex$/u, MEMORY], ['upper case', MEMORY.toUpperCase(), /lowercase/u, MEMORY], ['none', undefined, /32 lowercase hex/u, MEMORY]]),
    ...at('ingest', '/content', member(write, 'content'), [['a number', 5, /^A string/u, '5'], ['none', undefined, /^A string/u, 'a'], ['empty on no page', '', /empty only on a document's page, whose provenance names its sourceDoc and pageNumber/u, 'a']]),
    { of: 'ingest', what: '/content: empty on a page, put right by its page', off: { ...write, content: '' }, path: '/content', says: /whose provenance names its sourceDoc and pageNumber/u, mended: { ...write, content: '', provenance: page } },
    ...at('ingest', '/publishToSpace', member(write, 'publishToSpace'), [['null', null, /false, or left out/u, undefined], ['a text', 'true', /^true, published/u, true]]),
    ...at('ingest', '/speaker', member(write, 'speaker'), [['another', 'robot', oneOf('person', 'agent'), 'agent']]),
    ...at('ingest', '/source', member(write, 'source'), [['another', 'drive', oneOf('document', 'said'), 'said']]),
    ...at('ingest', '/provenance', paged, [
        ['a text', 'pdf_0123456789abcdef', /an object of sourceDoc and pageNumber/u, page], ['a member it does not take', { ...page, title: 'a' }, /is none the object declares$/u, page, '', 3],
        ['its document of another form', { ...page, sourceDoc: 'pdf_1' }, /^pdf_ and 16 lowercase hex/u, page, '/sourceDoc'], ['a document and no number', { sourceDoc: page.sourceDoc }, /pageNumber beside it/u, page, '/sourceDoc'],
        ['a number and no document', { pageNumber: '2' }, /^pdf_ and 16 lowercase hex: its page's pageNumber beside it/u, page, '/sourceDoc'],
        ['a kind on no page', { docType: 'pdf' }, /docType, pages, version and closes only beside the two/u, page, '/sourceDoc'], ['a version on no page', { version: HEX, pages: '1' }, /docType, pages, version and closes only beside the two/u, { ...page, version: HEX, pages: '2' }, '/sourceDoc'],
        ['a number for its number', { ...page, pageNumber: 2 }, /in digits, a string/u, page, '/pageNumber'], ['page 0', { ...page, pageNumber: '0' }, /from 1 to/u, page, '/pageNumber'], ['a 0 before it', { ...page, pageNumber: '02' }, /no 0 before it/u, page, '/pageNumber'],
        ['a page past the most', { ...page, pageNumber: '2147483648' }, /to 2,147,483,647/u, { ...page, pageNumber: '2147483647' }, '/pageNumber'], ['another kind', { ...page, docType: 'docx' }, /^pdf,/u, page, '/docType'],
        ['its version\'s pages in no runs', { ...whole, pages: '1 to 3' }, /in runs, 1-3,5,7-9/u, whole, '/pages'], ['runs in no order', { ...whole, pages: '5,1-3' }, /in order/u, { ...whole, pages: '1-3,5' }, '/pages'],
        ['a page alone written as a run', { ...whole, pages: '2-2' }, /a page alone as 5/u, { ...whole, pages: '2' }, '/pages'], ['two runs that are one', { ...whole, pages: '1-3,4' }, /a page left out between two/u, { ...whole, pages: '1-4' }, '/pages'], ['257 runs', { ...whole, pages: many(257, (i) => 2 * (i as number) + 2).join(',') }, /256 at most/u, { ...whole, pages: many(256, (i) => 2 * (i as number) + 2).join(',') }, '/pages'],
        ['a page past the most among them', { ...whole, pages: '1-2147483648' }, /none past 2,147,483,647/u, { ...whole, pages: '1-2147483647' }, '/pages'], ['this page not among them', { ...whole, pages: '3-5' }, /this one among them/u, { ...whole, pages: '2-5' }, '/pages'],
        ['pages and no version', { ...page, pages: '1-3' }, /its version beside it, both or neither/u, whole, '/pages'], ['a version and no pages', { ...page, version: HEX }, /^The version's pages.*its version beside it, both or neither/u, whole, '/pages'],
        ['a version of another form', { ...whole, version: 'v1' }, /32 lowercase hex/u, whole, '/version'], ['a version closed, of another form', { ...page, closes: 'v1' }, /32 lowercase hex/u, { ...page, closes: HEX }, '/closes'],
        ['a version closed beside one of its own', { ...whole, closes: 'b'.repeat(32) }, /never beside pages and version/u, whole, '/closes'],
    ]),
    ...at('ingest', '/replaces', member(write, 'replaces'), [
        ['a text', DOCUMENT, /\{document: /u, replaced], ['a member it does not take', { ...replaced, by: 'a' }, /is none the object declares$/u, replaced, '', 2], ['its document of another form', { ...replaced, document: 'doc_1' }, /doc_ and 32 lowercase hex/u, replaced],
        ['another why', { ...replaced, because: 'old' }, /because: changed or wrong/u, replaced], ['version 0', { ...replaced, version: 0 }, /version: a whole number from 1/u, { ...replaced, version: 1 }], ['a version past the most', { ...replaced, version: 2_147_483_648 }, /to 2,147,483,647/u, replaced],
    ]),
    { of: 'ingest', what: '/replaces: on a page', off: { ...write, provenance: page, replaces: replaced }, path: '/replaces', says: /A memory's write alone, no provenance/u, mended: { ...write, replaces: replaced } },
    ...at('ingest', '/type', member(typed, 'type'), [
        ['none beside its records', undefined, /its records beside it/u, type], ['a text', 'typ_1@1', /^\{id: typ_/u, type], ['a member it does not take', { ...type, name: 'a' }, /is none the object declares$/u, type, '', 2], ['its id of another form', { ...type, id: 'typ_1' }, /typ_ and 24 lowercase hex/u, type],
        ['version 0', { ...type, version: 0 }, /version: a whole number from 1/u, type], ['a version past the most', { ...type, version: 1_000_000 }, /to 999,999/u, type],
    ]),
    { of: 'ingest', what: '/type: beside a content', off: { ...typed, content: 'a' }, path: '/type', says: /neither content nor provenance/u, mended: typed },
    { of: 'ingest', what: '/type: beside a page', off: { ...typed, provenance: page }, path: '/type', says: /neither content nor provenance/u, mended: typed },
    ...at('ingest', '/records', member(typed, 'records'), [
        ['none beside its type', undefined, /its type beside it/u, typed.records], ['one of no list', typed.records[0], /^A list of 1 to 480 records/u, typed.records], ['none in it', [], /^A list of 1 to/u, typed.records], ['481', many(481, () => ({ berth: 'a' })), /to 480 records/u, many(480, () => ({ berth: 'a' }))],
        ['a text among them', [{ berth: 'a' }, 'b'], /^An object of the type's fields by name/u, [{ berth: 'a' }], '/1'],
    ]),
    ...at('ingest', '/records/0', inRecord, [
        ['a field in capitals', { Berth: 'a' }, NAMED, { berth: 'a' }, '', 0], ['a digit first', { '1st_berth': 'a' }, /a letter first/u, { first_berth: 'a' }, '', 0], ['a name of 64', { ['a'.repeat(64)]: 'b' }, /1 to 63/u, { ['a'.repeat(63)]: 'b' }, '', 0],
    ]),
];

// ---------------------------------------------------------------- a question, a turn, a history

const search = { question: 'Where is the depot?', spaces: [SPACE] };
const spaceOf = (i: number): string => `space_${String(i).padStart(24, '0')}`;
const appOf = (i: number): string => `app_${String(i).padStart(24, '0')}`;
const spaces = (of: string, base: Readonly<Record<string, unknown>>): Condition[] => at(of, '/spaces', member(base, 'spaces'), [
    ['one of no list', SPACE, /^A list of 1 to 50 Spaces' ids/u, [SPACE]], ['none in it', [], /^A list of 1 to/u, [SPACE]], ['51', [SPACE, ...many(50, (i) => spaceOf(i as number))], /to 50 Spaces' ids/u, [SPACE, ...many(49, (i) => spaceOf(i as number))]], ['one twice', [SPACE, SPACE], /each once/u, [SPACE]],
    ['one of another form', [SPACE, 'space_1'], /^A Space's id, space_ and 24 lowercase hex/u, [SPACE], '/1'],
]);
const narrowed = (of: string, base: Readonly<Record<string, unknown>>): Condition[] => [
    ...at(of, '/writers', member(base, 'writers'), [
        ['one of no list', 'mine', /^A list of 1 to 20 writers/u, ['mine']], ['none in it', [], /^A list of 1 to/u, undefined], ['21', many(21, (i) => appOf(i as number)), /to 20 writers/u, many(20, (i) => appOf(i as number))], ['one twice', ['mine', 'mine'], /each once/u, ['mine']],
        ['one of another form', ['mine', 'ours'], /^mine, for your own rows, or an app's id, app_ and 24 lowercase hex$/u, ['mine'], '/1'],
    ]),
    ...at(of, '/source', member(base, 'source'), [['another', 'drive', oneOf('document', 'said'), 'said']]),
];

const READS: readonly Condition[] = [
    ...at('search', '/question', member(search, 'question'), [['a number', 5, /^A string/u, '5'], ['empty', '', /not empty/u, 'a']]),
    ...spaces('search', search), ...narrowed('search', search),
    ...at('search', '/want', member(search, 'want'), [['another', 'row', oneOf('rows', 'answer', 'reason'), 'rows']]),
    ...at('search', '/limit', member(search, 'limit'), [['0', 0, /from 1/u, 1], ['11', 11, /to 10$/u, 10], ['a fraction', 1.5, /^A whole number/u, 1], ['a text', '5', /^A whole number/u, 5]]),
    ...at('search', '/fields', member(search, 'fields'), [['one of no list', 'text', /^A list of 1 to 20/u, ['text']], ['none in it', [], /^A list of 1 to/u, undefined], ['one twice', ['text', 'text'], /each once/u, ['text']], ['another', ['text', 'title'], /of spaceId, .*text, .*alsoSaid$/u, ['text']]]),
    ...at('chat', '/text', member({ text: 'a' }, 'text'), [['a number', 5, /^A string/u, '5'], ['empty', '', /not empty/u, 'a']]),
    ...at('chat', '/speaker', member({ text: 'a' }, 'speaker'), [['another', 'robot', oneOf('person', 'agent'), 'person']]),
    { of: 'history', what: 'a member it does not declare', off: { lim: 5 }, path: '', position: 0, says: /is none the object declares$/u, mended: {} },
];

// ---------------------------------------------------------------- the tools

const calls: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
    records: { spaces: [SPACE], type: 'berth_lease' }, unit_history: { spaces: [SPACE], record: [SPACE, MEMORY] }, entity: { spaces: [SPACE], tag: 'Ostrava Freight' }, read: { spaces: [SPACE], doc: DOCUMENT, page: 1 },
    record_search: { spaces: [SPACE], query: 'the depot' },
};
const filter = (name: string) => (value: unknown): unknown => ({ ...calls.records, where: { [name]: value } });
const documentBroken: readonly Broken[] = [['of another form', 'doc_1', /^A document's id, doc_ and 32 lowercase hex/u, DOCUMENT]];
const wholeBroken: readonly Broken[] = [['0', 0, /from 1/u, 1], ['past the most', 2_147_483_648, /to 2147483647/u, 2_147_483_647], ['a fraction', 1.5, /^A whole number/u, 1], ['a text', '1', /^A whole number/u, 1]];
const listBroken = (one: unknown): readonly Broken[] => [['an empty list', [], /or a list of them, one at least$/u, [one]]];
const textBroken: readonly Broken[] = [['a number', 5, /^A text/u, '5']];
const periodBroken: readonly Broken[] = [['another form', '1 May', /^A day, YYYY-MM-DD/u, '2026-05-01'], ['one day in a list', ['2026-05-01'], /a list of two, the first and the last/u, ['2026-05-01', '2026-05-02']], ['three', ['2026-05-01', '2026-05-02', '2026-05-03'], /a list of two/u, ['2026-05-01', '2026-05-03']],
    ['a day of another form in it', ['2026-05-01', 'June'], /^A day, YYYY-MM-DD$/u, ['2026-05-01', '2026-06-01'], '/1']];
const cursorBroken: readonly Broken[] = [['one of no list', 1, /as it gave it: a list/u, [1]], ['an empty list', [], /a list of 1 to 5/u, [1]], ['six', [1, 2, 3, 4, 5, 6], /to 5 whole numbers and keys/u, [1, 2, 3, 4, 5]], ['a text of no key\'s form', [1, 'next'], /a key as the next_cursor gave it/u, [1, MEMORY], '/1'],
    ['a fraction in it', [1.5], /^A whole number/u, [1], '/0'], ['a Space the call does not name', [1, spaceOf(7)], /a Space among them one the call names/u, [1, SPACE], '/1']];
/** A field's value under its name, the name and the value each off alone. */
const fieldBroken: readonly Broken[] = [['no object', 'berth', /\{a (?:field|filter): /u, { berth: 'a' }], ['a name in capitals', { Berth: 'a' }, NAMED, { berth: 'a' }, '', 0], ['a name of 64', { ['a'.repeat(64)]: 'b' }, /1 to 63/u, { berth: 'b' }, '', 0], ['a list for a value', { berth: ['a'] }, /its value a text or a number/u, { berth: 'a' }, '', 0]];

const TOOLS: readonly Condition[] = [
    ...Object.entries(calls).flatMap(([of, call]) => [...spaces(of, call), ...narrowed(of, call)]),
    ...at('records', '/type', member(calls.records!, 'type'), [['none', undefined, /^A type's name/u, 'berth_lease'], ['in capitals', 'Berth_lease', /lowercase letters, digits and _/u, 'berth_lease'], ['two letters', 'ab', /3 to 63/u, 'abc'], ['64', 'a'.repeat(64), /to 63/u, 'a'.repeat(63)], ['a digit first', '1st_lease', /a letter first/u, 'first_lease']]),
    ...at('records', '/where', member(calls.records!, 'where'), fieldBroken),
    { of: 'records', what: '/where: a number past a double', off: bytes(JSON.stringify({ ...calls.records, where: { berth: 7 } }).replace('7', '1e999')), path: '/where', position: 0, says: /a number a double holds/u, mended: { ...calls.records, where: { berth: 7 } } },
    ...at('records', '/where/doc', filter('doc'), [...documentBroken, ...listBroken(DOCUMENT), ['another form in a list', [DOCUMENT, 'doc_1'], /doc_ and 32 lowercase hex/u, [DOCUMENT], '/1']]),
    ...['participant', 'mentions'].flatMap((name) => at('records', `/where/${name}`, filter(name), [['a list', ['a', 'b'], /^An identity, one text/u, 'a']])),
    ...at('records', '/where/role', filter('role'), textBroken), ...at('records', '/where/field', filter('field'), fieldBroken),
    ...at('records', '/where/contains', filter('contains'), [['a number', 5, /^A text, .*or \{a field: /u, '5'], ['an empty list', [], /a list of them, one at least/u, ['a']], ['a number in a list', ['a', 5], /^A text/u, ['a', '5'], '/1'], ...fieldBroken.slice(1)]),
    ...at('records', '/where/contains_any', filter('contains_any'), [...textBroken, ...listBroken('a')]),
    ...at('records', '/where/cell', filter('cell'), [['no object', 'Price', /^\{a column's name: /u, { Price: 'a' }], ['null for a value', { Price: null }, /its value a text, a list of texts/u, { Price: 'a' }, '', 0], ['an empty list', { Price: [] }, /a list of texts, one at least/u, { Price: ['a'] }, '', 0], ['a number in a list', { Price: [5] }, /a list of texts/u, { Price: ['5'] }, '', 0]]),
    ...['event_in', 'document_in', 'role_in', 'held_in'].flatMap((name) => at('records', `/where/${name}`, filter(name), periodBroken)),
    ...['page', 'table'].flatMap((name) => at('records', `/where/${name}`, filter(name), [...wholeBroken, ...listBroken(1)])),
    ...Object.entries(calls).filter(([of]) => of !== 'record_search').flatMap(([of, call]) => at(of, '/cursor', member(call, 'cursor'), cursorBroken)),
    ...at('unit_history', '/record', member(calls.unit_history!, 'record'), [['its id alone', MEMORY, /a list of two: its Space/u, [SPACE, MEMORY]], ['one of the two', [SPACE], /a list of two/u, [SPACE, MEMORY]], ['a Space the call does not name', [spaceOf(7), MEMORY], /its Space, one the call names/u, [SPACE, MEMORY]], ['a document\'s id for its own', [SPACE, DOCUMENT], /its id, 32 lowercase hex/u, [SPACE, MEMORY]]]),
    ...at('entity', '/tag', member(calls.entity!, 'tag'), [['a list', ['a'], /^An identity, one text/u, 'a']]), ...at('entity', '/list', member(calls.entity!, 'list'), [['another', 'rows', oneOf('records', 'passages', 'candidates'), 'records']]),
    ...at('read', '/doc', member(calls.read!, 'doc'), documentBroken), ...['page', 'passage'].flatMap((name) => at('read', `/${name}`, member(calls.read!, name), wholeBroken)),
    ...at('record_search', '/query', member(calls.record_search!, 'query'), textBroken),
];

// ---------------------------------------------------------------- a plan

const sum = { op: 'sum', values: ['1', '2'] };
const row = { id: 'a', label: 'b', value: '1' };
const plan = (steps: unknown): unknown => ({ spaces: [SPACE], steps });
/** A step after a first one that holds, which it may name. */
const second = (step: unknown): unknown => plan([sum, step]);
const AS_TEXT = /one nearer 0 than 0\.000001 or from 1e21 as a text of digits/u;
const EARLIER = /\{step: n\}, a step before this one, the first 1/u;
const operandBroken: readonly Broken[] = [
    ['a word', 'five', /^An amount's tag as a reply writes it or plain digits/u, '5'], ['a plus before it', '+5', /- before either allowed/u, '5'], ['a number JavaScript writes with an exponent', 0.00000001, AS_TEXT, '0.00000001'],
    ['a large one', 1e21, AS_TEXT, '1000000000000000000000'], ['an exponent in a text', '1e-8', AS_TEXT, '0.00000001'], ['step 0', { step: 0 }, EARLIER, { step: 1 }], ['a step not before it', { step: 2 }, EARLIER, { step: 1 }],
];
const columnBroken: readonly Broken[] = [['place 0', 0, /1 to 199 after the line's first, -1 to -199 from the last/u, 1], ['place 200', 200, /1 to 199/u, 199], ['an empty text', '', /its name as the table's first line writes it/u, 'Price'], ['an empty list', [], /a list of names, one at least/u, ['Price']]];
const lines = (name: string) => (value: unknown): unknown => second({ op: 'count', rows: { value: 'Price', ...(value === undefined ? {} : { [name]: value }) } });
const inRow = (name: string) => (value: unknown): unknown => second({ op: 'count', rows: [member(row, name)(value)] });

const PLANS: readonly Condition[] = [
    ...at('private', '/steps', plan, [['one of no list', sum, /^A list of 1 to 16 steps/u, [sum]], ['none', [], /^A list of 1 to/u, [sum]], ['17', many(17, () => sum), /to 16 steps/u, many(16, () => sum)], ['a text among them', [sum, 'sum'], /^\{op: its operation/u, [sum, sum], '/1']]),
    ...at('private', '/steps/1', second, [
        ['a key none of its operation', { ...sum, n: 3 }, /is none the object declares$/u, sum, '', 2], ['both values and rows', { ...sum, rows: [row] }, /of sum, mean, min and max either values or rows/u, sum], ['neither', { op: 'mean' }, /either values or rows/u, { op: 'mean', rows: [row] }],
        ['an operation of no name', { ...sum, op: 'total' }, /^One of sum, mean, /u, sum, '/op'], ['another comparison', { op: 'compare', a: '1', cmp: '>', b: '2' }, oneOf('gt', 'gte', 'lt', 'lte', 'eq', 'ne'), { op: 'compare', a: '1', cmp: 'gt', b: '2' }, '/cmp'],
        ['none kept', { op: 'top', rows: [row], n: 0 }, /from 1/u, { op: 'top', rows: [row], n: 1 }, '/n'], ['2,001 kept', { op: 'top', rows: [row], n: 2_001 }, /to 2,000$/u, { op: 'top', rows: [row], n: 2_000 }, '/n'],
        ['another order', { op: 'sort', rows: [row], order: 'up' }, oneOf('asc', 'desc'), { op: 'sort', rows: [row], order: 'asc' }, '/order'],
    ]),
    ...at('private', '/steps/1/values', (values) => second({ op: 'sum', values }), [['one of no list', '1', /^A list of 1 to 2,000 operands/u, ['1']], ['none', [], /^A list of 1 to/u, ['1']], ['2,001', many(2_001, () => '1'), /to 2,000 operands/u, many(2_000, () => '1')], ...operandBroken.map(([what, value, says, mended]): Broken => [what, ['1', value], says, ['1', mended], '/1'])]),
    ...[['ratio', ['1', '2', '3'], /two for ratio and percent_change/u, ['1', '2']], ['percent_change', ['1'], /two for ratio and percent_change/u, ['1', '2']], ['abs', ['1', '2'], /one for abs/u, ['1']]]
        .flatMap(([op, values, says, mended]) => at('private', '/steps/1/values', (given) => second({ op, values: given }), [[`of ${String(op)}`, values, says as RegExp, mended]])),
    ...at('private', '/steps/1/threshold', (threshold) => second({ op: 'filter', rows: [row], cmp: 'gt', threshold }), operandBroken), ...at('private', '/steps/1/a', (a) => second({ op: 'compare', a, cmp: 'gt', b: '2' }), operandBroken), ...at('private', '/steps/1/b', (b) => second({ op: 'compare', a: '1', cmp: 'gt', b }), operandBroken),
    ...['condition', 'when_true', 'when_false'].flatMap((name) => at('private', `/steps/1/${name}`, (value) => second({ op: 'choose', condition: { step: 1 }, when_true: { step: 1 }, when_false: { step: 1 }, [name]: value }), [['a word', 'yes', EARLIER, { step: 1 }], ['step 0', { step: 0 }, EARLIER, { step: 1 }], ['itself', { step: 2 }, EARLIER, { step: 1 }]])),
    ...[['rows', 'count'], ['left', 'match'], ['right', 'match']].flatMap(([key, op]) => at('private', `/steps/1/${key}`, (given) => second({ op, ...(op === 'match' ? { left: [row], right: [row] } : {}), [key!]: given }), [
        ['a word', 'all', /^\[\{id, label, value\}\]/u, [row]], ['2,001', many(2_001, (i) => ({ ...row, id: `r${String(i)}` })), /2,000 at most/u, many(2_000, (i) => ({ ...row, id: `r${String(i)}` }))], ['step 0', { step: 0 }, EARLIER, { step: 1 }], ['itself', { step: 2 }, EARLIER, { step: 1 }],
        ['lines by a name of none', { value: 'Price', column: 'a' }, /is none the object declares$/u, { value: 'Price' }, '', 1], ['a text for a row', [row, 'b'], /^\{id, label, value\}, each of them and no other member$/u, [row], '/1'], ['a row\'s member of no name', [{ ...row, unit: 'a' }], /is none the object declares$/u, [row], '/0', 3],
        ['one id twice', [row, row], /the id of no other row/u, [row, { ...row, id: 'b' }], '/1/id'],
    ])),
    ...at('private', '/steps/1/rows/0/id', inRow('id'), [['none', undefined, /^A text of 1 to 120/u, 'a'], ['empty', '', /of 1 to/u, 'a'], ['61 emoji, 122 units', EMOJI.repeat(61), /120 UTF-16 units, an emoji two or more of them/u, EMOJI.repeat(60)]]),
    ...at('private', '/steps/1/rows/0/label', inRow('label'), [['none', undefined, /^A text/u, ''], ['201 emoji, 402 units', EMOJI.repeat(201), /400 UTF-16 units, an emoji two or more of them/u, EMOJI.repeat(200)]]),
    ...at('private', '/steps/1/rows/0/value', inRow('value'), operandBroken),
    ...at('private', '/steps/1/rows/doc', lines('doc'), [...documentBroken, ...listBroken(DOCUMENT)]), ...['page', 'table', 'lines', 'skip'].flatMap((name) => at('private', `/steps/1/rows/${name}`, lines(name), [...wholeBroken, ...listBroken(1)])),
    ...['from', 'to'].flatMap((name) => at('private', `/steps/1/rows/${name}`, lines(name), wholeBroken)),
    ...['contains', 'contains_any'].flatMap((name) => at('private', `/steps/1/rows/${name}`, lines(name), [...textBroken, ['empty', '', /^A text, not empty/u, 'a'], ...listBroken('a')])),
    ...['value', 'distinct', 'label'].flatMap((name) => at('private', `/steps/1/rows/${name}`, lines(name), columnBroken)),
    ...at('private', '/steps/1/rows/cell', lines('cell'), [
        ['no object', 'Price', /^\{a column's name: /u, { Price: 'a' }], ['none', {}, /one at least$/u, { Price: 'a' }], ['an empty name', { '': 'a' }, /a column's name; .*none empty/u, { Price: 'a' }, '', 0], ['an empty text', { Price: '' }, /none empty/u, { Price: 'a' }, '', 0],
        ['an empty list', { Price: [] }, /a list of texts or a number, none empty/u, { Price: ['a'] }, '', 0], ['a number JavaScript writes with an exponent', { Price: 0.00000001 }, AS_TEXT, { Price: '0.00000001' }, '', 0],
    ]),
];

/** Each condition the readers of the payloads hold, broken alone. */
export const CONDITIONS: readonly Condition[] = [...WRITES, ...READS, ...TOOLS, ...PLANS];

/** A mark's names and its pad off one condition, its pad that of the list where none is given: which of the two is said, its words, and the names put right. */
export type MarkCondition = { readonly what: string; readonly clear: unknown; readonly pad?: (right: string) => unknown; readonly path: '/clear' | '/pad'; readonly says: RegExp; readonly mended: readonly string[] };
export const MARK_CONDITIONS: readonly MarkCondition[] = [
    { what: 'a name of no list', clear: 'Quay', path: '/clear', says: /^A list of 1 to 8 names/u, mended: ['Quay'] }, { what: 'none', clear: [], path: '/clear', says: /^A list of 1 to/u, mended: ['Quay'] },
    { what: 'nine', clear: many(9, (i) => `Quay ${String(i)}`), path: '/clear', says: /to 8 names/u, mended: many(8, (i) => `Quay ${String(i)}`) as string[] }, { what: 'one twice', clear: ['Quay', 'Quay'], path: '/clear', says: /each once/u, mended: ['Quay'] },
    { what: 'a blank one', clear: ['Quay', ' '], path: '/clear', says: /none blank/u, mended: ['Quay'] }, { what: 'one of 129 bytes', clear: ['é'.repeat(64) + 'a'], path: '/clear', says: /at most 128 bytes of UTF-8/u, mended: ['é'.repeat(64)] },
    { what: 'a control character', clear: ['Quay\n'], path: '/clear', says: /no control character/u, mended: ['Quay'] }, { what: 'half a pair', clear: ['Quay \ud83d'], path: '/clear', says: /no half of a surrogate pair/u, mended: ['Quay'] },
    { what: 'no pad beside them', clear: ['Quay'], pad: () => undefined, path: '/pad', says: /beside clear alone/u, mended: ['Quay'] }, { what: 'a pad beside none', clear: undefined, pad: () => '0', path: '/pad', says: /beside clear alone/u, mended: ['Quay'] },
    { what: 'a pad of other digits', clear: ['Quay'], pad: (right) => `1${right.slice(1)}`, path: '/pad', says: /^Zeros/u, mended: ['Quay'] }, { what: 'a pad too short', clear: ['Quay'], pad: (right) => right.slice(1), path: '/pad', says: /as many as bring clear's JSON to 2,073 bytes of UTF-8/u, mended: ['Quay'] },
];
