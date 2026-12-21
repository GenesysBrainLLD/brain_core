// The briefs of a corpus's documents written apart from the product, for the measurement on derived text: the file that
// GB_IDENTITY_SUMMARIES names, outside the repository, one JSON line a document -- its project and id, its brief's title, kind, summary and
// sections, each name the brief writes by its field, its offsets there and its true entity --, read into the answer a world's second stage
// is given for that document and into the truth its derived write is measured on (drive.ts, derived.ts). A line is refused by its number
// alone, never its text: a document twice, a member that is not of its form, a mention past its field or of a kind the bench does not count,
// a brief the stage would not keep as written, whose read would never place its names.

import { readFileSync } from 'node:fs';
import { MAX_KIND_WORDS, MAX_SECTIONS } from '../../services/core/src/ingest/document/brief.ts';
import { cutText, storable } from '../../services/core/src/ingest/document/derived.ts';
import { KINDS, type Kind, type Mention } from './score.ts';

/** Where a brief's name stands: its title, its kind, its summary, or one of its sections, by its index. */
export const FIELDS = ['title', 'kind', 'summary', 'section'] as const;
export type Field = (typeof FIELDS)[number];

/** A name a brief writes: its field, the section's index (0 elsewhere), its UTF-16 offsets in that field, end exclusive, and its true entity. */
export type SummaryMention = { readonly field: Field; readonly index: number; readonly start: number; readonly end: number; readonly entity: string; readonly kind: Kind };

export type Summary = {
    readonly project: string; readonly document: string; readonly title: string; readonly kind: string; readonly summary: string;
    readonly sections: readonly string[]; readonly mentions: readonly SummaryMention[];
};

const isText = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** A line's summary, or null where any member is not of its form. */
function summaryOf(v: unknown): Summary | null {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const s = v as Record<string, unknown>;
    if (!isText(s.project) || !isText(s.document) || !isText(s.title) || !isText(s.kind) || !isText(s.summary)) return null;
    if (!Array.isArray(s.sections) || !s.sections.every(isText) || !Array.isArray(s.mentions)) return null;
    const fieldText = (field: Field, index: number): string | undefined => (field === 'section' ? (s.sections as string[])[index]
        : index === 0 ? s[field] as string : undefined);
    const mentions: SummaryMention[] = [];
    for (const m of s.mentions as unknown[]) {
        if (typeof m !== 'object' || m === null) return null;
        const x = m as Record<string, unknown>;
        if (!(FIELDS as readonly unknown[]).includes(x.field) || !isCount(x.index) || !isCount(x.start) || !isCount(x.end) || !isText(x.entity)) return null;
        if (!(KINDS as readonly unknown[]).includes(x.kind)) return null;
        const text = fieldText(x.field as Field, x.index);
        if (text === undefined || x.end <= x.start || x.end > text.length) return null;
        mentions.push({ field: x.field as Field, index: x.index, start: x.start, end: x.end, entity: x.entity, kind: x.kind as Kind });
    }
    return { project: s.project, document: s.document, title: s.title, kind: s.kind, summary: s.summary, sections: s.sections as string[], mentions };
}

/** The most code points the stage keeps of a brief's title, kind or section, and of its summary (brief.ts, SHORT_TEXT and SUMMARY_TEXT). */
export const BRIEF_TEXT_MOST = { short: 200, summary: 2_000 } as const;

/** Whether the stage keeps a brief's strings as written (brief.ts): each within its bound, its kind's words, its sections' count, none empty. */
function keptAsWritten(s: Summary): boolean {
    const within = (text: string, most: number) => cutText(storable(text), most) === text;
    const words = s.kind.trim().split(/\s+/u).filter((w) => w !== '');
    const { short, summary } = BRIEF_TEXT_MOST;
    return within(s.title, short) && within(s.summary, summary) && within(s.kind, short) && words.length <= MAX_KIND_WORDS
        && words.join(' ') === s.kind && s.sections.length <= MAX_SECTIONS && s.sections.every((x) => within(x, short) && x.trim() !== '');
}

/**
 * The briefs a run is given by the file `path` names, none where it names none: refused where the run would be judged against a base or
 * record one, since their names, registered, are read by the later pages' masking, so that its report is no head's.
 */
export function runBriefs(path: string | undefined, run: { readonly base: string; readonly record: string | null }): ReadonlyMap<string, ReadonlyMap<string, Summary>> | null {
    if (path === undefined || path === '') return null;
    if (run.base !== 'none' || run.record !== null) throw new Error('a run given GB_IDENTITY_SUMMARIES takes GB_IDENTITY_BASE=none and no GB_IDENTITY_RECORD');
    return readSummaries(path);
}

/** The file's summaries, by project and document. */
export function readSummaries(path: string): ReadonlyMap<string, ReadonlyMap<string, Summary>> {
    const out = new Map<string, Map<string, Summary>>();
    readFileSync(path, 'utf8').split('\n').forEach((line, n) => {
        if (line.trim() === '') return;
        let parsed: unknown;
        try { parsed = JSON.parse(line); } catch { throw new Error(`the summaries' line ${n + 1} is no JSON`); }
        const s = summaryOf(parsed);
        if (s === null) throw new Error(`the summaries' line ${n + 1} is not of the form`);
        if (!keptAsWritten(s)) throw new Error(`the summaries' line ${n + 1} holds a brief the stage would not keep as written`);
        const project = out.get(s.project) ?? new Map<string, Summary>();
        if (project.has(s.document)) throw new Error(`the summaries' line ${n + 1} names a document a line before it names`);
        project.set(s.document, s);
        out.set(s.project, project);
    });
    return out;
}

/** The answer a document's brief call is given: its brief as the product's prompt asks for one (brief.ts), no party, term or period. */
export function briefAnswer(s: Summary): Record<string, unknown> {
    return { title: s.title, kind: s.kind, summary: s.summary, parties: [], defined_terms: [], sections: [...s.sections], period: null, attribution: [] };
}

/**
 * A brief's strings in the order the masker reads them as one derived write -- the answer's keys by code point, as the core's textsOf walks
 * them: its kind, each section, its summary, its title --, joined by a line's end, which a read places on as white space; and each of its
 * mentions as a true mention of that text, on the page `brief` of its document.
 */
export function briefText(s: Summary): { readonly strings: readonly string[]; readonly text: string; readonly truth: readonly Mention[] } {
    const strings = [s.kind, ...s.sections, s.summary, s.title];
    const starts: number[] = [];
    let at = 0;
    for (const x of strings) { starts.push(at); at += x.length + 1; }
    const place = (m: SummaryMention): number => (m.field === 'kind' ? 0 : m.field === 'section' ? 1 + m.index : m.field === 'summary' ? 1 + s.sections.length : 2 + s.sections.length);
    const truth = s.mentions.map((m) => ({ project: s.project, doc: s.document, page: 'brief', start: starts[place(m)]! + m.start, end: starts[place(m)]! + m.end, entity: m.entity, kind: m.kind }))
        .sort((a, b) => a.start - b.start || a.end - b.end);
    return { strings, text: strings.join('\n'), truth };
}
