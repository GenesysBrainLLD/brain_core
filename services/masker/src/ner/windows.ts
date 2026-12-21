// The NER reads a long text in overlapping windows; every other detector reads it whole. A window holds at most
// `width` UTF-16 units and `widthTokens` of the model's tokens (services/masker/src/ner/tokens.ts, counted on the model's view of it): the
// units because the runtime reads no longer text, the tokens because the model's work follows them. Each cut goes back to the whitespace
// before it, so no word is cut but one longer than a window, cut inside it, each piece counted as the window reads it; the next window
// starts `overlap` units back, at a whitespace or, where those units hold more than `overlapTokens` tokens, at the stretch that holds as
// many. A window's core is the window less half of each overlap: every position is in exactly one core, and a span is kept by the window
// whose core holds its start, so that an entity no longer than half its cut's overlap is read whole once -- the windows' promise, which
// ends past it. The views of a write's URLs, their separators read as spaces, are one more text of its one detect call, after its windows
// and only where its last request has room (services/masker/src/pipeline/urls.ts): nothing the windows read moves, no call makes a request
// more, and a URL left out is read by the windows alone. The plan is WINDOW_PLAN, in services/masker/src/ner/model.ts.

import { isNameReading, type Reading } from '../categories.ts';
import type { Span } from '../entities.ts';
import { readDigits } from '../detectors/separators.ts';
import { nfkcUnitView } from '../pipeline/fold.ts';
import { failedGate } from '../pipeline/gates.ts';
import { holdsItsKind } from '../pipeline/modelValues.ts';
import { urlsOf, urlView } from '../pipeline/urls.ts';
import { NER_MODEL, type WindowPlan } from './model.ts';
import { NerUnavailable, type NerPort, type NerSpan } from './port.ts';
import { libraryWords, MAX_MODEL_TOKENS, modelTokens, PERIOD_TOKENS, pieceTokens, prefixTokens, readsWhole, wordTokens } from './tokens.ts';

/** A window's width and overlap (ner/model.ts, beside WINDOW_PLAN: the model's module imports nothing from this one, which reads its request size). */
export type { WindowPlan };

/** A window over the text, and its core: the part of it whose spans it keeps. */
export type NerWindow = Span & { readonly coreStart: number; readonly coreEnd: number };

const WHITESPACE = /\s/;

function isHigh(code: number): boolean {
    return code >= 0xd800 && code <= 0xdbff;
}

function isLow(code: number): boolean {
    return code >= 0xdc00 && code <= 0xdfff;
}

/** A cut at `at` that does not split a surrogate pair: one unit earlier when it would. */
function codePointBoundary(text: string, at: number): number {
    return at > 0 && at < text.length && isHigh(text.charCodeAt(at - 1)) && isLow(text.charCodeAt(at)) ? at - 1 : at;
}

/** The last whitespace in [from, to], or -1. */
function lastWhitespace(text: string, from: number, to: number): number {
    for (let i = to; i >= from; i--) if (WHITESPACE.test(text[i])) return i;
    return -1;
}

/** The most tokens one code point is counted, read as a word of its own: the word start and a lowercase decomposed in four. */
const MOST_A_POINT = 5;

/**
 * The words of a text's view as the library splits them, each with its tokens, and what a stretch of it is counted: the words it holds
 * whole by their tokens, a word it cuts at either edge by the piece the window reads (prefixTokens where readsWhole, else pieceTokens).
 * Each window reads its own units alone, never a word past them: no window reads a run with no white space again to its end.
 */
