// How a person's erasure hands the masker a text of hers to rewrite: in its place in its document, since a name may run from one passage of
// a page into the next, a name the core cut as it cut the page. Beside each text stand the words around it, enough that every stretch of a
// name that touches the text is read whole from it, in words and in code points (MOST_STRETCH_WORDS, MOST_STRETCH_UNITS), counted by the core
// as the masker reads them, one function for both (unitsOf), so that each part of a place is one text of the wire whatever its words' lengths.
// A rewriting leaves a line's end and a cell's separator where they stand, a name's words on each side written apart, so that a table's lines
// and their cells are read off its text after it as they were before. A name stands inside a word after an elided article or before a case
// ending, through an apostrophe, before a Korean particle, and anywhere in a word of a script that writes no space between words: a rewriting
// tries a stretch's edges at each of a word's units (unitsOf), where a word parts -- a span's edge, a window's cut, a line's break --; a word
// holds a unit at the least and the core cuts beside a text at a unit's edge, so the words beside a text hold every unit a stretch reads past it.

import { CANONICAL_BYTES } from './blobWidths.ts';

/**
 * The most words a stretch of a name in clear holds, at an erasure: a name is a reading of the model, eight of its words at the most (the
 * masker's ner/windows.ts), widened over titles, a suffix or legal forms by the extension (tags/extend.ts); twice eight holds them. Where an
 * edge falls inside a word of a script that writes no space between words, which the model reads whole, the same count bounds its units.
 */
export const MOST_STRETCH_WORDS = 16;

/**
 * The most code points a stretch of a name in clear holds, at an erasure: its canonical holds CANONICAL_BYTES bytes at the most, a byte or more for
 * each code point but those its rules drop (services/masker/src/tags/normalize.ts) -- of a gap but a space, an apostrophe, a mark, a possessive, a
 * title, a legal form's letters --; a longer one is a name's by such runs alone, no masking mints a name of it, and the rewrite reads none.
 */
export const MOST_STRETCH_UNITS = CANONICAL_BYTES;

/** The separator of a line's cells, as a document's text writes a table's row. */
export const CELL_SEPARATOR = ' | ';

/** A text, and what stands right before it and right after it in its document, their separators with them; nothing where it stands alone. */
export type TextInPlace = { readonly before: string; readonly text: string; readonly after: string };

/** A text that stands alone: a field of a record, a type's description, a message. */
export const alone = (text: string): TextInPlace => ({ before: '', text, after: '' });

