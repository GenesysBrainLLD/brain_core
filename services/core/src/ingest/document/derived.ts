// The masking of every text a model generates from masked text -- a brief, a proposed type, a record -- before it is stored or read
// by another call, so that nothing leaves with a generated text that did not leave with its source; and what the writer owes such a
// text before it stores it. Only the strings the masker handed back are kept, each as it handed it back: a tag no source shows and a
// tag a model copied wrong are the masker's to write REDACTED (services/masker/src/pipeline/derived.ts), and a text changed after its
// masking is one no entry of its unit vouches for, which the masker refuses as a later call's source. The row's handles are read off
// its texts; and a number no double holds exactly is written as its string, for an erasure's JSON.parse and JSON.stringify would change
// it. Each is a lesson of derived.test.ts. The answers' schemas ask for a text wherever a model writes a field's number (records.ts,
// fieldSchema), for a trailing zero the port's JSON.parse took off is gone before the writer reads the answer. Nothing here logs: a
// generated text is a model's output, which no line of the central logger holds.

import { ESCAPE, REDACTED, insideAWord, parseTags, tagAt, tier12Tag, tier3Tag } from '../../../../../packages/gbtag/src/index.ts';
import type { DerivedText, DerivedTextKeys } from '../../../../../packages/masker-wire/src/index.ts';
import type { ExtractionModel } from '../../model/ports.ts';
import { retyped } from '../contract.ts';
import { NAME_TYPES } from '../../schema/columns.ts';
import type { DerivedResult, DerivedSource, DerivedWrite, MaskDerived } from './types.ts';

/** The model port a generating call goes through: the JSON answer alone (packages/model-client/src/json.ts, JsonCompletion, implements it). */
export type GeneratingModel = Pick<ExtractionModel, 'completeJson'>;

/**
 * What every generating prompt says of the text it reads: the tags' forms, their opacity, and the escape of a literal bracket, so
 * that a model copies a tag as written and never writes what one stands for. The examples are built by the package's grammar.
 */
export const MASKED_TEXT_RULES = [
    'The text is masked. Every name of a person, an organisation or a place, every e-mail address, phone number, identifier and web',
    `domain in it is replaced by a tag of its kind and a 16-character id, such as ${tier12Tag('PERSON', '3f1a9c2e7b4d6a05')} or`,
    `${tier12Tag('ORGANIZATION', '8c2e4a6b0d1f3e57')}; every amount of money, address and date of birth by a tag with a counter, such as`,
    `${tier3Tag('AMOUNT', '5b7d9f1a3c5e7a90', 1)}; a card number by its last four digits, such as [CARD_*1234]. A tag is opaque: copy it`,
    'exactly as it is written, character for character, wherever you mean what it stands for. Never invent a tag, never change one,',
    'never guess what a tag stands for, and never write in clear a name or a value the text covers with a tag. [REDACTED] stands for',
    `something removed: copy it as it is. The character ${ESCAPE} stands for a bracket that is part of the text: copy it as it is.`,
].join(' ');

// ------------------------------------------------------------------------------------------------------------- the string leaves

/** An object's keys in the one order its leaves are read: by code point, so that the order is the object's and never its writer's. */
const keysOf = (value: object): string[] => Object.keys(value).sort((a, b) => byCodePoint(a, b));

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Every string leaf of a generated JSON value as a `{ text }`, depth first: an array's elements in their order, an object's members by
 * their keys' code points. A key is no leaf, nor is a number, a boolean or null.
 */
export function textsOf(value: unknown): Array<{ readonly text: string }> {
    const out: Array<{ readonly text: string }> = [];
    const walk = (v: unknown): void => {
        if (typeof v === 'string') out.push({ text: v });
        else if (Array.isArray(v)) v.forEach(walk);
        else if (isObject(v)) for (const key of keysOf(v)) walk(v[key]);
    };
    walk(value);
    return out;
}

