// The codec gbc/1 held to its vectors in both directions, stage by stage, and to what its format asks of every write the core stores:
// each value in a slot as wide as its kind gives, so that no length, nor the number of pieces a write takes, is a function of a value --
// each piece's width, a value past its cap held too_long, a page's name with its marks, the pieces a function of the shape, a person's
// erasure sealed again with rooms of her entries, the shape read off a masked text --; the wrong contexts and kinds each refused and the right
// one opening; the strict parser, each refusal for its reason, and what it must still accept; the pieces bound to their number and count, the
// caps DEFAULT_CAP_BYTES and MAX_PIECES; the nonce random and of 96 bits; what sealing refuses; AES-256-GCM, the standard one; a family's dictionary read
// by a reader written from docs/architecture/formats/codec.md alone, and a page's registry's readers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MAX_CONTENT_TAGS } from '../../../../packages/masker-wire/src/index.ts';
import { FAMILY_CAPS } from '../../../../packages/seal/src/formats.ts';
import { encodeFrame, type ReleasedTail } from '../../../../packages/seal/src/frame.ts';
import type { FamilyDictionary, HeldForm, NameType, Occurrence, Tier12Type, Tier3Type, UrlWriting } from '../entities.ts';
import { NAME_TYPES, TIER12_TYPES, TIER3_TYPES } from '../entities.ts';
import { Prng } from '../testing/corpus/prng.ts';
import {
    CodecRefused, DEFAULT_CAP_BYTES, FIXED_BYTES, MAX_EPOCH, MAX_PIECES, OBJECT_KIND, SUBKEY_LABELS, associatedData, blobEpoch, openComputationResult,
    openContent, openFamilyDictionary, openFamilyForms, openFamilyRegistry, openFamilyValues, openRegistryValue, openReleasedAnswer, sealComputationResult, sealContent,
    sealFamilyDictionary, sealRegistryValue, sealReleasedAnswer, shapeOf, subKey, systemRandom, withRooms, type CodecCode, type ObjectKind, type Random,
    type ResultContext, type WriteShape,
} from './gbc1.ts';
import { SHORT_BYTES, SHORT_PLACES, capOf, formsPartOf } from './content.ts';
import { resultContentBytes, type ComputationResult } from './result.ts';
import { openFamily, sealFamily, Refused } from './testing/formsReader.ts';
import {
    DETECTED as DETECTED_CODE, ENTITY, FAMILY, OTHER_EPOCH_KEY, RUN, SCOPE, TEST_EPOCH_KEY, TYPE_CODE, WIDTH, entry, fixedNonces, formsHead, hex, leb, nonce,
    occurrence, pairs, run, sealWith, slot, toHex,
} from './testing/raw.ts';
import { VECTORS_FILE, openVector, vectorsText } from './testing/vectors.ts';

type Context = Record<string, unknown>;
type Vector = {
    readonly name: string; readonly note?: string; readonly kind: 1 | 2 | 5 | 6 | 7; readonly key: 'test' | 'other'; readonly epoch?: number;
    readonly context: Context; readonly shape?: WriteShape; readonly content?: Record<string, unknown>; readonly capBytes?: number; readonly nonces?: string[];
    /** A family dictionary's pieces each name their kind: 5 its forms, 2 its Tier 3 values. */
    readonly pieces?: { readonly kind?: 2 | 5; readonly subkey: string; readonly aad: string; readonly plaintext: string; readonly blob: string }[];
    readonly blobs?: string[]; readonly code?: CodecCode;
};
const vectors = JSON.parse(readFileSync(VECTORS_FILE, 'utf8')) as {
    keys: Record<string, string>; positive: Vector[]; formsAlone: Vector[]; accepted: Vector[]; negative: Vector[];
};
const keyOf = (v: Vector): Uint8Array => hex(vectors.keys[v.key] as string);
const blobsOf = (v: Vector): Uint8Array[] => (v.blobs ?? v.pieces?.map((p) => p.blob) ?? []).map(hex);
/** What a vector opens to: a family's dictionary, whole, with the shape its bytes hold. */
const openedOf = (v: Vector): unknown => (v.kind === 2 ? { ...v.content, shape: v.shape } : v.content);

function seal(v: Vector, random: Random): Uint8Array[] {
    const key = keyOf(v);
    const epoch = v.epoch ?? 0;
    const c = v.content as Record<string, unknown>;
    switch (v.kind) {
        case 1: return [sealRegistryValue(key, epoch, v.context as never, c.value as string, random)];
        case 2: return sealFamilyDictionary(key, epoch, v.context as never, c as unknown as FamilyDictionary, v.shape as WriteShape, random, v.capBytes);
        case 5: throw new Error(`${v.name}: a family's forms are sealed with its values, as kind 2`);
        case 6: return [sealComputationResult(key, epoch, v.context as never, c as unknown as ComputationResult, random)];
        case 7: return [sealReleasedAnswer(key, epoch, v.context as never, c as unknown as ReleasedTail, random)];
    }
}

function refusedFor(code: CodecCode, run: () => unknown, what: string): void {
    assert.throws(run, (e: unknown) => {
        assert.ok(e instanceof CodecRefused, `${what}: a CodecRefused, not ${String(e)}`);
        assert.equal(e.code, code, `${what}: ${e.message}`);
        return true;
    }, `${what}: refused with ${code}`);
}

/** What a seal or an open came to: its code where it refused, `opened` where it did not. */
const outcome = (run: () => unknown): string => {
    try {
        run();
        return 'opened';
    } catch (e) {
        if (e instanceof CodecRefused || e instanceof Refused) return e.code;
        throw e;
    }
};

const byName = (list: readonly Vector[], name: string): Vector => {
    const v = list.find((x) => x.name === name);
    assert.ok(v !== undefined, `the vector ${name}`);
    return v;
};

/** Runs `check` on every vector and asserts once, naming every vector that failed and how, so that a red names them all. */
function eachVector(list: readonly Vector[], check: (v: Vector) => void): void {
    const failed: string[] = [];
    for (const v of list) {
        try {
            check(v);
        } catch (e) {
            failed.push(`${v.name}: ${(e as Error).message.split('\n')[0]}`);
        }
    }
    assert.deepEqual(failed, [], `${failed.length} of ${list.length} vectors failed:\n${failed.join('\n')}`);
}

// ---------------------------------------------------------------- the widths, by docs/architecture/formats/codec.md's layout

/** docs/architecture/formats/codec.md's fixed bytes, default cap, mark and id, written out: the lengths below are the text's, never read off the codec. */
const FIXED = 33;
const CAP_BYTES = 18_000;
const MARK = 2;
const ID = 8;
const width = (type: Tier12Type | Tier3Type): number => WIDTH[type];
const varintBytes = (n: number): number => (n < 2 ** 7 ? 1 : n < 2 ** 14 ? 2 : n < 2 ** 21 ? 3 : n < 2 ** 28 ? 4 : 5);
/**
 * A family's forms part: its head, then an entry a room and a tag -- its id, type and standings, a slot a standing; a page's, an occurrence
 * and a pair a standing too.
 */
const formsBytes = (shape: WriteShape): number => 3 + varintBytes((shape.rooms ?? []).length + shape.names.length) + [...(shape.rooms ?? []), ...shape.names].reduce((n, e) =>
    n + ID + 1 + varintBytes(e.stands) + e.stands * (MARK + width(e.type)) + (shape.page ? e.stands * 2 + 2 + e.stands * ID : 0), 0);
/** A Tier 3 run a type of the shape: its code, its first counter, its count, a slot a counter. */
const valuesBytes = (shape: WriteShape): number => shape.tier3.reduce((n, r) =>
    n + 1 + varintBytes(r.first) + varintBytes(r.last - r.first + 1) + (r.last - r.first + 1) * (MARK + width(r.type)), 0);
/** A part's blobs at `cap`: pieces of the cap's content, every one full but the last; none for a part of no byte. */
const piecesOf = (bytes: number, cap: number): number[] => Array.from({ length: Math.ceil(bytes / (cap - FIXED)) },
    (_, i) => FIXED + Math.min(cap - FIXED, bytes - i * (cap - FIXED)));
const familyLengths = (shape: WriteShape, cap = CAP_BYTES): number[] => [...piecesOf(formsBytes(shape), cap), ...piecesOf(valuesBytes(shape), cap)];
const lengths = (blobs: readonly Uint8Array[]): number[] => blobs.map((b) => b.length);
const total = (list: readonly number[]): number => list.reduce((n, x) => n + x, 0);

const pageShape = (names: WriteShape['names'], tier3: WriteShape['tier3'] = []): WriteShape => ({ names, tier3, page: true });
const derivedShape = (names: WriteShape['names'], tier3: WriteShape['tier3'] = []): WriteShape => ({ names, tier3, page: false });
const sealed = (d: FamilyDictionary, shape: WriteShape, cap?: number): Uint8Array[] => sealFamilyDictionary(TEST_EPOCH_KEY, 0, FAMILY, d, shape, systemRandom, cap);
const opened = (blobs: readonly Uint8Array[]) => openFamilyDictionary(TEST_EPOCH_KEY, FAMILY, blobs);
/** A string of exactly `bytes` bytes of ASCII. */
const ascii = (seed: string, bytes: number): string => seed.repeat(Math.ceil(bytes / seed.length)).slice(0, bytes);
const E_ACUTE = String.fromCodePoint(0xe9);
const idOf = (k: number): string => ((k + 7) * 2654435761 % 2 ** 32).toString(16).padStart(8, '0').repeat(2);
/** A type of another cap than `type`'s: what a tag of another family moves a write by. */
const otherFamily = (type: Tier12Type): Tier12Type => (width(type) === 64 ? 'EMAIL' : width(type) === 128 ? 'PERSON' : 'ORGANIZATION');

// ---------------------------------------------------------------- the vectors

test('the vectors are what an implementation is checked against: each kind, a canonical short, of 1,024 bytes and beyond ASCII, every surface, a hole, a registry, values past their caps, a page\'s names past theirs with their marks, two writes of one shape, pieces', () => {
    const names = vectors.positive.map((v) => v.name);
    const kinds = new Set(vectors.positive.flatMap((v) => [v.kind, ...(v.pieces ?? []).map((p) => p.kind ?? v.kind)]));
    assert.deepEqual([...kinds].sort((a, b) => a - b), Object.values(OBJECT_KIND), 'every kind of the codec, stage by stage');
    for (const n of ['registry value', 'registry value of exactly 1,024 bytes', 'registry value, not ASCII', 'registry value of exactly 1,024 bytes beyond ASCII',
        'the empty page dictionary', 'a page with values only',
        'a page\'s values with a hole', 'a page\'s registry', 'every surface of an entity', 'an entity standing more times than it has surfaces',
        'a surface of each type and a value of each Tier 3 type', 'a surface and a Tier 3 value past their caps', 'a page\'s names past their caps and the words they write short',
        'one shape, its values short',
        'one shape, its values at and past their caps', 'forms and values each in several pieces, at a cap of 129 bytes', 'a derived write\'s forms, with no registry',
        'a page\'s entity a person\'s erasure took out', 'rooms in their order', 'a derived write\'s room']) {
        assert.ok(names.includes(n), n);
    }
    // A family's pieces: its forms first (kind 5), then its values (kind 2), each piece naming its kind.
    for (const v of vectors.positive.filter((x) => x.kind === 2)) {
        const kinds = (v.pieces ?? []).map((p) => p.kind);
        assert.ok(kinds[0] === 5 && kinds.every((k, i) => k === 5 || (k === 2 && kinds.slice(i).every((later) => later === 2))), `${v.name}: ${kinds.join(',')}`);
    }
    assert.deepEqual(byName(vectors.positive, 'forms and values each in several pieces, at a cap of 129 bytes').pieces?.map((p) => p.kind), [5, 5, 5, 5, 2, 2, 2]);
    assert.deepEqual(byName(vectors.positive, 'the empty page dictionary').pieces?.map((p) => p.blob.length / 2), [37]);
    for (const v of vectors.positive.filter((x) => x.kind === 1)) assert.deepEqual(v.pieces?.map((p) => p.blob.length / 2), [1059], v.name);
    const text = byName(vectors.positive, 'registry value, not ASCII').content?.value as string;
    assert.ok([...text].some((c) => (c.codePointAt(0) as number) > 0xffff) && /[^\x00-\x7f]/.test(text), 'a four-byte character and others beyond ASCII');
    // Two writes of one shape whose values differ in length, past their caps among them: blobs of one length.
    const [short, long] = [byName(vectors.positive, 'one shape, its values short'), byName(vectors.positive, 'one shape, its values at and past their caps')];
    assert.deepEqual(long.shape, short.shape);
    assert.notDeepEqual(long.content, short.content);
    assert.deepEqual(long.pieces?.map((p) => p.blob.length), short.pieces?.map((p) => p.blob.length));
    // A page's registry: an occurrence of each type its reading can detect, none among them, a linked one and a pair; a value held too_long.
    const occurrences = vectors.positive.flatMap((v) => ((v.content?.occurrences ?? []) as Occurrence[]));
    assert.deepEqual(new Set(occurrences.map((o) => o.detected)), new Set([null, ...NAME_TYPES]));
    assert.ok(occurrences.some((o) => o.linked) && vectors.positive.some((v) => ((v.content?.urlWritings ?? []) as UrlWriting[]).length > 0));
    const family = vectors.positive.filter((v) => v.kind === 2).map((v) => v.content as unknown as FamilyDictionary);
    assert.ok(family.some((d) => d.forms.some((f) => f.form === null)) && family.some((d) => d.tier3.some((t) => t.value === null)), 'a surface and a value held too_long');
    assert.ok(family.some((d) => d.forms.some((f) => f.short?.includes(0) === true)) && family.some((d) => d.forms.some((f) => f.short?.includes(511) === true)),
        'the marks of a page\'s names, the first place and the last');
    // An entity that stands more times than it has surfaces: slots of none after them.
    assert.ok(vectors.positive.some((v) => v.kind === 2 && (v.shape?.names ?? []).some((n) => n.stands > ((v.content?.forms ?? []) as { id: string }[]).filter((f) => f.id === n.id).length)));
});

// @lesson -- red with a vector edited by hand, or a writer changed and not run again (codec/testing/vectors.ts): a file that holds what its
// writer does not write, which every other implementation is held to.
test('@lesson the file is its writer\'s output, byte for byte', () => {
    assert.equal(readFileSync(VECTORS_FILE, 'utf8'), vectorsText());
});

