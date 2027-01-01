// The calls of a version's records: which parts of its sections are asked for, when, and what becomes of one that does not answer
// (stageThree.ts runs it, records.ts makes each call and shapes its records). EVERY PART OF THE TEXT IS ASKED ONCE, AT ONCE, before any is
// asked for more: an answer comes once it is whole, so that a part's is of few records, and a version's records come as its slowest part does.
// An answer of as many records as its part was asked for stops there, and the rest of the part is asked for FROM WHERE ITS LAST RECORD BEGINS:
// the words one rests on may state another, so they are read again, and a record that begins there is the later answer's, once it comes. WHAT
// DOES NOT ANSWER costs its own part alone: one cut -- by its budget, by what stands between, or with an answer no JSON reads -- is asked again
// in halves, each for half as many; one refused for good is left unread; one the provider could not take -- a rate, an overload, a connection
// refused -- is asked again whole after the wait it said, or a pause that doubles; and no answer that came is asked for twice. What ends the
// version's other calls too ends the reading, as it ends any work: a quota spent, a key refused, a deletion, a worker that closes, the masker
// failing. So does a failure where nothing came and nothing is left that may: the job is then the queue's, to try again or to fail.
// A SECTION'S ANSWERS ARE MASKED TOGETHER, as they come: once they are half of what one write of the masker's holds, or once no call of the
// section may answer more. So a section of few records is one derived write, as if it had been read whole, and a later masking that reads
// records -- an answer's, which names MAX_SOURCE_WRITES writes at the most -- reads those of as many documents.
// THE TIME is the records', what their job has left less what the writing of them takes: a part no call would bring within it is left unread,
// told. sectionParts.test.ts holds each on a clock of its own.

import {
    ModelCallDeferred, ModelCallFailure, ModelCallMisconfigured, ModelCallRefused, ModelCallStopped, UnusableModelOutput, bindsMore, wasCut,
} from '../../../../../packages/model-client/src/index.ts';
import type { CatalogType } from '../../catalog/typeContract.ts';
import { MAX_CONTENT_UNITS } from '../../../../../packages/masker-wire/src/index.ts';
import { PART_RECORDS, beginningIn, halvesOf, inRuns, lessThoseIn, restOf, upTo, type Answered, type Part, type SectionRecords } from './records.ts';

/** The calls of one version's records in flight at once. Provisional. */
export const PARTS_AT_ONCE = 24;

/** The most parts a version's text is first asked in with its tables' lines told apart: one of more is cut by its characters alone (records.ts, partsOf). */
export const MOST_PARTS = 48;

/** The most calls one version's records are asked in, whatever its answers: each part, what is left of it and its halves, those the provider could not take aside. Provisional. */
export const MOST_CALLS = 3 * MOST_PARTS;

/** The pause before a part the provider could not take is asked again, where its answer said no wait: a second, doubling to half a minute. */
export const PART_PAUSE_MS = 1_000;
export const PART_LONGEST_PAUSE_MS = 30_000;

/**
 * How far the first part of a section goes before the others: their calls begin with the same section, which the provider's cache then holds for
 * them, read at a fraction of its price. Provisional.
 */
export const PART_LEAD_MS = 5_000;

/** A section's answers, in the masker's units, that are masked without waiting for its others: half of a write's, so that the next fits beside them. */
export const MASKED_TOGETHER = MAX_CONTENT_UNITS / 2;

/** What of the records' time a part's first call may take: the rest is for its halves where it is cut, each of half as many records. */
const FIRST_SHARE = 2 / 3;

/** What is to be read: a part of a section, by its section's place among the version's, and the types its records are of. */
export type ToRead = { readonly at: number; readonly part: Part; readonly types: readonly CatalogType[] };
/** What one call is asked for: that, and the most records. */
export type PartAsked = ToRead & { readonly most: number };
/** A part as far as one call read it, and what it gave. */
export type PartRead = ToRead & { readonly read: SectionRecords };

export type ReadingPorts = {
    /** One part's call within `timeoutMs`, its attempts and their waits, its answer held to its part; rejects with what it came to. */
    readonly ask: (asked: PartAsked, timeoutMs: number) => Promise<Answered>;
    /** Answers of one section, by its place, masked together: of each, its records; rejects with what it came to. */
    readonly mask: (at: number, answers: readonly Answered[]) => Promise<readonly SectionRecords[]>;
    /** What the records' calls have left of their job's time, in milliseconds: none, or less, past it. */
    readonly leftMs: () => number;
    /** A wait, which rejects where the job ends meanwhile, or the reading, whose end `ended` says. */
    readonly pause: (ms: number, ended: AbortSignal) => Promise<void>;
    /** How far a section's first part goes before its others: PART_LEAD_MS where the address takes the provider's cache, else none. */
    readonly leadMs: number;
    /** Whether the job is tried again after this try: a wait past its time that the provider says, longer than the reading has lasted, is then the queue's. */
    readonly triedAgain: boolean;
};

