// A TYPED RECORD'S KEY, WRITTEN ONE WAY. The masking reads a value with what stands beside it, so that a key would be a word in one record
// and a tag in the next, and one thing two units. A value of a field of the key takes one writing in every record of its write (mask.ts,
// plan): the tag of the whole value that the type's rows hold, else that by which a record's own reading hides the whole (keyWritings). Never
// less than a record's own reading hides, and never a tag of another type than it reads, whose exit in clear is another's, but for one that the
// rows hold already. A value that the rows show as a word, or may where they were not told to the end (staysAsRead), stays as each record
// reads it: whichever way it were written, a part of its rows would leave its unit, and a filter by it lose them. So does one of which the
// records or the rows hide a part alone, since a filter by the whole may read nothing in it; and one that a record reads as a counted tag's,
// a card's or a URL's: no such tag is one in every write. What a key hides is hidden wherever else the write's values write it
// (writtenAgain): no record shows the word beside its tag. What each record then holds in each field of the key goes with the write's
// vocabulary (keyEntries), and a filter of that field asks it (question.ts, maskFieldValue).

import { parseTags, unescapeLiterals } from '../../../../packages/gbtag/src/index.ts';
import type { TypedKey } from '../../../../packages/masker-wire/src/index.ts';
import { type Reading, TAG_TYPE } from '../categories.ts';
import { CANONICAL_BYTES } from '../codec/content.ts';
import { classOf, type EntityType, NAME_TYPES, TIER12_TYPES, type NameType, type Tier12Type } from '../entities.ts';
import { identify } from '../tags/identity.ts';
import type { TagKeys } from '../tags/keys.ts';
import { canonicalName } from '../tags/normalize.ts';
import { entryOf, keyFieldEntry, keyTagEntry, keyWordEntry, linePhrase, vocabularyForm } from '../tags/vocabulary.ts';
import { Dictionary, type Edges, marked } from './dictionary.ts';
import { foldText, unfolded } from './fold.ts';
import { utf8Length } from './largeValue.ts';
import { keyedAs, modelValueCanonical } from './modelValues.ts';
import { COPIED_READING, type FinalSpan } from './spans.ts';

/** What hides of a value, each span from the value's start: none, the word as it is. */
export type Writing = readonly FinalSpan[];

/** A value of a field of the key in a write's clear text: its field, itself, and where each record writes it. */
export type KeyValue = { readonly field: string; readonly value: string; readonly at: readonly number[] };

/** A value as a row stores it under tags, each one that its piece of the value may take, and what that hides of it. */
type Held = { readonly stored: string; readonly writing: Writing };
/**
 * How a type's rows write a field's values: each as it is stored, by the form in which a filter compares it, case aside; each writing of a value
 * that they hold under tags; and what of them was not told to the end (TypedKey).
 */
export type RowsWriting = { readonly words: ReadonlySet<string>; readonly held: (value: string) => readonly Held[]; readonly cut?: TypedKey['cut'] };
type HeldTag = { readonly type: Tier12Type; readonly id: string };
/** The rows' values that hold tags, by what stands in clear around these, each with its tags, under the first one's identity. */
type Tagged = { readonly clear: readonly string[]; readonly rows: Map<string, Array<{ readonly stored: string; readonly tags: readonly HeldTag[] }>> };

type Stretch = { readonly start: number; readonly end: number };
/** Where a value of words stands in a write's clear text -- none of a number, a sum, a day, a yes or no --, and whether its field is the key's. */
export type WordsStretch = Stretch & { readonly key: boolean };

/** What a write's keys are written by: their values, how the type's rows write each field of the key, by its name, and its values of words. */
export type KeysToWrite = { readonly values: readonly KeyValue[]; readonly rows: ReadonlyMap<string, RowsWriting>; readonly words: readonly WordsStretch[] };

