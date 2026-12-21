// The windows a long text is read in, on the double: the cuts, the cores, and the one call that reads them, each window in the
// model's view; a name a cut crosses read whole and kept once, and the same proof losing it without the overlap; every reading a window
// gives kept, two of one stretch both, a reading of the category of one kept before it in the window before dropped where it overlaps
// it; the readings that cannot mask taking no place; each window's core first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NerRefused, NerTimedOut, NerUnavailable, type NerPort, type NerSpan } from './port.ts';
import { nerDouble, type DoubleName } from './testing/nerDouble.ts';
import { NER_MODEL, WINDOW_PLAN } from './model.ts';
import { detectWindowed, modelView, readingMasks, urlText, windowsOf, type NerWindow, type WindowPlan } from './windows.ts';
import { urlView } from '../pipeline/urls.ts';
import { assertLinearAwaited } from '../testing/cost.ts';
import { tokenTexts } from './testing/tokenTexts.ts';
import { MAX_MODEL_TOKENS, modelTokens, PERIOD_TOKENS } from './tokens.ts';

const never = new AbortController().signal;

/** A plan of units alone, its tokens never binding: what the proofs of the cuts and the cores read on short widths. */
const units = (width: number, overlap: number): WindowPlan => ({ width, overlap, widthTokens: 1 << 30, overlapTokens: 1 << 28 });

/** Plain English words, deterministic, with a space between each. */
function prose(length: number): string {
    const words = ['the', 'report', 'was', 'filed', 'on', 'time', 'and', 'reviewed', 'by', 'everyone', 'before', 'noon'];
    let out = '';
    for (let i = 0; out.length < length; i++) out += (out ? ' ' : '') + words[(i * 7) % words.length];
    return out.slice(0, length);
}

function checkWindows(text: string, plan: WindowPlan, windows: NerWindow[]): void {
    assert.ok(windows.length > 0);
    assert.equal(windows[0].start, 0);
    assert.equal(windows[0].coreStart, 0);
    assert.equal(windows[windows.length - 1].end, text.length);
    assert.equal(windows[windows.length - 1].coreEnd, text.length);
    for (const [i, w] of windows.entries()) {
        assert.ok(w.end - w.start <= plan.width, `window ${i} is at most the width`);
        assert.ok(w.start <= w.coreStart && w.coreStart < w.coreEnd && w.coreEnd <= w.end, `window ${i} holds its core`);
        const next = windows[i + 1];
        if (next === undefined) continue;
        assert.equal(w.coreEnd, next.coreStart, 'the cores meet: every position is in one core');
        assert.ok(w.end - next.start >= plan.overlap, `windows ${i} and ${i + 1} overlap by the plan's overlap at least`);
        assert.ok(next.start > w.start, 'the windows advance');
    }
}

test('a text that fits is one window, an empty one none, and a plan that cannot advance is refused', () => {
    assert.deepEqual(windowsOf('Alice Walker met Bob.', units(100, 10)), [{ start: 0, end: 21, coreStart: 0, coreEnd: 21 }]);
    assert.deepEqual(windowsOf('', WINDOW_PLAN), []);
    for (const plan of [units(10, 5), units(1, 0), units(100.5, 3), units(100, -1), { ...WINDOW_PLAN, widthTokens: 100, overlapTokens: 50 },
        { ...WINDOW_PLAN, overlapTokens: -1 }, { ...WINDOW_PLAN, widthTokens: 2304.5 }]) {
        assert.throws(() => windowsOf('x'.repeat(500), plan), RangeError, JSON.stringify(plan));
    }
});

test('every cut goes back to a whitespace and every window after the first starts on a word; the cores partition the text', () => {
    const text = prose(23_456);
    for (const plan of [WINDOW_PLAN, units(1000, 128), units(300, 100)]) {
        const windows = windowsOf(text, plan);
        checkWindows(text, plan, windows);
        for (const w of windows.slice(0, -1)) assert.match(text[w.end], /\s/, 'the window ends before a whitespace');
        for (const w of windows.slice(1)) assert.match(text[w.start - 1], /\s/, 'the window starts after a whitespace');
    }
});

test('a run with no whitespace is cut at the width, never inside a surrogate pair', () => {
    const emoji = String.fromCodePoint(0x1f600);
    const text = emoji.repeat(1500);
    const plan = units(1001, 100);
    const windows = windowsOf(text, plan);
    checkWindows(text, plan, windows);
    for (const w of windows) {
        assert.equal(w.start % 2, 0, 'a window starts at a code point');
        assert.equal(w.end % 2, 0, 'a window ends at a code point');
    }
});

