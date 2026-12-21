// Canonical JSON: an object's keys sorted at every level by their UTF-16 code units, no whitespace, a value as JSON
// writes it. It is the one text masked_by is stored and compared as (services/masker/src/maskedBy.ts), and the text the
// NER's configuration is digested from (services/masker/src/ner/model.ts). The NER runtime writes the same text of the
// manifest it loads (services/masker/ner-runtime/server.py, configuration_of) with Python's json, which agrees on every
// value a description holds -- strings, integers, and decimals from 1e-4 to 1e16 -- and model.test.ts holds the
// description to those.

import { createHash } from 'node:crypto';

export function canonicalJson(value: unknown): string {
    if (value === null || typeof value !== 'object') {
        if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('canonical JSON holds a number that is not finite');
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** The sha256 of a text's UTF-8 bytes, in lowercase hex. */
export function sha256Hex(text: string): string {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}
