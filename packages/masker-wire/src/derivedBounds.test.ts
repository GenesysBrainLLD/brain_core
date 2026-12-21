// The measures derived.mask holds a call to (derivedBounds.ts): the strings the masker counts against its bounds, which the core counts
// too when it packs what it sends; and a source's public count, held against the bytes a call's body takes as the channel writes it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES, MAX_WRITE_DICTIONARY_BYTES, bodyBytesOf, derivedNames, derivedProse, derivedSourceCount, derivedSourceSize,
    entriesKey, utf8Bytes,
} from './derivedBounds.ts';
import { MAX_SOURCE_DICTIONARY_BYTES, MAX_SOURCE_WRITES } from './index.ts';

test('the prose is the context and the texts a blank line apart, the context first; the names a blank line apart; the source its texts\' units and its pieces\' bytes', () => {
    const astral = String.fromCodePoint(0x1d4b3);
    assert.equal(derivedProse('TEST context', ['a', 'b']), 'TEST context\n\na\n\nb');
    assert.equal(derivedProse(undefined, ['a', 'b']), 'a\n\nb', 'no context, no blank line before the first text');
    assert.equal(derivedProse(undefined, []), '');
    assert.equal(derivedProse(`${astral}x`, ['y']).length, 6, 'UTF-16 units: a character of two, then a blank line, then one');
    assert.equal(derivedNames(['lease', 'party']), 'lease\n\nparty');
    // Three bytes in four characters, rounded down, piece by piece: 4 characters are 3 bytes, 7 are 5.
    assert.deepEqual(derivedSourceSize({ texts: ['abc', astral], writes: [{ dictionary: ['AAAA', 'AAAAAAA'] }, { dictionary: [] }] }), { units: 5, writes: 2, dictionaryBytes: 8 });
});

test('a write\'s dictionary at the most is MAX_DICTIONARY_PIECES pieces of 18,000 bytes, the cap a piece is cut at, and the masker\'s guard on a source\'s is MAX_SOURCE_WRITES of them', () => {
    assert.deepEqual([MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES, MAX_WRITE_DICTIONARY_BYTES], [151, 18_000, 151 * 18_000]);
    assert.equal(MAX_SOURCE_DICTIONARY_BYTES, MAX_SOURCE_WRITES * MAX_WRITE_DICTIONARY_BYTES);
    const most = Array<string>(MAX_DICTIONARY_PIECES).fill(Buffer.alloc(MAX_DICTIONARY_PIECE_BYTES, 0x5a).toString('base64url'));
    assert.equal(derivedSourceSize({ texts: [], writes: [{ dictionary: most }] }).dictionaryBytes, MAX_WRITE_DICTIONARY_BYTES, 'read off its text, as the masker reads it');
});

test('a text\'s bytes are its UTF-8\'s, a value\'s in a body its JSON\'s and a comma', () => {
    const texts = ['', 'plain', 'caf\u00e9', '\u20ac 12', String.fromCodePoint(0x1d4b3), '\ud800 alone', 'ends \udbff', '\udc00 first', 'tab\tand "quote"', '\u0001'];
    for (const text of texts) {
        assert.equal(utf8Bytes(text), Buffer.byteLength(text, 'utf8'), JSON.stringify(text));
        assert.equal(bodyBytesOf(text), Buffer.byteLength(JSON.stringify(text), 'utf8') + 1, JSON.stringify(text));
    }
});

// @lesson -- red with a source's writes weighed at the most a stored dictionary takes (derivedBounds.ts, derivedSourceCount): a stage or a
// search of many ordinary pages would keep a few writes of its source, every dictionary counted at MAX_DICTIONARY_PIECES pieces.
test('@lesson a source\'s count: its texts\' units, its writes, and no fewer bytes than the body carries of its texts, its lists -- each once -- and its writes\' pieces as they are stored', () => {
    const entries = (n: number) => Array.from({ length: n }, (_, k) => `2entry${n}_${k}`);
    const source = {
        texts: ['The fee stands.', 'caf\u00e9 [AMOUNT_1a2b3c4d5e6f7a8b_1]', 'A third.'], macs: [entries(3), entries(5), [...entries(3)].reverse()],
        writes: [{ memoryId: 'f'.repeat(32), namespace: 'a1'.repeat(8), space: 'space_ops', dictionary: ['AAAA'] }],
    };
    const count = derivedSourceCount(source);
    assert.deepEqual([count.units, count.writes], [15 + 32 + 8, 1]);
    // As the core sends it: each list once, by its entries in any order, each text its list's index; each write's pieces as they are.
    const lists = [...new Set(source.macs.map(entriesKey))];
    const sent = { texts: source.texts, writes: source.writes, macs: lists.map((key) => key.split(' ')), macOf: source.macs.map((m) => lists.indexOf(entriesKey(m))) };
    const skeleton = { texts: [], writes: [], macs: [], macOf: [] };
    const body = Buffer.byteLength(JSON.stringify(sent), 'utf8') - Buffer.byteLength(JSON.stringify(skeleton), 'utf8');
    assert.ok(count.bodyBytes >= body && count.bodyBytes - body <= 3 + 3 + 2 + 1, `${count.bodyBytes} against ${body}: no fewer, a comma more an array`);
    // Sixty-four writes of a page of two pieces fit a call's body, as they are; weighed at the most a dictionary takes, a few would.
    const page = Array<string>(2).fill('A'.repeat(Math.ceil((MAX_DICTIONARY_PIECE_BYTES * 4) / 3)));
    const sixtyFour = derivedSourceCount({ texts: [], macs: [], writes: Array.from({ length: MAX_SOURCE_WRITES }, (_, i) => ({ ...source.writes[0]!, namespace: i.toString(16).padStart(16, '0'), dictionary: page })) });
    assert.ok(sixtyFour.bodyBytes < 32 * 1024 * 1024 && sixtyFour.bodyBytes < MAX_SOURCE_WRITES * 3 * 24_003, `${sixtyFour.bodyBytes}: each write as stored`);
});
