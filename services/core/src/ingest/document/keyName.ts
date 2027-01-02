// What stands around a value of a record's key in its sentence: a model copies a value as its passage writes it, "[LB-1042]", "“LB-1042”" or "LB-1042.", and
// each writing would key a unit of its own (docs/guide/what-holds-now.md), beside the one an app's typed writes hold of LB-1042. Whether two writings are one
// thing no form of them says -- a paragraph (2) is not article 2, nor a figure in brackets the same without them --, so a value is ever offered here in
// another writing, and takes it only where the project holds that one already and not its own (repositories/writtenKeys.ts, keysHeld). It is read off Unicode's own
// properties, whatever the type, the language or the document.

import { escapeAt, REDACTED, parseTags, tagFormEnd, unescapeLiterals } from '../../../../../packages/gbtag/src/index.ts';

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

/** A value without the brackets, the quotation marks and the sentence's mark that stand around the whole of it. */
function unmarked(written: string): string {
    let name = written.trim();
    for (let next: string | null = name; next !== null && next !== '';) {
        name = next;
        next = (enclosed(name) ?? beforeTheStop(name))?.trim() ?? null;
    }
    return name;
}

/** The currencies' codes, as ISO 4217 writes them: what the runtime's own data hold. */
const CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf('currency'));

/** Whether a name is a sum: a currency's symbol beside a number, or its code and a number with nothing else. In brackets it is another sum than without them. */
function isSum(name: string): boolean {
    const codes = /^(\p{Lu}{3})?\s*\p{N}[\p{N}\s.,'’٫٬]*?(\p{Lu}{3})?$/u.exec(name);
    return /\p{Sc}/u.test(name) || (codes?.slice(1).some((code) => code !== undefined && CURRENCIES.has(code)) ?? false);
}

/**
 * Whether a name is a reference: an identity's tag, or letters in a row and a number that are no sum. A number or a letter alone, whatever stands around it, is a
 * list's own mark in every language, and Unicode has characters for them, ⑵ and ⒜; an amount's tag in brackets is another figure than without them, as a sum is.
 */
function isReference(name: string): boolean {
    const tags = parseTags(name);
    const words = tags.reduceRight((rest, tag) => `${rest.slice(0, tag.start)} ${rest.slice(tag.end)}`, name);
    return tags.some((tag) => tag.kind === 'tier12') || (/\p{L}\p{M}*\p{L}/u.test(words) && /\p{N}/u.test(words) && !isSum(words.trim()));
}

/** The other writing a value of a key may have: the reference it writes without what stands around it; null for a value that nothing does, or that writes none. */
export function otherWriting(written: string): string | null {
    const name = unmarked(written);
    return name === written || !isReference(name) ? null : name;
}
