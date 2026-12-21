// The final proof's inventory of the values its sources hold, and where each stands in the core. Each document the run sent is matched
// to the core's id of it by its pages' replies; every value of its pages is read with its family and its place -- the truth's names,
// the amounts and the other families by their form, the rest by the masking's own rules --; and each value's state is read in the core's
// text of the document's newest version, masked, in clear or in part, by aligning each page as sent with its passages' masked text, so
// that a writing that is a value in one place and a plain word in another is counted where it stands. What a reader sees and leaves out
// is counted by its reason. Nothing here calls a model: the run's records and its database's passages are all it reads.

import { REDACTED, parseTags, unescapeLiterals } from '../../packages/gbtag/src/index.ts';
import { EXIT_FAMILIES, type ExitFamily } from '../../packages/masker-wire/src/index.ts';
import { CURRENCY_CODES } from '../../packages/seal/src/units.ts';
import { namesMoney as moneyLabel } from '../../services/masker/src/detectors/amount.ts';
import { detectAll } from '../../services/masker/src/detectors/index.ts';
import { readTruth, type Project } from '../identity-bench/corpus.ts';
import type { Exchange } from './relay.ts';
import { pagesOf } from './pages.ts';

/** A page as the run sent it: its text, and the page of the corpus it was cut from with where it starts there. */
export type SentPage = { readonly text: string; readonly label: string; readonly offset: number };
/** A document as the run sent it, its pages in their order. */
export type SentDocument = { readonly id: string; readonly pages: readonly SentPage[] };
/** One page's reply to its ingest: the core's id of its document and the version it received the page into. */
export type PageReply = { readonly documentId: string; readonly version: number };
/** A document's ingest as a run records it, a line of `ingested.jsonl` once its pages are accepted: its corpus id, each page's reply. */
export type Ingested = { readonly document: string; readonly pages: readonly PageReply[] };
/** A document of the run beside the core's id of it and the newest version its pages' replies named. */
export type MatchedDocument = SentDocument & { readonly documentId: string; readonly version: number };
/** A row of `core.passages`: its document, version, place and page, and its masked text. */
export type StoredPassage = { readonly documentId: string; readonly version: number; readonly ordinal: number; readonly page: number; readonly text: string };

/** A place on a page as sent: UTF-16 offsets, end exclusive. */
export type Place = { readonly start: number; readonly end: number };
/** A value of the sources: its family, its place on a page as sent, its writing, and what read it. */
export type Value = Place & { readonly family: ExitFamily; readonly document: string; readonly page: number; readonly writing: string; readonly reader: string };
/** Where a value stands in the core's text: a tag over each of its characters, over none, or over some; or left open by the text. */
export type State = 'masked' | 'in_clear' | 'in_part' | 'undetermined';
export type Occurrence = Value & { readonly state: State };

/** What a reader of a page took, each with its family and what read it, and what it saw and left out, each with its reason. */
export type Read = {
    readonly values: Array<Place & { readonly family: ExitFamily; readonly reader: string }>;
    readonly left: Array<Place & { readonly family: ExitFamily; readonly reason: string }>;
};

/** Each document as run.ts sends it: each project's in its order, each page of the corpus cut as pagesOf cuts it, with its offset there. */
export function sentDocuments(projects: readonly Project[]): SentDocument[] {
    return projects.flatMap((project) => project.documents.map((document) => ({
        id: document.id,
        pages: document.pages.flatMap((page) => {
            let offset = 0;
            return pagesOf([page.text]).map((text, i) => {
                // pagesOf drops the line's end it cuts at: the next page starts past it.
                const at = i > 0 && page.text[offset] === '\n' ? offset + 1 : offset;
                offset = at + text.length;
                return { text, label: page.label, offset: at };
            });
        }),
    })));
}

/** The replies the core gave its ingests, from a relay's record of what it received (`core-received.jsonl`), in the order it answered. */
export function repliesReceived(lines: Iterable<string>): PageReply[] {
    const out: PageReply[] = [];
    for (const line of lines) {
        if (line === '') continue;
        const exchange = JSON.parse(line) as Exchange;
        if (!exchange.path.split('?')[0]!.endsWith('/memories') || exchange.status !== 202) continue;
        const reply = JSON.parse(exchange.response ?? 'null') as Partial<PageReply> | null;
        if (typeof reply?.documentId !== 'string' || !Number.isInteger(reply.version)) throw new Error('an ingest\'s reply names no document of the core or no version');
        out.push({ documentId: reply.documentId, version: reply.version! });
    }
    return out;
}

/** A run's replies taken a document at a time, as many as its pages, in the order the run sent them: a run of no `ingested.jsonl`. */
export function ingestedByOrder(sent: readonly SentDocument[], replies: readonly PageReply[]): Ingested[] {
    let at = 0;
    const out = sent.map((document) => {
        const pages = replies.slice(at, at + document.pages.length);
        at += document.pages.length;
        return { document: document.id, pages };
    });
    if (at < replies.length) throw new Error(`${replies.length} pages' replies for the ${at} pages sent`);
    return out;
}

/** The lines of a run's `ingested.jsonl`, each held to its shape. */
export function ingestedOf(text: string): Ingested[] {
    return text.split('\n').filter(Boolean).map((line) => {
        const read = JSON.parse(line) as Partial<Ingested>;
        if (typeof read.document !== 'string' || !Array.isArray(read.pages)
            || !read.pages.every((p) => typeof p?.documentId === 'string' && Number.isInteger(p.version))) throw new Error('a line of ingested.jsonl is no document\'s ingest');
        return { document: read.document, pages: read.pages.map((p) => ({ documentId: p.documentId, version: p.version })) };
    });
}

