// THE PROPAGATION of a name to its other occurrences: every surface the model gave in a text is masked wherever else it stands there --
// any name's surface whole first, the longest first, then a person's words a later mention is written as (components): its first and last,
// and a word between them one person's name alone holds (two persons' is a rank, a role). A surface the model gave with a capital, or in a
// script that writes none, goes to its occurrences written so, a statement's capitals too, in every compatibility writing and apostrophe
// (pipeline/fold.ts); one it gave in lower case alone is not carried. A name that is also a word ("May") is carried as any other: a name in
// clear costs more than a word masked. An occurrence the model read only a shorter name inside is taken over it, in a second pass; one a
// reading crosses, or that the model read itself, never. An organization's acronym defined in a bracket beside it, the initials of its last
// capitalized words, goes to its occurrences in its own capitals. THE COST: the surfaces' spellings make a tree by a key all of them hold
// (treeOf), the text is read once against it (placesIn), each surface tried where the text reads its key; one in more places than a scan
// costs scans (mostTries), the runs nested in one place a text's square root at most.

import type { Reading } from '../categories.ts';
import type { NameType } from '../entities.ts';
import { COMMON_WORDS, FUNCTION_WORDS } from '../detectors/words.ts';
import { GENERATIONAL_SUFFIXES, TITLES as LEXICON_TITLES } from '../tags/lexicon.ts';
import { type Candidate, isModelName, type NameCandidate } from './candidate.ts';
import { compatibilityView, unfolded } from './fold.ts';
import { Occupancy, reachOf } from './occupancy.ts';

const TITLES = new Set(LEXICON_TITLES);
const SUFFIXES = new Set(GENERATIONAL_SUFFIXES);

/** What a surface's occurrences take of the span that gives it: its type, its reading, its score, and whether a card's words alone read it. */
type Given = Pick<NameCandidate, 'type' | 'category' | 'score' | 'ofCard'>;

/** A surface the model read as a name, with what its first span gives, the first that a context read where one did. */
type Surface = Given & {
    readonly key: string; readonly written: string; readonly capitalSeen: boolean;
    /** An organization's acronym its text defines: carried only where it is written in its own capitals. */
    readonly acronym?: true;
};

/** The names the model gave itself, which the propagation reads: never a value it read, nor a detector's span. */
const modelNames = (spans: readonly Candidate[]): NameCandidate[] => spans.filter((s): s is NameCandidate => isModelName(s) && s.source === 'ner');

const keyOf = (surface: string) => surface.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
/** A word that opens with a capital: an uppercase letter or a titlecase one (a digraph's, U+01C5). */
const capitalized = (word: string) => /^\P{L}*[\p{Lu}\p{Lt}]/u.test(word);
/**
 * A word written as a name is: with a capital, or in a script that writes none (a letter of no case, Lo: Arabic, Hebrew, Devanagari,
 * Han, Thai), whose every word the case rule would otherwise take for one in lower case, never carried.
 */
const writtenAsAName = (word: string) => /^\P{L}*[\p{Lu}\p{Lt}\p{Lo}]/u.test(word);

