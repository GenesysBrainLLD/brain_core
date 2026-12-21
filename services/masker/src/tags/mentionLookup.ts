// The ml1_ pairs of gbtag/1: opaque keys by which a later read finds a person by a first name or a surname alone, each naming the
// identity's id, never its clear text (docs/architecture/formats/tags.md, "ml1_"). THE KEY: `ml1_` then the 64 lowercase hex of HMAC-SHA256 under K_lookup
// (tags/keys.ts) of `PERSON|<component>|<word>`. THE COMPONENTS, from the identity's canonical, its leading titles and trailing
// generational suffixes left out: its first word and its last, a single word both. FOR WHOM: every identity of the class `name`, whatever
// its proposed type, so that a person first proposed as something else keeps its pairs; the core keeps them only when the winning type is
// PERSON. Every name gives the same two pairs whatever it writes: a component under MIN_COMPONENT code points, or none, takes the key of
// `NONE|<component>|<id>`, which no word's message is and no other identity holds, so that a passage's pairs say nothing of how long a
// name's words are. A pair names the id, not an anchor.

import { createHmac } from 'node:crypto';
import type { Identity } from './identity.ts';
import type { TagKeys } from './keys.ts';
import { WORD_KEYS_MOST } from '../../../../packages/masker-wire/src/wordKeys.ts';
import { GENERATIONAL_SUFFIXES, TITLES } from './lexicon.ts';

export type MentionLookupPair = {
    /** ml1_ and 64 lowercase hex. */
    readonly key: string;
    /** The identity's id: a pair names the id, not an anchor. */
    readonly id: string;
    readonly component: 'first' | 'surname';
    readonly version: 1;
};

const MIN_COMPONENT = 3;

/** Where the words a first name and a surname are read from begin and end among a canonical's words: its titles and generational suffixes left out. */
export function nameWordsRange(words: readonly string[]): readonly [number, number] {
    let first = 0;
    let last = words.length;
    while (first < last && TITLES.includes(words[first]!)) first += 1;
    while (last > first && GENERATIONAL_SUFFIXES.includes(words[last - 1]!)) last -= 1;
    return [first, last];
}

/** The words of a canonical a first name and a surname are read from: its titles and generational suffixes left out. */
export function nameWords(canonical: string): string[] {
    const words = canonical.split(' ').filter((w) => w !== '');
    return words.slice(...nameWordsRange(words));
}

/** The key of a component's word, as a pair of it writes it; none for a word under MIN_COMPONENT code points, whose pair is none's. */
export function lookupKey(keys: TagKeys, component: 'first' | 'surname', word: string): string | null {
    return [...word].length >= MIN_COMPONENT ? `ml1_${createHmac('sha256', keys.lookup).update(`PERSON|${component}|${word}`, 'utf8').digest('hex')}` : null;
}

/** The ml1_ pairs of an identity: none unless its class is `name`; else one a component, its word's, or none's for no word or a word under MIN_COMPONENT. */
export function mentionLookupPairs(keys: TagKeys, identity: Identity): MentionLookupPair[] {
    if (identity.class !== 'name') return [];
    const words = nameWords(identity.canonical);
    const components = [['first', words[0]], ['surname', words.at(-1)]] as const;
    return components.map(([component, word]) => ({
        key: (word === undefined ? null : lookupKey(keys, component, word)) ?? `ml1_${createHmac('sha256', keys.lookup).update(`NONE|${component}|${identity.id}`, 'utf8').digest('hex')}`,
        id: identity.id,
        component,
        version: 1 as const,
    }));
}

const WORDS = new Intl.Segmenter('und', { granularity: 'word' });

/**
 * A person's canonical's words as Unicode segments them (UAX #29, the runtime's ICU), every script's and of any length -- "李明" two, "Ivo"
 * one --, its titles and generational suffixes left out as its components' are (nameWordsRange), and an initial too, a word of one letter
 * of an alphabet ("E." of "E. Rossetti", "י." of "י. כהן"), which a language writes as a word ("e", "y"): the words a later mention is written as.
 */
export function personWords(canonical: string): string[] {
    const words = [...WORDS.segment(canonical)].filter((s) => s.isWordLike).map((s) => s.segment);
    return words.slice(...nameWordsRange(words)).filter((word) => !INITIAL.test(word));
}
/** A word of one letter with its marks, none a syllable's sign (Han's, Hangul's): an initial. */
const INITIAL = /^(?![\p{Ideographic}\p{sc=Hangul}])\p{L}\p{M}*$/u;

/** The mw1_ key of a word of a person's canonical (docs/architecture/formats/tags.md, "mw1_"): HMAC-SHA256 under K_lookup of `PERSON|word|<word>`. */
export const wordKey = (keys: TagKeys, word: string): string => `mw1_${createHmac('sha256', keys.lookup).update(`PERSON|word|${word}`, 'utf8').digest('hex')}`;

/**
 * A person's name's word keys, WORD_KEYS_MOST of them: its words' keys, each once, what a question's word is read as the name of
 * (pipeline/mask.ts); then keys of no word (`NONE|word|<id>|<n>`, which no word's message is and no other identity holds), so that how many
 * words a name writes is told by none of its keys.
 */
export function nameWordKeys(keys: TagKeys, identity: { readonly id: string; readonly canonical: string }): string[] {
    const words = [...new Set(personWords(identity.canonical).map((w) => wordKey(keys, w)))].slice(0, WORD_KEYS_MOST);
    for (let n = words.length; n < WORD_KEYS_MOST; n++) words.push(`mw1_${createHmac('sha256', keys.lookup).update(`NONE|word|${identity.id}|${n}`, 'utf8').digest('hex')}`);
    return words;
}