test('each positive vector sealed in its shape with its nonces gives its blobs, stage by stage, and its blobs open to its content', () => {
    eachVector(vectors.positive, (v) => {
        const random = fixedNonces((v.nonces ?? []).map(hex));
        const blobs = seal(v, random);
        const pieces = v.pieces ?? [];
        assert.equal(random.drawn(), pieces.length, `${v.name}: a nonce a piece`);
        assert.deepEqual(blobs.map(toHex), pieces.map((p) => p.blob), `${v.name}: the blobs`);
        pieces.forEach((p, i) => {
            const piece = v.kind === 2 ? { number: i + 1, count: pieces.length } : undefined;
            const kind = p.kind ?? v.kind;
            assert.equal(toHex(subKey(keyOf(v), kind, v.epoch ?? 0)), p.subkey, `${v.name}: the sub-key`);
            assert.equal(toHex(associatedData(kind, v.epoch ?? 0, v.context as never, piece)), p.aad, `${v.name}: the associated data`);
            assert.equal(toHex(openContent(keyOf(v), kind, v.context as never, hex(p.blob), piece)), p.plaintext, `${v.name}: the plaintext`);
            assert.equal(blobEpoch(hex(p.blob)), v.epoch ?? 0, `${v.name}: the header's epoch`);
        });
        assert.deepEqual(openVector(v.kind, keyOf(v), v.context, blobsOf(v)), openedOf(v), `${v.name}: opened`);
    });
});

test('@lesson a family\'s forms open alone from every piece of its dictionary, its values\' pieces never opened: the vectors of the forms alone, a values piece no key opens among them', () => {
    assert.equal(vectors.formsAlone.length, 2);
    eachVector(vectors.formsAlone, (v) => {
        assert.deepEqual(openVector(5, keyOf(v), v.context, blobsOf(v)), v.content, v.name);
        assert.deepEqual(openFamilyForms(keyOf(v), v.context as never, blobsOf(v)), v.content?.forms, `${v.name}: the forms`);
    });
    const [whole, garbled] = vectors.formsAlone.map(blobsOf) as [Uint8Array[], Uint8Array[]];
    assert.deepEqual(openVector(5, TEST_EPOCH_KEY, FAMILY, garbled), openVector(5, TEST_EPOCH_KEY, FAMILY, whole), 'the same forms, the values\' piece unread');
    // The control: the whole dictionary opens the values' piece, and the garbled one is refused.
    assert.equal(opened(whole).tier3.length, 1);
    refusedFor('material_unauthentic', () => opened(garbled), 'the whole dictionary with a values piece no key opens');
});

test('the accepted vectors open to their content: a part cut elsewhere than the encoder cuts it, a hole at a run\'s first and last counter, a derived entry holding no surface, an occurrence of another class\'s type', () => {
    assert.ok(vectors.accepted.length >= 4);
    eachVector(vectors.accepted, (v) => assert.deepEqual(openVector(v.kind, keyOf(v), v.context, blobsOf(v)), openedOf(v), v.name));
});

test('each negative vector is refused with its code', () => {
    eachVector(vectors.negative, (v) => refusedFor(v.code as CodecCode, () => openVector(v.kind, keyOf(v), v.context, blobsOf(v)), v.name));
});

test('every refusal an open of kinds 1, 2 and 5 can meet has its negative vector, and the ones the format names refuse for their own reason', () => {
    const codes = new Set(vectors.negative.filter((v) => v.kind !== 6).map((v) => v.code));
    for (const code of ['bad_length', 'unknown_version', 'epoch_out_of_range', 'no_pieces', 'too_many_pieces', 'piece_epoch_mismatch', 'material_unauthentic', 'truncated',
        'varint_not_minimal', 'varint_too_large', 'unknown_run_type', 'runs_out_of_order', 'ids_out_of_order', 'duplicate_id', 'unknown_entity_type', 'invalid_utf8', 'bad_slot',
        'nonzero_padding', 'bad_forms_part', 'bad_occurrence', 'bad_shape', 'bad_counter', 'duplicate_form', 'value_empty', 'value_too_long'] as const) {
        assert.ok(codes.has(code), code);
    }
    const named: [string, CodecCode][] = [
        ['a surface\'s mark past its width', 'bad_slot'], ['a surface after a slot of none', 'bad_slot'],
        ['a byte of a surface\'s slot past its value that is not 0', 'nonzero_padding'], ['a byte past the pairs\' count that is not 0', 'nonzero_padding'],
        ['a byte of a derived write\'s slot held too_long that is not 0', 'nonzero_padding'], ['a byte of a page\'s e-mail\'s slot held too_long that is not 0', 'nonzero_padding'],
        ['a byte of a page\'s name\'s slot held too_long past its marks that is not 0', 'nonzero_padding'],
        ['an occurrence\'s place past its entity\'s surfaces', 'bad_occurrence'], ['an occurrence of an entry that holds none', 'bad_occurrence'],
        ['a room after an entry', 'ids_out_of_order'], ['rooms out of their order', 'ids_out_of_order'], ['rooms out of the order of their types', 'ids_out_of_order'],
        ['a room holding a surface', 'bad_slot'], ['a room holding a surface held too_long', 'bad_slot'], ['a room\'s occurrence other than 0', 'bad_occurrence'],
        ['a room holding a pair', 'bad_shape'],
        ['a pairs\' count past the standings', 'bad_shape'], ['pairs out of order', 'ids_out_of_order'], ['an entry out of order', 'ids_out_of_order'], ['an entry twice', 'duplicate_id'],
        ['an unknown entity type', 'unknown_entity_type'], ['an entry standing no time', 'bad_shape'], ['flags other than 0 and 1', 'bad_forms_part'],
        ['a count of forms pieces of 0', 'bad_forms_part'], ['a count of forms pieces past the pieces', 'bad_forms_part'], ['a byte past the forms part\'s last field', 'bad_length'],
        ['runs out of order: ADDRESS before AMOUNT', 'runs_out_of_order'], ['a first counter 0', 'bad_counter'], ['a count 0', 'bad_counter'],
        ['a registry value holding none', 'value_empty'], ['a registry value held too_long', 'value_too_long'],
        ['a registry value one byte short of its slot', 'bad_length'], ['a blob of 33 bytes', 'bad_length'],
    ];
    for (const [name, code] of named) {
        const v = byName(vectors.negative, name);
        assert.equal(v.code, code, name);
        refusedFor(code, () => openVector(v.kind, keyOf(v), v.context, blobsOf(v)), name);
    }
});

// ---------------------------------------------------------------- the contexts

const ALICE = 'c3178abc5bb4c827';
const DICTIONARY: FamilyDictionary = {
    tier3: [{ type: 'AMOUNT', counter: 1, value: '$1,250.75' }, { type: 'ADDRESS', counter: 1, value: '742 Evergreen Terrace, Springfield, IL 62704' }],
    forms: [{ id: ALICE, form: 'Alice Walker' }],
};
const DICTIONARY_SHAPE = derivedShape([{ id: ALICE, type: 'PERSON', stands: 1 }], [{ type: 'AMOUNT', first: 1, last: 1 }, { type: 'ADDRESS', first: 1, last: 1 }]);

test('the wrong contexts are refused, twelve of them, and the right context opens', () => {
    const pieces = sealFamilyDictionary(TEST_EPOCH_KEY, 5, FAMILY, DICTIONARY, DICTIONARY_SHAPE, systemRandom, FIXED + 100);
    assert.ok(pieces.length >= 2, 'two pieces at the least, so that a piece can be wrong');
    assert.deepEqual(opened(pieces), { ...DICTIONARY, shape: DICTIONARY_SHAPE }, 'the control: the right context opens');
    const header = (b: Uint8Array, at: number, v: number): Uint8Array => { const c = Uint8Array.from(b); c[at] = v; return c; };
    const flipped = (b: Uint8Array): Uint8Array => { const c = Uint8Array.from(b); c[FIXED] = (c[FIXED] as number) ^ 0x01; return c; };
    const [first, second] = pieces as [Uint8Array, Uint8Array];
    const wrong: [string, CodecCode, () => unknown][] = [
        ['another workspace', 'material_unauthentic', () => openFamilyDictionary(TEST_EPOCH_KEY, { ...FAMILY, workspace: 'prj_other' }, pieces)],
        ['another Space', 'material_unauthentic', () => openFamilyDictionary(TEST_EPOCH_KEY, { ...FAMILY, space: 'space_other' }, pieces)],
        ['another family', 'material_unauthentic', () => openFamilyDictionary(TEST_EPOCH_KEY, { ...FAMILY, family: 'ffffffffffffffffffffffffffffffff' }, pieces)],
        ['another namespace', 'material_unauthentic', () => openFamilyDictionary(TEST_EPOCH_KEY, { ...FAMILY, namespace: '0000000000000001' }, pieces)],
        ['another piece number: the pieces swapped', 'material_unauthentic', () => opened([second, first, ...pieces.slice(2)])],
        ['another piece count: a piece removed', 'material_unauthentic', () => opened(pieces.slice(0, -1))],
        ['another object kind: the forms\' first piece opened as a values\' piece', 'material_unauthentic',
            () => openContent(TEST_EPOCH_KEY, OBJECT_KIND.familyDictionary, FAMILY, first, { number: 1, count: pieces.length })],
        ['another schema', 'material_unauthentic', () => openFamilyDictionary(TEST_EPOCH_KEY, { ...FAMILY, schema: 'gbtag/2' }, pieces)],
        ['the epoch rewritten in the header', 'material_unauthentic', () => opened(pieces.map((p) => header(p, 4, 6)))],
        ['the version rewritten in the header', 'unknown_version', () => opened(pieces.map((p) => header(p, 0, 2)))],
        ['one bit flipped', 'material_unauthentic', () => opened([flipped(first), ...pieces.slice(1)])],
        ['another key', 'material_unauthentic', () => openFamilyDictionary(OTHER_EPOCH_KEY, FAMILY, pieces)],
    ];
    for (const [what, code, run] of wrong) refusedFor(code, run, what);
    // A registry value binds its entity too, with its control.
    const value = sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, 'alice walker', systemRandom);
    assert.equal(openRegistryValue(TEST_EPOCH_KEY, ENTITY, value), 'alice walker');
    refusedFor('material_unauthentic', () => openRegistryValue(TEST_EPOCH_KEY, { ...ENTITY, entity: '0000000000000000' }, value), 'another entity');
});

// @lesson -- red with a number of no kind let through (codec/gbc1.ts, checkKind): a sub-key derived under no label, and a TypeError, not
// the codec's refusal, where the associated data has no object of the kind to bind.
test('@lesson an object kind none of 1, 2, 5, 6 and 7 is refused bad_context before a key or an associated data is made of it: 3 and 4, which no kind takes, and 0 and 8, sealed, opened, as a sub-key and as associated data; each kind of the codec, at its number and label, the control', () => {
    const value = sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, 'alice walker', systemRandom);
    for (const number of [3, 4, 0, 8]) {
        const kind = number as ObjectKind;
        refusedFor('bad_context', () => subKey(TEST_EPOCH_KEY, kind, 0), `kind ${number}: its sub-key`);
        refusedFor('bad_context', () => associatedData(kind, 0, ENTITY), `kind ${number}: its associated data`);
        refusedFor('bad_context', () => sealContent(TEST_EPOCH_KEY, 0, kind, ENTITY, Uint8Array.of(1), systemRandom), `kind ${number}: sealed`);
        refusedFor('bad_context', () => openContent(TEST_EPOCH_KEY, kind, ENTITY, value), `kind ${number}: a blob opened as one`);
    }
    assert.deepEqual(SUBKEY_LABELS, { 1: 'gbc/1 registry value', 2: 'gbc/1 family dictionary', 5: 'gbc/1 family forms', 6: 'gbc/1 computation result', 7: 'gbc/1 released answer' });
    assert.deepEqual(Object.values(OBJECT_KIND), [1, 2, 5, 6, 7]);
    for (const kind of Object.values(OBJECT_KIND)) assert.equal(subKey(TEST_EPOCH_KEY, kind, 0).length, 32, `kind ${kind}: its sub-key`);
    assert.equal(openRegistryValue(TEST_EPOCH_KEY, ENTITY, value), 'alice walker', 'kind 1: opened');
    assert.ok(associatedData(OBJECT_KIND.familyForms, 0, FAMILY, { number: 1, count: 1 }).length > 0, 'kind 5: its associated data');
});

// ---------------------------------------------------------------- the widths: what the core stores is a function of the shape alone

test('the widths are the format\'s: a family\'s cap the sealed rendering\'s, a canonical 1,024 bytes; 33 fixed bytes, a cap of 18,000', () => {
    for (const type of [...TIER12_TYPES, ...TIER3_TYPES]) assert.equal(WIDTH[type], FAMILY_CAPS[type], type);
    assert.equal(WIDTH.canonical, 1024);
    assert.deepEqual([FIXED_BYTES, DEFAULT_CAP_BYTES], [FIXED, CAP_BYTES]);
});

// @lesson -- red with a Tier 3 value's slot as long as its value, or a run over the counters that hold a value alone (codec/content.ts,
// Writer.slot and writeTier3): a write's values part, and its pieces, as long as what its amounts, addresses and dates of birth say.
test('@lesson a Tier 3 value of each type takes its family\'s cap whatever it says: two writes of one shape store blobs of one length and as many, a hole at a run\'s end among them; a counter more, or a run more, moves them by its slot and its fields', () => {
    for (const type of TIER3_TYPES) {
        const shape = pageShape([], [{ type, first: 1, last: 3 }]);
        const short: FamilyDictionary = { tier3: [1, 2, 3].map((counter) => ({ type, counter, value: String(counter) })), forms: [] };
        const long: FamilyDictionary = {
            tier3: [{ type, counter: 1, value: ascii('7 Mill Lane, Leeds ', width(type)) }, { type, counter: 2, value: E_ACUTE.repeat(width(type) / 2) }], forms: [],
        };
        for (const cap of [CAP_BYTES, FIXED + 40]) {
            const [a, b] = [sealed(short, shape, cap), sealed(long, shape, cap)];
            assert.deepEqual(lengths(a), familyLengths(shape, cap), `${type} at ${cap}: the lengths of its shape`);
            assert.deepEqual(lengths(b), lengths(a), `${type} at ${cap}: one length whatever the values say, its last counter a hole`);
            assert.deepEqual(opened(b).tier3, long.tier3, `${type} at ${cap}: and they open`);
        }
        const base = total(lengths(sealed(short, shape)));
        assert.equal(total(lengths(sealed(short, pageShape([], [{ type, first: 1, last: 4 }])))) - base, MARK + width(type), `${type}: a counter more, its slot`);
        const another = TIER3_TYPES.find((t) => t !== type) as Tier3Type;
        const runs = [{ type, first: 1, last: 3 }, { type: another, first: 7, last: 7 }].sort((x, y) => TIER3_TYPES.indexOf(x.type) - TIER3_TYPES.indexOf(y.type));
        assert.equal(total(lengths(sealed(short, pageShape([], runs)))) - base, 1 + 1 + 1 + MARK + width(another), `${type}: a run more, its code, counters and slot`);
    }
});

