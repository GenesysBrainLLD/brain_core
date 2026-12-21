// What the codec's suite and its vectors are made of: the fixed keys and contexts, sources of fixed nonces, docs/architecture/formats/codec.md's widths
// and layout written out byte by byte -- a slot, a Tier 3 run, a forms part's head, an entry, a page's occurrences and pairs --,
// and a sealer of any content under a kind's associated data. The encoder never writes a malformed content, so the blobs the
// strict parser must refuse are built here and sealed with a valid tag: the refusal they meet is the parser's, never the AEAD's.

import { sealContent, type ObjectKind, type Piece, type Random, type Scope } from '../gbc1.ts';

export function hex(text: string): Uint8Array {
    if (!/^([0-9a-f]{2})*$/.test(text)) throw new Error(`raw: not lowercase hex, ${text}`);
    return Uint8Array.from(Buffer.from(text, 'hex'));
}

export function toHex(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('hex');
}

/** The epoch key of the vectors: the bytes 0x00 to 0x1f, a key of no Space. */
export const TEST_EPOCH_KEY = hex('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f');
/** Another Space's or another epoch's key, the bytes 0x20 to 0x3f. */
export const OTHER_EPOCH_KEY = hex('202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f');

/** The n-th nonce of a series: the byte `first` and the seven after it, then n in four bytes, big-endian. */
export function nonceOf(first: number, n: number): Uint8Array {
    const out = new Uint8Array(12);
    for (let i = 0; i < 8; i++) out[i] = first + i;
    new DataView(out.buffer).setUint32(8, n);
    return out;
}

/** The n-th nonce of the vectors: a0 a1 ... a7, then n in four bytes, big-endian. */
export const nonce = (n: number): Uint8Array => nonceOf(0xa0, n);

/** A source that hands out the nonces given, in order, each once, and refuses a draw past them or of another size. */
export function fixedNonces(nonces: readonly Uint8Array[]): Random & { readonly drawn: () => number } {
    let next = 0;
    const draw = (bytes: number): Uint8Array => {
        if (bytes !== 12) throw new Error(`raw: a draw of ${bytes} bytes`);
        if (next >= nonces.length) throw new Error('raw: no nonce left');
        return nonces[next++] as Uint8Array;
    };
    return Object.assign(draw, { drawn: () => next });
}

export const SCOPE = { workspace: 'prj_vectors', space: 'space_0123456789abcdef01234567' } as const;
export const ENTITY = { ...SCOPE, entity: 'c3178abc5bb4c827' } as const;
export const FAMILY = { ...SCOPE, family: '0123456789abcdef0123456789abcdef', namespace: '8f3a1c0d9e7b6a52' } as const;

/** docs/architecture/formats/codec.md's widths, written out: each family's cap, a surface's and a Tier 3 value's slot, then a canonical's. */
export const WIDTH = Object.freeze({
    PERSON: 64, ORGANIZATION: 128, LOCATION: 64, EMAIL: 256, PHONE: 128, IDENTIFIER: 128, DOMAIN: 256, AMOUNT: 64, ADDRESS: 128, DOB: 64,
    canonical: 1024,
});
/** docs/architecture/formats/codec.md's bytes: an entity's type; a run's code, a family's forms part's among them. */
export const TYPE_CODE = Object.freeze({ PERSON: 1, ORGANIZATION: 2, LOCATION: 3, EMAIL: 4, PHONE: 5, IDENTIFIER: 6, DOMAIN: 7 });
export const RUN = Object.freeze({ AMOUNT: 0x01, ADDRESS: 0x02, DOB: 0x03, FORMS: 0x10 });
/** An occurrence's detected type, from 0 none. */
export const DETECTED = Object.freeze({ none: 0, PERSON: 1, ORGANIZATION: 2, LOCATION: 3 });

/** A varint as docs/architecture/formats/codec.md writes one: an unsigned LEB128, 7 bits a byte, the low group first, minimal. */
export function leb(n: number): number[] {
    const out: number[] = [];
    let rest = n;
    for (;;) {
        const low = rest % 128;
        rest = Math.floor(rest / 128);
        if (rest === 0) return [...out, low];
        out.push(low + 128);
    }
}

/** A slot of `width` bytes as the encoder writes one: its mark -- the value's length, 0 none, 0xffff too_long, or `mark` when given -- and its bytes. */
export function slot(value: string | null | undefined, width: number, mark?: number): number[] {
    const bytes = typeof value === 'string' ? [...Buffer.from(value, 'utf8')] : [];
    const head = mark ?? (value === null ? 0xffff : bytes.length);
    return [head >> 8, head & 0xff, ...bytes, ...new Array<number>(Math.max(0, width - bytes.length)).fill(0)];
}

/** The bytes of a Tier 3 run: its code, its first counter, its count, each value's slot at `width` (null too_long, undefined a hole). */
export function run(code: number, first: number, values: readonly (string | null | undefined)[], width: number): number[] {
    return [code, ...leb(first), ...leb(values.length), ...values.flatMap((v) => slot(v, width))];
}

/** A family's forms part's head: its code, the count of the dictionary's pieces that are forms, its flags (1 a page's), its entries' count. */
export function formsHead(pieces: number, flags: number, entries: number): number[] {
    return [RUN.FORMS, pieces, flags, ...leb(entries)];
}

/** An entry of a forms part: its id, its type's byte, how often it stands, a slot at `width` a surface given (undefined none, null too_long). */
export function entry(id: string, type: number, stands: number, surfaces: readonly (string | null | undefined)[], width: number): number[] {
    return [...hex(id), type, ...leb(stands), ...surfaces.flatMap((s) => slot(s, width))];
}

/** An occurrence's two bytes: its surface's place, the type its reading detected, its mark of the coreference. */
export function occurrence(place: number, detected: number, linked: boolean): number[] {
    const code = (place * 4 + detected) * 2 + (linked ? 1 : 0);
    return [code >> 8, code & 0xff];
}

/** An entry's pairs: their count in two bytes, `count` when given, then each id, and zeros to `stands` ids. */
export function pairs(ids: readonly string[], stands: number, count = ids.length): number[] {
    return [count >> 8, count & 0xff, ...ids.flatMap((id) => [...hex(id)]), ...new Array<number>(Math.max(0, stands - ids.length) * 8).fill(0)];
}

/** Any content, sealed under the associated data of `kind`, `context` and `piece`, with the nonce given: a valid tag. */
export function sealWith(epochKey: Uint8Array, epoch: number, kind: ObjectKind, context: Scope, content: Uint8Array | readonly number[], nonceBytes: Uint8Array, piece?: Piece): Uint8Array {
    return sealContent(epochKey, epoch, kind, context, Uint8Array.from(content), () => nonceBytes, piece);
}
