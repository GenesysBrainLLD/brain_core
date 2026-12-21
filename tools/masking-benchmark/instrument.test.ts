import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { failedControls, instrumentControls, overflowPlants, pastCapFirstForm, plantedMasking } from './controls.ts';
import { keyOf, occurrencesOf } from './occurrences.ts';
import { emptyTally, roundTrip, sameBytes, tallyDifferences } from './roundTrip.ts';
import { scoreSet } from './score.ts';
import { surfacesOf, inkwellOf, partsLeftOf, stagesOf } from './inkwell.ts';
import { capOf } from '../../services/masker/src/codec/content.ts';
import type { NerSpan } from '../../services/masker/src/ner/port.ts';
import type { MaskResult } from '../../services/masker/src/pipeline/mask.ts';
import { heldOutPart, runtimeRecord, scoreControls, scoredMasked, type Line } from './run.ts';
import { closedRead } from '../../services/masker/src/testing/detection/closedRead.ts';
import { escapeLiterals, parseTags } from '../../packages/gbtag/src/index.ts';
import type { GoldCase } from '../../services/masker/src/testing/gold/gold.ts';

const PERSON = '[PERSON_0123456789abcdef]';

// @lesson -- red with a control dropped, or counting otherwise than planted (controls.ts, instrumentControls): a dictionary past the
// most pieces refused one way alone, a value past its family's cap counted by design or as a defect, a first form past it read against
// its tag, a border only values past their cap stand on taken as proven or left uncounted, or the route's round trip of such values a
// defect (documents.ts, alignmentOf, routePageOf).
test('@lesson every control of the instrument counts what was planted, and all 112 run: the scorers, the round trip\'s kinds and columns, the search, the INKWELL class, its causes and its parts, the groups, the excesses, the alignment, two touching spans held past their family\'s cap, the route\'s round trip of values past it, the documents\' readings, the corpus\'s scorer, the refusals, the bounds, a dictionary past the most pieces dense and sparse, a value past its family\'s cap apart, a first form past it read against the whole form, the held-out part', async () => {
    const controls = await instrumentControls({ dev: ['a', 'b'], heldOut: ['c', 'd'] });
    assert.deepEqual(failedControls(controls), [], JSON.stringify(controls));
    assert.equal(controls.length, 112, 'every control ran, none dropped (controls.ts lists them)');
    assert.ok(controls.some((c) => c.expected > 0) && controls.some((c) => c.expected === 0), 'zeros and their non-zero controls side by side');
});

// @lesson -- red with the dense plant thinned to a jump or to one value, the sparse one filled, either sized within the most pieces or
// from a count of pieces of its own (controls.ts, overflowPlants): a dictionary past MAX_PIECES refused one way alone.
test('@lesson a dictionary past the most pieces is refused by design both ways: a value at every counter of its run, and its first and last counters alone with one value', async () => {
    const { dense, sparse } = overflowPlants();
    const shown = (p: MaskResult) => parseTags(p.masked).map((t) => (t.kind === 'tier3' ? t.counter : -1));
    const held = (p: MaskResult) => p.dictionary.tier3.map((v) => [v.counter, typeof v.value === 'string' && v.value.length > 0]);
    const run = shown(dense);
    assert.deepEqual(run, Array.from({ length: run.length }, (_, k) => k + 1), 'dense: every counter of its run shown');
    assert.deepEqual(held(dense), run.map((k) => [k, true]), 'dense: a value at each');
    assert.deepEqual([shown(sparse), held(sparse)], [[1, run.length], [[1, true]]], 'sparse: the run\'s first and last counters alone, one value');
    const overflow = (await instrumentControls({ dev: ['a'], heldOut: ['b'] })).filter((c) => c.name.startsWith('a dictionary past the most pieces'));
    assert.deepEqual(overflow.map((c) => [c.expected, c.got]), [[1, 1], [1, 1]], JSON.stringify(overflow));
});

// @lesson -- red with the held-out part read by a score that scores it not (run.ts, heldOutPart), or its control run without its ids
// (controls.ts, instrumentControls): where the part is closed, a score of any other set would fail before it counts.
test('@lesson the held-out part is read only by a score that scores it: any other score reads it not, and runs every control but the part\'s own', async () => {
    const read = (sets: readonly string[]): unknown => {
        try { return heldOutPart(sets); } catch (error) { return error; }
    };
    assert.equal(read([]), null);
    assert.equal(read(['gold', 'detection-dev', 'classes', 'lot']), null);
    const controls = await instrumentControls(null);
    assert.deepEqual([controls.length, failedControls(controls).length, controls.some((c) => c.name.startsWith('the held-out part'))], [111, 0, false]);
});

