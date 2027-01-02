// The reading of a version's sections (sectionParts.ts), on a clock of its own and a provider a lesson scripts (testing/reading.ts): a line of a passage states a
// fact, or several with a plus between them; and a call answers once it is whole, after the seconds its records take to be written. What each way of not
// answering costs, what is asked again and how, when nothing more is asked, and what is told unread.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    ModelCallDeferred, ModelCallMisconfigured, ModelCallRefused, ModelCallRetryable, ModelCallStopped, ModelCallTimedOut, UnusableModelOutput,
} from '../../../../../packages/model-client/src/index.ts';
import { PART_RECORDS, STATED_SHARE } from './records.ts';
import { MOST_CALLS, PARTS_AT_ONCE, PART_LEAD_MS, PART_LONGEST_PAUSE_MS, PART_PAUSE_MS, PartTooLate, RecordsOutOfTime } from './sectionParts.ts';
import { passage } from './testing/fixtures.ts';
import { drawing, everyFact, importing, reading, type Call, type Fact, type Fails } from './testing/reading.ts';
import { DerivedPastBounds, type SourcePassage } from './types.ts';

/** A section of passages of as many facts each, a line a fact, of `chars` characters a line. */
const section = (name: string, facts: readonly number[], chars = 60): SourcePassage[] =>
    facts.map((n, k) => passage(k + 1, 1, Array.from({ length: n }, (_, line) => `${name}.${k}.${line} `.padEnd(chars, '.')).join('\n')));
