// The step's nodes and what the judge reads of each, functions of the documents present alone and never of their order:
// a node is a name's identity, the tag of its written form; its type the majority of the types its mentions were detected as, at a tie
// the type's name first, one no context gave counted only where none did, never the type the registry saved; its shown name the surface the most pages give
// it, at a tie the string; its evidence, a window of each of its mentions, 160 code points of the rebuilt page on each side and the
// mention between « and ». A pair's passages are chosen for the pair: of a node's windows, the one holding the most of the other name's
// words, at a tie the one of the most words, then the smallest SHA-256; beside it the one adding the most words that one lacks, none where
// none adds. A word is three letters or more, past the window's own mention, no function word. What the judge reads is a function of the
// documents' text, the same in every store that holds them. The judge's user text is a node's name and passages, then the other's, then
// what is told of two names that their writing or a legal form alone may part, then the question: one reading with the smaller id first, one
// the other way.

import { createHash } from 'node:crypto';
import { FUNCTION_WORDS } from '../detectors/words.ts';
import type { NameType } from '../entities.ts';
import { canonicalName } from '../tags/normalize.ts';
import { Units, type Work } from '../../../../packages/identity-classes/src/paced.ts';
import { joinedUnspaced } from '../../../../packages/masker-wire/src/erasureText.ts';
import { PACE_MENTIONS, PACE_PLACED, pacedSort } from './pace.ts';
import type { Mention, RebuiltPage } from './pages.ts';

/** The characters of a page on each side of a mention in its window, counted in code points. */
export const WINDOW_CODE_POINTS = 160;

/** Where a window was rebuilt from: its document's version, its page's write and the passages it reads. */
export type WindowSource = { readonly document: string; readonly version: number; readonly write: string; readonly ordinals: readonly number[] };

/** A mention's window, its SHA-256, its words past the mention, where it was rebuilt from and the stretch of its page it reads, in UTF-16 units. */
export type Evidence = {
    readonly window: string; readonly digest: string; readonly words: ReadonlySet<string>; readonly source: WindowSource;
    readonly page: Pick<RebuiltPage, 'mentions'>; readonly from: number; readonly to: number;
};

/**
 * What the judge reads of a node: its type for the classes, its shown name and a window of each of its mentions, in the order of their text;
 * and every surface the pages give it, which the persons' veto reads its initials and its words on as written (tags/vetoes.ts), with the
 * places of its canonical's words its forms past their cap write short.
 */
export type NodeView = {
    readonly id: string; readonly type: NameType; readonly shown: string; readonly evidence: readonly Evidence[]; readonly documents: ReadonlySet<string>;
    readonly forms: readonly string[]; readonly short: ReadonlySet<number>;
};

/** Two strings in the order of their code points, so that a surface outside the first plane sorts where its code point says. */
export function byCodePoints(x: string, y: string): number {
    const a = [...x];
    const b = [...y];
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const d = a[i]!.codePointAt(0)! - b[i]!.codePointAt(0)!;
        if (d !== 0) return d;
    }
    return a.length - b.length;
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/** The unit `n` code points before `at`, or 0. */
function back(text: string, at: number, n: number): number {
    let i = at;
    for (let k = 0; k < n && i > 0; k++) i -= i > 1 && isLow(text.charCodeAt(i - 1)) && isHigh(text.charCodeAt(i - 2)) ? 2 : 1;
    return i;
}

/** The unit `n` code points after `at`, or the end. */
function forward(text: string, at: number, n: number): number {
    let i = at;
    for (let k = 0; k < n && i < text.length; k++) i += isHigh(text.charCodeAt(i)) && i + 1 < text.length && isLow(text.charCodeAt(i + 1)) ? 2 : 1;
    return i;
}

