// The amount of money: a Tier 3 value, counted per write of a family. A sum written with its currency is one span, whatever
// separator stands between its parts but a line break: a symbol before the number ("€" after it too), an ISO code before or after
// it, a scale ("$1.5 million", "₹12 lakh") and a currency word after it ("300 bucks"), a minus of any writing before it; a scale's
// letter is one only as a word of its own. A number with no currency is an amount in three contexts alone, so that no year, part of a
// date or store number is read as money: before a rate ("a year", "per month", "p.a."), at 100 or more or written with a separator,
// decimals or a scale, never a year from 1900 to 2099 written without separators; right after a money word ("salary of", "balance:",
// "Paid out"), written as money is, with a thousands separator or two decimals; and as a sheet's cell, written in full as money
// (sumsAsCells). A number written as a percentage is no sum (isARate). Declared limits: "50 an hour" and "fee of 250" are not taken, and "5
// pounds of flour" or a quantity written in full as money in a sheet's cell are masked as amounts, in the safe direction.

import { COMPACT_SCALES, PERCENT_WORDS_AFTER, PERCENT_WORDS_BEFORE } from './cldrTables.ts';
import { SpansInOrder } from './inOrder.ts';
import { isSpace, readDigits, SPACE, toItsValue } from './separators.ts';
import type { DetectorSpan } from './types.ts';

/**
 * A number with its thousands apart by points, the writing of most of Europe, read whole before English's: its decimals after a comma,
 * "1.200,00", "1.234.567,89", or none, of two groups of thousands at least, which no point of decimals writes, "1.200.000". One point
 * alone stays English's, a point of decimals, as the reader of amounts reads it (compute/amounts.ts).
 */
