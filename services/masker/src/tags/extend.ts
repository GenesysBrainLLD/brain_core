// The span's extension of the tag schema gbtag/1: the masker widens the span the NER gave, deterministically and before the
// canonical, over the affixes rules 5 and 8 read -- a PERSON's titles before it and its generational suffix after it, an
// ORGANIZATION's legal forms after it, a LOCATION never --, so that rules 3, 5 and 8, which look inside the span, do not
// depend on where the NER put its border: a title left out would fold "Mr. J.R Smith" and "Mrs. J.R Smith" into "J.R Smith",
// a legal form left out "Acme Inc" and "Acme LLC" into "Acme". The title ends up inside the tag, and the form to show carries
// it. A title or a form is taken only capitalised, which protects the verbs and common words spelled like one ("miss",
// "limited"): in a text written in lowercase one the NER leaves out stays out, a declared limit. A suffix on the line below
// the name is the name's only when it ends that line ("Jr." alone), else a job title's ("Sr. Vice President"), cut from a
// span the model gave over it. The titles are read by a scan backwards from the span, bounded by the title's separator and
// its letters: an end-anchored expression over the whole text before the span is quadratic on a long run of letters.

import type { NameType, Span } from '../entities.ts';
import { GENERATIONAL_SUFFIXES, LEGAL_FORMS, TITLES, legalFormPattern } from './lexicon.ts';

/** Where a word goes on: a letter, a mark or a digit, maybe after a dot or a dash ("S.A" inside "S.A.S.", "co-founded"). */
const WORD_GOES_ON = '(?![.\\p{Pd}]?[\\p{L}\\p{M}\\p{N}])';
/** The suffixes, the longest first; an abbreviation takes its dot, a roman numeral not (a dot after "II" ends the sentence). */
const SUFFIXES = [...GENERATIONAL_SUFFIXES].sort((a, b) => b.length - a.length)
    .map((x) => (/^[ivx]+$/u.test(x) ? x : `${x}\\.?`)).join('|');
/** A generational suffix right after the span, the spaces or the comma before it captured. */
const SUFFIX_AFTER = new RegExp(`(\\s*,\\s*|\\s+)(?:${SUFFIXES})${WORD_GOES_ON}`, 'iuy');
/** A generational suffix that ends a text, after the spaces or the comma there: where they begin. */
const SUFFIX_AT_END = new RegExp(`(\\s*,\\s*|\\s+)(?:${SUFFIXES})$`, 'iu');
/** Where no word goes on: a suffix or a form ends here as a whole word. */
const WORD_ENDS = new RegExp(WORD_GOES_ON, 'iuy');
/** The line breaks among the spaces: line feed, vertical tab, form feed, carriage return, U+2028 and U+2029. */
const BREAKS = `\\n\\v\\f\\r${String.fromCodePoint(0x2028, 0x2029)}`;
const LINE_BREAK = new RegExp(`[${BREAKS}]`, 'u');
/** After a suffix, horizontal spaces and then a line break or the end: the suffix ends its line. */
const ENDS_LINE = new RegExp(`[^\\S${BREAKS}]*(?:[${BREAKS}]|$)`, 'uy');
/**
 * After a suffix that came after a comma, on its line: horizontal spaces, then a letter that is no lowercase letter or
 * a number -- a word of what follows ("Sr. VP"), not the name's. Anything else lets the suffix be the name's: the end, a
 * line break ("Reggie Langley, Sr" ending a signature), a punctuation mark, a lowercase word.
 */
const COMMA_SUFFIX_REFUSED = new RegExp(`[^\\S${BREAKS}]*(?!\\p{Ll})[\\p{L}\\p{N}]`, 'uy');
/** Each legal form right after the span, in any of its spellings: a comma may come first. */
const FORMS_AFTER: readonly RegExp[] = LEGAL_FORMS.map(
    (legal) => new RegExp(`(?:\\s*,\\s*|\\s+)${legalFormPattern(legal)}${WORD_GOES_ON}`, 'iuy'),
);

