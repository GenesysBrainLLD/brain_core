// The separators a pasted, PDF or OCR text writes between the parts of one value, shared by every detector that reads a
// value or its context over several words or groups: the identifiers, the card, the amount and the tables' reader.
// Regular-expression sources, for patterns with the `u` flag, and the readings built on them. A value with a tab, a run
// of spaces, a no-break, thin or narrow no-break space or another of Unicode's spaces between its groups is the value
// with single spaces: a detector reads a SPACE wherever it would read the ASCII space, as many as it would read there,
// so that a separator never joins what the space keeps apart; the suite of the separators holds every detector to that
// by the detectors' own list (separators.test.ts). A label reaches its value across any of BREAK's line breaks, CR LF
// one, as across LF. A separator is matched where it stands, never rewritten, so every span is on the text's own
// offsets, and a canonical is the value's whatever separator the text wrote.

import { SealedMap } from '../sealed.ts';

/** The characters of SPACE, for a class of them and for one of what is none of them. */
const SPACE_CHARS = String.raw` \t\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\u200b-\u200f\u2060\ufeff`;

/**
 * What stands between two words of one value, never a line break: Unicode's space separators (Zs), a tab, and the invisible marks a paste
 * carries between them -- the zero-width space, joiner and non-joiner, the left-to-right and right-to-left marks, the word joiner, a BOM. Not
 * the Arabic letter mark, the soft hyphen or another format character, a declared limit: a value with one is read as with a letter there.
 */
export const SPACE = `[${SPACE_CHARS}]`;

/** One character that is no SPACE: the groups of an account's run are the runs of them. */
export const NOT_SPACE = `[^${SPACE_CHARS}]`;

const ONE_SPACE = new RegExp(`^${SPACE}$`, 'u');
const ANY_SPACE = new RegExp(SPACE, 'u');

/** Whether one character is a SPACE. */
export function isSpace(ch: string): boolean {
    return ONE_SPACE.test(ch);
}

/** Whether a text holds a SPACE anywhere. */
export function hasSpace(text: string): boolean {
    return ANY_SPACE.test(text);
}

/**
 * One line break: CR LF, LF, a lone CR, the line and paragraph separators, and Unicode's other mandatory breaks (UAX #14, classes BK and
 * NL): the vertical tab a word processor writes for a manual line break, the form feed of a PDF's page, the next-line control. CR LF is one
 * break, never two: a CR is one only where no LF follows it, so that a pattern counting breaks never reads CR LF as two by backtracking.
 */
export const BREAK = String.raw`(?:\r\n|\r(?!\n)|[\n\u000b\u000c\u0085\u2028\u2029])`;

/**
 * Where a run of digit groups does not end: on a group spaced from its digits that opens another number written with its marks -- a date
 * ("14/03/1985", "2024/03/14"), a number with two hyphens ("123-45-6789") --, which a pattern's closing lookahead refuses: a value never takes
 * the first group of the number pasted after it. Not a decimal or a thousands group: "1234 5678 90,100" may be an account and a row's next cell.
 */
export const NEXT_NUMBER = String.raw`(?<=${SPACE}\d+)-\d{1,4}-\d|(?<=${SPACE}\d{1,2})/\d{1,2}/\d|(?<=${SPACE}\d{4})/\d{1,2}/\d{1,2}(?!\d)`;

/** A character a line break starts with. */
export const BREAK_CHAR = String.raw`[\n\r\u000b\u000c\u0085\u2028\u2029]`;

/**
 * The first code point of each run of ten decimal digits Unicode 17.0 assigns in the Basic Multilingual Plane, but ASCII's: the Arabic-Indic
 * ones, N'Ko's, the Indic scripts', Thai, Lao, Tibetan, Myanmar's, Khmer, Mongolian and the rest, and the fullwidth digits. Each run holds 0
 * to 9 in order, as Unicode's stability policy keeps every decimal digit; the suite holds the list to the runtime's own \p{Nd}.
 */
export const DIGIT_ZEROS: readonly number[] = Object.freeze([
    0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20,
    0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0,
    0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10,
]);