const POINTED = String.raw`(?:\d{1,3}(?:\.\d{3})+,\d+|\d{1,3}(?:\.\d{3}){2,})`;
const NUMBER = String.raw`(?:${POINTED}|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
/** A number written as money is: a thousands separator or decimals. A bare one ("55210", "402") may be any number. */
const AS_MONEY = String.raw`(?:${POINTED}|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+)`;
const SEPARATED = String.raw`(?:${POINTED}|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d{2})`;

/** A table's rows, each frozen, and the table. */
const rows = <T extends readonly unknown[]>(table: readonly T[]): ReadonlyArray<T> => Object.freeze(table.map((row) => Object.freeze(row)));
/** A table's writings as one alternation, in its order: each escaped as a pattern reads it, a space any separator (separators.ts), or any of `space`. */
const alternation = (writings: readonly string[], space = SPACE): string => writings.map((w) => w.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&').replaceAll(' ', space)).join('|');

/**
 * The signs a sum writes its currency with, each with the unit the reader of amounts reads it as (compute/amounts.ts): its currency's code
 * where English writes the sign for one currency alone, `$` and `¥` their own, as each names several. One table, the rules' and the reader's.
 */
export const CURRENCY_SIGNS: ReadonlyArray<readonly [string, string]> = rows<readonly [string, string]>([
    ['US$', 'USD'], ['CA$', 'CAD'], ['C$', 'CAD'], ['A$', 'AUD'], ['AU$', 'AUD'], ['NZ$', 'NZD'], ['HK$', 'HKD'], ['S$', 'SGD'], ['$', '$'], ['£', 'GBP'],
    ['€', 'EUR'], ['¥', '¥'], ['₹', 'INR'], ['R$', 'BRL'], ['₩', 'KRW'], ['₽', 'RUB'], ['₺', 'TRY'], ['₪', 'ILS'], ['₦', 'NGN'], ['₱', 'PHP'], ['฿', 'THB'],
    ['₫', 'VND'], ['₴', 'UAH'],
]);
/** A currency's sign: one the table writes, or any other Unicode classes as one (\p{Sc}), whose sum the reader of amounts, of ISO 4217's units, leaves unread. */
const SYMBOL = `(?:${alternation(CURRENCY_SIGNS.map(([sign]) => sign))}|\\p{Sc})`;
/**
 * The ISO 4217 codes, in capitals; in lower case, as a chat writes them, those that are no English word or common
 * abbreviation ("try 5 times", "5 php files" and "sar" stay prose).
 */
const CODES = ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD', 'JPY', 'CHF', 'CNY', 'INR', 'HKD', 'SGD', 'SEK', 'NOK', 'DKK', 'ZAR',
    'MXN', 'BRL', 'PLN', 'CZK', 'HUF', 'TRY', 'AED', 'SAR', 'ILS', 'THB', 'MYR', 'PHP', 'KRW', 'TWD', 'NGN', 'KES', 'EGP', 'PKR'];
const PROSE_IN_LOWER_CASE = new Set(['TRY', 'PHP', 'SAR', 'ILS', 'CAD']);
/** The codes read in lower case too, each its code in capitals to the reader of amounts. */
export const LOWER_CASE_CODES: readonly string[] = Object.freeze(CODES.filter((c) => !PROSE_IN_LOWER_CASE.has(c)).map((c) => c.toLowerCase()));
const CODE = String.raw`(?:${[...CODES, ...LOWER_CASE_CODES].join('|')})`;
/** A code alone, as a cell writes it onto its number. */
const A_CODE = new RegExp(`^${CODE}$`, 'u');
/** A word in the three cases a text writes it in: "dollars", "Dollars", "DOLLARS" (statements are in capitals). */
const casings = (words: readonly string[]): string[] => words.flatMap((w) => [w, w[0]!.toUpperCase() + w.slice(1), w.toUpperCase()]);
const cased = (words: readonly string[]) => casings(words).join('|');
/**
 * A scale written after a number, each writing with its multiplier, a power of ten: a magnitude's letter or short form as finance writes it --
 * English's, South Asia's, German's and Italian's --, a word in its three cases; a short form with its dot before it without. The rules read it
 * beside a sum, and the reader of amounts its value by it.
 */
export const AMOUNT_SCALES: ReadonlyArray<readonly [string, number]> = rows<readonly [string, number]>([
    ['k', 1e3], ['K', 1e3], ['Tsd.', 1e3], ['lac', 1e5], ['lacs', 1e5], ['m', 1e6], ['M', 1e6], ['mn', 1e6], ['Mn', 1e6], ['MN', 1e6], ['MM', 1e6],
    ['mln', 1e6], ['Mio.', 1e6], ['Mio', 1e6], ['b', 1e9], ['bn', 1e9], ['Bn', 1e9], ['BN', 1e9], ['bln', 1e9], ['Mrd.', 1e9], ['Mrd', 1e9],
    ['mld', 1e9], ['tn', 1e12], ['trn', 1e12],
    ...([['thousand', 1e3], ['lakh', 1e5], ['lakhs', 1e5], ['million', 1e6], ['crore', 1e7], ['crores', 1e7], ['billion', 1e9], ['trillion', 1e12]] as const)
        .flatMap(([word, by]) => casings([word]).map((w) => [w, by] as const)),
]);
/**
 * The runtime's compact scales a sum's span takes after its currency or money word, their value unread: no table says which language a text
 * writes ("mil" is Spanish's thousand, English's million). Those of three characters or more or a script other than Latin ("a", "Cr" are words
 * and marks beside a sum), none the table writes in any case; a bare number's scale is the table's alone ("30 min a day" is no sum).
 */
export const RUNTIME_SCALES: readonly string[] = Object.freeze(((): string[] => {
    const table = new Set(AMOUNT_SCALES.map(([scale]) => scale.toLowerCase()));
    return COMPACT_SCALES.filter((w) => ([...w].length >= 3 || /[^\p{Script=Latin}\P{L}]/u.test(w)) && !table.has(w.toLowerCase()));
})());
/**
 * A space a sum's writing holds between its number and a scale's letter or two or a currency's symbol: any but a tab, which parts a sheet's
 * cells ("52731\tM", a person's sex; "48004\t£", the next column's). A scale's word is read after a tab too, as a pasted text writes its
 * spaces ("$1.5\tmillion").
 */
const IN_A_SUM = SPACE.replace(String.raw`\t`, '');
/** A scale of `scales` after a number, or none, the longest writing first ("Mio." before "Mio"): a word after any space, a letter or two after one a sum holds. */
const magnitudeOf = (scales: readonly string[]): string => {
    const writings = [...scales].sort((a, b) => b.length - a.length);
    return String.raw`(?:(?:${SPACE}?(?:${alternation(writings.filter((w) => w.length > 2))})|${IN_A_SUM}?(?:${alternation(writings.filter((w) => w.length <= 2))}))(?![\p{L}\p{N}]))?`;
};
/** A sum's scale: the one beside a currency or a money word, the table's or the runtime's. */
const MAGNITUDE = magnitudeOf([...AMOUNT_SCALES.map(([scale]) => scale), ...RUNTIME_SCALES]);
/** A bare number's scale, which makes it a sum before a rate or a sum a span cuts: the table's. */
const BARE_MAGNITUDE = magnitudeOf(AMOUNT_SCALES.map(([scale]) => scale));
/**
 * A currency's word after a number, in its three cases, with the unit the reader of amounts reads it as and its multiplier, a power of ten:
 * the code of the one currency English writes it for, `$` for the dollars `$` writes, none where it names several no unit holds or none at
 * all ("grand"), which meets an amount of any currency as one of none does; a cent and a penny a hundredth.
 */
export const CURRENCY_WORDS: ReadonlyArray<readonly [string, string, number]> = rows<readonly [string, string, number]>(([
    ['dollars', '$', 1], ['dollar', '$', 1], ['pounds', 'GBP', 1], ['pound', 'GBP', 1], ['euros', 'EUR', 1], ['euro', 'EUR', 1], ['quid', 'GBP', 1],
    ['bucks', '$', 1], ['buck', '$', 1], ['cents', '', 0.01], ['cent', '', 0.01], ['pence', 'GBP', 0.01], ['sterling', 'GBP', 1], ['yen', 'JPY', 1],
    ['rupees', '', 1], ['rupee', '', 1], ['francs', '', 1], ['franc', '', 1], ['grand', '', 1e3],
] as const).flatMap(([word, unit, by]) => casings([word]).map((w) => [w, unit, by] as const)));
/** The countries whose dollar a currency's word names, written before it ("US dollars"), each with its code. */
export const DOLLAR_COUNTRIES: ReadonlyArray<readonly [string, string]> = rows<readonly [string, string]>([
    ['US', 'USD'], ['U.S.', 'USD'], ['Canadian', 'CAD'], ['Australian', 'AUD'], ['New Zealand', 'NZD'], ['Hong Kong', 'HKD'], ['Singapore', 'SGD'],
]);
const WORD = String.raw`(?:(?:${alternation(DOLLAR_COUNTRIES.map(([country]) => country))})${SPACE}+)?(?:${alternation(CURRENCY_WORDS.map(([word]) => word))})`;
/** A penny's letter, glued after a number ("100p"), with its unit and its multiplier, as a currency's word. */
export const PENNY: readonly [string, string, number] = Object.freeze(['p', 'GBP', 0.01] as const);
/**
 * The signs a number's minus is written with: the hyphen-minus, the minus sign and its heavy and modifier forms, the hyphens, the figure and
 * en dashes, and their small and fullwidth forms; never the em dash or the bar, which part words. The rules read a sum's sign by them, the
 * reader of amounts a stored amount's.
 */
export const MINUS_SIGNS: readonly string[] = Object.freeze(['-', '\u2010', '\u2011', '\u2012', '\u2013', '\u2212', '\u2796', '\u02d7', '\ufe63', '\uff0d']);
/**
 * A statement's marks after a sum, as banks print them (credit CR, debit DR, D, overdraft OD), each with whether it makes the sum negative: a
 * credit's keeps its sign, a debit's or an overdraft's does not; a credit's and a debit's in any case, as the rules take them (STATEMENT_MARK).
 * The reader of amounts reads them too (compute/amounts.ts).
 */
export const STATEMENT_MARKS: ReadonlyArray<readonly [string, boolean]> = rows<readonly [string, boolean]>([
    ...['CR', 'Cr', 'cR', 'cr'].map((mark) => [mark, false] as const), ...['DR', 'Dr', 'dR', 'dr'].map((mark) => [mark, true] as const), ['D', true], ['OD', true],
]);
/** The brackets an account writes a negative amount in ("(2,318.60)"): an amount's span takes them where they enclose its cell, and its value with them. */
export const NEGATIVE_BRACKETS: readonly [open: string, close: string] = Object.freeze(['(', ')'] as const);
const MINUS = `[${MINUS_SIGNS.map((sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}]`;
/** A rate's short forms after a sum, as a letting writes them ("\u00a3950 pcm", "\u00a31,200pcm"): the rules read a sum before them, the reader of amounts its value without them. */
export const RATE_SHORT_FORMS: readonly string[] = Object.freeze(['p.a.', 'pa', 'p.c.m.', 'pcm', 'p.w.', 'pw']);
const RATE = String.raw`(?:${SPACE}+(?:a|an|per)${SPACE}+(?:year|annum|month|week|day|hour)|${SPACE}+(?:${alternation(RATE_SHORT_FORMS)}|annually|monthly|weekly|yearly)(?![\p{L}]))`;
/** The words of money a sum is read after, in any case: a table's header reads them too (table.ts). */
export const MONEY_WORD = String.raw`(?:(?:paid|money)${SPACE}+(?:out|in)|salary|salaries|wage|wages|income|earns|earn|earned|earning|earnings|paid|pay|pays|payment|price|priced|cost|costs|costing|fee|fees|rent|balance|total|amount|owed|owe|owes|owing|debt|refund|refunded|deposit|deposited|transfer|transferred|worth|budget|invoice|invoiced|charge|charged|bill|billed|spent|spend|sum|payout|bonus|loan|mortgage|premium|fine|tip|revenue|profit|turnover)`;
/** The words that join a money word to its sum ("salary of", "fee due"). */
const CONNECTIVES = 'of|is|was|were|be|at|about|around|approximately|nearly|almost|just|only|over|under|exactly|due';
const CONNECTIVE = String.raw`(?:${SPACE}*(?:${CONNECTIVES}|:|=|-))*`;
/** After a number, the words that make it a count of time or a date, never the money: "20 minutes ago", "12 March". */
const TIME_OR_DATE = String.raw`${SPACE}+(?:${cased(['seconds', 'second', 'secs', 'minutes', 'minute', 'mins', 'min',
    'hours', 'hour', 'hrs', 'hr', 'days', 'day', 'nights', 'night', 'weeks', 'week', 'months', 'month', 'years', 'year', 'yrs',
    'times', 'ago', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
    'november', 'december', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec'])})(?![\p{L}])`;
/** A number read whole: a shorter reading of it is no other number. */
const WHOLE = String.raw`${NUMBER}(?!\d|[.,]\d)${MAGNITUDE}`;
/**
 * After a code, the number that is its amount ("Room 402 USD 75"): no year, count of time or date, nor the first number of a run
 * written number then code, which the run's end tells -- "75 USD 20 EUR" ends with a code, "Item 3 USD 75 USD 225" with a number --,
 * read two pairs ahead at most, so that a statement's long column costs its length.
 */
const ITS_AMOUNT_AFTER = String.raw`${SPACE}*${MINUS}?(?!(?:19|20)\d{2}(?![\d.,]))${WHOLE}(?!${TIME_OR_DATE})(?:${SPACE}+${CODE}(?![\p{L}])${SPACE}*${MINUS}?${WHOLE}){0,2}(?!${SPACE}+(?:${CODE}|${WORD})(?![\p{L}]))`;

/**
 * Between the symbol or the code and the number, and between the number and a code or a currency word after it, any separator a
 * pasted, PDF or OCR text writes (services/masker/src/detectors/separators.ts). A code after a number goes with it, unless that one
 * is bare and the number after the code is the code's amount (ITS_AMOUNT_AFTER): the bare one is then none, whatever it numbers.
 */
const WITH_CURRENCY = new RegExp(String.raw`(?<![\p{L}\p{N}.,$£€¥₹])(?:` + [
    String.raw`${MINUS}?${SYMBOL}${SPACE}*${NUMBER}${MAGNITUDE}(?:${SPACE}+${CODE}(?![\p{L}]))?`,
    String.raw`${CODE}${SPACE}*${MINUS}?${NUMBER}${MAGNITUDE}`,
    String.raw`${AS_MONEY}${MAGNITUDE}${SPACE}+(?:${CODE}(?![\p{L}])|${WORD}(?![\p{L}]))`,
    String.raw`\d+${MAGNITUDE}${SPACE}+(?:${CODE}(?![\p{L}])(?!${ITS_AMOUNT_AFTER})|${WORD}(?![\p{L}]))`,
    String.raw`${NUMBER}${PENNY[0]}(?![\p{L}\p{N}])`,
    String.raw`${NUMBER}${SPACE}*€`,
].join('|') + String.raw`)(?![\p{N}])`, 'gu');

const BEFORE_A_RATE = new RegExp(String.raw`(?<![\p{L}\p{N}.,$£€¥₹/:-])(${NUMBER})(${BARE_MAGNITUDE})(?=${RATE})`, 'gu');

/** Before a rate, a number of at least 100, or one written with a separator, decimals or a scale: "5 a day" is fruit. */
function isRateSum(number: string, scale: string): boolean {
    return scale !== '' || /[,.]/u.test(number) || Number(number) >= 100;
}
const AFTER_A_MONEY_WORD = new RegExp(String.raw`(?=\d)(?<=(?:^|[^\p{L}])${MONEY_WORD}${toItsValue(`${CONNECTIVE}${SPACE}{0,32}`)})${SEPARATED}${MAGNITUDE}(?![\p{L}\p{N}]|[.,]\d)`, 'giu');

/** A whole number from 1900 to 2099 written without separators: a year, never a bare sum. */
function isYear(value: string): boolean {
    return /^(?:19|20)\d{2}$/.test(value);
}

const WRITTEN_AS_MONEY = new RegExp(String.raw`${SYMBOL}|^-?${CODE}|${AS_MONEY}`, 'u');

/**
 * Whether an amount was written as money -- a symbol, a code before its number, a thousands separator or decimals -- rather than a
 * bare number read for its context ("960123 an hour", "6819 GBP"). detectAll hands the first alone to the detectors that read around
 * other values: a bare one may be a phone's or an account's last group, and precedence decides between the two.
 */
export function writtenAsMoney(written: string): boolean {
    return WRITTEN_AS_MONEY.test(written);
}

/** A currency by its symbol or its code, as a sum writes it: a table's header names its column's so (table.ts). */
export const CURRENCY = String.raw`(?:${SYMBOL}|${CODE})`;

/** A sum read first stays: a later pass's sum over it is not taken. */
const STAYS = () => false;

/**
 * The amounts the rules read in a text; `reached` says whether a stretch stands in a table the tables' reader read, whose header's roles say what
 * its cells are: a register's sums under 1,000 are read where it does not ("18.50" under "Rate" is a rate, sumsAsCells).
 */
export function detectAmounts(text: string, reached: (start: number, end: number) => boolean = () => false): DetectorSpan[] {
    const spans = new SpansInOrder<DetectorSpan>();
    const add = (start: number, end: number) => spans.add({ start, end, type: 'AMOUNT', detector: 'amount' }, STAYS);
    for (const m of text.matchAll(WITH_CURRENCY)) add(m.index, m.index + m[0].length);
    for (const m of text.matchAll(BEFORE_A_RATE)) {
        if (isYear(m[0]) || !isRateSum(m[1]!, m[2]!)) continue;
        add(m.index, m.index + m[0].length);
    }
    for (const m of text.matchAll(AFTER_A_MONEY_WORD)) {
        const end = m.index + m[0].length;
        if (!besideItsSign(around(text, m.index, end))) add(m.index, end);
    }
    for (const sum of sumsAsCells(text, reached)) add(sum.start, sum.end);
    return spans.inOrder();
}

/**
 * The sums a sheet writes as cells of their own, which a sheet whose money column the table reader does not reach leaves to the model: numbers
 * written in full as money ("4,182.65", "1.234,56", "12,34,567.00"); and in a block whose dated rows end with one so, outside the tables the
 * reader reached, a row's sum under 1,000 of that sum's decimals' mark and two decimals, whatever word its row writes.
 */
function sumsAsCells(view: string, reached: (start: number, end: number) => boolean): Stretch[] {
    const numbers: Stretch[] = [];
    for (const run of view.matchAll(DIGIT_RUN)) numbersOf(view, run.index, run.index + run[0].length, numbers);
    const cells = numbers.filter((n) => standsAsACell(view, n.start, n.end));
    // The blocks' starts, after each blank line, and each block's decimals' marks: the marks its sums in full write their decimals with.
    const blocks = [0, ...Array.from(view.matchAll(BLANK_LINE), (m) => m.index + m[0].length)];
    const blockOf = (at: number) => atOrBefore(blocks, at);
    // A register's row: a line that holds a date before its sum and ends with it, the cell's closing marks aside; each line's first date
    // read once.
    const lines = [0, ...Array.from(view.matchAll(LINE_FEED), (m) => m.index + 1)];
    const dates = new Map<number, number>();
    const rowSum = (n: Stretch) => {
        const line = atOrBefore(lines, n.start);
        const lineEnd = line + 1 < lines.length ? lines[line + 1]! - 1 : view.length;
        if (!endsARow(view, n.end, lineEnd)) return false;
        let date = dates.get(line);
        if (date === undefined) {
            const m = A_DATE.exec(view.slice(lines[line]!, lineEnd));
            date = m === null ? Infinity : lines[line]! + m.index + m[0].length;
            dates.set(line, date);
        }
        return date <= n.start;
    };
    const marks = new Map<number, Set<string>>();
    for (const n of cells) if (inFull(view, n) && rowSum(n)) marks.set(blockOf(n.start), (marks.get(blockOf(n.start)) ?? new Set()).add(view[n.end - 3]!));
    // A sum under 1,000 is the register's by its format alone, in any language: the mark its rows' sums in full write their decimals with.
    const underAThousand = (n: Stretch) => UNDER_A_THOUSAND.test(view.slice(n.start, n.end)) && marks.get(blockOf(n.start))?.has(view[n.end - 3]!) === true
        && rowSum(n) && !reached(n.start, n.end);
    return cells.filter((n) => inFull(view, n) || underAThousand(n));
}

/** Whether what follows a row's sum, from `from` to its line's end, is its cell's closing marks and spaces alone. */
function endsARow(view: string, from: number, lineEnd: number): boolean {
    for (let p = from; p < lineEnd; p++) if (!CLOSES_A_CELL.has(view[p]!) && !isSpace(view[p]!)) return false;
    return true;
}
/** Of starts in order, the last at or before `at`, by halves. */
function atOrBefore(starts: readonly number[], at: number): number {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid]! <= at) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}
/**
 * A date of digits in a row: a day, a month and a year parted by slashes, hyphens or full stops, or a day and a month by a slash ("09/03/25",
 * "2025-03-09", "09.03.2025", "03/03"); a full stop after it, a sentence's, none of it.
 */
const A_DATE = /(?<![0-9/-]|[0-9]\.)(?:[0-9]{1,4}([/.-])[0-9]{1,2}\1[0-9]{1,4}|[0-9]{1,2}\/[0-9]{1,2})(?![0-9/-]|\.[0-9])/u;

/** Spaces alone, what may stand before a row's opening date. */
const OPENS_A_LINE = /^[^\S\r\n]*$/u;

/** A number of one to three digits and two decimals after a mark: a sum under 1,000 as a register writes it. */
const UNDER_A_THOUSAND = /^[0-9]{1,3}[^0-9][0-9]{2}$/u;
/** A blank line: a line feed, a line of spaces at most, another line feed. */
const BLANK_LINE = /\n[^\S\n]*\n/gu;
const LINE_FEED = /\n/gu;

/**
 * Whether a number's writing is money's in full: a mark of its thousands, and two decimals after another -- numbersOf reads a number's
 * decimals only after a mark its grouping does not use, and no group of two digits last but them.
 */
function inFull(view: string, number: Stretch): boolean {
    let marks = 0;
    let decimals = 0;
    for (let p = number.start; p < number.end; p++) {
        if (isDigit(view, p)) {
            decimals++;
        } else {
            marks++;
            decimals = 0;
        }
    }
    return marks >= 2 && decimals === 2;
}

/** A footnote's marks, as the tables' reader reads them (table.ts, FOOTNOTE_MARKS): the asterisk, the daggers, the section and paragraph signs, the double bar. */
const FOOTNOTE_MARKS = ['*', '\u2020', '\u2021', '\u00a7', '\u00b6', '\u2016'];
/** What a cell's value is written inside, glued to it: its sign, a negative's brackets, its quotes, a footnote's marks; a statement's minus after it. */
const OPENS_A_CELL: ReadonlySet<string> = new Set([...MINUS_SIGNS, '+', '(', '"', "'", ...FOOTNOTE_MARKS]);
const CLOSES_A_CELL: ReadonlySet<string> = new Set([')', '"', "'", ...FOOTNOTE_MARKS, ...MINUS_SIGNS]);
/**
 * A statement's mark after a sum, glued to it or a space apart: a capital or two, its credit, debit, overdraft or a language's own letter
 * (Soll and Haben), cr and dr in any case, a dot after it ("3,275.40CR", "3,275.40 Dr.", "3,275.40 OD", "1.920,00 S"), and what is glued after
 * that; a footnote's marks ("4,182.65 *").
 */
const STATEMENT_MARK = new RegExp(String.raw`${IN_A_SUM}?(?:(?:\p{Lu}{1,2}|[Cc][Rr]|[Dd][Rr])\.?(?![\p{L}\p{N}])|[${FOOTNOTE_MARKS.join('').replace('*', '\\*')}]+)`, 'uy');

/** Whether a number stands as a sheet's cell, what is glued to it with it (opensACell, closesACell), a statement's mark after it. */
function standsAsACell(view: string, start: number, end: number): boolean {
    let from = start;
    while (from > 0 && OPENS_A_CELL.has(view[from - 1]!)) from--;
    let to = end;
    while (to < view.length && CLOSES_A_CELL.has(view[to]!)) to++;
    STATEMENT_MARK.lastIndex = to;
    const mark = STATEMENT_MARK.exec(view);
    if (mark !== null) for (to += mark[0].length; to < view.length && CLOSES_A_CELL.has(view[to]!);) to++;
    return opensACell(view, from) && closesACell(view, to);
}

/** The raised point, a group's mark or the decimals', as a full stop is: the reader of amounts reads its decimals by it too. */
export const RAISED_POINT = String.fromCharCode(0xb7);
/**
 * The marks a number's writing holds between two of its groups, on the digits' view, by the mark each writes: the comma, the full stop, the raised
 * point (a group's mark or the decimals', as a full stop is), the apostrophe, a space of Unicode's; and the Arabic comma, the one-dot leader, the small
 * comma and full stop, the Greek raised point, the right single quote and the modifier letter apostrophe, other writings of them.
 */
const MARKS: ReadonlyMap<string, string> = new Map([
    ...[0x2c, 0x60c, 0xfe50].map((code) => [String.fromCharCode(code), ','] as const),
    ...[0x2e, 0x2024, 0xfe52].map((code) => [String.fromCharCode(code), '.'] as const),
    ...[0xb7, 0x387].map((code) => [String.fromCharCode(code), RAISED_POINT] as const),
    ...[0x27, 0x2019, 0x2bc].map((code) => [String.fromCharCode(code), "'"] as const),
    ...[0x20, 0xa0, ...Array.from({ length: 11 }, (_, k) => 0x2000 + k), 0x202f, 0x205f, 0x3000].map((code) => [String.fromCharCode(code), ' '] as const),
]);
export const NUMBER_MARK = `[${[...MARKS.keys()].map((mark) => `\\u${mark.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}]`;
/** A run of digit groups, one mark between each two: the stretch the numbers of a text are read in (numbersOf). */
const DIGIT_RUN = new RegExp(String.raw`[0-9]+(?:${NUMBER_MARK}[0-9]+)*`, 'g');
/**
 * What touches a number before it and goes with it, as the rules above read a sum: a sign, a symbol, a code; none after a letter, a digit, a
 * number's mark or a symbol ("10-20" is a range, "A-20" a reference).
 */
const SIGN_OR_CURRENCY = new RegExp(String.raw`(?<![\p{L}\p{N}.,$£€¥₹])(?:${MINUS}?${SYMBOL}${SPACE}*|${CODE}${SPACE}*${MINUS}?|${MINUS})`, 'uy');
/** A currency before a number, its minus with it: never a minus alone. */
const CURRENCY_BEFORE = new RegExp(String.raw`(?<![\p{L}\p{N}.,$£€¥₹])(?:${MINUS}?${SYMBOL}${SPACE}*|${CODE}${SPACE}*${MINUS}?)`, 'uy');
/** And after it: a currency's symbol no number follows, a code, a currency's word, pence. */
const AFTER_A_NUMBER = String.raw`(?:${IN_A_SUM}*${SYMBOL}(?!${IN_A_SUM}*\p{N})|${IN_A_SUM}+(?:${CODE}|${WORD})(?![\p{L}])|${PENNY[0]}(?![\p{L}\p{N}]))`;
/** After a sum's last number: its scale, then its currency. */
const SCALE_AND_CURRENCY = new RegExp(String.raw`${MAGNITUDE}(?:${AFTER_A_NUMBER})?`, 'uy');
/** After a number, what writes it as a sum: a currency, a scale before it or not, or the table's scale alone. */
const WRITTEN_AS_A_SUM = new RegExp(String.raw`${MAGNITUDE}${AFTER_A_NUMBER}|${BARE_MAGNITUDE}`, 'uy');
/** Letters of any script written onto a number, its marks with them (gluedEnd). */
const GLUED_LETTERS = /[\p{L}\p{M}]+/uy;
/**
 * A scale's letters that a number's next group follows: the table's scales, the units of the Han and Hangul numerals, and the Devanagari
 * lakh, crore and thousand ("1億2000万", "3억5천만", "5लाख20हज़ार", "3k5").
 */
const A_SCALE = new RegExp(String.raw`^(?:${AMOUNT_SCALES.map(([scale]) => scale.replace(/\./g, '\\.')).join('|')}|[\u4e07\u842c\u5104\u4ebf\u5146\u5343\u767e\u5341\ub9cc\uc5b5\uc870\ucc9c]+`
    + String.raw`|\u0932\u093e\u0916|\u0915\u0930\u094b(?:\u0921\u093c|\u095c)|\u0939(?:\u091c\u093c|\u095b|\u091c)\u093e\u0930)$`, 'u');
/** What joins letters to another value's next letter or digit: a username's or a handle's underscore, dot, hyphen or at sign ("jsmith_1972"). */
const JOINED = /^[_.@-][\p{L}\p{N}]/u;
/**
 * Where the letters written onto a number end: at a word's end; before none a digit follows or a joiner glues to more, another value's start
 * ("jsmith1972", "jsmith_1972", an IBAN's "DE89…"), but a scale's, which goes on with the number's next group and the letters written onto it
 * ("1億2000万", "3万5千", "3k5").
 */
function gluedEnd(view: string, at: number): number {
    let end = at;
    for (;;) {
        GLUED_LETTERS.lastIndex = end;
        const letters = GLUED_LETTERS.exec(view)?.[0];
        if (letters === undefined) return end;
        const after = end + letters.length;
        if (JOINED.test(view.slice(after, after + 2))) return end;
        if (!isDigit(view, after)) return after;
        if (!A_SCALE.test(letters)) return end;
        end = after;
        while (isDigit(view, end)) end++;
    }
}
/** The most a sign or a currency, and the separators between it and its number, are read over. */
const CURRENCY_REACH = 32;

type Stretch = { readonly start: number; readonly end: number };
type Spanned = Stretch & { readonly type: string; readonly category?: string };
const isDigit = (view: string, at: number) => view.charCodeAt(at) >= 48 && view.charCodeAt(at) <= 57;

/**
 * The numbers of a run of digit groups, the longest from each group: an integer plain or grouped by one mark in threes or lakhs, its decimals
 * after a point or a comma its grouping does not use. Groups its own mark joins past that (a date, an address, a version, a phone) are none,
 * and no comma is a number's in a run a comma glued to it parts from a word or a mark: a comma-separated row's cells.
 */
function numbersOf(view: string, start: number, end: number, out: Stretch[]): void {
    const kind = (at: number) => MARKS.get(view[at] ?? '');
    const commas = kind(start - 1) !== ',' && !(kind(end) === ',' && end + 1 < view.length && !/\s/u.test(view[end + 1]!));
    const from: number[] = [];
    const to: number[] = [];
    for (let p = start; p < end; p++) {
        from.push(p);
        while (p < end && isDigit(view, p)) p++;
        to.push(p);
    }
    const n = from.length;
    const mark = (g: number) => kind(to[g]!)!;
    const size = (g: number) => to[g]! - from[g]!;
    const groups = (m: string) => m !== ',' || commas;
    const decimal = (m: string) => m === '.' || m === RAISED_POINT || (m === ',' && commas);
    for (let k = 0; k < n;) {
        let last = k;
        let own: string | null = null;
        if (k + 1 < n && decimal(mark(k))) {
            last = k + 1;
            own = mark(k);
        }
        for (const width of [3, 2]) {
            if (k + 1 >= n || size(k) > width || !groups(mark(k))) continue;
            const m = mark(k);
            let j = k;
            while (j + 1 < n && mark(j) === m && size(j + 1) === width) j++;
            if (width === 2) {
                if (j + 1 >= n || mark(j) !== m || size(j + 1) !== 3) continue;
                j++;
            } else if (j === k) continue;
            const point = j + 1 < n && decimal(mark(j)) && mark(j) !== m;
            if ((point ? j + 1 : j) > last) {
                last = point ? j + 1 : j;
                own = point ? mark(j) : m;
            }
        }
        if (last + 1 < n && own !== null && mark(last) === own) {
            let j = last;
            while (j + 1 < n && mark(j) === own) j++;
            k = j + 1;
            continue;
        }
        out.push({ start: from[k]!, end: to[last]! });
        k = last + 1;
    }
}

/**
 * The masking's spans, each whose start or end falls inside a number's writing (numbersOf) taken over all of it, on the digits' view: a reading of
 * any family that cuts a number masks it whole, a sum's with what writes its amount around its numbers (sumAround). Where the caller gathers them,
 * a span of another family that cuts a number written as an amount (asAnAmount) stops at the sum's edge, the sum gathered to be read as one.
 */
export function numbersWhole(text: string): <T extends Spanned>(spans: readonly T[], sums?: Stretch[]) => readonly T[] {
    let view: string | null = null;
    const numbers: Stretch[] = [];
    const read = (): string => {
        if (view === null) {
            view = readDigits(text);
            for (const run of view.matchAll(DIGIT_RUN)) numbersOf(view, run.index, run.index + run[0].length, numbers);
        }
        return view;
    };
    // Whether `at` stands in a register's row, a line a date opens, spaces before it at most: each line read once. A date a sentence names
    // inside a line ("On 09/03/2025 the quote was ...") opens no row.
    let lines: number[] | null = null;
    const dated = new Map<number, boolean>();
    const inADatedRow = (at: number): boolean => {
        const v = read();
        lines ??= [0, ...Array.from(v.matchAll(LINE_FEED), (m) => m.index + 1)];
        const line = atOrBefore(lines, at);
        let opens = dated.get(line);
        if (opens === undefined) {
            const text = v.slice(lines[line]!, line + 1 < lines.length ? lines[line + 1]! - 1 : v.length);
            const m = A_DATE.exec(text);
            dated.set(line, opens = m !== null && OPENS_A_LINE.test(text.slice(0, m.index)));
        }
        return opens;
    };
    // How many numbers end at or before `at` -- the index of the first that ends after it --, or start before it, by halves.
    const count = (at: number, edge: 'start' | 'end') => {
        let lo = 0, hi = numbers.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (edge === 'end' ? numbers[mid]!.end <= at : numbers[mid]!.start < at) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };
    const whole = <T extends Spanned>(span: T, sums: Stretch[] | undefined): T | null => {
        const at = read();
        const first = numbers[count(span.start, 'end')];
        const last = numbers[count(span.end, 'start') - 1];
        if (first === undefined || last === undefined || first.start >= span.end || last.end <= span.start) return span;
        let start = Math.min(span.start, first.start);
        let end = Math.max(span.end, last.end);
        if (span.type === 'AMOUNT') {
            // An age is written as an amount and is no sum: its number alone.
            if (span.category !== 'age') ({ start, end } = sumAround(at, start, end, first, last, inADatedRow));
        } else if (sums !== undefined) {
            // A sum the span cuts is none of its family's: the span stops at the sum's edge, the spaces beside it none of it either.
            if (first.start < span.start && asAnAmount(at, first)) {
                const sum = sumAround(at, first.start, first.end, first, first, inADatedRow);
                sums.push(sum);
                for (start = sum.end; start < end && isSpace(at[start]!);) start++;
            }
            if (last.end > span.end && asAnAmount(at, last)) {
                const sum = sumAround(at, last.start, last.end, last, last, inADatedRow);
                sums.push(sum);
                for (end = Math.min(end, sum.start); end > start && isSpace(at[end - 1]!);) end--;
            }
            if (end <= start) return null;
        }
        return start === span.start && end === span.end ? span : { ...span, start, end };
    };
    return <T extends Spanned>(spans: readonly T[], sums?: Stretch[]): readonly T[] => {
        const out: T[] = [];
        for (const span of spans) {
            const read = whole(span, sums);
            if (read !== null) out.push(read);
        }
        return out.length === spans.length && out.every((span, k) => span === spans[k]) ? spans : out;
    };
}

/**
 * Whether a number is written as an amount, as the rules read one whole: a mark between its groups other than a space -- its thousands, its
 * decimals --, or a currency or a scale beside it. A house's number, a code, a phone's groups are none.
 */
function asAnAmount(view: string, number: Stretch): boolean {
    for (let p = number.start; p < number.end; p++) if (!isDigit(view, p) && !isSpace(view[p]!)) return true;
    WRITTEN_AS_A_SUM.lastIndex = number.end;
    if ((WRITTEN_AS_A_SUM.exec(view)?.[0].length ?? 0) > 0) return true;
    for (let p = Math.max(0, number.start - CURRENCY_REACH); p < number.start; p++) {
        CURRENCY_BEFORE.lastIndex = p;
        if (CURRENCY_BEFORE.exec(view)?.[0].length === number.start - p) return true;
    }
    return false;
}

/**
 * A sum around its numbers, `first` to `last`, over `start` to `end` at least: the furthest sign or currency that ends where the first starts; the
 * scale, the currency and the letters of any script glued to the last ("$1.2B", "¥3億", which the reader of amounts reads or leaves unread); a
 * cell's brackets around them.
 */
function sumAround(view: string, start: number, end: number, first: Stretch, last: Stretch, inADatedRow: (at: number) => boolean): Stretch {
    for (let p = Math.max(0, first.start - CURRENCY_REACH); p < first.start; p++) {
        SIGN_OR_CURRENCY.lastIndex = p;
        if (SIGN_OR_CURRENCY.exec(view)?.[0].length === first.start - p) {
            start = Math.min(start, p);
            break;
        }
    }
    SCALE_AND_CURRENCY.lastIndex = last.end;
    end = Math.max(end, last.end + (SCALE_AND_CURRENCY.exec(view)?.[0].length ?? 0));
    end = Math.max(end, gluedEnd(view, last.end));
    // Its sign after it, as a statement prints it: a minus glued on where no word goes on ("1,234.56-") -- before another sum only in a
    // register's row a date opens, its balance's column, elsewhere a range's dash ("£80-  £90") --, or a statement's mark that ends its cell.
    SIGN_AFTER.lastIndex = end;
    const sign = SIGN_AFTER.exec(view)?.[0] ?? '';
    if (sign !== '' && (MINUS_SIGNS.includes(sign[0]!) ? !beforeASum(view, end + sign.length) || inADatedRow(start) : closesACell(view, end + sign.length))) end += sign.length;
    const open = view[start] === NEGATIVE_BRACKETS[0] ? start : bracketBefore(view, start);
    const close = view[end - 1] === NEGATIVE_BRACKETS[1] ? end - 1 : bracketAfter(view, end);
    return open >= 0 && close >= 0 && opensACell(view, open) && closesACell(view, close + 1) ? { start: open, end: close + 1 } : { start, end };
}

/**
 * A sign after a sum: a minus where neither a word nor a sum glued on goes on -- a range's other end ("\u00a380,000-\u00a390,000") --, one before another
 * sum spaces apart taken by sumAround in a register's dated row alone; or a statement's mark, which sumAround takes where it ends its cell alone.
 */
const SIGN_AFTER = new RegExp(String.raw`${MINUS}(?![\p{L}\p{N}\p{Sc}]|[.,]\p{N}|[^\S\r\n]+\p{L})`
    + String.raw`|${IN_A_SUM}?(?:${STATEMENT_MARKS.map(([mark]) => mark).join('|')})\.?(?![\p{L}\p{N}])`, 'uy');

/** Whether another sum's currency or number opens at `at`, a line's spaces before it at most. */
const BEFORE_A_SUM = /[^\S\r\n]*[\p{Sc}\p{N}]/uy;
const beforeASum = (view: string, at: number): boolean => {
    BEFORE_A_SUM.lastIndex = at;
    return BEFORE_A_SUM.test(view);
};

/** Where the bracket that opens a negative stands before `at`, spaces apart at most; -1 where none does. */
function bracketBefore(view: string, at: number): number {
    let p = at - 1;
    while (p >= 0 && isSpace(view[p]!)) p--;
    return p >= 0 && view[p] === NEGATIVE_BRACKETS[0] ? p : -1;
}

/** Where the bracket that closes a negative stands at or after `at`, spaces apart at most; -1 where none does. */
function bracketAfter(view: string, at: number): number {
    let p = at;
    while (p < view.length && isSpace(view[p]!)) p++;
    return p < view.length && view[p] === NEGATIVE_BRACKETS[1] ? p : -1;
}

/** What parts a sheet's cells, beside a tab and a gap of two spaces: a bar, a comma, a semicolon, a line's break. */
const CELL_MARKS: ReadonlySet<string> = new Set(['|', ',', ';', '\n', '\r', '\u000b', '\u000c', '\u0085', '\u2028', '\u2029']);
/**
 * Whether a cell opens at `at`, spaces before it at most: the text's start, a tab, a gap of two spaces, a mark that parts cells. An account's
 * negative is a cell's whole value, a table's or a statement's column's; in prose its brackets are an aside's ("the shelves (£85) on 3 May").
 */
function opensACell(view: string, at: number): boolean {
    let p = at - 1;
    while (p >= 0 && isSpace(view[p]!)) {
        if (view[p] === '\t' || (p < at - 1)) return true;
        p--;
    }
    return p < 0 || CELL_MARKS.has(view[p]!);
}

/** Whether a cell closes at `at`, spaces after it at most: the text's end, a tab, a gap of two spaces, a mark that parts cells. */
function closesACell(view: string, at: number): boolean {
    let p = at;
    while (p < view.length && isSpace(view[p]!)) {
        if (view[p] === '\t' || p > at) return true;
        p++;
    }
    return p >= view.length || CELL_MARKS.has(view[p]!);
}

/**
 * Whether a stretch of the digits' view is one amount and nothing else: one number (numbersOf) with its scale, sign and currency, a code
 * written onto it among them ("48000GBP"), in a negative's brackets or not. Under a column a money word names, a cell holding one is an amount
 * whatever its writing (index.ts), zeros padding it in front among them, as a bank's export or a cheque writes one.
 */
export function anAmount(view: string, start: number, end: number): boolean {
    let from = start, to = end;
    if (to - from > 2 && view[from] === NEGATIVE_BRACKETS[0] && view[to - 1] === NEGATIVE_BRACKETS[1]) {
        from++;
        to--;
        while (from < to && isSpace(view[from]!)) from++;
        while (to > from && isSpace(view[to - 1]!)) to--;
    }
    const cell = view.slice(from, to);
    const run = cell.matchAll(DIGIT_RUN).next().value;
    if (run === undefined) return false;
    const first = run.index;
    const last = first + run[0].length;
    const numbers: Stretch[] = [];
    numbersOf(cell, first, last, numbers);
    if (numbers.length !== 1 || numbers[0]!.start !== first || numbers[0]!.end !== last) return false;
    SIGN_OR_CURRENCY.lastIndex = 0;
    if (first > 0 && SIGN_OR_CURRENCY.exec(cell)?.[0].length !== first) return false;
    SCALE_AND_CURRENCY.lastIndex = last;
    if (last + (SCALE_AND_CURRENCY.exec(cell)?.[0].length ?? 0) === cell.length) return true;
    return gluedEnd(cell, last) === cell.length && A_CODE.test(cell.slice(last));
}

/** The signs of a hundredth, a thousandth and a ten-thousandth, in every writing Unicode gives them. */
const PERCENT_SIGN = String.raw`[%\u2030\u2031\u066a\u0609\u060a\ufe6a\uff05]`;
/**
 * The sign after a number, but where an address escapes by it a character that is no letter and no digit, "amount=950%20EUR": two digits of
 * sixteen, a decimal one among them, or the first byte of a character of several ("%CE%B1"); never a word's letters ("35%DEPOSIT").
 */
const SIGN_OF_A_NUMBER = String.raw`${PERCENT_SIGN}(?![0289][0-9A-Fa-f]|[A-Fa-f][0-9]|[357][A-Fa-f]|[46]0|[C-Fc-f][A-Fa-f]%)`;
const GLUED_SIGN = new RegExp(SIGN_OF_A_NUMBER, 'uy');
/**
 * What makes a rate of a number, after it or before it: the sign, glued to it, the group empty, or a space apart; or a percentage's word in any
 * language of the runtime's, on its side of the number and with the space that language writes (cldrTables.ts): "Faiz 12" and "faiz12" are a
 * house's number and a login, "12 faiz" twelve percent in Azerbaijani.
 */
const PERCENTAGES = Object.freeze({
    after: new RegExp(String.raw`(${IN_A_SUM}?)${SIGN_OF_A_NUMBER}|(?:${alternation(PERCENT_WORDS_AFTER, IN_A_SUM)})(?![\p{L}\p{M}])`, 'iuy'),
    before: new RegExp(`${PERCENT_SIGN}(${IN_A_SUM}?)|(?:${alternation(PERCENT_WORDS_BEFORE, IN_A_SUM)})`, 'iuy'),
});
/**
 * What a rate is written of: a fraction, a whole number before it or not ("2-5/8"); a range ("3-4"); a number, its decimals after a point or a
 * comma. Three digits at most stand before the decimals: a longer number, one of two marks or one in groups a space parts is a sum or a code,
 * whatever sign stands beside it ("5,400,000 % of sales").
 */
const RANGED = String.raw`[0-9]{1,3}(?:[.,${RAISED_POINT}][0-9]{1,2})?`;
const RATED = new RegExp(String.raw`(?:(?:${MINUS}|\p{Sm})+${IN_A_SUM}*)?(?:(?:([0-9]{1,2})(?:${MINUS}|${IN_A_SUM}))?([0-9]{1,2})[/\u2044]([0-9]{1,2})`
    + String.raw`|(${RANGED})${MINUS}(${RANGED})|([0-9]{1,3}(?:[.,${RAISED_POINT}][0-9]+)?))`, 'uy');
const valueOf = (written: string): number => Number(written.replace(/[^0-9]/u, '.'));
/** A number whose mark may part a sum's thousands: "86,400", never "0.350". */
const IN_THOUSANDS = /^[1-9][0-9]*[^0-9][0-9]{3}$/u;
/** What follows a number in a row of cells a comma parts: its sign, and the comma glued to the next cell. */
const CELL_AFTER = new RegExp(String.raw`^${PERCENT_SIGN},\S`, 'u');

/** A reading in the digits' view of what stands around it, [first, last), which opens at `from` in the text, and the numbers there, each one's end by its start (numbersOf). */
type Around = {
    readonly text: string; readonly from: number; readonly view: string; readonly first: number; readonly last: number; readonly numbers: ReadonlyMap<number, number>;
};
function around(text: string, start: number, end: number): Around {
    const from = Math.max(0, start - CURRENCY_REACH);
    const view = readDigits(text.slice(from, end + CURRENCY_REACH));
    const numbers: Stretch[] = [];
    for (const run of view.matchAll(DIGIT_RUN)) numbersOf(view, run.index, run.index + run[0].length, numbers);
    return { text, from, view, first: start - from, last: end - from, numbers: new Map(numbers.map((n) => [n.start, n.end])) };
}

/** A rate's number: where it ends, and whether it is a share, a hundred at most, that no sum's thousands are written as. */
type Rated = { readonly end: number; readonly share: boolean };

const JOIN = String.raw`(?:[/\u2044]|${MINUS})`;
/** Where a number opens that a slash or a dash joins to one before it, a fraction's or a range's; and to two, a date's year or a code's last group. */
const JOINED_TO_ONE = new RegExp(`(?<=[0-9]${JOIN})`, 'uy');
const JOINED_TO_TWO = new RegExp(`(?<=[0-9]${JOIN}[0-9]{1,4}${JOIN})`, 'uy');
/**
 * The number a rate is written of that opens at `at`; undefined where none does. Each of its numbers is one the text writes whole, never a
 * piece of a longer one ("50" of "1,200.50", "400" of "86 400", "67" or "01/67" of "17/01/67") nor two cells of a row a comma parts
 * ("Travel,15,8%", "15,8%,Rome").
 */
function ratedAt({ view, numbers }: Around, at: number): Rated | undefined {
    RATED.lastIndex = at;
    const m = RATED.exec(view);
    if (m === null) return undefined;
    const [, whole, part, parts, low, high, number] = m;
    const end = RATED.lastIndex;
    const isOne = (written: string, to: number) => numbers.get(to - written.length) === to;
    const joined = part === undefined ? JOINED_TO_TWO : JOINED_TO_ONE;
    joined.lastIndex = at;
    if (joined.test(view)) return undefined;
    if (part !== undefined) {
        const over = end - parts!.length - 1;
        const written = isOne(parts!, end) && isOne(part, over) && (whole === undefined || isOne(whole, over - part.length - 1));
        return written && Number(part) < Number(parts) ? { end, share: true } : undefined;
    }
    const most = high ?? number!;
    if (!isOne(most, end) || (most.includes(',') && CELL_AFTER.test(view.slice(end, end + 3)))) return undefined;
    if (low !== undefined && (!isOne(low, end - most.length - 1) || valueOf(low) > valueOf(most))) return undefined;
    return { end, share: valueOf(most) <= 100 && !IN_THOUSANDS.test(most) };
}

/**
 * Where the percentage that follows a rate's number ends, -1 where none does: its sign glued to it; or, after a share alone, its sign a space
 * apart or its word, where neither opens the next column's title ("Payroll 86,400 % of costs 3", "Age 64 % disability 33").
 */
function afterARate(read: Around, number: Rated, percent: RegExp): number {
    percent.lastIndex = number.end;
    const after = percent.exec(read.view);
    if (after === null) return -1;
    const end = percent.lastIndex;
    return after[1] === '' || (number.share && !opensATitle(read.text, read.from + end)) ? end : -1;
}

/** From a percentage's sign to the next number of its line: words, and no mark that ends a phrase or a cell, nor a currency's. */
const TO_THE_NEXT_NUMBER = /[^\p{N}\p{Sc}\t\n\v\f\r\x85\u2028\u2029|.,;!?\u2026]*(?=\p{N})/uy;
/**
 * Whether a percentage that ends at `at` may open the next column's title, in a sheet whose columns are gone: the words after it come to a
 * number a rate may be, that column's value, with no percentage and no currency of its own. A sentence's come to its end or to another writing.
 */
function opensATitle(text: string, at: number): boolean {
    TO_THE_NEXT_NUMBER.lastIndex = at;
    if (!TO_THE_NEXT_NUMBER.test(text)) return false;
    const next = around(text, TO_THE_NEXT_NUMBER.lastIndex, TO_THE_NEXT_NUMBER.lastIndex);
    const value = ratedAt(next, next.first);
    if (value === undefined || IN_THOUSANDS.test(next.view.slice(next.first, value.end))) return false;
    for (const own of [PERCENTAGES.after, WRITTEN_AS_A_SUM]) {
        own.lastIndex = value.end;
        if ((own.exec(next.view)?.[0].length ?? 0) > 0) return false;
    }
    return true;
}

/** Whether a space a sum's writing holds stands at `at`: any but a tab, which parts cells. */
const aSpaceInASum = (view: string, at: number): boolean => at >= 0 && at < view.length && view[at] !== '\t' && isSpace(view[at]!);

/**
 * Whether a percentage written before its number opens at `at` a writing of its own: at the text's start, after a blank or an opening bracket
 * or quote, no number before it, spaces apart at most ("20% 1,440.00"). Glued to anything else it is that thing's: a word's, a number's, an
 * address's, whose escapes the sign opens ("sum=%245,400", a dollar's sign and 5,400).
 */
function opensARate(view: string, at: number): boolean {
    let p = at - 1;
    if (p >= 0 && !isSpace(view[p]!) && !/[\s\p{Ps}\p{Pi}"']/u.test(view[p]!)) return false;
    while (aSpaceInASum(view, p)) p--;
    return !isDigit(view, p);
}

/** Where a rate that opens at `at` ends, its percentage after its number or before it, as Turkish writes one; -1 where none does. */
function rateAt(read: Around, at: number): number {
    const { after, before } = PERCENTAGES;
    const number = ratedAt(read, at);
    if (number !== undefined) return afterARate(read, number, after);
    before.lastIndex = at;
    const opening = before.exec(read.view);
    if (opening === null || !opensARate(read.view, at)) return -1;
    const rated = ratedAt(read, before.lastIndex);
    return rated !== undefined && (opening[1] === '' || rated.share) ? rated.end : -1;
}

/** Whether a stretch is a number alone, a percentage's sign glued to it outside the stretch, after it or before it. */
function besideItsSign(read: Around): boolean {
    const { view, first, last } = read;
    if (ratedAt(read, first)?.end !== last) return false;
    GLUED_SIGN.lastIndex = last;
    return GLUED_SIGN.test(view) || (A_PERCENT_SIGN.test(view[first - 1] ?? '') && opensARate(view, first - 1));
}
const A_PERCENT_SIGN = new RegExp(PERCENT_SIGN, 'u');

/**
 * Whether a stretch read as a number is a rate and no value: numbers each written with a percentage's sign or word inside the stretch and
 * nothing else -- no currency, no other word --, or one a sign outside it is glued to. A sign or a word apart that the reading left out is
 * another's: the next column's title, or a word that means something else in the text's language ("15 faiz", an interest in Turkish), which the
 * model reads apart. Two numbers with one sign ("500 3%", a sum and a rate) and a range that falls ("9-5%") stay the value's.
 */
export function isARate(text: string, start: number, end: number): boolean {
    const read = around(text, start, end);
    const { view, first, last } = read;
    for (let at = first, next = rateAt(read, at); next > 0; next = rateAt(read, at)) {
        at = next;
        while (at < last && aSpaceInASum(view, at)) at++;
        if (at === last) return true;
    }
    return besideItsSign(read);
}

/**
 * Whether a cell's value is a number written bare: digits, in groups a space may part, and nothing else -- no mark between them, no sign,
 * currency, scale or bracket. A code is written so as often as a sum: only its column calls it money (index.ts, the guess).
 */
export function aBareNumber(view: string, start: number, end: number): boolean {
    return BARE.test(view.slice(start, end));
}
/** The spaces a number's groups stand apart by, every one the number reader reads (MARKS). */
const GROUP_SPACE = `[${[...MARKS].filter(([, mark]) => mark === ' ').map(([space]) => `\\u${space.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}]`;
const BARE = new RegExp(String.raw`^[0-9]+(?:${GROUP_SPACE}[0-9]+)*$`);

/** A money word, whole, where a label writes it. */
const MONEY_IN_A_LABEL = new RegExp(String.raw`(?<![\p{L}\p{N}])${MONEY_WORD}(?![\p{L}\p{N}])`, 'giu');
/** A number's word, or its sign ("Transfer #"; "Payment #1", an ordinal, ends in no such word); "no" one only where it ends the label (LAST_REFERENCE). */
const REFERENCE = String.raw`(?:#|(?:nr|num|number|code|id|ref|reference)(?![\p{L}\p{N}])\.?)`;
const LAST_REFERENCE = String.raw`(?:${REFERENCE}|no(?![\p{L}\p{N}])\.?)`;
/** A word a hyphen glues on that names another thing than the money: a reference's, a grade's ("Pay-band", "Fee-code"). */
const ANOTHER_THING = String.raw`(?:band|grade|scale|level|step|point|class|group|type|code|id|ref|no|nr|num|number)(?![\p{L}\p{N}])`;
/**
 * What makes a label a reference's: number's words ending it after the money word, in brackets or not ("Invoice no.", "Payment (ref)",
 * "Payment ref no", "Transfer #"), a word after them qualifying the money ("Amount (no VAT)", "Price (no code)"); or a hyphen gluing on
 * another thing's word ("Pay-band"; not "Amount-USD", "Rent-Jan").
 */
const NAMES_ANOTHER = new RegExp(
    String.raw`^(?:(?:${SPACE}|[(\[])*(?:${REFERENCE}(?:${SPACE}|[/(\[])*)*${LAST_REFERENCE}(?:${SPACE}|[)\]:])*$|${MINUS}${ANOTHER_THING})`, 'iu');

/** Whether a label's last word is a number's, a reference's ("number", "id", "Invoice no."): what it names is no sum. */
export const namesAReference = (label: string): boolean => ENDS_IN_A_REFERENCE.test(label);
const ENDS_IN_A_REFERENCE = new RegExp(String.raw`(?:^|${SPACE}|[(\[/])${LAST_REFERENCE}(?:${SPACE}|[)\]:])*$`, 'iu');

/**
 * Whether a label names money as a header or a key names its cells': a money word that no reference's word follows, nor a hyphen's compound,
 * whatever else qualifies it -- an adjective, a participle, another noun, an aside, a year, a rate ("Salary gross", "Payment received", "Rent pm",
 * "Total (items)") --, so that a count or a code under such a header is read as a sum, in the safe direction.
 */
export function namesMoney(label: string): boolean {
    for (const m of label.matchAll(MONEY_IN_A_LABEL)) if (!NAMES_ANOTHER.test(label.slice(m.index + m[0].length))) return true;
    return false;
}
