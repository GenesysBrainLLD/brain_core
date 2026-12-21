// The model's turns. The runtime reads one request at a time under one lock (services/masker/ner-runtime/server.py,
// Runtime.run, every text of the request), to its end whatever its caller does, and its port lets a request in flight end (ner/adapter.ts):
// a call stops waiting at its own end, which frees its turn, the runtime's held until the port has ended it. So two things take turns, each
// with its own bound: the calls, by class (createTurns) -- the ingest's, ingest.mask, derived.mask and the edge's, and the interactive ones,
// question.mask, an answer's derived.mask and a chat's turn to come --, each class its own, so that a question never waits for an ingest's
// call; and the runtime's requests across the classes (createRuntimeGate, gatedPort). Each text of /v1/detect is read alone (server.py):
// cutting a call's texts into requests changes no span. A page's requests are paced by its call's time (CallTime, gatedPort's paced).
// Provisional, as the deadline is: the final benchmark measures them.

import type { MaskerRefusal } from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused } from './refusal.ts';
import { NerTimedOut, type NerPort, type NerSpan } from '../ner/port.ts';
import { modelTokens } from '../ner/tokens.ts';

/** What gives a turn of the calls or of the runtime back, once; marked `queued` where the turn was waited for behind another. */
export type Grant = (() => void) & { readonly queued?: true };
const queued = (give: () => void): Grant => Object.assign(give, { queued: true as const });

export type Turns = {
    /**
     * The model's turn: at once when one is free and none waits, else after the calls before it. Rejects with masker_busy when the
     * queue is full, and with deadline_passed when `signal` aborts first, the call left out of the queue. Resolves with what gives the
     * turn back, once, marked where it waited.
     */
    take(signal: AbortSignal): Promise<Grant>;
    /**
     * Resolves once no call holds a turn and none waits, or once `signal` aborts first: what the identity step waits for between two of its
     * model's passes, never past its own bound.
     */
    quiet(signal: AbortSignal): Promise<void>;
    /** The calls it serves at once and those it holds waiting: what the masker declares to its callers (masker-wire, PLACES_HEADER). */
    readonly places: number;
};

/**
 * The turns of one class: `atOnce` calls hold one, the others wait in their order, `waiting` at most; a call that finds the queue full is
 * refused at once, masker_busy, a 503 that passes, never a wait past its budget; one whose signal aborts while it waits leaves, never started.
 * A turn comes back when the call's work ends -- its last request answered or failed --, not when its answer is written: at its deadline too.
 */
export function createTurns(atOnce: number, waiting: number): Turns {
    if (!Number.isSafeInteger(atOnce) || atOnce < 1 || !Number.isSafeInteger(waiting) || waiting < 0) throw new RangeError('turns: one at once at least, and a queue of zero or more');
    let running = 0;
    const queue: Array<{ readonly signal: AbortSignal; readonly grant: () => void }> = [];
    let quieted: Array<() => void> = [];
    const settle = () => {
        if (running > 0 || queue.length > 0) return;
        const waiting = quieted;
        quieted = [];
        for (const tell of waiting) tell();
    };
    const giveBack = () => {
        let given = false;
        return () => {
            if (given) return;
            given = true;
            running -= 1;
            // A waiter whose signal aborted has left the queue at its abort, so whoever is first here is still waited for.
            while (running < atOnce && queue.length > 0) {
                running += 1;
                queue.shift()!.grant();
            }
            settle();
        };
    };
    return Object.freeze({
        take(signal: AbortSignal): Promise<Grant> {
            if (signal.aborted) return Promise.reject(new MaskerRefused('deadline_passed'));
            if (running < atOnce && queue.length === 0) {
                running += 1;
                return Promise.resolve(giveBack());
            }
            if (queue.length >= waiting) return Promise.reject(new MaskerRefused('masker_busy'));
            return new Promise<Grant>((resolve, reject) => {
                const left = () => {
                    const at = queue.indexOf(entry);
                    if (at >= 0) queue.splice(at, 1);
                    reject(new MaskerRefused('deadline_passed'));
                    settle();
                };
                const entry = {
                    signal,
                    grant: () => {
                        signal.removeEventListener('abort', left);
                        resolve(queued(giveBack()));
                    },
                };
                signal.addEventListener('abort', left, { once: true });
                queue.push(entry);
            });
        },
        places: atOnce + waiting,
        quiet(signal: AbortSignal): Promise<void> {
            if ((running === 0 && queue.length === 0) || signal.aborted) return Promise.resolve();
            return new Promise<void>((resolve) => {
                const tell = () => { signal.removeEventListener('abort', cut); resolve(); };
                const cut = () => { quieted = quieted.filter((t) => t !== tell); resolve(); };
                signal.addEventListener('abort', cut, { once: true });
                quieted.push(tell);
            });
        },
    });
}

