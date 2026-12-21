// The core's limits of traffic, a token bucket a credential and a class of operation each, in memory, in this replica, keyed by what the
// request presents (limitedAs): its bearer's digest (bearerSecret.ts) and the thumbprint of the client's key its proof verified with. A
// proof verifies in memory, so a request past its limit costs no statement and no round trip; a bearer that names no credential spends a
// bucket of its own, and one taken without its client's key nothing of the credential's. A sealed ingest's class is taken after the
// statement that reads its key, before any call to the masker (sealedIngestRoute.ts). Past its limit a request is 429 rate_limited, with
// Retry-After. A credential's classes are per replica, full at its start, the values provisional; an app's rate holds across the replicas
// by the front's routing (appLimit), and a replica knows nothing of what an app spent before its first request, which the front sends once
// it is up: an app's bucket it has not seen holds what refilled since then, one request at least (unseenTokens), so that a restart gives no
// burst anew. The edge limits by address; the masker's internal plane, here by nothing. At most LIMIT_BUCKETS_MAX buckets are kept, the one
// used least lately dropped, which can only let a request through. The time is the caller's clock.

import { bearerSecretHash } from '../bearer/bearerSecret.ts';

/** The classes of operation a credential is limited by, each its own bucket. */
export const LIMIT_CLASSES = ['job_state', 'credential', 'project_creation', 'space_creation', 'end_user_creation', 'end_user_deletion', 'conversation_creation',
    'conversation_deletion', 'person_request', 'sealed_ingest', 'search', 'answer', 'feed'] as const;
export type LimitClass = typeof LIMIT_CLASSES[number];

/** A bucket: how many requests at once, and how many a second it refills by. */
export type Limit = { readonly burst: number; readonly perSecond: number };

/**
 * A credential's limits in one replica, provisional: a job's state polled every 2 s by an agent following several jobs; a credential's
 * asked seldom; a creation an administrator's rare act and a mint of the masker's, 5 projects and 10 Spaces a minute; a sealed ingest a
 * call to the masker each, its NER the costliest work a request asks for: a burst of 30, a document's pages at once, one a second after.
 */
export const CREDENTIAL_LIMITS: Readonly<Record<LimitClass, Limit>> = Object.freeze({
    job_state: Object.freeze({ burst: 60, perSecond: 10 }),
    credential: Object.freeze({ burst: 20, perSecond: 2 }),
    project_creation: Object.freeze({ burst: 5, perSecond: 5 / 60 }),
    space_creation: Object.freeze({ burst: 10, perSecond: 10 / 60 }),
    // An end user is minted once for each user an app serves, as that user arrives: a burst of 30, as an app's first users come, and one a second after.
    end_user_creation: Object.freeze({ burst: 30, perSecond: 1 }),
    // And deleted once, as that user leaves: the mint's rate, so that an app that loses as many as it gains is never held back.
    end_user_deletion: Object.freeze({ burst: 30, perSecond: 1 }),
    // A conversation is begun by a person or an agent at each new topic, as an end user's first use: the same burst of 30 and one a second.
    conversation_creation: Object.freeze({ burst: 30, perSecond: 1 }),
    // And a conversation or a turn of it deleted as seldom, by its author or an administrator: the creation's rate.
    conversation_deletion: Object.freeze({ burst: 30, perSecond: 1 }),
    // A person asks her erasure or a veto seldom, a member with her session or an app with its key for its end users: a burst of 10, and one every 6 s after.
    person_request: Object.freeze({ burst: 10, perSecond: 10 / 60 }),
    sealed_ingest: Object.freeze({ burst: 30, perSecond: 1 }),
    // A search is a call to the masker and one to the vectors' model each: a burst of 30, as an agent's steps come, and two a second after.
    search: Object.freeze({ burst: 30, perSecond: 2 }),
    // An answer or its reason, beside its search's: its completions, the masker's, each calling the chat model, ten an agent at most.
    // A burst of 10 and one every 5 s after, provisional, the final benchmark's.
    answer: Object.freeze({ burst: 10, perSecond: 1 / 5 }),
    // A follower's poll, its own bucket so that polls never spend the search's, which the records and read tools need: a burst of 60, a catch-up
    // of 26 pages within it, and one a second after, half the head's pause (feedRoute.ts, FEED_HEAD_PAUSE_MS).
    feed: Object.freeze({ burst: 60, perSecond: 1 }),
});

/** The most buckets one replica keeps. */
export const LIMIT_BUCKETS_MAX = 100_000;

/** The most an app's bucket lets through at once: the edge's rule for an app's, its requests a minute up to a subject's burst, 30 (masker's edge/limits.ts, perSubject). */
export const APP_BURST_MOST = 30;

/**
 * An app's bucket at its requests a minute, which its administrator sets: a burst of as many, up to APP_BURST_MOST, refilled at that rate; held in the process its
 * project's requests are sent to (deploy/kubernetes/front.cfg), across the fleet, a process's start giving no burst anew (unseenTokens), a project moved to one up
 * finding a full bucket, its burst twice in a window at most; the current credential's route, which names no project, at its key's process, each key's apart.
 */
