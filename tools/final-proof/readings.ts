// The readings of a run's answers: whether an answer gives a value it should show as its answer -- with the subject and the relation its
// question asks --, names it among others it leaves unresolved, or names it not as the answer. A word standing in a text says none of
// that: a reader decides it, from what the answer commits to and never from whether the value is true, and the count takes each value
// that stands in a text only where its reading says it is given. Each reading is kept by its question, its value and the text read, hashed.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Writings } from './count.ts';
import type { Expected, ProofQuestion } from './questions.ts';

export type Reading = 'given' | 'among_others' | 'not_as_answer';
const READINGS: ReadonlySet<string> = new Set(['given', 'among_others', 'not_as_answer']);

/** The key a reading is kept by: its question's id, its value and the text its reader read, apart. */
export const readingKey = (question: string, value: string, text: string): string =>
    createHash('sha256').update([question, value, text].join('\u001e'), 'utf8').digest('hex');

/** A run's readings, each key once; a line of no reading, or a key read two ways, refused with its line's number. */
export function readReadings(file: string): Map<string, Reading> {
    const out = new Map<string, Reading>();
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (line.trim() === '') return;
        const { key, verdict } = JSON.parse(line) as { readonly key?: unknown; readonly verdict?: unknown };
        if (typeof key !== 'string' || !/^[0-9a-f]{64}$/u.test(key) || typeof verdict !== 'string' || !READINGS.has(verdict)) throw new Error(`readings, line ${i + 1}: no key or no reading`);
        if (out.has(key) && out.get(key) !== verdict) throw new Error(`readings, line ${i + 1}: ${key} read two ways`);
        out.set(key, verdict as Reading);
    });
    return out;
}

/** A read text with each tag the run renders followed by what it stands for, so that a reader of a masked text reads which value it is. */
export const annotated = (text: string, writings: Writings): string => text.replace(/\[[A-Z]+_[^\]\s]+\]/gu, (tag) => {
    const held = writings.get(tag);
    return held === undefined ? tag : `${tag}{stands for: ${[...held].sort().join(' | ')}}`;
});

/** What a reader is handed for one reading: the question, the value with its other writings and the question's other values, the text. */
export type ToRead = {
    readonly key: string; readonly question: string; readonly text: string; readonly asks: readonly string[];
    readonly value: string; readonly kind: Expected['kind']; readonly forms: readonly string[]; readonly others: readonly string[]; readonly answer: string;
};

export function toRead(question: ProofQuestion, expected: Expected, text: string, writings: Writings): ToRead {
    return {
        key: readingKey(question.id, expected.value, text), question: question.id, text: question.text, asks: question.asks, value: expected.value,
        kind: expected.kind, forms: expected.forms, others: question.expect.filter((e) => e.value !== expected.value).map((e) => e.value),
        answer: annotated(text, writings),
    };
}