function tokenReading(view: string) {
    const words = libraryWords(view);
    const tokens = words.map(([s, e]) => wordTokens(view.slice(s, e)));
    const whole = words.map(([s, e]) => readsWhole(view, s, e));
    /** The first word that ends past `at`, by halves. */
    const endingPast = (at: number): number => {
        let lo = 0;
        let hi = words.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (words[mid]![1] <= at) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };
    const insidePair = (at: number) => at > 0 && at < view.length && isHigh(view.charCodeAt(at - 1)) && isLow(view.charCodeAt(at));
    /** The furthest end of a window from `start` within `cap` units' end and `budget` tokens: by words, and in a word that does not fit, by its piece. */
    /** The furthest end in (from, to] whose stretch from `from`, read alone as the library reads it, holds at most `room` tokens: by halves. */
    const furthestAlone = (from: number, to: number, room: number): number => {
        let at = from;
        let past = to;
        while (at < past) {
            let mid = at + Math.ceil((past - at) / 2);
            if (insidePair(mid)) mid -= 1;
            if (mid <= at) break;
            if (pieceTokens(view, from, mid) <= room) at = mid;
            else past = mid - 1;
        }
        return at;
    };
    const reach = (start: number, cap: number, budget: number): number => {
        // A window that starts inside a word the library splits -- a URL, an address, a handle, a hyphen join -- reads its own text: the
        // window counted whole as the library splits it, the piece and every word after it, so that no word of it is counted as the
        // text around it splits it.
        const first = endingPast(start);
        if (first < words.length && words[first]![0] < start && !whole[first]) {
            return pieceTokens(view, start, cap) <= budget ? cap : furthestAlone(start, cap, budget);
        }
        let spent = 0;
        for (let k = first; k < words.length; k++) {
            const [ws, we] = words[k]!;
            const from = Math.max(ws, start);
            if (from >= cap) break;
            if (from === ws && we <= cap && spent + tokens[k]! <= budget) {
                spent += tokens[k]!;
                continue;
            }
            const to = Math.min(we, cap);
            if (whole[k]) {
                // The piece of the word the window holds, read once: each of its prefixes counted as the window would read it, the window
                // ending at the furthest one within the budget.
                const counts = prefixTokens(view, from, to);
                if (to === we && spent + counts[to - from]! <= budget) {
                    spent += counts[to - from]!;
                    continue;
                }
                let at = from;
                for (let x = from + 1; x <= to; x++) if (!insidePair(x) && spent + counts[x - from]! <= budget) at = x;
                return at;
            }
            // A word the library splits, from its start, that the window does not hold whole: the window ends inside it, at the furthest
            // end within the budget, the piece read as the library reads it there, at the window's end (pieceTokens).
            return furthestAlone(from, to, budget - spent);
        }
        return cap;
    };
    /**
     * Where an overlap ending at `end` may start at the latest and hold no more than `budget` tokens: a word's start, a point no earlier
     * than `floor` inside the word the cut crosses, or `end`. Where white space after the text's last word crosses the cut, no word ends
     * past it, and the last word is read first, never a word past it.
     */
    const back = (end: number, budget: number, floor: number): number => {
        let spent = 0;
        let at = end;
        for (let k = Math.min(endingPast(end - 1), words.length - 1); k >= 0; k--) {
            const [ws, we] = words[k]!;
            if (ws >= end) continue;
            // A word before the cut is counted whole; the word the cut crosses, from the floor at most to the cut.
            const crossed = we > end;
            const stop = crossed ? end : we;
            const from = crossed ? Math.max(ws, floor) : ws;
            const pieceCost = (x: number) => (whole[k] ? prefixTokens(view, x, stop)[stop - x]! : pieceTokens(view, x, stop));
            const cost = crossed ? pieceCost(from) : tokens[k]!;
            if (spent + cost <= budget) {
                spent += cost;
                at = from;
                if (crossed && from > ws) break;
                continue;
            }
            // A word that does not fit -- the one the cut crosses, or a long one before it -- read back from its end to the furthest
            // point within what is left of the budget and no further back than the floor, found by halves, never inside a pair: read all
            // or nothing, a run of ideographs or a long phrase of a script written with no spaces before the cut would leave no overlap.
            const low = Math.max(ws, floor);
            if (low >= stop) return at;
            if (spent + pieceCost(low) <= budget) return low;
            let fits = stop;
            let fails = low;
            while (fits - fails > 1) {
                let mid = fails + ((fits - fails) >> 1);
                if (insidePair(mid)) mid += 1;
                if (mid >= fits) break;
                if (spent + pieceCost(mid) <= budget) fits = mid;
                else fails = mid;
            }
            return fits === stop ? at : fits;
        }
        return at;
    };
    return { reach, back };
}

/**
 * The windows of a text, in order; one window when the text fits in one. A plan that cannot advance -- an overlap of half the width or
 * more, in units or in tokens, or a width under two -- is refused with a RangeError: it is a constant, not an input.
 */
