// The gates on the model's names: what it marks as a name and is no name, by its form alone. They read a span alone and run before the
// precedence, so that a span that will not mask never evicts one that would: a longer span that won its place, then fell on a gate, would
// take the shorter span it evicted with it, and the value under it would stand in clear. A detector's span passes none of them. They are
// asked in this order, and a span that fails one is dropped, so the order decides only which gate's count it adds to:
// - SUB-WORD: an edge of the span touches a letter or digit outside it where Unicode reads no word boundary (UAX #29) -- an offset cut
//   through a word ("co" in "contact"), never a word of a script written with no space ("明" before "来");
// - NO LETTER: a span with no letter in it is no name (a number the model read as an organization).
// Both read each code point as the fold reads it (pipeline/fold.ts, asFolded), as a name's canonical does after NFKC: a circled, full-width,
// outlined or parenthesized letter is a letter, a Kangxi radical too, "⒈" a digit and a full stop; a sign keeps its place as the fold keeps
// it (fold.ts, A SIGN KEEPS ITS PLACE). No list of words gates a span: the model reads each category in its context, with a threshold for each.

import { type Candidate, codePointAt, codePointBefore } from './candidate.ts';
import { asFolded, holdsAsFolded } from './fold.ts';

export type GateName = 'sub-word' | 'no-letter';

const WORD_CHAR = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
const MARK = /^\p{M}/u;

/**
 * The character a span that starts at `at` touches: the last of the code point before it as the fold reads it but marks, a combining mark read
 * with the code point it is written after, as NFKC composes them ("e" and a combining grave accent before the span touch the letter NFKC
 * composes of the two).
 */
function touchedBefore(text: string, at: number): string {
    let i = at;
    let point = codePointBefore(text, i);
    while (MARK.test(point) && i - point.length > 0) {
        i -= point.length;
        point = codePointBefore(text, i);
    }
    const read = [...asFolded(point)];
    let k = read.length - 1;
    while (k > 0 && MARK.test(read[k]!)) k--;
    return read[k] ?? '';
}

/** The character a span that ends at `at` touches: the first of the code point there as the fold reads it. */
const touchedAfter = (text: string, at: number): string => [...asFolded(codePointAt(text, at))][0] ?? '';

const WORDS = new Intl.Segmenter('und', { granularity: 'word' });

/** The last text's boundaries: every gate a text's spans are asked reads them once, whoever asks (spans.ts, windows.ts, derived.ts). */
let last: { readonly text: string; readonly at: ReadonlySet<number> } | undefined;

/**
 * Where a text's words begin and end, as Unicode segments them (UAX #29, the runtime's ICU), and where inside one a letter of a script with
 * case meets one of a script with none, the marks between them the first's (a name glued to Thai), as the model is sent them spaced
 * (ner/spaced.ts, wordsSpaced): read once a text.
 */
export function wordBoundaries(text: string): ReadonlySet<number> {
    if (last?.text === text) return last.at;
    const at = new Set<number>([text.length]);
    for (const { index } of WORDS.segment(text)) at.add(index);
    let cased: boolean | null = null;
    for (let i = 0; i < text.length;) {
        const point = String.fromCodePoint(text.codePointAt(i)!);
        if (/\p{L}/u.test(point)) {
            const hasCase = /[\p{Lu}\p{Ll}\p{Lt}]/u.test(point);
            if (cased !== null && hasCase !== cased) at.add(i);
            cased = hasCase;
        } else if (!/\p{M}/u.test(point)) cased = null;
        i += point.length;
    }
    last = { text, at };
    return at;
}

/** The gate a name span fails, or undefined when it passes them both. */
export function failedGate(text: string, span: { readonly start: number; readonly end: number }, boundaries: ReadonlySet<number> = wordBoundaries(text)): GateName | undefined {
    if ((span.start > 0 && !boundaries.has(span.start) && WORD_CHAR.test(touchedBefore(text, span.start)))
        || (span.end < text.length && !boundaries.has(span.end) && WORD_CHAR.test(touchedAfter(text, span.end)))) {
        return 'sub-word';
    }
    if (!holdsAsFolded(text.slice(span.start, span.end), LETTER)) return 'no-letter';
    return undefined;
}

/** The name spans that pass every gate, and how many each gate dropped. */
export function gateNames(text: string, spans: readonly Candidate[]): { readonly kept: Candidate[]; readonly dropped: Readonly<Record<GateName, number>> } {
    const dropped: Record<GateName, number> = { 'sub-word': 0, 'no-letter': 0 };
    const kept: Candidate[] = [];
    for (const span of spans) {
        const gate = span.source === 'detector' ? undefined : failedGate(text, span);
        if (gate === undefined) kept.push(span);
        else dropped[gate]++;
    }
    return { kept, dropped };
}
