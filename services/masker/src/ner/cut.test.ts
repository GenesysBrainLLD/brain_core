// The cut (ner/windows.ts, windowsOf) on what it may fail on: white space after the text's last word across a cut, which may throw before
// any call; a run with no white space -- a letter, hexadecimal, base64, DNA --, which a bound of each point would cut into 18 windows and
// three requests where a cut by units alone takes 8 and one, each window reading the run again to its end. Properties over texts generated
// around every cut: it never throws; each window within the plan's units and tokens; the cores tile the text; and no more windows nor
// requests than the units' cut where its windows each hold at most the plan's tokens. The cost linear; both cases through mask() and
// through the runtime's real adapter.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Span } from '../entities.ts';
import { mask } from '../pipeline/mask.ts';
import { productMaskDeps } from '../pipeline/product.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { assertLinear } from '../testing/cost.ts';
import { createNer } from './adapter.ts';
import { NER_CONFIGURATION, NER_MODEL, WINDOW_PLAN } from './model.ts';
import { nerDouble } from './testing/nerDouble.ts';
import { modelTokens } from './tokens.ts';
import { modelView, windowsOf, type NerWindow } from './windows.ts';
import { UNSET_PROFILE } from '../../../../packages/masker-wire/src/index.ts';

const never = new AbortController().signal;

/** A deterministic source of numbers (mulberry32), so that a failing text is the same text at every run. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * The units' cut: the plan's units alone. Its windows, where each holds at most the plan's tokens, are those no cut may add to: no window and
 * no request more for a text it reads within the model's budget.
 */
function unitsCut(text: string, width = WINDOW_PLAN.width, overlap = WINDOW_PLAN.overlap): Span[] {
    const white = (i: number) => /\s/.test(text[i]!);
    const lastWhite = (from: number, to: number) => {
        for (let i = to; i >= from; i--) if (white(i)) return i;
        return -1;
    };
    const pair = (at: number) => text.charCodeAt(at - 1) >= 0xd800 && text.charCodeAt(at - 1) <= 0xdbff && text.charCodeAt(at) >= 0xdc00 && text.charCodeAt(at) <= 0xdfff;
    const boundary = (at: number) => (at > 0 && at < text.length && pair(at) ? at - 1 : at);
    const spans: Span[] = [];
    let start = 0;
    while (text.length - start > width) {
        const space = lastWhite(start + Math.ceil(width / 2), start + width);
        const end = space > start ? space : boundary(start + width);
        spans.push({ start, end });
        const back = end - overlap;
        const before = lastWhite(start + 1, back - 1);
        const next = before >= 0 ? before + 1 : boundary(back);
        start = next > start ? next : end;
    }
    spans.push({ start, end: text.length });
    return spans;
}

const requestsOf = (windows: number) => Math.ceil(windows / NER_MODEL.limits.maxTexts);
const tokensOf = (text: string, w: Span) => modelTokens(modelView(text.slice(w.start, w.end)));

/** What a cut must hold on any admitted text; the failures, named, or none. */
function failures(name: string, text: string): string[] {
    let windows: NerWindow[];
    try {
        windows = windowsOf(text, WINDOW_PLAN);
    } catch (error) {
        return [`${name}: threw ${(error as Error).name}: ${(error as Error).message}`];
    }
    const out: string[] = [];
    if (windows[0]?.start !== 0 || windows[0].coreStart !== 0 || windows.at(-1)!.end !== text.length || windows.at(-1)!.coreEnd !== text.length) out.push(`${name}: the windows do not cover the text`);
    for (const [i, w] of windows.entries()) {
        if (w.end - w.start > WINDOW_PLAN.width) out.push(`${name}: window ${i} past the width, ${w.end - w.start} units`);
        const tokens = tokensOf(text, w);
        if (tokens > WINDOW_PLAN.widthTokens) out.push(`${name}: window ${i} past the tokens, ${tokens}`);
        const next = windows[i + 1];
        if (next !== undefined && w.coreEnd !== next.coreStart) out.push(`${name}: the cores of ${i} and ${i + 1} do not meet`);
    }
    // No window and no request more than the units' cut, where its windows each hold at most the plan's tokens.
    const units = unitsCut(text);
    if (units.every((w) => tokensOf(text, w) <= WINDOW_PLAN.widthTokens) && (windows.length > units.length || requestsOf(windows.length) > requestsOf(units.length))) {
        out.push(`${name}: ${windows.length} windows, ${requestsOf(windows.length)} requests, where the units' cut's ${units.length} and ${requestsOf(units.length)}`);
    }
    return out;
}

