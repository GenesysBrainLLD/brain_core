// The reader of a lot of real documents (lot.ts), on a lot planted in a folder of its own: read whole, refused whole with every
// problem named, and its documents cut into pages as a client cuts them. Every name and text here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_CONTENT_UNITS } from '../../packages/masker-wire/src/index.ts';
import { contentTokens, MAX_MODEL_TOKENS } from '../../services/masker/src/ner/tokens.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { pagesOf as clientPagesOf } from '../final-proof/pages.ts';
import { pagesOf, pastTheTokens, readLot, type Lot } from './lot.ts';
import { lotSummary, scoreLot, type PageLine } from './lotScore.ts';
import { lotScores, measureLot } from './run.ts';

const MAIL = 'Ada Lovelace wrote to Northgate Ltd.\nThanks, Ada\n';
const NOTICE = 'Northgate Ltd. hired Grace Hopper.\nRoom: 12\n';
const SHEET = 'Name,City\nAda Lovelace,Leeds\nGrace Hopper,York\n';

type Planted = { documents: Array<Record<string, unknown>>; answers: Record<string, Record<string, unknown>>; texts: Record<string, string>; groups: unknown; tables: unknown; embedded: unknown };

const item = (text: string, surface: string, family: string, type: string, entity: string, at = 0, cell: Record<string, number> = {}) =>
    ({ start: text.indexOf(surface, at), end: text.indexOf(surface, at) + surface.length, surface, family, type, entity, ...cell });

function planted(): Planted {
    const texts = { mail: MAIL, notice: NOTICE, sheet: SHEET };
    const row = (id: string, project: string, order: number, kind: string, file: string) => ({
        id, project, order, kind, file, pages: [file], sha256: createHash('sha256').update(texts[id as keyof typeof texts]).digest('hex'), answers: `answers/${id}.json`,
    });
    return {
        texts,
        documents: [row('mail', 'P-one', 1, 'email', 'documents/mail.txt'), row('notice', 'P-one', 2, 'notice', 'documents/notice.txt'), row('sheet', 'P-two', 1, 'people', 'documents/sheet.csv')],
        answers: {
            mail: { id: 'mail', entities: [item(MAIL, 'Ada Lovelace', 'person', 'PERSON', 'e1'), item(MAIL, 'Northgate Ltd.', 'organization', 'ORGANIZATION', 'e2'), item(MAIL, 'Ada', 'person', 'PERSON', 'e1', 40)],
                controls: [{ start: 37, end: 43, surface: 'Thanks' }], doubtful: [] },
            notice: { id: 'notice', entities: [item(NOTICE, 'Northgate Ltd.', 'organization', 'ORGANIZATION', 'e2'), item(NOTICE, 'Grace Hopper', 'person', 'PERSON', 'e3')], controls: [],
                doubtful: [{ start: 0, end: 9, surface: 'Northgate', family: 'city', type: 'LOCATION', reason: 'a town, or the firm named after it', within: [0, 14] }] },
            sheet: { id: 'sheet', entities: [item(SHEET, 'Ada Lovelace', 'person', 'PERSON', 'e1', 0, { row: 2, column: 1 }), item(SHEET, 'Leeds', 'city', 'LOCATION', 'e4', 0, { row: 2, column: 2 })],
                controls: [{ start: 0, end: 4, surface: 'Name', row: 1, column: 1 }], doubtful: [] },
        },
        groups: [{ project: 'P-one', group: true, documents: ['mail', 'notice'] }, { project: 'P-two', group: false, documents: ['sheet'] }],
        tables: { sheet: { header: 1, rows: 2, columns: ['Name', 'City'] } },
        embedded: { notice: [{ table: 1, headerRow: null, cells: [[[35, 40], [41, 43]]] }] },
    };
}

