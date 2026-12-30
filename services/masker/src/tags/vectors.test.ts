// The fixed vectors of gbtag/1 (services/masker/src/tags/vectors.json, its format in docs/architecture/formats/tags.md),
// checked against this implementation -- the masker's, and for the grammar, the escape, the decoding and the Unicode
// reading its tags' package's (packages/gbtag) -- in both directions where a direction exists: the Unicode
// version and the hash of its reading; the keys of the test root; the vocabulary's entries; the message, commitment, id and tag of each identity,
// the tag parsed back; the canonical of each surface, as computed apart; the
// span's extension; the ml1_ pairs; the ek1_ and ec1_ keys and their messages, computed apart from docs/architecture/formats/tags.md in Python's standard
// library; each tag parsed and built again, and the forms that are no tag; the escape and its inverse; the decoding; the namespace
// of given bytes. The vectors come from implementations of their own, written from docs/architecture/formats/tags.md on the UCD's own files, so that a
// change of the format here, or of the code, is red.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    READING_SHA256, UNICODE_VERSION, cardTag, decodeMasked, escapeLiterals, isVocabularyEntry, parseTags, pinned, tier12Tag, tier3Tag, unescapeLiterals,
    type ParsedTag,
} from '../../../../packages/gbtag/src/index.ts';
import type { NameType, Tier12Type } from '../entities.ts';
import { extendNameSpanOfPinned } from './extend.ts';
import { erasureKey, paddingKey, pieceKey } from './erasure.ts';
import { identify } from './identity.ts';
import { TAG_KEY_LABELS } from './keys.ts';
import { mentionLookupPairs } from './mentionLookup.ts';
import { mintNamespace } from './namespace.ts';
import { canonicalName } from './normalize.ts';
import { TEST_KEYS, TEST_ROOT } from './testing/testKeys.ts';
import { entryOf, keyFieldEntry, keyTagEntry, keyWordEntry, storedForm, vocabularyForm } from './vocabulary.ts';

type Vectors = {
    readonly format: string;
    readonly root: string;
    readonly keys: {
        readonly labels: Record<string, string>; readonly tag: string; readonly lookup: string; readonly idem: string; readonly erase: string; readonly vocab: string;
        readonly judge: string; readonly archive: string;
    };
    readonly unicode: { readonly version: string; readonly readingCodePoints: number; readonly readingSha256: string };
    readonly identities: readonly { type: Tier12Type; class: string; canonical: string; message: string; commitment: string; id: string; tag: string }[];
    readonly canonicals: readonly { surface: string; type: NameType; canonical: string; from: string }[];
    readonly extensions: readonly { text: string; span: [number, number]; type: NameType; extended: [number, number]; from: string }[];
    readonly mentionLookup: readonly { type: Tier12Type; canonical: string; id: string; pairs: { component: string; message: string; key: string }[] }[];
    readonly erasureKeys: readonly { canonical: string; message: string; key: string }[];
    readonly vocabularyEntries: readonly { phrase: string; message: string; entry: string }[];
    readonly keyEntries: readonly { type: string; field: string; word: string; tag?: string; alone: boolean; message: string; entry: string }[];
    readonly keyFieldEntries: readonly { type: string; field: string; tag: string; signs: readonly string[]; message: string; entry: string }[];
    readonly pieceKeys: readonly { piece: string; message: string; key: string }[];
    readonly paddingKeys: readonly { canonical: string; id: string; place: number; message: string; key: string }[];
    readonly tags: readonly { text: string; parsed: ParsedTag }[];
    readonly notTags: readonly string[];
    readonly scans: readonly { text: string; parsed: unknown[] }[];
    readonly escapes: readonly { clear: string; escaped: string }[];
    readonly decodes: readonly { masked: string; values: Record<string, string>; decoded: string }[];
    readonly namespaces: readonly { random: string; namespace: string }[];
};

const VECTORS = JSON.parse(readFileSync(join(import.meta.dirname, 'vectors.json'), 'utf8')) as Vectors;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

/** A tag built from its parse, by the builders. */
function built(tag: ParsedTag): string {
    switch (tag.kind) {
        case 'tier12': return tier12Tag(tag.type, tag.id);
        case 'tier3': return tier3Tag(tag.type, tag.namespace, tag.counter);
        case 'card': return cardTag(tag.last4);
        case 'pending': return `[PERSON_PENDING_${tag.counter}]`;
    }
}