export function windowsOf(text: string, plan: WindowPlan): NerWindow[] {
    const { width, overlap, widthTokens, overlapTokens } = plan;
    if (![width, overlap, widthTokens, overlapTokens].every(Number.isInteger) || width < 2 || overlap < 0 || 2 * overlap + 2 > width
        || overlapTokens < 0 || 2 * overlapTokens + 2 * MOST_A_POINT + PERIOD_TOKENS > widthTokens) {
        throw new RangeError('a window plan needs integers with width >= 2 * overlap + 2, in units and in tokens');
    }
    if (text.length === 0) return [];
    const { reach, back } = tokenReading(modelView(text));
    const budget = widthTokens - PERIOD_TOKENS;
    const spans: Span[] = [];
    let start = 0;
    for (;;) {
        // How far the window may reach: its width in units, and its tokens, the period the library may end it with counted.
        const limit = reach(start, Math.min(text.length, start + width), budget);
        if (limit >= text.length) break;
        // The cut: the window ends at the last whitespace of its second half, which it leaves out; a run with none (one very long word)
        // is cut where its reach ends, at a code point.
        const space = lastWhitespace(text, start + Math.ceil((limit - start) / 2), limit);
        const end = space > start ? space : codePointBoundary(text, limit);
        spans.push({ start, end });
        // The next window starts at least `overlap` units before this end, at the word after a whitespace; where those units hold more
        // than `overlapTokens` tokens, at the start of the stretch of `overlapTokens` tokens before the end -- a word's start, or a point
        // inside a word too long for the stretch: begun at the first whitespace in it, or at the cut, the overlap of Chinese, Japanese or
        // Thai text would be a few units, or none.
        const units = end - overlap;
        const tokens = back(end, overlapTokens, codePointBoundary(text, units));
        let next: number;
        if (tokens <= units) {
            const before = lastWhitespace(text, start + 1, units - 1);
            next = before >= 0 ? before + 1 : codePointBoundary(text, units);
        } else {
            next = tokens;
        }
        start = next > start ? next : end;
    }
    spans.push({ start, end: text.length });
    return spans.map((w, i) => ({
        ...w,
        coreStart: i === 0 ? 0 : coreBoundary(spans[i - 1], w),
        coreEnd: i === spans.length - 1 ? text.length : coreBoundary(w, spans[i + 1]),
    }));
}

/** Where the core of `left` ends and that of `right` starts: the middle of their overlap. */
function coreBoundary(left: Span, right: Span): number {
    return right.start + Math.floor((left.end - right.start) / 2);
}

/**
 * The text as the model reads it: every digit of another script and every fullwidth form written as its ASCII form, as the detectors
 * read them (detectors/separators.ts, readDigits), one UTF-16 unit for one, so that every offset of the view is the text's own. The model
 * read a phone, a card or a house number in fullwidth or Arabic-Indic digits badly, and in this view it reads them as it reads ASCII ones.
 */
export function modelView(text: string): string {
    return readDigits(text);
}

/**
 * Whether a reading can mask: a name the gates pass (pipeline/gates.ts: no edge cut through a word, a letter), a value that holds a
 * character of its kind (pipeline/modelValues.ts). The others are dropped and counted where the pipeline drops them, and never take a cut's
 * place from a reading of their category that can.
 */
export function readingMasks(text: string, span: NerSpan): boolean {
    return isNameReading(span.category) ? failedGate(text, span) === undefined : holdsItsKind(span.category, text, span);
}

/** Whether a text, as the masking hands it to the model, holds more of the model's tokens than one text may: the admission's measure. */
export const pastTheTokens = (text: string): boolean => modelTokens(modelView(text)) > MAX_MODEL_TOKENS;

/** What the URLs' own text gives: the guide's values inside a URL, a person, a handle, an organization, a place. */
const URL_READINGS: ReadonlySet<Reading> = new Set<Reading>(['person', 'username', 'organization', 'country', 'region', 'city', 'site']);

/** The URLs' own text: their views, one a line, and for each line where it stands in that text and every place its URL stands in the write's. */
export type UrlText = {
    readonly text: string;
    readonly lines: ReadonlyArray<{ readonly start: number; readonly end: number; readonly at: readonly number[] }>;
};

/**
 * The URLs' own text a call has room for beside a text's windows (THE URLS' OWN TEXT, above): every URL's view, once, one a line, within
 * `maxChars` and the tokens of one text (ner/tokens.ts); none where the windows fill their last request, but on a page `past` the tokens as
 * admitted, whose windows go one a request (calls/turns.ts, gatedPort), so that its URLs are read whatever its windows' count.
 */
