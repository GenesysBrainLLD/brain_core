// gbc/1, the codec of what the masker seals under a Space's epoch key: a registry entry's canonical (object kind 1), a family write's Tier 3
// values (2), a family write's forms (5), a page's registry among them, a computation's result (6, codec/result.ts), and a released
// answer a chat's thread keeps (7). A family's forms and its values are two kinds, each with a sub-key of its own, so that the masking of
// a derived text opens a write's forms and never its values (rule 0), and a computation its values and no form.
// docs/architecture/formats/codec.md, with vectors.json, is the whole format, so that a client that holds the key can be written from those two alone.
// A blob is its version (1 byte), its epoch (4, big-endian), its nonce (12, random) and the AES-256-GCM ciphertext with its tag
// (16): 33 fixed bytes. The scope and the object are its associated data, rebuilt from the columns of its row by whoever opens it
// and never stored, so that a row relabelled fails the tag. Its key is a sub-key of the Space's epoch key for each object kind and
// epoch (HKDF-SHA256). A refusal is a CodecRefused with its code; nothing here logs.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { BLOB_FIXED_BYTES, MAX_CONTENT_TAGS, MAX_DICTIONARY_PIECE_BYTES, MAX_ENTITY_ANCHORS } from '../../../../packages/masker-wire/src/index.ts';
import { decodeFrame, encodeFrame, type ReleasedTail } from '../../../../packages/seal/src/frame.ts';
import { EXIT_FAMILIES, isFamilies, type ExitFamily } from '../../../../packages/masker-wire/src/policy.ts';
import { TAG_SCHEMA, type FamilyDictionary, type HeldForm, type HeldValue } from '../entities.ts';
import {
    CANONICAL_BYTES, FORMS_HEAD_BYTES, cut, decodeFormsPart, decodeValue, decodeValuesPart, encodeFormsPart, encodeValue, encodeValuesPart, formsPartOf,
    joined, mostPageFormsBytes, type WriteShape,
} from './content.ts';
import { refuse, wellFormed } from './refusal.ts';
import { decodeResult, encodeResult, resultContentBytes, type ComputationResult, type ComputedKind } from './result.ts';

export { CANONICAL_BYTES, MAX_COUNTER, RUN_CODE, TOO_LONG, shapeOf, withRooms, type Room, type WriteShape } from './content.ts';
export { CodecRefused, type CodecCode } from './refusal.ts';

export const GBC_VERSION = 1;
export const HEADER_BYTES = 5;
export const NONCE_BYTES = 12;
export const TAG_BYTES = 16;
/** Version, epoch, nonce and tag: the bytes every blob carries besides its content. */
export const FIXED_BYTES = BLOB_FIXED_BYTES;
/** The largest epoch: the epoch columns are 31-bit, written in 4 bytes. */
export const MAX_EPOCH = 2 ** 31 - 1;
/** The most bytes a blob of a dictionary takes before the dictionary is split in pieces. */
export const DEFAULT_CAP_BYTES = MAX_DICTIONARY_PIECE_BYTES;
/**
 * The most pieces of one dictionary, derived from a page's own bounds: the densest page's forms -- MAX_ENTITY_ANCHORS ids standing
 * MAX_CONTENT_TAGS times, each at the widest family's slot -- and a piece of its own for its values. Past it, the masker refuses the source.
 */
export const MAX_PIECES = Math.ceil(mostPageFormsBytes(MAX_ENTITY_ANCHORS, MAX_CONTENT_TAGS) / (DEFAULT_CAP_BYTES - FIXED_BYTES)) + 1;

/**
 * The object kinds, each bound by its number in every blob's associated data and its sub-key's label. 3 and 4 are no kind's and are
 * given to none: a number keeps the one meaning every implementation of the format reads it by (docs/architecture/formats/codec.md, "The object kinds").
 */
export const OBJECT_KIND = { registryValue: 1, familyDictionary: 2, familyForms: 5, computationResult: 6, releasedAnswer: 7 } as const;
export type ObjectKind = (typeof OBJECT_KIND)[keyof typeof OBJECT_KIND];

