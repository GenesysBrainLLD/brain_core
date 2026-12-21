// The periods a row of the ingest by document carries, three and never one in another's place: the document's, which its brief states;
// an event's, when the fact a record states happened; and a role's, when a participant held its role. Each is an interval of days with
// its label, or unknown. A model writes two bounds, a day, a month or a year as the text gives it, and the period runs from the first day
// the first covers to the day after the last the second covers: a fiscal year that ended on 28 February 2022 is [2021-03-01, 2022-03-01).
// AN OPEN END, one the text does not state, is written unbounded, never a day: today is the reader's to apply when it reads, and a day
// written here would be wrong the next day. AN UNKNOWN PERIOD is NULL: no bound, a bound that is no date -- a word, or a tag the masker
// put in its place --, or an end before its start; a bound unread is never an open end, which would say a role still holds where the text
// said when it ended. A RELATIVE TIME is placed only on the day its text was stated where that day is attested (core.documents,
// stated_day, day_attested), else it stays words, no interval. Every bound is a text the masker handed back (derived.ts). periods.test.ts
// holds each rule.

import { erasableLength } from './derived.ts';

/** A period of days, its first day and the day after its last, an end unbounded (null) where the text states none, never both; and its label. */
export type Period = { readonly from: string | null; readonly to: string | null; readonly label: string };

/** The bounds of a period's label, by the erasure's measure (the stores' periodWithLabel): a label is 1 to 200 characters. */
export const MAX_PERIOD_LABEL = 200;

/** A bound as a model writes it: a year of four digits, from 1000, then its month, then its day. */
const BOUND = /^([1-9][0-9]{3})(?:-(0[1-9]|1[0-2])(?:-(0[1-9]|[12][0-9]|3[01]))?)?$/u;

const iso = (y: number, m: number, d: number): string => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const daysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * The days a bound covers, as its first day and the day after its last, each YYYY-MM-DD: a year all of it, a month all of it, a day
 * itself; null for a text that is no such bound, a day its month does not have among them.
 */
export function daysOf(text: string): { readonly first: string; readonly afterLast: string } | null {
    const m = BOUND.exec(text.trim());
    if (m === null) return null;
    const y = Number(m[1]);
    if (m[2] === undefined) return { first: iso(y, 1, 1), afterLast: iso(y + 1, 1, 1) };
    const month = Number(m[2]);
    const next = month === 12 ? [y + 1, 1] as const : [y, month + 1] as const;
    if (m[3] === undefined) return { first: iso(y, month, 1), afterLast: iso(next[0], next[1], 1) };
    const day = Number(m[3]);
    if (day > daysIn(y, month)) return null;
    const after = new Date(Date.UTC(y, month - 1, day + 1));
    return { first: iso(y, month, day), afterLast: iso(after.getUTCFullYear(), after.getUTCMonth() + 1, after.getUTCDate()) };
}

/** A bound that names one day, as YYYY-MM-DD; null for one that names a month, a year or no day at all. */
export function dayOf(text: string): string | null {
    const m = BOUND.exec(text.trim());
    return m === null || m[3] === undefined ? null : boundDays(text)?.first ?? null;
}

/**
 * A time a text gives relative to the day it was stated, as a model writes it: a signed count of a calendar unit, a week ISO 8601's, from
 * Monday -- "-1 day" yesterday, "-1 week" last week, "0 month" this month, "+2 year" in two years. The count is of four digits at most, a
 * year's in the YYYY-MM-DD form every bound is written in, the most a count of years moves a day of it; a longer count of any unit is words.
 */
const RELATIVE = /^([+-]?[0-9]{1,4}) (day|week|month|year)$/u;

