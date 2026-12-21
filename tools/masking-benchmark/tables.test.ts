// The tables' prototype (tables.ts), the benchmark's alone: a comma-separated text's records and values at their offsets, a row's text
// each value after its title, a row's spans read back onto the document, and a table's items and times whole and row by row, measured by
// turns on the masker's double (run.ts, measureTables). Every name and text here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import type { Lot, LotDocument } from './lot.ts';
import { measureTables } from './run.ts';
import { recordsOf, rowTextsOf, scoreTables, spansBack, tablesSummary, type TableLine } from './tables.ts';

const SHEET = 'Ledger of payees\r\nName,Town,Note\r\n"Lovelace, Ada",Leeds,"said ""yes"""\r\nGrace Hopper,,ok\r\n';

function sheetDocument(): LotDocument {
    const at = (surface: string) => SHEET.indexOf(surface);
    return {
        id: 'sheet', project: 'P', order: 1, kind: 'payment', text: SHEET, pages: [{ start: 0, text: SHEET }], cells: [], controls: [], doubtful: [],
        entities: [
            { start: at('Lovelace, Ada'), end: at('Lovelace, Ada') + 13, surface: 'Lovelace, Ada', family: 'person', type: 'PERSON', entity: 'e1', row: 3, column: 1 },
            { start: at('Leeds'), end: at('Leeds') + 5, surface: 'Leeds', family: 'city', type: 'LOCATION', entity: 'e2', row: 3, column: 2 },
            { start: at('Grace Hopper'), end: at('Grace Hopper') + 12, surface: 'Grace Hopper', family: 'person', type: 'PERSON', entity: 'e3', row: 4, column: 1 },
        ],
    };
}

// @lesson -- red with a quoted field's comma or doubled quote read as a field's end, a CRLF read as two ends, an empty field or a
// closing comma lost, or a quote never closed read past (tables.ts, recordsOf): a value's offsets would stand on another text.
test('@lesson a comma-separated text\'s records and values at their offsets: a quoted value inside its quotes, its comma and doubled quote its own; CRLF or LF ends a record; an empty value kept', () => {
    const valuesOf = (text: string): unknown => {
        try { return recordsOf(text).map((r) => r.fields.map(([start, end]) => text.slice(start, end))); } catch (error) { return String(error); }
    };
    assert.deepEqual(valuesOf(SHEET), [
        ['Ledger of payees'], ['Name', 'Town', 'Note'], ['Lovelace, Ada', 'Leeds', 'said ""yes""'], ['Grace Hopper', '', 'ok'],
    ]);
    assert.deepEqual(recordsOf(SHEET).map((r) => r.number), [1, 2, 3, 4]);
    assert.deepEqual([valuesOf('a,b,\nc'), valuesOf('a,b,')], [[['a', 'b', ''], ['c']], [['a', 'b', '']]], 'a closing comma ends with an empty value, at a line\'s end or the text\'s');
    assert.throws(() => recordsOf('a,"b\nc'), /never closed/u);
    assert.throws(() => recordsOf('"a"b,c'), /runs on into its record/u);
});

// @lesson -- red with a value after another column's title, an empty value written, a piece off its value's offsets, or the header
// read as a row (tables.ts, rowTextsOf): each value stands after its column's title, read beside its column's words.
test('@lesson a table row by row: each record before and at its header alone, as written; every later one a line a value that holds a letter or digit, after its column\'s title, each piece where its value stands', () => {
    const doc = sheetDocument();
    const rows = rowTextsOf(doc, { document: 'sheet', header: 2, columns: [] });
    assert.deepEqual(rows.map((r) => r.text), ['Ledger of payees', 'Name,Town,Note', 'Name: Lovelace, Ada\nTown: Leeds\nNote: said ""yes""', 'Name: Grace Hopper\nNote: ok']);
    for (const r of rows) for (const p of r.pieces) assert.equal(r.text.slice(p.at, p.at + p.end - p.start), SHEET.slice(p.start, p.end));
});

// @lesson -- red with a span read back past its piece, one over a title alone placed, or one over two values kept whole across them
// (tables.ts, spansBack).
test('@lesson a row\'s span is read back onto the document piece by piece: one over two values two spans, one over a title alone counted apart', () => {
    const row = rowTextsOf(sheetDocument(), { document: 'sheet', header: 2, columns: [] })[2]!;
    const at = (s: string) => row.text.indexOf(s);
    const read = spansBack(row, [{ start: at('Lovelace'), end: at('Lovelace') + 13, tag: 'a' }, { start: at('Town'), end: at('Town') + 4, tag: 'b' }, { start: at('Leeds'), end: at('said') + 4, tag: 'c' }]);
    assert.deepEqual(read.spans.map((s) => [SHEET.slice(s.start, s.end), s.tag]), [['Lovelace, Ada', 'a'], ['Leeds', 'c'], ['said', 'c']]);
    assert.equal(read.titles, 1);
});