/** Plain English words, deterministic, with a space between each. */
function prose(length: number, random: () => number): string {
    const words = ['the', 'report', 'was', 'filed', 'on', 'time', 'and', 'reviewed', 'by', 'everyone', 'before', 'noon', 'Kensington'];
    let out = '';
    while (out.length < length) out += `${out ? ' ' : ''}${words[Math.floor(random() * words.length)]}`;
    return out.slice(0, length);
}

const BLANKS = [' ', '\n', '\t', '\r\n', String.fromCharCode(0xa0)];
const ALPHABETS: ReadonlyArray<readonly [string, string]> = [
    ['one letter', 'a'], ['hexadecimal', '0123456789abcdef'], ['base64', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'],
    ['DNA', 'ACGT'], ['marks', '!#%&*~|'], ['ideographs', Array.from({ length: 40 }, (_, i) => String.fromCharCode(0x4e00 + 37 * i)).join('')],
    ['U+FB2D', String.fromCharCode(0xfb2d)], ['letters and combining marks', `e${String.fromCharCode(0x301)}a${String.fromCharCode(0x308)}`],
];
/** Lengths at and around the plan's cuts: the width and each further cut a stride on, a unit or two either side. */
const AROUND = [1, 2, 3].flatMap((k) => [k * WINDOW_PLAN.width - (k - 1) * WINDOW_PLAN.overlap]).flatMap((at) => [-2, -1, 0, 1, 2, 7].map((d) => at + d));

test('@lesson the cut never throws on an admitted text: white space after the last word across a cut, white space alone, a long blank in the middle', () => {
    // Red with no word ending past the last unit of a cut through the white space after the text's last word, the cut reading a
    // word past the last -- a TypeError before any call to the model, on "a" and 3,000 spaces, on 2,990 units of prose and 11 line breaks.
    const random = seeded(1631);
    const found: string[] = [];
    found.push(...failures('"a" and 3,000 spaces', `a${' '.repeat(3000)}`), ...failures('3,001 spaces', ' '.repeat(3001)));
    for (const length of AROUND) {
        for (const tail of [1, 2, 9, 10, 11, 50, 150, 200, 400, 1500, 3000]) {
            const blank = BLANKS[Math.floor(random() * BLANKS.length)]!;
            const words = Math.max(1, length - tail);
            const text = `${prose(words, random)}${blank.repeat(Math.ceil(tail / blank.length))}`;
            found.push(...failures(`${words} units of prose and ${tail} of white space`, text));
            const middle = `${prose(Math.floor(length / 2), random)}${blank.repeat(tail)}${prose(Math.ceil(length / 2), random)}`;
            found.push(...failures(`a blank of ${tail} in the middle`, middle));
        }
    }
    assert.deepEqual(found, [], found.slice(0, 5).join('\n'));
});

test('@lesson a run with no white space is cut by its real tokens: no more windows nor requests than the units\' cut within the budget, each window within its units and tokens, whatever the run and the cut', () => {
    // Red with a run with no white space counted by the bound of each point -- two tokens a letter where the model reads one in sixteen --:
    // 20,000 units of one letter, of hexadecimal or of DNA taking 18 windows and three requests where the units' cut takes 8 and one.
    const random = seeded(1632);
    const found: string[] = [];
    for (const [name, alphabet] of ALPHABETS) {
        const chars = [...alphabet];
        const run = (n: number) => Array.from({ length: n }, () => chars[Math.floor(random() * chars.length)]!).join('').slice(0, n);
        for (const length of [...AROUND, 9_000, 20_000]) {
            found.push(...failures(`${name}, ${length} units`, run(length)));
            found.push(...failures(`prose, then ${name}`, `${prose(1500, random)} ${run(length)}`));
            found.push(...failures(`${name}, then prose`, `${run(length)} ${prose(1500, random)}`));
        }
    }
    // A code point past the BMP at a cut, and around it.
    const emoji = String.fromCodePoint(0x1f600);
    for (const length of AROUND) {
        for (const at of [-2, -1, 0, 1]) {
            const head = 'a'.repeat(Math.max(0, length + at));
            found.push(...failures(`a pair at ${length + at}`, `${head}${emoji}${'b'.repeat(400)}`));
        }
        found.push(...failures(`emoji, ${length} units`, emoji.repeat(Math.ceil(length / 2))));
    }
    assert.deepEqual(found, [], found.slice(0, 5).join('\n'));
    // The shapes, each 20,000 units: as many windows and requests as the units' cut.
    for (const [name, alphabet] of ALPHABETS.slice(0, 4)) {
        const chars = [...alphabet];
        const text = Array.from({ length: 20_000 }, () => chars[Math.floor(random() * chars.length)]!).join('');
        const windows = windowsOf(text, WINDOW_PLAN);
        assert.deepEqual([windows.length, requestsOf(windows.length)], [unitsCut(text).length, 1], name);
    }
});

test('@lesson the cut is linear in a run with no white space: four times the text costs about four times the reading, no stretch read again to a word\'s end at every window', () => {
    // Red with each window reading the run again from its piece to the word's end, and the overlap from the word's start: 4,000 to 16,000
    // units of one letter costing 11.6 times the operations.
    const random = seeded(1633);
    for (const [name, alphabet] of [['one letter', 'a'], ['hexadecimal', '0123456789abcdef'], ['DNA', 'ACGT'], ['ideographs', ALPHABETS[5]![1]]] as const) {
        const chars = [...alphabet];
        const text = Array.from({ length: 72_000 }, () => chars[Math.floor(random() * chars.length)]!).join('');
        assertLinear(`the cut of ${name}`, (t: string) => windowsOf(t, WINDOW_PLAN), (length: number) => text.slice(0, length), 72_000, Infinity);
    }
});

test('@lesson white space after the last word, through mask() on the product\'s windows: the text read, one call to the model', async () => {
    for (const text of [`a${' '.repeat(3000)}`, `Endpoint 192.0.2.1${' '.repeat(3000)}`, `${'the report '.repeat(272)}${'\n'.repeat(11)}`]) {
        const ner = nerDouble();
        const result = await mask(text, productMaskDeps({ keys: TEST_KEYS, ner, random: (n) => new Uint8Array(n).fill(7), rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), never);
        assert.equal(ner.calls.length, 1, 'one call');
        assert.ok(result.masked.length >= text.length - 20, 'the text read');
    }
});

test('@lesson a run of 20,000 units through the runtime\'s real adapter makes one request, as the units\' cut does', async () => {
    // Counted on the transport: the adapter sends at most eight windows a request, and 18 windows would make three.
    const dir = mkdtempSync(join(tmpdir(), 'gb-cut-'));
    const socketPath = join(dir, 'ner.sock');
    const runtime = 'TEST counted transport';
    const reported = { model: NER_MODEL.model, revision: NER_MODEL.revision, threshold: NER_MODEL.threshold, labels: NER_MODEL.labelsVersion, runtime, configuration: NER_CONFIGURATION };
    const received: number[] = [];
    const server = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
            const texts = (JSON.parse(Buffer.concat(chunks).toString('utf8')) as { texts: string[] }).texts;
            received.push(texts.length);
            const data = JSON.stringify({ identity: reported, spans: texts.map(() => []) });
            res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) });
            res.end(data);
        });
    });
    await new Promise<void>((resolve) => server.listen(socketPath, resolve));
    try {
        const random = seeded(1634);
        for (const alphabet of ['a', '0123456789abcdef', 'ACGT']) {
            received.length = 0;
            const text = Array.from({ length: 20_000 }, () => alphabet[Math.floor(random() * alphabet.length)]!).join('');
            const ner = createNer({ endpoint: { socketPath }, runtime, timeoutMs: 20_000 });
            await mask(text, productMaskDeps({ keys: TEST_KEYS, ner, random: (n) => new Uint8Array(n).fill(7), rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), never);
            assert.deepEqual([received.length, received.reduce((a, b) => a + b, 0)], [1, unitsCut(text).length], alphabet);
        }
    } finally {
        try {
            server.closeAllConnections();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }
});