/** Each code unit the digits' view writes otherwise, and what it writes: one UTF-16 unit for one. */
const AS_ASCII: ReadonlyMap<string, string> = new Map([
    ...DIGIT_ZEROS.flatMap((zero) => Array.from({ length: 10 }, (_, d) => [String.fromCharCode(zero + d), String(d)] as const)),
    // The fullwidth forms of ASCII's printable characters: a text from an East Asian input writes its punctuation, its
    // letters and its digits so, "＋４４", "＄１，２５０．００", "ＧＢ８２".
    ...Array.from({ length: 0xff5e - 0xff01 + 1 }, (_, k) => [String.fromCharCode(0xff01 + k), String.fromCharCode(0x21 + k)] as const),
    // And its fullwidth signs, as their halfwidth forms, NFKC's: the yen and the pound a Japanese input writes, "￥１２，０００",
    // the cent, the won, the not sign, the macron, the broken bar. Each is then what its halfwidth form is to a detector.
    ...[[0xffe0, 0xa2], [0xffe1, 0xa3], [0xffe2, 0xac], [0xffe3, 0xaf], [0xffe4, 0xa6], [0xffe5, 0xa5], [0xffe6, 0x20a9]]
        .map(([wide, narrow]) => [String.fromCharCode(wide!), String.fromCharCode(narrow!)] as const),
    // The Arabic decimal and thousands separators, which a number in Arabic-Indic digits writes: "١٬٢٥٠٫٠٠".
    ['٫', '.'], ['٬', ','],
]);
const NOT_ASCII = new RegExp(`[${[...AS_ASCII.keys()].map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')}]`, 'gu');

/**
 * A character past one byte. V8 keeps a string's representation through a replacement and a slice: two bytes a character once the text held
 * one full-width form, or a sheet's pieces cut from a text that holds a euro sign, though every character fits one byte, and each detector's
 * patterns read such a string about three times slower. The view is copied in one byte a character wherever it fits (inOneByte).
 */
const PAST_ONE_BYTE = /[^\u0000-\u00ff]/;

/**
 * The text as every detector reads its digits: each decimal digit of another script as the ASCII digit of its value, the fullwidth forms as
 * ASCII, the Arabic separators as ASCII's, one UTF-16 unit for one: every span is on the text's own offsets, while a check and a canonical
 * read the digits' values, one identity in any script. A digit past the BMP, two units, stays as written, so that every offset after it holds.
 */
export function readDigits(text: string): string {
    return inOneByte(text.replace(NOT_ASCII, (ch) => AS_ASCII.get(ch)!));
}

/**
 * Each code point NFKC writes as one ASCII digit that readDigits leaves as written, and its digit: the superscripts, the subscripts, the circled
 * digits, and past the BMP the outlined, mathematical and segmented ones -- 100 on Unicode 17.0, which the suite holds to the runtime's NFKC.
 * Sealed (sealed.ts): what the detectors read, no caller changes.
 */
export const NFKC_DIGITS: SealedMap<string, string> = new SealedMap([
    ...[0xb9, 0xb2, 0xb3].map((code, k) => [String.fromCodePoint(code), String(k + 1)] as const),
    ...[0x2070, 0x24ea].map((code) => [String.fromCodePoint(code), '0'] as const),
    ...Array.from({ length: 6 }, (_, k) => [String.fromCodePoint(0x2074 + k), String(k + 4)] as const),
    ...Array.from({ length: 9 }, (_, k) => [String.fromCodePoint(0x2460 + k), String(k + 1)] as const),
    ...[0x2080, 0x1ccf0, 0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6, 0x1fbf0]
        .flatMap((zero) => Array.from({ length: 10 }, (_, d) => [String.fromCodePoint(zero + d), String(d)] as const)),
]);
const NFKC_DIGIT = new RegExp(`[${[...NFKC_DIGITS.keys()].join('')}]`, 'u');

