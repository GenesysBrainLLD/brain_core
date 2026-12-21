// The keys of a name a profile leaves in clear (tags/erasure.ts): each the HMAC-SHA256 under K_erase of its message as docs/architecture/formats/tags.md writes it,
// computed here apart from the module; one name one key whatever its surface; no erasure or piece key holds an identity's id or is computed
// from it, nor is a commitment, a lookup key or the other kind's key, a padding key its own identity's, which the answer names beside it;
// another root, other keys; the pieces of a word, titles and suffixes out, a particle in; a name's pieces' keys as many as a canonical's most
// pieces, the most reached, a padding key's message as long whatever the name. Every name here is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import { identify } from './identity.ts';
import { deriveTagKeys } from './keys.ts';
import { mentionLookupPairs } from './mentionLookup.ts';
import { canonicalName } from './normalize.ts';
import { CANONICAL_BYTES, ERASURE_KEY, NAME_ERASURE_KEYS, PIECE_KEY } from '../../../../packages/masker-wire/src/index.ts';
import { MIN_PIECE_CODE_POINTS, MOST_PIECES, erasureKey, erasureKeysOf, erasurePieceKeys, paddingKey, pieceKey, piecesOfWord } from './erasure.ts';
import { TEST_KEYS } from './testing/testKeys.ts';

/** The message's parts, each its length in UTF-8 bytes, a colon and its bytes (docs/architecture/formats/tags.md, "Identity"). */
const message = (...parts: string[]) => Buffer.concat(parts.flatMap((p) => [Buffer.from(`${Buffer.byteLength(p, 'utf8')}:`), Buffer.from(p, 'utf8')]));
const ek1 = (key: Uint8Array, canonical: string) => `ek1_${createHmac('sha256', key).update(message('ek1', 'gbtag/1', 'name', canonical)).digest('hex')}`;
const ec1 = (key: Uint8Array, piece: string) => `ec1_${createHmac('sha256', key).update(message('ec1', 'gbtag/1', piece)).digest('hex')}`;
const padding = (key: Uint8Array, id: string, place: number) => `ec1_${createHmac('sha256', key).update(message('ec1', 'gbtag/1', '', id, String(place).padStart(3, '0'))).digest('hex')}`;
const ek1Padding = (key: Uint8Array, id: string) => `ek1_${createHmac('sha256', key).update(message('ek1', 'gbtag/1', 'name', '', id)).digest('hex')}`;
const idOf = (canonical: string) => identify(TEST_KEYS, 'PERSON', canonical).id;

const CANONICALS = ['odalys quenfeld', 'brannoc velt', 'torvane ashby holdings', 'quenfeld', 'zé', 'örsk', 'kai'];

test('each key is the HMAC-SHA256 under K_erase of its kind, the schema, the class and the canonical (an erasure key), the piece (a piece\'s key), or the empty piece, the identity\'s id and the place in three digits (a padding key)', () => {
    for (const canonical of CANONICALS) {
        const id = idOf(canonical);
        assert.equal(erasureKey(TEST_KEYS, canonical), ek1(TEST_KEYS.erase, canonical), canonical);
        assert.equal(pieceKey(TEST_KEYS, canonical), ec1(TEST_KEYS.erase, canonical), canonical);
        for (const place of [0, 1, 10, 100, MOST_PIECES - 1]) assert.equal(paddingKey(TEST_KEYS, id, place), padding(TEST_KEYS.erase, id, place), `${canonical}, ${place}`);
        assert.match(erasureKey(TEST_KEYS, canonical), ERASURE_KEY);
        assert.match(pieceKey(TEST_KEYS, canonical), PIECE_KEY);
        assert.match(paddingKey(TEST_KEYS, id, 0), PIECE_KEY);
        assert.equal(erasureKey(TEST_KEYS, canonical).length, 68, 'the core\'s column: ek1_ and 64 hex');
    }
});

test('a name\'s erasure keys, NAME_ERASURE_KEYS in the order of their values: its canonical\'s, and its canonical\'s with every space between two letters of a script that writes no space between words taken out, or the empty canonical\'s with its identity\'s id', () => {
    for (const canonical of CANONICALS) {
        assert.deepEqual(erasureKeysOf(TEST_KEYS, { id: idOf(canonical), canonical }), [ek1(TEST_KEYS.erase, canonical), ek1Padding(TEST_KEYS.erase, idOf(canonical))].sort(), canonical);
    }
    const spaced = '\u7c7e\u5c71 \u6f84\u9999';
    assert.deepEqual(erasureKeysOf(TEST_KEYS, { id: idOf(spaced), canonical: spaced }), [ek1(TEST_KEYS.erase, spaced), ek1(TEST_KEYS.erase, '\u7c7e\u5c71\u6f84\u9999')].sort());
    assert.equal(NAME_ERASURE_KEYS, 2);
});