// @lesson -- red with a surface's slot as long as its surface, or a slot only for each surface held (codec/content.ts, Writer.slot and
// encodeFormsPart): a write's forms part as long as the names it holds, and as their number, where its masked text shows their tags alone.
test('@lesson a surface of each type takes its family\'s cap whatever it says, a slot a standing, held or none: two writes of one shape store blobs of one length; a standing more, a tag more, or a tag of another family moves them by its slots and fields', () => {
    const [id, other, added] = ['5a5a5a5a5a5a5a5a', '6b6b6b6b6b6b6b6b', '7c7c7c7c7c7c7c7c'];
    for (const type of TIER12_TYPES) {
        for (const page of [false, true]) {
            const shape: WriteShape = { names: [{ id, type, stands: 3 }, { id: other, type: 'PERSON', stands: 1 }], tier3: [], page };
            const few: FamilyDictionary = {
                tier3: [], forms: [{ id, form: 'O' }],
                ...(page ? { occurrences: [0, 0, 0].map((place) => ({ id, place, linked: false, detected: null })) } : {}),
            };
            const many: FamilyDictionary = {
                tier3: [], forms: [...[0, 1, 2].map((k) => ({ id, form: ascii(`${k} Orla Fenwick of Brennick `, width(type)) })), { id: other, form: ascii('Teodor ', 64) }],
                ...(page ? { occurrences: [...[2, 0, 1].map((place) => ({ id, place, linked: true, detected: 'PERSON' as const })), { id: other, place: 0, linked: false, detected: 'LOCATION' as const }] } : {}),
            };
            for (const cap of [CAP_BYTES, FIXED + Math.ceil(formsBytes(shape) / 10)]) {
                const [a, b] = [sealed(few, shape, cap), sealed(many, shape, cap)];
                assert.deepEqual(lengths(a), familyLengths(shape, cap), `${type}, a page's ${page}, at ${cap}: the lengths of its shape`);
                assert.deepEqual(lengths(b), lengths(a), `${type}, a page's ${page}, at ${cap}: one length, one surface or three, an entity holding none or one`);
            }
            const base = total(lengths(sealed(few, shape)));
            const registry = page ? 2 + ID : 0;
            const more: WriteShape = { ...shape, names: [{ id, type, stands: 4 }, shape.names[1] as WriteShape['names'][number]] };
            assert.equal(total(lengths(sealed({ ...few, occurrences: few.occurrences?.concat({ id, place: 0, linked: false, detected: null }) }, more))) - base,
                MARK + width(type) + registry, `${type}, a page's ${page}: a standing more, a slot${page ? ', an occurrence and a pair' : ''}`);
            const tagMore: WriteShape = { ...shape, names: [...shape.names, { id: added, type: 'PHONE', stands: 1 }] };
            assert.equal(total(lengths(sealed(few, tagMore))) - base, ID + 1 + 1 + MARK + width('PHONE') + (page ? 2 + 2 + ID : 0), `${type}, a page's ${page}: a tag more`);
            const moved: WriteShape = { ...shape, names: [{ id, type: otherFamily(type), stands: 3 }, shape.names[1] as WriteShape['names'][number]] };
            assert.equal(total(lengths(sealed(few, moved))) - base, 3 * (width(otherFamily(type)) - width(type)), `${type}, a page's ${page}: a tag of another family`);
        }
    }
});

// @lesson -- red with a page's occurrence or pair written only where it stands (codec/content.ts, encodeFormsPart): a page's forms part as long
// as its coreference's links, its erasures and its URLs' writings, which no tag of its masked text shows.
test('@lesson a page\'s occurrences and pairs take their bytes whatever they hold: a place past 15 or 0, any detected type, linked or not, an entry\'s holding no surface none, every pair or none, one length; a standing more moves it by a slot, an occurrence and a pair', () => {
    const [name, mail] = ['1a1a1a1a1a1a1a1a', '6f6f6f6f6f6f6f6f'];
    const shape = pageShape([{ id: name, type: 'PERSON', stands: 20 }, { id: mail, type: 'EMAIL', stands: 2 }]);
    const plain: FamilyDictionary = {
        tier3: [], forms: [{ id: name, form: 'Orla Fenwick' }, { id: mail, form: 'orla@brennick.example' }],
        occurrences: [...Array.from({ length: 20 }, () => ({ id: name, place: 0, linked: false, detected: null })), { id: mail, place: 0, linked: false, detected: null },
            { id: mail, place: 0, linked: false, detected: null }],
    };
    const detected: ReadonlyArray<NameType | null> = [null, ...NAME_TYPES];
    const busy: FamilyDictionary = {
        tier3: [], forms: Array.from({ length: 20 }, (_, k) => ({ id: name, form: `Orla Fenwick ${k}` })),
        occurrences: Array.from({ length: 20 }, (_, k) => ({ id: name, place: 19 - k, linked: k % 2 === 1, detected: detected[k % 4] as NameType | null })),
        urlWritings: Array.from({ length: 20 }, (_, k) => ({ writing: name, inPlaceOf: idOf(k) })),
    };
    for (const cap of [CAP_BYTES, FIXED + Math.ceil(formsBytes(shape) / 12)]) {
        const [a, b] = [sealed(plain, shape, cap), sealed(busy, shape, cap)];
        assert.deepEqual(lengths(a), familyLengths(shape, cap), `at ${cap}: the lengths of its shape`);
        assert.deepEqual(lengths(b), lengths(a), `at ${cap}: one length whatever the occurrences and the pairs hold, an entry holding no surface among them`);
        const back = opened(b);
        assert.deepEqual([back.occurrences, back.urlWritings], [busy.occurrences, [...(busy.urlWritings ?? [])].sort((x, y) => (x.inPlaceOf < y.inPlaceOf ? -1 : 1))], `at ${cap}: opened`);
    }
    const more = pageShape([{ id: name, type: 'PERSON', stands: 21 }, { id: mail, type: 'EMAIL', stands: 2 }]);
    assert.equal(total(lengths(sealed({ ...plain, occurrences: [{ id: name, place: 0, linked: false, detected: null }, ...(plain.occurrences ?? [])] }, more)))
        - total(lengths(sealed(plain, shape))), MARK + width('PERSON') + 2 + ID, 'a standing more: a slot, an occurrence and a pair');
});

// @lesson -- red with a canonical's slot as long as its value, or a canonical narrower than 1,024 bytes (codec/content.ts, encodeValue and
// CANONICAL_BYTES): a registry value's blob as long as a person's name.
test('@lesson a canonical takes 1,024 bytes whatever it says: every registry value\'s blob is 1,059 bytes', () => {
    const smile = String.fromCodePoint(0x1f642);
    for (const canonical of ['o', 'orla fenwick', ascii('brennick foundry ', 1023), ascii('brennick foundry ', 1024), `${E_ACUTE.repeat(510)}${smile}`, smile]) {
        const blob = sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, canonical, systemRandom);
        assert.equal(blob.length, FIXED + MARK + 1024, `a canonical of ${Buffer.byteLength(canonical)} bytes`);
        assert.equal(openRegistryValue(TEST_EPOCH_KEY, ENTITY, blob), canonical);
    }
});

// @lesson -- red with a value past its family's cap written at its own length, or refused (codec/content.ts, heldBytes): a long name's or a
// long address's length in the blob the core stores, or a write refused for what one of its values says.
test('@lesson a surface and a Tier 3 value past their family\'s cap are held too_long: at the cap, a byte past it and far past it, one length; opened, the value at the cap and null past it; a canonical of 1,024 bytes holds, one of 1,025 is refused', () => {
    const id = '5a5a5a5a5a5a5a5a';
    const three = (cap: number): [string, string, string] => [ascii('Orla Fenwick ', cap), `${ascii('Orla Fenwick ', cap - 1)}${E_ACUTE}`, ascii('Orla Fenwick ', cap * 10)];
    for (const type of TIER12_TYPES) {
        const [at, past, far] = three(width(type));
        assert.equal(Buffer.byteLength(past), width(type) + 1);
        for (const page of [false, true]) {
            const shape: WriteShape = { names: [{ id, type, stands: 1 }], tier3: [], page };
            const of = (form: string): FamilyDictionary => ({ tier3: [], forms: [{ id, form }], ...(page ? { occurrences: [{ id, place: 0, linked: false, detected: null }] } : {}) });
            const blobs = [at, past, far].map((form) => sealed(of(form), shape));
            assert.deepEqual(blobs.map(lengths), [0, 1, 2].map(() => familyLengths(shape)), `${type}, a page's ${page}: one length`);
            assert.deepEqual(blobs.map((b) => opened(b).forms), [[{ id, form: at }], [{ id, form: null }], [{ id, form: null }]], `${type}, a page's ${page}: opened`);
            // The text's encoder holds it as the codec does.
            const nonces = [nonce(1)];
            assert.deepEqual(sealFamily(TEST_EPOCH_KEY, 0, FAMILY, of(far), shape, nonces).map(toHex),
                sealFamilyDictionary(TEST_EPOCH_KEY, 0, FAMILY, of(far), shape, fixedNonces(nonces)).map(toHex), `${type}: the text's encoder`);
        }
    }
    for (const type of TIER3_TYPES) {
        const [at, past, far] = three(width(type));
        const shape = derivedShape([], [{ type, first: 2, last: 2 }]);
        const blobs = [at, past, far].map((value) => sealed({ tier3: [{ type, counter: 2, value }], forms: [] }, shape));
        assert.deepEqual(blobs.map(lengths), [0, 1, 2].map(() => familyLengths(shape)), `${type}: one length`);
        assert.deepEqual(blobs.map((b) => opened(b).tier3[0]?.value), [at, null, null], `${type}: opened`);
        assert.deepEqual(blobs.map((b) => openFamilyValues(TEST_EPOCH_KEY, FAMILY, b)[0]?.value), [at, null, null], `${type}: its values alone`);
    }
    // A canonical is never too_long: 1,024 bytes holds, 1,025 is refused.
    assert.equal(openRegistryValue(TEST_EPOCH_KEY, ENTITY, sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, ascii('orla ', 1024), systemRandom)), ascii('orla ', 1024));
    refusedFor('value_too_long', () => sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, ascii('orla ', 1025), systemRandom), 'a registry value of 1,025 bytes');
    refusedFor('value_too_long', () => sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, `${ascii('orla ', 1023)}${E_ACUTE}`, systemRandom), '1,025 bytes in 1,024 characters');
});

// @lesson -- red with a page's name past its cap sealed without its marks, or marks written or read in another slot or past their bytes
// (codec/content.ts, encodeFormsPart, Writer.slot and Reader.slot): the words the persons' veto reads of it lost, or a length that holds them.
test('@lesson a page\'s name past its cap keeps the places of its canonical\'s words it writes short in its slot\'s first 64 bytes, a bit a place: one length with marks, with none and held; opened with them, sealed again the same, by the text\'s encoder and parser alike; marks on any other slot refused, sealing and opening', () => {
    assert.deepEqual([SHORT_PLACES, SHORT_BYTES], [512, 64], 'a place for each word of 1,024 bytes, a byte and a space each');
    for (const type of NAME_TYPES) assert.ok(SHORT_BYTES <= width(type), `${type}: its marks within its slot`);
    const id = '5a5a5a5a5a5a5a5a';
    const forms = (content: readonly number[]) => [sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.familyForms, FAMILY, content, nonce(1), { number: 1, count: 1 })];
    for (const type of NAME_TYPES) {
        const shape = pageShape([{ id, type, stands: 1 }]);
        const of = (form: HeldForm): FamilyDictionary => ({ tier3: [], forms: [form], occurrences: [{ id, place: 0, linked: false, detected: type }] });
        const past = ascii('Geo. Varc of Kettering ', width(type) + 1);
        const blobs = [{ id, form: past, short: [0, 2, 511] }, { id, form: past }, { id, form: 'Geo. Varc' }].map((f) => sealed(of(f), shape));
        assert.deepEqual(blobs.map(lengths), [0, 1, 2].map(() => familyLengths(shape)), `${type}: one length`);
        assert.deepEqual(blobs.map((b) => opened(b).forms), [[{ id, form: null, short: [0, 2, 511] }], [{ id, form: null }], [{ id, form: 'Geo. Varc' }]], `${type}: opened`);
        // Its slot after the part's head and the entry's: the mark, the bits of the places 0, 2 and 511, zeros past them.
        const at = 3 + 1 + ID + 1 + 1;
        const plain = openContent(TEST_EPOCH_KEY, OBJECT_KIND.familyForms, FAMILY, blobs[0]![0]!, { number: 1, count: 1 });
        assert.deepEqual([...plain.subarray(at, at + MARK + width(type))], [0xff, 0xff, 0xa0, ...new Array<number>(62).fill(0), 0x01, ...new Array<number>(width(type) - 64).fill(0)]);
        // Sealed again from what it opened, as a person's erasure and a rotation seal it: the same content.
        const { shape: same, ...back } = opened(blobs[0]!);
        assert.deepEqual(opened(sealed(back, same)), { ...back, shape: same }, `${type}: sealed again`);
        const nonces = [nonce(1)];
        assert.deepEqual(sealFamily(TEST_EPOCH_KEY, 0, FAMILY, of({ id, form: past, short: [0, 2, 511] }), shape, nonces).map(toHex),
            sealFamilyDictionary(TEST_EPOCH_KEY, 0, FAMILY, of({ id, form: past, short: [0, 2, 511] }), shape, fixedNonces(nonces)).map(toHex), `${type}: the text's encoder`);
        assert.deepEqual(openFamily(TEST_EPOCH_KEY, FAMILY, blobs[0]!).dictionary.forms, [{ id, form: null, short: [0, 2, 511] }], `${type}: the text's parser`);
        refusedFor('bad_shape', () => sealed(of({ id, form: 'Geo. Varc', short: [0] }), shape), `${type}: marks on a form within its cap`);
    }
    // Every other slot keeps none: a derived write's name, a page's e-mail; nor places out of their order or bound, nor none.
    const past = ascii('Geo. Varc of Kettering ', 300);
    const person = (short: unknown, s: WriteShape = pageShape([{ id, type: 'PERSON', stands: 1 }])) => () => sealed({ tier3: [], forms: [{ id, form: past, short } as HeldForm],
        ...(s.page ? { occurrences: [{ id, place: 0, linked: false, detected: 'PERSON' as const }] } : {}) }, s);
    assert.doesNotThrow(person([0, 511]), 'the control');
    refusedFor('bad_shape', person([0], derivedShape([{ id, type: 'PERSON', stands: 1 }])), 'a derived write\'s name');
    refusedFor('bad_shape', () => sealed({ tier3: [], forms: [{ id, form: past, short: [0] }], occurrences: [{ id, place: 0, linked: false, detected: null }] },
        pageShape([{ id, type: 'EMAIL', stands: 1 }])), 'a page\'s e-mail');
    for (const short of [[512], [-1], [1.5], [2, 0], [0, 0], [], '0']) refusedFor('bad_shape', person(short), `the places ${JSON.stringify(short)}`);
    // Opening, the same bytes: a page's person reads its place 0; a derived write's person, or a page's e-mail, refuses them.
    const marked = [...slot(null, 64)];
    marked[2] = 0x80;
    const entryOf = (type: number, slotBytes: readonly number[], page: boolean) => [...formsHead(1, page ? 1 : 0, 1), ...hex(id), type, 1, ...slotBytes,
        ...(page ? [...occurrence(0, DETECTED_CODE.none, false), ...pairs([], 1)] : [])];
    assert.deepEqual(opened(forms(entryOf(TYPE_CODE.PERSON, marked, true))).forms, [{ id, form: null, short: [0] }], 'the control: a page\'s person');
    refusedFor('nonzero_padding', () => opened(forms(entryOf(TYPE_CODE.PERSON, marked, false))), 'a derived write\'s person');
    const mail = [...slot(null, 256)];
    mail[2] = 0x80;
    refusedFor('nonzero_padding', () => opened(forms(entryOf(TYPE_CODE.EMAIL, mail, true))), 'a page\'s e-mail');
    const organization = [...slot(null, 128)];
    organization[2 + 64] = 0x01;
    refusedFor('nonzero_padding', () => opened(forms(entryOf(TYPE_CODE.ORGANIZATION, organization, true))), 'a page\'s organization, past its marks');
});

