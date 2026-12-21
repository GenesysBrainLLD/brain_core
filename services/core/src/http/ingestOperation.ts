// The operation a POST names: the client's Idempotency-Key, scoped to the actor that presents it -- the subject its session vouches
// for, or an API key's lineage --, and the fingerprint of the request, which says whether a request naming the operation again is the
// same. A client answered 503 at its deadline, or whose 202 was lost, asks again with its key: the same request answers the job of the
// first time and enqueues nothing, another request under the key is 422. THE KEY is a lowercase UUIDv4, bare or as a structured field's
// string (RFC 8941), the grammar the surface declares (packages/masker-wire, IDEMPOTENCY_KEY), one copy; none, an empty one or two,
// which Node joins, is 400 before any statement. A job's row keeps the key's SHA-256, never the key, and F, the masker's HMAC under
// K_idem of the key, the scope, the operation and the request in clear: the core, holding neither K_idem nor the clear text, compares F
// and confirms no guess of a content, and a retry sealed again has the same F.

import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { IDEMPOTENCY_KEY } from '../../../../packages/surface/src/index.ts';

/** Why a request names no operation: each a 400, before any statement. */
export type IdempotencyKeyRefusal = 'idempotency_key_required' | 'malformed_idempotency_key';

export type IdempotencyKeyReading =
    | { readonly ok: true; readonly key: string }
    | { readonly ok: false; readonly reason: IdempotencyKeyRefusal };

/** The Idempotency-Key a request presents, or why it presents none the route takes. */
export function readIdempotencyKey(headers: IncomingHttpHeaders): IdempotencyKeyReading {
    const value = headers['idempotency-key'];
    if (value === undefined || value === '') return { ok: false, reason: 'idempotency_key_required' };
    const match = typeof value === 'string' ? IDEMPOTENCY_KEY.exec(value) : null;
    if (match === null) return { ok: false, reason: 'malformed_idempotency_key' };
    return { ok: true, key: match[1] ?? match[2] };
}

/** The key's digest, as a job's row records it and as the envelope's `idk` is compared with: its SHA-256, 64 lowercase hex. */
export function idempotencyKeyDigest(key: string): string {
    return createHash('sha256').update(key, 'utf8').digest('hex');
}
