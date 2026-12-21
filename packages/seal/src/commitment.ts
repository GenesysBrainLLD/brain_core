// The commitment to a client's key in the `nonce` of the OIDC authentication: the client opens
// the provider's flow with `gbk1.` and the base64url of the SHA-256 of `gb/1/nonce`, the key's RFC 7638 thumbprint and a
// salt of 16 random bytes, each length-prefixed in the form the repository's other derivations write (its length in bytes
// in decimal, a colon, its bytes: services/masker/src/tags/identity.ts). The provider copies the `nonce` into the ID
// token it signs, and the exchange recomputes the commitment from the key and the salt the client presents: whoever saw
// the token cannot bind a key of its own to it, and cannot lower it to no key at all.
//
// The bytes are written in formats.ts, which imports nothing but the families' caps, so the client's package hashes the same
// text on WebCrypto (packages/client); what hashes them on the server, and what the exchange answers of it, is here, on node:crypto.

import { createHash } from 'node:crypto';
import { decodeBase64url, encodeBase64url } from '../../anchor/src/gbkey.ts';
import { commitmentBytes, COMMITMENT_PREFIX } from './formats.ts';

export { COMMITMENT_PREFIX, NONCE_SALT_BYTES, commitmentBytes } from './formats.ts';

/** The commitment of a key's thumbprint and a salt's bytes, as a `nonce` carries it. */
export function nonceCommitment(jkt: string, salt: Uint8Array): string {
    return `${COMMITMENT_PREFIX}${encodeBase64url(createHash('sha256').update(commitmentBytes(jkt, salt)).digest())}`;
}

/** Whether a `nonce` is a commitment at all: the prefix and the base64url of 32 bytes, in its one spelling. */
export function isNonceCommitment(nonce: unknown): nonce is string {
    return typeof nonce === 'string' && nonce.startsWith(COMMITMENT_PREFIX) && decodeBase64url(nonce.slice(COMMITMENT_PREFIX.length), 32) !== null;
}

/** What the exchange answers of a token's `nonce`, for the key and the salt it presents. */
export type CommitmentRefusal = 'exchange_key_required' | 'exchange_key_unbound';

/**
 * Null when the verified `nonce` commits to this key and salt. A token that commits to no key -- no `nonce`, or one that is no
 * commitment, a machine flow's or another client's -- is exchange_key_required, the exchange being the bound profile's alone; one
 * that commits to another key, or to this one under another salt, exchange_key_unbound: the commitment names a key, not this one.
 */
export function commitmentRefusal(nonce: string | undefined, jkt: string, salt: Uint8Array): CommitmentRefusal | null {
    if (!isNonceCommitment(nonce)) return 'exchange_key_required';
    return nonce === nonceCommitment(jkt, salt) ? null : 'exchange_key_unbound';
}
