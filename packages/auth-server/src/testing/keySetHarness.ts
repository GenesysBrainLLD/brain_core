// A clock the suite moves and a key-set endpoint the suite scripts.
// WHY NOT A SLEEP AND A SERVER. Freshness bounds, refetch cooldowns and key rotation are
// all statements about time and about what the provider served when. Tested against a
// real clock they become sleeps, which makes the suite slow and — worse — flaky, so the
// first time one of them fails intermittently somebody raises the bound until it stops.
// A bound raised to make a test pass is a bound nobody decided.
//
// With both injected, every assertion here is exact: the key set goes stale at the
// second it was declared to, the cooldown elapses on the millisecond, and the number of
// outbound fetches is a number the suite can read rather than estimate.

import type { JwksTransport } from '../jwks.ts';

export type MovableClock = {
    /** Epoch milliseconds. Pass this as the verifier's `now`. */
    now(): number;
    advanceSeconds(seconds: number): void;
    /** Backwards too: a clock that steps back is one of the cases under test. */
    setMilliseconds(milliseconds: number): void;
};

export function movableClock(startMilliseconds: number): MovableClock {
    let current = startMilliseconds;
    return {
        now: () => current,
        advanceSeconds: (seconds) => { current += seconds * 1000; },
        setMilliseconds: (milliseconds) => { current = milliseconds; },
    };
}

export type ScriptedKeySetEndpoint = {
    readonly transport: JwksTransport;
    /** Every URI this endpoint was asked for, in order. Pins what the verifier fetched. */
    requestedUris(): readonly string[];
    callCount(): number;
    /** What the next call returns. */
    serve(document: unknown): void;
    /** Make every call throw until `serve` is called again. */
    failWith(error: Error): void;
};

export function scriptedKeySetEndpoint(initial: unknown): ScriptedKeySetEndpoint {
    let document: unknown = initial;
    let failure: Error | null = null;
    const uris: string[] = [];
    return {
        transport: async (jwksUri: string): Promise<unknown> => {
            uris.push(jwksUri);
            if (failure !== null) throw failure;
            return document;
        },
        requestedUris: () => uris,
        callCount: () => uris.length,
        serve: (next: unknown) => { document = next; failure = null; },
        failWith: (error: Error) => { failure = error; },
    };
}