/** A word the library reads whole and splits where a window cuts it: a URL with a path and a query, a signed URL, an e-mail address with a long local part, a handle, words joined by hyphens. */
function splitWord(kind: string, length: number, random: () => number): string {
    const hex = (n: number) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(random() * 16)]).join('');
    let out = '';
    if (kind === 'a URL') {
        out = 'https://example.com/';
        while (out.length < length) out += `report/${hex(6)}?id=${hex(8)}&page=${Math.floor(random() * 100)}&`;
    } else if (kind === 'a signed URL') {
        out = 'https://bucket.example.com/file.pdf?X-Signature=';
        while (out.length < length) out += hex(64);
    } else if (kind === 'an e-mail address') {
        while (out.length < length - 17) out += `${hex(5)}.`;
        return `${out.slice(0, Math.max(1, length - 17))}@mail.example.com`;
    } else if (kind === 'a hyphen join') {
        while (out.length < length) out += `${hex(6)}-`;
    } else {
        out = '@';
        while (out.length < length) out += `${hex(7)}_`;
    }
    return out.slice(0, length);
}

test('@lesson a word the library splits -- a URL, a signed URL, an e-mail address, a handle, a hyphen join -- longer than a window is cut by its real tokens: no more windows nor requests than the units\' cut within the budget', () => {
    // Red with such a word keeping the bound of each point where a window cuts it -- two tokens a character where the model reads a URL's in
    // a half --: a URL of 3,500 units taking four windows where the units' cut takes two, a handle's page twelve where it takes six, and prose
    // around a URL a request more, its windows each within the budget.
    const random = seeded(1641);
    const found: string[] = [];
    for (const kind of ['a URL', 'a signed URL', 'an e-mail address', 'a handle', 'a hyphen join']) {
        for (const length of [...AROUND, 3_500, 9_000, 19_000]) {
            found.push(...failures(`${kind}, ${length} units`, splitWord(kind, length, random)));
            found.push(...failures(`prose, then ${kind} of ${length}`, `${prose(1500, random)} ${splitWord(kind, length, random)}`));
            found.push(...failures(`${kind} of ${length}, then prose`, `${splitWord(kind, length, random)} ${prose(1500, random)}`));
        }
    }
    assert.deepEqual(found, [], found.slice(0, 5).join('\n'));
});

