// The opening of a gbenv/1 envelope with the masker's ingress key: ECDH on P-256 with the
// ephemeral key its header carries, the Concat KDF of RFC 7518 section 4.6 with no parties named, AES-256-GCM with the protected
// segment's ASCII as associated data, so that a header the core rewrote -- its consent, its scope, its `rpk` -- fails the tag and
// the masker never reads a word under it; then the content its padded plaintext holds (packages/seal, envelopeContentOf). On
// node:crypto: the masker reaches no package, and jose holds the two to one reading (tools/custody/envelopeInterop.test.ts). A
// failure of any step is one answer, null: what the caller refuses with says nothing of which. The shared secret, the content key
// and the plaintext are zeroed once used; the content handed back is the caller's. Nothing here logs.

import { createDecipheriv, diffieHellman, type KeyObject } from 'node:crypto';
import { ecPublicKey } from '../../../../packages/anchor/src/index.ts';
import type { EnvelopeRead } from '../../../../packages/seal/src/index.ts';
import { concatKdf, envelopeContentOf } from '../../../../packages/seal/src/index.ts';

const TAG_BYTES = 16;

/** An envelope's content, or null when no key of this private half opens it under this header, or its plaintext is no padded content. */
export function openEnvelopeContent(read: Extract<EnvelopeRead, { readonly ok: true }>, privateKey: KeyObject): Uint8Array | null {
    // The reader held epk to the anchor's one grammar of a P-256 point on the curve; read here for its key.
    const ephemeral = ecPublicKey(read.header.epk);
    if (ephemeral === null) return null;
    let shared: Uint8Array | null = null;
    let key: Uint8Array | null = null;
    let plaintext: Uint8Array | null = null;
    try {
        shared = new Uint8Array(diffieHellman({ privateKey, publicKey: ephemeral.key }));
        key = concatKdf(shared);
        const decipher = createDecipheriv('aes-256-gcm', key, read.iv, { authTagLength: TAG_BYTES });
        decipher.setAAD(new TextEncoder().encode(read.protectedSegment));
        decipher.setAuthTag(read.tag);
        plaintext = new Uint8Array(Buffer.concat([decipher.update(read.ciphertext), decipher.final()]));
        return envelopeContentOf(plaintext);
    } catch {
        return null;
    } finally {
        shared?.fill(0);
        key?.fill(0);
        plaintext?.fill(0);
    }
}
