// Whose each Tier 3 value of a row is: in a row that names a person, every value carries its subjects, the persons it belongs to; or
// it is of no person, 'nobody'; or it is 'unowned', a value nobody attributed, which an erasure of any person of the row takes with
// her, so that no erasure leaves a person's value behind. The form is core.value_subjects_ok's (services/core/db/value_subjects_ok.sql).
// Who decides, in its order -- the brief that minted a personal value (documentStagePersonalMarks.test.ts), a type's personal values,
// the model's attribution, a row's one person -- and a row that names no person attributed nothing, which the erasure reads as every
// value unowned, are the lessons of subjects.test.ts. The subjects are tags: a person left in clear has her erasure key alone.

import { parseTags } from '../../../../../packages/gbtag/src/index.ts';
import { byCodePoint, handlesOf, isPersonTag } from './derived.ts';

/** A value's subjects: the persons it belongs to, or no person's, or nobody attributed it. */
export type Subjects = readonly string[] | 'nobody' | 'unowned';

/** A row's attribution of its Tier 3 values, as core.value_subjects_ok admits it: a value's tag to its subjects. */
export type ValueSubjects = Readonly<Record<string, Subjects>>;

/** The most subjects a value has (core.value_subjects_ok): past it a record is refused, never cut. */
export const MAX_SUBJECTS = 16;

/** What a decision of the type's, or of the model's, says of a value: its subjects' tags, or 'nobody'. */
export type Said = readonly string[] | 'nobody';

/** A field's strings: its value's, or its list's items'. */
const stringsIn = (value: unknown): readonly string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/**
 * The type's decisions on a record's values, by its personal values: each Tier 3 tag a personal field holds, the persons its person field
 * names, or nobody. A value in several personal fields is the owners' of each together, whatever the type's order: an erasure of one
 * leaves it to the others. A record's stage 3 reads them (records.ts), and an erasure of its records in flight (storeErasure.ts).
 */
export function byTypeOf(personalValues: ReadonlyArray<{ readonly field: string; readonly person: string }>, fields: Readonly<Record<string, unknown>>): Map<string, Said> {
    const out = new Map<string, Said>();
    for (const { field, person } of personalValues) {
        const named = stringsIn(fields[person]).flatMap((t) => parseTags(t).filter((g) => g.kind === 'tier12').map((g) => t.slice(g.start, g.end)));
        // A person field that names no identity by a tag decides nothing: a name in clear may be a person's.
        if (named.length === 0) continue;
        const persons = named.filter(isPersonTag);
        const said: Said = persons.length > 0 ? persons : 'nobody';
        for (const t of stringsIn(fields[field])) {
            for (const g of parseTags(t)) if (g.kind === 'tier3') out.set(t.slice(g.start, g.end), saidTogether(out.get(t.slice(g.start, g.end)), said));
        }
    }
    return out;
}

/**
 * Two decisions on one value together, in either order the same: the subjects of both, each once in code point order; 'nobody' only
 * where neither names a person. A value of two persons is each one's, so that an erasure of one leaves it to the other.
 */
export function saidTogether(was: Said | undefined, said: Said): Said {
    if (was === undefined || (was !== 'nobody' && was.length === 0)) return said;
    if (said === 'nobody' || said.length === 0) return was;
    if (was === 'nobody') return said;
    return [...new Set([...was, ...said])].sort(byCodePoint);
}

/**
 * The model's attribution, read from its answer's `[{ value, subjects }]`: a value's tag to its subjects' tags, or 'nobody' where the
 * subjects say only that; an entry of another shape is no attribution, and two entries for one value are its subjects together. Each
 * subject as `retype` writes it: a tag the model copied from its source, as the registry holds its identity (derived.ts, retypingOf).
 */
