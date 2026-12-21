// The signing keys: fetched, cached, rotated, and never guessed. One of the two files allowed to import an OIDC library,
// with oidcVerifier.ts (`oidc-only-behind-the-server-barrier` in .dependency-cruiser.cjs): no provider-specific detail can
// hide elsewhere. A FAILED FETCH IS A REFUSAL: a key set that cannot be fetched or parsed is `key_set_unavailable` for every
// verification, and no branch accepts a token without a signature check. A CACHED SET IS NEVER USED PAST ITS FRESHNESS
// BOUND: no provider announces a key's retirement, so `keySetFreshSeconds` is the only bound on how long a RETIRED key still
// verifies here, and past it a failed refresh refuses rather than falling back on the set it had; a clock that steps
// BACKWARDS counts as stale. AN UNKNOWN KEY ID REFETCHES ONCE, THEN REFUSES, so a rotation recovers without a restart, and
// the cooldown keeps a random `kid` from buying an outbound request per token. IT IS NEVER ANSWERED WITH ANOTHER KEY, not
// even the only one in the set: that fallback is a key selection the attacker writes. The (key id, algorithm) pairs come
// from the CONFIGURED algorithms and the published keys alone: a token's header can name a pair, never create one.

import { importJWK, type JWK } from 'jose';
import { TokenRejected } from './errors.ts';
import { readBounded } from './providerHttps.ts';
import { keyTypeMatches, type SigningAlgorithm } from './signingAlgorithms.ts';

/**
 * A verification key. `CryptoKey` is a global class here rather than a type, so the
 * instance type has to be taken off it.
 */
export type VerificationKey = InstanceType<typeof CryptoKey>;

/**
 * Fetches the key-set document and returns it parsed. Any failure throws; this type has no way to report "could not fetch"
 * as a value, by design. Injected so that the suites drive rotation, staleness and failure with a clock and a transport they
 * own, instead of a network and a sleep.
 */
export type JwksTransport = (jwksUri: string) => Promise<unknown>;

export type KeySetOptions = {
    readonly jwksUri: string;
    readonly algorithms: readonly SigningAlgorithm[];
    readonly freshForSeconds: number;
    readonly refetchCooldownSeconds: number;
    readonly transport: JwksTransport;
    /** Epoch milliseconds. Injected; see JwksTransport. */
    readonly now: () => number;
};

export type KeySet = {
    /** The key for this pair, or a refusal. Never another key. */
    keyFor(keyId: string, algorithm: SigningAlgorithm): Promise<VerificationKey>;
    /** Successful fetches so far. The rotation and cooldown suites assert on it. */
    fetchCount(): number;
};

/** kid → algorithm → key. A missing entry is a refusal, never a fallback. */
type KeyIndex = Map<string, Map<SigningAlgorithm, VerificationKey>>;

type Snapshot = { readonly keys: KeyIndex; readonly fetchedAt: number };

/** Members that only ever appear on a PRIVATE key, or on a symmetric secret. */
const PRIVATE_KEY_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k'];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Turn a key-set document into the (key id, algorithm) pairs this verifier will accept. A key that cannot be used is skipped:
 * skipping only ever makes the accepted set smaller. A DUPLICATED key id refuses the whole document — any choice between two keys
 * under one id would be the attacker's, and dropping just that id would read as "some users cannot sign in", not one log line.
 */
export async function parseKeySet(
    document: unknown,
    algorithms: readonly SigningAlgorithm[],
): Promise<KeyIndex> {
    if (!isRecord(document) || !Array.isArray(document.keys)) {
        throw new TokenRejected('key_set_unavailable');
    }

    const keys: KeyIndex = new Map();
    const seen = new Set<string>();

    for (const entry of document.keys) {
        if (!isRecord(entry)) continue;

        const kid = entry.kid;
        if (typeof kid !== 'string' || kid.length === 0) continue;
        if (seen.has(kid)) throw new TokenRejected('key_set_unavailable');
        seen.add(kid);

        // A published private key or shared secret is a provider catastrophe, not key
        // material to verify with.
        if (PRIVATE_KEY_MEMBERS.some((member) => entry[member] !== undefined)) continue;

        // `use: "enc"` is an encryption key; `key_ops` without "verify" says the same
        // thing in the other vocabulary. Either one means the provider did not publish
        // this key for signatures.
        if (entry.use !== undefined && entry.use !== 'sig') continue;
        if (Array.isArray(entry.key_ops) && !entry.key_ops.includes('verify')) continue;

        const forThisKey = new Map<SigningAlgorithm, VerificationKey>();
        for (const algorithm of algorithms) {
            // A key that names its own algorithm is bound to it. The configuration and
            // the provider have to agree before a pair exists at all.
            if (entry.alg !== undefined && entry.alg !== algorithm) continue;
            if (!keyTypeMatches(algorithm, entry.kty, entry.crv)) continue;
            let imported: Awaited<ReturnType<typeof importJWK>>;
            try {
                imported = await importJWK(entry as JWK, algorithm);
            } catch {
                continue;
            }
            // An "oct" JWK imports to raw bytes. Unreachable, because kty is checked
            // above, and kept because a symmetric secret must never become a
            // verification key however it arrived.
            if (imported instanceof Uint8Array) continue;
            forThisKey.set(algorithm, imported);
        }
        if (forThisKey.size > 0) keys.set(kid, forThisKey);
    }

    // A document that yields nothing usable is unavailability, not success. Returning an
    // empty set would leave the verifier refusing every token with "unknown key", which
    // reads like a token problem and is a provider problem.
    if (keys.size === 0) throw new TokenRejected('key_set_unavailable');
    return keys;
}

