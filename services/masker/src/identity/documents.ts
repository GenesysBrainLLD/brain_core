// What each document proves of its organizations' short forms, read without the model: a short form, letters as every form of it writes
// them (names.ts, shapeOf), is one entity with a long form only where the document defines it so -- in its pages read as one text, the
// longest of its names set right before the brackets that hold the short, read whole by what stands before it (wholeAt), a capital's word
// first in its run the name's where a name of the project writes the two together, the letters bracketed after no other word (one that
// holds a date or a note proves nothing), else a code many names share --, and where, of all the names the document writes, that long form
// alone has its letters for initials, written before it, of its type, on one line. A node is one across documents: a short form is its long
// form's only where every document that writes it proves it so, whatever other long names of the project spell its letters. The step reads
// each such pair as the same while the judge's readings agree (step.ts), where the letters' key reaches the long name (names.ts). A place's
// bracketed letters, a person's partial name, a piece of a word, undefined letters: nothing.

import { FUNCTION_WORDS } from '../detectors/words.ts';
import { Units, paced, type Work } from '../../../../packages/identity-classes/src/paced.ts';
import { pairKey } from './keys.ts';
import { pacedSort } from './pace.ts';
import { isShort } from './names.ts';
import type { NodeView } from './nodes.ts';
import type { RebuiltPage } from './pages.ts';

/** A name as a document writes it: its node, the node's type and canonical, its surface there, its place, and whether it crosses a line's end. */
type Name = { readonly node: string; readonly type: string; readonly canonical: string; readonly surface: string; readonly at: number; readonly broken: boolean };

/** A node as one document writes it: its first name there, its names there, whether a surface of it there crosses a line's end. */
type Written = { readonly first: Name; readonly names: Name[]; broken: boolean };

/** A line's end as a surface may hold one: line feed, vertical tab, form feed, carriage return, U+2028 and U+2029. */
const LINE_END = /[\n\v\f\r\u2028\u2029]/u;
const BODIES: ReadonlySet<string> = new Set(['ORGANIZATION']);

const words = (c: string): string[] => c.split(' ').filter((w) => w !== '');
const initials = (ws: readonly string[]): string => ws.map((w) => String.fromCodePoint(w.codePointAt(0)!)).join('');

/** A bracket's group as a text holds one: an opening bracket ( or [ at `start`, the next bracket after it, closing, at `end`, what it holds. */
type Bracketed = { readonly start: number; readonly end: number; readonly inside: string };

/** A bracket of a group: ( and [ open one, ) and ] close it, and none of the four stands inside one. */
const GROUPING = /[()[\]]/gu;

/** The quotes a group's text may open with, and those it may close with, one at the most, the white space around either aside. */
const [OPENING_QUOTES, CLOSING_QUOTES] = [new Set(['"', "'", '‘', '’', '“', '”', '«']), new Set(['"', "'", '‘', '’', '“', '”', '»'])];

/** The units of a text a scan for one character reads before it yields: a long stretch with none of them is read a piece at a time. */
const STRETCH = 65_536;

/** The matches of `pattern`, a class of one character, in `text` in its order, read a stretch at a time, null between two stretches. */
function* scan(text: string, pattern: RegExp): Generator<RegExpExecArray | null> {
    for (let base = 0; base < text.length;) {
        let end = Math.min(text.length, base + STRETCH);
        const unit = text.charCodeAt(end - 1);
        if (end < text.length && unit >= 0xd800 && unit <= 0xdbff) end -= 1;
        for (const m of text.slice(base, end).matchAll(pattern)) {
            m.index += base;
            yield m;
        }
        base = end;
        yield null;
    }
}

/**
 * A text's bracket groups in its order, read in one pass over its brackets: an opening bracket whose next bracket closes, and what they
 * hold but the white space, one quote and the white space next to either, the trailing as much as can go, so that no run the text holds
 * is read twice. `spent` is told each bracket and each unit of white space read; null comes where a pace is due.
 */
function* bracketedIn(text: string, spent: (units: number) => boolean): Generator<Bracketed | null> {
    let open = -1;
    for (const m of scan(text, GROUPING)) {
        if (m === null || spent(1)) yield null;
        if (m === null) continue;
        if (m[0] === '(' || m[0] === '[') {
            open = m.index;
            continue;
        }
        if (open >= 0) {
            let [from, to] = [open + 1, m.index];
            for (; from < to && /\s/u.test(text[from]!); from += 1) if (spent(1)) yield null;
            if (from < to && OPENING_QUOTES.has(text[from]!)) from += 1;
            for (; from < to && /\s/u.test(text[from]!); from += 1) if (spent(1)) yield null;
            for (; to > from && /\s/u.test(text[to - 1]!); to -= 1) if (spent(1)) yield null;
            if (to > from && CLOSING_QUOTES.has(text[to - 1]!)) to -= 1;
            for (; to > from && /\s/u.test(text[to - 1]!); to -= 1) if (spent(1)) yield null;
            yield { start: open, end: m.index, inside: text.slice(from, to) };
        }
        open = -1;
    }
}