export function modelAttribution(answer: unknown, retype: (tag: string) => string = (tag) => tag): ReadonlyMap<string, Said> {
    const out = new Map<string, Said>();
    if (!Array.isArray(answer)) return out;
    for (const entry of answer) {
        if (typeof entry !== 'object' || entry === null) continue;
        const { value, subjects } = entry as { value?: unknown; subjects?: unknown };
        if (typeof value !== 'string') continue;
        const said = typeof subjects === 'string' ? [subjects] : Array.isArray(subjects) ? subjects.filter((s): s is string => typeof s === 'string') : null;
        if (said === null || said.length === 0) continue;
        out.set(value, saidTogether(out.get(value), said.length === 1 && said[0] === 'nobody' ? 'nobody' : said.filter((s) => s !== 'nobody').map(retype)));
    }
    return out;
}

/** What an attribution did, counted: the values each rule decided, and the subjects dropped as no person of the row. */
export type AttributionCounts = {
    readonly byBrief: number;
    readonly byType: number;
    readonly byModel: number;
    readonly nobody: number;
    readonly hers: number;
    readonly unowned: number;
    readonly subjectsDropped: number;
};

export type Attributed = {
    /** The row's attribution, every value of its texts in code point order; null for a row that names no person. */
    readonly valueSubjects: ValueSubjects | null;
    /** The values whose subjects are past MAX_SUBJECTS, as they stand: the caller refuses its record, or writes them unowned. */
    readonly pastTheBound: readonly string[];
    /** The values of `personal` whose `given` persons the row does not name, or not all of them for one given unowned: refused by the caller. */
    readonly uncarried: readonly string[];
    readonly counts: AttributionCounts;
};

/**
 * A typed record's attribution, the one its third stage writes and an erasure reads of it in flight (records.ts, typedRows; storeErasure.ts):
 * the values and the persons its fields' texts name, by the type's personal values over those fields, then the masker's marks of the
 * passage it cites, `personal`, and its one person; no model.
 */
export function typedAttribution(fields: Readonly<Record<string, unknown>>, personalValues: unknown, personal: Iterable<string>): Attributed {
    const values: string[] = [];
    const persons: string[] = [];
    for (const text of Object.values(fields).flatMap(stringsIn)) {
        for (const tag of parseTags(text)) (tag.kind === 'tier3' ? values : persons).push(text.slice(tag.start, tag.end));
    }
    const rules = Array.isArray(personalValues) ? personalValues as ReadonlyArray<{ readonly field: string; readonly person: string }> : [];
    return attribute({ values, persons, byType: byTypeOf(rules, fields), model: new Map(), personal: new Set(personal) });
}

/**
 * The attribution of `values`, a row's Tier 3 tags, each once, among `persons`, the person tags its handles hold: a value of `personal`
 * by the persons `given` gave it to that the row names (`byBrief`), then by the type's decisions (`byType`), the model's, the row's own
 * persons (above); a value of `personal`, a person's by the masker's category, is never 'nobody': a 'nobody' for it decides nothing.
 */