const isWhitespace = (ch: string): boolean => /\s/u.test(ch);
const isAsciiLetter = (ch: string): boolean => /[A-Za-z]/u.test(ch);

/** The code point that ends right before `at`, or '' at the start. */
function codePointBefore(text: string, at: number): string {
    if (at <= 0) return '';
    const low = text.charCodeAt(at - 1);
    if (at >= 2 && low >= 0xdc00 && low <= 0xdfff) {
        const high = text.charCodeAt(at - 2);
        if (high >= 0xd800 && high <= 0xdbff) return text.slice(at - 2, at);
    }
    return text.slice(at - 1, at);
}

/**
 * The start of the title right before `at`, or -1: a title of the lexicon, capitalised, then a dot with or without
 * spaces after it, or spaces alone ("Mr. ", "Dr.", "MR "), its letters not the end of a longer word.
 */
function titleBefore(text: string, at: number): number {
    let i = at;
    while (i > 0 && isWhitespace(text[i - 1])) i -= 1;
    const spaced = i < at;
    if (i > 0 && text[i - 1] === '.') i -= 1;
    else if (!spaced) return -1;
    const end = i;
    while (i > 0 && isAsciiLetter(text[i - 1])) i -= 1;
    const word = text.slice(i, end);
    if (word === '' || !TITLES.includes(word.toLowerCase()) || !/^\p{Lu}/u.test(word)) return -1;
    if (/[\p{L}\p{M}\p{N}]/u.test(codePointBefore(text, i))) return -1;
    return i;
}

/** Whether a sticky expression matches at `at`. */
function matchesAt(re: RegExp, text: string, at: number): boolean {
    re.lastIndex = at;
    return re.test(text);
}

/**
 * Whether the suffix right after the spaces or the comma `before` it, which ends at `after`, is the name's: on another
 * line only when it ends that line, after a comma unless a capitalised word or a number follows it on its line.
 */
function suffixTaken(text: string, before: string, after: number): boolean {
    if (LINE_BREAK.test(before)) return matchesAt(ENDS_LINE, text, after);
    if (before.includes(',')) return !matchesAt(COMMA_SUFFIX_REFUSED, text, after);
    return true;
}

/**
 * The span the canonical is taken from: the NER's, widened over the affixes of its type, on a text already read as `pinned`
 * reads it, the same offsets: a text of many names is pinned once, where pinning it for each name costs the square of its length.
 */
export function extendNameSpanOfPinned(read: string, span: Span, type: NameType): Span {
    if (!Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < 0 || span.end <= span.start
        || span.end > read.length) {
        throw new RangeError(`not a span of a text of ${read.length} code units: [${span.start}, ${span.end})`);
    }
    let start = span.start;
    let end = span.end;
    if (type === 'PERSON') {
        for (let t = titleBefore(read, start); t >= 0; t = titleBefore(read, start)) start = t;
        const own = SUFFIX_AT_END.exec(read.slice(start, end));
        if (own !== null && own.index > 0 && LINE_BREAK.test(own[1]) && matchesAt(WORD_ENDS, read, end)
            && !matchesAt(ENDS_LINE, read, end)) {
            end = start + own.index;
        }
        SUFFIX_AFTER.lastIndex = end;
        const suffix = SUFFIX_AFTER.exec(read);
        if (suffix !== null && suffixTaken(read, suffix[1], end + suffix[0].length)) end += suffix[0].length;
    }
    if (type === 'ORGANIZATION') {
        for (;;) {
            let best = 0;
            for (const re of FORMS_AFTER) {
                re.lastIndex = end;
                const m = re.exec(read);
                if (m !== null && m[0].length > best && /^\p{Lu}/u.test(m[0].replace(/^[\s,]+/u, ''))) best = m[0].length;
            }
            if (best === 0) break;
            end += best;
        }
    }
    return { start, end };
}
