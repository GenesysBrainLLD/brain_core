// The vetoes a masking honours (packages/masker-wire, Vetoes): a join the masking makes of two names -- a partial name and its page's full
// name (pipeline/coreference.ts), a derived text's writing and a source person's form or name (pipeline/derived.ts) -- is not made where
// an administrator vetoed the two identities, and none is made where the call carries none of a project's too many vetoes. A name's
// identity is one under every name type (identity.ts), so a canonical's id is read under one of them. A masking with no vetoes given,
// the benchmark's and the lessons', makes every join. One veto no administrator writes: two persons' full names with no word in common
// are never one person but through an administrator's link, their words read as their forms write them, a joiner keeping a word whole and
// a sign the person model ends a word at splitting it, a language's other spelling another word (fullNamesApartWork). The step reads two
// such persons as not the same, never asking the judge, and keeps every such pair it reads, whatever their types; the classes unite no two
// classes of persons across one, but within links by hand (identity/step.ts, packages/identity-classes). A derived text's full name takes a
// person's tag by its pieces only holding her surname (pipeline/derived.ts, claimsOf): every full name that takes her tag holds it.

import type { Units, Work } from '../../../../packages/identity-classes/src/paced.ts';
import type { Vetoes } from '../../../../packages/masker-wire/src/index.ts';
import { isWordChar } from '../ner/wordCharacters.ts';
import { identify } from './identity.ts';
import type { TagKeys } from './keys.ts';
import { nameWords, nameWordsRange } from './mentionLookup.ts';
import { SURNAME_PARTICLES } from './lexicon.ts';
import { canonicalName, isApostrophe } from './normalize.ts';

/** Whether a join is forbidden: of two names' canonicals, or of a name's canonical and an identity's id; `none` where no join is. */
export type VetoGuard = {
    readonly none: boolean; readonly names: (a: string, b: string) => boolean; readonly nameAndId: (canonical: string, id: string) => boolean;
};

const NONE: VetoGuard = Object.freeze({ none: true, names: () => false, nameAndId: () => false });

/**
 * The guard of `vetoes` under the keys of the call's root: each canonical's id computed once, a pair looked up in a set; past its vetoes,
 * every join of two identities forbidden, a name's with its own never.
 */
export function vetoGuard(keys: TagKeys, vetoes: Vetoes | undefined): VetoGuard {
    if (vetoes === undefined || (!vetoes.past && vetoes.pairs.length === 0)) return NONE;
    const pairs = new Set(vetoes.pairs.map(([a, b]) => `${a}:${b}`));
    const ids = new Map<string, string>();
    const idOf = (canonical: string): string => {
        let id = ids.get(canonical);
        if (id === undefined) {
            id = identify(keys, 'PERSON', canonical).id;
            ids.set(canonical, id);
        }
        return id;
    };
    const vetoed = (x: string, y: string): boolean => x !== y && (vetoes.past || pairs.has(x < y ? `${x}:${y}` : `${y}:${x}`));
    return Object.freeze({
        none: false, names: (a: string, b: string) => vetoed(idOf(a), idOf(b)), nameAndId: (canonical: string, id: string) => vetoed(idOf(canonical), id),
    });
}

/**
 * Unicode's collation at its base strength, which reads a letter without its case or its accent, an ø as an o, an æ as an ae: English's,
 * the root's, named, since a collation of no named locale is the host's language's, whose letters may be others.
 */
const BASE = new Intl.Collator('en', { sensitivity: 'base' });

/** A word read through its capitals, so that a dotless ı, which the collation keeps apart, is an i; a ß is then two letters, ss. */
const folded = (word: string): string => word.toUpperCase().toLowerCase();

/**
 * The collation at the base strength, each comparison counted as a unit of `units`; and whether `head` begins `word`, by two of them: the
 * word sorts from it to it and U+FFFF, which the collation puts after every letter.
 */
function collations(units: Units): { readonly compare: (a: string, b: string) => number; readonly begins: (head: string, word: string) => boolean } {
    const compare = (a: string, b: string): number => {
        units.count(1);
        return BASE.compare(a, b);
    };
    return { compare, begins: (head, word) => compare(head, word) <= 0 && compare(word, `${head}\uffff`) < 0 };
}

/** A character of a word as the canonical keeps it, a letter, a digit or a mark (normalize.ts, rule 9); and a mark alone. */
const WORD_CHARACTER = /^[\p{L}\p{N}\p{M}]$/u;
const MARK = /^\p{M}$/u;

