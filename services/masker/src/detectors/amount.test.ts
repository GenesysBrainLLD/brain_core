import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AMOUNT_SCALES, detectAmounts, isARate, MINUS_SIGNS, numbersWhole, RUNTIME_SCALES } from './amount.ts';
import { COMPACT_SCALES, PERCENT_WORDS_AFTER, PERCENT_WORDS_BEFORE } from './cldrTables.ts';
import { readAmount, UNREAD } from '../compute/amounts.ts';
import { assertLinear } from '../testing/cost.ts';

const found = (text: string) => detectAmounts(text).map((s) => text.slice(s.start, s.end));

test('a currency code and its whole number are one span, the code before or after it, spaced or glued, in capitals or in lower case; a currency word after another number is a span of its own', () => {
    assert.deepEqual(found('The invoice was USD 1,250.75 in total.'), ['USD 1,250.75']);
    assert.deepEqual(found('The deposit was GBP 980.00 and the fee was 45 pounds.'), ['GBP 980.00', '45 pounds']);
    assert.deepEqual(found('EUR1200 then usd 50'), ['EUR1200', 'usd 50']);
    assert.deepEqual(found('1,250.75 USD'), ['1,250.75 USD']);
});

test('a code in lower case, as a chat writes it, but the codes that are English words', () => {
    assert.deepEqual(found('yes, aud 95.19 due wednesday; the bill was jpy 349,240; chf 71 each'), ['aud 95.19', 'jpy 349,240', 'chf 71']);
    assert.deepEqual(found('try 5 times with 5 php files'), []);
});

test('the symbol, before or after, with a magnitude and a trailing code', () => {
    assert.deepEqual(found('She paid $1,250.75 last week.'), ['$1,250.75']);
    assert.deepEqual(found('a $1.5 million deal and a $3k bonus'), ['$1.5 million', '$3k']);
    assert.deepEqual(found('rent of £980, a refund of -$50 and US$20'), ['£980', '-$50', 'US$20']);
    assert.deepEqual(found('$1,250.75 USD'), ['$1,250.75 USD']);
    assert.deepEqual(found('50€ or 50 € or €50'), ['50€', '50 €', '€50']);
});

test('the words, in every case a text writes them: dollars, pounds, bucks, quid, grand, pence', () => {
    assert.deepEqual(found('The invoice was 1,250.75 dollars in total.'), ['1,250.75 dollars']);
    assert.deepEqual(found('it cost 300 bucks, 20 quid and 5 grand'), ['300 bucks', '20 quid', '5 grand']);
    assert.deepEqual(found('TOTAL 45 POUNDS and 2 Million Dollars'), ['45 POUNDS', '2 Million Dollars']);
    assert.deepEqual(found('only 50p and 300 Canadian dollars'), ['50p', '300 Canadian dollars']);
    assert.deepEqual(found('at 10pm'), [], 'a time, not pence');
});

test('a bare sum in a money context: before a rate, or after a money word written as money is', () => {
    assert.deepEqual(found('She earns 85,000 a year.'), ['85,000']);
    assert.deepEqual(found('a salary of 85000 per annum, 45k a year, 1,200 a month, 120 per month'), ['85000', '45k', '1,200', '120']);
    assert.deepEqual(found('Balance: 1,250.75. The fee is 249.99, total 3,400'), ['1,250.75', '249.99', '3,400']);
    // A statement's columns -- paid or money, out or in -- in any case, with or without a colon.
    assert.deepEqual(found('Paid out: 250.00; paid in 1,200.00; MONEY OUT 45.10; Money in: 7.40'), ['250.00', '1,200.00', '45.10', '7.40']);
    // Not taken: a small whole number before a rate, and a whole number after a money word (declared limits).
    assert.deepEqual(found('eat 5 a day; earn 50 an hour; a fee of 250'), []);
});

// @lesson -- red with the rates a letting writes short left out (amount.ts, RATE): "300 pw" and "1,250 p.c.m." are no sums.
test('@lesson a bare sum before a rate a letting writes short is read as money -- a calendar month\'s, a week\'s, with their dots or none --, a small one none', () => {
    assert.deepEqual(found('Rent 1,200 pcm, a room at 300 pw, 1,250 p.c.m. or 280 p.w.; 5 pw is none'), ['1,200', '300', '1,250', '280']);
});

test('@lesson a date and a sum are kept apart: no year, part of a date or store number is an amount beside a payment word or before a rate; of 200 lines, each a date, a payment word, a store number and a sum, the 200 sums alone are read', () => {
    // A statement's lines, each a date, a payment word, a store number and its amount.
    const lines: string[] = [];
    const expected: string[] = [];
    for (let i = 1; i <= 200; i++) {
        const day = String(1 + (i % 28)).padStart(2, '0');
        const amount = `$${(1000 + i * 7.31).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/, ',')}`;
        lines.push(`${day}/03/2025  Card payment, store ${i}  ${amount}`);
        expected.push(amount);
    }
    const statement = lines.join('\n');
    assert.ok(statement.length > 9000, 'a page of 200 lines');
    assert.deepEqual(found(statement), expected);
    // And the payment words beside a year, a date, a store number: none.
    for (const text of ['Payment on 14 March 2025', 'paid in 2025', 'payment due 2025-03-14', '2025 payment', 'Card payment 145',
        'Payment 2025', 'paid on 03/14/2025', 'invoice 2024-117', 'In 2024 a year ago', 'paid 2 days ago', 'Paid out 2025',
        'money in 2024', 'paid in 3 instalments']) {
        assert.deepEqual(found(text), [], text);
    }
});

test('@lesson the span ends with the number, or with a magnitude that is a word of its own: "$12,345.67 more" and "$5 more" end at the number, "$5m" at its "m"', () => {
    assert.deepEqual(found('Alice then paid $12,345.67 more.'), ['$12,345.67']);
    assert.deepEqual(found('$5m and $5 more'), ['$5m', '$5']);
});

test('a number with no currency and no money context is no amount', () => {
    for (const text of ['There were 1,250 people', 'Section 3.14', 'Store 145, till 3', 'Room 12', '85,000 people a year visit']) {
        assert.deepEqual(found(text), [], text);
    }
});

// The separators a pasted, PDF or OCR text writes, on the detector alone. Characters no hand types are built from their code
// points, so that this file holds none of them.
const TAB = '\t';
const NBSP = String.fromCodePoint(0xa0);
const cp = (code: number) => String.fromCodePoint(code);

test('@lesson every separator a pasted, PDF or OCR text writes between the symbol or the code and the number', () => {
    // A space, a tab and a no-break space between the code or the symbol and the number: one amount each, its separator in it.
    assert.deepEqual(found('Paid USD 1250.50'), ['USD 1250.50']);
    assert.deepEqual(found(`Paid USD${TAB}1250.50`), [`USD${TAB}1250.50`]);
    assert.deepEqual(found(`Paid $${NBSP}1250.50`), [`$${NBSP}1250.50`]);
    for (const [text, amount] of [['Paid USD   980.00 today.', 'USD   980.00'], [`Fee${TAB}$${TAB}45.00`, `$${TAB}45.00`],
        [`The bill was 1,250.50${NBSP}USD.`, `1,250.50${NBSP}USD`], [`Balance${TAB}1,250.50${TAB}GBP`, `1,250.50${TAB}GBP`],
        [`He paid 300${NBSP}dollars in cash.`, `300${NBSP}dollars`], [`paid usd${TAB}75 on friday`, `usd${TAB}75`]]) {
        assert.deepEqual(found(text), [amount], text);
    }
    // Every space separator of Unicode (Zs) and the tab, after a symbol and after a code.
    const spaces = [0x09, ...Array.from({ length: 0x110000 }, (_, c) => c).filter((c) => (c < 0xd800 || c > 0xdfff) && /\p{Zs}/u.test(cp(c)))];
    assert.equal(spaces.length, 18);
    for (const code of spaces) {
        for (const amount of [`£${cp(code)}250`, `GBP${cp(code)}1,200.00`, `€${cp(code)}99.95`]) {
            assert.deepEqual(found(`Deposit: ${amount} today`), [amount], `${code.toString(16)} ${amount}`);
        }
    }
});

test('@lesson a code after a bare number is read with the money after it: of "Order 55210 GBP 19.99" the amount is "GBP 19.99", never the order number', () => {
    for (const [text, amount] of [['Order 55210 GBP 19.99', 'GBP 19.99'], ['Room 402 USD 75.00', 'USD 75.00'], ['Desk 2 USD 150.00', 'USD 150.00'],
        [`Room 402${TAB}USD${TAB}75.00`, `USD${TAB}75.00`], ['Flat 12 EUR 1,900', 'EUR 1,900']]) {
        assert.deepEqual(found(text), [amount], text);
    }
    // A statement writes the code after each amount, and two amounts stay two; a year after a code stays a year.
    assert.deepEqual(found('PAYMENT ROJAS & MERCADO LLC   60.36 GBP   8,423.83 GBP'), ['60.36 GBP', '8,423.83 GBP']);
    assert.deepEqual(found('Budget 5000 USD 2024'), ['5000 USD']);
});

