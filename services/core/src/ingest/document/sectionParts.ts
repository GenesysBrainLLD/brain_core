// The calls of a version's records: what of its sections is asked for, when, and what becomes of a call that does not answer (stageThree.ts runs it, records.ts
// makes each call and shapes its records). A SECTION IS ASKED FOR WHOLE, in one call, for its first records: one that states no more than that is read, as most
// are. An answer of as many as it was asked for stops there, and what it leaves (records.ts, leftBy) is asked for in parts, at once, each shown the section whole,
// until none stops. WHAT DOES NOT ANSWER costs its own part alone: one cut -- by its budget, by what stands between, or with an answer no JSON reads -- is asked
// again in smaller parts, each for half as many; one refused for good is left unread; one the provider could not take -- a rate, an overload, a connection
// refused -- is asked again whole after the wait it said, or a pause that doubles; and no answer that came is asked for twice. What ends the version's other
// calls too ends the reading, as it ends any work: a quota spent, a key refused, a deletion, a worker that closes, the masker failing. So does a failure where
// nothing came at all: the job is then the queue's, to try again or to fail.
// A SECTION'S ANSWERS ARE ONE READING, masked together once none of its calls is left: a section of many calls is derived writes as one of a single call is, and
// a later masking that reads records -- an answer's, which names MAX_SOURCE_WRITES writes at the most -- reads those of as many documents.
// THE TIME is the records', what their job has left less what the writing of them takes, looked at where a call begins, whatever was waited for before it: a part
// that no call would bring within it is left unread, told. sectionParts.test.ts holds each on a clock of its own.

import {
    ModelCallDeferred, ModelCallFailure, ModelCallMisconfigured, ModelCallRefused, ModelCallStopped, UnusableModelOutput, bindsMore, wasCut,
} from '../../../../../packages/model-client/src/index.ts';
import type { CatalogType } from '../../catalog/typeContract.ts';
import { PART_RECORDS, gather, leftBy, smallerThan, wholeOf, writtenOf, type Answered, type Part, type SectionRecords } from './records.ts';
import type { SourcePassage } from './types.ts';

/** The calls of one version's records in flight at once. Provisional. */
export const PARTS_AT_ONCE = 24;

/** The most calls one version's records are asked in, whatever its answers, those the provider could not take aside. Provisional. */
export const MOST_CALLS = 144;

/** The pause before a part the provider could not take is asked again, where its answer said no wait: a second, doubling to half a minute. */
export const PART_PAUSE_MS = 1_000;
export const PART_LONGEST_PAUSE_MS = 30_000;

/**
 * How far the first of several parts asked at once goes before the others: each shows the same section first, which the provider's cache then holds for them, read
 * at a fraction of its price. The section's first call writes no cache, since most sections are read in that one. Provisional.
 */
export const PART_LEAD_MS = 5_000;

/** What of the records' time a call may take: the rest is for the smaller parts it is asked again in where it is cut, which may take all there is. */
const FIRST_SHARE = 2 / 3;

/** A section to read: its place among the version's, its passages, and the types its records are of. */
export type ToRead = { readonly at: number; readonly section: readonly SourcePassage[]; readonly types: readonly CatalogType[] };
/** What one call is asked for: of a section, a part, or the whole where none is said; the most records; those of the part written already; whether others repeat its start. */
export type PartAsked = { readonly of: ToRead; readonly part?: Part; readonly most: number; readonly written: readonly string[]; readonly shared: boolean };

