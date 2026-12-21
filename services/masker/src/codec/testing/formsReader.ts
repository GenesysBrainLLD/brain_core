// A family's dictionary sealed and opened as docs/architecture/formats/codec.md says it, written from that text alone and importing nothing of the codec:
// its forms (kind 5), a page's registry among them, and its Tier 3 values (kind 2), every value in a slot as wide as its family's cap,
// each part a stream as long as the write's shape makes it, cut in pieces of the cap, every piece full but the last. What every vector
// of a family's dictionary is read by beside the product's (codec/gbc1.test.ts). Each part is measured by building its bytes, never by a
// count kept as it grows, so that it shares no reckoning with the codec. A refusal carries docs/architecture/formats/codec.md's code.

import { createCipheriv, createDecipheriv, hkdfSync } from 'node:crypto';

export class Refused extends Error {
    readonly code: string;
    constructor(code: string, detail: string) {
        super(`${code}: ${detail}`);
        this.code = code;
    }
}
const fail = (code: string, detail: string): never => { throw new Refused(code, detail); };

export type Context = { readonly workspace: string; readonly space: string; readonly family: string; readonly namespace: string; readonly schema?: string };
/**
 * "What sizes a family's content is its shape": each tag by id, its type and its standings; "the rooms a person's erasure left", by their
 * type and standings; each Tier 3 type's first and last counter; a page's.
 */
export type Shape = {
    readonly names: ReadonlyArray<{ readonly id: string; readonly type: string; readonly stands: number }>;
    readonly rooms?: ReadonlyArray<{ readonly type: string; readonly stands: number }>;
    readonly tier3: ReadonlyArray<{ readonly type: string; readonly first: number; readonly last: number }>;
    readonly page: boolean;
};
/** A value or a surface past its family's cap is null, as it is held: too_long; a page's name, with the places its marks hold. */
export type Dictionary = {
    readonly tier3: ReadonlyArray<{ readonly type: string; readonly counter: number; readonly value: string | null }>;
    readonly forms: ReadonlyArray<{ readonly id: string; readonly form: string | null; readonly short?: readonly number[] }>;
    readonly occurrences?: ReadonlyArray<{ readonly id: string; readonly place: number; readonly linked: boolean; readonly detected: string | null }>;
    readonly urlWritings?: ReadonlyArray<{ readonly writing: string; readonly inPlaceOf: string }>;
};

const LABEL: Readonly<Record<number, string>> = { 2: 'gbc/1 family dictionary', 5: 'gbc/1 family forms' };
/** "An entity's type is a byte": its place here, from 1. */
const ENTITY_TYPES: readonly string[] = ['PERSON', 'ORGANIZATION', 'LOCATION', 'EMAIL', 'PHONE', 'IDENTIFIER', 'DOMAIN'];
/** "in the order of their codes -- 0x01 AMOUNT, 0x02 ADDRESS, 0x03 DOB". */
const TIER3_BY_CODE: Readonly<Record<number, string>> = { 1: 'AMOUNT', 2: 'ADDRESS', 3: 'DOB' };
const codeOfTier3 = (type: string): number => Number(Object.keys(TIER3_BY_CODE).find((code) => TIER3_BY_CODE[Number(code)] === type) ?? 0);
/** "The widths": a family's surface and a Tier 3 value, its family's cap. */
const CAP: Readonly<Record<string, number>> = { PERSON: 64, ORGANIZATION: 128, LOCATION: 64, EMAIL: 256, PHONE: 128, IDENTIFIER: 128, DOMAIN: 256, AMOUNT: 64, ADDRESS: 128, DOB: 64 };
/** An occurrence's detected type: `0` none, `1` PERSON, `2` ORGANIZATION, `3` LOCATION. */
const DETECTED: ReadonlyArray<string | null> = [null, 'PERSON', 'ORGANIZATION', 'LOCATION'];
/** "The marks": a page's name held too_long, of type `1`, `2` or `3`; "the slot's first 64 bytes are a bit for each place". */
const NAMES: readonly string[] = ['PERSON', 'ORGANIZATION', 'LOCATION'];
const MARKS = 64;
/** "an entry whose id is 8 zeros". */
const ROOM = '0000000000000000';
const TOO_LONG = 0xffff;
const FIXED = 33;
const MOST_PIECES = 151;
const be = (n: number, bytes: number): number[] => Array.from({ length: bytes }, (_, i) => Math.floor(n / 256 ** (bytes - 1 - i)) % 256);
const utf8 = (text: string): number[] => [...Buffer.from(text, 'utf8')];
const fieldOf = (bytes: number[]): number[] => [...be(bytes.length, 2), ...bytes];
const hexBytes = (hex: string): number[] => [...Buffer.from(hex, 'hex')];
const zeros = (n: number): number[] => new Array<number>(n).fill(0);

