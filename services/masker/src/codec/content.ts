// The content of a gbc/1 blob, before it is sealed and after it is opened (docs/architecture/formats/codec.md, the whole format): every value in a slot as wide as
// its kind gives -- a canonical 1,024 bytes, a family's surface or Tier 3 value its family's cap --, so that a content's length is a
// function of what the write's masked text shows the core alone: its tags, their types, how often each stands, its Tier 3 counters
// (WriteShape). A value past its slot is held as too_long, its length nowhere. A family's dictionary is two parts, its
// forms then its Tier 3 values, each a stream cut in pieces; the forms open without the values. No compression: deflate would make a secret
// amount's length an oracle of a guess's shared prefix. The encoder writes one encoding per content; the parser refuses where a
// content could be read two ways or hide something, and accepts what has one reading (vectors.json holds both).

import { FAMILY_CAPS } from '../../../../packages/seal/src/familyCaps.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { NAME_TYPES, TIER12_TYPES, TIER3_TYPES, type HeldForm, type HeldValue, type NameType, type Occurrence, type Tier12Type, type Tier3Type, type UrlWriting } from '../entities.ts';
import { CANONICAL_BYTES, SLOT_MARK_BYTES } from '../../../../packages/masker-wire/src/blobWidths.ts';
import { refuse, wellFormed } from './refusal.ts';

// A slot's mark, two bytes before its value's (0 no value, 1 to its width a value of that many bytes, TOO_LONG one past its width), and a
// canonical's width (none is ever too_long, since a person's erasure and the identity step read every one): the wire's one copy.
export { CANONICAL_BYTES, SLOT_MARK_BYTES };
export const TOO_LONG = 0xffff;
/** The places of a canonical's words, a byte each and a space between at the least; the bytes of their marks, a bit a place (docs/architecture/formats/codec.md, "The marks"). */
export const SHORT_PLACES = (CANONICAL_BYTES + 1) >> 1;
export const SHORT_BYTES = Math.ceil(SHORT_PLACES / 8);
/** Counters are from 1 and fit in 32 bits. */
export const MAX_COUNTER = 2 ** 32 - 1;

/** The code of each run: the Tier 3 types in the order of entities.ts; a family's forms part. */
export const RUN_CODE = Object.freeze({ AMOUNT: 0x01, ADDRESS: 0x02, DOB: 0x03, FORMS_PART: 0x10 } as const);

/** A family's forms part opens with three bytes: its code, the count of the dictionary's pieces that are forms, its flags. */
export const FORMS_HEAD_BYTES = 3;
/** An occurrence's code, a pairs' count: two bytes each. */
const U16_BYTES = 2;
/** The flag of a page's write: its forms part holds its registry, each tag's occurrences and the identities of its URLs' writings. */
const REGISTRY = 0x01;

/**
 * What the core sees of a write, which alone sizes its dictionary: each Tier 1 and 2 tag of its masked text, its type and how many times
 * it stands, by id; each Tier 3 type's counters of its own namespace, the first and the last; whether it is a page's, its registry held;
 * and the rooms a person's erasure left of her entries, none where it left none.
 */
export type WriteShape = {
    readonly names: ReadonlyArray<{ readonly id: string; readonly type: Tier12Type; readonly stands: number }>;
    readonly rooms?: readonly Room[];
    readonly tier3: ReadonlyArray<{ readonly type: Tier3Type; readonly first: number; readonly last: number }>;
    readonly page: boolean;
};

/** What a person's erasure leaves of an entry of hers: its type and how often it stood, and no id, so that the write keeps its length. */
export type Room = { readonly type: Tier12Type; readonly stands: number };

/** A family's forms part: every surface of its entities, null for one past its family's cap; a page's registry of them (entities.ts). */
export type FormsPart = { readonly forms: readonly HeldForm[]; readonly occurrences?: readonly Occurrence[]; readonly urlWritings?: readonly UrlWriting[] };

