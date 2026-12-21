// What a person's erasure reads of a project for a name of hers that no key says is there, since no masking read it: every text of it, after her
// rows are erased by her tags and keys (storeErasure.ts), the rows of each store in their keys' order, a lot at a time, where a reading stands
// kept on the erasure's record with what it found, so that an attempt after a failed one goes on from there (personErasureRecord.ts). It writes
// nothing and holds no lock: a document, a message or a held page it finds is read again and rewritten by the next erasure of her rows, under the
// project's mark, an administrator's text before that erasure moves the mark; and the reading after that one reads only what was written since the
// mark moved before this one began, which may rest on what it found, and every administrator's text again. Each text in its place in its document
// (cut.ts, placesOf), and another's whole name left whole, as that erasure reads them, so that what one finds the other rewrites.

import { and, asc, eq, gt, gte, isNotNull, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { MOST_STRETCH_WORDS, alone, type TextInPlace } from '../../../../packages/masker-wire/src/index.ts';
import { placesOf } from '../ingest/document/cut.ts';
import { conversationMessages, documents, ingestJobs, memories, passages, recordParticipants } from '../schema/index.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import {
    ADMINISTERED, administeredPage, briefTexts, inCalls, messageTexts, othersInClear, recordRead, type Administered, type ClearFormsRewrite, type FoundUnkeyed,
    type OthersBeside, type PersonErasure,
} from './storeErasure.ts';

/** Since when rows are read: what a stage wrote, and a page was masked, under the project's erasure mark `mark` or a later one; the messages from `at` on, by the database's clock. */
export type Since = { readonly mark: number; readonly at: string | null };

/** Every row of the project. */
export const EVERY_ROW: Since = Object.freeze({ mark: 0, at: null });

/** A row's key in its store, as its order compares it. */
type Key = readonly (string | number)[];

/** A reading as the erasure's record keeps it: since when it reads, and where it stands, the store in hand and the key of the last row read in it. */
export type Reading = { readonly since: Since; readonly store: number; readonly after: Key };

/** The start of a reading of the rows written `since`. */
export const readingOf = (since: Since): Reading => ({ since, store: 0, after: [] });

/**
 * A row a reading asks the masker for: its texts, each in its place; the document it is of, or the other names whole in clear on it, null for an
 * administrator's text, read beside those of the project's a stretch of it reads (OthersBeside); and what it is where her name is found in it.
 */
type Asked = {
    readonly places: readonly TextInPlace[]; readonly document: string | null; readonly others: readonly string[] | null; readonly found: Partial<FoundUnkeyed>;
};

/** The rows of a store past a key, `rows` at the most, and the key of the last, none where the store has no more. */
type Lot = { readonly asked: readonly Asked[]; readonly after: Key | null };
type Store = (db: Executor, projectId: string, since: Since, after: Key, rows: number) => Promise<Lot>;

/** A row of a document, found as its document: the next erasure reads that one whole. */
const ofDocument = (document: string, places: readonly TextInPlace[]): Asked => ({ places, document, others: [], found: { documents: [document] } });

/** Whether the stage that brought a document where it is wrote under the mark `since` names or a later one: the third element of its `stamp` (core.documents.erasure_mark). */
const writtenSince = (stamp: AnyColumn, since: Since): SQL => sql`(${stamp})[3] >= ${since.mark}::pg_catalog.int8`;