/** "A varint is an unsigned LEB128: 7 bits a byte, the low group first, the high bit set on every byte but the last". */
function leb(n: number): number[] {
    const out: number[] = [];
    let rest = n;
    for (;;) {
        const low = rest % 128;
        rest = Math.floor(rest / 128);
        if (rest === 0) return [...out, low];
        out.push(low + 128);
    }
}

/** "The Space's epoch key ... a sub-key of it, one per object kind and epoch": HKDF-SHA256, salt empty, info the label, 0, the epoch. */
const subKey = (key: Uint8Array, kind: number, epoch: number): Buffer =>
    Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), Buffer.from([...utf8(LABEL[kind] as string), 0, ...be(epoch, 4)]), 32));

/** "The associated data", in its order, each field its length in two bytes then its bytes; the tag schema `gbtag/1` where the context names none. */
function associated(kind: number, epoch: number, c: Context, number: number, count: number): Buffer {
    return Buffer.from([...fieldOf([1]), ...fieldOf(be(epoch, 4)), ...fieldOf(utf8('gbc/1')), ...fieldOf([kind]), ...fieldOf(utf8(c.workspace)),
        ...fieldOf(utf8(c.space)), ...fieldOf(utf8(c.family)), ...fieldOf(utf8(c.namespace)), ...fieldOf(be(number, 2)), ...fieldOf(be(count, 2)),
        ...fieldOf(utf8(c.schema ?? 'gbtag/1'))]);
}

// ---------------------------------------------------------------- sealing

/**
 * "its mark, 2 bytes, then w bytes": `0` no value and zeros; a value's length, its UTF-8 and zeros; `0xffff` a value past `w`, then the
 * bits of the places `short` gives, "the place k the bit 0x80 >> (k mod 8) of the byte k div 8", and zeros.
 */
function slotOf(value: string | null | undefined, width: number, short: readonly number[] = []): number[] {
    if (value === undefined) return zeros(2 + width);
    const bytes = value === null ? [] : utf8(value);
    if (value === null || bytes.length > width) {
        const marks = zeros(width);
        for (const k of short) marks[Math.floor(k / 8)] = (marks[Math.floor(k / 8)] as number) | (0x80 >> (k % 8));
        return [0xff, 0xff, ...marks];
    }
    return [...be(bytes.length, 2), ...bytes, ...zeros(width - bytes.length)];
}

/**
 * "Kind 5, a family's forms": its code, the count of its pieces written once it is cut, its flags, the count of entries, its rooms among
 * them; each room first, its id 8 zeros, a slot of none a standing, a page's every occurrence 0 and no pair; then an entry for each tag of
 * the shape: its id, type and standings, a slot a standing, its surfaces held first; a page's, an occurrence and a pair a standing.
 */
function formsStream(d: Dictionary, shape: Shape): number[] {
    const rooms = shape.rooms ?? [];
    const out = [0x10, 0, shape.page ? 1 : 0, ...leb(rooms.length + shape.names.length)];
    for (const room of rooms) {
        out.push(...hexBytes(ROOM), ENTITY_TYPES.indexOf(room.type) + 1, ...leb(room.stands));
        for (let i = 0; i < room.stands; i++) out.push(...slotOf(undefined, CAP[room.type] as number));
        if (shape.page) out.push(...zeros(2 * room.stands), 0, 0, ...zeros(8 * room.stands));
    }
    for (const n of shape.names) {
        const surfaces = d.forms.filter((f) => f.id === n.id);
        out.push(...hexBytes(n.id), ENTITY_TYPES.indexOf(n.type) + 1, ...leb(n.stands));
        for (let i = 0; i < n.stands; i++) out.push(...slotOf(surfaces[i]?.form, CAP[n.type] as number, surfaces[i]?.short));
        if (!shape.page) continue;
        const codes = (d.occurrences ?? []).filter((o) => o.id === n.id).map((o) => (o.place * 4 + DETECTED.indexOf(o.detected)) * 2 + (o.linked ? 1 : 0));
        for (let i = 0; i < n.stands; i++) out.push(...be(codes[i] ?? 0, 2));
        const writings = (d.urlWritings ?? []).filter((u) => u.writing === n.id).map((u) => u.inPlaceOf).sort();
        out.push(...be(writings.length, 2));
        for (let i = 0; i < n.stands; i++) out.push(...(i < writings.length ? hexBytes(writings[i] as string) : zeros(8)));
    }
    return out;
}