const TIER3_CODE: Readonly<Record<Tier3Type, number>> = { AMOUNT: RUN_CODE.AMOUNT, ADDRESS: RUN_CODE.ADDRESS, DOB: RUN_CODE.DOB };
const CODE_TIER3 = new Map<number, Tier3Type>(TIER3_TYPES.map((t) => [TIER3_CODE[t], t]));
/** An entity's type in a content: its place in TIER12_TYPES, from 1. */
const ENTITY_CODE = new Map<Tier12Type, number>(TIER12_TYPES.map((t, i) => [t, i + 1]));
const CODE_ENTITY = new Map<number, Tier12Type>(TIER12_TYPES.map((t, i) => [i + 1, t]));
/** An occurrence's detected type in its code, from 0: none, then the name types in the order of entities.ts. */
const DETECTED: readonly (NameType | null)[] = [null, ...NAME_TYPES];
/** An occurrence's code is two bytes: its place, its detected type and its mark of the coreference. */
const MOST_PLACE = 0xffff >> 3;
const HEX16 = /^[0-9a-f]{16}$/;
const ID_BYTES = 8;
/** A room's id: 8 zeros, which no entity's is, an id the first 8 bytes of a commitment (docs/architecture/formats/codec.md, "Rooms"). */
const ROOM_ID = '0'.repeat(2 * ID_BYTES);
const encoder = new TextEncoder();
/** Fatal, and keeping a leading byte order mark as the character it is: the default decoder drops it in silence. */
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** A family's cap: the bytes a value of it takes in a slot whatever it is (packages/seal/src/familyCaps.ts). */
export const capOf = (type: Tier12Type | Tier3Type): number => FAMILY_CAPS[type] as number;

/**
 * The most bytes a page's forms part takes with `entries` ids standing `standings` times in all (encodeFormsPart): its head, each entry's
 * id, type, standings and pairs' count, and each standing's slot at the widest family's cap, its occurrence and its pair's place.
 */
export function mostPageFormsBytes(entries: number, standings: number): number {
    const widest = Math.max(...TIER12_TYPES.map(capOf));
    return FORMS_HEAD_BYTES + varint(entries).length + entries * (ID_BYTES + 1 + varint(standings).length + U16_BYTES)
        + standings * (SLOT_MARK_BYTES + widest + U16_BYTES + ID_BYTES);
}

// ---------------------------------------------------------------- varints and the writer

/** An unsigned LEB128 varint, minimal: 7 bits a byte, the low bits first, the high bit set on every byte but the last. */
export function varint(n: number): number[] {
    const out: number[] = [];
    let rest = n;
    do {
        let b = rest % 128;
        rest = Math.floor(rest / 128);
        if (rest > 0) b |= 0x80;
        out.push(b);
    } while (rest > 0);
    return out;
}

/** A page's name held too_long, and the marks of its canonical's words it writes short: a bit a place, the first byte's high bit place 0. */
type Marked = { readonly marks: Uint8Array };

/** A content being written, in chunks: its bytes appended, never copied twice. */
class Writer {
    readonly chunks: Uint8Array[] = [];
    length = 0;

    bytes(bytes: Uint8Array | readonly number[]): void {
        const chunk = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
        this.chunks.push(chunk);
        this.length += chunk.length;
    }

    u16(n: number): void {
        this.bytes([n >>> 8, n & 0xff]);
    }

    /**
     * A slot `width` wide: its mark, then the value's UTF-8 and zeros to the width; a value past it TOO_LONG, then a page's name's marks
     * where it has them, and zeros; none, 0 and zeros.
     */
    slot(value: Uint8Array | Marked | null | undefined, width: number): void {
        const out = new Uint8Array(SLOT_MARK_BYTES + width);
        if (value instanceof Uint8Array) {
            out.set([value.length >>> 8, value.length & 0xff]);
            out.set(value, SLOT_MARK_BYTES);
        } else if (value !== undefined) {
            out.set([TOO_LONG >>> 8, TOO_LONG & 0xff]);
            if (value !== null) out.set(value.marks, SLOT_MARK_BYTES);
        }
        this.bytes(out);
    }

    done(): Uint8Array {
        const out = new Uint8Array(this.length);
        let at = 0;
        for (const chunk of this.chunks) {
            out.set(chunk, at);
            at += chunk.length;
        }
        return out;
    }
}