/** A PERSON span's words, each a name a later mention may be written as: the title and the suffix left out, three letters at least, no common word. */
export function components(surface: string): string[] {
    const tokens = surface.match(/[\p{L}\p{M}'’-]+/gu) ?? [];
    while (tokens.length > 0 && TITLES.has(tokens[0]!.toLowerCase().replace(/\.$/, ''))) tokens.shift();
    while (tokens.length > 0 && SUFFIXES.has(tokens[tokens.length - 1]!.toLowerCase().replace(/\.$/, ''))) tokens.pop();
    if (tokens.length < 2) return [];
    return [...new Set(tokens)].filter((t) => {
        const lower = t.toLowerCase();
        return (t.match(/\p{L}/gu) ?? []).length >= 3 && !FUNCTION_WORDS.has(lower) && !COMMON_WORDS.has(lower);
    });
}

function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The occurrences of a surface: its words as the model gave them, each in its composed and its decomposed form, any space between, in any
 * case, so that a text written in NFD and a surface whose lower case is longer ("İstanbul") are read as the model reads them.
 */
function occurrencePattern(words: ReadonlyArray<readonly string[]>, flags: 'giu' | 'iuy'): RegExp {
    return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${spelledBy(words)}(?![\\p{L}\\p{M}\\p{N}])`, flags);
}

/** A surface's words as a pattern reads them, what stands around them left out. */
function spelledBy(words: ReadonlyArray<readonly string[]>): string {
    return words.map((forms) => {
        const escaped = forms.map(escapeRegExp);
        return escaped.length === 1 ? escaped[0]! : `(?:${escaped.join('|')})`;
    }).join('\\s+');
}

const NO_RUN_BEFORE = /(?<![\p{L}\p{M}\p{N}])/uy;
const NO_RUN_AFTER = /(?![\p{L}\p{M}\p{N}])/uy;

/**
 * What `spelled` and the two edges of occurrencePattern read at `at` of a text: the edges read apart, one pattern for all surfaces, as their
 * classes cost a surface's own pattern most of its compile time; apart they read what the whole pattern reads, a surface's words reading a
 * place one way and a word's two forms never both standing at one place (the suite, over every character whose forms differ).
 */
function occurrenceAt(text: string, at: number, spelled: RegExp): RegExpExecArray | null {
    NO_RUN_BEFORE.lastIndex = at;
    if (!NO_RUN_BEFORE.test(text)) return null;
    spelled.lastIndex = at;
    const m = spelled.exec(text);
    if (m === null) return null;
    NO_RUN_AFTER.lastIndex = m.index + m[0].length;
    return NO_RUN_AFTER.test(text) ? m : null;
}

/** A surface's words as occurrencePattern reads them, each in its composed and its decomposed form. */
const wordsOf = (written: string): ReadonlyArray<readonly string[]> =>
    written.trim().split(/\s+/).map((word) => [...new Set([word.normalize('NFC'), word.normalize('NFD')])]);

/**
 * What the reading takes for a run: it opens with a letter or a digit, or U+0345, a mark `iu` reads as an iota, and holds the
 * marks that follow. Another mark that follows no letter stands with what it follows, as in the sign a word's other form
 * composes them into ("=" and U+0338, or U+2260): so a word's two forms hold one run where they stand, and what stands around it.
 */
const RUN = /[\p{L}\p{N}\u0345][\p{L}\p{M}\p{N}]*/gu;
const WHITESPACES = /\s+/g;
const ASCII = /^[\x00-\x7f]*$/;
/** Past one try for 64 characters of the text, a surface's places cost more than the scan they spare; and a few are always less. */
const mostTries = (length: number) => Math.max(8, length / 64);
/**
 * The runs of a surface the tree always reads: a place past them may be no occurrence, and costs a surface's pattern, so
 * the few a name holds are all read; a surface of two hundred words read whole at every place would cost that many.
 */
const SURE_RUNS = 4;

const isOnePoint = (s: string) => s.length === (s.codePointAt(0)! > 0xffff ? 2 : 1);

/**
 * What a pattern's `iu` takes a code point for: the one point those it takes as one come to, through its capital and its small letter, or
 * its small letter alone where that comes to several points (the sharp s, a ligature); U+0131 and U+FB05, which `iu` reads otherwise, apart.
 * The suite holds this over every code point against the engine's own reading.
 */
export function foldedPoint(point: string): string {
    if (point === '\u0131') return point;
    if (point === '\ufb05') return '\ufb06';
    const round = point.toUpperCase().toLowerCase();
    if (isOnePoint(round)) return round;
    const small = point.toLowerCase();
    return isOnePoint(small) ? small : point;
}

/** A stretch's points, each decomposed, each part folded: point by point, so that a stretch's key is its pieces' keys. */
function pointsKey(stretch: string): string {
    if (ASCII.test(stretch)) return stretch.toLowerCase();
    let key = '';
    for (const point of stretch) {
        for (const part of point.normalize('NFD')) key += foldedPoint(part);
    }
    return key;
}

/**
 * A key every spelling a pattern takes for a run has, and a word's other form: its points' keys, their marks in the canonical
 * order, which what a composed letter holds comes to only there. Two runs of one key are mostly one run for the pattern, but the
 * key says where to try it, never that it matches. The suite holds this over every cased code point against the pattern's own engine.
 */
export function foldedKey(run: string): string {
    return pointsKey(run).normalize('NFD');
}

/** The same of what stands between two runs, or around them: any whitespace is one, as `\s+` reads it between a surface's words. */
function gapKey(gap: string): string {
    if (gap === ' ') return gap;
    return pointsKey(gap.replace(WHITESPACES, ' '));
}

/**
 * What the text's runs and what stands between them read where a surface's occurrence stands: `gaps[n]` before `runs[n + 1]`, `lead` before
 * the first, which what stands before that run ends with, `trail` after the last, which what stands after it opens with; a stretch's key is
 * its pieces', so that it is cut as the text is (the suite, over every code point).
 */
type Spelling = {
    readonly runs: readonly string[];
    readonly gaps: readonly string[];
    readonly lead: string;
    readonly trail: string;
};

type Keys = {
    readonly spellings: readonly Spelling[];
    /** Whether anything of the surface stands before its first run, which a key may not hold. */
    readonly opensBefore: boolean;
    /** Whether an occurrence may start inside another: where it cannot, a start the model's span holds need not be read. */
    readonly startsInsideItself: boolean;
};

function spellingOf(form: string): Spelling {
    const key = pointsKey(form);
    const runs: string[] = [];
    const gaps: string[] = [];
    let lead = '';
    let last = 0;
    RUN.lastIndex = 0;
    for (let m = RUN.exec(key); m !== null; m = RUN.exec(key)) {
        if (runs.length === 0) lead = key.slice(0, m.index);
        else gaps.push(key.slice(last, m.index));
        runs.push(m[0].normalize('NFD'));
        last = m.index + m[0].length;
    }
    return { runs, gaps, lead, trail: key.slice(last) };
}

/** Whether a word's two forms read one key: all but what a composed letter or sign holds before a mark of a lower class than it. */
const readAlike = ([one, other]: readonly string[]) => other === undefined || pointsKey(one!) === pointsKey(other) || JSON.stringify(spellingOf(one!)) === JSON.stringify(spellingOf(other));

/**
 * A surface's keys: one, whichever form its words stand in; but a word whose two forms read otherwise (U+1FB3 and U+0316) stands in either,
 * nothing past it saying where, and before the first run such a word says nothing, the key opening past it. Null where the surface holds no
 * run, which a surface with a capital always does.
 */
function keysOf(words: ReadonlyArray<readonly string[]>): Keys | null {
    const one = spellingOf(words.map((forms) => forms[0]!).join(' '));
    if (one.runs.length === 0) return null;
    const other = words.some((forms) => forms.length > 1) ? spellingOf(words.map((forms) => forms.at(-1)!).join(' ')) : one;
    let spellings: readonly Spelling[] | null = null;
    let from = 0;
    for (let w = 0; w < words.length && spellings === null; w++) {
        if (readAlike(words[w]!)) continue;
        const before = words.slice(from, w).map((forms) => `${forms[0]!} `).join('');
        const upTo = words[w]!.map((form) => spellingOf(`${before}${form}`));
        if (upTo[0]!.runs.length > 0) spellings = upTo.map((spelling) => ({ ...spelling, trail: '' }));
        else from = w + 1;
    }
    // A run past the first with the first's key; or what is no run at both ends, so that one's opening stands in another's end, past its runs.
    const firsts = [one.runs[0]!, other.runs[0]!];
    const again = (spelling: Spelling) => spelling.runs.some((run, r) => r > 0 && firsts.includes(run));
    return {
        spellings: spellings ?? [from === 0 ? one : spellingOf(words.slice(from).map((forms) => forms[0]!).join(' '))],
        opensBefore: one.lead !== '',
        startsInsideItself: again(one) || again(other) || (one.lead !== '' && (one.trail !== '' || other.trail !== '')),
    };
}

/** A surface's language: what its pattern takes, one string where two patterns take the same. */
const languageOf = (words: ReadonlyArray<readonly string[]>): string =>
    words.map((forms) => forms.map((form) => (ASCII.test(form) ? form.toLowerCase() : Array.from(form, foldedPoint).join(''))).join('\n')).join(' ');

/** What a surface's words hold before its first run, as spelledBy reads them: the words that hold none, and what opens the one that does. */
function leadOf(words: ReadonlyArray<readonly string[]>): ReadonlyArray<readonly string[]> {
    const lead: Array<readonly string[]> = [];
    for (const forms of words) {
        const opens = forms.map((form) => form.search(RUN));
        if (opens[0]! >= 0) {
            lead.push([...new Set(forms.map((form, f) => form.slice(0, opens[f])))]);
            break;
        }
        lead.push(forms);
    }
    return lead;
}

/** What the tree reads a run by, past the first: its key, and what stands before it where that is more than a space. */
const stepOf = (gap: string, run: string) => (gap === ' ' ? run : `${gap}\n${run}`);

/**
 * Where a stretch of a text's runs leads, by each run's step; and where surfaces' keys end there: `starts`, the places of those
 * with nothing around their runs, or `ends` of those with something, which what stands around a place then has to say.
 */
type Tree = { next: Map<string, Tree> | null; starts: number[] | null; ends: Ends | null };
/**
 * The places of the surfaces of one node whose keys hold something around their runs, by their trails and leads: each surface's marks alone
 * tried at the places of the others, with the lengths those stand at, a trail's own leads apart, so that surfaces with marks on one side never
 * read every length of one by every length of the other at each place.
 */
type Ends = { readonly starts: Map<string, { readonly lists: Map<string, number[]>; readonly leads: number[] }>; readonly trails: number[] };

const ascending = (a: number, b: number) => a - b;

/**
 * The tree of `surfaces`' keys, as far as it needs them, group by group: asked of the whole list, a thousand surfaces that
 * share their first words would each be read in the place of the others. Worked by a list, a surface of a model's window
 * being thousands of runs long. With the list each surface's places go on, and those that more than one share, surfaces of one key.
 */
function treeOf(surfaces: ReadonlyArray<Keys | null>): { readonly root: Tree; readonly places: ReadonlyArray<ReadonlyArray<number[]>>; readonly shared: ReadonlySet<number[]> } {
    type Path = { readonly surface: number; readonly keys: Spelling };
    const root: Tree = { next: null, starts: null, ends: null };
    const places: number[][][] = surfaces.map(() => []);
    const shared = new Set<number[]>();
    const all = surfaces.flatMap((keys, surface): Path[] => (keys === null ? [] : keys.spellings.map((spelling) => ({ surface, keys: spelling }))));
    const work: Array<{ readonly node: Tree; readonly paths: readonly Path[]; readonly depth: number }> = [{ node: root, paths: all, depth: 0 }];
    for (let at = work.pop(); at !== undefined; at = work.pop()) {
        const { node, paths, depth } = at;
        let groups: Map<string, Path[]> | null = null;
        for (const path of paths) {
            const { keys } = path;
            const whole = keys.runs.length === depth;
            if (whole || (paths.length === 1 && depth >= SURE_RUNS)) {
                const trail = whole ? keys.trail : '';
                if (trail === '' && keys.lead === '') {
                    if (node.starts !== null) shared.add(node.starts);
                    places[path.surface]!.push((node.starts ??= []));
                    continue;
                }
                const ends: Ends = (node.ends ??= { starts: new Map(), trails: [] });
                const byLead = ends.starts.get(trail) ?? { lists: new Map<string, number[]>(), leads: [] };
                ends.starts.set(trail, byLead);
                const had = byLead.lists.get(keys.lead);
                if (had !== undefined) shared.add(had);
                const list = had ?? [];
                byLead.lists.set(keys.lead, list);
                places[path.surface]!.push(list);
                if (!ends.trails.includes(trail.length)) ends.trails.push(trail.length);
                if (!byLead.leads.includes(keys.lead.length)) byLead.leads.push(keys.lead.length);
                continue;
            }
            const step = depth === 0 ? keys.runs[0]! : stepOf(keys.gaps[depth - 1]!, keys.runs[depth]!);
            groups ??= new Map();
            const group = groups.get(step);
            if (group === undefined) groups.set(step, [path]);
            else group.push(path);
        }
        node.ends?.trails.sort(ascending);
        for (const { leads } of node.ends?.starts.values() ?? []) leads.sort(ascending);
        for (const [step, group] of groups ?? []) {
            const child: Tree = { next: null, starts: null, ends: null };
            (node.next ??= new Map()).set(step, child);
            work.push({ node: child, paths: group, depth: depth + 1 });
        }
    }
    return { root, places, shared };
}

/**
 * Reads the text against the surfaces' tree, once and keeping none of it: each run goes on from where the runs before it stand in the tree,
 * a key no other surface shares ending within SURE_RUNS. Gives where a surface's first run stands at each of its places, ascending, or null
 * where they are more than a scan would cost: a list stops once past mostTries.
 */
function placesIn(text: string, surfaces: ReadonlyArray<Keys | null>): { readonly placesOf: (surface: number) => readonly number[] | null; readonly sharesItsKey: (surface: number) => boolean } {
    type Stretch = { readonly node: Tree; readonly run: number; readonly before: string };
    const { root, places, shared } = treeOf(surfaces);
    const most = mostTries(text.length);
    const standAt = ({ node, run, before }: Stretch, after: string) => {
        const { starts, trails } = node.ends!;
        for (const trail of trails) {
            if (trail > after.length) break;
            const byLead = starts.get(after.slice(0, trail));
            if (byLead === undefined) continue;
            for (const lead of byLead.leads) {
                if (lead > before.length) break;
                const list = byLead.lists.get(before.slice(before.length - lead));
                if (list !== undefined && list.length <= most) list.push(run);
            }
        }
    };
    let reading: Stretch[] = [];
    // Those that reached a key's end at the last run: what stands after it, read next, is what they wait for.
    let ended: Stretch[] = [];
    let goingOn: Stretch[] = [];
    const reached = (node: Tree, run: number, before: string) => {
        if (node.starts !== null && node.starts.length <= most) node.starts.push(run);
        if (node.ends === null && node.next === null) return;
        const stretch = { node, run, before };
        if (node.ends !== null) ended.push(stretch);
        if (node.next !== null) goingOn.push(stretch);
    };
    let last = 0;
    RUN.lastIndex = 0;
    for (let m = root.next === null ? null : RUN.exec(text); m !== null; m = RUN.exec(text)) {
        const key = foldedKey(m[0]);
        const opened = root.next!.get(key);
        if (opened !== undefined || reading.length > 0 || ended.length > 0) {
            const gap = gapKey(text.slice(last, m.index));
            for (const stretch of ended) standAt(stretch, gap);
            ended = [];
            goingOn = [];
            if (reading.length > 0) {
                const step = stepOf(gap, key);
                for (const { node, run, before } of reading) {
                    const next = node.next!.get(step);
                    if (next !== undefined) reached(next, run, before);
                }
            }
            if (opened !== undefined) reached(opened, m.index, gap);
            reading = goingOn;
        }
        last = m.index + m[0].length;
    }
    if (ended.length > 0) {
        const gap = gapKey(text.slice(last));
        for (const stretch of ended) standAt(stretch, gap);
    }
    return {
        placesOf: (surface) => {
            const lists = places[surface]!;
            if (lists.some((list) => list.length > most)) return null;
            // The two forms of a word that read otherwise may hold one key at a place, all the same.
            return lists.length === 1 ? lists[0]! : [...new Set(lists.flat())].sort(ascending);
        },
        sharesItsKey: (surface) => places[surface]!.some((list) => shared.has(list)),
    };
}

/**
 * What follows an organization's name where the text defines its acronym: a bracket, a "hereinafter" with its "referred to as" or
 * "called", a quote, an article, the acronym -- two capitals at least, with letters, digits, dots, hyphens or an ampersand -- and the closing
 * quote and bracket.
 */
const DEFINITION = /^\s*\(\s*(?:(?:hereinafter|hereafter)\s+(?:(?:referred\s+to|called)\s+as\s+)?)?["“‘'«]?\s*(?:[Tt]he\s+)?(\p{Lu}[\p{L}\p{N}&.-]{1,11})\s*["”’'»]?\s*\)/u;
/**
 * The same inside a span the model read whole with its definition: the acronym in a bracket that ends it, read from the span's last opening
 * bracket alone (endingOf), which no other bracket's content holds, each run of white space by one quantifier: tried from each place, or
 * split between two, a long run costs its length squared.
 */
const ENDING = /\(\s*(?:["“‘'«]\s*)?(?:[Tt]he\s+)?(\p{Lu}[\p{L}\p{N}&.-]{1,11})(?:\s*["”’'»])?\s*\)\s*$/uy;
/** A capitalized word of a name, for its initial: a hyphen parts two words ("Kestrel-Northfield" gives K and N). */
const CAPITALIZED_WORD = /\p{Lu}[\p{L}\p{M}'’]*/gu;
/** How far past a name its definition may stand. */
const DEFINITION_REACH = 64;

/** Whether letters are a name's acronym: their capitals, in order, the initials of the name's last capitalized words, two at least. */
export function namesAcronym(name: string, acronym: string): boolean {
    const capitals = [...acronym].filter((c) => /\p{Lu}/u.test(c)).join('');
    if (capitals.length < 2) return false;
    const initials = [...name.matchAll(CAPITALIZED_WORD)].map((m) => m[0][0]!);
    return initials.length >= capitals.length && initials.slice(initials.length - capitals.length).join('') === capitals;
}

/**
 * The acronym in the bracket that ends a span, as ENDING reads it from its last opening bracket: the name before the white space that
 * stands before the bracket, and where the acronym stands; null where none ends it.
 */
function endingOf(written: string): { readonly name: string; readonly at: number; readonly acronym: string } | null {
    const open = written.lastIndexOf('(');
    if (open < 0) return null;
    ENDING.lastIndex = open;
    const bracket = ENDING.exec(written);
    return bracket === null ? null : { name: written.slice(0, open).trimEnd(), at: open + bracket[0].indexOf(bracket[1]!), acronym: bracket[1]! };
}

/** The acronym an organization's name defines beside it, or at its span's end, where it stands in the text; undefined where none. */
export function definedAcronym(text: string, span: { readonly start: number; readonly end: number }): { readonly start: number; readonly end: number } | undefined {
    const written = text.slice(span.start, span.end);
    const inside = endingOf(written);
    if (inside !== null) {
        if (!namesAcronym(inside.name, inside.acronym)) return undefined;
        const at = span.start + inside.at;
        return { start: at, end: at + inside.acronym.length };
    }
    const after = DEFINITION.exec(text.slice(span.end, span.end + DEFINITION_REACH));
    if (after === null || !namesAcronym(written, after[1]!)) return undefined;
    const at = span.end + after[0].indexOf(after[1]!);
    return { start: at, end: at + after[1]!.length };
}

const BLANK = /\s/u;
const ENDS_A_RUN = /[\p{L}\p{N}\p{M}]$/u;
const HOLDS_A_RUN = /[\p{L}\p{N}\p{M}]/u;

/**
 * Whether an occurrence of a surface starting at `at` could end past `end`: its words, none holding a blank, parted by blanks (spelledBy), each
 * but the last filling a run of the text and the last ending within the next run, after a letter, a digit or a mark; so it ends past `end`
 * only where a letter, a digit or a mark of that run stands at or past `end`.
 */
export function reachesPast(text: string, at: number, written: string, end: number): boolean {
    const words = written.trim().split(/\s+/u);
    let start = at;
    let stop = at;
    for (let w = 0; w < words.length; w++) {
        if (w > 0) {
            start = stop;
            while (start < text.length && BLANK.test(text[start]!)) start++;
        }
        if (start >= text.length || BLANK.test(text[start]!)) return false;
        stop = start;
        while (stop < text.length && !BLANK.test(text[stop]!)) stop++;
    }
    if (stop <= end) return false;
    return !ENDS_A_RUN.test(words[words.length - 1]!) || HOLDS_A_RUN.test(text.slice(end, stop));
}

/** The occurrences of the model's surfaces it did not mark, as propagated spans; the model's spans are not repeated. */
export function propagateNames(text: string, nerSpans: readonly Candidate[]): Candidate[] {
    const view = compatibilityView(text);
    if (view === null) return propagateIn(text, nerSpans, (start, end) => writtenAsAName(text.slice(start, end)));
    // The model's spans read in the view, and what is found there read back on the text: its case, and its offsets.
    const read = (c: Candidate): Candidate => ({ ...c, start: view.folded[c.start]!, end: view.folded[c.end]! });
    const capitalAt = (start: number, end: number) => {
        const at = unfolded(view, start, end);
        return writtenAsAName(text.slice(at.start, at.end));
    };
    return propagateIn(view.text, nerSpans.map(read), capitalAt).map((c) => ({ ...c, ...unfolded(view, c.start, c.end) }));
}

/**
 * The propagation over a text it reads, the text itself or its compatibility view: `capitalAt` says whether the text's own letters at a
 * stretch of it open with a capital.
 */
function propagateIn(text: string, nerSpans: readonly Candidate[], capitalAt: (start: number, end: number) => boolean): Candidate[] {
    const names = modelNames(nerSpans);
    const surfaces = new Map<string, Surface>();
    const givenBy = ({ type, category, score, ofCard }: Given): Given => ({ type, score, ...(category === undefined ? {} : { category }), ...(ofCard === true ? { ofCard } : {}) });
    const remember = (written: string, capitalSeen: boolean, by: Given, acronym = false) => {
        const key = keyOf(written);
        if (key === '') return;
        const seen = surfaces.get(key);
        // The first span of a surface gives its type and its reading, a card's words read alone neither where a context read it; a sighting
        // with a capital lets it propagate.
        surfaces.set(key, seen !== undefined && (seen.ofCard !== true || by.ofCard === true) ? { ...seen, capitalSeen: seen.capitalSeen || capitalSeen }
            : { key, written, ...givenBy(by), capitalSeen: seen?.capitalSeen === true || capitalSeen, ...(acronym ? { acronym: true as const } : {}) });
    };
    for (const span of [...names].sort((a, b) => a.start - b.start)) {
        remember(text.slice(span.start, span.end), capitalAt(span.start, span.end), span);
    }
    // A name's first and last words, and a word between them that one person's name alone holds -- one two persons' hold is a rank, a role.
    // Each person's words read once.
    const persons = [...names].sort((a, b) => a.start - b.start).filter((span) => span.type === 'PERSON')
        .map((span) => ({ span, written: keyOf(text.slice(span.start, span.end)), words: components(text.slice(span.start, span.end)) }));
    const middles = new Map<string, Set<string>>();
    for (const { written, words } of persons) for (const word of words.slice(1, -1)) middles.set(keyOf(word), (middles.get(keyOf(word)) ?? new Set()).add(written));
    const open = (surface: string) => surfaces.get(keyOf(surface))?.ofCard !== undefined || !surfaces.has(keyOf(surface));
    for (const { span, words } of persons) {
        words.forEach((component, i) => {
            if (i > 0 && i < words.length - 1 && (middles.get(keyOf(component))?.size ?? 0) > 1) return;
            if (open(component)) remember(component, writtenAsAName(component), span);
        });
    }
    // An organization's acronym defined beside it: one more surface of it, capitalized where the text defines it -- in a bracket, so a text
    // with none looks for no definition.
    if (text.includes('(')) for (const span of [...names].sort((a, b) => a.start - b.start)) {
        if (span.type !== 'ORGANIZATION') continue;
        const at = definedAcronym(text, span);
        if (at === undefined) continue;
        const acronym = text.slice(at.start, at.end);
        if (open(acronym)) remember(acronym, capitalAt(at.start, at.end), span, true);
    }
    // What is taken, the model's spans and those found since, read in the logarithm of the text: asked of every span taken,
    // 18,000 characters of distinct surfaces cost their square (the cost's row, pipeline/occupancy.ts).
    const taken = new Occupancy(Math.max(text.length, reachOf(names)), { edges: true });
    for (const span of names) taken.add(span);
    const propagated: Candidate[] = [];
    const ordered = [...surfaces.values()].sort((a, b) => b.key.length - a.key.length || (a.key < b.key ? -1 : 1));
    const take = (surface: Surface, span: { readonly start: number; readonly end: number }) => {
        const candidate: Candidate = { ...span, ...givenBy(surface), source: 'propagated' };
        taken.add(candidate);
        propagated.push(candidate);
    };
    // An occurrence something taken overlaps waits for the second pass, below.
    const waiting: Array<{ readonly surface: Surface; readonly span: { readonly start: number; readonly end: number } }> = [];
    const consider = (surface: Surface, m: RegExpExecArray) => {
        const span = { start: m.index, end: m.index + m[0].length };
        if (!capitalAt(span.start, span.end)) return;
        // An acronym only where it is written in its own capitals: "Who" opening a sentence is not the WHO a text defined.
        if (surface.acronym === true && !text.startsWith(surface.written, span.start)) return;
        if (taken.overlaps(span)) {
            waiting.push({ surface, span });
            return;
        }
        take(surface, span);
    };
    // A surface the model gave in lower case alone is not propagated: it judged its other occurrences in context.
    const going = ordered.filter((surface) => surface.capitalSeen);
    const keysOfGoing = going.map((surface) => keysOf(wordsOf(surface.written)));
    const { placesOf, sharesItsKey } = placesIn(text, keysOfGoing);
    // Of surfaces a pattern takes for one ("Sam" and its long s), the first read finds what any of them would: an occurrence it
    // took or that overlaps what was taken overlaps it still, and what its case or a gate refuses they refuse. Those share a key.
    const languages = new Set<string>();
    going.forEach((surface, k) => {
        const keys = keysOfGoing[k]!;
        // Made again where a pattern is, which most surfaces never need: a call's first reading held every surface's words, and a text of them overflowed the young generation.
        let read: ReadonlyArray<readonly string[]> | null = null;
        const words = () => (read ??= wordsOf(surface.written));
        if (keys === null || sharesItsKey(k)) {
            const language = languageOf(words());
            if (languages.has(language)) return;
            languages.add(language);
        }
        const places = keys === null ? null : placesOf(k);
        if (keys === null || places === null) {
            for (const m of text.matchAll(occurrencePattern(words(), 'giu'))) consider(surface, m);
            return;
        }
        let spelled: RegExp | null = null;
        let lead: RegExp | null = null;
        let past = 0;
        for (const run of places) {
            let at = run;
            if (keys.opensBefore) {
                // How far back the surface opens, in the text's own form and spaces.
                lead ??= new RegExp(`(?<=(${spelledBy(leadOf(words()))}))`, 'iuy');
                lead.lastIndex = run;
                const opening = lead.exec(text);
                if (opening === null) continue;
                at = run - opening[1]!.length;
            }
            // As a scan reads them: from where the occurrence before ended. And where a span taken runs through its start no
            // occurrence there can be taken, so that only an occurrence of a surface whose runs may start inside itself still has to be read.
            if (at < past || (!keys.startsInsideItself && taken.runsThrough(at))) continue;
            // Where a span taken starts, an occurrence waits for the second pass, which takes it only past the longest span taken from there:
            // one that cannot reach past it is not read (reachesPast), so that no surface costs a pattern at a longer span's start.
            if (!keys.startsInsideItself && taken.covers(at) && !reachesPast(text, at, surface.written, taken.longestFrom(at))) continue;
            spelled ??= new RegExp(spelledBy(words()), 'iuy');
            const m = occurrenceAt(text, at, spelled);
            if (m === null) continue;
            past = at + m[0].length;
            consider(surface, m);
        }
    });
    // Then, longest first, an occurrence the model read only shorter names inside -- a town in a court's name --, where nothing taken
    // crosses it or is it: what the first pass took keeps its place, a person carried across a foundation named after the person's surname among them.
    for (const { surface, span } of waiting) if (taken.holdsOnlyInside(span)) take(surface, span);
    return propagated.sort((a, b) => a.start - b.start);
}
