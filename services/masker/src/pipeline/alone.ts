// THE NAMES READ ALONE: what the model reads of a name with nothing around it, in one call more, each text once, a document session's cache
// answering what its earlier pages read. An organization's or a place's reading beside words a name writes -- words that open with a
// capital or a letter of no case, the small words between two of them, one space apart, no full stop between, a sentence's first word only
// where a reading covers it -- is read again with them, its run; a name the model reads there that holds the reading and is longer is the
// name, masked whole. A run past the model's widest span is read in pieces of that span, each half the one before, the readings that meet
// joined (widened): a name longer than the model reads at once, its seed or none -- a run that long no reading covers is read too. One past
// twice the span or the longest text the model takes, or holding a text past the tokens of one, is not read. And the words that the model
// took for a card, with no card's number in them -- a shop's or a town's name in a statement's line --, are read again, themselves alone,
// where nothing else the context read hides them: a name the model reads there is one, and what it reads as none stays as it is.
// alone.test.ts holds each rule.

import { TAG_TYPE, type Reading } from '../categories.ts';
import { LIST_CONJUNCTIONS } from '../detectors/cldrTables.ts';
import type { NerPort, NerSpan } from '../ner/port.ts';
import { MAX_MODEL_TOKENS, modelTokens } from '../ner/tokens.ts';
import { modelView, readingMasks } from '../ner/windows.ts';
import type { SecondaryCache } from './secondaryCache.ts';

/** The widest span the model reads, in words: the pinned weights' own (config.json's max_width, its sha256 in ner-runtime/model.json). */
export const SPAN_WORDS = 8;

const NAMES: ReadonlySet<Reading> = new Set<Reading>(['person', 'organization', 'country', 'region', 'city', 'site']);
/** What a run read alone adds: an organization's or a place's reading. */
export const READ_ALONE: readonly Reading[] = Object.freeze(['organization', 'country', 'region', 'city', 'site']);
/** The conjunctions the runtime's CLDR writes between a list's two items, in small letters: what parts two names the context read apart (cldrTables.ts). */
const CONJUNCTIONS: ReadonlySet<string> = new Set(LIST_CONJUNCTIONS);
const PLACES: ReadonlySet<Reading> = new Set<Reading>(['country', 'region', 'city', 'site']);

const SPACE_OF_A_LINE = /[^\S\n\r]/u;

/** Of spans sorted by start, the first that starts at `at` or past it, by halves. */
function firstFrom(spans: readonly { readonly start: number }[], at: number): number {
    let lo = 0;
    let hi = spans.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (spans[mid]!.start >= at) hi = mid;
        else lo = mid + 1;
    }
    return lo;
}

/** Whether some span holds a stretch: the spans by start, and the farthest end of those up to each, read by halves. */
function holderOf(spans: readonly { readonly start: number; readonly end: number }[]): (start: number, end: number) => boolean {
    const sorted = [...spans].sort((a, b) => a.start - b.start);
    const reach: number[] = [];
    sorted.forEach((s, i) => reach.push(Math.max(s.end, i > 0 ? reach[i - 1]! : -1)));
    return (start, end) => {
        const i = firstFrom(sorted, start + 1) - 1;
        return i >= 0 && reach[i]! >= end;
    };
}

/** The first word that ends past `at`, by halves; the words' count where none does. */
function firstEndingPast(words: readonly Word[], at: number): number {
    let lo = 0;
    let hi = words.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (words[mid]!.end > at) hi = mid;
        else lo = mid + 1;
    }
    return lo;
}

