// The span every stage of the pipeline reads and hands on, whatever found it: a deterministic detector, the NER, or the
// propagation of a name the NER found to its other occurrences. The stages are pure functions over the text and these.

import { isNameReading, nameTypeOf, type Reading } from '../categories.ts';
import type { EntityType, NameType } from '../entities.ts';
import type { DetectorName, DetectorSpan } from '../detectors/types.ts';
import type { NerSpan } from '../ner/port.ts';

/** A name the model read -- a person, an organization, a place -- or another occurrence of one. */
export type NameCandidate = {
    readonly start: number;
    readonly end: number;
    readonly type: NameType;
    /** 'ner': the model gave it; 'propagated': another occurrence of a surface the model gave, or of its first or last name. */
    readonly source: 'ner' | 'propagated';
    /** The model's score; a propagated span carries the score of the span it was propagated from. */
    readonly score: number;
    /** What the model read it as: the model's span, its own; another occurrence of a surface the model read, that surface's. */
    readonly category?: Reading;
    /**
     * The canonical its identity is minted from, which the resolution gives a final name span (pipeline/spans.ts): the registry's where it
     * knows one of the name's canonicals under the three name types, else the canonical under the type its identity is decided.
     */
    readonly canonical?: string;
    /** The type its tag is written under, which the resolution gives a final name span: the registry's, else its identity's vote. */
    readonly tagType?: NameType;
    /** Read of a card's words by themselves (ner/port.ts, NerSpan.ofCard), or another occurrence of such a reading. */
    readonly ofCard?: true;
    /** Whether `tagType` is what cards' words alone read, or a tag's that is so: a type no context gave, the registry's none either. */
    readonly unsettled?: true;
    /** Read in the URLs' own text (ner/port.ts, NerSpan.fromUrl). */
    readonly fromUrl?: true;
};

/** A value the model read -- an e-mail, a phone, an amount, an identifier, an address or a part of one --, its type its reading's. */
export type ValueCandidate = {
    readonly start: number;
    readonly end: number;
    readonly type: Exclude<EntityType, NameType>;
    readonly source: 'ner';
    readonly score: number;
    readonly category: Reading;
    /** Read in the URLs' own text (ner/port.ts, NerSpan.fromUrl). */
    readonly fromUrl?: true;
};

export type Candidate = (DetectorSpan & { readonly source: 'detector' }) | NameCandidate | ValueCandidate;

export const fromDetector = (span: DetectorSpan): Candidate => ({ ...span, source: 'detector' });
export const fromNer = (span: NerSpan): NameCandidate | ValueCandidate => {
    const mark = span.fromUrl === true ? { fromUrl: true as const } : {};
    return isNameReading(span.category)
        ? { start: span.start, end: span.end, type: nameTypeOf(span.category), source: 'ner', score: span.score, category: span.category, ...mark,
            ...(span.ofCard === true ? { ofCard: true as const } : {}) }
        : { start: span.start, end: span.end, type: span.type as Exclude<EntityType, NameType>, source: 'ner', score: span.score, category: span.category, ...mark };
};

/** Whether a candidate is a name the model read or propagated, which the gates, the propagation and the extension read. */
export const isModelName = (c: Candidate): c is NameCandidate => c.source !== 'detector' && (c.type === 'PERSON' || c.type === 'ORGANIZATION' || c.type === 'LOCATION');

/** The code point that starts at `index`, a surrogate pair whole: a letter outside the BMP is two UTF-16 units. */
export function codePointAt(text: string, index: number): string {
    const cp = text.codePointAt(index);
    return cp === undefined ? '' : String.fromCodePoint(cp);
}
/** The code point that ends at `index`, a surrogate pair whole. */
export function codePointBefore(text: string, index: number): string {
    const low = text.charCodeAt(index - 1);
    const high = text.charCodeAt(index - 2);
    return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? text.slice(index - 2, index) : text.slice(index - 1, index);
}

export type { DetectorName, EntityType };