test('the vectors are gbtag/1\'s, under the test root, and hold every kind', () => {
    assert.equal(VECTORS.format, 'gbtag/1');
    assert.equal(VECTORS.root, hex(TEST_ROOT));
    assert.deepEqual([VECTORS.identities.length, VECTORS.canonicals.length, VECTORS.extensions.length, VECTORS.mentionLookup.length,
        VECTORS.erasureKeys.length, VECTORS.pieceKeys.length, VECTORS.paddingKeys.length, VECTORS.tags.length, VECTORS.notTags.length, VECTORS.escapes.length,
        VECTORS.decodes.length, VECTORS.namespaces.length],
    [22, 225, 28, 11, 9, 8, 3, 13, 14, 25, 11, 3]);
});

test('the Unicode version the format reads, and the hash of its reading of what it assigns, are the masker\'s', () => {
    assert.equal(VECTORS.unicode.version, UNICODE_VERSION);
    assert.equal(VECTORS.unicode.readingSha256, READING_SHA256);
    assert.equal(VECTORS.unicode.readingCodePoints, 159_866);
});

test('the keys of the test root, under their labels', () => {
    assert.deepEqual(VECTORS.keys.labels, { ...TAG_KEY_LABELS });
    const { labels: _labels, ...vectors } = VECTORS.keys;
    assert.deepEqual(Object.fromEntries(Object.keys(TAG_KEY_LABELS).map((name) => [name, hex(TEST_KEYS[name as keyof typeof TAG_KEY_LABELS])])), vectors);
});

test('each vocabulary entry, and the message its digest is the keyed hash of', () => {
    const parts = (...texts: string[]) => texts.map((t) => `${Buffer.byteLength(t, 'utf8')}:${t}`).join('');
    assert.ok(VECTORS.vocabularyEntries.length >= 5);
    for (const v of VECTORS.vocabularyEntries) {
        assert.equal(entryOf(TEST_KEYS, v.phrase), v.entry, v.phrase);
        assert.equal(Buffer.from(v.message, 'hex').toString('utf8'), parts('ve1', 'gbtag/1', v.phrase));
    }
});

// @lesson -- red with the entry of a record's key made another way than the rows of a release before hold it (vocabulary.ts): a filter of that
// field would find how none of them is written.
test('@lesson each entry of a record\'s key, of a word and of a tag, each in its two forms, and of a tag\'s field, and the message its digest is the keyed hash of', () => {
    const parts = (...texts: string[]) => texts.map((t) => `${Buffer.byteLength(t, 'utf8')}:${t}`).join('');
    assert.equal(new Set(VECTORS.keyEntries.map((v) => `${v.tag === undefined} ${v.alone}`)).size, 4);
    for (const { type, field, word, tag, alone, message, entry } of VECTORS.keyEntries) {
        const [held] = tag === undefined ? [] : parseTags(tag);
        assert.ok(tag === undefined || held?.kind === 'tier12', entry);
        assert.equal(tag === undefined ? keyWordEntry(TEST_KEYS, { type, field }, word, alone) : keyTagEntry(TEST_KEYS, { type, field }, held as Extract<ParsedTag, { kind: 'tier12' }>, word, alone), entry);
        assert.equal(Buffer.from(message, 'hex').toString('utf8'), parts('vk1', 'gbtag/1', type, field, `${alone ? '' : 'mixed '}${tag === undefined ? `word ${storedForm(word)}` : `tag ${tag.slice(1, -1).replace('_', ' ')} ${vocabularyForm(word)}`}`));
        assert.ok(isVocabularyEntry(entry), entry);
    }
    // Of a tag, its field and the signs around it alone, no word of it.
    assert.ok(VECTORS.keyFieldEntries.length >= 2);
    for (const { type, field, tag, signs: [before, after], message, entry } of VECTORS.keyFieldEntries) {
        const [held] = parseTags(tag);
        assert.equal(keyFieldEntry(TEST_KEYS, { type, field }, held as Extract<ParsedTag, { kind: 'tier12' }>, [before!, after!]), entry);
        assert.equal(Buffer.from(message, 'hex').toString('utf8'), parts('vk1', 'gbtag/1', type, field, `field ${tag.slice(1, -1).replace('_', ' ')}`, before!, after!));
        assert.ok(isVocabularyEntry(entry), entry);
    }
});