/** The HKDF label of each kind's sub-key, a label per object kind; the info is the label, a NUL, the epoch. */
export const SUBKEY_LABELS: Readonly<Record<ObjectKind, string>> = {
    1: 'gbc/1 registry value',
    2: 'gbc/1 family dictionary',
    5: 'gbc/1 family forms',
    6: 'gbc/1 computation result',
    7: 'gbc/1 released answer',
};

/** The kinds sealed in pieces, each bound to its number and to how many there are: a family's two parts, which number their pieces as one. */
const PIECED: ReadonlySet<ObjectKind> = new Set([OBJECT_KIND.familyDictionary, OBJECT_KIND.familyForms]);

const KINDS: ReadonlySet<number> = new Set(Object.values(OBJECT_KIND));

/** `kind`, one of the codec's, or refused: a number of no kind has no label to derive a key under, nor an object to bind. */
function checkKind(kind: unknown): ObjectKind {
    if (!KINDS.has(kind as number)) refuse('bad_context', `object kind ${String(kind)} is none of the codec's`);
    return kind as ObjectKind;
}

/** The first field of every associated data after the header: the codec's domain. */
export const AAD_LABEL = 'gbc/1';

/** Where the nonces come from: the platform's CSPRNG in production, a fixed list in the vectors. */
export type Random = (bytes: number) => Uint8Array;

export const systemRandom: Random = (bytes) => new Uint8Array(randomBytes(bytes));

/** The scope of every kind: the workspace (the project) and the Space, and the tag schema of the material. */
export type Scope = {
    readonly workspace: string;
    readonly space: string;
    /** TAG_SCHEMA unless the material is of another schema (a later one reading this one's). */
    readonly schema?: string;
};
export type RegistryContext = Scope & { readonly entity: string };
export type FamilyContext = Scope & { readonly family: string; readonly namespace: string };
/**
 * A result's object: the request's results namespace, the result's number in it, its kind, the size of its public input, and the families
 * its plan read, the results it read among them: a rendering opens it only where each of them may leave.
 */
export type ResultContext = Scope & { readonly namespace: string; readonly counter: number; readonly kind: ComputedKind; readonly of: number; readonly families: readonly ExitFamily[] };
/**
 * A released answer's object: the answer's id in its thread, the family its keeping is bound to; its conversation and the turn it answers,
 * as the turn's envelope named them; its conversation's owner, `kind:id` of the namespace it is its author's in; and the families it showed.
 */
export type ReleasedContext = Scope & {
    readonly family: string; readonly conversation: string; readonly message: string; readonly owner: string; readonly families: readonly ExitFamily[];
};

/** A piece of a dictionary: its number, from 1, and how many there are. Kinds 1, 6 and 7 have no pieces. */
export type Piece = { readonly number: number; readonly count: number };

const HEX16 = /^[0-9a-f]{16}$/;
const encoder = new TextEncoder();

/** A context string as the associated data holds it: UTF-8, not empty, at most 65,535 bytes. */
function contextText(name: string, value: unknown): Uint8Array {
    if (typeof value !== 'string' || value === '' || !wellFormed(value)) refuse('bad_context', `${name} is a non-empty, well-formed string`);
    const bytes = encoder.encode(value);
    if (bytes.length > 0xffff) refuse('bad_context', `${name} is ${bytes.length} bytes, past 65,535`);
    return bytes;
}

function u8(n: number): Uint8Array {
    return Uint8Array.of(n);
}

function u16(n: number): Uint8Array {
    return Uint8Array.of(n >>> 8, n & 0xff);
}

