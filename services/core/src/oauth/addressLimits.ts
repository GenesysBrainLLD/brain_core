// The authorization endpoint's limit per address: every request of it makes the core fetch a document of the client's choosing,
// unauthenticated, so the requests of one address are limited before the fetch, in memory, in this replica, by the credentials'
// token bucket (services/core/src/http/credentialLimits.ts, the one copy of its arithmetic); past its limit, 429 rate_limited with
// Retry-After.
//
// FAILING CLOSED, where the credentials' limiter forgets: a table of AUTHORIZE_ADDRESSES_MAX addresses at most, and a new address
// past it takes the place of the one used least lately only when that one's bucket is full again -- a bucket that remembers
// nothing --, and is refused otherwise. A flood of addresses that fills the table is refused, never lets a request through by
// making the table forget one that is still limited. The values are provisional, the final benchmark's: a person authorizes a host
// seldom, and a host that retries does so a few times a minute.

import { secondsUntilOne, tokensAt, type Bucket, type Limit, type Taken } from '../http/credentialLimits.ts';

/** An address's bucket at the authorization endpoint: 10 at once, and 10 a minute after. Provisional. */
export const AUTHORIZE_LIMIT: Limit = Object.freeze({ burst: 10, perSecond: 10 / 60 });

/** The most addresses one replica keeps. Provisional. */
export const AUTHORIZE_ADDRESSES_MAX = 10_000;

/** The seconds a request refused for a full table is asked to wait: a full bucket's refill of one token. */
const FULL_TABLE_RETRY_SECONDS = Math.ceil(1 / AUTHORIZE_LIMIT.perSecond);

export type AddressLimiter = {
    /** One request of `address`: through, or how long to wait. */
    take(address: string): Taken;
};

export type AddressLimiterOptions = {
    /** Epoch milliseconds. */
    readonly now: () => number;
    readonly limit?: Limit;
    readonly addressesMax?: number;
};

export function createAddressLimiter(options: AddressLimiterOptions): AddressLimiter {
    const limit = options.limit ?? AUTHORIZE_LIMIT;
    const addressesMax = options.addressesMax ?? AUTHORIZE_ADDRESSES_MAX;
    if (!(limit.burst >= 1 && limit.perSecond > 0 && Number.isFinite(limit.burst) && Number.isFinite(limit.perSecond))) throw new RangeError('a limit holds one request at least and refills');
    if (!Number.isSafeInteger(addressesMax) || addressesMax < 1) throw new RangeError(`the addresses kept are one at least: ${addressesMax}`);
    // Insertion order is use order: a bucket used is moved to the end, so the first is the one used least lately.
    const buckets = new Map<string, Bucket>();
    return Object.freeze({
        take(address: string): Taken {
            const at = options.now();
            const found = buckets.get(address);
            if (found === undefined && buckets.size >= addressesMax) {
                const [oldest, bucket] = buckets.entries().next().value as [string, Bucket];
                if (tokensAt(bucket, limit, at) < limit.burst) return { ok: false, retryAfterSeconds: FULL_TABLE_RETRY_SECONDS };
                buckets.delete(oldest);
            }
            const tokens = tokensAt(found, limit, at);
            buckets.delete(address);
            if (tokens >= 1) {
                buckets.set(address, { tokens: tokens - 1, at });
                return { ok: true };
            }
            buckets.set(address, { tokens, at });
            return { ok: false, retryAfterSeconds: secondsUntilOne(tokens, limit) };
        },
    });
}
