// The URLs a text writes, and the words a URL writes a name in. A URL is a scheme or "www.", a host, then its path, query and fragment,
// whatever its host is: a public domain, which is the domain rule's span, one label of a network of one's own ("intranet"), an address, a
// port or a user with it, none at all ("file:///…"). In its user, in the host's own labels and past the host it may write a name in lower
// case joined by hyphens, slashes, underscores or dots ("/profiles/jane-doe", "JaneDoe.jpg", "?name=jane+doe"), which the model reading the
// URL reads as no name. A host's own labels are those before its public suffix (detectors/publicSuffix.ts), and every one of a host whose
// ending the list does not hold: nothing says that such a label is nobody's.
// THE VIEW: the URL with its separators read as spaces ("-", "_", ".", "/", "+", "=", "&", "?", "#", ":", "~", "%20"), one unit for one, a
// lower-case letter before a capital a word's edge too; the URL and its words read on the text's code points as the fold reads them (fold.ts,
// pointView), every offset read back to the text, so that a URL in full-width, circled or mathematical letters is its NFKC spelling's URL.
// THE STRETCHES a name is looked for in: a path's segment, a query's key or value, a fragment, the user, the host's own labels; never across
// "/", "?", "#", "&", "=", ":" or "@", nor into the scheme or a public suffix. THE COST of a host: the list is asked once a host, of its last labels
// alone (registrableSuffix), so that a host of any length is a URL, its work that of the labels a rule of the list matches.

import { asciiLabels, registrableSuffix } from '../detectors/publicSuffix.ts';
import { nfkcUnitView, pointView } from './fold.ts';

/** A letter, a mark or a number, as a code point is written or folded. */
const WORDLIKE = /[\p{L}\p{M}\p{N}]/u;
/**
 * A code point the URLs read as written though the fold writes it otherwise: one the fold writes with more than one character, a stop, a
 * part or a space among them ("⒜", "⁇", "‥", "½"); and a sign the fold writes as a letter or a digit beside a letter or a digit as
 * written ("quenfeld🄰veltra"), which parts the word there as the text writes it.
 */
const KEPT_IN_URL = (point: string, read: string, before: string, after: string): boolean =>
    ([...read].length > 1 && /[^\p{L}\p{M}\p{N}]/u.test(read)) || (!WORDLIKE.test(point) && WORDLIKE.test(read) && (WORDLIKE.test(before) || WORDLIKE.test(after)));

/**
 * The canonical of a writing inside a URL that takes an identity of its own (pipeline/mask.ts, pipeline/spans.ts): the writing after a space
 * and a slash, which no canonical begins with -- a name's holds no slash, a value's opens with no blank --, so that it meets no other identity:
 * a slash alone would meet a domain read as "/zoryn", a space alone a name opening with a mark (" brightvale"). Two writings, two identities.
 */
export const urlWritingCanonical = (writing: string): string => ` /${writing}`;

/** A URL a text writes: the run, its user, its host, and where the host's own labels end. */
export type Url = {
    readonly start: number;
    readonly end: number;
    /** Where what stands before the host starts, past the scheme: a user with its password; the host's start where there is none. */
    readonly userStart: number;
    readonly hostStart: number;
    readonly hostEnd: number;
    /** The end of the host's own labels: the dot before its public suffix, or the host's end where the list holds none for it. */
    readonly ownEnd: number;
};

/** A word of a URL, where it stands in the text, and the stretch of the URL it belongs to. */
export type UrlWord = { readonly start: number; readonly end: number; readonly word: string; readonly stretch: number };

/** An IPv6 address in its brackets, its zone with it. */
const ADDRESS = String.raw`\[[0-9A-Fa-f.]*:[0-9A-Fa-f.]*:[0-9A-Fa-f:.]*(?:%[\w.~%-]*)?\]`;
/**
 * A scheme and its slashes, or "www." in any case ("WWW.EXAMPLE.ORG/…"), then the run of the URL, up to a space, a quote or a bracket: but for
 * those of an address after a scheme or its user, its host's or that of a URL it writes ("https://intranet/go?to=https://[2001:db8::7]/a").
 */
