// The first stage's cut: a document version's masked pages, in their order, cut on their structure into the passages its first stage
// stores -- runs of prose and tables --, every line of cells counted in the census of the tables' lines (core.table_lines), and the
// forms the text writes as one (core.written_as_one). No model: the cut is the text's own. A line of cells holds the separator ` | `,
// two cells or more, so that a label and its value are a row as much as a statement's; a run of prose is cut at a line's end into
// passages of at most PASSAGE_UNITS characters, a longer line at its last space before the bound, never inside a tag or a word; a table past
// TABLE_UNITS is cut at a line's end into passages that keep its number. Characters are counted in code points, as the stores count
// them. Deterministic, so that a first stage run again cuts what it cut before, and the fingerprint it names (fingerprint.ts) is the
// one its stored rows give back (core.source_fingerprint). cut.test.ts holds each rule.

import { insideAWord } from '../../../../../packages/gbtag/src/index.ts';
import { CELL_SEPARATOR, MOST_STRETCH_UNITS, MOST_STRETCH_WORDS, firstWords, lastWords, type TextInPlace } from '../../../../../packages/masker-wire/src/index.ts';
import { NAME_TAG } from '../../schema/columns.ts';
import { codePoints, handlesOf } from './derived.ts';

/** The most characters a passage of prose holds: a paragraph's measure, for a vector that says one thing. */
export const PASSAGE_UNITS = 1_200;

/** The most characters a passage of a table holds before the table is cut in two: a table is read whole where it can be. */
export const TABLE_UNITS = 6_000;

/** The most cells a line of the census holds (table_lines_cells_chk): a line of more keeps the rest in its last cell, unsplit. */
export const MAX_LINE_CELLS = 200;

/** A page of a version as the first stage cuts it: its number, its masked text, and the namespace of the write that masked it. */
export type MaskedPage = { readonly page: number; readonly text: string; readonly tier3Ns: string };

/** A line of a table: its table's number and its own in the document, its cells, and where it lies in its passage, [start, end). */
export type CutLine = { readonly tableNo: number; readonly lineNo: number; readonly cells: readonly string[]; readonly start: number; readonly end: number };

/** A passage as the cut gives it: its place, its page, its text, whether it is a table and its lines, its page's write, its tags. */
export type CutPassage = {
    readonly ordinal: number; readonly page: number; readonly text: string; readonly isTable: boolean; readonly tier3Ns: string;
    /** The identities its text names, strict Tier 1 and 2 tags, each once in code-point order (derived.ts, handlesOf): what its row's tags hold. */
    readonly tags: readonly string[];
    readonly lines: readonly CutLine[];
};

/** A pair of forms the text writes as one: a name's tag, and right after it, in brackets, its short form. */
export type WrittenForm = { readonly longForm: string; readonly shortForm: string };

/** The cut of a version: its passages in order, and the forms written as one, each pair once. */
export type Cut = { readonly passages: readonly CutPassage[]; readonly forms: readonly WrittenForm[] };

const NAME = NAME_TAG.pattern.slice(1, -1);
/** A name's tag, then a bracket holding a tag or one short word in clear (at least two capitals: an acronym, not a word or a year). */
const WRITTEN_AS_ONE = new RegExp(`(${NAME})\\s*\\(\\s*(${NAME}|\\p{Lu}[\\p{L}&]{1,9})\\s*\\)`, 'gu');

/** Whether a line is a row of cells: two cells or more. */
export function isCellLine(line: string): boolean {
    return line.includes(CELL_SEPARATOR);
}

/** A line's cells, each trimmed, at most MAX_LINE_CELLS: a longer line keeps its tail, unsplit, in its last cell. */
export function cellsOf(line: string): string[] {
    const cells = line.split(CELL_SEPARATOR).map((cell) => cell.trim());
    if (cells.length <= MAX_LINE_CELLS) return cells;
    return [...cells.slice(0, MAX_LINE_CELLS - 1), cells.slice(MAX_LINE_CELLS - 1).join(CELL_SEPARATOR)];
}

