// The words of a text as a name's canonical reads them, and those the core cuts beside a text it hands an erasure's rewriting
// (erasureText.ts): whatever code point stands in a word or between two, a cut parts one only between two of its units. And the units a
// rewriting tries a stretch's edges at: a word of a script that writes no space between words parted at its letters and numbers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { firstWords, lastWords, unitsOf, wordsOf } from './index.ts';

test('the first words of a text and its last, each to a unit\'s end or from its start, within the words and the code points asked; the text whole where it holds no more; none asked, none given', () => {
    const text = 'Signed, on the 12 -- by O\u2019Quill & Sons.';
    const all = text.length;
    assert.deepEqual([1, 2, 5, 6, 7, 8].map((n) => firstWords(text, n, all)), [
        { text: 'Signed', words: 1 }, { text: 'Signed, on', words: 2 }, { text: 'Signed, on the 12 -- by', words: 5 }, { text: 'Signed, on the 12 -- by O\u2019Quill', words: 6 },
        { text, words: 7 }, { text, words: 7 }]);
    assert.deepEqual([1, 2, 3, 7, 8].map((n) => lastWords(text, n, all)), [
        { text: 'Sons.', words: 1 }, { text: 'O\u2019Quill & Sons.', words: 2 }, { text: 'by O\u2019Quill & Sons.', words: 3 }, { text, words: 7 }, { text, words: 7 }]);
    assert.deepEqual([firstWords(text, 0, all), lastWords(text, 0, all), firstWords('', 3, 0), lastWords('-- $ --', 3, 7)], [{ text: '', words: 0 }, { text: '', words: 0 }, { text: '', words: 0 }, { text: '-- $ --', words: 0 }]);
    // Within as many code points: to the end of the last word that ends within them, from the start of the first that starts within them; none where no word does.
    assert.deepEqual([5, 6, 20, all - 1].map((units) => firstWords(text, 8, units)), [
        { text: '', words: 0 }, { text: 'Signed', words: 1 }, { text: 'Signed, on the 12', words: 4 }, { text: 'Signed, on the 12 -- by O\u2019Quill & Sons', words: 7 }]);
    assert.deepEqual([4, 5, 30, all - 1].map((units) => lastWords(text, 8, units)), [
        { text: '', words: 0 }, { text: 'Sons.', words: 1 }, { text: 'the 12 -- by O\u2019Quill & Sons.', words: 5 }, { text: 'on the 12 -- by O\u2019Quill & Sons.', words: 6 }]);
    assert.deepEqual([firstWords(text, 6, 20), lastWords(text, 6, 16), lastWords('-- $ --', 3, 6)], [{ text: 'Signed, on the 12', words: 4 }, { text: 'O\u2019Quill & Sons.', words: 2 }, { text: '', words: 0 }],
        'the fewer of the two bounds');
    // Code points, a character of two code units one: a word of letters a unit, one of ideographs a unit each, cut between two of them.
    const wide = (a: string, b: string) => [firstWords, lastWords].flatMap((ends) => [1, 2, 4, 5].map((units) => ends(`${a}${b} ${a}${b}-${a}${b} ${a}${b}`, 8, units).text));
    assert.deepEqual(wide('\u{1d400}', '\u{1d401}'), ['', '\u{1d400}\u{1d401}', '\u{1d400}\u{1d401}', '\u{1d400}\u{1d401} \u{1d400}\u{1d401}', '', '\u{1d400}\u{1d401}', '\u{1d400}\u{1d401}',
        '\u{1d400}\u{1d401} \u{1d400}\u{1d401}']);
    assert.deepEqual(wide('\u{20000}', '\u{20001}'), ['\u{20000}', '\u{20000}\u{20001}', '\u{20000}\u{20001} \u{20000}', '\u{20000}\u{20001} \u{20000}\u{20001}', '\u{20001}', '\u{20000}\u{20001}',
        '\u{20001} \u{20000}\u{20001}', '\u{20000}\u{20001} \u{20000}\u{20001}']);
    // A word of a script that writes no space between words, cut between two units, its marks with their letter; the word it cuts one it holds.
    const thai = '\u0e2d\u0e22\u0e39\u0e48\u0e17\u0e35\u0e48\u0e27\u0e34\u0e20\u0e32 \u0e04\u0e38\u0e13';
    assert.deepEqual([2, 3, 4].map((units) => firstWords(thai, 8, units)), [{ text: '\u0e2d', words: 1 }, { text: '\u0e2d', words: 1 }, { text: '\u0e2d\u0e22\u0e39\u0e48', words: 1 }]);
    assert.deepEqual([6, 7, 8].map((units) => lastWords(thai, 8, units)), [
        { text: '\u0e20\u0e32 \u0e04\u0e38\u0e13', words: 2 }, { text: '\u0e20\u0e32 \u0e04\u0e38\u0e13', words: 2 }, { text: '\u0e27\u0e34\u0e20\u0e32 \u0e04\u0e38\u0e13', words: 2 }]);
    assert.deepEqual([firstWords(thai, 8, thai.length), lastWords(thai, 8, thai.length)], [{ text: thai, words: 2 }, { text: thai, words: 2 }], 'its words counted, not its units');
});

