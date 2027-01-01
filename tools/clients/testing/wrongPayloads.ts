// TEST payloads, each with one thing wrong and where it is: what the lessons and the proofs hold every door's refusal to. Written from what
// each payload's operation declares, by hand, and never read off the table that says the places (packages/surface/src/payloadForms.ts): a
// member of each with another type, nothing in it, past its bound, off its list, twice, missing, and one its operation does not declare.
// The names a caller writes of their own -- a field's, a column's, a member's that is none -- are people's here, in several scripts.

import { OPENED_TOOLS, type OpenedToolName, type ToolMember } from '../../../packages/masker-wire/src/index.ts';

export const SPACE = `space_${'0a'.repeat(12)}`;
export const OTHER_SPACE = `space_${'1b'.repeat(12)}`;
export const MEMORY = '0123456789abcdef0123456789abcdef';
export const DOCUMENT = `doc_${'2c'.repeat(16)}`;
const TYPE = { id: `typ_${'3d'.repeat(12)}`, version: 1 };
const APP = `app_${'4e'.repeat(12)}`;
/** The names of the caller's own: in no answer and no line, whatever door refuses them. */
export const OWN_NAMES = ['Corvina Haldane', 'Тевашорн Мирин', '泽瓦洛岚', 'زيفالورن', 'Zoë Nightmarsh'] as const;
const [NAME, CYRILLIC, HAN, ARABIC] = OWN_NAMES;

/** A payload with one thing wrong: what, where a refusal says it is, and a member's place among its object's where its name is the caller's or none's. */
export type Wrong = { readonly what: string; readonly payload: Readonly<Record<string, unknown>>; readonly path: string; readonly position?: number };
/** A payload of an operation: right, and each wrong form of it; `of` its name in the table, `operationId` the SDKs' method. */
export type Payload = { readonly of: string; readonly what: string; readonly operationId: string; readonly right: Readonly<Record<string, unknown>>; readonly wrongs: readonly Wrong[] };

/** A member's wrong values, each where it is under the member, '' the member itself. */
type Off = readonly [what: string, value: unknown, under?: string, position?: number];
const OTHER_TYPES: readonly Off[] = [['a truth value', true], ['null', null], ['an object of no such form', { [NAME]: HAN }]];
const NO_TEXT: readonly Off[] = [['a number', 5], ['a list', [NAME]], ...OTHER_TYPES];
const NO_NUMBER: readonly Off[] = [['a text', NAME], ['a fraction', 1.5], ['a list of a text', [[NAME]]], ...OTHER_TYPES];
const NO_LIST: readonly Off[] = [['a text', NAME], ['a number', 5], ['an empty list', []], ...OTHER_TYPES];
const many = (n: number, of: (i: number) => unknown): unknown[] => Array.from({ length: n }, (_, i) => of(i));
const spaceOf = (i: number): string => `space_${String(i).padStart(24, '0')}`;
const SPACES: readonly Off[] = [...NO_LIST, ['one twice', [SPACE, SPACE]], ['51', [SPACE, ...many(50, spaceOf)]], ['a name among them', [SPACE, NAME], '/1'], ['a number among them', [SPACE, 5], '/1'],
    ['a name first', [CYRILLIC], '/0']];
const WRITERS: readonly Off[] = [...NO_LIST, ['one twice', ['mine', 'mine']], ['21', many(21, (i) => `app_${String(i).padStart(24, '0')}`)], ['a name among them', ['mine', APP, NAME], '/2']];
const SOURCE: readonly Off[] = [...NO_TEXT, ['none of its list', NAME], ['an empty text', '']];

/** The wrong payloads of an operation: each member's, those it lacks, one it does not declare, and two at once, the first said. */
function payloadOf(of: string, what: string, operationId: string, right: Readonly<Record<string, unknown>>, members: Readonly<Record<string, readonly Off[]>>, required: readonly string[], more: readonly Wrong[] = []): Payload {
    const wrongs: Wrong[] = Object.entries(members).flatMap(([member, offs]) => offs.map(([off, value, under = '', position]): Wrong => ({
        what: `${member}: ${off}`, payload: { ...right, [member]: value }, path: `/${member}${under}`, ...(position === undefined ? {} : { position }),
    })));
    const without = (member: string) => Object.fromEntries(Object.entries(right).filter(([name]) => name !== member));
    return { of, what, operationId, right, wrongs: [
        ...wrongs, ...required.map((member): Wrong => ({ what: `${member}: missing`, payload: without(member), path: `/${member}` })),
        ...OWN_NAMES.map((name): Wrong => ({ what: `a member not declared, ${name}`, payload: { ...right, [name]: HAN }, path: '', position: Object.keys(right).length })),
        ...more,
    ] };
}