/** The lengths of the blobs a seal gives, or the code it refused with. */
function sizes(seal: () => readonly Uint8Array[]): string {
    try {
        return lengths(seal()).join(',');
    } catch (e) {
        if (e instanceof CodecRefused) return e.code;
        throw e;
    }
}

/** A random shape: up to five tags of any type standing up to four times, up to three Tier 3 runs, a page's or not. */
function randomShape(r: Prng, page = r.int(2) === 1): WriteShape {
    const ids = r.sample(Array.from({ length: 40 }, (_, k) => idOf(k)), r.int(6)).sort();
    return {
        names: ids.map((id) => ({ id, type: r.pick(TIER12_TYPES), stands: r.between(1, 4) })),
        tier3: TIER3_TYPES.filter(() => r.int(2) === 1).map((type) => { const first = r.between(1, 3); return { type, first, last: first + r.int(5) }; }),
        page,
    };
}

/** A random string of exactly `bytes` bytes of ASCII, of one of several makes, starting `head`. */
function filler(r: Prng, bytes: number, head = ''): string {
    const make = r.int(3);
    let s = head;
    while (s.length < bytes) s += make === 0 ? 'a' : make === 1 ? '1,234.56 ' : String.fromCharCode(33 + r.int(94));
    return s.slice(0, bytes);
}

/** A random dictionary of `shape`: any surfaces up to each standing, of any length up to twice its cap; on a page, occurrences and pairs at random. */
function randomDictionary(r: Prng, shape: WriteShape): FamilyDictionary {
    const forms: FamilyDictionary['forms'][number][] = [];
    const occurrences: Occurrence[] = [];
    const urlWritings: UrlWriting[] = [];
    for (const n of shape.names) {
        const held = r.int(n.stands + 1);
        for (let k = 0; k < held; k++) forms.push({ id: n.id, form: filler(r, r.between(4, 2 * width(n.type)), `${k}|`) });
        if (!shape.page) continue;
        if (held > 0) for (let k = 0; k < n.stands; k++) occurrences.push({ id: n.id, place: r.int(held), linked: r.int(2) === 1, detected: r.pick([null, ...NAME_TYPES]) });
        const others = r.sample([...shape.names.map((m) => m.id), ...Array.from({ length: 8 }, (_, k) => idOf(100 + k))], r.int(n.stands + 1));
        for (const inPlaceOf of others) urlWritings.push({ writing: n.id, inPlaceOf });
    }
    const tier3 = shape.tier3.flatMap((run) => Array.from({ length: run.last - run.first + 1 }, (_, k) => run.first + k)
        .filter(() => r.int(4) > 0).map((counter) => ({ type: run.type, counter, value: filler(r, r.between(1, 2 * width(run.type))) })));
    return { tier3, forms, ...(shape.page ? { occurrences, urlWritings } : {}) };
}

// @lesson -- red with pieces cut where an item ends rather than where the stream fills the cap, or a part's length a value's (codec/content.ts,
// cut and the slots): the number of blobs a write takes, which the core counts, told apart by what its values say.
test('@lesson the pieces are a function of the shape alone: random dictionaries of one shape, their lengths random and past their caps among them, at caps small and large, give one list of lengths, every piece full but its part\'s last, or are refused too_many_pieces alike', () => {
    const r = new Prng('gbc/1 the pieces of a shape');
    let cut = 0;
    let refused = 0;
    for (let s = 0; s < 60; s++) {
        const shape = randomShape(r);
        const bytes = formsBytes(shape) + valuesBytes(shape);
        const cap = r.pick([FIXED + Math.max(3, Math.ceil(bytes / r.between(1, 15))), FIXED + 3 + r.int(30), CAP_BYTES]);
        const expected = familyLengths(shape, cap);
        const seen = new Set<string>();
        for (let trial = 0; trial < 6; trial++) {
            const d = randomDictionary(r, shape);
            seen.add(sizes(() => sealed(d, shape, cap)));
        }
        assert.deepEqual([...seen], [expected.length > MAX_PIECES ? 'too_many_pieces' : expected.join(',')], `shape ${s} at a cap of ${cap}: ${JSON.stringify(shape)}`);
        if (expected.length > MAX_PIECES) refused += 1;
        else if (expected.length > 2) cut += 1;
    }
    assert.ok(cut > 15 && refused > 3, `${cut} shapes cut in more than two pieces, ${refused} refused`);
});

// @lesson -- red with an erased entity's slots, occurrences or pairs, or an erased value's slot, left out of the write sealed again, or her
// entries sealed again under her ids (codec/content.ts, withRooms, encodeFormsPart and writeTier3): a write's length after a person's
// erasure shorter by what she held, which the core reads, or her ids in it under the new key.
test('@lesson a person\'s erasure seals a write again with each entry of hers a room of its type and standings, in their order: her surfaces, occurrences and pairs and a value taken out, every length stays, and the write opens without them and without her ids, by the text\'s parser too', () => {
    const r = new Prng('gbc/1 an erasure sealed again');
    let pairsOut = 0;
    let twoRooms = 0;
    for (let i = 0; i < 40; i++) {
        let shape = randomShape(r, true);
        while (shape.names.length < 2 || shape.tier3.length === 0) shape = randomShape(r, true);
        const d = randomDictionary(r, shape);
        const cap = r.pick([CAP_BYTES, FIXED + Math.max(3, Math.ceil((formsBytes(shape) + valuesBytes(shape)) / 12))]);
        let blobs: Uint8Array[];
        try {
            blobs = sealed(d, shape, cap);
        } catch (e) {
            assert.ok(e instanceof CodecRefused && e.code === 'too_many_pieces' && familyLengths(shape, cap).length > MAX_PIECES);
            continue;
        }
        const back = opened(blobs);
        assert.deepEqual(back.shape, shape, `write ${i}: the shape its bytes hold`);
        const hers = new Set(r.sample(shape.names.map((n) => n.id), r.between(1, 2)));
        const last = shape.tier3[0] as WriteShape['tier3'][number];
        const without: FamilyDictionary = {
            tier3: back.tier3.filter((v) => !(v.type === last.type && v.counter === last.last)),
            forms: back.forms.filter((f) => !hers.has(f.id)),
            occurrences: (back.occurrences ?? []).filter((o) => !hers.has(o.id)),
            urlWritings: (back.urlWritings ?? []).filter((u) => !hers.has(u.writing) && !hers.has(u.inPlaceOf)),
        };
        pairsOut += (back.urlWritings ?? []).length - (without.urlWritings ?? []).length;
        const again = sealed(without, withRooms(back.shape, hers), cap);
        assert.deepEqual(lengths(again), lengths(blobs), `write ${i}: every length stays`);
        const reopened = opened(again);
        const rooms = shape.names.filter((n) => hers.has(n.id)).map(({ type, stands }) => ({ type, stands }))
            .sort((x, y) => TIER12_TYPES.indexOf(x.type) - TIER12_TYPES.indexOf(y.type) || x.stands - y.stands);
        assert.deepEqual(reopened.shape, { ...shape, names: shape.names.filter((n) => !hers.has(n.id)), rooms }, `write ${i}: her entries rooms, in their order`);
        assert.deepEqual(familyLengths(reopened.shape, cap), lengths(blobs), `write ${i}: by the text's reckoning of its shape`);
        assert.deepEqual([...hers].filter((id) => JSON.stringify(reopened).includes(id)), [], `write ${i}: none of her ids`);
        assert.ok(!reopened.tier3.some((v) => v.type === last.type && v.counter === last.last), `write ${i}: her value a hole`);
        const { shape: _shape, ...content } = reopened;
        assert.deepEqual(openFamily(TEST_EPOCH_KEY, FAMILY, again), { dictionary: content, shape: reopened.shape }, `write ${i}: the text's parser`);
        if (hers.size === 2) twoRooms += 1;
    }
    assert.ok(pairsOut > 5 && twoRooms > 5, `${pairsOut} pairs taken out, ${twoRooms} writes of two rooms`);
});

// @lesson -- red with a shape that keeps an id's first type, counts a tag once, or reads another namespace's counters (codec/content.ts, shapeOf):
// a write sealed narrower than its widest tag, or wider than its masked text shows, the core reading a value's length in the difference.
test('@lesson the shape is what the masked text shows: its ids in order with their standings, an id under two types taking the wider cap\'s and the first type of the order between two of one, the Tier 3 counters of its own namespace alone', () => {
    const [a, b, c, e] = ['1a1a1a1a1a1a1a1a', '2b2b2b2b2b2b2b2b', '3c3c3c3c3c3c3c3c', '4d4d4d4d4d4d4d4d'];
    const ns = FAMILY.namespace;
    const other = '0000000000000001';
    const texts = [
        `[LOCATION_${e}] met [PERSON_${b}] at [ORGANIZATION_${a}]; [PERSON_${a}] paid [AMOUNT_${ns}_5] and [AMOUNT_${ns}_2], born [DOB_${ns}_1].`,
        `[PERSON_${e}] and [PERSON_${b}] wrote to [DOMAIN_${c}] and [EMAIL_${c}] from [ADDRESS_${other}_7] of [AMOUNT_${other}_9], card [CARD_*1234].`,
    ];
    const shape = shapeOf(texts, ns, true);
    assert.deepEqual(shape, {
        names: [{ id: a, type: 'ORGANIZATION', stands: 2 }, { id: b, type: 'PERSON', stands: 2 }, { id: c, type: 'EMAIL', stands: 2 }, { id: e, type: 'PERSON', stands: 2 }],
        tier3: [{ type: 'AMOUNT', first: 2, last: 5 }, { type: 'DOB', first: 1, last: 1 }],
        page: true,
    });
    assert.equal(shapeOf(texts, ns, false).page, false);
    assert.deepEqual(shapeOf(texts, other, true).tier3, [{ type: 'AMOUNT', first: 9, last: 9 }, { type: 'ADDRESS', first: 7, last: 7 }], 'another namespace\'s own');
    // Two types of one cap: the first of the order, whichever stands first; of two caps, the wider, whichever stands first.
    for (const [first, second] of [['PERSON', 'LOCATION'], ['ORGANIZATION', 'PHONE'], ['ORGANIZATION', 'IDENTIFIER'], ['PHONE', 'IDENTIFIER'], ['EMAIL', 'DOMAIN'],
        ['DOMAIN', 'PERSON'], ['EMAIL', 'ORGANIZATION'], ['IDENTIFIER', 'LOCATION']] as const) {
        for (const order of [[first, second], [second, first]]) {
            assert.deepEqual(shapeOf([order.map((t) => `[${t}_${a}]`).join(' ')], ns, false).names, [{ id: a, type: first, stands: 2 }], order.join(' then '));
        }
    }
    // A write sealed in that shape stores the lengths the shape says, the widest type's slot for the id of two.
    const d: FamilyDictionary = {
        tier3: [{ type: 'AMOUNT', counter: 5, value: '$5' }],
        forms: [{ id: a, form: ascii('Brennick Foundry ', 128) }, { id: b, form: 'Teodor' }, { id: c, form: 'orla@brennick.example' }, { id: e, form: 'Kettering' }],
        occurrences: [{ id: a, place: 0, linked: false, detected: 'ORGANIZATION' }, { id: a, place: 0, linked: true, detected: 'PERSON' },
            ...[b, c, e].flatMap((id) => [0, 0].map(() => ({ id, place: 0, linked: false, detected: null }))),
        ],
    };
    assert.deepEqual(lengths(sealed(d, shape)), familyLengths(shape));
    assert.equal(opened(sealed(d, shape)).forms[0]?.form, ascii('Brennick Foundry ', 128), 'an organization\'s surface of 128 bytes held under its wider type');
});