/** A field's values as the type's rows store them, read once for a write; one that holds a tag of no identity tells nothing. */
export function readRows(keys: TagKeys, { stored, cut }: TypedKey): RowsWriting {
    const words = new Set<string>();
    const tagged = new Map<string, Tagged>();
    for (const text of stored) {
        words.add(vocabularyForm(text));
        const tags = parseTags(text);
        const held = tags.flatMap((tag): HeldTag[] => (tag.kind === 'tier12' ? [{ type: tag.type, id: tag.id }] : []));
        if (held.length === 0 || held.length < tags.length) continue;
        const clear = [...tags.map((tag, i) => text.slice(i === 0 ? 0 : tags[i - 1]!.end, tag.start)), text.slice(tags.at(-1)!.end)];
        const place = JSON.stringify(clear);
        const known = tagged.get(place) ?? { clear, rows: new Map() };
        tagged.set(place, known);
        known.rows.set(held[0]!.id, [...known.rows.get(held[0]!.id) ?? [], { stored: text, tags: held }]);
    }
    const read = new Map<string, readonly Held[]>();
    const held = (value: string) => {
        const writings = read.get(value) ?? [...tagged.values()].flatMap((rows) => heldWritings(keys, value, rows));
        read.set(value, writings);
        return writings;
    };
    return { words, held, ...(cut === undefined ? {} : { cut }) };
}

/**
 * What a typed write's records, in clear and `masked`, say of each field of their key, a list's item by item: the entry of a word, or of one
 * identity's tag, that stands there whole, of the value; that the field holds that tag, alone there of its kind, with what stands around it in clear,
 * of no value; and the `lines` that show such a word, by its value as the text has it `rendered`, which the write counts among its phrases no more
 * (linePhrase), so that a line counted is one of a row that says nothing of its key, as those of a version before. Each says what its own record
 * shows, and of the type's other rows only whether they hold the value under another tag, or may, not told to the end: a filter that asked the one
 * would lose the other. Beside a word, never that the rows hold a tag of it: the core would read from it which. A field's tag, and what stands
 * around it, the core reads in the row itself; of two tags none, since an erasure takes an entry by the one id that it holds.
 */