const tag = (n: number) => `[PERSON_${n.toString(16).padStart(16, '0')}]`;
const lineOf = (repeat: number, way: 'whole' | 'rows', index: number, text: string, spans: ReadonlyArray<readonly [string, string, string]>, ms: number): TableLine => ({
    repeat, table: 'sheet', way, index, id: `sheet/${way}/${index}`, sha256: createHash('sha256').update(text).digest('hex'), refused: null, ms, timings: { ner: ms / 2 },
    ...(way === 'whole' ? { start: 0, length: text.length } : {}),
    spans: spans.map(([surface, type, written]) => [text.indexOf(surface), text.indexOf(surface) + surface.length, type, written, 'ner'] as const), readings: spans.map(() => [null, []] as const),
});

// @lesson -- red with a repetition masked otherwise taken, an item masked one way alone counted for the other, or the times read from one
// repetition (tables.ts, scoreTables).
test('@lesson a table\'s items whole and row by row: each way\'s outcomes, the items one way masks and the other leaves, the median time of the repetitions; a repetition masked or read otherwise refused', () => {
    const doc = sheetDocument();
    const lot: Lot = { documents: [doc], projects: [{ id: 'P', group: false, documents: ['sheet'] }], tables: [{ document: 'sheet', header: 2, columns: [] }] };
    const rows = rowTextsOf(doc, lot.tables[0]!);
    const lines = (repeat: number, ms: number): TableLine[] => [
        lineOf(repeat, 'whole', 0, SHEET, [['Leeds', 'LOCATION', tag(2)], ['Grace Hopper', 'PERSON', tag(3)]], ms),
        lineOf(repeat, 'rows', 1, rows[0]!.text, [], 1), lineOf(repeat, 'rows', 2, rows[1]!.text, [], 1),
        lineOf(repeat, 'rows', 3, rows[2]!.text, [['Lovelace, Ada', 'PERSON', tag(1)], ['Leeds', 'LOCATION', tag(2)]], ms), lineOf(repeat, 'rows', 4, rows[3]!.text, [], ms),
    ];
    const read = scoreTables(lot, [...lines(0, 10), ...lines(1, 30), ...lines(2, 20)]).sheet as { whole: { tally: { masked: number }; ms: number[] }; rows: { tally: { masked: number } }; gainedItems: string[]; lostItems: string[]; medianMs: { whole: number; rows: number } };
    assert.deepEqual([read.whole.tally.masked, read.rows.tally.masked, read.gainedItems, read.lostItems], [2, 2, ['person: Lovelace, Ada'], ['person: Grace Hopper']], 'an item masked both ways neither gained nor lost');
    assert.deepEqual([read.whole.ms, read.medianMs], [[10, 30, 20], { whole: 20, rows: 42 }]);
    const other = [...lines(0, 10), ...lines(1, 10).map((l) => (l.way === 'whole' ? { ...l, spans: [], readings: [] } : l))];
    assert.throws(() => scoreTables(lot, other), /sheet whole 0: repetition 1 masked otherwise than the first/u);
    // The same spans read otherwise: a person's span read as a city in one repetition alone.
    const readOtherwise = [...lines(0, 10), ...lines(1, 10).map((l) => (l.way === 'rows' && l.index === 3 ? { ...l, readings: [['city', ['city']], [null, []]] as TableLine['readings'] } : l))];
    assert.throws(() => scoreTables(lot, readOtherwise), /sheet rows 3: repetition 1 masked otherwise than the first/u);
});

// @lesson -- red with a way's texts of a repetition taken as they come (tables.ts, scoreTables): a repetition short of a row, holding one
// twice or another's, or its spans without their readings, summed into the medians.
test('@lesson before any sum each way of each repetition holds its texts exactly: a row missing, a row twice, a text not its own or spans without their readings, refused', () => {
    const doc = sheetDocument();
    const lot: Lot = { documents: [doc], projects: [{ id: 'P', group: false, documents: ['sheet'] }], tables: [{ document: 'sheet', header: 2, columns: [] }] };
    const rows = rowTextsOf(doc, lot.tables[0]!);
    const lines = (repeat: number): TableLine[] => [lineOf(repeat, 'whole', 0, SHEET, [], 10), ...[1, 2, 3, 4].map((k) => lineOf(repeat, 'rows', k, rows[k - 1]!.text, [], 5))];
    assert.doesNotThrow(() => scoreTables(lot, [...lines(0), ...lines(1)]), 'the control: every text once, each its own');
    const missing = [...lines(0), ...lines(1).filter((l) => !(l.way === 'rows' && l.index === 3))];
    assert.throws(() => scoreTables(lot, missing), /sheet rows: repetition 1 holds other texts than its 4, each once/u);
    assert.throws(() => scoreTables(lot, [...lines(0), ...lines(1), lineOf(1, 'rows', 4, rows[3]!.text, [], 5)]), /sheet rows: repetition 1 holds other texts than its 4, each once/u);
    const foreign = [...lines(0), ...lines(1).map((l) => (l.way === 'rows' && l.index === 4 ? lineOf(1, 'rows', 4, 'Name: Someone else', [], 5) : l))];
    assert.throws(() => scoreTables(lot, foreign), /sheet rows 4: repetition 1 measured another text/u);
    const bare = [...lines(0), ...lines(1).map((l) => (l.way === 'rows' && l.index === 3 ? { ...lineOf(1, 'rows', 3, rows[2]!.text, [['Leeds', 'LOCATION', tag(2)]], 5), readings: undefined } : l))];
    assert.throws(() => scoreTables(lot, bare), /sheet rows 3: spans without their readings/u);
});

