// The sheets on a page (table.ts), each form with its test: every mark but the tab -- a comma, a comma and a space, a semicolon, bare
// pipes, quoted fields, a decimal comma, a full-width comma, columns aligned with spaces, a key and its value parted by a comma or a
// semicolon --; a header over several lines -- broken, two header lines, a header cell or a data cell quoted over lines, a Markdown header
// over two rows --; a header apart from its rows on its page. Each read as a tab table's cells are, each value after its column's label by
// its detector's own rule, a money column's cells as amounts; the permission that keeps prose no sheet; and the reading's bound, on the
// process's CPU time. And a key and its value on their line, its key a label whole, read as "<key>: <value>" whatever the lines around it hold.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abaRoutingValid } from './checksums.ts';
import { detectAll } from './index.ts';
import { headedCells } from './table.ts';
import { assertLinear } from '../testing/cost.ts';
import { closedRead } from '../testing/detection/closedRead.ts';
import { privateTexts } from '../testing/privateTexts.ts';

const cells = (text: string) => headedCells(text).cells.map((c) => [c.labels[0], text.slice(c.start, c.end)]);
const values = (text: string) => detectAll(text).map((s) => `${s.detector}:${text.slice(s.start, s.end)}`);
/** The values the detectors read in a text, by detector, in the text's order. */
const of = (text: string, ...detectors: string[]) => detectAll(text).filter((s) => detectors.includes(s.detector)).map((s) => text.slice(s.start, s.end));

/** A payroll's rows, a header first: the values only a label reads -- a date of birth, an account, a sort code, a salary. */
const PAYROLL = [
    ['Name', 'Date of birth', 'Account number', 'Sort code', 'Salary'],
    ['Ann Lee', '14/03/1985', '31926819', '60-16-13', '38500.00'],
    ['Bo Chan', '02/11/1979', '55779911', '20-32-14', '42750.00'],
] as const;
const written = (mark: string, rows: ReadonlyArray<readonly string[]> = PAYROLL, quote = '', end = '\n') => rows.map((r) => r.map((c) => `${quote}${c}${quote}`).join(mark)).join(end);
const LABELLED = ['dob', 'account', 'sortcode', 'amount'];
const PAID = ['14/03/1985', '31926819', '60-16-13', '38500.00', '02/11/1979', '55779911', '20-32-14', '42750.00'];

test('the permission of a header\'s lines: a line under the first joins it only where together they name a label the first does not, and holds no digit', () => {
    // Names and towns under "Name" and "City": rows, not a header's second line -- the header with them names no more.
    assert.deepEqual(cells('Name\tCity\nAnn\tBath\nBo\tLeeds'), [['City', 'Bath'], ['City', 'Leeds']]);
    assert.deepEqual(cells('Name,City\nAnn,Bath\nBo,Leeds'), [['City', 'Bath'], ['City', 'Leeds']]);
    // A line that holds a digit is a row, whatever it names.
    assert.deepEqual(cells('Code\tDate of\nbirth 2\tA1\nB2\t24/06/1985'), []);
});

/** Each detector's key, a value only its label reads, and the detector that reads it after "<key>: ". */
const KEYED: ReadonlyArray<readonly [key: string, value: string, detector: string]> = [
    ['Date of birth', '02/11/1988', 'dob'], ['DOB', '14/03/1985', 'dob'], ['Born', '14 March 1985', 'dob'],
    ['Account number', '31926819', 'account'], ['Sort code', '60-16-13', 'sortcode'], ['Routing number', '021000021', 'routing'],
    ['VAT', 'GB123456789', 'vat'], ['City', 'Leeds', 'place'], ['Country', 'France', 'place'], ['Place of birth', 'Wells', 'place'],
    ['ZIP code', '90210', 'address'], ['Salary', '38,500.00', 'amount'], ['Total', '1,274', 'amount'], ['Balance', '1,402.50', 'amount'],
];
/** The marks of a key and its value: a comma, a semicolon or a bar, each with or without spaces around it. */
const KEY_MARKS = [',', ', ', ';', '; ', ' ;', '|', ' | '];
const IBAN = 'DE89370400440532013000';
const MAIL = 'ada.l@example.net';

test('a text\'s cells stand in its order, each apart from the others or the other itself: a key\'s value over two of a sheet\'s cells gives way to them', () => {
    for (const text of [
        'Item,Amount,Balance\nRent,850.00,1,402.50\nTotal,1,250.00',
        'Name,Date of birth\nAnn Lee,14/03/1985\nSort code,60-16-13\nDate of birth,02/11/1988',
        `Date of birth;02/11/1988\nName;Date of birth;City\nAnn Lee;14/03/1985;Leeds\nTotal;1,274;x\nIBAN;${IBAN}`,
    ]) {
        const all = headedCells(text).cells;
        for (let k = 1; k < all.length; k++) {
            const [a, b] = [all[k - 1]!, all[k]!];
            assert.ok(a.start < b.start ? a.end <= b.start : a.start === b.start && a.end === b.end, `${JSON.stringify(text)}: ${a.start}-${a.end} and ${b.start}-${b.end}`);
        }
    }
    // The sheet's reading of such a row stands, its thousands unquoted a cell too many: "1" under "Amount" is a sum its column names,
    // "250.00" under "Balance" one too, and nothing of the total stays in clear.
    assert.deepEqual(of('Item,Amount,Balance\nRent,850.00,1402.50\nTotal,1,250.00', 'amount'), ['850.00', '1402.50', '1', '250.00']);
});

test('@lesson a bracket left open is a clause\'s: a sentence a comma cuts inside its brackets heads no sheet', () => {
    // The clause's rule that reads a bracket left open alone: read as a header, "Send us your details (name" and "date of birth" over a
    // deadline would read it as a date of birth.
    const text = 'Send us your details (name, date of birth\nand account number) by Friday, 31 March 2026';
    assert.deepEqual(cells(text), []);
    assert.deepEqual(values(text), []);
    // The control: a header's bracket closed in its cell is a name's.
    assert.deepEqual(cells('Name (in full), date of birth\nAnn Lee, 31 March 1986'), [['date of birth', '31 March 1986']]);
});

// A header written twice, ZIP+4, a Markdown row and a tab, a place's record, JSON, YAML and quoted values, and the seam between a sheet of
// keys and its lines' reading.

/** Each detector a JSON or a YAML key names, by its key's words, its snake case and its camel case, and a value only its label reads. */
const PAIRED: ReadonlyArray<readonly [key: string, snake: string, camel: string, value: string, detector: string]> = [
    ['Date of birth', 'date_of_birth', 'dateOfBirth', '14/03/1972', 'dob'], ['Account number', 'account_number', 'accountNumber', '31926819', 'account'],
    ['Sort code', 'sort_code', 'sortCode', '60-16-13', 'sortcode'], ['Phone number', 'phone_number', 'phoneNumber', '07700 900123', 'phone'],
    ['Postcode', 'post_code', 'postCode', 'LS1 4AB', 'address'], ['ZIP code', 'zip_code', 'zipCode', '94110', 'address'],
    ['Routing number', 'routing_number', 'routingNumber', '021000021', 'routing'], ['VAT number', 'vat_number', 'vatNumber', 'GB123456789', 'vat'],
];

// A Markdown table's first pair in its header row; each guard of a place's record alone; each key of a manifest's dependencies.