// @lesson -- red with a shape that does not bound what a write seals, or a slot's mark read past its width (codec/content.ts, checkShape, the
// encoders' bad_shape and Reader.slot): a content sealed longer than its shape says, or a value read past its slot, one reading of two.
test('@lesson sealing refuses bad_shape what the shape has no room for, and opening refuses bad_slot a mark past its width and a value after a slot of none: each beside its control', () => {
    const [a, b] = ['1a1a1a1a1a1a1a1a', '2b2b2b2b2b2b2b2b'];
    const shape = pageShape([{ id: a, type: 'PERSON', stands: 2 }, { id: b, type: 'EMAIL', stands: 1 }], [{ type: 'AMOUNT', first: 1, last: 3 }]);
    const good: FamilyDictionary = {
        tier3: [{ type: 'AMOUNT', counter: 2, value: '$5' }], forms: [{ id: a, form: 'Orla Fenwick' }, { id: b, form: 'o@b.example' }],
        occurrences: [{ id: a, place: 0, linked: false, detected: 'PERSON' }, { id: a, place: 0, linked: true, detected: 'PERSON' }, { id: b, place: 0, linked: false, detected: null }],
        urlWritings: [{ writing: a, inPlaceOf: b }],
    };
    const seal = (d: FamilyDictionary, s: unknown = shape) => sealFamilyDictionary(TEST_EPOCH_KEY, 0, FAMILY, d, s as WriteShape, systemRandom);
    assert.doesNotThrow(() => seal(good), 'the control');
    const names = shape.names;
    const shapes: [string, unknown][] = [
        ['no shape', null], ['no list of names', { ...shape, names: 'a' }], ['no list of counters', { ...shape, tier3: undefined }], ['no page\'s mark', { ...shape, page: 1 }],
        ['a type outside the schema', { ...shape, names: [{ ...names[0], type: 'CARD' }, names[1]] }],
        ...[0, -1, 1.5].map((stands): [string, unknown] => [`standings ${stands}`, { ...shape, names: [{ ...names[0], stands }, names[1]] }]),
        ['ids out of order', { ...shape, names: [names[1], names[0]] }], ['an id twice', { ...shape, names: [names[0], names[0], names[1]] }],
        ['a Tier 3 type outside the schema', { ...shape, tier3: [{ type: 'CARD', first: 1, last: 3 }] }],
        ['a first counter 0', { ...shape, tier3: [{ type: 'AMOUNT', first: 0, last: 3 }] }], ['a last counter before the first', { ...shape, tier3: [{ type: 'AMOUNT', first: 3, last: 2 }] }],
        ['a last counter past 32 bits', { ...shape, tier3: [{ type: 'AMOUNT', first: 1, last: 2 ** 32 }] }],
        ['runs out of order', { ...shape, tier3: [{ type: 'DOB', first: 1, last: 1 }, { type: 'AMOUNT', first: 1, last: 3 }] }],
        ['a type\'s counters twice', { ...shape, tier3: [{ type: 'AMOUNT', first: 1, last: 3 }, { type: 'AMOUNT', first: 5, last: 5 }] }],
        ['rooms that are no list', { ...shape, rooms: 'a' }], ['a room of a type outside the schema', { ...shape, rooms: [{ type: 'CARD', stands: 1 }] }],
        ['a room standing no time', { ...shape, rooms: [{ type: 'PERSON', stands: 0 }] }],
        ['rooms out of the order of their types', { ...shape, rooms: [{ type: 'EMAIL', stands: 1 }, { type: 'PERSON', stands: 1 }] }],
        ['rooms of one type out of the order of their standings', { ...shape, rooms: [{ type: 'PERSON', stands: 2 }, { type: 'PERSON', stands: 1 }] }],
    ];
    for (const [what, s] of shapes) refusedFor('bad_shape', () => seal(good, s), `a shape out of its form: ${what}`);
    assert.doesNotThrow(() => seal(good, { ...shape, rooms: [{ type: 'PERSON', stands: 1 }, { type: 'PERSON', stands: 1 }, { type: 'EMAIL', stands: 2 }] }),
        'the control: rooms in their order, two alike');
    const contents: [string, FamilyDictionary][] = [
        ['a form of an id the shape does not show', { ...good, forms: [...good.forms, { id: '3c3c3c3c3c3c3c3c', form: 'Kettering' }] }],
        ['more surfaces of an id than it stands', { ...good, forms: [...good.forms, { id: a, form: 'Fenwick' }, { id: a, form: 'O. Fenwick' }] }],
        ['a Tier 3 value at a counter outside its run', { ...good, tier3: [{ type: 'AMOUNT', counter: 4, value: '$5' }] }],
        ['a Tier 3 value of a type the shape has no run of', { ...good, tier3: [{ type: 'DOB', counter: 1, value: '1 May 1970' }] }],
        ['a page\'s id holding surfaces and fewer occurrences than it stands', { ...good, occurrences: good.occurrences?.slice(1) }],
        ['a page\'s id holding surfaces and more occurrences than it stands', { ...good, occurrences: [...(good.occurrences ?? []), { id: b, place: 0, linked: false, detected: null }] }],
        ['a pair of an id the shape does not show', { ...good, urlWritings: [{ writing: '3c3c3c3c3c3c3c3c', inPlaceOf: a }] }],
        ['more pairs than the id stands', { ...good, urlWritings: [{ writing: b, inPlaceOf: a }, { writing: b, inPlaceOf: '3c3c3c3c3c3c3c3c' }] }],
    ];
    for (const [what, d] of contents) refusedFor('bad_shape', () => seal(d), what);
    const derived = derivedShape(shape.names, shape.tier3);
    assert.doesNotThrow(() => seal({ tier3: good.tier3, forms: good.forms }, derived), 'the control: a derived write');
    refusedFor('bad_shape', () => seal({ tier3: good.tier3, forms: good.forms, occurrences: good.occurrences }, derived), 'a registry\'s occurrences in a part not a page\'s');
    refusedFor('bad_shape', () => seal({ tier3: good.tier3, forms: good.forms, urlWritings: good.urlWritings }, derived), 'a registry\'s pairs in a part not a page\'s');
    // Opening: a slot's mark past its width and a value after a slot of none, each beside the same bytes held right.
    const forms = (content: readonly number[]) => [sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.familyForms, FAMILY, content, nonce(1), { number: 1, count: 1 })];
    const head = [...formsHead(1, 0, 1), ...hex(a), TYPE_CODE.PERSON, 1];
    const full = ascii('Orla Fenwick ', 64);
    assert.deepEqual(opened(forms([...head, ...slot(full, 64)])).forms, [{ id: a, form: full }], 'the control: a mark of its width');
    refusedFor('bad_slot', () => opened(forms([...head, ...slot(full, 64, 65)])), 'a surface\'s mark of 65 in a slot of 64');
    refusedFor('bad_slot', () => opened(forms([...head, ...slot(undefined, 64, 0xfffe)])), 'a mark of 0xfffe');
    const two = [...formsHead(1, 0, 1), ...hex(a), TYPE_CODE.PERSON, 2];
    assert.deepEqual(opened(forms([...two, ...slot('Orla', 64), ...slot(undefined, 64)])).forms, [{ id: a, form: 'Orla' }], 'the control: a value, then none');
    refusedFor('bad_slot', () => opened(forms([...two, ...slot(undefined, 64), ...slot('Orla', 64)])), 'a value after a slot of none');
    const values = (content: readonly number[]) => [sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.familyForms, FAMILY, formsHead(1, 0, 0), nonce(2), { number: 1, count: 2 }),
        sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.familyDictionary, FAMILY, content, nonce(3), { number: 2, count: 2 })];
    assert.deepEqual(opened(values([RUN.AMOUNT, 1, 1, ...slot(ascii('$9 ', 64), 64)])).tier3, [{ type: 'AMOUNT', counter: 1, value: ascii('$9 ', 64) }], 'the control: a value');
    refusedFor('bad_slot', () => opened(values([RUN.AMOUNT, 1, 1, ...slot(ascii('$9 ', 64), 64, 65)])), 'a Tier 3 value\'s mark of 65 in a slot of 64');
    const value = (content: readonly number[]) => sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.registryValue, ENTITY, content, nonce(5));
    assert.equal(openRegistryValue(TEST_EPOCH_KEY, ENTITY, value(slot(ascii('orla ', 1024), 1024))), ascii('orla ', 1024), 'the control: a canonical of its width');
    refusedFor('bad_slot', () => openRegistryValue(TEST_EPOCH_KEY, ENTITY, value(slot(ascii('orla ', 1024), 1024, 1025))), 'a registry value\'s mark of 1,025');
});

// ---------------------------------------------------------------- the pieces and the caps

function amounts(n: number): FamilyDictionary {
    return { tier3: Array.from({ length: n }, (_, i) => ({ type: 'AMOUNT' as const, counter: i + 1, value: `$${(1000 + ((i * 7919) % 90000)).toLocaleString('en-US')}.${10 + (i % 90)}` })), forms: [] };
}
const amountsShape = (n: number): WriteShape => derivedShape([], [{ type: 'AMOUNT', first: 1, last: n }]);

test('a dictionary past the cap is cut in pieces under it, each bound to its number and count: one removed, added or swapped is refused, never read into a wrong value', () => {
    const d = amounts(800);
    const pieces = sealed(d, amountsShape(800));
    assert.deepEqual(lengths(pieces), familyLengths(amountsShape(800)), 'the forms\' head alone, then the values in pieces of the cap');
    assert.equal(pieces.length, 4);
    for (const p of pieces) assert.ok(p.length <= DEFAULT_CAP_BYTES, String(p.length));
    assert.deepEqual(opened(pieces), { ...d, shape: amountsShape(800) }, 'the control: every piece, in order');
    // Another write of the family has a namespace of its own: its pieces are another dictionary's.
    const other = sealFamilyDictionary(TEST_EPOCH_KEY, 0, { ...FAMILY, namespace: '0000000000000002' }, d, amountsShape(800), systemRandom);
    const [forms, a, b, c] = pieces as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    for (const [what, list] of [['the last removed', [forms, a, b]], ['the first values\' piece removed', [forms, b, c]], ['the forms\' piece removed', [a, b, c]],
        ['one added twice', [...pieces, c]], ['two swapped', [forms, a, c, b]], ['the forms after the values', [a, forms, b, c]], ['one of another write', [forms, other[1] as Uint8Array, b, c]],
        ['the forms of another write', [other[0] as Uint8Array, a, b, c]]] as const) {
        refusedFor('material_unauthentic', () => opened(list), what);
    }
    refusedFor('no_pieces', () => opened([]), 'no piece');
});

test('@lesson a write\'s dictionary keeps every surface of each entity, its first its form to show; the forms take as many pieces as they need, the first counting them, and the values follow', () => {
    const id = 'c3178abc5bb4c827';
    const other = '2bb06623dc5f1347';
    const d: FamilyDictionary = {
        tier3: [{ type: 'AMOUNT', counter: 1, value: '$5' }],
        forms: [{ id, form: 'Ilsabet Corrow' }, { id: other, form: 'Quennel Marsk' }, { id, form: 'ILSABET CORROW' }, { id, form: 'Corrow' }, { id: other, form: 'Q. Marsk' }],
    };
    const shape = derivedShape([{ id: other, type: 'PERSON', stands: 2 }, { id, type: 'PERSON', stands: 3 }], [{ type: 'AMOUNT', first: 1, last: 1 }]);
    const back = opened(sealed(d, shape));
    assert.deepEqual(back.forms.filter((f) => f.id === id).map((f) => f.form), ['Ilsabet Corrow', 'ILSABET CORROW', 'Corrow'], 'every surface, in the order given');
    assert.equal(back.forms.find((f) => f.id === id)?.form, 'Ilsabet Corrow', 'the first is the form to show');
    assert.deepEqual(back.forms.filter((f) => f.id === other).map((f) => f.form), ['Quennel Marsk', 'Q. Marsk']);
    assert.deepEqual(openFamilyForms(TEST_EPOCH_KEY, FAMILY, sealed(d, shape)), back.forms, 'the forms alone, the same');
    // Many surfaces: the forms take pieces of their own, the first counting them; an entity's surfaces run on from a piece to the next in order.
    const many: FamilyDictionary = { tier3: d.tier3, forms: Array.from({ length: 100 }, (_, k) => ({ id, form: `Ilsabet Corrow the ${k}th` })) };
    const manyShape = derivedShape([{ id, type: 'PERSON', stands: 100 }], [{ type: 'AMOUNT', first: 1, last: 1 }]);
    const cap = FIXED + 512;
    const pieces = sealed(many, manyShape, cap);
    const formsPieces = piecesOf(formsBytes(manyShape), cap).length;
    assert.ok(formsPieces > 2 && pieces.length === formsPieces + 1, `${formsPieces} pieces of forms, then one of values: ${pieces.length}`);
    assert.equal(openContent(TEST_EPOCH_KEY, OBJECT_KIND.familyForms, FAMILY, pieces[0] as Uint8Array, { number: 1, count: pieces.length })[1], formsPieces, 'the first counts them');
    assert.deepEqual(opened(pieces), { ...many, shape: manyShape }, 'every surface, in order, across the pieces');
    refusedFor('duplicate_form', () => sealed({ tier3: [], forms: [{ id, form: 'Ilsabet' }, { id, form: 'Ilsabet' }] }, derivedShape([{ id, type: 'PERSON', stands: 2 }])),
        'a surface of an id twice');
});

test('@lesson the forms open alone and the values\' pieces are never opened: values no key opens, of another key, or garbled, give the same forms; the whole dictionary refuses them', () => {
    const d: FamilyDictionary = { tier3: [{ type: 'AMOUNT', counter: 1, value: '$1,250.75' }, { type: 'DOB', counter: 1, value: '1 May 1970' }], forms: [{ id: ALICE, form: 'Ilsabet Corrow' }] };
    const shape = derivedShape([{ id: ALICE, type: 'PERSON', stands: 1 }], [{ type: 'AMOUNT', first: 1, last: 1 }, { type: 'DOB', first: 1, last: 1 }]);
    const pieces = sealed(d, shape);
    const forms = openFamilyForms(TEST_EPOCH_KEY, FAMILY, pieces);
    assert.deepEqual(forms, d.forms);
    const values = pieces.slice(1);
    const otherKey = sealFamilyDictionary(OTHER_EPOCH_KEY, 0, FAMILY, d, shape, systemRandom).slice(1);
    const garbled = values.map((p) => { const c = Uint8Array.from(p); c[FIXED] = (c[FIXED] as number) ^ 0xff; return c; });
    const random = values.map((p) => { const c = Uint8Array.from(systemRandom(p.length)); c.set(p.subarray(0, 5)); return c; });
    for (const [what, swapped] of [['under another key', otherKey], ['garbled', garbled], ['random bytes of their shape', random]] as const) {
        assert.deepEqual(openFamilyForms(TEST_EPOCH_KEY, FAMILY, [pieces[0] as Uint8Array, ...swapped]), forms, `the forms, the values ${what}`);
        refusedFor('material_unauthentic', () => opened([pieces[0] as Uint8Array, ...swapped]), `the whole, the values ${what}`);
    }
    // The forms are bound as the whole is: another scope's are refused, and a values piece in the forms' place is refused.
    refusedFor('material_unauthentic', () => openFamilyForms(TEST_EPOCH_KEY, { ...FAMILY, namespace: '0000000000000001' }, pieces), 'another namespace');
    refusedFor('material_unauthentic', () => openFamilyForms(TEST_EPOCH_KEY, FAMILY, [...values, pieces[0] as Uint8Array]), 'a values piece first');
});