/** A surface's last word, as the text before a bracket ends with it: what follows its last space; of one that ends in a space, that space. */
function lastWord(surface: string): string {
    let k = surface.length;
    while (k > 0 && !/\s/u.test(surface[k - 1]!)) k -= 1;
    return k === surface.length ? surface.slice(-1) : surface.slice(k);
}

/** What a reader does not see and that joins nothing, read past: a format character, but a joiner, the soft hyphen, the word joiner. */
const unseen = (c: string): boolean => /\p{Cf}/u.test(c) && !/[\p{Join_Control}\u00AD\u2060\u200B]/u.test(c);

/** What parts two words: white space, a line's end among it, and the zero-width space. */
const PARTS = /[\s\u200B]/u;

/** A dash that parts two clauses, never the two words of a compound: the em dashes. */
const CLAUSE_DASH = /[\u2014\u2015\u2E3A\u2E3B\uFE31\uFE58]/u;

/** A bracket that opens and one that closes, a quote's mark of either side, a single quote's opening mark, in any script. */
const [OPENING, CLOSING, QUOTE, SINGLE_OPENS] = [/\p{Ps}/u, /\p{Pe}/u, /[\p{Pi}\p{Pf}\p{Quotation_Mark}]/u, /['\u2018\u201A\u201B]/u];

/** A clause's or a sentence's end, a word's character, a capital, an apostrophe as an elision writes it (typed, typeset, a modifier, an accent), a hyphen. */
const [ENDS, OF_A_WORD, CAPITAL, APOSTROPHE, HYPHEN] = [/\p{Terminal_Punctuation}/u, /[\p{L}\p{M}\p{N}]/u, /[\p{Lu}\p{Lt}]/u, /['\u2019\u02BC\u00B4`]/u,
    /[\p{Pd}\u00AD]/u];

/** A text's last character, a pair of surrogates whole; the empty text's, none. */
const lastOf = (text: string): string => [...text.slice(-2)].at(-1) ?? '';

/** The character of a text that starts at `at`, a pair of surrogates whole; past its end, none. */
const charAt = (text: string, at: number): string => (at < text.length ? String.fromCodePoint(text.codePointAt(at)!) : '');

/** A token as white space parts the text: its characters but unseen ones, and where it lies, [start, end). */
type Token = { readonly token: string; readonly start: number; readonly end: number };

/** A text's maximal runs of units of one kind, the run `i` [starts[i], ends[i]), in their order. */
type Runs = { readonly starts: number[]; readonly ends: number[] };

/**
 * A place a name is written after a token inside a run: the name's place, the token's [start, end), and the closing bracket whose
 * definition, read later, ends the run there (-1 for none).
 */
type Placed = { readonly at: number; readonly start: number; readonly end: number; readonly hinge: number };

/** Places of a text as a reading asks them: whether one is among them. */
type Places = { has(at: number): boolean };

/** A text's hash as its units are read one by one, alike for two texts alike: a polynomial's modulo a prime, exact in a double. */
const extendHash = (hash: number, unit: number): number => (hash * 1_000_003 + unit) % 2_147_483_647;

/** The index of the greatest of `sorted` below `before`, or -1: a binary search, so that a query reads no stretch of the text. */
function indexBelow(sorted: readonly number[], before: number): number {
    let [lo, hi] = [0, sorted.length - 1];
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid]! < before) lo = mid + 1;
        else hi = mid - 1;
    }
    return hi;
}

/** The greatest of `sorted` below `before`, or -1. */
const lastBelow = (sorted: readonly number[], before: number): number => sorted[indexBelow(sorted, before)] ?? -1;

/** Where a read back from `at` past the units of `runs` stops: the start of the run that holds `at - 1`, else `at`. */
function backPast(runs: Runs, at: number): number {
    const i = indexBelow(runs.starts, at);
    return i >= 0 && runs.ends[i]! >= at ? runs.starts[i]! : at;
}

