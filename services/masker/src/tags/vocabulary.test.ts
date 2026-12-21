// The clear vocabulary of a masked text (vocabulary.ts): its phrases, never across a tag; a surface's key, a phrase of a text exactly when
// the surface stands in clear there, case and white space aside; each phrase's entry, made under the project's key alone; and the work of
// reading a text's vocabulary, linear in the text. Invented text throughout.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ESCAPE, REDACTED, escapeLiterals, isVocabularyEntry, tier12Tag, tier3Tag } from '../../../../packages/gbtag/src/index.ts';
import { deriveTagKeys } from './keys.ts';
import { TEST_KEYS } from './testing/testKeys.ts';
import {
    PHRASE_MOST_UNITS, PHRASE_MOST_WORDS, clearTextVocabulary, entryOf, maskedTextEntries, phrasesOfMasked, surfaceKey, vocabularyForm,
    vocabularyWords,
} from './vocabulary.ts';

const ID = 'c3178abc5bb4c827';
const OTHER = '0d1e2f3a4b5c6d7e';
const NS = '051bdf696870ec9e';

test('a masked text shows every phrase of one to three words of its clear stretches, in lower case, its white space one space', () => {
    const { phrases, ids } = phrasesOfMasked('Brellow  Tanning\nReport 2019:');
    assert.deepEqual([...phrases].sort(), ['2019', 'brellow', 'brellow tanning', 'brellow tanning report',
        'report', 'report 2019', 'tanning', 'tanning report', 'tanning report 2019'].sort());
    assert.equal(ids.size, 0);
});

test('a phrase never crosses a tag, REDACTED among them, and a Tier 1 or 2 tag gives its id', () => {
    const masked = `Odalys ${tier12Tag('PERSON', ID)} Varrow paid ${tier3Tag('AMOUNT', NS, 1)} to ${tier12Tag('ORGANIZATION', OTHER)} via ${REDACTED} Kelm`;
    const { phrases, ids } = phrasesOfMasked(masked);
    assert.ok(phrases.has('odalys') && phrases.has('varrow paid') && phrases.has('to') && phrases.has('via') && phrases.has('kelm'));
    for (const across of ['odalys varrow', 'paid to', 'via kelm', 'redacted', 'to via']) assert.ok(!phrases.has(across), across);
    assert.deepEqual([...ids].sort(), [OTHER, ID].sort());
});

test('an escaped literal is read as the clear text it stands for', () => {
    const clear = `Veltrin [PERSON_${ID}] Orrin ${ESCAPE}quote`;
    const masked = escapeLiterals(clear);
    assert.notEqual(masked, clear);
    const { phrases, ids } = phrasesOfMasked(masked);
    assert.equal(ids.size, 0, 'a literal tag form is text, never an id');
    assert.ok(!phrases.has(`veltrin [person_${ID}] orrin`), 'three words at most');
    assert.ok(phrases.has(`[person_${ID}] orrin`) === false, 'begins with no word');
    assert.ok(phrases.has(`person_${ID}`), 'the literal\'s words are shown as written');
    assert.ok(phrases.has('quote') && phrases.has(`${ESCAPE.toLowerCase()}quote`) === false);
});

test('a surface\'s key is a phrase exactly when the surface stands in clear, between word borders, but for case and white space', () => {
    const { phrases } = phrasesOfMasked('The Quenfeld-Arrow Trust paid J.P. Varrin on 12 March 2019, as O\'Delve wrote.');
    const shown = (surface: string) => { const key = surfaceKey(surface); return key !== null && phrases.has(key); };
    for (const s of ['quenfeld-arrow', 'QUENFELD-ARROW TRUST', 'j.p.  varrin', '12 march 2019', 'O\'Delve', 'Trust\npaid']) assert.ok(shown(s), s);
    // Not between word borders, another spelling, a word apart, across the comma's word, or beginning or ending with no word.
    for (const s of ['quenfel', 'Arrows', 'jp varrin', 'J. P. Varrin', 'march 2019 as', 'J.P.', '$12', 'Quenfeld Arrow']) assert.ok(!shown(s), s);
    // A surface that begins or ends with no word has no key at all: no phrase could ever show it.
    for (const s of ['J.P.', '$12', '(Quenfeld)', 'Varrin,', '-']) assert.equal(surfaceKey(s), null, s);
});

