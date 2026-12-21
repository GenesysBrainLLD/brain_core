// The fingerprint of a document's passages as core.source_fingerprint computes it (services/core/db/source_fingerprint.sql), in
// TypeScript, for the suites' rows: a first stage stores it in its transition, before its passages are written, and the commit holds
// the two equal (core.fingerprint_holds, GB011). The stage's writer computes the same bytes; stageNets.test.ts holds this recipe
// to the function's on the texts where the two could part -- a tab or a line feed in a text, a character outside the basic plane, ten
// passages and more, none.

import { createHash } from 'node:crypto';

/** A passage as its fingerprint reads it: its place, its page, whether it is a table, and its text. */
export type FingerprintedPassage = { readonly ordinal: number; readonly page: number; readonly isTable: boolean; readonly text: string };

/**
 * The SHA-256, in lowercase hex, of the UTF-8 bytes of each passage's line in ascending ordinal -- its ordinal, its page, 't' or 'f',
 * its text's length in code points and its text, joined by tabs, ended by a line feed --, the lines concatenated: the empty string for
 * none.
 */
export function sourceFingerprint(passages: readonly FingerprintedPassage[]): string {
    const lines = [...passages].sort((a, b) => a.ordinal - b.ordinal)
        .map((p) => `${p.ordinal}\t${p.page}\t${p.isTable ? 't' : 'f'}\t${[...p.text].length}\t${p.text}\n`);
    return createHash('sha256').update(lines.join(''), 'utf8').digest('hex');
}
