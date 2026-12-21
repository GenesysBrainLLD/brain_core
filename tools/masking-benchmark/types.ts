// Two readings of a text's stored masking -- its final spans with their tags and the model's own spans as the windows gave them --
// against the text's ground truth, never a type the masker's spans give as the truth:
// A NAME'S TYPE (typeRowsOf). Each name of the truth (a person, an organisation, a place) masked or in part: the type its TAG carries (a
// reader's, a model's, `tagTypeOf`), the type the MODEL read in context at that occurrence (its own span over the name, the widest), and
// where the tag's type came from: a name's canonical is typed once in a write (services/masker/src/pipeline/mask.ts), the registry's saved
// type when the route handed it (`registry`), else its first span's reading in context (`context:model`); a tag of a value's type (an
// amount, a phone, an identifier...) is a value's (`detector-value`), a detector's or the model's.
// THE DATES (datesOf). Each date -- a date of birth of the truth or a date a case keeps in clear as a control -- by the amount rule's span
// over it (the rule reads a sum, and a date written as one is its excess) and what the final masking put there.

import { NAME_TYPES, type EntityType, type NameType } from '../../services/masker/src/entities.ts';
import type { NerSpan } from '../../services/masker/src/ner/port.ts';
import { detectAll, type DetectorSpan } from '../../services/masker/src/detectors/index.ts';
import type { MaskedSpan } from '../../services/masker/src/pipeline/mask.ts';
import { parseTags, pinned } from '../../packages/gbtag/src/index.ts';
import { canonicalName } from '../../services/masker/src/tags/normalize.ts';
import { tagTypeOf } from '../../services/masker/src/testing/gold/score.ts';

export const ORIGINS = ['registry', 'context:model', 'detector-value', 'unread'] as const;
export type Origin = (typeof ORIGINS)[number];

/** A text's stored masking as these readings take it: the final spans and the model's own. */
export type Typed = { readonly text: string; readonly spans: readonly MaskedSpan[]; readonly model: readonly NerSpan[] };
/** A stretch of ground truth: where, and its type. */
export type TruthSpan = { readonly start: number; readonly end: number; readonly type: EntityType; readonly surface?: string };

export type TypeRow = {
    readonly start: number;
    readonly surface: string;
    readonly truth: string;
    /** The tag's type over the name (the tag of the span over most of its letters and digits). */
    readonly tag: string;
    /** The type the model read at this occurrence, its widest span over the name; null where it read none there. */
    readonly context: string | null;
    readonly source: string;
    readonly origin: Origin;
    readonly mistyped: boolean;
    /** The model read the truth's type in context, and the tag says another. */
    readonly modelRight: boolean;
};

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const isName = (type: string): type is NameType => (NAME_TYPES as readonly string[]).includes(type);
const overlap = (a: { readonly start: number; readonly end: number }, b: { readonly start: number; readonly end: number }) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/** The letters and digits of a stretch a span covers. */
function covered(text: string, e: { readonly start: number; readonly end: number }, s: { readonly start: number; readonly end: number }): number {
    let n = 0;
    for (let i = Math.max(e.start, s.start); i < Math.min(e.end, s.end); i++) if (LETTER_OR_DIGIT.test(text[i]!)) n++;
    return n;
}

/** Where a name tag's type came from (the module's header); `registry` maps an identity's id to the type the route handed for it. */
export function originOf(m: Typed, s: MaskedSpan, registry: ReadonlyMap<string, string>): Origin {
    const tag = parseTags(s.tag)[0];
    if (tag?.kind !== 'tier12' || !isName(tag.type)) return 'detector-value';
    if (registry.has(tag.id)) return 'registry';
    if (!isName(s.type)) return 'unread';
    const canonical = canonicalName(m.text.slice(s.start, s.end), s.type);
    const first = m.spans.find((x) => isName(x.type) && canonicalName(m.text.slice(x.start, x.end), x.type) === canonical);
    if (first === undefined) return 'unread';
    return 'context:model';
}

/** Each name of the truth under a span: its tag's type, the model's type in context, and the tag's type's origin. */
export function typeRowsOf(m: Typed, truth: readonly TruthSpan[], registry: ReadonlyMap<string, string> = new Map()): TypeRow[] {
    const rows: TypeRow[] = [];
    for (const e of truth) {
        if (!isName(e.type)) continue;
        const over = m.spans.filter((s) => covered(m.text, e, s) > 0).sort((a, b) => covered(m.text, e, b) - covered(m.text, e, a) || a.start - b.start);
        if (over.length === 0) continue;
        const types = over.map((s) => tagTypeOf(s.tag) ?? 'none');
        const wrong = over.find((s) => (tagTypeOf(s.tag) ?? 'none') !== e.type && s.tag !== '[REDACTED]');
        const main = wrong ?? over[0]!;
        const read = m.model.filter((x) => overlap(x, e) > 0).sort((a, b) => overlap(b, e) - overlap(a, e) || b.score - a.score)[0];
        const mistyped = wrong !== undefined;
        rows.push({
            start: e.start, surface: m.text.slice(e.start, e.end), truth: e.type, tag: types.join('+'), context: read?.type ?? null, source: main.source,
            origin: originOf(m, main, registry), mistyped, modelRight: mistyped && read?.type === e.type,
        });
    }
    return rows;
}