test('a number in any script is a word, a year among them; a surface past the bounds has no key', () => {
    assert.deepEqual(vocabularyWords('Paid ١٢٣ in 2019, ⅔ of it'), ['paid', '١٢٣', 'in', '2019', '⅔', 'of', 'it']);
    assert.equal(surfaceKey('one two three'), 'one two three');
    assert.equal(surfaceKey('one two three four'), null, `past ${PHRASE_MOST_WORDS} words`);
    assert.equal(surfaceKey('x'.repeat(PHRASE_MOST_UNITS + 1)), null);
    assert.equal(surfaceKey('  '), null);
    assert.equal(vocabularyForm('  \uFF36elt\u00A0\u2003QUEN '), '\uFF56elt quen', 'white space of any kind is one space; no NFKC');
    const long = phrasesOfMasked(`${'a'.repeat(PHRASE_MOST_UNITS)} b`).phrases;
    assert.ok(long.has('b') && !long.has(`${'a'.repeat(PHRASE_MOST_UNITS)} b`), 'a phrase past the units is left out');
});

// @lesson -- red with a word past the phrase's bound read as nothing (vocabulary.ts, phrasesOf): a word of 257 units has no entry, counted
// or apart, and nothing can vouch for it in a later call's source.
test('@lesson a word past PHRASE_MOST_UNITS is no phrase and has an entry apart: at the bound a phrase of one word, one unit past it a long word, read in lower case and never across a tag; its entry is in no vocabulary', () => {
    const at = 'q'.repeat(PHRASE_MOST_UNITS);
    const past = 'Q'.repeat(PHRASE_MOST_UNITS + 1);
    const half = 's'.repeat(200);
    const masked = `Velt ${at} quen ${past} orrin ${half}${tier12Tag('PERSON', ID)}${half}`;
    const read = phrasesOfMasked(masked);
    assert.ok(read.phrases.has(at) && !read.longWords.has(at), 'at the bound, a phrase');
    assert.deepEqual([...read.longWords], [past.toLowerCase()], 'one unit past it, a long word in lower case; the halves a tag parts, two phrases');
    assert.ok([...read.phrases].every((p) => !p.includes(past.toLowerCase())) && read.phrases.has(half), 'no phrase holds the long word');
    const { vocabulary, uncounted } = maskedTextEntries(TEST_KEYS, masked);
    assert.deepEqual(uncounted, [entryOf(TEST_KEYS, past.toLowerCase())]);
    assert.ok(!vocabulary.entries.includes(uncounted[0]!), 'its entry in no vocabulary');
    assert.deepEqual(maskedTextEntries(TEST_KEYS, `Velt ${at} quen`).uncounted, [], 'a text of no long word, none apart');
});

test('a letter outside the BMP is a letter: a name in mathematical bold is a word, read whole', () => {
    const bold = '\u{1d410}\u{1d42e}\u{1d41e}\u{1d427}';
    const { phrases } = phrasesOfMasked(`Paid ${bold} today`);
    assert.ok(phrases.has(`paid ${bold}`.toLowerCase()) && phrases.has(bold.toLowerCase()));
    assert.equal(surfaceKey(bold), bold.toLowerCase());
});