// @lesson -- red with the most pieces of a dictionary another number than the densest page's (gbc1.ts, MAX_PIECES): its own values' piece
// left out, the most tags a page holds or the widest family's slot read otherwise, or the bound fixed apart from them.
test('@lesson the caps: 18,000 bytes a blob; the most pieces of a dictionary those the densest page within its content\'s bound takes: MAX_CONTENT_TAGS standings of the widest family\'s and a value in a piece of its own seal in MAX_PIECES pieces, the forms\' count within its byte; a counter more of values refused, sealing and opening; a cap that holds no forms\' head refused', () => {
    assert.equal(DEFAULT_CAP_BYTES, 18_000);
    const widest = TIER12_TYPES.reduce((a, t) => (capOf(t) > capOf(a) ? t : a));
    assert.equal(widest, 'EMAIL', 'the widest family of a name or a value, with DOMAIN');
    // The densest page: one identity of the widest family standing at every tag but one, and a Tier 3 counter, its values' piece.
    const densest = (counters: number): WriteShape => ({ names: [{ id: idOf(1), type: widest, stands: MAX_CONTENT_TAGS - 1 }], tier3: [{ type: 'ADDRESS', first: 1, last: counters }], page: true });
    const most = sealed({ tier3: [], forms: [] }, densest(1));
    assert.deepEqual([most.length, MAX_PIECES], [151, 151], 'the densest page, its pieces');
    assert.equal(formsPartOf(openContent(TEST_EPOCH_KEY, OBJECT_KIND.familyForms, FAMILY, most[0] as Uint8Array, { number: 1, count: most.length })), MAX_PIECES - 1, 'its forms\' count, within a byte');
    assert.ok(MAX_PIECES - 1 <= 0xff);
    for (const p of most) assert.ok(p.length <= DEFAULT_CAP_BYTES, `a piece of ${p.length} bytes`);
    assert.equal(opened(most).shape.names[0]?.stands, MAX_CONTENT_TAGS - 1, 'and open');
    // A counter more of values than a piece holds: a piece more, past the bound.
    let counters = 1;
    while (familyLengths(densest(counters + 1)).length <= MAX_PIECES) counters++;
    refusedFor('too_many_pieces', () => sealed({ tier3: [], forms: [] }, densest(counters + 1)), 'a piece more, its shape alone');
    refusedFor('too_many_pieces', () => opened([...most, most[0] as Uint8Array]), 'a piece more, opening');
    assert.deepEqual(lengths(sealed({ tier3: [], forms: [] }, derivedShape([]), FIXED + 3)), [FIXED + 3, FIXED + 1], 'a cap of 36 bytes: the forms\' head, then the count of its entries');
    for (const cap of [FIXED + 2, 0, 1.5]) refusedFor('cap_too_small', () => sealed(amounts(1), amountsShape(1), cap), `a cap of ${cap}`);
    const mixed = sealed(amounts(1), amountsShape(1)).concat(sealFamilyDictionary(TEST_EPOCH_KEY, 1, FAMILY, amounts(1), amountsShape(1), systemRandom));
    refusedFor('piece_epoch_mismatch', () => opened(mixed), 'pieces of two epochs');
});

// ---------------------------------------------------------------- the nonce

test('the nonce is random and of 96 bits: drawn from the source at every seal, so that two seals of one content differ', () => {
    const draws: number[] = [];
    const counting: Random = (bytes) => {
        draws.push(bytes);
        return systemRandom(bytes);
    };
    const a = sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, 'alice walker', counting);
    const b = sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, 'alice walker', counting);
    assert.deepEqual(draws, [12, 12]);
    assert.notEqual(toHex(a.subarray(5, 17)), toHex(b.subarray(5, 17)), 'two nonces');
    assert.notEqual(toHex(a.subarray(17)), toHex(b.subarray(17)), 'two ciphertexts');
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(toHex(sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, 'x', systemRandom).subarray(5, 17)));
    assert.equal(seen.size, 200);
    assert.equal(openRegistryValue(TEST_EPOCH_KEY, ENTITY, a), openRegistryValue(TEST_EPOCH_KEY, ENTITY, b));
    refusedFor('bad_random', () => sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, 'x', () => new Uint8Array(11)), 'a nonce of 11 bytes');
});

// ---------------------------------------------------------------- sealing

test('sealing refuses what the format cannot hold, each with its code, beside the same input, honest, sealed; a value past its cap is no refusal, held too_long', () => {
    const shape = derivedShape([], [{ type: 'AMOUNT', first: 1, last: 1 }]);
    const amount = (value: unknown, counter: unknown = 1, type: unknown = 'AMOUNT'): FamilyDictionary => ({ tier3: [{ type, counter, value } as never], forms: [] });
    const seal = (d: FamilyDictionary, context: Context = FAMILY, s: WriteShape = shape) => sealFamilyDictionary(TEST_EPOCH_KEY, 0, context as never, d, s, systemRandom);
    assert.doesNotThrow(() => seal(amount('$5')), 'the control');
    refusedFor('value_empty', () => seal(amount('')), 'an empty value');
    assert.equal(opened(seal(amount('v'.repeat(1025)))).tier3[0]?.value, null, 'a value past its cap, held');
    refusedFor('value_not_well_formed', () => seal(amount(`a${String.fromCharCode(0xd800)}b`)), 'a lone surrogate');
    refusedFor('value_not_well_formed', () => seal(amount(5)), 'a value that is no string');
    for (const counter of [0, -1, 1.5, 2 ** 32]) refusedFor('bad_counter', () => seal(amount('$5', counter)), `counter ${counter}`);
    refusedFor('duplicate_counter', () => seal({ tier3: [{ type: 'AMOUNT', counter: 1, value: '$5' }, { type: 'AMOUNT', counter: 1, value: '$6' }], forms: [] }), 'a counter twice');
    refusedFor('bad_type', () => seal(amount('$5', 1, 'CARD')), 'a CARD is no Tier 3 type');
    const person = derivedShape([{ id: ALICE, type: 'PERSON', stands: 2 }]);
    refusedFor('bad_id', () => seal({ tier3: [], forms: [{ id: 'C3178ABC5BB4C827', form: 'Alice' }] }, FAMILY, person), 'an id in uppercase');
    refusedFor('bad_id', () => seal({ tier3: [], forms: [] }, FAMILY, derivedShape([{ id: '0'.repeat(16), type: 'PERSON', stands: 1 }])), 'a tag of 16 zeros, a room\'s id');
    assert.doesNotThrow(() => seal({ tier3: [], forms: [{ id: ALICE, form: 'Ilsabet' }, { id: ALICE, form: 'I.' }] }, FAMILY, person), 'two surfaces of an id');
    refusedFor('duplicate_form', () => seal({ tier3: [], forms: [{ id: ALICE, form: 'Ilsabet' }, { id: ALICE, form: 'Ilsabet' }] }, FAMILY, person), 'a surface of an id twice');
    refusedFor('value_empty', () => seal({ tier3: [], forms: [{ id: ALICE, form: '' }] }, FAMILY, person), 'an empty form');
    assert.deepEqual(opened(seal({ tier3: [], forms: [{ id: ALICE, form: 'f'.repeat(1025) }] }, FAMILY, person)).forms, [{ id: ALICE, form: null }], 'a form past its cap, held');
    const page = pageShape([{ id: ALICE, type: 'PERSON', stands: 1 }]);
    const one = (o: Occurrence) => seal({ tier3: [], forms: [{ id: ALICE, form: 'Ilsabet' }], occurrences: [o] }, FAMILY, page);
    assert.doesNotThrow(() => one({ id: ALICE, place: 0, linked: false, detected: 'PERSON' }), 'the control: an occurrence');
    refusedFor('bad_occurrence', () => one({ id: ALICE, place: 1, linked: false, detected: 'PERSON' }), 'a place past the surfaces');
    refusedFor('bad_occurrence', () => one({ id: ALICE, place: 0, detected: 'PERSON' } as Occurrence), 'an occurrence with no mark');
    // A type none of the four, or none given, never written as none: a name's occurrence would read as a value's, which no reader can tell.
    for (const detected of [undefined, 'EMAIL', 'person', 0]) {
        refusedFor('bad_occurrence', () => one({ id: ALICE, place: 0, linked: false, detected } as unknown as Occurrence), `a type ${String(detected)}`);
    }
    refusedFor('duplicate_id', () => seal({ tier3: [], forms: [{ id: ALICE, form: 'Ilsabet' }], occurrences: [{ id: ALICE, place: 0, linked: false, detected: null }],
        urlWritings: [{ writing: ALICE, inPlaceOf: '2bb06623dc5f1347' }, { writing: ALICE, inPlaceOf: '2bb06623dc5f1347' }] }, FAMILY, page), 'a pair twice');
    refusedFor('bad_id', () => seal({ tier3: [], forms: [], urlWritings: [{ writing: ALICE, inPlaceOf: '2BB06623DC5F1347' }] }, FAMILY, page), 'a pair\'s id in uppercase');
    refusedFor('bad_key', () => sealFamilyDictionary(new Uint8Array(31), 0, FAMILY, amount('$5'), shape, systemRandom), 'a key of 31 bytes');
    for (const epoch of [-1, MAX_EPOCH + 1, 1.5]) refusedFor('bad_epoch', () => sealFamilyDictionary(TEST_EPOCH_KEY, epoch, FAMILY, amount('$5'), shape, systemRandom), `epoch ${epoch}`);
    assert.doesNotThrow(() => sealFamilyDictionary(TEST_EPOCH_KEY, MAX_EPOCH, FAMILY, amount('$5'), shape, systemRandom), 'the largest epoch');
    for (const context of [{ ...FAMILY, space: '' }, { ...FAMILY, workspace: `p${String.fromCharCode(0xdc00)}` }, { ...FAMILY, namespace: 'abc' }, { ...FAMILY, family: '' },
        { ...FAMILY, workspace: 'w'.repeat(65_536) }]) {
        refusedFor('bad_context', () => seal(amount('$5'), context), JSON.stringify(context).slice(0, 80));
    }
    refusedFor('bad_context', () => sealRegistryValue(TEST_EPOCH_KEY, 0, { ...ENTITY, entity: 'xyz' }, 'a', systemRandom), 'an entity id');
    refusedFor('value_empty', () => sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, '', systemRandom), 'an empty canonical');
});

test('the header\'s epoch is what the core reads to bring the key: read strictly, and bound by the tag', () => {
    const b = sealRegistryValue(TEST_EPOCH_KEY, 1234567, ENTITY, 'alice walker', systemRandom);
    assert.equal(blobEpoch(b), 1234567);
    assert.equal(toHex(b.subarray(0, 5)), '010012d687');
    refusedFor('bad_length', () => blobEpoch(b.subarray(0, 33)), 'a blob of 33 bytes');
    assert.equal(blobEpoch(b.subarray(0, 34)), 1234567, 'the control: 34 bytes, a header and a byte of content');
    assert.equal(OBJECT_KIND.registryValue, 1);
    assert.equal(SCOPE.workspace, 'prj_vectors');
});

test('AES-256-GCM is the standard one: the GCM specification\'s test cases 13, 14 and 16 (McGrew and Viega), as node:crypto computes them', () => {
    const cases = [
        { k: '00'.repeat(32), iv: '00'.repeat(12), p: '', a: '', c: '', t: '530f8afbc74536b9a963b4f1c4cb738b' },
        { k: '00'.repeat(32), iv: '00'.repeat(12), p: '00'.repeat(16), a: '', c: 'cea7403d4d606b6e074ec5d3baf39d18', t: 'd0d1c8a799996bf0265b98b5d48ab919' },
        {
            k: 'feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308', iv: 'cafebabefacedbaddecaf888',
            p: 'd9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39',
            a: 'feedfacedeadbeeffeedfacedeadbeefabaddad2',
            c: '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662',
            t: '76fc6ece0f4e1768cddf8853bb2d551b',
        },
    ];
    for (const x of cases) {
        const cipher = createCipheriv('aes-256-gcm', hex(x.k), hex(x.iv), { authTagLength: 16 });
        cipher.setAAD(hex(x.a));
        const c = Buffer.concat([cipher.update(hex(x.p)), cipher.final()]);
        assert.equal(toHex(c), x.c);
        assert.equal(toHex(cipher.getAuthTag()), x.t);
    }
});

test('a piece\'s count in the associated data is 1 to 16, as the format fixes it; 17 is a context of the wrong shape', () => {
    assert.ok(associatedData(OBJECT_KIND.familyDictionary, 1, FAMILY, { number: 1, count: MAX_PIECES }).length > 0);
    for (const count of [MAX_PIECES + 1, 65_535]) {
        assert.throws(() => associatedData(OBJECT_KIND.familyDictionary, 1, FAMILY, { number: 1, count }), (e: unknown) => e instanceof CodecRefused && e.code === 'bad_context');
    }
});

// ---------------------------------------------------------------- a computation's result (kind 6)

const RESULT: ResultContext = { ...SCOPE, namespace: '5ee1d0c0ffee0042', counter: 3, kind: 'rows', of: 4, families: ['AMOUNT'] };
const rowsOf = (values: ReadonlyArray<number | null>, chosen: readonly number[]): ComputationResult => ({
    kind: 'rows', unread: values.filter((v) => v === null).length, all: values.length,
    rows: values.map((value, at) => ({ selected: chosen.includes(at), rank: chosen.indexOf(at) + 1, read: value !== null, value: value ?? 0, unit: value === null ? '' : '$' })),
});
const sealResult = (context: ResultContext, content: Uint8Array): Uint8Array => sealContent(TEST_EPOCH_KEY, 0, OBJECT_KIND.computationResult, context, content, systemRandom);