/**
 * The words of a canonical `form` writes short, as the canonical writes them: one character, its marks aside ("Ĳ", which it writes "ij"),
 * or a word a full stop follows within the form as the canonical orders it, which it reads as no full given name, but a particle as written
 * (normalize.ts, rules 3, 5.1 and 5.6). The words and their signs are read as the canonical reads them, each sign through NFKC (rules 1, 6, 9).
 */
function formInitials(form: string): ReadonlySet<string> {
    const out = new Set<string>();
    const points = [...form];
    // A rule-6 apostrophe is no character of a word, though Unicode may class it a letter.
    const kept = (k: number): boolean => k < points.length && !isApostrophe(points[k]!) && WORD_CHARACTER.test(points[k]!);
    const counted = (k: number): boolean => kept(k) && !MARK.test(points[k]!);
    const apostrophes = (from: number): number => {
        let k = from;
        while (k < points.length && isApostrophe(points[k]!)) k += 1;
        return k;
    };
    const last = canonicalName(form, 'PERSON').split(' ').filter((w) => w !== '').at(-1);
    for (let k = 0; k < points.length;) {
        if (!counted(k)) { k += 1; continue; }
        const start = k;
        let letters = 0;
        for (;;) {
            for (; kept(k); k += 1) if (!MARK.test(points[k]!)) letters += 1;
            const joined = apostrophes(k);
            if (joined === k || !kept(joined)) break;
            k = joined;
        }
        const written = points.slice(start, k).join('');
        const word = canonicalName(written, 'PERSON');
        // Its stop, past the apostrophes rule 6 removes: a sign NFKC reads as full stops; within the form where more of its words follow,
        // or where the canonical sets the word before its last ("Varc, Geo.").
        const at = apostrophes(k);
        const stop = (points[at] ?? '').normalize('NFKC').startsWith('.');
        const within = stop && (word !== last || points.some((_, i) => i > at && counted(i)));
        if (letters === 1 || (within && !SURNAME_PARTICLES.includes(written.normalize('NFKC').toLowerCase()))) out.add(word);
    }
    return out;
}

/** A canonical's words by their places, from 0: what the marks of a name past its cap name (docs/architecture/formats/codec.md, "The marks"). */
const canonicalWords = (canonical: string): string[] => canonical.split(' ').filter((w) => w !== '');

/**
 * The places of `canonical`'s words `form` writes short (formInitials), in order, each place of a word written again: what a page keeps
 * of a name past its cap, so that the veto reads its canonical's words as it reads them on the form (shortWords).
 */
export function shortPlaces(form: string, canonical: string): number[] {
    const short = formInitials(form);
    return canonicalWords(canonical).flatMap((word, k) => (short.has(word) ? [k] : []));
}

/** The words of `canonical` at `places`, a place past its last word none: the words a form past its cap writes short (shortPlaces). */
export function shortWords(places: Iterable<number>, canonical: string): string[] {
    const words = canonicalWords(canonical);
    return [...places].flatMap((k) => (k < words.length ? [words[k] as string] : []));
}

/**
 * A name the persons' veto reads: its canonical, alone or with the words a form past its cap writes short (shortWords) and its forms as its
 * pages write them, the canonical in the place of one past its cap, which the veto reads as written (readingWork), once an object.
 */
export type VetoName = string | { readonly canonical: string; readonly initials: ReadonlySet<string>; readonly written: readonly string[] };

/**
 * The signs no reader sees, the code points Unicode lists as default ignorable, each read as the person model reads it (ner/wordCharacters.ts):
 * one it reads as a word's own character, a joiner, a mark or a letter, joins the letters about it; any other ends a word, the soft hyphen
 * among them, which the canonical takes out (rule 1). vetoes.test.ts holds them to the model's own words.
 */
const UNSEEN = /\p{Default_Ignorable_Code_Point}/gu;

/** A form with each sign no reader sees that joins a word's letters dropped, so that its letters are read as one word, and any other a space. */
const asRead = (form: string): string => form.replace(UNSEEN, (sign) => (isWordChar(sign) ? '' : ' '));

/** A word of a name as the veto compares it: read through its capitals, and whether it is short, an initial or an abbreviation, read before that fold. */
type Word = { readonly word: string; readonly initial: boolean };

/**
 * A form's written words: the form as the person model reads its signs no reader sees (asRead), then by the canonical's rules (normalize.ts,
 * canonicalName), titles and generational suffixes aside as the canonical's (nameWords).
 */