export function urlText(text: string, windows: number, maxChars: number, past = pastTheTokens(text)): UrlText | undefined {
    if (windows % NER_MODEL.limits.maxTexts === 0 && !past) return undefined;
    const places = new Map<string, number[]>();
    for (const url of urlsOf(text)) {
        // Its view on the NFKC unit view, one unit for one (fold.ts, nfkcUnitView), so that the model's readings come back unit for unit: a
        // full-width separator a space, the Arabic decimal separator, which NFKC keeps, as written; the model reads the line in its own view.
        const view = urlView(nfkcUnitView(text.slice(url.start, url.end)));
        const at = places.get(view);
        if (at === undefined) places.set(view, [url.start]);
        else at.push(url.start);
    }
    let joined = '';
    let tokens = 0;
    const lines: Array<{ readonly start: number; readonly end: number; readonly at: readonly number[] }> = [];
    for (const [view, at] of places) {
        const start = lines.length === 0 ? 0 : joined.length + 1;
        if (start + view.length > maxChars) continue;
        const own = modelTokens(modelView(view));
        if (tokens + own > MAX_MODEL_TOKENS) continue;
        tokens += own;
        joined = lines.length === 0 ? view : `${joined}\n${view}`;
        lines.push({ start, end: start + view.length, at });
    }
    return lines.length === 0 ? undefined : { text: joined, lines };
}

/**
 * The spans of the whole text, its windows and the URLs' own text read in ONE detect call: every reading handed on, the pipeline deciding
 * what each masks (pipeline/spans.ts), but one that can mask over the one of its category kept before it, as the window after a cut reads
 * the end of a name its neighbour read whole, so that a reading a cut crosses is taken once. A URL's reading is weighed against no window's.
 */
export async function detectWindowed(port: NerPort, text: string, plan: WindowPlan, signal: AbortSignal, past = pastTheTokens(text)): Promise<NerSpan[]> {
    if (plan.width > port.maxChars) throw new RangeError('a window plan wider than the port reads');
    const windows = windowsOf(text, plan);
    if (windows.length === 0) return [];
    const urls = urlText(text, windows.length, port.maxChars, past);
    const texts = windows.map((w) => modelView(text.slice(w.start, w.end)));
    const answers = await port.detect(urls === undefined ? texts : [...texts, modelView(urls.text)], signal);
    if (answers.length !== texts.length + (urls === undefined ? 0 : 1)) throw new NerUnavailable();
    const kept: NerSpan[] = [];
    const inert: NerSpan[] = [];
    windows.forEach((w, i) => {
        // The window's own readings, those whose start its core holds, on the text's offsets: a reading the window does not keep takes
        // no place.
        for (const s of answers[i]!) {
            const span = { ...s, start: s.start + w.start, end: s.end + w.start };
            if (span.start < w.coreStart || span.start >= w.coreEnd) continue;
            (readingMasks(text, span) ? kept : inert).push(span);
        }
    });
    kept.sort((a, b) => a.start - b.start || a.end - b.end || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
    const out: NerSpan[] = [];
    const lastEnd = new Map<Reading, number>();
    for (const span of kept) {
        if (span.start < (lastEnd.get(span.category) ?? 0)) continue;
        out.push(span);
        lastEnd.set(span.category, span.end);
    }
    if (urls !== undefined) out.push(...urlReadings(text, urls, answers[texts.length]!));
    return [...out, ...inert].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** The readings of the URLs' own text that can mask, each within one line, at every place its URL stands, marked fromUrl. */
function urlReadings(text: string, urls: UrlText, answer: readonly NerSpan[]): NerSpan[] {
    const out: NerSpan[] = [];
    for (const s of answer) {
        if (!URL_READINGS.has(s.category)) continue;
        let lo = 0;
        let hi = urls.lines.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (urls.lines[mid]!.end < s.start) lo = mid + 1;
            else hi = mid;
        }
        const line = urls.lines[lo];
        if (line === undefined || s.start < line.start || s.end > line.end) continue;
        for (const at of line.at) {
            const span: NerSpan = { ...s, start: s.start - line.start + at, end: s.end - line.start + at, fromUrl: true };
            if (readingMasks(text, span)) out.push(span);
        }
    }
    return out;
}
