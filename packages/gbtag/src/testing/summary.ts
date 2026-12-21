// The suites' oracle of the summary the core hands the masker with each question: of the counts of a project's entries and ids, those
// above zero, every one-word entry before a longer one, then the most shown, then UTF-16 order, each list cut at its bound. The core
// reads its summary in one statement (services/core/src/repositories/vocabularySummary.ts), and its suites hold that statement to this.

import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS } from '../vocabulary.ts';

/** How many words an entry's phrase holds: its first character, 1 to 3. */
const entryWords = (entry: string): number => entry.charCodeAt(0) - 48;

/**
 * The summary of the counts, an entry or an id each with how many stored texts show it: the entries above zero in their order -- every
 * one-word entry before any longer one, then the most shown, then UTF-16 order --, at most VOCABULARY_MOST_ENTRIES; the ids the most
 * shown, then UTF-16 order, at most VOCABULARY_MOST_IDS. One state of the counts gives one summary.
 */
export function summaryOf(entries: ReadonlyMap<string, number>, ids: ReadonlyMap<string, number>): { readonly entries: string[]; readonly ids: string[] } {
    const utf16 = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    const ranked = [...entries].filter(([, n]) => n > 0).map(([entry, n]) => ({ entry, n, one: entryWords(entry) === 1 }))
        .sort((a, b) => Number(b.one) - Number(a.one) || b.n - a.n || utf16(a.entry, b.entry));
    const idsRanked = [...ids].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || utf16(a[0], b[0]));
    return { entries: ranked.slice(0, VOCABULARY_MOST_ENTRIES).map(({ entry }) => entry), ids: idsRanked.slice(0, VOCABULARY_MOST_IDS).map(([id]) => id) };
}
