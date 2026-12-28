// The amount reader (amounts.ts) on invented values: every way a stored amount writes one number -- a sign, a code or a currency's word
// before or after it, a minus of any writing, brackets, a debit's mark, a scale, a percent, the thousands and the decimals, the digits of
// other scripts -- read to its value and unit, by the rules' own tables; a surface with no number, two numbers or a word the reader does not
// know left unread, never an error; two amounts one value where they write one decimal in units that meet; and the units of values taken
// together, one where they agree.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AMOUNT_SCALES, CURRENCY_SIGNS, CURRENCY_WORDS, DOLLAR_COUNTRIES, LOWER_CASE_CODES, MINUS_SIGNS, PENNY, RATE_SHORT_FORMS, detectAmounts } from '../detectors/amount.ts';
import { UNREAD, combinedUnit, percentNumber, readAmount, sameAmount, unitStep } from './amounts.ts';

const read = (surface: string) => {
    const r = readAmount(surface);
    return r.read ? [r.value, r.unit] : 'unread';
};
const one = (a: string, b: string) => sameAmount(readAmount(a), readAmount(b));

test('@lesson a stored amount read as it was written: one number whole, its sign, its magnitude and its unit', () => {
    const cases: ReadonlyArray<readonly [string, number, string]> = [
        ['$1,250.75', 1250.75, '$'], ['(1,234)', -1234, ''], ['£2.5 million', 2_500_000, 'GBP'], ['USD 3,000', 3000, 'USD'], ['3,000 USD', 3000, 'USD'],
        ['12%', 12, '%'], ['12.50 CR', 12.5, ''], ['12.50 DR', -12.5, ''], ['12.50 Dr.', -12.5, ''], ['80.00 OD', -80, ''], ['-$5.00', -5, '$'], ['$-5.00', -5, '$'], ['5.00-', -5, ''],
        ['£(1,234)', -1234, 'GBP'], ['(£1,234)', -1234, 'GBP'], ['−7', -7, ''], ['$5m', 5_000_000, '$'], ['$1.5bn', 1_500_000_000, '$'], ['4 Million', 4_000_000, ''],
        ['€2.5k', 2500, 'EUR'], ['HK$ 300', 300, 'HKD'], ['US$250', 250, 'USD'], ['$100 USD', 100, 'USD'], ['€95,00', 95, 'EUR'], ['0', 0, ''], ['₹ 1200', 1200, 'INR'],
        // Digits of another script, and the fullwidth forms, read as the detectors read them.
        ['١٬٢٥٠٫٧٥', 1250.75, ''], ['२५०', 250, ''], ['＄１，２５０．００', 1250, '$'],
        // A sign of one currency alone, of the rules' table: its code.
        ['R$ 1.200,00', 1200, 'BRL'], ['₩5,000', 5000, 'KRW'], ['₽120', 120, 'RUB'], ['₺75', 75, 'TRY'], ['₪40', 40, 'ILS'], ['₦900', 900, 'NGN'], ['₱60', 60, 'PHP'],
        ['฿350', 350, 'THB'], ['₫20,000', 20000, 'VND'], ['₴85', 85, 'UAH'],
    ];
    for (const [surface, value, unit] of cases) assert.deepEqual(read(surface), [value, unit], surface);
});

test('@lesson a surface the reader cannot read as one number is unread, never an error: no number, two, a word it does not know, two units that disagree', () => {
    for (const surface of ['n/a', 'TBD', '', '   ', '$', '100 - 200', '$100 to $200', '1,2,3,4', 'approx. $300', '12 percent', '$12%', 'USD 100 EUR',
        '95,00', '1.2.3', '--5', '((5))', '(5', '12.50 XY', '5 B', 'GBP 5 USD', '١٢ ر.س', '2,400 tonnes', 'two thousand pounds', '\u2014£120', '£120\u2015']) {
        assert.equal(read(surface), 'unread', JSON.stringify(surface));
    }
});

