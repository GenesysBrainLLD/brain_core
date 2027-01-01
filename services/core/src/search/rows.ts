// A row of a search's answer, the one copy the sealed search, the edge's search and an agent's search write their rows with: a passage's
// address and place, its score, its text and its document's brief, as the fields a request asks keep them, and what every row carries
// whatever the fields: its writing and its day (written.ts), the statement that displaces it with that statement's own words, and the
// days its writer wrote the same words again -- a client's members, or the model's labels; to the model alone, what of it no longer holds.

import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { SEARCH_BESIDE } from '../../../../packages/masker-wire/src/index.ts';
import type { searchPassages } from '../repositories/passageSearch.ts';
import type { DecidedMoved, SaidIn } from '../repositories/storeReads.ts';
import { creatorClassOf, dayBefore, dayForModel, dayOf, saidInOf, writerForModel, writtenForModel, writtenOf, type Fragment, type Writer } from './written.ts';

/** A passage the search found, as its statement returns it, with the kernel's mark. */
export type FoundPassage = Awaited<ReturnType<typeof searchPassages>>[number];
/** What displaces a row found, as the kernel decided its document. */
export type FoundDisplacement = NonNullable<FoundPassage['displaced']>;
/** What stands beside a row's statement in its unit, as the kernel decided its record or document. */
export type FoundBeside = FoundPassage['beside'][number];
/** What of a record no longer holds, and each value that holds now in its place, as the kernel decided its record. */
export type FoundMoved = DecidedMoved;
export type FoundNow = FoundMoved['now'][number];
/** Every statement that what of a row or a record no longer holds rests on: those of what holds now, and the others that say so (storeReads.ts, Moved). */
export const movedFrom = (row: { readonly moved: readonly FoundMoved[] }) => row.moved.flatMap((m) => [...m.now, ...m.rests]);
/** Each of those statements as a reply that shows a line of them tells it, and the record whose value a line of a search's row gives. */
export const movedFragments = (row: { readonly moved: readonly FoundMoved[] }): Fragment[] => [...movedFrom(row).map((from) => from.saidIn ?? from), ...row.moved.flatMap((m) => (m.saidIn == null ? [] : [m.saidIn]))];
/** The versions of those statements' documents, a line of whose words a reply shows. */
export const movedVersions = (rows: ReadonlyArray<{ readonly moved: readonly FoundMoved[] }>): Array<readonly [documentId: string, version: number]> =>
    rows.flatMap(movedFrom).flatMap((from) => (from.version === null ? [] : [[from.by, from.version] as const]));
/** The versions a list of records tells of its marks: those, and those of the documents of what closed a record and of what stands beside it (`named`). */
export const markedVersions = (rows: ReadonlyArray<{ readonly moved: readonly FoundMoved[]; readonly named: ReadonlyArray<readonly [documentId: string, version: number]> }>):
    Array<readonly [documentId: string, version: number]> => [...rows.flatMap((row) => row.named), ...movedVersions(rows)];

/**
 * A record of a list as a reply that shows it tells it: its own words, in its document at the version it was read off and in its write; what its mark
 * names, the statement that closed it and those beside it; and each statement that says what of it no longer holds.
 */
export const recordFragments = (row: { readonly documentId: string | null; readonly recordVersion: number | null; readonly write: string; readonly moved: readonly FoundMoved[]; readonly saidIn: readonly SaidIn[] },
    writer: Writer): Fragment[] => [row.documentId === null || row.recordVersion === null ? writer : saidInOf({ ...writer, documentId: row.documentId, version: row.recordVersion }, row.write),
    ...row.saidIn, ...movedFragments(row)];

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

/** The writer of what stands beside a row, or of what holds now, as the model reads it: a row writer's words, by the kernel's mark. */
export const besideWriterForModel = (b: FoundBeside | FoundNow): string => writerForModel({ ...b, versionAt: null, dayOrder: null, source: null, version: null });
/** What stands beside a row as a prompt shows it: why, the field, the value as stored -- none for an end --, the document, its day, its writer's words. */
export const besideForModel = (b: FoundBeside) => ({ why: b.why, field: b.field === '' ? STATE_ITSELF : b.field, value: b.value, by: b.by, day: b.day,
    writer: besideWriterForModel(b) });

