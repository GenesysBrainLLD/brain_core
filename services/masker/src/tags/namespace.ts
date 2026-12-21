// The Tier 3 namespace of gbtag/1: 64 random bits the masker mints for each write of a family, written in its counted
// tags, `[AMOUNT_<ns>_<n>]`, and in the AAD of that write's dictionary.
//
// WHY RANDOM. Every input that could derive it is the client's: a prefix of the memory id collides when the client
// chooses two ids alike, the whole id names two families when one id is in two Spaces (the key of memories is project,
// Space and id), and an HMAC of project, Space, id and idempotency key would give the same namespace again to a key
// reused after the job's retention, so that a kept row would read the new dictionary's value in silence. Nothing needs
// it deterministic: a retry is not masked again, idempotency answers it with the first job. A reingestion has a new
// namespace, and two Spaces two; uniqueness per project is the core's unique index, where a collision refuses the
// statement (5.4e-14 for a new family in a project of a million).

import { Buffer } from 'node:buffer';

/** The bytes of a namespace: 64 bits, written as 16 lowercase hex. */
export const NAMESPACE_BYTES = 8;

/** A new namespace, from `random` (node:crypto's randomBytes in production; a fixed source in a suite). */
export function mintNamespace(random: (bytes: number) => Uint8Array): string {
    const bytes = random(NAMESPACE_BYTES);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength !== NAMESPACE_BYTES) {
        throw new RangeError(`a namespace takes exactly ${NAMESPACE_BYTES} random bytes`);
    }
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('hex');
}
