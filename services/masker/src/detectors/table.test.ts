// A table's cells under their headers (table.ts): tabs and Markdown pipes, a separator line skipped, the table ended by the first line
// that is none of its rows, a header's colon left to the label, a cell with no digit and no capital not read but under a town's label, a
// row longer than its header read under the headers it has; each header read once for the labels it names, as the prose reads it and by its
// first label's phrase, each line a bounded number of times; a labelled column deciding its value's role, and a header that holds a value
// read as a sheet's row (index.ts). The texts the reader's suites read are held with the spans the rules give them
// (testing/tables.recorded.json), the floor's among them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closedRead } from '../testing/detection/closedRead.ts';
import { detectAll } from './index.ts';
import { ROLE_MAX, headedCells, roleOf } from './table.ts';

/** The reader's texts recorded with the spans the rules give each, every character past ASCII written as a braced escape. */
type Recorded = {
    readonly texts: number; readonly spans: number;
    readonly entries: ReadonlyArray<{ readonly text: string; readonly spans: ReadonlyArray<readonly [string, number, number, string, string | null, string | null]> }>;
};
const unbraced = (text: string) => text.replace(/\\u\{([0-9a-f]+)\}/gu, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)));

/** Each cell with the first text it is read after: the header as the prose reads it, where a label stands in its tail. */
const cells = (text: string) => headedCells(text).cells.map((c) => [c.labels[0], text.slice(c.start, c.end)]);
const values = (text: string) => detectAll(text).map((s) => `${s.detector}:${text.slice(s.start, s.end)}${s.canonical === undefined ? '' : `=${s.canonical}`}`);

test('a tab table: each body cell under the label its header names, its spaces trimmed, a cell of no digit nor capital not read', () => {
    assert.deepEqual(cells('Account\tQty\tItem\n61209935\t12\tprinter paper\n 40518832 \t 3 \tToner'), [['Account', '61209935'], ['Account', '40518832']]);
    assert.deepEqual(cells('Name\tCity:\r\nJo\tMobile\r\nAl\tBath'), [['City', 'Mobile'], ['City', 'Bath']]);
});

test('a Markdown table: its outer pipes and its separator line are no cell', () => {
    assert.deepEqual(cells('| Name | City | ZIP |\n| --- | :---: | --- |\n| Sean | Reading | |\n| Ana | Mobile, AL | 36602 |'),
        [['City', 'Reading'], ['City', 'Mobile, AL'], ['ZIP', '36602']]);
});

test('a table ends where its lines stop: two lines that are none of its rows, or past a gap a line that heads another table; a row longer than its header reads under the headers it has', () => {
    assert.deepEqual(cells('Intro line\nCity\tZIP\nBath\t12345\nThat is all.\nThank you.\nLeeds\t99999'), [['City', 'Bath'], ['ZIP', '12345']]);
    // One line between two rows is a section's title, and the rows after it the table's ("Warehouse staff" between a register's rows).
    assert.deepEqual(cells('Intro line\nCity\tZIP\nBath\t12345\nThat is all.\nLeeds\t99999'), [['City', 'Bath'], ['ZIP', '12345'], ['City', 'Leeds'], ['ZIP', '99999']]);
    assert.deepEqual(cells('City\tZIP\nBath\t12345\nNext table:\nPhone\tCity\n07700 900123\tLeeds'), [['City', 'Bath'], ['ZIP', '12345'], ['Phone', '07700 900123'], ['City', 'Leeds']]);
    assert.deepEqual(cells('City\tZIP\nBath\t12345\tExtra 7'), [['City', 'Bath'], ['ZIP', '12345']]);
    assert.deepEqual(cells('A line with no tab, nor a pipe.'), []);
    assert.deepEqual(cells('Only\theaders'), []);
});