type Block = { readonly kind: 'prose' | 'table'; readonly lines: readonly string[] };

/** A page's blocks: runs of prose, ended by a blank line or a table, and tables, each a run of lines of cells. */
function blocksOf(text: string): Block[] {
    const blocks: Block[] = [];
    let kind: Block['kind'] | null = null;
    let lines: string[] = [];
    const end = () => {
        if (kind !== null && lines.length > 0) blocks.push({ kind, lines });
        kind = null;
        lines = [];
    };
    for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
        const line = raw.trim();
        if (line === '') { end(); continue; }
        const lineKind = isCellLine(line) ? 'table' : 'prose';
        if (lineKind !== kind) end();
        kind = lineKind;
        lines.push(line);
    }
    end();
    return blocks;
}

/**
 * A line longer than the bound, in pieces of at most `bound` code points: each cut at the last space before the bound, where the
 * stretch has one past its first character, else before the tag the bound falls in, else where the last word before the bound ends --
 * a word cut in two would be a phrase no entry of its page shows --, else, the stretch one word, where that word ends past the bound.
 */
function piecesOf(line: string, bound: number): string[] {
    const points = [...line];
    const pieces: string[] = [];
    let from = 0;
    while (points.length - from > bound) {
        let cut = -1;
        for (let i = from + bound; i > from; i--) {
            if (points[i] === ' ') { cut = i; break; }
        }
        if (cut < 0) {
            const open = points.lastIndexOf('[', from + bound - 1);
            const close = open >= from ? points.indexOf(']', open) : -1;
            cut = open > from && (close < 0 || close >= from + bound) ? open : from + bound;
            while (cut > from + 1 && insideAWord(points[cut - 1], points[cut])) cut -= 1;
            if (cut === from + 1 && insideAWord(points[cut - 1], points[cut])) {
                cut = from + bound;
                while (cut < points.length && insideAWord(points[cut - 1], points[cut])) cut += 1;
            }
        }
        pieces.push(points.slice(from, cut).join('').trimEnd());
        from = cut;
        while (points[from] === ' ') from++;
    }
    if (from < points.length) pieces.push(points.slice(from).join(''));
    return pieces.filter((piece) => piece !== '');
}

/**
 * A run of lines in passages of at most `bound` characters, cut at a line's end. A line of prose past the bound is cut on its own
 * (piecesOf); a line of cells never is, since its pieces would be no row: it is a passage of its own, within a page's bound, which
 * the masker holds far under the passages' (MAX_CONTENT_UNITS against passages_text_chk).
 */
function runsOf(lines: readonly string[], bound: number, kind: Block['kind']): string[][] {
    const runs: string[][] = [];
    let run: string[] = [];
    let units = 0;
    for (const line of lines) {
        const length = codePoints(line);
        if (length > bound) {
            if (run.length > 0) runs.push(run);
            if (kind === 'prose') for (const piece of piecesOf(line, bound)) runs.push([piece]);
            else runs.push([line]);
            run = [];
            units = 0;
            continue;
        }
        const joined = run.length === 0 ? length : units + 1 + length;
        if (joined > bound) {
            runs.push(run);
            run = [line];
            units = length;
        } else {
            run.push(line);
            units = joined;
        }
    }
    if (run.length > 0) runs.push(run);
    return runs;
}

/** A passage as its document's text is read around it: its page, its text and whether it is a table's. */
export type PlacedPassage = { readonly page: number; readonly text: string; readonly isTable: boolean };

/**
 * What stood between two passages of a document that follow one another, read off them: a line's end; but between two pieces of one line past
 * the bound (piecesOf), the space it was cut at, or nothing where the first holds none. They are two pieces where each is prose of one page, the
 * first a line alone with no room left for the next one's first word.
 */
export function seamOf(before: PlacedPassage, after: PlacedPassage): '' | ' ' | '\n' {
    const word = /^\S*/u.exec(after.text)![0];
    if (before.page !== after.page || before.isTable || after.isTable || before.text.includes('\n') || codePoints(before.text) + 1 + codePoints(word) <= PASSAGE_UNITS) return '\n';
    return before.text.includes(' ') || insideAWord([...before.text].at(-1), [...after.text][0]) ? ' ' : '';
}

