// Every deterministic detector, run on the whole text (the NER alone goes by windows), and the version of what they read,
// for masked_by. The spans may overlap one another: the pipeline's precedence decides which writes the tag
// (services/masker/src/pipeline/readings.ts).

import { createHash } from 'node:crypto';
import { DETECTOR_CATEGORY, coverageOf, type DetectorName, type DetectorSpan } from './types.ts';
import { aBareNumber, anAmount, detectAmounts, writtenAsMoney } from './amount.ts';
import { detectCards } from './card.ts';
import { LEGAL_FORMS } from '../tags/lexicon.ts';
import { detectDomains } from './domain.ts';
import { detectEmails, detectEmailsWrittenAt } from './email.ts';
import { detectIdentifiers, IBAN_LENGTHS } from './identifiers.ts';
import { detectIpAddresses } from './ip.ts';
import { BREAK_CHAR, type DigitsView, INERT, LABEL_BREAKS, fitsOneByte, inOneByte, isSpace, nfkcDigits, nfkcMarks, readDigits } from './separators.ts';
import { headedCells, type HeadedCell, type Header } from './table.ts';
import { Overlapping, type OverlapWork } from './overlaps.ts';
import { PUBLIC_SUFFIX_LIST } from './publicSuffix.ts';
import { COMMON_FIRST_NAMES, COMMON_WORDS, FUNCTION_WORDS, NAME_HOMOGRAPHS } from './words.ts';
import { COMPACT_SCALES, PERCENT_WORDS_AFTER, PERCENT_WORDS_BEFORE } from './cldrTables.ts';

export type { DetectorSpan, DetectorName } from './types.ts';

/** Between two pieces read apart: more line breaks than a label reaches, so no label reads the next piece. */
const APART = '\n'.repeat(LABEL_BREAKS + 1);
/**
 * What a header's cell may be read as and still be a header's: a domain ("Patient.ID", ".id" a domain's suffix). A company, a place, a
 * speaker, a payee or a merchant there is the model's to read, which reads no header apart.
 */
const NO_VALUE: ReadonlySet<DetectorName> = new Set(['domain']);

/**
 * Every detector on pieces of the text, each after its prefix, in one text, set apart, so that their reading costs their length: a span inside
 * a piece is the piece's, at its offsets, with its index; one in a prefix or past its piece is none. The pieces are cut from the digits' view and
 * read in two texts, those that fit one byte a character copied so: one character past a byte makes a whole text's reading slower.
 */
function detectApart(view: string, pieces: ReadonlyArray<{ readonly start: number; readonly end: number; readonly prefix: string }>): Array<{ readonly span: DetectorSpan; readonly piece: number }> {
    const wide = pieces.map((piece) => !fitsOneByte(piece.prefix) || !fitsOneByte(view.slice(piece.start, piece.end)));
    const out: Array<{ readonly span: DetectorSpan; readonly piece: number }> = [];
    for (const twoBytes of [false, true]) {
        const ids = pieces.flatMap((_, k) => (wide[k] === twoBytes ? [k] : []));
        if (ids.length === 0) continue;
        let read = '';
        const at: number[] = [];
        for (const k of ids) {
            const piece = pieces[k]!;
            read += `${read === '' ? '' : APART}${piece.prefix}`;
            at.push(read.length);
            read += view.slice(piece.start, piece.end);
        }
        for (const s of detectText(twoBytes ? read : inOneByte(read))) {
            // The piece the span starts in, found by halves.
            let lo = 0, hi = at.length - 1;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (at[mid]! <= s.start) lo = mid;
                else hi = mid - 1;
            }
            const piece = pieces[ids[lo]!]!;
            if (s.start < at[lo]! || s.end > at[lo]! + piece.end - piece.start) continue;
            const shift = piece.start - at[lo]!;
            out.push({ span: { ...s, start: s.start + shift, end: s.end + shift }, piece: ids[lo]! });
        }
    }
    // In the pieces' order, as one reading of them all gave the spans.
    return out.sort((a, b) => a.piece - b.piece);
}

