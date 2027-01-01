// A version's sections read by sectionParts.ts on a clock of its own, with a provider a lesson scripts: a line of a passage states a fact, or several with a plus
// between them, each resting on its own words or, where a lesson says so, on the whole line; a call answers once it is whole, after the seconds its records take to
// be written. What it gives of what it is shown, and what does not answer, and when, is the lesson's.

import assert from 'node:assert/strict';
import { ModelCallRetryable, ModelCallTimedOut } from '../../../../../../packages/model-client/src/index.ts';
import { wholeOf, type Answered, type Read, type RecordCounts, type SectionRecords } from '../records.ts';
import { readSections, type PartAsked, type Reading, type ToRead } from '../sectionParts.ts';
import type { SourcePassage } from '../types.ts';

/** A clock that goes to the next wait's end once everything that could go on has: a lesson's seconds are none of the machine's. */
export class Clock {
    now = 0;
    readonly #waits: Array<{ readonly at: number; readonly done: () => void; cut: boolean }> = [];
    wait(ms: number, ended?: AbortSignal): Promise<void> {
        return new Promise((resolve, reject) => {
            if (ended?.aborted === true) return reject(ended.reason);
            const wait = { at: this.now + ms, done: resolve, cut: false };
            this.#waits.push(wait);
            ended?.addEventListener('abort', () => {
                wait.cut = true;
                reject(ended.reason);
            }, { once: true });
        });
    }
    /** What `work` comes to, and the waits it left that nothing cut. */
    async until<T>(work: Promise<T>): Promise<{ readonly value?: T; readonly error?: unknown; readonly left: number }> {
        let over: { readonly value?: T; readonly error?: unknown } | null = null;
        work.then((value) => { over = { value }; }, (error: unknown) => { over = { error }; });
        for (;;) {
            await new Promise((resolve) => { setImmediate(resolve); });
            const waiting = this.#waits.filter((wait) => !wait.cut).sort((a, b) => a.at - b.at);
            if (over !== null) return { ...(over as object), left: waiting.length };
            const next = waiting[0];
            assert.ok(next !== undefined, 'nothing is waited for, and the reading is not over');
            this.#waits.splice(this.#waits.indexOf(next), 1);
            this.now = next.at;
            next.done();
        }
    }
}

/** A stream of numbers from 0 to below `n` from a seed (mulberry32): the same at each run. */
export function drawing(seed: number): (n: number) => number {
    let a = seed;
    return (n) => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return Math.floor(((t ^ (t >>> 14)) >>> 0) / 4_294_967_296 * n);
    };
}

/** A fact of the text, by its section's place, and the words it rests on. */
export type Fact = { readonly at: number; readonly statement: string; readonly passage: SourcePassage; readonly start: number; readonly end: number };

/** The facts some stretches of a section state, in their order, each resting on its own words, or on its whole line. */
export function factsIn(at: number, stretches: ReturnType<typeof wholeOf>, byLine = false): Fact[] {
    return stretches.flatMap(({ passage, start, end }) => {
        const out: Fact[] = [];
        let line = start;
        for (const written of passage.text.slice(start, end).split('\n')) {
            let from = line;
            for (const statement of written.split(' + ')) {
                if (statement.trim() !== '') out.push({ at, statement, passage, start: byLine ? line : from, end: byLine ? line + written.length : from + statement.length });
                from += statement.length + 3;
            }
            line += written.length + 1;
        }
        return out;
    });
}
/** Every fact of some sections, in the text's order. */
export const everyFact = (sections: ReadonlyArray<readonly SourcePassage[]>): string[] => sections.flatMap((of, at) => factsIn(at, wholeOf(of)).map(({ statement }) => statement));

const FACT = { typeName: 'fact', version: 1, fields: [], unitKey: [], subject: [], reference: null, period: null, personalValues: [] } as unknown as Read['type'];
const readOf = ({ statement, passage, start, end }: Fact, words: boolean): Read => ({
    type: FACT, passage, words: words ? { start, end } : null, evidence: null, tags: [], attribution: [], mark: { asserts: 'states', fields: [] },
    generated: { statement, fields: { fact: statement }, participants: [], event: { from: null, to: null, label: null }, wrong: {} },
});
const counted = (answered: number): RecordCounts => ({
    answered, kept: 0, beyondBound: 0, malformed: 0, unknownType: 0, noPassage: 0, noStatement: 0, unitKeyRefused: 0, subjectsRefused: 0, foreignValueRefused: 0, tooLong: 0, fieldsDropped: 0,
    participantsDropped: 0, evidenceNull: 0, valuesNotInSource: 0, subjects: { byBrief: 0, byType: 0, byModel: 0, nobody: 0, hers: 0, unowned: 0, subjectsDropped: 0 },
});

/** A call the provider was asked: the facts it was shown, whether its section whole, the most records, those written already, the time it was given, what was left of the records', and when. */
export type Call = {
    readonly section: number; readonly facts: readonly string[]; readonly whole: boolean; readonly most: number; readonly written: readonly string[]; readonly shared: boolean;
    readonly timeoutMs: number; readonly leftMs: number; readonly at: number;
};
/** What a lesson's provider does with a call: fails it after `seconds`; or nothing, and it answers. */
export type Fails = { readonly fails: unknown; readonly seconds?: number };

