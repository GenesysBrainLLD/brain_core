// One comparison of two writings of a value or a name, but for their compatibility forms, their apostrophes and, where asked, their case: the
// text folded once by its extended grapheme clusters (UAX #29: a letter and its accent written apart or together, a Hangul syllable and its
// jamo, a half-width katakana and its voiced mark fold alike), each NFKC's, then its apostrophes the straight one as a name's canonical reads
// them (tags/normalize.ts, rule 6), with a map back to the text's offsets: a fold may be longer or shorter than what it folds ("ﬄ" three
// letters, "İ" two), so no comparison cuts the text by a length read in another writing.
// A SIGN KEEPS ITS PLACE (keepsItsPlace): a cluster that opens no word and that NFKC writes with a letter, a digit or a combining mark, but not
// as one letter alone or between brackets -- "TM", "No", "c/o", "°C", a unit's square, a spacing diaeresis --, stays as written, so that what
// parts two words in the text parts them in the fold, and no mark folded after a sign joins the word after it. Every other cluster is NFKC's:
// an outlined or a parenthesized letter, a Kangxi radical, a circled letter are letters, a no-break space a space, a full-width hyphen a
// hyphen. The modifier letter apostrophe, a letter to Unicode, is an apostrophe here, as the canonical reads it.

import { inOneByte } from '../detectors/separators.ts';

