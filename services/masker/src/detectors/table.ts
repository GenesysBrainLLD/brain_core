// A table's header names its columns: each cell under it is read as the text "<label>: <cell>" by every detector that reads a label,
// through that detector's own rule (index.ts), and a cell under a column a money word names is an amount where it holds one number. A
// SHEET is a run of lines one mark parts into cells (MARK): a tab, a Markdown row's pipes, a bar, a semicolon or a comma outside a quoted
// cell's quotes, or a gap of two spaces or more, a fixed width's columns, each cell under the header cell it overlaps or, where the row stands
// apart from the header's cells, in its order. Its HEADER is its first line, or that line with up to HEADER_LINES under it that name a label
// together; blank lines and lines of none of its marks may stand between it and its rows. A KEY AND ITS VALUE, on its line by a prose mark,
// in a Markdown row of two cells or in JSON, YAML or quotes, is read as "<key>: <value>". THE PERMISSION: prose is no sheet -- where its mark
// is one prose writes too, a header is a line of names and a cell is read only as a value whole (index.ts). A cell of no digit and no
// capital is read under a place's column alone (tableLabels.ts). Each line is read a bounded number of times, whatever is refused: the cost
// suites hold every shape linear (table.sheets.test.ts, separators.test.ts).

import { CURRENCY, MONEY_WORD, namesAReference, namesMoney } from './amount.ts';
import { detectEmails } from './email.ts';
import { detectIbans, IDENTIFIER_LABEL } from './identifiers.ts';
import { BIRTH_LABEL, namesOnlyAPlace, PHONE_LABEL, PLACE_LABEL, placeInACell, POSTCODE_LABEL, STREET_LABEL, ZIP_LABEL } from './tableLabels.ts';
import { BREAK, SPACE, isSpace, readDigits } from './separators.ts';
import { FUNCTION_WORDS } from './words.ts';

/**
 * What a header names: the texts each cell under it is read after, whether its last label names nothing but a place, and whether one of them
 * names money (amount.ts, namesMoney): a cell under it that holds one number is an amount, whatever its writing (index.ts).
 */
export type Role = { readonly labels: readonly string[]; readonly place: boolean; readonly money: boolean };
/** A role that names money and no label: its cell is read as an amount alone. */
const MONEY_ALONE: Role = Object.freeze({ labels: Object.freeze([]), place: false, money: true });
/**
 * A body cell, by its offsets, its column's role, and the index of its table's header -- -1 in a sheet of keys and values, whose labels are
 * its keys --; `whole` where its sheet's mark is one prose writes too, read only as a value whole (the permission, below); `free` under a
 * free label, a header's words naming nothing the reader knows, its column's every row one number: the model asked of it (index.ts, asking).
 */
export type HeadedCell = Role & { readonly start: number; readonly end: number; readonly table: number; readonly whole: boolean; readonly free?: true };
type Cell = { readonly start: number; readonly end: number };
/**
 * A table's header: its lines, from the first one's start to the last one's end; its cells; those of them that name a label;
 * whether its sheet's mark is one prose writes too; the lines between it and its first row; where its first line ends; and how
 * many rows its sheet holds.
 */
export type Header = Cell & {
    readonly cells: readonly Cell[];
    readonly labelled: readonly Cell[];
    readonly prose: boolean;
    /** Where the first row starts where lines stand between it and the header -- a blank line, a section's title, a value's line --; else null. */
    readonly gapEnd: number | null;
    readonly firstLineEnd: number;
    readonly rows: number;
    /** Where its last row ends: the table read, from its header on. */
    readonly rowsEnd: number;
};
/** A text's tables: their body cells under the columns a label names, with their roles, and the header of each table that gave cells. */
export type Tables = { readonly cells: readonly HeadedCell[]; readonly headers: readonly Header[]; readonly free: readonly HeadedCell[] };

/**
 * THE MARKS a sheet parts its cells with, all of them here: a tab; a Markdown row's pipes; a bar, a semicolon or a comma, one mark for every
 * line of its sheet; a gap of two spaces or more, a fixed width's columns, as a PDF's extraction writes them. Read on the digits' view
 * (separators.ts, readDigits), so that a full-width comma, semicolon or bar is its mark.
 */
type Kind = 'tab' | 'pipe' | 'bar' | 'semicolon' | 'comma' | 'space';
const MARK = { tab: '\t', bar: '|', semicolon: ';', comma: ',' } as const;
/** The marks prose writes too, tried in this order where a line holds several: the one that parts it into the most cells first. */
const PROSE_MARKS = ['bar', 'semicolon', 'comma'] as const;
/** A fixed-width column's gap: two or more of Unicode's space separators, never an invisible mark SPACE also holds. */
const GAP = /[ \u00a0\u2000-\u200a\u202f\u205f\u3000]{2,}/gu;
/** Whether a kind's mark is one prose writes too: its sheets are held to the permission (below). */
const ofProse = (kind: Kind) => kind !== 'tab' && kind !== 'pipe';

type Line = { readonly start: number; readonly end: number; readonly pipe: boolean; readonly tab: boolean; readonly separator: boolean; readonly blank: boolean };
/**
 * One row as a kind parts it: its cells, by column, and the last line it stands on -- a quoted cell runs over lines --; a fixed width's of fewer
 * cells than its header's columns, read in their order, the columns it leaves empty (inOrder).
 */
type Row = { readonly cells: ReadonlyArray<Cell | undefined>; readonly last: number; readonly slack?: number };