const SENTENCE_END = /[.!?]/u;
/** A word as a run reads it: letters, marks and digits, with the apostrophes, hyphens, dots and ampersands written inside it. */
const WORD = /[\p{L}\p{M}\p{N}]+(?:[\u2019'.&-][\p{L}\p{M}\p{N}]+)*\.?|&/gu;
/** What may stand between two words of one run: one space; a comma parts a list, two spaces or a tab a table's cells (amount.ts, a cell's edges). */
const BETWEEN = /^[^\S\n\r\t\v\f]?$/u;
/** What parts two cells inside a reading: a tab, or two spaces -- a reading across them is no name's run, nor its seed. */
const ACROSS_CELLS = /\t|[^\S\n\r]{2}/u;
/** A word a name writes opens with a capital, or with a letter of a script that writes none (Lo: Arabic, Hebrew, Devanagari, Han). */
const opensWithCapital = (word: string) => /^[\p{Lu}\p{Lt}\p{Lo}]/u.test(word);
/**
 * The longest run read, in words: two of the model's widest spans, read in pieces of one, each half the one before (namesAlone) -- the bound
 * a reading's reach takes so that a text's line of names costs each reading two spans at most; a longer run is read where a list's conjunction
 * parts it, the part that holds the reading alone, and a name past it in no piece (declared).
 */
export const RUN_WORDS = 2 * SPAN_WORDS;
/** The small words in a row between two capitals of a run past the span: with its two capitals within half a span and one word, so that one piece reads them whole. */
const PIECE_STRETCH = SPAN_WORDS / 2 - 1;
const smallWord = (word: string) => /^[\p{Ll}]/u.test(word) || word === '&';

type Word = { readonly start: number; readonly end: number; readonly capital: boolean; readonly small: boolean; readonly stop: boolean };
/** A text's lines: where each starts, found once, and the words a run reads of each, read once. */
type Lines = { readonly starts: readonly number[]; readonly words: Map<number, Word[]> };
const linesOf = (text: string): Lines => ({ starts: [0, ...Array.from(text.matchAll(/\n/gu), (m) => m.index + 1)], words: new Map() });

/**
 * The words of a line of the text, with what each opens with: a word that opens its sentence -- its line's first, or after a full stop, a
 * question or an exclamation mark -- has its capital from the sentence, and stops a run where no reading of the context covers it.
 */
function wordsOf(text: string, from: number, to: number, covered: (w: { readonly start: number; readonly end: number }) => boolean): Word[] {
    const out: Word[] = [];
    for (const m of text.slice(from, to).matchAll(WORD)) {
        const start = from + m.index!;
        const word = { start, end: start + m[0].length };
        let before = start;
        while (before > from && SPACE_OF_A_LINE.test(text[before - 1]!)) before--;
        const opensSentence = before === from || (before < start && SENTENCE_END.test(text[before - 1]!));
        const stops = opensSentence && !covered(word);
        out.push({ ...word, capital: !stops && opensWithCapital(m[0]), small: !stops && smallWord(m[0]), stop: m[0].endsWith('.') });
    }
    return out;
}

/**
 * The run of `reading`: the words around it in its line, one space apart, that open with a capital, and the small words between two of them.
 * Null where it adds no word to the reading's own -- a word the reading stands inside ("Bristol's") is no more of a name -- or runs past
 * `most` words, which it is read no further than.
 */
export function runOf(text: string, reading: { readonly start: number; readonly end: number }, covered: (w: { readonly start: number; readonly end: number }) => boolean = () => false,
    lines: Lines = linesOf(text), most: number = SPAN_WORDS): { readonly start: number; readonly end: number; readonly words: readonly Word[] } | null {
    // The reading's line, by halves: the last start at or before it.
    let lo = 0, hi = lines.starts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lines.starts[mid]! <= reading.start) lo = mid;
        else hi = mid - 1;
    }
    const lineStart = lines.starts[lo]!;
    let words = lines.words.get(lineStart);
    if (words === undefined) {
        words = wordsOf(text, lineStart, lo + 1 < lines.starts.length ? lines.starts[lo + 1]! - 1 : text.length, covered);
        lines.words.set(lineStart, words);
    }
    let first = firstEndingPast(words, reading.start);
    let last = firstEndingPast(words, reading.end - 1);
    if (last < words.length && words[last]!.start >= reading.end) last--;
    if (last >= words.length) last = words.length - 1;
    if (first >= words.length || last < first) return null;
    const [own, ownLast] = [first, last];
    // One space between two words of a run, the first not ending at a full stop: a sentence's, or an abbreviation's, which the context read.
    const joined = (a: Word, b: Word) => !a.stop && BETWEEN.test(text.slice(a.end, b.start));
    // Outward from the reading: capitalized words, and a stretch of small words where a capitalized word follows it, no more of those in a
    // row than the span leaves room for, or a piece where a run is read in pieces; stopped once past `most` words from the run's other end.
    const stretch = most > SPAN_WORDS ? PIECE_STRETCH : most - 2;
    const reach = (from: number, step: 1 | -1, bound: number): number => {
        let at = from;
        for (;;) {
            let k = at + step;
            let small = 0;
            while (k >= 0 && k < words.length && words[k]!.small && !words[k]!.capital && small <= stretch
                && joined(step === 1 ? words[k - 1]! : words[k]!, step === 1 ? words[k]! : words[k + 1]!)) { small++; k += step; }
            if (k < 0 || k >= words.length || !words[k]!.capital || small > stretch) return at;
            if (!joined(step === 1 ? words[k - 1]! : words[k]!, step === 1 ? words[k]! : words[k + 1]!)) return at;
            at = k;
            if (at * step > bound * step) return at;
        }
    };
    first = reach(first, -1, last - most + 1);
    last = reach(last, 1, first + most - 1);
    // A run past twice the span read from the list's conjunctions nearest the reading on each side, its two edges capitals: "… de Valdoria
    // y la Agencia …" two names of a list, the part that holds the reading read where it is no longer than the bound.
    if (last - first + 1 > most && most > SPAN_WORDS) {
        const parts = (k: number) => words[k]!.small && CONJUNCTIONS.has(text.slice(words[k]!.start, words[k]!.end).toLowerCase());
        for (let k = own - 1; k > first; k--) {
            if (!parts(k)) continue;
            while (k < own && !words[k]!.capital) k++;
            first = k;
            break;
        }
        for (let k = ownLast + 1; k < last; k++) {
            if (!parts(k)) continue;
            while (k > ownLast && !words[k]!.capital) k--;
            last = k;
            break;
        }
    }
    if ((first === own && last === ownLast) || last - first + 1 > most) return null;
    // Its words copied one by one: a slice of a line's words costs the line, and a run is asked of every capital word of a page (longRuns).
    const run: Word[] = [];
    for (let k = first; k <= last; k++) run.push(words[k]!);
    return { start: Math.min(words[first]!.start, reading.start), end: Math.max(words[last]!.end, reading.end), words: run };
}