/** Prose of ideographs with their commas: no white space, every 20 ideographs a word of the library's. */
function ideographProse(length: number, random: () => number): string {
    const ideographs = Array.from({ length: 60 }, (_, i) => String.fromCharCode(0x4e00 + 97 * i));
    let out = '';
    while (out.length < length) {
        for (let k = 0; k < 20; k++) out += ideographs[Math.floor(random() * ideographs.length)];
        out += String.fromCharCode(0xff0c);
    }
    return out.slice(0, length);
}

test('@lesson dense text with no white space keeps its overlap: a name no longer than half of it, across any cut of a page of ideograph prose, is whole in the window whose core holds its start, and masked through mask()', async () => {
    // Red with the next window starting at the cut itself where an overlap's units hold more tokens than the plan's and no white space stands
    // among them -- no overlap at all --: a name across a cut of Chinese or Japanese prose read by neither window, where the units' overlap
    // reads it whole.
    const random = seeded(1642);
    // A run of ideographs with no mark at all, one word of the library's: its overlap read back inside it, within the plan's tokens.
    const run = Array.from({ length: 6000 }, () => String.fromCharCode(0x4e00 + 97 * Math.floor(random() * 60))).join('');
    const runWindows = windowsOf(run, WINDOW_PLAN);
    const runOverlaps = runWindows.slice(1).map((w, i) => runWindows[i]!.end - w.start);
    assert.ok(runOverlaps.every((o) => o >= WINDOW_PLAN.overlapTokens / 2), `a run of ideographs: overlaps ${runOverlaps.join(', ')}`);
    const page = ideographProse(6000, random);
    const windows = windowsOf(page, WINDOW_PLAN);
    assert.ok(windows.length >= 3, `${windows.length} windows`);
    const name = Array.from({ length: 4 }, (_, i) => String.fromCharCode(0x6b27 + i)).join('');
    const unread: number[] = [];
    for (const w of windows.slice(0, -1)) {
        for (let at = w.end - name.length + 1; at < w.end; at++) {
            const text = page.slice(0, at) + name + page.slice(at + name.length);
            const cut = windowsOf(text, WINDOW_PLAN);
            const holder = cut.find((x) => x.coreStart <= at && at < x.coreEnd)!;
            if (!(holder.start <= at && at + name.length <= holder.end)) unread.push(at);
        }
    }
    assert.deepEqual(unread, [], 'every placement across a cut is whole in the window whose core holds its start');
    const overlaps = windows.slice(1).map((w, i) => windows[i]!.end - w.start);
    assert.ok(overlaps.every((o) => o >= 2 * name.length), `overlaps ${overlaps.join(', ')}`);
    // Through mask(), the name a word of its own between two commas -- the model labels the library's words, and a run of ideographs is one
    // -- across each of the first two cuts, the model's double reading it wherever a window holds it whole: masked at each.
    const comma = String.fromCharCode(0xff0c);
    for (const w of windows.slice(0, 2)) {
        const at = w.end - 3;
        const text = page.slice(0, at) + comma + name + comma + page.slice(at + name.length + 2);
        const ner = nerDouble({ names: [{ surface: name, category: 'person', score: 0.9 }] });
        const result = await mask(text, productMaskDeps({ keys: TEST_KEYS, ner, random: (n) => new Uint8Array(n).fill(7), rootGeneration: 0, knownTypes: new Map(), vetoes: { pairs: [], past: false }, profile: UNSET_PROFILE }), never);
        assert.ok(!result.masked.includes(name), `the name across the cut at ${w.end} masked`);
    }
});