// @lesson -- red with a result whose length told its content (codec/result.ts): a rows result written as the rows it chose, one blob's
// length a selection's size, which the core and every model past it read off the answer.
test('@lesson a computation\'s result opens back whole, and its blob\'s length is a function of its kind and the size of its input alone, whatever it holds', () => {
    const lengthsSeen = new Set<number>();
    for (const [values, chosen] of [[[100, 900, null, 4], [1]], [[0, 0, 0, 0], []], [[1, 2, 3, 4], [3, 2, 1, 0]], [[null, null, null, null], []]] as const) {
        const result = rowsOf(values, chosen);
        const blob = sealComputationResult(TEST_EPOCH_KEY, 2, RESULT, result, systemRandom);
        lengthsSeen.add(blob.length);
        assert.deepEqual(openComputationResult(TEST_EPOCH_KEY, RESULT, blob), result);
    }
    assert.deepEqual([...lengthsSeen], [FIXED_BYTES + resultContentBytes('rows', 4)], 'one length for every selection');
    const numbers = new Set([1, 1e15, -0.5, 0].map((value) => sealComputationResult(TEST_EPOCH_KEY, 2, { ...RESULT, kind: 'number', of: 7 },
        { kind: 'number', defined: true, value, unit: value > 1 ? 'USD' : '%', unread: 2, all: 7 }, systemRandom).length));
    assert.deepEqual([...numbers], [65]);
    const undefinedNumber: ComputationResult = { kind: 'number', defined: false, value: 0, unit: '', unread: 0, all: 0 };
    assert.equal(sealComputationResult(TEST_EPOCH_KEY, 2, { ...RESULT, kind: 'number', of: 7 }, undefinedNumber, systemRandom).length, 65);
    assert.deepEqual(resultContentBytes('rows', 2000), 44_032, 'the largest input, 2,000 places');
});

test('@lesson a result\'s associated data binds its workspace, its Space, its request\'s results namespace, its number, its kind and its size: under any other it does not open', () => {
    const result = rowsOf([100, 900, null, 4], [1]);
    const blob = sealComputationResult(TEST_EPOCH_KEY, 2, RESULT, result, systemRandom);
    for (const [what, context] of [['another workspace', { ...RESULT, workspace: 'prj_other' }], ['another Space', { ...RESULT, space: 'space_other' }],
        ['another namespace', { ...RESULT, namespace: '5ee1d0c0ffee0043' }], ['another number', { ...RESULT, counter: 4 }]] as const) {
        refusedFor('material_unauthentic', () => openComputationResult(TEST_EPOCH_KEY, context, blob), what);
    }
    refusedFor('material_unauthentic', () => openComputationResult(OTHER_EPOCH_KEY, RESULT, blob), 'another key');
    refusedFor('bad_length', () => openComputationResult(TEST_EPOCH_KEY, { ...RESULT, of: 3 }, blob), 'another size');
    const number = sealComputationResult(TEST_EPOCH_KEY, 2, { ...RESULT, kind: 'number', of: 2 }, { kind: 'number', defined: true, value: 1, unit: '', unread: 0, all: 2 }, systemRandom);
    refusedFor('material_unauthentic', () => openComputationResult(TEST_EPOCH_KEY, { ...RESULT, kind: 'boolean', of: 2 }, number), 'a number opened as a boolean of its length');
    for (const [what, context] of [['a kind of no name', { ...RESULT, kind: 'table' }], ['a number of 0', { ...RESULT, counter: 0 }], ['a namespace of no grammar', { ...RESULT, namespace: 'ns' }]] as const) {
        refusedFor('bad_context', () => openComputationResult(TEST_EPOCH_KEY, context as never, blob), what);
    }
});

test('@lesson a result is sealed only as what the computation makes: its kind its context\'s, its places its input\'s, each field of its layout', () => {
    const seal = (result: unknown, context: ResultContext = RESULT) => sealComputationResult(TEST_EPOCH_KEY, 2, context, result as ComputationResult, systemRandom);
    const good = rowsOf([100, 900, null, 4], [1]) as Extract<ComputationResult, { kind: 'rows' }>;
    const wrong: ReadonlyArray<readonly [string, unknown]> = [
        ['a kind other than its context\'s', { kind: 'number', defined: true, value: 1, unit: '', unread: 0, all: 1 }], ['fewer places than its input', { ...good, rows: good.rows.slice(1) }],
        ['a place selected and not read', { ...good, rows: good.rows.map((r, i) => (i === 2 ? { ...r, selected: true, rank: 2 } : r)) }],
        ['a rank twice', { ...good, rows: good.rows.map((r, i) => (i === 0 ? { ...r, selected: true, rank: 1 } : r)) }],
        ['a value not finite', { ...good, rows: good.rows.map((r, i) => (i === 0 ? { ...r, value: Number.POSITIVE_INFINITY } : r)) }],
        ['a unit past 8 bytes', { ...good, rows: good.rows.map((r, i) => (i === 0 ? { ...r, unit: 'DOLLARS!!' } : r)) }],
        ['unread past all', { ...good, unread: 5 }], ['a branch of no name', { ...good, branch: 'both' }],
    ];
    for (const [what, result] of wrong) refusedFor('bad_result', () => seal(result), what);
    // A content of the layout the parser refuses, sealed by hand: one encoding per result.
    const context = { ...RESULT, kind: 'boolean' as const, of: 2 };
    const content = new Uint8Array(resultContentBytes('boolean', 2));
    content[0] = 3;
    refusedFor('bad_result', () => openComputationResult(TEST_EPOCH_KEY, context, sealResult(context, content)), 'a state of no value');
    content[0] = 2;
    assert.deepEqual(openComputationResult(TEST_EPOCH_KEY, context, sealResult(context, content)), { kind: 'boolean', state: 'yes', unread: 0, all: 0 }, 'the control');
});

// @lesson -- red with no branch in a rows result (codec/result.ts): a choice's places could not be told from which of its inputs they came.
test('@lesson a rows result names the branch a choice took in one fixed byte after its places, private: each branch opens back, none for every other rows result, a mark of no value refused; its length the same whatever it names', () => {
    const good = rowsOf([100, 900, null, 4], [1]) as Extract<ComputationResult, { kind: 'rows' }>;
    const seen = new Set<number>();
    for (const branch of ['whenTrue', 'whenFalse', undefined] as const) {
        const result: ComputationResult = branch === undefined ? good : { ...good, branch };
        const blob = sealComputationResult(TEST_EPOCH_KEY, 2, RESULT, result, systemRandom);
        seen.add(blob.length);
        assert.deepEqual(openComputationResult(TEST_EPOCH_KEY, RESULT, blob), result, String(branch));
    }
    assert.deepEqual([...seen], [FIXED_BYTES + resultContentBytes('rows', 4)]);
    const content = new Uint8Array(resultContentBytes('rows', 1));
    content[8] = 0;
    content[8 + 22] = 3;
    const context = { ...RESULT, of: 1 };
    refusedFor('bad_result', () => openComputationResult(TEST_EPOCH_KEY, context, sealResult(context, content)), 'a mark of no value');
    content[8 + 22] = 2;
    assert.deepEqual(openComputationResult(TEST_EPOCH_KEY, context, sealResult(context, content)),
        { kind: 'rows', unread: 0, all: 0, rows: [{ selected: false, rank: 0, read: false, value: 0, unit: '' }], branch: 'whenFalse' }, 'the control');
});

// @lesson -- red with no branch in a number's or a boolean's result (codec/result.ts): a choice of two numbers, or of a yes and a no,
// could not say which side its value came from.
test('@lesson a number\'s and a boolean\'s results name the branch a choice took in one fixed byte after their counts, a result not defined too: each opens back, none for every other, a mark of no value refused; one length whatever it names', () => {
    for (const [kind, results] of [
        ['number', [{ kind: 'number', defined: true, value: 900, unit: '$', unread: 0, all: 4 }, { kind: 'number', defined: false, value: 0, unit: '', unread: 1, all: 4 }]],
        ['boolean', [{ kind: 'boolean', state: 'no', unread: 0, all: 4 }, { kind: 'boolean', state: 'undefined', unread: 2, all: 4 }]],
    ] as const) {
        const context = { ...RESULT, kind, of: 2 };
        const seen = new Set<number>();
        for (const base of results) {
            for (const branch of ['whenTrue', 'whenFalse', undefined] as const) {
                const result = (branch === undefined ? base : { ...base, branch }) as ComputationResult;
                const blob = sealComputationResult(TEST_EPOCH_KEY, 2, context, result, systemRandom);
                seen.add(blob.length);
                assert.deepEqual(openComputationResult(TEST_EPOCH_KEY, context, blob), result, `${kind} ${String(branch)}`);
            }
        }
        assert.deepEqual([...seen], [FIXED_BYTES + resultContentBytes(kind, 2)], kind);
        const content = new Uint8Array(resultContentBytes(kind, 2));
        const markAt = kind === 'number' ? 25 : 9;
        content[markAt] = 3;
        refusedFor('bad_result', () => openComputationResult(TEST_EPOCH_KEY, context, sealResult(context, content)), `${kind}: a mark of no value`);
        content[markAt] = 1;
        assert.equal((openComputationResult(TEST_EPOCH_KEY, context, sealResult(context, content)) as { branch?: string }).branch, 'whenTrue', `${kind}: the control`);
    }
});

// ---------------------------------------------------------------- a family's dictionary read from docs/architecture/formats/codec.md alone, and a page's registry

test('@lesson a family\'s dictionary, a page\'s registry among it, is read by an encoder and a parser written from the format\'s text alone as by the product\'s: every family vector sealed, opened and refused alike', () => {
    eachVector(vectors.positive.filter((v) => v.kind === 2), (v) => {
        const blobs = sealFamily(keyOf(v), v.epoch ?? 0, v.context as never, v.content as never, v.shape as never, (v.nonces ?? []).map(hex), v.capBytes);
        assert.deepEqual(blobs.map(toHex), (v.pieces ?? []).map((p) => p.blob), 'sealed by the text\'s encoder');
        assert.deepEqual(openFamily(keyOf(v), v.context as never, blobs), { dictionary: v.content, shape: v.shape }, 'opened by the text\'s parser');
    });
    eachVector(vectors.accepted.filter((v) => v.kind === 2), (v) => assert.deepEqual(openFamily(keyOf(v), v.context as never, blobsOf(v)), { dictionary: v.content, shape: v.shape }));
    // Every negative vector of a family's dictionary, opened whole (kind 2) or for its forms alone (kind 5): both refuse it with its code.
    const refused = vectors.negative.filter((v) => v.kind === 2 || v.kind === 5);
    assert.ok(refused.length >= 80, `${refused.length} negative vectors of a family`);
    eachVector(refused, (v) => {
        const blobs = blobsOf(v);
        assert.deepEqual([outcome(() => openVector(v.kind, keyOf(v), v.context, blobs)), outcome(() => openFamily(keyOf(v), v.context as never, blobs, v.kind === 5))], [v.code, v.code]);
    });
    // Both encoders refuse a dictionary past MAX_PIECES pieces, its shape alone: the most entries pieces of 80 bytes hold, and one more.
    const shape = (n: number) => derivedShape(Array.from({ length: n }, (_, k) => ({ id: idOf(k), type: 'PERSON' as const, stands: 1 })).sort((a, b) => (a.id < b.id ? -1 : 1)));
    const none: FamilyDictionary = { tier3: [], forms: [] };
    const cap = FIXED + 80;
    let n = MAX_PIECES;
    while (familyLengths(shape(n + 1), cap).length <= MAX_PIECES) n++;
    const nonces = (count: number) => Array.from({ length: count }, (_, k) => nonce(k + 1));
    assert.deepEqual([outcome(() => sealFamilyDictionary(TEST_EPOCH_KEY, 0, FAMILY, none, shape(n + 1), systemRandom, cap)),
        outcome(() => sealFamily(TEST_EPOCH_KEY, 0, FAMILY, none, shape(n + 1), nonces(MAX_PIECES + 1), cap))], ['too_many_pieces', 'too_many_pieces']);
    assert.equal(sealFamily(TEST_EPOCH_KEY, 0, FAMILY, none, shape(n), nonces(MAX_PIECES), cap).length, MAX_PIECES, 'and seal MAX_PIECES');
    // The control: the text's parser refuses what it is given wrong, a place moved past an entity's surfaces.
    const page = byName(vectors.positive, 'a page\'s registry');
    const content = page.content as unknown as FamilyDictionary;
    const moved = { ...content, occurrences: content.occurrences?.map((o, i) => (i === 0 ? { ...o, place: 9 } : o)) };
    assert.equal(outcome(() => sealFamily(TEST_EPOCH_KEY, 0, FAMILY, moved, page.shape as never, [nonce(1), nonce(2)])), 'opened', 'the text\'s encoder writes what it is given');
    assert.equal(outcome(() => openFamily(TEST_EPOCH_KEY, FAMILY, sealFamily(TEST_EPOCH_KEY, 0, FAMILY, moved, page.shape as never, [nonce(1), nonce(2)]))), 'bad_occurrence');
});

/** What an occurrence's reading can detect: a name's type, or none. */
const DETECTED: ReadonlyArray<NameType | null> = [null, ...NAME_TYPES];

/** A random page's registry of `ids` entities: each one to `most` surfaces, standing as often as its occurrences, which stand at its surfaces at random. */
function registryOf(r: Prng, ids: readonly string[], most: number): { readonly shape: WriteShape; readonly registry: Required<Omit<FamilyDictionary, 'tier3'>> } {
    const names = [...ids].sort().map((id) => ({ id, type: r.pick(TIER12_TYPES), held: r.between(1, most) }));
    const forms = names.flatMap((n) => Array.from({ length: n.held }, (_, k) => ({ id: n.id, form: `${filler(r, r.between(1, 12))} ${k}` })));
    const occurrences = r.shuffle(names.flatMap((n) => Array.from({ length: n.held + r.int(3) }, () => ({ id: n.id, place: r.int(n.held), linked: r.int(2) === 1, detected: r.pick(DETECTED) }))));
    const stands = (id: string) => occurrences.filter((o) => o.id === id).length;
    const urlWritings = r.sample(names.flatMap((w) => names.map((p) => ({ writing: w.id, inPlaceOf: p.id }))), Math.min(r.int(4), ids.length ** 2))
        .filter((u, i, all) => all.slice(0, i + 1).filter((x) => x.writing === u.writing).length <= stands(u.writing));
    return { shape: pageShape(names.map((n) => ({ id: n.id, type: n.type, stands: stands(n.id) }))), registry: { forms, occurrences, urlWritings } };
}
/** The codec's order: an entity's surfaces and occurrences as given, by id; the pairs by both ids. */
const inOrder = (d: Required<Omit<FamilyDictionary, 'tier3'>>) => ({
    forms: [...d.forms].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    occurrences: [...d.occurrences].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    urlWritings: [...d.urlWritings].sort((a, b) => (a.writing + a.inPlaceOf < b.writing + b.inPlaceOf ? -1 : 1)),
});