export type ReadingPorts = {
    /** A call within `timeoutMs`, its attempts and their waits; rejects with what it came to. */
    readonly ask: (asked: PartAsked, timeoutMs: number) => Promise<Answered>;
    /** A section's answers together, masked: its records; rejects with what it came to. `answeredAll` ends once no section has a call left, or the reading is over. */
    readonly mask: (of: ToRead, answered: Answered, answeredAll: Promise<void>) => Promise<SectionRecords>;
    /** What the records' calls have left of their job's time, in milliseconds: none, or less, past it. */
    readonly leftMs: () => number;
    /** A wait, which rejects where the job ends meanwhile, or the reading, whose end `ended` says. */
    readonly pause: (ms: number, ended: AbortSignal) => Promise<void>;
    /** How far the first of several parts goes before the others: PART_LEAD_MS where the address takes the provider's cache, else none. */
    readonly leadMs: number;
    /** Whether the job is tried again after this try: a wait past its time that the provider says, longer than the reading has lasted, is then the queue's. */
    readonly triedAgain: boolean;
};

/**
 * What a reading comes to: the sections read, in the text's order, each with its records; the places of those none of whose text a call read, `unread`, and of
 * those some of whose text none did, `inPart`; and, of those, the most binding failure of the model's that left one so.
 */
export type Reading = {
    readonly read: ReadonlyArray<{ readonly of: ToRead; readonly records: SectionRecords }>;
    readonly unread: readonly number[]; readonly inPart: readonly number[]; readonly failure: ModelCallFailure | null;
};

/** The time the records had is over with none of them read: the try's failure, its job's to be tried again. */
export class RecordsOutOfTime extends Error {
    constructor() {
        super('the records\' time ended with no section of the version read');
        this.name = 'RecordsOutOfTime';
    }
}

/** A section whose answers came too late for its records to be masked and written with the others: left unread. */
export class PartTooLate extends Error {
    constructor() {
        super('no time is left to mask the section\'s records');
        this.name = 'PartTooLate';
    }
}

/** A section as far as its calls have read it: their answers together, whether some of its text is left unread, and its records once masked. */
type Section = { readonly of: ToRead; answered: Answered | null; left: boolean; records: SectionRecords | null; over: boolean };

/**
 * A call to make: its section, its part, null for the whole; how many records it is asked for at the most, and how many it is likely to give; how often the
 * provider could not take it; whether it may take all the time there is, being smaller than one that was cut; and its place among parts asked at once, where it
 * is one of several.
 */
type Ask = { readonly in: Section; readonly part: Part | null; readonly most: number; readonly likely: number; readonly failed: number; readonly last: boolean; readonly among: number | null };

/** Whether what a call came to ends the version's other calls too: whatever is no failure of the model's own, and its failures that bind a work. */
export function endsAll(error: unknown): boolean {
    if (error instanceof UnusableModelOutput) return false;
    return !(error instanceof ModelCallFailure) || error instanceof ModelCallDeferred || error instanceof ModelCallMisconfigured || error instanceof ModelCallStopped;
}

/** Whether what a call came to binds the version more than `than` does, of what its calls came to before. */
const binds = (error: unknown, than: { readonly error: unknown } | null): boolean =>
    !(than?.error instanceof ModelCallFailure) || (error instanceof ModelCallFailure && bindsMore(error, than.error));