const write = { memoryId: MEMORY, content: 'The depot moved to Harbour Road.' };
const WRITE: Readonly<Record<string, readonly Off[]>> = {
    memoryId: [...NO_TEXT, ['an empty text', ''], ['a name', NAME], ['of another length', MEMORY.slice(1)], ['in upper case', MEMORY.toUpperCase()]],
    content: NO_TEXT,
    publishToSpace: [['a text', 'yes'], ['a number', 1], ['null', null], ['a list', [true]]],
    speaker: [...NO_TEXT, ['none of its list', NAME], ['an empty text', '']],
    source: SOURCE,
};
const page = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2', docType: 'pdf' };
const PROVENANCE: readonly Off[] = [['a text', NAME], ['a list', [NAME]], ['null', null], ['half a page', { sourceDoc: page.sourceDoc }, '/sourceDoc'], ['a number for a page', { ...page, pageNumber: 2 }, '/pageNumber'],
    ['page 0', { ...page, pageNumber: '0' }, '/pageNumber'], ['a name for its document', { ...page, sourceDoc: NAME }, '/sourceDoc'], ['a member it does not take', { ...page, [NAME]: HAN }, '', 3],
    ['a connector\'s', { source: 'drive', externalId: NAME }, '', 0]];
const replaced = { document: DOCUMENT, because: 'changed' };
const REPLACES: readonly Off[] = [['a text', NAME], ['a list', [replaced]], ['null', null], ['a name for its document', { ...replaced, document: NAME }], ['no why', { document: DOCUMENT }],
    ['another why', { ...replaced, because: NAME }], ['version 0', { ...replaced, version: 0 }], ['a member it does not take', { ...replaced, [NAME]: HAN }, '', 2]];

/** A tool's member's wrong values, by its kind. */
function offsOf(member: ToolMember): readonly Off[] {
    const documents: readonly Off[] = [['a name', NAME], ['an empty text', ''], ['a number', 5], ...OTHER_TYPES];
    const wholes: readonly Off[] = [['zero', 0], ['past its bound', 2_147_483_648], ...NO_NUMBER.filter(([what]) => what !== 'a list of a text')];
    const named = (values: readonly Off[]): readonly Off[] => values.map(([what, value]): Off => [`under a name of the caller's, ${what}`, { [NAME]: value, [CYRILLIC]: 'x' }, '', 0]);
    switch (member.kind) {
        case 'identity': case 'words': return NO_TEXT;
        case 'wordsOrList': return [['a number', 5], ['an empty list', []], ['a number among them', ['a', 5], '/1'], ...OTHER_TYPES];
        case 'document': return [...documents, ['a list', [DOCUMENT]]];
        case 'documents': return [...documents, ['an empty list', []], ['a name among them', [DOCUMENT, NAME], '/1']];
        case 'type': return [...NO_TEXT, ['a name', NAME], ['two characters', 'ab'], ['64 characters', 'a'.repeat(64)]];
        case 'whole': return wholes;
        case 'wholes': return [...wholes, ['an empty list', []], ['zero among them', [1, 0], '/1']];
        case 'period': return [['a name', NAME], ['a number', 5], ['one day in a list', ['2026-01-01']], ['three days', ['2026-01-01', '2026-01-02', '2026-01-03']], ['a name for its last', ['2026-01-01', NAME], '/1'], ...OTHER_TYPES];
        case 'choice': return SOURCE;
        case 'cursor': return [...NO_LIST, ['six', [1, 2, 3, 4, 5, 6]], ['a name among them', [1, NAME], '/1'], ['a fraction among them', [1, 1.5], '/1'], ['cut short', ['typ_3d3d'], '/0']];
        case 'record': return [...NO_LIST, ['a name for its Space', [NAME, MEMORY]], ['a name for its id', [SPACE, NAME]], ['one of the two', [SPACE]]];
        case 'fieldValues': return [['a text', NAME], ['a list', ['a']], ['null', null], ...named([['a text', 'x']]), ['a list under a field', { berth: [NAME] }, '', 0], ['null under its second', { berth: 'a', status: null }, '', 1]];
        case 'contains': return [['a number', 5], ['null', null], ['an empty list', []], ['a number among them', ['a', 5], '/1'], ...named([['a text', 'x']]), ['a list under a field', { berth: [NAME] }, '', 0]];
        case 'cells': return [['a text', NAME], ['a list', ['a']], ['null', null], ...named([['null', null], ['an empty list', []]]), ['null under its second', { [ARABIC]: 'a', [NAME]: null }, '', 1]];
        case 'writers': return WRITERS;
        case 'filters': return [['a text', NAME], ['a list', ['a']], ['null', null], ...named([['a text', 'x']]), ['a list under a name it does not hold', { berth: [NAME] }, '', 0],
            ...Object.entries(member.filters ?? {}).flatMap(([name, filter]) => offsOf(filter).map(([what, value, under = '', position]): Off => [`${name}, ${what}`, { [name]: value }, `/${name}${under}`, position]))];
        case 'plan': return STEPS;
    }
}