/** A value's UTF-8, checked: well formed, not empty; null where it is past `width`, as a slot holds it, too_long. */
function heldBytes(value: unknown, what: string, width: number): Uint8Array | null {
    if (value === null) return null;
    if (typeof value !== 'string' || !wellFormed(value)) refuse('value_not_well_formed', `${what} is a well-formed string`);
    const bytes = encoder.encode(value);
    if (bytes.length === 0) refuse('value_empty', `${what} is empty`);
    return bytes.length > width ? null : bytes;
}

/**
 * The marks of a page's name held too_long: its places' bits. Refused bad_shape on a slot that keeps none -- a form within its cap, a
 * derived write's, another type's -- or places that are not increasing within SHORT_PLACES, one at the least.
 */
function marked(short: unknown, held: Uint8Array | null, type: Tier12Type, page: boolean, what: string): Marked {
    if (held !== null || !page || !(NAME_TYPES as readonly string[]).includes(type)) refuse('bad_shape', `${what}: marks where no page's name is held too_long`);
    if (!Array.isArray(short) || short.length === 0
        || short.some((k: unknown, i) => !Number.isInteger(k) || (k as number) < 0 || (k as number) >= SHORT_PLACES || (i > 0 && (k as number) <= (short[i - 1] as number)))) {
        refuse('bad_shape', `${what}: marks of places from 0 to ${SHORT_PLACES - 1}, increasing, one at the least`);
    }
    const marks = new Uint8Array(SHORT_BYTES);
    for (const k of short as number[]) marks[k >> 3] = (marks[k >> 3] as number) | (0x80 >> (k & 7));
    return { marks };
}

function hexId(id: unknown, what: string): Uint8Array {
    if (typeof id !== 'string' || !HEX16.test(id)) refuse('bad_id', `${what}: an id is 16 lowercase hex`);
    return Uint8Array.from(Buffer.from(id, 'hex'));
}