test('@lesson the units of values taken together: one where they agree, a code making a sign that names several precise; none where two currencies meet', () => {
    const together = (units: readonly string[]) => combinedUnit(units.map(unitStep));
    assert.equal(together([]), '');
    assert.equal(together(['', '$', '']), '$');
    assert.equal(together(['$', 'USD', '$']), 'USD');
    assert.equal(together(['CAD', '$']), 'CAD');
    assert.equal(together(['¥', 'JPY']), 'JPY');
    for (const units of [['$', 'GBP'], ['USD', 'CAD'], ['%', '$'], ['$', 'USD', 'CAD'], ['¥', 'USD']]) assert.equal(together(units), null, units.join());
});

// @lesson -- red with a percentage's number given with its sign or its brackets, or a sum's or a plain number's given as one (amounts.ts,
// percentNumber).
test('@lesson a percentage\'s number as its surface writes it, without its sign, a minus, brackets or a rate\'s short form; none of a sum, of a number of no unit, or of what is read as no one percentage', () => {
    for (const [surface, number] of [['4.5%', '4.5'], ['4.5 %', '4.5'], ['7%', '7'], ['(12,5 %)', '12,5'], ['-4.5%', '4.5'], ['1.250,5 %', '1.250,5'], ['4.5% p.a.', '4.5']] as const) {
        assert.equal(percentNumber(surface), number, surface);
    }
    for (const surface of ['$4.5', 'USD 4.5', '4.5', '4.5% and 5%', '4.5 percent', '%', '']) assert.equal(percentNumber(surface), null, JSON.stringify(surface));
});

// @lesson -- red with an unread reading of another shape than a read one (amounts.ts, UNREAD frozen, or its members in another order): a
// computation reads the two by a step their shape decides, so that its time follows which rows were read.
test('@lesson an unread reading is of one shape with a read one: the same members in the same order, and neither frozen', () => {
    for (const surface of ['$1,250.75', '12', '(1,234)']) {
        const reading = readAmount(surface);
        assert.deepEqual([Object.keys(reading), Object.isFrozen(reading)], [Object.keys(UNREAD), Object.isFrozen(UNREAD)], surface);
    }
});

// @lesson -- red with the reader taking English's grouping alone (amounts.ts, decimalOf): "EUR 1.200,00" unread, "USD 48 250" two numbers;
// red with an apostrophe's or a lakh's grouping unread, a comma's decimals read only beside a currency, a first group past three digits or
// of a zero first read as thousands, or a point before three digits beside a currency of no scale read as English's decimals.
test('@lesson an amount whatever its writing of thousands: by commas, points, spaces or apostrophes, in threes or in lakhs, a point\'s or a comma\'s decimals after them; a comma\'s decimals beside a unit or a scale; a point before three digits English\'s decimals, but beside a currency of no scale neither reading', () => {
    const cases: Array<[string, number, string]> = [
        ['EUR 1.200,00', 1200, 'EUR'], ['€ 1.234.567,89', 1234567.89, 'EUR'], ['1.234.567 EUR', 1234567, 'EUR'], ['USD 48 250', 48250, 'USD'],
        ['1 200,00 EUR', 1200, 'EUR'], ['1.200', 1.2, ''], ['GBP 1,200.50', 1200.5, 'GBP'], ['$1,000', 1000, '$'],
        ["CHF 7'318.42", 7318.42, 'CHF'], ['7’318,42 CHF', 7318.42, 'CHF'], ["1'234'567", 1234567, ''], ['₹12,00,000', 1_200_000, 'INR'],
        ['INR 1,20,000.50', 120000.5, 'INR'], ['3,50,00,000', 35_000_000, ''], ['€4,5', 4.5, 'EUR'], ['4,5 m', 4_500_000, ''], ['12,5%', 12.5, '%'],
        ['€0,500', 0.5, 'EUR'], ['1.250%', 1.25, '%'], ['€1.500 million', 1_500_000, 'EUR'],
        // Every separator the rules read between a value's parts, the invisible ones among them, as a space.
        ['£6\u200b153.92', 6153.92, 'GBP'], ['USD\u2060300', 300, 'USD'], ['1\ufeff200,00\u200f€', 1200, 'EUR'],
    ];
    for (const [surface, value, unit] of cases) assert.deepEqual(readAmount(surface), { read: true, value, unit }, surface);
    for (const surface of ['1.200,0.5 EUR', '48 25 USD', '12 34 567 EUR', "5'10", '1234,567', '0,500', '12,000,00', '£1.200', '1.000 €', '$2.125']) {
        assert.equal(readAmount(surface).read, false, surface);
    }
});

