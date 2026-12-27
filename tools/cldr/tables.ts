// The writer of services/masker/src/detectors/cldrTables.ts: what the masker reads of the runtime's CLDR, read from the runtime that runs it
// (compactScales.ts) and written as data, so that no start of the masker reads every language again. Run it when the runtime rises, with the
// lessons that hold the table to the runtime (services/masker/src/detectors/compactScales.test.ts) red until it is run. Every character past
// printable ASCII written as its escape, a code unit each: the table's text is ASCII, its strings the runtime's. One runtime, the same bytes.
//
// Usage: ./tools/node tools/cldr/tables.ts

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compactScales, listConjunctions, percentWords } from '../../services/masker/src/detectors/compactScales.ts';

const TABLE = join(import.meta.dirname, '..', '..', 'services', 'masker', 'src', 'detectors', 'cldrTables.ts');

/** A string as a literal of the table: JSON's, each code unit past printable ASCII as its \u escape. */
const literal = (text: string): string => JSON.stringify(text).replace(/[^\x20-\x7e]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);
const list = (values: readonly string[]): string => values.map((value) => `    ${literal(value)},`).join('\n');

const percent = percentWords();
const text = `// Written by ./tools/node tools/cldr/tables.ts from the runtime's CLDR, as the runtime that runs the masker reads it, never by hand:
// compactScales.test.ts holds each table to the runtime, red where it moves. What compactScales.ts reads of every language, as data.

/** The compact scales of the runtime's CLDR, each writing once, in code point order (compactScales.ts, compactScales). */
export const COMPACT_SCALES: readonly string[] = Object.freeze([
${list(compactScales())}
]);

/** The words the runtime's CLDR writes a percentage with after its number, each with its space, in small letters, each once (compactScales.ts, percentWords). */
export const PERCENT_WORDS_AFTER: readonly string[] = Object.freeze([
${list(percent.after)}
]);

/** Those it writes before the number. */
export const PERCENT_WORDS_BEFORE: readonly string[] = Object.freeze([
${list(percent.before)}
]);

/** The conjunctions the runtime's CLDR writes between a list's two items, in small letters, each once (compactScales.ts, listConjunctions). */
export const LIST_CONJUNCTIONS: readonly string[] = Object.freeze([
${list(listConjunctions())}
]);
`;
writeFileSync(TABLE, text);
console.log(`written: ${TABLE}`);
