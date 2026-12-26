// The vector every double of the embeddings' model gives a text -- the seam's (transport.ts) and those of OpenAI's API --, alone in its
// module: a double that runs where the repository is not takes it with nothing of the product's beside it.

import { createHash } from 'node:crypto';

/**
 * The vector the double gives a text, `width` components in (-1, 1) drawn from the SHA-256 of its UTF-16 code
 * units: the same for the same text, and another for another -- two texts apart only by an unpaired surrogate
 * included, which UTF-8 would read as one -- so a test can tell which text a vector was embedded from.
 */
export function vectorOf(text: string, width: number): number[] {
    let state = createHash('sha256').update(Buffer.from(text, 'utf16le')).digest().readUInt32LE(0) || 1;
    return Array.from({ length: width }, () => {
        state ^= state << 13; state >>>= 0;
        state ^= state >>> 17;
        state ^= state << 5; state >>>= 0;
        return 2 * (state / 2 ** 32) - 1;
    });
}
