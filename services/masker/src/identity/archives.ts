// The identity step's archives as the core keeps them, which the core finds a row of and never reads: every row found by an HMAC
// under K_judge, a key of the workspace's root -- a prompt's key, of the runtime's fingerprint, the
// instruction and the user text whole, a proposal's with its page's nodes in their order, so that a guessed prompt cannot be tried
// against it --, and everything else sealed under K_archive, another: a score, its pair and its provenance, a node's keys, a page's
// proposed pairs, a generation's state. AES-256-GCM, the row's workspace, kind and key in the associated data, so that no row is opened as
// another's; its content padded to the least power of two that holds it up to a general bound, 64 KiB, past it to a multiple of the bound:
// its length says the class of its size alone, never which name, pairs or score it holds. No row holds a text. A row is sealed in pieces,
// its JSON's, their encryption's and its base64url's, so that a caller paces it between two. And, under K_archive too, the canonical of a
// name whose last Space is purged, its row found by its identity's id and one length whatever the canonical (calls/erasure.ts, erasureKeep).

import { createCipheriv, createDecipheriv, createHmac } from 'node:crypto';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { CANONICAL_BYTES, decodeValue, encodeValue } from '../codec/content.ts';
import type { Random } from '../codec/gbc1.ts';
import type { TagKeys } from '../tags/keys.ts';

/** What a sealed row holds: the kind is in its associated data, so that a row opens only as what it was sealed as. */
export type ArchiveKind = 'judgment' | 'proposal' | 'node' | 'state' | 'canonical';

const VERSION = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/** The least a row's content is padded to. */
const PAD_LEAST = 64;
/** The bound under which a row's content is padded to a power of two, past which to a multiple of it: general, no corpus's longest row. */
export const ARCHIVE_PAD_BOUND = 65_536;

/** The bytes a content of `n` bytes is padded to: the least power of two that holds it, `PAD_LEAST` at least; past the bound, its multiple. */
export function paddedBytes(n: number): number {
    if (n > ARCHIVE_PAD_BOUND) return Math.ceil(n / ARCHIVE_PAD_BOUND) * ARCHIVE_PAD_BOUND;
    let bytes = PAD_LEAST;
    while (bytes < n) bytes *= 2;
    return bytes;
}

/** A length-prefixed part, so that no two lists of parts give one message. */
const part = (text: string): Buffer => {
    const bytes = Buffer.from(text, 'utf8');
    return Buffer.concat([Buffer.from(`${bytes.byteLength}:`, 'ascii'), bytes]);
};

/** The HMAC under K_judge of `parts`, 64 lowercase hex: a row's key, a node's, an equality key's. */
export function judgeMac(keys: TagKeys, ...parts: readonly string[]): string {
    const mac = createHmac('sha256', keys.judge);
    mac.update(part('gbjudge/1'));
    for (const p of parts) mac.update(part(p));
    return mac.digest('hex');
}

/** A sealed row's content would not open: another kind, another workspace, another key, or bytes changed. */
export class ArchiveUnopenable extends Error {
    constructor() {
        super('an archive row did not open');
        this.name = 'ArchiveUnopenable';
    }
}

const aad = (workspace: string, kind: ArchiveKind, key: string): Buffer => Buffer.concat([part('gbarchive/1'), part(workspace), part(kind), part(key)]);

/** The items of an array a row's JSON writes between two pauses of its seal: an array of more is written this many at a time. */
export const SEAL_PACE_ITEMS = 4_096;

/** The bytes of a row its base64url writes between two pauses: a multiple of 3, so that the pieces' texts join into the whole's. */
export const SEAL_PACE_BYTES = 3 << 16;

/** Whether JSON.stringify writes `value` member by member: an array, or an object of Object's prototype or none, with no toJSON. */
const isContainer = (value: unknown): value is object => typeof value === 'object' && value !== null
    && typeof (value as { readonly toJSON?: unknown }).toJSON !== 'function'
    && (Array.isArray(value) || [Object.prototype, null].includes(Object.getPrototypeOf(value)));

/** Whether `value`'s JSON is written in pieces: an array of more than SEAL_PACE_ITEMS items, or a plain object one of whose members is. */
const isCut = (value: unknown): boolean => isContainer(value) && (Array.isArray(value) ? value.length > SEAL_PACE_ITEMS : Object.values(value).some(isCut));

/**
 * `value`'s JSON as JSON.stringify writes it, pushed onto `out`: an array cut SEAL_PACE_ITEMS items at a time, a pause after each piece,
 * a plain object holding one member by member, anything else whole. A member JSON.stringify writes as nothing is left out, as it leaves it.
 */
function* written(value: unknown, out: string[]): Generator<void, void, undefined> {
    if (!isCut(value)) {
        out.push(JSON.stringify(value));
    } else if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += SEAL_PACE_ITEMS) {
            out.push(i === 0 ? '[' : ',', JSON.stringify(value.slice(i, i + SEAL_PACE_ITEMS)).slice(1, -1));
            yield;
        }
        out.push(']');
    } else {
        let lead = '{';
        for (const [name, member] of Object.entries(value as object)) {
            if (isCut(member)) {
                out.push(lead, `${JSON.stringify(name)}:`);
                yield* written(member, out);
            } else {
                const whole: string | undefined = JSON.stringify(member);
                if (whole === undefined) continue;
                out.push(lead, `${JSON.stringify(name)}:${whole}`);
            }
            lead = ',';
        }
        out.push(lead === '{' ? '{}' : '}');
    }
}