test('@lesson a page\'s registry opens back whole, cut across the pieces as the surfaces are: each entity\'s occurrences in their order, places and marks, and its pairs, for random registries and caps', () => {
    const r = new Prng('gbc/1 a page\'s registry');
    let cuts = 0;
    for (let i = 0; i < 80; i++) {
        const most = r.pick([1, 3, 20]);
        const { shape: names, registry } = registryOf(r, Array.from({ length: r.between(1, most === 20 ? 4 : 9) }, (_, k) => idOf(i * 16 + k)), most);
        const tier3 = r.int(2) === 1 ? [{ type: 'AMOUNT' as const, counter: 1, value: '$5' }] : [];
        const shape = pageShape(names.names, tier3.length === 0 ? [] : [{ type: 'AMOUNT', first: 1, last: 1 }]);
        const cap = r.pick([FIXED + Math.max(3, Math.ceil((formsBytes(shape) + valuesBytes(shape)) / r.between(2, 14))), DEFAULT_CAP_BYTES]);
        if (familyLengths(shape, cap).length > MAX_PIECES) continue;
        const pieces = sealed({ tier3, ...registry }, shape, cap);
        const back = opened(pieces);
        const expected = inOrder(registry);
        assert.deepEqual(back, { tier3, forms: expected.forms, occurrences: expected.occurrences, ...(registry.urlWritings.length > 0 ? { urlWritings: expected.urlWritings } : {}), shape },
            `registry ${i}`);
        const { shape: _shape, ...dictionary } = back;
        assert.deepEqual(openFamily(TEST_EPOCH_KEY, FAMILY, pieces), { dictionary, shape }, `registry ${i}, read by the text's parser`);
        if (piecesOf(formsBytes(shape), cap).length > 1) cuts += 1;
    }
    assert.ok(cuts > 20, `${cuts} registries' forms cut across pieces`);
});

test('@lesson a count past the bytes left is refused, truncated, before it sizes anything: entries or standings of 33,000,000 in a few bytes move the heap by nothing', () => {
    const forms = (content: readonly number[]) => [sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.familyForms, FAMILY, content, nonce(1), { number: 1, count: 1 })];
    const id = '1a1a1a1a1a1a1a1a';
    const before = process.memoryUsage().heapUsed;
    refusedFor('truncated', () => openFamilyForms(TEST_EPOCH_KEY, FAMILY, forms(formsHead(1, 1, 33_000_000))), '33,000,000 entries in 8 bytes');
    refusedFor('truncated', () => openFamilyForms(TEST_EPOCH_KEY, FAMILY, forms([...formsHead(1, 1, 1), ...hex(id), TYPE_CODE.PERSON, ...leb(33_000_000)])),
        'standings of 33,000,000 in 17 bytes');
    const grown = process.memoryUsage().heapUsed - before;
    assert.ok(grown < 16 * 2 ** 20, `the heap grew by ${grown} bytes`);
    // The control: a count within the bytes left is read, and refused for its own reason -- here, a value after a slot of none.
    refusedFor('bad_slot', () => openFamilyForms(TEST_EPOCH_KEY, FAMILY, forms([...formsHead(1, 0, 1), ...entry(id, TYPE_CODE.PERSON, 2, [undefined, 'Orla'], 64)])), 'two standings read');
});

test('@lesson the forms open alone, a page\'s registry beside them, and the values alone: a derived masking reads the surfaces of a page\'s write as of one with no registry, and a computation opens no form', () => {
    const d: FamilyDictionary = {
        tier3: [{ type: 'AMOUNT', counter: 1, value: '$1,250.75' }],
        forms: [{ id: ALICE, form: 'Ilsabet Corrow' }, { id: ALICE, form: 'Corrow' }],
        occurrences: [{ id: ALICE, place: 0, linked: false, detected: 'PERSON' }, { id: ALICE, place: 1, linked: true, detected: 'PERSON' }],
        urlWritings: [{ writing: ALICE, inPlaceOf: '2bb06623dc5f1347' }],
    };
    const names = [{ id: ALICE, type: 'PERSON' as const, stands: 2 }];
    const runs = [{ type: 'AMOUNT' as const, first: 1, last: 1 }];
    const withRegistry = sealed(d, pageShape(names, runs));
    const without = sealed({ tier3: d.tier3, forms: d.forms }, derivedShape(names, runs));
    assert.deepEqual(openFamilyForms(TEST_EPOCH_KEY, FAMILY, withRegistry), openFamilyForms(TEST_EPOCH_KEY, FAMILY, without));
    assert.deepEqual(openFamilyForms(TEST_EPOCH_KEY, FAMILY, withRegistry), d.forms);
    // The values alone, the forms' pieces after the first never opened: garbled, or of another key, the same values; the whole dictionary refuses them.
    const more: FamilyDictionary = {
        ...d, forms: [...d.forms, ...Array.from({ length: 30 }, (_, k) => ({ id: ALICE, form: `Ilsabet Corrow of the ward ${k}` }))],
        occurrences: [...(d.occurrences ?? []), ...Array.from({ length: 30 }, (_, k) => ({ id: ALICE, place: k + 2, linked: false, detected: 'LOCATION' as const }))],
    };
    const pieces = sealed(more, pageShape([{ id: ALICE, type: 'PERSON', stands: 32 }], runs), FIXED + 512);
    const formsPieces = pieces.length - 1;
    assert.ok(formsPieces >= 2, `${formsPieces} pieces of forms`);
    const garbled = pieces.map((p, i) => { if (i === 0 || i >= formsPieces) return p; const c = Uint8Array.from(p); c[FIXED] = (c[FIXED] as number) ^ 0xff; return c; });
    assert.deepEqual(openFamilyValues(TEST_EPOCH_KEY, FAMILY, garbled), d.tier3);
    refusedFor('material_unauthentic', () => opened(garbled), 'the whole, a forms piece garbled');
    refusedFor('material_unauthentic', () => openFamilyValues(TEST_EPOCH_KEY, FAMILY, [garbled[0] as Uint8Array, ...garbled.slice(1).reverse()]), 'the values bound to their places');
});

// @lesson -- red with the registry read through the whole dictionary (codec/gbc1.ts, openFamilyRegistry): every Tier 3 value of the write
// read, and the registry lost to a values piece no key opens or the parser refuses.
test('@lesson a page\'s registry opens with its forms and without its values: values\' pieces garbled, of another key, of random bytes or of a content the parser refuses give the same surfaces, occurrences and pairs, bound as the whole dictionary is', () => {
    const [mail, name] = ['2bb06623dc5f1347', 'c3178abc5bb4c827'];
    const registry: Omit<FamilyDictionary, 'tier3'> = {
        forms: [{ id: mail, form: 'ilsabet@corrow.example' }, { id: name, form: 'Ilsabet Corrow' }, { id: name, form: 'Corrow' }],
        occurrences: [{ id: mail, place: 0, linked: false, detected: null }, { id: name, place: 0, linked: false, detected: 'PERSON' }, { id: name, place: 1, linked: true, detected: 'LOCATION' }],
        urlWritings: [{ writing: name, inPlaceOf: mail }],
    };
    const tier3: FamilyDictionary['tier3'] = [{ type: 'AMOUNT', counter: 1, value: '$1,250.75' }, { type: 'DOB', counter: 1, value: '1 May 1970' }];
    const shape = pageShape([{ id: mail, type: 'EMAIL', stands: 1 }, { id: name, type: 'PERSON', stands: 2 }], [{ type: 'AMOUNT', first: 1, last: 1 }, { type: 'DOB', first: 1, last: 1 }]);
    const pieces = sealed({ tier3, ...registry }, shape);
    assert.equal(pieces.length, 2, 'the forms, then the values');
    assert.deepEqual(openFamilyRegistry(TEST_EPOCH_KEY, FAMILY, pieces), registry);
    assert.deepEqual(opened(pieces), { tier3, ...registry, shape }, 'the control: the whole dictionary opens');
    const [forms, values] = pieces as [Uint8Array, Uint8Array];
    const garbled = Uint8Array.from(values);
    garbled[FIXED] = (garbled[FIXED] as number) ^ 0xff;
    const random = Uint8Array.from(systemRandom(values.length));
    random.set(values.subarray(0, 5));
    // Authentic, and refused by the parser: a value's mark past its slot.
    const unread = sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.familyDictionary, FAMILY, [...run(RUN.AMOUNT, 1, [undefined], 64), 0], nonce(2), { number: 2, count: 2 });
    const badMark = sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.familyDictionary, FAMILY, [RUN.AMOUNT, 1, 1, ...slot('$5', 64, 65)], nonce(3), { number: 2, count: 2 });
    for (const [what, piece, code] of [['garbled', garbled, 'material_unauthentic'], ['under another key', sealFamilyDictionary(OTHER_EPOCH_KEY, 0, FAMILY, { tier3, ...registry }, shape,
        systemRandom)[1] as Uint8Array, 'material_unauthentic'], ['random bytes of its shape', random, 'material_unauthentic'], ['a content the parser refuses', unread, 'unknown_run_type'],
    ['a value\'s mark past its slot', badMark, 'bad_slot']] as const) {
        assert.deepEqual(openFamilyRegistry(TEST_EPOCH_KEY, FAMILY, [forms, piece]), registry, `the registry, the values ${what}`);
        refusedFor(code, () => opened([forms, piece]), `the whole, the values ${what}`);
    }
    // Bound as the whole is: another write's namespace, the values' piece in the forms' place, a piece missing.
    refusedFor('material_unauthentic', () => openFamilyRegistry(TEST_EPOCH_KEY, { ...FAMILY, namespace: '0000000000000001' }, pieces), 'another namespace');
    refusedFor('material_unauthentic', () => openFamilyRegistry(TEST_EPOCH_KEY, FAMILY, [values, forms]), 'a values piece first');
    refusedFor('material_unauthentic', () => openFamilyRegistry(TEST_EPOCH_KEY, FAMILY, [forms]), 'the values piece missing');
    // Every family vector's registry, as the whole dictionary opens it.
    eachVector(vectors.positive.filter((v) => v.kind === 2), (v) => {
        const { tier3: _values, ...whole } = v.content as unknown as FamilyDictionary;
        assert.deepEqual(openFamilyRegistry(keyOf(v), v.context as never, blobsOf(v)), whole);
    });
});

test('the vectors\' builders write the format\'s bytes: an occurrence\'s two bytes, an entry\'s head, pairs and their zeros', () => {
    assert.deepEqual(occurrence(2, DETECTED_CODE.ORGANIZATION, true), [0x00, (2 * 4 + 2) * 2 + 1]);
    assert.deepEqual(occurrence(8191, DETECTED_CODE.LOCATION, true), [0xff, 0xff]);
    assert.deepEqual(entry('1a1a1a1a1a1a1a1a', TYPE_CODE.PERSON, 300, [], 64), [...hex('1a1a1a1a1a1a1a1a'), 1, 0xac, 0x02]);
    assert.deepEqual(pairs(['2b2b2b2b2b2b2b2b'], 2), [0, 1, ...hex('2b2b2b2b2b2b2b2b'), ...new Array<number>(8).fill(0)]);
    assert.deepEqual(slot('ab', 4), [0, 2, 0x61, 0x62, 0, 0]);
    assert.deepEqual([slot(null, 2), slot(undefined, 2)], [[0xff, 0xff, 0, 0], [0, 0, 0, 0]]);
});

// @lesson -- red with a released answer's content opened whatever frame it holds (gbc1.ts, openReleasedAnswer): two places, another place,
// a place with slots, or bytes of no frame, sealed under its key and context, read as a released answer.
test('@lesson a released answer opens a frame of its released place alone: two places, another place, a released place with slots, or no frame at all, refused bad_released', () => {
    const v = vectors.positive.find((vector) => vector.kind === 7)!;
    const [key, epoch, context, tail] = [keyOf(v), v.epoch ?? 0, v.context as never, v.content as unknown as ReleasedTail];
    const sealed = (content: Uint8Array) => sealContent(key, epoch, OBJECT_KIND.releasedAnswer, context, content, systemRandom);
    assert.deepEqual(openReleasedAnswer(key, context, sealed(encodeFrame([{ place: 'released', index: 0, slots: [], released: tail }]))), tail, 'the control');
    for (const [what, content] of [
        ['two places', encodeFrame([{ place: 'text', index: 0, slots: [] }, { place: 'released', index: 0, slots: [], released: tail }])],
        ['another place', encodeFrame([{ place: 'text', index: 0, slots: [] }])],
        ['a released place with slots', encodeFrame([{ place: 'released', index: 0, slots: [{ tag: '[PERSON_0123456789abcdef]', code: 'value', value: 'Ilse' }], released: tail }])],
        ['no frame', Uint8Array.of(0xff, 0x00, 0x01)],
    ] as const) refusedFor('bad_released', () => openReleasedAnswer(key, context, sealed(content)), what);
});

// @lesson -- red with a released answer's binding read loosely (gbc1.ts, kind 7's associated data): a block sealed for no conversation, no
// turn, no owner or no family, which any thread's reader of the Space could have opened in its place.
test('@lesson a released answer is sealed and opened under its answer\'s id, its conversation, its turn, its owner and the families it showed, each a non-empty text, its families names\' one at the least: any of them missing or empty refused bad_context', () => {
    const context = { workspace: 'prj_a', space: 'space_a', family: `8${'a'.repeat(31)}`, conversation: `conv_${'c'.repeat(24)}`, message: `0${'d'.repeat(31)}`, owner: 'app:app_x', families: ['PERSON'] as const };
    const tail: ReleasedTail = { from: 'knowledge', complete: false, total: 0, text: 'TEST', picks: { rows: [false], reads: [], units: [], handles: [] } };
    assert.deepEqual(openReleasedAnswer(TEST_EPOCH_KEY, context, sealReleasedAnswer(TEST_EPOCH_KEY, 0, context, tail, systemRandom)), tail, 'the control');
    for (const [what, over] of [['no conversation', { conversation: '' }], ['no turn', { message: undefined }], ['an owner of no text', { owner: 1 }], ['no family', { families: [] }],
        ['a family twice', { families: ['PERSON', 'PERSON'] }], ['families of no list', { families: 'PERSON' }]] as const) {
        refusedFor('bad_context', () => sealReleasedAnswer(TEST_EPOCH_KEY, 0, { ...context, ...over } as never, tail, systemRandom), what);
    }
});