test('@lesson a manifest\'s dependencies are packages and versions, each key of its list: npm\'s, Yarn\'s and Bower\'s, Composer\'s -- its links where they name packages by their vendors --, a lock file\'s, pnpm\'s; a key that holds one of its words is no manifest\'s', () => {
    // A case for each form of the list, a package named by a role word and a version its role reads: '"resolutions": {"tip": "0.15"}' holds
    // no tip.
    const manifest = (key: string) => `{\n  "name": "test-app",\n  "${key}": {\n    "tip": "0.15",\n    "fee": "1.50"\n  }\n}`;
    for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides', 'resolutions', 'require', 'require-dev', 'requires']) {
        assert.deepEqual(values(manifest(key)), [], key);
        // A record under such a key is no manifest's: a value no version writes, a number unquoted, or no version among its strings.
        for (const record of [`{"name": "Ann Lee", "${key}": {"account_number": "31926819", "salary": 52417}}`,
            `{"name": "Ann Lee", "${key}": {"account_number": "31926819", "sort_code": "20-00-00"}}`, `{"${key}": {"customer": "Ann Lee", "balance": "1250.40", "account_number": "31926819"}}`]) {
            assert.deepEqual(of(record, 'account'), ['31926819'], record);
        }
    }
    // Composer's links are a manifest's where they name packages by their vendors, as Composer names each; a record's otherwise, words any
    // record writes, its values read.
    for (const key of ['conflict', 'replace', 'provide']) {
        assert.deepEqual(values(`{\n  "${key}": {\n    "acme/tip": "0.15",\n    "acme/fee": "1.50"\n  }\n}`), [], key);
        const record = `{"event": "sync", "${key}": {"customer": "Ann Lee", "account_number": "31926819", "monthly_salary": 4120}}`;
        assert.deepEqual([of(record, 'account'), of(record, 'amount')], [['31926819'], ['4120']], record);
        // A record's first key a slash writes, its object on the next line or in a dict's quotes, is no manifest: a link's version follows
        // each key of Composer's, and every key is a package's.
        for (const text of [`{"event": "sync", "${key}": {"date/time": "x", "account_number": "31926819", "monthly_salary": 4120}}`,
            `{"event": "sync", "${key}":\n  {"km/h": "2024-01-01", "account_number": "31926819", "monthly_salary": 4120}}`,
            `{'event': 'sync', '${key}': {'a/c': 'x', 'account_number': '31926819', 'monthly_salary': 4120}}`]) {
            assert.deepEqual([of(text, 'account'), of(text, 'amount')], [['31926819'], ['4120']], text);
        }
        assert.deepEqual(values(`{\n  "${key}":\n  {\n    "acme/tip": "0.15",\n    "acme/fee": "1.50"\n  }\n}`), [], key);
        assert.deepEqual(values(`{"${key}": {"acme/tip": "^0.15 || ^1.0", "acme/fee": "self.version", "acme/pay": "dev-main", "acme/rent": "1.50"}}`), [], key);
    }
    // pnpm's, nested in its settings.
    assert.deepEqual(values('{\n  "pnpm": {\n    "peerDependencyRules": {\n      "allowedVersions": {\n        "tip": "0.15"\n      }\n    }\n  }\n}'), []);
    assert.deepEqual(values('{\n  "pnpm": {\n    "allowedDeprecatedVersions": {\n      "fee": "1.50"\n    }\n  }\n}'), []);
    // The controls: the same object under a key outside the list is read as "tip: 0.15" is.
    assert.deepEqual(of(manifest('settings'), 'amount'), ['0.15', '1.50']);
    assert.deepEqual(of('tip: 0.15\nfee: 1.50', 'amount'), ['0.15', '1.50'], 'the colon');
    // Composer names a package by its vendor, a money word its name's last: its links are lists all the same.
    assert.deepEqual(values('{\n  "conflict": {\n    "acme/tip": "0.15"\n  },\n  "provide": {\n    "acme/fee": "1.50"\n  }\n}'), []);
    // A key is the list's only whole: one that holds one of its words, before it, after it or inside it, opens an object of someone's
    // values, read as "fee: 1.50" is.
    const under = (key: string, members: string) => `{\n  "${key}": {\n${members}\n  }\n}`;
    for (const [key, members, sums] of [
        ['billing_overrides', '    "monthly_fee": "19.99"', ['19.99']], ['fee_overrides', '    "tip": "0.15",\n    "total": "250.00"', ['0.15', '250.00']],
        ['customer_requires', '    "deposit": "1,200.00"', ['1,200.00']],
        ['requiresApproval', '    "amount": "250.00"', ['250.00']], ['overridesApplied', '    "fee": "1.50"', ['1.50']], ['resolutions_fee', '    "fee": "12.50"', ['12.50']],
        ['price_overrides_2024', '    "total": "250.00"', ['250.00']], ['invoice_requires_approval', '    "amount": "84.20"', ['84.20']],
        ['travel_resolutions_log', '    "refund": "84.20"', ['84.20']], ['dependencies_cost', '    "total": "250.00"', ['250.00']],
    ] as const) {
        assert.deepEqual(of(under(key, members), 'amount'), sums, key);
    }
    // ... and a key of the list's own forms, a dependency key's prefix glued in camel case among them, opens a manifest's.
    for (const key of ['dependencies', 'feeDependencies', 'overrides', 'resolutions', 'requires', 'require-dev', 'allowedVersions']) {
        assert.deepEqual(values(under(key, '    "fee": "1.50"')), [], key);
    }
});

// A character past the Basic Multilingual Plane in a header's labelled cell, under each mark.

/** Characters past the BMP, two UTF-16 units each, written by their code points: a telephone's, an envelope's, a pin's, a cake's emoji. */
const TEL = String.fromCodePoint(0x1f4de), ENVELOPE = String.fromCodePoint(0x1f4e7), PIN = String.fromCodePoint(0x1f4cc), CAKE = String.fromCodePoint(0x1f382);
/** The text after a table, a phone and an e-mail in a sentence and an account under its own key on its line, and what it reads. */
const AFTER_THE_TABLE = 'Call me on 07700 900123 or email ann.lee@example.com.\nAccount number: 55779911';
const READ_AFTER = ['phone:07700 900123', 'email:ann.lee@example.com', 'domain:example.com', 'account:55779911'];
/** A sheet of a header and a row, in one mark's form, its cells by column. */
type Sheet = (header: readonly string[], row: readonly string[]) => string;
const SHEETS: Readonly<Record<'markdown' | 'comma' | 'tab' | 'semicolon' | 'bar' | 'fixed width', Sheet>> = {
    markdown: (h, r) => [h, h.map(() => '---'), r].map((cells) => `| ${cells.join(' | ')} |`).join('\n'),
    comma: (h, r) => [h, r].map((cells) => cells.join(',')).join('\n'),
    tab: (h, r) => [h, r].map((cells) => cells.join('\t')).join('\n'),
    semicolon: (h, r) => [h, r].map((cells) => cells.join(';')).join('\n'),
    bar: (h, r) => [h, r].map((cells) => cells.join(' | ')).join('\n'),
    // Each cell padded to its column's widest, in UTF-16 units, and three spaces more.
    'fixed width': (h, r) => [h, r].map((cells) => cells.map((c, j) => (j === cells.length - 1 ? c : c.padEnd(Math.max(h[j]!.length, r[j]!.length) + 3))).join('')).join('\n'),
};

/**
 * A header whose labelled cells hold characters past the BMP moves no span, under one mark: each text reads what its control, the same text
 * with no such character, reads, span for span. A header of column names over a phone and an e-mail, an emoji before each name; a payroll's
 * header over a date of birth and an account, an emoji before either labelled cell, two before one: an emoji is two units, two marks.
 */
