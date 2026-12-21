// The one copy of the name lexicon of the tag schema gbtag/1: the titles and generational suffixes of rule 5, the surname
// particles of rule 5.6 and the legal forms of rule 8. Data, versioned with the pipeline: a word added or removed changes
// canonicals, so it is a new pipeline version in masked_by, never a quiet edit.
//
// English only: no item that is Italian alone -- five articulated prepositions are no particles, the Italian company
// forms no legal forms. Each costs something, and services/masker/src/tags/lexicon.test.ts pins what: the pairs that fold
// once the item is gone, and the spellings that split.

/** Rule 5: the titles a person's name may open with, lowercase and without their dot. */
export const TITLES: readonly string[] = Object.freeze(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'sir', 'dame']);

/** Rule 5 and the span's extension: the generational suffixes, kept in the canonical, never the other word. */
export const GENERATIONAL_SUFFIXES: readonly string[] = Object.freeze(['jr', 'sr', 'ii', 'iii', 'iv']);

/**
 * Rule 5.6: a word that opens a surname and is never a full given name on its own, so a title before it stays ("Mr. De
 * Luca" and "Mrs. De Luca" are two people), in names written in English text whatever their origin. A given name spelled
 * like one ("Van Morrison", "Ben Smith") keeps its title: a split, which an alias can join, never a merge.
 */
export const SURNAME_PARTICLES: readonly string[] = Object.freeze([
    'de', 'di', 'da', 'del', 'des', 'du', 'dos', 'das', 'van', 'von', 'der', 'den', 'ter', 'ten', 'le', 'la',
    'mac', 'mc', 'st', 'ste', 'saint', 'sainte',
    'al', 'el', 'bin', 'ibn', 'bint', 'abu', 'ben', 'bat', 'ap', 'af', 'zu', 'vom', 'zum', 'zur',
]);

/**
 * A legal form of rule 8: the code it is written as in the canonical, and the whole words that are spellings of it, a
 * space between the words of several. The code is also every spelling made of its letters, each followed by an
 * optional dot ("L.L.C.", "L.L.C", "LLC." and "LLC" are all `llc`), in any case.
 */
export type LegalForm = { readonly code: string; readonly words: readonly string[] };

const form = (code: string, ...words: string[]): LegalForm => Object.freeze({ code, words: Object.freeze(words) });

/**
 * Rule 8: the legal forms a company's name may end with, kept in the canonical as their code, so that two companies of
 * one name stay two identities ("Acme Inc" and "Acme LLC"); a form's words, a closed list, the name its code abbreviates
 * in law. Left out, read as other words after a name: AB, AS, NA, PA, PC, NL, UC, a code with a slash or a space.
 */
export const LEGAL_FORMS: readonly LegalForm[] = Object.freeze([
    // The United States and the United Kingdom.
    form('inc', 'incorporated'), form('corp', 'corporation'), form('co', 'company'), form('ltd', 'limited'),
    form('llc', 'limited liability company'), form('llp', 'limited liability partnership'), form('lp', 'limited partnership'),
    form('lllp', 'limited liability limited partnership'), form('pllc', 'professional limited liability company'),
    form('plc', 'public limited company'), form('cic', 'community interest company'),
    // Other English-speaking countries: Canada, Ireland, Australia and South Africa, Singapore, India, Malaysia.
    form('ulc', 'unlimited liability company', 'unlimited liability corporation'), form('dac', 'designated activity company'),
    form('clg', 'company limited by guarantee'), form('pty'), form('pte'), form('pvt'), form('sdn'), form('bhd'),
    // International forms that English business text carries.
    form('gmbh'), form('ag'), form('kg'), form('se'), form('sa'), form('sas'), form('sarl'), form('nv'), form('bv'),
]);

/** The characters a regular expression gives a meaning to, so that a word is matched as itself. */
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The spellings of a legal form as a regular expression's source: one copy, so that the canonical (rule 8) and the span's
 * extension read the same spellings. Case is the caller's: rule 8 reads a lowercase string, the extension a text with the
 * `i` flag. Between a form's words, `run`: gbtag/1's spaces, ECMAScript's \s (docs/architecture/formats/tags.md), unless a caller reads more.
 */
export function legalFormPattern(legal: LegalForm, run: string = String.raw`\s+`): string {
    const code = [...legal.code].map((ch) => `${escapeRegExp(ch)}\\.?`).join('');
    const words = legal.words.map((w) => w.split(' ').map(escapeRegExp).join(run));
    return `(?:${[...words, code].join('|')})`;
}