export type ReadingOptions = {
    readonly speed?: number; readonly leftMs?: number; readonly bound?: number; readonly leadMs?: number; readonly triedAgain?: boolean;
    readonly of?: (call: Call, nth: number) => Fails | null;
    /** What the model gives of the facts a call shows it, `most` of them kept: those not written already, unless given. */
    readonly gives?: (shown: readonly Fact[], call: Call) => readonly Fact[];
    /** Whether a fact rests on its whole line; and whether the model's records rest on no words of the text. */
    readonly byLine?: boolean; readonly unquoting?: boolean;
    /** The seconds a masking takes, and what a section's fails with, where it does. */
    readonly masking?: number; readonly masked?: (section: number) => unknown;
};

/** A reading of sections begun on a clock: 200 tokens a record, `speed` of them a second, past two seconds. */
function begun(clock: Clock, sections: ReadonlyArray<readonly SourcePassage[]>, options: ReadingOptions) {
    const calls: Call[] = [];
    const given: Fact[][] = [];
    const maskings: Array<{ readonly section: number; readonly records: number; readonly at: number; readonly answeredAll: () => number | null }> = [];
    const ends = clock.now + (options.leftMs ?? 500_000);
    let [flying, atOnce] = [0, 0];
    const over = readSections(sections.map((section, at): ToRead => ({ at, section, types: [] })), {
        ask: async ({ of, part, most, written, shared }: PartAsked, timeoutMs) => {
            const shown = factsIn(of.at, part ?? wholeOf(of.section), options.byLine);
            const call = { section: of.at, facts: shown.map(({ statement }) => statement), whole: part === undefined, most, written, shared, timeoutMs, leftMs: ends - clock.now, at: clock.now };
            calls.push(call);
            const fails = options.of?.(call, calls.length) ?? null;
            const facts = (options.gives?.(shown, call) ?? shown.filter(({ statement }) => !written.includes(statement))).slice(0, most);
            const seconds = fails?.seconds ?? 2 + 200 * facts.length / (options.speed ?? 90);
            flying += 1;
            atOnce = Math.max(atOnce, flying);
            await clock.wait(Math.min(seconds * 1_000, timeoutMs));
            flying -= 1;
            if (fails !== null) throw fails.fails;
            if (seconds * 1_000 > timeoutMs) throw new ModelCallRetryable({}, { cause: new ModelCallTimedOut(timeoutMs) });
            given.push(facts);
            return { read: facts.map((fact) => readOf(fact, options.unquoting !== true)), passages: [], counts: counted(facts.length), typed: new Map([['fact', { answered: facts.length }]]) } satisfies Answered;
        },
        mask: async ({ at }, { read, counts, typed }, answeredAll) => {
            let answered: number | null = null;
            void answeredAll.then(() => { answered = clock.now; });
            maskings.push({ section: at, records: read.length, at: clock.now, answeredAll: () => answered });
            await clock.wait((options.masking ?? 0) * 1_000);
            const fails = options.masked?.(at);
            if (fails !== undefined) throw fails;
            return { records: read.map(({ generated }) => generated), passages: new Map(), writes: [], counts: { ...counts, kept: read.length }, typed } as unknown as SectionRecords;
        },
        leftMs: () => ends - clock.now, pause: (ms, ended) => clock.wait(ms, ended), leadMs: options.leadMs ?? 0, triedAgain: options.triedAgain ?? true,
    }, options.bound ?? 480);
    return { over, calls, given, maskings, atOnce: () => atOnce };
}

/** What a reading gave: its records, by their sections' places, and their statements. */
function recordsOf(over: Reading | undefined) {
    const records = over?.read.flatMap(({ of, records: read }) => read.records.map((record) => ({ at: of.at, statement: record.statement }))) ?? [];
    return { records, read: records.map(({ statement }) => statement) };
}

/** A reading of sections to its end. */
export async function reading(sections: ReadonlyArray<readonly SourcePassage[]>, options: ReadingOptions = {}) {
    const clock = new Clock();
    const { over: work, atOnce, ...told } = begun(clock, sections, options);
    const over = await clock.until<Reading>(work);
    return { ...over, ...told, seconds: clock.now / 1_000, atOnce: atOnce(), ...recordsOf(over.value) };
}

/**
 * An import: documents read as a worker takes them, `places` at once, each call counting `tokens` of the `perMinute` its account takes in any minute: one past them
 * is refused at once, with the wait until there is room.
 */
export async function importing(documents: ReadonlyArray<ReadonlyArray<readonly SourcePassage[]>>, account: { readonly places: number; readonly tokens: number; readonly perMinute: number }, options: ReadingOptions = {}) {
    const clock = new Clock();
    const taken: number[] = [];
    let refused = 0;
    const of = (): Fails | null => {
        const within = taken.filter((at) => at > clock.now - 60_000);
        const room = Math.floor(account.perMinute / account.tokens);
        if (within.length < room) {
            taken.push(clock.now);
            return null;
        }
        refused += 1;
        return { fails: new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded', retryAfterMs: within.at(-room)! + 60_000 - clock.now }), seconds: 0 };
    };
    const waiting = [...documents.entries()];
    const read: Array<{ readonly facts: readonly string[]; readonly over: Reading }> = [];
    const over = await clock.until(Promise.all(Array.from({ length: account.places }, async () => {
        for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
            const ended = await begun(clock, next[1], { ...options, of }).over;
            read[next[0]] = { facts: recordsOf(ended).read, over: ended };
        }
    })));
    if (over.error !== undefined) throw over.error;
    return { read, calls: taken.length, refused, seconds: clock.now / 1_000 };
}