/** A text whose first cut, with WINDOW_PLAN, falls on the space inside the name. */
function nameAcrossTheCut(name: string): { text: string; at: number } {
    const space = name.indexOf(' ');
    const before = prose(WINDOW_PLAN.width - space - 1);
    const text = `${before} ${name} ${prose(3000)}`;
    const at = before.length + 1;
    assert.equal(windowsOf(text, WINDOW_PLAN)[0].end, at + space, 'the first cut is the space inside the name');
    return { text, at };
}

test('a name a cut crosses is read whole by the next window and kept once, in one detect call', async () => {
    const name = 'Zorabel Nuvvik';
    const { text, at } = nameAcrossTheCut(name);
    const double = nerDouble({ names: [{ surface: name, category: 'person' }] });
    const spans = await detectWindowed(double, text, WINDOW_PLAN, never);
    assert.deepEqual(spans.map((s) => [s.start, s.end, s.type]), [[at, at + name.length, 'PERSON']]);
    assert.equal(text.slice(spans[0].start, spans[0].end), name);
    assert.equal(double.calls.length, 1, 'one call');
    assert.deepEqual(double.calls[0].texts, windowsOf(text, WINDOW_PLAN).map((w) => modelView(text.slice(w.start, w.end))));
});

/** A name of eight words, `length` units: a capital and lowercase letters, the last word the longest. */
function longName(length: number): string {
    const base = Math.floor((length - 7) / 8);
    const lengths = Array.from({ length: 8 }, (_, i) => base + (i >= 8 - ((length - 7) % 8) ? 1 : 0));
    const name = lengths.map((n, i) => String.fromCharCode(65 + i) + 'a'.repeat(n - 1)).join(' ');
    assert.equal(name.length, length);
    return name;
}

test('@lesson the windows\' contract is half the overlap: a name that long is read whole and kept once wherever the first cut falls; a longer one may be read by neither window', async () => {
    // The windows promise a reading a cut crosses read whole once only where it is no longer than half the overlap, 192 units at
    // WINDOW_PLAN (windows.ts). The double reads a name only whole.
    const half = WINDOW_PLAN.overlap / 2;
    const name = longName(half);
    const double = nerDouble({ names: [{ surface: name, category: 'person' }] });
    for (let before = 2600; before < 3000; before++) {
        const text = `${prose(before)} ${name} ${prose(3000)}`;
        const spans = await detectWindowed(double, text, WINDOW_PLAN, never);
        assert.deepEqual(spans.map((s) => [s.start, s.end]), [[before + 1, before + 1 + half]], `the name at ${before + 1}`);
    }
    // The contract's edge: a name of 220 units at 2,781, read whole by the second window alone, whose core does not hold its start, and
    // so kept by neither -- the limit the windows' header names, a reading of eight words of some 24 units each. Around it a filler of a
    // one-letter word and a space, a word of one token here ("1", where "x" is two), so that its windows are cut by their units: a filler
    // of "x " holds one of the model's tokens a unit, and its windows are cut by them elsewhere.
    const review = 'Aaaaaaaaaaaaaaaaaaaaaaaaaaa Baaaaaaaaaaaaaaaaaaaaaaaaaa Caaaaaaaaaaaaaaaaaaaaaaaaaa Daaaaaaaaaaaaaaaaaaaaaaaaaa Eaaaaaaaaaaaaaaaaaaaaaaaaaa Faaaaaaaaaaaaaaaaaaaaaaaaa Gaaaaaaaaaaaaaaaaaaaaaaaaa Haaaaaaaaaaaaaaaaaaaaaaaaa';
    const text = `${'1 '.repeat(1500).slice(0, 2780)} ${review} ${'1 '.repeat(1700)}`;
    assert.equal(review.length, 220);
    assert.deepEqual(await detectWindowed(nerDouble({ names: [{ surface: review, category: 'person' }] }), text, WINDOW_PLAN, never), []);
});

test('the same proof without the overlap loses the name: the overlap is what reads it whole', async () => {
    const name = 'Zorabel Nuvvik';
    const { text } = nameAcrossTheCut(name);
    const double = nerDouble({ names: [{ surface: name, category: 'person' }] });
    const spans = await detectWindowed(double, text, { ...WINDOW_PLAN, overlap: 0 }, never);
    assert.deepEqual(spans, [], 'cut at its space, neither window holds the name');
});