export function attribute(input: {
    readonly values: readonly string[];
    readonly persons: readonly string[];
    readonly byType?: ReadonlyMap<string, Said>;
    readonly model: ReadonlyMap<string, Said>;
    readonly personal?: ReadonlySet<string>;
    readonly given?: ReadonlyMap<string, readonly string[] | 'unowned'>;
    readonly givenPersons?: readonly string[];
}): Attributed {
    const persons = [...new Set(input.persons.filter(isPersonTag))].sort(byCodePoint);
    const counts = { byBrief: 0, byType: 0, byModel: 0, nobody: 0, hers: 0, unowned: 0, subjectsDropped: 0 };
    const givenOf = (value: string) => (input.personal?.has(value) === true ? input.given?.get(value) : undefined);
    const values = [...new Set(input.values)].sort(byCodePoint);
    if (persons.length === 0) return { valueSubjects: null, pastTheBound: [], uncarried: values.filter((v) => givenOf(v) !== undefined), counts };
    const ofTheRow = new Set(persons);
    const entries: Array<[string, Subjects]> = [];
    const pastTheBound: string[] = [];
    const uncarried: string[] = [];
    for (const value of values) {
        let subjects: Subjects | null = null;
        const personal = input.personal?.has(value) === true;
        const given = givenOf(value);
        if (given === 'unowned') {
            const owners = [...new Set(input.givenPersons ?? [])];
            if (owners.length > 0 && owners.every((s) => ofTheRow.has(s))) {
                subjects = 'unowned';
                counts.byBrief += 1;
            } else uncarried.push(value);
        } else if (given !== undefined) {
            const kept = [...new Set(given.filter((s) => ofTheRow.has(s)))].sort(byCodePoint);
            if (kept.length > 0) {
                subjects = kept;
                counts.byBrief += 1;
            } else uncarried.push(value);
        }
        const typed = subjects === null ? input.byType?.get(value) : undefined;
        if (typed === 'nobody') {
            if (!personal) {
                subjects = 'nobody';
                counts.byType += 1;
            }
        } else if (typed !== undefined) {
            const kept = [...new Set(typed.filter((s) => ofTheRow.has(s)))].sort(byCodePoint);
            if (kept.length > 0) {
                subjects = kept;
                counts.byType += 1;
            }
        }
        if (subjects === null) {
            const said = input.model.get(value);
            if (said === 'nobody') {
                if (!personal) {
                    subjects = 'nobody';
                    counts.byModel += 1;
                }
            } else if (said !== undefined) {
                const kept = [...new Set(said.filter((s) => ofTheRow.has(s)))].sort(byCodePoint);
                counts.subjectsDropped += new Set(said).size - kept.length;
                if (kept.length > 0) {
                    subjects = kept;
                    counts.byModel += 1;
                }
            }
        }
        if (subjects === null) {
            if (persons.length === 1) {
                subjects = [persons[0] as string];
                counts.hers += 1;
            } else {
                subjects = 'unowned';
                counts.unowned += 1;
            }
        }
        if (subjects === 'nobody') counts.nobody += 1;
        if (Array.isArray(subjects) && subjects.length > MAX_SUBJECTS) pastTheBound.push(value);
        entries.push([value, subjects]);
    }
    return { valueSubjects: Object.fromEntries(entries), pastTheBound, uncarried, counts };
}

/**
 * A written text's attribution, as its write's masking marked its values: those of its Tier 3 tags the masker marked a person's, each its
 * persons' among `tags` (attribute, by its row's persons alone); none where it holds none. A page's passage's and a chat turn's alike.
 */
export function writtenAttribution(text: string, tags: readonly string[], marks: ReadonlyArray<{ readonly tag: string; readonly personal: boolean }>): {
    readonly personalTags: readonly string[]; readonly valueSubjects: ValueSubjects | null;
} {
    const marked = new Set(marks.filter((mark) => mark.personal).map((mark) => mark.tag));
    const personalTags = handlesOf([text]).tier3.map((value) => value.tag).filter((tag) => marked.has(tag));
    return { personalTags, valueSubjects: personalTags.length === 0 ? null : attribute({ values: personalTags, persons: tags, model: new Map() }).valueSubjects };
}

/**
 * The values a written text copies of other writes, as its write's masking marked them (a fact's: services/masker/src/calls/facts.ts,
 * moved): of its Tier 3 tags, each that copies one, beside the tag it copies, in its marks' order; an erasure that takes a value takes its
 * copies with it, whatever the text names (storeErasure.ts, copiesOf).
 */
export function writtenCopies(text: string, marks: ReadonlyArray<{ readonly tag: string; readonly copies?: string }>): {
    readonly copiedFrom: readonly string[]; readonly copiedAs: readonly string[];
} {
    const held = new Set(handlesOf([text]).tier3.map((value) => value.tag));
    const copies = marks.filter((mark) => mark.copies !== undefined && held.has(mark.tag));
    return { copiedFrom: copies.map((mark) => mark.copies!), copiedAs: copies.map((mark) => mark.tag) };
}
