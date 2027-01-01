// The clear vocabulary of a masked text, as the masker hands it to the core: each phrase the text shows in clear between two tags, as an
// entry -- the phrase's word count, then a digest under K_vocab (keys.ts) --, and the ids of its Tier 1 and 2 tags. The core counts them
// per stored text and hands them back with each question (packages/gbtag, vocabulary.ts), which drops a reading only on an entry the
// masker made under its project's root. A phrase reads as a surface's key does: each stretch unescaped, lower case, white space one space,
// from a word's first character to a word's last, of 1 to PHRASE_MOST_WORDS words, a word a run of letters, marks and numbers; never
// across a tag. So a surface's key is a phrase of a text if and only if the surface stands in clear in it, case and white space aside.
// A word past PHRASE_MOST_UNITS alone is no phrase: its entry, apart and counted by none, vouches for it in a later call's source. Beside the
// phrases, how a typed record writes each field of its key: the word it shows there, or the tag, an entry of its own kind, never the two,
// told from a phrase's by how it begins (packages/gbtag, VOCABULARY_KEY_ENTRY). The grammar of a phrase is the masker's alone: no code of
// the core reads one.

import { Buffer } from 'node:buffer';
import { createHmac, type Hmac } from 'node:crypto';
import { REDACTED, VOCABULARY_NAMES_FIRST, VOCABULARY_WORD_CLASS, parseTags, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { TAG_SCHEMA, type NameType, type Tier12Type } from '../entities.ts';
import type { TagKeys } from './keys.ts';

/** The most words a phrase holds: a reading of more stays masked. Provisional, as the summary's bounds: the final benchmark sizes them. */
export const PHRASE_MOST_WORDS = 3;

/** The longest phrase, in UTF-16 units: a longer one is no phrase, and its reading stays masked; a longer word has an entry apart. */
export const PHRASE_MOST_UNITS = 256;

/** The bytes of the HMAC an entry keeps: 120 bits, so that a false match within a summary's bounds is negligible. */
const ENTRY_DIGEST_BYTES = 15;

const WORD_CHAR = new RegExp(VOCABULARY_WORD_CLASS, 'u');
const SPACES = /\s+/gu;
const WORD_RUN = new RegExp(`${VOCABULARY_WORD_CLASS}+`, 'gu');

/** A clear text as the vocabulary reads it: lower case, every run of white space one space, none at either end. */
export function vocabularyForm(clear: string): string {
    // A final sigma folded into sigma: JavaScript lowers a capital sigma by what follows it, so a cut ending after one ("Ε.Σ.") would
    // write ς where its whole page writes σ, and the cut's phrase would be vouched for by none of the page's entries.
    return clear.toLowerCase().replace(/ς/gu, 'σ').replace(SPACES, ' ').trim();
}

/** A value as the store compares a field with a filter's text (services/core/src/repositories/storeReads.ts, sameText): each letter small by itself, whatever stands beside it, and nothing else folded. */
export const storedForm = (clear: string): string => Array.from(clear, (c) => String.fromCodePoint(c.toLowerCase().codePointAt(0)!)).join('');

/** The words of a clear text in lower case, in their order: what rule 1 of a question's reconciliation looks up one by one. */
export function vocabularyWords(clear: string): string[] {
    return [...vocabularyForm(clear).matchAll(WORD_RUN)].map((m) => m[0]);
}

/** Where each word of a text stands in it, in their order: a run of letters, marks and numbers, as a phrase reads one. */
export function wordRuns(text: string): Array<{ readonly start: number; readonly end: number }> {
    return [...text.matchAll(WORD_RUN)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/** How many words a phrase holds. */
export function phraseWords(phrase: string): number {
    return phrase.match(WORD_RUN)?.length ?? 0;
}

/** A surface's phrase: its vocabulary form, where it begins and ends with a word and holds 1 to PHRASE_MOST_WORDS words within PHRASE_MOST_UNITS; else null. */
export function surfaceKey(clear: string): string | null {
    const form = vocabularyForm(clear);
    if (form === '' || form.length > PHRASE_MOST_UNITS) return null;
    if (!WORD_CHAR.test(firstCodePoint(form)) || !WORD_CHAR.test(lastCodePoint(form))) return null;
    const words = phraseWords(form);
    return words >= 1 && words <= PHRASE_MOST_WORDS ? form : null;
}

/** The phrase of a clear text from its word `first`, from 0, to its third, or to its last of fewer; null for one of no word, or past PHRASE_MOST_UNITS. */
export function phraseAt(clear: string, first = 0): string | null {
    const form = vocabularyForm(clear);
    const words = [...form.matchAll(WORD_RUN)].slice(first, first + PHRASE_MOST_WORDS);
    if (words.length === 0) return null;
    const phrase = form.slice(words[0]!.index, words.at(-1)!.index + words.at(-1)![0].length);
    return phrase.length > PHRASE_MOST_UNITS ? null : phrase;
}

/** The phrase that a record's line, `field: value`, shows of the two together: the name's last word and the value's first two at the most; null for a value of no word. */
export const linePhrase = (field: string, value: string): string | null =>
    (phraseWords(vocabularyForm(value)) === 0 ? null : phraseAt(`${field}: ${value}`, phraseWords(vocabularyForm(field)) - 1));

/** One part of the HMAC's message: its length in UTF-8 bytes, a colon, its bytes (tags/identity.ts). */
function part(mac: Hmac, text: string): void {
    const bytes = Buffer.from(text, 'utf8');
    mac.update(`${bytes.byteLength}:`);
    mac.update(bytes);
}

/**
 * A typed record's digest (RecordBinding): HMAC-SHA256 under K_vocab of its kind, the schema, its Space, its write, its version, its place and its
 * lines, each a part of its length -- the lines' text, a value's tag as written, an identity's tag by its id alone, each its kind first --, so
 * that no text writes what a tag does and a type its tags take at their first stage moves none.
 */
export function recordMacOf(keys: TagKeys, record: { readonly space: string; readonly write: string; readonly version: string; readonly ordinal: number }, lines: string): string {
    const mac = createHmac('sha256', keys.vocab);
    for (const text of ['vr2', TAG_SCHEMA, record.space, record.write, record.version, String(record.ordinal)]) part(mac, text);
    let at = 0;
    for (const tag of parseTags(lines)) {
        part(mac, `t${lines.slice(at, tag.start)}`);
        part(mac, tag.kind === 'tier12' ? `i${tag.id}` : `v${lines.slice(tag.start, tag.end)}`);
        at = tag.end;
    }
    part(mac, `t${lines.slice(at)}`);
    return mac.digest().toString('base64url');
}

/** A phrase's entry: its word count, then the first ENTRY_DIGEST_BYTES of HMAC-SHA256 under K_vocab of the kind, the schema and the phrase, in base64url. */
export function entryOf(keys: TagKeys, phrase: string): string {
    if (phrase === '' || /\p{Cs}/u.test(phrase)) throw new RangeError('an entry is of a phrase, with no lone surrogate');
    const mac = createHmac('sha256', keys.vocab);
    part(mac, 've1');
    part(mac, TAG_SCHEMA);
    part(mac, phrase);
    return `${phraseWords(phrase)}${mac.digest().subarray(0, ENTRY_DIGEST_BYTES).toString('base64url')}`;
}

/** What a field of a type's key holds: the type's name, and the field's. */
export type KeyField = { readonly type: string; readonly field: string };

function keyDigest(keys: TagKeys, of: KeyField, held: readonly string[], bytes: number): string {
    const mac = createHmac('sha256', keys.vocab);
    for (const text of ['vk1', TAG_SCHEMA, of.type, of.field, ...held]) part(mac, text);
    return mac.digest().subarray(0, bytes).toString('base64url');
}

/**
 * The entry of a word that a row shows whole in a field of its key, as it writes it: by it a filter of the field asks that writing, whatever tag another text gives it.
 * Another one where the type's rows were not `told` to the end, and that alone: an entry that changed where a tag of the word comes into the
 * field would tell the core, which stores them beside the rows, which tag hides the word.
 */
export const keyWordEntry = (keys: TagKeys, of: KeyField, clear: string, told: boolean): string => `2word${keyDigest(keys, of, [`${told ? '' : 'mixed '}word ${storedForm(clear)}`], 12)}`;

/**
 * The entry of an identity's tag that a row holds whole in a field of its key for a value: by it a filter of the field by that value asks the tag,
 * whatever text shows the word, and one by another spelling of the name, which other rows may show, does not. Another one where this is not the
 * `alone` tag of the value that the type's rows hold, or may not be; of a word that they show it says nothing (keyWordEntry). The id as the row
 * writes it, by which an erasure takes the entry with it (services/core/src/repositories/storeErasure.ts), then a digest of the field, the tag
 * and the value, which nobody without the key can hold beside a word's: no entry of a row ties a tag to a word.
 */
export const keyTagEntry = (keys: TagKeys, of: KeyField, { type, id }: { readonly type: Tier12Type; readonly id: string }, clear: string, alone: boolean): string =>
    `2${id}${keyDigest(keys, of, [`${alone ? '' : 'mixed '}tag ${type} ${id} ${vocabularyForm(clear)}`], 3)}`;

/** What stands in clear before a tag and after it. */
export type Around = readonly [string, string];

/**
 * The entry of an identity's tag that a row holds in a field of its key, with what stands `around` it there, whatever value it hides: what the core
 * reads in the row itself. By it a filter of the field knows that a row holds the very text it would ask: another spelling's tag, or one beside the
 * signs or the words that the masking leaves in clear.
 */
export const keyFieldEntry = (keys: TagKeys, of: KeyField, { type, id }: { readonly type: Tier12Type; readonly id: string }, around: Around = ['', '']): string =>
    `3${id}${keyDigest(keys, of, [`field ${type} ${id}`, ...around], 3)}`;

/**
 * What a project's stores show in clear and hold, as the core's summary hands it with a question: the entries of their phrases, those of their
 * typed records' keys, and the ids of their tags, each list the most shown first and cut at its bound (packages/gbtag, vocabulary.ts); and, of
 * the ids that are a name's, the type that the registry saved, none of one that it does not hold.
 */
export type QuestionVocabulary = { readonly entries: ReadonlySet<string>; readonly keys: ReadonlySet<string>; readonly ids: ReadonlySet<string>; readonly names?: HeldNames };
/** The names among a summary's ids, each by its type, and the VOCABULARY_NAMES_FIRST of them that more texts show: any other is a rare one. */
export type HeldNames = { readonly types: ReadonlyMap<string, NameType>; readonly first: ReadonlySet<string> };
/** The names of a summary, `types` in its ids' order. */
export function heldNamesOf(types: ReadonlyMap<string, NameType>): HeldNames {
    const first = new Set<string>();
    for (const id of types.keys()) { if (first.size === VOCABULARY_NAMES_FIRST) break; first.add(id); }
    return { types, first };
}

/** What one text shows in clear: its phrases' entries and its Tier 1 and 2 tags' ids, each once, in UTF-16 order. */
export type TextVocabulary = { readonly entries: string[]; readonly ids: string[] };

/** A text's vocabulary and its long words' entries, each once, in UTF-16 order: an entry for every word it shows in clear. */
export type TextEntries = { readonly vocabulary: TextVocabulary; readonly uncounted: string[] };

/**
 * The phrases, the ids and the long words of one masked text: a long word is past PHRASE_MOST_UNITS alone, so no phrase holds it, and its
 * entry vouches for it apart. `step` counts each unit of work: the lessons hold it linear in the text.
 */
export function phrasesOfMasked(masked: string, step: () => void = () => {}): { readonly phrases: Set<string>; readonly ids: Set<string>; readonly longWords: Set<string> } {
    const phrases = new Set<string>();
    const ids = new Set<string>();
    const longWords = new Set<string>();
    let at = 0;
    for (const stop of stopsOf(masked, step)) {
        phrasesOf(unescapeLiterals(masked.slice(at, stop.start)), phrases, step, longWords);
        if (stop.id !== undefined) ids.add(stop.id);
        at = stop.end;
    }
    phrasesOf(unescapeLiterals(masked.slice(at)), phrases, step, longWords);
    return { phrases, ids, longWords };
}

const vocabularyOf = (keys: TagKeys, read: { readonly phrases: Set<string>; readonly ids: Set<string> }): TextVocabulary => (
    { entries: [...read.phrases].map((p) => entryOf(keys, p)).sort(), ids: [...read.ids].sort() });

/**
 * A masked text's vocabulary and, apart, the entries of its long words, which no count counts, since no question's reading is one
 * (surfaceKey): together, an entry for every word the text shows in clear, what authenticates it as a later call's source.
 */
export function maskedTextEntries(keys: TagKeys, masked: string, step: () => void = () => {}): TextEntries {
    const read = phrasesOfMasked(masked, step);
    return { vocabulary: vocabularyOf(keys, read), uncounted: [...read.longWords].map((word) => entryOf(keys, word)).sort() };
}

/** A clear text's vocabulary, the text read as written and whole: an identifier the core stores as it came, no tag in it. */
export function clearTextVocabulary(keys: TagKeys, clear: string): TextVocabulary {
    const phrases = new Set<string>();
    phrasesOf(clear, phrases, () => {});
    return { entries: [...phrases].map((p) => entryOf(keys, p)).sort(), ids: [] };
}

type Stop = { readonly start: number; readonly end: number; readonly id?: string };

/** Where a masked text's clear stretches stop: each strict tag (a Tier 1 or 2 one with its id) and each REDACTED outside a tag, in order, merged in one pass. */
function stopsOf(masked: string, step: () => void): Stop[] {
    const tags = parseTags(masked);
    const stops: Stop[] = [];
    let t = 0;
    for (let i = masked.indexOf(REDACTED); i >= 0; i = masked.indexOf(REDACTED, i + REDACTED.length)) {
        step();
        while (t < tags.length && tags[t]!.end <= i) {
            step();
            stops.push(stopOf(tags[t++]!));
        }
        if (t < tags.length && tags[t]!.start < i + REDACTED.length) continue;
        stops.push({ start: i, end: i + REDACTED.length });
    }
    for (; t < tags.length; t++) {
        step();
        stops.push(stopOf(tags[t]!));
    }
    return stops;
}

const stopOf = (t: ReturnType<typeof parseTags>[number]): Stop => (t.kind === 'tier12' ? { start: t.start, end: t.end, id: t.id } : { start: t.start, end: t.end });

/**
 * Every phrase of one clear stretch, added to `into`: each slice from a word's start to a word's end, of 1 to PHRASE_MOST_WORDS words; a
 * word past PHRASE_MOST_UNITS alone, to `long`. A phrase holding a lone surrogate is none: no question holds one (pipeline/mask.ts refuses
 * it), and UTF-8 cannot write it; a word never holds one, being letters, marks and numbers.
 */
function phrasesOf(clear: string, into: Set<string>, step: () => void, long?: Set<string>): void {
    const form = vocabularyForm(clear);
    if (form === '') return;
    const illFormed = LONE_SURROGATE.test(form);
    const words = [...form.matchAll(WORD_RUN)].map((m) => ({ start: m.index as number, end: (m.index as number) + m[0].length }));
    for (let first = 0; first < words.length; first++) {
        const last = Math.min(words.length, first + PHRASE_MOST_WORDS);
        for (let end = first; end < last; end++) {
            step();
            const start = words[first]!.start;
            const stop = words[end]!.end;
            if (stop - start > PHRASE_MOST_UNITS) {
                if (end === first) long?.add(form.slice(start, stop));
                break;
            }
            const phrase = form.slice(start, stop);
            if (!illFormed || !LONE_SURROGATE.test(phrase)) into.add(phrase);
        }
    }
}

const LONE_SURROGATE = /\p{Cs}/u;

const firstCodePoint = (s: string): string => String.fromCodePoint(s.codePointAt(0) as number);
function lastCodePoint(s: string): string {
    const low = s.charCodeAt(s.length - 1);
    const high = s.charCodeAt(s.length - 2);
    return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? s.slice(-2) : s.slice(-1);
}