/**
 * Each document the run sent beside the core's id of it and the newest version its pages' replies named: refused unless every document
 * is matched, in its order, by a reply for each of its pages, all of one document of the core, and no document of the core matched twice.
 */
export function documentsOf(sent: readonly SentDocument[], ingested: readonly Ingested[]): MatchedDocument[] {
    if (ingested.length !== sent.length) throw new Error(`${sent.length} documents sent, ${ingested.length} ingested`);
    const matched = new Map<string, string>();
    return sent.map((document, k) => {
        const line = ingested[k]!;
        if (line.document !== document.id) throw new Error(`document ${k + 1} sent is ${document.id}, ingested ${line.document}`);
        if (line.pages.length !== document.pages.length) throw new Error(`${document.id}: ${document.pages.length} pages sent, ${line.pages.length} replies`);
        const ids = [...new Set(line.pages.map((p) => p.documentId))];
        if (ids.length !== 1) throw new Error(`${document.id}: its pages' replies name ${ids.length} documents of the core`);
        const documentId = ids[0]!;
        const before = matched.get(documentId);
        if (before !== undefined) throw new Error(`${document.id}: the core's ${documentId} is ${before}'s too`);
        matched.set(documentId, document.id);
        const version = Math.max(...line.pages.map((p) => p.version));
        if (version < 1) throw new Error(`${document.id}: no page's reply names a version`);
        return { ...document, documentId, version };
    });
}

const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
/** A space within a line: between a sum and its currency's sign or code, one at most. */
const INLINE_SPACE = /^[\p{Zs}\t]$/u;
const CODES: ReadonlySet<string> = new Set(CURRENCY_CODES);
const overlaps = (a: Place, b: Place): boolean => a.start < b.end && b.start < a.end;

/** The code point that starts at `at`, a pair of surrogates whole; none past the text's end. */
const pointAt = (text: string, at: number): string => (at < text.length ? String.fromCodePoint(text.codePointAt(at)!) : '');

/** The code point that ends at `at`, a pair of surrogates whole; none before the text's start. */
function pointBefore(text: string, at: number): string {
    if (at <= 0) return '';
    return at >= 2 && /[\ud800-\udbff]/u.test(text[at - 2]!) && /[\udc00-\udfff]/u.test(text[at - 1]!) ? text.slice(at - 2, at) : text[at - 1]!;
}

/** The end of the run of digits, of any script, from `at`. */
function digitsEnd(text: string, at: number): number {
    let end = at;
    while (DIGIT.test(pointAt(text, end))) end += pointAt(text, end).length;
    return end;
}

const pointsIn = (text: string): number => [...text].length;

/**
 * The marks number formats part a number's thousands with, and its decimals: CLDR's group and decimal symbols, the spaces among them,
 * the Arabic separators and the full-width forms -- so that "7,215.40", "7.215,40", "7 215,40", "7'215.40" and "٧٬٢١٥٫٤٠" read alike.
 */
const GROUP_MARKS: ReadonlySet<string> = new Set([',', '.', '\'', '’', '٬', '，', '．', ' ', '\u00a0', '\u202f', '\u2009']);
const DECIMAL_MARKS: ReadonlySet<string> = new Set(['.', ',', '٫', '．', '，']);

/** A number as written: its place, whether its thousands are grouped, and how many decimals it writes. */
export type NumberRead = Place & { readonly grouped: boolean; readonly decimals: number };

/**
 * The numbers of a text, each whole: a run of digits, its thousands grouped by one mark -- three digits a group after the first's one to
 * three, or two digits a group before the last three, as Indian numbers write lakhs --, then its decimals after another mark. A mark that
 * groups no thousands ("12,34") is the decimals'; a group cut short ends the number before its mark.
 */
export function numbersIn(text: string): NumberRead[] {
    const out: NumberRead[] = [];
    for (let at = 0; at < text.length;) {
        if (!DIGIT.test(pointAt(text, at))) { at += pointAt(text, at).length; continue; }
        const first = digitsEnd(text, at);
        let end = first;
        let mark: string | null = null;
        if (pointsIn(text.slice(at, first)) <= 3) {
            const groups: Array<{ readonly length: number; readonly end: number }> = [];
            for (let k = first; GROUP_MARKS.has(text[k] ?? '') && (groups.length === 0 || text[k] === text[first]);) {
                const next = digitsEnd(text, k + 1);
                groups.push({ length: pointsIn(text.slice(k + 1, next)), end: next });
                k = Math.max(next, k + 1);
            }
            // Threes, or twos before a last three after a first of two digits at most: the longest such run of groups is the number's.
            const twos = pointsIn(text.slice(at, first)) <= 2;
            let kept = 0;
            groups.forEach((group, g) => {
                const before = groups.slice(0, g);
                if (group.length === 3 && (before.every((x) => x.length === 3) || (twos && before.every((x) => x.length === 2)))) kept = g + 1;
            });
            if (kept > 0) {
                end = groups[kept - 1]!.end;
                mark = text[first]!;
            }
        }
        let decimals = 0;
        if (DECIMAL_MARKS.has(text[end] ?? '') && text[end] !== mark && DIGIT.test(pointAt(text, end + 1))) {
            const last = digitsEnd(text, end + 1);
            decimals = pointsIn(text.slice(end + 1, last));
            end = last;
        }
        out.push({ start: at, end, grouped: mark !== null, decimals });
        at = end;
    }
    return out;
}