// @lesson -- red with the reader keeping a table of its own beside the rules' or leaving a writing of theirs out (amounts.ts, tokens; the
// tables of detectors/amount.ts): a sum the rules mask as an amount, "5 grand", "300 usd", "–£120", read as none or as another value.
test('@lesson every writing of the rules\' tables is read: each sign to its unit, each code they read in lower case to its code, each scale and currency\'s word to its multiplier and unit, a country\'s dollar to its code, a penny, each minus to a negative; each multiplier a power of ten', () => {
    const power = (by: number) => Math.round(Math.log10(by));
    for (const [sign, unit] of CURRENCY_SIGNS) assert.deepEqual(read(`${sign}7`), [7, unit], sign);
    for (const code of LOWER_CASE_CODES) assert.deepEqual(read(`7 ${code}`), [7, code.toUpperCase()], code);
    for (const [scale, by] of AMOUNT_SCALES) assert.deepEqual(read(`7${scale}`), [Number(`7e${power(by)}`), ''], scale);
    for (const [word, unit, by] of CURRENCY_WORDS) assert.deepEqual(read(`7 ${word}`), [Number(`7e${power(by)}`), unit], word);
    for (const [country, code] of DOLLAR_COUNTRIES) assert.deepEqual(read(`7 ${country} dollars`), [7, code], country);
    assert.deepEqual(read(`7${PENNY[0]}`), [0.07, PENNY[1]], 'a penny');
    for (const minus of MINUS_SIGNS) assert.deepEqual(read(`${minus}£7`), [-7, 'GBP'], `U+${minus.codePointAt(0)!.toString(16)}`);
    for (const by of [...AMOUNT_SCALES.map(([, b]) => b), ...CURRENCY_WORDS.map(([, , b]) => b), PENNY[2]]) assert.equal(10 ** power(by), by, `${by}, a power of ten`);
    // One table: a sum the rules take with each sign whole is the sum the reader reads.
    for (const [sign, unit] of CURRENCY_SIGNS) {
        const text = `Paid ${sign}4,250.50 on 3 May.`;
        const spans = detectAmounts(text);
        assert.deepEqual(spans.map((s) => read(text.slice(s.start, s.end))), [[4250.5, unit]], `${sign}: one span, read`);
    }
});

// @lesson -- red with a writing the rules hold as an amount left unread or read as another value (amounts.ts, tokens and readAmount): a
// currency's word, a penny glued to its number or a cent, "grand", a country's dollar, a code in lower case; red with a penny read apart
// from its number ("3 p.m."), or a country's dollar read beside a currency no dollar is.
test('@lesson an amount written with a currency\'s word in any of its cases, a country\'s dollar before it, its penny or cent, "grand", a code in lower case: one value in its unit, the word\'s hundredth or thousand applied; a word of several currencies no unit holds, or of none, no currency', () => {
    const cases: ReadonlyArray<readonly [string, number, string]> = [
        ['300 pounds', 300, 'GBP'], ['300 POUNDS', 300, 'GBP'], ['£300 sterling', 300, 'GBP'], ['50 quid', 50, 'GBP'], ['1 Pound', 1, 'GBP'],
        ['100 dollars', 100, '$'], ['5 Bucks', 5, '$'], ['2.5 million dollars', 2_500_000, '$'], ['100 US dollars', 100, 'USD'], ['100 U.S. dollars', 100, 'USD'],
        ['40 Hong Kong dollars', 40, 'HKD'], ['50 Singapore cents', 0.5, 'SGD'], ['$100 dollars', 100, '$'], ['US$100 dollars', 100, 'USD'],
        ['300 euros', 300, 'EUR'], ['€300 Euro', 300, 'EUR'], ['1,000 yen', 1000, 'JPY'], ['¥1,000 yen', 1000, 'JPY'], ['500 rupees', 500, ''], ['₹500 rupees', 500, 'INR'],
        ['200 francs', 200, ''], ['CHF 200 francs', 200, 'CHF'], ['100p', 1, 'GBP'], ['250p', 2.5, 'GBP'], ['50 pence', 0.5, 'GBP'], ['75 cents', 0.75, ''],
        ['5 grand', 5000, ''], ['£5 grand', 5000, 'GBP'], ['2.5 Grand', 2500, ''], ['300 usd', 300, 'USD'], ['eur 12.50', 12.5, 'EUR'], ['1.2k gbp', 1200, 'GBP'],
    ];
    for (const [surface, value, unit] of cases) assert.deepEqual(read(surface), [value, unit], surface);
    for (const surface of ['100 p', '3 p.m.', '5 Canadian pounds', '£5 dollars', '5 euros USD', '300 try']) assert.equal(read(surface), 'unread', surface);
});