// @lesson -- red with a cut at a word's characters as NFKC writes them, or past a sign two words share, rather than at the code points they come from (erasureText.ts, wordsOf, its
// places): a word cut in two is another word, and a name cut beside its text is read from neither side.
test('the words cut from an end of a text are read again as the words they were, whatever code point stands in them or between two', () => {
    const wrong: string[] = [];
    let points = 0;
    for (let code = 0x20; code <= 0x10ffff; code++) {
        // The surrogates, and the planes past the third but the tags' and the selectors' of the fifteenth: no character is assigned there.
        if ((code >= 0xd800 && code <= 0xdfff) || (code > 0x3ffff && (code < 0xe0000 || code > 0xe01ff))) continue;
        const point = String.fromCodePoint(code);
        points += 1;
        const text = `Zel${point}vian${point}Corvaux ${point} ${point}Brannoc${point}`;
        const all = wordsOf(text).map(({ word }) => word);
        for (let words = 1; words < all.length; words++) {
            const first = wordsOf(firstWords(text, words, text.length).text).map(({ word }) => word);
            const last = wordsOf(lastWords(text, words, text.length).text).map(({ word }) => word);
            // A sign two words share stands in the cut of either: the cut holds the words asked, and what that sign gives of the next.
            if (all.slice(0, words).some((word, i) => first[i] !== word)) wrong.push(`${code.toString(16)}: the first ${words} of ${JSON.stringify(text)}`);
            if (all.slice(-words).some((word, i) => last.at(i - words) !== word)) wrong.push(`${code.toString(16)}: the last ${words} of ${JSON.stringify(text)}`);
        }
    }
    assert.ok(points > 200_000, `${points} code points`);
    assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} words parted`);
});

test('a word is one unit; one of a script that writes no space between words parts at each of its letters and numbers, its marks with each, never inside a code point; its units joined are the word', () => {
    const cases: ReadonlyArray<readonly [string, readonly string[]]> = [
        ['Signed by Zelvian Corvaux-Brannoc', ['Signed', 'by', 'Zelvian', 'Corvaux', 'Brannoc']],
        // Han, kana and kanji, a small kana and the prolonged sound mark (CJ) each a unit, digits and Latin letters written against them one.
        ['\u949f\u5c9a\u6eaa\u5728\u5317\u4eac', ['\u949f', '\u5c9a', '\u6eaa', '\u5728', '\u5317', '\u4eac']],
        ['\u30bd\u30d5\u30a3\u30fc2024\u5e74', ['\u30bd', '\u30d5', '\u30a3', '\u30fc', '2024', '\u5e74']],
        ['Zoom\u3067\u4f1a\u8b70', ['Zoom', '\u3067', '\u4f1a', '\u8b70']],
        // Thai, Lao, Khmer and Myanmar (SA), Javanese (AK): a vowel sign, a tone mark or a subscript's sign with the letter it is written after.
        ['\u0e2d\u0e22\u0e39\u0e48\u0e17\u0e35\u0e48\u0e27\u0e34\u0e20\u0e32', ['\u0e2d', '\u0e22\u0e39\u0e48', '\u0e17\u0e35\u0e48', '\u0e27\u0e34', '\u0e20', '\u0e32']],
        ['\u0ec0\u0e88\u0ebb\u0ec9\u0eb2\u0ea7\u0eb4\u0ea5\u0eb0\u0ea7\u0eb1\u0e99', ['\u0ec0', '\u0e88\u0ebb\u0ec9', '\u0eb2', '\u0ea7\u0eb4', '\u0ea5', '\u0eb0', '\u0ea7\u0eb1', '\u0e99']],
        ['\u179f\u17bb\u1797\u17b6\u179a\u17b7\u1791\u17d2\u1792', ['\u179f\u17bb', '\u1797\u17b6', '\u179a\u17b7', '\u1791\u17d2', '\u1792']],
        ['\u1019\u1031\u102c\u1004\u103a\u101e\u102d\u1014\u103a\u1038', ['\u1019\u1031\u102c', '\u1004\u103a', '\u101e\u102d', '\u1014\u103a\u1038']],
        ['\ua9b1\ua9b8\ua9ab\ua9a0\ua9b6', ['\ua9b1\ua9b8', '\ua9ab', '\ua9a0\ua9b6']],
        // One code point NFKC writes as four ideographs is one unit; a Hangul syllable a unit, as a jamo is.
        ['\u337f\ud3b8\uc9c0', ['\u682a\u5f0f\u4f1a\u793e', '\ud3b8', '\uc9c0']],
        ['\uad89\uc11c\ud558\uac00 \u1112\u1161\u11ab', ['\uad89', '\uc11c', '\ud558', '\uac00', '\u1112', '\u1161', '\u11ab']],
    ];
    for (const [text, units] of cases) {
        const read = unitsOf(text);
        assert.deepEqual(read.map(({ word }) => word), units, text);
        const joined: string[] = [];
        for (const unit of read) joined.push(unit.joined ? `${joined.pop()!}${unit.word}` : unit.word);
        assert.deepEqual(wordsOf(text).map(({ word }) => word), joined, `${text}: the words`);
    }
    assert.deepEqual(unitsOf('TEST \u949f\u5c9a\u6eaa\u3002').map(({ start, end, joined }) => [start, end, joined]), [[0, 4, false], [5, 6, false], [6, 7, true], [7, 8, true]]);
    assert.deepEqual(unitsOf('\u949f\u5c9a\u6eaa \u5728\u5317\u4eac', undefined, 1).map(({ word }) => word), ['\u949f', '\u5c9a', '\u6eaa'], 'the units of the first word alone');
});

// @lesson -- red with an apostrophe after a unit's edge read as no word's (erasureText.ts, unitsOf): the possessive of a name of a script that writes
// no space between words is a word of its own, and the words a name's canonical reads, which the core counts beside a text, are not the canonical's.
test('an apostrophe after a letter of a script that writes no space between words goes on its word, as after any letter', () => {
    assert.deepEqual(unitsOf('\u949f\u5c9a\u6eaa\u2019s \u4e66').map(({ word }) => word), ['\u949f', '\u5c9a', '\u6eaa', '\u2019', 's', '\u4e66']);
    assert.deepEqual(wordsOf('\u949f\u5c9a\u6eaa\u2019s \u4e66').map(({ word }) => word), ['\u949f\u5c9a\u6eaa\u2019s', '\u4e66']);
});

// @lesson -- red with an apostrophe inside a word read as no edge of its units (erasureText.ts, unitsOf): an elided article's word or a case ending's is one
// unit with the name the masker's model reads apart from it, and no stretch of a rewrite starts or ends at the apostrophe.
test('a word parts after an apostrophe inside it, where the masker\'s model parts it, the apostrophe on the unit before; its units joined are the word', () => {
    const cases: ReadonlyArray<readonly [string, readonly string[]]> = [
        ["d'Elvire Sornac", ["d'", 'Elvire', 'Sornac']], ['qu\u2019Elvire', ['qu\u2019', 'Elvire']], ["dell'Ilaria", ["dell'", 'Ilaria']], ["Karavet'in", ["Karavet'", 'in']],
        ["O'Varra", ["O'", 'Varra']], ["rock'n'roll", ["rock'", "n'", 'roll']], ["'Varra'", ["Varra'"]],
    ];
    for (const [text, units] of cases) {
        assert.deepEqual(unitsOf(text).map(({ word }) => word), units, text);
        assert.deepEqual(wordsOf(text).map(({ word }) => word), text.startsWith("'") ? ["Varra'"] : text.split(' '), `${text}: the words`);
    }
    assert.deepEqual(unitsOf("d'Elvire").map(({ start, end, joined }) => [start, end, joined]), [[0, 2, false], [2, 8, true]]);
});

// The census of the letters a word parts at (erasureText.ts, UNSPACED): of the 143,796 letters and numbers NFKC writes as themselves in 17.0, those
// UCD 18.0.0's LineBreak.txt classes ID (111,172), CJ (50), SA (539), AK (329), AP (6), AS (214), H2 (399), H3 (10,773), JL (125), JV (95) and JT (137),
// read with Python's regex module 2026.11.19, whose tables are that UCD's: each parts a word of Latin letters around it.
test('the letters and numbers a word parts at are those Unicode\'s line breaking may break a line at inside a word: their census', () => {
    const points: number[] = [];
    let letters = 0;
    for (let code = 0; code <= 0x10ffff; code++) {
        if (code >= 0xd800 && code <= 0xdfff) continue;
        const point = String.fromCodePoint(code);
        if (!/^[\p{L}\p{N}]$/u.test(point) || point.normalize('NFKC') !== point) continue;
        letters += 1;
        if (unitsOf(`a${point}a`).length === 3) points.push(code);
    }
    assert.deepEqual([letters, points.length, createHash('sha256').update(points.join(',')).digest('hex')],
        [143_796, 123_839, 'e090e5fdf32ec7cf037a4bc681d935291b03ff2fca6e7ef9380e29f7cdc00f0d']);
});
