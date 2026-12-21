// A page's tags as the product stores them, placed on the page's clear text: the passages hold its masked text cut at white space
// alone, in order, a tag never cut, and the write's dictionary holds the surface that stood at each occurrence of each tag, so every
// tag is placed where it stood and nothing is guessed, with the coreference's mark and the type its reading detected there, as the
// occurrence keeps them. A card or a redaction keeps no surface: its stretch may be any after which the rest of the page still stands
// as read, the shortest is written, so long as no tag of an identity could then stand elsewhere. Nor does a form or a value its write
// holds past its family's cap, too_long: its tag is placed so, and marked, so that the page is read and the tag counted apart. A page
// where a tag of an identity could stand in two places, or whose read does not rebuild its clear text, is unaligned, never measured,
// and counted by its reason; a question's masked text is placed the same way on the question, its tags with neither. Every placing the
// page allows is found, none is chosen.

import { REDACTED, escapeAt, tagAt } from '../../packages/gbtag/src/index.ts';
import type { NameType } from '../../services/masker/src/entities.ts';

/**
 * A tag placed on the clear text: its UTF-16 offsets, end exclusive, the tag as the read wrote it, the coreference's mark (null: none kept),
 * the type its reading detected there (null: none kept, or a tag of another class than a name's), and `pastCap`, present only where its
 * write holds its form or value past its family's cap, so that a placing with none holds no member more.
 */
export type Placed = { readonly start: number; readonly end: number; readonly tag: string; readonly linked: boolean | null; readonly detected: NameType | null; readonly pastCap?: true };

/** The surfaces of a write: each Tier 1 or 2 identity's forms, its occurrences in order, the Tier 3 values; cards and redactions none. */
export type Surfaces = {
    readonly forms: ReadonlyArray<{ readonly id: string; readonly form: string | null }>;
    readonly occurrences?: ReadonlyArray<{ readonly id: string; readonly place: number; readonly linked?: boolean; readonly detected?: NameType | null }>;
    readonly tier3: ReadonlyArray<{ readonly type: string; readonly counter: number; readonly value: string | null }>;
    readonly namespace: string;
};

export type Placement = { readonly placed: Placed[] } | { readonly unaligned: string };

/**
 * A literal character, or a tag: what may have stood there, its mark and type, whether it carries an identity, what a card's stretch ends
 * with, and whether its write holds its surface past its family's cap.
 */
type Token = { readonly ch: string }
    | { readonly tag: string; readonly surfaces: readonly string[] | null; readonly linked: boolean | null; readonly detected: NameType | null; readonly identity: boolean; readonly last?: string; readonly pastCap?: true };

const WHITE = /\s/u;

/**
 * The read's tokens, its texts in order: a literal character unescaped, or a tag with the surfaces that may have stood there -- the one
 * its occurrence names, every form of its identity where the write keeps no occurrences (a question's), none for a card or a redaction.
 */
function tokensOf(texts: readonly string[], s: Surfaces): Token[] | string {
    const formsOf = new Map<string, Array<string | null>>();
    for (const f of s.forms) formsOf.set(f.id, [...(formsOf.get(f.id) ?? []), f.form]);
    const placesOf = new Map<string, Array<{ readonly place: number; readonly linked?: boolean; readonly detected?: NameType | null }>>();
    for (const o of s.occurrences ?? []) placesOf.set(o.id, [...(placesOf.get(o.id) ?? []), o]);
    const seen = new Map<string, number>();
    const out: Token[] = [];
    for (const text of texts) {
        for (let i = 0; i < text.length;) {
            const escape = escapeAt(text, i);
            if (escape !== null) { for (const ch of escape.clear) out.push({ ch }); i += escape.length; continue; }
            const t = text[i] === '[' ? tagAt(text, i) : null;
            if (t === null) {
                if (text.startsWith(REDACTED, i)) { out.push({ tag: REDACTED, surfaces: null, linked: null, detected: null, identity: false }); i += REDACTED.length; continue; }
                out.push({ ch: text[i]! });
                i += 1;
                continue;
            }
            const tag = text.slice(i, t.end);
            if (t.kind === 'tier12') {
                const forms = formsOf.get(t.id) ?? [];
                const k = seen.get(t.id) ?? 0;
                seen.set(t.id, k + 1);
                if (s.occurrences === undefined) out.push({ tag, surfaces: forms.filter((f): f is string => f !== null), linked: null, detected: null, identity: true });
                else {
                    const o = placesOf.get(t.id)?.[k];
                    const form = o === undefined ? undefined : forms[o.place];
                    if (form === undefined) return 'an occurrence the dictionary does not hold';
                    out.push({ tag, surfaces: form === null ? null : [form], linked: o!.linked === true, detected: o!.detected ?? null, identity: true, ...(form === null ? { pastCap: true } : {}) });
                }
            } else if (t.kind === 'tier3') {
                const v = t.namespace === s.namespace ? s.tier3.find((x) => x.type === t.type && x.counter === t.counter) : undefined;
                if (v === undefined) return 'a value the dictionary does not hold';
                out.push({ tag, surfaces: v.value === null ? null : [v.value], linked: null, detected: null, identity: false, ...(v.value === null ? { pastCap: true } : {}) });
            } else out.push({ tag, surfaces: null, linked: null, detected: null, identity: false, ...(t.kind === 'card' ? { last: t.last4 } : {}) });
            i = t.end;
        }
    }
    if (s.occurrences !== undefined) {
        for (const [id, places] of placesOf) if ((seen.get(id) ?? 0) !== places.length) return 'occurrences the read does not show';
    }
    return out;
}

