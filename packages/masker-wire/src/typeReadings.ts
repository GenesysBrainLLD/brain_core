// What the masker read in a declared type's texts as a name or a value: why the core refuses the declaration, told so that whoever wrote it
// finds the words, which are often none -- a common word a model takes for a name. It says where they stand and what they were read as, never
// the words: the core holds the text, and no refusal and no line says them (packages/surface/src/heldWords.ts). Pure functions.

import { TIER12_TYPES, TIER3_TYPES } from '../../gbtag/src/grammar.ts';

/** What words are read as: a name's or a value's type, a card, or a tag, a stretch that the text itself writes in a tag's form. */
export const READ_AS = Object.freeze([...TIER12_TYPES, ...TIER3_TYPES, 'CARD', 'TAG'] as const);
export type ReadAs = (typeof READ_AS)[number];

/**
 * Words of a text of a type, by the text's place among those the call names, and what they were read as: of prose, from where to where, in
 * UTF-16 units of the text as it was sent, `end` after the last; of a list of names, which one.
 */
export type TypeReading = { readonly at: number; readonly as: ReadAs } & ({ readonly start: number; readonly end: number } | { readonly item: number });

/** The most a type's masking answers, in the order they stand: no refusal names more. */
export const TYPE_READINGS_MOST = 16;

const isPlace = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Whether a value is a reading, exactly its members. */
export function isTypeReading(value: unknown): value is TypeReading {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const { at, as, start, end, item, ...more } = value as Readonly<Record<string, unknown>>;
    return Object.keys(more).length === 0 && isPlace(at) && (READ_AS as readonly unknown[]).includes(as)
        && (item === undefined ? isPlace(start) && isPlace(end) && start < end : isPlace(item) && start === undefined && end === undefined);
}