// @lesson -- red with a dash after a number read as its minus (amounts.ts, readAmount): "2024–2025" read as a negative where a span holds
// "2024–"; a statement's print writes its minus after the number with the hyphen-minus alone.
test('@lesson a minus after the number is a statement\'s, as its print writes it, the hyphen-minus or its forms; a dash of another writing after it, a range\'s, is none', () => {
    for (const surface of ['5.00-', '£5.00 -', '5.00\ufe63', '5.00\uff0d']) assert.deepEqual(read(surface), [-5, surface.includes('£') ? 'GBP' : ''], surface);
    for (const surface of ['5.00\u2013', '2024\u2013', '£5.00\u2212', '5.00\u2012']) assert.equal(read(surface), 'unread', surface);
    assert.deepEqual(read('\u2013£5.00'), [-5, 'GBP'], 'the control: before it, a minus of any writing');
});

// @lesson -- red with a rate's short form after a sum read as a word no table holds (amounts.ts, tokens; detectors/amount.ts, RATE_SHORT_FORMS):
// "\u00a31,200pcm", a span the rules take whole with the letters written onto it, unread by the comparison of the question's amounts.
test('@lesson a rate\'s short form that ends a sum, glued on or a space apart, is what it is paid by and no part of its value; before the sum, or followed by more, it is a word the reader does not know', () => {
    for (const form of RATE_SHORT_FORMS) for (const space of ['', ' ']) assert.deepEqual(read(`\u00a31,200${space}${form}`), [1200, 'GBP'], form);
    for (const surface of ['pcm \u00a3950', '\u00a3950 pcm 4', '\u00a3950 pcmx']) assert.equal(read(surface), 'unread', surface);
});

// @lesson -- red with a scale applied by a product of doubles (amounts.ts, readAmount): "£8.2m" read 8,199,999.999999999, apart from
// "£8,200,000"; red with two amounts set equal to fifteen significant digits (sameAmount), two values apart past them taken for one.
test('@lesson two writings of one decimal read one number to the last bit, whatever scale, word or penny moves its point, as a computation\'s eq compares them; two decimals apart, however far past the fifteenth digit, two', () => {
    for (const [a, b] of [['£8.2m', '£8,200,000'], ['$4.1 million', '$4,100,000.00'], ['£1.005k', '£1,005'], ['57p', '£0.57'], ['57 cents', '0.57'], ['£0.10', '£0.1']]) {
        assert.equal(readAmount(a).value, readAmount(b).value, `${a} and ${b}`);
        assert.ok(one(a, b), `${a} and ${b}`);
    }
    for (const [a, b] of [['£12,345,678,901,234.56', '£12,345,678,901,234.57'], ['1,234,567,890,123.456', '1,234,567,890,123.457'], ['£10', '£10.004']]) {
        assert.equal(one(a, b), false, `${a} and ${b}`);
    }
});

