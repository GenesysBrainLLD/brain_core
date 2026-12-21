// The canonical of a name in the tag schema gbtag/1: rules 1 to 10 in their order, with the grammar of what is not a full given name (rule 5)
// and the possessive of a person (6a). An identity is its class and its canonical (services/masker/src/tags/identity.ts), so this function
// decides which surfaces are one entity. THE PRINCIPLE: the canonical keeps every distinction that can separate two real entities; what is only
// probably the same is joined by an alias, which can be undone, and a fusion here never comes apart again. So a title goes only before a full
// given name and another word, a company's legal forms stay as a code, and only a person's "Last, First" is turned around. NFKC first, so a
// full-width "Luca" is "luca"; the punctuation at the edges before the inversion and the titles; apostrophes removed without a space ("O'Neil"
// and "ONeil" one); the combining marks kept through the punctuation and folded last, so "İstanbul" stays one word; a soft hyphen goes, which a
// reader sees only where a line breaks the word. The lexicon is English (services/masker/src/tags/lexicon.ts), and every table the rules read
// is Unicode 17.0's (packages/gbtag/src/unicode.ts).

import { pinned } from '../../../../packages/gbtag/src/index.ts';
import type { NameType } from '../entities.ts';
import { GENERATIONAL_SUFFIXES, LEGAL_FORMS, SURNAME_PARTICLES, TITLES, legalFormPattern } from './lexicon.ts';

/** The line's ends, and the white space about one: what a line break writes. */
const LINE_ENDS = '\\n\\v\\f\\r\\u2028\\u2029\\u0085';
const LINE_BREAK = `[^\\S${LINE_ENDS}]*(?:\\r\\n|[${LINE_ENDS}])\\s*`;

/** Rule 1: the soft hyphen, which a reader sees only where it ends a line, inside the word it parts: with that line's break where one follows. */
const SOFT_HYPHEN = new RegExp(`\\u00AD(?:${LINE_BREAK})?`, 'gu');

/**
 * The hyphens Unicode lists (its Hyphen property) but the non-breaking one, which never ends a line, and the two middle dots, which are no
 * hyphens: one a line's break follows between two letters writes a word across two lines, but a capital after a letter of no upper case,
 * in a script of cases, makes it a compound's own ("Anna-Maria"); in capitals ("ZEL-VIAN") the case tells nothing, and it is hyphenation.
 */
const HYPHEN = '[\\-\\u058A\\u1806\\u2010\\u2E17\\uFE63\\uFF0D]';
const LINE_BREAK_HYPHEN = new RegExp(`(?<=[\\p{Lu}\\p{Lt}]\\p{M}*)${HYPHEN}${LINE_BREAK}(?=\\p{L})|(?<=\\p{L}\\p{M}*)${HYPHEN}${LINE_BREAK}(?=\\p{L})(?![\\p{Lu}\\p{Lt}])`, 'gu');

/**
 * A surface with each soft hyphen and each hyphen a line's break follows between two letters taken out with its white space, the word
 * hyphenation breaks written whole; null where it holds none. Whether a hyphen's word is that one or a compound's is what the masking reads
 * where it knows either writing.
 */
export function joinedAtLineEnds(surface: string): string | null {
    const joined = surface.replace(SOFT_HYPHEN, '').replace(LINE_BREAK_HYPHEN, '');
    return joined === surface ? null : joined;
}

/**
 * A surface whose soft hyphens read as `pipeline/8`'s canonical read them: a mark between two words, which no rule reads a word across and the
 * canonical writes as a space -- the hyphenation point, read so --, so that "Ok\u00ADoro, Zelvian" is "ok oro zelvian", never turned around.
 */
export function softHyphensApart(surface: string): string {
    return surface.replace(/\u00AD/gu, '\u2027');
}

const KEPT_HYPHEN = new RegExp(`(?<=\\p{L}\\p{M}*${HYPHEN})${LINE_BREAK}(?=\\p{L})`, 'gu');

/** A surface with the line's break after each hyphen between two letters taken out, the hyphen kept: a compound broken at its own ("Anna-Maria"). */
export function keptAtLineEnds(surface: string): string {
    return surface.replace(KEPT_HYPHEN, '');
}