const byId = (a: { readonly id: string }, b: { readonly id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Rooms in their one order: by their type's code, then their standings, so that where her entries stood tells nothing of her ids. */
const byRoom = (a: Room, b: Room): number => (ENTITY_CODE.get(a.type) as number) - (ENTITY_CODE.get(b.type) as number) || a.stands - b.stands;

/** `shape` with each entry of `ids` a room of its type and standings, the rooms in their order: as long a write, and none of `ids` in it. */
export function withRooms(shape: WriteShape, ids: ReadonlySet<string>): WriteShape {
    const rooms = [...(shape.rooms ?? []), ...shape.names.filter((n) => ids.has(n.id)).map(({ type, stands }) => ({ type, stands }))].sort(byRoom);
    return { ...shape, names: shape.names.filter((n) => !ids.has(n.id)), ...(rooms.length > 0 ? { rooms } : {}) };
}

// ---------------------------------------------------------------- the strict reader

/** A cursor over a content: every read refuses rather than run past its end. */
class Reader {
    readonly bytes: Uint8Array;
    at = 0;
    constructor(bytes: Uint8Array) {
        this.bytes = bytes;
    }

    get left(): number {
        return this.bytes.length - this.at;
    }

    byte(): number {
        return this.take(1)[0] as number;
    }

    u16(): number {
        const [a, b] = this.take(2) as unknown as [number, number];
        return (a << 8) | b;
    }

    /** The one bound of every read. */
    take(n: number): Uint8Array {
        if (this.at + n > this.bytes.length) refuse('truncated', `${n} bytes past the content, at ${this.at}`);
        const out = this.bytes.subarray(this.at, this.at + n);
        this.at += n;
        return out;
    }

    /** A varint of at most 5 bytes and 32 bits, minimal. */
    varint(): number {
        let value = 0;
        let scale = 1;
        for (let i = 0; ; i++) {
            const b = this.byte();
            if (i === 4 && b > 0x0f) refuse('varint_too_large', `a varint past 32 bits, at ${this.at - 1}`);
            value += (b & 0x7f) * scale;
            if ((b & 0x80) === 0) {
                if (i > 0 && b === 0) refuse('varint_not_minimal', `a varint with a zero last byte, at ${this.at - 1}`);
                return value;
            }
            scale *= 128;
        }
    }

    /**
     * A slot `width` wide, read strictly: its value, null where it is too_long, undefined where it holds none; zeros after the value, and
     * where `short` is given, a page's name's, after the marks of one held too_long, whose places it takes.
     */
    slot(width: number, what: string, short?: number[]): string | null | undefined {
        const mark = this.u16();
        const bytes = this.take(width);
        const length = mark === TOO_LONG ? (short === undefined ? 0 : SHORT_BYTES) : mark;
        if (mark !== TOO_LONG && mark > width) refuse('bad_slot', `${what}: a mark of ${mark} in a slot of ${width}`);
        for (let i = length; i < width; i++) if (bytes[i] !== 0) refuse('nonzero_padding', `${what}: byte ${i} of its slot is ${bytes[i]}`);
        if (mark === TOO_LONG) {
            // The marks read a byte at a time, a byte's bits only where it holds one: a name past its cap takes its slot's bytes to read, as one within it.
            for (let i = 0; short !== undefined && i < SHORT_BYTES; i++) {
                const byte = bytes[i] as number;
                for (let b = 0; byte !== 0 && b < 8; b++) if ((byte & (0x80 >> b)) !== 0) short.push(8 * i + b);
            }
            return null;
        }
        if (mark === 0) return undefined;
        try {
            return decoder.decode(bytes.subarray(0, length));
        } catch {
            return refuse('invalid_utf8', `${what} is no valid UTF-8`);
        }
    }

    /** Nothing left: a content is exactly as long as what it holds. */
    end(what: string): void {
        if (this.left !== 0) refuse('bad_length', `${what}: ${this.left} bytes past its last`);
    }
}

// ---------------------------------------------------------------- a value alone (kind 1)

/** A canonical (kind 1) in its slot: never empty, never past its width. */
export function encodeValue(text: string, width: number, what: string): Uint8Array {
    const bytes = heldBytes(text, what, width);
    if (bytes === null) refuse('value_too_long', `${what} is past ${width} bytes`);
    const w = new Writer();
    w.slot(bytes, width);
    return w.done();
}

export function decodeValue(content: Uint8Array, width: number, what: string): string {
    const r = new Reader(content);
    if (content.length !== SLOT_MARK_BYTES + width) refuse('bad_length', `${what}: ${content.length} bytes, its slot ${SLOT_MARK_BYTES + width}`);
    const value = r.slot(width, what);
    if (value === undefined) refuse('value_empty', `the ${what} is empty`);
    if (value === null) refuse('value_too_long', `the ${what} is held past its width`);
    return value;
}

// ---------------------------------------------------------------- the shape

/**
 * A write's shape, read off its masked texts: each Tier 1 and 2 tag's id, its type and how often it stands, the ids in order; each Tier 3
 * type's counters of `namespace`, its first and its last. An id written under two types takes the wider cap's, the first in the order of
 * TIER12_TYPES between two of one.
 */
export function shapeOf(texts: readonly string[], namespace: string, page: boolean): WriteShape {
    const names = new Map<string, { type: Tier12Type; stands: number }>();
    const counters = new Map<Tier3Type, { first: number; last: number }>();
    for (const text of texts) {
        for (const tag of parseTags(text)) {
            if (tag.kind === 'tier12') {
                const held = names.get(tag.id);
                if (held === undefined) names.set(tag.id, { type: tag.type, stands: 1 });
                else {
                    held.stands += 1;
                    if (capOf(tag.type) > capOf(held.type) || (capOf(tag.type) === capOf(held.type) && TIER12_TYPES.indexOf(tag.type) < TIER12_TYPES.indexOf(held.type))) held.type = tag.type;
                }
            } else if (tag.kind === 'tier3' && tag.namespace === namespace) {
                const held = counters.get(tag.type);
                counters.set(tag.type, held === undefined ? { first: tag.counter, last: tag.counter } : { first: Math.min(held.first, tag.counter), last: Math.max(held.last, tag.counter) });
            }
        }
    }
    return {
        names: [...names].map(([id, n]) => ({ id, type: n.type, stands: n.stands })).sort(byId),
        tier3: TIER3_TYPES.filter((t) => counters.has(t)).map((type) => ({ type, ...(counters.get(type) as { first: number; last: number }) })),
        page,
    };
}

/**
 * A shape as the codec holds it: ids of 16 hex in order, each once, none a room's; types of the schema; stands from 1; rooms in their order;
 * runs in the order of the types.
 */
function checkShape(shape: WriteShape): void {
    const given = shape as unknown as Readonly<Record<string, unknown>> | null;
    if (given === null || typeof given !== 'object' || !Array.isArray(given.names) || !Array.isArray(given.tier3) || typeof given.page !== 'boolean'
        || (given.rooms !== undefined && !Array.isArray(given.rooms))) {
        refuse('bad_shape', 'a shape names its tags, its rooms, its counters and whether it is a page\'s');
    }
    shape.names.forEach((n, i) => {
        hexId(n.id, 'a tag of the shape');
        if (n.id === ROOM_ID) refuse('bad_id', 'a tag of the shape: 16 zeros are a room\'s id');
        if (ENTITY_CODE.get(n.type) === undefined) refuse('bad_shape', `a tag of type ${String(n.type)}`);
        if (!Number.isSafeInteger(n.stands) || n.stands < 1) refuse('bad_shape', `${n.id} stands ${String(n.stands)} times`);
        if (i > 0 && n.id <= (shape.names[i - 1] as { readonly id: string }).id) refuse('bad_shape', 'the tags of a shape in the order of their ids, each once');
    });
    (shape.rooms ?? []).forEach((room, i, rooms) => {
        if (ENTITY_CODE.get(room.type) === undefined) refuse('bad_shape', `a room of type ${String(room.type)}`);
        if (!Number.isSafeInteger(room.stands) || room.stands < 1) refuse('bad_shape', `a room standing ${String(room.stands)} times`);
        if (i > 0 && byRoom(rooms[i - 1] as Room, room) > 0) refuse('bad_shape', 'the rooms of a shape in the order of their types, then of their standings');
    });
    shape.tier3.forEach((run, i) => {
        if (!(TIER3_TYPES as readonly unknown[]).includes(run.type)) refuse('bad_shape', `counters of type ${String(run.type)}`);
        if (!Number.isInteger(run.first) || !Number.isInteger(run.last) || run.first < 1 || run.last < run.first || run.last > MAX_COUNTER) refuse('bad_shape', `counters ${run.first} to ${run.last}`);
        if (i > 0 && TIER3_CODE[run.type] <= TIER3_CODE[(shape.tier3[i - 1] as { readonly type: Tier3Type }).type]) refuse('bad_shape', 'a shape\'s counters in the order of their types, each type once');
    });
}

// ---------------------------------------------------------------- the Tier 3 runs (kind 2)

/** Each Tier 3 value in the slot of its counter, every counter of the shape a slot; a value outside the shape refused, two of one counter too. */
function writeTier3(w: Writer, tier3: readonly HeldValue[], shape: WriteShape): void {
    const held = new Map<string, Uint8Array | null>();
    for (const v of tier3 ?? []) {
        if (!(TIER3_TYPES as readonly unknown[]).includes(v.type)) refuse('bad_type', `a Tier 3 value of type ${String(v.type)}`);
        if (!Number.isInteger(v.counter) || v.counter < 1 || v.counter > MAX_COUNTER) refuse('bad_counter', `${v.type} ${String(v.counter)}`);
        const key = `${v.type} ${v.counter}`;
        if (held.has(key)) refuse('duplicate_counter', key);
        const run = shape.tier3.find((r) => r.type === v.type);
        if (run === undefined || v.counter < run.first || v.counter > run.last) refuse('bad_shape', `${key} is no counter the masked text shows`);
        held.set(key, heldBytes(v.value, key, capOf(v.type)));
    }
    for (const run of shape.tier3) {
        w.bytes([TIER3_CODE[run.type], ...varint(run.first), ...varint(run.last - run.first + 1)]);
        for (let c = run.first; c <= run.last; c++) w.slot(held.get(`${run.type} ${c}`), capOf(run.type));
    }
}

/** The Tier 3 runs at the reader, to its end, in the order of their codes, each type once: its values, null where too_long, a hole none. */
function readTier3(r: Reader): { readonly tier3: HeldValue[]; readonly runs: WriteShape['tier3'] } {
    const tier3: HeldValue[] = [];
    const runs: Array<WriteShape['tier3'][number]> = [];
    while (r.left > 0) {
        const code = r.byte();
        const type = CODE_TIER3.get(code);
        if (type === undefined) refuse('unknown_run_type', `run code ${code}`);
        const last = runs[runs.length - 1];
        if (last !== undefined && TIER3_CODE[last.type] >= code) refuse('runs_out_of_order', `run ${code} after run ${TIER3_CODE[last.type]}`);
        const first = r.varint();
        const count = r.varint();
        if (first < 1 || count < 1 || first + count - 1 > MAX_COUNTER) refuse('bad_counter', `counters ${first} to ${first + count - 1}`);
        for (let i = 0; i < count; i++) {
            const value = r.slot(capOf(type), `${type} ${first + i}`);
            if (value !== undefined) tier3.push({ type, counter: first + i, value });
        }
        runs.push({ type, first, last: first + count - 1 });
    }
    return { tier3, runs };
}

// ---------------------------------------------------------------- a family's values (kind 2)

/** A family's Tier 3 values as its part's stream: a run of each type its masked text shows, every counter a slot. None where it shows none. */
export function encodeValuesPart(tier3: readonly HeldValue[], shape: WriteShape): Uint8Array {
    checkShape(shape);
    const w = new Writer();
    writeTier3(w, tier3, shape);
    return w.done();
}

export function decodeValuesPart(stream: Uint8Array): { readonly tier3: HeldValue[]; readonly runs: WriteShape['tier3'] } {
    const r = new Reader(stream);
    const read = readTier3(r);
    if (read.runs.length === 0) refuse('bad_length', 'a values part holds a run at the least');
    r.end('a values part');
    return read;
}

// ---------------------------------------------------------------- a family's forms (kind 5)

type Entry = { readonly id: string; readonly type: Tier12Type; readonly stands: number };

/**
 * A family's forms part as its stream, the count of its pieces written in place once it is cut: its rooms first, an id of 8 zeros and slots
 * of none, then each tag an entry -- its id, type and standings, that many slots of its surfaces, the held first; a page's, that many
 * occurrences, each its surface's place, detected type and mark, and the identities its writing stands in the place of, that many at most.
 */
export function encodeFormsPart(part: FormsPart, shape: WriteShape): Uint8Array {
    checkShape(shape);
    const entries = new Map<string, Entry>(shape.names.map((n) => [n.id, n]));
    const surfaces = new Map<string, Array<Uint8Array | Marked | null>>();
    const seen = new Map<string, Set<string>>();
    for (const f of part.forms ?? []) {
        hexId(f.id, 'a form');
        const entry = entries.get(f.id);
        if (entry === undefined) refuse('bad_shape', `a form of ${f.id}, a tag the masked text does not show`);
        const known = seen.get(f.id) ?? new Set<string>();
        if (f.form !== null) {
            if (known.has(f.form as string)) refuse('duplicate_form', `a form of ${f.id} twice`);
            known.add(f.form as string);
        }
        seen.set(f.id, known);
        const list = surfaces.get(f.id) ?? [];
        const held = heldBytes(f.form, `a form of ${f.id}`, capOf(entry.type));
        list.push(f.short === undefined ? held : marked(f.short, held, entry.type, shape.page, `a form of ${f.id}`));
        if (list.length > entry.stands) refuse('bad_shape', `${list.length} surfaces of ${f.id}, which stands ${entry.stands} times`);
        surfaces.set(f.id, list);
    }
    const occurrences = new Map<string, number[]>();
    for (const o of part.occurrences ?? []) {
        hexId(o.id, 'an occurrence');
        const of = surfaces.get(o.id)?.length ?? 0;
        if (!Number.isInteger(o.place) || o.place < 0 || o.place >= of || o.place > MOST_PLACE) refuse('bad_occurrence', `an occurrence of ${o.id} at place ${String(o.place)}, of ${of} surfaces`);
        if (typeof o.linked !== 'boolean') refuse('bad_occurrence', `an occurrence of ${o.id} with no mark of the coreference`);
        const detected = DETECTED.indexOf(o.detected);
        if (detected < 0) refuse('bad_occurrence', `an occurrence of ${o.id} detected as ${String(o.detected)}, none of the name types nor null`);
        const list = occurrences.get(o.id) ?? [];
        list.push((o.place * 4 + detected) * 2 + (o.linked ? 1 : 0));
        occurrences.set(o.id, list);
    }
    const pairs = new Map<string, string[]>();
    for (const u of part.urlWritings ?? []) {
        hexId(u.writing, 'a writing');
        hexId(u.inPlaceOf, 'an identity in its place');
        const list = pairs.get(u.writing) ?? [];
        if (list.includes(u.inPlaceOf)) refuse('duplicate_id', `the pair ${u.writing}${u.inPlaceOf} twice`);
        list.push(u.inPlaceOf);
        pairs.set(u.writing, list);
    }
    if (!shape.page && (occurrences.size > 0 || pairs.size > 0)) refuse('bad_shape', 'a derived write holds no registry');
    const rooms = (shape.rooms ?? []).map((room) => ({ id: ROOM_ID, ...room }));
    const w = new Writer();
    w.bytes([RUN_CODE.FORMS_PART, 0, shape.page ? REGISTRY : 0, ...varint(rooms.length + shape.names.length)]);
    for (const entry of [...rooms, ...shape.names]) {
        const own = surfaces.get(entry.id) ?? [];
        const codes = occurrences.get(entry.id) ?? [];
        const writings = (pairs.get(entry.id) ?? []).sort();
        if (shape.page && codes.length !== (own.length === 0 ? 0 : entry.stands)) refuse('bad_shape', `${codes.length} occurrences of ${entry.id}, which stands ${entry.stands} times`);
        if (writings.length > entry.stands) refuse('bad_shape', `${writings.length} identities in the place of ${entry.id}, which stands ${entry.stands} times`);
        w.bytes([...hexId(entry.id, 'a tag'), ENTITY_CODE.get(entry.type) as number, ...varint(entry.stands)]);
        for (let i = 0; i < entry.stands; i++) w.slot(own[i], capOf(entry.type));
        if (!shape.page) continue;
        for (let i = 0; i < entry.stands; i++) w.u16(codes[i] ?? 0);
        w.u16(writings.length);
        for (let i = 0; i < entry.stands; i++) w.bytes(i < writings.length ? hexId(writings[i], 'an identity in its place') : new Uint8Array(ID_BYTES));
    }
    for (const id of new Set([...surfaces.keys(), ...occurrences.keys(), ...pairs.keys()])) if (!entries.has(id)) refuse('bad_shape', `${id}, a tag the masked text does not show`);
    return w.done();
}

/** The count of a family's forms pieces, from its first piece: the part's code, then a count from 1. The rest is decodeFormsPart's. */
export function formsPartOf(first: Uint8Array): number {
    if (first.length < 2 || first[0] !== RUN_CODE.FORMS_PART) refuse('bad_forms_part', 'the first piece of a family dictionary opens with the count of its forms pieces');
    const count = first[1] as number;
    if (count < 1) refuse('bad_forms_part', `a count of ${count} forms pieces`);
    return count;
}

/**
 * A family's forms part read strictly, its stream whole: the count of its pieces `pieces`; its rooms first in their order, holding nothing,
 * then its entries in the order of their ids; each of a schema's type, standing once at least; a slot's held surfaces first, each once, then
 * none; a page's occurrences of held surfaces, its whole or none, codes of no occurrence zero; its pairs in order, zeros after them.
 */
export function decodeFormsPart(stream: Uint8Array, pieces: number): FormsPart & { readonly shape: WriteShape } {
    const r = new Reader(stream);
    if (r.byte() !== RUN_CODE.FORMS_PART) refuse('bad_forms_part', 'a forms part opens with its code');
    if (r.byte() !== pieces) refuse('bad_forms_part', `the first piece counts another number of forms pieces than the ${pieces} given`);
    const flags = r.byte();
    if ((flags & ~REGISTRY) !== 0) refuse('bad_forms_part', `flags ${flags}`);
    const page = (flags & REGISTRY) !== 0;
    const count = r.varint();
    const forms: HeldForm[] = [];
    const occurrences: Occurrence[] = [];
    const urlWritings: UrlWriting[] = [];
    const names: Entry[] = [];
    const rooms: Room[] = [];
    for (let e = 0; e < count; e++) {
        const id = Buffer.from(r.take(ID_BYTES)).toString('hex');
        const room = id === ROOM_ID;
        const last = names[names.length - 1];
        if (last !== undefined && id <= last.id) refuse(id === last.id ? 'duplicate_id' : 'ids_out_of_order', `the entry ${id} after ${last.id}`);
        const typeCode = r.byte();
        const type = CODE_ENTITY.get(typeCode);
        if (type === undefined) refuse('unknown_entity_type', `entity type ${typeCode}`);
        const stands = r.varint();
        if (stands < 1) refuse('bad_shape', `${id} stands no time`);
        if (room) {
            const prior = rooms[rooms.length - 1];
            if (prior !== undefined && byRoom(prior, { type, stands }) > 0) refuse('ids_out_of_order', `a room of ${type} standing ${stands} after one of ${prior.type} standing ${prior.stands}`);
            rooms.push({ type, stands });
        } else names.push({ id, type, stands });
        const held: Array<string | null> = [];
        const known = new Set<string>();
        const name = page && (NAME_TYPES as readonly string[]).includes(type);
        for (let i = 0; i < stands; i++) {
            const short: number[] = [];
            const surface = r.slot(capOf(type), `a form of ${id}`, name ? short : undefined);
            if (surface === undefined) continue;
            if (room) refuse('bad_slot', 'a room holds no surface');
            if (held.length < i) refuse('bad_slot', `a form of ${id} after a slot of none`);
            if (surface !== null) {
                if (known.has(surface)) refuse('duplicate_form', `a form of ${id} twice`);
                known.add(surface);
            }
            held.push(surface);
            forms.push(short.length > 0 ? { id, form: surface, short } : { id, form: surface });
        }
        if (!page) continue;
        for (let i = 0; i < stands; i++) {
            const code = r.u16();
            if (held.length === 0) {
                if (code !== 0) refuse('bad_occurrence', `an occurrence of ${id}, which holds no surface`);
                continue;
            }
            const place = code >> 3;
            if (place >= held.length) refuse('bad_occurrence', `an occurrence of ${id} at place ${place}, of ${held.length} surfaces`);
            occurrences.push({ id, place, linked: (code & 1) === 1, detected: DETECTED[(code >> 1) & 3] as NameType | null });
        }
        const writings = r.u16();
        if (writings > stands) refuse('bad_shape', `${writings} identities in the place of ${id}, which stands ${stands} times`);
        if (room && writings > 0) refuse('bad_shape', 'a room holds no pair');
        let before = '';
        for (let i = 0; i < stands; i++) {
            const bytes = r.take(ID_BYTES);
            if (i >= writings) {
                if (bytes.some((b) => b !== 0)) refuse('nonzero_padding', `the pairs of ${id} past their count`);
                continue;
            }
            const inPlaceOf = Buffer.from(bytes).toString('hex');
            if (inPlaceOf <= before) refuse(inPlaceOf === before ? 'duplicate_id' : 'ids_out_of_order', `the pair ${id}${inPlaceOf} after ${id}${before}`);
            before = inPlaceOf;
            urlWritings.push({ writing: id, inPlaceOf });
        }
    }
    r.end('a forms part');
    return {
        forms, ...(occurrences.length > 0 ? { occurrences } : {}), ...(urlWritings.length > 0 ? { urlWritings } : {}),
        shape: { names, ...(rooms.length > 0 ? { rooms } : {}), tier3: [], page },
    };
}

// ---------------------------------------------------------------- pieces

/** A part's stream cut in pieces of at most `capContent` bytes, in order, each full but the last. */
export function cut(stream: Uint8Array, capContent: number): Uint8Array[] {
    const pieces: Uint8Array[] = [];
    for (let at = 0; at < stream.length; at += capContent) pieces.push(stream.slice(at, at + capContent));
    return pieces;
}

/** The pieces of a part joined back into its stream, in order. */
export function joined(pieces: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of pieces) {
        out.set(p, at);
        at += p.length;
    }
    return out;
}
