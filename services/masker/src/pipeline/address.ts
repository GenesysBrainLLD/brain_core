// The address is a container of its parts: no category of its own, its street, postcode, town, region and country each one. Masked whole,
// as one tag, while the profile masks every part; else each part by its own category, and the letters no part explains masked while the
// profile masks any part, so that switching a part off releases that part and nothing beside it. AN ADDRESS is a run of the parts the
// readings give, each beside the next or over it, parted by blanks, commas or a code of two or three capitals on the line of the parts it
// joins ("Washington, DC 20535"); it holds the model's address, or a street, a postcode or a known rest with another part beside it, and
// ends before a part whose category it holds already ("12 High St, Leeds, York": the street and Leeds). A part a longer name of another
// kind holds across its edge, or reads over its whole stretch more surely, is that name's and joins no address. WHAT THE MODEL READS ONLY
// INSIDE AN ADDRESS WHOLE -- its rest no part explains, holding a digit, as a postcode read only so -- is a part wherever else it stands
// beside a part, masked with it; beside no part it is left as it is: a postcode's digits alone are any number's.

import { ADDRESS_PARTS, masks, type Profile, type Reading } from '../categories.ts';
import { codePointAt, codePointBefore } from './candidate.ts';
import { Dictionary, type Edges, marked } from './dictionary.ts';
import { asFolded, foldText, pointView, unfolded } from './fold.ts';
import type { Occupancy } from './occupancy.ts';

/** A reading of an address's part, or of an address whole, or a known rest of one; on the text's offsets. */
export type Part = { readonly start: number; readonly end: number; readonly category: Reading; readonly rest?: boolean; readonly score?: number };

/** Between two parts of one address: separators, or a capitals' code between them on their line (blanks, tabs and commas, no break). */
const ADDRESS_GAP = /^[\s,]{0,12}$|^[\p{Zs}\t,]{1,6}(?:\p{Lu}{2,3}|(?:\p{Lu}\.){2,3})\.?[\p{Zs}\t,]{1,6}$/u;
/** The most UTF-16 units a gap ADDRESS_GAP can read holds: 19 code points, each two units at most, none read shorter than one unit. */
const GAP_MOST = 38;
/**
 * Whether the text between two parts is an address's gap, as written or with each code point as the fold reads it: a full-width comma is a
 * comma, and a capitals' code is one whether the fold writes a ligature of capitals as one or as two.
 */
function addressGap(text: string, from: number, to: number): boolean {
    if (to - from > GAP_MOST) return false;
    const gap = text.slice(from, to);
    return ADDRESS_GAP.test(gap) || ADDRESS_GAP.test(pointView(gap)?.text ?? gap);
}
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const DIGIT = /\p{Nd}/u;
/** A rest's first word: a rest opens on a letter or digit (restOf trims it so). */
const WORD_AT_START = /^[\p{L}\p{M}\p{N}]+/u;

export type Address = {
    readonly start: number;
    readonly end: number;
    /** The parts it holds, indices into the parts given. */
    readonly members: readonly number[];
};

/**
 * The addresses the parts make, by start: runs of parts beside or over one another, each holding what makes it an address. `names` are the
 * readings of a name of another kind: a part one of them holds, longer than it, joins a run only where that name lies inside the run; a part
 * one of them reads over its whole stretch more surely joins none. A part with no score -- a rule's, a known rest -- is sure.
 */
export function addressesOf(text: string, parts: readonly Part[], names: readonly { readonly start: number; readonly end: number; readonly score?: number }[] = []): Address[] {
    const byStart = [...names].sort((a, b) => a.start - b.start);
    const holder = (p: Part) => {
        let lo = 0;
        let hi = byStart.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (byStart[mid]!.start <= p.start) lo = mid + 1;
            else hi = mid;
        }
        let best: { readonly start: number; readonly end: number } | undefined;
        for (let i = lo - 1; i >= 0 && i >= lo - 64; i--) {
            const n = byStart[i]!;
            if (n.end >= p.end && n.end - n.start > p.end - p.start && (best === undefined || n.end > best.end)) best = n;
        }
        return best;
    };
    // Whether a name of another kind reads the part's whole stretch, or more, more surely than the part is read: the stretch is the name's.
    const surer = (p: Part) => {
        if (p.category === 'address' || p.rest === true || p.score === undefined) return false;
        let lo = 0;
        let hi = byStart.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (byStart[mid]!.start <= p.start) lo = mid + 1;
            else hi = mid;
        }
        for (let i = lo - 1; i >= 0 && i >= lo - 64; i--) {
            const n = byStart[i]!;
            if (n.end >= p.end && n.score !== undefined && n.score > p.score) return true;
        }
        return false;
    };
    const order = parts.map((_, i) => i).filter((i) => !surer(parts[i]!)).sort((a, b) => parts[a]!.start - parts[b]!.start || parts[b]!.end - parts[a]!.end);
    const out: Address[] = [];
    let run: { start: number; end: number; members: number[]; held: Set<Reading> } | null = null;
    const close = () => {
        if (run === null) return;
        const kinds = run.members.map((i) => parts[i]!);
        // The model's address read whole makes an address of itself; a known rest is no reading of it, and alone is no address.
        const whole = kinds.some((p) => p.category === 'address' && p.rest !== true);
        const seed = kinds.some((p) => p.category === 'street' || p.category === 'postcode' || p.rest === true);
        if (whole || (seed && run.members.length >= 2)) out.push({ start: run.start, end: run.end, members: run.members });
        run = null;
    };
    for (const i of order) {
        const p = parts[i]!;
        // A part a longer name of another kind holds is that name's, where the name reaches past the address: it starts none, joins none.
        const name = p.category === 'address' ? undefined : holder(p);
        if (run !== null) {
            const over = p.start < run.end;
            const theirs = name !== undefined && (name.start < run.start || name.end > Math.max(run.end, p.end));
            const beside = !over && !theirs && addressGap(text, run.end, p.start) && (p.category === 'address' || !run.held.has(p.category));
            if (over || beside) {
                run.members.push(i);
                run.end = Math.max(run.end, p.end);
                run.held.add(p.category);
                continue;
            }
            close();
        }
        run = name !== undefined && (name.end > p.end || name.start < p.start) ? null : { start: p.start, end: p.end, members: [i], held: new Set([p.category]) };
    }
    close();
    return out;
}