/** Whether a text holds a currency's sign no token holds on both sides (a scan's "Qr4£vbn"), or an ISO 4217 code standing as a word of its own. */
const holdsCurrency = (text: string): boolean => /(?<![\p{L}\p{N}])\p{Sc}|\p{Sc}(?![\p{L}\p{N}])/u.test(text)
    || [...text.matchAll(/(?<!\p{L})\p{Lu}{3}(?!\p{L})/gu)].some((m) => CODES.has(m[0]));

/** Where the currency's sign or code that ends at `at` starts, one space before `at` passed over; -1 where none does. */
function currencyBefore(text: string, at: number): number {
    const to = INLINE_SPACE.test(text[at - 1] ?? '') ? at - 1 : at;
    const sign = pointBefore(text, to);
    if (/^\p{Sc}$/u.test(sign)) return to - sign.length;
    return to >= 3 && CODES.has(text.slice(to - 3, to)) && !LETTER.test(text[to - 4] ?? '') ? to - 3 : -1;
}

/** Where the currency's sign or code that starts at `at` ends, one space after `at` passed over; -1 where none does. */
function currencyAfter(text: string, at: number): number {
    const from = INLINE_SPACE.test(text[at] ?? '') ? at + 1 : at;
    if (/^\p{Sc}$/u.test(pointAt(text, from))) return from + pointAt(text, from).length;
    return CODES.has(text.slice(from, from + 3)) && !LETTER.test(text[from + 3] ?? '') ? from + 3 : -1;
}

/**
 * A number written as a sum beside its currency's sign or code, on its line: the sum's minus, its sign or code, the number, and after a
 * sign or code before it a magnitude of a letter or two written onto it ("-£2.5m", "£-38", "1 200,50 EUR"); null where none stands beside
 * it. A minus is a sign where no letter or digit stands before it ("10-5 €" is a span).
 */
function besideCurrency(text: string, n: NumberRead): Place | null {
    const minus = (at: number) => /^[-−]$/u.test(text[at] ?? '') && !/[\p{L}\p{N}]/u.test(pointBefore(text, at));
    const numberStart = minus(n.start - 1) ? n.start - 1 : n.start;
    const before = currencyBefore(text, numberStart);
    if (before >= 0) return { start: minus(before - 1) ? before - 1 : before, end: n.end + (/^\p{L}{1,2}(?!\p{L})/u.exec(text.slice(n.end, n.end + 3))?.[0].length ?? 0) };
    const after = currencyAfter(text, n.end);
    return after < 0 ? null : { start: numberStart, end: after };
}

/** The decimals a sum is written to: its currency's minor unit as ISO 4217 sets it and the runtime's data gives it, two or three. */
const MINOR_UNITS: ReadonlySet<number> = new Set(CURRENCY_CODES.map((code) => new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits!).filter((d) => d > 0));

/**
 * Whether a cell's text is one number alone, with its brackets, minus and currency's sign or code, and after a sign or code before it a
 * magnitude written onto it ("£2.5m"); a number a letter follows with none before it is a word's ("317th", a scan's "4bX"), and one a
 * zero opens before another digit a code's ("0004120").
 */
function numberAlone(cell: string): boolean {
    const numbers = numbersIn(cell);
    if (numbers.length !== 1) return false;
    const first = pointAt(cell, numbers[0]!.start);
    if (digitValue(first) === 0 && DIGIT.test(pointAt(cell, numbers[0]!.start + first.length))) return false;
    const before = cell.slice(0, numbers[0]!.start);
    const rest = cell.slice(numbers[0]!.end);
    const after = /(?:\p{Sc}|\p{Lu}{3})\s*[-−]?\s*$/u.test(before) ? rest.replace(/^\p{L}{1,2}(?!\p{L})/u, '') : rest;
    const codes = [...`${before} ${after}`.matchAll(/\p{Lu}{3}/gu)].every((m) => CODES.has(m[0]));
    return codes && /^\s*\(?\s*[-−]?\s*(?:\p{Sc}|\p{Lu}{3})?\s*[-−]?$/u.test(before) && /^\s*(?:\p{Sc}|\p{Lu}{3})?\s*\)?\s*$/u.test(after);
}

/**
 * Whether a header's cell, or a key, names money: a currency's sign or ISO code, or a label the masking's own vocabulary reads as money's
 * (amount.ts, namesMoney): a money word, whatever follows it but a reference's word or a hyphen's compound -- "Wage 2031" names money.
 */
const namesMoney = (label: string): boolean => holdsCurrency(label) || moneyLabel(label);

/** Each line of a text with where it starts. */
function linesOf(text: string): Array<{ readonly line: string; readonly at: number }> {
    let at = 0;
    return text.split('\n').map((line) => {
        const out = { line, at };
        at += line.length + 1;
        return out;
    });
}

/** A cell of a line: its text and where it starts in the line. */
type Cell = { readonly text: string; readonly at: number };

/** The marks a sheet's row parts its cells by: a tab; a bar with a space on each side, as the core's cut reads a row; a fixed width's gap. */
const TAB = /\t/gu;
const BAR = / \| /gu;
const GAP = /\p{Zs}{2,}/gu;
/** A Markdown table's rule under its header: bars, dashes, colons and spaces. */
const RULE_ROW = /^[\s|:+-]*-[\s|:+-]*$/u;

/**
 * A line's cells by `mark`, each where it starts in the line: a Markdown row's outer bars taken off, and of a fixed width none blank, as
 * its gaps hold none; null for a line of fewer than two cells.
 */