/** A stretch of the text but its unseen marks: its own slice where none starts in it, else its pieces between them; a pair it cuts, kept. */
function visible(r: Reading, from: number, to: number): string {
    let i = indexBelow(r.unseens, from) + 1;
    if (i >= r.unseens.length || r.unseens[i]! >= to) return r.text.slice(from, to);
    const pieces: string[] = [];
    for (let at = from; ; i += 1) {
        const mark = i < r.unseens.length && r.unseens[i]! < to ? r.unseens[i]! : to;
        const width = mark < to ? charAt(r.text, mark).length : 0;
        pieces.push(r.text.slice(at, mark + width > to ? to : mark));
        if (mark + width >= to) break;
        at = mark + width;
    }
    return pieces.join('');
}

/** The token that ends where `end` is, read back past white space, a line's end among it, and unseen marks; null at the text's start. */
function tokenBefore(r: Reading, end: number): Token | null {
    const j = backPast(r.blanks, end);
    if (j === 0) return null;
    const k = lastBelow(r.stops, j) + 1;
    return { token: visible(r, k, j), start: k, end: j };
}

/** Whether `start` begins its line: nothing but white space and unseen marks before it there, or nothing at all. */
function atLineStart(r: Reading, start: number): boolean {
    const s = backPast(r.blanks, start);
    return s === 0 || lastBelow(r.lines, start) >= s;
}

/** Whether a quote's mark stands on the line before `start`, but an apostrophe inside a word: a quote alone at `start` then closes it. */
const quotedBefore = (r: Reading, start: number): boolean => lastBelow(r.quotes, start) > lastBelow(r.lines, start);

/** How a token stands to the name after it: it ends a run, a word in lower case or a number, a mark that joins two, a capital's word, or of it. */
type Kind = 'ends' | 'word' | 'joins' | 'capital' | 'of it';

/**
 * A document's text as its definitions are read: the brackets that close one it opened before them, those that close letters set right
 * after a name, whole or not, the marks alone that begin two of its lines or more, a list's; where its lines end, its quotes, its stops
 * (white space), its blank runs (stops, unseen marks of one unit) and its runs of such marks alone, its unseen marks; its names' leads.
 */
type Reading = {
    readonly text: string; readonly groups: ReadonlySet<number>; readonly defined: Places; readonly bullets: ReadonlySet<string>;
    readonly lines: readonly number[]; readonly quotes: readonly number[]; readonly stops: readonly number[]; readonly unseens: readonly number[];
    readonly blanks: Runs; readonly hidden: Runs;
    /**
     * Whether the text writes `token` right before `name` inside a run at a place but `at`, of each name read once, paced; or a name of the
     * project writes them so.
     */
    readonly leads: (name: string, token: string, at: number) => Promise<boolean>;
};

/** A word's kind by its letters: a capital's, else its sentence's (in lower case, a number, a script without capitals). */
const caseOf = (word: string): Kind => (CAPITAL.test(word) ? 'capital' : 'word');

/** Whether a word ends in an abbreviation's period: a period inside it before a letter, as U.S. and e.g. write. */
const abbreviated = (word: string): boolean => word.endsWith('.') && /\.\p{L}/u.test(word.slice(0, -1));

/**
 * A token's kind, read from its end: a quote alone opening by its place, an opening bracket, a table's cell (` | `), a clause's end, a dash, a
 * list's bullet; a word ending a clause, a list's mark ("1)", "(a)" at a line's start), letters set after a name; an apostrophe's word by its
 * letters; set off by a quote or a bracket, ending in another mark, a capital's word a hyphen splits at the line before's end: of it.
 */
function kindOf(r: Reading, t: Token): Kind {
    const last = lastOf(t.token);
    const split = atLineStart(r, t.start) ? tokenBefore(r, t.start) : null;
    const hyphen = split === null ? '' : lastOf(split.token);
    if (HYPHEN.test(hyphen) && !CLAUSE_DASH.test(hyphen) && OF_A_WORD.test(lastOf(split!.token.slice(0, -hyphen.length)))) {
        return CAPITAL.test(split!.token + t.token) ? 'of it' : 'word';
    }
    if (!/[\p{L}\p{N}]/u.test(t.token)) {
        if (QUOTE.test(last)) return quotedBefore(r, t.start) ? 'of it' : 'ends';
        if (OPENING.test(last) || t.token === '|') return 'ends';
        if (CLOSING.test(last)) return 'of it';
        return (atLineStart(r, t.start) && r.bullets.has(t.token)) || ENDS.test(last) || HYPHEN.test(last) ? 'ends' : 'joins';
    }
    let [n, closers] = [t.token.length, 0];
    for (let c = last; n > 0 && (CLOSING.test(c) || QUOTE.test(c)); c = lastOf(t.token.slice(0, n))) [n, closers] = [n - c.length, closers + 1];
    const word = t.token.slice(0, n);
    if (closers === 0) return ENDS.test(last) && !abbreviated(word) ? 'ends' : OF_A_WORD.test(last) || abbreviated(word) ? caseOf(word) : 'of it';
    if (ENDS.test(lastOf(word)) && !abbreviated(word)) return 'ends';
    if (closers === 1 && APOSTROPHE.test(last) && !SINGLE_OPENS.test(word)) return caseOf(word);
    if (QUOTE.test(last)) return 'of it';
    if (!r.groups.has(t.end - 1) || r.defined.has(t.end - 1)) return 'ends';
    return OPENING.test(charAt(t.token, 0)) && atLineStart(r, t.start) ? 'ends' : 'of it';
}

