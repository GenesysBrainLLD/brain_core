// The suites' oracle of the summary the core hands the masker with each question: of the counts of a project's entries and ids, those
// above zero, in three lists -- the phrases' entries, every one-word phrase's before a longer one's, the typed records' keys' and the ids --, each
// the most shown first, then UTF-16 order, and cut at its bound. The core reads its summary in one statement
// (services/core/src/repositories/vocabularySummary.ts), and its suites hold that statement to this.

import { VOCABULARY_KEY_ENTRY, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, vocabularyKeysRoom } from '../vocabulary.ts';

const KEY_ENTRY = new RegExp(VOCABULARY_KEY_ENTRY);

/**
 * The summary of the counts, an entry or an id each with how many stored texts show it: the phrases' entries above zero, the one-word phrases'
 * first, at most VOCABULARY_MOST_ENTRIES; the keys', those of a value first, at most the room these leave (vocabularyKeysRoom); and the ids, at
 * most VOCABULARY_MOST_IDS; each list then the most shown first, then in UTF-16 order. One state of the counts gives one summary.
 */
export function summaryOf(entries: ReadonlyMap<string, number>, ids: ReadonlyMap<string, number>): { readonly entries: string[]; readonly keys: string[]; readonly ids: string[] } {
    const utf16 = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const ranked = (counts: Iterable<readonly [string, number]>, place: (value: string) => number = () => 0) => [...counts].filter(([, n]) => n > 0)
        .sort((a, b) => place(a[0]) - place(b[0]) || b[1] - a[1] || utf16(a[0], b[0])).map(([value]) => value);
    const phrases = ranked([...entries].filter(([entry]) => !KEY_ENTRY.test(entry)), (entry) => (entry.startsWith('1') ? 0 : 1)).slice(0, VOCABULARY_MOST_ENTRIES);
    return {
        entries: phrases,
        keys: ranked([...entries].filter(([entry]) => KEY_ENTRY.test(entry)), (entry) => Number(entry[0])).slice(0, vocabularyKeysRoom(phrases.length)),
        ids: ranked(ids).slice(0, VOCABULARY_MOST_IDS),
    };
}
