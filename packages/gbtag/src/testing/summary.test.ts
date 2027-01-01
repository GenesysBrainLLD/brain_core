// The suites' oracle of the summary the core hands the masker (summary.ts), held on counts written out here to the rule the core's
// statement is held to through it: every one-word entry first, the records' keys' in a list apart, then the most shown, then UTF-16 order, an
// entry at zero left out, one state of the counts one summary, each list cut at its own bound, and the letter of each id in the ids' order. The entries are invented strings of the
// grammar: only the masker makes real ones.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOCABULARY_MOST_ENTRIES, VOCABULARY_MOST_IDS, VOCABULARY_MOST_KEYS, vocabularyKeysRoom } from '../vocabulary.ts';
import { summaryOf } from './summary.ts';

const ID = 'c3178abc5bb4c827';
const OTHER = '0d1e2f3a4b5c6d7e';
/** An entry of the grammar: a word count, then 20 base64url characters from a number. */
const entry = (words: 1 | 2 | 3, n: number) => `${words}${n.toString(36).padStart(20, 'A').replace(/[^A-Za-z0-9]/g, '_')}`;

test('@lesson the summary the core hands the masker: every one-word entry before a longer one, the records\' keys\' in a list apart, those of a value before those of none, then the most shown, then UTF-16 order; an entry at zero left out; one state, one summary', () => {
    const [two9, one1a, one1b, one2, gone, three5] = [entry(2, 1), entry(1, 2), entry(1, 3), entry(1, 4), entry(1, 5), entry(3, 6)];
    // How a key's field is written, a word there or a tag, however many rows write it so; and the tag that it holds of no value.
    const [word, tag, field, none] = [`2word${'A'.repeat(16)}`, `2${ID}AAAA`, `3${ID}AAAA`, `3${ID.toUpperCase()}AAAA`];
    const counts = new Map<string, number>([[none, 6], [field, 95], [tag, 70], [word, 80], [two9, 9], [one1a, 1], [one1b, 1], [one2, 2], [gone, 0], [three5, 5]]);
    const ids = new Map<string, number>([[OTHER, 1], [ID, 3], ['ffffffffffffffff', 0]]);
    const summary = summaryOf(counts, ids);
    assert.deepEqual(summary, { entries: [one2, ...[one1a, one1b].sort(), two9, none, three5], keys: [word, tag, field], ids: [ID, OTHER], types: '--' });
    assert.deepEqual([summaryOf(counts, ids, new Map([[OTHER, 'LOCATION'], ['ffffffffffffffff', 'PERSON']])).types, summaryOf(counts, ids, new Map([[ID, 'PERSON'], [OTHER, 'ORGANIZATION']])).types], ['-L', 'PO'], 'a name\'s letter beside its id');
    assert.deepEqual(summaryOf(new Map([...counts].reverse()), new Map([...ids].reverse())), summary, 'the counts\' order changes nothing');
    // At the bound, a one-word entry shown once is kept before a longer one shown many times; the ids at their bound the most shown.
    const many = new Map<string, number>(Array.from({ length: VOCABULARY_MOST_ENTRIES }, (_, i) => [entry(2, i + 100), 50] as const));
    many.set(entry(1, 99), 1);
    const cut = summaryOf(many, new Map(Array.from({ length: VOCABULARY_MOST_IDS + 1 }, (_, i) => [i.toString(16).padStart(16, '0'), i === 0 ? 1 : 2] as const)));
    assert.equal(cut.entries.length, VOCABULARY_MOST_ENTRIES);
    assert.equal(cut.entries[0], entry(1, 99));
    assert.equal(cut.ids.length, VOCABULARY_MOST_IDS);
    assert.ok(!cut.ids.includes('0'.repeat(16)), 'the least shown id is the one cut');
    // A room each: a full list of phrases pushes out no key's entry, however little shown, nor a full list of keys' a phrase.
    const keyed = new Map(Array.from({ length: VOCABULARY_MOST_KEYS + 1 }, (_, i) => [`2${i.toString(16).padStart(16, '0')}AAAA`, i === 0 ? 1 : 90] as const));
    const both = summaryOf(new Map([...many, ...keyed]), new Map());
    assert.deepEqual([both.entries, both.keys.length], [cut.entries, VOCABULARY_MOST_KEYS]);
    assert.ok(!both.keys.includes(`2${'0'.repeat(16)}AAAA`), 'the least shown key\'s entry is the one cut');
    // What the phrases leave of theirs is the keys' too, and past it an entry of no value is cut before one of a value, however shown.
    const fields = new Map(Array.from({ length: VOCABULARY_MOST_ENTRIES }, (_, i) => [`3${i.toString(16).padStart(16, '0')}AAAA`, 100] as const));
    const few = summaryOf(new Map([[two9, 1], ...keyed, ...fields]), new Map());
    assert.deepEqual([few.entries, few.keys.length], [[two9], vocabularyKeysRoom(1)]);
    assert.deepEqual([few.keys.filter((entry) => entry.startsWith('2')).length, few.keys.indexOf(`2${'0'.repeat(16)}AAAA`)], [VOCABULARY_MOST_KEYS + 1, VOCABULARY_MOST_KEYS]);
});