/** A label's typographic quotes and apostrophes as ASCII's, which no label's words hold: a cell's prefix read in one byte. */
const TYPOGRAPHIC = /[\u2018\u2019\u201c\u201d]/gu;
const asPrefix = (label: string) => `${label.replace(TYPOGRAPHIC, (ch) => (ch === '\u2018' || ch === '\u2019' ? "'" : '"'))}: `;

/** A character that is no line break: what a header's label is read as inert marks for, one for each of its UTF-16 units. */
const NOT_A_BREAK = new RegExp(`(?!${BREAK_CHAR}).`, 'gsu');
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * Whether every letter and digit of a cell stands under one of the spans read in it -- of the Basic Multilingual Plane: one past it is two
 * UTF-16 units, neither of which reads as a letter or a digit, so a cell that holds one beside its value counts as covered, its value read
 * as the colon reads it.
 */
function covered(written: string, cell: { readonly start: number; readonly end: number }, spans: readonly DetectorSpan[]): boolean {
    if (spans.length === 0) return false;
    // One sweep: the spans by their starts, and how far those started so far reach.
    const sorted = [...spans].sort((a, b) => a.start - b.start);
    let next = 0;
    let reach = -1;
    for (let p = cell.start; p < cell.end; p++) {
        while (next < sorted.length && sorted[next]!.start <= p) reach = Math.max(reach, sorted[next++]!.end);
        if (p >= reach && LETTER_OR_DIGIT.test(written[p]!)) return false;
    }
    return true;
}

/** The index of the last of `cells`, in the text's order, that starts at or before `at`, found by halves; -1 where none does. */
function lastAtOrBefore(cells: ReadonlyArray<{ readonly start: number }>, at: number): number {
    let lo = -1, hi = cells.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (cells[mid]!.start <= at) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

/**
 * Every detector on the text as written and, where it holds digits NFKC writes, on their two views (separators.ts, nfkcDigits, then
 * nfkcMarks), each joined to what was read before it (joined), whose searches count their steps on `work` for the lessons. A value the
 * text shows as written is read as written, never lost to a mark a view reads into it, and a value a mark cut short is read whole.
 */
export function detectAll(text: string, work?: OverlapWork, asking = false): DetectorSpan[] {
    const all = detectAllOf(text);
    // The sums a free label may name (types.ts, ask) handed on only to a caller that asks the model of them (pipeline/mask.ts).
    const written = asking ? all : all.filter((s) => s.ask === undefined);
    const digits = nfkcDigits(text);
    if (digits === null) return written;
    const read = joined(text, written, digits, false, work);
    const marks = nfkcMarks(text);
    return marks === null ? read : joined(text, read, marks, true, work);
}

/** The first index of a list by start that starts at or past `at`, by halves. */
function firstFrom<T extends { readonly start: number }>(list: readonly T[], at: number): number {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid]!.start < at) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

/**
 * A view's spans joined to those read before, each taken where it overlaps none; where the digits' view reads a run no letter touches and shares
 * no number with them; or where it reads no run as digits and holds each, all of its rule, as more ("USD 1250.50¹" over "USD 1250"): those it
 * overlaps then gone.
 */