/** A mention's window on its rebuilt page, and the stretch of the page it reads: a page's line ends written ` / `, one line. */
export function windowOf(text: string, m: Mention): { readonly window: string; readonly from: number; readonly to: number } {
    const from = back(text, m.start, WINDOW_CODE_POINTS);
    const to = forward(text, m.end, WINDOW_CODE_POINTS);
    return { window: `${text.slice(from, m.start)}«${text.slice(m.start, m.end)}»${text.slice(m.end, to)}`.replaceAll('\n', ' / '), from, to };
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** The words of a text, lowercase, of three letters or more, a function word none; an unnamed tag's or a Tier 3 value's type none. */
function wordsOf(text: string): Set<string> {
    const words = new Set<string>();
    for (const w of text.replace(/\[[A-Z_]+\]/g, ' ').toLowerCase().match(/\p{L}{3,}/gu) ?? []) if (!FUNCTION_WORDS.has(w)) words.add(w);
    return words;
}

/** Two windows by their text: the smaller SHA-256, then, the text alike, their sources' fields, so that no order of the pages decides. */
function byText(x: Evidence, y: Evidence): number {
    const a = x.source;
    const b = y.source;
    const key = (e: Evidence, s: WindowSource) => [e.digest, s.document, String(s.version).padStart(16, '0'), s.write, s.ordinals.join(',')];
    const [k, l] = [key(x, a), key(y, b)];
    for (let i = 0; i < k.length; i++) if (k[i] !== l[i]) return k[i]! < l[i]! ? -1 : 1;
    return 0;
}

/** The ordinals of a page's passages a stretch reads: its passages lie in order, none over another, the first the stretch reads found by halving. */
function ordinalsOf(passages: RebuiltPage['passages'], from: number, to: number): number[] {
    let low = 0;
    let high = passages.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (passages[middle]!.end > from) high = middle;
        else low = middle + 1;
    }
    const out: number[] = [];
    for (let i = low; i < passages.length && passages[i]!.start < to; i++) out.push(passages[i]!.ordinal);
    return out;
}

/**
 * Every node of the pages, by id: the pages are the documents present, each page its own write; `pace` awaited every PACE_MENTIONS
 * mentions and every PACE_PLACED items its sorts place, the nodes' and each node's windows'.
 */
export async function nodeViews(pages: readonly RebuiltPage[], pace: () => Promise<void> = async () => {}): Promise<Map<string, NodeView>> {
    const mentions = new Map<string, Array<{ readonly m: Mention; readonly page: RebuiltPage }>>();
    const surfaces = new Map<string, Map<string, number>>();
    const short = new Map<string, Set<number>>();
    let grouped = 0;
    for (const page of pages) {
        for (const m of page.mentions) {
            const held = mentions.get(m.id);
            if (held === undefined) mentions.set(m.id, [{ m, page }]);
            else held.push({ m, page });
            grouped += 1;
            if (grouped % PACE_MENTIONS === 0) await pace();
        }
        for (const [id, forms] of page.surfaces) {
            const counts = surfaces.get(id) ?? new Map<string, number>();
            for (const form of new Set(forms)) counts.set(form, (counts.get(form) ?? 0) + 1);
            surfaces.set(id, counts);
        }
        for (const [id, places] of page.short) {
            const held = short.get(id) ?? new Set<number>();
            for (const k of places) held.add(k);
            short.set(id, held);
        }
    }
    const views = new Map<string, NodeView>();
    let read = 0;
    for (const [id, all] of await pacedSort([...mentions], ([a], [b]) => (a < b ? -1 : 1), pace)) {
        const types = new Map<NameType, number>();
        const settled = all.some(({ m }) => m.unsettled !== true);
        for (const { m } of all) if (!settled || m.unsettled !== true) types.set(m.detected, (types.get(m.detected) ?? 0) + 1);
        const type = [...types].sort(([s, n], [t, k]) => k - n || (s < t ? -1 : s > t ? 1 : 0))[0]![0];
        // The surface written most, the first by its code points of those written as often: one pass over the node's surfaces.
        let [shown, most] = ['', -1];
        for (const [s, n] of surfaces.get(id)!) if (n > most || (n === most && byCodePoints(s, shown) < 0)) [shown, most] = [s, n];
        const evidence: Evidence[] = [];
        for (const { m, page } of all) {
            const { window, from, to } = windowOf(page.text, m);
            const ordinals = ordinalsOf(page.passages, from, to);
            evidence.push({ window, digest: sha256(window), words: wordsOf(`${page.text.slice(from, m.start)} ${page.text.slice(m.end, to)}`),
                source: { document: m.document, version: page.version, write: page.write, ordinals }, page, from, to });
            read += 1;
            if (read % PACE_MENTIONS === 0) await pace();
        }
        views.set(id, { id, type, shown, evidence: await pacedSort(evidence, byText, pace), documents: new Set(all.map(({ m }) => m.document)),
            forms: [...surfaces.get(id)!.keys()], short: short.get(id) ?? new Set<number>() });
    }
    return views;
}

