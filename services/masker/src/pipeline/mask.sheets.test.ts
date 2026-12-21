// The sheets through mask(), on the NER's double (services/masker/src/detectors/table.ts; table.sheets.test.ts is the reader's own
// suite): each form -- every mark but the tab, a header over several lines, a header apart from its rows on its page --, and a key
// and its value on their line whatever the lines around it hold, masked, each value only a label reads under a tag of its type and
// none of it left in clear, the names the double finds masked beside them, and the write given back byte for byte through its
// dictionary. The same rows with tabs under a flat header are the control.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeMasked, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { mask, type MaskDeps, type MaskResult } from './mask.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import type { NerPort } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { detectWindowed } from '../ner/windows.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';

const deps = (): MaskDeps => ({
    keys: TEST_KEYS, ner: nerDouble({ names: [{ surface: 'Ann Lee', category: 'person' }, { surface: 'Bo Chan', category: 'person' }] }),
    windowPlan: WINDOW_PLAN, findNames: (port: NerPort, t: string, signal: AbortSignal) => detectWindowed(port, t, WINDOW_PLAN, signal),
    rootGeneration: 0, random: (n: number) => new Uint8Array(n).fill(7),
});
const masked = (text: string) => mask(text, deps(), new AbortController().signal);

/** The rehydration of a masked text with its dictionary: forms by id, Tier 3 values by namespace and counter. */
function decoded(result: MaskResult): string {
    return decodeMasked(result.masked, (tag: ParsedTag) => {
        if (tag.kind === 'tier12') return result.dictionary.forms.find((f) => f.id === tag.id)?.form ?? undefined;
        if (tag.kind === 'tier3' && tag.namespace === result.namespace) return result.dictionary.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined;
        return undefined;
    });
}

/** The values a payroll's rows hold that only a label reads, and the type of the tag each must stand under. */
const VALUES: ReadonlyArray<readonly [value: string, type: string]> = [
    ['14/03/1985', 'DOB'], ['31926819', 'IDENTIFIER'], ['60-16-13', 'IDENTIFIER'], ['38500.00', 'AMOUNT'],
    ['02/11/1979', 'DOB'], ['55779911', 'IDENTIFIER'], ['20-32-14', 'IDENTIFIER'], ['42750.00', 'AMOUNT'],
];
const HEADER = ['Name', 'Date of birth', 'Account number', 'Sort code', 'Salary'];
const ROWS = [['Ann Lee', '14/03/1985', '31926819', '60-16-13', '38500.00'], ['Bo Chan', '02/11/1979', '55779911', '20-32-14', '42750.00']];
const lines = (mark: string, rows: ReadonlyArray<readonly string[]>, quote = '') => rows.map((r) => r.map((c) => `${quote}${c}${quote}`).join(mark));

