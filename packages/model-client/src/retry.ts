// How long the client waits before its next attempt. What the answer said first: a `retry-after` in seconds, the form OpenAI
// and a gateway in front of it both send, or as an HTTP date, the other form RFC 9110 gives it, which a proxy or a cache in
// front of either may send: the wait until that date on the client's clock, never less than none. A value of neither form
// is read as none. Without one, a backoff of 100 ms doubled at each retry, at most 2 s, drawn at random below that ceiling
// (full jitter), so that callers refused together do not come back together. A wait longer than LONGEST_WAIT_MS is not
// waited inside the call: the call ends, and its outcome carries the wait, for a caller that schedules work later, a
// queue, to honour.

/** The longest the client waits inside one call before another attempt: past it the call ends, the wait handed back. */
export const LONGEST_WAIT_MS = 30_000;

/**
 * An HTTP date in the form RFC 9110 has every sender write, IMF-fixdate (`Sun, 06 Nov 1994 08:49:37 GMT`); the two obsolete
 * forms it lets a recipient read are read as no value, the backoff then waited.
 */
const HTTP_DATE = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), [0-9]{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/;

/** The backoff before retry `retry` (1 for the first), with `jitter` in [0, 1). */
export function backoffMs(retry: number, jitter: number): number {
    const ceiling = Math.min(2_000, 100 * 2 ** Math.max(0, retry - 1));
    return Math.floor(ceiling * jitter);
}

/**
 * An answer's `retry-after`, in milliseconds: a number of seconds, finite and not negative, or an HTTP date, the wait from
 * `now` (milliseconds since the epoch, the client's clock) until it, 0 for a date passed; anything else is none.
 */
export function retryAfterMs(headers: Headers, now: number): number | null {
    const value = headers.get('retry-after')?.trim();
    if (value === undefined || value === '') return null;
    if (HTTP_DATE.test(value)) {
        const at = Date.parse(value);
        return Number.isFinite(at) ? Math.max(0, at - now) : null;
    }
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

/**
 * The wait before retry `retry` after a failure whose answer said `retryAfterMs`: that wait when it said one, the backoff
 * when it did not; null when the wait said is longer than LONGEST_WAIT_MS, and the call ends.
 */
export function waitBeforeRetry(retry: number, retryAfter: number | null, jitter: number): number | null {
    if (retryAfter === null) return backoffMs(retry, jitter);
    return retryAfter <= LONGEST_WAIT_MS ? retryAfter : null;
}