/**
 * The passages of `n` for its pair with `other`: one or two of its windows, as the head of this file says, each chosen in one pass over
 * them, so that a name of tens of thousands of mentions is read in time linear in them, never sorted at each pair; a unit of `units` a
 * window read.
 */
export function* passagesFor(n: NodeView, other: NodeView, units: Units = new Units()): Work<readonly Evidence[]> {
    const name = wordsOf(other.shown.toLowerCase());
    const windows = n.evidence;
    const [held, sizes]: [number[], number[]] = [[], []];
    for (const { words } of windows) {
        let count = 0;
        for (const w of name) if (words.has(w)) count += 1;
        held.push(count);
        sizes.push(words.size);
        if (units.spent(1)) yield;
    }
    // A window ranks first by the more of the name's words, then by the more words; a node's windows are in the order of their text
    // already, so that the earlier breaks the last tie: a later window takes the place of the one kept only where it ranks first.
    const ranksFirst = (i: number, j: number) => held[i]! > held[j]! || (held[i] === held[j] && sizes[i]! > sizes[j]!);
    let top = -1;
    for (let i = 0; i < windows.length; i++) {
        if (top < 0 || ranksFirst(i, top)) top = i;
        if (units.spent(1)) yield;
    }
    if (top < 0) return [];
    const first = windows[top]!;
    const kept = first.words;
    let second = -1;
    let gain = 0;
    for (let i = 0; i < windows.length; i++) {
        if (i === top) continue;
        if (units.spent(1)) yield;
        let added = 0;
        for (const w of windows[i]!.words) if (!kept.has(w)) added += 1;
        if (added > gain || (added === gain && second >= 0 && ranksFirst(i, second))) {
            second = i;
            gain = added;
        }
    }
    return second < 0 ? [first] : [first, windows[second]!];
}

/** Where the windows a pair's readings show were rebuilt from, `x`'s passages for the pair (`px`) then `y`'s: what its judgment stands on. */
export function pairSources(px: readonly Evidence[], py: readonly Evidence[]): readonly WindowSource[] {
    return [...px, ...py].map((e) => e.source);
}

/** A canonical's words as one, but where a space parts two digits: `1 12` and `11 2` are other numbers, not another writing of one. */
const asOneWord = (canonical: string): string => canonical.replace(/(?<!\p{N}) | (?!\p{N})/gu, '');

/** Whether a passage shows the name `id` beside its own: a mention of it stands, whole or in part, in the stretch the window reads. */
const shows = (e: Evidence, id: string): boolean => e.page.mentions.some((m) => m.id === id && m.start < e.to && m.end > e.from);

/** Whether two names, as the judge is shown them, are the same letters and numbers: with the title of a person's, which its canonical drops, and Mr is no Mrs. */
const sameLetters = (x: NodeView, y: NodeView): boolean => asOneWord(canonicalName(x.shown, 'LOCATION')) === asOneWord(canonicalName(y.shown, 'LOCATION'));