/** Why a page or a question is unaligned when a tag of an identity could stand in two places, the rest of it still standing as read. */
export const AMBIGUOUS = 'a tag of an identity that could stand in more than one place';
/** The same where a tag held past its family's cap is among the steps that move with it: lost for a surface no write holds, counted apart. */
export const PAST_CAP_AMBIGUOUS = 'a tag of an identity held past its family\'s cap that could stand in more than one place';

/**
 * The tokens placed on the clear text, white space aside on both sides: each literal character on its own, each surface where it stands
 * whole, a tag without one on any stretch that lets the rest stand. Each token's stretch, null for white space; or why none is written.
 */
function placeTokens(clear: string, tokens: readonly Token[]): Array<[number, number] | null> | string {
    const n = clear.length;
    const next = new Int32Array(n + 1);
    next[n] = n;
    for (let c = n - 1; c >= 0; c--) next[c] = WHITE.test(clear[c]!) ? next[c + 1]! : c;
    const steps = tokens.flatMap((t, i) => ('ch' in t && WHITE.test(t.ch) ? [] : [i]));
    const open = (t: Token): boolean => !('ch' in t) && t.surfaces === null;
    // A tag without a surface takes a stretch of one unit at least; a card's ends with the four digits its tag carries.
    const least = (t: Token): number => ('ch' in t ? 1 : t.last?.length ?? 1);
    const ends = (t: Token, e: number): boolean => 'ch' in t || t.last === undefined || clear.startsWith(t.last, e - t.last.length);
    // The stretches a token with a surface, or a character, can take when the text before it ends at c.
    const stretches = (t: Token, c: number): Array<[number, number]> => {
        const start = next[c]!;
        if ('ch' in t) return clear[start] === t.ch ? [[start, start + 1]] : [];
        if (t.surfaces!.length === 1) {
            const surface = t.surfaces![0]!;
            const begin = clear.startsWith(surface, start) ? start : clear.startsWith(surface, c) ? c : -1;
            return begin < 0 || surface.length === 0 ? [] : [[begin, begin + surface.length]];
        }
        return t.surfaces!.filter((f) => f.length > 0 && clear.startsWith(f, start)).map((f) => [start, start + f.length]);
    };
    // Where the text before each step can end, read from the page's start: a tag without a surface ends anywhere past its start.
    const reached: number[][] = [[0]];
    for (const [k, i] of steps.entries()) {
        const t = tokens[i]!;
        let after: number[];
        if (open(t)) {
            let first = n;
            for (const c of reached[k]!) first = Math.min(first, next[c]!);
            after = [];
            for (let e = first + least(t); e <= n; e++) if (ends(t, e)) after.push(e);
        } else {
            after = reached[k]!.flatMap((c) => stretches(t, c).map(([, e]) => e)).sort((a, b) => a - b);
            after = after.filter((e, j) => j === 0 || e !== after[j - 1]);
        }
        reached.push(after);
    }
    // Of those, the ends from which the rest of the page still stands as read: the ends on some placing of the whole page.
    const standing: Array<Set<number>> = steps.map(() => new Set());
    standing.push(new Set(reached[steps.length]!.filter((c) => next[c] === n)));
    for (let k = steps.length - 1; k >= 0; k--) {
        const t = tokens[steps[k]!]!;
        const after = standing[k + 1]!;
        let most = -1;
        for (const e of after) most = Math.max(most, e);
        for (const c of reached[k]!) if (open(t) ? most >= next[c]! + least(t) : stretches(t, c).some(([, e]) => after.has(e))) standing[k]!.add(c);
    }
    if (!standing[0]!.has(0)) return 'the read does not rebuild the clear text';
    // Each end with the white space before it set aside, once: where a stretch that ends there stops.
    const back = new Int32Array(n + 1);
    for (let e = 1; e <= n; e++) back[e] = WHITE.test(clear[e - 1]!) ? back[e - 1]! : e;
    // Why step k could stand in two places: by its own reason where a tag held past its cap is among the steps that move with it, those
    // between the nearest borders on either side that stand in one place alone, white space aside.
    const fixed = (j: number): boolean => new Set([...standing[j]!].map((c) => next[c]!)).size === 1;
    const ambiguous = (k: number): string => {
        let lo = k;
        while (!fixed(lo)) lo--;
        let hi = k + 1;
        while (!fixed(hi)) hi++;
        return steps.slice(lo, hi).some((i) => { const u = tokens[i]!; return !('ch' in u) && u.pastCap === true; }) ? PAST_CAP_AMBIGUOUS : AMBIGUOUS;
    };
    for (const [k, i] of steps.entries()) {
        const t = tokens[i]!;
        if ('ch' in t || !t.identity) continue;
        const after = standing[k + 1]!;
        const seen = new Set<string>();
        if (open(t)) {
            // A name held past its cap stands from any start the text before it leaves to any end the rest stands from, white space aside.
            for (const s of new Set([...standing[k]!].map((c) => next[c]!))) {
                for (const e of after) {
                    if (e >= s + least(t)) seen.add(`${s}:${Math.max(back[e]!, s + least(t))}`);
                    if (seen.size > 1) return ambiguous(k);
                }
            }
        } else {
            for (const c of standing[k]!) {
                for (const [s, e] of stretches(t, c)) if (after.has(e)) seen.add(`${s}:${e}`);
                if (seen.size > 1) return ambiguous(k);
            }
        }
    }
    // The placing written: each step's first stretch on which the rest stands, a tag without a surface on its shortest.
    const at: Array<[number, number] | null> = tokens.map(() => null);
    let c = 0;
    for (const [k, i] of steps.entries()) {
        const t = tokens[i]!;
        const after = standing[k + 1]!;
        let x: [number, number] | undefined;
        if (open(t)) {
            for (let e = next[c]! + least(t); e <= n && x === undefined; e++) if (after.has(e)) x = [next[c]!, e];
        } else x = stretches(t, c).find(([, e]) => after.has(e));
        at[i] = x!;
        c = x![1];
    }
    return at;
}