/** One of a single passage, its lines as they are given. */
const lines = (...written: readonly string[]): SourcePassage[] => [passage(1, 1, written.join('\n'))];
const numbered = (n: number, name: string): string[] => Array.from({ length: n }, (_, k) => `${name}${k}`);
const [LEFT, RATE] = [new ModelCallRetryable({}, { cause: new ModelCallTimedOut(1) }), new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded' })];
/** The seconds of an answer of `n` records, at 90 tokens a second. */
const secondsOf = (n: number): number => 2 + 200 * n / 90;

// @lesson -- red with a section cut in parts before anything is known of it: a document of few facts is as many calls as its text makes parts, each paying to
// read the section whole.
test('@lesson a section that states no more than an answer holds is read in one call, whole, and a document of them in as many calls as it has sections, all at once', async () => {
    const sections = [section('a', [3, 9, 0, 12], 500), section('b', [PART_RECORDS - 1], 700), section('c', [1])];
    const { calls, read, value, seconds } = await reading(sections, { leadMs: PART_LEAD_MS });
    assert.deepEqual([read, value!.unread, value!.inPart, value!.failure], [everyFact(sections), [], [], null]);
    assert.deepEqual(calls.map(({ section: at, whole, most, shared, at: began }) => [at, whole, most, shared, began]), [0, 1, 2].map((at) => [at, true, PART_RECORDS, false, 0]));
    assert.equal(Math.round(seconds), Math.round(secondsOf(24)), 'as long as the longest of them');
});

// @lesson -- red with what an answer leaves asked for in one call (leftBy's parts): a dense section is answers one after the other; red with a fact of the line an
// answer stops on given again by the next call (readSections, `written`), or kept twice (gather).
test('@lesson where an answer stops at the records it was asked for, what it leaves is asked for in parts, all at once, from the line it stops on: each fact once, in the text\'s order, after two answers\' time', async () => {
    const sections = [section('a', [30, 30, 60]), section('b', [10, 10])];
    const { read, seconds, calls, value } = await reading(sections);
    assert.deepEqual([read, value!.unread, value!.inPart], [everyFact(sections), [], []], 'every fact, none twice, in the text\'s order');
    const next = calls.slice(2);
    assert.ok(next.length === 6 && next.every((call) => call.section === 0 && !call.whole && call.shared && call.most === PART_RECORDS && call.at === next[0]!.at), `${next.length} calls at once`);
    assert.deepEqual([next[0]!.facts[0], next[0]!.written], [read[24], [read[24]]], 'from the line of the twenty-fifth record, which is told as written');
    assert.ok(seconds <= secondsOf(PART_RECORDS) + secondsOf(18), `${seconds} s, where a section whole would take ${secondsOf(120)}`);
    assert.equal((await reading(sections.slice(0, 1))).calls.length, 7, 'and so of a section alone');
});

// @lesson -- red with what a full answer passed over taken for lines that state nothing (leftBy, `left`): five facts are in no record, and nobody is told.
test('@lesson what a full answer passed over is asked for with what follows it: of a model that takes the first twenty-four and the last, every fact is read', async () => {
    const sections = [section('a', [30])];
    const { read, calls, value } = await reading(sections, { gives: (shown, call) => (call.whole ? [...shown.slice(0, 24), shown.at(-1)!] : shown.filter(({ statement }) => !call.written.includes(statement))) });
    assert.deepEqual([read, value!.inPart, calls.length], [everyFact(sections), [], 2]);
    assert.deepEqual(calls[1]!.facts, everyFact(sections).slice(24), 'the five between them, and the last');
});

// @lesson -- red with an answer that had room taken to have read its section (take, `room`): asked for twenty-five records, a model leaves out the table that would
// pass them, goes on to what follows, and its rows are in no record, with nobody told; red with a table that states nothing asked for for as long as there are calls.
test('@lesson a table that a section\'s answer left out, of more rows than it had room for, is asked for on its own and read; one left out again states nothing, and is asked for no more', async () => {
    const table = (ordinal: number, rows: number, name: string): SourcePassage => ({ ...passage(ordinal, 1, numbered(rows, name).join('\n')), isTable: true });
    const text = [passage(1, 1, numbered(8, 'a').join('\n')), table(2, 30, 't'), passage(3, 1, numbered(6, 'b').join('\n'))];
    const of = (...names: readonly string[]) => (shown: readonly Fact[]) => shown.filter(({ statement }) => names.includes(statement[0]!));
    const whole = (gives: (shown: readonly Fact[]) => readonly Fact[], then: (shown: readonly Fact[]) => readonly Fact[]) => (shown: readonly Fact[], call: Call) => (call.whole ? gives(shown) : then(shown));
    const read = await reading([text], { gives: whole(of('a', 'b'), of('t')) });
    assert.deepEqual([read.read, read.value!.inPart, read.calls.map((call) => call.facts.length)], [everyFact([text]), [], [44, 30, 6]]);
    for (const bound of [480, 16]) {
        const none = await reading([text], { bound, gives: of('a', 'b') });
        assert.deepEqual([none.read.length, none.value!.inPart, none.calls.length], [14, [], 2], `a bound of ${bound}`);
    }
    assert.equal((await reading([text], { gives: of() })).calls.length, 1, 'one that gave nothing at all went on to nothing');
    // Rows that it had room for, and chose not to write, are none.
    const few = [text[0]!, table(2, 11, 't'), text[2]!];
    assert.deepEqual([(await reading([few], { gives: of('a', 'b') })).calls.length, (await reading([few], { gives: of('a') })).calls.length], [1, 1]);
});

// @lesson -- red with a line that half of an answer's records rest on begun past them (leftBy, `restsOn`): of the facts it states those the answer had no room
// for are asked of nobody; red with them asked for and nobody told which are written: the model gives the first ones again.
test('@lesson the line an answer stops on is asked for again whole, however many of its records rest there, its facts already written told: lines of more facts than an answer holds are read to their end', async () => {
    const half = lines(...numbered(13, 'a'), numbered(20, 'w').join(' + '), ...numbered(3, 'z'));
    const first = await reading([half]);
    assert.deepEqual([first.read, first.value!.inPart], [everyFact([half]), []]);
    assert.deepEqual([first.calls[1]!.facts[0], first.calls[1]!.written], ['w0', numbered(12, 'w')], 'twelve of the twenty-five on the last line');
    const wide = lines(numbered(70, 'w').join(' + '), 'x1', 'x2');
    for (const byLine of [false, true]) {
        const { read, value, calls } = await reading([wide], { byLine });
        assert.deepEqual([read, value!.inPart, calls.filter((call) => call.facts.includes('w0')).map((call) => call.written.length)], [everyFact([wide]), [], [0, 25, 50]], `each fact resting on ${byLine ? 'the line' : 'its own words'}`);
    }
    // Lines of one to four facts, drawn, in one to three sections, whatever line an answer stops on.
    const drawn = drawing(7);
    for (let round = 0; round < 60; round += 1) {
        const text = (name: string) => Array.from({ length: 5 + drawn(60) }, (_, line) => Array.from({ length: 1 + drawn(4) }, (_fact, k) => `${name}.${line}.${k}`).join(' + ')).join('\n');
        const sections = Array.from({ length: 1 + drawn(3) }, (_, at) => [passage(1, 1, text(`s${at}p1`)), passage(2, 1, text(`s${at}p2`))]);
        const one = await reading(sections, { bound: 2_000 });
        assert.deepEqual([one.read, one.value!.inPart, one.value!.unread], [everyFact(sections), [], []], `round ${round}`);
    }
});

// @lesson -- red with the words an answer that brought nothing new stops on asked for once more (take, `brought`): the same records come for as long as there are calls.
test('@lesson a model that gives the records written already once more is not asked for the same words for ever: they are given up, told, and what follows them is read', async () => {
    const wide = lines(numbered(40, 'w').join(' + '), 'x1', 'x2');
    const again = await reading([wide], { byLine: true, gives: (shown) => shown });
    assert.deepEqual([again.read, again.value!.inPart, again.calls.length], [[...numbered(PART_RECORDS, 'w'), 'x1', 'x2'], [0], 4]);
    // So too where the words it stops on are some of its part, and the rest is read to its end.
    const some = lines(...numbered(20, 'a'), ...numbered(4, '- nothing '), numbered(30, 'w').join(' + '), 'x1', 'x2');
    const given = await reading([some], { byLine: true, gives: (shown) => shown.filter(({ statement }) => !statement.startsWith('-')) });
    assert.deepEqual([given.read, given.value!.inPart, given.calls.length], [[...numbered(20, 'a'), ...numbered(PART_RECORDS, 'w'), 'x1', 'x2'], [0], 4]);
    // Records that rest on no words of the text: what was read is not known, and all of it is asked for again, those records told, while they are new.
    const text = [section('a', [40]), section('b', [5])];
    const unsaid = await reading(text, { unquoting: true });
    assert.deepEqual([[...unsaid.read].sort(), unsaid.value!.inPart, unsaid.calls.map((call) => call.facts.length)], [[...everyFact(text)].sort(), [], [40, 5, 40]]);
    const same = await reading(text, { unquoting: true, gives: (shown) => shown });
    assert.deepEqual([same.read.length, same.value!.inPart, same.calls.length], [PART_RECORDS + 5, [0], 3]);
});

// @lesson -- red with a section's answers masked as they come: a section read in six calls is six derived writes, and a later masking, which names 64 writes at the
// most, reads the records of a sixth as many documents; red with every section held to the last one's end.
test('@lesson a section\'s answers are masked together, once none of its calls is left, whatever the others still wait for; and each masking is told when every section has answered', async () => {
    const { maskings, read } = await reading([section('a', [120]), section('b', [5]), section('c', [30])], { masking: 3 });
    const at = (n: number) => Math.round(n * 1_000);
    assert.deepEqual(maskings.map(({ section: of, records, at: began }) => [of, records, Math.round(began)]), [[1, 5, at(secondsOf(5))], [2, 30, at(secondsOf(PART_RECORDS) + secondsOf(5))], [0, 120, at(secondsOf(PART_RECORDS) + secondsOf(16))]]);
    assert.equal(read.length, 155);
    assert.deepEqual(maskings.map(({ answeredAll }) => Math.round(answeredAll()!)), maskings.map(() => maskings.at(-1)!.at).map(Math.round), 'once the last has');
});

// @lesson -- red with a cut call asked again whole: it is cut as often as it is asked, and its facts are lost; red with its parts asked for as many records each
// (failed, `most`): a part as dense takes as long as the whole did.
test('@lesson a call that is cut, or whose answer no JSON reads, is asked again in smaller parts, each for half as many records, and no part that answered is asked again', async () => {
    const sections = [section('a', [24], 400), section('b', [24])];
    for (const fails of [LEFT, new ModelCallRetryable({ status: 504 }), new UnusableModelOutput()]) {
        const { read, calls, value } = await reading(sections, { of: (call) => (call.section === 0 && call.whole ? { fails } : null) });
        assert.deepEqual([read, value!.unread, value!.inPart], [everyFact(sections), [], []]);
        const again = calls.slice(2);
        assert.ok(again.length === Math.ceil(24 * 401 / 3_000) && again.every((call) => call.section === 0 && call.most === Math.ceil(PART_RECORDS / 2)), `${again.length} parts`);
        assert.deepEqual(again.flatMap((call) => call.facts), everyFact([sections[0]!]));
    }
});

// @lesson -- red with a cut part given up at once, or cut for ever: what one line holds is asked once more alone, then is unread and told.
test('@lesson a part cut whatever it is cut to ends at its lines: those that answer are read, the one that never does is left, and its section is told read in part', async () => {
    const sections = [section('a', [12]), section('b', [6])];
    const { read, value, calls } = await reading(sections, { of: (call) => (call.facts.some((fact) => fact.startsWith('a.0.7 ')) ? { fails: LEFT, seconds: 20 } : null) });
    assert.deepEqual(read, everyFact(sections).filter((fact) => !fact.startsWith('a.0.7 ')));
    assert.deepEqual([value!.unread, value!.inPart, value!.failure], [[], [0], LEFT]);
    assert.ok(calls.length <= 2 + 2 * 4, `${calls.length} calls: as many as halving twelve lines takes`);
});

// @lesson -- red with a refusal failing the version (failed, without ModelCallRefused's branch): one section the provider refuses leaves the document with
// no record at all; red with it asked again in smaller parts: the same text is refused as often as it is cut.
test('@lesson a part refused for good is left unread and told, asked for once, and the others\' records are given', async () => {
    const sections = [section('a', [5]), section('b', [5]), section('c', [60])];
    const refused = new ModelCallRefused({ status: 400, code: 'content_filter' });
    const { read, value, calls } = await reading(sections, { of: (call) => (call.section === 1 || (call.section === 2 && call.facts.some((fact) => fact.startsWith('c.0.59 '))  && !call.whole) ? { fails: refused } : null) });
    const last = calls.filter((call) => call.section === 2).at(-1)!.facts.filter((fact) => !calls.at(-1)!.written.includes(fact));
    assert.deepEqual(read, everyFact(sections).filter((fact) => !fact.startsWith('b') && !last.includes(fact)));
    assert.deepEqual([value!.unread, value!.inPart, value!.failure, calls.length], [[1], [2], refused, 5]);
    // Of every section, the reading fails as its call did: the job is refused, as one of a single section is.
    const all = await reading(sections, { of: () => ({ fails: refused }) });
    assert.deepEqual([all.error, all.calls.length], [refused, 3]);
});

// @lesson -- red with any of them met as a part's own (endsAll): a spent quota is asked of each part left, and the stage writes what it read as if the
// rest had nothing to say.
test('@lesson a quota spent, a key refused, a tenant\'s stop, the masker\'s refusal and the job\'s end are no part\'s failure: nothing more is asked, and the reading ends with it, whatever came', async () => {
    const sections = [section('a', [100]), section('b', [100]), section('c', [3])];
    for (const fails of [new ModelCallDeferred({ status: 429, code: 'insufficient_quota' }), new ModelCallMisconfigured({ status: 401 }), new ModelCallStopped({ status: 403 }), new DerivedPastBounds('content_too_long'), new Error('TEST the job ends')]) {
        const { error, calls, left, value } = await reading(sections, { leadMs: PART_LEAD_MS, of: (_, nth) => (nth === 4 ? { fails, seconds: 3 } : null) });
        assert.deepEqual([error, value], [fails, undefined]);
        assert.ok(calls.length <= 5, `${calls.length} calls: those begun before it`);
        assert.equal(left, 0, 'no wait of the reading outlives it');
    }
    const masker = await reading(sections, { masked: (at) => (at === 2 ? new DerivedPastBounds('content_too_long') : undefined) });
    assert.deepEqual([masker.error instanceof DerivedPastBounds, masker.calls.length], [true, 3], 'the first answers, which were under way, leave nothing to ask');
});

// @lesson -- red with a rate met as a part's end: the facts of a part the provider could not take for a second are lost; red with the wait it said not
// kept: the part is refused again at once.
test('@lesson a part the provider could not take is asked again whole, after the wait its answer said or a pause that doubles', async () => {
    const sections = [section('a', [5]), section('b', [5])];
    const times = (fails: unknown, failures: number) => reading(sections, { of: (call) => (call.section === 1 && failures-- > 0 ? { fails, seconds: 1 } : null) });
    const said = await times(new ModelCallRetryable({ status: 429, retryAfterMs: 40_000 }), 1);
    assert.deepEqual([said.read, said.calls.map((call) => [call.section, call.at])], [everyFact(sections), [[0, 0], [1, 0], [1, 41_000]]]);
    const doubled = await times(RATE, 7);
    const pauses = doubled.calls.filter((call) => call.section === 1).map((call, k, all) => (k === 0 ? 0 : call.at - all[k - 1]!.at - 1_000)).slice(1);
    assert.deepEqual(pauses, [1, 2, 4, 8, 16, 32, 64].map((n) => Math.min(PART_LONGEST_PAUSE_MS, PART_PAUSE_MS * n)));
    assert.deepEqual([doubled.read, doubled.value!.unread], [everyFact(sections), []]);
    // A connection dropped twice under one part, a minute into the call, is a call cut: its smaller parts are asked.
    const dropped = await reading(sections, { of: (call) => (call.section === 1 && call.facts.length > 3 ? { fails: new ModelCallRetryable({}, { cause: new Error('TEST reset') }), seconds: 60 } : null) });
    assert.deepEqual([dropped.read, dropped.calls.filter((call) => call.section === 1).map((call) => call.facts.length)], [everyFact(sections), [5, 5, 2, 3]]);
});

// @lesson -- red with a connection refused at once read as a call cut (failed, `tookMs`): a provider out of reach for two minutes of the reading has every part
// cut to its lines and left, within a minute; red with the reading over where nothing has come yet: a provider away as the first call goes out leaves a document
// that was paid its types to be tried, and paid, again.
test('@lesson a provider out of reach for two minutes of a document\'s reading is waited for, whether something had come before or nothing, and every part is read once it is back', async () => {
    const sections = Array.from({ length: 4 }, (_, k) => section(String(k), [40]));
    const away = new ModelCallRetryable({}, { cause: new Error('TEST refused') });
    for (const from of [0, 30_000]) {
        const { read, value, calls, seconds } = await reading(sections, { of: (call) => (call.at >= from && call.at < from + 140_000 ? { fails: away, seconds: 0.5 } : null) });
        assert.deepEqual([read, value!.unread, value!.inPart, value!.failure], [everyFact(sections), [], [], null]);
        assert.ok(seconds > 140 && seconds < 340, `${seconds} s, ${calls.length} calls`);
    }
    const gone = await reading(sections, { of: () => ({ fails: away, seconds: 0.5 }) });
    assert.deepEqual([gone.error, gone.seconds > 450 && gone.seconds < 500], [away, true], 'for as long as there is time');
});

// @lesson -- red with a section asked for in parts before anything is known of it (sectionParts.ts, `waiting`): documents whose every section one answer holds cost
// their account five times the tokens, and the import comes minutes later; red with a part the account refused taken for read, or left at once.
test('@lesson an import held to its account\'s tokens of a minute asks a section that one answer holds for once, and ends when the account lets one call a section end; a dense one waits for its parts, every fact read', async () => {
    const imported = (facts: number) => Array.from({ length: 12 }, (_, d) => Array.from({ length: 8 }, (_s, k) => section(`d${d}s${k}-`, [facts])));
    const account = { places: 3, tokens: 10_000, perMinute: 400_000 };
    const thin = await importing(imported(10), account);
    assert.deepEqual(thin.read.map(({ facts, over }) => [facts, over.unread, over.inPart]), imported(10).map((sections) => [everyFact(sections), [], []]));
    // Ninety-six calls, forty a minute: the last sixteen go in the third, and answer within it.
    assert.deepEqual([thin.calls, thin.seconds < 180], [96, true], `${thin.calls} calls, ${thin.seconds} seconds, ${thin.refused} refused`);
    const dense = await importing(imported(50), account);
    assert.deepEqual(dense.read.map(({ facts, over }) => [facts, over.unread, over.inPart]), imported(50).map((sections) => [everyFact(sections), [], []]));
    assert.ok(dense.refused > 0 && dense.calls <= 96 * 3 && dense.seconds < 60 * Math.ceil(dense.calls / 40) + 120, `${dense.calls} calls, ${dense.seconds} seconds, ${dense.refused} refused`);
});

// @lesson -- red with the calls the provider could not take counted among those the version is asked in (failed, `calls`): an account of few requests a
// minute spends them on refusals, and the rest of a long document is left unread with most of its time to come.
test('@lesson a provider that takes ten calls a minute, whatever wait it says, is asked for every part of a long document, within the job\'s time', async () => {
    const sections = Array.from({ length: 8 }, (_, k) => section(String(k), [55]));
    for (const retryAfterMs of [null, 1_000, 6_000, 20_000]) {
        const taken: number[] = [];
        const { read, value, calls, seconds } = await reading(sections, { of: (call) => {
            while (taken.length > 0 && taken[0]! <= call.at - 60_000) taken.shift();
            if (taken.length < 10) { taken.push(call.at); return null; }
            return { fails: new ModelCallRetryable({ status: 429, code: 'rate_limit_exceeded', ...(retryAfterMs === null ? {} : { retryAfterMs }) }), seconds: 0.2 };
        } });
        assert.deepEqual([read, value!.unread, value!.inPart], [everyFact(sections), [], []], `a wait of ${retryAfterMs} ms: ${calls.length} calls in ${seconds} s`);
        assert.ok(calls.length > 24 && seconds < 400, `${calls.length} calls, ${seconds} s`);
    }
    const hours = await reading([section('a', [3])], { leftMs: 7_200_000, of: (call) => (call.at < 6_000_000 ? { fails: new ModelCallRetryable({ status: 503 }), seconds: 0.1 } : null) });
    assert.ok(hours.read.length === 3 && hours.calls.length > MOST_CALLS, `the refusals of hours are none of the calls it is asked in: ${hours.calls.length}`);
});

// @lesson -- red with the calls of a version not bounded (run, MOST_CALLS): one whose every answer is cut is asked for line by line, a thousand calls paid for nothing.
test('@lesson a version whose every call is cut is asked in MOST_CALLS calls at the most, and ends with the failure', async () => {
    const { calls, error } = await reading(Array.from({ length: 8 }, (_, k) => section(String(k), [60])), { of: () => ({ fails: LEFT, seconds: 1 }) });
    assert.deepEqual([calls.length, error], [MOST_CALLS, LEFT]);
});

// @lesson -- red with a wait held past the job's time (failed, `wait >= leftMs`): the attempt ends with nothing written, where the other parts had come; red with
// a short wait at the time's end failing the try (`said > whole - leftMs`): an account of few calls a minute has each try of a long document fail at its
// end, everything it read paid for and lost, and the last write what the first had.
test('@lesson a wait past the time left leaves the part unread on a job\'s last try, and before it, where it is longer than the reading has lasted, ends the try with the failure, whose wait the queue keeps', async () => {
    const sections = [section('a', [5]), section('b', [5])];
    const late = new ModelCallRetryable({ status: 429, retryAfterMs: 900_000 });
    const of = (call: Call) => (call.section === 1 ? { fails: late } : null);
    const last = await reading(sections, { triedAgain: false, of });
    assert.deepEqual([last.read, last.value!.unread, last.value!.failure], [everyFact([sections[0]!]), [1], late]);
    assert.equal((await reading(sections, { of })).error, late);
    // Three calls a minute, each refusal saying twenty seconds: what came in the time is given at the first try, and the rest told.
    const long = Array.from({ length: 8 }, (_, k) => section(String(k), [55]));
    const taken: number[] = [];
    const few = await reading(long, { of: (call) => {
        while (taken.length > 0 && taken[0]! <= call.at - 60_000) taken.shift();
        if (taken.length < 3) { taken.push(call.at); return null; }
        return { fails: new ModelCallRetryable({ status: 429, retryAfterMs: 20_000 }), seconds: 0.2 };
    } });
    assert.ok(few.error === undefined && few.read.length > 200 && few.read.length < 440 && few.value!.inPart.length > 0, `${few.read.length} facts of 440 at the first try, ${String(few.error)}`);
});

// @lesson -- red with the most binding failure the try's whatever it is (next, failed, `passing`): one section the provider refuses for good, the others out of
// reach for the whole of the time, fail the document for good, where its next try reads the others.
test('@lesson where nothing comes of any section, the reading ends with what another try may get past, if anything was, else with the most binding of its failures', async () => {
    const [refused, cut] = [new ModelCallRefused({ status: 400, code: 'content_filter' }), lines('f0')];
    const both = await reading([cut, lines('f1')], { of: (call) => ({ fails: call.section === 0 ? refused : LEFT }) });
    assert.deepEqual([both.error, both.calls.length], [LEFT, 2], 'a section of one line, cut: nothing is left to ask');
    const [longer, busy] = [3_000, 2_000].map((retryAfterMs) => new ModelCallRetryable({ status: 503, retryAfterMs }));
    const off = await reading([cut, lines('f1'), lines('f2')], { leftMs: 8_000, of: (call) => ({ fails: call.section === 0 ? refused : call.section === 1 ? longer : busy, seconds: 1 }) });
    assert.equal(off.error, longer);
});

// @lesson -- red with the first share of the time taken whole (FIRST_SHARE): a call cut at the job's end leaves its smaller parts none; red with a call begun that
// would not come in time (run, `pace`): it is paid, and lost.
test('@lesson a call has two thirds of the time left, the smaller parts of one cut the rest; one whose answer would not come in the time left is not made, its part told unread; with none read, the time\'s end is the failure', async () => {
    const sections = [section('a', [25, 25]), section('b', [24])];
    const { calls } = await reading(sections, { leftMs: 300_000, of: (call) => (call.section === 1 && call.whole ? { fails: LEFT, seconds: 190 } : null) });
    assert.deepEqual(calls.filter((call) => call.at === 0).map((call) => call.timeoutMs), [200_000, 200_000]);
    assert.deepEqual([...new Set(calls.filter((call) => call.at === 190_000).map((call) => call.timeoutMs))], [110_000], 'the smaller ones all that is left');
    // At 22 tokens a second an answer of 25 records takes 229 s: of the next ones, as many as come in what is left of 350.
    const dense = [section('a', [100], 40)];
    const slow = await reading(dense, { speed: 22, leftMs: 350_000 });
    assert.ok(slow.read.length > 2 * PART_RECORDS && slow.read.length < 100 && slow.seconds <= 350, `${slow.read.length} facts of 100 in ${slow.seconds} s`);
    assert.deepEqual([slow.value!.unread, slow.value!.inPart], [[], [0]], 'read in part, and told');
    assert.ok(slow.calls.slice(1).every((call) => call.most < PART_RECORDS), 'each asked for no more than comes in the time left');
    assert.ok((await reading(dense, { leftMs: 0 })).error instanceof RecordsOutOfTime);
});

// @lesson -- red with the time looked at before a wait and not after it (run, `began`): a call goes out past the time that is the calls', paid for, and its records
// come when the version is written.
test('@lesson no call begins past the time: it is looked at once whatever the call waited for is over, a place among those under way, the lead, or a pause', async () => {
    // What is left once the first answer has come, and leads that end before it, with it and after it.
    const left = 90_000 - secondsOf(PART_RECORDS) * 1_000;
    for (const leadMs of [left - 10_000, left, left + 1, left + 10_000]) {
        const { calls, value } = await reading([section('a', [80])], { leadMs, leftMs: 90_000 });
        assert.ok(calls.every((call) => call.leftMs > 0), `a lead of ${leadMs} ms: ${calls.map((call) => call.leftMs).join(', ')}`);
        assert.ok(calls.length < 5 === leadMs >= left && value!.inPart.length === 1, `${calls.length} calls`);
    }
    const many = await reading(Array.from({ length: 30 }, (_, k) => section(String(k), [1])), { leftMs: 3_000, bound: 2_000, of: () => ({ fails: RATE, seconds: 0.9 }) });
    assert.ok(many.calls.length > 30 && many.calls.every((call) => call.leftMs > 0) && many.atOnce === PARTS_AT_ONCE, `${many.calls.length} calls`);
});

// @lesson -- red with the version's bound taken by whoever comes first (roomFor): the sections that answer last find no room, and a part of the text that every
// reading should reach is not read; red with each held to its share whatever the others want: a document of one dense section and a short one is read in half; red
// with the words an answer stops on weighed as what is to come (leftBy, `likely`): of eight sections of sixty facts, each is left one short of them.
test('@lesson a version\'s bound is shared by its sections: each has its share whoever comes first, what one does not want is the others\', none is asked for much past it, and what is not read is told', async () => {
    const dense = Array.from({ length: 8 }, (_, k) => section(String(k), [150]));
    const { calls, records, value } = await reading(dense);
    const per = dense.map((_, k) => records.filter(({ at }) => at === k).length);
    assert.ok(per.every((n) => n >= 60) && records.length <= 490, `${per.join(', ')} of the 480`);
    assert.deepEqual([value!.inPart, value!.unread], [[0, 1, 2, 3, 4, 5, 6, 7], []]);
    assert.ok(calls.length <= 8 * 5, `${calls.length} calls`);
    const full = Array.from({ length: 8 }, (_, k) => section(String(k), [60]));
    const filled = await reading(full);
    assert.deepEqual([filled.read, filled.value!.inPart, filled.calls.length], [everyFact(full), [], 24], 'four hundred and eighty fit');
    for (const [one, other] of [[section('a', [400]), section('b', [30])], [section('a', [30]), section('b', [400])]] as const) {
        const uneven = await reading([one, other]);
        assert.deepEqual([uneven.read, uneven.value!.inPart], [everyFact([one, other]), []], 'four hundred and thirty facts fit');
    }
    const past = await reading([section('a', [1]), section('b', [100])], { bound: 40 });
    assert.ok(past.read.length >= 40 && past.read.length < 50 && past.value!.inPart.join() === '1', `${past.read.length} of a bound of 40`);
});

// @lesson -- red with the parts of a section asked together: the provider holds nothing of what they share yet, and each pays for the whole section; red with a
// part asked alone told as one of several (run, `shared`): it pays for a start that no call repeats.
test('@lesson of several parts asked at once the first goes before the others by the lead, where the provider keeps what calls share; where it does not, none waits, and one asked alone never does', async () => {
    const sections = [section('a', [75]), section('b', [30])];
    const after = secondsOf(PART_RECORDS) * 1_000;
    const led = (await reading(sections, { leadMs: PART_LEAD_MS })).calls.slice(2);
    assert.deepEqual(led.map((call) => [call.section, Math.round(call.at - after), call.shared]), [[0, 0, true], [1, 0, false], [0, PART_LEAD_MS, true], [0, PART_LEAD_MS, true]]);
    assert.deepEqual((await reading(sections)).calls.slice(2).map((call) => Math.round(call.at - after)), [0, 0, 0, 0]);
    // The first refused for a moment before the others are asked: they may answer, and are; then it is asked again.
    const refused = await reading(sections.slice(0, 1), { leadMs: PART_LEAD_MS, of: (_, nth) => (nth === 2 ? { fails: RATE, seconds: 1 } : null) });
    assert.deepEqual(refused.read, everyFact(sections.slice(0, 1)));
});

// @lesson -- red with the reading ended by it (mask, without PartTooLate): the records of the sections that were masked in time are lost with it.
test('@lesson a section whose records no time is left to mask is unread, told; with none masked, the time\'s end is the failure', async () => {
    const sections = [section('a', [5]), section('b', [5])];
    const late = await reading(sections, { masked: (at) => (at === 1 ? new PartTooLate() : undefined) });
    assert.deepEqual([late.read, late.value!.unread, late.value!.failure], [everyFact([sections[0]!]), [1], null]);
    assert.ok((await reading(sections, { masked: () => new PartTooLate() })).error instanceof RecordsOutOfTime);
});

// @lesson -- red with a part given up with nobody told (`left`), with a record given twice written twice, or one that an answer gave and a later one left out written
// nowhere, in some order of calls that no lesson above writes down.
test('@lesson whatever fails, whatever a model leaves out or gives again, and whenever, the reading ends, with each fact that an answer gave written once, in the text\'s order, the section of every one missing told, no call past its time and no wait of its own left', async () => {
    const drawn = drawing(17);
    const ended = { whole: 0, short: 0, failed: 0, again: 0, leftOut: 0 };
    for (let round = 0; round < 200; round += 1) {
        // In some rounds half of the facts are of one clause, which each line says in the same words: a record of one rests on words that do not say which, so that one
        // given again with no other beside it cannot be told from another line's, and none is here.
        const clauses = drawn(3) === 0;
        const sections = Array.from({ length: 1 + drawn(6) }, (_, at) => Array.from({ length: 1 + drawn(4) }, (_passage, k): SourcePassage => ({ ...passage(k + 1, 1, Array.from({ length: 1 + drawn(40) },
            (_line, line) => Array.from({ length: 1 + drawn(drawn(20) === 0 ? 40 : 2) }, (_fact, fact) => `s${at}p${k}l${line}f${fact}${clauses && drawn(2) === 0 ? ': it is delivered within 30 days' : ''}`).join(' + ')).join('\n')), isTable: drawn(3) === 0 })));
        // Of a hundred calls, as many as a round draws fail, each in one of the ways there are; and in some rounds the provider is out of reach for a while, or takes few a minute.
        const [failing, minute, from, until] = [drawn(2) * drawn(40), drawn(4) === 0 ? 5 + drawn(20) : Number.POSITIVE_INFINITY, drawn(200_000), drawn(2) * drawn(300_000)];
        // Of a hundred facts a call shows, as many as a round draws are left out of its answer, and as many of those written already given again, or of its section's others given beside them.
        const [omits, repeats, strays] = [drawn(2) * drawn(clauses ? 15 : drawn(3) === 0 ? 95 : 30), drawn(2) * drawn(100), drawn(3) === 0 ? drawn(10) : 0];
        // In some rounds a section's first answer leaves out a table it has no room for, or any.
        const skips = !clauses && drawn(3) === 0;
        const taken: number[] = [];
        // The facts a call that was not full was shown and did not give: its model's to answer for.
        const unsaid = new Set<string>();
        const gives = (shown: readonly Fact[], call: Call): readonly Fact[] => {
            const first = (p: SourcePassage): string => p.text.split(/ \+ |\n/u)[0]!;
            const others = call.whole || drawn(100) >= strays ? [] : sections[call.section]!.filter((p) => drawn(2) === 0 && !call.facts.includes(first(p)) && !first(p).includes(': '))
                .map((p): Fact => ({ at: call.section, statement: first(p), passage: p, start: 0, end: first(p).length }));
            const tables = new Set(skips && call.whole ? sections[call.section]!.filter((p) => p.isTable && drawn(2) === 0).map((p) => p.ordinal) : []);
            const facts = [...shown.filter(({ statement, passage: p }) => (tables.has(p.ordinal) ? false : call.written.includes(statement) ? !statement.includes(': ') && drawn(100) < repeats : drawn(100) >= omits)), ...others].slice(0, call.most);
            // Nor, in one that was, beside another of the same line: a line that a record rests on is read. Nor where little of what it went through has a record.
            const line = ({ passage: p, start }: Fact): string => `${p.ordinal} ${p.text.slice(0, start).split('\n').length}`;
            const rested = new Set(facts.map(line));
            const [room, lines] = [call.most - facts.length, [...new Map(shown.map((fact) => [line(fact), fact])).entries()]];
            const stood = Math.min(...facts.filter((fact) => shown.includes(fact)).slice(-2).map((fact) => lines.findIndex(([at]) => at === line(fact))));
            const through = lines.slice(0, room > 0 ? lines.length : stood + 1);
            const textOf = ({ passage: p, start }: Fact): number => p.text.slice(0, start).split('\n').length - 1;
            const kind = ({ passage: p }: Fact): number => (p.isTable ? p.ordinal : 0);
            const weigh = (of: number, all: boolean): number => through.filter(([at, fact]) => kind(fact) === of && (all || rested.has(at))).reduce((sum, [, fact]) => sum + fact.passage.text.split('\n')[textOf(fact)]!.trim().length, 0);
            const news = facts.some(({ statement }) => !call.written.includes(statement));
            for (const fact of shown) {
                if (facts.some(({ statement }) => statement === fact.statement)) continue;
                const [of, at] = [kind(fact), line(fact)];
                const [passedOver, untold] = [through.some(([one]) => one === at), of !== 0 && !lines.some(([one, other]) => kind(other) === of && rested.has(one))];
                const again = untold ? (room === 0 || news) && through.filter(([, one]) => kind(one) === of).length > room : room === 0 && (!passedOver || weigh(of, false) >= STATED_SHARE * weigh(of, true));
                if (rested.has(at) || (passedOver && !again)) unsaid.add(`${call.section} ${fact.statement}`);
            }
            return facts;
        };
        const { value, error, left, calls, given, records } = await reading(sections, {
            bound: drawn(5) === 0 ? 30 + drawn(200) : 2_000, leftMs: 50_000 + drawn(450_000), speed: 30 + drawn(80), leadMs: drawn(2) * PART_LEAD_MS, triedAgain: drawn(2) === 0, gives, byLine: drawn(3) === 0,
            masking: drawn(20), masked: () => (drawn(80) === 0 ? new PartTooLate() : undefined),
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
        assert.ok(calls.every((call) => call.leftMs > 0), `round ${round}: no call past the time`);
        if (value === undefined) { assert.ok(error instanceof Error); ended.failed += 1; continue; }
        const told = new Set([...value.unread, ...value.inPart]);
        const facts = sections.flatMap((of, at) => everyFact([of]).map((statement) => `${at} ${statement}`));
        // In the text's order: of a line's facts that rest on the whole of it, whichever came first.
        const lineOf = (fact: string): string => fact.slice(0, fact.lastIndexOf('f'));
        const written = records.map(({ at, statement }) => `${at} ${statement}`);
        const order = [...new Set(facts.map(lineOf))];
        assert.ok(clauses || written.every((fact, k) => k === 0 || order.indexOf(lineOf(written[k - 1]!)) <= order.indexOf(lineOf(fact))), `round ${round}: in the text's order: ${written.map(lineOf).join(' | ')}`);
        const gave = new Set(given.flat().filter(({ at }) => !value.unread.includes(at)).map(({ at, statement }) => `${at} ${statement}`));
        assert.deepEqual([...written].sort(), facts.filter((fact) => gave.has(fact)).sort(), `round ${round}: each that an answer gave, once`);
        assert.deepEqual(facts.filter((fact) => !gave.has(fact) && !told.has(Number(fact.split(' ')[0])) && !unsaid.has(fact)), [], `round ${round}: missing, and its section not told`);
        ended.again += given.flat().length - written.length;
        ended.leftOut += unsaid.size;
        if (told.size === 0) ended.whole += 1; else ended.short += 1;
    }
    assert.ok(ended.whole > 20 && ended.short > 30 && ended.failed > 2 && ended.again > 100 && ended.leftOut > 100, `the control: the rounds end every way, ${JSON.stringify(ended)}`);
});