export function keyEntries(keys: TagKeys, type: string, rows: ReadonlyMap<string, RowsWriting>, records: ReadonlyArray<Readonly<Record<string, unknown>>>,
    masked: ReadonlyArray<Readonly<Record<string, unknown>>>, rendered: (value: string) => string): { readonly entries: ReadonlySet<string>; readonly lines: ReadonlySet<string> } {
    const entries = new Set<string>(), lines = new Set<string>();
    for (const [field, told] of rows) {
        const written = new Map<string, Set<string>>();
        masked.forEach((record, i) => [record[field]].flat().forEach((text, j) => {
            const value = String([records[i]![field]].flat()[j]);
            if (typeof text === 'string') written.set(value, (written.get(value) ?? new Set()).add(text));
        }));
        for (const [value, texts] of written) {
            const held = new Set(told.held(value).map(({ stored }) => stored));
            const read = [...texts].map((text) => ({ text, tags: parseTags(text) }));
            for (const { text, tags } of read) if (tags.some(({ kind }) => kind === 'tier12')) held.add(text);
            for (const { text, tags: [tag, another] } of read) {
                if (tag === undefined) {
                    entries.add(keyWordEntry(keys, { type, field }, value, told.cut === undefined));
                    const line = linePhrase(field, rendered(value));
                    if (line !== null) lines.add(entryOf(keys, line));
                } else if (tag.kind === 'tier12' && another === undefined) {
                    if (tag.start === 0 && tag.end === text.length) entries.add(keyTagEntry(keys, { type, field }, tag, value, told.cut === undefined && held.size === 1));
                    entries.add(keyFieldEntry(keys, { type, field }, tag, [unescapeLiterals(text.slice(0, tag.start)), unescapeLiterals(text.slice(tag.end))]));
                }
            }
        }
    }
    return { entries, lines };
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

/** The readings that give a value an identity: of those that key each value alike, the first alone. */
const VALUE_READINGS = (Object.keys(TAG_TYPE) as Reading[]).filter((r) => IDENTIFIED.has(TAG_TYPE[r]) && !NAMES.has(TAG_TYPE[r])).filter((r, i, all) => all.findIndex((one) => keyedAs(one) === keyedAs(r)) === i);

/** The identities a value may take, a name's alone where `named`, by their ids, each with what keys it: a name's canonical, a value's reading. */
export function identitiesOf(keys: TagKeys, value: string, named?: true): ReadonlyMap<string, { readonly canonical: string; readonly category?: Reading }> {
    const out = new Map<string, { readonly canonical: string; readonly category?: Reading }>();
    // Each canonical of a class made an id once: the readings of an identifier give two or three canonicals between them.
    const made = new Set<string>();
    const add = (type: Tier12Type, canonical: string, category?: Reading) => {
        const key = `${classOf(type)}|${canonical}`;
        if (canonical === '' || made.has(key) || utf8Length(canonical) > CANONICAL_BYTES) return;
        made.add(key);
        const { id } = identify(keys, type, canonical);
        if (!out.has(id)) out.set(id, { canonical, ...(category === undefined ? {} : { category }) });
    };
    for (const type of NAME_TYPES) add(type, canonicalName(value, type));
    if (named !== true) for (const category of VALUE_READINGS) add(TAG_TYPE[category] as Tier12Type, modelValueCanonical(category, value), category);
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

/** The writings of a value among the rows that show the same around their tags: each tag one that its piece of the value may take. */
function heldWritings(keys: TagKeys, value: string, { clear, rows }: Tagged): Held[] {
    const pieces = piecesOf(value, clear);
    if (pieces === null) return [];
    const read = pieces.map((piece) => identitiesOf(keys, value.slice(piece.start, piece.end)));
    return [...read[0]!.keys()].flatMap((id) => rows.get(id) ?? []).filter(({ tags }) => tags.every((tag, i) => read[i]!.has(tag.id))).map(({ stored, tags }) => ({
        stored, writing: tags.map((tag, i): FinalSpan => {
            const { canonical, category } = read[i]!.get(tag.id)!;
            const place = { ...pieces[i]!, source: 'ner' as const, score: 1 };
            return category === undefined ? { ...place, type: tag.type as NameType, category: COPIED_READING[tag.type]!, canonical, unsettled: true }
                : { ...place, type: tag.type as Exclude<Tier12Type, NameType>, category };
        }),
    }));
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** The type of a span's tag: a name's is its identity's. */
export const tagTypeOf = (span: FinalSpan): EntityType => (span as { readonly tagType?: NameType }).tagType ?? span.type;

/**
 * Whether a key's value stays as each record reads it: the rows show it as a word, or may where they were not told to the end, in any field of
 * the key that the write has it in.
 */
export function staysAsRead(values: readonly KeyValue[], rows: KeysToWrite['rows']): (value: string) => boolean {
    const stay = new Set(values.flatMap(({ field, value }) => {
        const told = rows.get(field)!, word = vocabularyForm(value);
        return told.cut === 'words' || told.words.has(word) ? [word] : [];
    }));
    return (value) => stay.has(vocabularyForm(value));
}

/**
 * How each record writes any other value of a key, `own` what its own reading hides of it; null where each keeps its own, a reading not steady
 * among them. The one tag that the rows hold of the whole value, each record; of two, the one that a record reads, and the first where it reads
 * none, so that no word comes to stand beside them. Else the whole value's tag that a record reads, where none reads another type's; and read
 * again beside what other keys hide, `before`, its writing until then. Never the tag of a part, by which no filter of the value would find it.
 */
export function keyWritings(value: string, own: readonly Writing[], rows: RowsWriting, before?: Writing): readonly Writing[] | null {
    if (before === undefined && !own.every(steady)) return null;
    const whole = ([span, ...others]: Writing) => span !== undefined && others.length === 0 && span.start === 0 && span.end === value.length;
    const [first, ...others] = rows.held(value).map(({ writing }) => writing);
    if (first !== undefined && others.length === 0 && whole(first)) return own.map(() => first);
    if (first !== undefined) return [first, ...others, ...(before === undefined ? own : [])].every((writing) => writing.length === 0 || whole(writing)) ? own.map((writing) => (whole(writing) ? writing : first)) : null;
    const tag = before ?? (rows.cut === undefined ? own.find(whole) : undefined);
    if (tag === undefined || (before === undefined && own.flat().some((span) => tagTypeOf(span) !== tagTypeOf(tag[0]!)))) return null;
    return own.map(() => tag);
}