/** The days a relative time names on `day`, the day its text was stated (YYYY-MM-DD): its first and the day after its last; null for no such time. */
export function relativeDays(text: string, day: string): { readonly first: string; readonly afterLast: string } | null {
    const m = RELATIVE.exec(text.trim());
    if (m === null || dayOf(day) !== day) return null;
    const n = Number(m[1]);
    const [y, mo, d] = day.split('-').map(Number) as [number, number, number];
    // setUTCFullYear, never Date.UTC, which reads a year below 100 as 1900 and more.
    const at = (year: number, month: number, date: number) => { const t = new Date(0); t.setUTCFullYear(year, month - 1, date); return t; };
    const monday = d - ((at(y, mo, d).getUTCDay() + 6) % 7);
    const [first, after] = m[2] === 'day' ? [at(y, mo, d + n), at(y, mo, d + n + 1)]
        : m[2] === 'week' ? [at(y, mo, monday + 7 * n), at(y, mo, monday + 7 * n + 7)]
            : m[2] === 'month' ? [at(y, mo + n, 1), at(y, mo + n + 1, 1)] : [at(y + n, 1, 1), at(y + n + 1, 1, 1)];
    const text10 = (date: Date) => iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    // The years a bound writes, four digits from 1000: past them the time names no day a period stores.
    if (first.getUTCFullYear() < 1000 || after.getUTCFullYear() > 9999) return null;
    return { first: text10(first), afterLast: text10(after) };
}

/** The days a bound names: a date as written, or a relative time on the day its text was stated where that day is attested; null else. */
export function boundOn(text: string, day: string | null): { readonly first: string; readonly afterLast: string } | null {
    if (RELATIVE.test(text.trim())) return day === null ? null : relativeDays(text, day);
    return boundDays(text);
}

/**
 * A date a field holds, on the day its text was stated: a relative day, month or year written as the date it names, YYYY-MM-DD, YYYY-MM
 * or YYYY; a week, which no date writes, any other text, and every text where no day is attested, as written.
 */
export function dateOn(text: string, day: string | null): string {
    const m = RELATIVE.exec(text.trim());
    if (m === null || day === null || m[2] === 'week') return text;
    const days = relativeDays(text, day);
    if (days === null) return text;
    return m[2] === 'day' ? days.first : m[2] === 'month' ? days.first.slice(0, 7) : days.first.slice(0, 4);
}

/** daysOf, but for a bound whose day after is past the year 9999, which no bound of four digits writes: none. */
function boundDays(text: string): { readonly first: string; readonly afterLast: string } | null {
    const days = daysOf(text);
    return days === null || days.afterLast.length > 10 ? null : days;
}

/** A label of a period from the texts of its bounds, where the text gave no label of its own: each bound as written. */
export function boundsLabel(from: string | null, to: string | null): string {
    if (from !== null && to !== null) return from === to ? from : `${from} to ${to}`;
    return from !== null ? `from ${from}` : `until ${to ?? ''}`;
}

/** A text as a label: given and not blank, and within the label's bounds once the masker has written it. */
const asLabel = (label: string | null): string | null =>
    label !== null && label.trim() !== '' && erasableLength(label) <= MAX_PERIOD_LABEL ? label : null;

/**
 * The period two bounds as a model wrote them make, labelled `label`, or by its bounds where it gives none: from the first day `from` covers to the day
 * after the last `to` covers, an end not stated open; null, unknown, where neither is stated, one is no bound -- a relative time on no day attested,
 * `day` --, the end comes before the start, or no label fits.
 */
export function periodOf(from: string | null, to: string | null, label: string | null, day: string | null = null): Period | null {
    const given = (text: string | null): string | null => (text === null || text.trim() === '' ? null : text.trim());
    const start = given(from);
    const end = given(to);
    if (start === null && end === null) return null;
    const first = start === null ? null : boundOn(start, day);
    const last = end === null ? null : boundOn(end, day);
    if ((start !== null && first === null) || (end !== null && last === null)) return null;
    const lower = first?.first ?? null;
    const upper = last?.afterLast ?? null;
    if (lower !== null && upper !== null && lower >= upper) return null;
    const written = asLabel(label) ?? asLabel(boundsLabel(start, end));
    return written === null ? null : { from: lower, to: upper, label: written };
}

/** A period as Postgres writes a daterange: `[from,to)`, an unbounded end left empty, an unbounded start `(`. */
export const daterangeText = (period: Pick<Period, 'from' | 'to'>): string => `${period.from === null ? '(' : '['}${period.from ?? ''},${period.to ?? ''})`;
