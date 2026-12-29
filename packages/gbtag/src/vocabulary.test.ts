// The entries of a project's clear vocabulary as the core keeps and hands them (vocabulary.ts): their grammar, one length each, so that a
// summary's bytes follow from its counts. The entries here are invented strings of the grammar: only the masker makes real ones.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOCABULARY_ENTRY_LENGTH, VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_MOST_KEYS, isVocabularyEntry, isVocabularyId, vocabularyBytes, vocabularyKeysRoom } from './vocabulary.ts';

const UTF8 = new TextEncoder();
const ID = 'c3178abc5bb4c827';
/** An entry of the grammar: a word count, then 20 base64url characters from a number. */
const entry = (words: 1 | 2 | 3, n: number) => `${words}${n.toString(36).padStart(20, 'A').replace(/[^A-Za-z0-9]/g, '_')}`;

test('@lesson an entry is its phrase\'s word count, 1 to 3, then 20 base64url characters; an id 16 lowercase hex', () => {
    for (const e of ['1AAAAAAAAAAAAAAAAAAAA', '3zzzzzzzzzzzzzzzzzzz-', '2abcdefghij_klmnop9Q8', entry(2, 7)]) assert.ok(isVocabularyEntry(e), e);
    for (const e of ['0AAAAAAAAAAAAAAAAAAAA', '4AAAAAAAAAAAAAAAAAAAA', '1AAAAAAAAAAAAAAAAAAA', '1AAAAAAAAAAAAAAAAAAAAA', '1AAAAAAAAAAAAAAAAAAA=',
        '1AAAAAAAAAAAAAAAAAAA+', '1AAAAAAAAAAAAAAAAAAA/', 'brellow tanning', '', 7, null]) assert.ok(!isVocabularyEntry(e), String(e));
    assert.equal(VOCABULARY_ENTRY_LENGTH, 21);
    assert.ok(isVocabularyId(ID) && !isVocabularyId(ID.toUpperCase()) && !isVocabularyId(`${ID}0`) && !isVocabularyId(ID.slice(1)));
});

test('@lesson a summary\'s bytes follow from its counts: every entry and every id of one length, its JSON is vocabularyBytes, at most at the bounds', () => {
    for (const [e, k, i] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [3, 5, 2], [500, 30, 70]] as const) {
        const summary = {
            entries: Array.from({ length: e }, (_, n) => entry(1, n)), keys: Array.from({ length: k }, (_, n) => entry(2, n)),
            ids: Array.from({ length: i }, (_, n) => n.toString(16).padStart(16, '0')),
        };
        const bytes = [summary.entries, summary.keys, summary.ids].reduce((sum, list) => sum + UTF8.encode(JSON.stringify(list)).length, 0);
        assert.equal(vocabularyBytes(e, k, i), bytes, `${e} entries, ${k} keys', ${i} ids`);
    }
    // At the bounds: 65,536 entries of 21 characters, the keys' in their own room and 65,536 ids of 16, under 4 MB of the masker's 32 MiB body.
    const most = vocabularyBytes(VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_KEYS, VOCABULARY_MOST_IDS);
    assert.equal(most, 65_536 * 24 + 1 + VOCABULARY_MOST_KEYS * 24 + 1 + 65_536 * 19 + 1);
    assert.ok(most < 4_000_000);
    // The room that fewer phrases leave is the keys', and the bytes at the bounds the same.
    assert.deepEqual([0, 1, VOCABULARY_MOST_ENTRIES].map(vocabularyKeysRoom), [VOCABULARY_MOST_KEYS + VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_KEYS + VOCABULARY_MOST_ENTRIES - 1, VOCABULARY_MOST_KEYS]);
    for (const phrases of [1, 1_000, VOCABULARY_MOST_ENTRIES]) assert.equal(vocabularyBytes(phrases, vocabularyKeysRoom(phrases), VOCABULARY_MOST_IDS), most);
});