function movesNoSpan(sheet: Sheet): void {
    for (const header of [['Phone', 'Email'], [`${TEL} Phone`, `${ENVELOPE} Email`], [`${TEL}${TEL} Phone`, 'Email'], [`Phone ${TEL}`, 'Email']]) {
        const text = `${sheet(header, ['07700 900456', 'bo.chan@example.com'])}\n\n${AFTER_THE_TABLE}`;
        assert.deepEqual(values(text), ['phone:07700 900456', 'email:bo.chan@example.com', 'domain:example.com', ...READ_AFTER], JSON.stringify(text));
    }
    for (const header of [['Name', 'Date of birth', 'Account number'], ['Name', `${CAKE} Date of birth`, 'Account number'],
        ['Name', `${CAKE}${CAKE} Date of birth`, 'Account number'], ['Name', 'Date of birth', `${PIN} Account number`]]) {
        const text = `${sheet(header, ['Ann Lee', '14/03/1985', '31926819'])}\n\n${AFTER_THE_TABLE}`;
        assert.deepEqual(values(text), ['dob:14/03/1985', 'account:31926819', ...READ_AFTER], JSON.stringify(text));
    }
}

/** A sheet of ten columns, each named by a label of ROLE_MAX characters, over rows of one-digit cells, `extra` after its header. */
const cellsUnder = (mark: string, extra = '') => (length: number) => {
    const header = Array.from({ length: 10 }, () => 'Xxxxxxxxxxxx date of birth Yyyyyyyyyyyyy').join(mark) + extra;
    const row = Array.from({ length: 10 }, (_, k) => String(k)).join(mark);
    let text = header;
    while (text.length + 1 + row.length <= length) text += `\n${row}`;
    return text;
};

test('@lesson a sheet of a mark prose writes reads each line a bounded number of times, whatever is refused, at 18,000 characters under 8 times its cost at 4,500 and under 250 ms', () => {
    // The bound is CPU time, and it follows the machine: the slowest runner reads tiny cells under two labels of forty characters about
    // twice as slowly as a workstation. The ratio holds the reading linear on every machine; the bound, a linear reading heavy past any.
    const BOUND_MS = 250;
    const n = 18_000;
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    const shapes: Readonly<Record<string, (length: number) => string>> = {
        commas: fill(','), 'comma lines': fill(',\n'), semicolons: fill(';\n;'), bars: fill('|\n|'),
        'quotes never closed': fill('"x,'), 'quotes never closed, one a line': fill('"x,\n'), 'quoted cells over lines': fill('"a\nb",'),
        'a header of 9,000 characters': (length) => `Date of birth ${'h'.repeat(Math.floor(length / 2))},Name\n${fill('12/03/1990,Ann\n')(Math.ceil(length / 2) - 20)}`,
        'a header broken over many lines': fill('Date of\nbirth,\n'), 'a header of empty cells': fill(',,,\n'),
        'a register': (length) => `Name,Date of birth,IBAN,Phone,City\n${fill('Ann Lee,12/03/1990,GB29NWBK60161331926819,+44 161 496 0188,Leeds\n')(length - 35)}`,
        'keys and values': fill('Date of birth,12/03/1990\nPhone,07700 900123\n'),
        'columns aligned with spaces': (length) => `Name    Date of birth    City\n${fill('Ann     12/03/1990       Leeds\n')(length - 29)}`,
        'lines aligned under no header': fill('a  b  c\nd e  f\n'),
        'section lines between rows': (length) => `Name,Date of birth\n${fill('Ann,12/03/1990\nStaff\n')(length - 19)}`,
        'titles over headers': fill('Title,x\nName,Date of birth,City\n'), 'titles over tab headers': fill('T\tU\nName\tCity\tZIP\tPhone\n'),
        'prose with commas': fill('We met, as planned, on Monday; then, at noon, we left. '),
        'thousands in every line': fill('Paid 1,250.50, on 3 March\n'),
        // Lines of two cells no header and no key heads: read at the run's first line, the run taken whole.
        'rows of two values, no header': fill('1,2\n'), 'pairs a value first': fill('12;Leeds\n'),
        // Two fixed-width lines of thousands of columns: each cell matched to its column in one sweep, not against every column.
        'two lines of many columns': (length) => `${fill('ab  ')(Math.floor(length / 2) - 1)}\n${fill('cd  ')(Math.ceil(length / 2))}`,
        // Tiny cells under two labels of ROLE_MAX characters, each cell read after both: the reading's most a cell. With full-width commas, or
        // a euro sign in the header, the pieces would be two bytes a character and each detector's patterns slower: the digits' view is one
        // byte a character wherever it fits.
        'tiny cells under two labels of forty characters': cellsUnder(','),
        'the same, full-width commas': cellsUnder(String.fromCharCode(0xff0c)),
        'the same, a euro sign in the header': cellsUnder(',', ` ${String.fromCharCode(0x20ac)}`),
        // A character past one byte inside a piece, a typographic apostrophe in each label or in one cell, would make every piece two bytes a
        // character: such pieces are read apart, a label's quotes as ASCII's. (The apostrophe within each label's last forty characters, the
        // reading's own: past them it stands in no piece.)
        'the same, an apostrophe in each label': (length) => cellsUnder(',')(length).replace(/Yyyyyyyyyyyyy/gu, `Yyyyyyyyyyy${String.fromCharCode(0x2019)}s`),
        'the same, an apostrophe in one cell': (length) => cellsUnder(',')(length).replace(/\n0,/u, `\n0${String.fromCharCode(0x2019)},`),
        // A key and its value on their line, whatever the lines around it hold: each line read as one once, its value once after
        // its key, and set beside the sheets' cells by halves.
        'keys of labels over values their own forms read': fill('Date of birth;12/03/1990\nIBAN;GB29NWBK60161331926819\nEmail;ann@example.com\n'),
        'keys of labels between lines of prose': fill('Date of birth, 12/03/1990\nWe met, as planned, on Monday.\n'),
        'a key of a label over a value of the line\'s length': (length) => `Total, ${fill('1,')(length - 7)}`,
        'keys of labels as the rows of a sheet': (length) => `Name,Date of birth\n${fill('Total,12/03/1990\n')(length - 19)}`,
        'keys of labels as rows whose value runs over two cells': (length) => `Item,Amount,Balance\n${fill('Total,1,250.00\n')(length - 20)}`,
        'keys of labels, quotes never closed': fill('Date of birth,"12/03/1990\n'),
        // A key's cell of a label and a run of spaces, which two optional parts of the label's pattern could read back and forth.
        'a key of a label and a run of spaces': (length) => `Account${' '.repeat(Math.max(0, length - 11))}x, 1`,
        'a key of a label and a run of no-break spaces, a bar': (length) => `Date of birth${String.fromCharCode(0xa0).repeat(Math.max(0, length - 17))}x | 1`,
        // A Markdown row of two cells, a tab after the key, a place's record, and a key and its value in JSON, YAML or quotes -- each line
        // walked once, a quoted text found once, the objects held open one step each.
        'Markdown rows of two cells': fill('| Date of birth | 12/03/1990 |\n'),
        'Markdown rows, a separator under each': fill('| Date of birth | 12/03/1990 |\n|---|---|\n'),
        'tab lines of keys': fill('Date of birth;\t12/03/1990\nAmount,GBP\t980.00\n'),
        "a place's records over IBANs and e-mails": fill('City,Leeds\nIBAN,GB29NWBK60161331926819\nEmail,ann@example.com\n'),
        'JSON lines of pairs': fill('{"date_of_birth": "12/03/1990", "account_number": "31926819"},\n'),
        'a JSON line of many pairs': (length) => `{${fill('"dob": "12/03/1990", ')(length - 2)}}`,
        'YAML lines': fill('date_of_birth: 1990-03-12\nsort_code: 60-16-13\n'),
        'quoted values never closed': fill('dob: "12/03/1990\n'),
        'a quoted key never closed': (length) => `"date of birth${'x'.repeat(Math.max(0, length - 14))}`,
        'pairs whose quotes open the next': fill('"a": "'),
        'apostrophes before quoted values': fill("Ann's dob: '12/03/1990' it's "),
        'objects opened over lines': fill('{"dependencies": {\n'),
        // Money keys' objects and lists, nested, closed or never: each object's one number read where the walk meets it, never looked for ahead.
        'money keys over objects never closed': fill('"pay": {'), 'a money list of objects never closed': fill('"salary": [{"value": 1, '),
        'money keys over nested objects': (length) => `${fill('{"pay": ')(Math.floor(length / 9) * 8)}1${'}'.repeat(Math.floor(length / 9))}`,
        'object literals in code': fill("const a = { city: 'Leeds', dob: '12/03/1990' };\n"),
        "a bare key's colon past its bound": (length) => `${'a'.repeat(Math.max(0, length - 3))}: x`,
        'colons, one a line': fill('a:\n'),
        // Quoted keys over bare values with no comma between them, each value to the next quoted text: read once a key, their tails would
        // be quadratic.
        'quoted keys over bare values, no comma': fill('"":1'), 'quoted keys over bare values and spaces': fill('"a": 1 '),
        'quoted label keys over bare words': fill('"total":x'), 'a quoted key over a bare value and a run of spaces': (length) => `"a": 1${' '.repeat(Math.max(0, length - 6))}`,
        // Quotes that close nowhere on their line, each kind's scan done once a line; questions over pairs; dates and times in a sheet.
        'typographic quotes never closed': fill('“x '), 'straight quotes never closed': fill('"x '), 'questions over pairs': fill('ok? "dob": "1" '),
        'dates and times in a sheet': (length) => `Name,Date of birth\n${fill('Ann,1972-03-14 00:00:00\n')(length - 19)}`,
        // A Markdown table's header row read as a key's line, in many tables of one row and in one table of many rows.
        'two-cell header rows, a table each': fill('| Date of birth | 12/03/1990 |\n|---|---|\n\n'),
        'a table of many rows under a two-cell header row': (length) => `| Date of birth | 12/03/1990 |\n|---|---|\n${fill('| Sort code | 60-16-13 |\n')(length - 41)}`,
        // Headers whose labelled cells an emoji opens, a Markdown row's and a comma's, a table each, each of a label's units an inert mark.
        'headers whose labels an emoji opens, a table each': fill(`| ${TEL} Phone | ${ENVELOPE} Email |\n|---|---|\n| 07700 900123 | ann@example.com |\n\n${CAKE} Date of birth,${TEL} Phone\n12/03/1990,07700 900456\n\n`),
    };
    // The composition's cost, and the reader's alone: a term of the reader's own -- a fixed width's cell matched against every column --
    // would stay under the ratio through detectAll, beside the detectors' linear work.
    for (const [name, make] of Object.entries(shapes)) {
        assertLinear(name, detectAll, make, n, BOUND_MS);
        assertLinear(`${name}, the reader alone`, headedCells, make, n, BOUND_MS);
    }
    // A fixed width's cells matched to their columns in one sweep: matched against every column, a term this small stays beside the
    // reader's linear work at 18,000 characters, near cost.ts's limit; at 72,000 it is sixteen times what it is at 18,000.
    assertLinear('two lines of many columns of one letter at 72,000, the reader alone', headedCells,
        (length) => `${fill('a  ')(Math.floor(length / 2) - 1)}\n${fill('b  ')(Math.ceil(length / 2))}`, 72_000, BOUND_MS);
});