/**
 * What a reading comes to: the parts read, in the text's order; the sections none of whose text a call read, `unread`, and those some of whose
 * text none did, or on a line of which an answer may have left some, `inPart`; and, of those, the most binding failure of the model's that left one so.
 */
export type Reading = { readonly parts: readonly PartRead[]; readonly unread: readonly number[]; readonly inPart: readonly number[]; readonly failure: ModelCallFailure | null };

/** The time the records had is over with none of them read: the try's failure, its job's to be tried again. */
export class RecordsOutOfTime extends Error {
    constructor() {
        super('the records\' time ended with no part of the version read');
        this.name = 'RecordsOutOfTime';
    }
}

/** Answers that came too late for their records to be masked and written with the others: their parts left unread. */
export class PartTooLate extends Error {
    constructor() {
        super('no time is left to mask the part\'s records');
        this.name = 'PartTooLate';
    }
}

/** An answer on its way to the masker and to the reading: its part, as far as it read it, and the parts that later answers read of it again. */
type Given = ToRead & { readonly ask: Ask; readonly answered: Answered; readonly again: Part[] };

/**
 * What is asked beside its part: whether it is a part's first call or what that left, how often the provider could not take it, and whether it is a half
 * of one that was cut; and, of what an answer left, that answer, and how many records this one gives again in the place of its.
 */
type Ask = PartAsked & { readonly first: boolean; readonly failed: number; readonly half: boolean; readonly after: Given | null; readonly again: number };

/** Whether what a part's call came to ends the version's other calls too: whatever is no failure of the model's own, and its failures that bind a work. */
export function endsAll(error: unknown): boolean {
    if (error instanceof UnusableModelOutput) return false;
    return !(error instanceof ModelCallFailure) || error instanceof ModelCallDeferred || error instanceof ModelCallMisconfigured || error instanceof ModelCallStopped;
}

/** Whether what a call came to binds the version more than `than` does, of what its calls came to before. */
const binds = (error: unknown, than: { readonly error: unknown } | null): boolean =>
    !(than?.error instanceof ModelCallFailure) || (error instanceof ModelCallFailure && bindsMore(error, than.error));

/** Where a part stands in the text, for the order of its records: its section's place, its first passage's, and where in it. */
const placeOf = ({ at, part }: ToRead): readonly number[] => [at, part[0]!.passage.ordinal, part[0]!.start];
const byPlace = (a: ToRead, b: ToRead): number => placeOf(a).map((n, k) => n - placeOf(b)[k]!).find((n) => n !== 0) ?? 0;

const lengthOf = (part: Part): number => part.reduce((sum, { start, end }) => sum + end - start, 0);

/** The most parts what is left of one is asked in at once: how many it fills is a guess from the few lines before it, and each is a call. Provisional. */
const REST_IN = 3;

/**
 * What an answer that stopped at the records asked for leaves of its part: from where its last record begins; or, where more than half of its records
 * begin there, so that little would come of reading it again, from where the furthest of their words end, those words perhaps stating more (`short`).
 */
function leftOf(part: Part, answered: Answered): { readonly rest: Part | null; readonly short: boolean } {
    if (answered.reach === null) return { rest: null, short: true };
    const rest = restOf(part, answered.reach.last);
    if (rest !== null && beginningIn(answered, rest) * 2 <= answered.read.length) return { rest, short: false };
    return { rest: restOf(part, answered.reach.end), short: true };
}

/** What `given` left of its part, in as many parts as its length is likely to fill, by the records of the text before it. */
function restAsked(given: Given, rest: Part): Ask[] {
    const { ask, answered } = given;
    const before = Math.max(1, lengthOf(ask.part) - lengthOf(rest));
    const likely = Math.ceil((answered.counts.answered - beginningIn(answered, rest)) * lengthOf(rest) / before / PART_RECORDS);
    return inRuns(rest, Math.min(REST_IN, likely)).map((part) => ({
        ...ask, part, most: PART_RECORDS, first: false, failed: 0, half: false, after: given, again: beginningIn(answered, part),
    }));
}

/** How many records a call may add to those the version has: what it is asked for, less those it gives again. */
const adds = ({ most, again }: Ask): number => Math.max(0, most - again);