/** The two queues of the runtime's requests: the interactive calls' and the ingest's. */
export type TurnClass = 'interactive' | 'ingest';

export type RuntimeGate = {
    /**
     * The runtime for one request: at once when it is free and no request waits, else after every interactive request waiting and, for an
     * ingest's, after the ingest's requests before it. Rejects with NerTimedOut when `signal` aborts first, the request left out of the gate,
     * as the model's port does for a call past its deadline. Resolves with what gives the runtime back, once, marked where it waited.
     */
    request(kind: TurnClass, signal: AbortSignal): Promise<Grant>;
};

/**
 * The runtime, one request at a time across the classes, so that the masker never piles requests on its lock: when it frees, the interactive
 * queue is served first, and an ingest's request goes only when no question waits; a request whose signal aborts while it waits leaves the
 * gate, never read.
 */
export function createRuntimeGate(): RuntimeGate {
    let running = false;
    const queues: Record<TurnClass, Array<() => void>> = { interactive: [], ingest: [] };
    const next = () => {
        const grant = queues.interactive.shift() ?? queues.ingest.shift();
        if (grant === undefined) running = false;
        else grant();
    };
    const giveBack = () => {
        let given = false;
        return () => {
            if (given) return;
            given = true;
            next();
        };
    };
    return Object.freeze({
        request(kind: TurnClass, signal: AbortSignal): Promise<Grant> {
            if (signal.aborted) return Promise.reject(new NerTimedOut());
            if (!running && queues.interactive.length === 0 && queues.ingest.length === 0) {
                running = true;
                return Promise.resolve(giveBack());
            }
            return new Promise<Grant>((resolve, reject) => {
                const queue = queues[kind];
                const left = () => {
                    const at = queue.indexOf(grant);
                    if (at >= 0) queue.splice(at, 1);
                    reject(new NerTimedOut());
                };
                const grant = () => {
                    signal.removeEventListener('abort', left);
                    resolve(queued(giveBack()));
                };
                signal.addEventListener('abort', left, { once: true });
                queue.push(grant);
            });
        },
    });
}

/**
 * A page's call's time on the server's clock: its budget and when it ends, and `fullMs`, what its route gives a call whose request spent none
 * of its time before it; its waits behind other calls for the model's turn and the runtime, no work of its own, `waiting` while it waits; its
 * request at the model (`flight`): sent when, the least and the most its call's reads say it can take, and the least of those after it.
 */
export type CallTime = {
    readonly now: () => number; readonly endsAt: number; readonly budgetMs: number; readonly fullMs: number; waited: number; waiting: boolean;
    flight: { readonly sent: number; readonly leastMs: number; readonly mostMs: number | null; readonly afterMs: number } | null;
};

export const callTime = (now: () => number, endsAt: number, budgetMs: number, fullMs: number = budgetMs): CallTime => ({
    now, endsAt, budgetMs, fullMs: Math.max(fullMs, budgetMs), waited: 0, waiting: false, flight: null,
});

/** A grant awaited for a call: its wait counted where it queued behind another, `waiting` while it was asked. */
export async function waitedFor<T extends Grant>(time: CallTime | undefined, asked: () => Promise<T>): Promise<T> {
    if (time === undefined) return asked();
    const from = time.now();
    time.waiting = true;
    const grant = await asked();
    time.waiting = false;
    if (grant.queued === true) time.waited += time.now() - from;
    return grant;
}

/** A request the model read for a call: its texts' tokens and the milliseconds it took. */
export type ReadRequest = { readonly tokens: number; readonly ms: number };

/**
 * The least and the most a request of `tokens` will take, by the time of the call's request read nearest it by the ratio of their tokens: a
 * model's time never falls as its tokens grow, whatever part each request pays alone, nor grows faster than their square -- the least of one
 * that holds more that time, of one that holds fewer that time by the square of the ratio, the most the other way; null before any is read.
 */
export function estimateMs(read: readonly ReadRequest[], tokens: number): { readonly least: number; readonly most: number } | null {
    const apart = (r: ReadRequest) => Math.abs(Math.log(Math.max(1, r.tokens) / Math.max(1, tokens)));
    let near: ReadRequest | null = null;
    for (const r of read) if (near === null || apart(r) < apart(near)) near = r;
    if (near === null) return null;
    const ratio = Math.max(1, tokens) / Math.max(1, near.tokens);
    const scaled = near.ms * ratio * ratio;
    return ratio <= 1 ? { least: scaled, most: near.ms } : { least: near.ms, most: scaled };
}

/** The least the requests a call has left will take, `size` texts a request of the texts' `tokens`, by the requests read: null before any. */
export function restMs(read: readonly ReadRequest[], tokens: readonly number[], size: number): number | null {
    let sum = 0;
    for (let from = 0; from < tokens.length; from += size) {
        const one = estimateMs(read, tokens.slice(from, from + size).reduce((n, t) => n + t, 0));
        if (one === null) return null;
        sum += one.least;
    }
    return sum;
}