test('@lesson dense text with rare white space keeps its overlap: Chinese or Japanese with spaced Latin words, Thai with phrases longer than the stretch -- every overlap at least half the stretch, a name of two words across a cut whole in the window whose core holds its start ', () => {
    // Red with the next window starting at the stretch's first white space -- the space before the last Latin word before the cut, an
    // overlap of 4 to 13 units -- and a word longer than the stretch before a cut read back all or nothing, an overlap of none, where the
    // units' cut keeps 384.
    const random = seeded(1643);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;
    const ideograph = () => String.fromCharCode(0x4e00 + 97 * Math.floor(random() * 60));
    const kana = () => String.fromCharCode(0x3041 + Math.floor(random() * 80));
    const thai = () => String.fromCharCode(0x0e01 + Math.floor(random() * 46));
    const latin = () => pick(['API', 'Kubernetes', 'GDPR', 'PDF', 'version', 'Excel', 'Zoom', '2026']);
    const page = (unit: () => string, comma: string, length: number, spaced: boolean, phrase: [number, number]) => {
        let out = '';
        while (out.length < length) {
            const n = phrase[0] + Math.floor(random() * (phrase[1] - phrase[0]));
            for (let k = 0; k < n; k++) out += unit();
            out += spaced && random() < 0.3 ? ` ${latin()} ` : comma;
        }
        return out.slice(0, length);
    };
    const shapes: ReadonlyArray<readonly [string, string]> = [
        ['Chinese with spaced Latin words', page(ideograph, String.fromCharCode(0xff0c), 9000, true, [5, 30])],
        ['Japanese with spaced Latin words', page(() => (random() < 0.6 ? kana() : ideograph()), String.fromCharCode(0x3001), 9000, true, [10, 60])],
        ['Thai, phrases up to 600 units between spaces', page(thai, ' ', 9000, false, [20, 600])],
    ];
    const failures: string[] = [];
    for (const [name, text] of shapes) {
        const windows = windowsOf(text, WINDOW_PLAN);
        const overlaps = windows.slice(1).map((w, i) => windows[i]!.end - w.start);
        if (overlaps.some((o) => o < 150)) failures.push(`${name}: overlaps ${overlaps.join(', ')}`);
        // A name of two words, a space between, across each cut: whole in the window whose core holds its start.
        const twoWords = 'Somchai Jaidee';
        for (const w of windows.slice(0, -1)) {
            const at = w.end - 8;
            const placed = text.slice(0, at) + twoWords + text.slice(at + twoWords.length);
            const cut = windowsOf(placed, WINDOW_PLAN);
            const holder = cut.find((x) => x.coreStart <= at && at < x.coreEnd)!;
            if (!(holder.start <= at && at + twoWords.length <= holder.end)) failures.push(`${name}: the name at ${at} whole in no window holding its start`);
        }
    }
    assert.deepEqual(failures, [], failures.join('\n'));
});