// @lesson -- red with a header's or a preamble's record read by its values' bounds (tables.ts, recordsOf, rowTextsOf): its outer quotes
// lost, the row sent otherwise than written.
test('@lesson a header and the records before it are sent as written, their first and last fields\' quotes with them', () => {
    const text = '"Payees, 2031"\r\n"Name","Note"\r\nAda,ok\r\n';
    const doc = { ...sheetDocument(), text, pages: [{ start: 0, text }], entities: [] };
    assert.deepEqual(rowTextsOf(doc, { document: 'sheet', header: 2, columns: [] }).map((r) => r.text), ['"Payees, 2031"', '"Name","Note"', 'Name: Ada\nNote: ok']);
    assert.deepEqual(recordsOf(text).map((r) => text.slice(...r.raw)), ['"Payees, 2031"', '"Name","Note"', 'Ada,ok']);
});

// @lesson -- red with a table's row written from another way's, another table's or another column's numbers, or its ratio the
// whole's over the rows' (tables.ts, tablesSummary): the report's table of the tables is this summary.
test('@lesson the tables\' summary writes each table\'s items, each way\'s outcomes, the items one way alone masks, the false positives and titles, the texts, the median times and their ratio, and each family\'s items masked each way', () => {
    const doc = sheetDocument();
    const lot: Lot = { documents: [doc], projects: [{ id: 'P', group: false, documents: ['sheet'] }], tables: [{ document: 'sheet', header: 2, columns: [] }] };
    const rows = rowTextsOf(doc, lot.tables[0]!);
    const lines = (repeat: number, ms: number): TableLine[] => [
        lineOf(repeat, 'whole', 0, SHEET, [['Note', 'PERSON', tag(4)], ['Leeds', 'LOCATION', tag(2)], ['Grace Hopper', 'PERSON', tag(3)]], ms),
        lineOf(repeat, 'rows', 1, rows[0]!.text, [], 1), lineOf(repeat, 'rows', 2, rows[1]!.text, [], 1),
        lineOf(repeat, 'rows', 3, rows[2]!.text, [['Lovelace, Ada', 'PERSON', tag(1)], ['Town', 'LOCATION', tag(5)]], ms), lineOf(repeat, 'rows', 4, rows[3]!.text, [], ms),
    ];
    const summary = tablesSummary(scoreTables(lot, [...lines(0, 10), ...lines(1, 30), ...lines(2, 20)])).split('\n');
    assert.ok(summary.includes('| sheet | 3 | 2, 0, 1 | 1, 0, 2 | 1 | 2 | 1, 0 (1) | 1, 4 | 20, 42 (2.10) | 10, 21 |'), summary.join('\n'));
    assert.ok(summary.includes('- sheet: person 1/1 of 2; city 1/0 of 1'), summary.join('\n'));
});

// @lesson -- red with the two ways read in one order every repetition, or a table's page read row by row (run.ts, measureTables): the
// first way read carries the runtime's warming, and turns share it.
test('@lesson the tables\' measure reads each table whole and row by row by turns, a line a text with its repetition, its way and its time', async () => {
    const doc = sheetDocument();
    const lot: Lot = { documents: [doc], projects: [{ id: 'P', group: false, documents: ['sheet'] }], tables: [{ document: 'sheet', header: 2, columns: [] }] };
    const dir = mkdtempSync(join(tmpdir(), 'gb-tables-'));
    try {
        const file = join(dir, 'tables.jsonl');
        writeFileSync(file, '');
        await measureTables(lot, nerDouble({ names: [{ surface: 'Grace Hopper', category: 'person' }] }), file, 2);
        const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as TableLine);
        assert.deepEqual(lines.map((l) => `${l.repeat} ${l.way} ${l.index}`), ['0 whole 0', '0 rows 1', '0 rows 2', '0 rows 3', '0 rows 4', '1 rows 1', '1 rows 2', '1 rows 3', '1 rows 4', '1 whole 0']);
        assert.ok(lines.every((l) => typeof l.ms === 'number' && typeof l.timings?.ner === 'number' && Object.values(l.timings).some((v) => v > 0)), 'each text timed, its stages\' times read');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