test('@lesson the floor\'s identifiers under their columns\' headers, each read by its rule: a payment run, a payroll, routing numbers in a pipe and a Markdown table, social security numbers in one, a VAT number', () => {
    // The floor's identifiers under their columns' headers, read by the rules through their columns' labels: a BACS run's sort codes, a
    // payroll's accounts, a pipe table's routing numbers, a spaced social security number in a pipe table, a VAT number under its column.
    // Each value invented; the routing numbers pass the ABA check.
    for (const routing of ['021000021', '011000015', '026009593', '121000248']) assert.ok(abaRoutingValid(routing), routing);
    const tables: ReadonlyArray<readonly [text: string, values: ReadonlyArray<readonly [detector: string, value: string]>]> = [
        ['Payee\tSort code\tAccount number\tAmount\tReference\nA Rowland\t40-12-76\t20481937\t1,250.00\tINV-001\nB Okafor\t56-00-36\t31926819\t980.00\tINV-002\nC Lee\t40-05-15\t47158290\t42.50\tINV-003',
            [['sortcode', '40-12-76'], ['account', '20481937'], ['sortcode', '56-00-36'], ['account', '31926819'], ['sortcode', '40-05-15'], ['account', '47158290']]],
        ['Employee\tSort code\tAccount\tNet pay\nJ Smith\t20-32-14\t63019452\t2,104.33\nK Patel\t40-12-76\t55779911\t1,980.10',
            [['sortcode', '20-32-14'], ['account', '63019452'], ['sortcode', '40-12-76'], ['account', '55779911']]],
        ['| Bank | Routing number | Account number |\n| --- | --- | --- |\n| First | 021000021 | 31926819 |\n| Second | 011000015 | 20481937 |',
            [['routing', '021000021'], ['account', '31926819'], ['routing', '011000015'], ['account', '20481937']]],
        ['Bank | Routing number | Account\nFirst | 026009593 | 47158290\nSecond | 121000248 | 63019452',
            [['routing', '026009593'], ['account', '47158290'], ['routing', '121000248'], ['account', '63019452']]],
        ['| Name | SSN | Dept |\n| --- | --- | --- |\n| Ann | 123 45 6789 | Ops |\n| Bo | 219 09 9999 | HR |', [['ssn', '123 45 6789'], ['ssn', '219 09 9999']]],
        ['Supplier\tVAT number\tTotal\nAcme Ltd\t980 7806 84\t1,200.00', [['vat', '980 7806 84']]],
    ];
    for (const [text, values] of tables) {
        const spans = detectAll(text);
        for (const [detector, value] of values) {
            const at = text.indexOf(value);
            assert.ok(spans.some((s) => s.detector === detector && s.start <= at && at + value.length <= s.end), `${detector} ${value}: ${JSON.stringify(text)}`);
        }
    }
});

const NNBSP = String.fromCodePoint(0x202f);
const arabicIndic = (digits: string) => [...digits].map((d) => String.fromCodePoint(0x660 + Number(d))).join('');
/**
 * A salary column's cells in each writing a number takes: bare, its thousands apart by a space, a narrow no-break space, an apostrophe or
 * points, in lakhs, in Arabic-Indic digits, with its sign, a code before or after it, a scale, in a negative's brackets.
 */
const SALARIES = ['52417', '52 417', `52${NNBSP}417`, "52'417.50", '52.417,50', '5,24,175.00', arabicIndic('52417'), '-1,250.00', 'GBP 52417', '52417 EUR', '48.2k',
    '(1,250.00)', '( GBP 980 )'];
/** Whether each cell is read as an amount whole, by the reading of every detector. */
const readWhole = (text: string, cells: readonly string[]) => {
    const spans = detectAll(text);
    for (const cell of cells) {
        const at = text.indexOf(cell);
        assert.ok(spans.some((s) => s.detector === 'amount' && s.start === at && s.end === at + cell.length), `${cell}: ${JSON.stringify(text)}`);
    }
};

