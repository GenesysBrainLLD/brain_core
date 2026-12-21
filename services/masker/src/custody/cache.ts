// The cache of the keys the masker has opened, in its memory alone: a workspace's root, held as the keys derived from it, per
// (workspace, generation); a Space's epoch key per (workspace, Space, epoch). It spares the opening of a wrap on the hot path, and
// never stands in for one. A HIT REQUIRES THE SAME WRAP, BYTE FOR BYTE: the blob the entry was opened from, compared in constant time
// (timingSafeEqual after a length check), its purpose and its kid, so a retired wrap's entry is never served for a wrap in service.
// The wrap is the only proof a request carries at this layer: a blob forged under the right kid for a warm slot is never served, and
// another blob -- a re-wrap, a garbage one -- falls through to a real open, which refreshes the entry or refuses (custody.ts). The
// cache compares bytes and never says whether a wrap is current: freshness is the current epoch the core brings to every call and the
// comparison at the commit. THE TTL is 5 minutes: an older entry is dropped where it is read and by sweep(), run every minute on the
// scheduler given, so the keys of a workspace nobody masks any more leave memory too; the time is the custody's clock. What it hands
// out are copies: a caller that zeroes them zeroes no entry. It logs nothing; custody.ts counts its hits and opens (counts).

import { timingSafeEqual } from 'node:crypto';

/** The TTL: an entry is served for 5 minutes after the open that made it. */
export const CACHE_TTL_MS = 5 * 60 * 1000;
/** The sweep cadence: every minute, so a key outlives its TTL by one sweep at most. */
export const SWEEP_EVERY_MS = 60 * 1000;

/** Milliseconds since the Unix epoch: the custody's clock, never this module's. */
export type Clock = () => number;

/** What runs a task again and again: the masker's server wires a timer to it; a suite runs it by hand. */
export type Scheduler = { readonly repeat: (everyMs: number, task: () => void) => { readonly cancel: () => void } };

/** The wrap a key was opened from, or the one presented for it. */
export type Presented = { readonly purpose: number; readonly kid: string; readonly blob: Uint8Array };

type Entry<V> = { readonly purpose: number; readonly kid: string; readonly blob: Uint8Array; readonly value: V; readonly expiresAt: number };

/** Equality of two blobs in constant time, a length that differs being a plain mismatch. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
}

/** A cache of opened keys by slot, each entry bound to the wrap it was opened from. */
export class KeyCache<V> {
    readonly #entries = new Map<string, Entry<V>>();
    readonly #clock: Clock;
    readonly #copy: (value: V) => V;

    /** `copy` makes what is stored and what is handed out two values: the entry is never the caller's. */
    constructor(clock: Clock, copy: (value: V) => V) {
        this.#clock = clock;
        this.#copy = copy;
    }

    /** The value of the slot, if its entry is live and was opened from this very wrap; an expired entry is dropped. */
    lookup(slot: string, presented: Presented): V | undefined {
        const entry = this.#entries.get(slot);
        if (entry === undefined) return undefined;
        if (this.#clock() >= entry.expiresAt) {
            this.#entries.delete(slot);
            return undefined;
        }
        if (entry.purpose !== presented.purpose || entry.kid !== presented.kid || !sameBytes(entry.blob, presented.blob)) return undefined;
        return this.#copy(entry.value);
    }

    /** The slot's entry, made or refreshed from a real open of `presented`. */
    store(slot: string, presented: Presented, value: V): void {
        this.#entries.set(slot, {
            purpose: presented.purpose, kid: presented.kid, blob: Uint8Array.from(presented.blob), value: this.#copy(value),
            expiresAt: this.#clock() + CACHE_TTL_MS,
        });
    }

    /** Drops every expired entry, and says how many. */
    sweep(): number {
        const now = this.#clock();
        let dropped = 0;
        for (const [slot, entry] of this.#entries) {
            if (now >= entry.expiresAt) {
                this.#entries.delete(slot);
                dropped += 1;
            }
        }
        return dropped;
    }
}

/** Runs `sweep` every SWEEP_EVERY_MS on the scheduler given, until stopped. */
export function startSweeper(sweep: () => void, scheduler: Scheduler, everyMs: number = SWEEP_EVERY_MS): { readonly stop: () => void } {
    if (!Number.isSafeInteger(everyMs) || everyMs <= 0) throw new RangeError('a sweep runs every positive number of milliseconds');
    const handle = scheduler.repeat(everyMs, sweep);
    return { stop: () => handle.cancel() };
}
