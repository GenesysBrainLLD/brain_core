// The sets of hand-written cases the real model's job reads through the real mask(), each beside its pinned outcomes:
// the gold set (services/masker/src/testing/gold/), and the detection set in its two parts
// (services/masker/src/testing/detection/) -- dev, which the detectors are tuned on, and held-out, which is kept out of
// that tuning. One list, in the order the job reads them, for the runner
// (services/masker/src/testing/gold/run.ts), which runs every set, and for the summary's check of the job's account
// (account.ts), which requires every set run whole, every outcome as pinned, but a set the tree leaves out as a private
// dataset (tools/privateDatasets.ts), which both say and neither runs nor requires. A set's forms are the classes its counts
// are kept by. A set that pins its spans over no entity has a new span of its own over none a change of its case, which
// the gold set does not see; a span that grows or moves over such a word is seen by neither.

export type GoldSet = {
    /** The set's name in the report, the account and the summary's line. */
    readonly name: string;
    /** Its cases and its pinned outcomes, from the repository's root. */
    readonly cases: string;
    readonly pinned: string;
    /** The forms a case of the set may have, in the order its counts are kept. */
    readonly forms: readonly string[];
    /** Whether a case's pinned outcome holds the types of its spans over no entity. */
    readonly pinsSpurious: boolean;
};

/** The detection set's forms: one per class of the detection unit. */
export const DETECTION_FORMS: readonly string[] = ['label', 'city', 'heuristic', 'digit', 'cell'];

const GOLD = 'services/masker/src/testing/gold';
const DETECTION = 'services/masker/src/testing/detection';

export const GOLD_SETS: readonly GoldSet[] = [
    {
        name: 'gold', cases: `${GOLD}/cases.json`, pinned: `${GOLD}/pinned.json`, pinsSpurious: false,
        forms: ['review', 'coordinator', 'city', 'address', 'zip', 'apostrophe', 'amount', 'number', 'suffix', 'shape', 'separator'],
    },
    { name: 'detection-dev', cases: `${DETECTION}/dev.json`, pinned: `${DETECTION}/dev.pinned.json`, forms: DETECTION_FORMS, pinsSpurious: true },
    { name: 'detection-held-out', cases: `${DETECTION}/held-out.json`, pinned: `${DETECTION}/held-out.pinned.json`, forms: DETECTION_FORMS, pinsSpurious: true },
];

/** The set of that name; a name of no set throws. */
export function goldSet(name: string): GoldSet {
    const set = GOLD_SETS.find((s) => s.name === name);
    if (set === undefined) throw new Error(`no gold set is named ${JSON.stringify(name)}`);
    return set;
}