test('@lesson a column a money word names reads each cell that holds one number as an amount, whatever its writing, under every mark a sheet is read by', () => {
    const rows = SALARIES.map((salary, k) => [`Staff ${k}`, `B${k}`, salary]);
    const width = (k: number) => Math.max(...[['Employee', 'Grade', 'Salary'], ...rows].map((r) => r[k]!.length)) + 3;
    for (const text of [
        written('\t', [['Employee', 'Grade', 'Salary'], ...rows]),
        ['| Employee | Grade | Salary |', '| --- | --- | --- |', ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n'),
        written(';', [['Employee', 'Grade', 'Salary'], ...rows]),
        written(',', [['Employee', 'Grade', 'Salary'], ...rows], '"'),
        [['Employee', 'Grade', 'Salary'], ...rows].map((r) => r.map((c, k) => c.padEnd(width(k))).join('').trimEnd()).join('\n'),
    ]) {
        readWhole(text, SALARIES);
    }
});

test('@lesson a column\'s money role reaches its cells from a header over several lines, past the header\'s own rows between, and past a rate after its money word', () => {
    for (const [text, sums] of [
        // A header over two lines, its money word on the second.
        ['Employee\tAnnual\n\tsalary\nStaff A\t52417\nStaff B\t48903', ['52417', '48903']],
        ['Employee     Annual\n             salary\nStaff A      52417\nStaff B      48903', ['52417', '48903']],
        // The header's own rows between it and its first row -- a section's title, a note, a field's number --, two and three of them.
        ['Employee\tSalary\nBand 4 staff\n(figures for 2025)\nStaff A\t52417\nStaff B\t48903', ['52417', '48903']],
        ['| Employee | Salary |\n| --- | --- |\nBand 4 staff\n(figures for 2025)\n| Staff A | 52417 |\n| Staff B | 48903 |', ['52417', '48903']],
        ['Employee;Salary\nBand 4 staff\n(figures for 2025)\n4. Grade/Step\nStaff A;52417\nStaff B;48903', ['52417', '48903']],
        ['Employee          Salary\nBand 4 staff\n(figures for 2025)\nStaff A           52417\nStaff B           48903', ['52417', '48903']],
        // A money word, a rate after it; a fee whose currency an aside names.
        ['Employee\tSalary per annum\tRent per month\tWage p.a.\tFee (GBP)\nStaff A\t52417\t1200\t31377\t450', ['52417', '1200', '31377', '450']],
    ] as const) {
        assert.deepEqual(of(text, 'amount'), sums, text);
    }
});

// @lesson -- red with a register's sums under 1,000 read in a table the tables' reader reached, or that table taken to end at its last cell
// read (amount.ts, sumsAsCells, reached; index.ts; table.ts, rowsEnd): a rate at a dated row's end masked as a sum, its header saying it is none.
test('@lesson a register\'s sums under 1,000 are read outside the tables the reader reached, to their last rows: their headers say what their cells are', () => {
    // Money written outside the header's labels, which the text reads as inert marks: a title's currency, a row's.
    assert.deepEqual(of(['Payroll in GBP', 'Date\tStaff\tGross pay\tRate', '03/03\tK3\t1,250.00', '04/03\tK4\t684.50\t18.50'].join('\n'), 'amount'), ['1,250.00', '684.50']);
    assert.deepEqual(of(['Date\tStaff\tGross pay\tRate', '03/03\tK3\t1,250.00', '04/03\tK4\tGBP 684.50\t18.50'].join('\n'), 'amount'), ['1,250.00', 'GBP 684.50']);
    assert.deepEqual(of(['Payroll in GBP', 'Date\tStaff\tRate\tGross pay', '03/03\tK3\t18.50\t1,250.00', '04/03\tK4\t18.50'].join('\n'), 'amount'), ['1,250.00'], 'a short row\'s rate');
    // The control: no header over the rows, a register's.
    assert.deepEqual(of(['03/03  Rent  1,250.00', '04/03  Cafe  18.50'].join('\n'), 'amount'), ['1,250.00', '18.50']);
});

// @lesson -- red with a fixed width's row read in its header's order only where it holds as many cells (table.ts, inOrder): a row that leaves a
// column empty is no row, and the sum it holds under a money column stays in clear.
test('@lesson a fixed width\'s row whose cells stand apart by gaps, not under its header\'s cells, is read in its header\'s order, a header cell holding words of its own: as many cells under its columns; fewer, two at least, each under the columns its order allows, a money column\'s where one of them names money, and under each label its order allows', () => {
    for (const gap of [4, 9, 14]) {
        const G = ' '.repeat(gap);
        // A note between the header and its rows; a full row, a row of two cells, a row of three: a number under hours or a rate is no sum.
        const form = [`Employee code${G}Hours worked${G}Rate${G}Gross pay`, 'Week 12', `K3${G}37${G}18.50${G}684.50`, `K4${G}1,250.00`, `K5${G}37${G}690.00`].join('\n');
        assert.deepEqual(of(form, 'amount'), ['684.50', '1,250.00', '690.00'], form);
        // A short row under a header no money word names reads no sum.
        assert.deepEqual(of([`Employee code${G}Hours worked${G}Days${G}Grade`, `K3${G}37`, `K4${G}12${G}5`].join('\n'), 'amount'), []);
        // A short row's cell is read under each label its order allows and as money: an account's number under a column it may fill is an
        // account and a sum, the account's rule the stronger.
        assert.deepEqual(values([`Employee code${G}Account number${G}Grade${G}Salary`, `K3${G}31926819`].join('\n')), ['amount:31926819', 'account:31926819']);
    }
    const G = ' '.repeat(12);
    // A row of more cells than the header's columns, none under the header's: no row of it.
    assert.deepEqual(of([`${G}Salary per annum${G}Employee name`, `52417${G}Staff A${G}B2`].join('\n'), 'amount'), []);
    // A title its spaces space out, each of its cells one word, over a name's and a town's lines: no sheet read in order.
    assert.deepEqual(of('PAYMENT  ADVICE  TOTAL\nMR  J  COLE\nLEEDS  LS1  4000', 'amount'), []);
    // Between a header and its first row, one line of the sheet's mark that is no row at most: two end it.
    assert.deepEqual(of('Employee name          Salary\nDR  H  DANIELS\n6958  RIDGE  ROAD\nStaff A                52417', 'amount'), []);
});

// @lesson -- red with a fixed width's row read under its header's cells alone (table.ts): a short row of a sheet written in order whose sum
// falls under one header cell is read under that cell, "Name", and its sum stays in clear; or with a sheet read in its order alone: a short
// row of one written under its header's cells read under no label, its account in clear.
test('@lesson a fixed width\'s row is read under its header\'s cells and in its order alike: a short row\'s sum of every width under the money column its order may fill, wherever it falls; under the header\'s cells where its cells line up with their columns -- from the start, to the end, or inside --, a short row\'s cells under the columns they stand under', () => {
    // A sheet its gaps part in order, its full rows' cells under its header's only by chance: a short row's sum of each width falls under
    // "Name" -- every row then under one header cell each --, across two cells or under none.
    for (const sum of ['7', '42', '310', '4187', '23104', '612.75', '2310.40', '41875.00', '130050.00', '1,300,500.00']) {
        const form = ['Staff no  Name  Grade  Salary', 'E4101    Staff 1    G1    48001', `E4102    ${sum}`, 'E4103    Staff 3    G3    48003'].join('\n');
        assert.deepEqual(of(form, 'amount'), ['48001', sum, '48003'], form);
    }
    // A sheet written under its header's cells: a name from its column's start, an account inside its column, a grade inside its own, a sum to
    // its column's end; its short row's account is read under its label, its sum under its column.
    const at = (parts: ReadonlyArray<readonly [string, number]>) => parts.reduce((line, [text, column]) => line.padEnd(column) + text, '');
    const statement = [at([['Name', 0], ['Account number', 12], ['Grade level', 32], ['Pay', 55]]), at([['Ann Lee', 0], ['31926819', 14], ['B2', 35], ['52417.00', 50]]),
        at([['55779911', 14], ['B3', 35], ['48903.00', 50]]), at([['Bo Chan', 0], ['40011223', 14], ['B4', 35], ['9120.50', 51]])].join('\n');
    assert.deepEqual(of(statement, 'account'), ['31926819', '55779911', '40011223'], statement);
    assert.deepEqual(of(statement, 'amount'), ['52417.00', '48903.00', '9120.50'], statement);
});

// @lesson -- red with a fixed width's sheet read in its order whole where one row stands apart from its header's cells (table.ts): a sum written
// wider than its header's cell makes every row read in order, a short row's account then under no label, a split cell's sum under the next column;
// red with a short row read in its order for its money alone: a short row no column stands over leaves its account in clear.
test('@lesson a fixed width\'s row under its header\'s cells is read under them and in its order alike: where another row\'s sum stands wider than its header, a short row\'s account keeps its label and a row whose cell a gap splits keeps its sum under its column', () => {
    const accounts = 'Name      Account number      Amount\nAnn Lee   31926819              1,200.00\n          41234567                900.00';
    assert.deepEqual([of(accounts, 'account'), of(accounts, 'amount')], [['31926819', '41234567'], ['1,200.00', '900.00']], accounts);
    const at = (parts: ReadonlyArray<readonly [string, number]>) => parts.reduce((line, [text, column]) => line.padEnd(column) + text, '');
    const pay = [at([['Name', 0], ['Account number', 10], ['Sort code', 28], ['Pay', 40]]), at([['Ann Lee', 0], ['31926819', 10], ['20-00-00', 28], ['52,417.00', 38]]),
        at([['Bo Chan', 0], ['55779911', 10], ['48,903.00', 38]])].join('\n');
    assert.deepEqual([of(pay, 'account'), of(pay, 'amount')], [['31926819', '55779911'], ['52,417.00', '48,903.00']], pay);
    const register = 'Date    Payee              Amount    Category\n01/03   DD  BRITISH GAS      48.20\n02/03   SO  RENT            950.00   Housing';
    assert.deepEqual(of(register, 'amount'), ['48.20', '950.00'], register);
    // The cells read both ways reach the detectors in the text's order, each once under a column, as they search them by halves.
    for (const sheet of [accounts, pay, register]) {
        const starts = headedCells(sheet).cells.map((c) => `${c.start} ${c.labels.join('|')} ${c.money}`);
        assert.deepEqual(starts, [...new Set(starts)].sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10)), sheet);
    }
    // A short row no column stands over -- its own sum, wider, reaching into the column before its own --: its account read under each
    // label its order allows, as under its own.
    const wide = [at([['Name', 0], ['Account number', 10], ['Sort code', 28], ['Pay', 40]]), at([['Ann Lee', 0], ['31926819', 10], ['20-00-00', 28], ['52,417.00', 38]]),
        at([['Bo Chan', 0], ['55779911', 10], ['1,148,903.00', 35]])].join('\n');
    assert.deepEqual([of(wide, 'account'), of(wide, 'amount')], [['31926819', '55779911'], ['52,417.00', '1,148,903.00']], wide);
});