export function createKeySet(options: KeySetOptions): KeySet {
    const { jwksUri, algorithms, freshForSeconds, refetchCooldownSeconds, transport, now } = options;

    let cached: Snapshot | null = null;
    let lastAttemptAt: number | null = null;
    let inFlight: Promise<Snapshot> | null = null;
    let fetches = 0;

    /** A cache older than the bound — or newer than it should be — is not usable. */
    function fresh(): Snapshot | null {
        if (cached === null) return null;
        const age = now() - cached.fetchedAt;
        if (age < 0 || age > freshForSeconds * 1000) return null;
        return cached;
    }

    /**
     * One fetch at a time: otherwise a burst of requests against a cold cache sends one fetch per request, all racing to install
     * a snapshot. The slot is cleared however the attempt settles: cleared on success alone, it would hand the FIRST failure to
     * every later refresh, and a provider blip would become an outage with no way back but a restart.
     */
    function refresh(): Promise<Snapshot> {
        if (inFlight !== null) return inFlight;
        lastAttemptAt = now();
        const attempt = (async (): Promise<Snapshot> => {
            try {
                const document = await transport(jwksUri);
                const keys = await parseKeySet(document, algorithms);
                fetches += 1;
                const snapshot: Snapshot = { keys, fetchedAt: now() };
                cached = snapshot;
                return snapshot;
            } catch (error: unknown) {
                // Whatever the transport or the parse threw becomes one refusal. The
                // caller must not be able to tell a timeout from a malformed document,
                // and neither one may be recovered into an acceptance.
                throw error instanceof TokenRejected ? error : new TokenRejected('key_set_unavailable');
            }
        })();
        inFlight = attempt;
        // `then(clear, clear)` settles fulfilled either way, so this handler never
        // becomes an unhandled rejection of its own. The rejection callers see is the
        // one on `attempt`, which is what they awaited.
        const clear = (): void => { if (inFlight === attempt) inFlight = null; };
        attempt.then(clear, clear);
        return attempt;
    }

    return {
        fetchCount: () => fetches,

        async keyFor(keyId: string, algorithm: SigningAlgorithm): Promise<VerificationKey> {
            let snapshot = fresh();
            let justFetched = false;
            if (snapshot === null) {
                snapshot = await refresh();
                justFetched = true;
            }

            const hit = snapshot.keys.get(keyId)?.get(algorithm);
            if (hit !== undefined) return hit;

            // Rotation: the provider published a key this cache has not seen. One
            // refetch, and only if the cooldown has elapsed since the last ATTEMPT —
            // counting attempts, not successes, so a provider that is down is not
            // hammered either.
            const cooldownElapsed = lastAttemptAt === null
                || now() - lastAttemptAt >= refetchCooldownSeconds * 1000;
            if (!justFetched && cooldownElapsed) {
                const refreshed = await refresh();
                const second = refreshed.keys.get(keyId)?.get(algorithm);
                if (second !== undefined) return second;
            }

            throw new TokenRejected('unknown_signing_key');
        },
    };
}

export type HttpsJwksTransportOptions = {
    readonly timeoutMs?: number;
    readonly maxBytes?: number;
    /** Injected so the transport's own refusals are testable without a network. */
    readonly fetchImpl?: typeof fetch;
};

/**
 * The production transport: one https GET, bounded in time and in bytes. `redirect: 'error'` is load-bearing: a redirect from
 * the key-set endpoint is an instruction to fetch the root of trust from somewhere else — another host, or plain http — and
 * following it would make the pinned URI advisory.
 */
export function createHttpsJwksTransport(options: HttpsJwksTransportOptions = {}): JwksTransport {
    const timeoutMs = options.timeoutMs ?? 3000;
    const maxBytes = options.maxBytes ?? 64 * 1024;
    const get = options.fetchImpl ?? fetch;

    return async function fetchKeySet(jwksUri: string): Promise<unknown> {
        if (new URL(jwksUri).protocol !== 'https:') {
            throw new Error('the key-set URI must be https');
        }
        const response = await get(jwksUri, {
            method: 'GET',
            redirect: 'error',
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) {
            throw new Error(`the key-set endpoint answered ${response.status}`);
        }
        const body = response.body;
        if (body === null) throw new Error('the key-set response had no body');

        // Read with a ceiling, the one every call to the provider takes (providerHttps.ts).
        return JSON.parse((await readBounded(body, maxBytes)).toString('utf8')) as unknown;
    };
}
