// The automatic types a deletion of documents finds without them, in its transaction. Its candidates, each automatic version born of one of the documents
// it takes or named by their records, locked in their ids' order once the documents' rows are held, are decided under that lock on what stands then:
// WITHDRAWN, one no record names once their records went and whose creator's document is gone, among them or before: its vocabulary unit goes with it by
// its key's cascade, its catalog's counts at the commit (vocabulary_counted.sql), and its writer's count of the types it created is their rows. KEPT, one
// another document's record names, or whose creator's document stands, for its contract, which that record is read by -- its name, its fields' names
// and types, its key --, and its creator's document, an id; the text its stage wrote from the documents it takes goes as what else is derived of them
// does. So that two deletions at once, of the version's creator and of its last user, leave it to the second. A version an administrator declared under
// such a type's id is no document's, and never locked: it stays as declared, its texts and its unit, whatever records name it. A stage naming a
// candidate commits before the decision reads it, or waits for the withdrawal and reads its catalog again (stageThree.ts).

import { and, asc, eq, exists, inArray, notExists, sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { REDACTED } from '../../../../packages/gbtag/src/index.ts';
import { documents, memories, recordTypes, vocabularyUnits } from '../schema/index.ts';

/**
 * The automatic versions of project `projectId` a deletion of `documentIds` may leave with no user, read and locked FOR UPDATE in their ids'
 * order, as a CTE `created` of the statement the deletion reads its documents' records by: born of one of them, by their writers' index,
 * or named by their records, wherever born; a declared version under their ids, none.
 */
export function createdBy(db: Executor, projectId: string, documentIds: readonly string[]) {
    const writers = db.select({ kind: documents.ownerKind, id: documents.ownerId }).from(documents)
        .where(and(eq(documents.projectId, projectId), inArray(documents.documentId, [...documentIds])));
    const named = db.selectDistinct({ name: memories.memoryType, version: memories.typeVersion }).from(memories)
        .where(and(eq(memories.projectId, projectId), inArray(memories.documentId, [...documentIds])));
    const candidates = db.select({ typeId: recordTypes.typeId }).from(recordTypes).where(and(eq(recordTypes.projectId, projectId), eq(recordTypes.origin, 'auto'),
        inArray(recordTypes.createdByDocument, [...documentIds]), inArray(sql`(${recordTypes.createdByKind}, ${recordTypes.createdBy})`, writers)))
        .union(db.select({ typeId: recordTypes.typeId }).from(recordTypes).where(and(eq(recordTypes.projectId, projectId), eq(recordTypes.origin, 'auto'),
            inArray(sql`(${recordTypes.typeName}, ${recordTypes.version})`, named))));
    return db.$with('created').as(db.select({ typeId: recordTypes.typeId }).from(recordTypes)
        .where(and(eq(recordTypes.projectId, projectId), inArray(recordTypes.typeId, candidates), eq(recordTypes.origin, 'auto')))
        .orderBy(asc(recordTypes.typeId), asc(recordTypes.version)).for('update'));
}

/** A version's fields without the text its stage wrote of them: each by its name, its type and whether a record must state it, its description REDACTED, its default, whatever it holds, out. */
const FIELDS_WITHOUT_TEXT = sql`(SELECT pg_catalog.jsonb_agg((f.value - 'default'::pg_catalog.text) || pg_catalog.jsonb_build_object('description', ${REDACTED}::pg_catalog.text) ORDER BY f.n)
    FROM pg_catalog.jsonb_array_elements(${recordTypes.fields}) WITH ORDINALITY AS f(value, n))`;

/**
 * Of the candidates `typeIds`, every automatic version no record names whose creator's document is gone deleted, and, of those one names, the versions born of
 * `documentIds` left without the text those gave them and their unit; a declared one, never: the types' names and versions (TYPE_VERSION) withdrawn or so written.
 * One statement, none without a candidate, run once the documents and their records are deleted, on a snapshot that reads all committed before the lock.
 */
export async function withdrawUnnamed(tx: Executor, projectId: string, documentIds: readonly string[], typeIds: readonly string[]):
    Promise<{ readonly names: string[]; readonly versions: string[] }> {
    if (typeIds.length === 0) return { names: [], versions: [] };
    const candidate = and(eq(recordTypes.projectId, projectId), inArray(recordTypes.typeId, [...typeIds]));
    const naming = tx.select({ one: sql`1` }).from(memories).where(and(eq(memories.projectId, recordTypes.projectId), eq(memories.memoryType, recordTypes.typeName),
        eq(memories.typeVersion, recordTypes.version)));
    const creating = tx.select({ one: sql`1` }).from(documents).where(and(eq(documents.projectId, recordTypes.projectId), eq(documents.documentId, recordTypes.createdByDocument)));
    const withdrawn = tx.$with('withdrawn').as(tx.delete(recordTypes).where(and(candidate, eq(recordTypes.origin, 'auto'), notExists(naming), notExists(creating)))
        .returning({ typeName: recordTypes.typeName, typeId: recordTypes.typeId, version: recordTypes.version }));
    const kept = tx.$with('kept').as(tx.update(recordTypes).set({ description: REDACTED, fields: FIELDS_WITHOUT_TEXT })
        .where(and(candidate, inArray(recordTypes.createdByDocument, [...documentIds]), exists(naming)))
        .returning({ typeName: recordTypes.typeName, typeId: recordTypes.typeId, version: recordTypes.version }));
    const units = tx.$with('units').as(tx.delete(vocabularyUnits).where(and(eq(vocabularyUnits.projectId, projectId),
        inArray(sql`(${vocabularyUnits.typeName}, ${vocabularyUnits.typeVersion})`, tx.select({ typeName: kept.typeName, version: kept.version }).from(kept)))).returning({ typeName: vocabularyUnits.typeName }));
    const changed = await tx.with(withdrawn, kept, units).select({ typeName: sql<string>`c.type_name`, version: sql<string>`c.version_id` })
        .from(sql`(SELECT w.type_name, w.type_id || ':' || w.version::pg_catalog.text AS version_id FROM ${withdrawn} w
            UNION ALL SELECT k.type_name, k.type_id || ':' || k.version::pg_catalog.text FROM ${kept} k) AS c`);
    return { names: [...new Set(changed.map((one) => one.typeName))], versions: [...new Set(changed.map((one) => one.version))] };
}