test('a name inside an overlap, read by both windows, is kept once, by the window whose core holds its start', async () => {
    const plan = units(400, 120);
    const text = prose(5000);
    const windows = windowsOf(text, plan);
    // A word near the start of every overlap, and one at each side of every core boundary, replaced by a name of its
    // own length: the whitespace stays where it was, and so do the windows.
    let marked = text;
    const names: string[] = [];
    for (const [i, w] of windows.slice(0, -1).entries()) {
        for (const pos of [windows[i + 1].start + 4, w.coreEnd - 12, w.coreEnd + 2]) {
            const word = marked.indexOf(' ', pos) + 1;
            const end = marked.indexOf(' ', word);
            if (end - word < 3) continue;
            const n = names.length;
            const surface = `Q${String.fromCharCode(97 + Math.floor(n / 26), 97 + (n % 26))}`.padEnd(end - word, 'q');
            marked = marked.slice(0, word) + surface + marked.slice(end);
            names.push(surface);
        }
    }
    assert.deepEqual(windowsOf(marked, plan), windows, 'the same windows');
    assert.ok(names.length >= 2 * (windows.length - 1), 'names in every overlap');
    const double = nerDouble({ names: names.map((surface) => ({ surface, category: 'person' as const })) });
    const spans = await detectWindowed(double, marked, plan, never);
    assert.deepEqual(spans.map((s) => marked.slice(s.start, s.end)).sort(), [...names].sort(), 'each name once');
    for (const s of spans) assert.equal(marked.slice(s.start, s.end), names.find((n) => marked.startsWith(n, s.start)));
});

test('offsets come back on the whole text, and a span overlapping the one of its category kept before it is dropped, the earlier staying; another category\'s stays', async () => {
    const plan = units(400, 120);
    const text = prose(1200);
    const windows = windowsOf(text, plan);
    // A port that reports, in the second window, a span starting in its core and overlapping the first window's span; each over whole
    // words, so that the gates pass both and the merge, not a gate, decides.
    const boundary = windows[0].coreEnd;
    const wordStart = (at: number) => text.lastIndexOf(' ', at - 1) + 1;
    const wordEnd = (at: number) => (text.indexOf(' ', at) < 0 ? text.length : text.indexOf(' ', at));
    const first = { start: wordStart(boundary - 5), end: wordEnd(boundary + 10) };
    const second = { start: text.indexOf(' ', boundary) + 1, end: wordEnd(wordEnd(boundary + 10) + 2) };
    const masks = (span: { start: number; end: number }) => readingMasks(text, { ...span, type: 'ORGANIZATION', category: 'organization', score: 0.99 });
    // A run of function words alone is no name: the second goes on word by word until it holds another.
    while (!masks(second)) second.end = wordEnd(second.end + 1);
    assert.ok(first.start < boundary && boundary <= second.start && second.start < first.end, 'the first starts in the first core, the second in the next, over it');
    const portOf = (secondCategory: 'person' | 'organization'): NerPort => ({
        ...nerDouble(),
        async detect(texts) {
            return texts.map((_, i): NerSpan[] => {
                if (i === 0) return [{ start: first.start - windows[0].start, end: first.end - windows[0].start, type: 'PERSON', category: 'person', score: 0.9 }];
                if (i === 1) {
                    return [{ start: second.start - windows[1].start, end: second.end - windows[1].start, type: secondCategory === 'person' ? 'PERSON' : 'ORGANIZATION', category: secondCategory, score: 0.99 }];
                }
                return [];
            });
        },
    });
    // The next window's reading of the same category over it is the cut's: the earlier one stays, so that a reading a cut crosses is taken once.
    const same = await detectWindowed(portOf('person'), text, plan, never);
    assert.ok(same.every((s) => readingMasks(text, s)), 'both readings pass the gates');
    assert.deepEqual(same.map((s) => [s.start, s.end, s.type]), [[first.start, first.end, 'PERSON']]);
    // A reading of another category over it is another reading of the text, and stays: the pipeline decides what each masks.
    const other = await detectWindowed(portOf('organization'), text, plan, never);
    assert.deepEqual(other.map((s) => [s.start, s.end, s.type]), [[first.start, first.end, 'PERSON'], [second.start, second.end, 'ORGANIZATION']]);
});

test('a span is the window\'s whose core holds its start: one a window reads past its core is not kept from it', async () => {
    const plan = units(400, 120);
    const text = prose(1200);
    const windows = windowsOf(text, plan);
    // The first window reports a span past its core, in the overlap; the second, which holds that start in its core,
    // reports nothing there. The span is the second window's to keep, and it did not find it.
    const at = windows[0].coreEnd + 3;
    const port: NerPort = {
        ...nerDouble(),
        async detect(texts) {
            return texts.map((_, i): NerSpan[] => (i === 0 ? [{ start: at - windows[0].start, end: at + 4 - windows[0].start, type: 'PERSON', category: 'person', score: 0.9 }] : []));
        },
    };
    assert.ok(at + 4 <= windows[0].end && at >= windows[1].coreStart, 'in the overlap, in the second core');
    assert.deepEqual(await detectWindowed(port, text, plan, never), []);
});