test('a score of the held-out part reads both parts\' ids for its control', (t) => {
    const part = closedRead(t, () => heldOutPart(['detection-held-out']));
    if (part === null) return;
    assert.deepEqual([part.dev.length, part.heldOut.length], [144, 144]);
});

test('a held-out part read as the dev part is refused by its control: its cases are the dev part\'s', async () => {
    const heldOut = (c: { readonly name: string }) => c.name.startsWith('the held-out part');
    assert.equal(failedControls(await instrumentControls({ dev: ['a', 'b'], heldOut: ['a', 'b'] })).filter(heldOut).length, 1, 'read as the dev part');
    assert.equal(failedControls(await instrumentControls({ dev: ['a', 'b'], heldOut: ['c', 'd'] })).filter(heldOut).length, 0, 'read as itself');
});

// @lesson -- red with the commit left out of a measure's record, another than its code's, or its changed files unsaid either way (run.ts,
// runtimeRecord): a measure's records are scored again at later commits, and name the one they were measured at.
test('@lesson a measure\'s record of what ran it names the runtime\'s identity, Node\'s versions, the commit of its code and whether its tracked files differ from it', () => {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    assert.deepEqual(JSON.parse(runtimeRecord({ runtime: 'r' })), {
        identity: { runtime: 'r' }, node: process.version, unicode: process.versions.unicode, commit: git('rev-parse', 'HEAD'), changed: git('status', '--porcelain', '--untracked-files=no') !== '',
    });
    // A tree of its own, clean and then changed: the record says each.
    const repo = mkdtempSync(join(tmpdir(), 'gb-record-'));
    try {
        const g = (...args: string[]) => git('-C', repo, '-c', 'user.name=gb', '-c', 'user.email=gb@example.invalid', '-c', 'commit.gpgsign=false', ...args);
        g('init', '-q');
        writeFileSync(join(repo, 'a.txt'), 'a\n');
        g('add', 'a.txt');
        g('commit', '-q', '-m', 'a');
        const read = () => JSON.parse(runtimeRecord({ runtime: 'r' }, repo)) as { commit: string; changed: boolean };
        const clean = read();
        writeFileSync(join(repo, 'a.txt'), 'b\n');
        assert.deepEqual([clean.commit, clean.changed, read().changed], [g('rev-parse', 'HEAD'), false, true]);
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});

test('a leak is a letter or a digit under no span, whatever else covers the entity; a masked entity is no leak; punctuation is owed nothing', () => {
    const text = 'Mr. Ada Lovelace, 12-34';
    const c: GoldCase = {
        id: 'x', form: '', text, shapes: [],
        entities: [{ start: 4, end: 16, type: 'PERSON', surface: 'Ada Lovelace' }, { start: 18, end: 23, type: 'IDENTIFIER', surface: '12-34' }],
        controls: [],
    };
    const score = (spans: ReadonlyArray<readonly [number, number, string]>) => scoreSet([c], new Map([['x', plantedMasking(text, spans)]]));
    assert.equal(score([[4, 16, PERSON], [18, 20, PERSON], [21, 23, PERSON]]).total.leaked, 0, 'the hyphen between two spans is owed nothing');
    assert.equal(score([[4, 15, PERSON], [18, 23, PERSON]]).total.leaked, 1, 'one letter in clear is a leak');
    assert.deepEqual(score([[5, 16, PERSON]]).leaks.map((l) => [l.surface, l.got]), [['Ada Lovelace', 'partial'], ['12-34', 'clear']]);
    assert.equal(score([[18, 23, PERSON]]).total.mistyped, 1, 'an identifier under a person\'s tag');
});

test('the round trip compares bytes: NFD and NFC are two texts, a text is itself', () => {
    const nfd = 'Rene\u0301e';
    assert.equal(sameBytes(nfd, nfd), true);
    assert.equal(sameBytes(nfd, nfd.normalize('NFC')), false);
    assert.equal(sameBytes('A\u00a0B', 'A B'), false, 'a no-break space is not a space');
});

// @lesson -- red with a value past its family's cap counted by design or as a defect, or a first form past it given back for another
// writing counted apart or read against its tag (roundTrip.ts, BY_DESIGN, compared, tallyDifferences): the published columns take in a
// value the write holds too_long, or lose to it the defect that writing is.
test('@lesson a value past its family\'s cap, sealed and read back, is a difference of its own kind counted apart, neither by design nor a defect, where it stood whole; a first form past its cap given back for a shorter writing is the defect the whole form makes there; one at its cap is given back whole', () => {
    const tag = '[AMOUNT_0123456789abcdef_1]';
    const tally = (value: string) => {
        const trip = roundTrip(`Paid ${value}.`, { masked: `Paid ${tag}.`, namespace: '0123456789abcdef', dictionary: { tier3: [{ type: 'AMOUNT', counter: 1, value }], forms: [] } } as unknown as MaskResult,
            [{ start: 5, end: 5 + value.length, type: 'AMOUNT', tag, source: 'detector' }]);
        const t = emptyTally();
        tallyDifferences(t, trip.differences);
        return [trip.identical, t.byKind, t.byDesign, t.defects, t.pastCap];
    };
    assert.deepEqual(tally('9'.repeat(capOf('AMOUNT') + 1)), [false, { 'too-long': 1 }, 0, 0, 1]);
    assert.deepEqual(tally('9'.repeat(capOf('AMOUNT'))), [true, {}, 0, 0, 0], 'the control: at its cap, given back');
    const { long, trip } = pastCapFirstForm();
    const t = emptyTally();
    tallyDifferences(t, trip.differences);
    assert.deepEqual(trip.differences.map((d) => [d.kind, d.clear, d.decoded]), [['too-long', long, '[ORGANIZATION_0123456789abcdef]'], ['first-form', 'Northgate', long]]);
    assert.deepEqual([t.byKind, t.byFirstForm, t.byDesign, t.defects, t.pastCap], [{ 'too-long': 1, 'first-form': 1 }, { 'partial-name': 1 }, 0, 1, 1]);
});

test('an occurrence is bounded at a word\'s edges in a script written with spaces, found in any case, and its case said', () => {
    assert.deepEqual(occurrencesOf('IBAN: GB29, iban, IBANs, XIBAN, (IBAN)', 'IBAN').map((o) => [o.start, o.exact]), [[0, true], [12, false], [33, true]]);
    assert.deepEqual(occurrencesOf('Wales-based, Wales\u2019 law', 'Wales').map((o) => o.start), [0, 13], 'a hyphen and an apostrophe are edges');
    assert.deepEqual(occurrencesOf('Cafe\u0301 Cafe', 'Cafe').map((o) => o.start), [6], 'a combining mark joins the letter before it');
    assert.deepEqual(occurrencesOf('\u5f20\u4f1f\u548c\u674e\u5a1c', '\u5f20\u4f1f').map((o) => o.start), [0], 'an ideograph is an edge');
    assert.deepEqual(occurrencesOf('Ann and Anna', 'Ann').map((o) => o.start), [0]);
    assert.deepEqual(occurrencesOf('no letters here', '...'), []);
});

test('an occurrence is found whatever stands between its words: a no-break space, two spaces, a line break, a zero-width space', () => {
    const surface = 'Ada Lovelace';
    for (const gap of ['\u00a0', '  ', '\n', ' \u200b', '\u200f ']) {
        assert.deepEqual(occurrencesOf(`Pay Ada${gap}Lovelace now.`, surface).map((o) => [o.start, o.exact]), [[4, false]], JSON.stringify(gap));
    }
    assert.equal(keyOf('Ada\u00a0Lovelace \u200b'), keyOf(' ada lovelace'));
    assert.deepEqual(occurrencesOf('AdaLovelace and Ada-Lovelace', surface), [], 'no gap is no occurrence, and a hyphen is no gap');
});

test('the INKWELL class reads every occurrence the search finds, the masker\'s spans only for what it knows: an occurrence in another case is found and named', () => {
    const text = 'Card payment INKWELL STATIONERS on Monday; Inkwell Stationers again on Friday.';
    const m = plantedMasking(text, [[13, 31, '[ORGANIZATION_0123456789abcdef]']]);
    const [surface] = inkwellOf(surfacesOf({ text, ...m, model: [] }, [{ start: 13, end: 31, type: 'ORGANIZATION' }, { start: 43, end: 61, type: 'ORGANIZATION' }]));
    assert.equal(surface?.surface, 'INKWELL STATIONERS');
    assert.deepEqual(surface?.left.map((l) => [l.written, l.outcome, l.entity]), [['Inkwell Stationers', 'clear', true]]);
});

test('@lesson INKWELL reads the stages again as the product runs them: a value the model read is kept where it holds its kind, never gated as a name', () => {
    // The product gates the model's names alone (pipeline/spans.ts): a replay that gated every span of the model would drop an amount read
    // with no letter on the no-letter gate, and name an occurrence of it left a gate's.
    const text = 'Paid 45.00 to Ada Lovelace.';
    const model: NerSpan[] = [{ start: 5, end: 10, type: 'AMOUNT', category: 'amount', score: 0.9 }, { start: 14, end: 26, type: 'PERSON', category: 'person', score: 0.9 }];
    assert.deepEqual(stagesOf(text, model, []).kept.map((c) => text.slice(c.start, c.end)).sort(), ['45.00', 'Ada Lovelace']);
    // A value that holds nothing of its kind is the product's valueless: dropped, as the product drops it.
    assert.deepEqual(stagesOf('Call Tel. now.', [{ start: 5, end: 9, type: 'PHONE', category: 'phone', score: 0.9 }], []).kept, []);
});

test('the search steps over a code point outside the BMP whole: a match it rejects there neither loops for ever nor hides the next one', () => {
    assert.deepEqual(occurrencesOf('\u{1D7CF}2b', '\u{1D7CF}2'), [], 'a digit outside the BMP inside a longer word: none, and the search ends');
    assert.deepEqual(occurrencesOf('a\u{20000}Xb \u{20000}X.', '\u{20000}X'), [{ start: 6, end: 9, exact: true }], 'the first rejected, the second found');
});

test('a word of a masked name is a part only where it stands alone: inside an occurrence of the name, or on a stretch the class leaves, it is the class\'s; a word masked by itself is a surface of the class', () => {
    const text = 'Meridian Security wrote. Re: Meridian Security renewal. Security called.';
    const m = { text, ...plantedMasking(text, [[0, 17, '[ORGANIZATION_0123456789abcdef]']]), model: [] };
    const classLeft = inkwellOf(surfacesOf(m)).flatMap((s) => s.left);
    assert.deepEqual(classLeft.map((l) => l.written), ['Meridian Security'], 'the name left whole is the class\'s');
    assert.deepEqual(partsLeftOf(m, [], classLeft).map((p) => [p.written, p.start]), [['Security', text.lastIndexOf('Security')]], 'only the word standing alone');
    const alone = 'Meridian Security wrote. Security called. Then Security again.';
    const both = { text: alone, ...plantedMasking(alone, [[0, 17, '[ORGANIZATION_0123456789abcdef]'], [25, 33, '[ORGANIZATION_0123456789abcdef]']]), model: [] };
    assert.deepEqual(partsLeftOf(both, [], inkwellOf(surfacesOf(both)).flatMap((s) => s.left)), [], 'a word the masker masked alone is a surface: the class reads it');
});

test('a text the escape rewrote is scored on the text under its spans, and only when the stored masked text reads back to it', () => {
    const text = 'Note [PERSON_0123456789abcdef] by Ada.';
    const at = text.indexOf('Ada');
    const tag = '[PERSON_fedcba9876543210]';
    const line = (masked: string): Line => ({
        id: 'escaped', sha256: '', refused: null, masked, namespace: null, spans: [[at, at + 3, 'PERSON', tag, 'ner']], model: [], counts: null,
        identities: 1, roundTrip: null, ms: 0,
    });
    const stored = `${escapeLiterals(text.slice(0, at))}${tag}.`;
    assert.notEqual(escapeLiterals(text), text, 'the escape rewrites this text');
    assert.equal(scoredMasked(text, line(stored)), `Note [PERSON_0123456789abcdef] by ${tag}.`);
    assert.throws(() => scoredMasked(text, line(`${escapeLiterals(text.slice(0, at))}Ada ${tag}`)), /read back/, 'a stored text the spans do not give is refused');
});

test('@lesson the score\'s own controls count what was planted: a class page read through scoreOf against its case\'s truth, a page of a registry\'s case typed by the identities it was handed, and a line of another text refused', () => {
    const controls = scoreControls();
    assert.deepEqual(failedControls(controls), [], JSON.stringify(controls));
    assert.equal(controls.length, 6);
});
