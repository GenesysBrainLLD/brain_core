// The reversible escape of the tag schema gbtag/1 and the decoding of a masked text. The masked text is read
// by expressions that find tags, so a literal a user wrote in the shape of a tag must never be one of them.
// THE ESCAPE, one pass over every clear text before any masking: the escape character ⟦ (U+27E6) becomes ⟦⟦, and the bracket of a tag
// form its escape; nothing else changes. A tag form is a bracket, then a capital, then capitals or digits, then `_`, read on a view of
// what follows the bracket -- NFKC, upper case, the default ignorable code points and the combining marks left out --, so that no literal
// a model normalises as it copies comes back a strict tag. Each of the six brackets a model copies as `[` has an escape of its own -- ⟦
// for `[`, ⟦ and a mark of punctuation, which joins no word, for the others --, so that the decoding gives each back as it was written.
// THE DECODING, one pass from the left: ⟦⟦ is ⟦, ⟦ and a code that code's bracket, ⟦ alone `[`, a strict tag its value, the rest itself;
// a value put in is never read again. Every table the view reads is Unicode 17.0's (unicode.ts), whatever a later runtime knows.

import { tagAt, type ParsedTag, type Span } from './grammar.ts';
import { ignoredUnassigned, readsAsNoncharacter } from './unicode.ts';

/** The escape character: MATHEMATICAL LEFT WHITE SQUARE BRACKET. */
export const ESCAPE = String.fromCodePoint(0x27e6);

/**
 * The brackets a tag form may open with, each with its escape: `[` one ⟦; FULLWIDTH LEFT SQUARE BRACKET, LEFT TORTOISE SHELL BRACKET,
 * the vertical form of `[`, the small and the vertical forms of the tortoise shell, ⟦ and a code each. A reader gets this frozen list;
 * the map the escape reads at every write is its own, held by no caller: exported, a Map is any caller's to change for every later write.
 */
export const BRACKET_ESCAPE_PAIRS: ReadonlyArray<readonly [string, string]> = Object.freeze([
    Object.freeze(['[', ESCAPE] as const),
    Object.freeze([String.fromCodePoint(0xff3b), `${ESCAPE}!`] as const),
    Object.freeze([String.fromCodePoint(0x3014), `${ESCAPE}^`] as const),
    Object.freeze([String.fromCodePoint(0xfe47), `${ESCAPE}~`] as const),
    Object.freeze([String.fromCodePoint(0xfe5d), `${ESCAPE}=`] as const),
    Object.freeze([String.fromCodePoint(0xfe39), `${ESCAPE}?`] as const),
]);
const BRACKET_ESCAPES: ReadonlyMap<string, string> = new Map(BRACKET_ESCAPE_PAIRS);

/** The bracket each code stands for, after a ⟦. */
const CODED: ReadonlyMap<string, string> = new Map([...BRACKET_ESCAPES].filter(([, e]) => e.length === 2).map(([b, e]) => [e[1], b]));

/**
 * The escape that begins at `at` of an escaped text, read as the decoding reads it, or null: ⟦⟦, two units for a ⟦; ⟦
 * and a code, two units for that bracket; ⟦ alone, one unit for `[`. The pipeline reads its borders with it.
 */
export function escapeAt(escaped: string, at: number): { readonly length: 1 | 2; readonly clear: string } | null {
    if (escaped[at] !== ESCAPE) return null;
    const next = escaped[at + 1];
    if (next === ESCAPE) return { length: 2, clear: ESCAPE };
    const bracket = next === undefined ? undefined : CODED.get(next);
    return bracket === undefined ? { length: 1, clear: '[' } : { length: 2, clear: bracket };
}

/** What the normalised view leaves out: the default ignorable code points, invisible, and the combining marks. */
const LEFT_OUT = /^[\p{Default_Ignorable_Code_Point}\p{M}]$/u;

/**
 * Whether a tag form begins at `from`, the character after a bracket: a capital, then capitals or digits, then `_`, on
 * the normalised view of the characters (NFKC, upper case, without what LEFT_OUT names). It reads only as far as the
 * form holds, so a text is read once however many brackets it has.
 */
function tagFormFrom(text: string, from: number): boolean {
    let first = true;
    for (let i = from; i < text.length;) {
        const cp = text.codePointAt(i) as number;
        const ch = String.fromCodePoint(cp);
        i += ch.length;
        if (readsAsNoncharacter(cp)) {
            if (ignoredUnassigned(cp)) continue;
            return false;
        }
        if (LEFT_OUT.test(ch)) continue;
        for (const c of ch.normalize('NFKC').toUpperCase()) {
            if (LEFT_OUT.test(c)) continue;
            if (first) {
                if (!/^[A-Z]$/u.test(c)) return false;
                first = false;
            } else if (c === '_') {
                return true;
            } else if (!/^[A-Z0-9]$/u.test(c)) {
                return false;
            }
        }
    }
    return false;
}