function cellsOf(line: string, mark: RegExp): Cell[] | null {
    const from = mark === BAR ? (/^\s*\|\s/u.exec(line)?.[0].length ?? 0) : 0;
    const to = mark === BAR ? from + (/\s\|\s*$/u.exec(line.slice(from))?.index ?? line.length - from) : line.length;
    const cells: Cell[] = [];
    let at = from;
    for (const m of line.slice(from, to).matchAll(mark)) {
        cells.push({ text: line.slice(at, from + m.index), at });
        at = from + m.index + m[0].length;
    }
    cells.push({ text: line.slice(at, to), at });
    const kept = mark === GAP ? cells.filter((cell) => cell.text.trim() !== '') : cells;
    return kept.length < 2 ? null : kept;
}

/**
 * The cells of a header's line a row's `k`-th of `count` cells stands under, by their order: the same where the row holds as many; where
 * it holds more, its first are labels under none; where fewer, one of the line's from its first or from its last, its blank cells unknown.
 */
export function under(k: number, count: number, width: number): number[] {
    if (count >= width) return k >= count - width ? [k - (count - width)] : [];
    return [k, k + width - count];
}

/**
 * A table's cells under a column whose header names money, one number alone in each, by `mark`. Its header: the last run of lines of words
 * above its rows, a line of numbers right above one as wide a period's ("2031 | 2030" over "£ | £"), past rows too; its rows: the lines
 * holding a number alone, a line of no cells or a rule passed over; past them a line of words is a wrapped cell's where the next is wider.
 */
function moneyCells(lines: ReadonlyArray<{ readonly line: string; readonly at: number }>, mark: RegExp): Place[] {
    const out: Place[] = [];
    const all = lines.map(({ line }) => (RULE_ROW.test(line) ? null : cellsOf(line, mark)));
    const ofWords = (cells: readonly Cell[]) => !cells.some((cell) => numberAlone(cell.text));
    let header: Cell[][] = [];
    let rows = false;
    all.forEach((cells, i) => {
        if (cells === null) return;
        const below = all[i + 1] ?? null;
        const period = !ofWords(cells) && below !== null && below.length === cells.length && ofWords(below);
        if (ofWords(cells) || period) {
            const next = all.slice(i + 1).find((c): c is Cell[] => c !== null);
            // Before any row, a line of words after a line of no cells -- a paragraph's last, a title -- opens the header anew.
            if (!rows) header = i > 0 && all[i - 1] === null ? [cells] : [...header, cells];
            else if (next === undefined || next.length <= cells.length) [header, rows] = [[cells], false];
            return;
        }
        if (header.length === 0) return;
        rows = true;
        const at = lines[i]!.at;
        cells.forEach((cell, k) => {
            if (!numberAlone(cell.text) || !header.some((h) => under(k, cells.length, h.length).some((j) => namesMoney(h[j]!.text)))) return;
            out.push({ start: at + cell.at + cell.text.length - cell.text.trimStart().length, end: at + cell.at + cell.text.trimEnd().length });
        });
    });
    return out;
}

/** A key and its value on their line: the key before the line's first colon, the value after it and a space. */
const KEY_VALUE = /^([^:：]*\S)\s*[:：][\p{Zs}\t]+(\S(?:.*\S)?)\s*$/du;

/**
 * The sums of a sheet's columns whose header names money: a value after its key ("Salary: 61250"), a sheet of keys and values; and a
 * row's cell under its table's header (moneyCells). A number alone in its cell; the cell, trimmed, its place.
 */
function inMoneyColumns(text: string): Place[] {
    const out: Place[] = [];
    const lines = linesOf(text);
    for (const { line, at } of lines) {
        const key = KEY_VALUE.exec(line);
        if (key !== null && namesMoney(key[1]!) && numberAlone(key[2]!)) out.push({ start: at + key.indices![2]![0], end: at + key.indices![2]![1] });
    }
    for (const mark of [TAB, BAR, GAP]) out.push(...moneyCells(lines, mark));
    return out;
}

/** A date's or a time's numbers: three parted by one of "/", "-" or "." (d/m/y, y-m-d), or hours and minutes parted by ":". */
const DATE_OR_TIME = /(?<!\p{Nd})(?:\p{Nd}{1,4}([/.-])\p{Nd}{1,2}\1\p{Nd}{1,4}|\p{Nd}{1,2}:\p{Nd}{2}(?::\p{Nd}{2})?)(?!\p{Nd})/gu;

/**
 * The amounts of a page: each number read whole and taken where it is beside a currency's sign or code, grouped by thousands to its
 * currency's minor unit of decimals, or alone in a money column; each other number left out by its reason, `others` the places of
 * the page's values of other families.
 */
