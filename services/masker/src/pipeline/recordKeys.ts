// A TYPED RECORD'S KEY, WRITTEN ONE WAY. The masking reads a value with what stands beside it, so that a key would be a word in one record and
// a tag in the next, and one thing two units. Each value of a field of the key takes one writing in every record of its write (mask.ts, plan):
// the tag that the type's rows hold of it; else the widest its records' own readings hide of it; else the word, where the rows show it so; else
// what the model hides of it read alone, after its field's name. Never less than a record's own reading hides, and never a tag of another type
// than it reads, whose exit in clear is another's, but for one that the rows hold already. A value that its own record reads as a counted tag's,
// a card's or a URL's stays as each record reads it: no such tag is one in every write. What the rows then hold in each field of the key, the
// word or the tag, goes with the write's vocabulary, an entry each (keyEntries), and a filter of that field asks it (question.ts,
// maskFieldValue). Pure: the reading alone is the caller's.

import { REDACTED, parseTags, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import { type Reading, TAG_TYPE } from '../categories.ts';
import { CANONICAL_BYTES } from '../codec/content.ts';
import { NAME_TYPES, TIER12_TYPES, type NameType, type Tier12Type } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { keyTagEntry, keyWordEntry } from '../tags/vocabulary.ts';
import { utf8Length } from './largeValue.ts';
import { modelValueCanonical } from './modelValues.ts';
import { COPIED_READING, type FinalSpan } from './spans.ts';

/** What hides of a value, each span from the value's start: none, the word as it is. */
export type Writing = readonly FinalSpan[];

/** A value of a field of the key in a write's clear text: its field, itself, and where each record writes it. */
export type KeyValue = { readonly field: string; readonly value: string; readonly at: readonly number[] };

/** How a type's rows write a field's values: the words, and the tags by what stands in clear around them, the first tag's identity first. */
export type RowsWriting = {
    readonly words: ReadonlySet<string>;
    readonly tagged: ReadonlyArray<{ readonly clear: readonly string[]; readonly rows: ReadonlyMap<string, ReadonlyArray<readonly HeldTag[]>> }>;
};
type HeldTag = { readonly type: Tier12Type; readonly id: string };

/** What a write's keys are written by: their values, how the type's rows write each field, and whether the call's time holds a reading more. */
export type KeysToWrite = { readonly values: readonly KeyValue[]; readonly rows: ReadonlyMap<string, RowsWriting>; readonly spare: () => boolean };

const NO_ROWS: RowsWriting = { words: new Set(), tagged: [] };
/** How the rows write the field of a key's value. */
export const rowsOf = (keys: KeysToWrite, field: string): RowsWriting => keys.rows.get(field) ?? NO_ROWS;

/** A field's values as the type's rows store them, read once for a write; one that holds a tag of no identity tells nothing. */
export function readRows(stored: readonly string[]): RowsWriting {
    const words = new Set<string>();
    const tagged = new Map<string, { readonly clear: readonly string[]; readonly rows: Map<string, HeldTag[][]> }>();
    for (const text of stored) {
        const tags = parseTags(text);
        const held = tags.flatMap((tag): HeldTag[] => (tag.kind === 'tier12' ? [{ type: tag.type, id: tag.id }] : []));
        if (tags.length === 0) words.add(text);
        if (held.length === 0 || held.length < tags.length) continue;
        const clear = [...tags.map((tag, i) => text.slice(i === 0 ? 0 : tags[i - 1]!.end, tag.start)), text.slice(tags.at(-1)!.end)];
        const place = JSON.stringify(clear);
        const known = tagged.get(place) ?? { clear, rows: new Map<string, HeldTag[][]>() };
        tagged.set(place, known);
        known.rows.set(held[0]!.id, [...known.rows.get(held[0]!.id) ?? [], held]);
    }
    return { words, tagged: [...tagged.values()] };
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

const IDENTIFIED: ReadonlySet<string> = new Set(TIER12_TYPES);
/** Whether a writing may stand in every record: its tags an identity's, and none in a URL, which gives back its own writing of a name where the text writes the name too. */
export const steady = (writing: Writing): boolean => writing.every((s) => IDENTIFIED.has(s.type) && s.inUrl !== true && s.foundInUrl !== true && s.fromUrl !== true);

const VALUE_READINGS = (Object.keys(TAG_TYPE) as Reading[]).filter((r) => IDENTIFIED.has(TAG_TYPE[r]) && !(NAME_TYPES as readonly string[]).includes(TAG_TYPE[r]));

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

/** A letter or a digit, or half of one past the first plane. */
const LETTER_OR_DIGIT = /[\p{L}\p{N}\p{Cs}]/u;

/** Whether a writing hides every letter and digit of the value that another hides. */
function covers(value: string, writing: Writing, other: Writing): boolean {
    const hidden = new Uint8Array(value.length);
    for (const s of writing) hidden.fill(1, s.start, s.end);
    return other.every((s) => { for (let i = s.start; i < s.end; i++) if (hidden[i] === 0 && LETTER_OR_DIGIT.test(value[i]!)) return false; return true; });
}

/**
 * The one writing of a key's value, `own` what each of its records' own reading hides of it, `alone` what is hidden of it read alone, asked only
 * where no record's reading hides it and no row tells; null where each record keeps its own.
 */
export async function keyWriting(keys: TagKeys, value: string, own: readonly Writing[], rows: RowsWriting, alone: () => Promise<Writing>): Promise<Writing | null> {
    if (!own.every(steady)) return null;
    const hidden = own.filter((writing) => writing.length > 0);
    const held = heldWriting(keys, value, rows);
    for (const writing of held === null ? hidden : [held, ...hidden]) if (hidden.every((other) => covers(value, writing, other))) return writing;
    if (hidden.length > 0 || rows.words.has(value)) return null;
    const read = await alone();
    return read.length > 0 && steady(read) ? read : null;
}
