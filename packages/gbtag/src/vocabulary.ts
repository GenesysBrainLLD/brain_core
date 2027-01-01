// A project's clear vocabulary as the core keeps and hands it: the entries the masker answers with each write it masks, made under a key
// only the masker holds (services/masker/src/tags/vocabulary.ts), and the ids of the write's Tier 1 and 2 tags. An entry is of a phrase
// that the write shows in clear, its word count then 20 characters of base64url; or of how a typed record writes a field of its key
// (VOCABULARY_KEY_ENTRY). An id is 16 lowercase hex. The core counts each per stored text, lowers the counts when a text is removed or
// rewritten, and hands the masker, with each question, those above zero, ranked and cut to the bounds below, the keys' entries in a list
// apart, and beside the ids a letter each, the type of a name (services/core/src/repositories/vocabularySummary.ts). Every entry and every
// id of one length, a summary's bytes follow from its counts (vocabularyBytes): its readers bound the counts.

/** The characters of an entry, each ASCII: the first 1 to 3, the others base64url's. */
export const VOCABULARY_ENTRY_LENGTH = 21;

/**
 * How the entry of a field of a typed record's key begins, as the text of a pattern: `2word`, where the row shows a word there; `2` and an
 * identity's id, where it holds its tag for a value; and `3` and the id, which says of that tag no value; each before a digest. The entry of a
 * phrase of two words begins so once in 2^24.
 */
export const VOCABULARY_KEY_ENTRY = '^(2word|[23][0-9a-f]{16})';

/** The most phrases' entries a summary carries to the masker: a project's past it hands the first of its ranking. Provisional. */
export const VOCABULARY_MOST_ENTRIES = 65_536;

/** The room that the entries of typed records' keys have of their own in a summary, which no phrase takes, however many a project's pages show. Provisional. */
export const VOCABULARY_MOST_KEYS = 32_768;

/**
 * The most entries of keys a summary carries beside so many phrases' entries: their own room, and what the phrases leave of theirs. Past it those that
 * say how a value is written are kept first, then the most shown.
 */
export const vocabularyKeysRoom = (phrases: number): number => VOCABULARY_MOST_KEYS + VOCABULARY_MOST_ENTRIES - phrases;

/** The most identity ids a summary carries: the project's tags past it are cut, the most shown kept. Provisional. */
export const VOCABULARY_MOST_IDS = 65_536;

/**
 * The names of a summary that come first, those it shows most: handed with their words too, and read before any other, so that one of the others, of whom the letter
 * alone tells the type, never takes the place of a tag that is asked without it.
 */
export const VOCABULARY_NAMES_FIRST = 2_048;

/** The letter that says of an id that it is a name's, by the name's type; and the one of any other id, or of a name whose type the core does not hold. */
export const VOCABULARY_NAME_LETTERS = Object.freeze({ PERSON: 'P', ORGANIZATION: 'O', LOCATION: 'L' } as const);
export const VOCABULARY_NO_NAME = '-';
const LETTERS = new RegExp(`^[${Object.values(VOCABULARY_NAME_LETTERS).join('')}${VOCABULARY_NO_NAME}]*$`);

const ENTRY = /^[1-3][A-Za-z0-9_-]{20}$/;
const ID = /^[0-9a-f]{16}$/;

const WORD_CHARACTER = /[\p{L}\p{M}\p{N}]/u;

/**
 * The class of a word's characters as a phrase reads words (services/masker/src/tags/vocabulary.ts), a letter, a mark or a number, as the
 * text of a pattern: a string, which no caller can change as it could a RegExp (tools/boundaries/policyObjects.test.ts). A text cut between
 * two of them has a word no phrase of the whole shows, so the core cuts a source text where one side is none (insideAWord).
 */
export const VOCABULARY_WORD_CLASS: string = WORD_CHARACTER.source;

/** Whether a cut between two code points, either absent at a text's end, falls inside a word: both are of one. */
export function insideAWord(before: string | undefined, after: string | undefined): boolean {
    return before !== undefined && after !== undefined && WORD_CHARACTER.test(before) && WORD_CHARACTER.test(after);
}

/** Whether a value is an entry of the vocabulary's grammar. */
export function isVocabularyEntry(value: unknown): value is string {
    return typeof value === 'string' && ENTRY.test(value);
}

/** Whether a value is a Tier 1 or 2 tag's id. */
export function isVocabularyId(value: unknown): value is string {
    return typeof value === 'string' && ID.test(value);
}

/** Whether a value is the letters of so many ids, one each: a name's by its type, or none's. */
export function isVocabularyTypes(value: unknown, ids: number): value is string {
    return typeof value === 'string' && value.length === ids && LETTERS.test(value);
}

/**
 * The bytes of a summary's three lists and of its ids' letters as JSON in UTF-8, for so many phrases' entries, keys' and ids: each entry its
 * length and three, each id 19 and its letter, two brackets a list and two quotes the letters.
 */
export function vocabularyBytes(entries: number, keys: number, ids: number): number {
    const list = (n: number, width: number) => (n === 0 ? 2 : n * (width + 3) + 1);
    return list(entries, VOCABULARY_ENTRY_LENGTH) + list(keys, VOCABULARY_ENTRY_LENGTH) + list(ids, 16) + ids + 2;
}
