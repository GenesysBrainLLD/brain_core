// The run's side of its counter (counter.ts): opened for the run, once, where it is closed and has counted nothing; read while the run goes
// on, which is what keeps it sending calls; and ended, with no call left without its answer. Each reading is held as anything from outside
// is: every member there and of its form, of this counter and this run, none of its counts lower than before. One that is not, one that
// shows a call refused or failed, or none for as long as the counter would wait, halts the run; a count no reading gives is never a zero.

import { setTimeout as sleep } from 'node:timers/promises';
import { DEFAULTS } from '../../packages/model-client/src/index.ts';
import { check, type Check } from './checks.ts';
import { asJson, type Json } from './contracts.ts';
import { CALLERS, LEASE_MS, REFUSALS, isCap, type Caller, type CounterCaps, type Counts } from './counter.ts';
import { LEAST } from './environment.ts';
import type { StepCalls } from './report.ts';

/** How often a run reads its counter, and the longest one reading takes: five in a lease, so that one lost stops nothing. */
export const READ_EVERY_MS = LEASE_MS / 5;

/** A reading that is none of this run's counter: what is wrong with it, never what it held. */
export class UnreadCounter extends Error {}

/** Why the run calls nothing more, once something says so: a signal, its counter. Every door and every wait reads it before it acts. */
export class Halt {
    readonly #controller = new AbortController();
    #why: string | null = null;
    /** Set where the run only cleans up: its doors then answer again, whatever halted it. */
    cleaning = false;
    get why(): string | null { return this.#why; }
    stop(why: string): void {
        if (this.#why !== null) return;
        this.#why = why;
        this.#controller.abort(new Error(why));
    }
    /** What a call is made under, the signal that ends it once the run halts: or throws why the run is halted, where it is. */
    hold(): AbortSignal {
        if (this.cleaning) return new AbortController().signal;
        if (this.#why !== null) throw new Error(this.#why);
        return this.#controller.signal;
    }
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const sum = (counts: Readonly<Record<string, number>>): number => Object.values(counts).reduce((a, b) => a + b, 0);

/** A reading as the counter writes one, or UnreadCounter by the member that is not. */
export function readingOf(value: unknown): Counts {
    const held = asJson(value);
    const holds = (member: string, ok: boolean) => { if (!ok) throw new UnreadCounter(`the counter's reading has no ${member} of its form`); };
    const caps = asJson(held.caps);
    holds('id', isText(held.counter));
    holds('start', isText(held.started) && !Number.isNaN(Date.parse(held.started as string)));
    holds('run', held.run === null || isText(held.run));
    holds('state', ['closed', 'open', 'ended'].includes(held.state as string));
    holds('caps', isCap(caps.model) && isCap(caps.vectors));
    for (const member of ['model', 'vectors', 'pending']) holds(member, isCount(held[member]));
    const [callers, refused, byFormat] = [asJson(held.callers), asJson(held.refused), asJson(held.byFormat)];
    holds('callers', CALLERS.every((c) => isCount(callers[c])));
    holds('refusals', REFUSALS.every((why) => isCount(refused[why])));
    holds('formats', held.byFormat !== undefined && Object.values(byFormat).every(isCount));
    holds('failures', Array.isArray(held.failed) && held.failed.every((f) => ['model', 'vectors'].includes(asJson(f).kind as string)
        && CALLERS.includes(asJson(f).caller as Caller) && (asJson(f).status === null || isCount(asJson(f).status)) && isText(asJson(f).why)));
    const counts = value as Counts;
    holds('sum of its callers', sum(counts.callers) === counts.model + counts.vectors);
    holds('sum of its formats', sum(counts.byFormat) <= counts.model && counts.pending <= counts.model + counts.vectors);
    return counts;
}

/** Whether `after` goes on from `before`: the same counter, started and opened as it was, every count of it as many or more. */
export function follows(before: Counts, after: Counts): boolean {
    const more = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>) => Object.entries(a).every(([name, n]) => Number(b[name]) >= n);
    return after.counter === before.counter && after.started === before.started && after.run === before.run && after.caps.model === before.caps.model && after.caps.vectors === before.caps.vectors
        && after.model >= before.model && after.vectors >= before.vectors && more(before.callers, after.callers) && more(before.byFormat, after.byFormat)
        && more(before.refused, after.refused) && after.failed.length >= before.failed.length;
}

/** The calls between two readings of one counter, the earlier first: each kind's, each format's. */
export function spentBetween(before: Counts, after: Counts): StepCalls {
    const byFormat = Object.fromEntries(Object.entries(after.byFormat).map(([format, n]) => [format, n - (before.byFormat[format] ?? 0)] as const).filter(([, n]) => n > 0));
    return { model: after.model - before.model, vectors: after.vectors - before.vectors, byFormat };
}

/** A run's calls within its caps, none refused at the counter, none failed. */
export function callsHold(what: string, now: Counts): Check {
    return check(what, {
        'within the cap of model calls': now.model <= now.caps.model, 'within the cap of vector requests': now.vectors <= now.caps.vectors,
        'none refused at the counter': sum(now.refused) === 0, 'none failed': now.failed.length === 0,
    }, `${now.model} of ${now.caps.model} model calls, ${now.vectors} of ${now.caps.vectors} vector requests`
        + `${sum(now.refused) === 0 ? '' : `; refused ${Object.entries(now.refused).filter(([, n]) => n > 0).map(([why, n]) => `${why} ${n}`).join(', ')}`}`
        + `${now.failed.length === 0 ? '' : `; failed ${now.failed.map((f) => `${f.caller} ${f.kind} ${String(f.status)} ${f.why}`).join(', ')}`}`);
}

/** The run's calls at its end, read once nothing was left to answer: or none, where the counter could not be read then. */
export function endHolds(now: Counts | null): Check {
    const what = "the run's calls: within its caps, none refused or failed, each caller's counted, its counter ended with none pending";
    if (now === null) return check(what, { 'the counter read at the end': false }, 'how many calls were made is unknown');
    const calls = callsHold(what, now);
    return check(what, {
        ...calls.conditions, 'the counter ended': now.state === 'ended', 'no call pending': now.pending === 0,
        ...Object.fromEntries(CALLERS.map((c) => [`a call of the ${c}'s counted`, now.callers[c] > 0])), 'model calls counted': now.model > 0, 'vector requests counted': now.vectors > 0,
    }, `${calls.seen}; ${CALLERS.map((c) => `${c} ${now.callers[c]}`).join(', ')}; ${now.state}, ${now.pending} pending`);
}

/** What the counter's control answers: a GET with no body, a POST with one. */
export type Control = (route: string, body?: Json) => Promise<{ readonly status: number; readonly body: unknown }>;

/** The counter's control at its origin, each request within one reading's time, a redirect refused. */
export const controlAt = (origin: string): Control => async (route, body) => {
    const answer = await fetch(new URL(route, origin), {
        ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), redirect: 'error', signal: AbortSignal.timeout(READ_EVERY_MS),
    });
    return { status: answer.status, body: await answer.json().catch(() => null) };
};

/** A wait; one of the background's keeps no process alive for it. */
const pause = (ms: number, background = false): Promise<void> => sleep(ms, undefined, { ref: !background });

export type CountingOptions = { readonly now?: () => number; readonly pause?: (ms: number, background?: boolean) => Promise<void> };

/** A counter a run opened: read in the background until the run ends it, halting the run as soon as a reading says to. */
export class RunCounter {
    readonly #control: Control;
    readonly #halt: Halt;
    readonly #run: string;
    readonly #now: () => number;
    readonly #pause: (ms: number, background?: boolean) => Promise<void>;
    #last: Counts;
    #lastAt: number;
    #queue: Promise<unknown> = Promise.resolve();
    #watching = true;

    private constructor(control: Control, halt: Halt, opened: Counts, options: Required<CountingOptions>) {
        [this.#control, this.#halt, this.#run, this.#last, this.#now, this.#pause] = [control, halt, opened.run as string, opened, options.now, options.pause];
        this.#lastAt = this.#now();
    }

    /** The counter at `control` opened for `run`, whose caps bind it: only one closed, fresh and under caps a run can end in, which says it is open, and whose. */
    static async open(control: Control, run: string, caps: CounterCaps, halt: Halt, options: CountingOptions = {}): Promise<RunCounter> {
        const found = readingOf((await control('/counts')).body);
        const fresh = found.state === 'closed' && found.model + found.vectors + found.pending + found.failed.length + sum(found.refused) === 0;
        if (!fresh) throw new UnreadCounter(`the counter is ${found.state}, with ${found.model} model calls, ${found.vectors} vector requests, ${sum(found.refused)} refused and ${found.failed.length} failed: start it again for the run`);
        if (found.caps.model < LEAST.model || found.caps.vectors < LEAST.vectors) {
            throw new UnreadCounter(`the counter's own caps, ${found.caps.model} model calls and ${found.caps.vectors} vector requests, are under what a run spends at the least, ${LEAST.model} and ${LEAST.vectors}: start it again under higher ones`);
        }
        const answer = await control('/open', { run, caps });
        if (answer.status !== 200) throw new UnreadCounter(`the counter did not open for the run: ${answer.status}`);
        const opened = readingOf(answer.body);
        if (opened.counter !== found.counter || opened.run !== run || opened.state !== 'open' || opened.caps.model > caps.model || opened.caps.vectors > caps.vectors || opened.model + opened.vectors > 0) {
            throw new UnreadCounter("the counter opened is not the one read, or not under the run's caps");
        }
        const counter = new RunCounter(control, halt, opened, { now: options.now ?? (() => performance.now()), pause: options.pause ?? pause });
        void counter.#watched();
        return counter;
    }

    /** The last reading taken. */
    get last(): Counts { return this.#last; }

    /** One reading, after any other asked before it, so that each follows the one before. */
    #read(): Promise<Counts> {
        const next = this.#queue.then(async () => {
            const now = readingOf((await this.#control(`/counts?run=${this.#run}`)).body);
            if (!follows(this.#last, now)) throw new UnreadCounter("the counter is another, or started again, or counts fewer than it did: its counts are not the run's");
            [this.#last, this.#lastAt] = [now, this.#now()];
            return now;
        });
        this.#queue = next.catch(() => {});
        return next;
    }

    /** A reading taken now, asked again while the counter would still wait for one; the run halted where none comes, or where it says to. */
    async reading(): Promise<Counts> {
        for (;;) {
            try {
                const now = await this.#read();
                const held = callsHold("the run's calls", now);
                if (!held.ok) this.#halt.stop(`the counter stops the run: ${held.seen}`);
                return now;
            } catch (e) {
                const quiet = this.#now() - this.#lastAt;
                if (!(e instanceof UnreadCounter) && quiet < LEASE_MS) {
                    await this.#pause(READ_EVERY_MS / 10);
                    continue;
                }
                const why = e instanceof UnreadCounter ? e.message : `the counter could not be read for ${Math.round(quiet / 1000)} s`;
                this.#halt.stop(why);
                throw new UnreadCounter(why);
            }
        }
    }

    async #watched(): Promise<void> {
        while (this.#watching) {
            await this.#pause(READ_EVERY_MS, true);
            // What ends the readings is in the halt: the run reads it at its next call.
            if (this.#watching) await this.reading().catch(() => { this.#watching = false; });
        }
    }

    /** A reading with no call left without its answer, waited for as long as the product's own budget lets one last. */
    async settled(): Promise<Counts> {
        const until = this.#now() + DEFAULTS.timeoutMs;
        for (;;) {
            const now = await this.reading();
            if (now.pending === 0 || this.#now() > until) return now;
            await this.#pause(READ_EVERY_MS / 10);
        }
    }

    /** The counter ended for good, which sends nothing on after it: its last reading, or null where none could be taken. */
    async end(): Promise<Counts | null> {
        this.#watching = false;
        try {
            await this.settled();
            await this.#control('/end', { run: this.#run });
            return await this.settled();
        } catch {
            return null;
        }
    }
}