/** A text asked: its place, its run's, and its seed, none for a long run no reading covers. */
type Ask = { readonly start: number; readonly end: number; readonly text: string; readonly run: number; readonly seed: NerSpan | null };

/** A run's pieces: the run itself within the model's widest span, else pieces of that span, each starting half a span after the one before. */
function piecesOf(words: readonly Word[], run: { readonly start: number; readonly end: number }): Array<{ readonly start: number; readonly end: number }> {
    if (words.length <= SPAN_WORDS) return [run];
    const out: Array<{ readonly start: number; readonly end: number }> = [];
    for (let i = 0; ; i += SPAN_WORDS / 2) {
        const last = Math.min(i + SPAN_WORDS, words.length) - 1;
        out.push({ start: words[i]!.start, end: words[last]!.end });
        if (last === words.length - 1) return out;
    }
}

/** The runs past the model's widest span that no reading of the context touches, each once: a name too long for the model and no seed of it. */
function longRuns(text: string, lines: Lines, covered: (w: { readonly start: number; readonly end: number }) => boolean, touched: (start: number, end: number) => boolean) {
    const out: Array<{ readonly start: number; readonly end: number; readonly words: readonly Word[] }> = [];
    lines.starts.forEach((lineStart, n) => {
        let words = lines.words.get(lineStart);
        if (words === undefined) {
            words = wordsOf(text, lineStart, n + 1 < lines.starts.length ? lines.starts[n + 1]! - 1 : text.length, covered);
            lines.words.set(lineStart, words);
        }
        for (let i = 0; i < words.length; i++) {
            if (!words[i]!.capital) continue;
            const run = runOf(text, words[i]!, covered, lines, RUN_WORDS);
            if (run === null || run.words.length <= SPAN_WORDS) continue;
            if (!touched(run.start, run.end)) out.push(run);
            i = firstEndingPast(words, run.words.at(-1)!.end - 1);
        }
    });
    return out;
}

