// A follower's cursor: sealed by the core's one seal, as the OAuth state cookie is (sealedBytes.ts), under a key
// derived for each cursor by HKDF-SHA256 from a random salt and the core's ticket key, so that no cursor shares a key with another or with a
// ticket's MAC. The ticket key before a routine rotation opens one too, kept as long as a cursor sealed under it may be read (feedRoute.ts). It
// holds the ticket its reader's read reached, when its reader last missed nothing, whether that read reached the head, the identity classes'
// generation it read, a digest of the project, its incarnation, the namespace and the filters, one of the poll that sealed it as it came, and a
// tag of each Space with the regime it was read in: numbers and digests, never a filter's text. A cursor altered, of another form or of no key
// the core holds, opens as none.

import { Buffer } from 'node:buffer';
import { createHash, hkdfSync, randomBytes } from 'node:crypto';
import { decodeBase64url } from '../../../../packages/anchor/src/index.ts';
import type { TicketKey } from './admissionTicket.ts';
import { SEAL_IV_BYTES, SEAL_TAG_BYTES, openBytes, sealBytes } from './sealedBytes.ts';

/** The cursor's form, its first segment and its AEAD's associated data: no other ciphertext of the key reads as a cursor. */
export const CURSOR_FORM = 'gbfc1';
/** The derivation's label, so that the tickets' key and a cursor's are two keys. */
const LABEL = 'gb/1/feed-cursor';
/** The salt's 16 random bytes, HKDF's for each cursor's key: two cursors share a key at 2^-128, among 2^32 at some 2^-65. The IV, 12, and the tag, 16, are the seal's. */
const SALT_BYTES = 16;
/** The form's associated data, its name: what the seal authenticates beside each cursor. */
const ASSOCIATED = Buffer.from(CURSOR_FORM, 'ascii');
/**
 * What a cursor was read for, and each Space's tag, compared and never what they name: a digest of 16 bytes of SHA-256, one comparison a poll, another
 * view taken for it at 2^-128; a tag of 4, a poll naming 50 Spaces at most (SEARCH_MOST_SPACES), a Space added taken for one read at 2^-32 a comparison,
 * a poll's 50 against 50 at most some 2^-20, and n polls n times that: the risk over many, which a single comparison does not tell.
 */
export const DIGEST_BYTES = 16;
export const SPACE_TAG_BYTES = 4;
/** The ticket, the instant, the generation, the head's mark, the two digests; then the Spaces' tags. */
const FIXED_BYTES = 8 + 8 + 8 + 1 + DIGEST_BYTES * 2;

/** A cursor opened: what its reader's last read reached and was read for. */
export type FeedCursor = {
    /** The last ticket its read handed or examined: the next read starts past it. */
    readonly ticket: number;
    /** When its reader last missed nothing, epoch milliseconds: its last read that reached the head, or its first read. */
    readonly at: number;
    /** Whether the read that sealed it reached the head of its Spaces' changes. */
    readonly head: boolean;
    /** The identity classes' generation that read read. */
    readonly generation: number;
    readonly digest: Buffer;
    /** The poll that sealed it, as it came: its credential, its project, its Spaces and its filters, which a poll answered early must repeat. */
    readonly poll: Buffer;
    readonly spaces: readonly Buffer[];
};

const keyOf = (ticketKey: TicketKey, salt: Buffer): Buffer => Buffer.from(hkdfSync('sha256', ticketKey, salt, LABEL, 32));

/** The digest a cursor holds of `parts`, the canonical JSON of what a read was read for. */
export const digestOf = (parts: unknown): Buffer => createHash('sha256').update(JSON.stringify(parts), 'utf8').digest().subarray(0, DIGEST_BYTES);

/** A Space's tag, of its id and the regime its reader reads it in. */
export const spaceTagOf = (spaceId: string, regime: string): Buffer => createHash('sha256').update(`${spaceId}\u0000${regime}`, 'utf8').digest().subarray(0, SPACE_TAG_BYTES);

/** A cursor sealed under `ticketKey`: a new salt and IV for each, its form, then the salt, the IV, the ciphertext and the tag in one base64url segment. */
export function sealCursor(ticketKey: TicketKey, cursor: FeedCursor): string {
    const plain = Buffer.alloc(FIXED_BYTES + SPACE_TAG_BYTES * cursor.spaces.length);
    plain.writeBigUInt64BE(BigInt(cursor.ticket), 0);
    plain.writeBigUInt64BE(BigInt(cursor.at), 8);
    plain.writeBigUInt64BE(BigInt(cursor.generation), 16);
    plain.writeUInt8(cursor.head ? 1 : 0, 24);
    cursor.digest.copy(plain, 25);
    cursor.poll.copy(plain, 25 + DIGEST_BYTES);
    for (const [i, tag] of cursor.spaces.entries()) tag.copy(plain, FIXED_BYTES + SPACE_TAG_BYTES * i);
    const salt = randomBytes(SALT_BYTES);
    const { iv, ciphertext, tag } = sealBytes(keyOf(ticketKey, salt), ASSOCIATED, plain);
    return `${CURSOR_FORM}.${Buffer.concat([salt, iv, ciphertext, tag]).toString('base64url')}`;
}

/** The cursor `text` seals, opened by the first of `keys` that opens it: none where it is not a cursor any of them sealed whole. */
export function openCursor(keys: readonly TicketKey[], text: string): FeedCursor | null {
    const [form, body, ...rest] = text.split('.');
    if (form !== CURSOR_FORM || rest.length > 0) return null;
    const decoded = decodeBase64url(body);
    if (decoded === null) return null;
    const bytes = Buffer.from(decoded);
    const salt = bytes.subarray(0, SALT_BYTES);
    const sealed = {
        iv: bytes.subarray(SALT_BYTES, SALT_BYTES + SEAL_IV_BYTES), ciphertext: bytes.subarray(SALT_BYTES + SEAL_IV_BYTES, bytes.length - SEAL_TAG_BYTES),
        tag: bytes.subarray(bytes.length - SEAL_TAG_BYTES),
    };
    for (const key of keys) {
        const plain = openBytes(keyOf(key, salt), ASSOCIATED, sealed);
        if (plain === null) continue;
        const spaces = Array.from({ length: (plain.length - FIXED_BYTES) / SPACE_TAG_BYTES }, (_, i) => plain.subarray(FIXED_BYTES + SPACE_TAG_BYTES * i, FIXED_BYTES + SPACE_TAG_BYTES * (i + 1)));
        return {
            ticket: Number(plain.readBigUInt64BE(0)), at: Number(plain.readBigUInt64BE(8)), generation: Number(plain.readBigUInt64BE(16)), head: plain.readUInt8(24) === 1,
            digest: plain.subarray(25, 25 + DIGEST_BYTES), poll: plain.subarray(25 + DIGEST_BYTES, 25 + DIGEST_BYTES * 2), spaces,
        };
    }
    return null;
}