/** A number as written: a run of NFKC_DIGITS beside one is a footnote's or an exponent's mark ("10¹", "²50"), as the value beside it is written. */
const NUMBER = /\p{N}/u;
/** A letter as written, or a mark: a run read as digits with none beside it stands apart, a number of its own. */
const LETTER = /[\p{L}\p{M}]/u;
/** Where a run of NFKC_DIGITS the view reads as digits starts in the text, and whether it stands apart: no letter beside it. */
export type DigitRun = { readonly start: number; readonly apart: boolean };
/** A view of the text the detectors read beside it, its map back, and the runs it reads as digits. */
export type DigitsView = { readonly text: string; readonly start: Int32Array; readonly end: Int32Array; readonly runs: readonly DigitRun[] };
/** What a view writes for each code point of a mark: a sign no value holds (index.ts writes a header's labels so). */
export const INERT = '·';

/**
 * The text as the detectors alone read it, or null where it is the text: a run of NFKC_DIGITS, of any kinds, no number touches as its ASCII
 * digits ("¹⁹.⁹⁹" is "19.99"); one glued after a number written otherwise, and closing it, a mark, INERT, never read into it ("85,000¹",
 * "10²"); any other as written.
 */
export function nfkcDigits(text: string): DigitsView | null {
    return digitsView(text, false);
}

/**
 * Whether a stretch of a text is a mark the second view writes INERT: a whole run of NFKC_DIGITS, glued after a letter or a number written
 * otherwise and closing it -- so that a reading holding a value and its mark leaves the mark no value of its own ("¹" of "192.168.1.10¹").
 */
export function isMark(text: string, start: number, end: number): boolean {
    const points = Array.from(text.slice(start, end));
    if (points.length === 0 || !points.every((point) => NFKC_DIGITS.has(point))) return false;
    const before = start > 0 ? Array.from(text.slice(Math.max(0, start - 2), start)).at(-1)! : '';
    const after = end < text.length ? Array.from(text.slice(end, end + 2))[0]! : '';
    return (NUMBER.test(before) || LETTER.test(before)) && !NFKC_DIGITS.has(before) && !LETTER.test(after) && !NUMBER.test(after);
}

/** The text as nfkcDigits reads it with its marks left out: a value the model reads, keyed as it is without its footnote's mark. */
export function withoutMarks(text: string): string {
    const view = nfkcDigits(text);
    if (view === null) return text;
    let out = '';
    for (let i = 0; i < view.text.length; i++) if (view.text[i] !== INERT || text[view.start[i]!] === INERT) out += view.text[i];
    return out;
}

/** The same with a run glued after a letter a mark too ("dollars¹", "co.uk𝟏"), which nfkcDigits reads as digits ("GB⁸²"); null where none is. */
export function nfkcMarks(text: string): DigitsView | null {
    const marks = digitsView(text, true);
    return marks === null || marks.text === nfkcDigits(text)?.text ? null : marks;
}

function digitsView(text: string, afterLetters: boolean): DigitsView | null {
    if (!NFKC_DIGIT.test(text)) return null;
    const points = Array.from(text);
    // 1 read as its digit, 2 a mark; 0 as written.
    const as = new Uint8Array(points.length);
    const at = new Int32Array(points.length + 1);
    points.forEach((point, k) => { at[k + 1] = at[k]! + point.length; });
    const runs: DigitRun[] = [];
    let any = false;
    for (let k = 0; k < points.length;) {
        if (!NFKC_DIGITS.has(points[k]!)) {
            k += 1;
            continue;
        }
        let e = k + 1;
        while (e < points.length && NFKC_DIGITS.has(points[e]!)) e += 1;
        const before = k > 0 ? points[k - 1]! : '';
        const after = e < points.length ? points[e]! : '';
        // Every kind of them is one run, a value written in two kinds one value ("¹⁴⁷𝟓"); a mark ends what it is glued to ("1¹250" no).
        const ends = !LETTER.test(after) && !NUMBER.test(after);
        if ((NUMBER.test(before) || (afterLetters && LETTER.test(before))) && ends) {
            as.fill(2, k, e);
            any = true;
        } else if (!NUMBER.test(before) && !NUMBER.test(after)) {
            as.fill(1, k, e);
            runs.push({ start: at[k]!, apart: !LETTER.test(before) && !LETTER.test(after) });
            any = true;
        }
        k = e;
    }
    if (!any) return null;
    let out = '';
    const starts: number[] = [];
    const ends: number[] = [0];
    let i = 0;
    points.forEach((point, k) => {
        const read = as[k] === 1 ? NFKC_DIGITS.get(point)! : as[k] === 2 ? INERT : point;
        for (let j = 0; j < read.length; j++) {
            starts.push(read === point ? i + j : i);
            ends.push(read === point ? i + j + 1 : i + point.length);
        }
        out += read;
        i += point.length;
    });
    starts.push(text.length);
    return { text: out, start: Int32Array.from(starts), end: Int32Array.from(ends), runs };
}