/** Every section of `sections` read, each whole first, then what each answer leaves, to `bound` records in all. */
export function readSections(toRead: readonly ToRead[], ports: ReadingPorts, bound: number): Promise<Reading> {
    const sections = toRead.map((of): Section => ({ of, answered: null, left: false, records: null, over: false }));
    // What the version's bound leaves each section, until it is known how much of it the others want.
    const share = Math.floor(bound / Math.max(1, sections.length));
    const whole = ports.leftMs();
    const waiting: Ask[] = sections.map((one) => ({ in: one, part: null, most: Math.max(1, Math.min(PART_RECORDS, share)), likely: share, failed: 0, last: false, among: null }));
    // Those under way, in their waits among them; the sections being masked; the calls made; and the longest that a record took to come, of the answers that stopped.
    const underWay = new Set<Ask>();
    let [masking, calls, pace] = [0, 0, 0];
    // What ends the reading, once something does; the most binding of what did not, and of those that another try may get past.
    let over: { readonly error: unknown } | null = null;
    let worst: { readonly error: unknown } | null = null;
    let passing: { readonly error: unknown } | null = null;

    return new Promise<Reading>((resolve, reject) => {
        const ended = new AbortController();
        let allAnswered!: () => void;
        const answeredAll = new Promise<void>((answered) => { allAnswered = answered; });
        const ends = (error: unknown): void => {
            over ??= { error };
            ended.abort(over.error);
            allAnswered();
        };
        const callsOf = (one: Section): Ask[] => [...underWay, ...waiting].filter((ask) => ask.in === one);

        /**
         * How many more records a section may be asked for: the bound less those the version has, and is likely to have of the calls under way, and less what the other
         * sections still want of their shares; one that no answer came of yet wants the whole of its own.
         */
        const roomFor = (one: Section): number => bound - sections.reduce((sum, other) => {
            const [asked, wanted] = [underWay, waiting].map((asks) => [...asks].reduce((likely, ask) => likely + (ask.in === other ? ask.likely : 0), 0)) as [number, number];
            const has = (other.answered?.read.length ?? 0) + (other.answered === null ? 0 : asked);
            return sum + (other === one ? has : Math.max(has, Math.min(share, other.answered === null ? asked + wanted : has + wanted)));
        }, 0);

        /** The calls that may be made are made, in the order they were asked; the sections none is left of are masked; and the reading ends once nothing is under way. */
        const next = (): void => {
            for (const ask of over === null ? [...waiting] : []) {
                // What is left of a section waits for room, for what the others turn out not to want; its first call never does. Room for fewer than a tenth of
                // what an answer holds is not worth its section read again.
                const room = ask.in.answered === null ? Number.POSITIVE_INFINITY : Math.floor(roomFor(ask.in));
                if (underWay.size >= PARTS_AT_ONCE || room < Math.max(1, Math.min(ask.likely, PART_RECORDS / 10))) continue;
                waiting.splice(waiting.indexOf(ask), 1);
                void run({ ...ask, likely: Math.min(ask.likely, room) }, room < ask.likely ? room : ask.most);
            }
            if (over === null && underWay.size === 0) for (const ask of waiting.splice(0)) ask.in.left = true;
            for (const one of sections) if (over === null && !one.over && callsOf(one).length === 0) void mask(one);
            if (underWay.size > 0) return;
            allAnswered();
            if (masking > 0) return;
            ended.abort();
            const read = sections.flatMap(({ of, records }) => (records === null ? [] : [{ of, records }]));
            if (over === null && read.length === 0 && sections.length > 0) over = passing ?? worst ?? { error: new RecordsOutOfTime() };
            if (over !== null) return reject(over.error);
            const short = sections.filter(({ left }) => left);
            resolve({
                read, unread: short.filter(({ records }) => records === null).map(({ of }) => of.at), inPart: short.filter(({ records }) => records !== null).map(({ of }) => of.at),
                failure: short.length > 0 && worst?.error instanceof ModelCallFailure ? worst.error : null,
            });
        };

        /** A section none of whose calls is left: its records masked, where one answered. */
        const mask = async (one: Section): Promise<void> => {
            one.over = true;
            if (one.answered === null) return;
            masking += 1;
            try {
                one.records = await ports.mask(one.of, one.answered, answeredAll);
            } catch (error) {
                if (error instanceof PartTooLate) one.left = true;
                else ends(error);
            }
            masking -= 1;
            next();
        };

        /** An answer taken: its records among its section's; and what it leaves, where it stopped at the `asked` records it was asked for. */
        const take = (ask: Ask, asked: number, answer: Answered, tookMs: number): void => {
            const one = ask.in;
            const had = one.answered?.read.length ?? 0;
            one.answered = gather(one.answered, answer);
            if (answer.counts.answered < asked) return;
            pace = Math.max(pace, tookMs / answer.counts.answered);
            // One that brings nothing new would stop on the same words again: they are given up, told, and the rest asked for. So is what follows records that rest
            // on no words of the part: where it stopped is not known.
            const brought = one.answered.read.length > had;
            const left = leftBy(ask.part ?? wholeOf(one.of.section), answer.read, brought, roomFor(one));
            if (!brought || left.length === 0) one.left = true;
            waiting.push(...left.map(({ part, likely }, k) => ({ ...ask, part, likely, failed: 0, last: false, among: left.length === 1 ? null : k })));
        };

        /** What comes of a call that did not answer, after the `tookMs` it lasted. */
        const failed = async (ask: Ask, error: unknown, tookMs: number): Promise<void> => {
            if (over !== null) return;
            if (endsAll(error)) return ends(error);
            if (binds(error, worst)) worst = { error };
            if (error instanceof ModelCallRefused) return void (ask.in.left = true);
            if (binds(error, passing)) passing = { error };
            // A connection dropped again under one part, the call as long as the longest pause, is a call cut too: what drops it does so for how long it
            // lasts. One dropped sooner is a provider out of reach for a while, and is waited for as any that could not take the call.
            if (!(error instanceof ModelCallFailure) || wasCut(error) || (error.status === null && ask.failed > 0 && tookMs >= PART_LONGEST_PAUSE_MS)) {
                const smaller = smallerThan(ask.part ?? wholeOf(ask.in.of.section));
                if (smaller === null) return void (ask.in.left = true);
                const most = Math.ceil(ask.most / 2);
                waiting.push(...smaller.map((part, k) => ({ ...ask, part, most, likely: Math.min(most, ask.likely / smaller.length), failed: 0, last: true, among: k })));
                return;
            }
            // A call the provider could not take is none of those the version is asked in: the time alone bounds how often it is made again.
            calls -= 1;
            // A wait past the time left is the queue's, where the job is tried again and the wait is longer than the reading has lasted: one no longer, an
            // account's rate, is what another try would meet as late as this one did, everything read paid for again, and the part is left.
            const said = error.retryAfterMs;
            const wait = Math.max(said ?? 0, Math.min(PART_LONGEST_PAUSE_MS, PART_PAUSE_MS * 2 ** ask.failed));
            if (wait >= ports.leftMs()) return said !== null && ports.triedAgain && said > whole - ports.leftMs() ? ends(error) : void (ask.in.left = true);
            await ports.pause(wait, ended.signal);
            waiting.push({ ...ask, failed: ask.failed + 1 });
        };

        /** A call made for `room` records at the most, once what it waits for is over and while the time lasts; and what comes of it. */
        const run = async (ask: Ask, room: number): Promise<void> => {
            underWay.add(ask);
            let began = ports.leftMs();
            try {
                if (ask.among !== null && ask.among > 0 && ports.leadMs > 0) await ports.pause(ports.leadMs, ended.signal);
                began = ports.leftMs();
                // As many records as would come in the time left, as the slowest did: none, and its part is left.
                const most = Math.min(ask.most, room, pace === 0 ? ask.most : Math.floor(began / pace));
                if (began <= 0 || most < 1 || calls >= MOST_CALLS) ask.in.left = true;
                else {
                    calls += 1;
                    const answer = await ports.ask({ of: ask.in.of, ...(ask.part === null ? {} : { part: ask.part }), most, written: ask.part === null ? [] : writtenOf(ask.in.answered, ask.part), shared: ask.among !== null },
                        Math.max(1, Math.floor(ask.last ? began : began * FIRST_SHARE)));
                    // Its records are its section's now, and no more likely to come.
                    underWay.delete(ask);
                    take(ask, most, answer, began - ports.leftMs());
                }
            } catch (error) {
                await failed(ask, error, began - ports.leftMs()).catch(ends);
            } finally {
                underWay.delete(ask);
                next();
            }
        };
        next();
    });
}