/** Whether the token that starts at `start` stands inside a run of words: a token before it that ends none. */
function insideARun(r: Reading, start: number): boolean {
    const p = tokenBefore(r, start);
    return p !== null && kindOf(r, p) !== 'ends';
}

/** Of a token inside a run, the closing bracket of the group before it, where that group's definition would end the run; else -1. */
function hingeOf(r: Reading, start: number): number {
    const p = tokenBefore(r, start)!;
    const hinge = p.end - 1;
    return kindOf({ ...r, defined: { has: (at) => at === hinge || r.defined.has(at) } }, p) === 'ends' ? hinge : -1;
}

/**
 * Whether `name` at `at` is whole by what stands right before it, unseen marks aside: the text's start, an opening bracket or quote, an em
 * dash, an elided article as its word; past white space and lines' ends, a run's end, a word in lower case, a mark that joins but after a
 * capital's word inside a run, a capital's word first in its run on the name's page (`page`) unless written before the name inside one elsewhere.
 */
async function wholeAt(r: Reading, name: string, at: number, page: number): Promise<boolean> {
    const { text } = r;
    const inside = (t: Token): boolean => insideARun(r, t.start);
    const after = async (t: Token, kind: Kind): Promise<boolean> => {
        if (kind === 'capital') return t.start >= page && !inside(t) && !(await r.leads(name, t.token, at));
        if (kind !== 'joins') return kind === 'ends' || kind === 'word';
        const p = tokenBefore(r, t.start);
        return p === null || kindOf(r, p) !== 'capital' || (p.start >= page && !inside(p));
    };
    const i = backPast(r.hidden, at);
    const touching = lastOf(text.slice(0, i));
    if (touching === '') return true;
    if (PARTS.test(touching)) {
        const t = tokenBefore(r, i);
        return t === null || after(t, kindOf(r, t));
    }
    if (QUOTE.test(touching) || APOSTROPHE.test(touching)) {
        const prior = lastOf(text.slice(0, i - touching.length));
        if (prior === '' || PARTS.test(prior) || OPENING.test(prior) || /\p{Pi}/u.test(prior)) return true;
        const t = tokenBefore(r, i)!;
        const piece = t.token.slice(0, t.token.length - lastOf(t.token).length);
        return APOSTROPHE.test(touching) && OF_A_WORD.test(prior) && !SINGLE_OPENS.test(piece) && after(t, caseOf(piece));
    }
    return OPENING.test(touching) || CLAUSE_DASH.test(touching);
}

/** Two writings of words compared as one: case folded and every run of white space one space. */
const folded = (t: string): string => t.toLowerCase().replace(/\s+/gu, ' ').trim();

/**
 * The writings of words a name of the project writes together, as a definition's reading asks them (leads): each tail of its form of two
 * words at least, its first word inside it, and the whole form where its first word stands first in no sentence, line or text of its own.
 * A unit a code unit it reads and writes, so that a long name's tails, whose text grows as its words' square, yield as they are written.
 */
function* writtenTogether(text: string, start: number, surface: string, units: Units): Work<string[]> {
    const words = folded(surface).split(' ').filter((w) => w !== '');
    if (units.spent(1 + surface.length)) yield;
    const tails: string[] = [];
    for (let i = 1; i < words.length - 1; i++) {
        const tail = words.slice(i).join(' ');
        if (units.spent(1 + tail.length)) yield;
        if (tail.includes(' ')) tails.push(tail);
    }
    let k = start;
    while (k > 0 && /[^\S\n\r\u2028\u2029\u0085]/u.test(text[k - 1]!)) {
        k -= 1;
        if (units.spent(1)) yield;
    }
    if (words.length >= 2 && k > 0 && !/[\p{Sentence_Terminal}\n\r\u2028\u2029\u0085]/u.test(text[k - 1]!)) tails.push(words.join(' '));
    return tails;
}