test('@lesson every reading of a stretch stays, each with its category, whatever their scores: never one span a stretch', async () => {
    // Every reading of a window is handed on, never reduced to one span a stretch before the pipeline reads them, which would let one
    // reading decide both the type and the fate of the stretch: "Jordan" a person and a country would take the higher score's alone,
    // and lose the other. The pipeline decides (pipeline/spans.ts).
    const text = 'Jordan wired the Bank of Leeds; Lincoln Burrows logged in as Marcus Hallowell (user marcus), Kestrel Ltd 5000.';
    const read = async (names: readonly DoubleName[]) =>
        (await detectWindowed(nerDouble({ names, overlapping: true }), text, WINDOW_PLAN, never)).map((s) => [text.slice(s.start, s.end), s.category, s.score]);
    assert.deepEqual(await read([{ surface: 'Jordan', category: 'person', score: 0.9 }, { surface: 'Jordan', category: 'country', score: 0.6 }]),
        [['Jordan', 'country', 0.6], ['Jordan', 'person', 0.9]]);
    assert.deepEqual(await read([{ surface: 'Lincoln Burrows', category: 'person', score: 0.988 }, { surface: 'Lincoln', category: 'city', score: 1 },
        { surface: 'Marcus Hallowell', category: 'person', score: 0.98 }, { surface: 'Marcus', category: 'username', score: 0.996 }]),
    [['Lincoln', 'city', 1], ['Lincoln Burrows', 'person', 0.988], ['Marcus', 'username', 0.996], ['Marcus Hallowell', 'person', 0.98], ['marcus', 'username', 0.996]]);
    assert.deepEqual(await read([{ surface: 'Bank of Leeds', category: 'organization', score: 0.7 }, { surface: 'Leeds', category: 'city', score: 0.95 },
        { surface: 'Kestrel Ltd 5000', category: 'amount', score: 0.3 }, { surface: 'Kestrel Ltd', category: 'organization', score: 0.9 }]),
    [['Bank of Leeds', 'organization', 0.7], ['Leeds', 'city', 0.95], ['Kestrel Ltd', 'organization', 0.9], ['Kestrel Ltd 5000', 'amount', 0.3]]);
});

test('@lesson a reading that cannot mask takes no cut\'s place: a value with nothing of its kind, a name a gate drops, goes on beside the others', async () => {
    // A reading the pipeline drops after takes no stretch first: it goes on, for the pipeline to drop and count (pipeline/spans.ts:
    // valueless, gated), and the readings that can mask are kept beside it.
    const text = 'Card: Visa Europe, born March 1985.';
    const read = async (names: readonly DoubleName[]) =>
        (await detectWindowed(nerDouble({ names, overlapping: true }), text, WINDOW_PLAN, never)).map((s) => [text.slice(s.start, s.end), s.category]);
    assert.deepEqual(await read([{ surface: 'Visa', category: 'card', score: 0.95 }, { surface: 'Visa Europe', category: 'organization', score: 0.6 }]),
        [['Visa', 'card'], ['Visa Europe', 'organization']]);
    assert.deepEqual(await read([{ surface: '1985', category: 'city', score: 0.95 }, { surface: 'March 1985', category: 'dob', score: 0.92 }]),
        [['March 1985', 'dob'], ['1985', 'city']]);
});

test('@lesson each window keeps the readings whose start its core holds: a reading another window keeps is not kept twice, nor lost', async () => {
    // A window drops the readings whose start its core does not hold before any is weighed: a reading that crosses a name and starts
    // past the core takes no place of the name's. Each reading is kept once, by the window whose core holds its start.
    const name = 'Zorabel Nuvvik';
    const surname = name.indexOf('Nuvvik');
    const firm = 'Nuvvik Holdings';
    let found: { text: string; at: number } | undefined;
    for (let p = 2600; p < 3000 && found === undefined; p++) {
        const before = prose(p).trimEnd();
        const text = `${before} ${name} Holdings ${prose(2000)}`;
        const at = before.length + 1;
        const w = windowsOf(text, WINDOW_PLAN);
        const firmEnd = at + surname + firm.length;
        if (w.length === 2 && w[0].coreEnd > at && w[0].coreEnd <= at + surname && firmEnd <= w[0].end && at >= w[1].start) found = { text, at };
    }
    assert.ok(found !== undefined, 'a name whose start is in the first core, the firm over its last word in the second');
    const { text, at } = found;
    const windows = windowsOf(text, WINDOW_PLAN);
    const reading = (w: NerWindow, start: number, end: number, category: 'person' | 'organization', score: number): NerSpan =>
        ({ start: start - w.start, end: end - w.start, type: category === 'person' ? 'PERSON' : 'ORGANIZATION', category, score });
    const port: NerPort = {
        ...nerDouble(),
        detect: async (texts) => texts.map((_, i) => [
            reading(windows[i]!, at, at + name.length, 'person', i === 0 ? 0.8 : 0.85),
            reading(windows[i]!, at + surname, at + surname + firm.length, 'organization', i === 0 ? 0.85 : 0.8),
        ]),
    };
    const spans = await detectWindowed(port, text, WINDOW_PLAN, never);
    assert.deepEqual(spans.filter((s) => s.start < at + name.length + firm.length && at < s.end).map((s) => [text.slice(s.start, s.end), s.category, s.score]),
        [[name, 'person', 0.8], [firm, 'organization', 0.8]]);
});

