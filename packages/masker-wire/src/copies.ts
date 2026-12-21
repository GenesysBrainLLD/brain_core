// A write's copied tags: a strict tag a write's clear text holds -- copied from a
// masked read, of its Space or another's -- is no literal. The envelope's protected header declares them (`cpy`), as a client reads them
// off its payload here; the core reads, in the write's first statement, a writing the writer reads in clear that holds each, its Space's
// wraps and the writer's levels of the clear; the masker makes each its value in the clear before the masking, so that the Space written
// in masks it as its own, or refuses the write, the next step to write the value. Types and pure functions: no runtime's API.

import { parseTags, tagAt } from '../../gbtag/src/grammar.ts';

/**
 * The most tags a write declares it copies: as many as keep the protected header within half its bound beside 50 Spaces (packages/seal,
 * ENVELOPE_PROTECTED_MAX_CHARACTERS: the base64url of 16 KiB, twice its largest shape), 64 tags of 33 characters at the most each.
 */
export const COPIES_MOST = 64;

/** Whether a text is one strict tag of the grammar (packages/gbtag), whole. */
export function isStrictTag(text: unknown): text is string {
    return typeof text === 'string' && tagAt(text, 0)?.end === text.length;
}

/** The strict tags of a write's clear texts, each once, in code unit order: what its header declares, and what the masker holds it to. */
export function copiedTags(texts: readonly string[]): string[] {
    const tags = new Set<string>();
    for (const text of texts) for (const tag of parseTags(text)) tags.add(text.slice(tag.start, tag.end));
    return [...tags].sort();
}

/** The clear texts of a write's payload a masking reads: a memory's content, or a typed write's string values and list items. */
export function payloadTexts(payload: { readonly content?: unknown; readonly records?: unknown }): string[] {
    const texts = typeof payload.content === 'string' ? [payload.content] : [];
    if (!Array.isArray(payload.records)) return texts;
    for (const record of payload.records) {
        if (record === null || typeof record !== 'object' || Array.isArray(record)) continue;
        for (const value of Object.values(record as Record<string, unknown>)) {
            if (typeof value === 'string') texts.push(value);
            else if (Array.isArray(value)) texts.push(...value.filter((item): item is string => typeof item === 'string'));
        }
    }
    return texts;
}

/** Whether a header's `cpy` holds: 1 to COPIES_MOST strict tags, each once, in code unit order. */
export function isCopies(value: unknown): value is readonly string[] {
    return Array.isArray(value) && value.length >= 1 && value.length <= COPIES_MOST && value.every(isStrictTag)
        && value.every((tag, i) => i === 0 || (value[i - 1] as string) < tag);
}