/**
 * `value` with each string leaf replaced, in textsOf's order, by the masked text the masker handed back for it: the same shape, the
 * same keys, every other leaf as it was. The masker's answer is one prose result a leaf, or TypeError: an answer of another count or
 * another kind is the port's fault, and no text of it is kept.
 */
export function rebuild<T>(value: T, results: readonly DerivedResult[]): T {
    let at = 0;
    const next = (): string => {
        const result = results[at];
        at += 1;
        if (typeof result !== 'object' || result === null || !('masked' in result) || typeof result.masked !== 'string') {
            throw new TypeError('the masker answered a text with no masked prose');
        }
        return result.masked;
    };
    const walk = (v: unknown): unknown => {
        if (typeof v === 'string') return next();
        if (Array.isArray(v)) return v.map(walk);
        // fromEntries defines each member, so that a key such as __proto__ stays a member and never a prototype.
        if (isObject(v)) return Object.fromEntries(keysOf(v).map((key) => [key, walk(v[key])]));
        return v;
    };
    const rebuilt = walk(value);
    if (at !== results.length) throw new TypeError(`the masker answered ${results.length} texts for ${at}`);
    return rebuilt as T;
}

/**
 * Several batches of derived texts masked as ONE derived write: one call of the port, every text of every batch in order, and its
 * answer cut back into the batches. The answer holds as many results as texts, each of the kind of its text -- prose for a `{ text }`,
 * one verdict an identifier for an `{ identifiers }` -- with its keys, or the call is the port's fault, TypeError, nothing of it kept.
 */
export async function maskBatches(maskDerived: MaskDerived, batches: readonly (readonly DerivedText[])[], source: DerivedSource): Promise<{
    readonly batches: readonly (readonly DerivedResult[])[];
    readonly write: DerivedWrite;
}> {
    const derived = batches.flat();
    const { results, write } = await maskDerived(derived, source);
    if (results.length !== derived.length) throw new TypeError(`the masker answered ${results.length} texts for ${derived.length}`);
    derived.forEach((text, i) => {
        const result: unknown = results[i];
        if (typeof result !== 'object' || result === null) throw new TypeError(`the masker answered text ${i} with nothing`);
        const keyed = 'erasureKeys' in result && Array.isArray(result.erasureKeys) && 'pieceKeys' in result && Array.isArray(result.pieceKeys);
        const fits = keyed && ('text' in text ? 'masked' in result && typeof result.masked === 'string'
            : 'identifiers' in result && Array.isArray(result.identifiers) && result.identifiers.length === text.identifiers.length
                && result.identifiers.every((one: unknown) => typeof (one as { holdsMasked?: unknown } | null)?.holdsMasked === 'boolean'
                    && typeof (one as { holdsClear?: unknown }).holdsClear === 'boolean'));
        if (!fits) throw new TypeError(`the masker answered text ${i} with another kind`);
    });
    if (typeof write?.namespace !== 'string' || !/^[0-9a-f]{16}$/u.test(write.namespace)) throw new TypeError('the masker answered a write with no namespace');
    let at = 0;
    return { batches: batches.map((batch) => { const slice = results.slice(at, at + batch.length); at += batch.length; return slice; }), write };
}

/**
 * The keys a row stores of a generated value whose string leaves the masker answered as `results`: those handed back for each leaf
 * whose text is one of `stored`, the texts the row stores -- two equal texts hold the same names --, each once in code point order.
 */
export function keysOfStored(value: unknown, results: readonly DerivedResult[], stored: readonly string[]): DerivedTextKeys {
    const leaves = textsOf(value);
    if (leaves.length !== results.length) throw new TypeError(`the masker answered ${results.length} texts for ${leaves.length}`);
    const kept = new Set(stored);
    const erasureKeys = new Set<string>();
    const pieceKeys = new Set<string>();
    leaves.forEach((leaf, i) => {
        if (!kept.has(leaf.text)) return;
        for (const key of (results[i] as DerivedResult).erasureKeys) erasureKeys.add(key);
        for (const key of (results[i] as DerivedResult).pieceKeys) pieceKeys.add(key);
    });
    return { erasureKeys: [...erasureKeys].sort(byCodePoint), pieceKeys: [...pieceKeys].sort(byCodePoint) };
}