// @lesson -- red with a number zeros pad in front of read as no sum (amount.ts, anAmount): a bank's export or a cheque's padded sum under a
// column a money word names, or in a short row that may fill one, stays in clear where the model reads it as a code or reads nothing.
test('@lesson a cell under a money column, or in a short row that may fill one, is an amount whatever zeros pad it in front, a zero alone and one before a decimal mark among them', () => {
    const SUMS = ['0002310.40', '0006120.00', '0000418.75', '0013005.00'];
    for (const mark of ['\t', ';', ' | ']) {
        const text = written(mark, [['Ref', 'Payee', 'Amount'], ...SUMS.map((sum, k) => [`R${k}`, `Payee ${k}`, sum]), ['R8', 'Payee 8', '0'], ['R9', 'Payee 9', '0.50']]);
        assert.deepEqual(of(text, 'amount'), [...SUMS, '0', '0.50'], text);
    }
    const padded = ['004120', '000731', '012500'];
    assert.deepEqual(of(written('\t', [['Staff no', 'Name', 'Salary'], ...padded.map((pay, k) => [`E${k}`, `Staff ${k}`, pay])]), 'amount'), padded);
    const form = ['Staff no  Name  Grade  Salary', ...SUMS.map((sum, k) => (k % 2 === 0 ? `E${k}    ${sum}` : `E${k}    Staff ${k}    G${k}    ${sum}`))].join('\n');
    assert.deepEqual(of(form, 'amount'), SUMS, form);
});

// @lesson -- red with a footnote's mark read as part of a cell's value (table.ts, valueOf): "27029*" under "Salary" is no amount, and stays in clear.
test('@lesson a cell\'s value is no footnote\'s mark after it -- an asterisk or a run of them, a dagger, a double dagger, a section\'s, a paragraph\'s or a double bar\'s sign, superscript digits, a bracketed number, glued or spaced --: a money cell\'s sum is an amount, its mark beside it, under every mark a sheet is read by and on a key\'s line', () => {
    const SUPERSCRIPTS = [0xb9, 0xb2, 0xb3, 0x2070, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079].map((code) => String.fromCharCode(code));
    for (const mark of ['*', '**', '\u2020', '\u2021\u2021', '\u00a7', '\u00b6', '\u2016', ...SUPERSCRIPTS, `${SUPERSCRIPTS[0]}${SUPERSCRIPTS[1]}`, ' [1]', '[12]', ' *']) {
        const rows = [['Employee', 'Grade', 'Salary'], ['Staff A', 'B2', `52417${mark}`], ['Staff B', 'B3', `48903${mark}`]];
        const width = (k: number) => Math.max(...rows.map((r) => r[k]!.length)) + 4;
        const texts = [written('\t', rows), written(';', rows), rows.map((r) => r.map((c, k) => c.padEnd(width(k))).join('').trimEnd()).join('\n')];
        // A key's line whose value a closing bracket ends is code's, an index's (table.ts, pairAt).
        if (!mark.endsWith(']')) texts.push(`Name: Staff A\nSalary: 52417${mark}\nTeam: North\n\nName: Staff B\nSalary: 48903${mark}`);
        for (const text of texts) readWhole(text, ['52417', '48903']);
    }
    // A bracket's number of four digits is no footnote's: the cell holds two numbers.
    assert.deepEqual(of(written('\t', [['Employee', 'Salary'], ['Staff A', '52417 [2024]']]), 'amount'), []);
    // An account's mark too: a sheet whose mark prose writes reads its cell whole, every digit under a value but the mark's.
    assert.deepEqual(of('Employee,Account number,Grade\nStaff A,31926819 [2],B2\nStaff B,55779911 [3],B3', 'account'), ['31926819', '55779911']);
});

// @lesson -- red with a money word's role read only where the word ends its header (amount.ts, namesMoney): a salary column headed "Salary (FTE)"
// or "Salary 2024" keeps its bare salaries in clear.
test('@lesson a money word names money wherever it stands in its column\'s header, whatever qualifies it -- an aside, a mark, a year or a period, a code or a currency, a word written short, a rate, a phrase a function word opens --, under every mark a sheet is read by', () => {
    const SUMS = ['52417', '48903'];
    const sheet = (header: string) => [['Employee', header, 'Grade'], ['Staff A', SUMS[0]!, 'B2'], ['Staff B', SUMS[1]!, 'B3']];
    const NAMED = ['Wage (hourly)', 'Fee [net]', 'Payout*', 'Refund - Q3', 'Bonus FY24', 'Premium 2023/24', 'Earnings YTD', 'AMOUNT GBP', 'Price excl. tax',
        'Balance b/f', 'Rent pcm', 'Salary annually', 'Charge per unit', 'Earnings to date', 'Amount due'];
    for (const header of NAMED) {
        const width = (k: number) => Math.max(...sheet(header).map((r) => r[k]!.length)) + 4;
        const texts = [written('\t', sheet(header)), ['| Employee | ' + header + ' | Grade |', '| --- | --- | --- |', '| Staff A | 52417 | B2 |', '| Staff B | 48903 | B3 |'].join('\n')];
        // A header of a mark prose writes too names its columns with no digit (the permission).
        if (!/\d/u.test(header)) {
            texts.push(written(';', sheet(header)), written(',', sheet(header), '"'), sheet(header).map((r) => r.map((c, k) => c.padEnd(width(k))).join('').trimEnd()).join('\n'));
        }
        for (const text of texts) assert.deepEqual(of(text, 'amount'), SUMS, text);
    }
});

