// The texts the masker's lessons read that the public snapshot leaves out, each under its lesson's name (privateTexts.json, a private
// dataset: tools/privateDatasets.txt). A lesson reads them through closedRead (detection/closedRead.ts), skipped where the tree leaves
// them out, and runs on them wherever the private datasets are.

import { readFileSync } from 'node:fs';

export type PrivateTexts = {
    /** A form: its text, the town and the postcode the model reads in it, the label between them, and a line that writes the three as one. */
    readonly decision: { readonly text: string; readonly town: string; readonly postcode: string; readonly label: string; readonly line: string };
    /** A sheet under a free label in camel case, and what the reading asks of its rows. */
    readonly freeLabel: { readonly text: string; readonly asked: readonly string[] };
    /** The values read as data that stand in the detection set's held-out part, each its set, its case, the value and its type. */
    readonly heldOut: {
        readonly data: ReadonlyArray<readonly [string, string, string, string]>;
        readonly blind: ReadonlyArray<readonly [string, string, string, string]>;
    };
};

/** The texts, read whole; where the file is not there, the reading throws as readFileSync does. */
export function privateTexts(): PrivateTexts {
    return JSON.parse(readFileSync(new URL('./privateTexts.json', import.meta.url), 'utf8')) as PrivateTexts;
}
