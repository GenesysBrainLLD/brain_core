// A row of a search's answer, the one copy the sealed search, the edge's search and an agent's search write their rows with: a passage's
// address and place, its score, its text and its document's brief, as the fields a request asks keep them, and what every row carries
// whatever the fields: its writing and its day (written.ts), the statement that displaces it with that statement's own words, and the
// days its writer wrote the same words again -- a client's members, or the model's labels; to the model alone, what of it no longer holds.

import { SEARCH_BESIDE } from '../../../../packages/masker-wire/src/index.ts';
import type { searchPassages } from '../repositories/passageSearch.ts';
import type { DecidedMoved } from '../repositories/storeReads.ts';
import { creatorClassOf, dayForModel, dayOf, writerForModel, writtenForModel, writtenOf } from './written.ts';

/** A passage the search found, as its statement returns it, with the kernel's mark. */
export type FoundPassage = Awaited<ReturnType<typeof searchPassages>>[number];
/** What displaces a row found, as the kernel decided its document. */
export type FoundDisplacement = NonNullable<FoundPassage['displaced']>;
/** What stands beside a row's statement in its unit, as the kernel decided its record or document. */
export type FoundBeside = FoundPassage['beside'][number];
/** What of a record no longer holds, and each value that holds now in its place, as the kernel decided its record. */
export type FoundMoved = DecidedMoved;
export type FoundNow = FoundMoved['now'][number];

/** The name a reply gives the state itself, of a type whose records state no value beside their key: no field of a catalog's form. */
export const STATE_ITSELF = '_state';

/**
 * What stands beside a row in the order its members list it, each why a member of the row (packages/masker-wire, SEARCH_BESIDE): its unit's
 * other values in front, and an end known by its receipt alone that no source orders against its statement, undecided; two writes' values
 * never compared; a challenge, and what it challenges; each why's as its statement read them.
 */
export const besideInOrder = <T extends { readonly why: string }>(beside: readonly T[]): T[] => SEARCH_BESIDE.flatMap((why) => beside.filter((b) => b.why === why));

/** What stands beside a row, each by why: the field, the value as stored -- none for an end --, the document and record, its day, and its writer as `writer` reads it. */
function besideBy(found: FoundPassage, writer: (b: FoundBeside) => string): Record<string, unknown> {
    const grouped: Record<string, unknown[]> = {};
    for (const b of besideInOrder(found.beside)) {
        (grouped[b.why] ??= []).push({ field: b.field === '' ? STATE_ITSELF : b.field, value: b.value, by: b.by, ...(b.record === null ? {} : { record: [b.clusterId, b.record] }),
            day: b.day, writer: writer(b) });
    }
    return grouped;
}

/** The passage's address and place, its score, its text and its document's brief, as `fields` keeps them. */
function placeOf(found: FoundPassage, fields: readonly string[] | null): Record<string, unknown> {
    const row: Record<string, unknown> = {
        spaceId: found.clusterId, documentId: found.documentId, ordinal: found.ordinal, page: found.page, score: found.score, text: found.text,
        isTable: found.isTable, brief: found.brief ?? null,
    };
    return fields === null ? row : Object.fromEntries(Object.entries(row).filter(([name]) => fields.includes(name)));
}

/**
 * What stands beside a row's words as a client reads it: its day; what displaces it -- the document, its day, its writer's class, its words
 * -- or none; each other passage its writer wrote the same words in, with its day; and what stands beside its statement in its unit, by why.
 */
function besideOf(found: FoundPassage): Record<string, unknown> {
    const d = found.displaced;
    return {
        ...dayOf(found),
        displaced: d === null ? null : { by: d.by, day: d.day, writer: creatorClassOf(d), now: d.now },
        alsoSaid: found.alsoSaid.map((also) => ({ documentId: also.documentId, ordinal: also.ordinal, ...dayOf(also) })),
        ...besideBy(found, creatorClassOf),
    };
}

/** A row of the answer as a client reads it: its place as `fields` keeps it, its writing's members and what stands beside its words. */
export function rowOf(found: FoundPassage, fields: readonly string[] | null): Record<string, unknown> {
    return { ...placeOf(found, fields), ...writtenOf(found), ...besideOf(found) };
}

/** What displaces a row as the model reads it: the document, its day, its writer's label, its words. */
export function displacedForModel(d: FoundDisplacement): { readonly by: string; readonly day: string; readonly writer: string; readonly now: string } {
    return { by: d.by, day: d.day, writer: writerForModel({ ...d, versionAt: null, dayOrder: null, source: null }), now: d.now };
}

/** The writer of what stands beside a row as the model reads it: a row writer's words. */
export const besideWriterForModel = (b: FoundBeside): string => writerForModel({ ...b, versionAt: null, dayOrder: null, source: null, version: null, mine: false });
/** What stands beside a row as a prompt shows it: why, the field, the value as stored -- none for an end --, the document, its day, its writer's words. */
export const besideForModel = (b: FoundBeside) => ({ why: b.why, field: b.field === '' ? STATE_ITSELF : b.field, value: b.value, by: b.by, day: b.day,
    writer: besideWriterForModel(b) });