// @lesson -- red with a word after a money word read as naming that word (amount.ts, namesMoney), or with money read only in a header's last
// ROLE_MAX characters (table.ts, roleOf): a salary column headed "Salary gross", or by a long phrase, keeps its bare sums in clear.
test('@lesson a money word names money whatever word follows it -- an adjective, a participle, another noun, a word written short, in any case --, and wherever it stands in a long header; a count under such a header is read as a sum, in the safe direction', () => {
    const SUMS = ['52417', '48903'];
    const sheet = (header: string) => [['Employee', header, 'Grade'], ['Staff A', SUMS[0]!, 'B2'], ['Staff B', SUMS[1]!, 'B3']];
    for (const header of ['Salary gross', 'Deposit Held', 'Balance outstanding', 'Payment received', 'Amount payable', 'Total Payable', 'Rent pm', 'PAY RATE']) {
        const width = (k: number) => Math.max(...sheet(header).map((r) => r[k]!.length)) + 4;
        for (const text of [written('\t', sheet(header)), written(';', sheet(header)), written(',', sheet(header), '"'),
            sheet(header).map((r) => r.map((c, k) => c.padEnd(width(k))).join('').trimEnd()).join('\n')]) assert.deepEqual(of(text, 'amount'), SUMS, text);
    }
    // A header past ROLE_MAX characters, its money word before its last ones, in a tab's sheet and a Markdown one.
    const long = 'Gross salary agreed in each contract, before tax and other deductions';
    assert.deepEqual(of(written('\t', sheet(long)), 'amount'), SUMS);
    assert.deepEqual(of(['| Employee | ' + long + ' | Grade |', '| --- | --- | --- |', '| Staff A | 52417 | B2 |', '| Staff B | 48903 | B3 |'].join('\n'), 'amount'), SUMS);
    assert.deepEqual(of('Store\tTotal items\nLeeds\t1274\nYork\t1180', 'amount'), ['1274', '1180']);
});

// @lesson -- red with a reference's word in an aside's brackets left out (amount.ts, NAMES_ANOTHER): "Payment (ID)" reads its references as sums.
test('@lesson no bare number is money under a column no money word names, nor under one whose money word a reference\'s word follows -- a number\'s word, in an aside\'s brackets or not -- or a hyphen glues into a compound, nor is a cell that holds more than one number under one that does', () => {
    // A word that ends in a money word's letters is none ("parent").
    const text = 'Store\tAccount of parent\tPayment (ID)\tInvoice no.\tTransfer [ref]\tPay-band\tSalary\nLeeds\t52417\t402\t40871\t3301\t3\t52417 (est.)\n'
        + 'York\t48903\t17\t40872\t3302\t4\t14.03.2025\nBath\t31377\t9\t40873\t3303\t5\t48903 / 52417\nHull\t20145\t5\t40874\t3304\t6\tRef 48903';
    assert.deepEqual(of(text, 'amount'), []);
    assert.deepEqual(of('STORE\tPAYMENT REF\tFEE CODE\nLEEDS\t40871\t7\nYORK\t40872\t8', 'amount'), []);
});

// @lesson -- red with a reference's word read wherever it stands after a money word (amount.ts, NAMES_ANOTHER): "Amount (no VAT)" and "Fee (ID
// check)" read as references' headers, "Payment #1" as one by its sign, "Amount-USD" as a compound; their sums in clear, the model reading none;
// red with "no" read as a number's word before another ("Price (no code)"), or with any word a hyphen glues on read as a compound ("Rent-Jan").
test('@lesson a reference\'s word makes a money word\'s column another\'s only where it ends the header, alone or with others of its kind: a word after it qualifies the money ("no VAT", "ID check"), a sign a digit follows is an ordinal, a currency\'s code a hyphen glues on names the money', () => {
    const SUMS = ['250.00', '48000'];
    const sheet = (header: string) => [['Item', header, 'Qty'], ['Widget', SUMS[0]!, '2'], ['Gadget', SUMS[1]!, '1']];
    for (const header of ['Amount (no VAT)', 'Price (no discount)', 'Fee (NO VAT)', 'Amount [no VAT]', 'Fee (ID check)', 'Total (no tax)', 'Amount-USD', 'Price (no code)',
        'Fee (no ID)', 'Amount (no ref)', 'Amount (numbers)', 'Rent-Jan', 'Salary-gross', 'Amount-Euro', 'Amount-in-USD', 'Pay-YTD', 'Price-index']) {
        for (const text of [written('\t', sheet(header)), written(',', sheet(header), '"')]) assert.deepEqual(of(text, 'amount'), SUMS, text);
    }
    // An ordinal, in a tab's sheet: a prose mark's header holds no digit.
    assert.deepEqual(of(written('\t', sheet('Payment #1')), 'amount'), SUMS);
    // The controls: a reference's words that end the header, in brackets or not, two of them, a sign alone, a hyphen's compound.
    for (const header of ['Invoice no.', 'Payment ID', 'Payment (ref)', 'Payment ref no', 'Payment ref/no', 'Transfer #', 'Pay-band', 'Pay-grade', 'Fee-code']) {
        assert.deepEqual(of(written('\t', sheet(header)), 'amount'), [], header);
    }
    // A key's line and a JSON pair alike.
    assert.deepEqual(of('Item: Widget\nAmount (no VAT): 250.00', 'amount'), ['250.00']);
    assert.deepEqual(of('{"item": "Widget", "Amount (no VAT)": "980.50"}', 'amount'), ['980.50']);
});
test('@lesson a key a money word names reads its value as an amount whatever its writing: a key\'s line by any mark, a Markdown row of two cells, a JSON pair', () => {
    for (const text of ['Name, Staff A\nSalary, 52 417\nTeam, North', 'Name; Staff A\nSalary; 52417\nTeam; North', 'Name | Staff A\nSalary | 52.417,50\nTeam | North',
        '| Salary | 52417 |', '{"name": "Staff A", "salary": 52417}', '{"name": "Staff A", "annual_salary": "52 417"}']) {
        const value = /52[ .]?417(?:,50)?/u.exec(text)![0];
        readWhole(text, [value]);
    }
});

// @lesson -- red with a pair's key read for its money only where a label whole ends it (table.ts, withMoney), or with its numbers glued to its
// words (DIGITS_GLUED): the key's line "Salary (FTE): 52417" and the pair "annualSalary2024": 52417 keep their sums in clear.
test('@lesson a key\'s line by a colon and a pair\'s key in camel case or with underscores read a money word as a header does, whatever qualifies it, their value an amount alone; a reference\'s word leaves it alone', () => {
    for (const key of ['Salary', 'Salary (FTE)', 'Salary 2024', 'Salary gross', '- Deposit held']) readWhole(`Name: Staff A\n${key}: 52417\nTeam: North`, ['52417']);
    for (const key of ['annualSalary2024', 'salary_net', 'salaryGross', 'deposit_held_2023']) {
        readWhole(`{"name": "Staff A", "${key}": 52417}`, ['52417']);
        readWhole(`name: Staff A\n${key}: 52417`, ['52417']);
    }
    for (const text of ['Payment ref: 40871', 'Invoice no.: 40871', '{"paymentId": 40871, "invoice_no": 40872}', 'fee_code: 40873']) assert.deepEqual(of(text, 'amount'), [], text);
});