/** Each form, its text, and the values of VALUES it holds. */
const FORMS: ReadonlyArray<readonly [form: string, text: string, values: ReadonlyArray<readonly [string, string]>]> = [
    ['the control: tabs under a flat header', lines('\t', [HEADER, ...ROWS]).join('\n'), VALUES],
    ...([['a comma', ','], ['a comma and a space', ', '], ['a semicolon', ';'], ['bare pipes', '|'], ['bare pipes with spaces', ' | '],
        ['a full-width comma', '\uff0c']] as const).map(([form, mark]) => [form, lines(mark, [HEADER, ...ROWS]).join('\n'), VALUES] as const),
    ['quoted fields', lines(',', [HEADER, ...ROWS], '"').join('\r\n'), VALUES],
    ['a decimal comma, the salaries the amount detector\'s', 'Name;Date of birth;Account number;Sort code\nAnn Lee;14.03.1985;31926819;60-16-13', [['14.03.1985', 'DOB'], ['31926819', 'IDENTIFIER'], ['60-16-13', 'IDENTIFIER']]],
    ['columns aligned with spaces', 'Name     Date of birth  Account number  Sort code  Salary\nAnn Lee  14/03/1985     31926819        60-16-13   38500.00\nBo Chan  02/11/1979     55779911        20-32-14   42750.00', VALUES],
    ...([',', ', ', ';'] as const).map((mark) => [`keys and values parted by ${JSON.stringify(mark)}`,
        `Name${mark}Ann Lee\nDate of birth${mark}14/03/1985\nAccount number${mark}31926819\nSort code${mark}60-16-13\nSalary${mark}38500.00`, VALUES.slice(0, 4)] as const),
    ['a header broken inside a cell', 'Name\tDate of\nbirth\nAnn Lee\t14/03/1985\nBo Chan\t02/11/1979', [['14/03/1985', 'DOB'], ['02/11/1979', 'DOB']]],
    ['each label over two lines, with commas', 'Full,Date of,Account,Sort\nname,birth,number,code\nAnn Lee,14/03/1985,31926819,60-16-13', VALUES.slice(0, 3)],
    ['two header lines', 'Payroll\tGBP\nSalary\tCode\n38500.00\tA1\n42750.00\tB2', [['38500.00', 'AMOUNT'], ['42750.00', 'AMOUNT']]],
    ['a header cell quoted over two lines', 'Name;"Date of\nbirth";"Account\nnumber"\nAnn Lee;14/03/1985;31926819', VALUES.slice(0, 2)],
    ['a data cell quoted over two lines', 'Name,Address,Date of birth\nAnn Lee,"12 High Street\nLeeds LS1 4AB",14/03/1985', [['12 High Street\nLeeds LS1 4AB', 'ADDRESS'], ['14/03/1985', 'DOB']]],
    ['a Markdown header over two rows', '| Employee | Date of | Account |\n| name | birth | number |\n| --- | --- | --- |\n| Ann Lee | 14/03/1985 | 31926819 |', VALUES.slice(0, 2)],
    ['a blank line after the header', `${lines(',', [HEADER]).join('')}\n\n${lines(',', ROWS).join('\n')}`, VALUES],
    ['a title row above the header', `Staff register\tMarch 2026\n${lines('\t', [HEADER, ...ROWS]).join('\n')}`, VALUES],
    ['a section line between the rows', `${lines(';', [HEADER, ROWS[0]!]).join('\n')}\nWarehouse staff\n${lines(';', [ROWS[1]!]).join('')}`, VALUES],
    ['a header that holds its own sum', 'Amount: GBP\t980.00\nTax: GBP\t196.00', [['GBP\t980.00', 'AMOUNT'], ['GBP\t196.00', 'AMOUNT']]],
    // A cell that opens with a quoted word, a record whose fields most labels do not name, a bank's export whose rows end with
    // marks its header does not write.
    ...(['\t', ','] as const).map((mark) => [`a cell that opens with a quoted word, by ${JSON.stringify(mark)}`,
        `Name${mark}Nickname${mark}Date of birth${mark}Account number\nAnn Lee${mark}"Annie"${mark}14/03/1985${mark}31926819\nBo Chan${mark}"Bo" to all${mark}02/11/1979${mark}55779911`,
        [['14/03/1985', 'DOB'], ['31926819', 'IDENTIFIER'], ['02/11/1979', 'DOB'], ['55779911', 'IDENTIFIER']]] as const),
    ['a record of fields most labels do not name', 'Name,Ann Lee\nDepartment,Sales\nDate of birth,14/03/1985\nStart date,01/02/2020\nAccount number,31926819\nManager,Bo Chan',
        [['14/03/1985', 'DOB'], ['31926819', 'IDENTIFIER']]],
    ['a bank\'s export, each row ending with marks', 'Details,Posting Date,Description,Amount,Balance\nDEBIT,11/03/2025,PAID TO ANN LEE,-12.50,3487.12,,\nCREDIT,11/04/2025,FROM BO CHAN,2500.00,5987.12,,',
        [['12.50', 'AMOUNT'], ['3487.12', 'AMOUNT'], ['2500.00', 'AMOUNT'], ['5987.12', 'AMOUNT']]],
    // A key and its value on their line, its key a label whole, read whatever the lines around it hold.
    ...([';', '; ', ' ;', ',', ', '] as const).map((mark) => [`a key and its value by ${JSON.stringify(mark)}, over an IBAN's line and an e-mail's`,
        `Date of birth${mark}02/11/1988\nIBAN${mark}DE89370400440532013000\nEmail${mark}ada.l@example.net`,
        [['02/11/1988', 'DOB'], ['DE89370400440532013000', 'IDENTIFIER'], ['ada.l@example.net', 'EMAIL']]] as const),
    ['a key and its value alone on its page', 'Date of birth; 02/11/1988', [['02/11/1988', 'DOB']]],
    ['a key and its value beside a second date', 'Date of birth; 02/11/1988\nStart date; 01/09/2015', [['02/11/1988', 'DOB']]],
    ['the record of three keys, read as a sheet of keys before', 'Name; Ann Lee\nDate of birth; 02/11/1988\nSort code; 30-96-34', [['02/11/1988', 'DOB'], ['30-96-34', 'IDENTIFIER']]],
    ['each detector\'s key and its value, one a line among others', 'Account number, 31926819\nNotes, see below\nSort code | 60-16-13\nSalary; 38,500.00\nThanks, Bo Chan',
        [['31926819', 'IDENTIFIER'], ['60-16-13', 'IDENTIFIER'], ['38,500.00', 'AMOUNT']]],
];