/** A part as it was read, without what later answers read of it again. */
function settled({ at, part, types, read, again }: PartRead & { readonly again: readonly Part[] }): PartRead {
    const from = again.map((of) => of[0]!).sort((a, b) => a.passage.ordinal - b.passage.ordinal || a.start - b.start)[0];
    return from === undefined ? { at, part, types, read } : { at, part: upTo(part, { ordinal: from.passage.ordinal, at: from.start }), types, read: lessThoseIn(read, again) };
}

/** Every part of `parts` asked, in the text's order, then what is left of each, until `bound` records in all. */
export function readInParts(parts: readonly ToRead[], ports: ReadingPorts, bound: number): Promise<Reading> {
    // As many records of each part at first as leave room for every other's: the whole of the text is read before any of it is read further.
    const most = Math.max(1, Math.min(PART_RECORDS, Math.floor(bound / Math.max(1, parts.length))));
    const whole = ports.leftMs();
    const waiting: Ask[] = parts.map((part) => ({ ...part, most, first: true, failed: 0, half: false, after: null, again: 0 }));
    const leads = new Map<number, Promise<void>>();
    const read: Array<PartRead & { readonly again: readonly Part[] }> = [];
    const left: Ask[] = [];
    // Those under way, in their waits among them, and how many of them their call may answer yet; the calls made, and how many answered.
    const underWay = new Set<Ask>();
    let [coming, calls, heard] = [0, 0, 0];
    // Each section's answers the masker was not handed yet, and how many maskings are under way; the records answered, as kept once masked, and the
    // longest that one took to come, of the answers that stopped at as many as they were asked for.
    const unmasked = new Map<number, Given[]>();
    let [masking, records, pace] = [0, 0, 0];
    // What ends the reading, once something does; the most binding of what did not, and of those that another try may get past.
    let over: { readonly error: unknown } | null = null;
    let worst: { readonly error: unknown } | null = null;
    let passing: { readonly error: unknown } | null = null;

    return new Promise<Reading>((resolve, reject) => {
        const ended = new AbortController();
        const ends = (error: unknown): void => {
            over ??= { error };
            ended.abort(over.error);
        };

        /** A call made for as many records as would come in the time left, as the slowest did; or its part left, where that is none but those it gives again. */
        const start = (ask: Ask): void => {
            const most = Math.min(ask.most, pace === 0 ? ask.most : Math.floor(ports.leftMs() / pace));
            if (most <= ask.again || calls >= MOST_CALLS || ports.leftMs() <= 0) left.push(ask);
            else void run({ ...ask, most });
        };

        /** Calls started while there is room for them, and the reading's end once none is under way. */
        const next = (): void => {
            while (over === null && underWay.size < PARTS_AT_ONCE && waiting.length > 0) {
                // Every part's first call before any part's rest. What is left of the parts, where it may give more than the version's bound has room for
                // past the calls under way, waits for them to end and then shares the room, as many parts at once as there is room for a record of each:
                // so near the bound few of them wait for another's answer.
                const at = waiting.findIndex(({ first }) => first);
                const room = bound - records - [...underWay].reduce((sum, ask) => sum + adds(ask), 0);
                if (at >= 0 || waiting.reduce((sum, ask) => sum + adds(ask), 0) <= room) start(waiting.splice(Math.max(0, at), 1)[0]!);
                else if (underWay.size > 0) break;
                else if (room < 1) left.push(...waiting.splice(0));
                else {
                    const share = Math.max(1, Math.floor(room / waiting.length));
                    for (const ask of waiting.splice(0, Math.min(room, PARTS_AT_ONCE))) start({ ...ask, most: Math.min(ask.most, share + ask.again) });
                }
            }
            if (over === null) mask();
            if (underWay.size + masking > 0) return;
            if (over === null && read.length === 0 && left.length > 0) over = passing ?? worst ?? { error: new RecordsOutOfTime() };
            ended.abort();
            if (over !== null) return reject(over.error);
            const some = new Set(read.map(({ at }) => at));
            const short = [...new Set(left.map(({ at }) => at))].sort((a, b) => a - b);
            resolve({
                parts: [...read].sort(byPlace).map(settled), unread: short.filter((at) => !some.has(at)), inPart: short.filter((at) => some.has(at)),
                failure: short.length > 0 && worst?.error instanceof ModelCallFailure ? worst.error : null,
            });
        };

        /** The sections' answers handed to the masker: a section's once they are MASKED_TOGETHER, or once none of its calls may answer more. */
        const mask = (): void => {
            for (const [at, held] of [...unmasked]) {
                const more = [...underWay, ...waiting].some((ask) => ask.at === at);
                if (more && held.reduce((units, { answered }) => units + answered.units, 0) < MASKED_TOGETHER) continue;
                unmasked.delete(at);
                masking += 1;
                void ports.mask(at, held.map(({ answered }) => answered)).then((masked) => {
                    masked.forEach((shaped, k) => {
                        const { ask, part, types, answered, again } = held[k]!;
                        records += shaped.counts.kept - answered.read.length;
                        read.push({ at, part, types, read: shaped, again });
                        // What it read again of an earlier answer is its own, now that its records are to be written.
                        ask.after?.again.push(ask.part);
                    });
                }).catch((error: unknown) => {
                    if (error instanceof PartTooLate) left.push(...held.map(({ ask }) => ask));
                    else ends(error);
                }).finally(() => {
                    masking -= 1;
                    next();
                });
            }
        };

        /** What comes of a part whose call did not answer, after the `tookMs` it lasted. */
        const failed = async (ask: Ask, error: unknown, tookMs: number): Promise<void> => {
            if (over !== null) return;
            if (endsAll(error)) return ends(error);
            coming -= 1;
            if (binds(error, worst)) worst = { error };
            if (error instanceof ModelCallRefused) return void left.push(ask);
            if (binds(error, passing)) passing = { error };
            // A connection dropped again under one part, the call as long as the longest pause, is a call cut too: what drops it does so for how long it
            // lasts. One dropped sooner is a provider out of reach for a while, and is waited for as any that could not take the call.
            if (!(error instanceof ModelCallFailure) || wasCut(error) || (error.status === null && ask.failed > 0 && tookMs >= PART_LONGEST_PAUSE_MS)) {
                const halves = halvesOf(ask.part);
                if (halves === null) left.push(ask);
                else waiting.push(...halves.map((part) => ({ ...ask, part, most: Math.ceil(ask.most / 2), failed: 0, half: true, again: ask.after === null ? 0 : beginningIn(ask.after.answered, part) })));
                return;
            }
            // A call the provider could not take is none of those the version is asked in: the time alone bounds how often it is made again.
            calls -= 1;
            // Nothing came, and every part left was tried: the job's to try again, whatever part was refused for good. So is a wait past the time left, where
            // the job is tried again and the wait is longer than the reading has lasted: one no longer, an account's rate, is what another try would meet
            // as late as this one did, everything read paid for again, and the part is left.
            const said = error.retryAfterMs;
            const wait = Math.max(said ?? 0, Math.min(PART_LONGEST_PAUSE_MS, PART_PAUSE_MS * 2 ** ask.failed));
            if (heard === 0 && coming === 0 && waiting.every((other) => other.failed > 0)) return ends(passing!.error);
            if (wait >= ports.leftMs()) return said !== null && ports.triedAgain && said > whole - ports.leftMs() ? ends(error) : void left.push(ask);
            await ports.pause(wait, ended.signal);
            waiting.push({ ...ask, failed: ask.failed + 1 });
        };

        /** A section's first part goes at once, its others once it is under way by the lead, so that the provider holds what they share. */
        const led = (at: number): Promise<void> => {
            const lead = leads.get(at);
            if (lead !== undefined) return lead;
            const first = ports.leadMs === 0 ? Promise.resolve() : ports.pause(ports.leadMs, ended.signal);
            first.catch(() => undefined);
            leads.set(at, first);
            return Promise.resolve();
        };

        const run = async (ask: Ask): Promise<void> => {
            const { at, part, types, most, half } = ask;
            underWay.add(ask);
            calls += 1;
            coming += 1;
            let began = ports.leftMs();
            try {
                await led(at);
                began = ports.leftMs();
                const answer = await ports.ask(ask, Math.max(1, Math.floor(half ? began : began * FIRST_SHARE)));
                coming -= 1;
                heard += 1;
                const { counts: { answered }, reach } = answer;
                // An answer of as many as it was asked for stops there, and what is left of its part is asked for (leftOf). Where none of its records rests on
                // words of the part, or too many on the last it read, what it left is not known: its section is told read in part.
                const stopped = answered >= most;
                const one: Given = { at, part: stopped && reach !== null ? upTo(part, reach.end) : part, types, ask, answered: answer, again: [] };
                if (stopped) {
                    pace = Math.max(pace, (began - ports.leftMs()) / answered);
                    const { rest, short } = leftOf(part, answer);
                    if (short) left.push(ask);
                    if (rest !== null) waiting.push(...restAsked(one, rest));
                }
                records += answer.read.length - ask.again;
                unmasked.set(at, [...unmasked.get(at) ?? [], one]);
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
