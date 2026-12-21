// The edge's limits: token buckets on the injected clock, a request a token. Per address and in total before any
// call to the core, so that a bearer of an edge credential's form, live or not, reaches the core only within them. Once the core has named
// the caller (work.ts), per subject: a bucket for each app that holds the subject to its rate, else one for each MCP host by its client id
// and one for its REST child at the edge's own, so that no caller's rate is another's and an app's limit changed moves its bucket with no
// burst anew. An answer or its reason takes besides a bucket of its own, per subject and per host, before its question is masked: its chat
// model's calls and its searches' maskings cost far more than rows, which never take it. In memory, in this replica alone, an app's bucket
// it has not seen what refilled since the first request it admitted, one at least, so that its start gives an app no burst anew. FAILING
// CLOSED: a table refuses a key it has no room for, never lets it through, as forgetting a bucket would; a bucket refilled whole is a key's
// first, dropped when the room is needed, at most once a second, as its keys go quiet. Provisional values.

/** A bucket's measure: its capacity, the burst it lets through, and its tokens a minute. */
export type Rate = { readonly perMinute: number; readonly burst: number };

/** The edge's limits: per address, in total, per subject, and an answer's, each its rate; the tables' bounds. */
export type EdgeLimitValues = {
    readonly perAddress: Rate;
    readonly total: Rate;
    readonly perSubject: Rate;
    readonly answer: Rate;
    readonly addresses: number;
    readonly subjects: number;
};

/**
 * The edge's provisional limits: a client a second or two, a replica a hundred, and ten thousand of each kept; an answer or its reason a
 * burst of 10 and one every 5 s after, the sealed search's numbers for the same work (services/core/src/http/credentialLimits.ts, `answer`).
 */
export const EDGE_LIMITS: EdgeLimitValues = Object.freeze({
    perAddress: Object.freeze({ perMinute: 120, burst: 30 }),
    total: Object.freeze({ perMinute: 6_000, burst: 600 }),
    perSubject: Object.freeze({ perMinute: 120, burst: 30 }),
    answer: Object.freeze({ perMinute: 12, burst: 10 }),
    addresses: 10_000,
    subjects: 10_000,
});

/** What a limit decided: through, past its rate with the seconds until a token, or its table full. */
export type Limited = { readonly ok: true } | { readonly ok: false; readonly why: 'rate'; readonly retryAfterSeconds: number } | { readonly ok: false; readonly why: 'full' };

type Bucket = { tokens: number; at: number; rate: Rate };

/** A table of buckets, one a key, at most `size`, on `clock`; a key not seen full, or as `unseen` gives its tokens at `now`. */
function table(size: number, clock: () => number) {
    const buckets = new Map<string, Bucket>();
    let sweptAt = Number.NEGATIVE_INFINITY;
    const refilled = (bucket: Bucket, rate: Rate, now: number) => Math.min(rate.burst, bucket.tokens + ((now - bucket.at) * rate.perMinute) / 60_000);
    return {
        take(key: string, rate: Rate, unseen: (now: number) => number = () => rate.burst): Limited {
            const now = clock();
            let bucket = buckets.get(key);
            if (bucket === undefined) {
                if (buckets.size >= size && now - sweptAt >= 1_000) {
                    sweptAt = now;
                    // A bucket full again is a key's first: dropped, it loses nothing.
                    for (const [held, kept] of buckets) if (refilled(kept, kept.rate, now) >= kept.rate.burst) buckets.delete(held);
                }
                if (buckets.size >= size) return { ok: false, why: 'full' };
                bucket = { tokens: unseen(now), at: now, rate };
                buckets.set(key, bucket);
            }
            // A rate changed since -- an app's limit moved -- is the bucket's from now on: its tokens refilled at it, held to its burst.
            bucket.rate = rate;
            bucket.tokens = refilled(bucket, rate, now);
            bucket.at = now;
            if (bucket.tokens < 1) return { ok: false, why: 'rate', retryAfterSeconds: Math.max(1, Math.ceil(((1 - bucket.tokens) * 60) / rate.perMinute)) };
            bucket.tokens -= 1;
            return { ok: true };
        },
    };
}

export type EdgeLimits = {
    /** Before the bearer is read: the address's bucket, then the total's. */
    beforeAdmission(address: string): Limited;
    /**
     * Once the core has named the caller: the subject's, at its app's rate when the core keeps one -- a bucket for each app --, else at the
     * edge's own, an MCP host's bucket of its own by its `host`, or its subject's REST child's for none.
     */
    afterAdmission(subject: string, limit: { readonly appId: string; readonly requestsPerMinute: number } | null, host: string | null): Limited;
    /**
     * An answer or its reason, once the core has named the caller and its own bucket let it through: the answer's, of its subject and its
     * host -- an MCP host's by its client id, the REST child's for none --, whatever its app's limit.
     */
    answering(subject: string, host: string | null): Limited;
};

/** The edge's limits on `clock`, epoch milliseconds. */
export function createEdgeLimits(clock: () => number, values: EdgeLimitValues = EDGE_LIMITS): EdgeLimits {
    const addresses = table(values.addresses, clock);
    const total = table(1, clock);
    const subjects = table(values.subjects, clock);
    // When the edge began to serve, the first request it admitted: what an app spent before it, at an edge before, it knows nothing of. A
    // probe's request, the kubelet's at its start, names no caller and is admitted by none: the front's first request is the start.
    let since: number | null = null;
    return Object.freeze({
        beforeAdmission(address: string): Limited {
            const own = addresses.take(address, values.perAddress);
            return own.ok ? total.take('', values.total) : own;
        },
        afterAdmission(subject: string, limit: { readonly appId: string; readonly requestsPerMinute: number } | null, host: string | null): Limited {
            since ??= clock();
            // A subject's text holds no NUL (the core's text), nor a host's client id (printable ASCII): each key its subject's and its
            // app's, or its host's, alone.
            if (limit === null) return subjects.take(host === null ? `${subject}\u0000edge` : `${subject}\u0000host\u0000${host}`, values.perSubject);
            const perMinute = limit.requestsPerMinute;
            const rate = { perMinute, burst: Math.max(1, Math.min(perMinute, values.perSubject.burst)) };
            return subjects.take(`${subject}\u0000app\u0000${limit.appId}`, rate,
                (now) => Math.max(1, Math.min(rate.burst, ((now - (since ?? now)) * perMinute) / 60_000)));
        },
        answering(subject: string, host: string | null): Limited {
            // Its keys part from the requests' above at their second part, `answer`: an answer's tokens are never a request's bucket's.
            return subjects.take(host === null ? `${subject}\u0000answer\u0000edge` : `${subject}\u0000answer\u0000host\u0000${host}`, values.answer);
        },
    });
}