export const appLimit = (requestsPerMinute: number): Limit => Object.freeze({ burst: Math.max(1, Math.min(requestsPerMinute, APP_BURST_MOST)), perSecond: requestsPerMinute / 60 });

export type Taken = { readonly ok: true } | { readonly ok: false; readonly retryAfterSeconds: number };

/**
 * The credential a request is limited as: the digest of the bearer it presents, and, for an API key, the thumbprint of the
 * client's key its request proof verified with -- a key is its bearer and that key together. Never the bearer itself.
 */
export function limitedAs(bearer: string, thumbprint: string | null): string {
    const digest = bearerSecretHash(bearer);
    return thumbprint === null ? digest : `${digest}:${thumbprint}`;
}

/** A bucket as a limiter keeps it: its tokens, and the instant they were counted at, epoch milliseconds. */
export type Bucket = { readonly tokens: number; readonly at: number };

/** The tokens a bucket holds at `at`: its own, refilled since they were counted, `limit.burst` at most; a full bucket for none kept. */
export function tokensAt(found: Bucket | undefined, limit: Limit, at: number): number {
    return found === undefined ? limit.burst : Math.min(limit.burst, found.tokens + Math.max(0, at - found.at) * limit.perSecond / 1000);
}

/**
 * The tokens at `at` of a bucket a replica has not seen: what refilled since `since`, the instant before which it knows nothing of what the
 * bucket spent -- the first request the replica served --, one request at least, `limit.burst` at most, full one window (burst over
 * rate) after it.
 */
export function unseenTokens(limit: Limit, at: number, since: number): number {
    return Math.max(1, Math.min(limit.burst, (at - since) * limit.perSecond / 1000));
}

/** The whole seconds until a bucket of `tokens` holds one again: a 429's Retry-After. */
export function secondsUntilOne(tokens: number, limit: Limit): number {
    return Math.max(1, Math.ceil((1 - tokens) / limit.perSecond));
}

export type CredentialLimiter = {
    /** One request of `credential`, as limitedAs names it, in the class `limitClass`: through, or how long to wait. */
    take(credential: string, limitClass: LimitClass): Taken;
    /** One request of a key of `appId`, at the app's requests a minute (appLimit), once a statement read the key -- a feed's poll answered early reads none --: through where it sets none. */
    takeApp(appId: string, requestsPerMinute: number | null): Taken;
};

export type CredentialLimiterOptions = {
    /** Epoch milliseconds. */
    readonly now: () => number;
    /** Epoch milliseconds: when the replica began to serve, before which it knows nothing of what an app spent (unseenTokens); its first request's unless given. */
    readonly startedAt?: number;
    readonly limits?: Readonly<Record<LimitClass, Limit>>;
    readonly bucketsMax?: number;
};

export function createCredentialLimiter(options: CredentialLimiterOptions): CredentialLimiter {
    const limits = options.limits ?? CREDENTIAL_LIMITS;
    const bucketsMax = options.bucketsMax ?? LIMIT_BUCKETS_MAX;
    for (const [limitClass, limit] of Object.entries(limits)) {
        if (!(limit.burst >= 1 && limit.perSecond > 0 && Number.isFinite(limit.burst) && Number.isFinite(limit.perSecond))) {
            throw new RangeError(`a limit holds one request at least and refills: ${limitClass}`);
        }
    }
    if (!Number.isSafeInteger(bucketsMax) || bucketsMax < 1) throw new RangeError(`the buckets kept are one at least: ${bucketsMax}`);
    if (options.startedAt !== undefined && !Number.isFinite(options.startedAt)) throw new RangeError(`a replica's start is an instant: ${options.startedAt}`);
    let since = options.startedAt ?? null;
    // Insertion order is use order: a bucket used is moved to the end, so the first is the one used least lately.
    const buckets = new Map<string, { tokens: number; at: number }>();
    // A bucket not seen: a class's full, an app's what refilled since the replica began to serve, its first request.
    const taken = (key: string, limit: Limit, unseen: (at: number, from: number) => number): Taken => {
        const at = options.now();
        since ??= at;
        const found = buckets.get(key);
        const tokens = found === undefined ? unseen(at, since) : tokensAt(found, limit, at);
        buckets.delete(key);
        if (tokens >= 1) {
            buckets.set(key, { tokens: tokens - 1, at });
            if (buckets.size > bucketsMax) buckets.delete(buckets.keys().next().value as string);
            return { ok: true };
        }
        buckets.set(key, { tokens, at });
        return { ok: false, retryAfterSeconds: secondsUntilOne(tokens, limit) };
    };
    return Object.freeze({
        take: (credential: string, limitClass: LimitClass): Taken => taken(`${limitClass}:${credential}`, limits[limitClass], () => limits[limitClass].burst),
        // An app's key parts from every class's at its first part, `app`, no class's name; a rate moved is the bucket's from then on, no burst anew.
        takeApp: (appId: string, requestsPerMinute: number | null): Taken => {
            if (requestsPerMinute === null) return { ok: true };
            const limit = appLimit(requestsPerMinute);
            return taken(`app:${appId}`, limit, (at, from) => unseenTokens(limit, at, from));
        },
    });
}