/** The pieces of [start, end) no part covers, trimmed to a letter or digit at both edges, each code point as the fold reads it. */
export function restOf(text: string, span: { readonly start: number; readonly end: number }, covering: readonly { readonly start: number; readonly end: number }[]): Array<{ start: number; end: number }> {
    const over = covering.filter((c) => c.start < span.end && span.start < c.end).sort((a, b) => a.start - b.start);
    const raw: Array<{ start: number; end: number }> = [];
    let at = span.start;
    for (const c of over) {
        if (c.start > at) raw.push({ start: at, end: c.start });
        at = Math.max(at, c.end);
    }
    if (at < span.end) raw.push({ start: at, end: span.end });
    // By code points: a letter outside the BMP at an edge is two units, neither of them a letter alone.
    return raw.map(({ start, end }) => {
        while (start < end && !LETTER_OR_DIGIT.test(asFolded(codePointAt(text, start)))) start += Math.max(1, codePointAt(text, start).length);
        while (end > start && !LETTER_OR_DIGIT.test(asFolded(codePointBefore(text, end)))) end -= Math.max(1, codePointBefore(text, end).length);
        return { start, end };
    }).filter((p) => p.end > p.start);
}

/**
 * Where a rest may stand: after no letter, mark or digit, which a word holds, and before no letter or digit -- a mark after a rest is its
 * own, as the words read it.
 */
const REST_EDGES: Edges = Object.freeze({ startsAfterNo: /[\p{L}\p{M}\p{N}]/u, endsBeforeNo: /[\p{L}\p{N}]/u });
/**
 * Of the rests that end at one place, one inside another, the longest two: what an address asks of its members is where they stand,
 * which the longest says, and whether there are two (addressesOf, close), which the second says; a third adds neither.
 */
const RESTS_AT_A_PLACE = 2;

/**
 * The rests of the model's addresses read whole -- what no other part inside one explains, holding a digit -- at their other occurrences,
 * each a whole word or run of them as written there, for the addresses to take beside a part, never over one, nor over a contract's word
 * (`words`, spans.ts): read in one pass over the text, every rest at once (pipeline/dictionary.ts), so that it costs the text's length and
 * the rests', whatever they share.
 */
export function knownRests(text: string, parts: readonly Part[], words?: Occupancy): Part[] {
    const others = parts.filter((p) => p.category !== 'address').sort((a, b) => a.start - b.start || a.end - b.end);
    const firstAtOrAfter = (at: number): number => {
        let lo = 0;
        let hi = others.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (others[mid]!.start < at) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };
    // Each rest and the text as the fold writes them, the case kept (pipeline/fold.ts): a rest written again in full-width or circled letters
    // and digits is the rest, found where its folded writing stands and mapped back to the text.
    const surfaces = new Set<string>();
    for (const whole of parts) {
        if (whole.category !== 'address' || whole.rest === true) continue;
        const inside: Part[] = [];
        for (let i = firstAtOrAfter(whole.start); i < others.length && others[i]!.start < whole.end; i++) {
            if (others[i]!.end <= whole.end) inside.push(others[i]!);
        }
        for (const piece of restOf(text, whole, inside)) {
            const surface = foldText(text.slice(piece.start, piece.end), false).text;
            if (DIGIT.test(surface) && WORD_AT_START.test(surface)) surfaces.add(surface);
        }
    }
    const out: Part[] = [];
    if (surfaces.size === 0) return out;
    const view = foldText(text, false);
    // A rest is no part where a part stands: the parts' stretches are blocked, and no rest is found over one.
    const blocked = new Uint8Array(view.text.length);
    for (const p of others) blocked.fill(1, view.folded[p.start]!, view.folded[p.end]!);
    let place = -1;
    let here = 0;
    new Dictionary([...surfaces], REST_EDGES).find(marked(view.text, REST_EDGES), 0, view.text.length, (start, end) => {
        if (end !== place) {
            place = end;
            here = 0;
        }
        out.push({ ...unfolded(view, start, end), category: 'address', rest: true });
        return ++here < RESTS_AT_A_PLACE;
    }, blocked);
    return out.filter((p) => words?.overlaps(p) !== true).sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Whether the profile masks every part of an address: then each is masked whole, as one tag. */
export const wholeUnder = (profile: Profile): boolean => [...ADDRESS_PARTS].every((c) => masks(profile, c));

/** Whether the profile masks any part of an address: then what no part explains stays masked. */
export const restUnder = (profile: Profile): boolean => [...ADDRESS_PARTS].some((c) => masks(profile, c));
