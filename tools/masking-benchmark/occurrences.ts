// Where a surface stands in a text, by a search of the benchmark's own: never the masker's spans, its propagation or its patterns, so
// that an occurrence the masker missed is found as surely as one it masked. AN OCCURRENCE is the surface's letters in any case --
// "another case of the letters" is a cause the benchmark names, so it must find that occurrence to name it -- bounded at a word's edges
// on both sides. An edge holds unless the two characters beside it are both word characters of a script written with spaces: a letter, a
// number or a mark. So "IBAN" stands in "IBAN:" and in "(IBAN)", and not in "IBANs" nor in "XIBAN"; and a Han or kana character is an
// edge whatever stands beside it, since those scripts write words with no space between them (a name of two ideographs stands in a
// sentence that goes on with a third, no space between). The underscore is no word character here, as the masker's gates read a word
// (services/masker/src/pipeline/gates.ts): one rule of what a word is. The case is compared by the pattern's own Unicode case folding,
// and any gap between two words of the surface is the same gap (keyOf, GAP).

/** One place a surface stands: UTF-16 offsets of the text, end exclusive; `exact` when its letters are the surface's, case and all. */
export type Occurrence = { readonly start: number; readonly end: number; readonly exact: boolean };

const SPACED_WORD = /[\p{L}\p{N}\p{M}]/u;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

const codePointAt = (text: string, at: number): string => String.fromCodePoint(text.codePointAt(at)!);
function codePointBefore(text: string, at: number): string {
    const low = text.charCodeAt(at - 1);
    return at >= 2 && low >= 0xdc00 && low <= 0xdfff ? text.slice(at - 2, at) : text.slice(at - 1, at);
}
const joins = (ch: string): boolean => SPACED_WORD.test(ch) && !UNSPACED.test(ch);

/** Whether a word's edge holds between offset `at - 1` and `at` of `text`: either side not a spaced script's word character. */
export function edgeAt(text: string, at: number): boolean {
    if (at <= 0 || at >= text.length) return true;
    return !(joins(codePointBefore(text, at)) && joins(codePointAt(text, at)));
}

/**
 * What may stand between two words of a surface at another of its occurrences: white space, a no-break space, a zero-width character, a
 * direction mark, a soft hyphen, a word joiner. A name written with a no-break space at one place and a space at another is one surface;
 * a search that compared the spaces would never find it in the layouts the benchmark varies.
 */
const GAP = '[\\s\\u00ad\\u061c\\u180e\\u200b-\\u200f\\u2060\\ufeff]+';
const GAP_EDGES = new RegExp(`^${GAP}|${GAP}$`, 'gu');
const GAPS = new RegExp(GAP, 'gu');

/** A surface's words in lower case, one space between them whatever stood there: the key a class groups its surfaces by. */
export function keyOf(surface: string): string {
    return surface.replace(GAP_EDGES, '').replace(GAPS, ' ').toLowerCase();
}

const patterns = new Map<string, RegExp>();
/** The pattern of a surface: its words, in any case, any gap between them. */
function patternOf(needle: string): RegExp {
    let pattern = patterns.get(needle);
    if (pattern === undefined) {
        pattern = new RegExp(needle.split(GAPS).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(GAP), 'giu');
        patterns.set(needle, pattern);
    }
    return pattern;
}

/** Every occurrence of `surface` in `text`, in order, none overlapping the one before it; none for a surface with no letter or digit. */
export function occurrencesOf(text: string, surface: string): Occurrence[] {
    const needle = surface.replace(GAP_EDGES, '');
    if (!/[\p{L}\p{N}]/u.test(needle)) return [];
    const pattern = patternOf(needle);
    const out: Occurrence[] = [];
    pattern.lastIndex = 0;
    for (let m = pattern.exec(text); m !== null; m = pattern.exec(text)) {
        const start = m.index;
        const end = start + m[0].length;
        if ((out.length > 0 && start < out[out.length - 1]!.end) || !edgeAt(text, start) || !edgeAt(text, end)) {
            // Past the rejected match's first code point, whole: inside a surrogate pair the pattern's Unicode mode steps back to the
            // pair's start and finds the same match again, for ever.
            pattern.lastIndex = start + (text.codePointAt(start)! > 0xffff ? 2 : 1);
            continue;
        }
        out.push({ start, end, exact: m[0] === needle });
    }
    return out;
}
