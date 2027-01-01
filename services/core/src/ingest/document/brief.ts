// Stage 2 of the ingest by document, its generation: the brief, the card of a document that every later call reads -- its title, its
// kind, a summary, its parties, the terms it defines, its sections -- and the period the document is of, written by one model call from
// the document's masked passages. The brief is a generated text: every string of it goes through the masker as ONE derived write before
// it is stored or read by a later call, and nothing of the answer is kept that the masker did not hand back. Before the masker the
// answer is held to its shape, and a party is a strict Tier 1 or 2 tag the passages show, or dropped and counted: a party is an
// identity, and a tag no passage shows is one the model made. THE PERIOD is the interval the text states, both bounds or none
// (periods.ts). What the stage stores beside the brief -- its handles, the keys the masker handed back for the texts it stores, the
// attribution of its Tier 3 values (subjects.ts) -- is read off the masker's texts as the registry holds the identities the write
// proposes (derivedWrite.ts; derived.ts, retypingOf). The call is the brief's purpose's (packages/model-client, MODEL_SETTINGS), held to
// BRIEF_SCHEMA; brief.test.ts holds each rule.

import { MAX_CONTENT_UNITS, derivedProse } from '../../../../../packages/masker-wire/src/index.ts';
import type { AnswerSchema, ProjectRef } from '../../../../../packages/model-client/src/index.ts';
import type { ModelCall } from '../../model/ports.ts';
import {
    MASKED_TEXT_RULES, byCodePoint, codePoints, cutAtWord, cutText, entriesOfStored, exactNumbers, handlesOf, isIdentityTag, isPersonTag, keysOfStored, maskBatches,
    rebuild, retypingOf, storable, textsOf, type GeneratingModel,
} from './derived.ts';
import { dayOf, periodOf, type Period } from './periods.ts';
import { attribute, modelAttribution, type AttributionCounts, type ValueSubjects } from './subjects.ts';
import { DerivedPastBounds, type DerivedResult, type DerivedSource, type DerivedWrite, type MaskDerived, type SourcePassage } from './types.ts';

/** The label of the call, with its usage: this prefix and the document's id, never content. */
export const BRIEF_CALLER = 'DocumentBrief_';

/** One attempt's budget: the call reads up to BRIEF_SOURCE_CHARS of a document and writes a card of a few hundred words. */
export const BRIEF_TIMEOUT_MS = 120_000;

/** The most characters of the document the call reads, its page markers among them: the document's start, in its passages' order. */
export const BRIEF_SOURCE_CHARS = 24_000;

/** The document's head the masker's model reads before the brief, as its context: the start of its first passage. */
export const BRIEF_CONTEXT_CHARS = 3_000;

/** The bounds of the brief's lists, as its prompt states them. */
export const MAX_PARTIES = 20;
export const MAX_DEFINED_TERMS = 20;
export const MAX_SECTIONS = 15;

/** The most words a kind is: its genre, in one to three. */
export const MAX_KIND_WORDS = 3;

/** The most characters a text of the brief is given before the masker: a title, a role, a term, a section; and the summary. */
const SHORT_TEXT = 200;
const SUMMARY_TEXT = 2_000;

/** A party of a document: an identity's tag and what it is in the document. */
export type BriefParty = { readonly tag: string; readonly role: string };

/** A term the document defines or uses for a party, and what it stands for: a tag, or a few words. */
export type DefinedTerm = { readonly term: string; readonly refers_to: string };

/** A document's brief as core.documents.brief holds it: its six keys and no other (documents_brief_chk). */
export type DocumentBrief = {
    readonly title: string;
    readonly kind: string;
    readonly summary: string;
    readonly parties: readonly BriefParty[];
    readonly defined_terms: readonly DefinedTerm[];
    readonly sections: readonly string[];
};

/** A document's period: both its ends, the day after the last one exclusive, and its label (documents_period_chk). */
export type DocumentPeriod = Period & { readonly from: string; readonly to: string };