test('a name\'s pieces\' keys, MOST_PIECES: the keys of its pieces no name before it gave, which it takes, and its identity\'s padding keys from place 0, in the order of their values', () => {
    const given = new Set<string>();
    const named = (canonical: string) => ({ id: idOf(canonical), canonical });
    const first = erasurePieceKeys(TEST_KEYS, named('odalys quenfeld'), given);
    assert.deepEqual(first, [ec1(TEST_KEYS.erase, 'odalys'), ec1(TEST_KEYS.erase, 'quenfeld'),
        ...Array.from({ length: MOST_PIECES - 2 }, (_, place) => padding(TEST_KEYS.erase, idOf('odalys quenfeld'), place))].sort());
    assert.deepEqual([...given], ['odalys', 'quenfeld']);
    // A second name of hers sharing a word: that word's key not again, a padding key in its place; one of no piece, padding keys alone.
    const second = erasurePieceKeys(TEST_KEYS, named('quenfeld velt'), given);
    assert.deepEqual(second, [ec1(TEST_KEYS.erase, 'velt'), ...Array.from({ length: MOST_PIECES - 1 }, (_, place) => padding(TEST_KEYS.erase, idOf('quenfeld velt'), place))].sort());
    const third = erasurePieceKeys(TEST_KEYS, named('zé'), given);
    assert.deepEqual(third, Array.from({ length: MOST_PIECES }, (_, place) => padding(TEST_KEYS.erase, idOf('zé'), place)).sort());
    assert.equal(new Set([...first, ...second, ...third]).size, 3 * MOST_PIECES, 'no key twice');
});

// @lesson -- red with a padding key's message holding the name (erasure.ts, paddingKey, the canonical one of its parts), or its place in as
// many digits as it takes: each of up to MOST_PIECES keys hashes the whole canonical, and a confirmation's time follows its length.
test('@lesson a padding key\'s message is as long for a name of 10 bytes as for one of 1,000: 40 bytes given to each of its HMACs, whatever her words', (t: TestContext) => {
    const hmac = Object.getPrototypeOf(createHmac('sha256', TEST_KEYS.erase)) as { update(data: string | Uint8Array): unknown };
    const update = hmac.update;
    const given = new Map<object, Buffer[]>();
    t.mock.method(hmac, 'update', function counted(this: object, data: string | Uint8Array) {
        given.set(this, [...(given.get(this) ?? []), Buffer.from(data)]);
        return update.call(this, data);
    });
    /** The bytes each padding key's HMAC is given, by its message's first three parts: `ec1`, the schema and the empty piece. */
    const padded = (canonical: string) => {
        const identity = identify(TEST_KEYS, 'PERSON', canonical);
        given.clear();
        const answered = erasurePieceKeys(TEST_KEYS, identity, new Set());
        const messages = [...given.values()].map((parts) => Buffer.concat(parts)).filter((bytes) => bytes.subarray(0, 16).toString() === '3:ec17:gbtag/10:');
        return { canonical: Buffer.byteLength(canonical), keys: answered.length, lengths: [...new Set(messages.map((bytes) => bytes.byteLength))], padding: messages.length };
    };
    const long = ['d', 'k', 't'].map((letter, i) => letter.padEnd(i === 2 ? 332 : 333, 'a')).join(' ');
    assert.deepEqual([padded('ines varga'), padded(long)], [
        { canonical: 10, keys: MOST_PIECES, lengths: [40], padding: MOST_PIECES - 2 },
        { canonical: 1_000, keys: MOST_PIECES, lengths: [40], padding: MOST_PIECES - 3 },
    ]);
});

test('the most pieces a canonical makes, MOST_PIECES: as many words of MIN_PIECE_CODE_POINTS letters, a space between two, fit CANONICAL_BYTES, each its piece and no key padded; a word more does not fit', () => {
    const letters = 'bcdfghjklmnpqrstvwz';
    const words = [...letters].flatMap((a) => [...'aeiou'].flatMap((b) => [...letters].map((c) => `${a}${b}${c}`))).filter((word) => piecesOfWord(word).join() === word);
    assert.equal(MIN_PIECE_CODE_POINTS, 3);
    const most = words.slice(0, MOST_PIECES).join(' ');
    assert.equal(canonicalName(most, 'PERSON'), most, 'a canonical');
    assert.ok(Buffer.byteLength(most, 'utf8') <= CANONICAL_BYTES && Buffer.byteLength(words.slice(0, MOST_PIECES + 1).join(' '), 'utf8') > CANONICAL_BYTES);
    assert.deepEqual(erasurePieceKeys(TEST_KEYS, { id: idOf(most), canonical: most }, new Set()), words.slice(0, MOST_PIECES).map((word) => ec1(TEST_KEYS.erase, word)).sort());
});

