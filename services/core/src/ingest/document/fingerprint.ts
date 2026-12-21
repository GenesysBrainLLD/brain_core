// The fingerprint of the source a version's first stage stored: the SHA-256 of its passages, written by the first stage's transition
// on the document's row (core.documents.source_fingerprint), named by every later stage and carried by every record under the net
// (memories_source_fk). The first stage computes it here from the passages it is about to write, since its transition is its
// transaction's first statement; at the commit core.fingerprint_holds reads the stored passages back through core.source_fingerprint
// and refuses a first stage whose fingerprint is not theirs (GB011). One recipe, which this file and core.source_fingerprint's body
// each compute -- cut.test.ts holding this file to it byte for byte, stageNets.test.ts the function, through the suites' copy
// (testing/sourceFingerprint.ts) --: for each passage in ascending ordinal, `ordinal TAB page TAB ('t' | 'f') TAB
// length in code points TAB text NEWLINE`, as UTF-8, its SHA-256 in lowercase hex; the length before the text makes it one to one, so
// that a text holding a tab or a newline cannot pass for two passages.

import { createHash } from 'node:crypto';
import { codePoints } from './derived.ts';

/** What of a passage the fingerprint reads. */
export type FingerprintedPassage = { readonly ordinal: number; readonly page: number; readonly isTable: boolean; readonly text: string };

/** The source fingerprint of a version's passages, as core.source_fingerprint computes it from their rows. */
export function sourceFingerprint(passages: readonly FingerprintedPassage[]): string {
    const hash = createHash('sha256');
    for (const p of [...passages].sort((a, b) => a.ordinal - b.ordinal)) {
        hash.update(`${p.ordinal}\t${p.page}\t${p.isTable ? 't' : 'f'}\t${codePoints(p.text)}\t${p.text}\n`, 'utf8');
    }
    return hash.digest('hex');
}
