// A bearer secret: what the server mints, shows once, and keeps only as its hash.
// THE GENERATOR, which draws each, an authorization code among them (services/core/src/http/oauthRoutes.ts), writes 32 bytes of
// node:crypto's randomBytes in base64url, unpadded, 43 characters, and not in hex: 64 characters of hex have a digest's shape, and stored in
// clear by mistake would pass the CHECK of a hash's column, `^[a-f0-9]{64}$`.
// THE DERIVATION is the SHA-256 of the whole secret as it is presented, its string in UTF-8, in lowercase hex, never of the bytes it decodes
// to: one secret has one accepted spelling. A session's and a key's column take its type, which it and presentedDigest alone return, so that a
// secret in clear, or a digest computed elsewhere, does not typecheck. Not a slow hash: 256 bits from a CSPRNG have no dictionary to search.
// The digest is computed in the process and sent in the secret's place, so that no statement, nor a log of them, holds the bearer. A lookup
// by digest promises no time equal for every input: where its comparison stops tells of the digest, never of the bearer.

import { createHash, randomBytes } from 'node:crypto';

/** How many bytes of the CSPRNG one secret holds. */
export const BEARER_SECRET_BYTES = 32;

/** The characters a minted secret is written in: base64url, unpadded, of BEARER_SECRET_BYTES. */
export const BEARER_SECRET_LENGTH = Math.ceil((BEARER_SECRET_BYTES * 8) / 6);

declare const derived: unique symbol;

/**
 * The SHA-256 of a bearer secret as it was presented, in lowercase hex: what a hash column holds. Only
 * bearerSecretHash returns one; the brand is a type and nothing at run time.
 */
export type BearerSecretHash = string & { readonly [derived]: true };

/** A new secret: BEARER_SECRET_BYTES from the CSPRNG, in base64url with no padding. Shown once, never stored. */
export function mintBearerSecret(): string {
    return randomBytes(BEARER_SECRET_BYTES).toString('base64url');
}

/** The one derivation: the SHA-256 of `presented`, its UTF-8 encoding, in lowercase hex. */
export function bearerSecretHash(presented: string): BearerSecretHash {
    return createHash('sha256').update(presented, 'utf8').digest('hex') as BearerSecretHash;
}

/** What a digest a peer presents in place of a bearer is: the derivation's form, 64 lowercase hex. */
const DIGEST = /^[a-f0-9]{64}$/;

/**
 * A bearer's digest as the masker presents it to the edge's admission, in place of the bearer it never forwards, or null for a text of
 * another form: the one constructor of a digest the core did not compute itself. On that interface, which the masker's identity alone
 * reaches, a digest is worth its bearer; a digest presented as a bearer on a public route is of no bearer's shape, and refused there.
 */
export function presentedDigest(text: unknown): BearerSecretHash | null {
    return typeof text === 'string' && DIGEST.test(text) ? text as BearerSecretHash : null;
}
