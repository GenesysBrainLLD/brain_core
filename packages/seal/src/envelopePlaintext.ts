// The plaintext of a gbenv/1 envelope (docs/architecture/formats/client.md, "The envelope"): the content's length in 4 bytes, big-endian, the
// content, then zeros to its class, the least power of two that holds the content. The ciphertext the core relays is as long as the
// class alone, whatever bytes the content holds within it. One writer for the clients' sealer, one reader for the masker's opener, and
// the class a sealed route's bound holds (gbenv.ts, envelopeBytesOf). No import: the clients' WebCrypto build reads it too.

/** The bytes of the content's length, before it. */
export const ENVELOPE_LENGTH_BYTES = 4;

/** The most bytes a content holds: its length is written in 4 bytes. */
const MOST_CONTENT_BYTES = 2 ** 32 - 1;

/** A content's class: the least power of two that holds its bytes, 1 at the least. */
export function envelopeClass(bytes: number): number {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > MOST_CONTENT_BYTES) throw new RangeError(`a content is 0 to ${MOST_CONTENT_BYTES} bytes`);
    let size = 1;
    while (size < bytes) size *= 2;
    return size;
}

/** What a client seals: the content's length, the content, zeros to its class. */
export function envelopePlaintext(content: Uint8Array): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(ENVELOPE_LENGTH_BYTES + envelopeClass(content.length));
    new DataView(out.buffer).setUint32(0, content.length);
    out.set(content, ENVELOPE_LENGTH_BYTES);
    return out;
}

/**
 * The content an opened plaintext holds, or null: one shorter than its length's bytes, whose length runs past it, whose room is not the
 * least class that holds its content, or whose bytes past the content are not zeros. Every byte of the room is read, whatever the length.
 */
export function envelopeContentOf(plaintext: Uint8Array): Uint8Array | null {
    if (plaintext.length < ENVELOPE_LENGTH_BYTES) return null;
    const length = new DataView(plaintext.buffer, plaintext.byteOffset, ENVELOPE_LENGTH_BYTES).getUint32(0);
    const room = plaintext.length - ENVELOPE_LENGTH_BYTES;
    if (length > room || envelopeClass(length) !== room) return null;
    const end = ENVELOPE_LENGTH_BYTES + length;
    let stray = 0;
    // A byte past the content is kept, one before it masked away: (end - 1 - i) >> 31 is all ones from the content's end on, 0 before it.
    for (let i = ENVELOPE_LENGTH_BYTES; i < plaintext.length; i++) stray |= (plaintext[i] as number) & ((end - 1 - i) >> 31);
    return stray === 0 ? plaintext.slice(ENVELOPE_LENGTH_BYTES, end) : null;
}