test('each erasure key, each piece\'s key and each padding key, and the message each is the keyed hash of', () => {
    const parts = (...texts: string[]) => texts.map((t) => `${Buffer.byteLength(t, 'utf8')}:${t}`).join('');
    for (const v of VECTORS.erasureKeys) {
        assert.equal(erasureKey(TEST_KEYS, v.canonical), v.key, v.canonical);
        assert.equal(Buffer.from(v.message, 'hex').toString('utf8'), parts('ek1', 'gbtag/1', 'name', v.canonical));
    }
    for (const v of VECTORS.pieceKeys) {
        assert.equal(pieceKey(TEST_KEYS, v.piece), v.key, v.piece);
        assert.equal(Buffer.from(v.message, 'hex').toString('utf8'), parts('ec1', 'gbtag/1', v.piece));
    }
    for (const v of VECTORS.paddingKeys) {
        assert.equal(identify(TEST_KEYS, 'PERSON', v.canonical).id, v.id, v.canonical);
        assert.equal(paddingKey(TEST_KEYS, v.id, v.place), v.key, `${v.canonical}, ${v.place}`);
        assert.equal(Buffer.from(v.message, 'hex').toString('utf8'), parts('ec1', 'gbtag/1', '', v.id, String(v.place).padStart(3, '0')));
        assert.equal(Buffer.from(v.message, 'hex').byteLength, 40, 'as long whatever the name');
    }
});

test('each identity: its class, its message\'s commitment, its id and its tag, the tag parsed back to the id', () => {
    for (const v of VECTORS.identities) {
        const identity = identify(TEST_KEYS, v.type, v.canonical);
        assert.deepEqual([identity.class, identity.commitment, identity.id], [v.class, v.commitment, v.id], v.canonical);
        const message = Buffer.from(v.message, 'hex').toString('utf8');
        assert.ok(message.endsWith(`${Buffer.byteLength(v.canonical, 'utf8')}:${v.canonical}`), v.canonical);
        assert.equal(tier12Tag(v.type, identity.id), v.tag);
        assert.deepEqual(parseTags(v.tag), [{ kind: 'tier12', type: v.type, id: v.id, start: 0, end: v.tag.length }]);
    }
});

test('each canonical, as computed apart', () => {
    const wrong = VECTORS.canonicals.filter((v) => canonicalName(v.surface, v.type) !== v.canonical);
    assert.deepEqual(wrong, []);
});

test('each extension of a name\'s span', () => {
    const wrong = VECTORS.extensions.filter((v) => {
        const span = extendNameSpanOfPinned(pinned(v.text), { start: v.span[0], end: v.span[1] }, v.type);
        return span.start !== v.extended[0] || span.end !== v.extended[1];
    });
    assert.deepEqual(wrong, []);
});

test('the ml1_ pairs of each identity, and none beyond them', () => {
    for (const v of VECTORS.mentionLookup) {
        const pairs = mentionLookupPairs(TEST_KEYS, identify(TEST_KEYS, v.type, v.canonical));
        assert.deepEqual(pairs, v.pairs.map((p) => ({ key: p.key, id: v.id, component: p.component, version: 1 })), v.canonical);
    }
});

test('each tag parsed, and built again from its parse; the forms that are no tag, none', () => {
    for (const v of VECTORS.tags) {
        assert.deepEqual(parseTags(v.text), [{ ...v.parsed, start: 0, end: v.text.length }], v.text);
        assert.equal(built(v.parsed), v.text);
    }
    for (const text of VECTORS.notTags) assert.deepEqual(parseTags(text), [], text);
    for (const v of VECTORS.scans) assert.deepEqual(parseTags(v.text), v.parsed);
});

test('each escape, and back: the inverse and the decoding with nothing to resolve give the clear text', () => {
    for (const v of VECTORS.escapes) {
        assert.equal(escapeLiterals(v.clear), v.escaped, v.clear);
        assert.equal(unescapeLiterals(v.escaped), v.clear);
        assert.equal(decodeMasked(v.escaped, () => undefined), v.clear);
    }
});

test('each decoding of a masked text with its values', () => {
    for (const v of VECTORS.decodes) {
        const values = new Map(Object.entries(v.values));
        assert.equal(decodeMasked(v.masked, (tag) => values.get(built(tag))), v.decoded, v.masked);
    }
});

test('the namespace of each draw of 8 bytes', () => {
    for (const v of VECTORS.namespaces) assert.equal(mintNamespace(() => Buffer.from(v.random, 'hex')), v.namespace);
});