/** The types of a set of texts, summed: the names mistyped by origin, those the model read right in context, the names under a value's tag. */
export type TypeCounts = {
    names: number;
    mistyped: number;
    byOrigin: Record<string, number>;
    mistypedByOrigin: Record<string, number>;
    /** Every mistyped name the model read right in context, whatever the tag's origin. */
    modelRight: number;
    /** Names under a tag of a value's type, by that type: a name read as an amount, a phone, an identifier. */
    asValue: Record<string, number>;
};

export function emptyTypes(): TypeCounts {
    return { names: 0, mistyped: 0, byOrigin: {}, mistypedByOrigin: {}, modelRight: 0, asValue: {} };
}

export function addTypes(into: TypeCounts, rows: readonly TypeRow[]): void {
    for (const r of rows) {
        into.names++;
        into.byOrigin[r.origin] = (into.byOrigin[r.origin] ?? 0) + 1;
        if (r.origin === 'detector-value') into.asValue[r.tag] = (into.asValue[r.tag] ?? 0) + 1;
        if (!r.mistyped) continue;
        into.mistyped++;
        into.mistypedByOrigin[r.origin] = (into.mistypedByOrigin[r.origin] ?? 0) + 1;
        if (r.modelRight) into.modelRight++;
    }
}

export type DateRow = { readonly date: string; readonly truth: 'DOB' | 'control'; readonly amount: number; readonly masked: string };

/** Every date of the truth and of the controls, by the amount rule's span over it and what the final masking put there. */
export function datesOf(m: Typed, truth: readonly TruthSpan[], controls: ReadonlyArray<{ readonly start: number; readonly end: number; readonly surface: string }> = [],
    detected: readonly DetectorSpan[] = detectAll(pinned(m.text))): DateRow[] {
    const dates: DateRow[] = [];
    const dateStretches = [...truth.filter((e) => e.type === 'DOB').map((e) => ({ ...e, truth: 'DOB' as const })), ...controls.filter((c) => /\d/.test(c.surface) && dateLike(c.surface)).map((c) => ({ ...c, truth: 'control' as const }))];
    for (const e of dateStretches) {
        const amount = Math.max(0, ...detected.filter((x) => x.detector === 'amount' && overlap(x, e) > 0).map((x) => x.end - x.start));
        const final = [...new Set(m.spans.filter((s) => overlap(s, e) > 0).map((s) => tagTypeOf(s.tag) ?? 'none'))].sort().join('+') || 'none';
        dates.push({ date: m.text.slice(e.start, e.end), truth: e.truth, amount, masked: final });
    }
    return dates;
}

/**
 * Whether a control's whole text is a date: a day and a month, a year or none, a month and a year, an ISO date; or a month's name beside
 * digits. A day and a month alone ("12.03") is the form a statement writes and an amount's detector can take; a time written with a dot
 * ("14.30", "9.45") is no day and month in either order, so no date, and one that could be both ("10.12") reads as a date.
 */
export function dateLike(text: string): boolean {
    const t = text.trim();
    const day = (n: string | undefined) => Number(n) >= 1 && Number(n) <= 31;
    const month = (n: string | undefined) => Number(n) >= 1 && Number(n) <= 12;
    const dayMonth = /^(\d{1,2})[./-](\d{1,2})(?:[./-]\d{2,4})?$/.exec(t);
    if (dayMonth !== null) return (day(dayMonth[1]) && month(dayMonth[2])) || (month(dayMonth[1]) && day(dayMonth[2]));
    const monthYear = /^(\d{1,2})[./-]\d{4}$/.exec(t);
    if (monthYear !== null) return month(monthYear[1]);
    const iso = /^\d{4}[./-](\d{1,2})(?:[./-](\d{1,2}))?$/.exec(t);
    if (iso !== null) return month(iso[1]) && (iso[2] === undefined || day(iso[2]));
    return /\d/.test(t) && /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(t);
}

export type DateCounts = {
    /** The dates, by what the final masking put over them, and those the amount rule's span reached. */
    dates: number;
    datesByMasking: Record<string, number>;
    underAnAmount: number;
};

export function emptyDates(): DateCounts {
    return { dates: 0, datesByMasking: {}, underAnAmount: 0 };
}

export function addDates(into: DateCounts, dates: readonly DateRow[]): void {
    for (const d of dates) {
        into.dates++;
        const key = `${d.truth}: ${d.masked}`;
        into.datesByMasking[key] = (into.datesByMasking[key] ?? 0) + 1;
        if (d.amount > 0) into.underAnAmount++;
    }
}