const LINES = new RegExp(BREAK, 'gu');
const BREAKS = new RegExp(BREAK, 'gu');
const BLANK = new RegExp(`^${SPACE}*$`, 'u');
const PIPE_ROW = /^\s*\|.*\|\s*$/;
const SEPARATOR_ROW = /^[\s|:\-]+$/;
const READABLE = /[\p{N}\p{Lu}]/u;
const DIGIT = /\p{N}/u;
const LETTER = /\p{L}/u;
/** A cell that holds one number and nothing else: digits with their group and decimal marks, a sign before them. */
const ONE_NUMBER = /^[+\-\u2212]?\p{Nd}[\p{Nd}.,'\u00a0\u202f ]*$/u;
const A_DIGIT = /\p{Nd}/u;
const OPENS_WITH_A_DIGIT = /^\p{N}/u;
/** The most of a header a cell is read after: its last characters as the prose reads them, or its first label's phrase. */
export const ROLE_MAX = 40;
/** The most lines a header stands on. */
const HEADER_LINES = 3;
/** The most lines a quoted cell runs over. */
const QUOTED_LINES = 4;
/** The most lines between two lines of a table: blank lines, and one line that is none of its rows -- a section's title, a note. */
const GAP_LINES = 3;
/** The most words a header's cell holds where its sheet's mark is one prose writes too. */
const HEADER_WORDS = 5;
/** The most characters of a pair's key, in JSON, YAML or quotes: a label whole is shorter. */
const KEY_MAX = 64;
/**
 * A key that opens a manifest's dependencies, an object of packages' names and their versions -- "dependencies", npm's "overrides", the
 * "resolutions" of Yarn and Bower, Composer's "require", a lock file's "requires", pnpm's "allowedVersions" --: no record's ("tip": "0.15"
 * and "acme/fee": "1.50" are versions, a money word naming a package), where its object is a manifest's (linksOfAManifest).
 */
const DEPENDENCIES = /^(?:[a-z]*dependencies|overrides|resolutions|requires?(?:-dev)?|allowed(?:deprecated)?versions)$/i;
/**
 * Composer's links, "conflict", "replace" and "provide": a manifest's where their object is Composer's, every key of it a package named by
 * its vendor ("acme/fee") (linksOfAManifest); a record's otherwise, words any record writes.
 */
const LINKS = /^(?:conflict|replace|provide)$/i;
/**
 * One link of a manifest's: a package's name (by its vendor, as Composer names each), a version's constraint as manifests write them -- an
 * operator's or a digit's, a tag's, a source's --, then the next link's comma or the object's end.
 */
const A_LINK = (byVendor: boolean) => new RegExp(String.raw`\s*(["'])${byVendor ? '[a-z0-9_.-]+\\/[a-z0-9_.-]+' : '[^"\'\\s:{},]+'}\1\s*:\s*(["'])`
    + String.raw`(?:[\^~<>=!*|@ ,vx.-]*[0-9][^"'\n]*|\*|latest|next|self\.version|dev-[^"'\n]+|(?:file|link|git\+?[a-z]*|github|npm|workspace|https?):[^"'\n]+)\2\s*([,}])`, 'y');
const LINK_BY_VENDOR = A_LINK(true), LINK_BY_NAME = A_LINK(false);
/** A version's digits, a dot between: one link at least writes one, as no record of codes and numbers alone does. */
const A_VERSION = /[0-9]\.[0-9]/;
/** The most characters of a links' object read: past them it is no manifest's, and its pairs are read. */
const LINKS_MOST = 4096;
/**
 * Whether the object at `at` -- after blanks and line breaks -- holds a manifest's links alone, its packages named by their vendors where
 * `byVendor` (A_LINK), one version at least among them (A_VERSION).
 */
function linksOfAManifest(view: string, at: number, byVendor: boolean): boolean {
    const link = byVendor ? LINK_BY_VENDOR : LINK_BY_NAME;
    let p = at;
    while (p < view.length && /\s/u.test(view[p]!)) p++;
    if (view[p] !== '{') return false;
    let versions = 0;
    for (p++; p - at <= LINKS_MOST;) {
        link.lastIndex = p;
        const found = link.exec(view);
        if (found === null) return false;
        if (A_VERSION.test(found[0])) versions++;
        if (found[3] === '}') return versions > 0;
        p = link.lastIndex;
    }
    return false;
}
/** What a line of a place's record holds (table.ts, ofARecord): a place's key, an IBAN, an e-mail address, as bits. */
const PLACE = 1, AN_IBAN = 2, AN_EMAIL = 4;
/** The key of an IBAN's line in a record: its name, an account's or a bank's ("IBAN", "Bank account", "Account (IBAN)", "Bank details", "Pay to"). */
const AN_IBANS_KEY = /\b(?:iban|account|bank|payment|pay)\b/iu;
/** The key of an e-mail's line in a record ("Email", "E-mail address", "Mail", "Contact"). */
const AN_EMAILS_KEY = /\b(?:e-?mail|mail|contact)\b/iu;
/** A letter or a digit: where a single quote is an apostrophe ("Ann's"), no quote's. */
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** What ends a pair's bare value in code: a member's comma, a statement's semicolon, a closing bracket. */
const CODE_MARKS = new Set([',', ';', ')', ']', '}']);
/** The quote that closes each that opens a quoted text: a double or a single quote itself, a typographic one its right. */
const CLOSES = new Map([['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']]);
/** A thousands' comma inside a number: a digit before it, three after it and no fourth ("1,274.50"). */
const THOUSANDS = /^\d,\d{3}(?!\d)/u;
/** What parts a key's words, once written apart. */
const WORDS_APART = /\s+/u;
/** A dot or a hyphen between two words of a pair's key ("customer.dob", "date-of-birth"); none in an abbreviation's ("D.O.B.", "e-mail"). */
const BETWEEN_WORDS = /(?<=[\p{L}\p{N}]{2})[.-](?=[\p{L}\p{N}]{2})/gu;
/** The marks a footnote writes after a sum, one or a run of them: the asterisk, the daggers, the section and paragraph signs, the double bar. */
const FOOTNOTE_MARKS: ReadonlySet<string> = new Set(['*', '\u2020', '\u2021', '\u00a7', '\u00b6', '\u2016']);
/** The superscript digits, a footnote's number written raised. */
const SUPERSCRIPT_DIGITS: ReadonlySet<string> = new Set([0xb9, 0xb2, 0xb3, 0x2070, 0x2074, 0x2075, 0x2076, 0x2077, 0x2078, 0x2079].map((code) => String.fromCharCode(code)));
const isDigit = (ch: string) => ch >= '0' && ch <= '9';
/** Where a key glues a number to a word, or a word to a number ("salary2024"). */
const DIGITS_GLUED = /(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/gu;
/** Where a word glues an acronym to its end ("customerDOB", "PatientZIP"). */
const BEFORE_AN_ACRONYM = /(?<=\p{Ll})(?=\p{Lu}{2,}(?!\p{Ll}))/gu;
/** A date and its time of day after it, as a database's export writes a date of birth ("1972-03-14 00:00:00"): the date kept. */
const A_DATE_AND_ITS_TIME = /^(\d{1,4}([-/.])\d{1,2}\2\d{1,4})[ T]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d{1,9})?)?(?: ?[AaPp]\.?[Mm]\.?)?(?: ?(?:Z|UTC|GMT|[+-]\d{2}(?::?\d{2})?))?$/u;
/** A Markdown cell's emphasis around its words: "**Date of birth**", "*14/03/1972*", "`31926819`". */
const EMPHASIS = /^(\*\*|__|\*|_|`)\S(?:[\s\S]*\S)?\1$/u;
/**
 * A Markdown row behind a reply's or a list item's marks, the marks before its bar ("> | Date of birth | 14/03/1972 |", "- | Date of
 * birth | 14/03/1972 |", "1. | Account number | 31926819 |"): a table inside a list item opens on its marker's line, its header row there.
 */
const MARKED_ROW = /^([ \t]*(?:>[ \t]*)*(?:(?:[-*+]|\d{1,3}[.)])[ \t]+)?)\|.*\|[ \t]*$/u;
/** What opens a line whose Markdown row stands behind marks: a reply's mark, a bullet, an ordered item's number. */
const A_ROWS_MARK = /[>*+\-\d]/u;
/** What ends a bare key short of its colon, beside a quoted text's opening: a mark of JSON's flow, an equals sign. */
const PAIR_STOPS = new Set([':', ',', '{', '}', '[', ']', '=']);
/** A pair's value, bare or quoted, as it opens; and a number whole, its minus, its groups' and its decimals' marks with it ("3,100.50"). */
const VALUE_AT = /^"?([^",}\]\s]*)/u;
const A_NUMBER_WHOLE = /^-?[0-9][0-9.,]*$/u;
/** What ends a list's bare item: the next item's comma, or a mark that opens or closes an object or a list. */
const ITEM_STOPS = new Set([',', '{', '}', '[', ']']);

/** A label a detector reads, in any case; a place's first, so that "Place of birth" heads towns and not dates. */
const LABEL_WORDS = String.raw`(?:(?<place>${PLACE_LABEL})|(?<birth>${BIRTH_LABEL})|${ZIP_LABEL}|${POSTCODE_LABEL}|${STREET_LABEL}`
    + String.raw`|${IDENTIFIER_LABEL}|(?<money>${MONEY_WORD})|${PHONE_LABEL})`;
/** The word of a number a label is written with: "Account number", "Acct no"; glued to it in a header written as one word ("ACCOUNTNUMBER", "PHONENO"). */
const NUMBER_WORD = String.raw`(?:no|nr|numbers?|num|code)`;
const GLUED = String.raw`${NUMBER_WORD}?`;
const LABELS = new RegExp(String.raw`(?<![\p{L}\p{N}])${LABEL_WORDS}${GLUED}(?![\p{L}\p{N}])`, 'giu');
/**
 * A cell that is a label and nothing else, its number's word glued to it or written apart ("Account number"), a colon after it: a key of a
 * sheet of keys and values, which a town's column reads as no town. A sheet's classification counts these (pairsFrom, tableAt), never a
 * key's line's wider key: counted so, a header's line written with a number's dot ("Account no.,Birthday") would be a record's two keys.
 */
const A_LABEL = new RegExp(String.raw`^${LABEL_WORDS}${SPACE}*${GLUED}:?$`, 'iu');
/**
 * A KEY'S LINE'S KEY: a label whole as A_LABEL reads it, or with its number's word and its dot, after a hyphen, or its number sign, or a colon a
 * space parts from it ("Account No.", "Acct #", "Account-No.", "Account No. :"), as the identifiers' own rule reads such a key before a colon.
 * It reads a key's line alone. Each run of spaces stands inside one optional part: a run two parts could share is read back and forth.
 */
const A_KEY = new RegExp(String.raw`^${LABEL_WORDS}(?:(?:${SPACE}|-)*(?:(?:no|nr|num)\.?|numbers?|code))?(?:${SPACE}*#)?(?:${SPACE}*:)?$`, 'iu');
/**
 * What a list or a reply writes before a line: a reply's quote marks, a bullet, a box or an item's number or letter -- "1.", "1)",
 * "(1)", "1.1", "a)", "(a)", "iv." --, and the spaces after them ("> Date of birth", "- Account number", "a) Sort code"): a key's line
 * behind them is a key's line, as the colon's is.
 */
const LEADS = new RegExp(String.raw`^(?:>${SPACE}*)*(?:(?:[-*+•‣⁃∙■▪▸►○●◦→✓✔·–—o]`
    + String.raw`(?:${SPACE}+\[[ xX]?\])?|\(?(?:\d{1,3}(?:\.\d{1,3})*|[A-Za-z]|[ivxIVX]{1,5})[.)]|\d{1,3}(?:\.\d{1,3})+)${SPACE}+)?`, 'u');
/** An aside a header writes under its label, on a line of its own: "Monthly salary" over "(GBP)". */
const AN_ASIDE = /^[([{].*[)\]}]$/su;
/** A place's label, wherever it stands in a column's name: under it a header's next line adds no town. */
const PLACE_WORD = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${PLACE_LABEL})(?![\p{L}\p{N}])`, 'iu');
/** A capital letter: a town written as a name. */
const CAPITAL = /\p{Lu}/u;
/** A space inside a cell's text: a fixed width's cell that holds its own words. */
const WITHIN = /\s/u;
/** Where a header writes two words as one: a lowercase letter, then a capital that opens a word ("accountNumber"; "DoB" stays). */
const GLUED_WORDS = /(?<=\p{Ll})(?=\p{Lu}\p{Ll})|_+/gu;
/** A word of a header, or one mark. */
const TOKEN = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.#-]*|\S/gu;
/** A mark that opens an aside: a colon, a bracket, a comma, a semicolon, a slash, a bar, an asterisk, a dash. */
const ASIDE = /^[:;,()[\]{}/|*\u2013\u2014-]$/u;
/** A word written as a participle: "copied", "verified", "including". */
const PARTICIPLE = /^\p{L}{2,}(?:ed|ing)$/u;
/** What an aside after a money word names where it names the sum's currency or its rate: "(£)", "(GBP)", ", USD", "(pcm)". */
const ITS_CURRENCY = new RegExp(String.raw`^(?:${CURRENCY}|pcm|pw|pa|p\.a\.)`, 'u');

/**
 * A word as the lists of words read it: lowercase, its dots after it gone ("No." is "no"), trimmed by a loop -- the pattern /\.+$/ reads a
 * run of dots inside a word from each of them, its square.
 */
const asListed = (word: string) => {
    let end = word.length;
    while (end > 0 && word[end - 1] === '.') end--;
    return word.slice(0, end).toLowerCase();
};

/** A header's words written apart where it glues two ("accountNumber", "date_of_birth"), so a label reads in it. */
const asWords = (header: string) => header.replace(GLUED_WORDS, ' ');

/** A header as the prose reads a label before its value: its last ROLE_MAX characters, from a word's start where one stands there. */
function asRead(header: string): string {
    if (header.length <= ROLE_MAX) return header;
    const tail = header.slice(header.length - ROLE_MAX);
    const word = /\s(?=\S)/u.exec(tail);
    return word === null ? tail : tail.slice(word.index + 1);
}

/**
 * A header's first label with the words its phrase goes on with: to the first mark of an aside or function word, and after a date of birth's
 * label to a participle a function word or the header's end follows; none past ROLE_MAX characters. A money word's phrase is the word alone where
 * an aside names its currency or a mark ends the header ("Amount (£)", "Amount*"), none where it names more ("Total (items)": roleOf reads its money).
 */
function phraseOf(header: string, first: RegExpExecArray): string | null {
    TOKEN.lastIndex = first.index + first[0].length;
    if (first.groups?.money !== undefined) {
        const aside = TOKEN.exec(header);
        if (aside === null || !ASIDE.test(aside[0])) return null;
        const next = TOKEN.exec(header);
        if (next !== null && !ITS_CURRENCY.test(next[0])) return null;
        return header.slice(first.index, aside.index).trimEnd();
    }
    let end = header.length;
    for (let token = TOKEN.exec(header); token !== null; token = TOKEN.exec(header)) {
        if (ASIDE.test(token[0]) || FUNCTION_WORDS.has(asListed(token[0]))) {
            end = token.index;
            break;
        }
        if (first.groups?.birth === undefined || !PARTICIPLE.test(token[0].toLowerCase())) continue;
        const next = TOKEN.exec(header);
        if (next === null || FUNCTION_WORDS.has(asListed(next[0]))) {
            end = token.index;
            break;
        }
        TOKEN.lastIndex = next.index;
    }
    const phrase = header.slice(first.index, end).trimEnd();
    return phrase.length > ROLE_MAX ? null : phrase;
}

/**
 * What a header names, read once: the texts its cells are read after, whether its last label names nothing but a place, and whether it names
 * money, read on the whole header -- a money word before its last ROLE_MAX characters names it too --; null where it names no label.
 */
export function roleOf(written: string): Role | null {
    const header = asWords(written);
    const labels: RegExpExecArray[] = [];
    LABELS.lastIndex = 0;
    for (let m = LABELS.exec(header); m !== null; m = LABELS.exec(header)) labels.push(m);
    if (labels.length === 0) return null;
    const read: string[] = [];
    const tail = asRead(header);
    if (labels.some((m) => m.index >= header.length - tail.length)) read.push(tail);
    const phrase = phraseOf(header, labels[0]!);
    if (phrase !== null && !read.includes(phrase)) read.push(phrase);
    const last = labels.at(-1)!.groups?.place;
    const money = namesMoney(header);
    if (read.length === 0) return money ? MONEY_ALONE : null;
    return { labels: read, place: last !== undefined && namesOnlyAPlace(last), money };
}

/** Whether a cell is a label and nothing else, its words written apart: a sheet's key, as its classification counts it. */
export const isALabel = (cell: string) => A_LABEL.test(asWords(cell));
/** Whether a key's line's key is a label whole, its words written apart (A_KEY): the key's line's reading. */
const isAKey = (cell: string) => A_KEY.test(asWords(cell));
/**
 * What a key read whole names: its role read as a header's is (roleOf), without the column name's filter (asAName), which reads a column's
 * name, never a key the label's own pattern took whole ("ZIP+4", its digit no name's, names "94110-1234" as "ZIP+4:" does); null where the
 * key is no label whole.
 */
const roleOfAKey = (key: string): Role | null => (isAKey(key) ? roleOf(key.replace(/:$/, '')) : null);

/**
 * THE PERMISSION, its first half: in a sheet whose mark prose writes too, a header is a line of names -- each of HEADER_WORDS words at most, no
 * digit, question, exclamation, label with its value after a colon or clause's mark at its end, its brackets closed --, and so is a header over
 * several lines or apart from its rows, in every mark: a clause is longer than a column's name (its second half is index.ts's).
 */
export function asAName(name: string): boolean {
    return !isAClause(name) && !/[?!\p{N}]|:\s/u.test(name);
}

/**
 * Whether a header's cell is a sentence's clause, which no sheet's header writes: more than HEADER_WORDS words; a clause's mark at its end
 * ("hi there,", a tab, "the invoice from coldharbour aviation," is a sentence a tab parts); a bracket it does not close ("function
 * NFA(inState", "outState) {" are code a comma cuts).
 */
function isAClause(name: string): boolean {
    if ((name.match(/\S+/gu)?.length ?? 0) > HEADER_WORDS || /[,;]$/u.test(name)) return true;
    let depth = 0;
    for (const ch of name) {
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if ((ch === ')' || ch === ']' || ch === '}') && --depth < 0) return true;
    }
    return depth !== 0;
}

/** The cells of a line between `from` and `to`, split at its tabs or its pipes, each trimmed of the separators around it. */
function cellsOfLine(text: string, from: number, to: number, pipes: boolean): Cell[] {
    const cells: Cell[] = [];
    let lo = from, hi = to;
    if (pipes) {
        // A Markdown row's outer pipes bound it, and stand in no cell.
        while (lo < hi && isSpace(text[lo]!)) lo++;
        while (hi > lo && isSpace(text[hi - 1]!)) hi--;
        lo++;
        hi--;
    }
    let at = lo;
    for (let i = lo; i <= hi; i++) {
        if (i === hi || text[i] === (pipes ? '|' : '\t')) {
            let s = at, e = i;
            while (s < e && isSpace(text[s]!)) s++;
            while (e > s && isSpace(text[e - 1]!)) e--;
            cells.push({ start: s, end: e });
            at = i + 1;
        }
    }
    return cells;
}

/** Every body cell of every sheet in the text under a column whose header names a label, with its role, and the headers. */
export function headedCells(text: string): Tables {
    const view = readDigits(text);
    const lines: Line[] = [];
    const add = (start: number, end: number) => {
        const line = view.slice(start, end);
        const pipe = PIPE_ROW.test(line);
        lines.push({ start, end, pipe, tab: line.includes('\t'), separator: pipe && SEPARATOR_ROW.test(line), blank: BLANK.test(line) });
    };
    let at = 0;
    for (const m of view.matchAll(LINES)) {
        add(at, m.index);
        at = m.index + m[0].length;
    }
    add(at, view.length);
    const n = lines.length;
    // The first line at or after each that is no Markdown separator line, read back to front once: a header refused after the separator
    // lines under it never has them read again from the line after it.
    const unseparated = new Int32Array(n + 1);
    unseparated[n] = n;
    for (let k = n - 1; k >= 0; k--) unseparated[k] = lines[k]!.separator ? unseparated[k + 1]! : k;
    /** The line an offset stands on, found by halves. */
    const lineOf = (p: number) => {
        let lo = 0, hi = n - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (lines[mid]!.start <= p) lo = mid;
            else hi = mid - 1;
        }
        return lo;
    };
    // For each offset inside a quoted cell, the quote that closes it: the first one at or after it that no quote follows -- two
    // quotes are one quote of the cell's, as RFC 4180 writes them --, read back to front once; -1 where none stands.
    let closes: Int32Array | null = null;
    const closingAt = (p: number) => {
        if (closes === null) {
            closes = new Int32Array(view.length + 2).fill(-1);
            for (let q = view.length - 1; q >= 0; q--) closes[q] = view[q] !== '"' ? closes[q + 1]! : view[q + 1] === '"' ? closes[q + 2]! : q;
        }
        return closes[p]!;
    };
    // For each offset, the first tab at or after it, read back to front once; the text's length where none stands.
    let tabs: Int32Array | null = null;
    const tabAt = (p: number) => {
        if (tabs === null) {
            tabs = new Int32Array(view.length + 1).fill(view.length);
            for (let q = view.length - 1; q >= 0; q--) tabs[q] = view[q] === '\t' ? q : tabs[q + 1]!;
        }
        return tabs[p]!;
    };
    /**
     * A row parted by a mark from line k: each cell trimmed of its spaces; a cell a quote opens ends at the quote that closes
     * it, where its mark or the line's end follows that quote, over QUOTED_LINES lines at most. A quote other text follows
     * closes no cell, and one past QUOTED_LINES none: the cell is written as it stands, its quotes its own.
     */
    const marked = (k: number, mark: string): Row => {
        const blankAt = (p: number) => view[p] !== mark && isSpace(view[p]!);
        const cells: Cell[] = [];
        let line = k;
        let from = lines[k]!.start;
        for (;;) {
            const end = lines[line]!.end;
            let s = from;
            while (s < end && blankAt(s)) s++;
            if (s < end && view[s] === '"') {
                const c = closingAt(s + 1);
                const at = c < 0 ? -1 : lineOf(c);
                if (c >= 0 && at < k + QUOTED_LINES) {
                    const lineEnd = lines[at]!.end;
                    let p = c + 1;
                    while (p < lineEnd && blankAt(p)) p++;
                    // A cell that opens with a quoted word is no quoted cell: '"Bob" Smith', a tab, a nickname, read to the first quote a
                    // mark follows, would swallow the rows under it. Nor, in a tab's sheet, one that would hold a tab: a spreadsheet quotes a
                    // cell for its breaks and its quotes, and a ditto mark or a quote never closed would run to a later row's.
                    if ((p === lineEnd || view[p] === mark) && (mark !== '\t' || tabAt(s + 1) >= c)) {
                        cells.push({ start: s + 1, end: c });
                        line = at;
                        if (p === lineEnd) return { cells, last: line };
                        from = p + 1;
                        continue;
                    }
                }
            }
            let e = s;
            while (e < end && view[e] !== mark) e++;
            let t = e;
            while (t > s && isSpace(view[t - 1]!)) t--;
            cells.push({ start: s, end: t });
            if (e === end) return { cells, last: line };
            from = e + 1;
        }
    };
    /** A fixed-width row: the line's cells between its gaps. */
    const spaced = (k: number): Row => {
        const { start, end } = lines[k]!;
        const line = view.slice(start, end);
        const cells: Cell[] = [];
        const push = (s: number, e: number) => {
            while (s < e && isSpace(line[s]!)) s++;
            while (e > s && isSpace(line[e - 1]!)) e--;
            if (e > s) cells.push({ start: start + s, end: start + e });
        };
        let from = 0;
        for (const m of line.matchAll(GAP)) {
            push(from, m.index);
            from = m.index + m[0].length;
        }
        push(from, line.length);
        return { cells, last: k };
    };
    // A line's row, read once for each kind it is read as: a line refused as one table's row is read again as another's head.
    const read = new Map<Kind, Map<number, Row>>();
    const rowOf = (k: number, kind: Kind): Row => {
        let rows = read.get(kind);
        if (rows === undefined) read.set(kind, rows = new Map());
        let row = rows.get(k);
        if (row === undefined) {
            row = kind === 'pipe' ? { cells: cellsOfLine(view, lines[k]!.start, lines[k]!.end, true), last: k }
                : kind === 'space' ? spaced(k) : marked(k, MARK[kind]);
            rows.set(k, row);
        }
        return row;
    };
    const textOf = (c: Cell | undefined) => (c === undefined ? '' : view.slice(c.start, c.end));
    /** A column's name, its cells one under the other: their texts joined by a space, a line break inside one a space too. */
    const nameOf = (column: readonly Cell[]) => column.map((c) => textOf(c).replace(BREAKS, ' ').trim()).filter((t) => t !== '').join(' ')
        // A header's own colon, "City:", is the label's, which the cell's reading writes after it.
        .replace(/:$/, '');
    const roleIn = (kind: Kind) => (name: string): Role | null => (ofProse(kind) && !asAName(name) ? null : roleOf(name));
    const holdsADigit = (row: Row) => row.cells.some((c) => DIGIT.test(textOf(c)));

    /** A fixed-width column's reach on its line: from the least of its cells' starts to the most of their ends. */
    type Reach = { readonly from: number; readonly to: number };
    const reachOf = (column: readonly Cell[]): Reach => {
        let from = Infinity, to = -Infinity;
        for (const c of column) {
            const at = lines[lineOf(c.start)]!.start;
            from = Math.min(from, c.start - at);
            to = Math.max(to, c.end - at);
        }
        return { from, to };
    };
    /** A fixed-width line's cells under the columns they overlap, each under one column and no column under two; null where a cell stands under none or two, or two under one. */
    const aligned = (k: number, reaches: readonly Reach[]): Row | null => {
        const row = rowOf(k, 'space');
        const at = lines[k]!.start;
        const cells: Array<Cell | undefined> = new Array(reaches.length);
        // A line every cell of which is one word is a text its spaces space out: two of its cells under one column are no row's ("took"
        // under "City", its spaces doubled). A row whose cells hold their own spaces is a sheet's, and two of its cells under one column one
        // cell, a payment's code and its payee ("DD  BRITISH GAS").
        const words = row.cells.every((c) => c === undefined || !WITHIN.test(textOf(c)));
        // One sweep: the cells and the columns both stand in the line's order, so each column is passed once.
        let j = 0;
        for (const c of row.cells) {
            if (c === undefined) continue;
            const from = c.start - at, to = c.end - at;
            while (j < reaches.length && reaches[j]!.to <= from) j++;
            if (j === reaches.length || reaches[j]!.from >= to || (j + 1 < reaches.length && reaches[j + 1]!.from < to)) return null;
            const before = cells[j];
            if (before !== undefined && words) return null;
            cells[j] = before === undefined ? c : { start: before.start, end: c.end };
        }
        return { cells, last: k };
    };

    /**
     * A fixed-width line whose cells stand apart by gaps, not under its header's cells, read in their order: a text that parts each cell from
     * the next by a run of spaces, whatever its column's place, writes a sheet so. A row of fewer cells, two at least, leaves columns empty
     * that its order does not name: each cell stands under one of the columns from its own on, as many past it as the row leaves (slack).
     */
    const inOrder = (k: number, count: number): Row | null => {
        const row = rowOf(k, 'space');
        if (row.cells.length === count) return row;
        return row.cells.length >= 2 && row.cells.length < count ? { ...row, slack: count - row.cells.length } : null;
    };
    /**
     * The row of a table at line k: a line of its kind, of its count of cells where its mark is prose's; under its columns where its cells are a
     * fixed width's, or in their order where no column stands over them; else null.
     */
    const rowAt = (k: number, kind: Kind, count: number, reaches: readonly Reach[]): Row | null => {
        const line = lines[k]!;
        // A line of tabs alone is a tab sheet's empty row, as a spreadsheet's copy writes one between its groups, and no blank line: a
        // register's empty row would end its sheet, every value under it in clear.
        if (kind === 'tab') return line.tab ? rowOf(k, kind) : null;
        if (line.blank) return null;
        if (kind === 'pipe') return line.pipe ? rowOf(k, kind) : null;
        // A line that holds a tab, or stands between pipes, is a tab table's or a Markdown one's, never a row of another mark.
        if (line.tab || line.pipe) return null;
        if (kind === 'space') {
            // A fixed width's row holds two cells or more: one alone under a column is a wrapped value or a note, a gap's line, whose
            // label the line above names ("Account number" over "31926819").
            const row = aligned(k, reaches) ?? inOrder(k, count);
            return row !== null && row.cells.filter((c) => c !== undefined).length >= 2 ? row : null;
        }
        // A row holds its header's count of cells, and any past it empty: a bank's export ends each row with marks its header does not
        // write. In a sheet of two columns a line its first cell alone fills is a list's item, its mark the list's (an import's names, one a
        // line, under a comment of one comma that names a "city"); in a wider one it is a spreadsheet's row of empty cells ("Warehouse,,").
        const row = rowOf(k, kind);
        const empty = (c: Cell | undefined) => c === undefined || c.end === c.start;
        const fits = row.cells.length === count || (row.cells.length > count && row.cells.slice(count).every(empty));
        return fits && (count > 2 || !row.cells.slice(1).every(empty)) ? row : null;
    };
    /** Whether a line holds a sheet's mark of this kind: one a header's own row between it and its first row does not hold. */
    const holdsItsMark = (k: number, kind: Kind) => (kind === 'tab' ? lines[k]!.tab : kind === 'pipe' ? lines[k]!.pipe : rowOf(k, kind).cells.length > 1);
    /**
     * The cells a row under these columns holds: a fixed width's read in its header's order, none where no header cell holds words of its own
     * -- a line every cell of which is one word may be a text its spaces space out.
     */
    const countOf = (columns: ReadonlyArray<readonly Cell[]>, kind: Kind) =>
        (kind !== 'space' || columns.some((column) => column.some((c) => WITHIN.test(textOf(c)))) ? columns.length : 0);
    /** Whether a row names a label in one of its cells, as a header would: a line after a gap that does heads another table. */
    const namesALabel = (row: Row, kind: Kind) => row.cells.some((c) => c !== undefined && roleIn(kind)(nameOf([c])) !== null);
    /**
     * Where a table's lines go on after line k -- its header's last line, or a row's where `afterRow` --, or -1: past a Markdown table's
     * separator lines and, where its header is `apart`, a line of names, past GAP_LINES lines at most -- blank but one between rows, and before
     * its first row its own rows too, which hold none of its marks: a title, a note, a field's number -- to a row that names no label.
     */
    const goesOnAt = (k: number, kind: Kind, count: number, reaches: readonly Reach[], apart: boolean, afterRow: boolean, rhythm = false): number => {
        let at = kind === 'pipe' ? unseparated[k]! : k;
        if (at < n && rowAt(at, kind, count, reaches) !== null) return at;
        if (!apart) return -1;
        let other = 0;
        for (let gap = 0; gap < GAP_LINES && at < n; gap++, at++) {
            if (!lines[at]!.blank && (afterRow || holdsItsMark(at, kind)) && ++other > 1) return -1;
            const next = at + 1;
            if (next >= n) return -1;
            const row = rowAt(next, kind, count, reaches);
            if (row === null) continue;
            // Past a gap, a line a tab only indents is a paragraph's, no row: a manual's options under a cell that names a "location" are
            // no towns.
            if (namesALabel(row, kind) || row.cells[0] === undefined || row.cells[0].end === row.cells[0].start) return -1;
            if (!afterRow) return next;
            // Between its rows, past a gap, a line of no digit over a row of its count is another sheet's header; a sheet goes on past a
            // section's title, and past blank lines alone where it keeps the rhythm its first row set, a blank line after its header, or where
            // another row of its count follows: a footer is one line ("Printed by Cy Dee, 04/11/2025" under a blank line).
            const another = row.last + 1 < n && rowAt(row.last + 1, kind, count, reaches) !== null;
            if (!holdsADigit(row) && another) return -1;
            return other > 0 || rhythm || another ? next : -1;
        }
        return -1;
    };

    /** Whether a header's word under a place's column is a town: written as a name, or in lower case as a cell holds one (tableLabels.ts, placeInACell); a phrase that opens with a function word is none ("of residence", "Of Birth"). */
    const isATown = (text: string) => (CAPITAL.test(text) && !FUNCTION_WORDS.has(asListed(text.split(/\s+/u)[0]!))) || placeInACell(text);
    /**
     * A header's columns as its lines under the first, from the offsets `under`, leave them; null where a line is a row's. A line adds to a
     * named column an aside, which completes its name ("Monthly salary" over "(GBP)", "Total" over "(items)"); a town under a place's column
     * makes the line a row's ("Town" over "Bath"); any other word qualifies it, kept out of the name that reads its values ("Amount" over "GBP").
     */
    const qualified = (columns: ReadonlyArray<readonly Cell[]>, under: readonly number[], kind: Kind): Cell[][] | null => {
        const out: Cell[][] = [];
        for (const column of columns) {
            let kept: Cell[] = [...column];
            for (let t = 0; t < under.length; t++) {
                const at = under[t]!, until = under[t + 1] ?? Infinity;
                const above = kept.filter((c) => c.start < at);
                if (above.length === 0 || roleIn(kind)(nameOf(above)) === null) continue;
                const added = kept.filter((c) => c.start >= at && c.start < until);
                const text = nameOf(added);
                if (text === '' || AN_ASIDE.test(text)) continue;
                if (PLACE_WORD.test(nameOf(above)) && isATown(text)) return null;
                kept = kept.filter((c) => !added.includes(c));
            }
            out.push(kept);
        }
        return out;
    };
    /** A header and its columns: the rows it stands on, one under the other, and each column's cells. */
    type Head = { readonly last: number; readonly columns: ReadonlyArray<readonly Cell[]>; readonly roles: ReadonlyArray<Role | null>; readonly first: number; readonly apart: boolean };
    /**
     * The header at line i of a table of `kind`: its first line, or that line with up to HEADER_LINES - 1 lines under it of no digit, where
     * together they name a label the first does not. Two lines' columns are their cells one under the other ("Name", a tab, "Date of" over a
     * tab, "birth"), or a line's last cell and the next one's first where a cell breaks; a fixed width's by the cells they overlap.
     */
    const headAt = (i: number, kind: Kind): Head | null => {
        const rows: Row[] = [rowOf(i, kind)];
        // Where each line under the first starts.
        const under: number[] = [];
        let best: Head | null = null;
        let most = -1;
        for (let d = 1; d <= HEADER_LINES; d++) {
            if (d > 1) {
                const k = rows[d - 2]!.last + 1;
                if (k >= n || lines[k]!.blank || (kind === 'pipe' && (!lines[k]!.pipe || lines[k]!.separator))
                    || (ofProse(kind) && (lines[k]!.tab || lines[k]!.pipe))) break;
                const row = rowOf(k, kind);
                if (holdsADigit(row)) break;
                rows.push(row);
                under.push(lines[k]!.start);
            }
            const last = rows[d - 1]!.last;
            let columns: Cell[][] | null;
            let reaches: Reach[] = [];
            if (kind === 'space') {
                columns = rows[0]!.cells.map((c) => [c!]);
                let fits = true;
                for (const row of rows.slice(1)) {
                    const under = aligned(row.last, columns.map(reachOf));
                    if (under === null) {
                        fits = false;
                        break;
                    }
                    under.cells.forEach((c, j) => { if (c !== undefined) columns![j]!.push(c); });
                }
                if (!fits) break;
                reaches = columns.map(reachOf);
            } else {
                // The rows' count, the first row's past a gap, decides how the header's lines make its columns.
                const guess = ofProse(kind) ? firstMarked(last + 1, kind) : goesOnAt(last + 1, kind, 0, [], true, false);
                columns = composed(rows, guess < 0 ? rows[0]!.cells.length : rowOf(guess, kind).cells.length);
                if (columns === null) continue;
            }
            // A line under the first adds no town to a place's column: a value under a named column is a row's, and its line no header's
            // ("Town" over "Bath", a contact's "text" under "Contact by").
            const kept = qualified(columns, under, kind);
            if (kept === null) break;
            columns = kept;
            // THE PERMISSION, its first half, of a header's lines: where the mark is one prose writes, its one line holds two names at least,
            // no clause and no value -- a cell that holds a digit among its words names no column ("Salary 2025"), one that opens with a digit
            // or holds digits and no word is a row's ("13JUN26") --, and over several lines or apart from its rows every cell is a name, in
            // every mark: a sentence's line with a tab would join the line under it. A tab's or a Markdown header is one on its one line.
            const names = columns.map(nameOf).filter((name) => name !== '');
            const ofNames = names.length >= 2 && names.every(asAName);
            const aValue = (name: string) => OPENS_WITH_A_DIGIT.test(name) || (DIGIT.test(name) && !LETTER.test(name));
            const aLine = names.filter(asAName).length >= 2 && !names.some((name) => isAClause(name) || aValue(name));
            if (d === 1 ? ofProse(kind) && !aLine : !ofNames) {
                if (d === 1) return null;
                continue;
            }
            const first = goesOnAt(last + 1, kind, countOf(columns, kind), reaches, ofNames, false);
            const roles = columns.map((column) => roleIn(kind)(nameOf(column)));
            const named = roles.filter((r) => r !== null).length;
            if (named > most) {
                most = named;
                best = { last, columns, roles, first, apart: ofNames };
            }
        }
        return best;
    };
    /** The first line after k that a sheet of a prose mark goes on at, past a gap: a row of two cells or more. */
    const firstMarked = (k: number, kind: Kind): number => {
        let other = 0;
        for (let at = k, gap = 0; at < n && gap <= GAP_LINES; at++, gap++) {
            if (!lines[at]!.blank) {
                const row = rowOf(at, kind);
                if (!lines[at]!.tab && !lines[at]!.pipe && row.cells.length >= 2) return at;
                if (++other > 1) return -1;
            }
        }
        return -1;
    };
    /** A header's columns from its rows: one under the other where each holds `count` cells; a break inside a cell where they hold `count` and one more for each break. */
    const composed = (rows: readonly Row[], count: number): Cell[][] | null => {
        if (rows.length === 1) return rows[0]!.cells.map((c) => (c === undefined ? [] : [c]));
        if (rows.every((r) => r.cells.length === count)) return Array.from({ length: count }, (_, j) => rows.flatMap((r) => (r.cells[j] === undefined ? [] : [r.cells[j]!])));
        if (rows.reduce((sum, r) => sum + r.cells.length, 0) - (rows.length - 1) !== count) return null;
        const columns: Cell[][] = [];
        rows.forEach((r, k) => r.cells.forEach((c, j) => {
            if (k > 0 && j === 0) columns.at(-1)!.push(c!);
            else columns.push(c === undefined ? [] : [c]);
        }));
        return columns;
    };

    const out: HeadedCell[] = [];
    const free: HeadedCell[] = [];
    const headers: Header[] = [];
    const keyOf = (k: number, kind: Kind) => roleIn(kind)(nameOf([rowOf(k, kind).cells[0]!]));
    // The lines of each sheet of keys and values, by the index of its mark in PROSE_MARKS, -1 elsewhere: each line is read as a
    // key and its value once, after the sheets (keyAndValue).
    const keyed = new Int8Array(n).fill(-1);
    /** Whether a key's value names a label as a column's name does: its line a header's of two columns, no key's ("City,Phone"). */
    const aColumnsName = (value: string) => asAName(value) && roleOf(value) !== null;
    /** Where a Markdown row stands on line k: its bar, past a reply's or a list item's marks if any ("> | Date of birth | 14/03/1972 |", "- | …"); -1 where none. */
    const rowStart = (k: number): number => {
        const line = lines[k]!;
        if (line.pipe) return line.start;
        let p = line.start;
        while (p < line.end && isSpace(view[p]!)) p++;
        if (p === line.end || !A_ROWS_MARK.test(view[p]!)) return -1;
        const marked = MARKED_ROW.exec(view.slice(line.start, line.end));
        return marked === null ? -1 : line.start + marked[1]!.length;
    };
    /** Whether line k is a Markdown table's separator line, behind a reply's or a list item's marks too. */
    const separatorAt = (k: number): boolean => {
        const at = rowStart(k);
        return at >= 0 && (at === lines[k]!.start ? lines[k]!.separator : SEPARATOR_ROW.test(view.slice(at, lines[k]!.end)));
    };
    /** A Markdown cell without the emphasis around its words ("**Date of birth**", "*14/03/1972*"). */
    const unemphasised = (cell: Cell): Cell => {
        const marks = EMPHASIS.exec(textOf(cell));
        return marks === null ? cell : { start: cell.start + marks[1]!.length, end: cell.end - marks[1]!.length };
    };
    /**
     * A key's value without the time of day after its date, as a database's export writes a date of birth ("1972-03-14 00:00:00"): read
     * whole, the time's digits under no span would refuse the date the colon reads.
     */
    const withoutItsTime = (cell: Cell): Cell => {
        const date = A_DATE_AND_ITS_TIME.exec(textOf(cell));
        return date === null ? cell : { start: cell.start, end: cell.start + date[1]!.length };
    };
    /**
     * A cell's value: a date's time none of it, nor a footnote's mark after it, spaces apart at most -- asterisks or daggers, a section's or a
     * paragraph's sign, superscript digits, a bracketed number ("27029*", "55911 [1]").
     */
    const valueOf = (cell: Cell): Cell => {
        const value = withoutItsTime(cell);
        let end = value.end;
        if (view[end - 1] === ']') {
            let p = end - 2;
            while (p > value.start && end - 2 - p < 3 && isDigit(view[p]!)) p--;
            if (view[p] !== '[') return value;
            end = p;
        } else {
            const marks = FOOTNOTE_MARKS.has(view[end - 1]!) ? FOOTNOTE_MARKS : SUPERSCRIPT_DIGITS.has(view[end - 1]!) ? SUPERSCRIPT_DIGITS : null;
            if (marks === null) return value;
            while (end > value.start && marks.has(view[end - 1]!)) end--;
        }
        while (end > value.start && isSpace(view[end - 1]!)) end--;
        return end > value.start ? { start: value.start, end } : value;
    };
    /**
     * The role of a Markdown row's or a tab's line's key, read as a key's line's is, but a place's: there a town's name and a column's name
     * are one form, a table's first row as often as a key's line ("| City | Leeds |", "| Country | Currency |"), and the model reads the town.
     */
    const roleInATable = (key: string, value: string): Role | null => {
        const label = A_KEY.exec(asWords(key));
        return label === null || label.groups?.place !== undefined || aColumnsName(value) ? null : roleOfAKey(key);
    };
    // A run of one-line rows of two cells, for each mark: where it ends and how many of its first cells name a label, from each of its
    // lines, measured once back to front, so that a run whose first line is no sheet of keys, nor a header, is not read again from each line.
    const pairs = new Map<Kind, { readonly end: Int32Array; readonly keys: Int32Array; readonly labels: Int32Array }>();
    /**
     * What a line holds of A PLACE'S RECORD, by a prose mark: a place's key whole (PLACE), an IBAN keyed by its name (AN_IBAN), an
     * e-mail address keyed by its name (AN_EMAIL), each value whole as its own detector reads it; 0 where none -- the line one row of
     * two cells. Read once a line and a mark.
     */
    const recordLines = new Map<Kind, Int8Array>();
    const ofARecord = (k: number, kind: Kind): number => {
        let held = recordLines.get(kind);
        if (held === undefined) recordLines.set(kind, held = new Int8Array(n).fill(-1));
        if (held[k]! < 0) {
            const row = rowOf(k, kind);
            let what = 0;
            if (!lines[k]!.blank && !lines[k]!.tab && !lines[k]!.pipe && row.last === k && row.cells.length === 2) {
                const [key, value] = row.cells.map(textOf) as [string, string];
                const whole = (read: (text: string) => readonly Cell[]) => read(value).some((s) => s.start === 0 && s.end === value.length);
                if (A_KEY.exec(asWords(key))?.groups?.place !== undefined) what = PLACE;
                else if (AN_IBANS_KEY.test(key) && whole(detectIbans)) what = AN_IBAN;
                else if (AN_EMAILS_KEY.test(key) && whole(detectEmails)) what = AN_EMAIL;
            }
            held[k] = what;
        }
        return held[k]!;
    };
    /**
     * A PLACE'S RECORD at line t: a place's key whole over an IBAN's and an e-mail address's lines, in either order, each keyed by its name and
     * its value whole as its own detector reads it -- a person's record, no sheet of two columns, whose keys "IBAN" and "Email" a sheet would
     * read as towns. Its three lines alone, by their keys and their values both: each guard alone keeps a sheet a record's line follows.
     */
    const aPlacesRecord = (t: number, kind: Kind): boolean => t + 2 < n && ofARecord(t, kind) === PLACE
        && (ofARecord(t + 1, kind) | ofARecord(t + 2, kind)) === (AN_IBAN | AN_EMAIL);
    const pairsFrom = (i: number, kind: Kind) => {
        let run = pairs.get(kind);
        if (run === undefined) pairs.set(kind, run = { end: new Int32Array(n).fill(-1), keys: new Int32Array(n), labels: new Int32Array(n) });
        if (run.end[i]! < 0) {
            const starts: number[] = [];
            let k = i;
            for (; k < n; k++) {
                const line = lines[k]!;
                const row = rowOf(k, kind);
                if (line.blank || line.tab || line.pipe || row.cells.length !== 2 || row.last !== k) break;
                starts.push(k);
            }
            let keys = 0, labels = 0;
            for (let s = starts.length - 1; s >= 0; s--) {
                if (keyOf(starts[s]!, kind) !== null) keys++;
                if (isALabel(nameOf([rowOf(starts[s]!, kind).cells[0]!]))) labels++;
                run.end[starts[s]!] = k;
                run.keys[starts[s]!] = keys;
                run.labels[starts[s]!] = labels;
            }
            if (starts.length === 0) run.end[i] = i;
        }
        return { end: run.end[i]!, keys: run.keys[i]!, labels: run.labels[i]! };
    };
    /**
     * A sheet of keys and values: one-line rows of two cells by a prose mark, two at least, the first naming a label most of the time, or two
     * of them labels and nothing else; each value read after its key (keyAndValue). A record names most of its fields by no label ("Job
     * title"). A run whose first line's value names a label is a sheet of two columns, but where two keys are labels ("Status,Paid" first).
     */
    const keysAt = (i: number, kind: Kind): number | null => {
        if (kind === 'space') return null;
        const { end, keys, labels } = pairsFrom(i, kind);
        if (end - i < 2 || (labels < 2 && (2 * keys <= end - i || roleIn(kind)(nameOf([rowOf(i, kind).cells[1]!])) !== null))) return null;
        keyed.fill(PROSE_MARKS.indexOf(kind as (typeof PROSE_MARKS)[number]), i, end);
        return end;
    };
    /**
     * A line read as "<key>: <value>" is: a sheet of keys and values' line (roleOfAKey); any other whose first cell by a prose mark is a label
     * whole (isAKey), its value the rest; a Markdown row of two cells, or a line a tab holds after its key, a place's key the model's there
     * (roleInATable). A value that names a label is a header's cell, no key's ("City,Phone"); a value is read only whole (index.ts).
     */
    const keyAndValue = (k: number): HeadedCell | null => {
        const line = lines[k]!;
        let role: Role | null = null;
        let value: Cell | undefined;
        if (keyed[k]! >= 0) {
            const kind = PROSE_MARKS[keyed[k]!]!;
            value = rowOf(k, kind).cells[1]!;
            role = roleOfAKey(nameOf([rowOf(k, kind).cells[0]!])) ?? keyOf(k, kind);
        } else if (!line.blank && rowStart(k) >= 0) {
            // A Markdown row of two cells, a border on each side, its first a key whole: a key's line, its value the second cell -- in a
            // reply, on a list item's line, its cells' emphasis none of their words, and a table's header row, where a table of keys and values
            // puts its first pair. A header row of column names reads what the colon reads ("| Account | 2023-24 |" an account), nothing where
            // its key is no label whole, its value names a label or its key is a place's. A separator line is none, a wider row its table's.
            const at = rowStart(k);
            const cells = at === line.start ? rowOf(k, 'pipe').cells : cellsOfLine(view, at, line.end, true);
            if (!separatorAt(k) && cells.length === 2) {
                value = unemphasised(cells[1]!);
                role = roleInATable(textOf(unemphasised(cells[0]!)), textOf(value));
            }
        } else if (!line.blank) {
            for (const kind of PROSE_MARKS) {
                const row = rowOf(k, kind);
                // A mark that opens the line is its border, its first cell empty ("| Date of birth | 02/11/1988"); a list's or a
                // reply's marks before the key are none of its words.
                const at = row.cells.length > 2 && row.cells[0]!.end === row.cells[0]!.start ? 1 : 0;
                if (row.last !== k || row.cells.length < at + 2) continue;
                // A tab stands after the key, by its mark or in its value ("Date of birth;<tab>14/03/1972", "Amount,GBP<tab>980.00"), never in
                // the key's cell: a line whose only mark is a tab, or whose tab parts its key, is a tab sheet's.
                if (line.tab && textOf(row.cells[at]).includes('\t')) continue;
                const key = textOf(row.cells[at]).replace(LEADS, '');
                if (!isAKey(key)) continue;
                let last = row.cells.length - 1;
                while (last > at + 1 && row.cells[last]!.end === row.cells[last]!.start) last--;
                value = { start: row.cells[at + 1]!.start, end: row.cells[last]!.end };
                role = line.tab ? roleInATable(key, textOf(value)) : aColumnsName(textOf(value)) ? null : roleOfAKey(key);
                break;
            }
        }
        if (role === null || value === undefined || value.end === value.start || !READABLE.test(textOf(value))) return null;
        value = valueOf(value);
        return { labels: role.labels, place: role.place, money: role.money, start: value.start, end: value.end, table: -1, whole: true };
    };
    /**
     * Whether a quoted text opens at p: a double quote, a typographic one, or a single quote no letter or digit stands before -- an
     * apostrophe ("Ann's", "it's") opens none.
     */
    const opensAQuote = (p: number) => {
        const ch = view[p]!;
        return ch === '"' || ch === '“' || ((ch === "'" || ch === '‘') && !LETTER_OR_DIGIT.test(view[p - 1] ?? ''));
    };
    /**
     * Where a quoted text that opens at p closes on its line, before `end`: the first quote that closes it no backslash escapes -- the
     * same quote, or a typographic one's right --, and for a single quote one no letter or digit follows ("'Ann's book'"); -1 where
     * none does.
     */
    const closingQuote = (p: number, end: number): number => {
        const quote = CLOSES.get(view[p]!)!;
        // Where a scan for this quote failed on the line, every later one fails: the line's quotes of a kind are read once.
        if (p >= (unclosed.get(quote) ?? Infinity)) return -1;
        for (let x = p + 1; x < end; x++) {
            if (view[x] === '\\') x++;
            else if (view[x] === quote && (quote === '"' || quote === '”' || !LETTER_OR_DIGIT.test(view[x + 1] ?? ''))) return x;
        }
        unclosed.set(quote, p);
        return -1;
    };
    // Where, on the line the walk reads, a scan for each closing quote found none.
    const unclosed = new Map<string, number>();
    // The objects the walk holds open, across the text's lines, a blank line closing them all: whether each is a manifest's dependencies,
    // whose keys are packages' names and whose values their versions, no record's ('"dependencies": {"tip": "0.15"}'); how many of them
    // are; and whether the next "{" opens one -- its key's line may end before it, the brace on the next.
    const objects: boolean[] = [];
    let dependencies = 0;
    let opening = false;
    // And every object and list the walk holds open, a "{" or a "[", with whether its key named money and its key's words: a list's items,
    // objects among them, and an object's numbers whose keys name nothing of their own and no reference ('"salary": {"value": 48000}'),
    // are asked of the model with those words, whatever else the object holds. A list inside a money list is no money's. Whether the next opens so.
    const held: Array<{ readonly list: boolean; readonly money: boolean; readonly free: boolean; readonly key: string }> = [];
    let openingMoney = false;
    let openingFree = false;
    let openingKey = '';
    /** Whether the walk stands in an object or a list a money key opened, of a list's kind or an object's. */
    const inMoney = (list: boolean) => held.at(-1)?.money === true && held.at(-1)!.list === list;
    /**
     * A KEY AND ITS VALUE IN JSON, YAML OR QUOTES, read as "<key>: <value>" is: a key quoted or in snake or camel case, or a value quoted
     * ('{"Date of birth": "14/03/1972"}', "date_of_birth: 1972-03-14"), its last words a key whole (roleAtItsEnd). CODE IS NO RECORD: a bare
     * key inside an object the text holds open, or one a closing mark ends, is a member's. Each line is walked once; pairAt reads each pair.
     */
    const pairsOn = (k: number): HeadedCell[] => {
        const { start, end, blank } = lines[k]!;
        if (blank) {
            objects.length = 0;
            dependencies = 0;
            opening = false;
            held.length = 0;
            openingMoney = false;
            openingFree = false;
            openingKey = '';
            return [];
        }
        const cells: HeadedCell[] = [];
        unclosed.clear();
        let at = start;
        while (at < end && isSpace(view[at]!)) at++;
        at += LEADS.exec(view.slice(at, Math.min(end, at + KEY_MAX)))?.[0].length ?? 0;
        // A bare key opens the line's first word, outside every object the text holds open, or the next pair of a record's line; a
        // quoted key wherever it stands.
        const first = objects.length === 0 ? at : -1;
        let chained = -1;
        while (at < end) {
            const quote = opensAQuote(at);
            if (at === first || at === chained || quote) {
                const pair = pairAt(at, end, at === chained);
                if (pair !== null) {
                    if (pair.cell !== null) cells.push(pair.cell);
                    opening = pair.opens;
                    openingMoney = pair.money;
                    openingFree = pair.free === true;
                    openingKey = pair.key;
                    chained = pair.then;
                    at = pair.next;
                    continue;
                }
            }
            const listed = held.at(-1);
            if (listed?.list === true && (listed.money || listed.free) && !isSpace(view[at]!) && !ITEM_STOPS.has(view[at]!)) {
                const item = itemAt(at, end);
                // Its key's words with an item, asked of the model where it writes a sum (HeadedCell, free; index.ts, asking): a list of
                // numbers is no money's for being one, a free key's as a money key's.
                if (READABLE.test(textOf(item))) free.push({ labels: [listed.key], place: false, money: false, ...valueOf(item), table: -1, whole: true, free: true });
                at = Math.max(at + 1, item.end + (quote ? 1 : 0));
                continue;
            }
            if (quote) {
                // A quote that closes nowhere on its line is no quote ("He wrote “call me back…", "the ‘90s").
                const close = closingQuote(at, end);
                at = close < 0 ? at + 1 : close + 1;
                continue;
            }
            if (view[at] === '{' || view[at] === '[') {
                if (view[at] === '{') {
                    objects.push(opening);
                    if (opening) dependencies++;
                }
                held.push({ list: view[at] === '[', money: openingMoney || (inMoney(true) && view[at] === '{'), free: openingFree && view[at] === '[',
                    key: openingMoney || openingFree ? openingKey : held.at(-1)?.key ?? '' });
            } else if (view[at] === '}' || view[at] === ']') {
                if (view[at] === '}' && objects.pop() === true) dependencies--;
                if (held.at(-1)?.list === (view[at] === ']')) held.pop();
            }
            if (!isSpace(view[at]!)) {
                opening = false;
                openingMoney = false;
                openingFree = false;
                openingKey = '';
            }
            at++;
        }
        return cells;
    };
    /** A list's item at p, before `end`: a quoted one's text, or a bare one's to the next comma or closing mark. */
    const itemAt = (p: number, end: number): Cell => {
        if (opensAQuote(p)) {
            const close = closingQuote(p, end);
            return close < 0 ? { start: p, end: p } : { start: p + 1, end: close };
        }
        let e = p;
        while (e < end && !ITEM_STOPS.has(view[e]!)) e++;
        while (e > p && isSpace(view[e - 1]!)) e--;
        return { start: p, end: e };
    };
    /** A pair's key's words written apart as a header's are, and at a dot or a hyphen between words and before an acronym ("customerDOB"). */
    const pairWords = (key: string) => asWords(key.replace(BETWEEN_WORDS, ' ').replace(BEFORE_AN_ACRONYM, ' '));
    /**
     * A pair's key read as the colon reads a label before its value: the first of its tails, word by word, that is a key whole once its words
     * are written apart ("customer dob", "bank account number"); null where none is. A qualified key's place is the model's, as a Markdown
     * row's is: a program's identifiers end in "State" or "Location" as often ("logWorkbenchState").
     */
    const roleAtItsEnd = (key: string, chained: boolean): Role | null => {
        const words = pairWords(key).trim().split(WORDS_APART);
        for (let j = 0; j < words.length; j++) {
            const tail = words.slice(j).join(' ');
            // A chained key's place too: the colon reads a place's label only where it opens its line ('state: "Retrying"' after a
            // record's pair names no town).
            if ((j > 0 || chained) && A_KEY.exec(asWords(tail))?.groups?.place !== undefined) return null;
            const role = roleOfAKey(tail);
            if (role !== null) return role;
        }
        return null;
    };
    /**
     * A pair's key read for its money as a header's cell is (amount.ts, namesMoney), its words and its numbers written apart ("annualSalary2024",
     * "salary_net", "Salary (FTE)"), a plain key's line by a colon too, whatever label its last words name ("price_inc_vat"): its value read
     * as an amount, under that label or none.
     */
    const withMoney = (role: Role | null, key: string): Role | null => {
        if (role?.money === true || !namesMoney(pairWords(key).replace(DIGITS_GLUED, ' '))) return role;
        return role === null ? MONEY_ALONE : { ...role, money: true };
    };
    /**
     * The pair at p, before `end` -- a chained one where it follows a record's pair on its line --: its cell -- null where it is no
     * key, the text's own colon, code's, or no value --, where the walk goes on, whether its value opens a manifest's dependencies, and
     * where a record's next pair may open (-1 where none); null where no pair stands there.
     */
    const pairAt = (p: number, end: number, chained: boolean): { readonly cell: HeadedCell | null; readonly next: number; readonly opens: boolean; readonly money: boolean; readonly free?: boolean; readonly key: string;
        readonly then: number; } | null => {
        let keyEnd: number;
        let after: number;
        const quotedKey = opensAQuote(p);
        if (quotedKey) {
            // A ternary's branch is code's, its "?" written after a space ('isTotal ? "price" : 9.99'); a question's mark follows its
            // word ('Can you confirm? "date_of_birth": …').
            let b = p - 1;
            while (b >= 0 && isSpace(view[b]!)) b--;
            if (view[b] === '?' && isSpace(view[b - 1] ?? '')) return null;
            const close = closingQuote(p, end);
            if (close < 0) return null;
            keyEnd = close;
            after = close + 1;
        } else {
            let x = p;
            while (x < end && x - p <= KEY_MAX && !PAIR_STOPS.has(view[x]!) && !opensAQuote(x)) x++;
            if (x >= end || view[x] !== ':') return null;
            keyEnd = x;
            after = x;
        }
        if (keyEnd - (quotedKey ? p + 1 : p) > KEY_MAX) return null;
        let y = after;
        while (y < end && isSpace(view[y]!)) y++;
        // The colon, one alone; after a bare key, a space or a quote follows it, as YAML writes a key ("http://", "10:30" are none).
        if (view[y] !== ':' || view[y + 1] === ':') return null;
        y++;
        if (!quotedKey && y < end && !isSpace(view[y]!) && !opensAQuote(y)) return null;
        while (y < end && isSpace(view[y]!)) y++;
        const key = view.slice(quotedKey ? p + 1 : p, keyEnd).trim();
        // A value that opens an object or a list is the walk's; an object a manifest's dependencies key opens holds no record, and so
        // does the one on the next line where the key's line ends at its colon.
        if (y >= end || view[y] === '{' || view[y] === '[') {
            const opens = view[y] !== '[' && ((DEPENDENCIES.test(key) && linksOfAManifest(view, y, false)) || (LINKS.test(key) && linksOfAManifest(view, y, true)));
            const money = dependencies === 0 && withMoney(null, key) !== null;
            // A key of words that names nothing the reader knows and no reference, in no money object: its list's numbers asked with its words,
            // as a money key's are.
            const words = pairWords(key).trim();
            const free = !money && !inMoney(false) && view[y] === '[' && LETTER.test(words) && !namesAReference(words);
            return { cell: null, next: y, opens, money, free, key: words, then: -1 };
        }
        let value: Cell;
        let next: number;
        const quotedValue = opensAQuote(y);
        if (quotedValue) {
            const close = closingQuote(y, end);
            if (close < 0) return { cell: null, next: y, opens: false, money: false, key: '', then: -1 };
            value = { start: y + 1, end: close };
            next = close + 1;
        } else {
            let e = y;
            if (quotedKey) {
                while (e < end && view[e] !== '}' && view[e] !== ']' && !opensAQuote(e) && (view[e] !== ',' || THOUSANDS.test(view.slice(e - 1, e + 5)))) e++;
            } else {
                e = end;
                // A YAML comment after the value is none of it.
                for (let x = y; x < end - 1; x++) {
                    if (isSpace(view[x]!) && view[x + 1] === '#') {
                        e = x;
                        break;
                    }
                }
            }
            next = e;
            while (e > y && isSpace(view[e - 1]!)) e--;
            value = { start: y, end: e };
        }
        // After a bare key's quoted value, a closing bracket, or a comma or a semicolon that ends the line, is code's; one the line goes
        // on past parts a record's next pair. A bare value is code's where its own last character is one of them.
        let code = false;
        let then = -1;
        if (!quotedKey && quotedValue) {
            let q = next;
            while (q < end && isSpace(view[q]!)) q++;
            if (q < end && (view[q] === ',' || view[q] === ';')) {
                let r = q + 1;
                while (r < end && isSpace(view[r]!)) r++;
                if (r >= end) code = true;
                else then = r;
            } else code = q < end && CODE_MARKS.has(view[q]!);
        } else if (!quotedKey) code = value.end > value.start && CODE_MARKS.has(view[value.end - 1]!);
        const named = withMoney(quotedKey || quotedValue || pairWords(key) !== key ? roleAtItsEnd(key, chained) : null, key);
        // In an object a money key opened, a number whose key names nothing of its own, no reference's number: asked of the model (held).
        const opening = VALUE_AT.exec(view.slice(y, y + KEY_MAX))?.[1] ?? '';
        const frame = inMoney(false) && named === null && A_NUMBER_WHOLE.test(opening) && !namesAReference(pairWords(key)) ? held.at(-1)! : null;
        const inherited = frame !== null;
        const role = dependencies === 0 && !code ? named ?? (inherited ? MONEY_ALONE : null) : null;
        // No pair's value: the walk goes on at its value, where a quoted key may open ('It's my record: "dob": "14/03/1972"', 'Note:
        // see "dob": "…"').
        // A key of words that names nothing the reader knows, its value one number: a free cell (HeadedCell), in any language.
        const words = pairWords(key).trim();
        if (role === null && dependencies === 0 && !code && frame === null && LETTER.test(words) && !namesAReference(words) && ONE_NUMBER.test(textOf(value).trim())) {
            const one = valueOf(value);
            free.push({ labels: [words], place: false, money: false, start: one.start, end: one.end, table: -1, whole: true, free: true });
            return { cell: null, next, opens: false, money: false, key: '', then };
        }
        if (role === null || value.end === value.start || !READABLE.test(textOf(value))) return { cell: null, next: y, opens: false, money: false, key: '', then };
        value = valueOf(value);
        if (inherited) {
            // The money object's number, its key's words and its own asked of the model (HeadedCell, free): an object's number is no money's for its key.
            free.push({ labels: [`${frame!.key} ${pairWords(key)}`.trim()], place: false, money: false, start: value.start, end: value.end, table: -1, whole: true, free: true });
            return { cell: null, next, opens: false, money: false, key: '', then };
        }
        const cell: HeadedCell = { labels: role.labels, place: role.place, money: role.money, start: value.start, end: value.end, table: -1, whole: true };
        return { cell, next, opens: false, money: false, key: '', then };
    };
    /**
     * The table at line i of `kind`, read: the line to go on at, or null where none stands there -- the next line is read then.
     * A header that names no label is a title where the line under it holds more cells, and the header is that line; else
     * its table's lines are no sheet, read as text.
     */
    const tableAt = (i: number, kind: Kind): number | null => {
        const head = rowOf(i, kind);
        if (kind === 'tab' || kind === 'pipe') {
            const names = head.cells.map((c) => textOf(c));
            const firstLine = kind === 'pipe' ? unseparated[i + 1]! : i + 1;
            const firstRow = firstLine < n && (kind === 'pipe' ? lines[firstLine]!.pipe : lines[firstLine]!.tab) ? rowOf(firstLine, kind).cells : [];
            // Lines a tab only indents are no table, their first cell empty in the header and in the row under it.
            const indented = names[0] === '' && (firstRow.length === 0 || textOf(firstRow[0]) === '');
            if (names.every((h) => h === '') || indented) return null;
        }
        // No sheet starts on a place's record, nor on the line above it, which would join it as a header's first line ("Name,Ann Lee" over
        // "City,Leeds" over the IBAN's and the e-mail's lines) -- in fixed width too: its keys no towns there, its town the model's.
        if (ofProse(kind) && (aPlacesRecord(i, kind) || aPlacesRecord(i + 1, kind))) return null;
        const best = headAt(i, kind);
        if (best === null) return null;
        const named = best.roles.some((r) => r !== null);
        // A title: a line that names no label over a header's line of more cells, one that holds no digit, read before any row is.
        if (!named && best.first >= 0 && best.last === i && rowOf(best.first, kind).cells.length > head.cells.length
            && !holdsADigit(rowOf(best.first, kind))) return null;
        if (best.first < 0 && ofProse(kind)) return null;
        const count = countOf(best.columns, kind);
        const reaches = kind === 'space' ? best.columns.map(reachOf) : [];
        const body: Array<{ readonly column: number; readonly cell: Cell; readonly short?: true }> = [];
        let end = best.last + 1;
        // Whether the sheet's rows stand a blank line apart, as its first row from its header.
        let rhythm = best.first > best.last + 1 && lines.slice(best.last + 1, best.first).every((l) => l.blank);
        const rowLines: number[] = [];
        for (let k = best.first; k >= 0 && k < n;) {
            rowLines.push(k);
            end = rowAt(k, kind, count, reaches)!.last + 1;
            k = goesOnAt(end, kind, count, reaches, best.apart, true, rhythm);
            if (k > end && lines.slice(end, k).every((l) => l.blank)) rhythm = true;
        }
        const rows = rowLines.length;
        // A fixed width's row under its header's cells is read in its order too: a cell that lines up by chance with one header cell is read
        // under the columns its order allows as well, a short row's sum under the money column it may fill, in the safe direction; and one
        // that stands under its column keeps that column's label, a short row's account its own.
        for (const k of rowLines) {
            const row = rowAt(k, kind, count, reaches)!;
            const ordered = kind === 'space' && aligned(k, reaches) !== null ? inOrder(k, count) : null;
            // A cell read the same way twice is kept once (below).
            for (const reading of ordered === null ? [row] : [row, ordered]) {
                reading.cells.forEach((cell, column) => {
                    if (cell === undefined || cell.end <= cell.start) return;
                    // A short row's cell is money's where a column its order allows is, and read under no label: which column it fills, no one says.
                    if (reading.slack !== undefined) {
                        const allowed = best.roles.slice(column, column + reading.slack + 1);
                        if (allowed.some((role) => role?.money === true)) body.push({ column, cell, short: true });
                        // And under each other label its order allows: which column it fills, no one says, so it is read as each one's cell.
                        if (named) allowed.forEach((role, k) => role !== undefined && role !== null && role.money !== true && body.push({ column: column + k, cell }));
                        return;
                    }
                    const role = best.roles[column];
                    if (named && role !== undefined && role !== null) body.push({ column, cell });
                });
            }
        }
        // The cells in the text's order, each once under one column, as the detectors search them by halves (index.ts).
        const seen = new Set<string>();
        const ordered = body.filter(({ column, cell, short }) => !seen.has(`${cell.start} ${column} ${short === true}`) && seen.add(`${cell.start} ${column} ${short === true}`) !== undefined)
            .sort((a, b) => a.cell.start - b.cell.start || a.column - b.column);
        body.splice(0, body.length, ...ordered);
        // Its columns under a free label whose every row holds one number, their cells free (HeadedCell): each row's cells read once.
        if ((kind === 'tab' || kind === 'pipe' || ofProse(kind)) && best.roles.some((role) => role === null)) {
            const rowCells = rowLines.map((k) => rowAt(k, kind, count, reaches)!.cells);
            best.roles.forEach((role, column) => {
                // Its words written apart, as a key's are (pairWords): "DonorCompanyIdentifier" read as "Donor Company Identifier".
                const label = role === null && head.cells[column] !== undefined ? pairWords(textOf(head.cells[column])).trim() : '';
                if (!LETTER.test(label) || namesAReference(label)) return;
                // Every row's cell one number, or one of no digit -- a dash, "n/a" --, which holds no sum; one number at least.
                const values = rowCells.map((cells) => cells[column]);
                if (values.some((c) => c === undefined)) return;
                const numbers = values.filter((c) => A_DIGIT.test(textOf(c!)));
                if (numbers.length === 0 || numbers.some((c) => !ONE_NUMBER.test(textOf(c!).trim()))) return;
                for (const c of numbers) {
                    const value = valueOf(c!);
                    free.push({ labels: [label], place: false, money: false, start: value.start, end: value.end, table: -1, whole: ofProse(kind), free: true });
                }
            });
        }
        if (!named) return end;
        // A town's column whose cells are labels, most of them, holds a sheet's keys: no cell of it is read in lower case. A town is named
        // like a label at times ("mobile" under "City"), the keys of a sheet most of the time.
        const labelsIn = new Map<number, { labels: number; cells: number }>();
        for (const { column, cell, short } of body) {
            if (short === true || !best.roles[column]!.place) continue;
            const tally = labelsIn.get(column) ?? { labels: 0, cells: 0 };
            tally.cells++;
            if (isALabel(textOf(cell))) tally.labels++;
            labelsIn.set(column, tally);
        }
        const keys = new Set([...labelsIn].filter(([, tally]) => 2 * tally.labels > tally.cells).map(([column]) => column));
        const table = headers.length;
        let gave = false;
        for (const { column, cell, short } of body) {
            const role = short === true ? MONEY_ALONE : best.roles[column]!;
            const place = role.place && !keys.has(column);
            if (!place && !READABLE.test(textOf(cell))) continue;
            // A date's time of day is none of the cell's value, as a database's export writes a date of birth, nor a sum's footnote's mark.
            const value = valueOf(cell);
            out.push({ labels: role.labels, place, money: role.money, start: value.start, end: value.end, table, whole: ofProse(kind) });
            gave = true;
        }
        if (gave) {
            const cells = best.columns.flat().filter((c) => c !== undefined).sort((a, b) => a.start - b.start);
            const labelled = best.columns.flatMap((column, j) => (best.roles[j] === null ? [] : column)).sort((a, b) => a.start - b.start);
            const gap = best.first > best.last + 1 ? lines[best.first]!.start : null;
            headers.push({ start: lines[i]!.start, end: lines[best.last]!.end, cells, labelled, prose: ofProse(kind), gapEnd: gap, firstLineEnd: lines[i]!.end, rows, rowsEnd: lines[end - 1]!.end });
        }
        return end;
    };
    /** The kinds a line is read as, in turn: a tab's or a Markdown row's alone; else each prose mark that parts it into two cells or more, the most first, then a fixed width's. */
    const kindsAt = (i: number): Kind[] => {
        const line = lines[i]!;
        if (line.tab) return ['tab'];
        if (line.pipe) return ['pipe'];
        const kinds: Kind[] = PROSE_MARKS.map((kind) => [kind, rowOf(i, kind).cells.length] as const)
            .filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).map(([kind]) => kind);
        if (rowOf(i, 'space').cells.length >= 2) kinds.push('space');
        return kinds;
    };
    for (let i = 0; i < n;) {
        let next: number | null = null;
        if (!lines[i]!.blank) {
            for (const kind of kindsAt(i)) {
                next = (ofProse(kind) ? keysAt(i, kind) : null) ?? tableAt(i, kind);
                if (next !== null) break;
            }
        }
        i = next !== null && next > i ? next : i + 1;
    }
    // Each line's key and value beside the sheets' cells, in the text's order: a line a sheet reads as its row keeps the sheet's
    // reading where its key's value would run over two of its cells -- every cell of a text stands apart from the others, or is
    // the other, which index.ts reads in the text's order --, and gives both readings where its value is one of them.
    const sheets = out.length;
    // The key cells taken so far stand in the text's order: the last one's offsets.
    let taken: Cell = { start: -1, end: -1 };
    for (let k = 0; k < n; k++) {
        const line = keyAndValue(k);
        for (const cell of line === null ? pairsOn(k) : [line, ...pairsOn(k)]) {
            // A key cell over part of one taken before it gives way to it: a pair inside a key's line's value is that value's.
            if (cell.start < taken.end && (cell.start !== taken.start || cell.end !== taken.end)) continue;
            // The first of the sheets' cells that ends after the value starts, found by halves: they stand apart, in the text's order.
            let lo = 0, hi = sheets;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (out[mid]!.end <= cell.start) lo = mid + 1;
                else hi = mid;
            }
            const over = lo < sheets ? out[lo]! : undefined;
            if (over !== undefined && over.start < cell.end && (over.start !== cell.start || over.end !== cell.end)) continue;
            out.push(cell);
            taken = cell;
        }
    }
    return { cells: out.length === sheets ? out : out.sort((a, b) => a.start - b.start || a.end - b.end), headers, free: free.sort((a, b) => a.start - b.start) };
}