// @lesson -- red with a column's free label asked as written (table.ts, the free cells' label): a label in camel case and a company's number
// read by the model as money, the number masked as a sum, where its words written apart read as none.
test('@lesson a column\'s free label is asked as its words, as a key\'s are: a label in camel or snake case written apart', (t) => {
    const asked = (text: string) => detectAll(text, undefined, true).filter((sp) => sp.ask !== undefined).map((sp) => sp.ask!.text);
    assert.deepEqual(asked('ID\tstaff_grade\nA7\t7\nB4\t9'), ['staff grade: 7', 'staff grade: 7']);
    assert.deepEqual(asked('ID\tGehalt\nA7\t48217\nB4\t53682'), ['Gehalt: 48217', 'Gehalt: 48217'], 'the control: a label of one word');
    // The sheet in camel case is a private dataset (tools/privateDatasets.txt): where the tree leaves it out, this lesson is skipped.
    const sheet = closedRead(t, () => privateTexts().freeLabel);
    if (sheet === null) return;
    assert.deepEqual(asked(sheet.text), sheet.asked);
});

// @lesson -- red with a free column asked only where every row holds a number (table.ts, the free cells): a pay column with one row's
// dash or "n/d" left to its context's reading, its sums in clear where that reads none.
test('@lesson a column under a free label whose rows hold one number or a cell of no digit -- a dash, "n/d" -- is asked of its numbers; one cell of other letters with digits, none', () => {
    const asked = (text: string) => detectAll(text, undefined, true).filter((sp) => sp.ask !== undefined).map((sp) => [text.slice(sp.start, sp.end), sp.ask!.text]);
    assert.deepEqual(asked('Mitarbeiter\tBezüge\nA7\t48217\nB4\t-\nC2\t61904'), [['48217', 'Bezüge: 48217'], ['61904', 'Bezüge: 48217']]);
    assert.deepEqual(asked('Dipendente\tRetribuzione\nA7\tn/d\nB4\t53682'), [['53682', 'Retribuzione: 53682']]);
    assert.deepEqual(asked('Mitarbeiter\tBezüge\nA7\t48217\nB4\t4 Wochen'), [], 'the control: a cell of words and digits, no column of numbers');
});

// @lesson -- red with a pair's key read for its money only where no label ends it (table.ts, withMoney): '"price_inc_vat": 120.50' keeps its
// sum in clear; with a money key's list or an object's number asked of no one (held, itemAt, pairAt, free): '"salary": {"value": 48000}', or
// beside a date, in clear, or taken a sum for being a number ('"loan_terms": [12, 24, 36]'); with one under a reference's key or in a list's
// list asked; or with a code written onto a money cell's number read as no sum, or other letters as one (amount.ts, anAmount): "48000GBP" in clear.
test('@lesson a money key is read whatever label its last words name; its list\'s items and its object\'s numbers under keys that name nothing of their own and no reference are asked of the model with its key, whatever else the object holds, none a sum by the detectors; a money cell\'s number with a code written onto it is an amount', () => {
    for (const key of ['price_inc_vat', 'priceIncVat', 'total_vat']) readWhole(`{"name": "Staff A", "${key}": 120.50}`, ['120.50']);
    // The asked: each value with the text the model is asked of it, its key's words before it (index.ts, asking).
    const asked = (text: string) => detectAll(text, undefined, true).filter((sp) => sp.ask !== undefined).map((sp) => [text.slice(sp.start, sp.end), sp.ask!.text]);
    assert.deepEqual(asked('{"salary": {"value": 48000, "currency": "GBP"}}'), [['48000', 'salary value: 48000']]);
    // The object's named sum read by its key, its other number asked, in either order.
    for (const text of ['{"salary": {"value": 48000, "total": 52000}}', '{"salary": {"total": 52000, "value": 48000}}']) {
        assert.deepEqual([of(text, 'amount'), asked(text)], [['52000'], [['48000', 'salary value: 48000']]], text);
    }
    assert.deepEqual(asked('{"salary": [48000, "52,000"]}'), [['48000', 'salary: 48000'], ['52,000', 'salary: 48000']], 'one text a key');
    assert.deepEqual(asked('{\n  "pay": {\n    "monthly": 4000\n  },\n  "salary": [3800, {"value": 3900}],\n  "staff": {"id": 4471}\n}'),
        [['4000', 'pay monthly: 4000'], ['3800', 'salary: 3800'], ['3900', 'salary value: 3900']]);
    assert.deepEqual([asked('{"loan_terms": [12, 24, 36]}'), asked('{"salary": {"year": 2025}}')],
        [[['12', 'loan terms: 12'], ['24', 'loan terms: 12'], ['36', 'loan terms: 12']], [['2025', 'salary year: 2025']]], 'a number no money\'s for being one');
    // No number is a sum by the detectors for its object's key: each asked beside whatever the object holds -- a date, a grade, an owner, a
    // list, an object --; none under a reference's key, nor in a list's list.
    for (const [text, read] of [['{"salary": {"value": 48000, "effective_date": "2024-01-01"}}', [['48000', 'salary value: 48000']]],
        ['{"budget": {"year": 2025, "owner": "finance"}}', [['2025', 'budget year: 2025']]], ['{"salary": {"grade": 7, "band": "B"}}', [['7', 'salary grade: 7']]],
        ['{"salary": {"value": 48000, "history": [1, 2]}}', [['48000', 'salary value: 48000']]], ['{"salary": {"history": [1, 2], "value": 48000}}', [['48000', 'salary value: 48000']]],
        ['{"salary": {"meta": {"by": "hr"}, "year": 2025}}', [['2025', 'salary year: 2025']]], ['{"salary": {"value": 48000, "meta": {"by": "hr"}}}', [['48000', 'salary value: 48000']]],
        ['{"invoice": {"number": 40871, "date": "2025-03-01"}}', []], ['{"invoice": {"number": 40871}}', []], ['{"payment": {"invoice_no": 40871}}', []],
        ['{"price_history": [[2023, 45.00], [2024, 47.50]]}', []]] as const) {
        assert.deepEqual([of(text, 'amount'), asked(text)], [[], read], text);
    }
    assert.deepEqual(of('{"salary": {"year": 2024, "grade": 7, "amount": 48000}, "invoice": {"number": 40871, "lines": 3}}', 'amount'), ['48000'],
        'several numbers of keys that name nothing: each its own key\'s');
    assert.deepEqual([of('{"rooms": [3, 4], "staff": {"id": 4471, "floor": 2}}', 'amount'), asked('{"rooms": [3, 4], "staff": {"id": 4471, "floor": 2}}')],
        [[], [['3', 'rooms: 3'], ['4', 'rooms: 3'], ['2', 'floor: 2']]], 'no money key: a free key\'s numbers asked as any free label\'s are, its list\'s too, no reference\'s');
    assert.deepEqual(asked('{"bezüge": [48217, "n/a", 61904], "notes": ["late", "paid"]}'), [['48217', 'bezüge: 48217'], ['61904', 'bezüge: 48217']],
        'a free key\'s list: its numbers alone');
    assert.deepEqual(asked('{"fristen": ["4 Wochen", 12]}'), [['12', 'fristen: 12']], 'an item of words and digits no number of it');
    for (const [text, why] of [['{"invoice_no": [40871, 40872]}', 'a reference\'s key'], ['{"2024": [12, 24]}', 'a key of no letter']] as const) {
        assert.deepEqual(asked(text), [], `the control: ${why}, its list asked not`);
    }
    readWhole('Name\tSalary\nStaff A\t48000GBP\nStaff B\t52000', ['48000GBP', '52000']);
    assert.deepEqual(of('Name\tSalary\nStaff A\t48000abc1\nStaff B\t12months\nStaff C\t48,000gross', 'amount'), [], 'letters of no code: another value\'s');
});