test('each form of a sheet through mask(): every value under a tag of its type -- a rule\'s, and a date of birth or an address the model reads --, none of it in clear, the names masked, the write given back byte for byte', async () => {
    // No rule reads a date of birth or an address: the model does, and its double reads each form's as the model would.
    const models = FORMS.flatMap(([, , values]) => values.filter(([, type]) => type === 'DOB' || type === 'ADDRESS'))
        .map(([surface, type]) => ({ surface, category: type === 'DOB' ? 'dob' as const : 'address' as const }));
    const ner = nerDouble({ names: [{ surface: 'Ann Lee', category: 'person' }, { surface: 'Bo Chan', category: 'person' }, ...models] });
    for (const [form, text, values] of FORMS) {
        const result = await mask(text, { ...deps(), ner }, new AbortController().signal);
        const tags = parseTags(result.masked).map((t) => result.masked.slice(t.start, t.end));
        for (const [value, type] of values) {
            assert.ok(!result.masked.includes(value), `${form}: ${JSON.stringify(value)} in clear in ${JSON.stringify(result.masked)}`);
            assert.ok(tags.some((t) => t.startsWith(`[${type}_`)), `${form}: no ${type} tag in ${JSON.stringify(result.masked)}`);
        }
        for (const name of ['Ann Lee', 'Bo Chan']) assert.ok(!result.masked.includes(name), `${form}: ${name} in clear`);
        assert.equal(decoded(result), text, form);
    }
});

test('the permission through mask(): a paragraph whose lines hold commas makes no value of a date or an order\'s number a sheet would, and comes back as written', async () => {
    // Read as a sheet, the merger's date would be a date of birth under "born", the order's number an account under
    // "account": a clause is no column's name.
    const text = 'Our office was born from the merger of two firms, in the spring\n12/03/1990, the day of the merger\nThanks to Ann Lee for opening the account with us, as discussed\n31926819, your order number';
    const result = await masked(text);
    assert.ok(result.masked.includes('12/03/1990') && result.masked.includes('31926819'), result.masked);
    assert.ok(!result.masked.includes('Ann Lee'), result.masked);
    assert.equal(decoded(result), text);
});

/** A masked text with each tag written as its type alone. */
const typed = (masked: string) => {
    let out = '';
    let at = 0;
    for (const t of parseTags(masked)) {
        out += `${masked.slice(at, t.start)}[${'type' in t ? t.type : t.kind.toUpperCase()}]`;
        at = t.end;
    }
    return out + masked.slice(at);
};

test('@lesson a form\'s sums, bare under their columns\' money words above a line of its own, in rows a fixed width parts by gaps -- as many cells as its header or fewer --, are masked as amounts and come back as written', async () => {
    // Its cells stand apart by gaps, not under the header's: a row of fewer cells than the header leaves columns empty its order does not name,
    // and a number that may stand under a money column is masked as an amount, a count among them.
    for (const gap of [5, 11]) {
        const G = ' '.repeat(gap);
        const text = ['TUTORING INVOICE', `Pupil code${G}Lessons${G}Fee (per lesson)${G}Total due`, '(autumn term)', `P1${G}6${G}35${G}210`, `P2${G}140`,
            `P3${G}4${G}140`, 'Thank you, Ann Lee'].join('\n');
        const result = await masked(text);
        assert.equal(typed(result.masked), ['TUTORING INVOICE', `Pupil code${G}Lessons${G}Fee (per lesson)${G}Total due`, '(autumn term)',
            `P1${G}6${G}[AMOUNT]${G}[AMOUNT]`, `P2${G}[AMOUNT]`, `P3${G}[AMOUNT]${G}[AMOUNT]`, 'Thank you, [PERSON]'].join('\n'), result.masked);
        assert.equal(decoded(result), text);
    }
});