/** The apostrophes a name is written with, each read as the straight one. */
const APOSTROPHES = /['’‘ʼ`]/gu;
const HAS_APOSTROPHE = /[’‘ʼ`]/u;
const ASCII = /^[\x00-\x7f]*$/u;
/** A cluster that opens a word: one whose first character is a letter -- an alphabetic one, a circled letter among them -- or a digit. */
const OPENS_A_WORD = /^[\p{Alphabetic}\p{N}]/u;
/** A letter, a digit or a combining mark: what a sign's NFKC may not hold to be folded (a mark joins the word after it). */
const WORDLIKE = /[\p{L}\p{M}\p{N}]/u;
/** One letter with its marks, alone or between brackets: a letter's compatibility form as NFKC writes it, folded as NFKC writes it. */
const ONE_LETTER = /^(?:\p{L}\p{M}*|\p{Ps}\p{L}\p{M}*\p{Pe})$/u;

/**
 * Whether a cluster, or a code point, NFKC writes as `compatible` keeps its place, as written (A SIGN KEEPS ITS PLACE, above): one that opens
 * no word and that NFKC writes with a letter, a digit or a combining mark, but not as one letter alone or between brackets. The one rule of
 * the fold (foldOf) and of a code point's reading (asFolded).
 */
const keepsItsPlace = (written: string, compatible: string): boolean =>
    !OPENS_A_WORD.test(written) && WORDLIKE.test(compatible) && !ONE_LETTER.test(compatible);

/** A format character, split from the cluster it ends: a reading may end before it. */
const FORMAT = /(\p{Cf})/u;
/** The text's extended grapheme clusters. */
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });

/**
 * Each unit of the Basic Multilingual Plane that NFKC writes as one other unit, and that unit: read from the runtime's NFKC once, as a name's
 * canonical reads it (tags/normalize.ts; gbtag's load holds the runtime's tables to Unicode 17.0's). 1,803 units on 17.0.
 */
const NFKC_UNITS: ReadonlyMap<string, string> = (() => {
    const units = new Map<string, string>();
    for (let code = 0xa0; code <= 0xffff; code++) {
        if (code >= 0xd800 && code <= 0xdfff) continue;
        const unit = String.fromCharCode(code);
        const compatible = unit.normalize('NFKC');
        if (compatible.length === 1 && compatible !== unit) units.set(unit, compatible);
    }
    return units;
})();
/** One unit of NFKC_UNITS: a class of the units themselves, none of them ASCII, so none a class's own syntax; no u flag, one unit each. */
const NFKC_UNIT = new RegExp(`[${[...NFKC_UNITS.keys()].join('')}]`, 'g');

/** A text folded, and its map: each offset of the text to the folded offset where its character's fold starts, and back. */
export type Folded = {
    readonly text: string;
    /** For each offset of the text and its end: where its character's fold starts in the folded text. */
    readonly folded: Int32Array;
    /** For each offset of the folded text and its end: the text's offset of the character it folds from. */
    readonly start: Int32Array;
    /** For each offset of the folded text and its end: the text's end of the character the offset before it folds from. */
    readonly end: Int32Array;
};

/**
 * The fold of one cluster, in lower case if asked: NFKC's, its apostrophes the straight one; a sign that opens no word and that NFKC writes
 * with a letter, a digit or a combining mark, but not as one letter alone or between brackets, as written (A SIGN KEEPS ITS PLACE, above).
 */
function foldOf(cluster: string, lower: boolean): string {
    const compatible = cluster.normalize('NFKC').replace(APOSTROPHES, "'");
    const folded = compatible !== "'" && keepsItsPlace(cluster, compatible) ? cluster : compatible;
    return lower ? folded.toLowerCase() : folded;
}

/**
 * One code point as the fold reads it (foldOf, A SIGN KEEPS ITS PLACE), its apostrophes as NFKC writes them: the one reading of a code point for
 * the decisions that ask whether a character is a letter, a digit or a word's, so that a writing and its NFKC spelling, one canonical and one key
 * (tags/normalize.ts), are decided alike -- a circled or an outlined letter a letter, a superscript digit a digit, "⒈" a digit and a full stop.
 */
export function asFolded(point: string): string {
    // A code point before the no-break space, ASCII's or a C1 control, is its own NFKC: read at the cost of a comparison, as most text is.
    if (point.length === 1 && point.charCodeAt(0) < 0xa0) return point;
    const compatible = point.normalize('NFKC');
    return keepsItsPlace(point, compatible) ? point : compatible;
}

/** Whether a code point of the text, read as the fold reads it (asFolded), holds a character of the class (one with no global flag). */
export function holdsAsFolded(text: string, characterClass: RegExp): boolean {
    for (const point of text) if (characterClass.test(asFolded(point))) return true;
    return false;
}

/**
 * The text folded cluster by cluster, with its map. A text of ASCII alone is its own fold but for case and the grave accent, one unit for
 * one, and costs one pass.
 */
export function foldText(text: string, lower: boolean): Folded {
    if (ASCII.test(text)) {
        const out = lower ? text.toLowerCase().replace(APOSTROPHES, "'") : text.replace(APOSTROPHES, "'");
        const identity = Int32Array.from({ length: text.length + 1 }, (_, i) => i);
        return { text: out, folded: identity, start: identity, end: identity };
    }
    const cache = new Map<string, string>();
    const pieces: string[] = [];
    const folded = new Int32Array(text.length + 1);
    const starts: number[] = [];
    const ends: number[] = [0];
    let at = 0;
    for (const { segment, index: from } of GRAPHEMES.segment(text)) {
        let index = from;
        for (const cluster of segment.split(FORMAT)) {
            if (cluster === '') continue;
            let f = cache.get(cluster);
            if (f === undefined) {
                f = foldOf(cluster, lower);
                cache.set(cluster, f);
            }
            for (let i = index; i < index + cluster.length; i++) folded[i] = at;
            for (let k = 0; k < f.length; k++) {
                starts.push(index);
                ends.push(index + cluster.length);
            }
            pieces.push(f);
            at += f.length;
            index += cluster.length;
        }
    }
    folded[text.length] = at;
    starts.push(text.length);
    const out = pieces.join('');
    return { text: out, folded, start: Int32Array.from(starts), end: Int32Array.from(ends) };
}

/**
 * The text as the propagation reads it (pipeline/propagation.ts), or null where that is the text itself: its compatibility forms NFKC's, its
 * apostrophes the straight one, unit for unit, its case kept, for the propagation's case rule reads the text's own. Any text NFKC changes is
 * folded, a canonical form as a compatibility one: a Greek letter with its accent's other code point is carried whatever else the text holds.
 */
export function compatibilityView(text: string): Folded | null {
    const ascii = ASCII.test(text);
    if (ascii && !text.includes('`')) return null;
    if (ascii || text.normalize('NFKC') === text) {
        if (!HAS_APOSTROPHE.test(text)) return null;
        const identity = Int32Array.from({ length: text.length + 1 }, (_, i) => i);
        return { text: text.replace(APOSTROPHES, "'"), folded: identity, start: identity, end: identity };
    }
    return foldText(text, false);
}

/**
 * The text with each unit NFKC writes as one other unit so written, every other as written: one UTF-16 unit for one, every offset the text's,
 * copied in one byte a character where it fits. The view of a URL in the URLs' own text the model reads (ner/windows.ts), whose readings come
 * back unit for unit; a decision that reads a code point outside the BMP, or one NFKC writes longer, as the canonical does reads pointView.
 */
export function nfkcUnitView(text: string): string {
    return inOneByte(text.replace(NFKC_UNIT, (unit) => NFKC_UNITS.get(unit)!));
}

/**
 * The text with each code point as asFolded reads it, but those `kept` keeps as written (told the code points written before and after it),
 * and its map back; null where no code point changes. Not one unit for one: a code point outside the BMP or one NFKC writes longer is read as
 * the canonical reads it ("𝐌𝐫", "ﬁ", "Ⅲ"), every offset read back through the map.
 */
export function pointView(text: string, kept?: (point: string, read: string, before: string, after: string) => boolean): Folded | null {
    if (ASCII.test(text)) return null;
    const points = Array.from(text);
    const reads: string[] = [];
    const cache = new Map<string, string>();
    let changed = false;
    points.forEach((point, k) => {
        let read = cache.get(point);
        if (read === undefined) cache.set(point, read = asFolded(point));
        if (read !== point && kept?.(point, read, points[k - 1] ?? '', points[k + 1] ?? '') === true) read = point;
        changed ||= read !== point;
        reads.push(read);
    });
    if (!changed) return null;
    const folded = new Int32Array(text.length + 1);
    const starts: number[] = [];
    const ends: number[] = [0];
    let at = 0;
    let i = 0;
    for (const read of reads) {
        const units = text.codePointAt(i)! > 0xffff ? 2 : 1;
        for (let k = i; k < i + units; k++) folded[k] = at;
        for (let k = 0; k < read.length; k++) {
            starts.push(i);
            ends.push(i + units);
        }
        at += read.length;
        i += units;
    }
    folded[text.length] = at;
    starts.push(text.length);
    return { text: inOneByte(reads.join('')), folded, start: Int32Array.from(starts), end: Int32Array.from(ends) };
}

/** The text's stretch a folded stretch comes from: from the first character it folds from to the end of the last. */
export function unfolded(view: Folded, start: number, end: number): { readonly start: number; readonly end: number } {
    return { start: view.start[start]!, end: end > start ? view.end[end]! : view.start[start]! };
}