/**
 * The pairs a document's text writes as a definition, each `a\u0000b`: the name `a` set right before a bracket holding a surface `b`, the
 * longest that ends there, read whole (`wholeAt`; `pages`, where each page starts; `project`, the forms a capital is read with); a surface
 * bracketed after or before two partners (`nameOf`) is a code, never defined. No surface is longer than `longest`.
 */
async function definedIn(text: string, pages: readonly number[], surfaces: ReadonlySet<string>, byLast: ReadonlyMap<string, readonly string[]>,
    longest: number, nameOf: (surface: string) => string, project: ReadonlySet<string>, units: Units, pace: () => Promise<void>): Promise<Set<string>> {
    const out = new Set<string>();
    // Of each surface bracketed, the first name it is set with, null once a second one is: then it is a code.
    const partners = new Map<string, string | null>();
    const note = (surface: string, other: string) => {
        const [first, name] = [partners.get(surface), nameOf(other)];
        if (first === undefined) partners.set(surface, name);
        else if (first !== name) partners.set(surface, null);
    };
    // The brackets that close one the text opened before them, read once: a word in brackets before a name, of one word or more.
    const [groups, defined, opened, bullets] = [new Set<number>(), new Set<number>(), [] as number[], new Map<string, number>()];
    // Where the text's lines end, its quotes' marks but an apostrophe inside a word, its stops, blank runs and unseen marks: read once.
    const [lines, quotes, stops, unseens] = [[] as number[], [] as number[], [] as number[], [] as number[]];
    const [blanks, hidden]: [Runs, Runs] = [{ starts: [], ends: [] }, { starts: [], ends: [] }];
    const extend = (runs: Runs, at: number) => {
        if (runs.ends.at(-1) === at) runs.ends[runs.ends.length - 1] = at + 1;
        else {
            runs.starts.push(at);
            runs.ends.push(at + 1);
        }
    };
    for (const m of scan(text, /[\s\u200B]|\p{Cf}|[\p{Pi}\p{Pf}\p{Quotation_Mark}]/gu)) {
        if (m === null || units.spent(1)) await pace();
        if (m === null) continue;
        const [c, at] = [m[0], m.index];
        if (c === ' ') {
            stops.push(at);
            extend(blanks, at);
            continue;
        }
        const [stop, hides] = [PARTS.test(c), unseen(c)];
        if (stop) stops.push(at);
        if (stop && LINE_END.test(c)) lines.push(at);
        if (hides) unseens.push(at);
        if ((stop || hides) && c.length === 1) extend(blanks, at);
        if (hides && c.length === 1) extend(hidden, at);
        if (!stop && !hides && QUOTE.test(c) && !(OF_A_WORD.test(text[at - 1] ?? '') && OF_A_WORD.test(text[at + 1] ?? ''))) quotes.push(at);
    }
    // Of each name a lead is asked for, its places after a token inside a run, by the hash and the length of the token's text but unseen
    // marks: a run of glued text that writes the name again and again is read once for all its places' tokens. A definition read later
    // only ends a run (`hinge`).
    const placed = new Map<string, Map<string, Placed[]>>();
    const placesOf = async (name: string): Promise<ReadonlyMap<string, readonly Placed[]>> => {
        const known = placed.get(name);
        if (known !== undefined) return known;
        const [found, runs] = [new Map<string, Placed[]>(), new Map<number, number | null>()];
        let [start, read, hash, length, mark, from] = [-1, 0, 0, 0, 0, 0];
        for (let q = text.indexOf(name); q >= 0; [from, q] = [q, text.indexOf(name, q + 1)]) {
            if (units.spent(1 + ((q - from) >> 6))) await pace();
            const end = backPast(blanks, q);
            const k = lastBelow(stops, end) + 1;
            if (end > 0 && !runs.has(k)) runs.set(k, insideARun(reading, k) ? hingeOf(reading, k) : null);
            const hinge = end > 0 ? runs.get(k)! : null;
            if (hinge === null) continue;
            if (k !== start) [start, read, hash, length, mark] = [k, k, 0, 0, indexBelow(unseens, k) + 1];
            while (read < end) {
                if (units.spent(1)) await pace();
                const width = unseens[mark] === read ? charAt(text, read).length : 0;
                if (width > 0 && read + width > end) break;
                if (width > 0) [read, mark] = [read + width, mark + 1];
                else [hash, length, read] = [extendHash(hash, text.charCodeAt(read)), length + 1, read + 1];
            }
            // A pair of surrogates the place's end cuts in two keeps its first unit in this token alone.
            const [h, n] = read < end ? [extendHash(hash, text.charCodeAt(read)), length + 1] : [hash, length];
            const list = found.get(`${h}:${n}`);
            if (list === undefined) found.set(`${h}:${n}`, [{ at: q, start: k, end, hinge }]);
            else list.push({ at: q, start: k, end, hinge });
        }
        // The last scan read the text from the last place to its end.
        if (units.spent(1 + ((text.length - from) >> 6))) await pace();
        placed.set(name, found);
        return found;
    };
    // Of each name, its places by their token's text, read for a hash and a length the first time a token of them is asked: each place's
    // token is read once, whatever tokens of its hash are asked, and a place whose run a definition read since then ends leaves its list.
    const asked = new Map<string, Map<string, Map<string, Placed[]>>>();
    const leads = async (name: string, token: string, at: number): Promise<boolean> => {
        if (units.spent(1)) await pace();
        if (project.has(folded(`${token} ${name}`))) return true;
        let hash = 0;
        for (let u = 0; u < token.length; u += 1) {
            hash = extendHash(hash, token.charCodeAt(u));
            if (units.spent(1)) await pace();
        }
        const byKey = asked.get(name) ?? new Map<string, Map<string, Placed[]>>();
        asked.set(name, byKey);
        let byText = byKey.get(`${hash}:${token.length}`);
        if (byText === undefined) {
            byText = new Map<string, Placed[]>();
            for (const p of (await placesOf(name)).get(`${hash}:${token.length}`) ?? []) {
                if (units.spent(1 + ((p.end - p.start) >> 6))) await pace();
                const written = visible(reading, p.start, p.end);
                const places = byText.get(written);
                if (places === undefined) byText.set(written, [p]);
                else places.push(p);
            }
            byKey.set(`${hash}:${token.length}`, byText);
        }
        const list = byText.get(token) ?? [];
        for (let i = 0; i < list.length;) {
            if (units.spent(1)) await pace();
            const p = list[i]!;
            if (p.hinge >= 0 && defined.has(p.hinge)) {
                list[i] = list.at(-1)!;
                list.pop();
            } else if (p.at !== at) return true;
            else i += 1;
        }
        return false;
    };
    const reading: Reading = { text, groups, defined, bullets: new Set<string>(), lines, quotes, stops, unseens, blanks, hidden, leads };
    for (const m of scan(text, /[\p{Ps}\p{Pe}]/gu)) {
        if (m === null || units.spent(1)) await pace();
        if (m === null) continue;
        if (QUOTE.test(m[0])) continue;
        if (OPENING.test(m[0])) opened.push(m.index);
        else if (opened.pop() !== undefined) groups.add(m.index);
    }
    // The marks alone that begin a line, past its white space, counted: one that begins two lines or more is a list's bullet, never a
    // joining mark. A mark is the line's first characters that are no letter, digit or white space, white space right after them.
    for (let l = -1; l < lines.length; l += 1) {
        let at = l < 0 ? 0 : lines[l]! + 1;
        for (; at < text.length && /\s/u.test(text[at]!) && !LINE_END.test(text[at]!); at += 1) if (units.spent(1)) await pace();
        let end = at;
        for (let c = charAt(text, end); c !== '' && !/[\s\p{L}\p{N}]/u.test(c); c = charAt(text, end)) {
            end += c.length;
            if (units.spent(1)) await pace();
        }
        if (units.spent(1)) await pace();
        if (end === at || !/\s/u.test(text[end] ?? '')) continue;
        const mark = visible(reading, at, end);
        bullets.set(mark, (bullets.get(mark) ?? 0) + 1);
    }
    for (const [mark, count] of bullets) if (count > 1) (reading.bullets as Set<string>).add(mark);
    // Of each word, the surfaces whose last word it is, longest first: a bracket's name is the first of them that ends there and fits.
    const byLength = new Map<string, readonly string[]>();
    let [read, space] = [0, -1];
    for (const group of bracketedIn(text, (n) => units.spent(n))) {
        if (group === null) {
            await pace();
            continue;
        }
        const inside = group.inside;
        if (!surfaces.has(inside)) continue;
        // The word before the bracket, its start the text's last white space before it: read back to where the last bracket's read ended.
        let end = group.start;
        for (; end > read && /\s/u.test(text[end - 1]!); end -= 1) if (units.spent(1)) await pace();
        for (let k = end - 1; k >= read; k -= 1) {
            if (units.spent(1)) await pace();
            if (!/\s/u.test(text[k]!)) continue;
            space = k;
            break;
        }
        read = end;
        const word = text.slice(space + 1, end);
        const known = word.length <= longest;
        const candidates = !known ? [] : byLength.get(word) ?? await pacedSort(byLast.get(word) ?? [], (x, y) => y.length - x.length, pace);
        if (known) byLength.set(word, candidates);
        let whole: string | null = null;
        for (const a of candidates) {
            if (units.spent(1)) await pace();
            if (a.length > end || !text.startsWith(a, end - a.length)) continue;
            whole = a;
            break;
        }
        const at = end - (whole?.length ?? 0);
        if (whole !== null) defined.add(group.end);
        const named = whole !== null && await wholeAt(reading, whole, at, Math.max(0, lastBelow(pages, at + 1))) ? whole : null;
        if (known && surfaces.has(word)) note(word, inside);
        note(inside, named ?? word);
        if (named !== null && named !== inside) out.add(`${named}\u0000${inside}`);
        if (units.spent(1)) await pace();
    }
    for (const d of [...out]) {
        if (units.spent(1)) await pace();
        if (d.split('\u0000').some((x) => partners.get(x) === null)) out.delete(d);
    }
    return out;
}