test('one name, one erasure key, whatever its surface: every surface its canonical\'s rules make one', () => {
    const surfaces = ['Odalys Quenfeld', 'ODALYS QUENFELD', '  Odalys   Quenfeld ', 'Ms Odalys Quenfeld', 'Dr. Odalys Quenfeld', 'Quenfeld, Odalys',
        'Odalys Quenfeld\'s', 'Odalys Quenfeld’s', 'Ｏdalys Quenfeld', 'Ódalys Quenfeld', '(Odalys Quenfeld)'];
    const keys = new Set(surfaces.map((s) => erasureKey(TEST_KEYS, canonicalName(s, 'PERSON'))));
    assert.deepEqual([...keys], [ek1(TEST_KEYS.erase, 'odalys quenfeld')]);
    // The control: another name, another key; a title before a surname alone stays, a separation an alias may join.
    assert.notEqual(erasureKey(TEST_KEYS, canonicalName('Odalys Quenfelt', 'PERSON')), [...keys][0]);
    assert.notEqual(erasureKey(TEST_KEYS, canonicalName('Ms Quenfeld', 'PERSON')), erasureKey(TEST_KEYS, canonicalName('Quenfeld', 'PERSON')));
});

test('@lesson no erasure key or piece key holds an identity\'s id or is computed from it: neither its commitment, nor a keyed hash of the id or the tag, nor a lookup key', () => {
    let n = 0;
    for (let i = 0; i < 300; i++) {
        const canonical = `quen${i.toString(36)} velt${(i * 7919).toString(36)}`;
        const identity = identify(TEST_KEYS, 'PERSON', canonical);
        const key = erasureKey(TEST_KEYS, canonical);
        const hex = key.slice(4);
        assert.ok(!hex.includes(identity.id), canonical);
        assert.notEqual(hex, identity.commitment);
        for (const fromId of [identity.id, identity.commitment, `[PERSON_${identity.id}]`]) {
            assert.notEqual(hex, createHmac('sha256', TEST_KEYS.erase).update(fromId).digest('hex'));
            assert.notEqual(hex, createHmac('sha256', TEST_KEYS.tag).update(fromId).digest('hex'));
        }
        for (const pair of mentionLookupPairs(TEST_KEYS, identity)) {
            assert.notEqual(pair.key.slice(4), hex);
            const word = canonical.split(' ')[pair.component === 'first' ? 0 : 1] as string;
            assert.notEqual(pieceKey(TEST_KEYS, word).slice(4), pair.key.slice(4), 'a piece\'s key is no lookup key of the same word');
        }
        n += 1;
    }
    assert.equal(n, 300);
    // The kinds apart: a word's piece key is not the erasure key of the same word as a canonical.
    assert.notEqual(pieceKey(TEST_KEYS, 'quenfeld').slice(4), erasureKey(TEST_KEYS, 'quenfeld').slice(4));
});

test('another root gives other keys, the same root the same', () => {
    const other = deriveTagKeys(Uint8Array.from({ length: 32 }, (_, i) => 255 - i));
    const again = deriveTagKeys(Uint8Array.from({ length: 32 }, (_, i) => i));
    for (const canonical of CANONICALS) {
        assert.notEqual(erasureKey(other, canonical), erasureKey(TEST_KEYS, canonical));
        assert.notEqual(pieceKey(other, canonical), pieceKey(TEST_KEYS, canonical));
        assert.notEqual(paddingKey(other, idOf(canonical), 0), paddingKey(TEST_KEYS, idOf(canonical), 0));
        assert.equal(erasureKey(again, canonical), erasureKey(TEST_KEYS, canonical));
    }
});

test('the pieces of a word: its person\'s canonical, each word of it once, of three code points or more, no title nor generational suffix; a particle and a legal form keep theirs', () => {
    const cases: ReadonlyArray<readonly [string, readonly string[]]> = [
        ['Quenfeld', ['quenfeld']], ['QUENFELD', ['quenfeld']], ['Quenfeld\'s', ['quenfeld']], ['O\'Varra', ['ovarra']], ['Jean-Quenfeld', ['jean', 'quenfeld']],
        ['Dr', []], ['Dr.', []], ['Mrs', []], ['Jr.', []], ['III', []], ['Al', []], ['J.', []], ['Zé', []],
        ['van', ['van']], ['Ben', ['ben']], ['Ltd', ['ltd']], ['SAS', ['sas']], ['Ｑuenfeld', ['quenfeld']], ['Ørsk', ['ørsk']], ['Kai', ['kai']],
    ];
    for (const [word, pieces] of cases) assert.deepEqual(piecesOfWord(word), pieces, word);
});

test('an empty canonical or piece names nothing, and one with a lone surrogate is refused', () => {
    for (const bad of ['', '\ud800', 'velt\udc00']) {
        assert.throws(() => erasureKey(TEST_KEYS, bad), RangeError, JSON.stringify(bad));
        assert.throws(() => pieceKey(TEST_KEYS, bad), RangeError, JSON.stringify(bad));
    }
});