/** A planted lot written to a folder of its own, read, and the folder removed: the lot, or the refusal's message. */
function read(p: Planted): ReturnType<typeof readLot> | string {
    const dir = mkdtempSync(join(tmpdir(), 'gb-lot-'));
    try {
        mkdirSync(join(dir, 'documents'));
        mkdirSync(join(dir, 'answers'));
        for (const r of p.documents) writeFileSync(join(dir, String(r.file)), p.texts[String(r.id)] ?? '');
        for (const [id, a] of Object.entries(p.answers)) writeFileSync(join(dir, 'answers', `${id}.json`), JSON.stringify(a));
        writeFileSync(join(dir, 'documents.jsonl'), p.documents.map((r) => JSON.stringify(r)).join('\n'));
        for (const [name, value] of [['groups.json', p.groups], ['tables.json', p.tables], ['embedded.json', p.embedded]] as const) writeFileSync(join(dir, name), JSON.stringify(value));
        return readLot(dir);
    } catch (error) {
        return String((error as Error).message);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

test('a lot is read whole: its documents in each project\'s order, each answer at its offsets, the doubtful items with their container, its tables and its grids\' cells', () => {
    const lot = read(planted());
    assert.ok(typeof lot !== 'string', String(lot));
    assert.deepEqual(lot.projects, [{ id: 'P-one', group: true, documents: ['mail', 'notice'] }, { id: 'P-two', group: false, documents: ['sheet'] }]);
    assert.deepEqual(lot.documents.map((d) => [d.id, d.kind, d.entities.length, d.controls.length, d.doubtful.length, d.pages.length]), [['mail', 'email', 3, 1, 0, 1], ['notice', 'notice', 2, 0, 1, 1], ['sheet', 'people', 2, 1, 0, 1]]);
    const [mail, notice, sheet] = lot.documents;
    assert.deepEqual(mail!.entities.map((e) => [MAIL.slice(e.start, e.end), e.family, e.entity]), [['Ada Lovelace', 'person', 'e1'], ['Northgate Ltd.', 'organization', 'e2'], ['Ada', 'person', 'e1']]);
    assert.deepEqual(notice!.doubtful[0]!.within, [0, 14]);
    assert.deepEqual(notice!.cells.map(([start, end]) => NOTICE.slice(start, end)), ['Room:', '12']);
    assert.deepEqual([sheet!.entities[1]!.row, sheet!.entities[1]!.column, sheet!.controls[0]!.row], [2, 2, 1]);
    assert.deepEqual(lot.tables, [{ document: 'sheet', header: 1, columns: ['Name', 'City'] }]);
});

// @lesson -- red with any check of the reader dropped (lot.ts, readLot, answersOf, stretchProblem, readingProblem, cellsOf): a lot read
// on another text than its answers', or with an answer no count can place, would be scored, and its counts stand on nothing.
test('@lesson a lot is refused whole, every problem named: a row without its fields, a text not its row\'s, a document listed twice, an answer of another document or without its lists, an item that is no object, offsets outside the text each way, a surface off its offsets, a family no category, a type not its family\'s, an item without its entity, a doubtful item without its reason or its container, two due items over one letter, a project not its rows, a table of no document or no header, a cell no stretch each way, a cell\'s place no positive integer', () => {
    const p = planted();
    p.texts.mail = MAIL.replace('Thanks', 'Thank!');
    p.answers.notice = { ...p.answers.notice, id: 'other' };
    const sheet = p.answers.sheet!;
    const [ada, leeds] = sheet.entities as Array<Record<string, unknown>>;
    sheet.entities = [ada, { ...ada, end: 13, surface: 'Ada' }, { ...ada, surface: 'Ada Lovelac' }, { ...leeds, family: 'town' }, { ...leeds, type: 'PERSON' }, { ...ada, entity: '' }, { ...leeds, row: 0 },
        { ...leeds, start: 23, end: 23, surface: '' }, 7, { ...leeds, start: -1, end: 4, surface: 'Name' }, { ...leeds, start: 23.5 }, { ...leeds, start: 42, end: 99, surface: 'York\n' }];
    sheet.doubtful = [{ start: 0, end: 4, surface: 'Name', family: 'person', type: 'PERSON' }, { start: 5, end: 9, surface: 'City', family: 'city', type: 'LOCATION', reason: 'a title', within: [5] }];
    p.documents.push({ ...p.documents[2]! }, { id: 'loose', project: 'P-two', order: 2, file: 'documents/loose.txt', answers: 'answers/loose.json' });
    p.texts.memo = 'Memo.\n';
    p.documents.push({ id: 'memo', project: 'P-three', order: 1, kind: 'note', file: 'documents/memo.txt', pages: ['documents/memo.txt'], sha256: createHash('sha256').update('Memo.\n').digest('hex'), answers: 'answers/memo.json' });
    p.answers.memo = { id: 'memo', entities: [], controls: [] };
    p.groups = [{ project: 'P-one', group: true, documents: ['notice', 'mail'] }];
    p.tables = { ghost: { header: 1, columns: [] }, sheet: { header: 0, columns: [] } };
    p.embedded = { sheet: [{ table: 1, cells: [[[30, 99], [-1, 3], [5, 2]]] }] };
    const message = read(p);
    assert.ok(typeof message === 'string');
    assert.deepEqual(message.split('\n').slice(1).sort(), [
        'mail: its text is not the one its row\'s sha256 names', 'sheet: listed twice', 'loose: a row without its file, answers, project, order or kind',
        'notice: its answers are not its own, or lack entities, controls or doubtful items', 'memo: its answers are not its own, or lack entities, controls or doubtful items',
        'sheet: entity "Ada Lovelac" at 10: its surface is not the text at its offsets', 'sheet: entity "Leeds" at 23: "town" is no family of the profile',
        'sheet: entity "Leeds" at 23: "PERSON" is not the tag type of city', 'sheet: entity "Ada Lovelace" at 10: no entity',
        'sheet: entity "Leeds" at 23: a row, column or table that is no positive integer', 'sheet: entity "" at 23: offsets outside the text', 'sheet: entity ? at ?: not an object',
        'sheet: entity "Name" at -1: offsets outside the text', 'sheet: entity "Leeds" at 23.5: offsets outside the text', 'sheet: entity "York\\n" at 42: offsets outside the text',
        'sheet: doubtful item "Name" at 0: no reason, or a container that is no pair of offsets', 'sheet: doubtful item "City" at 5: no reason, or a container that is no pair of offsets',
        'sheet: two due items over one stretch at 10', 'P-one: its documents are not the rows of its project in their order', 'sheet: its project is in no group', 'memo: its project is in no group',
        'ghost: a table of no document, or without its header\'s record', 'sheet: a table of no document, or without its header\'s record',
        'sheet: a cell that is no stretch of its text', 'sheet: a cell that is no stretch of its text', 'sheet: a cell that is no stretch of its text',
    ].sort());
});

// @lesson -- red with a page cut otherwise than a client cuts it, at another offset than its text's, or with a letter on no page (lot.ts,
// pagesOf): a page no client sends, or an item scored on another text's offsets.
test('@lesson a document\'s pages are a client\'s: cut at the last line\'s end within a page\'s units, each at its offset, the break between two on neither; within the units, one page', () => {
    const line = 'Ada Lovelace wrote the ledger of Northgate Ltd. on bench 12.';
    const text = Array.from({ length: Math.ceil((2.5 * MAX_CONTENT_UNITS) / (line.length + 1)) }, (_, k) => `${line} ${k}`).join('\n');
    const read = (() => { try { return pagesOf(text); } catch (error) { return String(error); } })();
    assert.ok(Array.isArray(read), String(read));
    const pages = read as ReturnType<typeof pagesOf>;
    assert.deepEqual(pages.map((p) => p.text), clientPagesOf([text]), 'the client\'s pages');
    assert.ok(pages.length === 3 && pages.every((p) => p.text.length <= MAX_CONTENT_UNITS && text.slice(p.start, p.start + p.text.length) === p.text));
    pages.slice(1).forEach((p, k) => assert.equal(text.slice(pages[k]!.start + pages[k]!.text.length, p.start), '\n', 'the break on neither page'));
    assert.equal(pages.at(-1)!.start + pages.at(-1)!.text.length, text.length);
    assert.deepEqual(pagesOf('short\n'), [{ start: 0, text: 'short\n' }], 'a text within the units is one page');
});

// @lesson -- red with a page past the tokens cut by them, or pastTheTokens counting units (lot.ts): a page a client sends whole, read by
// the masker in pieces, is said as one.
test('@lesson a page within the units and past the model\'s tokens is one page, as a client sends it, and pastTheTokens names it', () => {
    const line = Array.from({ length: 12 }, (_, k) => `x${k}y z${k}w`).join(' ');
    const text = Array.from({ length: Math.ceil((MAX_CONTENT_UNITS - 100) / (line.length + 1)) }, () => line).join('\n');
    assert.ok(text.length <= MAX_CONTENT_UNITS && contentTokens(text) > MAX_MODEL_TOKENS, `a text within the units and past the tokens: ${text.length}, ${contentTokens(text)}`);
    assert.deepEqual(pagesOf(text), [{ start: 0, text }]);
    const sparse = 'Ada wrote to the board about the garden. '.repeat(300);
    assert.ok(sparse.length > MAX_MODEL_TOKENS && contentTokens(sparse) <= MAX_MODEL_TOKENS, 'the control: past the bound in units, within it in tokens');
    assert.deepEqual([pastTheTokens(text), pastTheTokens('Ada wrote.'), pastTheTokens(sparse)], [true, false, false]);
});

// @lesson -- red with a later page masked alone, knowing nothing its earlier pages claimed, or handed what it claims itself, or with a
// span's readings or its page's place left out of its line (run.ts, measureLot, measuredLine): the route hands a document's later pages
// its earlier ones' identities, a family is read from the readings alone, and a page at the offset its line names.
test('@lesson a lot measured on the double: a line a page with its place and each span\'s readings, a later page handed the name identities its earlier pages claimed, and the score made from the lines alone', async () => {
    const pages = ['Ada Lovelace signed for Northgate.\n', 'Ada Lovelace paid.\n'];
    const text = pages.join('');
    const lot: Lot = { projects: [{ id: 'P', group: false, documents: ['d'] }], tables: [], documents: [{
        id: 'd', project: 'P', order: 1, kind: 'letter', text, cells: [], controls: [], doubtful: [], pages: [{ start: 0, text: pages[0]! }, { start: pages[0]!.length, text: pages[1]! }],
        entities: [{ start: 0, end: 12, surface: 'Ada Lovelace', family: 'person', type: 'PERSON', entity: 'e1' }, { start: 24, end: 33, surface: 'Northgate', family: 'organization', type: 'ORGANIZATION', entity: 'e2' },
            { start: 35, end: 47, surface: 'Ada Lovelace', family: 'person', type: 'PERSON', entity: 'e1' }],
    }] };
    const dir = mkdtempSync(join(tmpdir(), 'gb-lot-measure-'));
    try {
        const file = join(dir, 'lot.jsonl');
        writeFileSync(file, '');
        await measureLot(lot, nerDouble({ names: [{ surface: 'Ada Lovelace', category: 'person' }, { surface: 'Northgate', category: 'organization' }] }), file);
        const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as PageLine & { knownGiven: number; known?: Array<[string, string]> });
        assert.deepEqual(lines.map((l) => [l.id, l.knownGiven]), [['d/p1', 0], ['d/p2', 2]], 'the second page handed the two names the first claimed');
        assert.deepEqual(lines.map((l) => [l.start, l.length]), [[0, pages[0]!.length], [pages[0]!.length, pages[1]!.length]], 'each line names its page\'s place');
        assert.deepEqual(lines[1]!.known!.map(([, type]) => type).sort(), ['ORGANIZATION', 'PERSON']);
        assert.deepEqual(lines[0]!.readings, [['person', ['person']], ['organization', ['organization']]]);
        const score = scoreLot(lot, new Map(lines.map((l) => [l.id, l])));
        assert.deepEqual([score.total.due, score.total.masked, score.total.wrongFamily, score.identities.entities, score.identities.split], [3, 3, 0, 1, 0]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// @lesson -- red with the readings named and left unread, read where none is named, or the summary of a lot read under its answers' title
// (run.ts, lotScores; lotScore.ts, lotSummary): a lot whose readings are named is scored both ways, each under its own title.
test('@lesson a lot\'s scores come both ways where a file of its readings is named, as its answers write it and as the readings read it, and one way where none is', async () => {
    const text = 'Ada Lovelace signed act 12-3.\n';
    const lot: Lot = { projects: [{ id: 'P', group: false, documents: ['d'] }], tables: [], documents: [{
        id: 'd', project: 'P', order: 1, kind: 'letter', text, cells: [], controls: [], doubtful: [], pages: [{ start: 0, text }],
        entities: [{ start: 0, end: 12, surface: 'Ada Lovelace', family: 'person', type: 'PERSON', entity: 'e1' }, { start: 24, end: 28, surface: '12-3', family: 'other_reference', type: 'IDENTIFIER', entity: 'e2' }],
    }] };
    const dir = mkdtempSync(join(tmpdir(), 'gb-lot-read-'));
    try {
        const file = join(dir, 'lot.jsonl');
        writeFileSync(file, '');
        await measureLot(lot, nerDouble({ names: [{ surface: 'Ada Lovelace', category: 'person' }] }), file);
        const lines = new Map(readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { const x = JSON.parse(l) as PageLine; return [x.id, x] as const; }));
        writeFileSync(join(dir, 'readings.json'), JSON.stringify([{ document: 'd', start: 24, end: 28, due: false }]));
        const both = lotScores(lot, lines, join(dir, 'readings.json'));
        assert.deepEqual(Object.keys(both), ['lot', 'lot-read']);
        assert.deepEqual([both.lot!.total.due, both.lot!.total.clear, both['lot-read']!.total.due, both['lot-read']!.total.clear], [2, 1, 1, 0]);
        assert.deepEqual(Object.keys(lotScores(lot, lines, undefined)), ['lot']);
        assert.deepEqual((() => { try { return Object.keys(lotScores(lot, lines, '')); } catch (error) { return String(error); } })(), ['lot'], 'an empty name, none');
        assert.ok(lotSummary(both['lot-read']!, true).startsWith('## The real documents, with their readings'));
        assert.ok(lotSummary(both.lot!).startsWith('## The real documents\n'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