/**
 * What one document proves: each short form it writes with its long node, or null; its pages' texts read as one for definitions, a capital's
 * word first in its run the name's where a form of the project's names writes it with the name (`project`); paced as the caller's.
 */
async function explainedIn(names: readonly Name[], texts: readonly string[], project: ReadonlySet<string>, lettered: (node: string) => boolean, units: Units,
    pace: () => Promise<void>): Promise<Map<string, string | null>> {
    const nodes = new Map<string, Written>();
    for (const n of names) {
        const w = nodes.get(n.node) ?? { first: n, names: [], broken: false };
        w.names.push(n);
        w.broken ||= n.broken;
        nodes.set(n.node, w);
        if (units.spent(1)) await pace();
    }
    // Every name of two words or more the document writes, whatever its type, by the initials of its words, with and without the function words.
    const byInitials = new Map<string, Set<string>>();
    for (const [node, w] of nodes) {
        const ws = words(w.first.canonical);
        if (ws.length >= 2 && !isShort(ws)) {
            for (const i of new Set([initials(ws), initials(ws.filter((x) => !FUNCTION_WORDS.has(x)))])) byInitials.set(i, (byInitials.get(i) ?? new Set()).add(node));
        }
        if (units.spent(ws.length)) await pace();
    }
    // The definitions the document's text writes, between any two of its names' surfaces, whatever the NER read where they stand.
    const surfaces = new Set<string>();
    for (const n of names) {
        surfaces.add(n.surface);
        if (units.spent(1)) await pace();
    }
    const byLast = new Map<string, string[]>();
    let longest = 0;
    for (const a of surfaces) {
        longest = Math.max(longest, a.length);
        if (units.spent(1)) await pace();
        // The empty surface ends no name.
        if (a === '') continue;
        const last = lastWord(a);
        const list = byLast.get(last);
        if (list === undefined) byLast.set(last, [a]);
        else list.push(a);
    }
    // Each surface's node where one node writes it, so that a name's two forms, or its two places around a bracket, are one partner.
    const nodeOf = new Map<string, string | null>();
    for (const n of names) {
        nodeOf.set(n.surface, nodeOf.has(n.surface) && nodeOf.get(n.surface) !== n.node ? null : n.node);
        if (units.spent(1)) await pace();
    }
    const nameOf = (surface: string) => (surface.length <= longest ? nodeOf.get(surface) : undefined) ?? `\u0001${surface}`;
    // The pages as one text, a line's end between two: a name at a page's start reads what the page before it ends with.
    const pages: number[] = [];
    for (let k = 0, at = 0; k < texts.length; at += texts[k]!.length + 1, k += 1) pages.push(at);
    const partnersOf = new Map<string, Set<string>>();
    for (const d of await definedIn(texts.join('\n'), pages, surfaces, byLast, longest, nameOf, project, units, pace)) {
        const [a, b] = d.split('\u0000') as [string, string];
        partnersOf.set(a, (partnersOf.get(a) ?? new Set()).add(b));
        partnersOf.set(b, (partnersOf.get(b) ?? new Set()).add(a));
        if (units.spent(1)) await pace();
    }
    const explains = new Map<string, string | null>();
    for (const [node, w] of nodes) {
        if (units.spent(1)) await pace();
        const n = w.first;
        if (!BODIES.has(n.type) || !isShort(words(n.canonical))) continue;
        const all = [...(byInitials.get(words(n.canonical).join('')) ?? [])].filter((x) => x !== node);
        const long = all.length === 1 ? nodes.get(all[0]!)! : null;
        let proven = lettered(node) && long !== null && long.first.type === n.type && long.first.at < n.at && !long.broken && !w.broken;
        // Whether a surface of the node is bracketed with one of the long form's: each name, surface and partner a unit.
        if (proven) {
            const [longForms, written] = [new Set<string>(), new Set<string>()];
            for (const l of long!.names) {
                longForms.add(l.surface);
                if (units.spent(1)) await pace();
            }
            for (const m of w.names) {
                written.add(m.surface);
                if (units.spent(1)) await pace();
            }
            proven = false;
            for (const surface of written) {
                for (const p of partnersOf.get(surface) ?? []) {
                    if (units.spent(1)) await pace();
                    if ((proven = longForms.has(p))) break;
                }
                if (proven) break;
            }
        }
        explains.set(node, proven ? long!.first.node : null);
    }
    return explains;
}