function u32(n: number): Uint8Array {
    return Uint8Array.of(n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}

/** One field of the associated data: its length in two bytes, big-endian, then its bytes. */
function field(bytes: Uint8Array): Uint8Array {
    return concat([u16(bytes.length), bytes]);
}

function checkEpoch(epoch: unknown): number {
    if (typeof epoch !== 'number' || !Number.isInteger(epoch) || epoch < 0 || epoch > MAX_EPOCH) refuse('bad_epoch', `an epoch is an integer in [0, ${MAX_EPOCH}]: ${String(epoch)}`);
    return epoch;
}

function checkPiece(piece: Piece | undefined, kind: ObjectKind): Piece | undefined {
    const pieced = PIECED.has(kind);
    if (pieced !== (piece !== undefined)) refuse('bad_context', `kind ${kind} ${pieced ? 'has' : 'has no'} pieces`);
    if (piece !== undefined && !(Number.isInteger(piece.count) && piece.count >= 1 && piece.count <= MAX_PIECES
        && Number.isInteger(piece.number) && piece.number >= 1 && piece.number <= piece.count)) {
        refuse('bad_context', `piece ${piece.number} of ${piece.count}`);
    }
    return piece;
}

/** The object's fields of the associated data, by kind, each length-prefixed. */
function objectFields(kind: ObjectKind, context: unknown, piece: Piece | undefined): Uint8Array[] {
    const c = context as Record<string, unknown>;
    switch (kind) {
        case 1: {
            if (typeof c.entity !== 'string' || !HEX16.test(c.entity)) refuse('bad_context', 'an entity id is 16 lowercase hex');
            return [field(encoder.encode(c.entity))];
        }
        case 2:
        case 5: {
            if (typeof c.namespace !== 'string' || !HEX16.test(c.namespace)) refuse('bad_context', 'a Tier 3 namespace is 16 lowercase hex');
            const p = piece as Piece;
            return [field(contextText('family', c.family)), field(encoder.encode(c.namespace)), field(u16(p.number)), field(u16(p.count))];
        }
        case 6: {
            if (typeof c.namespace !== 'string' || !HEX16.test(c.namespace)) refuse('bad_context', 'a results namespace is 16 lowercase hex');
            if (!isWord(c.counter) || (c.counter as number) < 1) refuse('bad_context', 'a result\'s number is from 1, in 32 bits');
            const kind = RESULT_KIND_CODE[c.kind as ComputedKind];
            if (kind === undefined) refuse('bad_context', 'a result is a number, a boolean or rows');
            if (!isWord(c.of)) refuse('bad_context', 'the size of its input is a count, in 32 bits');
            if (!isFamilies(c.families)) refuse('bad_context', 'the families a result read are families of the exit, each once, in their order');
            return [field(encoder.encode(c.namespace)), field(u32(c.counter as number)), field(u8(kind)), field(u32(c.of as number)), field(u16(familiesMask(c.families)))];
        }
        case 7: {
            if (!isFamilies(c.families) || (c.families as readonly ExitFamily[]).length === 0) refuse('bad_context', 'the families a released answer showed are families of the exit, one at the least');
            return [field(contextText('family', c.family)), field(contextText('conversation', c.conversation)), field(contextText('message', c.message)),
                field(contextText('owner', c.owner)), field(u16(familiesMask(c.families as readonly ExitFamily[])))];
        }
    }
}

/** The families a result read in its associated data, two bytes: the bit of each family's place in EXIT_FAMILIES, the first the lowest. */
const familiesMask = (families: readonly ExitFamily[]): number => families.reduce((mask, family) => mask | (1 << EXIT_FAMILIES.indexOf(family)), 0);

/** A result's kind in its associated data, one byte. */
const RESULT_KIND_CODE: Readonly<Record<ComputedKind, number>> = Object.freeze({ number: 1, boolean: 2, rows: 3 });
const isWord = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 2 ** 32 - 1;

/**
 * A blob's associated data, rebuilt from its context and never stored, each field length-prefixed, in order: the version, the epoch, the
 * label `gbc/1`, the object's kind, the workspace, the Space, the kind's own fields as docs/architecture/formats/codec.md lists them -- kind 6's the results
 * namespace, the result's number, its kind, the size of its input and the families it read --, and the tag schema.
 */
export function associatedData(kind: ObjectKind, epoch: number, context: Scope, piece?: Piece, version = GBC_VERSION): Uint8Array {
    checkKind(kind);
    checkEpoch(epoch);
    checkPiece(piece, kind);
    const schema = context.schema ?? TAG_SCHEMA;
    return concat([
        field(u8(version)), field(u32(epoch)), field(encoder.encode(AAD_LABEL)), field(u8(kind)),
        field(contextText('workspace', context.workspace)), field(contextText('space', context.space)),
        ...objectFields(kind, context, piece),
        field(contextText('schema', schema)),
    ]);
}

/** The sub-key of a kind and an epoch: HKDF-SHA256 of the Space's epoch key, no salt, info the kind's label, a NUL, the epoch in 4 bytes. */
export function subKey(epochKey: Uint8Array, kind: ObjectKind, epoch: number): Uint8Array {
    if (!(epochKey instanceof Uint8Array) || epochKey.length !== 32) refuse('bad_key', 'an epoch key is 32 bytes');
    checkEpoch(epoch);
    const info = concat([encoder.encode(SUBKEY_LABELS[checkKind(kind)]), u8(0), u32(epoch)]);
    return new Uint8Array(hkdfSync('sha256', epochKey, new Uint8Array(0), info, 32));
}

/** A content, sealed under the associated data of `kind`, `context` and `piece`, with a nonce from `random`. */
export function sealContent(epochKey: Uint8Array, epoch: number, kind: ObjectKind, context: Scope, content: Uint8Array, random: Random, piece?: Piece): Uint8Array {
    const key = subKey(epochKey, kind, epoch);
    const aad = associatedData(kind, epoch, context, piece);
    const nonce = random(NONCE_BYTES);
    if (!(nonce instanceof Uint8Array) || nonce.length !== NONCE_BYTES) refuse('bad_random', `a nonce is ${NONCE_BYTES} bytes`);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(aad);
    const body = concat([cipher.update(content), cipher.final()]);
    return concat([u8(GBC_VERSION), u32(epoch), nonce, body, cipher.getAuthTag()]);
}

/** A blob's epoch, from its header, which the core reads to bring the wrap of that epoch. Refuses a blob no epoch key can open. */
export function blobEpoch(blob: Uint8Array): number {
    if (!(blob instanceof Uint8Array)) refuse('bad_length', 'a blob is bytes');
    if (blob.length <= FIXED_BYTES) refuse('bad_length', `a blob is 33 bytes and a content of one byte at least: ${blob.length}`);
    if (blob[0] !== GBC_VERSION) refuse('unknown_version', `version ${blob[0]}`);
    const epoch = ((blob[1] << 24) | (blob[2] << 16) | (blob[3] << 8) | blob[4]) >>> 0;
    if (epoch > MAX_EPOCH) refuse('epoch_out_of_range', `epoch ${epoch}`);
    return epoch;
}

/** The content of a blob, authenticated under the associated data of `kind`, `context` and `piece`. */
export function openContent(epochKey: Uint8Array, kind: ObjectKind, context: Scope, blob: Uint8Array, piece?: Piece): Uint8Array {
    const epoch = blobEpoch(blob);
    const key = subKey(epochKey, kind, epoch);
    // The version and the epoch taken from the blob, not from what this codec writes.
    const aad = associatedData(kind, epoch, context, piece, blob[0]);
    const nonce = blob.subarray(HEADER_BYTES, HEADER_BYTES + NONCE_BYTES);
    const tag = blob.subarray(blob.length - TAG_BYTES);
    const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    try {
        return concat([decipher.update(blob.subarray(HEADER_BYTES + NONCE_BYTES, blob.length - TAG_BYTES)), decipher.final()]);
    } catch {
        return refuse('material_unauthentic', `kind ${kind}: the tag does not verify under this key and context`);
    }
}

// ---------------------------------------------------------------- each kind's objects

/** Object kind 1: the canonical of a registry entry alone, in its slot of CANONICAL_BYTES bytes. */
export function sealRegistryValue(epochKey: Uint8Array, epoch: number, context: RegistryContext, canonical: string, random: Random): Uint8Array {
    return sealContent(epochKey, epoch, OBJECT_KIND.registryValue, context, encodeValue(canonical, CANONICAL_BYTES, 'canonical'), random);
}

export function openRegistryValue(epochKey: Uint8Array, context: RegistryContext, blob: Uint8Array): string {
    return decodeValue(openContent(epochKey, OBJECT_KIND.registryValue, context, blob), CANONICAL_BYTES, 'canonical');
}

/**
 * Object kind 7: a released answer a chat's thread keeps, bound to its answer's id, conversation, turn, owner and families shown: a frame of
 * its released place alone (docs/architecture/formats/client.md, "The released answer") -- its origin, completeness, total, text in its slot whatever
 * its length, the candidates it picks --, which a turn asked again, its reply rendered again or its history's page opens whole, none else.
 */
export function sealReleasedAnswer(epochKey: Uint8Array, epoch: number, context: ReleasedContext, tail: ReleasedTail, random: Random): Uint8Array {
    associatedData(OBJECT_KIND.releasedAnswer, epoch, context);
    let frame: Uint8Array;
    try {
        frame = encodeFrame([{ place: 'released', index: 0, slots: [], released: tail }]);
    } catch {
        return refuse('bad_released', 'a released answer of no layout');
    }
    return sealContent(epochKey, epoch, OBJECT_KIND.releasedAnswer, context, frame, random);
}

export function openReleasedAnswer(epochKey: Uint8Array, context: ReleasedContext, blob: Uint8Array): ReleasedTail {
    const sections = decodeFrame(openContent(epochKey, OBJECT_KIND.releasedAnswer, context, blob));
    const [section] = sections ?? [];
    if (sections?.length !== 1 || section!.place !== 'released' || section!.index !== 0 || section!.slots.length !== 0 || section!.released === undefined) {
        return refuse('bad_released', 'a released answer\'s content is a frame of its released place alone');
    }
    return section!.released;
}

/** A cap holds a blob whose content takes the head of a family's forms part at the least. */
function checkCap(capBytes: number): void {
    if (!Number.isSafeInteger(capBytes) || capBytes < FIXED_BYTES + FORMS_HEAD_BYTES) refuse('cap_too_small', `a cap of ${capBytes} bytes holds no piece`);
}

/** The blobs of a dictionary as they are given, before a byte is opened: one at least, MAX_PIECES at the most, all of one epoch. */
function checkPieces(pieces: readonly Uint8Array[]): void {
    if (!Array.isArray(pieces) || pieces.length === 0) refuse('no_pieces', 'a dictionary has at least one piece');
    if (pieces.length > MAX_PIECES) refuse('too_many_pieces', `${pieces.length} pieces, past ${MAX_PIECES}`);
    const epochs = new Set(pieces.map((p) => blobEpoch(p)));
    if (epochs.size > 1) refuse('piece_epoch_mismatch', `the pieces of one dictionary are of epochs ${[...epochs].join(', ')}`);
}

/** A family's two parts, as the strict parser reads them: the forms' contents, then the values', each in the place of its pieces. */
type FamilyContents = { readonly forms: readonly Uint8Array[]; readonly values: readonly Uint8Array[] };

/**
 * The forms' pieces opened, the values' left sealed: the first piece, a forms piece, says how many pieces the forms take, and those are opened
 * under kind 5 in their places among all the pieces; the rest are the values', which only `values` opens, under kind 2. A count of forms
 * pieces past the pieces given is refused.
 */
function openFamilyContents(epochKey: Uint8Array, context: FamilyContext, pieces: readonly Uint8Array[], values: boolean): FamilyContents {
    checkPieces(pieces);
    const count = pieces.length;
    const first = openContent(epochKey, OBJECT_KIND.familyForms, context, pieces[0] as Uint8Array, { number: 1, count });
    const formsPieces = formsPartOf(first);
    if (formsPieces > count) refuse('bad_forms_part', `${formsPieces} forms pieces of a dictionary of ${count}`);
    const forms = [first, ...pieces.slice(1, formsPieces).map((p, i) => openContent(epochKey, OBJECT_KIND.familyForms, context, p, { number: i + 2, count }))];
    if (!values) return { forms, values: [] };
    return { forms, values: pieces.slice(formsPieces).map((p, i) => openContent(epochKey, OBJECT_KIND.familyDictionary, context, p, { number: formsPieces + i + 1, count })) };
}

/** A family's dictionary as it opened, and the shape its pieces hold: what an erasure seals it again by, so that its length stays. */
export type OpenedDictionary = FamilyDictionary & { readonly shape: WriteShape };

/** Both parts read strictly: the forms part whole, its count of pieces the one given; the values part whole where the write has one. */
function readFamily(contents: FamilyContents): OpenedDictionary {
    const { shape, ...forms } = decodeFormsPart(joined(contents.forms), contents.forms.length);
    const values = contents.values.length === 0 ? { tier3: [], runs: [] } : decodeValuesPart(joined(contents.values));
    return { tier3: values.tier3, ...forms, shape: { ...shape, tier3: values.runs } };
}

/**
 * The dictionary of one write of a family, in its two parts: its forms and a page's registry of them (kind 5), then its Tier 3 values
 * (kind 2), each a stream as wide as `shape` makes it, cut in pieces of the cap, numbered as one dictionary and each bound to its number and
 * to how many there are. The forms take one piece at least, the first, which says how many they take; the values none when the shape has none.
 */
export function sealFamilyDictionary(epochKey: Uint8Array, epoch: number, context: FamilyContext, dictionary: FamilyDictionary, shape: WriteShape, random: Random,
    capBytes = DEFAULT_CAP_BYTES): Uint8Array[] {
    checkCap(capBytes);
    checkEpoch(epoch);
    const forms = cut(encodeFormsPart(dictionary, shape), capBytes - FIXED_BYTES);
    const values = cut(encodeValuesPart(dictionary.tier3 ?? [], shape), capBytes - FIXED_BYTES);
    const count = forms.length + values.length;
    if (count > MAX_PIECES) refuse('too_many_pieces', `${count} pieces, past ${MAX_PIECES}`);
    (forms[0] as Uint8Array)[1] = forms.length;
    return [
        ...forms.map((content, i) => sealContent(epochKey, epoch, OBJECT_KIND.familyForms, context, content, random, { number: i + 1, count })),
        ...values.map((content, i) => sealContent(epochKey, epoch, OBJECT_KIND.familyDictionary, context, content, random, { number: forms.length + i + 1, count })),
    ];
}

/** Every piece in the order of their number (the row's column), all of them: one missing, extra or out of place is refused. Both parts. */
export function openFamilyDictionary(epochKey: Uint8Array, context: FamilyContext, pieces: readonly Uint8Array[]): OpenedDictionary {
    return readFamily(openFamilyContents(epochKey, context, pieces, true));
}

/**
 * A family's forms part alone, a page's registry among it: every surface of each entity, each tag's occurrences -- where it stood, its mark
 * and the type its reading detected -- and the identities its URLs' writings took, from every piece of its dictionary, the values' pieces
 * never opened, nor their sub-key derived: a reader of where each name stood, and as what, reads no Tier 3 value.
 */
export function openFamilyRegistry(epochKey: Uint8Array, context: FamilyContext, pieces: readonly Uint8Array[]): Omit<FamilyDictionary, 'tier3'> {
    const { shape: _shape, ...registry } = openedFormsPart(epochKey, context, pieces);
    return registry;
}

/** A family's forms part read from its own pieces alone, the values' never opened. */
function openedFormsPart(epochKey: Uint8Array, context: FamilyContext, pieces: readonly Uint8Array[]): ReturnType<typeof decodeFormsPart> {
    const forms = openFamilyContents(epochKey, context, pieces, false).forms;
    return decodeFormsPart(joined(forms), forms.length);
}

/**
 * A family's forms alone, every surface of each of its entities, an id's first its form to show: from every piece of its dictionary, as the
 * core stores them, the values' pieces never opened -- their sub-key is not even derived. What the masking of a derived text reads of its
 * source's writes (rule 0).
 */
export function openFamilyForms(epochKey: Uint8Array, context: FamilyContext, pieces: readonly Uint8Array[]): HeldForm[] {
    return [...openedFormsPart(epochKey, context, pieces).forms];
}

/**
 * A family's Tier 3 values alone, from every piece of its dictionary: its first piece opened for the count of the forms' pieces, read and no
 * run after it, the forms' other pieces never opened. What a computation reads of a write (calls/compute.ts): no surface and no occurrence.
 */
export function openFamilyValues(epochKey: Uint8Array, context: FamilyContext, pieces: readonly Uint8Array[]): readonly HeldValue[] {
    checkPieces(pieces);
    const count = pieces.length;
    const formsPieces = formsPartOf(openContent(epochKey, OBJECT_KIND.familyForms, context, pieces[0] as Uint8Array, { number: 1, count }));
    if (formsPieces > count) refuse('bad_forms_part', `${formsPieces} forms pieces of a dictionary of ${count}`);
    const values = pieces.slice(formsPieces).map((p, i) => openContent(epochKey, OBJECT_KIND.familyDictionary, context, p, { number: formsPieces + i + 1, count }));
    return values.length === 0 ? [] : decodeValuesPart(joined(values)).tier3;
}

/**
 * The pieces of a family's dictionary under another epoch (epoch.reseal): the same contents, read whole by the strict parser, in
 * the same pieces and the same count, each sealed again in its part under `toKey` at `toEpoch`. No value is read out, and no piece is cut
 * again: the columns but the epoch stay what they are, and each piece's associated data holds the number and the count it held.
 */
export function resealFamilyDictionary(fromKey: Uint8Array, toKey: Uint8Array, toEpoch: number, context: FamilyContext, pieces: readonly Uint8Array[], random: Random): Uint8Array[] {
    checkEpoch(toEpoch);
    const contents = openFamilyContents(fromKey, context, pieces, true);
    readFamily(contents);
    const { forms, values } = contents;
    const count = forms.length + values.length;
    return [
        ...forms.map((content, i) => sealContent(toKey, toEpoch, OBJECT_KIND.familyForms, context, content, random, { number: i + 1, count })),
        ...values.map((content, i) => sealContent(toKey, toEpoch, OBJECT_KIND.familyDictionary, context, content, random, { number: forms.length + i + 1, count })),
    ];
}

/** A registry value under another epoch (epoch.reseal): the same canonical, read by the strict parser, the same content. */
export function resealRegistryValue(fromKey: Uint8Array, toKey: Uint8Array, toEpoch: number, context: RegistryContext, blob: Uint8Array, random: Random): Uint8Array {
    checkEpoch(toEpoch);
    const content = openContent(fromKey, OBJECT_KIND.registryValue, context, blob);
    decodeValue(content, CANONICAL_BYTES, 'canonical');
    return sealContent(toKey, toEpoch, OBJECT_KIND.registryValue, context, content, random);
}

/**
 * Object kind 6: a computation's result (codec/result.ts), its content of the length its kind and the size of its input fix, bound to its
 * request's results namespace, its number, its kind and that size.
 */
export function sealComputationResult(epochKey: Uint8Array, epoch: number, context: ResultContext, result: ComputationResult, random: Random): Uint8Array {
    if (result.kind !== context.kind) refuse('bad_result', `a ${result.kind} result sealed as a ${context.kind}`);
    associatedData(OBJECT_KIND.computationResult, epoch, context);
    return sealContent(epochKey, epoch, OBJECT_KIND.computationResult, context, encodeResult(result, context.of), random);
}

/** A result opened under its context, read strictly; a blob of another length than its kind and size fix is refused before it is opened. */
export function openComputationResult(epochKey: Uint8Array, context: ResultContext, blob: Uint8Array): ComputationResult {
    associatedData(OBJECT_KIND.computationResult, 0, context);
    if (!(blob instanceof Uint8Array) || blob.length !== FIXED_BYTES + resultContentBytes(context.kind, context.of)) refuse('bad_length', `a ${context.kind} result of ${context.of}`);
    return decodeResult(openContent(epochKey, OBJECT_KIND.computationResult, context, blob), context.kind, context.of);
}
