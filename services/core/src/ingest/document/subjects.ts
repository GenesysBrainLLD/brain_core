// Whose each Tier 3 value of a row is: in a row that names a person, every value carries its subjects, the persons it belongs to; or
// it is of no person, 'nobody'; or it is 'unowned', a value nobody attributed, which an erasure of any person of the row takes with
// her, so that no erasure leaves a person's value behind. The form is core.value_subjects_ok's (services/core/db/value_subjects_ok.sql).
// Who decides, in its order -- the brief that minted a personal value (documentStagePersonalMarks.test.ts), a type's personal values,
// the model's attribution, a row's one person -- and a row that names no person attributed nothing, which the erasure reads as every
// value unowned, are the lessons of subjects.test.ts. The subjects are tags: a person left in clear has her erasure key alone.
// Who may be a subject is a person by her tag, and a person whose name was read as a place's or an organization's is none: what is hers is
// written nobody's, as a company's figures are. Whom such a value stands with its row still says, by the type's personal values (namedByType)
// or by the names beside it (namesBeside), and her erasure takes what stands with her alone (storeErasure.ts, standingWithHer).

import { parseTags, tagAt } from '../../../../../packages/gbtag/src/index.ts';
import { byCodePoint, handlesOf, isNameTag, isPersonTag } from './derived.ts';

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

/** The names of any type that the person fields of a record's personal values hold, by each Tier 3 tag of theirs: whose it is by the type, where byTypeOf says nobody's. */
export function namedByType(personalValues: unknown, fields: Readonly<Record<string, unknown>> | null): Map<string, readonly string[]> {
    const out = new Map<string, readonly string[]>();
    if (fields !== null) for (const { field, person } of rulesOf(personalValues)) {
        const named = handlesOf(stringsIn(fields[person])).tags.filter(isNameTag);
        if (named.length > 0) for (const { tag } of handlesOf(stringsIn(fields[field])).tier3) out.set(tag, [...new Set([...out.get(tag) ?? [], ...named])]);
    }
    return out;
}

/** A type's personal values as its version holds them. */
const rulesOf = (personalValues: unknown) => (Array.isArray(personalValues) ? personalValues as ReadonlyArray<{ readonly field: string; readonly person: string }> : []);

const SENTENCES = new Intl.Segmenter('und', { granularity: 'sentence' });

/** Whether the last letter, digit or tag's end of `text` is a digit. */
function endsInNumber(text: string): boolean {
    for (let i = text.length - 1; i >= 0; i -= 1) if (/[\p{L}\p{N}\]]/u.test(text[i]!)) return /\p{N}/u.test(text[i]!);
    return false;
}

/**
 * Where each sentence of a line starts, and where the last ends. A point before a number or a value may be an abbreviation's ("no. 5"), and one after
 * a number and before a word an ordinal's ("3. Mai"): what it parts is read as one sentence, which names more and never less.
 */
function sentencesOf(line: string): readonly number[] {
    const starts = [0];
    for (const { index } of [...SENTENCES.segment(line)].slice(1)) {
        // With no space before it, a tag's bracket is read as the end of the sentence it follows.
        const at = tagAt(line, index - 1) === null ? index : index - 1;
        const tag = tagAt(line, at);
        if (tag === null ? !/^[^\p{L}\p{N}]*\p{N}/u.test(line.slice(at)) && !endsInNumber(line.slice(starts.at(-1), at)) : tag.kind !== 'tier3') starts.push(at);
    }
    return [...starts, line.length];
}

/** Where the stretch of `text` around `at` starts and ends, between two of `ends`, in their order. */
const between = (ends: readonly number[], at: number): readonly [number, number] => [ends.findLast((end) => end <= at)!, ends.find((end) => end > at)!];

/**
 * The names `value` stands with in `texts`, their tags: wherever it stands, those of the smallest stretch around it that names anybody -- its clause, between
 * two semicolons, its sentence, its line --, each once. Of a line that names nobody, none: whose its values are, it does not say.
 */
export function namesBeside(value: string, texts: readonly string[]): readonly string[] {
    const beside = new Set<string>();
    for (const line of texts.filter((text) => text.includes(value)).flatMap((text) => text.split('\n'))) {
        const sentences = line.includes(value) ? sentencesOf(line) : [];
        const clauses = [...sentences, ...[...line.matchAll(/[;\u061B\uFF1B]/gu)].map(({ index }) => index)].sort((a, b) => a - b);
        for (let at = line.indexOf(value); at >= 0; at = line.indexOf(value, at + value.length)) {
            for (const ends of [clauses, sentences, [0, line.length]]) {
                const names = handlesOf([line.slice(...between(ends, at))]).tags.filter(isNameTag);
                for (const name of names) beside.add(name);
                if (names.length > 0) break;
            }
        }
    }
    return [...beside];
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
    const tags: string[] = [];
    for (const text of Object.values(fields).flatMap(stringsIn)) {
        for (const tag of parseTags(text)) (tag.kind === 'tier3' ? values : tags).push(text.slice(tag.start, tag.end));
    }
    return attribute({ values, tags, texts: Object.values(fields).flatMap(stringsIn), byType: byTypeOf(rulesOf(personalValues), fields), model: new Map(), personal: new Set(personal) });
}

/** Whether a value no rule gave an owner may be of `others` rather than of the row's one person: the model `said` so, or named nobody and the text says so. */
function mayBeOf(others: ReadonlySet<string>, said: Said | undefined, value: string, texts: readonly string[]): boolean {
    if (said !== undefined && said !== 'nobody') return said.some((tag) => others.has(tag));
    const beside = namesBeside(value, texts);
    return beside.length > 0 && beside.every((tag) => others.has(tag));
}

/**
 * The attribution of `values`, a row's Tier 3 tags, each once, among the persons of `tags`, those its handles hold: a value of `personal`
 * by the persons `given` gave it to that the row names (`byBrief`), then by the type's decisions (`byType`), the model's, the row's own
 * persons (above); a value of `personal`, a person's by the masker's category, is never 'nobody': a 'nobody' for it decides nothing.
 * What none of them gives an owner is the row's one person's, or unowned among several; and unowned too where it may be of the row's one other name, a place's or an
 * organization's tag, as a person's own name is read at times: the model gave it to that name, or named nobody, and in `texts` it stands with that name alone. The
 * erasure of either takes it. Where the row holds more such names it stays that one person's, or the erasure of one would take another's.
 */
export function attribute(input: {
    readonly values: readonly string[];
    readonly tags: readonly string[];
    readonly texts: readonly string[];
    readonly byType?: ReadonlyMap<string, Said>;
    readonly model: ReadonlyMap<string, Said>;
    readonly personal?: ReadonlySet<string>;
    readonly given?: ReadonlyMap<string, readonly string[] | 'unowned'>;
    readonly givenPersons?: readonly string[];
}): Attributed {
    const persons = [...new Set(input.tags.filter(isPersonTag))].sort(byCodePoint);
    const others: ReadonlySet<string> = new Set(input.tags.filter((tag) => isNameTag(tag) && !isPersonTag(tag)));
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
            if (persons.length === 1 && !(others.size === 1 && mayBeOf(others, input.model.get(value), value, input.texts))) {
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
    return { personalTags, valueSubjects: personalTags.length === 0 ? null : attribute({ values: personalTags, tags, texts: [text], model: new Map() }).valueSubjects };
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