test('@lesson a phrase\'s entry is its word count and a digest under the project\'s key: one phrase one entry, another root other entries', () => {
    const entry = entryOf(TEST_KEYS, 'brellow tanning');
    assert.ok(isVocabularyEntry(entry), entry);
    assert.equal(entry[0], '2');
    assert.equal(entryOf(TEST_KEYS, 'brellow tanning'), entry, 'the same phrase, the same entry');
    assert.notEqual(entryOf(TEST_KEYS, 'brellow tannings'), entry);
    assert.equal(entryOf(TEST_KEYS, 'varrin')[0], '1');
    assert.equal(entryOf(TEST_KEYS, 'j.p. varrin')[0], '3');
    const other = deriveTagKeys(Uint8Array.from({ length: 32 }, (_, i) => 255 - i));
    assert.notEqual(entryOf(other, 'brellow tanning').slice(1), entry.slice(1), 'another project\'s root gives another entry');
    assert.throws(() => entryOf(TEST_KEYS, ''), RangeError);
});

test('@lesson a masked text\'s vocabulary is its phrases\' entries and its tags\' ids, each once, sorted; no phrase travels', () => {
    const masked = `Velt Quen paid ${tier12Tag('PERSON', ID)} and Velt Quen paid ${REDACTED}.`;
    const { vocabulary } = maskedTextEntries(TEST_KEYS, masked);
    const { phrases } = phrasesOfMasked(masked);
    assert.deepEqual(vocabulary.entries, [...phrases].map((p) => entryOf(TEST_KEYS, p)).sort());
    assert.deepEqual(vocabulary.ids, [ID]);
    assert.equal(new Set(vocabulary.entries).size, vocabulary.entries.length);
    assert.ok(vocabulary.entries.every(isVocabularyEntry));
    assert.ok(!JSON.stringify(vocabulary).toLowerCase().includes('velt'), 'an entry holds no phrase');
});

test('@lesson a clear text\'s vocabulary reads it as written, and a phrase holding a lone surrogate is none', () => {
    assert.deepEqual(clearTextVocabulary(TEST_KEYS, 'invoiceTotal amount').entries,
        ['invoicetotal', 'invoicetotal amount', 'amount'].map((p) => entryOf(TEST_KEYS, p)).sort());
    const ill = clearTextVocabulary(TEST_KEYS, 'quen \ud800 velt');
    assert.deepEqual(ill.entries, ['quen', 'velt'].map((p) => entryOf(TEST_KEYS, p)).sort(), 'the words, never the phrase across the surrogate');
});

test('@lesson a text\'s vocabulary costs work linear in its length, its tags and its REDACTED: twice the text, twice the work', () => {
    const some = Array.prototype.some;
    const count = (n: number, words: boolean) => {
        const text = '[PERSON_0123456789abcdef] [REDACTED] '.repeat(n) + (words ? 'Quen paid Velt. '.repeat(n) : '');
        let steps = 0;
        let visits = 0;
        // Every iteration of the reading's own loops is a step; a predicate of Array.prototype.some is counted too.
        Array.prototype.some = function (this: unknown[], callback: (v: unknown, i: number, a: unknown[]) => unknown, thisArg?: unknown) {
            return some.call(this, function (v: unknown, i: number, a: unknown[]) { visits++; return callback.call(thisArg, v, i, a); });
        } as typeof some;
        try {
            maskedTextEntries(TEST_KEYS, text, () => { steps++; });
        } finally {
            Array.prototype.some = some;
        }
        return { steps, visits, units: text.length };
    };
    // Tags and REDACTED alone: a step each, exactly.
    const [one, two, four] = [count(64, false), count(128, false), count(256, false)];
    assert.deepEqual([one.steps, two.steps, four.steps], [128, 256, 512], 'a tag and a REDACTED, two steps, each pair');
    // With words, three phrases a word at most: linear, but for the stretch's last two words.
    const [w1, w2, w4] = [count(64, true), count(128, true), count(256, true)];
    assert.ok(w1.steps > 0 && w1.steps <= w1.units, `${w1.steps} steps for ${w1.units} units`);
    assert.ok(w2.steps <= 2 * w1.steps + 3 && w4.steps <= 4 * w1.steps + 9, `${w1.steps}, ${w2.steps}, ${w4.steps}`);
    assert.deepEqual([one, two, four, w1, w2, w4].map((c) => c.visits), [0, 0, 0, 0, 0, 0], 'no scan of every stop again for each REDACTED');
});