function joined(text: string, before: readonly DetectorSpan[], view: DigitsView, marks: boolean, work?: OverlapWork): DetectorSpan[] {
    // The spans read before, by their start, searched for those each view's span overlaps whatever their lengths (overlaps.ts).
    const overlapping = new Overlapping([...before].sort((a, b) => a.start - b.start));
    const dropped = new Set<DetectorSpan>();
    const added: DetectorSpan[] = [];
    for (const span of detectAllOf(view.text)) {
        const viewed = { ...span, start: view.start[span.start]!, end: view.end[span.end]! };
        const over = overlapping.of(viewed, work);
        let unseen = over.length === 0;
        const sharesANumber = over.some((w) => /\p{N}/u.test(text.slice(Math.max(w.start, viewed.start), Math.min(w.end, viewed.end))));
        const first = firstFrom(view.runs, viewed.start);
        for (let k = first; !marks && !unseen && !sharesANumber && k < view.runs.length && view.runs[k]!.start < viewed.end; k++) unseen = view.runs[k]!.apart;
        const readsNoDigit = first >= view.runs.length || view.runs[first]!.start >= viewed.end;
        if (!unseen && readsNoDigit && over.every((w) => w.detector === viewed.detector && viewed.start <= w.start && w.end <= viewed.end)
            && over.some((w) => w.end - w.start < viewed.end - viewed.start)) unseen = true;
        if (!unseen) continue;
        added.push(viewed);
        for (const w of over) dropped.add(w);
    }
    if (added.length === 0) return [...before];
    return [...before.filter((w) => !dropped.has(w)), ...added].sort((a, b) => a.start - b.start || b.end - a.end);
}

function detectAllOf(written: string): DetectorSpan[] {
    const { cells, headers, free } = headedCells(written);
    return asking(written, free, detectHeaded(written, cells, headers));
}

/**
 * The cells under a free label (table.ts, free) that no reading holds, each one number whole: asked of the model, its label with the column's
 * first such value -- one text a label --, an amount where the model reads that value so (types.ts, ask), a header in any language; handed
 * on beside the other readings, which it moves nothing of.
 */