test('@lesson no year, ZIP, house, flat, room or order number is an amount, whatever the separators beside it', () => {
    for (const [text, amounts] of [
        [`Room 402${TAB}floor 3${TAB}order 55210${TAB}2024`, []], [`In 2024 we paid $${NBSP}1,200 for repairs.`, [`$${NBSP}1,200`]],
        [`House number 27 sold for £${NBSP}250,000.`, [`£${NBSP}250,000`]], [`ZIP 02108${TAB}Total${TAB}$50.00`, ['$50.00']],
        [`Flat 12 costs $${NBSP}900 a month.`, [`$${NBSP}900`]], ['Order 55210    $  19.99', ['$  19.99']],
        [`Year: 2024    Amount: USD    2,500.00`, ['USD    2,500.00']], [`Invoice 10422:${TAB}GBP${TAB}310.00, due 2025.`, [`GBP${TAB}310.00`]],
        [`Call 0113 496 0123 about the $${NBSP}300 refund.`, [`$${NBSP}300`]], ['Room 101 on floor 3; the invoice total was £1,250.00.', ['£1,250.00']],
    ] as const) {
        assert.deepEqual(found(text), amounts, text);
    }
});

test('every pattern reads 18,000 characters of the shape it reads in time linear in them', () => {
    // A cost read as the CPU time the process spends, never the wall clock, which another process's load moves
    // (services/masker/src/testing/cost.ts): each shape costs at 18,000 characters under 8 times what it costs at 4,500, where a
    // quadratic cost is 16 times, and under 100 ms. A pattern that splits a run of spaces two ways costs the run's square, as would
    // amounts each asked of every amount before them, which detectors/inOrder.ts keeps linear (pipeline/cost.detection.test.ts).
    const n = 18_000;
    const fill = (unit: string) => (length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    found('Paid USD 1,250.50 and $5 a day');
    for (const [name, make] of Object.entries({
        spaces: fill(' '), tabs: fill(TAB), nbsp: fill(NBSP), symbols: fill('$ '), codes: fill(`USD${TAB}`), thousands: fill('1,000 '),
        'a money word then spaces': (length: number) => `paid${' '.repeat(length - 13)}1,000.00`, 'money words': fill('paid of is '),
        'numbers and codes': fill(`12${TAB}USD${TAB}`), 'a statement': fill('60.36 GBP   '), 'rates': fill('100 a year '),
        'pointed thousands': fill('1.000.000 EUR '), 'a pointed run': (length: number) => `EUR 1${'.000'.repeat(Math.floor((length - 5) / 4))}`,
        'sums as cells': fill('4,182.65    '), 'a gap between two sums': (length: number) => `4,182.65${' '.repeat(length - 16)}1,250.00`,
        'sums in a run': fill('1,234.56 '),
        // A register's line of cells, a date before them: each line's first date and end read once, whatever the cells it holds.
        'sums as cells two spaces apart': fill('1,000.00  '), 'a dated line of sums under 1,000': (length: number) => `01/03  1,250.00\n01/03  ${fill('12.50  ')(length - 23)}`,
        'a dated line of sums under 1,000, the last a sum in full': (length: number) => `01/03  ${fill('12.50  ')(length - 17)}1,250.00`,
    })) {
        assertLinear(name, detectAmounts, make, n, 100);
    }
});

test('@lesson a code between two bare numbers is read with the one after it that is its amount, whatever stands before: of "Room 402 USD 75" the amount is "USD 75", never the room number', () => {
    for (const [text, amount] of [['Room 402 USD 75', 'USD 75'], ['Order 55210 GBP 20 refunded.', 'GBP 20'], ['Flat 12 EUR 900', 'EUR 900'],
        ['Invoice 7781 USD 450 due Friday.', 'USD 450'], ['Room 402 USD 75 per night', 'USD 75'], ['Desk 2 USD 150', 'USD 150'],
        ['Order #55210 GBP 20', 'GBP 20'], ['Invoice no. 7781 USD 450', 'USD 450'], [`Room 402${TAB}USD${TAB}75`, `USD${TAB}75`],
        // Any label before the bare number -- a colon after it, words no list holds, "#" alone, "ID" --: the amount stays the code's.
        ['Room: 402 USD 75', 'USD 75'], ['Order: 55210 GBP 20 refunded.', 'GBP 20'], ['Order no: 55210 GBP 20', 'GBP 20'], ['Qty 3 USD 75', 'USD 75'],
        ['Flight 202 USD 450', 'USD 450'], ['Nights 3 USD 450', 'USD 450'], ['Model 3 USD 40000', 'USD 40000'], ['#402 USD 75', 'USD 75'],
        ['Ticket 9921 USD 80', 'USD 80'], ['Order ID 55210 GBP 20 refunded.', 'GBP 20']]) {
        assert.deepEqual(found(text), [amount], text);
    }
    // Two amounts with their codes after them stay two, whatever stands before them.
    for (const [text, amounts] of [['75 USD 20 EUR', ['75 USD', '20 EUR']], ['Double room 120 USD 110 EUR', ['120 USD', '110 EUR']],
        [`Room${TAB}120${TAB}USD${TAB}110${TAB}EUR`, [`120${TAB}USD`, `110${TAB}EUR`]], ['Box 12 USD 10 EUR', ['12 USD', '10 EUR']],
        ['In that case 50 USD 40 EUR is the fee.', ['50 USD', '40 EUR']], ['12 USD 13 USD 14 USD 15 USD', ['12 USD', '13 USD', '14 USD', '15 USD']],
        // Written code then number, the run ends with a number: the quantity before it is no amount.
        ['Item 3 USD 75 USD 225', ['USD 75', 'USD 225']]] as const) {
        assert.deepEqual(found(text), amounts, text);
    }
    // A number of time, a date or a year after the code is none of its amount.
    for (const [text, amount] of [['Paid 75 USD 20 minutes ago', '75 USD'], ['Sent 500 EUR 3 days ago', '500 EUR'], ['Paid 75 USD 12 March', '75 USD'],
        ['Budget 5000 USD 2024', '5000 USD'], ['Room 402 costs 75 USD', '75 USD']]) {
        assert.deepEqual(found(text), [amount], text);
    }
});

test('@lesson a tab or a no-break space reads as a space wherever a sum is read across one, the amount the same: before a magnitude, a rate or a trailing "€", between "US" and "dollars", between a money word and its connective or its number', () => {
    for (const [text, amount] of [[`Paid $1.5${NBSP}million.`, `$1.5${NBSP}million`], [`She makes 85,000${TAB}a year.`, '85,000'],
        [`Paid 75${NBSP}€ today.`, `75${NBSP}€`], [`He paid 300 US${TAB}dollars.`, `300 US${TAB}dollars`], [`Rent paid${NBSP}1,250.50 on Monday.`, '1,250.50'],
        [`The total${TAB}is 1,250.50 now.`, '1,250.50']]) {
        assert.deepEqual(found(text), [amount], text);
    }
});

// @lesson -- red with the detector's numbers English's alone (amount.ts, NUMBER): "EUR 1.200,00" is read as "EUR 1.200" and a piece "00",
// two amounts at the ingest, and the reader of the first takes 1.2 of it.
test('@lesson an amount whose thousands are apart by points and its decimals after a comma is one amount, whatever its currency\'s place: the writing of most of Europe, read whole', () => {
    assert.deepEqual(found('The rent was EUR 1.200,00 a month.'), ['EUR 1.200,00']);
    assert.deepEqual(found('A fee of € 1.234.567,89 was paid, then 1.234,56 EUR.'), ['€ 1.234.567,89', '1.234,56 EUR']);
    assert.deepEqual(found('Paid 2.500,50 €; owed CHF 12.000,00.'), ['2.500,50 €', 'CHF 12.000,00']);
    assert.deepEqual(found('The invoice was USD 1,250.75 in total.'), ['USD 1,250.75'], 'English\'s writing, its thousands a comma');
    assert.deepEqual(found('The fee of 1.200,00 was paid in March.'), ['1.200,00'], 'a bare sum after a money word, whole');
});

// @lesson -- red with the detector's points read with a comma's decimals alone (amount.ts, POINTED): "EUR 1.200.000" is read as "EUR 1.200",
// its last group in clear and the reader taking 1.2 of it, and "1.200.000 EUR" or a sum after a money word is no amount.
test('@lesson an amount whose thousands are apart by points, of two groups or more and no decimals, is one amount, whatever its currency\'s place; one point alone the amount the detector reads, and points with no money beside them none', () => {
    assert.deepEqual(found('The price was EUR 1.200.000 in total.'), ['EUR 1.200.000']);
    assert.deepEqual(found('It sold for 1.200.000 EUR, then for \u20ac 1.234.567.890.'), ['1.200.000 EUR', '\u20ac 1.234.567.890']);
    assert.deepEqual(found('The fee of 1.200.000 was paid in March.'), ['1.200.000']);
    assert.deepEqual(found('She earns 1.200.000 a year; CHF 12.500.000,50 and 3.000.000 \u20ac were paid.'), ['1.200.000', 'CHF 12.500.000,50', '3.000.000 \u20ac']);
    assert.deepEqual(found('The rent was EUR 1.200 a month.'), ['EUR 1.200']);
    for (const text of ['Born on 12.03.1941 in Leeds', 'There were 1.200.000 people', 'Version 1.200.300 shipped']) assert.deepEqual(found(text), [], text);
});

/** What a span over `piece`, of the amount family unless given another, holds once the masking reads it whole (numbersWhole). */
const wholeOf = (text: string, piece: string, type = 'AMOUNT', category = type === 'AMOUNT' ? 'amount' : undefined): string => {
    const start = text.indexOf(piece);
    assert.ok(start >= 0, piece);
    const [span] = numbersWhole(text)([{ start, end: start + piece.length, type, ...(category === undefined ? {} : { category }) }]);
    return text.slice(span!.start, span!.end);
};
/** A number written in the digits that start at `zero`, its marks given: "7,318.42" in Thai, Devanagari, Arabic-Indic or full-width digits. */
const inDigits = (written: string, zero: number, marks: Readonly<Record<string, string>> = {}) =>
    [...written].map((ch) => (/[0-9]/.test(ch) ? cp(zero + Number(ch)) : marks[ch] ?? ch)).join('');

test('@lesson an amount a reading holds in part is masked whole: a span whose start or end falls inside a number takes all of it, whatever mark the number holds between its groups and whatever script writes its digits', () => {
    const NNBSP = cp(0x202f), THIN = cp(0x2009), RSQUO = cp(0x2019);
    const ARABIC = { ',': cp(0x66c), '.': cp(0x66b) }, FULL = { ',': cp(0xff0c), '.': cp(0xff0e) };
    for (const [text, piece, whole] of [
        // Cut at the start and at the end, the thousands a comma and the decimals a point.
        ['Repairs October            7,318.42\n90412', '318.42', '7,318.42'], ['Repairs October            7,318.42\n90412', '7,318', '7,318.42'],
        ['Repairs 7,318.42 net', '7,3', '7,318.42'], ['Repairs 17,318,904.06 net', '318,904.06', '17,318,904.06'],
        // Points between the thousands and a comma before the decimals; spaces of every width; apostrophes; lakhs and crores.
        ['Due 2.345.678,90 now', '345.678,90', '2.345.678,90'], ['Due 2.345.678,90 now', '2.345', '2.345.678,90'],
        [`Due 2${NNBSP}345${NNBSP}678,90 now`, '678,90', `2${NNBSP}345${NNBSP}678,90`], [`Due 2${NBSP}345,90 now`, '345,90', `2${NBSP}345,90`],
        [`Due 2${THIN}345.90 now`, '2', `2${THIN}345.90`], ['Due 2 345 678 now', '345 678', '2 345 678'],
        ["Due 2'345'678.90 now", "345'678.90", "2'345'678.90"], [`Due 2${RSQUO}345.90 now`, '345.90', `2${RSQUO}345.90`],
        ['Due 4,56,78,912.50 now', '78,912.50', '4,56,78,912.50'], ['Due 12,34,567 now', '12', '12,34,567'],
        // A number of no grouping, its decimals after a point or a comma.
        ['Due 7345,90 now', '90', '7345,90'], ['Due 7345.90 now', '7345', '7345.90'],
        // Other scripts' digits, and their marks: Arabic-Indic, Devanagari, Thai, full-width.
        [`Due ${inDigits('7,318.42', 0x660, ARABIC)} now`, inDigits('318.42', 0x660, ARABIC), inDigits('7,318.42', 0x660, ARABIC)],
        [`Due ${inDigits('7,318.42', 0x966)} now`, inDigits('318.42', 0x966), inDigits('7,318.42', 0x966)],
        [`Due ${inDigits('2.345,90', 0xe50)} now`, inDigits('2.345', 0xe50), inDigits('2.345,90', 0xe50)],
        [`Due ${inDigits('7,318.42', 0xff10, FULL)} now`, inDigits('318.42', 0xff10, FULL), inDigits('7,318.42', 0xff10, FULL)],
        // The sign and the currency that touch the number go with it, before it and after it.
        ['Refund -7,318.42 noted', '318.42', '-7,318.42'], ['Refund GBP -7,318.42 noted', '318.42', 'GBP -7,318.42'],
        [`Refund ${cp(0x20ac)} 7.318,42 noted`, '318,42', `${cp(0x20ac)} 7.318,42`], ['Refund 7,318.42 USD noted', '318.42', '7,318.42 USD'],
        [`Refund 7 318,42${NBSP}${cp(0x20ac)} noted`, '318,42', `7 318,42${NBSP}${cp(0x20ac)}`], ['Refund 7,318.42 pounds noted', '318.42', '7,318.42 pounds'],
        // A hyphen a letter or a digit stands before is no sign: a reference's, a range's.
        ['Ref A-7,318.42 noted', '318.42', '7,318.42'], ['Pages 10-7,318.42 noted', '318.42', '7,318.42'],
    ] as const) {
        assert.equal(wholeOf(text, piece), whole, `${text} | ${piece}`);
    }
});

test('@lesson a rule that reads a sum in part masks it whole: a space, an apostrophe or lakhs between its thousands, a comma before its decimals', () => {
    const NNBSP = cp(0x202f);
    for (const [text, amount] of [['Paid $7 318.42 today', '$7 318.42'], ["Paid CHF 7'318.42 today", "CHF 7'318.42"], [`Paid ${cp(0x20b9)}7,31,842.50 today`, `${cp(0x20b9)}7,31,842.50`],
        [`Paid ${cp(0x20ac)}7318,42 today`, `${cp(0x20ac)}7318,42`], [`Paid USD 7${NNBSP}318.42 today`, `USD 7${NNBSP}318.42`], ['Paid INR 7,31,842 today', 'INR 7,31,842']]) {
        const spans = numbersWhole(text)(detectAmounts(text));
        assert.deepEqual(spans.map((s) => text.slice(s.start, s.end)), [amount], text);
    }
});

test('@lesson what one number does not hold stays apart: two cells of a sheet, two numbers no grouping joins, a date, a range, an address, a version, a phone, a list, a comma-separated row\'s cells', () => {
    for (const [text, piece] of [
        // A gap between two cells, of spaces or a tab; one space where no grouping joins the groups: a first group holds three digits at most.
        ['Grades 41277            52390', '41277'], [`Grades 41277${TAB}52390`, '52390'], ['Grades 41277 52390', '52390'], ['Grades 41277 523', '523'],
        ['Totals 1,250.00 3,400.00', '3,400.00'], ['Totals 1,250.00 3,400.00', '1,250.00'],
        // A date, a range, an address, a version, a phone, a list, where the marks run past what a number holds.
        ['Born 14.03.1985 in Leeds', '03'], ['Born 14/03/1985 in Leeds', '1985'], ['Pages 10-20 read', '20'], ['Host 192.168.10.20 down', '168'],
        ['Version 10.4.12 shipped', '12'], ['Call 212 555 0123 today', '555'], ['Call 020 7946 0958 today', '7946'], ['Scores 1, 2, 3', '2'],
        ['Scores 1,2,3', '2'], ['Code 1,234,56 here', '56'], ['Born 14 03 1985 in Leeds', '1985'], ['Scores 12,34 567 here', '567'],
        ['Totals 1,234 567 here', '567'],
        // A comma glued to the run, a word or a mark on its far side: a comma-separated row's cells, never one number's.
        ['Ann Lee,41277,52', '41277'], ['Ann Lee,41277,52', '52'], ['52,41277,Leeds', '41277'], ['Ann Lee,12,345,Leeds', '345'],
    ] as const) {
        assert.equal(wholeOf(text, piece), piece, `${text} | ${piece}`);
    }
    // A date and a sum a space parts are each their own.
    assert.equal(wholeOf('Paid 14.03.1985 7,318.42', '318.42'), '7,318.42');
    // A span read whole is the span given, and a list read whole the list given.
    const text = 'Repairs 7,318.42 net';
    const spans = [{ start: 8, end: 16, type: 'AMOUNT' }];
    assert.equal(numbersWhole(text)(spans), spans);
});

/** Every language the runtime's CLDR formats numbers in, each alone and with every region: the locales its numbers are written for. */
function everyLocale(): string[] {
    const letters = Array.from({ length: 26 }, (_, k) => String.fromCharCode(97 + k));
    const codes = letters.flatMap((a) => letters.flatMap((b) => [a + b, ...letters.map((c) => a + b + c)]));
    const regions = letters.flatMap((a) => letters.map((b) => (a + b).toUpperCase()));
    return Intl.NumberFormat.supportedLocalesOf(codes).flatMap((language) => [language, ...regions.map((region) => `${language}-${region}`)]);
}

// @lesson -- red with a mark CLDR writes a number with left out of the numbers' marks (amount.ts, MARKS): N'Ko's sum, its thousands apart by
// the Arabic comma, is read as "420.55" and two numbers before it, the model's cut leaving the thousands in clear.
test('@lesson every mark and digit the runtime\'s CLDR writes a sum with, in every language and region it knows, is read as one number where a span cuts it: its group mark between threes, its decimal mark, its own digits', () => {
    const writings = new Map<string, string>();
    for (const locale of everyLocale()) {
        let parts: Intl.NumberFormatPart[];
        try {
            parts = new Intl.NumberFormat(locale, { minimumFractionDigits: 2 }).formatToParts(7318420.55);
        } catch {
            continue;
        }
        const digits = [...parts.filter((p) => p.type === 'integer' || p.type === 'fraction').map((p) => p.value).join('')];
        // A digit past the Basic Multilingual Plane stays as written in the digits' view (separators.ts, readDigits): no number's there.
        if (digits.length !== 9 || digits.some((d) => d.length > 1)) continue;
        const group = parts.find((p) => p.type === 'group')!.value;
        const decimal = parts.find((p) => p.type === 'decimal')!.value;
        writings.set(`${digits[0]}${group}${digits.slice(1, 4).join('')}${group}${digits.slice(4, 7).join('')}${decimal}${digits.slice(7).join('')}`, locale);
    }
    assert.ok(writings.size >= 15, `${writings.size} writings`);
    for (const [written, locale] of writings) {
        for (const piece of [written.slice(-2), written.slice(0, 1)]) assert.equal(wholeOf(`Paid ${written} today`, piece), written, `${locale}: ${written} | ${piece}`);
    }
});

// @lesson -- red with the raised point read as a full stop (amount.ts, MARKS): a sum its thousands apart by raised points holds three points
// joining its groups, as a version does, and is no number: the model's cut at its decimals leaves its thousands in clear.
test('@lesson a number written with the raised point -- between its thousands or before its decimals --, with another writing of the apostrophe, or with a comma or a full stop of another form, is read as one where a span cuts it', () => {
    const RAISED = cp(0xb7), ANO_TELEIA = cp(0x387), MODIFIER = cp(0x2bc), RSQUO = cp(0x2019), SMALL_COMMA = cp(0xfe50), SMALL_STOP = cp(0xfe52), ONE_DOT = cp(0x2024);
    for (const [text, piece, whole] of [
        [`Due 1${RAISED}234${RAISED}567.50 now`, '567.50', `1${RAISED}234${RAISED}567.50`], [`Due 5,642${RAISED}07 now`, '07', `5,642${RAISED}07`],
        [`Due 12${RAISED}5 now`, '5', `12${RAISED}5`], [`Due 7${ANO_TELEIA}318${ANO_TELEIA}420 now`, '420', `7${ANO_TELEIA}318${ANO_TELEIA}420`],
        [`Due 1${MODIFIER}234${MODIFIER}567.50 now`, '1', `1${MODIFIER}234${MODIFIER}567.50`],
        [`Due 1'234${RSQUO}567${MODIFIER}890 now`, '890', `1'234${RSQUO}567${MODIFIER}890`],
        [`Due 7${SMALL_COMMA}318${SMALL_STOP}42 now`, '42', `7${SMALL_COMMA}318${SMALL_STOP}42`], [`Due 7,318${ONE_DOT}42 now`, '7', `7,318${ONE_DOT}42`],
    ] as const) {
        assert.equal(wholeOf(text, piece), whole, `${text} | ${piece}`);
    }
    // Raised points that join groups past what one number holds are a list's, as full stops are a version's.
    assert.equal(wholeOf(`Steps 1${RAISED}2${RAISED}3${RAISED}4 done`, '3'), '3');
});

// @lesson -- red with a scale left out of the one table (amount.ts, SCALES): "INR 12 lakh" is read as "INR 12", its scale in clear and its
// value a lakh short of itself.
test('@lesson every scale of the one table is read with the sum it follows, spaced or glued: by the rule beside a currency and before a rate, and where a reading cuts the sum', () => {
    // What each scale multiplies by, a word in any of its three cases: what the comparison of a question's amounts reads a value by.
    const TIMES: Readonly<Record<string, number>> = { thousand: 1e3, k: 1e3, K: 1e3, 'Tsd.': 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5,
        million: 1e6, m: 1e6, M: 1e6, mn: 1e6, Mn: 1e6, MN: 1e6, MM: 1e6, mln: 1e6, Mio: 1e6, 'Mio.': 1e6, crore: 1e7, crores: 1e7, billion: 1e9,
        b: 1e9, bn: 1e9, Bn: 1e9, BN: 1e9, bln: 1e9, Mrd: 1e9, 'Mrd.': 1e9, mld: 1e9, trillion: 1e12, tn: 1e12, trn: 1e12 };
    for (const [scale, times] of AMOUNT_SCALES) assert.equal(times, TIMES[scale] ?? TIMES[scale.toLowerCase()], scale);
    for (const scale of Object.keys(TIMES)) assert.ok(AMOUNT_SCALES.some(([written]) => written === scale), scale);
    for (const [scale] of AMOUNT_SCALES) {
        for (const space of [' ', '']) {
            assert.deepEqual(found(`Paid USD 7${space}${scale} today.`), [`USD 7${space}${scale}`], scale);
            assert.equal(wholeOf(`Spent 7.5${space}${scale} on it`, '7.5'), `7.5${space}${scale}`, scale);
        }
        assert.deepEqual(found(`She earns 7 ${scale} a year.`), [`7 ${scale}`], scale);
    }
});

// @lesson -- red with a sum's sign after it left out of its span (amount.ts, sumAround, SIGN_AFTER): "£1,234.56-", "£12.50 DR" stored
// positive, the sign in clear; red with a range's dash, a dash before a word, or a mark that ends no cell read as one: "£80,000-£90,000",
// "£150 Dr Patel" and "£15 Dr's note" read as negatives; red with a currency's sign Unicode classes as one read as none (SYMBOL).
test('@lesson a sum takes its sign after it, as a statement prints it -- a minus glued on, a credit\'s, a debit\'s or an overdraft\'s mark ending its cell --, never a range\'s dash, a word\'s, a title\'s or an initial\'s; any sign Unicode classes as a currency\'s writes a sum', () => {
    for (const [text, piece, whole] of [['Closing balance £1,234.56-\nOpening the next', '£1,234.56', '£1,234.56-'], ['05/03  FEE  £12.50 DR  1,246.20', '£12.50', '£12.50 DR'],
        ['Overdraft  £310.00 OD\nNext', '£310.00', '£310.00 OD'], ['Refund\t£9.99CR\tnoted', '£9.99', '£9.99CR'], ['Paid £80,000-£90,000 a year', '£80,000', '£80,000'],
        ['Paid £80,000- £90,000 a year', '£80,000', '£80,000'], ['Paid £80,000-90,000 a year', '£80,000', '£80,000'], ['Paid £80,000-each', '£80,000', '£80,000'],
        // A mark that ends no cell, a word after a minus: neither the sum's; a statement's next column, two spaces apart, keeps it.
        ['A fee of £150 Dr Patel set', '£150', '£150'], ['Paid £50 D. Jones today', '£50', '£50'], ['The price was £50- final offer', '£50', '£50'],
        ['A fee of £12.50 DR today', '£12.50', '£12.50'], ["I paid £15 Dr's note fee.", '£15', '£15'], ['The £150 Dr appointment', '£150', '£150'],
        ['A fee of £12.50 DR.', '£12.50', '£12.50 DR.'], ['Paid £15 Dr. Patel today', '£15', '£15'],
        ['Bought £5 D-cell batteries', '£5', '£5'], ['A £150 D grade', '£150', '£150'],
        ['05/03  CAFE  3.80-  1,246.20', '3.80', '3.80-']] as const) {
        assert.equal(wholeOf(text, piece), whole, text);
    }
    assert.deepEqual([found('Payments: \u20a8 25,000 to the supplier.'), found('Paid \u20b525,000 to the agent.')], [['\u20a8 25,000'], ['\u20b525,000']]);
});

// @lesson -- red with a minus before another sum taken as a sign outside a register's dated row (amount.ts, sumAround, beforeASum): "£80-  £90"
// read as minus eighty, or in a line a date opens not ("On 09/03/2025 the quote was £80- £90"); red with it left a dash in a dated row
// (inADatedRow): a statement's "3.80-" before its balance read positive; red
// with a statement's mark a language's compact scale writes too read as a sign (compute/amounts.ts, MARKS_AS_SCALES): "₹5 Cr", en-IN's
// crore, read as five rupees credited.
test('@lesson a minus between two sums is a range\'s dash but in a register\'s dated row, where it signs the first; a mark a language\'s compact scale writes too is taken with its sum, which it leaves unread', () => {
    for (const [text, piece, whole] of [['Paid £80-  £90 a year', '£80', '£80'], ['Paid £80-  90 a year', '£80', '£80'], ['Paid £80-  £90 on 09/03/2025', '£80', '£80'],
        ['05/03  CAFE  3.80-  1,246.20', '3.80', '3.80-'], ['09/03/2025  Refund  £80-  £1,246.20', '£80', '£80-'], ['Closing balance £1,234.56-\nOpening', '£1,234.56', '£1,234.56-'],
        // Any spaces before the balance, a tab or one, and a date of full stops alike.
        ['01/03/2025 Rent £80- £90', '£80', '£80-'], ['01/03/2025\tRent\t£80-\t£90', '£80', '£80-'], ['01.03.2025  Miete   1.250,00-  3.480,15', '1.250,00', '1.250,00-'],
        ['Paid £80- £90 a year', '£80', '£80'], ['Paid £80-\t£90 a year', '£80', '£80'],
        // A date a sentence names inside its line opens no row.
        ['On 09/03/2025 the quote was £80- £90 a year.', '£80', '£80'], ['Le 01.03.2025, le devis était de 80 €- 90 € par an.', '80 €', '80 €'],
        ['  01/03/2025 Rent £80- £90', '£80', '£80-']] as const) {
        assert.equal(wholeOf(text, piece), whole, text);
    }
    // Hausa's thousand "D" and en-IN's crore "Cr" after a sum: a debit or a credit as much as a scale, which no reading tells apart.
    for (const [text, piece, whole] of [['Raised ₹5 Cr', '₹5', '₹5 Cr'], ['Fee  £12.50 D', '£12.50', '£12.50 D']] as const) {
        assert.deepEqual([wholeOf(text, piece), readAmount(wholeOf(text, piece))], [whole, UNREAD], text);
    }
    assert.deepEqual(readAmount(wholeOf('Refund  £95 CR', '£95')), { read: true, value: 95, unit: 'GBP' }, 'the control: a mark no scale writes as written');
});

// @lesson -- red with the runtime's compact scales left out of a sum's (amount.ts, RUNTIME_SCALES), "\u20ac25 millones" read as "\u20ac25", its
// scale in clear, a scale of two words or another script's letter among them, "\u20ac25 mil millones" read as "\u20ac25 mil"; with one read at a
// language's multiplier, "$15 min" read as fifteen thousand; with a Latin letter or two among them, "$ 900 a month" read as "$ 900 a"; or
// with them beside a bare number (BARE_MAGNITUDE, WRITTEN_AS_A_SUM): "30 min a day" read as a sum, and so a street's "300 min" a span cuts.
test('@lesson a compact scale of the runtime\'s, of one word or two, is read with a sum its currency writes, spaced or glued, and where a reading cuts the sum, its value unread; none a Latin letter or two writes, none the table writes in any case, and none beside a bare number, before a rate or where a span of another family cuts it', () => {
    const table = new Set(AMOUNT_SCALES.map(([scale]) => scale.toLowerCase()));
    assert.ok(RUNTIME_SCALES.length > 0);
    for (const scale of RUNTIME_SCALES) {
        assert.ok(COMPACT_SCALES.includes(scale) && !table.has(scale.toLowerCase()), scale);
        for (const space of [' ', '']) {
            assert.deepEqual(found(`Paid USD 7${space}${scale} today.`), [`USD 7${space}${scale}`], scale);
            assert.equal(wholeOf(`Spent 7.5${space}${scale} on it`, '7.5'), `7.5${space}${scale}`, scale);
            assert.equal(readAmount(`USD 7${space}${scale}`).read, false, `${scale}: no value`);
        }
        assert.deepEqual(found(`It runs 300 ${scale} a day.`), [], scale);
    }
    for (const scale of COMPACT_SCALES) {
        if (/^\p{Script=Latin}{1,2}$/u.test(scale) && !table.has(scale.toLowerCase())) assert.ok(!RUNTIME_SCALES.includes(scale), scale);
    }
    assert.deepEqual([found('Paid \u20ac25 millones in all.'), found('Flat 12 costs $ 900 a month.'), found('Runs 30 min a day.')], [['\u20ac25 millones'], ['$ 900'], []]);
    // The longest first: "mil millones" before "mil"; a letter of a script other than Latin, Cyrillic's "\u041c", a scale beside a sum.
    assert.deepEqual([found('Paid \u20ac25 mil millones in all.'), found('Paid USD 7 \u041c today.')], [['\u20ac25 mil millones'], ['USD 7 \u041c']]);
    // A word of three characters, Spanish's thousand; and one of a language a three-letter code names: Bodo's thousand, which is Hindi's "of",
    // taken whole with its sum, its value unread -- two readings of it, the sum protected whole, its computation refused.
    assert.deepEqual([found('Pag\u00f3 $4 mil por el coche.'), found('Bought \u20b91,500 \u0915\u0947 shoes.')], [['$4 mil'], ['\u20b91,500 \u0915\u0947']]);
    assert.equal(readAmount('\u20b91,500 \u0915\u0947').read, false);
    assert.deepEqual(readAmount('\u20ac3 Mio.'), { read: true, value: 3e6, unit: 'EUR' }, 'the control: the table\'s scale, read');
    const text = 'Walked Ferrowby Road 300 min today', start = text.indexOf('Ferrowby Road 3');
    const sums: Array<{ readonly start: number; readonly end: number }> = [];
    const spans = numbersWhole(text)([{ start, end: start + 'Ferrowby Road 3'.length, type: 'ADDRESS', category: 'street' }], sums);
    assert.deepEqual([spans.map((s) => text.slice(s.start, s.end)), sums], [['Ferrowby Road 300'], []]);
});

// @lesson -- red with the minus the ASCII hyphen alone (amount.ts, MINUS_SIGNS): a sum written with the minus sign is read without it, its
// minus in clear and its value a refund's opposite.
test('@lesson a minus of any writing before a sum is read with it: by the rule before its symbol or after its code, and where a reading cuts the sum; none after a letter, a digit or a mark', () => {
    assert.equal(MINUS_SIGNS.length, 10);
    for (const minus of MINUS_SIGNS) {
        const code = minus.charCodeAt(0).toString(16);
        assert.deepEqual(found(`A refund of ${minus}£120 was issued.`), [`${minus}£120`], code);
        assert.deepEqual(found(`A refund of GBP ${minus}120.00 was issued.`), [`GBP ${minus}120.00`], code);
        assert.deepEqual(found(`Room 402 USD ${minus}75 refunded.`), [`USD ${minus}75`], code);
        assert.equal(wholeOf(`Net ${minus}3,905.18 due`, '905.18'), `${minus}3,905.18`, code);
        assert.equal(wholeOf(`Net ${minus}£3,905.18 due`, '£3,905.18'), `${minus}£3,905.18`, code);
        for (const text of [`Ref A${minus}3,905.18 due`, `Pages 10${minus}3,905.18 due`]) assert.equal(wholeOf(text, '3,905.18'), '3,905.18', `${code}: ${text}`);
    }
});

// @lesson -- red with a negative's brackets left out of an amount's span (amount.ts, NEGATIVE_BRACKETS): a statement's "(£2,318.60)" is masked as
// "([AMOUNT])", its sign in clear and its value a payment's; and red with brackets read wherever they stand (opensACell, closesACell): the
// aside "(£85)" of a sentence is read as a refund.
test('@lesson the brackets that enclose a cell\'s sum alone, as an account writes a negative -- a tab, a gap of two spaces, a bar, a sheet\'s comma or semicolon, a line\'s ends around them --, belong to its span, spaced or not, the rule\'s and a reading\'s; around a sum in prose, around more, or around a value of another family, they stay out', () => {
    for (const [text, piece, whole] of [
        ['Refund\t(£2,318.60)\tposted', '318.60', '(£2,318.60)'], ['| Refund | (£2,318.60) |', '£2,318.60', '(£2,318.60)'],
        ['Refund      (£2,318.60)      posted', '(£2,318.60', '(£2,318.60)'], ['Refund,(2,318.60),posted', '2,318.60)', '(2,318.60)'],
        ['Refund; (2,318.60); posted', '318.60', '(2,318.60)'], [`Net  ( 2,318.60${NBSP})`, '2,318.60', `( 2,318.60${NBSP})`], ['(2,318.60)\tposted', '318.60', '(2,318.60)'],
    ] as const) {
        assert.equal(wholeOf(text, piece), whole, text);
    }
    for (const end of ['\n', '\r', cp(0xb), cp(0xc), cp(0x85), cp(0x2028), cp(0x2029)]) {
        assert.equal(wholeOf(`Refund${end}(2,318.60)${end}posted`, '318.60'), '(2,318.60)', end.charCodeAt(0).toString(16));
    }
    const text = 'Net\t(GBP 2,318.60)\tdue';
    assert.deepEqual(numbersWhole(text)(detectAmounts(text)).map((s) => text.slice(s.start, s.end)), ['(GBP 2,318.60)']);
    for (const prose of ['They fitted the shelves (£85) on 3 May.', 'Fitted, (£85) on 3 May', 'Fitted (£85), on 3 May', 'The fee (£120 est.) was paid.', 'The fee (see £120) was paid.']) {
        const sum = /£\d+/u.exec(prose)![0];
        assert.equal(wholeOf(prose, sum), sum, prose);
    }
    assert.equal(wholeOf('Call\t(0113)\ttoday', '0113', 'PHONE', 'phone'), '0113');
});

// @lesson -- red with the euro alone read after a number (amount.ts, AFTER_A_NUMBER): "5,642.07$" is masked as "[AMOUNT]$"; and red with a
// symbol a number follows taken: "100 $50" would give "$" to the hundred.
test('@lesson a currency\'s symbol written after a sum belongs to it, glued or spaced, unless a number follows it: that one is the next sum\'s', () => {
    for (const symbol of ['$', '£', cp(0x20ac), cp(0xa5), cp(0x20b9)]) {
        assert.equal(wholeOf(`Paid 5,642.07${symbol} net.`, '642.07'), `5,642.07${symbol}`, symbol);
        assert.equal(wholeOf(`Paid 5,642.07 ${symbol} net.`, '5,642.07'), `5,642.07 ${symbol}`, symbol);
        assert.equal(wholeOf(`Paid 100 ${symbol}50 more.`, '100'), '100', symbol);
    }
});

// @lesson -- red with the letters written onto a sum's number left out of its span (amount.ts, GLUED_LETTERS): "$1.2B" is masked as "[AMOUNT]B",
// its scale beside the tag and its value read a billion times too small; and red with a letter's marks left out: "₹5" and the Devanagari
// lakh's first letter in the tag, the rest beside it; red with letters a digit follows taken in: "$45.00jsmith1972" leaves "1972" to another tag;
// red with a scale's letters a digit follows left out: "¥1億2000万" masked as "[AMOUNT]億2000万", its value read a hundred million times too small;
// red with a joiner's username glued on ("jsmith_1972"), or with a tab's next cell read as a sum's scale ("52731\tM", a million times).
test('@lesson the letters of any script written onto a sum\'s number go into its span, its marks with them, a scale the tables do not hold among them, the rule\'s and a reading\'s; letters a space parts, an age\'s, and letters a digit follows stay out, but a scale\'s, which goes on with the number\'s next group', () => {
    const LAKH = cp(0x932) + cp(0x93e) + cp(0x916), OKU = cp(0x5104), MAN = cp(0x4e07);
    for (const [text, piece, whole] of [['Raised $1.2B in all', '$1.2', '$1.2B'], ['Raised $3T in all', '3', '$3T'], ['A \u20b95L budget', '\u20b95', '\u20b95L'],
        [`A \u20b95${LAKH} budget`, '5', `\u20b95${LAKH}`], [`Paid \u00a53${OKU} in all`, '3', `\u00a53${OKU}`], [`Paid \u00a53,000${MAN} in all`, '\u00a53,000', `\u00a53,000${MAN}`],
        ['Sold for $1.2B.', '1.2', '$1.2B']] as const) {
        assert.equal(wholeOf(text, piece), whole, text);
    }
    const text = 'Raised $1.2B in all';
    assert.deepEqual(numbersWhole(text)(detectAmounts(text)).map((s) => text.slice(s.start, s.end)), ['$1.2B']);
    assert.equal(wholeOf('Raised $4 thou in all', '$4'), '$4');
    assert.equal(wholeOf('Patient\t42yo\tseen', '42', 'AMOUNT', 'age'), '42');
    // Letters a digit follows are another value's start, none of the sum's: a username, an IBAN.
    assert.deepEqual([wholeOf('Refund $45.00jsmith1972 via app', '45.00'), wholeOf('Paid \u20ac1,250.00DE89370400440532013000 today', '1,250')], ['$45.00', '\u20ac1,250.00']);
    // But a scale's, which the number's next group follows, goes on with it and the letters written onto it.
    assert.deepEqual([wholeOf(`Paid \u00a51${OKU}2000${MAN} in all`, '1'), wholeOf(`Rent \u00a53${MAN}5${cp(0x5343)} a month`, '3'), wholeOf('Offered \u00a33k5 a month', '3')],
        [`\u00a51${OKU}2000${MAN}`, `\u00a53${MAN}5${cp(0x5343)}`, '\u00a33k5']);
    const EOK = cp(0xc5b5), CHEONMAN = cp(0xcc9c) + cp(0xb9cc), HAZAR = cp(0x939) + cp(0x91c) + cp(0x93c) + cp(0x93e) + cp(0x930);
    assert.deepEqual([wholeOf(`Paid \u20a93${EOK}5${CHEONMAN} in all`, '3'), wholeOf(`A \u20b95${LAKH}20${HAZAR} budget`, '5')],
        [`\u20a93${EOK}5${CHEONMAN}`, `\u20b95${LAKH}20${HAZAR}`]);
    // Letters a joiner glues to more are another value's too: a username's underscore, dot, hyphen.
    for (const name of ['jsmith_1972', 'jsmith.1972', 'jsmith-1972']) assert.equal(wholeOf(`Refund $45.00${name} via app`, '45.00'), '$45.00', name);
    // A tab parts a sheet's cells: no scale nor currency across it ("M" a person's sex, "£" the next column's).
    assert.deepEqual([wholeOf('Bo Chan\t52731\tM', '52731'), wholeOf('Ann Lee\t48004\t\u00a3', '48004')], ['52731', '48004']);
});

// @lesson -- red with an age read as a sum (amount.ts, numbersWhole): "42 M", a patient's age and sex, is masked as forty-two million.
test('@lesson an age, which a tag writes as an amount, takes the number it cuts and nothing around it: no scale, no sign, no currency, no brackets', () => {
    assert.equal(wholeOf('Patient\t(42 M)\tseen', '42', 'AMOUNT', 'age'), '42');
    assert.equal(wholeOf('Patient\t(42 M)\tseen', '42'), '(42 M)');
});

// @lesson -- red with a span of another family that cuts a sum taking it whole (amount.ts, numbersWhole, asAnAmount): a model's street that ends
// inside a ledger's "6,027.35" holds the sum under the street's tag, which a key releasing addresses would show; and red with every number cut
// read as a sum: a house's number cut out of its street, a code out of the name glued to it.
test('@lesson a span of another family that cuts a number written as an amount -- its thousands, its decimals, a currency or a scale beside it -- stops at the sum\'s edge, the spaces beside it none of it, the sum gathered whole with its sign, scale and currency; one that cuts a number written as none -- a house\'s number, a code a name is glued to, a phone\'s groups a space parts -- takes it whole, and so does every span where no caller gathers the sums', () => {
    const cut = (text: string, piece: string, type: string, category: string) => {
        const start = text.indexOf(piece);
        const sums: Array<{ readonly start: number; readonly end: number }> = [];
        const spans = numbersWhole(text)([{ start, end: start + piece.length, type, category }], sums);
        return [spans.map((s) => text.slice(s.start, s.end)), [...new Set(sums.map((s) => text.slice(s.start, s.end)))]];
    };
    for (const [type, category, text, piece, kept, sums] of [
        ['ADDRESS', 'street', 'Delivery Tarnwick Yard skip            6,027.35 paid', 'Tarnwick Yard skip            6', ['Tarnwick Yard skip'], ['6,027.35']],
        ['PERSON', 'person', 'Paid 1,250.75 to Ann', '250.75 to Ann', ['to Ann'], ['1,250.75']],
        ['IDENTIFIER', 'bank_account', 'Account 7,318.42 noted', '318.42', [], ['7,318.42']],
        ['ADDRESS', 'street', 'Paid (-£7,318.42 m) now', '318.42', [], ['-£7,318.42 m']],
        ['ORGANIZATION', 'organization', 'Paid Kestrel Ltd £1250 net', 'Kestrel Ltd £12', ['Kestrel Ltd'], ['£1250']],
        ['ORGANIZATION', 'organization', 'Funded Kestrel 25k more', 'Kestrel 2', ['Kestrel'], ['25k']],
        ['ADDRESS', 'street', 'Delivered to 14 Ferrowby Road', '4 Ferrowby Road', ['14 Ferrowby Road'], []],
        ['ORGANIZATION', 'organization', 'Order ACME4521 shipped', 'ACME45', ['ACME4521'], []],
        ['PHONE', 'phone', 'Call +44 555 123 456 today', '+44 555 123', ['+44 555 123 456'], []],
    ] as const) {
        assert.deepEqual(cut(text, piece, type, category), [kept, sums], `${type}: ${text}`);
    }
    // No caller gathering the sums -- the URLs' own text's readings --: the span takes the number whole.
    assert.equal(wholeOf('Delivery Tarnwick Yard skip            6,027.35 paid', 'Tarnwick Yard skip            6', 'ADDRESS', 'street'), 'Tarnwick Yard skip            6,027.35');
});

test('a page\'s amounts are read whole in time linear in its length, each amount cut or not', () => {
    // Each line a reference, a date and an amount cut at its thousands: the numbers of the page are read once, each span asks by halves.
    const page = (length: number) => {
        let text = '';
        for (let i = 0; text.length < length; i++) text += `${88228 + i}    09/${String(1 + (i % 28)).padStart(2, '0')}/25    ${1 + (i % 9)},${String(100 + (i % 900)).padStart(3, '0')}.${String(i % 100).padStart(2, '0')}\n`;
        const spans = [...text.matchAll(/\d,(\d{3}\.\d{2})/g)].map((m) => ({ start: m.index + 2, end: m.index + m[0].length, type: 'AMOUNT' }));
        return { text, spans };
    };
    assertLinear('cut amounts', ({ text, spans }: ReturnType<typeof page>) => numbersWhole(text)(spans), page, 20_000, 20);
});

// @lesson -- red with a number with no currency nor money word read as an amount only before a rate or after a money word (sumsAsCells): a
// register whose money column the table reader does not reach leaves its sums to the model, and the one it misses in clear; red with a
// statement's marks after a sum, or a footnote's stars, read as no cell's edge (standsAsACell): "3,275.40CR", "3,275.40 Dr.", "4,182.65-" in clear.
test('@lesson a number written in full as money -- its thousands marked, two decimals after another mark -- standing as a sheet\'s cell is an amount with no currency nor money word: in a register whose header runs over lines and a title stands before its rows, in every writing of its marks, signed, bracketed or quoted, a statement\'s credit, debit or minus after it, a footnote\'s star; one written otherwise, or not standing as a cell, is none', () => {
    const register = ['Payments Register Report', 'Check         Check        Status            Void/Stop     Reconcile      Vendor',
        'Vendor Name            Check Description            Amount', 'Number      Date            Date            Date            Number', 'ASHBY BANK Checks',
        '58211          11/04/25    Reconciled            11/28/25      BRANWEL TR    BRANWELL TRADING            Gravel supply            4,182.65', 'CO,LTD',
        '58212          11/04/25    Printed            PELL/ORIN      ORIN PELL            Gate repair            2,640.00'].join('\n');
    assert.deepEqual(found(register), ['4,182.65', '2,640.00']);
    for (const [line, sum] of [['R1    1.234,56', '1.234,56'], ['R2\t12,34,567.00', '12,34,567.00'], ["R3 | 8'415.20 |", "8'415.20"], ['R4    8 415,20', '8 415,20'],
        ['R5;"1,250.00";paid', '1,250.00'], ['R6    (2,151.11)', '2,151.11'], ['R7    -4,384.63', '4,384.63'], ['4,632.60    R8', '4,632.60'],
        // A statement's marks: credit or debit, glued or a space apart, a minus after the sum, a footnote's star before or after it.
        ['R22    3,275.40CR', '3,275.40'], ['R23    3,275.40 DR', '3,275.40'], ['R24    4,182.65-', '4,182.65'], ['R25    2,640.00*', '2,640.00'], ['R26    *4,182.65', '4,182.65'],
        ['R27    +3,275.40', '3,275.40'], ['R28    3,275.40cr', '3,275.40'], ['R29    3,275.40 Cr.', '3,275.40'], ['R30    3,275.40 Dr.', '3,275.40'],
        ['R31    3,275.40 OD', '3,275.40'], ['R32    3,275.40DB', '3,275.40'], ['R33    3,275.40 C', '3,275.40'], ['R34    3,275.40 D', '3,275.40'],
        ['R35    3,275.40CR-', '3,275.40'], ['R36    3,275.40CR*', '3,275.40'], ['R37    4,182.65 *', '4,182.65'], ['R38    **4,182.65', '4,182.65'],
        ['R39    4,182.65**', '4,182.65'], ['R40    3,275.40\u00a0CR', '3,275.40'], ['R41;"(2,151.11)";paid', '2,151.11'],
        ['R42    3.275,40 S', '3.275,40'], ['R43    3,275.40\u2009DR', '3,275.40'], ['R44    2,640.00\u2020', '2,640.00'], ['R45    \u20202,640.00', '2,640.00'],
        // A quantity so written in a sheet's cell is read as a sum, in the safe direction (the module's declared limits).
        ['Rock salt    2,500.00', '2,500.00']] as const) {
        assert.deepEqual(found(line).map((s) => s.replace(/^[-(]|[)]$/g, '')), [sum], line);
    }
    for (const line of ['a quota of 1,272.86 mt over the year', 'R9    1.234.567', 'R10    415.20', 'R11    1,234.5', 'R12    1,234.567', 'R13    1,234.56kg',
        'R14    1,234.56 kg', 'R15    v1,234.56', 'R16 1,234.56 R17', 'R18    1,234,56', 'R19    1.234.56', 'R20    12,34,56', 'R21    1 234 56']) {
        assert.deepEqual(found(line), [], line);
    }
});

// @lesson -- red with a register's sums under 1,000 left to the model (amount.ts, sumsAsCells), or read only beside a money word: a
// statement's "45.20" and "3.80" in clear beside its "1,250.00", "45,20" beside "Miete" or "家賃" where "Rent" took it; red with them read
// where no row's sum is in full, under another mark, or on a line no row is (rowSum): a lab's "5.40" beside a total no row ends with.
test('@lesson in a block of lines whose rows -- a line holding a date and ending with its sum -- write a sum in full, a row\'s sum of one to three digits and two decimals after that sum\'s decimals\' mark is an amount, whatever word its row writes; in another block, under another mark or on a line no row is, none', () => {
    const statement = ['Statement March', '', '03/03  TESCO STORES 2231      45.20', '04/03  RENT  MARCH         1,250.00', '05/03  CAFE                 3.80', '',
        '06/03  BUS                  2.40'].join('\n');
    assert.deepEqual(found(statement), ['45.20', '1,250.00', '3.80']);
    assert.deepEqual(found(['01/03  R1    1.250,00', '02/03  R2    45,20', '03/03  R3    45.20'].join('\n')), ['1.250,00', '45,20'], 'rows of no word');
    for (const word of ['Rent', 'Miete', 'Loyer', 'Alquiler', '家賃', 'B']) {
        assert.deepEqual(found([`01/03  ${word}    1.250,00`, '02/03  B    45,20', '03/03  Cafe    45.20'].join('\n')), ['1.250,00', '45,20'], word);
    }
    assert.deepEqual(found(['01/03  R1    12.50', '02/03  R2    45.20'].join('\n')), [], 'the control: no sum in full');
    // A row's date of three parts, by slashes, hyphens or full stops alike; parts two marks write are no date.
    for (const [first, second] of [['09/03/2025', '10/03/2025'], ['2025-03-09', '2025-03-10'], ['09.03.2025', '10.03.2025']]) {
        assert.deepEqual(found([`${first}  Rent    1,250.00`, `${second}  Cafe    42.62`].join('\n')), ['1,250.00', '42.62'], first);
    }
    assert.deepEqual(found(['2025-03/09  Rent    1,250.00', '2025-03/10  Cafe    42.62'].join('\n')), ['1,250.00'], 'the control: a date of two marks is none');
    assert.deepEqual(found(['01/03/2025  Rent    1,250.00', 'v9.03.2025.1  Cafe    42.62'].join('\n')), ['1,250.00'], 'the control: a number of more parts is no date');
    assert.deepEqual(found(['01/03/2025  Rent    1,250.00', '1.09.03.2025  Cafe    42.62'].join('\n')), ['1,250.00'], 'the control: nor its last parts');
    // A line of no date, or one whose sum ends it not, is no register's row: a lab's values, a version, beside an invoice's total.
    assert.deepEqual(found(['Invoice  01/03/2025  1,250.00', 'Haemoglobin  13.50', 'Version  2.10', '04/03  45.20  TESCO'].join('\n')), ['1,250.00']);
    // A sum in full that no row ends with reads none: a total above a lab's dated values.
    assert.deepEqual(found(['Results', 'Total  1,250.00', '03/03/2025  Glucose  5.40', '04/03/2025  Potassium  4.10'].join('\n')), ['1,250.00']);
    // A register of counts written in full as money is read as money's, its small values sums, in the safe direction (declared).
    assert.deepEqual(found(['01/03  Odometer  45,210.00', '02/03  Trip  132.40', '03/03  Trip  58.20'].join('\n')), ['45,210.00', '132.40', '58.20']);
});

/** Whether a surface of a text -- the text whole by default -- is read a rate. */
const rate = (text: string, surface = text): boolean => {
    const start = text.indexOf(surface);
    assert.ok(start >= 0, surface);
    return isARate(text, start, start + surface.length);
};

test('@lesson a number written with a percentage\'s sign or its word is a rate and no sum: the sign of any script, before or after, glued or spaced; the word of every language the runtime writes; a fraction, a sign, a range', () => {
    // On the real runtime, of two percentages of one page the first was read an amount at 0.03 and the second not: which one a tag, by chance.
    for (const written of ['18%', '18 %', '100 %', '6,5\u202f%', '0,350 %', '39,412%', '250%', '0.350000%', '%25', '%6,5', '\uff11\uff18\uff05', '\u0661\u0668\u066a', '\u0663\u066b\u0667\u0665\u066a',
        '3.5\u2030', '4.25\u200b%', '7.5%\u200f', '-4.2%', '\u22121,5 %', '~18%', '<5%', '2 percent', '2 Percent', '1.75 per cent', '3,75 por ciento', '3,75 pour cent',
        '3,75 Prozent', '3,75 per cento', '3/8 percent', '2-5/8 percent', '12 3/8 percent', '3-4%', '0.5\u20131.25%', '5% - 7%', '5-5%']) assert.ok(rate(written), written);
    // Each of the words the runtime writes, on its side of the number, in capitals too, any space of a sum's between them.
    for (const word of PERCENT_WORDS_AFTER) for (const written of [`2${word}`, `2,5${word.toUpperCase()}`, `2${word.replaceAll(' ', '\u00a0')}`]) assert.ok(rate(written), written);
    for (const word of PERCENT_WORDS_BEFORE) for (const written of [`${word}2`, `${word.toUpperCase()}2,5`]) assert.ok(rate(written), written);
    // The reading that left the sign out, glued to its number.
    assert.ok(rate('Gained 0.35% in all', '0.35') && rate('oran %25 oldu', '25') && rate('up 250% on', '250'));
});

// @lesson -- red with a word read off its side of the number, glued to it, or two spaces read as one: on the real model, the login "faiz786" and
// the house of "Faiz 12, Lahore" were in clear, and the fee of a form whose columns are set by spaces.
test('@lesson a percentage\'s word glued to a number or on its other side is no percentage\'s, and a sign or a word a gap away is another cell\'s', () => {
    for (const written of ['faiz786', 'Faiz 12', '786faiz', 'faiz-12', 'posto12', 'Posto 12', 'percent10', 'percent 10', '10percent', '10\u200bpercent10', '12 y\u00fczde', 'y\u00fczde12',
        '12 kaso']) assert.ok(!rate(written), written);
    assert.ok(rate('12 faiz') && rate('12 posto') && rate('10 percent') && rate('y\u00fczde 12') && rate('Kaso 12'), 'the control: as each language writes it');
    for (const [text, surface] of [['Fee:  75.00     % paid', '75.00     %'], ['Fee 75.00  %', '75.00  %'], ['Fee 75  percent', '75  percent'], ['Share %  36', '%  36']] as const) assert.ok(!rate(text, surface), text);
});

test('@lesson a sum beside a percentage stays a sum: with its currency, with another number, before a range that falls, in another cell, before a word the reading left out', () => {
    for (const written of ['500', '1.204,55', '$5%', 'USD 5%', '5 EUR %', '500 3%', '2024 18%', '7 4%', '18% 25', '1,200-5%', '500-3%', '9-5%', '5% of 500', '0 to 3/8 percent', '50 cent',
        '5 per centum', '%', 'percent']) assert.ok(!rate(written), written);
    // "15 faiz" is 15 of interest in Turkish and 15 percent in Azerbaijani, "40 posto auto" forty of a car's place in Italian and "40 posto"
    // forty percent in Croatian: the model reads the number with the word where it is a percentage's, and alone where it is not. A sign apart too:
    // it reads "25 %" whole, and the number alone where the sign opens the next column.
    assert.ok(!rate('bankaya 15 faiz', '15') && rate('15 faiz') && !rate('ho pagato 40 posto auto', '40') && !rate('up 25 % on last year', '25') && rate('up 25 % on last year', '25 %'));
    for (const apart of ['\t', '\n']) assert.ok(!rate(`Rent 50${apart}% of all`, '50'), JSON.stringify(apart));
    // Two numbers read as one, the second's sign left out.
    assert.ok(!rate('Fee 500 3% a year', '500 3') && rate('Fee 500 3% a year', '3'));
});

test('@lesson a sum before a sign that is another\'s stays a sum: the next column\'s title, which opens with it; the rate\'s of a sum written before it, a slash between; an escape\'s, in an address; the number\'s before it', () => {
    // More than three digits before the decimals, two marks, or groups a space parts, whatever stands between it and the sign.
    for (const sum of ['5,400,000', '1.250.000', '120000', '45000', '1500', '1,204.55', '1.204,55', '86 400', '86\u202f400', '1 200,50']) for (const apart of ['', ' ', '\u00a0'])
        for (const [text, surface] of [[`${sum}${apart}%`, undefined], [`Payroll ${sum}${apart}% of sales 41`, sum], [`Payroll ${sum}${apart}percent of sales 41`, `${sum}${apart}percent`]] as const) assert.ok(!rate(text, surface), text);
    // A space apart, over a hundred, or with a mark that parts thousands: a share of a whole is a hundred at most.
    for (const sum of ['864', '101', '100.5', '86,400', '12.500']) assert.ok(!rate(`Fuel ${sum} % of costs 3`, sum) && !rate(`${sum} %`) && !rate(`${sum} percent`) && rate(`${sum}%`), sum);
    // A sum and its rate, each a number a fraction would be written with, or longer.
    for (const both of ['38000/5%', '3000/20%', '200/50%', '40/100%', '9/5%', '5/5%', '45.000/5%']) assert.ok(!rate(both) && !rate(`Loan ${both} a year`, both.slice(0, both.indexOf('/'))), both);
    // The sign after the number before it, in a row whose cells have nothing between, inside the reading or outside.
    for (const [text, surface] of [['Planks 20%1,440.00', '1,440.00'], ['Nails 20%360.00', '360.00'], ['Nails 20 %360', '360'], ['Nails 20% 36', '% 36'], ['Share%360', '360'], ['Share%36', '%36'],
        ['5 percent 36', 'percent 36'], ['Discount % 360', '% 360'], ['Discount % 36.000', '% 36.000']] as const) assert.ok(!rate(text, surface), text);
    assert.ok(rate('Planks 20%1,440.00', '20%') && rate('Planks 20%1,440.00', '20') && rate('Discount % 36', '% 36') && rate('20\t%36', '%36'));
    // A share before a title that opens with the sign or its word, and before the title's own value, whatever else the reading leaves out.
    for (const [text, surface] of [['Age 64 % disability 33', '64 %'], ['Fuel 64 % of costs: 3', '64 %'], ['Lena 18.75 % 4', '18.75 %'], ['Loyer 75,50\u00a0% du total 12', '75,50\u00a0%'],
        ['born 5/12 % owned 50', '5/12 %'], ['Fuel 64 % rise -3.5', '64 %'], ['Fuel 64 % of plan 104', '64 %'], ['Age 64 percent disability 33', '64 percent'], ['Age 64 % disability 33\n', '64 %']] as const)
        assert.ok(!rate(text, surface), text);
    // The controls: a sentence comes to its end, to another percentage, to a sum with its currency or its thousands, to a year; a cell to its border.
    for (const text of ['Up 64 % of late', 'Up 64 % at most, 33 of them', 'Up 64 % of all. 33 left', 'un 18 % y un 6,5 %', 'von 64 % auf 70 Prozent', '64 % of 40 \u20ac', '64 % of $40', '64 % of 1,200', '64 % of 5k',
        '64 % in 2024', '64 % of all\n33', '64 % of all\t33', '64 % of all | 33', '64 % of 40118273', '64 percent of late']) assert.ok(rate(text, /64 (?:%|percent)|18 %/u.exec(text)![0]), text);
    // An address writes a character that is no letter and no digit by the sign and two digits of sixteen; a word glued to the sign is none.
    for (const [text, surface] of [['pay?sum=950%20EUR', '950'], ['sum=95%20EUR', '95'], ['sum=95%2C50', '95'], ['sum=95%C2%A0EUR', '95'], ['sum=95%7C3', '95'], ['sum=95%40', '95'],
        ['sum=95%CE%B1', '95'], ['sum=95%a3', '95']] as const) assert.ok(!rate(text, surface), text);
    assert.ok(rate('A 35%DEPOSIT', '35%') && rate('un 10%de descuento', '10%') && rate('a 5%add-on', '5') && rate('20%EUR', '20%'));
    // The same before a number: the sign glued to what is no blank and no opening mark is the address's, "%24" a dollar's sign and "%20" a space.
    for (const [text, surface] of [['sum=%249.99', '%249.99'], ['sum=%249.99', '249.99'], ['pay?a=1&sum=%241,250', '%241,250'], ['Fee:%205,400%20EUR', '%205,400'], ['Fee:%205,400%20EUR', '205,400'],
        ['to+%2495', '%2495'], ['a/%2495', '2495']] as const) assert.ok(!rate(text, surface), text);
    for (const text of ['oran %25', 'oran\n%25', 'oran (%25)', 'oran "%25"', 'oran \u201c%25', 'oran \u00ab%25', '%25']) assert.ok(rate(text, '%25') && rate(text, '25'), text);
    // The last of three numbers a slash or a dash joins, a date's year or a code's group, and a fraction's after one: a range's end is a rate.
    for (const [text, surface] of [['born 17/01/67%62', '67'], ['born 17/01/67%62', '67%'], ['born 17/01/67 %', '67 %'], ['born 17/01/67 %', '01/67 %'], ['born 17-01-67%', '67%'], ['born 1967-01-17%', '17%'],
        ['code 2-5/8%', '5/8%']] as const) assert.ok(!rate(text, surface), `${surface} of ${text}`);
    assert.ok(rate('from 10-20% of it', '20%') && rate('Loan 38000/5% a year', '5%') && rate('code 2-5/8%', '2-5/8%'));
    // A number cut out of a longer one: its last digits, its decimals, its last group; a fraction's, a range's; its first digits, after the sign.
    for (const [text, surface] of [['1200%', '200%'], ['1,200.50%', '50%'], ['86 400 %', '400 %'], ['45 000%', '000%'], ['1.2.3%', '3%'], ['1,200.10/50%', '10/50%'], ['1,200.10-50%', '10-50%'], ['1,204.55 1/2%', '55 1/2%']] as const)
        assert.ok(!isARate(text, text.length - surface.length, text.length), text);
    assert.ok(!rate('%1/25,000', '%1/25') && rate('%1/25', '%1/25'));
    // The cells of a row a comma parts are numbers of their own, the rate one of them.
    for (const row of ['Travel,15,8%,Rome', 'Travel,15,8%', '15,8%,Rome']) assert.ok(!rate(row, '15,8%') && !rate(row, '15'), row);
    assert.ok(rate('Travel,15,8%,Rome', '8%') && rate('Travel,15000,20%', '20%') && rate('Travel;15,8%;Rome', '15,8%') && rate('It rose by 15,8%, they say', '15,8%'));
});

test('@lesson a code is no rate, whatever reads it: a tax\'s or an account\'s number before a sign; a rate is one whatever it is read as', () => {
    for (const [text, surface] of [['Account 12345678 % share', '12345678'], ['Account 12345678% share', '12345678'], ['NIF 40918273 % retenido', '40918273'], ['Tax ID 47-1182093 %', '47-1182093'],
        ['Steuernummer 21/815/08150 %', '21/815/08150']] as const) assert.ok(!rate(text, surface), text);
    assert.ok(rate('The tax is 6.25% on boats', '6.25%') && rate('Steuer 19 %', '19 %'));
});

test('@lesson the rule that reads a sum after a money word reads none that a percentage\'s sign is glued to', () => {
    assert.deepEqual(found('Dividend earned 0.35% this year, a fee of 2.50%'), []);
    // The controls: the sums beside them, a percentage of a sum, a sum before a column's title, whatever parts them, or an address's escape; a sum
    // a person named as a percentage is follows ("Faiz" percent in Azerbaijani, "posto" in Croatian).
    assert.deepEqual(found('Dividend earned 0.80 and 3%'), ['0.80']);
    assert.deepEqual(found('Paid 75.00 % share 40, paid 88.50 Faiz Qureshi, paid 45.00 posto auto'), ['75.00', '88.50', '45.00']);
    for (const apart of ['', ' ']) assert.deepEqual(found(`Paid 1,204.55${apart}% paid`), ['1,204.55']);
    assert.deepEqual(found('Salary 6,000 % share 30, revenue 5,400,000 % of sales'), ['6,000', '5,400,000']);
    assert.deepEqual(found('Salary 45,000 percent of plan'), ['45,000']);
    assert.deepEqual(found('Salary=38,400.00%20a%20year'), ['38,400.00']);
    assert.deepEqual(found('Balance 500.00\t% 3'), ['500.00']);
    assert.deepEqual(found('Fee 1,250.00 per centum'), ['1,250.00']);
});

test('a rate is read in time linear in the reading: rates one after another, digits, dashes and spaces that end in none', () => {
    const shapes: ReadonlyArray<readonly [string, (n: number) => string]> = [
        ['rates and a letter', (n) => `${'1% '.repeat(n / 3)}x`], ['words and a letter', (n) => `${'1 percent '.repeat(n / 10)}x`], ['digits', (n) => `${'1'.repeat(n)}x`],
        ['numbers', (n) => '1 '.repeat(n / 2)], ['signs and titles', (n) => '1 % a '.repeat(n / 6)], ['a sign and a line of no number', (n) => `1 % ${'a'.repeat(n)}`], ['dashes', (n) => '1-'.repeat(n / 2)], ['fractions', (n) => '1/'.repeat(n / 2)], ['spaces', (n) => `5${' '.repeat(n)}`], ['signs', (n) => `${'-'.repeat(n)}5`],
    ];
    for (const [name, make] of shapes) assertLinear(name, (text: string) => isARate(text, 0, text.length), make, 12_000, 100);
});
