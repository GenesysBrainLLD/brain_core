// A TYPED RECORD'S KEY, WRITTEN ONE WAY. The masking reads a value with what stands beside it, so that a key would be a word in one record and
// a tag in the next, and one thing two units. Each value of a field of the key takes one writing in every record of its write (mask.ts, plan):
// the tag that the type's rows hold of it; else the widest its records' own readings hide of it; else the word, where the rows show it so; else
// what the model hides of it read alone, after its field's name. Never less than a record's own reading hides, and never a tag of another type
// than it reads, whose exit in clear is another's, but for one that the rows hold already. A value that its own record reads as a counted tag's,
// a card's or a URL's stays as each record reads it: no such tag is one in every write. What a key hides is hidden wherever else the write's
// values write it (writtenAgain): no record shows the word beside its tag. What the rows then hold in each field of the key, the word or the
// tag, goes with the write's vocabulary, an entry each (keyEntries), and a filter of that field asks it (question.ts, maskFieldValue). Pure: the
// reading alone is the caller's.

import { REDACTED, parseTags, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { type Reading, TAG_TYPE } from '../categories.ts';
import { CANONICAL_BYTES } from '../codec/content.ts';
import { type EntityType, NAME_TYPES, TIER12_TYPES, type NameType, type Tier12Type } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { keyTagEntry, keyWordEntry } from '../tags/vocabulary.ts';
import { Dictionary, type Edges, marked } from './dictionary.ts';
import { foldText, holdsAsFolded, unfolded } from './fold.ts';
import { utf8Length } from './largeValue.ts';
import { modelValueCanonical } from './modelValues.ts';
import { COPIED_READING, type FinalSpan } from './spans.ts';

/** What hides of a value, each span from the value's start: none, the word as it is. */
export type Writing = readonly FinalSpan[];

/** A value of a field of the key in a write's clear text: its field, itself, and where each record writes it. */
export type KeyValue = { readonly field: string; readonly value: string; readonly at: readonly number[] };

/** How a type's rows write a field's values: the words, the identities their tags name, and the tags by what stands in clear around them, the first tag's identity first. */
export type RowsWriting = {
    readonly words: ReadonlySet<string>;
    readonly ids: ReadonlySet<string>;
    readonly tagged: ReadonlyArray<{ readonly clear: readonly string[]; readonly rows: ReadonlyMap<string, ReadonlyArray<readonly HeldTag[]>> }>;
};
type HeldTag = { readonly type: Tier12Type; readonly id: string };

type Stretch = { readonly start: number; readonly end: number };
/** Where a value of words stands in a write's clear text -- none of a number, a sum, a day, a yes or no --, and whether its field is the key's. */
export type WordsStretch = Stretch & { readonly key: boolean };

/** What a write's keys are written by: their values, how the type's rows write each field, whether the call's time holds a reading more, and its values of words. */
export type KeysToWrite = {
    readonly values: readonly KeyValue[]; readonly rows: ReadonlyMap<string, RowsWriting>; readonly spare: () => boolean; readonly words: readonly WordsStretch[];
};

const NO_ROWS: RowsWriting = { words: new Set(), ids: new Set(), tagged: [] };
/** How the rows write the field of a key's value. */
export const rowsOf = (keys: KeysToWrite, field: string): RowsWriting => keys.rows.get(field) ?? NO_ROWS;

/** A field's values as the type's rows store them, read once for a write; one that holds a tag of no identity tells nothing. */
export function readRows(stored: readonly string[]): RowsWriting {
    const words = new Set<string>();
    const ids = new Set<string>();
    const tagged = new Map<string, { readonly clear: readonly string[]; readonly rows: Map<string, HeldTag[][]> }>();
    for (const text of stored) {
        const tags = parseTags(text);
        const held = tags.flatMap((tag): HeldTag[] => (tag.kind === 'tier12' ? [{ type: tag.type, id: tag.id }] : []));
        if (tags.length === 0) words.add(text);
        for (const { id } of held) ids.add(id);
        if (held.length === 0 || held.length < tags.length) continue;
        const clear = [...tags.map((tag, i) => text.slice(i === 0 ? 0 : tags[i - 1]!.end, tag.start)), text.slice(tags.at(-1)!.end)];
        const place = JSON.stringify(clear);
        const known = tagged.get(place) ?? { clear, rows: new Map<string, HeldTag[][]>() };
        tagged.set(place, known);
        known.rows.set(held[0]!.id, [...known.rows.get(held[0]!.id) ?? [], held]);
    }
    return { words, ids, tagged: [...tagged.values()] };
}

/** The entries of what a typed write's records, masked, hold whole in each field of their key, a list's item by item: a word in clear, or one identity's tag. */
export function keyEntries(keys: TagKeys, type: string, fields: readonly string[], records: ReadonlyArray<Readonly<Record<string, unknown>>>): string[] {
    const out = new Set<string>();
    for (const record of records) for (const field of fields) for (const text of [record[field]].flat()) {
        if (typeof text !== 'string') continue;
        const [tag] = parseTags(text);
        if (tag === undefined && !text.includes(REDACTED)) out.add(keyWordEntry(keys, { type, field }, unescapeLiterals(text)));
        else if (tag?.kind === 'tier12' && tag.start === 0 && tag.end === text.length) out.add(keyTagEntry(keys, { type, field }, tag));
    }
    return [...out];
}

/** The spans over a stretch of a text, from its start; null where one runs past an edge of it. */
export function writingAt(spans: readonly FinalSpan[], start: number, end: number): Writing | null {
    const over = spans.filter((s) => s.start < end && s.end > start);
    return over.some((s) => s.start < start || s.end > end) ? null : over.map((s) => ({ ...s, start: s.start - start, end: s.end - start }));
}

/** Where what a key hides may stand whole again: after no letter, mark or digit, and before none. */
const WHOLE: Edges = Object.freeze({ startsAfterNo: /[\p{L}\p{M}\p{N}]/u, endsBeforeNo: /[\p{L}\p{M}\p{N}]/u });
const CAPITAL = /[\p{Lu}\p{Lt}]/u;

/**
 * Where the write's values of words write again, whole, what its keys hide, in any case and compatibility writing (fold.ts): each place with the
 * span that hides it in its key. In a value of the key alone the whole of it, never a part, which another write would leave in clear. Left out,
 * a place that the text's spans hide already; and the small letters of a name that no key writes so, a word's as the propagation has it
 * (propagation.ts): "may" is not May.
 */
export function writtenAgain(text: string, hidden: readonly FinalSpan[], spans: readonly FinalSpan[], words: readonly WordsStretch[]): FinalSpan[] {
    if (hidden.length === 0) return [];
    const view = foldText(text, true);
    const capital = (at: Stretch) => CAPITAL.test(text.slice(at.start, at.end));
    const hides = new Map<string, FinalSpan>();
    for (const span of hidden) {
        const written = view.text.slice(view.folded[span.start]!, view.folded[span.end]!);
        const held = hides.get(written);
        if (LETTER_OR_DIGIT.test(written) && (held === undefined || (capital(held) && !capital(span)))) hides.set(written, span);
    }
    const masked = new Uint8Array(text.length);
    for (const { start, end } of spans) masked.fill(1, start, end);
    const sources = [...hides.values()];
    const dictionary = new Dictionary([...hides.keys()], WHOLE);
    const read = marked(view.text, WHOLE);
    const found: FinalSpan[] = [];
    for (const stretch of words) {
        dictionary.find(read, view.folded[stretch.start]!, view.folded[stretch.end]!, (start, end, index) => {
            const of = sources[index]!, at = unfolded(view, start, end);
            if (stretch.key && (at.start !== stretch.start || at.end !== stretch.end)) return true;
            if (NAMES.has(of.type) && capital(of) && !capital(at)) return true;
            if (masked.subarray(at.start, at.end).includes(0)) found.push({ ...of, ...at });
            return false;
        });
    }
    return found;
}

const NAMES: ReadonlySet<string> = new Set(NAME_TYPES);
const IDENTIFIED: ReadonlySet<string> = new Set(TIER12_TYPES);
/** Whether a writing may stand in every record: its tags an identity's, and none in a URL, which gives back its own writing of a name where the text writes the name too. */
export const steady = (writing: Writing): boolean => writing.every((s) => IDENTIFIED.has(s.type) && s.inUrl !== true && s.foundInUrl !== true && s.fromUrl !== true);

const VALUE_READINGS = (Object.keys(TAG_TYPE) as Reading[]).filter((r) => IDENTIFIED.has(TAG_TYPE[r]) && !NAMES.has(TAG_TYPE[r]));

/** The identities a value may take, by their ids, each with what keys it: a name's canonical, a value's reading. */
export function identitiesOf(keys: TagKeys, value: string): ReadonlyMap<string, { readonly canonical: string; readonly category?: Reading }> {
    const out = new Map<string, { readonly canonical: string; readonly category?: Reading }>();
    const add = (type: Tier12Type, canonical: string, category?: Reading) => {
        if (canonical === '' || utf8Length(canonical) > CANONICAL_BYTES) return;
        const { id } = identify(keys, type, canonical);
        if (!out.has(id)) out.set(id, { canonical, ...(category === undefined ? {} : { category }) });
    };
    for (const type of NAME_TYPES) add(type, canonicalName(value, type));
    for (const category of VALUE_READINGS) add(TAG_TYPE[category] as Tier12Type, modelValueCanonical(category, value), category);
    return out;
}

/** The pieces of a value between the texts a row shows in clear around its tags; null where the value does not write them so. */
function piecesOf(value: string, clear: readonly string[]): Array<{ readonly start: number; readonly end: number }> | null {
    const out: Array<{ readonly start: number; readonly end: number }> = [];
    let at = clear[0]!.length;
    if (!value.startsWith(clear[0]!)) return null;
    for (let i = 1; i < clear.length; i++) {
        const after = clear[i]!;
        const end = i === clear.length - 1 ? (value.endsWith(after) ? value.length - after.length : -1) : after === '' ? -1 : value.indexOf(after, at + 1);
        if (end <= at) return null;
        out.push({ start: at, end });
        at = end + after.length;
    }
    return out;
}

/** The writing with which the rows hold a value: each tag one that its piece of the value may take, all else as they show it. */
function heldWriting(keys: TagKeys, value: string, rows: RowsWriting): Writing | null {
    for (const { clear, rows: tagged } of rows.tagged) {
        const pieces = piecesOf(value, clear);
        if (pieces === null) continue;
        const read = pieces.map((piece) => identitiesOf(keys, value.slice(piece.start, piece.end)));
        const held = [...read[0]!.keys()].flatMap((id) => tagged.get(id) ?? []).find((tags) => tags.every((tag, i) => read[i]!.has(tag.id)));
        if (held === undefined) continue;
        return held.map((tag, i): FinalSpan => {
            const { canonical, category } = read[i]!.get(tag.id)!;
            const place = { ...pieces[i]!, source: 'ner' as const, score: 1 };
            return category === undefined ? { ...place, type: tag.type as NameType, category: COPIED_READING[tag.type]!, canonical }
                : { ...place, type: tag.type as Exclude<Tier12Type, NameType>, category };
        });
    }
    return null;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** The type of a span's tag: a name's is its identity's. */
export const tagTypeOf = (span: FinalSpan): EntityType => (span as { readonly tagType?: NameType }).tagType ?? span.type;

/**
 * Whether a writing hides every letter and digit that another hides of the value, one in a circle too (fold.ts); `alike`, under a tag of the
 * same type, whose exit in clear is its own.
 */
function covers(value: string, writing: Writing, other: Writing, alike: boolean): boolean {
    return other.every((s) => {
        const open = value.slice(s.start, s.end).split('');
        for (const w of writing) if (!alike || tagTypeOf(w) === tagTypeOf(s)) open.fill(' ', Math.max(0, w.start - s.start), Math.max(0, w.end - s.start));
        return !holdsAsFolded(open.join(''), LETTER_OR_DIGIT);
    });
}

/**
 * The one writing of a key's value, `own` what each of its records' own reading hides of it, `alone` what is hidden of it read alone, asked only
 * where no record's reading hides it and no row tells; null where each record keeps its own. Read again beside what other keys hide, never less
 * than `before`, its writing until then.
 */
export async function keyWriting(keys: TagKeys, value: string, own: readonly Writing[], rows: RowsWriting, alone: () => Promise<Writing>, before: Writing | null = null): Promise<Writing | null> {
    if (!own.every(steady)) return before;
    const hidden = (before === null ? own : [before, ...own]).filter((writing) => writing.length > 0);
    const held = heldWriting(keys, value, rows);
    if (held !== null && hidden.every((other) => covers(value, held, other, false))) return held;
    for (const writing of hidden) if (hidden.every((other) => covers(value, writing, other, true))) return writing;
    if (hidden.length > 0 || rows.words.has(value)) return before;
    const read = await alone();
    return read.length > 0 && steady(read) ? read : null;
}