function asking(written: string, free: readonly HeadedCell[], spans: DetectorSpan[]): DetectorSpan[] {
    if (free.length === 0) return spans;
    const view = readDigits(written);
    const read = coverageOf(written.length, spans);
    const asked = new Map<string, { readonly text: string; readonly from: number }>();
    for (const cell of free) {
        if (read(cell.start, cell.end) || !anAmount(view, cell.start, cell.end)) continue;
        const label = cell.labels[0]!;
        let ask = asked.get(label);
        if (ask === undefined) {
            const prefix = asPrefix(label);
            ask = { text: `${prefix}${written.slice(cell.start, cell.end)}`, from: prefix.length };
            asked.set(label, ask);
        }
        spans.push({ start: cell.start, end: cell.end, type: 'AMOUNT', detector: 'amount', category: 'amount', ...(aBareNumber(view, cell.start, cell.end) ? { guess: true as const } : {}), ask });
    }
    return spans.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** The detectors on a text whose tables the reader read: `cells` under their columns' roles, `headers` their headers. */
function detectHeaded(written: string, cells: readonly HeadedCell[], headers: readonly Header[]): DetectorSpan[] {
    if (cells.length === 0) return detectText(written);
    // A header's line read alone: one whose cell is a value whole is a row of a sheet of keys and values, no header ("Address", a tab, "12
    // High Street" over the rest of the address; "Account number", a tab, "48271639"), and its table is read as text. A value inside a
    // header's cell is its example or its unit, and the header stays one ("Phone (e.g. 07700 900123)", "Credit limit (£000)").
    const holdsAValue = new Uint8Array(headers.length);
    const view = readDigits(written);
    const onHeaders = detectApart(view, headers.map((h) => ({ start: h.start, end: h.end, prefix: '' })));
    const headerCells = headers.flatMap((header) => header.cells);
    for (const { span, piece } of onHeaders) {
        if (NO_VALUE.has(span.detector)) continue;
        const at = lastAtOrBefore(headerCells, span.start);
        const cell = headerCells[at];
        if (cell !== undefined && cell.start === span.start && cell.end === span.end) holdsAValue[piece] = 1;
        // A value that runs from one of the line's cells into the next is a row's too, never a header's: "Amount: GBP", a tab,
        // "980.00" over "Tax: GBP", a tab, "196.00" are two rows, the first one's sum read as the second's is.
        const last = headerCells[lastAtOrBefore(headerCells, span.end - 1)];
        if (cell !== undefined && last !== undefined && last !== cell && span.start < cell.end && span.end > last.start) holdsAValue[piece] = 1;
    }
    const candidates = cells.filter((cell) => cell.table < 0 || holdsAValue[cell.table] === 0);
    if (candidates.length === 0) return detectText(written);
    // The cells, each read after the texts its column's header is read as (table.ts), "<label>: <cell>".
    const pieces: Array<{ readonly start: number; readonly end: number; readonly prefix: string }> = [];
    const owner: number[] = [];
    candidates.forEach((cell, k) => {
        for (const label of cell.labels) {
            pieces.push({ start: cell.start, end: cell.end, prefix: asPrefix(label) });
            owner.push(k);
        }
    });
    const inCandidate: DetectorSpan[][] = candidates.map(() => []);
    for (const { span, piece } of detectApart(view, pieces)) inCandidate[owner[piece]!]!.push(span);
    // A cell under a column a money word names, its value one number whole in any writing, is an amount: the column says so (amount.ts). A
    // number written bare is a guess, a code's writing as much as a sum's: the model's reading of it whole, of a family whose tag hides it and
    // the profile masks, takes it (types.ts, guess).
    candidates.forEach((cell, k) => {
        if (cell.money && anAmount(view, cell.start, cell.end)) {
            inCandidate[k]!.push({ start: cell.start, end: cell.end, type: 'AMOUNT', detector: 'amount', category: 'amount', ...(aBareNumber(view, cell.start, cell.end) ? { guess: true as const } : {}) });
        }
    });
    // THE PERMISSION, its second half (table.ts): a cell of a sheet whose mark prose writes too is read only as a value
    // whole, every letter and digit of it under the values its label read -- a clause between two commas holds a number
    // as part of what it says, a sheet's cell holds the value alone. And such a sheet none of whose cells is a value whole
    // is none: its lines are read as text, its header's labels too, as a header that holds a value is.
    const whole = new Uint8Array(headers.length);
    candidates.forEach((cell, k) => {
        if (cell.whole && !covered(written, cell, inCandidate[k]!)) inCandidate[k] = [];
        else if (cell.whole && cell.table >= 0) whole[cell.table] = 1;
    });
    // A key's line a sheet takes for a line of its header (table.ts, keyAndValue) is the sheet's header where its mark stands bare, as a
    // spreadsheet's export writes one, and the sheet holds two rows or reads a value under it, and, its header's first line, wherever the
    // sheet reads a value under it: a word beside a place's label is a column's name as often as a town ("City,Name" over towns). It is a
    // key's line over one row that reads none, and where a space follows its mark, as a hand writes a record ("Name, Ann Lee" over "City,
    // Leeds"); a Markdown sheet's or a tab sheet's header never, the line's own rule reading it (table.ts).
    candidates.forEach((cell, k) => {
        if (cell.table >= 0 || inCandidate[k]!.length === 0) return;
        const t = lastAtOrBefore(headers, cell.start);
        if (t < 0 || cell.start >= headers[t]!.end || !headers[t]!.prose) return;
        const reads = whole[t] === 1;
        // A quoted value's mark stands before its quote: 'City, "Bath"' is written with a space after its mark, a record's, as "City, Bath" is.
        const quoted = written[cell.start - 1] === '"' || written[cell.start - 1] === "'";
        const bare = !isSpace(written[cell.start - (quoted ? 2 : 1)]!);
        const first = cell.start < headers[t]!.firstLineEnd;
        if ((bare && (headers[t]!.rows > 1 || reads)) || (first && reads)) inCandidate[k] = [];
    });
    const asText = (t: number) => holdsAValue[t] === 1 || (headers[t]!.prose && whole[t] === 0);
    const keep = candidates.map((cell) => cell.table < 0 || !asText(cell.table));
    const read = candidates.filter((_, k) => keep[k]);
    const inCell = inCandidate.filter((_, k) => keep[k]);
    if (read.length === 0) return detectText(written);
    // The labels of a table's header are read as inert marks where the text is read around them, one for each UTF-16 unit of a label, and
    // as they stand on the header's line alone: a label at a header's end would read the first cell of the row under it, another column's
    // ("Total amount" over "1,274" beside "Total items"). The header's other cells stay in the text, read in their context: a label on the
    // line above reads the first of them ("Account number:" over a row taken for a header).
    let text = '';
    let from = 0;
    headers.forEach((header, t) => {
        if (asText(t)) return;
        for (const c of header.labelled) {
            // A header's cell quoted over lines keeps its breaks: the text's lines stay its lines. And each of its UTF-16 units is a mark of
            // its own, so that the text read keeps the written text's length: one mark for an emoji's two units would move every span after it.
            text += written.slice(from, c.start) + written.slice(c.start, c.end).replace(NOT_A_BREAK, (ch) => INERT.repeat(ch.length));
            from = c.end;
        }
    });
    text += written.slice(from);
    // Each table read, from its header to its last row: a register's sums under 1,000 are read outside them alone (amount.ts, detectAmounts).
    const tables = headers.flatMap((header, t) => (asText(t) ? [] : [{ start: header.start, end: header.rowsEnd }]));
    const found = detectText(text, (start) => start < (tables[lastAtOrBefore(tables, start)]?.end ?? 0));
    // The lines between a header and its first row read as the text read them, its labels in view: a value there is no cell, and its label
    // on the header's line reads it as the prose does ("Sort code" over "20-00-00" between a header and its rows, which the inert marks would
    // hide). Only those lines' spans are taken: a cell's value is its column's.
    const gaps = headers.flatMap((header, t) => (asText(t) || header.gapEnd === null ? [] : [{ start: header.start, end: header.gapEnd, prefix: '', after: header.end }]));
    // Each once: a gap's line that holds its own label is read by the text too.
    const inText = new Set(found.map((s) => `${s.detector}:${s.start}:${s.end}`));
    for (const { span, piece } of detectApart(view, gaps)) {
        const at = `${span.detector}:${span.start}:${span.end}`;
        if (span.start >= gaps[piece]!.after && !inText.has(at)) {
            inText.add(at);
            found.push(span);
        }
    }
    // What the header's line alone read inside a label, a name the mark hides from the text ("City of London" as a
    // label).
    const labelled = headers.flatMap((header, t) => (asText(t) ? [] : header.labelled));
    for (const { span } of onHeaders) {
        const cell = labelled[lastAtOrBefore(labelled, span.start)];
        if (cell !== undefined && cell.start <= span.start && span.end <= cell.end) found.push(span);
    }
    const ofCells: DetectorSpan[] = inCell.flat();
    const valuedBy: Array<Set<DetectorName> | undefined> = inCell.map((spans) => (spans.length === 0 ? undefined : new Set(spans.map((s) => s.detector))));
    // A labelled column decides its value's role: a value of the text's own reading that carries an identity and runs out of a cell whose
    // reading after its label found a value gives way to it -- an account and a count beside it ("48271639", a tab, "27") are no phone --,
    // unless it is that value read with more of the row, from cells no label read, the cell's one value, of its detector: a phone whose area
    // code has a column of its own ("Area code" over "212", "Phone" over "555-0184"), or whose groups a tab joins. Two cells' values are never one.
    const withValues = read.flatMap((cell, k) => (valuedBy[k] === undefined ? [] : [{ cell, by: valuedBy[k]! }]));
    const runsOut = (s: DetectorSpan) => {
        if (s.canonical === undefined || withValues.length === 0) return false;
        // The first cell with a value that ends after the span starts, found by halves; the cells stand in the text's
        // order.
        let lo = 0, hi = withValues.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (withValues[mid]!.cell.end <= s.start) lo = mid + 1;
            else hi = mid;
        }
        const first = withValues[lo];
        if (first === undefined || first.cell.start >= s.end) return false;
        if (first.cell.start <= s.start && s.end <= first.cell.end) return false;
        const second = withValues[lo + 1];
        if (second !== undefined && second.cell.start < s.end) return true;
        return !(first.by.size === 1 && first.by.has(s.detector));
    };
    const kept = found.filter((s) => !runsOut(s));
    // One the text gave already is not given twice.
    const key = (s: DetectorSpan) => `${s.detector}:${s.start}:${s.end}`;
    const seen = new Set(kept.map(key));
    for (const s of ofCells) {
        if (seen.has(key(s))) continue;
        seen.add(key(s));
        kept.push(s);
    }
    return kept.sort((a, b) => a.start - b.start || b.end - a.end);
}