function writtenWords(form: string): string[] {
    const words = canonicalName(asRead(form), 'PERSON').split(' ').filter((w) => w !== '');
    return words.slice(...nameWordsRange(words));
}

/**
 * A name as the veto reads it, titles and generational suffixes aside (nameWords): how many words it holds; each word of its canonical and
 * of its forms once, as rule 10 folds it, with whether it is short; two lists, its canonical's words as it holds them and as written, whose
 * runs hold every run of a form's, a form's words being those written together where a sign joins them.
 */
type Reading = { readonly count: number; readonly words: readonly Word[]; readonly lists: readonly (readonly string[])[] };

/** Each name's reading, built once for the object a name is held in, as the step holds one a node, however many comparisons read it. */
const READINGS = new WeakMap<object, Reading>();

/**
 * A name's reading, built once an object (READINGS), its forms read twice, for the words they write short, then for their words, a unit each
 * code unit of a form read, a checkpoint at each. Only the forms that write its canonical give words, so that one the page's coreference wrote
 * under its tag marks its canonical's words short and no more; a full name where any of them writes two words or more, or its canonical.
 */
function* readingWork(name: VetoName, units: Units): Work<Reading> {
    const held = typeof name === 'string' ? undefined : READINGS.get(name);
    if (held !== undefined) return held;
    const [canonical, forms] = typeof name === 'string' ? [name, []] : [name.canonical, name.written];
    const initials = new Set<string>(typeof name === 'string' ? [] : name.initials);
    for (const form of forms) {
        if (units.spent(form.length)) yield;
        for (const word of formInitials(form)) initials.add(word);
    }
    const own = nameWords(canonical);
    const words = new Map<string, Word>();
    const lists = new Map<string, readonly string[]>();
    const read = (reading: readonly string[]): void => {
        for (const w of reading) {
            const word = { word: folded(w), initial: [...w].length === 1 || initials.has(w) };
            words.set(`${word.initial ? 'i' : 'w'}${word.word}`, word);
        }
    };
    for (const reading of [own, writtenWords(canonical)]) {
        read(reading);
        const list = reading.map(folded);
        lists.set(list.join(' '), list);
    }
    let most = -1;
    for (const form of forms) {
        if (units.spent(form.length)) yield;
        if (canonicalName(form, 'PERSON') !== canonical) continue;
        const written = writtenWords(form);
        if (written.length > most) most = written.length;
        read(written);
    }
    const reading: Reading = { count: most < 0 ? own.length : most, words: [...words.values()], lists: [...lists.values()] };
    if (typeof name !== 'string') READINGS.set(name, reading);
    return reading;
}

/**
 * Whether `word` is in common with one of `other`'s words, read through their capitals: alike with one at the base strength, or with a
 * run of them written together, grown only while it begins the word; or, an initial, beginning one. Three collations at most apart.
 */
function* inCommon(word: Word, other: readonly string[], units: Units): Work<boolean> {
    const { compare, begins } = collations(units);
    for (let i = 0; i < other.length; i++) {
        if (units.spent(0)) yield;
        let run = other[i]!;
        if (compare(run, word.word) === 0 || (word.initial && begins(word.word, run))) return true;
        for (let j = i + 1; j < other.length; j++) {
            if (units.spent(0)) yield;
            if (!begins(run, word.word)) break;
            if (compare((run += other[j]!), word.word) === 0) return true;
        }
    }
    return false;
}

/**
 * Whether two persons' names are full names, two words or more as their canonicals and forms write them, titles and suffixes aside, with no
 * word in common either way, read without case, accents, hyphens or signs no reader sees (inCommon, writtenWords): never one person but by
 * an administrator's link, which alone joins a word a language spells otherwise. A unit a collation and a form read, a checkpoint each PACE_UNITS.
 */
export function* fullNamesApartWork(a: VetoName, b: VetoName, units: Units): Work<boolean> {
    const x = yield* readingWork(a, units);
    const y = yield* readingWork(b, units);
    if (x.count < 2 || y.count < 2) return false;
    // Each word of one, read once, against each of the other's words in each of its two lists, three collations at most, and against each
    // run of them from one, grown a word at a time while it begins the word, three a step: at most three times the product of one name's
    // words and the other list's, and that again times the list's words for the runs, a list at a time.
    for (const [one, other] of [[x, y], [y, x]] as const) {
        for (const w of one.words) for (const list of other.lists) if (yield* inCommon(w, list, units)) return false;
    }
    return true;
}