const sum = { op: 'sum', values: ['1', '2'] };
const row = { id: 'a', label: 'b', value: '1' };
const step = (what: string, one: unknown, under: string, position?: number): Off => [what, [sum, one], `/1${under}`, position];
const STEPS: readonly Off[] = [
    ...NO_LIST, ['17', many(17, () => sum)], step('a text for a step', NAME, ''), step('no operation', { values: ['1'] }, '/op'), step('an operation of no name', { ...sum, op: NAME }, '/op'),
    step('its operation under a name of the caller\'s', { [NAME]: 'sum', values: ['1'] }, '', 0),
    step('a key its operation does not read', { ...sum, n: 3 }, '', 2), step('a key none reads', { ...sum, [NAME]: HAN }, '', 2), step('neither values nor rows', { op: 'sum' }, ''), step('both', { ...sum, rows: [row] }, ''),
    step('a name among its operands', { op: 'sum', values: ['1', NAME] }, '/values/1'), step('no operand', { op: 'sum', values: [] }, '/values'), step('three for a ratio', { op: 'ratio', values: ['1', '2', '3'] }, '/values'),
    step('a later step', { op: 'sum', values: [{ step: 2 }, '1'] }, '/values/0'), step('an earlier step with a name of the caller\'s', { op: 'sum', values: [{ step: 1, [NAME]: HAN }, '1'] }, '/values/0', 1), step('a comparison of no name', { op: 'compare', a: '1', cmp: NAME, b: '2' }, '/cmp'), step('a name compared', { op: 'compare', a: NAME, cmp: 'gt', b: '2' }, '/a'),
    step('none kept', { op: 'top', rows: [row], n: 0 }, '/n'), step('another order', { op: 'sort', rows: [row], order: NAME }, '/order'), step('a name for a condition', { op: 'choose', condition: NAME, when_true: { step: 1 }, when_false: { step: 1 } }, '/condition'),
    step('a row of no id', { op: 'count', rows: [{ ...row, id: '' }] }, '/rows/0/id'), step('one id twice', { op: 'count', rows: [row, row] }, '/rows/1/id'), step('a row with no label', { op: 'count', rows: [{ id: 'a', value: '1' }] }, '/rows/0/label'),
    step('a name for a row\'s value', { op: 'count', rows: [{ ...row, value: NAME }] }, '/rows/0/value'), step('a row\'s member of no name', { op: 'count', rows: [{ ...row, [NAME]: HAN }] }, '/rows/0', 3),
    step('a name for the lines\' document', { op: 'count', rows: { doc: NAME, value: 'Price' } }, '/rows/doc'), step('the lines\' member of no name', { op: 'count', rows: { value: 'Price', [NAME]: HAN } }, '/rows', 1),
    step('a cell under a name of the caller\'s', { op: 'count', rows: { value: 'Price', cell: { [NAME]: null } } }, '/rows/cell', 0), step('no column', { op: 'count', rows: { value: 0 } }, '/rows/value'),
    step('a column past a line\'s furthest', { op: 'count', rows: { value: 200 } }, '/rows/value'),
    step('the right of a match, a name', { op: 'match', left: [row], right: NAME }, '/right'),
];