test('@lesson a header names two columns at least; a table\'s empty corner and a column with a tab after it are tables', () => {
    // Lines a tab only indents are no table's: "Reading" is no city under "City".
    assert.deepEqual(cells('\tCity\n\tReading is what I do on Sundays.'), []);
    assert.deepEqual(detectAll('\tCity\n\tReading is what I do on Sundays.'), []);
    // A table's empty corner over rows that name theirs, and one column with a tab after it, are tables: a rule that asked two named
    // columns would cut the values under them.
    assert.deepEqual(cells('\tSort code\nAnn Lee\t20-00-00\nBo Chan\t40-11-22'), [['Sort code', '20-00-00'], ['Sort code', '40-11-22']]);
    assert.deepEqual(cells('| | Account number |\n| --- | --- |\n| Ann Lee | 31926819 |'), [['Account number', '31926819']]);
    assert.deepEqual(cells('Date of birth\t\n12/03/1985\t\n04/11/1990\t'), [['Date of birth', '12/03/1985'], ['Date of birth', '04/11/1990']]);
});

test('the permission: a header that names no value leaves its cells alone, in lower case or with capitals', () => {
    assert.deepEqual(cells('Activity\tStatus\nreading\tready\nBath\tPending'), []);
    assert.deepEqual(values('Activity\tStatus\nreading\tready\nbath\tready'), []);
    assert.deepEqual(values('Item\tQty\nPrinter\t12'), []);
    // A header whose money word a reference's word follows reads no sum: "Payment ref" names its references.
    assert.deepEqual(values('Payment ref\tTotal amount\n40871\t1,250.00'), ['amount:1,250.00']);
});

/** The methods of a string that read it whole. */
const READ_WHOLE = new Set(['replace', 'replaceAll', 'match', 'matchAll', 'split', 'includes', 'indexOf', 'lastIndexOf', 'search', 'normalize', 'toString', 'valueOf']);
/**
 * The characters a reading takes of a text, by index, in a slice, or whole through a method that reads it whole: the text a
 * String object behind a proxy that counts them. A reader that reads a line's rest again for each line it refuses reads
 * the text's square.
 */
function charactersRead(read: (text: string) => unknown, text: string): number {
    let count = 0;
    const target = new String(text);
    const counted = new Proxy(target, {
        get(t, key) {
            if (typeof key === 'string' && /^\d+$/.test(key)) {
                count += 1;
                return t.charAt(Number(key));
            }
            if (key === 'slice') {
                return (start?: number, end?: number) => {
                    const piece = t.slice(start, end);
                    count += piece.length;
                    return piece;
                };
            }
            const value: unknown = Reflect.get(t, key, t);
            if (typeof key === 'string' && READ_WHOLE.has(key) && typeof value === 'function') {
                return (...args: unknown[]) => {
                    count += t.length;
                    return (value as (...a: unknown[]) => unknown).apply(t, args);
                };
            }
            return typeof value === 'function' ? value.bind(t) : value;
        },
    });
    read(counted as unknown as string);
    return count;
}

test('@lesson each line of a table is read a bounded number of times, whatever is refused', () => {
    // Three shapes read as headers refused one after the other -- empty Markdown rows, empty cells, an indented separator --, each of which
    // would read the separator lines after it before refusing, the square of the lines; and shapes of the same refusals: an empty header over
    // a separator line, pipes around a tab, and a tab table whose lines are all indented.
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    const shapes: ReadonlyArray<readonly [string, (length: number) => string]> = [
        ...['||\n', '| | |\n', '| | --- |\n', '| |\n| --- |\n', '|\t|\n', '\tA\n\t\n'].map((unit) => [JSON.stringify(unit), fill(unit)] as const),
        // Empty headers refused one after the other over the same long row, which each would read again.
        ['empty headers over a long row', (length) => `${fill('| |\n')(Math.floor(length / 2))}| ${'x'.repeat(Math.ceil(length / 2) - 4)} |`],
    ];
    // The reader reads the text once, whole, as its digits' view (separators.ts, readDigits: one unit for one, so that a full-width comma is a
    // comma), and its lines on that view, each a bounded number of times, which the cost suites hold linear on the process's CPU time
    // (separators.test.ts, table.sheets.test.ts). Here, that the text itself is read once.
    for (const [name, make] of shapes) {
        for (const length of [4_500, 9_000, 18_000]) {
            const read = charactersRead(headedCells, make(length));
            assert.ok(read <= length, `${name}: ${read} characters read of ${length}`);
        }
    }
    // The device counts what the reader asks for: a text read twice reads twice its length, and a method that reads it whole
    // its length.
    assert.equal(charactersRead((t) => `${t.slice(0, 10)}${t.slice(0)}${t[3]}`, 'x'.repeat(100)), 111);
    assert.equal(charactersRead((t) => `${t.replace(/x/gu, 'y')}${t.slice(0, 1)}`, 'x'.repeat(100)), 101);
});