/** The passages, each in its place: those beside the first and the last of a lot read with it, for their words alone. */
const passagesLot: Store = async (db, projectId, since, [document = '', ordinal = 0], rows) => {
    const beside = MOST_STRETCH_WORDS - 1;
    const most = rows + 2 * beside;
    const read = await db.select({ documentId: passages.documentId, ordinal: passages.ordinal, page: passages.page, isTable: passages.isTable, text: passages.text })
        .from(documents).innerJoin(passages, and(eq(passages.projectId, documents.projectId), eq(passages.documentId, documents.documentId)))
        .where(and(eq(documents.projectId, projectId), gte(documents.documentId, String(document)), writtenSince(documents.erasureMark, since),
            or(gt(documents.documentId, String(document)), gt(passages.ordinal, Number(ordinal) - beside))))
        .orderBy(asc(documents.documentId), asc(passages.ordinal)).limit(most);
    const end = read.length < most ? read.length : most - beside;
    const asked: Asked[] = [];
    for (let from = 0, to = 0; from < end; from = to) {
        while (to < read.length && read[to]!.documentId === read[from]!.documentId) to += 1;
        const places = placesOf(read.slice(from, to));
        for (let i = from; i < Math.min(to, end); i++) {
            const { documentId, ordinal: own } = read[i]!;
            if (documentId !== document || own > Number(ordinal)) asked.push(ofDocument(documentId, [places[i - from]!]));
        }
    }
    const last = read.length < most ? undefined : read[end - 1];
    return { asked, after: last === undefined ? null : [last.documentId, last.ordinal] };
};

/** The documents' briefs, with their periods' labels. */
const briefsLot: Store = async (db, projectId, since, [document = ''], rows) => {
    const read = await db.select({ documentId: documents.documentId, brief: jsonbAsStored(documents.brief), documentPeriodLabel: documents.documentPeriodLabel }).from(documents)
        .where(and(eq(documents.projectId, projectId), gt(documents.documentId, String(document)), writtenSince(documents.erasureMark, since), or(isNotNull(documents.brief), isNotNull(documents.documentPeriodLabel))))
        .orderBy(asc(documents.documentId)).limit(rows);
    return { asked: read.map((d) => ofDocument(d.documentId, briefTexts(d).map(alone))), after: read.length < rows ? null : [read.at(-1)!.documentId] };
};

/** The records of the documents, with their participants' roles. */
const recordsLot: Store = async (db, projectId, since, [document = '', cluster = '', memory = ''], rows) => {
    const read = await db.select({
        documentId: documents.documentId, clusterId: memories.clusterId, memoryId: memories.memoryId, evidence: memories.evidence, eventPeriodLabel: memories.eventPeriodLabel,
        unitKey: jsonbAsStored(memories.unitKey), content: memories.content, extractedFields: jsonbAsStored(memories.extractedFields),
        markFields: jsonbAsStored(memories.markFields),
    }).from(documents).innerJoin(memories, and(eq(memories.projectId, documents.projectId), eq(memories.documentId, documents.documentId)))
        .where(and(eq(documents.projectId, projectId), gte(documents.documentId, String(document)), writtenSince(documents.erasureMark, since),
            or(gt(documents.documentId, String(document)), sql`(${memories.clusterId}, ${memories.memoryId}) > (${cluster}::pg_catalog.text, ${memory}::pg_catalog.text)`)))
        .orderBy(asc(documents.documentId), asc(memories.clusterId), asc(memories.memoryId)).limit(rows);
    const roles = new Map<string, string[]>();
    const keyOf = (r: { readonly clusterId: string; readonly memoryId: string }) => JSON.stringify([r.clusterId, r.memoryId]);
    for (const p of read.length === 0 ? [] : await db.select({
        clusterId: recordParticipants.clusterId, memoryId: recordParticipants.memoryId, role: recordParticipants.role, rolePeriodLabel: recordParticipants.rolePeriodLabel,
    }).from(recordParticipants).where(and(eq(recordParticipants.projectId, projectId), sql`(${recordParticipants.clusterId}, ${recordParticipants.memoryId}) IN (SELECT * FROM unnest(
        ${sql.param(read.map((r) => r.clusterId))}::pg_catalog.text[], ${sql.param(read.map((r) => r.memoryId))}::pg_catalog.text[]))`))
        .orderBy(recordParticipants.clusterId, recordParticipants.memoryId, recordParticipants.ordinal)) {
        roles.set(keyOf(p), [...roles.get(keyOf(p)) ?? [], p.role, p.rolePeriodLabel ?? '']);
    }
    const last = read.at(-1);
    return {
        asked: read.map((r) => ofDocument(r.documentId, recordRead(r, roles.get(keyOf(r)) ?? []).map(alone))),
        after: last === undefined || read.length < rows ? null : [last.documentId, last.clusterId, last.memoryId],
    };
};