/** "Kind 2, a family's Tier 3 values": a run for each Tier 3 type of the shape, a slot for each counter from its first to its last. */
function valuesStream(d: Dictionary, shape: Shape): number[] {
    const out: number[] = [];
    for (const run of shape.tier3) {
        out.push(codeOfTier3(run.type), ...leb(run.first), ...leb(run.last - run.first + 1));
        for (let c = run.first; c <= run.last; c++) {
            const held = d.tier3.find((v) => v.type === run.type && v.counter === c);
            out.push(...slotOf(held?.value, CAP[run.type] as number));
        }
    }
    return out;
}

/** "each piece's content is at most the cap less the 33 fixed bytes, every piece full but the last". */
function cut(stream: readonly number[], cap: number): number[][] {
    const pieces: number[][] = [];
    for (let at = 0; at < stream.length; at += cap - FIXED) pieces.push(stream.slice(at, at + cap - FIXED));
    return pieces;
}

/** The family's dictionary sealed in its shape, its forms then its values, each piece with the next nonce given. */
export function sealFamily(key: Uint8Array, epoch: number, c: Context, d: Dictionary, shape: Shape, nonces: readonly Uint8Array[], cap = 18_000): Uint8Array[] {
    const forms = cut(formsStream(d, shape), cap);
    const values = cut(valuesStream(d, shape), cap);
    const count = forms.length + values.length;
    if (count > MOST_PIECES) fail('too_many_pieces', `${count} pieces`);
    (forms[0] as number[])[1] = forms.length;
    return [...forms, ...values].map((plain, i) => {
        const kind = i < forms.length ? 5 : 2;
        const nonce = nonces[i] as Uint8Array;
        const cipher = createCipheriv('aes-256-gcm', subKey(key, kind, epoch), nonce, { authTagLength: 16 });
        cipher.setAAD(associated(kind, epoch, c, i + 1, count));
        const body = Buffer.concat([cipher.update(Buffer.from(plain)), cipher.final()]);
        return Uint8Array.from([1, ...be(epoch, 4), ...nonce, ...body, ...cipher.getAuthTag()]);
    });
}

// ---------------------------------------------------------------- opening

/** A content read from its start: every read past its end is `truncated`. */
class Cursor {
    at = 0;
    readonly bytes: Uint8Array;
    constructor(bytes: Uint8Array) {
        this.bytes = bytes;
    }
    get left(): number { return this.bytes.length - this.at; }
    take(n: number): Uint8Array {
        if (this.at + n > this.bytes.length) fail('truncated', `${n} bytes at ${this.at}`);
        this.at += n;
        return this.bytes.subarray(this.at - n, this.at);
    }
    byte(): number { return this.take(1)[0] as number; }
    u16(): number { const [a, b] = this.take(2) as unknown as [number, number]; return a * 256 + b; }
    hex(n: number): string { return Buffer.from(this.take(n)).toString('hex'); }
    /** "minimal (a last byte of 0 is refused unless it is the only byte); at most 5 bytes and 2^32 - 1". */
    leb(): number {
        let value = 0;
        for (let i = 0; ; i++) {
            const b = this.byte();
            if (i === 4 && b > 0x0f) fail('varint_too_large', `at ${this.at}`);
            value += (b % 128) * 128 ** i;
            if (b < 128) {
                if (i > 0 && b === 0) fail('varint_not_minimal', `at ${this.at}`);
                return value;
            }
        }
    }
    /**
     * A slot: its value, null where it is too_long, undefined where it holds none; past its width a mark is `bad_slot`, a byte past the value
     * not 0 `nonzero_padding`; where `short` is given, a page's name's, a too_long slot's places set in its first 64 bytes put in it, in order.
     */
    slot(width: number, short?: number[]): string | null | undefined {
        const mark = this.u16();
        const bytes = this.take(width);
        if (mark !== TOO_LONG && mark > width) fail('bad_slot', `a mark of ${mark} in a slot of ${width}`);
        const length = mark === TOO_LONG ? (short === undefined ? 0 : MARKS) : mark;
        for (let i = length; i < width; i++) if (bytes[i] !== 0) fail('nonzero_padding', `byte ${i} of a slot`);
        if (mark === TOO_LONG) {
            if (short !== undefined) for (let k = 0; k < MARKS * 8; k++) if (((bytes[Math.floor(k / 8)] as number) & (0x80 >> (k % 8))) !== 0) short.push(k);
            return null;
        }
        if (mark === 0) return undefined;
        try {
            return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
        } catch {
            return fail('invalid_utf8', `at ${this.at}`);
        }
    }
}