/**
 * Every detector on one text, its tables read as text: the rules with a check, each reading a closed form, and the account and the sort
 * code, which hold the floor; each span under its rule's category (DETECTOR_CATEGORY). A company, a place, a speaker, a payee, a merchant, an
 * address, a date of birth and a phone are the model's to read, each with its own label.
 */
function detectText(written: string, reached?: (start: number, end: number) => boolean): DetectorSpan[] {
    // Every detector reads the digits' view of the text (separators.ts, readDigits): the text's own offsets, each digit of
    // another script and each fullwidth form read as ASCII, so a value in Arabic-Indic or fullwidth digits is the same
    // value, and the same identity, as in ASCII.
    const text = readDigits(written);
    // A run of digit groups is read around the values of fixed form in it, so that no value runs on into the next: the
    // account and a VAT number's branch around the cards, the other identifiers and the amounts written as money
    // (identifiers.ts). A bare number the amount detector read for its context, "960123 an hour", "6819 GBP", is handed to
    // none: it may be an account's last group, and precedence decides.
    const cards = detectCards(text);
    const amounts = detectAmounts(text, reached);
    const money = amounts.filter((a) => writtenAsMoney(text.slice(a.start, a.end)));
    const domains = detectDomains(text);
    return [...detectEmails(text), ...detectEmailsWrittenAt(text, domains), ...domains, ...detectIdentifiers(text, [...cards, ...money]), ...cards,
        ...amounts, ...detectIpAddresses(text)]
        .map((s) => ({ ...s, category: DETECTOR_CATEGORY[s.detector] }))
        .sort((a, b) => a.start - b.start || b.end - a.end);
}