/**
 * The entries a row stores of a generated value's vocabulary: those the masker handed back with each text the row stores -- a text the
 * row leaves out gives none, so that no entry is of a phrase no stored text shows --, each once in code point order; and apart, those of
 * what such a text keeps on its source's word, which no count counts.
 */
export function entriesOfStored(results: readonly DerivedResult[], stored: readonly string[]): { readonly entries: string[]; readonly uncounted: string[] } {
    const texts = new Set(stored);
    const entries = new Set<string>();
    const uncounted = new Set<string>();
    for (const result of results) {
        if (!('masked' in result) || !texts.has(result.masked)) continue;
        for (const entry of result.vocabulary) entries.add(entry);
        for (const entry of result.kept) uncounted.add(entry);
    }
    return { entries: [...entries].sort(byCodePoint), uncounted: [...uncounted].filter((entry) => !entries.has(entry)).sort(byCodePoint) };
}

/**
 * A source text cut to at most `max` code points as cutText cuts it, and where a word ends: a word cut in two would be a phrase no entry
 * of the text's unit shows, and derived.mask would refuse the source (packages/masker-wire, SourceMacs). Empty where its first word is past `max`.
 */
export function cutAtWord(text: string, max: number): string {
    const cut = cutText(text, max);
    if (cut.length === text.length) return cut;
    const points = [...cut];
    const next = [...text.slice(cut.length, cut.length + 2)][0];
    let at = points.length;
    while (at > 0 && insideAWord(points[at - 1], at === points.length ? next : points[at])) at -= 1;
    return points.slice(0, at).join('');
}

/** A surrogate with no other half, read by code point, where a pair is one: what a well-formed text never holds, nor text or jsonb store. */
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

/** Whether a string is a well-formed text: no surrogate without its other half. */
export const wellFormed = (text: string): boolean => !LONE_SURROGATE.test(text);

/** A model's string as a text a row can hold: a lone surrogate the replacement character, and no NUL, which neither text nor jsonb stores. */
export const storable = (text: string): string => text.replace(new RegExp(LONE_SURROGATE.source, 'gu'), '\uFFFD').replaceAll('\u0000', '');

// ------------------------------------------------------------------------------------------------------------- the registry's types

/**
 * A text as the registry holds the identities a derived write proposes (types.ts, DerivedWrite's types): each strict tag of one written
 * under the type the runner read of the registry, every other text as it is (contract.ts, retyped), so that what the generation copied
 * of its source beside the masker's texts is retyped before anything is read of it, as the masker's texts are (derivedWrite.ts).
 */
export function retypingOf(write: DerivedWrite | null): (text: string) => string {
    const types = write?.types;
    return types === undefined || types.size === 0 ? (text) => text : (text) => retyped(text, types);
}

// ------------------------------------------------------------------------------------------------------------- handles

/** A row's handles as its texts name them: its identities' tags, and its Tier 3 values' with the namespace each names. */
export type TextHandles = {
    /** The strict Tier 1 and 2 tags, each once, in code point order. */
    readonly tags: readonly string[];
    /** The strict Tier 3 tags, each once, in code point order, with their namespace: the write whose dictionary holds the value. */
    readonly tier3: readonly { readonly tag: string; readonly namespace: string }[];
};

/** Code point order, which is a tag's and an erasure key's byte order: both are ASCII, where the two are one. */
export const byCodePoint = (a: string, b: string): number => {
    const x = [...a];
    const y = [...b];
    for (let i = 0; i < Math.min(x.length, y.length); i += 1) {
        const d = (x[i] as string).codePointAt(0)! - (y[i] as string).codePointAt(0)!;
        if (d !== 0) return d;
    }
    return x.length - y.length;
};

