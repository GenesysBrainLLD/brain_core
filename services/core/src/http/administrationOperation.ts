// The operation an administration creation names: an app's creation, a key's issue, rotation or adoption. The key is the client's
// Idempotency-Key, read and digested as the ingest's is -- the one grammar and the one digest, services/core/src/http/ingestOperation.ts
// --, scoped to the actor that presents it: the subject its administrator's session vouches for. The row the operation creates holds the
// key's digest and the request's fingerprint, under a unique index on the actor and the digest (core.apps, apps_operation_uq;
// core.api_keys, api_keys_operation_uq): asked again with its key and the same request, the route answers what the first time created --
// a key without its secret, which only the first answer showed --; with its key and another request, 422 idempotency_key_reused.
// THE FINGERPRINT is the SHA-256 of what shapes the operation, in a fixed order, the request's own values and never what the server chose
// for it -- a key's end left to the default is no end of the request's --, and never what changes from one asking to the next: the
// proofs, whose `iat` moves, are not in it, and the client's key they prove is, by its thumbprint. Unlike the ingest's, no secret keys
// it: what it covers is metadata the administrator wrote, which the row holds in clear beside it.

import { createHash } from 'node:crypto';

export { idempotencyKeyDigest, readIdempotencyKey, type IdempotencyKeyReading } from './ingestOperation.ts';

/** A value of a request a fingerprint covers: text, a whole number, a list of text, or none. */
export type FingerprintMember = string | number | readonly string[] | null;

/** The fingerprint of an operation's request: the SHA-256, in lowercase hex, of the operation's name and its members in their order. */
export function operationFingerprint(operationId: string, members: readonly FingerprintMember[]): string {
    return createHash('sha256').update(JSON.stringify([operationId, ...members]), 'utf8').digest('hex');
}
