// What the start writes, held to the key (packages/model-client, ApiKey.appearsIn): a line that holds a run of it is withheld,
// and says so, whatever made it -- a setting the operator gave, an answer's word, a sum of counts or a cost made of counts each
// kept on its own, since a check of each count alone misses a run of the key split across two of them, which their sum writes
// whole. What stands in a withheld line's place is a constant of this module: it holds a key only where the key, shorter than
// the run and so looked for whole, is a word of it, which no answer told.

import type { ApiKey } from '../../packages/model-client/src/index.ts';

/** What stands in a line's place when it holds a run of the key. */
export const WITHHELD = 'a line withheld: it held a run of the key';

/** `write`, each line of whose text that holds a run of `key` is withheld. */
export function heldToTheKey(key: Pick<ApiKey, 'appearsIn'>, write: (text: string) => void): (text: string) => void {
    return (text) => write(text.split('\n').map((line) => (key.appearsIn(line) ? WITHHELD : line)).join('\n'));
}
