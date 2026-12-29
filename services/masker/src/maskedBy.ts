// The stamp masked_by: what masked a family, and against what state of its project, on every family the masker writes, so that two
// maskers are told apart and a query can list the texts an older one masked; no code masks a stored text again. Its one canonical text,
// JSON with its keys sorted at every level and no whitespace, makes two stamps one masker only when they are equal byte for byte; each
// field is one whose change masks a text otherwise or mints other ids (maskedBy.test.ts holds each).
// The pipeline's version is raised by hand, since no stamp sees code it was not told about; what the detectors read as data is a field.
// The root's generation and the registry's are the project's state a masking read, no version of the pipeline's: two writes stamped with
// one registry's generation read one published state of its classes, the known identities handed beside it data no generation fixes. The
// core reads it in a request's first statement and hands it to every masking, the edge's through its admission (packages/masker-wire,
// RegistryGeneration): null only where a masking runs with no core behind it, as the benchmark and the pipeline's own lessons run one. A
// derived write's stamp adds its rules and its placeholders; the writes it comes from and its call are its provenance's (calls/derivedMask.ts).

import { canonicalJson } from './canonicalJson.ts';
import { TAG_SCHEMA } from './entities.ts';
import type { NerIdentity } from './ner/port.ts';
import { configurationOf, NER_MODEL, type NerDescription } from './ner/model.ts';
import { DETECTORS_DATA, type DetectorsData } from './detectors/index.ts';
import { profileStamp, type Profile } from './categories.ts';

/**
 * The pipeline's version: written by hand, raised with every change of what the pipeline masks, so that the stamp tells two maskers apart;
 * a change made before its version reaches `main`, no write masked under it yet, keeps it. The profile a write was masked under is stamped
 * beside it, its version and the categories it switched off.
 */
export const PIPELINE_VERSION = 'pipeline/12';

/** The one locale this masker reads. */
export const LOCALE = 'en';

export type PrivacyFilterIdentity = { readonly model: string; readonly revision: string };

/** The windows the NER reads, in UTF-16 code units and in the model's tokens: the shape of ner/windows.ts's WindowPlan. */
export type WindowPlan = { readonly width: number; readonly overlap: number; readonly widthTokens: number; readonly overlapTokens: number };

/** The model as the stamp records it: the port's identity and the digest of the pinned model's description. */
export type StampedNer = NerIdentity & { readonly configuration: string };

export type MaskedBy = {
    readonly schema: typeof TAG_SCHEMA;
    readonly pipeline: string;
    readonly ner: StampedNer;
    readonly privacyFilter: PrivacyFilterIdentity | null;
    readonly detectors: DetectorsData;
    readonly locale: typeof LOCALE;
    readonly windows: WindowPlan;
    readonly rootGeneration: number;
    /** The registry's generation the masking read, or null where the core named none. */
    readonly registryGeneration: number | null;
    /** A derived write's rules and placeholders; a write of a family has none. */
    readonly derived?: { readonly rules: string; readonly placeholders: Readonly<Record<string, string>> };
    /** The project's masking profile the masking ran under, as the core handed it: its version, and the categories it switches off. */
    readonly profile: { readonly version: number; readonly off: readonly string[] };
    /**
     * A question's rules (pipeline/question.ts, QUESTION_RULES), and the digest of the summary the core handed, which decided what of it
     * stands in clear and under which tag ('none' where none came). A write has none.
     */
    readonly question?: { readonly rules: string; readonly summary: string };
};

/**
 * The stamp of this masker, given the model it runs, its privacy filter if any, the windows it reads, the generation of
 * the root it masks under, the registry's it read (null, none named), and the pinned model's description (NER_MODEL
 * unless a suite hands another, to see the stamp change).
 */
export function maskedBy(ner: NerIdentity, privacyFilter: PrivacyFilterIdentity | null, windows: WindowPlan, rootGeneration: number, registryGeneration: number | null,
    profile: Profile, model: NerDescription = NER_MODEL): MaskedBy {
    return {
        schema: TAG_SCHEMA,
        pipeline: PIPELINE_VERSION,
        ner: {
            model: ner.model, revision: ner.revision, threshold: ner.threshold, labels: ner.labels, runtime: ner.runtime,
            configuration: configurationOf(model),
        },
        privacyFilter: privacyFilter === null ? null : { model: privacyFilter.model, revision: privacyFilter.revision },
        detectors: DETECTORS_DATA,
        locale: LOCALE,
        windows: { width: windows.width, overlap: windows.overlap, widthTokens: windows.widthTokens, overlapTokens: windows.overlapTokens },
        rootGeneration,
        registryGeneration,
        profile: profileStamp(profile),
    };
}

/** The stamp's one text: what is stored, and what two stamps are compared on. */
export function stampText(stamp: MaskedBy): string {
    return canonicalJson(stamp);
}