/**
 * The strict Tier 1 and 2 tags `texts` name, each once in code point order, and their Tier 3 tags (AMOUNT, ADDRESS, DOB), each once
 * with its namespace. A card's tag names nobody and a pending person's is never stored: neither is a handle. A literal the masker
 * escaped is no tag: its bracket is an escape, which the grammar reads as no bracket.
 */
export function handlesOf(texts: readonly string[]): TextHandles {
    const tags = new Set<string>();
    const tier3 = new Map<string, string>();
    for (const text of texts) {
        for (const tag of parseTags(text)) {
            if (tag.kind === 'tier12') tags.add(text.slice(tag.start, tag.end));
            else if (tag.kind === 'tier3') tier3.set(text.slice(tag.start, tag.end), tag.namespace);
        }
    }
    return {
        tags: [...tags].sort(byCodePoint),
        tier3: [...tier3.keys()].sort(byCodePoint).map((tag) => ({ tag, namespace: tier3.get(tag) as string })),
    };
}

/** The type of `value` when it is one strict Tier 1 or 2 tag and nothing else; null for any other value. */
function identityTypeOf(value: unknown): string | null {
    if (typeof value !== 'string' || value[0] !== '[') return null;
    const tag = tagAt(value, 0);
    return tag !== null && tag.kind === 'tier12' && tag.end === value.length ? tag.type : null;
}

/** Whether `value` is one strict Tier 1 or 2 tag and nothing else. */
export const isIdentityTag = (value: unknown): value is string => identityTypeOf(value) !== null;

/** Whether `value` is one strict person's tag and nothing else: a subject an attribution may name (core.value_subjects_ok). */
export const isPersonTag = (value: unknown): value is string => identityTypeOf(value) === 'PERSON';

/** Whether `value` is one strict tag of a name and nothing else, a person's, an organization's or a place's: the three a person's own name is read as. */
export const isNameTag = (value: unknown): boolean => NAME_TYPES.includes(identityTypeOf(value) ?? '');

// ------------------------------------------------------------------------------------------------------------- numbers

/** Whether a JSON number survives an erasure's JSON.parse and JSON.stringify as written: finite, within 2^53 - 1, and written with no exponent. */
const exact = (n: number): boolean => Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER && !/e/iu.test(String(n));

/**
 * `value` with every number outside a JavaScript double's exact range written as its string: a magnitude past 2^53 - 1, or one
 * JavaScript writes with an exponent, past the digits a double holds. Each other leaf, and every key, as it was.
 */
export function exactNumbers(value: unknown): unknown {
    if (typeof value === 'number') return exact(value) ? (Object.is(value, -0) ? 0 : value) : String(value);
    if (Array.isArray(value)) return value.map(exactNumbers);
    if (isObject(value)) return Object.fromEntries(Object.keys(value).map((key) => [key, exactNumbers(value[key])]));
    return value;
}

// ------------------------------------------------------------------------------------------------------------- the stores' measures

/** A text's length in characters, code points, as char_length counts them. */
export const codePoints = (text: string): number => {
    let n = 0;
    for (const _ of text) n += 1;
    return n;
};

/**
 * A text's length by the erasure's measure, each REDACTED one character, in code points (services/core/src/schema/columns.ts,
 * erasableLength): the measure every bound of a text an erasure rewrites holds.
 */
export const erasableLength = (text: string): number => codePoints(text.replaceAll(REDACTED, '_'));

/** At most `max` characters of a text, cut at a code point and never inside a tag: a tag, or REDACTED, the cut would leave open goes whole. */
export function cutText(text: string, max: number): string {
    if (codePoints(text) <= max) return text;
    let units = 0;
    let n = 0;
    for (const ch of text) {
        if (n === max) break;
        units += ch.length;
        n += 1;
    }
    // Only the last bracket before the cut can open what straddles it: a tag holds one bracket, and REDACTED too.
    const open = text.lastIndexOf('[', units - 1);
    if (open >= 0) {
        const tag = tagAt(text, open);
        const end = tag !== null ? tag.end : text.startsWith(REDACTED, open) ? open + REDACTED.length : open;
        if (end > units) units = open;
    }
    return text.slice(0, units);
}