test('@lesson the windows\' merge is linear in their readings: two readings a stretch over thousands of words', async () => {
    // The merge sorts a text's readings once and keeps the latest end of each category: no step reads a pair of readings.
    const port: NerPort = {
        ...nerDouble(),
        detect: async (texts) => texts.map((t) => [...t.matchAll(/Qa/gu)].flatMap((m): NerSpan[] => [
            { start: m.index, end: m.index + 2, type: 'LOCATION', category: 'city', score: 0.95 },
            { start: m.index, end: m.index + 2, type: 'PERSON', category: 'person', score: 0.9 },
        ])),
    };
    const make = (length: number) => 'Qa '.repeat(Math.floor(length / 3));
    assert.equal((await detectWindowed(port, make(12_000), WINDOW_PLAN, never)).length, 8_000, 'both readings of every stretch kept');
    await assertLinearAwaited('the merge over two readings a stretch', (text: string) => detectWindowed(port, text, WINDOW_PLAN, never), make, 12_000, 100);
});

test('@lesson the model reads each window in its view of the digits, one unit for one: a value in fullwidth or Arabic-Indic digits is read as in ASCII, its offsets the text\'s own', async () => {
    const fullwidth = (ascii: string) => ascii.replace(/[0-9+]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0));
    const arabic = (ascii: string) => ascii.replace(/[0-9]/gu, (ch) => String.fromCharCode(0x660 + Number(ch)));
    const phone = '+44 20 7946 0958';
    for (const written of [phone, fullwidth(phone), `+${arabic(phone.slice(1))}`]) {
        const text = `Call ${written} after nine.`;
        assert.equal(modelView(text).length, text.length, 'one unit for one');
        const double = nerDouble({ names: [{ surface: phone, category: 'phone' }] });
        const spans = await detectWindowed(double, text, WINDOW_PLAN, never);
        assert.deepEqual(spans.map((s) => [text.slice(s.start, s.end), s.category]), [[written, 'phone']], written);
        assert.equal(double.calls[0]!.texts[0], `Call ${phone} after nine.`, 'the model was given the ASCII view');
    }
});

test('it rejects as detect does, and a plan wider than the port reads is a RangeError before any call', async () => {
    const text = prose(5000);
    await assert.rejects(detectWindowed(nerDouble({ fail: 'unavailable' }), text, WINDOW_PLAN, never), NerUnavailable);
    await assert.rejects(detectWindowed(nerDouble(), `${text} ${String.fromCharCode(0xd800)}`, WINDOW_PLAN, never), NerRefused);
    const stop = new AbortController();
    const hanging = detectWindowed(nerDouble({ fail: 'hang' }), text, WINDOW_PLAN, stop.signal);
    stop.abort();
    await assert.rejects(hanging, NerTimedOut);
    const narrow = nerDouble({ maxChars: WINDOW_PLAN.width - 1 });
    await assert.rejects(detectWindowed(narrow, text, WINDOW_PLAN, never), RangeError);
    assert.equal(narrow.calls.length, 0);
    const lying: NerPort = { ...nerDouble(), detect: async () => [] };
    await assert.rejects(detectWindowed(lying, text, WINDOW_PLAN, never), NerUnavailable, 'an answer for fewer texts than were sent');
});

test('an empty text asks nothing and finds nothing', async () => {
    const double = nerDouble();
    assert.deepEqual(await detectWindowed(double, '', WINDOW_PLAN, never), []);
    assert.equal(double.calls.length, 0);
});

// ------------------------------------------------------------------------------------------------ the windows in the model's tokens