/** Texts a caller asks of the model in the same call, each a view as the model reads it (ner/windows.ts, modelView): `answers` gets each one's readings. */
export type AlsoAsked = { readonly texts: readonly string[]; readonly answers: Map<string, readonly NerSpan[]> };

/** The model's readings of texts asked in one call: a document session's cache answering what its earlier pages read; `count` told them. */
export async function askedAlone(port: NerPort, texts: readonly string[], signal: AbortSignal, secondary: SecondaryCache | undefined,
    count: { texts: number; sent: number }): Promise<ReadonlyMap<string, readonly NerSpan[]>> {
    if (texts.length === 0) return new Map();
    count.texts += texts.length;
    let answers: readonly (readonly NerSpan[])[];
    if (secondary === undefined) {
        answers = await port.detect(texts, signal);
        count.sent += texts.length;
    } else {
        const before = secondary.counts().sent;
        answers = await secondary.read(port, texts, signal);
        count.sent += secondary.counts().sent - before;
    }
    return new Map(texts.map((t, i) => [t, answers[i] ?? []]));
}

/** What parts the words taken for a card besides another reading: a line's end, or a cell's. */
const APART = /[\n\r\t]|[^\S\n\r]{2}/u;

/**
 * The words of a text that the model took for a card, with no card's number in them, each run of them once: within a line and a cell, a
 * letter in it, and no word of it one that a reading that masks touches, which the context read already.
 */
function cardWords(escaped: string, spans: readonly NerSpan[]): Array<{ readonly start: number; readonly end: number }> {
    const cards = spans.filter((s) => s.category === 'card');
    if (cards.length === 0) return [];
    // What a reading that masks covers, a card with its number's too.
    const masked = new Uint8Array(escaped.length);
    for (const s of spans) if (readingMasks(escaped, s)) masked.fill(1, s.start, s.end);
    const runs: Array<{ start: number; end: number }> = [];
    for (const card of cards) {
        let run: { start: number; end: number } | null = null;
        for (const m of escaped.slice(card.start, card.end).matchAll(WORD)) {
            const start = card.start + m.index;
            const end = start + m[0].length;
            if (masked.subarray(start, end).includes(1)) run = null;
            else if (run !== null && !APART.test(escaped.slice(run.end, start))) run.end = end;
            else runs.push(run = { start, end });
        }
    }
    return [...new Map(runs.filter((r) => /\p{L}/u.test(escaped.slice(r.start, r.end))).map((r) => [`${r.start}:${r.end}`, r])).values()];
}

/**
 * The context's readings `spans` of `escaped`, with the names read alone added: the longer names their runs read, none where not `longer`,
 * and those of the words taken for a card; `count` told the texts asked and those the model was sent; `also`'s texts asked in the same call.
 */