/** The jurisdictions the detectors read: identifiers of these, and the national shapes of a phone's key. */
export const JURISDICTIONS = Object.freeze(['US', 'GB'] as const);

/**
 * What the detectors read, as data: the Public Suffix List's revision and digest, the jurisdictions, and a digest of the word lists they and
 * the pipeline read -- words.ts's, the legal forms, the runtime's compact scales and its words for a percentage, the IBAN lengths: two
 * maskers whose detectors read different data are two maskers. A list held in a detector's own code (street types, currency words, triggers)
 * is code, versioned by the pipeline's version in masked_by.
 */
export type DetectorsData = { readonly publicSuffixList: string; readonly jurisdictions: string; readonly lists: string };

export const DETECTORS_DATA: DetectorsData = Object.freeze({
    publicSuffixList: `${PUBLIC_SUFFIX_LIST.version}/${PUBLIC_SUFFIX_LIST.commit}/${PUBLIC_SUFFIX_LIST.sha256}`,
    jurisdictions: JURISDICTIONS.join('+'),
    lists: createHash('sha256').update(JSON.stringify({
        functionWords: [...FUNCTION_WORDS].sort(),
        commonWords: [...COMMON_WORDS].sort(),
        commonFirstNames: [...COMMON_FIRST_NAMES].sort(),
        nameHomographs: [...NAME_HOMOGRAPHS].sort(),
        legalForms: LEGAL_FORMS.map((f) => [f.code, ...f.words].join('|')).sort(),
        compactScales: [...COMPACT_SCALES],
        percentWords: { after: [...PERCENT_WORDS_AFTER], before: [...PERCENT_WORDS_BEFORE] },
        ibanLengths: Object.entries(IBAN_LENGTHS).sort(),
    })).digest('hex'),
});