/** The threads' messages: every key walked, whatever is read of it, so that no statement looks past a lot for one written since. */
const messagesLot: Store = async (db, projectId, since, [cluster = '', conversation = '', position = 0], rows) => {
    const read = await db.select({
        clusterId: conversationMessages.clusterId, conversationId: conversationMessages.conversationId, position: conversationMessages.position,
        text: sql<string | null>`CASE WHEN ${conversationMessages.createdAt} >= ${since.at ?? '-infinity'}::pg_catalog.timestamptz THEN ${conversationMessages.text} END`,
        answer: sql<unknown>`CASE WHEN ${conversationMessages.createdAt} >= ${since.at ?? '-infinity'}::pg_catalog.timestamptz THEN ${conversationMessages.answer} END`,
        erasureKeys: conversationMessages.erasureKeys,
    }).from(conversationMessages).where(and(eq(conversationMessages.projectId, projectId),
        sql`(${conversationMessages.clusterId}, ${conversationMessages.conversationId}, ${conversationMessages.position}) > (${cluster}::pg_catalog.text, ${conversation}::pg_catalog.text, ${position}::pg_catalog.int4)`))
        .orderBy(asc(conversationMessages.clusterId), asc(conversationMessages.conversationId), asc(conversationMessages.position)).limit(rows);
    const last = read.at(-1);
    return {
        asked: read.flatMap((m) => (m.text === null ? [] : [{
            places: messageTexts({ text: m.text, answer: m.answer }).map(alone), document: null, others: m.erasureKeys,
            found: { messages: [[m.clusterId, m.conversationId, m.position] as const] },
        }])),
        after: last === undefined || read.length < rows ? null : [last.clusterId, last.conversationId, last.position],
    };
};

/** The pages held for their document's first stage: each its masked text, which no row of a store holds yet. */
const heldPagesLot: Store = async (db, projectId, since, [job = ''], rows) => {
    const read = await db.select({
        jobId: ingestJobs.jobId, text: sql<string>`${ingestJobs.request} -> 'source' ->> 'content'`, keys: sql<string[] | null>`${ingestJobs.request} -> 'source' -> 'erasureKeys'`,
    }).from(ingestJobs).where(and(eq(ingestJobs.projectId, projectId), eq(ingestJobs.kind, 'page'), eq(ingestJobs.state, 'held'), gt(ingestJobs.jobId, String(job)),
        gte(ingestJobs.erasureMark, since.mark))).orderBy(asc(ingestJobs.jobId)).limit(rows);
    return {
        asked: read.map((p) => ({ places: [alone(p.text)], document: null, others: p.keys ?? [], found: { pages: [p.jobId] } })),
        after: read.length < rows ? null : [read.at(-1)!.jobId],
    };
};

/**
 * The texts an administrator wrote of `of`'s table, each alone, its row's: every row at each reading, since no mark stamps one and an app's name is
 * written again in its row; one found as its row, which the next erasure of her rows rewrites (storeErasure.ts, administeredAfter).
 */
const administeredLot = (of: Administered): Store => async (db, projectId, _since, [after = ''], rows) => {
    const read = await administeredPage(db, of, projectId, String(after), rows);
    return {
        asked: read.map((row) => ({ places: row.texts.map((text) => alone(text ?? '')), document: null, others: null, found: { administered: [[of.table, row.key] as const] } })),
        after: read.length < rows ? null : [read.at(-1)!.key],
    };
};