/** Whether every character of a string fits one byte. */
export const fitsOneByte = (text: string): boolean => !PAST_ONE_BYTE.test(text);

/** A string copied in one byte a character where every character of it fits one (PAST_ONE_BYTE's head says why); else as it is. */
export function inOneByte(text: string): string {
    return fitsOneByte(text) ? Buffer.from(text, 'latin1').toString('latin1') : text;
}

/**
 * How many line breaks a label reaches across to its value: a form writes its value on the line below its label as often as on its line, and
 * a PDF's extraction puts a blank line between the two ("Date of birth:", a blank line, "12 March 1990"). Two breaks, CR LF one of them, with
 * separators around each; a third is another paragraph, and a label left empty there takes nothing from it.
 */
export const LABEL_BREAKS = 2;

/**
 * What stands between a label and its value, as every detector that reads a label reads it: `gap`, what the label's own pattern reads after
 * it on its line -- separators, a colon, the words that join them --, then up to LABEL_BREAKS line breaks, the gap read again after each, so
 * that a value whose detector needs its label -- a spaced SSN, a sort code, an account, a sum after "Total:" -- is read on the line below too.
 */
export function toItsValue(gap: string): string {
    return String.raw`(?:${gap})(?:${BREAK}(?:${gap})){0,${LABEL_BREAKS}}`;
}

/** A run of separators that holds a tab: where a row pasted from a table may end one cell and begin the next. */
const TAB_RUN = new RegExp(String.raw`${SPACE}*\t${SPACE}*`, 'gu');
const DIGIT = /\d/g;

/** More digits than any one group of a value holds -- a UK mobile's last six, an American Express card's middle six. */
const CELL_DIGITS = 7;
/** A piece written as money is, a thousands separator or two decimals: no group of a phone, a card, an IBAN or an account. */
const AS_AN_AMOUNT = /^(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d{2})$/u;

/**
 * The cells of a run of digit groups, on the digits' view: two cells of a row are two values. A piece between its tabs of CELL_DIGITS digits
 * or more, or written as an amount ("180.00"), is a cell of its own; the short pieces between two such cells, or at an end, are one cell,
 * one value's groups. An account of six digits in a cell before another number is read as the space reads it, a declared limit.
 */
export function cellsOf(run: string): Array<{ readonly start: number; readonly end: number }> {
    const pieces: Array<{ start: number; end: number; whole: boolean }> = [];
    let at = 0;
    const piece = (end: number) => {
        const written = run.slice(at, end);
        pieces.push({ start: at, end, whole: (written.match(DIGIT) ?? []).length >= CELL_DIGITS || AS_AN_AMOUNT.test(written) });
    };
    for (const tab of run.matchAll(TAB_RUN)) {
        piece(tab.index);
        at = tab.index + tab[0].length;
    }
    piece(run.length);
    // A whole piece is a cell; the short ones between two of them, or at an end, one cell together.
    const cells: Array<{ start: number; end: number }> = [];
    let short: { start: number; end: number } | null = null;
    for (const p of pieces) {
        if (p.end === p.start) continue;
        if (p.whole) {
            if (short !== null) cells.push(short);
            short = null;
            cells.push({ start: p.start, end: p.end });
        } else if (short === null) short = { start: p.start, end: p.end };
        else short.end = p.end;
    }
    if (short !== null) cells.push(short);
    return cells.length > 0 ? cells : [{ start: 0, end: run.length }];
}