/** The writer of a value that holds now, as the model reads it: a row writer's words. */
const nowWriterForModel = (n: FoundNow): string => writerForModel({ ...n, versionAt: null, dayOrder: null, source: null });
/** A field as the model reads it, and the value a record gives it: none for the state itself. */
const statedForModel = (m: FoundMoved) => (m.field === '' ? { field: STATE_ITSELF, value: null } : { field: m.field, value: m.value });
/**
 * What of a row no longer holds as a prompt shows it: the field and the value given; each value that holds now in its place, its document, its
 * day and its writer's words; whether they are two writes' values never compared; the day it ended, where nothing holds; whether the words
 * are those that displace the row; and what fact it is of, where its passage states more than one.
 */
export const movedForModel = (m: FoundMoved) => ({ ...statedForModel(m), now: m.now.map((n) => ({ value: n.value, by: n.by, day: n.day, writer: nowWriterForModel(n) })),
    notCompared: m.notCompared, ended: m.ended, displacing: m.displacing, fact: m.fact });
/**
 * What of a row or a record no longer holds as a reply of a tool gives it to the model, nothing where all of it does: `source`, the name its
 * reply gives a document by.
 */
export function noLongerHolds(moved: readonly FoundMoved[], source: 'by' | 'document'): Record<string, unknown> {
    return moved.length === 0 ? {} : { no_longer_holds: moved.map((m) => ({
        ...(m.displacing ? { of: 'displaced' } : {}), ...(m.fact === null ? {} : { fact: m.fact }), ...statedForModel(m),
        ...(m.now.length === 0 ? { ended: m.ended }
            : { now: m.now.map((n) => ({ value: n.value, [source]: n.by, record: [n.clusterId, n.record], day: n.day, writer: nowWriterForModel(n) })) }),
        ...(m.now.length < 2 ? {} : m.notCompared ? { not_compared: true } : { undecided: true }),
    })) };
}

/**
 * The rows or records a reply has room for (`fits`), each in its place as the reply shows it, null for one it leaves out: first those it holds without
 * what they say no longer holds, in their order, so that none is left out for that; then, in their order, as much of that as fits beside them all,
 * and how many more such values each has.
 */
export function withRoom<T extends object>(rows: readonly T[], fits: (shown: readonly T[]) => boolean): Array<T | null> {
    if (fits(rows)) return [...rows];
    const told = rows.map((row): readonly unknown[] => (row as { readonly no_longer_holds?: readonly unknown[] }).no_longer_holds ?? []);
    const cut = (at: number, kept: number): T => {
        if (kept === told[at]!.length) return rows[at]!;
        const { no_longer_holds: _, ...bare } = rows[at] as T & { readonly no_longer_holds?: unknown };
        return { ...bare, ...(kept === 0 ? {} : { no_longer_holds: told[at]!.slice(0, kept) }), no_longer_holds_more: told[at]!.length - kept } as unknown as T;
    };
    const shown: Array<T | null> = rows.map(() => null);
    const holds = () => fits(shown.filter((row) => row !== null));
    rows.forEach((_, at) => {
        shown[at] = cut(at, 0);
        if (!holds()) shown[at] = null;
    });
    rows.forEach((_, at) => {
        if (shown[at] === null) return;
        let [kept, most] = [0, told[at]!.length];
        while (kept < most) {
            const half = Math.ceil((kept + most) / 2);
            shown[at] = cut(at, half);
            if (holds()) kept = half;
            else most = half - 1;
        }
        shown[at] = cut(at, kept);
    });
    return shown;
}

/**
 * A row as both prompts number it (answer/prompts.ts, PromptRow): its place, words, brief and writing as a label, the day its document
 * states, its other days, what displaces it, what stands beside its statement, or beside the one that displaces it, and what no longer holds.
 */
export const promptRowOf = (found: FoundPassage) => ({
    documentId: found.documentId, page: found.page, ordinal: found.ordinal, text: found.text, brief: found.brief ?? null, written: writtenForModel(found),
    day: found.dayStated === true ? found.day : null, alsoSaid: found.alsoSaid.map(dayForModel), displaced: found.displaced === null ? null : displacedForModel(found.displaced),
    beside: found.beside.map(besideForModel), moved: found.moved.map(movedForModel),
});

/**
 * A row as the model reads it: every place member, its writing as a label, the day its document states where it states one -- else its
 * writing's day bounds it --, the other days its writer said its words, what displaces it, what stands beside it and what of it no longer
 * holds, where it has them.
 */
export function modelRowOf(found: FoundPassage): Record<string, unknown> {
    return {
        ...placeOf(found, null), written: writtenForModel(found), ...(found.dayStated === true ? { day: found.day } : {}),
        ...(found.alsoSaid.length === 0 ? {} : { alsoSaid: found.alsoSaid.map(dayForModel) }),
        ...(found.displaced === null ? {} : { displaced: displacedForModel(found.displaced) }),
        ...besideBy(found, besideWriterForModel), ...noLongerHolds(found.moved, 'by'),
    };
}