/** "The header": a blob of 33 + n bytes, n at least 1; version 1; an epoch at most 2^31 - 1, which it gives. */
function epochOf(blob: Uint8Array): number {
    if (blob.length <= FIXED) fail('bad_length', `${blob.length}`);
    if (blob[0] !== 1) fail('unknown_version', `${blob[0]}`);
    const epoch = Buffer.from(blob.subarray(1, 5)).readUInt32BE(0);
    if (epoch > 2 ** 31 - 1) fail('epoch_out_of_range', `${epoch}`);
    return epoch;
}

function openPiece(key: Uint8Array, kind: number, c: Context, blob: Uint8Array, number: number, count: number): Uint8Array {
    const epoch = epochOf(blob);
    const decipher = createDecipheriv('aes-256-gcm', subKey(key, kind, epoch), blob.subarray(5, 17), { authTagLength: 16 });
    decipher.setAAD(associated(kind, epoch, c, number, count));
    decipher.setAuthTag(blob.subarray(blob.length - 16));
    try {
        return Uint8Array.from(Buffer.concat([decipher.update(blob.subarray(17, blob.length - 16)), decipher.final()]));
    } catch {
        return fail('material_unauthentic', `piece ${number}`);
    }
}

const joined = (contents: readonly Uint8Array[]): Uint8Array => Uint8Array.from(contents.flatMap((c) => [...c]));

type Forms = {
    readonly names: Array<Shape['names'][number]>; readonly rooms: Array<NonNullable<Shape['rooms']>[number]>; readonly page: boolean;
    readonly forms: Array<Dictionary['forms'][number]>;
    readonly occurrences: Array<NonNullable<Dictionary['occurrences']>[number]>; readonly urlWritings: Array<NonNullable<Dictionary['urlWritings']>[number]>;
};

/**
 * "Kind 5": its head, then its rooms in increasing type, then standings, each holding no surface and no pair; then each entry in increasing
 * id, its surfaces held first then none, a page's occurrences and pairs; nothing after.
 */
function readForms(stream: Uint8Array, formsPieces: number): Forms {
    const r = new Cursor(stream);
    if (r.byte() !== 0x10) fail('bad_forms_part', 'a forms part opens with 0x10');
    if (r.byte() !== formsPieces) fail('bad_forms_part', `a count other than the ${formsPieces} forms pieces given`);
    const flags = r.byte();
    if (flags > 1) fail('bad_forms_part', `flags ${flags}`);
    const read: Forms = { names: [], rooms: [], page: flags === 1, forms: [], occurrences: [], urlWritings: [] };
    const entries = r.leb();
    for (let e = 0; e < entries; e++) {
        const id = r.hex(8);
        const room = id === ROOM;
        const before = read.names[read.names.length - 1]?.id;
        if (before !== undefined && id <= before) fail(id === before ? 'duplicate_id' : 'ids_out_of_order', `${id} after ${before}`);
        const type = ENTITY_TYPES[r.byte() - 1];
        if (type === undefined) fail('unknown_entity_type', id);
        const stands = r.leb();
        if (stands === 0) fail('bad_shape', `${id} stands no time`);
        const prior = read.rooms[read.rooms.length - 1];
        const later = prior !== undefined && (ENTITY_TYPES.indexOf(prior.type) > ENTITY_TYPES.indexOf(type as string) || (prior.type === type && prior.stands > stands));
        if (room && later) fail('ids_out_of_order', `a room of ${type as string} after one of ${prior!.type}`);
        if (room) read.rooms.push({ type: type as string, stands });
        else read.names.push({ id, type: type as string, stands });
        const held: Array<string | null> = [];
        let none = false;
        for (let i = 0; i < stands; i++) {
            const short: number[] = [];
            const surface = r.slot(CAP[type as string] as number, read.page && NAMES.includes(type as string) ? short : undefined);
            if (surface === undefined) { none = true; continue; }
            if (room) fail('bad_slot', 'a surface of a room');
            if (none) fail('bad_slot', `a surface of ${id} after a slot of none`);
            if (surface !== null && held.includes(surface)) fail('duplicate_form', id);
            held.push(surface);
            read.forms.push(short.length > 0 ? { id, form: surface, short } : { id, form: surface });
        }
        if (!read.page) continue;
        for (let i = 0; i < stands; i++) {
            const code = r.u16();
            if (held.length === 0) {
                if (code !== 0) fail('bad_occurrence', `an occurrence of ${id}, which holds no surface`);
                continue;
            }
            const place = Math.floor(code / 8);
            if (place >= held.length) fail('bad_occurrence', `${id} at ${place}, of ${held.length} surfaces`);
            read.occurrences.push({ id, place, linked: code % 2 === 1, detected: DETECTED[Math.floor(code / 2) % 4] as string | null });
        }
        const count = r.u16();
        if (count > stands) fail('bad_shape', `${count} pairs of ${id}, which stands ${stands} times`);
        if (room && count > 0) fail('bad_shape', 'a pair of a room');
        let last = '';
        for (let i = 0; i < stands; i++) {
            const pair = r.hex(8);
            if (i >= count) {
                if (pair !== '0000000000000000') fail('nonzero_padding', `a pair of ${id} past their count`);
                continue;
            }
            if (pair <= last) fail(pair === last ? 'duplicate_id' : 'ids_out_of_order', `${pair} after ${last}`);
            last = pair;
            read.urlWritings.push({ writing: id, inPlaceOf: pair });
        }
    }
    if (r.left > 0) fail('bad_length', `${r.left} bytes past the forms part's last field`);
    return read;
}

