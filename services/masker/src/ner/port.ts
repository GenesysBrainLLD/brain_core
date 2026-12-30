// The seam between the pipeline and the model that reads the text. The pipeline asks for the spans of some texts -- the windows of one
// input, cut by services/masker/src/ner/windows.ts -- each with what the model read it as; behind the seam is the model, wherever it
// runs, or the double the suites run on (services/masker/src/ner/testing/). The model reads clear text, inside the masker and nowhere else.
//
// A failure is a rejection, never an empty answer: a model that could not read a text has found nothing in it, and an
// empty list in its place would let every name of that text through in clear.

import type { Reading } from '../categories.ts';
import type { EntityType } from '../entities.ts';

/** One span the model gave: UTF-16 code units of the text it was given, end exclusive, its score at or past its label's threshold. */
export type NerSpan = {
    readonly start: number;
    readonly end: number;
    /** The tag type its reading is written under (categories.ts, TAG_TYPE). */
    readonly type: EntityType;
    /** What the model read it as: a privacy category, or a postal address whole (categories.ts). */
    readonly category: Reading;
    readonly score: number;
    /**
     * Read in the URLs' own text, not in a window (ner/windows.ts, THE URLS' OWN TEXT): out of the text's context, it is taken only where
     * nothing else stands and moves nothing outside its URL (pipeline/spans.ts, THE NAMES INSIDE URLS).
     */
    readonly fromUrl?: true;
    /**
     * Read of the words of a card by themselves (pipeline/alone.ts): a name, whose type no text around it says. Any reading in a context types
     * its identity over it, and where none does, that type settles nothing for the project (pipeline/spans.ts, `unsettled`).
     */
    readonly ofCard?: true;
};

/** What masked_by records of the model: a change of any of these is another masker. */
export type NerIdentity = {
    /** The model's name where its weights were taken, e.g. a Hugging Face repository. */
    readonly model: string;
    /** The exact revision of the weights: a commit, never a branch. */
    readonly revision: string;
    /** The lowest score a span is given at: each label's own threshold is at or past it (ner/model.ts). */
    readonly threshold: number;
    /** A version of what the model is asked: its labels, how they are phrased, and what each reads. */
    readonly labels: string;
    /** Where it runs and on what: the runtime, its version, the device. */
    readonly runtime: string;
};

/** The model did not answer: it is not loaded, or what carries the call to it failed. */
export class NerUnavailable extends Error {
    constructor() {
        super('ner_unavailable');
        this.name = 'NerUnavailable';
    }
}
Object.freeze(NerUnavailable.prototype);
Object.freeze(NerUnavailable);

/** The call's signal was aborted before the model answered: its deadline passed, or its caller gave up. */
export class NerTimedOut extends Error {
    constructor() {
        super('ner_timeout');
        this.name = 'NerTimedOut';
    }
}
Object.freeze(NerTimedOut.prototype);
Object.freeze(NerTimedOut);

/** The model will not read this input as given: longer than it takes, or of a form it refuses. A second call meets the same. */
export class NerRefused extends Error {
    constructor() {
        super('ner_refused');
        this.name = 'NerRefused';
    }
}
Object.freeze(NerRefused.prototype);
Object.freeze(NerRefused);

export interface NerPort {
    readonly identity: NerIdentity;
    /**
     * The longest text one call reads whole, in UTF-16 code units. A longer one is refused (NerRefused) and never cut
     * short in silence: what a model truncates it does not see, and what it does not see stays in clear. The windows
     * keep under it.
     */
    readonly maxChars: number;
    /**
     * The spans of each text, in the order given, as the model gives them: every reading past its label's threshold, two readings of one
     * stretch both ("Jordan", a person and a city), but a value's that is the very words its label asks by (model.ts, saysItsLabel). An
     * occurrence the model does not mark is simply absent, and the pipeline propagates a name to its other occurrences. Rejects with
     * NerUnavailable, NerTimedOut or NerRefused; never resolves in place of a failure.
     */
    detect(texts: readonly string[], signal: AbortSignal): Promise<readonly (readonly NerSpan[])[]>;
}