/**
 * The passages of a document that follow one another, each in its place: beside it the words of those around it, as many as a stretch of a name
 * that touches it may hold outside it, in words and in code points, from as many passages at the most and cut at the edge of a unit of a word
 * (unitsOf), so that an erasure reads whole a name the cut left in two or more, and each part of a place is one text of the wire whatever its words' lengths.
 */
export function placesOf(passages: readonly PlacedPassage[]): TextInPlace[] {
    const [most, units] = [MOST_STRETCH_WORDS - 1, MOST_STRETCH_UNITS - 1];
    const beside = (i: number, step: 1 | -1): string => {
        let text = '';
        for (let j = i + step, words = 0, points = 0, whole = true; whole && passages[j] !== undefined && words < most && Math.abs(j - i) <= most; j += step) {
            const seam = step === 1 ? seamOf(passages[j - 1]!, passages[j]!) : seamOf(passages[j]!, passages[j + 1]!);
            const room = units - points - seam.length;
            if (room < 0) break;
            const own = passages[j]!.text;
            const end = step === 1 ? firstWords(own, most - words, room) : lastWords(own, most - words, room);
            text = step === 1 ? `${text}${seam}${end.text}` : `${end.text}${seam}${text}`;
            words += end.words;
            points += seam.length + codePoints(end.text);
            whole = end.text.length === own.length;
        }
        return text;
    };
    return passages.map((p, i) => ({ before: beside(i, -1), text: p.text, after: beside(i, 1) }));
}

/** The forms a text writes as one, each pair once: a tag beside a tag of its own type, or beside an acronym left in clear. */
export function writtenAsOne(text: string): WrittenForm[] {
    const forms = new Map<string, WrittenForm>();
    for (const match of text.matchAll(WRITTEN_AS_ONE)) {
        const longForm = match[1];
        const shortForm = match[3];
        if (longForm === undefined || shortForm === undefined || shortForm === longForm) continue;
        if (shortForm.startsWith('[')) {
            // A tag of another type is another kind of thing named beside it, not its short form.
            if (shortForm.slice(0, -18) !== longForm.slice(0, -18)) continue;
        } else if ((shortForm.match(/\p{Lu}/gu) ?? []).length < 2) {
            continue;
        }
        forms.set(`${longForm}\u0000${shortForm}`, { longForm, shortForm });
    }
    return [...forms.values()];
}

/** A version's pages, in their order, cut into its passages and its forms written as one. */
export function cutPages(pages: readonly MaskedPage[]): Cut {
    const passages: CutPassage[] = [];
    const forms = new Map<string, WrittenForm>();
    let tableNo = 0;
    for (const { page, text, tier3Ns } of pages) {
        for (const block of blocksOf(text)) {
            if (block.kind === 'prose') {
                for (const run of runsOf(block.lines, PASSAGE_UNITS, 'prose')) {
                    const passageText = run.join('\n');
                    passages.push({ ordinal: passages.length + 1, page, text: passageText, isTable: false, tier3Ns, tags: handlesOf([passageText]).tags, lines: [] });
                }
                continue;
            }
            tableNo += 1;
            let lineNo = 0;
            for (const run of runsOf(block.lines, TABLE_UNITS, 'table')) {
                const lines: CutLine[] = [];
                let start = 0;
                for (const line of run) {
                    lineNo += 1;
                    const end = start + codePoints(line);
                    lines.push({ tableNo, lineNo, cells: cellsOf(line), start, end });
                    start = end + 1;
                }
                const passageText = run.join('\n');
                passages.push({ ordinal: passages.length + 1, page, text: passageText, isTable: true, tier3Ns, tags: handlesOf([passageText]).tags, lines });
            }
        }
    }
    for (const passage of passages) for (const form of writtenAsOne(passage.text)) forms.set(`${form.longForm}\u0000${form.shortForm}`, form);
    return { passages, forms: [...forms.values()] };
}