/** What may end a tag form a model wrote: a closing bracket, whose NFKC is `]` or the tortoise shell's `〕`. */
const CLOSERS: ReadonlySet<string> = new Set([']', String.fromCodePoint(0x3015)]);

/**
 * Where the tag form that begins at a bracket ends, or -1. A tag copied with a digit too few or too many, in capitals, as a bare counter,
 * with a suffix or another bracket is one stretch, which a derived text's masking writes REDACTED whole; a run broken before a closing
 * bracket is one up to the break only with twelve hexadecimal digits or more (idLike), else text: a name's word can follow a type's `_`.
 */
export function tagFormEnd(text: string, at: number): number {
    if (!BRACKET_ESCAPES.has(text[at] ?? '') || !tagFormFrom(text, at + 1)) return -1;
    let part: 'type' | 'payload' | 'suffix' = 'type';
    let payload = '';
    let suffix = 0;
    const closes = () => (payload === '' || /[0-9*]/u.test(payload)) && (part !== 'suffix' || suffix > 0);
    // What a run broken before its bracket must hold to be a form: twelve hexadecimal digits or more, one of 0 to 9 among them.
    const idLike = () => part !== 'type' && (payload.match(/[0-9A-F]/gu) ?? []).length >= 12 && /[0-9]/u.test(payload);
    let i = at + 1;
    while (i < text.length) {
        const cp = text.codePointAt(i) as number;
        const ch = String.fromCodePoint(cp);
        i += ch.length;
        if (readsAsNoncharacter(cp)) {
            if (ignoredUnassigned(cp)) continue;
            return idLike() ? i - ch.length : -1;
        }
        if (LEFT_OUT.test(ch)) continue;
        if (part !== 'type' && CLOSERS.has(ch.normalize('NFKC'))) return closes() ? i : -1;
        for (const c of ch.normalize('NFKC').toUpperCase()) {
            if (LEFT_OUT.test(c)) continue;
            if (part === 'type') {
                if (c === '_') part = 'payload';
                else if (!/^[A-Z0-9]$/u.test(c)) return -1;
            } else if (part === 'payload') {
                if (c === ':') part = 'suffix';
                else if (/^[0-9A-F_*]$/u.test(c)) payload += c;
                else return idLike() ? i - ch.length : -1;
            } else if (/^[A-Z0-9_]$/u.test(c)) suffix += 1;
            else return idLike() ? i - ch.length : -1;
        }
    }
    return part !== 'type' && closes() ? i : -1;
}

/** The masker's escape of a clear text, before any masking: `decodeMasked` with nothing to resolve gives it back. */
export function escapeLiterals(clear: string): string {
    let out = '';
    for (let i = 0; i < clear.length; i += 1) {
        const c = clear[i];
        const bracket = BRACKET_ESCAPES.get(c);
        if (c === ESCAPE) out += ESCAPE + ESCAPE;
        else if (bracket !== undefined && tagFormFrom(clear, i + 1)) out += bracket;
        else out += c;
    }
    return out;
}

/** The inverse of the escape, without resolving any tag: the clear value of a span the masking takes from escaped text. */
export function unescapeLiterals(escaped: string): string {
    let out = '';
    for (let i = 0; i < escaped.length;) {
        const escape = escapeAt(escaped, i);
        out += escape === null ? escaped[i] : escape.clear;
        i += escape === null ? 1 : escape.length;
    }
    return out;
}

const withoutSpan = (tag: ParsedTag & Span): ParsedTag => {
    const { start: _start, end: _end, ...rest } = tag;
    return rest;
};

/**
 * The rehydration of a masked text, in one pass from the left: the escapes undone, each strict tag replaced by what
 * resolve() gives it, a tag resolve() leaves undefined kept as written. A value put in is never read again.
 */
export function decodeMasked(masked: string, resolve: (tag: ParsedTag) => string | undefined): string {
    let out = '';
    for (let i = 0; i < masked.length;) {
        const c = masked[i];
        const escape = escapeAt(masked, i);
        if (escape !== null) {
            out += escape.clear;
            i += escape.length;
            continue;
        }
        if (c === '[') {
            const tag = tagAt(masked, i);
            if (tag !== null) {
                out += resolve(withoutSpan(tag)) ?? masked.slice(i, tag.end);
                i = tag.end;
                continue;
            }
        }
        out += c;
        i += 1;
    }
    return out;
}