/**
 * The definitions the documents present prove, each [short, long] by node, as the head of this file says: `lettered` tells a node whose
 * every form writes its letters; `pace` is awaited every PACE_UNITS of the work, each document counted.
 */
export async function definitionsOf(pages: readonly RebuiltPage[], views: ReadonlyMap<string, NodeView>, canonicals: ReadonlyMap<string, string>,
    lettered: (node: string) => boolean, pace: () => Promise<void> = async () => {}): Promise<Array<readonly [string, string]>> {
    const units = new Units();
    const byDocument = new Map<string, RebuiltPage[]>();
    for (const page of pages) {
        const list = byDocument.get(page.document);
        if (list === undefined) byDocument.set(page.document, [page]);
        else list.push(page);
        if (units.spent(1)) await pace();
    }
    // Each short form's long form in each document that writes it, null where one proves none; a capital's word first in its run the
    // name's where a name of the project writes the two together (writtenTogether).
    const project = new Set<string>();
    for (const page of pages) {
        for (const m of page.mentions) {
            for (const t of await paced(writtenTogether(page.text, m.start, m.surface, units), pace)) project.add(t);
        }
    }
    const verdicts = new Map<string, Array<string | null>>();
    const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    for (const document of await pacedSort([...byDocument.keys()], byText, pace)) {
        if (units.spent(1)) await pace();
        const names: Name[] = [];
        const ordered = await pacedSort(byDocument.get(document)!, (x, y) => x.page - y.page || byText(x.write, y.write), pace);
        for (const [p, page] of ordered.entries()) {
            for (const m of await pacedSort(page.mentions, (x, y) => x.start - y.start, pace)) {
                if (units.spent(1)) await pace();
                const view = views.get(m.id);
                const canonical = canonicals.get(m.id);
                if (view === undefined || canonical === undefined) continue;
                names.push({ node: m.id, type: view.type, canonical, surface: m.surface, at: p * 2 ** 32 + m.start, broken: LINE_END.test(m.surface) });
            }
        }
        for (const [node, long] of await explainedIn(names, ordered.map((page) => page.text), project, lettered, units, pace)) {
            const list = verdicts.get(node);
            if (list === undefined) verdicts.set(node, [long]);
            else list.push(long);
        }
    }
    const out: Array<readonly [string, string]> = [];
    for (const [node, longs] of verdicts) {
        if (units.spent(longs.length)) await pace();
        const long = longs[0];
        if (long !== null && long !== undefined && longs.every((l) => l === long)) out.push([node, long]);
    }
    return pacedSort(out, ([a], [b]) => byText(a, b), pace);
}

/**
 * The pairs of nodes the definitions make one, each `a:b` (keys.ts): each long form's with its short forms and theirs among them; and each
 * node's group, by its long form's place. `pace` is awaited every PACE_UNITS of the work.
 */
export async function definedPairs(definitions: ReadonlyArray<readonly [string, string]>, pace: () => Promise<void> = async () => {}):
    Promise<{ readonly pairs: Set<string>; readonly groups: Map<string, number> }> {
    const units = new Units();
    const byLong = new Map<string, string[]>();
    for (const [short, long] of definitions) {
        const group = byLong.get(long);
        if (group === undefined) byLong.set(long, [long, short]);
        else group.push(short);
        if (units.spent(1)) await pace();
    }
    const pairs = new Set<string>();
    const groups = new Map<string, number>();
    for (const [g, group] of [...byLong.values()].entries()) {
        for (const n of group) groups.set(n, g);
        for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) pairs.add(pairKey(group[i]!, group[j]!));
            if (units.spent(group.length)) await pace();
        }
    }
    return { pairs, groups };
}