/**
 * A row's seal, a pause after each piece of its work: each piece of its JSON as `written` cuts it; each of them encrypted, its length's
 * four bytes heading the first and the padding closing the last; each SEAL_PACE_BYTES of the row in base64url. Paced or not, one row.
 */
function* sealing(keys: TagKeys, random: Random, workspace: string, kind: ArchiveKind, key: string, content: unknown): Generator<void, string, undefined> {
    const texts: string[] = [];
    const pieces: Buffer[] = [];
    const piece = () => {
        pieces.push(Buffer.from(texts.join(''), 'utf8'));
        texts.length = 0;
    };
    for (const _ of written(content, texts)) {
        piece();
        yield;
    }
    piece();
    yield;
    const length = pieces.reduce((bytes, p) => bytes + p.byteLength, 0);
    const padded = paddedBytes(4 + length);
    const nonce = Buffer.from(random(NONCE_BYTES));
    const row = Buffer.allocUnsafe(1 + NONCE_BYTES + padded + TAG_BYTES);
    row[0] = VERSION;
    nonce.copy(row, 1);
    const cipher = createCipheriv('aes-256-gcm', keys.archive, nonce);
    cipher.setAAD(aad(workspace, kind, key));
    const head = Buffer.alloc(4);
    head.writeUInt32BE(length, 0);
    let at = 1 + NONCE_BYTES;
    at += cipher.update(head).copy(row, at);
    for (const p of pieces) {
        at += cipher.update(p).copy(row, at);
        yield;
    }
    at += cipher.update(Buffer.alloc(padded - 4 - length)).copy(row, at);
    at += cipher.final().copy(row, at);
    cipher.getAuthTag().copy(row, at);
    const text: string[] = [];
    for (let from = 0; from < row.byteLength; from += SEAL_PACE_BYTES) {
        text.push(encodeBase64url(row.subarray(from, from + SEAL_PACE_BYTES)));
        yield;
    }
    return text.join('');
}

/** `content` sealed as a row of `kind` keyed `key` in `workspace`, in base64url. */
export function sealArchive(keys: TagKeys, random: Random, workspace: string, kind: ArchiveKind, key: string, content: unknown): string {
    const steps = sealing(keys, random, workspace, kind, key, content);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
}

/** sealArchive's row, `pace` awaited after each piece of its seal: a generation's state holds millions of bytes to write, encrypt and encode. */
export async function sealArchivePaced(keys: TagKeys, random: Random, workspace: string, kind: ArchiveKind, key: string, content: unknown, pace: () => Promise<void>): Promise<string> {
    const steps = sealing(keys, random, workspace, kind, key, content);
    let step = steps.next();
    while (!step.done) {
        await pace();
        step = steps.next();
    }
    return step.value;
}

/** The content of a row sealed by sealArchive, or ArchiveUnopenable. */
export function openArchive(keys: TagKeys, workspace: string, kind: ArchiveKind, key: string, blob: string): unknown {
    const bytes = decodeBase64url(blob);
    if (bytes === null || bytes.byteLength < 1 + NONCE_BYTES + PAD_LEAST + TAG_BYTES || bytes[0] !== VERSION) throw new ArchiveUnopenable();
    try {
        const decipher = createDecipheriv('aes-256-gcm', keys.archive, bytes.subarray(1, 1 + NONCE_BYTES));
        decipher.setAAD(aad(workspace, kind, key));
        decipher.setAuthTag(bytes.subarray(bytes.byteLength - TAG_BYTES));
        const plain = Buffer.concat([decipher.update(bytes.subarray(1 + NONCE_BYTES, bytes.byteLength - TAG_BYTES)), decipher.final()]);
        const length = plain.readUInt32BE(0);
        if (4 + length > plain.byteLength) throw new ArchiveUnopenable();
        return JSON.parse(plain.subarray(4, 4 + length).toString('utf8'));
    } catch {
        throw new ArchiveUnopenable();
    }
}

/**
 * A name's canonical sealed for the identity `id`, as the core keeps it once no Space holds it: its slot of CANONICAL_BYTES, the filler after
 * it, so that every row is as long and none says the class of its name's size.
 */
export function sealCanonical(keys: TagKeys, random: Random, workspace: string, id: string, canonical: string): string {
    return sealArchive(keys, random, workspace, 'canonical', id, encodeBase64url(encodeValue(canonical, CANONICAL_BYTES, 'canonical')));
}

/** The canonical of the row sealCanonical sealed for the identity `id`, or ArchiveUnopenable. */
export function openCanonical(keys: TagKeys, workspace: string, id: string, sealed: string): string {
    return decodeValue(decodeBase64url(openArchive(keys, workspace, 'canonical', id, sealed))!, CANONICAL_BYTES, 'canonical');
}