const URL_RUN = new RegExp(String.raw`(?:(?<![A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]{0,15}:\/\/(?:${ADDRESS})?|(?<![A-Za-z0-9.-])[Ww][Ww][Ww]\.)`
    + String.raw`[^\s<>"'()[\]{}](?:[^\s<>"'()[\]{}]|(?<=:\/\/(?:[^\s<>"'()[\]{}/?#]*@)?)${ADDRESS})*`, 'gu');
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]{0,15}:\/\//u;
const SEPARATOR = /%20|[-_./+=&?#:~]/giu;
/** What parts a URL's pieces: a name is never looked for across one. */
const PARTS = new Set(['/', '?', '#', '&', '=', ':', '@']);
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const LOWER = /^\p{Ll}/u;
const UPPER = /^\p{Lu}/u;

/** An IPv6 address in its brackets, or a host up to its port, path, query or fragment, a sentence's mark after it left out. */
const HOST = /^\[[^\]]*\]|^(?:[^/?#:]*[\p{L}\p{M}\p{N}])?/u;

/** Where a run's user and host stand: past its scheme, the user up to the last "@" before its path, the host from there. */
function hostOf(run: string): { readonly from: number; readonly at: number; readonly host: string } {
    const from = SCHEME.exec(run)?.[0].length ?? 0;
    const rest = run.slice(from);
    const at = from + rest.slice(0, rest.search(/[/?#]|$/u)).lastIndexOf('@') + 1;
    return { from, at, host: HOST.exec(run.slice(at))![0] };
}

/** What every URL holds: a scheme's slashes or "www.", in any case. */
const URL_MARK = /:\/\/|[Ww][Ww][Ww]\./u;

/** The URLs a text writes, in order, read as THE VIEW reads them: a text none of whose views writes a scheme's slashes or "www." writes none. */
export function urlsOf(written: string): Url[] {
    // Read on the fold's view and on the text one unit for one, which keeps a circled number, a styled digit or a ligature as written: a URL
    // either finds is one, of two that overlap the first, the longer at one start, so that a sign glued before a scheme never hides a URL. Then
    // on the fold of every code point, a URL where neither finds one: a digit with a full stop inside a host ("quenpor⒈t.example.com").
    const view = pointView(written, KEPT_IN_URL);
    const two = firstOf([...runsOf(view === null ? written : view.text, view), ...(view === null ? [] : runsOf(nfkcUnitView(written), null))]);
    const every = pointView(written);
    if (every === null || every.text === view?.text) return two;
    const more = runsOf(every.text, every).filter((url) => !overlapsOne(two, url));
    return more.length === 0 ? two : firstOf([...two, ...more]);
}

/** Whether a URL overlaps one of URLs that overlap none another, in order: the first that ends past its start, found by halves. */
function overlapsOne(urls: readonly Url[], url: Url): boolean {
    let lo = 0;
    let hi = urls.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (urls[mid]!.end <= url.start) lo = mid + 1;
        else hi = mid;
    }
    return lo < urls.length && urls[lo]!.start < url.end;
}

/** Of URLs that overlap, the first, the longer at one start. */
function firstOf(found: Url[]): Url[] {
    found.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    const out: Url[] = [];
    for (const url of found) if (out.length === 0 || url.start >= out[out.length - 1]!.end) out.push(url);
    return out;
}

/** The URLs one view of a text writes, on the text's offsets through its map (none: one unit for one). */
function runsOf(text: string, view: ReturnType<typeof pointView>): Url[] {
    if (!URL_MARK.test(text)) return [];
    const startOf = (at: number) => (view === null ? at : view.start[at]!);
    const endOf = (at: number) => (view === null ? at : view.end[at]!);
    const out: Url[] = [];
    for (const m of text.matchAll(URL_RUN)) {
        const run = m[0];
        const { from, at, host } = hostOf(run);
        const labels = asciiLabels(host);
        const suffix = labels === undefined ? undefined : registrableSuffix(labels);
        const hostStart = m.index + at;
        const hostEnd = host === '' ? startOf(hostStart) : endOf(hostStart + host.length);
        // The dot before the public suffix, by its place among the host's; a host with none is its own to its end.
        const ownEnd = suffix === undefined ? hostEnd : startOf(hostStart + [...host.matchAll(/\./gu)][labels!.length - suffix.suffixLabels - 1]!.index);
        out.push({ start: startOf(m.index), end: endOf(m.index + run.length), userStart: startOf(m.index + from), hostStart: startOf(hostStart), hostEnd, ownEnd });
    }
    return out;
}

/** A URL's text as the view reads it: its separators as spaces, one unit for one. */
export function urlView(url: string): string {
    return url.replace(SEPARATOR, (s) => ' '.repeat(s.length));
}

/**
 * The words of a URL's user, its host's own labels, path, query and fragment, each with the stretch it belongs to: the view's runs of
 * letters, marks and digits, cut again where a lower-case letter meets a capital.
 */
export function urlWords(text: string, url: Url): UrlWord[] {
    const words: UrlWord[] = [];
    let stretch = 0;
    const pieces: Array<readonly [number, number]> = [[url.userStart, url.hostStart], [url.hostStart, url.ownEnd], [url.hostEnd, url.end]];
    for (const [from, to] of pieces) {
        if (to <= from) continue;
        stretch++;
        const written = text.slice(from, to);
        const folded = pointView(written, KEPT_IN_URL);
        const read = folded === null ? written : folded.text;
        const startOf = (at: number) => from + (folded === null ? at : folded.start[at]!);
        const endOf = (at: number) => from + (folded === null ? at : folded.end[at]!);
        const view = urlView(read);
        let last = 0;
        for (const m of view.matchAll(WORD)) {
            const between = read.slice(last, m.index);
            if ([...between].some((c) => PARTS.has(c))) stretch++;
            last = m.index + m[0].length;
            const w = m[0];
            // By code points: a capital outside the BMP that NFKC keeps is a capital.
            let cut = 0;
            let before = '';
            for (let k = 0; k < w.length;) {
                const point = String.fromCodePoint(w.codePointAt(k)!);
                if (LOWER.test(before) && UPPER.test(point)) {
                    words.push({ start: startOf(m.index + cut), end: endOf(m.index + k), word: w.slice(cut, k), stretch });
                    cut = k;
                }
                before = point;
                k += point.length;
            }
            words.push({ start: startOf(m.index + cut), end: endOf(m.index + w.length), word: w.slice(cut), stretch });
        }
    }
    return words;
}