export type BriefCounts = {
    /** The passages the call read, and whether the last of them was cut at BRIEF_SOURCE_CHARS. */
    readonly passagesRead: number;
    readonly cut: boolean;
    /** 1 when the answer was no brief: not an object, or a title, a kind or a summary that is no string. */
    readonly unusable: number;
    /** Parties whose tag is no strict Tier 1 or 2 tag the passages show, before the masker or after it. */
    readonly partiesDropped: number;
    /** Entries past a list's bound, and entries of no shape. */
    readonly beyondBound: number;
    readonly entriesDropped: number;
    /** A kind of more than MAX_KIND_WORDS words, cut to them. */
    readonly kindCut: number;
    /** A period stated and not kept: a bound that is no date, one the masker masked, an end before its start, one end only, no label. */
    readonly periodDropped: number;
    /** A day of issue stated and not kept: no day, a month or a year, or one the masker masked. */
    readonly issuedDropped: number;
    readonly subjects: AttributionCounts | null;
};

/** What a version's second stage left of its brief, by why, as its row holds it (core.documents.brief_residue): each a count. */
export type BriefResidue = {
    /** 1 where no brief was asked of the model: the source its call would read is past the masker's budget for one. */
    readonly unread: number;
    /** 1 where the answer was no brief (BriefCounts' unusable). */
    readonly dropped: number;
    /** 1 where the masker refused the brief at every size, its title, kind and summary alone without its context: no brief. */
    readonly tooLong: number;
    /** 1 where the brief was masked without the document's head as its context, which held it past the masker's bounds. */
    readonly bare: number;
    /** The brief's entries left out to hold it within the masker's bounds: its sections, terms and parties from the last, then its period. */
    readonly cut: number;
    /**
     * 1 where no brief was asked: the version is a memory said, its speaker's statement, which is its own summary and its day its writtenAt;
     * or a typed write, whose records are its own (stageTwo.ts).
     */
    readonly said: number;
};

export type BriefResult = {
    /** The brief, masked as its source was; null when the answer was none, and then nothing else is. */
    readonly brief: DocumentBrief | null;
    readonly period: DocumentPeriod | null;
    /** The day the document says it was issued, YYYY-MM-DD, or the day of a one-day period where it says none; null where it states neither. */
    readonly issued: string | null;
    /** Who each Tier 3 value of the brief belongs to (core.value_subjects_ok); null when the brief names no person. */
    readonly valueSubjects: ValueSubjects | null;
    /**
     * The Tier 3 values of the brief's stored texts marked a person's -- by its own write, or by the page whose value it copies --, each
     * once in code point order: saved with the brief, so that a record that copies one never makes it nobody's (records.ts).
     */
    readonly personalTags: readonly string[];
    /** The strict Tier 1 and 2 tags of the brief's texts and its period's label, each once, in code point order. */
    readonly tags: readonly string[];
    /** The keys the masker handed back for the texts the brief stores -- its own and its period's label --, each once, in code point order. */
    readonly erasureKeys: readonly string[];
    readonly pieceKeys: readonly string[];
    /** The entries of the vocabulary of those texts, as the masker answered them (derived.ts, entriesOfStored). */
    readonly vocabulary: { readonly entries: readonly string[]; readonly uncounted: readonly string[] };
    /** The derived write the brief's texts were masked as; null when there was no brief to mask. */
    readonly write: DerivedWrite | null;
    readonly counts: BriefCounts;
    /** What of the brief was refused or cut to hold it within the masker's bounds, and why. */
    readonly residue: BriefResidue;
};

const text = { type: 'string' } as const;

/** The brief's answer, held strictly: every member required, and the period an object or null. */
export const BRIEF_SCHEMA: AnswerSchema = Object.freeze({
    name: 'document_brief',
    schema: Object.freeze({
        type: 'object', additionalProperties: false,
        required: ['title', 'kind', 'summary', 'parties', 'defined_terms', 'sections', 'period', 'issued', 'attribution'],
        properties: {
            title: text,
            kind: text,
            summary: text,
            parties: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['tag', 'role'], properties: { tag: text, role: text } } },
            defined_terms: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['term', 'refers_to'], properties: { term: text, refers_to: text } } },
            sections: { type: 'array', items: text },
            period: {
                anyOf: [
                    { type: 'object', additionalProperties: false, required: ['from', 'to', 'label'], properties: { from: text, to: text, label: text } },
                    { type: 'null' },
                ],
            },
            issued: { type: ['string', 'null'] },
            attribution: {
                type: 'array',
                items: { type: 'object', additionalProperties: false, required: ['value', 'subjects'], properties: { value: text, subjects: { type: 'array', items: text } } },
            },
        },
    }),
});