/** The shapes the words' bound let through, at the content's units: each a window's tokens many times prose's of its length. */
function denseShapes(): Array<readonly [string, string]> {
    const fill = (unit: string, length = 20_000) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
    return [
        ['marks', fill('!')], ['marks spaced', fill('! ')], ['digits, one token a word', fill('1 ')], ['emoji', String.fromCodePoint(0x1f600).repeat(10_000)],
        ['a run of U+FB2D', fill(String.fromCharCode(0xfb2d))], ['a run of U+FB48', fill(String.fromCharCode(0xfb48))], ['U+2ADC', fill(String.fromCharCode(0x2adc))],
        ['U+2ADC spaced', fill(`${String.fromCharCode(0x2adc)} `)], ['ideographs', fill(String.fromCharCode(0x738b, 0x5efa, 0x56fd, 0x3002))],
        ['a long URL', `https://x.org/${fill('a/', 19_986)}`], ['a long ASCII word', fill('qzxv')],
    ];
}

test('@lesson no window holds more than the plan\'s tokens of the model, whatever its units: the shapes the words\' bound let through and every recorded text', () => {
    // Cut by its units alone, a window of marks would hold 6,000 tokens at WINDOW_PLAN's 3,000 units, and one of U+FB2D 9,000: the
    // model's work on a window follows its tokens.
    for (const [name, text] of [...denseShapes(), ...tokenTexts().map((t, i) => [`recorded text ${i}`, t] as const)]) {
        const windows = windowsOf(text, WINDOW_PLAN);
        checkWindows(text, { ...WINDOW_PLAN, overlap: 0 }, windows);
        const view = modelView(text);
        for (const [i, w] of windows.entries()) {
            const tokens = modelTokens(view.slice(w.start, w.end));
            assert.ok(tokens <= WINDOW_PLAN.widthTokens, `${name}: window ${i} holds ${tokens} tokens`);
        }
    }
    const marks = windowsOf('!'.repeat(20_000), WINDOW_PLAN);
    assert.ok(marks.every((w) => w.end - w.start <= WINDOW_PLAN.widthTokens / 2), 'a mark is two tokens: a window of marks holds half the tokens in units');
});

test('@lesson where an overlap\'s units hold more than the plan\'s overlap of tokens, it holds at most that: a window of a dense text advances by its tokens', () => {
    for (const [name, text] of denseShapes()) {
        const windows = windowsOf(text, WINDOW_PLAN);
        const view = modelView(text);
        for (const [i, w] of windows.slice(0, -1).entries()) {
            const next = windows[i + 1]!;
            const held = next.start < w.end ? modelTokens(view.slice(next.start, w.end)) : 0;
            assert.ok(held <= WINDOW_PLAN.overlapTokens + PERIOD_TOKENS, `${name}: the overlap after window ${i} holds ${held} tokens`);
        }
    }
});

test('prose is cut by its units alone: its windows are those of the plan\'s units, the tokens binding none', () => {
    // The corpus's dev split, every page: the same windows with the tokens and without (the densest window of 3,000 units holds 2,300 tokens
    // as the masker counts them, 2,245 to the model), so that no threshold tuned on it moves.
    const text = prose(23_456);
    assert.deepEqual(windowsOf(text, WINDOW_PLAN), windowsOf(text, units(WINDOW_PLAN.width, WINDOW_PLAN.overlap)));
});

// THE URLS' OWN TEXT: the views of a write's URLs gathered in one text, one a line, read as one more text of the write's one detect call,
// only where the windows leave room in their last request of eight.

test('@lesson the URLs\' own text is one more text after the windows, only where their last request of eight has room: the windows\' texts unmoved, never a request more', async () => {
    // A view of each URL read alone, one text more each, takes 1.18 times the warm latency; a request more would cost a round trip of
    // its own.
    const plan = units(80, 16);
    const url = 'https://example.org/team/marlow-quennick';
    const seen = new Set<number>();
    for (let length = 1; seen.size < 17 && length < 4000; length += 7) {
        const text = `${prose(length)} ${url} end`;
        const windows = windowsOf(text, plan);
        if (seen.has(windows.length) || windows.length > 17) continue;
        seen.add(windows.length);
        const port = nerDouble({});
        await detectWindowed(port, text, plan, never);
        assert.equal(port.calls.length, 1, 'one detect call');
        const texts = port.calls[0]!.texts;
        assert.deepEqual(texts.slice(0, windows.length), windows.map((w) => modelView(text.slice(w.start, w.end))), 'the windows\' texts as without the URL\'s');
        const room = windows.length % NER_MODEL.limits.maxTexts !== 0;
        assert.equal(texts.length, windows.length + (room ? 1 : 0), `${windows.length} windows`);
        assert.equal(Math.ceil(texts.length / NER_MODEL.limits.maxTexts), Math.ceil(windows.length / NER_MODEL.limits.maxTexts), 'no request more');
        if (room) assert.equal(texts[windows.length], modelView(urlView(url)));
    }
    assert.equal(seen.size, 17);
});