/**
 * What a call answers where its time does not hold the least its work still needs, `needMs`: a page whose own work so far -- its time spent,
 * its waits left out -- and that least reach what its route gives a full call cannot be read in a call, content_too_slow, a refusal that
 * lasts; else its waits, or the time its request spent before it, took what it lacks, deadline_passed, to be sent again.
 */
export function outOfTime(time: CallTime, needMs: number): MaskerRefusal {
    const own = time.budgetMs - (time.endsAt - time.now()) - time.waited;
    return own + needMs >= time.fullMs ? 'content_too_slow' : 'deadline_passed';
}

/**
 * What a call answers at its end, its work not done: deadline_passed where it waits, or holds its first request or one past the most its
 * reads say, which nothing tells from a stalled runtime; else as outOfTime weighs its own work and the least still to do, what the request it
 * holds has left of its least and the requests after it.
 */
export function atItsEnd(time: CallTime): MaskerRefusal {
    if (time.waiting) return 'deadline_passed';
    const { flight } = time;
    if (flight === null) return outOfTime(time, 0);
    const took = time.now() - flight.sent;
    if (flight.mostMs === null || took > flight.mostMs) return 'deadline_passed';
    return outOfTime(time, Math.max(0, flight.leastMs - took) + flight.afterMs);
}

/** A request's answer, or NerTimedOut where its call's signal aborts first: the call stops waiting, the request going as its port lets it. */
function answerOrEnd<T>(reading: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const end = () => reject(new NerTimedOut());
        if (signal.aborted) return end();
        signal.addEventListener('abort', end, { once: true });
        reading.then((answer) => { signal.removeEventListener('abort', end); resolve(answer); }, (error: unknown) => { signal.removeEventListener('abort', end); reject(error); });
    });
}

/** The model's port as a class reaches it, and for one page's call, its requests paced by that call's time. */
export type GatedPort = NerPort & { readonly paced: (time: CallTime) => NerPort };

/**
 * The model's port as a class reaches it through the gate, each request holding the runtime's turn until the port has ended it, a call that
 * stops waiting at its end or not: an ingest's texts one a request, an interactive call's `perRequest` at most. A page's call's port
 * (paced) sends a request only where its time left holds the least of it and of the requests after it, by those read (outOfTime).
 */
export function gatedPort(port: NerPort, gate: RuntimeGate, kind: TurnClass, perRequest: number): GatedPort {
    if (!Number.isSafeInteger(perRequest) || perRequest < 1) throw new RangeError('a request carries one text at least');
    const size = kind === 'ingest' ? 1 : perRequest;
    const detect = async (texts: readonly string[], signal: AbortSignal, time?: CallTime, read?: ReadRequest[]): Promise<readonly (readonly NerSpan[])[]> => {
        const out: Array<readonly NerSpan[]> = [];
        const counts = time === undefined ? [] : texts.map((text) => modelTokens(text));
        for (let from = 0; from < texts.length; from += size) {
            const part = texts.slice(from, from + size);
            const release = await waitedFor(time, () => gate.request(kind, signal));
            let reading: Promise<readonly (readonly NerSpan[])[]>;
            const tokens = counts.slice(from, from + size).reduce((n, t) => n + t, 0);
            let sent = 0;
            try {
                if (signal.aborted) throw new NerTimedOut();
                if (time !== undefined && read !== undefined) {
                    const left = time.endsAt - time.now();
                    const one = estimateMs(read, tokens);
                    const after = restMs(read, counts.slice(from + size), size) ?? 0;
                    const need = one === null ? null : one.least + after;
                    if (left <= 0 || (need !== null && need > left)) throw new MaskerRefused(outOfTime(time, need ?? 0));
                    sent = time.now();
                    time.flight = { sent, leastMs: one?.least ?? 0, mostMs: one?.most ?? null, afterMs: after };
                }
                reading = port.detect(part, signal);
            } catch (error) {
                release();
                throw error;
            }
            reading.then(release, release);
            out.push(...await answerOrEnd(reading, signal));
            if (time !== undefined && read !== undefined) {
                time.flight = null;
                read.push({ tokens, ms: time.now() - sent });
            }
        }
        return out;
    };
    return Object.freeze({
        identity: port.identity,
        maxChars: port.maxChars,
        detect: (texts: readonly string[], signal: AbortSignal) => detect(texts, signal),
        paced: (time: CallTime): NerPort => {
            const read: ReadRequest[] = [];
            return Object.freeze({ identity: port.identity, maxChars: port.maxChars, detect: (texts: readonly string[], signal: AbortSignal) => detect(texts, signal, time, read) });
        },
    });
}