/** What a tool's call is, right, at its least. */
const CALLS: Readonly<Record<OpenedToolName, Readonly<Record<string, unknown>>>> = {
    records: { type: 'berth_lease' }, unit_history: { record: [SPACE, MEMORY] }, entity: { tag: 'Ostrava Freight' }, read: { doc: DOCUMENT, page: 1 }, record_search: { query: 'the depot' }, private: { steps: [sum] },
};
const TOOL_IDS: Readonly<Record<OpenedToolName, string>> = {
    records: 'toolRecords', unit_history: 'toolUnitHistory', entity: 'toolEntity', read: 'toolRead', record_search: 'toolRecordSearch', private: 'toolPrivate',
};

/** Every payload a client sends the masker, and its wrong forms. */
export const PAYLOADS: readonly Payload[] = [
    payloadOf('ingest', "a memory's write", 'ingestMemory', write, { ...WRITE, replaces: REPLACES }, ['memoryId', 'content'], [
        { what: 'content: an empty text on no page', payload: { ...write, content: '' }, path: '/content' },
        { what: 'two at once, each said at one place', payload: { ...write, memoryId: NAME, speaker: NAME }, path: '/memoryId' },
    ]),
    payloadOf('ingest', "a document's page", 'ingestMemory', { ...write, provenance: page }, { provenance: PROVENANCE }, [], [
        { what: 'a page that replaces a memory', payload: { ...write, provenance: page, replaces: replaced }, path: '/replaces' },
    ]),
    payloadOf('ingest', 'a typed write', 'ingestMemory', { memoryId: MEMORY, type: TYPE, records: [{ berth: 'Berth 5' }] }, {
        type: [['a text', NAME], ['null', null], ['a name for its id', { ...TYPE, id: NAME }], ['version 0', { ...TYPE, version: 0 }], ['a version past its bound', { ...TYPE, version: 1_000_000 }], ['no version', { id: TYPE.id }], ['a member it does not take', { ...TYPE, [NAME]: HAN }, '', 2]],
        records: [...NO_LIST, ['481', many(481, () => ({ berth: 'a' }))], ['a text among them', [{ berth: 'a' }, NAME], '/1'], ['a field of no name\'s form', [{ berth: 'a' }, { status: 'b', [NAME]: HAN }], '/1', 1]],
    }, ['type', 'records'], [
        { what: 'a content beside its records', payload: { memoryId: MEMORY, content: 'a', type: TYPE, records: [{ berth: 'a' }] }, path: '/type' },
        { what: 'more lists than a payload holds', payload: { memoryId: MEMORY, type: TYPE, records: many(480, () => Object.fromEntries(many(9, (i) => [`berths_${i}`, [HAN]]) as Array<[string, unknown]>)) }, path: '' },
    ]),
    payloadOf('search', 'a search', 'search', { question: 'Where is the depot?', spaces: [SPACE] }, {
        question: [...NO_TEXT, ['an empty text', '']], spaces: SPACES, want: SOURCE, limit: [...NO_NUMBER, ['zero', 0], ['past its bound', 11]],
        fields: [...NO_LIST, ['a name among them', ['text', NAME]], ['one twice', ['text', 'text']]], writers: WRITERS, source: SOURCE,
    }, ['question', 'spaces'], [{ what: 'two at once', payload: { question: '', spaces: [NAME] }, path: '/question' }]),
    payloadOf('chat', 'a turn', 'sendMessage', { text: 'The depot moved.' }, { text: [...NO_TEXT, ['an empty text', '']], speaker: SOURCE }, ['text']),
    payloadOf('history', "a history's page", 'readHistory', {}, {}, []),
    ...Object.entries(OPENED_TOOLS).map(([name, { members }]) => payloadOf(name, `the tool ${name}`, TOOL_IDS[name as OpenedToolName], { spaces: [SPACE], ...CALLS[name as OpenedToolName] },
        { spaces: SPACES, ...Object.fromEntries(Object.entries(members as Readonly<Record<string, ToolMember>>).map(([member, spec]) => [member, offsOf(spec)])) },
        ['spaces', ...Object.entries(members as Readonly<Record<string, ToolMember>>).filter(([, spec]) => spec.required === true).map(([member]) => member)])),
];