// @lesson -- red with a page past the model's tokens whose windows fill their last request of eight read with no URLs' own text (windows.ts,
// urlText): a name inside a URL left in clear on a page of eight or sixteen windows, masked on one of seven or nine, where its windows go
// to the model one a request; or a page within the tokens read otherwise than its room says.
test('@lesson a page past the model\'s tokens reads its URLs\' own text whatever its windows\' count, eight among them, a person in it read; a page within the tokens, its eight windows filling their request, reads none', async () => {
    const url = 'https://people.example.org/staff/marta-rossi/profile';
    const pageOf = (unit: string, past: boolean): string => {
        for (let n = Math.floor(19_900 / unit.length); n > 100; n -= 1) {
            const text = `${unit.repeat(n)} ${url} end.`;
            if (text.length <= 20_000 && windowsOf(text, WINDOW_PLAN).length === 8 && (modelTokens(modelView(text)) > MAX_MODEL_TOKENS) === past) return text;
        }
        throw new Error(`no page of eight windows of ${unit}`);
    };
    for (const [unit, past] of [['ab-cd ', true], ['Hello world. ', false]] as const) {
        const text = pageOf(unit, past);
        const port = nerDouble({ names: [{ surface: 'marta rossi', category: 'person' }] });
        const spans = await detectWindowed(port, text, WINDOW_PLAN, never);
        const texts = port.calls[0]!.texts;
        assert.equal(texts.length, past ? 9 : 8, `${unit}: eight windows ${past ? 'and the URLs\' own text' : 'alone'}`);
        assert.equal(spans.some((s) => s.fromUrl === true && s.category === 'person'), past, `${unit}: the person in the URL ${past ? 'read' : 'unread'}`);
    }
});

test('@lesson the URLs\' own text holds every view the units hold past a window\'s tokens: a name\'s view after token-dense ones is read, never left out for a window\'s bound', async () => {
    // Fourteen URLs of percent-encoded ideographs and one of a percent-encoded letter, then a person's URL, the views within the 3,000 units
    // a text holds: bounded by a window's 2,304 tokens, the person's view would be left out, and the name the model reads there alone would
    // stand in clear. Within the tokens of one text, as the next lesson holds.
    const encoded = '%E4%B8%AD%E6%96%87'.repeat(8);
    const person = 'https://example.org/people/velora-quist';
    const urls = [...Array.from({ length: 14 }, (_, i) => `https://example.org/wiki/${i}/${encoded}`), `https://example.org/f/${'%A'.repeat(101)}`, person];
    const text = `Links: ${urls.join(' and ')} today.`;
    const port = nerDouble({});
    await detectWindowed(port, text, WINDOW_PLAN, never);
    const windows = windowsOf(text, WINDOW_PLAN);
    const texts = port.calls[0]!.texts;
    assert.equal(texts.length, windows.length + 1, 'the URLs\' own text is sent');
    const sent = texts[windows.length]!;
    assert.ok(modelTokens(sent) > WINDOW_PLAN.widthTokens, `${modelTokens(sent)} tokens: the case passes a window's`);
    assert.ok(sent.length <= port.maxChars);
    assert.equal(sent.split('\n').length, urls.length, 'every view');
    assert.ok(sent.endsWith(modelView(urlView(person))), 'the person\'s view read');
});

// @lesson -- red with the URLs' own text held to the units alone (windows.ts, urlText): views of a script the model reads in three tokens a
// unit, within 3,000 units, sent in one text past the tokens of one.
test('@lesson the URLs\' own text holds the views within the tokens of one text: one past them is left out, read by the windows alone, and a view after it that fits is kept', () => {
    const dense = (i: number) => `https://example.org/${i}/${String.fromCharCode(0xfb2d).repeat(1_428)}`;
    const person = 'https://example.org/people/velora-quist';
    const urls = [dense(1), dense(2), person];
    const views = urls.map((u) => modelView(urlView(u)));
    const text = `Links: ${urls.join(' and ')} today.`;
    assert.ok(views.join('\n').length <= NER_MODEL.limits.maxChars && views.reduce((n, v) => n + modelTokens(v), 0) > MAX_MODEL_TOKENS, 'the case: within the units, past the tokens of one text');
    const sent = urlText(text, 1, NER_MODEL.limits.maxChars)!;
    assert.ok(modelTokens(modelView(sent.text)) <= MAX_MODEL_TOKENS, `${modelTokens(modelView(sent.text))} tokens`);
    const kept = sent.text.split('\n');
    assert.deepEqual(kept.slice(0, -1), [modelView(urlView(dense(1)))], 'the second dense view left out');
    assert.equal(kept.at(-1), modelView(urlView(person)), 'the person\'s view after them kept');
});