/** The stores whose texts a reading reads, in its order, and the texts an administrator writes. A record of no document is none of them: nothing writes one. */
const STORES: readonly Store[] = [passagesLot, briefsLot, recordsLot, messagesLot, heldPagesLot, ...ADMINISTERED.map(administeredLot)];

/** Whether a reading has read its last store to its end. */
export const readingEnded = (reading: Reading): boolean => reading.store >= STORES.length;

/**
 * Of the rows `asked`, those in which the masker finds a name of hers: asked first of all of them with no other name, in as few calls as hold
 * their texts; then, of one it found her in, with the other names of its row, of its document or, an administrator's text, of the project a stretch
 * of it reads, as the masker reads them and rewrites it once (OthersBeside), one of which may hold hers inside it.
 */
async function holdingHer(db: Executor, erasure: PersonErasure, asked: readonly Asked[], rewriteClear: ClearFormsRewrite, othersBeside: OthersBeside): Promise<Asked[]> {
    const changed = async (of: readonly Asked[], others: readonly string[]): Promise<Asked[]> => {
        const holding = new Set<Asked>();
        for (const call of inCalls(of.flatMap((row) => row.places.filter(({ text }) => text !== '').map((place) => ({ row, place }))))) {
            const done = await rewriteClear(call.map(({ place }) => place), others, true);
            if (done.length !== call.length) throw new Error(`the masker read ${done.length} texts of ${call.length}`);
            done.forEach((read, i) => { if (read.text !== call[i]!.place.text) holding.add(call[i]!.row); });
        }
        return of.filter((row) => holding.has(row));
    };
    const first = await changed(asked, []);
    const named = await othersInClear(db, erasure, [...new Set(first.flatMap((row) => row.document ?? []))]);
    // An administrator's text's: rewritten beside the project's names a stretch of it reads, held where one of its texts still changes.
    const administered = first.filter((row) => row.others === null).map((row) => ({ row, places: row.places.filter(({ text }) => text !== '') }));
    const read = administered.length === 0 ? [] : await othersBeside(administered.flatMap(({ places }) => places));
    let at = 0;
    const project = new Map(administered.map(({ row, places }) => [row, places.map((place) => read[at++]?.text !== place.text).includes(true)]));
    const held: Asked[] = [];
    for (const row of first) {
        if (row.others === null) {
            if (project.get(row) === true) held.push(row);
            continue;
        }
        const others = row.document !== null ? [...named.get(row.document) ?? []] : row.others.filter((key) => !erasure.erasureKeys.includes(key));
        if (others.length === 0 || (await changed([row], others)).length > 0) held.push(row);
    }
    return held;
}

/**
 * The next lot of a reading, `rows` rows of the store in hand at the most, the project's names an administrator's text is read beside `others`'s: where it
 * stands after it, and what it found beside `found`, each once.
 */
export async function readLot(db: Executor, erasure: PersonErasure, reading: Reading, found: FoundUnkeyed, rows: number, rewriteClear: ClearFormsRewrite,
    others: OthersBeside): Promise<{ readonly reading: Reading; readonly found: FoundUnkeyed }> {
    const lotOf = STORES[reading.store]!;
    const { asked, after } = await lotOf(db, erasure.projectId, reading.since, reading.after, rows);
    const held = await holdingHer(db, erasure, asked, rewriteClear, others);
    const once = <T>(before: readonly T[], more: readonly T[]): T[] => [...new Map([...before, ...more].map((one) => [JSON.stringify(one), one])).values()];
    return {
        reading: after === null ? { ...reading, store: reading.store + 1, after: [] } : { ...reading, after },
        found: held.length === 0 ? found : {
            documents: once(found.documents, held.flatMap((row) => row.found.documents ?? [])), messages: once(found.messages, held.flatMap((row) => row.found.messages ?? [])),
            pages: once(found.pages, held.flatMap((row) => row.found.pages ?? [])), administered: once(found.administered, held.flatMap((row) => row.found.administered ?? [])),
        },
    };
}