/** A word's character, as a name's canonical reads a text after NFKC: a letter, a digit or a mark (the masker's tags/normalize.ts, rule 9). */
const WORD_CHARACTER = /^[\p{L}\p{N}\p{M}]$/u;
/** What a canonical removes without a space (rule 6), read after NFKC. */
const APOSTROPHE = /^['\u2019\u2018\u02bc`]$/u;

/**
 * The letters and numbers, as NFKC writes them, a line may break before and after inside a word (UAX #14): the classes ID, CJ and SA, the aksara classes
 * AK, AP and AS, and Korean's H2, H3, JL, JV and JT, read as ID (LB27), each jamo a unit (where LB26 keeps a syllable's together), as UCD 18.0.0's
 * LineBreak.txt gives them for what 17.0 assigns, the runtime's (packages/gbtag/src/unicode.ts). erasureText.test.ts holds their census.
 */
const UNSPACED = new RegExp('[\\u{0E01}-\\u{0E30}\\u{0E32}\\u{0E40}-\\u{0E46}\\u{0E81}-\\u{0E82}\\u{0E84}\\u{0E86}-\\u{0E8A}\\u{0E8C}-\\u{0EA3}\\u{0EA5}\\u{0EA7}-\\u{0EB0}\\u{0EB2}\\u{0EBD}\\u{0EC0}-\\u{0EC4}\\u{0EC6}\\u{0EDE}-\\u{0EDF}\\u{1000}-\\u{102A}\\u{103F}\\u{1050}-\\u{1055}\\u{105A}-\\u{105D}\\u{1061}\\u{1065}-\\u{1066}\\u{106E}-\\u{1070}\\u{1075}-\\u{1081}\\u{108E}\\u{1100}-\\u{11FF}\\u{1780}-\\u{17B3}\\u{17D7}\\u{17DC}\\u{1950}-\\u{196D}\\u{1970}-\\u{1974}\\u{1980}-\\u{19AB}\\u{19B0}-\\u{19C9}\\u{1A20}-\\u{1A54}\\u{1AA7}\\u{1B05}-\\u{1B33}\\u{1B45}-\\u{1B4C}\\u{1B50}-\\u{1B59}\\u{1BC0}-\\u{1BE5}\\u{3006}-\\u{3007}\\u{3021}-\\u{3029}\\u{3031}-\\u{3034}\\u{3041}-\\u{3096}\\u{30A1}-\\u{30FA}\\u{30FC}\\u{3105}-\\u{312F}\\u{31A0}-\\u{31BF}\\u{31F0}-\\u{31FF}\\u{3400}-\\u{4DBF}\\u{4E00}-\\u{A014}\\u{A016}-\\u{A48C}\\u{A960}-\\u{A97C}\\u{A984}-\\u{A9B2}\\u{A9D0}-\\u{A9D9}\\u{A9E0}-\\u{A9E4}\\u{A9E6}-\\u{A9EF}\\u{A9FA}-\\u{A9FE}\\u{AA00}-\\u{AA28}\\u{AA50}-\\u{AA59}\\u{AA60}-\\u{AA76}\\u{AA7A}\\u{AA7E}-\\u{AAAF}\\u{AAB1}\\u{AAB5}-\\u{AAB6}\\u{AAB9}-\\u{AABD}\\u{AAC0}\\u{AAC2}\\u{AADB}-\\u{AADD}\\u{AC00}-\\u{D7A3}\\u{D7B0}-\\u{D7C6}\\u{D7CB}-\\u{D7FB}\\u{FA0E}-\\u{FA0F}\\u{FA11}\\u{FA13}-\\u{FA14}\\u{FA1F}\\u{FA21}\\u{FA23}-\\u{FA24}\\u{FA27}-\\u{FA29}\\u{11003}-\\u{11037}\\u{11052}-\\u{1106F}\\u{11071}-\\u{11072}\\u{11075}\\u{11305}-\\u{1130C}\\u{1130F}-\\u{11310}\\u{11313}-\\u{11328}\\u{1132A}-\\u{11330}\\u{11332}-\\u{11333}\\u{11335}-\\u{11339}\\u{11350}\\u{1135E}-\\u{11361}\\u{11380}-\\u{11389}\\u{1138B}\\u{1138E}\\u{11390}-\\u{113B5}\\u{113B7}\\u{113D1}\\u{113D3}\\u{11700}-\\u{1171A}\\u{1173A}-\\u{1173B}\\u{11740}-\\u{11746}\\u{11900}-\\u{11906}\\u{11909}\\u{1190C}-\\u{11913}\\u{11915}-\\u{11916}\\u{11918}-\\u{1192F}\\u{1193F}\\u{11941}\\u{11950}-\\u{11959}\\u{11EE0}-\\u{11EF1}\\u{11F02}\\u{11F04}-\\u{11F10}\\u{11F12}-\\u{11F33}\\u{11F50}-\\u{11F59}\\u{16100}-\\u{1611D}\\u{16130}-\\u{16139}\\u{16FF4}-\\u{16FF6}\\u{17000}-\\u{18AFF}\\u{18D00}-\\u{18D1E}\\u{18D80}-\\u{18DF2}\\u{1B000}-\\u{1B122}\\u{1B132}\\u{1B150}-\\u{1B152}\\u{1B155}\\u{1B164}-\\u{1B167}\\u{1B170}-\\u{1B2FB}\\u{20000}-\\u{2A6DF}\\u{2A700}-\\u{2B81D}\\u{2B820}-\\u{2CEAD}\\u{2CEB0}-\\u{2EBE0}\\u{2EBF0}-\\u{2EE5D}\\u{30000}-\\u{3134A}\\u{31350}-\\u{33479}]', 'u');
/** White space between two letters of UNSPACED: a name of such a script is written with it in a form, a table or a signature, and without it in prose. */
const UNSPACED_GAP = new RegExp(`(?<=${UNSPACED.source})\\s+(?=${UNSPACED.source})`, 'gu');
/** A name's canonical (the masker's tags/normalize.ts) with every white space between two letters of UNSPACED taken out: its two writings one form. */
export const joinedUnspaced = (canonical: string): string => canonical.replace(UNSPACED_GAP, '');
/** Whether a code point is a letter or a number of UNSPACED: one a line may break before and after inside a word. */
export const isUnspaced = (point: string): boolean => UNSPACED.test(point);
/** A combining mark: a unit holds it with the letter it is written after. */
const MARK = /^\p{M}$/u;

/** A word of a text: its place, and its characters as NFKC writes them. */
export type Word = { readonly start: number; readonly end: number; readonly word: string };

/** A unit of a text's words (unitsOf): its place, its characters as NFKC writes them, and whether it goes on the word of the unit before it. */
export type Unit = Word & { readonly joined: boolean };

/**
 * The words of a text, the first `most`, as a name's canonical reads them: each code point as NFKC writes it, character by character, a letter,
 * a digit or a mark a word's (the trade mark sign is "TM"), an apostrophe inside one too (O'Varra is one), any other between two (a fraction's sign
 * ends one and starts the next). Its place is the code points it comes from: one two words share stands in both. `work` counts the characters read.
 */
export function wordsOf(text: string, work?: { steps: number }, most = Infinity): Word[] {
    const out: Word[] = [];
    for (const { start, end, word, joined } of unitsOf(text, work, most)) {
        const last = out.at(-1);
        if (joined && last !== undefined) out[out.length - 1] = { start: last.start, end, word: `${last.word}${word}` };
        else out.push({ start, end, word });
    }
    return out;
}

/**
 * The units of a text's words, the first `most` words', read as wordsOf reads them: a word one unit, parted after an apostrophe inside it (d'|Elvire,
 * Karavet'|in), where the masker's model parts it (ner/tokens.ts, libraryWords), and before and after each letter or number of UNSPACED, its marks with
 * it, never inside a code point: where a line may break inside it, and the model's window (ner/windows.ts). `work` counts the characters read.
 */
export function unitsOf(text: string, work?: { steps: number }, most = Infinity): Unit[] {
    const out: Unit[] = [];
    let words = 0;
    let start = -1;
    let end = -1;
    let unit = '';
    let joined = false;
    let apart = false;
    let goesOn = false;
    const close = (wordGoesOn: boolean) => {
        if (start >= 0) out.push({ start, end, word: unit, joined });
        start = -1;
        unit = '';
        goesOn = wordGoesOn;
    };
    for (let i = 0; i < text.length;) {
        const ch = String.fromCodePoint(text.codePointAt(i) as number);
        const next = i + ch.length;
        const view = ch.normalize('NFKC');
        if (work !== undefined) work.steps += view.length;
        const first = String.fromCodePoint(view.codePointAt(0) as number);
        if (start >= 0 && !MARK.test(first) && (WORD_CHARACTER.test(first) || APOSTROPHE.test(first)) && (apart || UNSPACED.test(first))) close(true);
        for (const c of view) {
            if (WORD_CHARACTER.test(c) || ((start >= 0 || goesOn) && APOSTROPHE.test(c))) {
                if (start < 0) {
                    if (!goesOn && ++words > most) return out;
                    [start, joined, apart] = [i, goesOn, false];
                }
                end = next;
                unit += c;
                if (!MARK.test(c)) apart = UNSPACED.test(c) || APOSTROPHE.test(c);
            } else {
                close(false);
            }
        }
        i = next;
    }
    close(false);
    return out;
}

/** A part of a text at one of its ends, and the words it holds. */
export type TextEnd = { readonly text: string; readonly words: number };

/** Where the first `units` code points of `text` end, in its code units: its end where it holds no more. */
function headEnd(text: string, units: number): number {
    let at = 0;
    for (let n = 0; n < units && at < text.length; n += 1) at += (text.codePointAt(at) as number) > 0xffff ? 2 : 1;
    return at;
}

/** Where the last `units` code points of `text` start, in its code units: 0 where it holds no more. */
function tailStart(text: string, units: number): number {
    let at = text.length;
    for (let n = 0; n < units && at > 0; n += 1) at -= at > 1 && (text.codePointAt(at - 2) as number) > 0xffff ? 2 : 1;
    return at;
}

/**
 * The start of `text` to the end of its word `words`, or of its last unit (unitsOf) that ends within its first `units` code points where that is
 * sooner, a word cut there one of the words it holds; all of it where it holds no more.
 */
export function firstWords(text: string, words: number, units: number): TextEnd {
    const found = unitsOf(text, undefined, words + 1);
    const end = headEnd(text, units);
    const count = found.filter((unit) => !unit.joined).length;
    if (count <= words && end === text.length) return { text, words: count };
    let [at, held] = [0, 0];
    for (const unit of found) {
        if (unit.end > end || (!unit.joined && held === words)) break;
        if (!unit.joined) held += 1;
        at = unit.end;
    }
    return { text: text.slice(0, at), words: held };
}

/**
 * The end of `text` from the start of the last `words` words of it, or of its first unit (unitsOf) that starts within its last `units` code points
 * where that is later, a word cut there one of the words it holds; all of it where it holds no more.
 */
export function lastWords(text: string, words: number, units: number): TextEnd {
    const found = unitsOf(text);
    const start = tailStart(text, units);
    const count = found.filter((unit) => !unit.joined).length;
    if (count <= words && start === 0) return { text, words: count };
    let [from, held] = [found.length, 0];
    for (; from > 0 && found[from - 1]!.start >= start; from -= 1) {
        // From the end back, a word counted at its last unit.
        if (found[from]?.joined === true) continue;
        if (held === words) break;
        held += 1;
    }
    return { text: from === found.length ? '' : text.slice(found[from]!.start), words: held };
}