test('@lesson the URLs\' own text gathers every view one a line, identical views once, as many as the port reads; a reading is mapped back unit for unit to every place its URL stands, never across two lines, a person, a handle, an organization or a place alone', async () => {
    const a = 'https://example.org/team/marlow-quennick';
    const b = 'https://example.net/x/brightvale_analytics?ref=77';
    const long = `https://example.com/${'q'.repeat(80)}`;
    const text = `See ${a} and ${long} and ${b} then ${a} again.`;
    const calls: string[][] = [];
    const port: NerPort = {
        identity: nerDouble({}).identity, maxChars: 120,
        detect: async (texts) => {
            calls.push([...texts]);
            return texts.map((t, i) => {
                if (i < texts.length - 1) return [];
                const at = (word: string, category: NerSpan['category'], type: NerSpan['type']): NerSpan => ({ start: t.indexOf(word), end: t.indexOf(word) + word.length, type, category, score: 0.9 });
                const nl = t.indexOf('\n');
                return [at('marlow quennick', 'person', 'PERSON'), at('brightvale analytics', 'organization', 'ORGANIZATION'), at('77', 'amount', 'AMOUNT'),
                    { start: nl - 8, end: nl + 6, type: 'PERSON', category: 'person', score: 0.9 }];
            });
        },
    };
    const spans = await detectWindowed(port, text, units(100, 20), never);
    const windows = windowsOf(text, units(100, 20));
    // The long view does not fit beside the first: left out, and the later one that fits taken.
    assert.equal(calls[0]!.length, windows.length + 1);
    assert.equal(calls[0]![windows.length], modelView(`${urlView(a)}\n${urlView(b)}`));
    const fromUrl = spans.filter((s) => s.fromUrl === true);
    assert.deepEqual(fromUrl.map((s) => [s.start, text.slice(s.start, s.end), s.category]), [
        [text.indexOf('marlow-quennick'), 'marlow-quennick', 'person'],
        [text.indexOf('brightvale_analytics'), 'brightvale_analytics', 'organization'],
        [text.lastIndexOf('marlow-quennick'), 'marlow-quennick', 'person'],
    ]);
});

test('@lesson the URLs\' own text reads each URL\'s view on the NFKC unit view: a URL in full-width or circled letters is read as its NFKC spelling, its separators spaces, one line with it; a separator NFKC keeps stays as written', () => {
    // Read as written, a URL in full-width letters is no URL, and gives the model no view of its words; read on the digits' view, the Arabic
    // decimal separator, which NFKC keeps, would be a full stop and a space in the view, and a circled letter no letter.
    const wide = (s: string) => [...s].map((ch) => (ch >= '!' && ch <= '~' ? String.fromCodePoint(ch.codePointAt(0)! + 0xfee0) : ch)).join('');
    const circled = (s: string) => [...s].map((ch) => (/[a-z]/.test(ch) ? String.fromCodePoint(0x24d0 + ch.charCodeAt(0) - 97) : ch)).join('');
    const ascii = 'https://example.org/staff/quenfeld-veltra';
    for (const url of [wide(ascii), circled(ascii), ascii]) {
        const text = `Profile: ${url} (public).`;
        assert.deepEqual(urlText(text, 1, NER_MODEL.limits.maxChars), { text: urlView(ascii), lines: [{ start: 0, end: ascii.length, at: [9] }] }, url);
    }
    // Both writings in one text: one view, one line, read once at both places.
    const both = `Profile: ${wide(ascii)} and ${ascii} (public).`;
    assert.deepEqual(urlText(both, 1, NER_MODEL.limits.maxChars)?.lines, [{ start: 0, end: ascii.length, at: [9, both.indexOf(ascii)] }]);
    // The control: the Arabic decimal separator in a path stays as written in the URL's view; the model reads the line in its own view.
    const arabic = `https://example.org/staff/quenfeld${String.fromCodePoint(0x66b)}veltra`;
    assert.deepEqual(urlText(`Profile: ${arabic} (public).`, 1, NER_MODEL.limits.maxChars), { text: urlView(arabic), lines: [{ start: 0, end: arabic.length, at: [9] }] });
    assert.notEqual(urlView(arabic), urlView(ascii));
});