/** Rule 6: the apostrophes, removed without a space. */
const APOSTROPHE = "['’‘ʼ`]";
const APOSTROPHES = new RegExp(APOSTROPHE, 'gu');
const ONE_APOSTROPHE = new RegExp(`^${APOSTROPHE}$`, 'u');
/** Rule 6a: a person's final possessive, with any of the apostrophes of rule 6. */
const POSSESSIVE = new RegExp(`${APOSTROPHE}s$`, 'u');

/** Whether a character is one of rule 6's apostrophes once read through NFKC, as rule 1 reads a surface first. */
export const isApostrophe = (c: string): boolean => ONE_APOSTROPHE.test(c.normalize('NFKC'));
/** Rule 7b, at the head: what opens -- brackets, quotes -- with the spaces after it. */
const LEADING = /^[(\[{«“"'‘]+\s*/u;
/** Rule 7b, at the tail: what closes or separates -- commas, semicolons, colons, closing brackets and quotes. */
const CLOSERS = /[,;:)\]}»”"]/u;
/** Rule 5: a title before spaces, or before a dot with or without spaces after it ("Dr.Alice Walker"). */
const LEADING_TITLE = /^([A-Za-z]+)(?:\.\s*|\s+)/u;

/** Rule 8: each legal form's spellings at the end of a lowercase string, after a space, a comma or nothing. */
const TRAILING_LEGAL_FORMS: readonly (readonly [string, RegExp])[] = LEGAL_FORMS.map(
    (legal) => [legal.code, new RegExp(`(?:^|[\\s,]+)(${legalFormPattern(legal)})$`, 'u')] as const,
);

const isTitle = (word: string): boolean => TITLES.includes(word.toLowerCase().replace(/\.$/u, ''));
const isGenerational = (word: string): boolean => GENERATIONAL_SUFFIXES.includes(word.toLowerCase().replace(/[.,;:]/gu, ''));
const isCapital = (ch: string): boolean => ch !== ch.toLowerCase() && ch === ch.toUpperCase();

/**
 * Rule 5: whether a word, as written after rules 1 to 3, is a full given name; case and dots tell an initial. It is none, and the title
 * before it stays, as a surname particle (5.6), or holding a dot (5.1), letter groups joined by dashes one of them a single letter (5.2), a
 * single letter (5.3), two letters or three capitals (5.4, separations an alias joins), or no vowel once its diacritics are folded (5.5).
 */
function isGivenName(word: string): boolean {
    if (SURNAME_PARTICLES.includes(word.toLowerCase().replace(/\.$/u, ''))) return false;                // 5.6
    if (word.includes('.')) return false;                                                                // 5.1
    const groups = word.split(/\p{Pd}/u);
    const oneLetter = (group: string) => (group.match(/\p{L}/gu) ?? []).length === 1;
    if (groups.length > 1 && groups.every((g) => /^[\p{L}\p{M}]+$/u.test(g)) && groups.some(oneLetter)) return false; // 5.2
    const letters = word.match(/\p{L}/gu) ?? [];
    if (letters.length === 1) return false;                                                              // 5.3
    if (letters.length === 2) return false;                                                              // 5.4
    if (letters.length === 3 && letters.every(isCapital)) return false;                                  // 5.4
    const folded = letters.join('').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    if (!/[aeiouy]/u.test(folded)) return false;                                                         // 5.5
    return true;
}

/**
 * Rule 5: how many leading characters -- the titles, their dots, the spaces -- go: titles only before a full given name and one more word no
 * generational suffix ("Dr. Smith Jr." keeps its title, as "Dr. Smith" does). Input: the string after rules 1 to 3, cased, its spaces
 * single; the prefix is ASCII, so it keeps its length once lowercased.
 */
function titlePrefix(cased: string): number {
    const leading = (x: string) => {
        const m = LEADING_TITLE.exec(x);
        return m !== null && TITLES.includes(m[1].toLowerCase()) ? m[0].length : 0;
    };
    let cut = 0;
    for (let n = leading(cased); n > 0; n = leading(cased.slice(cut))) {
        let tail = cased.slice(cut + n).trim();
        if (tail === '') return cut;
        for (let k = leading(tail); k > 0; k = leading(tail)) tail = tail.slice(k);
        const words = tail === '' ? [] : tail.split(/\s+/u).filter((w) => !isTitle(w));
        const others = words.slice(1).filter((w) => !isGenerational(w));
        if (others.length < 1 || !isGivenName(words[0])) return cut;
        cut += n;
    }
    return cut;
}

/**
 * Rule 3, a person only: "Walker, Alice" is "Alice Walker"; "Smith, John, Jr." is "John Smith Jr."; and "Smith, John Jr." is "John Smith
 * Jr." too, the suffix of the second part at the end, the identity of "John Smith Jr.". Anything else unchanged.
 */
function invertLastFirst(s: string): string {
    const parts = s.split(',').map((p) => p.trim());
    const letters = /^[\p{L}][\p{L}\p{M}'’.\- ]*$/u;
    const words = (p: string) => p.split(/\s+/u).filter(Boolean);
    if (parts.length === 2 && parts.every((p) => letters.test(p) && words(p).length <= 3) && !isGenerational(parts[1])) {
        const second = words(parts[1]);
        if (second.length >= 2 && isGenerational(second[second.length - 1])) {
            return `${second.slice(0, -1).join(' ')} ${parts[0]} ${second[second.length - 1]}`;
        }
        return `${parts[1]} ${parts[0]}`;
    }
    if (parts.length === 3 && letters.test(parts[0]) && letters.test(parts[1]) && isGenerational(parts[2])) {
        return `${parts[1]} ${parts[0]} ${parts[2]}`;
    }
    return s;
}

/**
 * Rule 8: the trailing legal forms, each written as its code and kept: "acme co. limited" is "acme co ltd". Where two
 * spellings end the text, the longer: "limited liability company" is `llc`, never a `co` after "limited liability".
 */
function codeLegalForms(s: string): string {
    const kept: string[] = [];
    let rest = s;
    for (;;) {
        let hit: { code: string; at: number; length: number } | undefined;
        for (const [code, re] of TRAILING_LEGAL_FORMS) {
            const m = re.exec(rest);
            if (m !== null && (hit === undefined || m[1].length > hit.length)) hit = { code, at: m.index, length: m[1].length };
        }
        if (hit === undefined) break;
        rest = rest.slice(0, hit.at);
        kept.unshift(hit.code);
        if (rest === '') break;
    }
    return [rest, ...kept].filter((x) => x !== '').join(' ');
}

/** Rule 7b's tail taken off: the longest run of spaces and closers that ends `s`, where a closer is in it, read back from the end once. */
function withoutTrailing(s: string): string {
    let q = s.length;
    while (q > 0 && (/\s/u.test(s[q - 1]!) || CLOSERS.test(s[q - 1]!))) q -= 1;
    return CLOSERS.test(s.slice(q)) ? s.slice(0, q) : s;
}

/**
 * The canonical of a name's surface under its type: rules 1 to 10 in their order, the edges (7b) right after 2. The type
 * decides rules 3, 5, 6a and 8, so the same surface typed otherwise may have another canonical (a declared limit). A surface
 * with no letter and no digit has the empty canonical, which names nothing and is never minted (identify refuses it).
 */
export function canonicalName(surface: string, type: NameType): string {
    let s = pinned(surface).normalize('NFKC').replace(SOFT_HYPHEN, '');         // 1. width, ligatures, no-break space, soft hyphen
    s = s.trim().replace(/\s+/gu, ' ');                                        // 2. trimmed, collapsed
    s = withoutTrailing(s.replace(LEADING, ''));                                // 7b. the edges, right after 2
    if (type === 'PERSON') s = invertLastFirst(s);                              // 3. "Last, First", a person only
    const cased = s;
    s = s.toLowerCase();                                                        // 4. locale-independent lowercase
    if (type === 'PERSON') s = s.slice(titlePrefix(cased));                     // 5. titles, only before a full given name
    if (type === 'PERSON') s = s.replace(POSSESSIVE, '');                       // 6a. a person's final possessive
    s = s.replace(APOSTROPHES, '');                                             // 6. apostrophes, without a space
    s = s.replace(/\s*&\s*/gu, ' and ');                                        // 7. "&" read as "and"
    if (type === 'ORGANIZATION') s = codeLegalForms(s);                         // 8. legal forms coded and kept
    s = s.replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ').replace(/\s+/gu, ' ').trim();  // 9. other punctuation to a space
    return s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');          // 10. diacritics folded, last
}