export async function namesAlone(port: NerPort, escaped: string, spans: readonly NerSpan[], signal: AbortSignal, secondary: SecondaryCache | undefined,
    count: { texts: number; sent: number }, also: AlsoAsked = { texts: [], answers: new Map() }, longer = true): Promise<NerSpan[]> {
    const names = spans.filter((s) => s.fromUrl !== true && NAMES.has(s.category));
    const persons = names.filter((s) => s.category === 'person').sort((a, b) => a.start - b.start);
    const holdsAPerson = (name: { readonly start: number; readonly end: number }) => {
        for (let i = firstFrom(persons, name.start); i < persons.length && persons[i]!.start < name.end; i++) if (persons[i]!.end <= name.end) return true;
        return false;
    };
    const given = new Set(spans.map((s) => `${s.start}:${s.end}:${s.category}`));
    const asks: Ask[] = [];
    // A word's letters: a full stop it ends with is an abbreviation's, or the sentence's.
    const holds = holderOf(spans);
    const covered = (w: { readonly start: number; readonly end: number }) => holds(w.start, w.end - (escaped[w.end - 1] === '.' ? 1 : 0));
    const organizations = names.filter((s) => s.category === 'organization').sort((a, b) => a.start - b.start);
    // Two organizations the context read apart with a conjunction alone between them: two names, whatever a run read alone makes of them.
    const joinsTwo = (name: NerSpan) => {
        if (name.category !== 'organization') return false;
        let before: NerSpan | null = null;
        for (let i = firstFrom(organizations, name.start); i < organizations.length && organizations[i]!.start < name.end; i++) {
            const o = organizations[i]!;
            if (o.end > name.end) continue;
            if (before !== null && o.start >= before.end && CONJUNCTIONS.has(escaped.slice(before.end, o.start).replace(/\p{Cf}/gu, '').trim().toLowerCase())) return true;
            if (before === null || o.end > before.end) before = o;
        }
        return false;
    };
    const anotherInside = (seed: NerSpan, run: { readonly start: number; readonly end: number }) => {
        for (let i = firstFrom(organizations, run.start); i < organizations.length && organizations[i]!.start < run.end; i++) {
            if (organizations[i] !== seed && organizations[i]!.end <= run.end) return true;
        }
        return false;
    };
    const lines = linesOf(escaped);
    let runs = 0;
    const ask = (run: { readonly start: number; readonly end: number; readonly words: readonly Word[] }, seed: NerSpan | null) => {
        // Only a run the model takes whole: within the units it reads, each of its texts within the tokens of one text (ner/tokens.ts).
        if (run.end - run.start > port.maxChars) return;
        const texts = piecesOf(run.words, run).map((piece) => ({ ...piece, text: modelView(escaped.slice(piece.start, piece.end)) }));
        if (texts.some(({ text }) => modelTokens(text) > MAX_MODEL_TOKENS)) return;
        runs += 1;
        for (const piece of texts) asks.push({ ...piece, run: runs, seed });
    };
    for (const seed of longer ? names : []) {
        if (seed.category === 'person' || ACROSS_CELLS.test(escaped.slice(seed.start, seed.end))) continue;
        // The run within the span, read whole; else the one past it, its small words in a row a piece's at most.
        const run = runOf(escaped, seed, covered, lines) ?? runOf(escaped, seed, covered, lines, RUN_WORDS);
        // Read only where it may say more: a word with a capital no reading of the context covers, or another organization the context read.
        if (run === null || !(run.words.some((w) => w.capital && !covered(w))
            || (seed.category === 'organization' && anotherInside(seed, run)))) continue;
        ask(run, seed);
    }
    // What a reading of the context holds, marked once: a run is read where none touches it.
    const held = new Uint8Array(escaped.length);
    for (const s of spans) held.fill(1, s.start, s.end);
    const touched = (start: number, end: number) => held.subarray(start, end).includes(1);
    for (const run of longer ? longRuns(escaped, lines, covered, touched) : []) ask(run, null);
    const cards = cardWords(escaped, spans).flatMap(({ start, end }) => {
        const text = modelView(escaped.slice(start, end));
        return text.length > port.maxChars || modelTokens(text) > MAX_MODEL_TOKENS ? [] : [{ start, text }];
    });
    const byText = await askedAlone(port, [...new Set([...asks, ...cards].map((a) => a.text).concat(also.texts))], signal, secondary, count);
    for (const t of also.texts) also.answers.set(t, byText.get(t) ?? []);
    const out = [...spans];
    const added = new Set<string>();
    const add = (name: NerSpan) => {
        const key = `${name.start}:${name.end}:${name.category}`;
        if (added.has(key) || given.has(key)) return;
        added.add(key);
        out.push(name);
    };
    const byRun = new Map<number, Ask[]>();
    for (const a of asks) byRun.set(a.run, [...byRun.get(a.run) ?? [], a]);
    for (const pieces of byRun.values()) {
        // A run's readings at their place in the text, every piece's, of which widened reads the organizations and the places.
        const read = pieces.flatMap((a) => (byText.get(a.text) ?? []).map((r) => ({ ...r, start: r.start + a.start, end: r.end + a.start })));
        const seed = pieces[0]!.seed;
        // A run from a place's seed: the organizations it reads, joined where they meet, are names too -- a long one's place no seed of its name.
        const names = seed === null ? joinedOrganizations(read) : [widened(seed, read), ...(PLACES.has(seed.category) ? joinedOrganizations(read) : [])];
        for (const name of names) {
            // A person's reading is never held by another name's: an organization read over a person's is the run's guess, not the person's name.
            if (name !== null && !holdsAPerson(name) && !joinsTwo(name)) add(name);
        }
    }
    // Read with no context, such a name weighs nothing where the text's readings vote its type: any of them settles it (pipeline/spans.ts).
    for (const card of cards) {
        for (const r of byText.get(card.text) ?? []) {
            if (NAMES.has(r.category)) add({ ...r, start: r.start + card.start, end: r.end + card.start, score: 0, ofCard: true });
        }
    }
    return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** The organizations a long run's pieces read, those that meet joined: a name the model read in two pieces, read as one. */
function joinedOrganizations(read: readonly NerSpan[]): NerSpan[] {
    const out: NerSpan[] = [];
    for (const r of [...read].filter((x) => x.category === 'organization').sort((a, b) => a.start - b.start)) {
        const last = out.at(-1);
        if (last !== undefined && r.start < last.end) out[out.length - 1] = { ...last, end: Math.max(last.end, r.end), score: Math.max(last.score, r.score) };
        else out.push({ start: r.start, end: r.end, type: TAG_TYPE.organization, category: 'organization', score: r.score });
    }
    return out;
}

/**
 * The longer name a run's readings make of `seed`: an organization's seed and the organizations that meet it, then those that meet them,
 * joined; a place's, an organization that holds it whole and those that meet it; else the longest place that holds the seed. Null where
 * none is longer than the seed.
 */
function widened(seed: NerSpan, read: readonly NerSpan[]): NerSpan | null {
    const organizations = read.filter((r) => r.category === 'organization');
    // An organization's seed is where its name starts; a place's, only an organization that holds it whole, never one that crosses it.
    let name = seed.category === 'organization' ? { start: seed.start, end: seed.end, score: seed.score } : null;
    for (let grew = true; grew;) {
        grew = false;
        for (const r of organizations) {
            if (name === null ? !(r.start <= seed.start && r.end >= seed.end) : !(r.start < name.end && r.end > name.start)) continue;
            const reach = name ?? r;
            const start = Math.min(reach.start, r.start);
            const end = Math.max(reach.end, r.end);
            if (name === null || start < name.start || end > name.end) {
                name = { start, end, score: Math.max(name?.score ?? 0, r.score) };
                grew = true;
            }
        }
    }
    if (name !== null && (name.start < seed.start || name.end > seed.end)) {
        return { start: name.start, end: name.end, type: TAG_TYPE.organization, category: 'organization', score: name.score };
    }
    const place = read.filter((r) => PLACES.has(r.category) && r.start <= seed.start && r.end >= seed.end && (r.start < seed.start || r.end > seed.end))
        .sort((a, b) => (b.end - b.start) - (a.end - a.start) || b.score - a.score)[0];
    return place === undefined ? null : { start: place.start, end: place.end, type: TAG_TYPE[place.category], category: place.category, score: place.score };
}
