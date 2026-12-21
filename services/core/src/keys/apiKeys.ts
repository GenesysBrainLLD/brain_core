// An API key as a request presents it: `gbk_` and the secret, an `Authorization: Bearer` as a session's is, the second credential, an
// app's, which an agent holds where a person holds a session (its table
// core.api_keys, its reads services/core/src/repositories/apiKeys.ts). The secret is the session's, 32 bytes of the platform's CSPRNG in
// base64url, and only the SHA-256 of the whole bearer is stored (services/core/src/bearer/bearerSecret.ts): a secret of 256 bits has no
// dictionary to search, and a slow hash would be a cost every request pays for nothing. The prefix holds no entropy: it is for a secret
// scanner and a person reading a log, and the shape is checked before any statement, so nothing else presented is ever looked up. A key
// holds only with its proof, GB-Request-Proof (services/core/src/http/requestProof.ts): the statement reads the key by the bearer's
// digest alone, and the row's client key is compared with the proof's thumbprint in memory (keyRefused), so that no client's thumbprint
// is a statement's parameter. The instant is the caller's clock, as a session's is, so that an end is decided on the millisecond.

import { BEARER_PREFIXES, type HostApproval } from '../../../../packages/masker-wire/src/index.ts';
import { BEARER_SECRET_LENGTH, bearerSecretHash, mintBearerSecret, type BearerSecretHash } from '../bearer/bearerSecret.ts';
import type { API_KEY_OPERATIONS } from '../schema/index.ts';

/** What a key may be given to do: the data plane's operations alone (api_keys_operations_chk). */
export type ApiKeyOperation = typeof API_KEY_OPERATIONS[number];

/** A level of the clear text: a caller may ask for it, or it is forbidden. */
export type ClearPolicy = 'on_request' | 'forbidden';

/**
 * A key that holds, as the statement that read it found it: its scope is its row's -- the project, the Spaces, the
 * operations --, never a header's. The clear holds the app's level and the key's, and an mcp_client app's host approval; the
 * project's are its exit switches, which the same statement reads beside the key (repositories/exitSwitches.ts).
 */
export type ApiKey = {
    readonly keyId: string;
    readonly projectId: string;
    readonly appId: string;
    /** The first key of its chain of rotations and adoptions: the actor its jobs record. */
    readonly lineageId: string;
    /** The administrator who issued it and holds it; never the actor of what the key does. */
    readonly heldBy: string;
    /** The write cone: where it writes, and reads its own rows. */
    readonly spaceIds: readonly string[];
    /** The read cone: where it also reads what others published, and that reading's own level of the clear. */
    readonly readSpaceIds: readonly string[];
    readonly readClear: ClearPolicy;
    readonly operations: readonly ApiKeyOperation[];
    /** The app's level and the key's; `host`, an mcp_client app's approval of its host for the clear, none for an agent's. */
    readonly clear: { readonly app: ClearPolicy; readonly key: ClearPolicy; readonly host: HostApproval | null };
    readonly expiresAt: Date;
    /** Its app's requests a minute over all its keys, where its administrator set them (http/credentialLimits.ts, takeApp); none, its own limits alone. */
    readonly requestsPerMinute: number | null;
};

/** What a key's bearer starts with: `gbk_`, then the secret. Like a session's `gbs_`, it holds no entropy. */
export const API_KEY_BEARER_PREFIX = BEARER_PREFIXES.apiKey;

/** The shape of a key's bearer: the prefix and 43 characters of the base64url alphabet. Anything else is no key's, refused unread. */
const API_KEY_BEARER = new RegExp(`^${API_KEY_BEARER_PREFIX}[A-Za-z0-9_-]{${BEARER_SECRET_LENGTH}}$`);

/** The thumbprint of a client's key, RFC 7638's with SHA-256 in base64url: 43 characters (the anchor's `thumbprint` computes one). */
export const CLIENT_KEY_THUMBPRINT = /^[A-Za-z0-9_-]{43}$/;

/** Whether `presented` has the shape of a key's bearer, the only one a statement is sent for. */
export function isApiKeyBearer(presented: string): boolean {
    return typeof presented === 'string' && API_KEY_BEARER.test(presented);
}

/** A new key's bearer: `gbk_` and BEARER_SECRET_BYTES from the CSPRNG. Shown once, at the issuance; never stored. */
export function mintApiKeyBearer(): string {
    return `${API_KEY_BEARER_PREFIX}${mintBearerSecret()}`;
}

/**
 * A key's bearer as a request presents it: its digest, never the bearer, the one part a statement is sent; the thumbprint of
 * the client's key the request's proof names, compared with the row's in memory; and the instant the key must be live at, in
 * epoch milliseconds.
 */
export type ApiKeyProof = { readonly tokenHash: BearerSecretHash; readonly thumbprint: string; readonly at: number };

/**
 * The presented bearer and the proof's thumbprint as the key's read takes them, or null when the request presents no
 * key that could hold: a bearer of another shape, or no proof verified -- a thumbprint not of a thumbprint's shape is
 * none. Nothing is sent for null: the route answers it as a key that is not live.
 */
export function proveApiKey(presented: string, thumbprint: string | null, at: number): ApiKeyProof | null {
    if (!isApiKeyBearer(presented) || thumbprint === null || !CLIENT_KEY_THUMBPRINT.test(thumbprint)) return null;
    if (!Number.isSafeInteger(at) || at < 0) throw new TypeError(`a key's instant is epoch milliseconds: ${String(at)}`);
    return Object.freeze({ tokenHash: bearerSecretHash(presented), thumbprint, at });
}

/**
 * Whether a key whose end is `endsAtMicros`, epoch microseconds as Postgres keeps it, is still open at `at`, epoch milliseconds: its end
 * after the instant, strictly, as the request's statement compares expires_at with it (repositories/apiKeys.ts, keyLiveAt). The commit's
 * form of it, the instant read once the commit holds its locks; in microseconds, so that no rounding of the end decides it.
 */
export function keyOpenAt(endsAtMicros: number, at: number): boolean {
    return endsAtMicros > at * 1000;
}