/** "Kind 2": runs in increasing code, each a first counter from 1, a count from 1, and a slot a counter; a values part holds a run at the least. */
function readValues(stream: Uint8Array): { readonly values: Dictionary['tier3']; readonly runs: Shape['tier3'] } {
    const r = new Cursor(stream);
    const values: Array<Dictionary['tier3'][number]> = [];
    const runs: Array<Shape['tier3'][number]> = [];
    while (r.left > 0) {
        const code = r.byte();
        const type = TIER3_BY_CODE[code];
        if (type === undefined) fail('unknown_run_type', `${code} in kind 2`);
        const before = runs[runs.length - 1];
        if (before !== undefined && codeOfTier3(before.type) >= code) fail('runs_out_of_order', `${code} after ${before.type}`);
        const first = r.leb();
        const count = r.leb();
        if (first === 0 || count === 0 || first + count - 1 > 2 ** 32 - 1) fail('bad_counter', `counters ${first} to ${first + count - 1}`);
        for (let k = 0; k < count; k++) {
            const value = r.slot(CAP[type as string] as number);
            if (value !== undefined) values.push({ type: type as string, counter: first + k, value });
        }
        runs.push({ type: type as string, first, last: first + count - 1 });
    }
    if (runs.length === 0) fail('bad_length', 'a values part with no run');
    return { values, runs };
}

/**
 * A family's dictionary opened, whole or its forms alone, and the shape its bytes hold: from 1 to MOST_PIECES pieces, every header read, of one
 * epoch, before a piece is opened; the first opened as forms, its second byte the count of the forms pieces; then the parts, in order.
 */
export function openFamily(key: Uint8Array, c: Context, blobs: readonly Uint8Array[], formsAlone = false): { readonly dictionary: Dictionary; readonly shape: Shape } {
    if (blobs.length === 0) fail('no_pieces', 'a dictionary of no piece');
    if (blobs.length > MOST_PIECES) fail('too_many_pieces', `${blobs.length} pieces`);
    if (new Set(blobs.map(epochOf)).size > 1) fail('piece_epoch_mismatch', 'pieces of more than one epoch');
    const count = blobs.length;
    const first = openPiece(key, 5, c, blobs[0] as Uint8Array, 1, count);
    if (first.length < 2 || first[0] !== 0x10 || first[1] === 0 || (first[1] as number) > count) fail('bad_forms_part', 'the count of the forms pieces');
    const formsPieces = first[1] as number;
    const forms = [first, ...blobs.slice(1, formsPieces).map((b, i) => openPiece(key, 5, c, b, i + 2, count))];
    const values = formsAlone ? [] : blobs.slice(formsPieces).map((b, i) => openPiece(key, 2, c, b, formsPieces + i + 1, count));
    const read = readForms(joined(forms), formsPieces);
    const tier3 = values.length === 0 ? { values: [], runs: [] } : readValues(joined(values));
    return {
        dictionary: {
            tier3: tier3.values, forms: read.forms,
            ...(read.occurrences.length > 0 ? { occurrences: read.occurrences } : {}), ...(read.urlWritings.length > 0 ? { urlWritings: read.urlWritings } : {}),
        },
        shape: { names: read.names, ...(read.rooms.length > 0 ? { rooms: read.rooms } : {}), tier3: tier3.runs, page: read.page },
    };
}