export function amountsOf(text: string, others: readonly Place[]): Read {
    const read: Read = { values: [], left: [] };
    const columns = inMoneyColumns(text);
    const dates = [...text.matchAll(DATE_OR_TIME)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
    const lines = linesOf(text).filter(({ line }) => line.trim() !== '');
    // A page's number is printed alone on its first or its last line.
    const edges = [lines[0], lines.at(-1)].filter((l) => l !== undefined).map(({ line, at }) => ({ start: at, end: at + line.length, words: line.trim() }));
    for (const n of numbersIn(text)) {
        // Digits written onto a letter are a word's ("A4", a scan's "h1"), never a number of their own.
        const joined = /[\p{L}\p{M}]/u.test(pointBefore(text, n.start));
        const beside = joined ? null : besideCurrency(text, n);
        const column = joined ? undefined : columns.find((c) => c.start <= n.start && n.end <= c.end);
        const readers = [beside === null ? '' : 'beside a currency', !joined && n.grouped && MINOR_UNITS.has(n.decimals) ? 'grouped to a minor unit' : '', column === undefined ? '' : 'in a money column'];
        if (readers.some(Boolean)) {
            const place = beside ?? column ?? n;
            read.values.push({ family: 'AMOUNT', reader: readers.filter(Boolean).join(', '), start: Math.min(place.start, n.start), end: Math.max(place.end, n.end) });
            continue;
        }
        const reason = others.some((o) => overlaps(o, n)) ? 'a number inside another value'
            : joined ? 'digits joined to a letter'
                : dates.some((d) => overlaps(d, n)) ? 'a date or a time'
                    : edges.some((e) => e.words === text.slice(n.start, n.end) && e.start <= n.start && n.end <= e.end) ? 'a page\'s number'
                        : n.end - n.start < 3 ? 'fewer than three characters' : 'of no currency';
        read.left.push({ family: 'AMOUNT', reason, start: n.start, end: n.end });
    }
    return read;
}

/** An e-mail address by its form: a local part, "@", and a host's labels to a top level of letters or of an IDNA's "xn--". */
const EMAIL = /(?<![\p{L}\p{M}\p{N}._%+'-])[\p{L}\p{M}\p{N}._%+'-]+@(?:[\p{L}\p{M}\p{N}](?:[\p{L}\p{M}\p{N}-]*[\p{L}\p{M}\p{N}])?\.)+(?:\p{L}{2,}|xn--[\p{L}\p{N}-]+)(?![\p{L}\p{M}\p{N}-])/gu;

/** A phone in the international form: "+", its country's code and number in groups parted by one space, dot or hyphen, or bracketed. */
const PHONE = /(?<![\p{L}\p{N}+])\+\p{Nd}+(?:(?:[ \u00a0.-]\(?|\(|(?<=\)))\p{Nd}+\)?)*(?![\p{L}\p{N}])/gu;

/** A card's digits by their form: 13 to 19 in one run, or in groups parted by one space or one hyphen each. */
const CARD = /(?<![\p{L}\p{N}])\p{Nd}{3,6}(?:([ -])\p{Nd}{3,6}(?:\1\p{Nd}{3,6}){1,4}|\p{Nd}{7,13})(?![\p{L}\p{N}])/gu;

/** An IBAN by its form: a country's two letters, two check digits, and up to 30 letters and digits, in groups of four or one run. */
const IBAN = /(?<![\p{L}\p{N}])[A-Z]{2}[0-9]{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?(?![\p{L}\p{N}])/gu;

/** A digit's value, any script's: Unicode writes every decimal digit in a run of whole tens from its zero. */
function digitValue(point: string): number {
    let zero = point.codePointAt(0)!;
    while (DIGIT.test(String.fromCodePoint(zero - 1))) zero -= 1;
    return (point.codePointAt(0)! - zero) % 10;
}

/** Whether digits pass the Luhn checksum a card's number carries. */
function luhn(digits: readonly number[]): boolean {
    let sum = 0;
    digits.slice().reverse().forEach((d, i) => { sum += i % 2 === 1 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d; });
    return sum % 10 === 0;
}

/** Whether an IBAN's letters and digits pass ISO 13616's check: its first four moved to its end, read in base 36, 1 modulo 97. */
function iban97(compact: string): boolean {
    let rest = 0;
    for (const ch of compact.slice(4) + compact.slice(0, 4)) {
        for (const digit of String(parseInt(ch, 36))) rest = (rest * 10 + Number(digit)) % 97;
    }
    return rest === 1;
}

/** The masking's detectors whose families a form here reads itself: their spans are never the inventory's. */
const READ_BY_FORM: ReadonlySet<string> = new Set(['email', 'card', 'iban', 'amount']);

/**
 * A page's values of the families but the names and the amounts: an e-mail, an international phone, a card and an IBAN by their forms
 * and checksums, a form whose checksum fails left out; a domain and the other identifiers, outside an e-mail, by the masking's own rules,
 * which alone tell them -- so that the inventory finds one the masking read and left in clear, never one its rules miss.
 */
export function othersOf(text: string): Read {
    const read: Read = { values: [], left: [] };
    for (const m of text.matchAll(EMAIL)) read.values.push({ family: 'EMAIL', reader: 'an e-mail\'s form', start: m.index, end: m.index + m[0].length });
    for (const m of text.matchAll(PHONE)) {
        const digits = [...m[0]].filter((ch) => DIGIT.test(ch)).length;
        if (digits >= 8 && digits <= 15) read.values.push({ family: 'PHONE', reader: 'an international phone\'s form', start: m.index, end: m.index + m[0].length });
    }
    for (const m of text.matchAll(CARD)) {
        const digits = [...m[0]].filter((ch) => DIGIT.test(ch)).map(digitValue);
        if (digits.length < 13 || digits.length > 19) continue;
        const place = { start: m.index, end: m.index + m[0].length };
        if (luhn(digits)) read.values.push({ family: 'CARD', reader: 'a card\'s checksum', ...place });
        else read.left.push({ family: 'CARD', reason: 'a card\'s digits failing its checksum', ...place });
    }
    for (const m of text.matchAll(IBAN)) {
        if (m[0].replaceAll(' ', '').length < 15) continue;
        // Its longest writing that passes the check: a group read past its end may be the text's next word.
        let writing = m[0];
        while (writing.replaceAll(' ', '').length > 15 && !iban97(writing.replaceAll(' ', ''))) writing = writing.replace(/ ?[A-Z0-9]{1,4}$/u, '');
        if (iban97(writing.replaceAll(' ', ''))) read.values.push({ family: 'IDENTIFIER', reader: 'an IBAN\'s checksum', start: m.index, end: m.index + writing.length });
        else read.left.push({ family: 'IDENTIFIER', reason: 'an IBAN\'s form failing its checksum', start: m.index, end: m.index + m[0].length });
    }
    const emails = read.values.filter((v) => v.family === 'EMAIL');
    for (const span of detectAll(text)) {
        if (READ_BY_FORM.has(span.detector) || emails.some((e) => e.start <= span.start && span.end <= e.end)) continue;
        read.values.push({ family: span.type as ExitFamily, reader: `the masking's rule (${span.detector})`, start: span.start, end: span.end });
    }
    return read;
}

/** The truth's passes, in their order: a place the first marks is its mention, the second's where the first marks none over it. */
const PASSES = ['A', 'B'] as const;

/**
 * A project's true mentions on the pages as sent, by document and page: the first pass's, and the second's where the first marks none
 * over it; each on the page sent from its start, one that runs past that page's end, across the cut, left out.
 */
function namesOf(corpus: string, project: Project, sent: ReadonlyMap<string, SentDocument>): Map<string, Read> {
    const out = new Map<string, Read>();
    const [first, second] = PASSES.map((pass) => readTruth(corpus, pass, project, false).map((mention) => ({ ...mention, pass })));
    const own = second!.filter((m) => !first!.some((f) => f.doc === m.doc && f.page === m.page && overlaps(f, m)));
    for (const mention of [...first!, ...own]) {
        const pages = sent.get(mention.doc)!.pages;
        const page = pages.findLastIndex((p) => p.label === mention.page && p.offset <= mention.start);
        const { offset, text } = pages[page]!;
        const key = `${mention.doc}\u0000${page + 1}`;
        const read = out.get(key) ?? { values: [], left: [] };
        const place = { start: mention.start - offset, end: Math.min(mention.end - offset, text.length) };
        if (mention.end - offset <= text.length) read.values.push({ family: mention.kind, reader: `the truth's pass ${mention.pass}`, ...place });
        else read.left.push({ family: mention.kind, reason: 'a mention across a page\'s cut', ...place });
        out.set(key, read);
    }
    return out;
}

/** What a code unit of a page as sent is in the core's text of it, by every alignment the text allows: white space, in clear, a tag's, either. */
const SPACE = 0;
const CLEAR = 1;
const TAGGED = 2;
const EITHER = 3;
const WHITE = /\s/u;

/** A run of the masked text in clear between two runs of tags: its characters and spaces, and the spaces before and after it, at the least. */
type Token = { readonly chars: string } | { readonly space: number };
type Stretch = { readonly lead: number; readonly tokens: readonly Token[]; readonly trail: number };

/**
 * A page's passages, in their order, as the stretches in clear between their runs of tags, the first and the last empty where a tag opens
 * or ends the page. The passages' cut trims each line and drops a blank one, so a space is one or more of the page's white space, and a
 * passage's end none or more; a tag is the page's text it stands for, one character at least; the clear text's escape is undone.
 */
function stretchesOf(passages: readonly string[]): Stretch[] {
    const out: Stretch[] = [];
    let tokens: Token[] = [];
    const close = () => {
        let s = 0;
        let e = tokens.length;
        while (s < e && 'space' in tokens[s]!) s += 1;
        while (e > s && 'space' in tokens[e - 1]!) e -= 1;
        const least = (list: readonly Token[]) => list.reduce((sum, t) => sum + ('space' in t ? t.space : 0), 0);
        out.push({ lead: least(tokens.slice(0, s)), tokens: tokens.slice(s, e), trail: least(tokens.slice(e)) });
        tokens = [];
    };
    const clear = (text: string) => {
        for (const m of unescapeLiterals(text).matchAll(/(\s+)|(\S+)/gu)) tokens.push(m[1] !== undefined ? { space: 1 } : { chars: m[2]! });
    };
    passages.forEach((text, i) => {
        if (i > 0) tokens.push({ space: 0 });
        const tags = [...parseTags(text), ...[...text.matchAll(/\[REDACTED\]/gu)].map((m) => ({ start: m.index, end: m.index + REDACTED.length }))]
            .sort((a, b) => a.start - b.start);
        let from = 0;
        for (const tag of tags) {
            clear(text.slice(from, tag.start));
            if (out.length === 0 || tokens.some((t) => 'chars' in t)) close();
            else tokens = [];
            from = tag.end;
        }
        clear(text.slice(from));
    });
    close();
    return out;
}

/** A page read for its stretches: where its white space runs, where its first and last characters are, and a stretch's end from a start. */
function pageOf(page: string) {
    const n = page.length;
    const units = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) units[i + 1] = units[i]! + (WHITE.test(page[i]!) ? 0 : 1);
    const spaceBefore = (at: number) => { let k = at; while (k > 0 && WHITE.test(page[k - 1]!)) k -= 1; return at - k; };
    const spaceAfter = (at: number) => { let k = at; while (k < n && WHITE.test(page[k]!)) k += 1; return k - at; };
    /** Where `s` placed at `at` ends, its lead and trail of white space held; -1 where it stands there in no way. */
    const endOf = (s: Stretch, at: number): number => {
        if (spaceBefore(at) < s.lead) return -1;
        let k = at;
        for (const t of s.tokens) {
            const w = 'chars' in t ? (page.startsWith(t.chars, k) ? t.chars.length : -1) : spaceAfter(k);
            if (w < 0 || ('space' in t && w < t.space)) return -1;
            k += w;
        }
        return spaceAfter(k) < s.trail ? -1 : k;
    };
    const first = spaceAfter(0);
    return { holds: (from: number, to: number) => units[to]! > units[from]!, first, last: Math.max(first, n - spaceBefore(n)), endOf };
}

/**
 * The stretches placed on the page, each at the first place it stands after the one before with a character between them for the tags,
 * the first at the page's first character and the last ending at its last; null where they stand on the page in no way. A stretch's end
 * grows with its start, so each first place leaves those after it the most room: none needs to be tried again.
 */
function placed(page: string, stretches: readonly Stretch[]): Array<readonly [number, number]> | null {
    const { holds, first, last, endOf } = pageOf(page);
    const head = stretches[0]!;
    const headEnd = head.tokens.length === 0 ? first : endOf(head, first);
    if (headEnd < 0 || (stretches.length === 1 && headEnd !== last)) return null;
    const out: Array<readonly [number, number]> = [[first, headEnd]];
    for (let i = 1; i < stretches.length; i++) {
        const s = stretches[i]!;
        const from = out[i - 1]![1];
        let place: readonly [number, number] | null = s.tokens.length === 0 ? [last, last] : null;
        const chars = s.tokens.length === 0 ? null : (s.tokens[0] as { readonly chars: string }).chars;
        for (let p = chars === null ? -1 : page.indexOf(chars, from); p !== -1 && place === null; p = page.indexOf(chars!, p + 1)) {
            const e = holds(from, p) ? endOf(s, p) : -1;
            if (e >= 0 && (i < stretches.length - 1 || e === last)) place = [p, e];
        }
        if (place === null) return null;
        out.push(place);
    }
    return out;
}

const reversed = (text: string): string => text.split('').reverse().join('');

/**
 * Each code unit of a page as the core's text stands for it, by every alignment of its passages the text allows: in clear where a stretch
 * has a place over it between its first and its last, a place that fits the stretches before at their first and those after at their
 * last; a tag's where it lies past one stretch's first end and before the next one's last start; either, both; white space, none.
 */
export function alignPage(page: string, passages: readonly string[]): Uint8Array {
    const stretches = stretchesOf(passages);
    const firsts = placed(page, stretches);
    const back = placed(reversed(page), stretches.slice().reverse().map((s) => ({
        lead: s.trail, trail: s.lead, tokens: s.tokens.slice().reverse().map((t) => ('chars' in t ? { chars: reversed(t.chars) } : t)),
    })));
    if (firsts === null || back === null) throw new Error('its passages stand on it in no way');
    const lasts = back.reverse().map(([s, e]) => [page.length - e, page.length - s] as const);
    const { endOf } = pageOf(page);
    const clear = new Uint8Array(page.length);
    const tagged = new Uint8Array(page.length);
    stretches.forEach((s, i) => {
        if (i > 0) tagged.fill(1, firsts[i - 1]![1], lasts[i]![0]);
        if (s.tokens.length === 0) return;
        const chars = (s.tokens[0] as { readonly chars: string }).chars;
        for (let p = firsts[i]![0]; p !== -1 && p <= lasts[i]![0]; p = page.indexOf(chars, p + 1)) {
            const e = endOf(s, p);
            if (e >= 0) clear.fill(1, p, e);
        }
    });
    const cover = new Uint8Array(page.length);
    for (let i = 0; i < page.length; i++) cover[i] = WHITE.test(page[i]!) ? SPACE : clear[i]! === 1 ? (tagged[i]! === 1 ? EITHER : CLEAR) : TAGGED;
    return cover;
}

/** The characters a value's state is read by: an amount's digits, any script's; any other value's letters, marks and digits. */
const COUNTED_CHARACTER = (family: ExitFamily): RegExp => (family === 'AMOUNT' ? DIGIT : /[\p{L}\p{M}\p{N}]/u);

/**
 * A value's state by its page's alignment: masked where a tag stands for each of its characters, in clear where none does, in part
 * between -- by every alignment the text allows; undetermined where one would set it otherwise than another.
 */
export function stateOf(cover: Uint8Array, page: string, place: Place, family: ExitFamily): State {
    const counted = COUNTED_CHARACTER(family);
    const seen = [0, 0, 0, 0];
    for (let i = place.start; i < place.end; i += pointAt(page, i).length || 1) if (counted.test(pointAt(page, i))) seen[cover[i]!]! += 1;
    const [, clear, tagged, either] = seen as [number, number, number, number];
    if (clear > 0 && tagged > 0) return 'in_part';
    if (either > 0) return 'undetermined';
    return tagged === 0 ? 'in_clear' : 'masked';
}

export type Counted = Readonly<Record<State, number>>;
const noneCounted = (): Record<State, number> => ({ masked: 0, in_clear: 0, in_part: 0, undetermined: 0 });

/** What the occurrences come to: every document matched, each value with its state, and the counts by family, document and reason. */
export type Occurrences = {
    readonly documents: ReadonlyArray<{ readonly document: string; readonly documentId: string; readonly version: number; readonly pages: number }>;
    readonly values: readonly Occurrence[];
    readonly byFamily: Readonly<Record<string, Counted>>;
    readonly byDocument: Readonly<Record<string, Readonly<Record<string, Counted>>>>;
    /** What the readers saw and left out, by family and reason, each where it stands in the core. */
    readonly leftOut: Readonly<Record<string, Counted>>;
    /** The writings of the values in clear, each with how many of its places are, the most first. */
    readonly inClear: ReadonlyArray<{ readonly family: string; readonly writing: string; readonly places: number }>;
};

/** Each page of the run's sources as the run sent it, with what its readers took and saw and left out: the truth's names, the amounts, the rest. */
function pagesRead(corpus: string, projects: readonly Project[]): Array<{ readonly document: SentDocument; readonly page: number; readonly text: string; readonly read: Read }> {
    const sent = sentDocuments(projects);
    const byId = new Map(sent.map((d) => [d.id, d]));
    const names = new Map(projects.flatMap((project) => [...namesOf(corpus, project, byId)]));
    return sent.flatMap((document) => document.pages.map((page, i) => {
        const others = othersOf(page.text);
        const named = names.get(`${document.id}\u0000${i + 1}`) ?? { values: [], left: [] };
        const amounts = amountsOf(page.text, [...others.values, ...named.values]);
        return { document, page: i + 1, text: page.text, read: { values: [...named.values, ...amounts.values, ...others.values], left: [...named.left, ...amounts.left, ...others.left] } };
    }));
}

/** Every value of the run's sources with its family and its place, read from the pages as the run sent them: what the checks look for. */
export function inventoryOf(corpus: string, projects: readonly Project[]): Value[] {
    return pagesRead(corpus, projects).flatMap(({ document, page, text, read }) => read.values.map((v) => ({ ...v, document: document.id, page, writing: text.slice(v.start, v.end) })));
}

/**
 * Every value of the run's sources and its state in the core: each document matched by the run's ingests, each of its pages read and
 * aligned with the passages of the document's newest version, which the database must hold for every page of text and for no other.
 */
export function occurrencesOf(input: { readonly corpus: string; readonly projects: readonly Project[]; readonly ingested: readonly Ingested[]; readonly passages: readonly StoredPassage[] }): Occurrences {
    const documents = documentsOf(sentDocuments(input.projects), input.ingested);
    const matched = new Map(documents.map((d) => [d.id, d]));
    const stored = new Map<string, StoredPassage[]>();
    for (const p of input.passages) {
        const list = stored.get(p.documentId) ?? [];
        list.push(p);
        stored.set(p.documentId, list);
    }
    for (const document of documents) {
        const own = stored.get(document.documentId) ?? [];
        if (own.some((p) => p.version !== document.version)) throw new Error(`${document.id}: the database holds a passage of another version than its newest, ${document.version}`);
        if (own.some((p) => p.page < 1 || p.page > document.pages.length)) throw new Error(`${document.id}: the database holds a passage of a page the run did not send`);
    }
    const values: Occurrence[] = [];
    const leftOut: Record<string, Record<State, number>> = {};
    for (const { document: sent, page, text, read } of pagesRead(input.corpus, input.projects)) {
        const document = matched.get(sent.id)!;
        const texts = (stored.get(document.documentId) ?? []).filter((p) => p.page === page).sort((a, b) => a.ordinal - b.ordinal).map((p) => p.text);
        let cover: Uint8Array;
        try {
            cover = alignPage(text, texts);
        } catch (error) {
            throw new Error(`${document.id}, page ${page}: ${(error as Error).message}`);
        }
        for (const v of read.values) values.push({ ...v, document: document.id, page, writing: text.slice(v.start, v.end), state: stateOf(cover, text, v, v.family) });
        for (const l of read.left) (leftOut[`${l.family}: ${l.reason}`] ??= noneCounted())[stateOf(cover, text, l, l.family)] += 1;
    }
    const byFamily: Record<string, Record<State, number>> = Object.fromEntries(EXIT_FAMILIES.map((f) => [f, noneCounted()]));
    const byDocument: Record<string, Record<string, Record<State, number>>> = {};
    const inClear = new Map<string, { readonly family: string; readonly writing: string; places: number }>();
    for (const v of values) {
        byFamily[v.family]![v.state] += 1;
        ((byDocument[v.document] ??= {})[v.family] ??= noneCounted())[v.state] += 1;
        if (v.state !== 'in_clear') continue;
        const key = `${v.family}\u0000${v.writing}`;
        const seen = inClear.get(key) ?? { family: v.family, writing: v.writing, places: 0 };
        seen.places += 1;
        inClear.set(key, seen);
    }
    return {
        documents: documents.map((d) => ({ document: d.id, documentId: d.documentId, version: d.version, pages: d.pages.length })),
        values, byFamily, byDocument, leftOut,
        inClear: [...inClear.values()].sort((a, b) => b.places - a.places || a.writing.localeCompare(b.writing)),
    };
}

/** An amount's number as a text may write it with no currency or sign: its writing from its first digit to its last. */
export const numberOf = (writing: string): string => writing.replace(/^[^\p{Nd}]+|[^\p{Nd}]+$/gu, '');

/**
 * The writings of the values the masking missed, in clear or in part where they stand in the core's text, an amount's number too as a
 * text writes it with no currency: a place found by one of them is a value the masking missed; by another, a word the masking masks.
 */
export function missedWritings(values: readonly Occurrence[]): Set<string> {
    return new Set(values.filter((v) => v.state === 'in_clear' || v.state === 'in_part').flatMap((v) => (v.family === 'AMOUNT' ? [v.writing, numberOf(v.writing)] : [v.writing])));
}