/** The writes whose own tags a text holds -- an amount's, an address's, a date of birth's --: two writes never share one, whatever the value. */
const writesOf = (text: string): string[] => parseTags(text).flatMap((tag) => (tag.kind === 'tier3' ? [tag.namespace] : []));
/** What of a row no longer holds, as the model is told it whatever the form: the field, none of the state itself, and the value given. */
const toldForModel = (m: FoundMoved) => ({
    ...(m.field === '' ? { field: STATE_ITSELF, value: null } : { field: m.field, value: m.value }), never: m.never, since: m.since, ended: m.ended,
    lastDay: m.ended === null ? null : dayBefore(m.ended), displacing: m.displacing, fact: m.fact === null ? null : { type: m.fact.type, key: m.fact.key },
    // Two values in front, never compared; or one, which nobody compared with the one it took the place of.
    notCompared: m.notCompared || (m.now.length === 1 && writesOf(m.now[0]!.value).some((write) => !writesOf(m.value).includes(write)) && writesOf(m.value).length > 0),
});
/**
 * What of a row no longer holds as a prompt shows it: the field and the value given, whether it ever held; each value that holds now in its
 * place, its document, its day and its writer's words, and since when; whether nobody compared them, being two writes' values; the day it
 * ended and the last it held, where nothing holds; whether the words are those that displace the row; and what fact it is of.
 */
export const movedForModel = (m: FoundMoved) => ({ ...toldForModel(m), now: m.now.map((n) => ({ value: n.value, by: n.by, day: n.day, bound: n.bound, writer: besideWriterForModel(n) })) });
/** What of a row or a record no longer holds, as a reply of a tool gives it to the model; and the names alone of the fields whose value it had no room to tell (withRoom). */
export type NoLongerHolds = { readonly no_longer_holds?: readonly unknown[]; readonly no_longer_holds_more?: readonly string[] };
/**
 * What of a row or a record no longer holds as a reply of a tool gives it to the model, nothing where all of it does: `source`, the name its
 * reply gives a document by; a record's names the other statements that say so (`proved_by`), by which its reads are followed (answer/reads.ts).
 */
export function noLongerHolds(moved: readonly FoundMoved[], source: 'by' | 'document'): NoLongerHolds {
    return moved.length === 0 ? {} : { no_longer_holds: moved.map((moving) => {
        const m = toldForModel(moving);
        return {
            ...(m.displacing ? { of: 'displaced' } : {}), ...(m.fact === null ? {} : { fact: m.fact }), field: m.field, value: m.value, ...(m.never ? { never_held: true } : {}),
            ...(moving.now.length === 0 ? { ended: m.ended, ...(m.lastDay === null ? {} : { last_day: m.lastDay }) }
                : { now: moving.now.map((n) => ({ value: n.value, ...(m.since === null ? {} : { since: m.since }), [source]: n.by, record: [n.clusterId, n.record],
                    day: dayForModel({ day: n.day, dayStated: !n.bound }), writer: besideWriterForModel(n) })) }),
            ...(m.notCompared ? { not_compared: true } : moving.now.length > 1 ? { undecided: true } : {}),
            ...(source === 'by' || moving.rests.length === 0 ? {} : { proved_by: moving.rests.map((r) => ({ document: r.by, ...(r.record === null ? {} : { record: [r.clusterId, r.record] }) })) }),
        };
    }) };
}

/**
 * The rows or records a reply has room for (`fits`), each in its place as the reply shows it, null for one it leaves out: first those it holds
 * with the names alone of the fields whose value no longer holds, in their order, so that none is left out for what does; then, in their order,
 * as much of that as fits beside them all, the names of the rest left (`no_longer_holds_more`).
 */
export function withRoom<T extends object>(rows: readonly T[], fits: (shown: readonly T[]) => boolean): Array<T | null> {
    if (fits(rows)) return [...rows];
    type Told = { readonly field: string };
    const told = rows.map((row): readonly Told[] => (row as { readonly no_longer_holds?: readonly Told[] }).no_longer_holds ?? []);
    const cut = (at: number, kept: number): T => {
        if (kept === told[at]!.length) return rows[at]!;
        const { no_longer_holds: _, ...bare } = rows[at] as T & { readonly no_longer_holds?: unknown };
        return { ...bare, ...(kept === 0 ? {} : { no_longer_holds: told[at]!.slice(0, kept) }), no_longer_holds_more: [...new Set(told[at]!.slice(kept).map((m) => m.field))] } as unknown as T;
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