/** A page's tags on its clear text, from its stored passages in order and its write's surfaces. */
export function placePage(clear: string, passages: readonly string[], surfaces: Surfaces): Placement {
    const tokens = tokensOf(passages, surfaces);
    if (typeof tokens === 'string') return { unaligned: tokens };
    const at = placeTokens(clear, tokens);
    if (typeof at === 'string') return { unaligned: at };
    const placed: Placed[] = [];
    for (const [i, token] of tokens.entries()) {
        const x = at[i];
        if (x !== null && x !== undefined && !('ch' in token)) {
            placed.push({ start: x[0], end: x[1], tag: token.tag, linked: token.linked, detected: token.detected, ...(token.pastCap === true ? { pastCap: true } : {}) });
        }
    }
    return { placed };
}

/** A question's tags on its clear text, from its masked text and the forms its continuation holds. */
export function placeQuestion(clear: string, masked: string, surfaces: Omit<Surfaces, 'occurrences'>): Placement {
    return placePage(clear, [masked], { forms: surfaces.forms, tier3: surfaces.tier3, namespace: surfaces.namespace });
}

/** What a page read adds to its run's counts: the page, and apart, where it holds any, its tags placed past their family's cap. */
export function readCounts(placed: readonly Placed[]): Record<string, number> {
    const pastCap = placed.filter((x) => x.pastCap === true).length;
    return { 'pages read': 1, ...(pastCap > 0 ? { 'tags placed past their family\'s cap': pastCap } : {}) };
}