/** Where a name as it is shown is cut in words, by the letters before each cut, and whether white space alone cuts it there; none of a script that writes no space between words. */
function cutsOf(shown: string): ReadonlyMap<number, boolean> {
    const cuts = new Map<number, boolean>();
    let letters = 0;
    // Any other sign as a full stop, before a compatibility form of one opens with a space.
    const signed = shown.replace(/\p{Cf}/gu, '').replace(/[^\p{L}\p{N}\p{M}\s]/gu, '.');
    for (const [run] of joinedUnspaced(signed.normalize('NFKD').replace(/\p{M}/gu, '')).matchAll(/[\s.]+|[^\s.]+/gu)) {
        if (/^[\s.]/u.test(run)) cuts.set(letters, run.trim() === '');
        else letters += run.length;
    }
    return cuts;
}

/** Whether white space alone parts two names of the same letters: one writes it where the other writes nothing. */
function spacedApart(x: NodeView, y: NodeView): boolean {
    const [a, b] = [cutsOf(x.shown), cutsOf(y.shown)];
    return [[a, b], [b, a]].some(([own, other]) => [...own!].some(([at, space]) => space && !other!.has(at)));
}

/**
 * What the judge is told of two names besides their passages, `px` and `py`, by their canonicals: of two whose letters and numbers are the same,
 * and as they are shown too, that their writing alone parts them; of two organizations one of which is the other with words more at an end, which
 * words, and that a legal form alone says nothing of what they name. Of any other two, nothing: nor of two persons whom a space parts, since `Yun Seo`
 * and `Yunseo` may be two; nor where one passage shows both: a text that writes two names side by side lists two things, or says by itself that they
 * are one. It joins none: the judge reads the passages, and decides.
 */
export function toldOf(x: NodeView, px: readonly Evidence[], y: NodeView, py: readonly Evidence[], canonicals: ReadonlyMap<string, string>): string | null {
    const [a, b] = [canonicals.get(x.id), canonicals.get(y.id)];
    if (a === undefined || b === undefined) return null;
    const writing = asOneWord(a) === asOneWord(b) && sameLetters(x, y) && !(x.type === 'PERSON' && y.type === 'PERSON' && spacedApart(x, y));
    const [short, long] = a.length < b.length ? [a, b] : [b, a];
    const words = long.startsWith(`${short} `) ? long.slice(short.length + 1) : long.endsWith(` ${short}`) ? long.slice(0, -short.length - 1) : null;
    if (!writing && (words === null || x.type !== 'ORGANIZATION' || y.type !== 'ORGANIZATION')) return null;
    if (px.some((e) => shows(e, y.id)) || py.some((e) => shows(e, x.id))) return null;
    return writing ? 'The two names differ only in capitals, spaces, punctuation or accents, which alone do not make two entities.'
        : `The two names differ only in «${words}», which one of them leaves out. An article or a legal form alone does not make two entities; any other word may.`;
}

/** A pair's user text with `first` as name 1, each name with its passages for the pair, then what is told of the two. */
function userText(first: NodeView, mine: readonly Evidence[], second: NodeView, theirs: readonly Evidence[], told: string | null): string {
    const lines: string[] = [];
    for (const [k, n, passages] of [[1, first, mine], [2, second, theirs]] as const) {
        lines.push(`Name ${k}: ${n.shown}`);
        passages.forEach((e, j) => lines.push(`Passage ${k}${'ab'[j]}: ${e.window}`));
    }
    if (told !== null) lines.push(told);
    lines.push('Same entity? Answer A or B.');
    return lines.join('\n');
}

/**
 * The judge's two readings of a pair, `px` and `py` its names' passages for it and `told` what it is told of the two: its smaller id as name 1,
 * then the other way; the pair's score is the lower of the two.
 */
export function readings(x: NodeView, px: readonly Evidence[], y: NodeView, py: readonly Evidence[], told: string | null): readonly [string, string] {
    const [a, pa, b, pb] = x.id < y.id ? [x, px, y, py] : [y, py, x, px];
    return [userText(a, pa, b, pb, told), userText(b, pb, a, pa, told)];
}