test('@lesson the tables\' reader reads each recorded text with every span the rules gave it, and a money column\'s cells as amounts beside them', (t) => {
    // The recording is a private dataset (tools/privateDatasets.txt): where the tree leaves it out, this lesson is skipped, saying so.
    const RECORDED = closedRead(t, () => JSON.parse(readFileSync(new URL('./testing/tables.recorded.json', import.meta.url), 'utf8')) as Recorded);
    if (RECORDED === null) return;
    // The rules -- the floor's identifiers, the card, the e-mail, the domain, the amount; the IP rule's spans not counted --
    // read every recorded text as its recording holds; beside them each cell a column's money word names is an amount whole -- a sum with
    // its sign, one its comma's decimals write, a sheet's unquoted thousands' first cell, a bare total, a key's line's sum by a colon; under a
    // money word a year, an aside, a phrase or a word qualifies, a salary, the counts of "Total (items)", "Total items" and "total_count", a sum
    // of squares and an account the account's rule outranks --, pinned by entry and offsets.
    const MONEY_CELLS: ReadonlyArray<readonly [number, number, number]> = [[422, 81, 87], [423, 83, 89], [430, 73, 78], [445, 46, 47], [531, 88, 96],
        [582, 29, 37], [596, 43, 48], [597, 38, 43], [598, 37, 42], [599, 25, 33], [600, 37, 42], [601, 35, 40], [682, 8, 16], [740, 25, 30], [748, 20, 23],
        [910, 22, 25], [934, 10, 11], [934, 28, 32], [936, 16, 20]];
    // And a sum a sheet writes in full as money, a cell of its own under no money word (amount.ts, sumsAsCells): a savings account's balance.
    const SUMS_AS_CELLS: ReadonlyArray<readonly [number, number, number]> = [[93, 33, 41]];
    assert.deepEqual([RECORDED.entries.length, RECORDED.texts], [1_080, 1_080]);
    let spans = 0;
    for (const [k, entry] of RECORDED.entries.entries()) {
        const text = unbraced(entry.text);
        const read = detectAll(text).filter((s) => s.detector !== 'ip')
            .map((s) => [s.detector, s.start, s.end, s.type, s.canonical ?? null, s.last4 ?? null] as const)
            .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0].localeCompare(b[0]));
        const money = [...MONEY_CELLS, ...SUMS_AS_CELLS].filter(([at]) => at === k).map(([, start, end]) => ['amount', start, end, 'AMOUNT', null, null] as const);
        assert.deepEqual(read, [...entry.spans, ...money].sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0].localeCompare(b[0])), JSON.stringify(text.slice(0, 200)));
        spans += read.length;
    }
    assert.equal(spans, RECORDED.spans + MONEY_CELLS.length + SUMS_AS_CELLS.length);
    assert.ok(RECORDED.entries.some((e) => e.spans.some(([d]) => d === 'account')) && RECORDED.entries.some((e) => e.spans.some(([d]) => d === 'sortcode')),
        'the floor\'s rules among those recorded');
});