// @lesson -- red with a scale of the rules' table read by no reader (amounts.ts, the tables of detectors/amount.ts): "₹12 lakh" is unread, and
// the comparison misses the row that holds the question's ₹12,00,000; red with the raised point no decimal mark (decimalOf).
test('@lesson a sum written with a scale of any of the table\'s languages, or with the raised point, is one value with its writing in full: lakh and crore, Mio. and Mrd., MM, tn and bln', () => {
    const RUPEE = String.fromCodePoint(0x20b9), RAISED = String.fromCodePoint(0xb7);
    for (const [a, b] of [[`${RUPEE}12 lakh`, `${RUPEE}12,00,000`], [`${RUPEE}3.5 crore`, `${RUPEE}3,50,00,000`], ['EUR 4,5 Mio.', 'EUR 4,500,000'],
        ['EUR 2,3 Mrd.', 'EUR 2,300,000,000'], ['$12.5MM', '$12,500,000'], ['USD 3.2tn', '$3.2 trillion'], ['£4.5 bln', '£4.5 billion'],
        [`£6,153${RAISED}92`, '£6,153.92'], [`£12${RAISED}50`, '£12.50'], [`1${RAISED}234${RAISED}567.50`, '1,234,567.50']]) {
        assert.ok(one(a, b), `${a} and ${b}`);
    }
    for (const [a, b] of [[`${RUPEE}12 lakh`, `${RUPEE}12,000`], ['EUR 2,3 Mrd.', 'EUR 2,300,000'], ['$12.5MM', '$12.5']]) assert.equal(one(a, b), false, `${a} and ${b}`);
});

// @lesson -- red with a number of no unit set equal to a percentage, or a percentage to it (amounts.ts, sameAmount): "25" taken for "25%".
test('@lesson two amounts meet in units that are one: the same; a sign and a code it names; a currency on one side alone, either side; a percentage a percentage alone, never a number of no unit nor a currency', () => {
    for (const [a, b] of [['25', '25'], ['25%', '25 %'], ['25', '£25'], ['$25', 'USD 25'], ['CAD 25', '$25'], ['¥25', 'JPY 25'], ['25 grand', '£25,000']]) {
        assert.ok(one(a, b) && one(b, a), `${a} and ${b}`);
    }
    for (const [a, b] of [['25', '25%'], ['25%', '£25'], ['USD 25', 'CAD 25'], ['$25', '¥25'], ['£25', '€25']]) assert.ok(!one(a, b) && !one(b, a), `${a} and ${b}`);
});

// @lesson -- red with a statement's mark the rules take read by the reader in some of its cases alone (amounts.ts, MARKS; detectors/amount.ts,
// STATEMENT_MARKS): "£95 cr" and "£95 dr." taken whole and unread; red with a mark a compact scale writes as written read as a sign
// (MARKS_AS_SCALES): "£95 Cr" a credit, en-IN's crore; red with a scale's plural form left unread or taken as no scale: "€2 miliony" read
// as 2 EUR, which no language's reading of it is.
test('@lesson a statement\'s credit and debit after a sum, in any case and with a dot, are read with its sign, but as a language\'s compact scale writes it, which leaves the sum unread; a scale of any language\'s plural form makes the sum unread, never its number alone', () => {
    for (const [written, value] of [['£95 CR', 95], ['£95 cr', 95], ['£95 cR', 95], ['£95 CR.', 95], ['£95 Dr', -95], ['£95 dr.', -95], ['£95 dR', -95], ['£95 OD', -95]] as const) {
        assert.deepEqual(readAmount(written), { read: true, value, unit: 'GBP' }, written);
    }
    for (const written of ['£95 Cr', '£95 Cr.', '₦12 D']) assert.deepEqual(readAmount(written), UNREAD, written);
    for (const written of ['€2 miliony', '€5 milionů', '2 мільёны €', '€1,5 milionu']) assert.deepEqual(readAmount(written), UNREAD, written);
    const text = 'Paid €2 miliony and €5 milionů in fees.';
    assert.deepEqual(detectAmounts(text).map((s) => text.slice(s.start, s.end)), ['€2 miliony', '€5 milionů'], 'the sum and its scale one span');
});
