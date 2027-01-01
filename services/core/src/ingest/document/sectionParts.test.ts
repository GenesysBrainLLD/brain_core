// The reading of a version's records in parts (sectionParts.ts), on a clock of its own and a provider a lesson scripts: a line of a passage states
// a fact, or several with a plus between them, each resting on the whole line; and a call answers once it is whole, after the seconds its records
// take to be written. What each way of not answering costs, what is asked again and how, when nothing more is asked, and what is told unread.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelCallTimedOut, UnusableModelOutput,
} from '../../../../../packages/model-client/src/index.ts';
import { PART_RECORDS, partsOf, type Answered, type SectionRecords } from './records.ts';
import {
    MASKED_TOGETHER, MOST_CALLS, MOST_PARTS, PARTS_AT_ONCE, PART_LONGEST_PAUSE_MS, PART_PAUSE_MS, PartTooLate, RecordsOutOfTime, readInParts, type PartAsked, type Reading, type ToRead,
} from './sectionParts.ts';
import { passage } from './testing/fixtures.ts';
import { DerivedPastBounds, type SourcePassage } from './types.ts';

/** A clock that goes to the next wait's end once everything that could go on has: a lesson's seconds are none of the machine's. */
class Clock {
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

/** A fact of the text, and where the words it rests on stand: its line's. */
type Fact = { readonly statement: string; readonly passage: SourcePassage; readonly at: number; readonly end: number };
const statedBy = (line: string): string[] => (line === '' ? [] : line.split(' + '));
/** The facts that the lines of a part's stretches state. */
const heldBy = ({ part }: Pick<ToRead, 'part'>): Fact[] => part.flatMap(({ passage: p, start, end }) => {
    let next = start;
    return p.text.slice(start, end).split('\n').flatMap((line) => {
        const at = next;
        next += line.length + 1;
        return statedBy(line).map((statement) => ({ statement, passage: p, at, end: at + line.length }));
    });
});
const factsOf = (asked: Pick<ToRead, 'part'>): string[] => heldBy(asked).map(({ statement }) => statement);

/** A call a lesson's provider was asked: the facts it was shown, the most records, the time it was given, and when it began. */
type Call = { readonly facts: readonly string[]; readonly most: number; readonly timeoutMs: number; readonly at: number; readonly section: number };
/** What a lesson's provider does with a call: fails it after `seconds`; or nothing, and it answers. */
type Fails = { readonly fails: unknown; readonly seconds?: number };

/** An answer as a call gives it: a fact a record, resting on its words, how far they reach told; each of `units` of the masker's. */
function given(asked: PartAsked, units: number): Answered {
    const facts = heldBy(asked).slice(0, asked.most);
    const last = facts.at(-1);
    return {
        part: asked.part, read: facts,
        reach: last === undefined ? null : { last: { ordinal: last.passage.ordinal, at: last.at }, end: { ordinal: last.passage.ordinal, at: last.end } },
        counts: { answered: facts.length, kept: 0 }, passages: [], typed: new Map(), units: units * facts.length,
    } as unknown as Answered;
}
/** Its records as the masking gives them. */
const shaped = ({ read, counts }: Answered): SectionRecords => ({
    records: (read as unknown as readonly Fact[]).map(({ statement, passage: p, at, end }) => ({ statement, memoryType: 'fact', passageOrdinal: p.ordinal, evidenceSpan: { start: at, end } })),
    counts: { ...counts, kept: read.length }, passageSubjects: new Map(), writes: [], typed: new Map(),
}) as unknown as SectionRecords;

/** A reading of sections of passages of facts: 200 tokens a fact, `speed` of them a second, past two seconds; `of` scripts what does not answer. */
async function reading(sections: ReadonlyArray<readonly SourcePassage[]>, options: {
    readonly speed?: number; readonly leftMs?: number; readonly bound?: number; readonly leadMs?: number; readonly triedAgain?: boolean;
    readonly of?: (call: Call, nth: number) => Fails | null; readonly unquoting?: boolean;
    /** The seconds a masking takes, the units of a record's texts, and what a section's masking fails with, where it does. */
    readonly masking?: number; readonly units?: number; readonly masked?: (section: number) => unknown;
} = {}) {
    const clock = new Clock();
    const calls: Call[] = [];
    const maskings: Array<{ readonly section: number; readonly answers: number; readonly records: number; readonly at: number }> = [];
    const ends = options.leftMs ?? 500_000;
    let [flying, most] = [0, 0];
    const parts = partsOf(sections, MOST_PARTS).flatMap((of, at) => of.map((part): ToRead => ({ at, part, types: [] })));
    const over = await clock.until<Reading>(readInParts(parts, {
        ask: async (asked, timeoutMs) => {
            const call = { facts: factsOf(asked), most: asked.most, timeoutMs, at: clock.now, section: asked.at };
            calls.push(call);
            const fails = options.of?.(call, calls.length) ?? null;
            const seconds = fails?.seconds ?? 2 + 200 * Math.min(call.facts.length, call.most) / (options.speed ?? 90);
            flying += 1;
            most = Math.max(most, flying);
            await clock.wait(Math.min(seconds * 1_000, timeoutMs));
            flying -= 1;
            if (fails !== null) throw fails.fails;
            if (seconds * 1_000 > timeoutMs) throw new ModelCallRetryable({}, { cause: new ModelCallTimedOut(timeoutMs) });
            const answer = given(asked, options.units ?? 300);
            return options.unquoting === true ? { ...answer, reach: null } : answer;
        },
        mask: async (at, answers) => {
            maskings.push({ section: at, answers: answers.length, records: answers.reduce((n, { read }) => n + read.length, 0), at: clock.now });
            await clock.wait((options.masking ?? 0) * 1_000);
            const fails = options.masked?.(at);
            if (fails !== undefined) throw fails;
            return answers.map(shaped);
        },
        leftMs: () => ends - clock.now, pause: (ms, ended) => clock.wait(ms, ended), leadMs: options.leadMs ?? 0, triedAgain: options.triedAgain ?? true,
    }, options.bound ?? 480));
    return { ...over, calls, maskings, seconds: clock.now / 1_000, atOnce: most, read: over.value?.parts.flatMap(({ read }) => read.records.map((record) => record.statement)) ?? [] };
}

/** A section of passages of `facts` lines each, of `chars` characters a line. */
const section = (name: string, facts: readonly number[], chars = 60): SourcePassage[] =>
    facts.map((n, k) => passage(k + 1, 1, Array.from({ length: n }, (_, line) => `${name}.${k}.${line} `.padEnd(chars, '.')).join('\n')));
const factsIn = (sections: ReadonlyArray<readonly SourcePassage[]>): string[] => sections.flatMap((of) => of.flatMap((p) => p.text.split('\n').flatMap(statedBy)));
const [LEFT, RATE] = [new ModelCallRetryable({}, { cause: new ModelCallTimedOut(1) }), new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded' })];

// @lesson -- red with a section asked whole: the longest answer is the time of 120 records; red with a part read on before every part was asked once
// (readInParts, `waiting`): a fact of the last section waits for the first's tail.
test('@lesson every part of the text is asked once at once, and a part whose answer stops at the records asked for is read on from where it stops: each fact once, in the text\'s order, as its slowest answers come', async () => {
    const sections = [section('a', [30, 30, 60]), section('b', [10, 10])];
    const { read, seconds, calls, value } = await reading(sections);
    assert.deepEqual(read, factsIn(sections), 'every fact, none twice, in the text\'s order');
    assert.deepEqual([value!.unread, value!.inPart, value!.failure], [[], [], null]);
    const first = calls.filter((call) => call.at === 0);
    assert.deepEqual(first.flatMap((call) => call.facts).sort(), factsIn(sections).sort(), 'the first calls show the whole of it');
    for (const call of calls) assert.ok(call.most <= PART_RECORDS);
    const longest = 2 + 200 * PART_RECORDS / 90;
    assert.ok(seconds <= 2 * longest + 1, `${seconds} s: two answers one after the other, where a section whole is ${2 + 200 * 120 / 90} s`);
    assert.ok(calls.length <= 10, `${calls.length} calls`);
});

// @lesson -- red with what is left asked in as many parts as its first lines make it out to fill (restAsked, REST_IN): a page that opens with a dense list
// takes the version's calls, a few lines each, and the pages after it are left unread.
test('@lesson what is left of a part that opens dense is asked in three at once at the most, whatever its first lines make of it', async () => {
    const opening = passage(1, 1, [...Array.from({ length: 30 }, (_, k) => `f${k}`), ...Array.from({ length: 20 }, (_, k) => `later ${k} `.padEnd(130, '.'))].join('\n'));
    const { calls, read } = await reading([[opening]]);
    assert.ok(calls.length <= 1 + 3 + 1, `${calls.length} calls`);
    assert.equal(read.length, 50);
});

// @lesson -- red with what is left of a part asked once its records are masked: a dense document waits for the masker between its two answers, as long as
// all its parts' maskings take.
test('@lesson what is left of a part is asked as soon as its answer stops, while its records are masked', async () => {
    const { calls, read } = await reading([section('a', [40])], { masking: 60, units: MASKED_TOGETHER });
    const first = 2 + 200 * PART_RECORDS / 90;
    assert.deepEqual([read.length, calls.length, Math.round(calls[1]!.at / 1_000)], [40, 2, Math.round(first)]);
});

// @lesson -- red with each part's records masked alone (readInParts, `mask`): a section read in five parts is five derived writes, and a later masking, which
// names 64 writes at the most, reads the records of a fifth as many documents; red with a section's answers held to its end whatever they hold: a dense
// document's are masked all after its last call.
test('@lesson a section\'s answers are masked together, once none of its calls may answer more; those that are half of a masker\'s write are masked as they come, the others\' calls under way', async () => {
    const thin = await reading([section('a', [5, 5, 5, 5, 5], 500), section('b', [5])]);
    assert.ok(thin.calls.filter((call) => call.section === 0).length >= 5, 'the control: many calls');
    assert.deepEqual(thin.maskings.map(({ section: at, records }) => [at, records]).sort(), [[0, 25], [1, 5]], 'one masking a section');
    const dense = await reading([section('a', [10, 20, 24], 110)], { units: MASKED_TOGETHER / 10 });
    assert.deepEqual(dense.maskings.map(({ records, at }) => [records, Math.round(at / 1_000)]), [10, 20, 24].map((n) => [n, Math.round(2 + 200 * n / 90)]), 'each as it came');
    // A part cut, its halves to come, holds its section's masking; another section's does not wait for it.
    const cut = await reading([section('a', [20, 2], 140), section('b', [2])], { of: (call) => (call.facts.length === 20 ? { fails: LEFT, seconds: 90 } : null) });
    assert.deepEqual(cut.maskings.map(({ section: at }) => at), [1, 0]);
});

// @lesson -- red with a cut part asked again whole: it is cut as often as it is asked, and its facts are lost; red with its halves asked for as many
// records each (`most`): a half as dense takes as long as the whole did.
test('@lesson a part whose call is cut, or whose answer no JSON reads, is asked again in halves, each for half as many records, and no part that answered is asked again', async () => {
    const sections = [section('a', [24]), section('b', [24])];
    for (const fails of [LEFT, new ModelCallRetryable({ status: 504 }), new UnusableModelOutput()]) {
        const { read, calls, value } = await reading(sections, { of: (call) => (call.section === 0 && call.facts.length > 15 ? { fails } : null) });
        assert.deepEqual(read, factsIn(sections));
        assert.deepEqual([value!.unread, value!.inPart], [[], []]);
        const again = calls.filter((call) => call.at > 0);
        assert.ok(again.length > 0 && again.every((call) => call.section === 0), 'the section whose calls were cut alone');
        for (const call of again) assert.ok(call.facts.length <= 13 && call.most <= Math.ceil(PART_RECORDS / 2), `${call.facts.length} facts, at most ${call.most}`);
    }
});

// @lesson -- red with a cut part given up at once, or cut for ever: what one line holds is asked once more alone, then is unread and told.
test('@lesson a part cut whatever it is halved to ends at its lines: those that answer are read, the one that never does is left, and its section is told read in part', async () => {
    const sections = [section('a', [12]), section('b', [6])];
    const { read, value, calls } = await reading(sections, { of: (call) => (call.facts.some((fact) => fact.startsWith('a.0.7 ')) ? { fails: LEFT, seconds: 20 } : null) });
    assert.deepEqual(read, factsIn(sections).filter((fact) => !fact.startsWith('a.0.7 ')));
    assert.deepEqual([value!.unread, value!.inPart, value!.failure], [[], [0], LEFT]);
    assert.ok(calls.length <= 2 + 2 * 4, `${calls.length} calls: as many as halving twelve lines takes`);
});

// @lesson -- red with a refusal failing the version (failed, without ModelCallRefused's branch): one section the provider refuses leaves the document with
// no record at all; red with it asked again in halves: the same text is refused as often as it is cut.
test('@lesson a part refused for good is left unread and told, asked for once, and the others\' records are given', async () => {
    const sections = [section('a', [5]), section('b', [5]), section('c', [5])];
    const refused = new ModelCallRefused({ status: 400, code: 'content_filter' });
    const { read, value, calls } = await reading(sections, { of: (call) => (call.section === 1 ? { fails: refused } : null) });
    assert.deepEqual(read, factsIn([sections[0]!, sections[2]!]));
    assert.deepEqual([value!.unread, value!.inPart, value!.failure, calls.length], [[1], [], refused, 3]);
    // Of every part, the reading fails as its call did: the job is refused, as one of a section whole is.
    const all = await reading(sections, { of: () => ({ fails: refused }) });
    assert.deepEqual([all.error, all.calls.length], [refused, 3]);
});

// @lesson -- red with any of them met as a part's own (endsAll): a spent quota is asked of each part left, and the stage writes what it read as if the
// rest had nothing to say.
test('@lesson a quota spent, a key refused, a tenant\'s stop, the masker\'s refusal and the job\'s end are no part\'s failure: nothing more is asked, and the reading ends with it, whatever came', async () => {
    const sections = Array.from({ length: 4 }, (_, k) => section(String(k), [25, 25, 25, 25, 25, 25, 25, 25], 110));
    const parts = partsOf(sections, MOST_PARTS).flat().length;
    assert.ok(parts > PARTS_AT_ONCE, `the control: ${parts} parts, more than are asked at once`);
    for (const fails of [new ModelCallDeferred({ status: 429, code: 'insufficient_quota' }), new ModelCallMisconfigured({ status: 401 }), new ModelCallStopped({ status: 403 }), new DerivedPastBounds('content_too_long'), new Error('TEST the job ends')]) {
        const { error, calls, left, value } = await reading(sections, { leadMs: 5_000, of: (_, nth) => (nth === 2 ? { fails, seconds: 3 } : null) });
        assert.deepEqual([error, value], [fails, undefined]);
        assert.ok(calls.length <= 4, `${calls.length} calls: those begun before it`);
        assert.equal(left, 0, 'no wait of the reading outlives it');
    }
});

// @lesson -- red with a rate met as a part's end: the facts of a part the provider could not take for a second are lost; red with the wait it said not
// kept: the part is refused again at once.
test('@lesson a part the provider could not take is asked again whole, after the wait its answer said or a pause that doubles', async () => {
    const sections = [section('a', [5]), section('b', [5])];
    const times = (fails: unknown, failures: number) => reading(sections, { of: (call) => (call.section === 1 && call.at < 200_000 && failures-- > 0 ? { fails, seconds: 1 } : null) });
    const said = await times(new ModelCallRetryable({ status: 429, retryAfterMs: 40_000 }), 1);
    assert.deepEqual([said.read, said.calls.map((call) => [call.section, call.at])], [factsIn(sections), [[0, 0], [1, 0], [1, 41_000]]]);
    const doubled = await times(RATE, 7);
    const pauses = doubled.calls.filter((call) => call.section === 1).map((call, k, all) => (k === 0 ? 0 : call.at - all[k - 1]!.at - 1_000)).slice(1);
    assert.deepEqual(pauses, [1, 2, 4, 8, 16, 32, 64].map((n) => Math.min(PART_LONGEST_PAUSE_MS, PART_PAUSE_MS * n)));
    assert.deepEqual([doubled.read, doubled.value!.unread], [factsIn(sections), []]);
    // A connection dropped twice under one part, a minute into the call, is a call cut: its halves are asked.
    const dropped = await reading(sections, { of: (call) => (call.section === 1 && call.facts.length > 3 ? { fails: new ModelCallRetryable({}, { cause: new Error('TEST reset') }), seconds: 60 } : null) });
    assert.deepEqual([dropped.read, dropped.calls.filter((call) => call.section === 1).map((call) => call.facts.length)], [factsIn(sections), [5, 5, 3, 2]]);
});

// @lesson -- red with a connection refused at once read as a call cut (failed, `tookMs`): a provider out of reach for two minutes of the reading has every part
// halved to its lines and left, within a minute, and the document is written with what had come before, never tried again.
test('@lesson a provider out of reach for two minutes of a long document\'s reading is waited for, and every part is read once it is back', async () => {
    const sections = Array.from({ length: 4 }, (_, k) => section(String(k), [10, 10, 10, 10, 10, 10], 290));
    const away = new ModelCallRetryable({}, { cause: new Error('TEST refused') });
    const { read, value, calls, seconds } = await reading(sections, { of: (call) => (call.at > 0 && call.at < 140_000 ? { fails: away, seconds: 0.5 } : call.at === 0 && Number(call.facts[0]!.split('.')[1]) > 1 ? { fails: away, seconds: 20 } : null) });
    assert.deepEqual([read, value!.unread, value!.inPart, value!.failure], [factsIn(sections), [], [], null]);
    assert.ok(seconds > 140 && seconds < 220, `${seconds} s, ${calls.length} calls`);
});

// @lesson -- red with the calls the provider could not take counted among those the version is asked in (failed, `calls`): an account of few requests a
// minute spends them on refusals, and the rest of a long document is left unread with most of its time to come.
test('@lesson a provider that takes ten calls a minute, whatever wait it says, is asked for every part of a long document, within the job\'s time', async () => {
    const sections = Array.from({ length: 8 }, (_, k) => section(String(k), [5, 5, 5, 5, 5, 5], 500));
    const parts = partsOf(sections, MOST_PARTS).flat().length;
    for (const retryAfterMs of [null, 1_000, 6_000, 20_000]) {
        const taken: number[] = [];
        const { read, value, calls, seconds } = await reading(sections, { of: (call) => {
            while (taken.length > 0 && taken[0]! <= call.at - 60_000) taken.shift();
            if (taken.length < 10) { taken.push(call.at); return null; }
            return { fails: new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded', ...(retryAfterMs === null ? {} : { retryAfterMs }) }), seconds: 0.2 };
        } });
        assert.deepEqual([read, value!.unread, value!.inPart], [factsIn(sections), [], []], `a wait of ${retryAfterMs} ms: ${calls.length} calls in ${seconds} s`);
        assert.ok(parts > 40 && calls.length > parts && seconds < 400, `${parts} parts, ${calls.length} calls, ${seconds} s`);
    }
});

// @lesson -- red with a wait held past the job's time (failed, `wait >= leftMs`): the attempt ends with nothing written, where the other parts had come; red with
// a short wait at the time's end failing the try (`said > given - leftMs`): an account of five calls a minute has each try of a long document fail at its
// end, everything it read paid for and lost, and the last write what the first had.
test('@lesson a wait past the time left leaves the part unread on a job\'s last try, and before it, where it is longer than the reading has lasted, ends the try with the failure, whose wait the queue keeps', async () => {
    const sections = [section('a', [5]), section('b', [5])];
    const late = new ModelCallRetryable({ status: 429, retryAfterMs: 900_000 });
    const of = (call: Call) => (call.section === 1 ? { fails: late } : null);
    const last = await reading(sections, { triedAgain: false, of });
    assert.deepEqual([last.read, last.value!.unread, last.value!.failure], [factsIn([sections[0]!]), [1], late]);
    assert.equal((await reading(sections, { of })).error, late);
    // Five calls a minute, each refusal saying twenty seconds: what came in the time is given at the first try, and the rest told.
    const long = Array.from({ length: 8 }, (_, k) => section(String(k), [5, 5, 5, 5, 5, 5], 500));
    const taken: number[] = [];
    const few = await reading(long, { of: (call) => {
        while (taken.length > 0 && taken[0]! <= call.at - 60_000) taken.shift();
        if (taken.length < 5) { taken.push(call.at); return null; }
        return { fails: new ModelCallRetryable({ status: 429, retryAfterMs: 20_000 }), seconds: 0.2 };
    } });
    assert.ok(few.error === undefined && few.read.length >= 180 && few.read.length < 240 && few.value!.inPart.length > 0, `${few.read.length} facts of 240 at the first try, ${String(few.error)}`);
});

// @lesson -- red with the parts tried while nothing comes of any (failed, `read.length === 0`): a provider that is down is asked for the whole of the job's
// time, its other tries' too, where the queue's wait would let it come back.
test('@lesson where no part\'s call answers and each was tried, the reading ends with the most binding failure: the job is the queue\'s, as at a stage of one call', async () => {
    const sections = [section('a', [5]), section('b', [5]), section('c', [5])];
    const longer = new ModelCallRetryable({ status: 503, retryAfterMs: 7_000 });
    const down = await reading(sections, { of: (call) => ({ fails: call.section === 1 ? longer : RATE, seconds: 1 }) });
    assert.deepEqual([down.error, down.calls.length], [longer, 3]);
    assert.ok(down.seconds < 10, `${down.seconds} s`);
    const cut = await reading([section('a', [1])], { of: () => ({ fails: LEFT }) });
    assert.deepEqual([cut.error, cut.calls.length], [LEFT, 1], 'a part of one line, cut: nothing is left to ask');
});

// @lesson -- red with the most binding failure the try's whatever it is (next, failed, `passing`): one section the provider refuses for good, the others put off
// for a moment, fail the document for good, where its next try reads the others.
test('@lesson where one part is refused for good and the others were only put off or cut, none having come, the try ends with what another try may get past', async () => {
    const sections = [section('a', [5]), section('b', [5]), section('c', [5])];
    const refused = new ModelCallRefused({ status: 400, code: 'content_filter' });
    const busy = new ModelCallRetryable({ status: 429, retryAfterMs: 2_000 });
    const off = await reading(sections, { of: (call) => ({ fails: call.section === 0 ? refused : busy, seconds: 1 }) });
    assert.deepEqual([off.error, off.calls.length], [busy, 3]);
    const one = [passage(1, 1, 'f0')];
    const cut = await reading([section('a', [1]), one], { of: (call) => ({ fails: call.section === 0 ? refused : LEFT }) });
    assert.equal(cut.error, LEFT);
});

// @lesson -- red with the first share of the time taken whole (FIRST_SHARE): a part cut at the job's end leaves its halves none; red with a part begun that
// no call would bring in time: it is paid, and lost.
test('@lesson a part\'s first call has two thirds of the time left, its halves the rest; a part whose answer would not come in the time left is not asked, and told unread; with none read, the time\'s end is the failure', async () => {
    const sections = [section('a', [25, 25]), section('b', [25])];
    const { calls } = await reading(sections, { leftMs: 300_000, of: (call) => (call.facts.length > 15 && call.section === 1 ? { fails: LEFT, seconds: 200 } : null) });
    assert.deepEqual([...new Set(calls.filter((call) => call.at === 0).map((call) => call.timeoutMs))], [200_000]);
    assert.deepEqual([...new Set(calls.filter((call) => call.at === 200_000).map((call) => call.timeoutMs))], [100_000], 'the halves all that is left');
    // At 22 tokens a second an answer of 25 records takes 229 s: a second one does not come in 300.
    const dense = [section('a', [60], 40)];
    const slow = await reading(dense, { speed: 22, leftMs: 400_000 });
    assert.ok(slow.read.length > PART_RECORDS && slow.read.length < 60 && slow.seconds <= 400, `${slow.read.length} facts of 60 in ${slow.seconds} s`);
    assert.deepEqual([slow.value!.unread, slow.value!.inPart], [[], [0]], 'read in part, and told');
    assert.deepEqual(slow.calls.slice(1).map((call) => call.most < PART_RECORDS), slow.calls.slice(1).map(() => true), 'each asked for no more than comes in the time left');
    assert.ok((await reading(dense, { leftMs: 0 })).error instanceof RecordsOutOfTime);
});

// @lesson -- red with the bound shared by whoever comes first (`most`): a version's last sections find no room, and the text is not read to its end.
test('@lesson a version\'s bound is shared by its parts: every one is asked for as many records as leaves room for the others\', none past it is asked, and what is not is told', async () => {
    const sections = Array.from({ length: 4 }, (_, k) => section(String(k), [20, 20], 40));
    const { calls, read, value } = await reading(sections, { bound: 40 });
    const parts = calls.filter((call) => call.at === 0);
    assert.ok(parts.every((call) => call.most === Math.floor(40 / parts.length)), 'as many each');
    assert.deepEqual([read.length, value!.inPart], [40, [0, 1, 2, 3]], 'as many as the bound, each section\'s first, and the rest told');
    assert.ok(calls.length < MOST_CALLS);
    // Where the first parts give less, what they leave is the others': the dense one is read on, to the bound and no further.
    const uneven = await reading([section('a', [1]), section('b', [100], 29)], { bound: 40 });
    assert.deepEqual([uneven.read.length, uneven.value!.inPart], [40, [1]]);
});

// @lesson -- red with the room that is left taken by whoever comes first (next, `share`): near the bound what is left of each part waits for the answer of
// the one before it, and a version as full as its bound comes long after one that is fuller; red with a part's rest asked before another part's first.
test('@lesson near the bound what is left of the parts is asked at once, once the calls under way have ended, each for its share of the room: a version whose records just fit comes a few short answers after one that states more', async () => {
    // Forty-eight parts, each asked for ten records first: sixteen of them state twelve.
    const fitting = Array.from({ length: 8 }, (_, k) => section(String(k), [12, 12, 9, 9, 9, 8], 240));
    const fuller = Array.from({ length: 8 }, (_, k) => section(String(k), [12, 12, 12, 12, 12, 12], 240));
    const [just, more] = [await reading(fitting), await reading(fuller)];
    assert.deepEqual([just.read, just.value!.inPart, more.read.length, more.calls.length], [factsIn(fitting), [], 480, 48]);
    // Each rest asked for its two records and the one it gives again; then, of the line each stopped at, whether it states more, as many at once as there is room.
    assert.deepEqual(just.calls.slice(48).map(({ most }) => most), [...Array.from({ length: 16 }, () => 3), ...Array.from({ length: 16 }, () => 2)]);
    assert.ok(just.seconds < more.seconds + (2 + 200 * 3 / 90) + 2 * (2 + 200 / 90) + 1, `${just.seconds} s and ${more.seconds} s`);
    assert.deepEqual(more.calls.map(({ most }) => most), Array.from({ length: 48 }, () => 10), 'every part\'s first call, and no part\'s rest before it');
});

// @lesson -- red with what is left asked for from where the last record's words end (leftOf): of a line that states two facts, and of which an answer that
// stopped gave the first, the other is in no record, and nobody is told; red with the records given twice both kept (settled).
test('@lesson a line on which a full answer stops is read again with what follows it, its records the later answer\'s: of lines of one to four facts each fact is read once, whatever line an answer stops on', async () => {
    const two = [passage(1, 1, Array.from({ length: 20 }, (_, line) => `a${line} + b${line}`).join('\n'))];
    const { read, calls, value } = await reading([two]);
    assert.deepEqual([read, value!.inPart], [factsIn([two]), []]);
    assert.deepEqual(calls[1]!.facts.slice(0, 3), ['a12', 'b12', 'a13'], 'the twenty-fifth record was the thirteenth line\'s first');
    // Lines of one to four facts, by a generator of its own, in one to three sections.
    let seed = 7;
    const drawn = (n: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
    for (let round = 0; round < 60; round += 1) {
        const text = (name: string) => Array.from({ length: 5 + drawn(60) }, (_, line) => Array.from({ length: 1 + drawn(4) }, (_fact, k) => `${name}.${line}.${k}`).join(' + ')).join('\n');
        const sections = Array.from({ length: 1 + drawn(3) }, (_, at) => [passage(1, 1, text(`s${at}p1`)), passage(2, 1, text(`s${at}p2`))]);
        const drawnRound = await reading(sections, { bound: 2_000 });
        assert.deepEqual([drawnRound.read, drawnRound.value!.inPart, drawnRound.value!.unread], [factsIn(sections), [], []], `round ${round}`);
    }
});

// @lesson -- red with an answer whose records are for the most part of its last line read again for ever, or given up: the line is asked for again and again,
// each time to the same record; red with what it may leave unread not told; red with the records of that line lost where what was left did not answer.
test('@lesson a line of more facts than an answer holds is read as far as one goes, and told; and where what an answer left is not read, its records of that line stay', async () => {
    const wide = [passage(1, 1, [Array.from({ length: 40 }, (_, k) => `w${k}`).join(' + '), 'x1', 'x2'].join('\n'))];
    const { read, calls, value } = await reading([wide]);
    assert.deepEqual([read, value!.inPart, calls.length], [[...Array.from({ length: PART_RECORDS }, (_, k) => `w${k}`), 'x1', 'x2'], [0], 2]);
    const two = [passage(1, 1, Array.from({ length: 20 }, (_, line) => `a${line} + b${line}`).join('\n'))];
    const refused = await reading([two], { of: (_, nth) => (nth > 1 ? { fails: new ModelCallRefused({ status: 400, code: 'content_filter' }) } : null) });
    assert.deepEqual([refused.read, refused.value!.inPart], [factsIn([two]).slice(0, PART_RECORDS), [0]]);
    // So too where it was read, and no time was left to mask what came of it.
    let maskings = 0;
    const late = await reading([two], { units: MASKED_TOGETHER, masked: () => (++maskings === 2 ? new PartTooLate() : undefined) });
    assert.deepEqual([late.read, late.value!.inPart, late.calls.length], [factsIn([two]).slice(0, PART_RECORDS), [0], 2]);
});

// @lesson -- red with the parts of a section asked together: the provider holds nothing of what they share yet, and each pays for the whole section.
test('@lesson where the provider keeps what calls share, a section\'s first part goes before its others by the lead, every section\'s first at once; where it does not, none waits', async () => {
    const sections = [section('a', [25, 25, 25], 110), section('b', [25, 25], 110)];
    const led = (await reading(sections, { leadMs: 5_000 })).calls;
    assert.deepEqual([led.filter((call) => call.at === 0).map((call) => call.section), led.filter((call) => call.at === 5_000).length], [[0, 1], 3]);
    assert.equal((await reading(sections)).calls.filter((call) => call.at === 0).length, 5);
    // The first refused for a moment before the others are asked: they may answer, and are; then it is asked again.
    const refused = await reading(sections.slice(0, 1), { leadMs: 5_000, of: (_, nth) => (nth === 1 ? { fails: RATE, seconds: 1 } : null) });
    assert.deepEqual(refused.read, factsIn(sections.slice(0, 1)));
});

// @lesson -- red with the reading ended by it (endsAll, without PartTooLate): the records of the parts that were masked in time are lost with it.
test('@lesson a part whose records no time is left to mask is unread, told; an answer at its most that rests on no words of its part leaves what follows unread', async () => {
    const sections = [section('a', [5]), section('b', [5])];
    const late = await reading(sections, { masked: (at) => (at === 1 ? new PartTooLate() : undefined) });
    assert.deepEqual([late.read, late.value!.unread, late.value!.failure], [factsIn([sections[0]!]), [1], null]);
    assert.ok((await reading(sections, { masked: () => new PartTooLate() })).error instanceof RecordsOutOfTime);
    const unsaid = await reading([section('a', [40]), section('b', [5])], { unquoting: true });
    assert.deepEqual([unsaid.read.length, unsaid.value!.inPart, unsaid.calls.length], [PART_RECORDS + 5, [0], 2]);
});

// @lesson -- red with a part given up with nobody told (`left`), or with a record that a half or a rest gives again kept beside the first (settled), in some order
// of calls that no lesson above writes down.
test('@lesson whatever fails, and whenever, the reading ends, with no fact twice and each in the text\'s order, the section of every one missing told, and no wait of its own left', async () => {
    let seed = 17;
    const drawn = (n: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
    const ended = { whole: 0, short: 0, failed: 0 };
    for (let round = 0; round < 150; round += 1) {
        const sections = Array.from({ length: 1 + drawn(6) }, (_, at) => Array.from({ length: 1 + drawn(4) }, (_passage, k) => passage(k + 1, 1, Array.from({ length: 1 + drawn(24) },
            (_line, line) => Array.from({ length: 1 + drawn(drawn(20) === 0 ? 30 : 2) }, (_fact, fact) => `s${at}p${k}l${line}f${fact}`).join(' + ')).join('\n'))));
        // Of a hundred calls, as many as a round draws fail, each in one of the ways there are; and in some rounds the provider is out of reach for a while, or takes few a minute.
        const [failing, minute, from, until] = [drawn(2) * drawn(40), drawn(4) === 0 ? 5 + drawn(20) : Number.POSITIVE_INFINITY, drawn(200_000), drawn(2) * drawn(300_000)];
        const taken: number[] = [];
        const { value, error, left } = await reading(sections, {
            bound: drawn(5) === 0 ? 30 + drawn(200) : 480, leftMs: 100_000 + drawn(400_000), speed: 30 + drawn(80), leadMs: drawn(2) * 5_000, triedAgain: drawn(2) === 0,
            units: 50 + drawn(900), masking: drawn(20), masked: () => (drawn(60) === 0 ? new PartTooLate() : undefined),
            of: (call) => {
                if (call.at >= from && call.at < from + until) return { fails: new ModelCallRetryable({}, { cause: new Error('TEST refused') }), seconds: 0.3 };
                while (taken.length > 0 && taken[0]! <= call.at - 60_000) taken.shift();
                if (taken.length >= minute) return { fails: new ModelCallRetryable({ status: 429, retryAfterMs: 1_000 * (1 + drawn(40)) }), seconds: 0.2 };
                taken.push(call.at);
                const ways: readonly Fails[] = [{ fails: LEFT, seconds: 30 + drawn(200) }, { fails: new UnusableModelOutput(), seconds: 20 }, { fails: RATE, seconds: 1 }, { fails: new ModelCallRetryable({ status: 500 }), seconds: 2 },
                    { fails: new ModelCallRetryable({}, { cause: new Error('TEST reset') }), seconds: 1 + drawn(90) }, { fails: new ModelCallRefused({ status: 400 }), seconds: 2 }];
                return drawn(100) < failing ? ways[drawn(ways.length)]! : null;
            },
        });
        assert.equal(left, 0, `round ${round}: no wait outlives the reading`);
        if (value === undefined) { assert.ok(error instanceof Error); ended.failed += 1; continue; }
        const facts = sections.flatMap((of, at) => factsIn([of]).map((fact) => `${at} ${fact}`));
        const given = value.parts.flatMap(({ at, read }) => read.records.map((record) => `${at} ${record.statement}`));
        const told = new Set([...value.unread, ...value.inPart].map(String));
        const held = new Set(given);
        assert.deepEqual(given, facts.filter((fact) => held.has(fact)), `round ${round}: each once, in the text's order`);
        assert.deepEqual(facts.filter((fact) => !held.has(fact) && !told.has(fact.split(' ')[0]!)), [], `round ${round}: missing, and its section not told`);
        if (told.size === 0) ended.whole += 1; else ended.short += 1;
    }
    assert.ok(ended.whole > 10 && ended.short > 30 && ended.failed > 2, `the control: the rounds end every way, ${JSON.stringify(ended)}`);
});
