// What the generation of the ingest by document reads and what it hands the masker, as its stage runner gives them: a document
// version's passages as its first stage stored them, and the one port every text a model generates from masked text goes through
// before it is stored or read by another call. The modules beside this one are pure: brief.ts (stage 2), schemaStep.ts and records.ts
// (stage 3), each driven by its ports, which the runner binds -- this one to the masker's derived.mask -- and the lessons give as doubles.

import type { DerivedText, DerivedTextKeys } from '../../../../../packages/masker-wire/src/index.ts';

/**
 * A line of a table as the cut found it: its cells, and where it lies in its passage's text, [start, end) in characters -- code
 * points, as a record's evidence span counts them (core.memories, memories_evidence_chk), so that a span and a line compare.
 */
export type CutLine = { readonly tableNo: number; readonly lineNo: number; readonly cells: readonly string[]; readonly start: number; readonly end: number };

/**
 * A passage of a document version as stage 1 stored it: masked text, its page, whether it is a table, the namespace of the page write
 * whose dictionary holds its Tier 3 forms, its handles, and its table's lines when it is one.
 */
export type SourcePassage = {
    readonly ordinal: number; readonly page: number; readonly text: string; readonly isTable: boolean; readonly tier3Ns: string;
    readonly tags: readonly string[]; readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[];
    /** The Tier 3 values of its text the masker marked a person's, none where absent: no attribution makes one nobody's (subjects.ts). */
    readonly personalTags?: readonly string[];
    readonly lines: readonly CutLine[];
    /** The entries its page's unit holds: what authenticates its text as a derived masking's source (packages/masker-wire, SourceMacs). */
    readonly entries?: readonly string[];
    /** Its page's unit, its entries counted and not apart: what a typed record of the page is vouched for by (records.ts, typedRows). */
    readonly unit?: { readonly entries: readonly string[]; readonly uncounted: readonly string[] };
};

/**
 * What a derived text came back as from derived.mask: prose masked, or for identifiers whether each holds a masked value, and whether
 * it holds a name the masking keeps in clear; the keys of the names it keeps in clear; and the entries of its vocabulary, what the text
 * shows in clear as the masker answered it, and those of what it keeps on its source's word (packages/masker-wire, DerivedMaskAnswer).
 */
export type DerivedResult = ({ readonly masked: string } | { readonly identifiers: readonly { readonly holdsMasked: boolean; readonly holdsClear: boolean }[] })
    & DerivedTextKeys & { readonly vocabulary: readonly string[]; readonly kept: readonly string[] };

/**
 * A derived write, as the runner hands it back: its namespace (16 hex), and the type of each identity it proposes as the registry held it
 * when derived.mask answered, or as proposed where it held none -- the type its texts were retyped by (derivedWrite.ts) --, none where
 * the port reads no registry, a lesson's double; whatever else the runner saves is opaque here.
 */
export type DerivedWrite = {
    readonly namespace: string;
    readonly types?: ReadonlyMap<string, string>;
    /** The Tier 3 tags of its own the masker marked a person's (derived.mask's tier3Tags), none where absent: no attribution makes one nobody's. */
    readonly personal?: readonly string[];
};

/**
 * The source of a generating call: the masked texts it read and the namespaces of the writes they come from (the runner sends those
 * writes' dictionaries), the stretch of context the caller chooses (a substring of one text, or none), and each text's MAC, the entries
 * its unit holds -- a passage its page's, a leaf of the brief the brief's -- in the texts' order.
 */
export type DerivedSource = { readonly texts: readonly string[]; readonly writes: readonly string[]; readonly context?: string; readonly macs: ReadonlyArray<readonly string[]> };

/** The masking port the runner binds: one derived write per call, every text of it in order. */
export type MaskDerived = (derived: readonly DerivedText[], source: DerivedSource) => Promise<{ readonly results: readonly DerivedResult[]; readonly write: DerivedWrite }>;

/**
 * The port's refusal of a derived write past a bound of the masker's that a smaller write of the same texts may hold -- its content's
 * units or tokens, its identities, its dictionary, its answer --: the caller's to send its texts in smaller writes, or to refuse them.
 */
export class DerivedPastBounds extends Error {
    readonly refusal: string;
    constructor(refusal: string, options?: ErrorOptions) {
        super(`derived.mask refused the write past one of its bounds: ${refusal}`, options);
        this.name = 'DerivedPastBounds';
        this.refusal = refusal;
    }
}