/** What the call read of the document: its text with the page markers, and each passage as it read it, the last perhaps cut. */
export function documentText(passages: readonly SourcePassage[], bound: number): { readonly text: string; readonly read: readonly SourcePassage[]; readonly cut: boolean } {
    let out = '';
    let page: number | null = null;
    const read: SourcePassage[] = [];
    for (const passage of passages) {
        const marker = passage.page === page ? '' : `${out === '' ? '' : '\n\n'}=== Page ${passage.page} ===\n`;
        const gap = out === '' || marker !== '' ? '' : '\n\n';
        const room = bound - codePoints(out) - codePoints(marker) - codePoints(gap);
        if (room <= 0) return { text: out, read, cut: true };
        const shown = cutAtWord(passage.text, room);
        if (shown !== '') {
            out += marker + gap + shown;
            page = passage.page;
            read.push(shown === passage.text ? passage : { ...passage, text: shown });
        }
        if (shown !== passage.text) return { text: out, read, cut: true };
    }
    return { text: out, read, cut: false };
}

/** The prompt of the brief's call: the masked text's rules, the document as the call reads it, and the answer it asks for. */
export function briefPrompt(document: string, cut: boolean): string {
    return [
        'You write the brief of one document for an organisation\'s memory: a short card that every later reading of the document starts',
        'from, so that a page is read knowing what the whole document is about, who takes part in it and what its terms stand for.',
        '',
        MASKED_TEXT_RULES,
        '',
        'THE DOCUMENT, its pages in order, each starting with a line "=== Page N ===":',
        document,
        ...(cut ? ['', '(The document goes on past this point: write the brief from what is shown.)'] : []),
        '',
        'Answer with one JSON object:',
        '- "title": the document\'s title, in a few words, tags copied as written;',
        `- "kind": its genre, in one to ${MAX_KIND_WORDS} words: a lease, an annual report, the minutes of a meeting;`,
        '- "summary": two to four sentences on what the document states or decides;',
        `- "parties": the persons and organisations the document is about, at most ${MAX_PARTIES}, each {"tag": its tag exactly as the text`,
        '  writes it, "role": what it is in the document, in a few words};',
        `- "defined_terms": at most ${MAX_DEFINED_TERMS}, each {"term": a term the document defines or uses for one of its parties, as it`,
        '  writes it ("the Tenant", "the Company", "we"), "refers_to": the tag it stands for, or a few words};',
        `- "sections": the titles of the document's main sections, at most ${MAX_SECTIONS};`,
        '- "period": the period the document covers, as the text states it, or null when it covers none of its own: {"from": its first',
        '  day, "to": its last day, each as YYYY-MM-DD -- or, where the text gives it relative to its own day, a signed count and a calendar',
        '  unit, "-1 week" last week, "-1 month" last month --, "label": how the text names the period}. A fiscal year is the interval the text',
        '  states, never a calendar year: a year that ended on 28 February 2022 is from 2021-03-01 to 2022-02-28. A letter or a notice',
        '  covers no period for being dated: its day is "issued";',
        '- "issued": the day the document says it was issued, dated, signed, sent or published, as YYYY-MM-DD, or null when it states',
        '  no such day;',
        '- "attribution": for each tag of an amount, an address or a date of birth that the brief writes, {"value": the tag, "subjects":',
        '  the tags of the persons it belongs to, or ["nobody"] when it belongs to no person, as an organisation\'s turnover}.',
    ].join('\n');
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A string of the answer as a text a row holds, cut to its bound; null for what is no string. */
const textOf = (value: unknown, max: number): string | null => (typeof value === 'string' ? cutText(storable(value), max) : null);

/** The members of a list of the answer that `read` keeps, at most `max`; what lies past the bound, and what `read` refuses, counted. */
function listOf<T>(value: unknown, max: number, read: (entry: unknown) => T | null, counts: { beyondBound: number; entriesDropped: number }): T[] {
    if (!Array.isArray(value)) return [];
    const out: T[] = [];
    for (const entry of value) {
        const one = read(entry);
        if (one === null) counts.entriesDropped += 1;
        else if (out.length >= max) counts.beyondBound += 1;
        else out.push(one);
    }
    return out;
}

/** The brief before the masker: its texts as the call wrote them, its lists and its period held to their shape. */
type Generated = {
    readonly title: string; readonly kind: string; readonly summary: string; readonly parties: readonly BriefParty[];
    readonly defined_terms: readonly DefinedTerm[]; readonly sections: readonly string[];
    readonly period: { readonly from: string; readonly to: string; readonly label: string } | null;
    readonly issued: string | null;
};

/** The brief with its last `n` entries left out, in the order the masker's bounds take them: sections, terms, parties, each from its last, then its period, its day. */
function trimmed(brief: Generated, n: number): Generated {
    let left = n;
    const taken = <T>(list: readonly T[]): readonly T[] => {
        const kept = list.slice(0, Math.max(0, list.length - left));
        left = Math.max(0, left - list.length);
        return kept;
    };
    const sections = taken(brief.sections);
    const definedTerms = taken(brief.defined_terms);
    const parties = taken(brief.parties);
    return { ...brief, sections, defined_terms: definedTerms, parties, period: left > 0 ? null : brief.period, issued: left > 1 || (left > 0 && brief.period === null) ? null : brief.issued };
}

/**
 * The brief masked as ONE derived write within the masker's bounds, as a section's records are (records.ts, maskedInChunks): without its
 * context where its units are past them with it, or the masker refused it with it; then within half of what it refused, its entries cut
 * from the last (trimmed); its title, kind and summary alone refused bare, no brief (null). What it did counted in `residue`.
 */
async function maskedWithin(maskDerived: MaskDerived, generated: Generated, source: DerivedSource, context: string, residue: { bare: number; cut: number }): Promise<{
    readonly brief: Generated; readonly results: readonly DerivedResult[]; readonly write: DerivedWrite;
} | null> {
    const cuttable = generated.sections.length + generated.defined_terms.length + generated.parties.length + (generated.period === null ? 0 : 1) + (generated.issued === null ? 0 : 1);
    const units = (cut: number, withContext: boolean) => derivedProse(withContext ? context : undefined, textsOf(trimmed(generated, cut)).map((t) => t.text)).length;
    let budget = MAX_CONTENT_UNITS;
    let bare = false;
    let cut = 0;
    for (;;) {
        const withContext = !bare && units(cut, true) <= budget;
        while (!withContext && cut < cuttable && units(cut, false) > budget) cut += 1;
        if (units(cut, withContext) > MAX_CONTENT_UNITS) return null;
        const brief = trimmed(generated, cut);
        try {
            const { batches: [results = []], write } = await maskBatches(maskDerived, [textsOf(brief)], withContext ? { ...source, context } : source);
            residue.bare = withContext ? 0 : 1;
            residue.cut = cut;
            return { brief, results, write };
        } catch (error) {
            if (!(error instanceof DerivedPastBounds)) throw error;
            if (withContext) bare = true;
            else if (cut < cuttable) budget = Math.floor(units(cut, false) / 2);
            else return null;
        }
    }
}

/**
 * The brief of the document whose passages, in order, are `input.passages`: one model call, unless it is a memory said (`input.said`), or its
 * source is past the masker's budget (`ports.sourceWithin`), its answer held to its shape, its texts masked as ONE derived write within the
 * masker's bounds (maskedWithin), and the rows' columns of the brief read off what the masker handed back.
 */
export async function generateBrief(
    ports: { readonly model: GeneratingModel; readonly maskDerived: MaskDerived; readonly sourceWithin: (source: Pick<DerivedSource, 'texts' | 'writes' | 'macs'>) => boolean },
    input: { readonly passages: readonly SourcePassage[]; readonly documentId: string; readonly project: ProjectRef | null; readonly said?: boolean },
): Promise<BriefResult> {
    const ordered = [...input.passages].sort((a, b) => a.ordinal - b.ordinal);
    const { text: document, read, cut } = documentText(ordered, BRIEF_SOURCE_CHARS);
    const counts = {
        passagesRead: read.length, cut, unusable: 0, partiesDropped: 0, beyondBound: 0, entriesDropped: 0, kindCut: 0, periodDropped: 0, issuedDropped: 0,
        subjects: null as AttributionCounts | null,
    };
    const residue = { unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 };
    const none = (): BriefResult => ({
        brief: null, period: null, issued: null, valueSubjects: null, personalTags: [], tags: [], erasureKeys: [], pieceKeys: [], vocabulary: { entries: [], uncounted: [] }, write: null, counts,
        residue,
    });
    if (read.length === 0) return none();
    // A memory said, its speaker's statement: its words are its summary and its day its writtenAt, so no brief is asked, whatever its length.
    if (input.said === true) {
        residue.said = 1;
        return none();
    }
    // The source the masker reads of the brief: the passages the call read, and the writes they come from, weighed before the call.
    const sourceTexts = read.map((p) => p.text);
    // Each text's MAC, its page's entries: a passage cut where a word ends shows no phrase its page does not.
    const macs = read.map((p) => p.entries ?? []);
    const sent = new Set(read.map((p) => p.tier3Ns));
    if (!ports.sourceWithin({ texts: sourceTexts, writes: [...sent], macs })) {
        residue.unread = 1;
        return none();
    }

    const call: ModelCall = {
        caller: `${BRIEF_CALLER}${input.documentId}`, purpose: 'brief', prompt: briefPrompt(document, cut), model: null, temperature: null,
        timeoutMs: BRIEF_TIMEOUT_MS, schema: BRIEF_SCHEMA, ...(input.project === null ? {} : { project: input.project }),
    };
    const answer = exactNumbers(await ports.model.completeJson(call));
    if (!isRecord(answer)) {
        counts.unusable = 1;
        residue.dropped = 1;
        return none();
    }
    const title = textOf(answer.title, SHORT_TEXT);
    const kindWritten = textOf(answer.kind, SHORT_TEXT);
    const summary = textOf(answer.summary, SUMMARY_TEXT);
    if (title === null || kindWritten === null || summary === null) {
        counts.unusable = 1;
        residue.dropped = 1;
        return none();
    }
    const kindWords = kindWritten.trim().split(/\s+/u).filter((w) => w !== '');
    if (kindWords.length > MAX_KIND_WORDS) counts.kindCut = 1;
    const kind = kindWords.slice(0, MAX_KIND_WORDS).join(' ');

    // A party is an identity the passages the call read show, by its strict tag.
    const shown = new Set(handlesOf(sourceTexts).tags);
    const parties: BriefParty[] = [];
    for (const entry of Array.isArray(answer.parties) ? answer.parties : []) {
        const tag = isRecord(entry) && typeof entry.tag === 'string' ? entry.tag.trim() : null;
        if (tag === null || !isIdentityTag(tag) || !shown.has(tag)) {
            counts.partiesDropped += 1;
            continue;
        }
        const role = textOf((entry as Record<string, unknown>).role, SHORT_TEXT) ?? '';
        if (parties.some((p) => p.tag === tag && p.role === role)) continue;
        if (parties.length >= MAX_PARTIES) counts.beyondBound += 1;
        else parties.push({ tag, role });
    }
    const defined_terms = listOf(answer.defined_terms, MAX_DEFINED_TERMS, (entry) => {
        if (!isRecord(entry)) return null;
        const term = textOf(entry.term, SHORT_TEXT);
        const refersTo = textOf(entry.refers_to, SHORT_TEXT);
        return term === null || term.trim() === '' || refersTo === null ? null : { term, refers_to: refersTo };
    }, counts);
    const sections = listOf(answer.sections, MAX_SECTIONS, (entry) => {
        const section = textOf(entry, SHORT_TEXT);
        return section === null || section.trim() === '' ? null : section;
    }, counts);
    let period: { from: string; to: string; label: string } | null = null;
    if (isRecord(answer.period)) {
        const from = textOf(answer.period.from, SHORT_TEXT);
        const to = textOf(answer.period.to, SHORT_TEXT);
        const label = textOf(answer.period.label, SHORT_TEXT);
        if (from !== null && to !== null && label !== null) period = { from, to, label };
        else counts.periodDropped = 1;
    } else if (answer.period !== null && answer.period !== undefined) {
        counts.periodDropped = 1;
    }
    const issuedWritten = answer.issued === null || answer.issued === undefined ? null : textOf(answer.issued, SHORT_TEXT);
    if (issuedWritten === null && answer.issued !== null && answer.issued !== undefined) counts.issuedDropped = 1;

    // Every text of the brief through the masker, as one derived write within its bounds: the passages the call read are its source.
    const within = await maskedWithin(ports.maskDerived, { title, kind, summary, parties, defined_terms, sections, period, issued: issuedWritten }, { texts: sourceTexts, writes: [...sent], macs },
        cutText((read[0] as SourcePassage).text, BRIEF_CONTEXT_CHARS), residue);
    if (within === null) {
        residue.tooLong = 1;
        return none();
    }
    const { results, write } = within;
    const masked = rebuild(within.brief, results);
    // The texts came back retyped by the registry's types (derivedWrite.ts); a tag the model copied of the source is read so too.
    const retype = retypingOf(write);

    // A party whose tag the masker did not hand back as that tag is no party.
    const keptParties = masked.parties.filter((p, i) => {
        const asked = within.brief.parties[i];
        const same = asked !== undefined && p.tag === retype(asked.tag) && isIdentityTag(p.tag);
        if (!same) counts.partiesDropped += 1;
        return same;
    });
    // The day of issue is a day the masker handed back as one, the day a period the text gives relative to its own is placed on.
    const issued = masked.issued === null ? null : dayOf(masked.issued);
    if (issued === null && masked.issued !== null) counts.issuedDropped = 1;
    let documentPeriod: DocumentPeriod | null = null;
    if (masked.period !== null) {
        const p = periodOf(masked.period.from, masked.period.to, masked.period.label, issued);
        if (p !== null && p.from !== null && p.to !== null) documentPeriod = { from: p.from, to: p.to, label: p.label };
        else counts.periodDropped = 1;
    }
    const brief: DocumentBrief = {
        title: masked.title, kind: masked.kind, summary: masked.summary, parties: keptParties, defined_terms: masked.defined_terms, sections: masked.sections,
    };
    const stored = [...textsOf(brief).map((t) => t.text), ...(documentPeriod === null ? [] : [documentPeriod.label])];
    const handles = handlesOf(stored);
    // A value a page of the version marked a person's, which the brief copies, or one the brief's own write marked so, is never nobody's,
    // whatever the model says (subjects.ts).
    const personal: ReadonlySet<string> = new Set([...input.passages.flatMap((p) => p.personalTags ?? []), ...(write.personal ?? [])]);
    const attributed = attribute({
        values: handles.tier3.map((t) => t.tag), persons: handles.tags.filter(isPersonTag), model: modelAttribution(answer.attribution, retype), personal,
    });
    counts.subjects = attributed.counts;
    // A value of more persons than a subject list holds is written unowned: the brief is the document's, never refused.
    const valueSubjects = attributed.valueSubjects === null ? null
        : Object.fromEntries(Object.entries(attributed.valueSubjects).map(([v, s]) => [v, attributed.pastTheBound.includes(v) ? 'unowned' as const : s]));
    const personalTags = [...new Set(handles.tier3.map((t) => t.tag).filter((tag) => personal.has(tag)))].sort(byCodePoint);
    return {
        brief, period: documentPeriod, issued, valueSubjects, personalTags, tags: handles.tags, ...keysOfStored(masked, results, stored), vocabulary: entriesOfStored(results, stored),
        write, counts, residue,
    };
}
