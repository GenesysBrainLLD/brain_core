// The commitment to a client's key, what the client puts in the `nonce` when it opens the provider's flow: the server's reader is
// packages/seal/src/commitment.ts, and the bytes hashed are the one copy both take.

import { COMMITMENT_PREFIX, NONCE_SALT_BYTES, commitmentBytes } from '../../seal/src/formats.ts';
import { fromBase64url, sha256, toBase64url } from './encoding.ts';

/** A new salt, 16 random bytes in canonical base64url, as the exchange's `nonceSalt` carries it. */
export function newNonceSalt(): string {
    return toBase64url(globalThis.crypto.getRandomValues(new Uint8Array(NONCE_SALT_BYTES)));
}

/** The `nonce` that commits to the key of thumbprint `jkt` under `nonceSalt`, the base64url of 16 bytes. */
export async function nonceCommitment(jkt: string, nonceSalt: string): Promise<string> {
    const salt = fromBase64url(nonceSalt);
    if (salt === null || salt.length !== NONCE_SALT_BYTES) throw new TypeError(`a nonce's salt is the base64url of ${NONCE_SALT_BYTES} bytes`);
    return `${COMMITMENT_PREFIX}${toBase64url(await sha256(commitmentBytes(jkt, salt)))}`;
}
