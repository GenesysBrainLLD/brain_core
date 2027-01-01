// The name a value of a record's key gives its thing, where the value was read in a text. A model copies a value as its passage writes it, and a
// sentence writes around a name what is no part of it, "[LB-1042]", "“LB-1042”" or "LB-1042.": each writing would key a unit of its own
// (docs/guide/what-holds-now.md), beside the one an app's typed writes hold of the same thing. It is a rule on a value's form, read off Unicode's own
// properties, whatever the type, the language or the document. What it cannot tell to stand around the name it leaves: two things that differ stay two.

import { escapeAt, REDACTED, tagFormEnd, unescapeLiterals } from '../../../../../packages/gbtag/src/index.ts';

const lastOf = (text: string): string => /.$/su.exec(text)?.[0] ?? '';

/** The closing bracket of an opening one, which Unicode's charts write next to it or past one character more; undefined for what opens none. */
const closingOf = (open: string): string | undefined =>
    (/^\p{Ps}$/u.test(open) ? [1, 2] : []).map((n) => String.fromCodePoint((open.codePointAt(0) as number) + n)).find((c) => /^\p{Pe}$/u.test(c));

/** Whether two marks are a pair of quotation marks: one mark twice, or two of another kind each, as “…”, „…“, »…« and ‚…’ are; '…" is none. */
const quotes = (open: string, close: string): boolean => /^\p{Quotation_Mark}{2}$/u.test(open + close)
    && (open === close || !/\p{Po}|^(?:\p{Pi}{2}|\p{Pf}{2})$/u.test(open + close));

/**
 * What one pair of brackets or of quotation marks about the whole of a value encloses; null where none does: two pairs side by side, "(a) and (b)",
 * a tag, whose bracket is its own, and what begins as one, which the masker reads. A bracket the escape stands for is the bracket (gbtag, escape.ts).
 */
function enclosed(value: string): string | null {
    if (value.startsWith(REDACTED) || tagFormEnd(value, 0) !== -1) return null;
    const escape = escapeAt(value, 0);
    const open = escape?.clear ?? String.fromCodePoint(value.codePointAt(0) ?? 0);
    const close = lastOf(value);
    const inner = value.slice(escape?.length ?? open.length, -close.length);
    if (inner.trim() === '') return null;
    if (close !== closingOf(open)) return quotes(open, close) && !inner.includes(open) && !inner.includes(close) ? inner : null;
    let within = 0;
    for (const c of unescapeLiterals(inner)) {
        if (c === open) within += 1;
        else if (c === close) within -= 1;
        if (within < 0) return null;
    }
    return within === 0 ? inner : null;
}

/** A sentence's mark at a value's end where it is no part of a name: after a closing mark, or a word with a digit. After letters alone, "S.p.A.", it may be one. */
function beforeTheStop(value: string): string | null {
    const mark = lastOf(value);
    if (!/^\p{Terminal_Punctuation}$/u.test(mark)) return null;
    const before = value.slice(0, -mark.length);
    return /(?:[\p{Pe}\p{Pf}\p{Quotation_Mark}]|\p{N}[^\s\p{Terminal_Punctuation}]*)$/u.test(before) ? before : null;
}

/** The name a value of a key gives its thing: the value without the brackets, the quotation marks and the sentence's mark that stand around it. */
export function nameOfThing(written: string): string {
    let name = written.trim();
    for (let next: string | null = name; next !== null && next !== '';) {
        name = next;
        next = (enclosed(name) ?? beforeTheStop(name))?.trim() ?? null;
    }
    return name;
}
