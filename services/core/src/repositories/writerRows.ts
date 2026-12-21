// What a writer wrote in a project, taken by its namespace (owner_kind, owner_id), a part a transaction: for a person's erasure by her account
// (accountErasure.ts) and an app's end user's deletion alike. A document a part, by the document's deletion that exists (storeErasure.ts,
// deleteSource), a fact a turn of hers remembered among them, so that what was derived of it goes with it, its source is fenced and its upkeep
// asked; then her other rows, a batch a part, each with the writes it alone named, their dictionaries with them: her records of no document, her
// jobs whatever their state, her conversations with their threads, the turns she wrote in any other, her memory ids; then her id cleared where
// a row stays without her: the asker of a request, a type's creator, a tombstone's owner a member reads. Her documents' fences stay, as any
// deletion's: they name no writer.
// Each part adds the identities its rows named to the project's day's batch, after them, counted among the deletions of the project's texts where it
// took a key of them. What is left is read again before each part, so that one stopped is taken again, and what she sends meanwhile goes with the rest.

import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { clusters, documents, memories } from '../schema/index.ts';
import { instant } from './administration.ts';
import { tagEntity } from './clearMaterial.ts';
import { retireUnnamed } from './documentStages.ts';
import { NOTHING_TAKEN, caughtUp, counterMoved, retireDerived, walkCounting, walkOf, type Behind } from './derivedAnswers.ts';
import type { ChangeOwners } from './changeOwners.ts';
import { writerChangesTaken, writerTombstones } from './documentChanges.ts';
import { batchAdded, batchLast, keyed, requestKeyed } from './stepAsks.ts';
import { boundOf, deleteSource, heldWithBinders, memoriesAmong } from './storeErasure.ts';

/**
 * A writer of a project by its namespace: a member, by her subject, or an app's end user, by the app's id, a '/' and hers; and the owner her
 * change rows name her by (changeOwners.ts), which writerOf derives.
 */
export type Writer = { readonly projectId: string; readonly ownerKind: 'subject' | 'app_end_user'; readonly ownerId: string; readonly changeOwner: string };

/** The writer of `namespace` in the project `projectId`, her change rows' owner derived by `owners`. */
export const writerOf = (projectId: string, namespace: { readonly kind: Writer['ownerKind']; readonly id: string }, owners: ChangeOwners): Writer =>
    Object.freeze({ projectId, ownerKind: namespace.kind, ownerId: namespace.id, changeOwner: owners(namespace) });

/** The rows of `o` a writer owns in its project. */
const owned = (w: Writer): SQL => sql`o.project_id = ${w.projectId} AND o.owner_kind = ${w.ownerKind} AND o.owner_id = ${w.ownerId}`;

/** Her change rows `o`, by the owner they name her by. */
const ownedChanges = (w: Writer): SQL => sql`o.project_id = ${w.projectId} AND o.owner_kind = ${w.ownerKind} AND o.owner_id = ${w.changeOwner}`;

/** A document of the writer's, none where it has none: a Space at a time, by the Space's index of its owners (documents_source_uq). */
function aDocument(db: Executor, w: Writer) {
    const inSpace = db.select({ documentId: documents.documentId }).from(documents).where(and(eq(documents.projectId, clusters.projectId), eq(documents.clusterId, clusters.clusterId),
        eq(documents.ownerKind, w.ownerKind), eq(documents.ownerId, w.ownerId))).limit(1).as('in_space');
    return db.select({ documentId: inSpace.documentId }).from(clusters).innerJoinLateral(inSpace, sql`true`).where(eq(clusters.projectId, w.projectId)).limit(1);
}

/** The writer's records, once its documents are gone those of no document; in the Space `spaceId` alone where it is given, none where it is null. */
const itsRecords = (w: Writer, spaceId?: string | null) => and(eq(memories.projectId, w.projectId), eq(memories.ownerKind, w.ownerKind), eq(memories.ownerId, w.ownerId),
    ...(spaceId === undefined ? [] : [eq(memories.clusterId, sql`${spaceId}::pg_catalog.text`)]));

/** How many rows `changed`, a statement that returns a row each, changed. */
async function counted(tx: Transaction, changed: SQL): Promise<number> {
    const [row] = await tx.execute<{ rows: number }>(sql`WITH changed AS (${changed} RETURNING 1) SELECT pg_catalog.count(*)::pg_catalog.int4 AS "rows" FROM changed`);
    return row?.rows ?? 0;
}

/** The turns `o` the writer sent, by their actor: a person's alone, an end user's being her app's key's. */
const sentBy = (w: Writer): SQL => sql`o.project_id = ${w.projectId} AND o.role = 'turn' AND o.actor_kind = ${w.ownerKind} AND o.actor_id = ${w.ownerId}`;

/**
 * The messages `o` of the project's threads that `of` says, `rows` at most, held with every answer derived from the writes of their turns, and every later answer of
 * each thread a turn left, as one set in their places' order, retired, and deleted in that statement (derivedAnswers.ts, walkOf); counted where one held a key by the
 * last statement that takes their rows, their writes' retirement (retireUnnamed), or that one where they name none; last, the identities they named batched. How many.
 */
async function takeMessages(tx: Transaction, w: Writer, at: number, of: SQL, rows: number): Promise<number> {
    const walk = walkOf(w.projectId, NOTHING_TAKEN, sql`SELECT o.cluster_id, o.conversation_id, o.position, o.tier3_ns AS ns, o.role = 'turn' AS place, true AS going
    FROM core.conversation_messages o WHERE o.project_id = ${w.projectId} AND ${of} LIMIT ${rows}`);
    const count = batchAdded(w.projectId, instant(at), sql`SELECT NULL::pg_catalog.text WHERE false`,
        { deletion: false, counted: sql`${walk.keyed} AND NOT EXISTS (SELECT 1 FROM gone g WHERE g.tier3_ns IS NOT NULL)`, after: ['gone', 'retired', 'unbound'] });
    const [gone] = await tx.execute<{ rows: number; namespaces: string[] | null; born: string[]; keyed: boolean; behind: Behind[] }>(sql`WITH RECURSIVE ${walk.cte('deleted')},
gone AS (
    DELETE FROM core.conversation_messages x USING held h WHERE h.kind = 'own' AND x.project_id = ${w.projectId} AND x.cluster_id = h.cluster_id
        AND x.conversation_id = h.conversation_id AND x.position = h.position
    RETURNING x.tier3_ns, x.tags
),
${count.cte}
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "rows",
    (SELECT pg_catalog.array_agg(g.tier3_ns) FILTER (WHERE g.tier3_ns IS NOT NULL) FROM gone g) AS "namespaces",
    ARRAY(SELECT DISTINCT ${tagEntity(sql`t.tag`)} FROM gone n, pg_catalog.unnest(n.tags) AS t(tag)) AS "born", ${walk.told} AS "retired", ${walk.keyed} AS "keyed",
    ${walk.behind} AS "behind", ${count.told} AS "told"`);
    await caughtUp(tx, w.projectId, gone?.behind ?? [], 'deleted');
    await retireUnnamed(tx, w.projectId, gone?.namespaces ?? [], { projects: gone?.keyed === true ? [w.projectId] : [], at });
    await batchLast(tx, w.projectId, at, gone?.born ?? []);
    return gone?.rows ?? 0;
}

/** The writer's first Space, by its id, of the turns she sent: its id as `cluster_id`, for its counter (counterMoved). */
const firstSpace = (w: Writer): SQL => sql`SELECT o.cluster_id FROM core.conversation_messages o WHERE ${sentBy(w)} ORDER BY o.cluster_id LIMIT 1`;

type Part = {
    /** Whether the writer has a row of the part left. */
    readonly left: (db: Executor, w: Writer) => SQL;
    /**
     * The part's next rows taken at `at`, `rows` at most, a document one: how many. The memories among them handed to `settle`, which an account's
     * erasure settles once their transaction has committed (storeErasure.ts, bindingsSettled); an end user's, which she alone reads, none bound.
     */
    readonly take: (tx: Transaction, w: Writer, at: number, rows: number, settle?: (memories: readonly string[]) => void) => Promise<number>;
};

/** The parts, in their order: each table of the schema that names a writer's namespace but those its documents' deletion reaches (accountErasure.test.ts). */
export const WRITER_PARTS: { readonly [part: string]: Part } = {
    // Its Space's counter first, read with the document (derivedAnswers.ts, counterMoved); the document then locked with the documents bound to it
    // and deleted, every answer derived from it retired.
    documents: {
        left: (db, w) => sql`EXISTS (${aDocument(db, w)})`,
        async take(tx, w, at, _rows, settle) {
            const first = await counterMoved<{ cluster_id: string; document_id: string }>(tx, w.projectId, tx.select({ cluster_id: documents.clusterId, document_id: documents.documentId })
                .from(documents).where(and(eq(documents.projectId, w.projectId), inArray(documents.documentId, aDocument(tx, w)))));
            if (first === null) return 0;
            const { held: [held], bindings } = boundOf(await heldWithBinders(tx, w.projectId, sql`SELECT ${first.document_id}::pg_catalog.text AS document_id`));
            if (held === undefined) return 0;
            await deleteSource(tx, w.projectId, [held], new Date(at), bindings);
            settle?.(memoriesAmong([held]));
            return 1;
        },
    },
    // Her documents' tombstones, by the owner they name her by: a lot a part, after her documents; those a member reads kept for their followers
    // under an owner that names no one, the others deleted, a live row never, which sends the next part back to her documents (documentChanges.ts,
    // writerTombstones, writerChangesTaken).
    document_changes: {
        left: (_db, w) => sql`EXISTS (SELECT 1 FROM core.document_changes o WHERE ${writerTombstones(ownedChanges(w))})`,
        take: (tx, w, _at, rows) => writerChangesTaken(tx, ownedChanges(w), rows),
    },
    memories: {
        left(db, w) {
            const record = db.select({ one: sql`1` }).from(memories).where(itsRecords(w));
            return sql`EXISTS (${record})`;
        },
        // A Space at a time, its counter first: with a record, the write it names, retired where no other row does, every answer derived from it, and
        // last the identities it named added to the day's batch.
        async take(tx, w, at, rows) {
            const space = await counterMoved<{ cluster_id: string }>(tx, w.projectId, tx.select({ cluster_id: memories.clusterId }).from(memories).where(itsRecords(w))
                .orderBy(asc(memories.clusterId)).limit(1));
            // None left: its statements take none, its Space none.
            const spaceId = space?.cluster_id ?? null;
            const first = tx.select({ clusterId: memories.clusterId, memoryId: memories.memoryId }).from(memories).where(itsRecords(w, spaceId)).limit(rows);
            const gone = tx.$with('gone').as(tx.delete(memories).where(and(itsRecords(w, spaceId), inArray(sql`(${memories.clusterId}, ${memories.memoryId})`, first)))
                .returning({ ns: memories.tier3Ns, tags: memories.tags, keyed: sql<boolean>`${keyed(memories.erasureKeys, memories.pieceKeys)}`.as('keyed') }));
            const [row] = await tx.with(gone).select({ rows: sql<number>`pg_catalog.count(*)::pg_catalog.int4`, namespaces: sql<string[] | null>`pg_catalog.array_agg(DISTINCT ${gone.ns})`,
                born: sql<string[]>`ARRAY(SELECT DISTINCT ${tagEntity(sql`t.tag`)} FROM gone g, pg_catalog.unnest(g.tags) AS t(tag))`,
                keyed: sql<boolean>`coalesce(pg_catalog.bool_or(${gone.keyed}), false)` }).from(gone);
            await retireUnnamed(tx, w.projectId, row?.namespaces ?? []);
            // Counted, where it took a key, by the walk of their writes, the last statement that takes its rows.
            await retireDerived(tx, w.projectId, { writes: row?.namespaces ?? [], versions: [], facts: [], copies: [] }, 'deleted', undefined, walkCounting(row?.keyed === true));
            await batchLast(tx, w.projectId, at, row?.born ?? []);
            return row?.rows ?? 0;
        },
    },
    // The identities a page's type map named added to the day's batch, in the statement that takes its jobs, after them, counted where a request held a key.
    ingest_jobs: {
        left: (_db, w) => sql`EXISTS (SELECT 1 FROM core.ingest_jobs o WHERE ${owned(w)})`,
        async take(tx, w, at, rows) {
            const batch = batchAdded(w.projectId, instant(at), sql`SELECT pg_catalog.jsonb_object_keys(g.type_map) FROM gone g WHERE g.type_map IS NOT NULL`,
                { deletion: false, counted: sql`EXISTS (SELECT 1 FROM gone g WHERE g.keyed)`, after: ['gone'] });
            const [row] = await tx.execute<{ rows: number }>(sql`WITH gone AS (
    DELETE FROM core.ingest_jobs x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.ingest_jobs o WHERE ${owned(w)} LIMIT ${rows})) RETURNING x.type_map,
        ${requestKeyed(sql`x.request`)} AS keyed
),
${batch.cte}
SELECT pg_catalog.count(*)::pg_catalog.int4 AS "rows", ${batch.told} AS "told" FROM gone`);
            return row?.rows ?? 0;
        },
    },
    // A Space at a time, its counter first, as a chat's deletion takes it, so that the two deleting one conversation run one after the other; locked
    // FOR KEY SHARE before their threads are read, so that a turn in flight of one waits and finds none to write in, and a walk that moves another's
    // generation waits on none (derivedAnswers.ts, walkOf). Each goes once its delete finds no message of its thread: a lot short of its rows may
    // have met messages a Space's purge took first, with others of the thread past the lot, which its cascade would take without their walk.
    conversations: {
        left: (_db, w) => sql`EXISTS (SELECT 1 FROM core.conversations o WHERE ${owned(w)})`,
        async take(tx, w, at, rows) {
            const space = await counterMoved<{ cluster_id: string }>(tx, w.projectId, sql`SELECT o.cluster_id FROM core.conversations o WHERE ${owned(w)} ORDER BY o.cluster_id LIMIT 1`);
            if (space === null) return 0;
            const hers = await tx.execute<{ space: string; id: string }>(sql`SELECT o.cluster_id AS space, o.conversation_id AS id FROM core.conversations o WHERE ${owned(w)}
                AND o.cluster_id = ${space.cluster_id} ORDER BY o.conversation_id LIMIT ${rows} FOR KEY SHARE`);
            const locked = sql`(SELECT * FROM ROWS FROM (pg_catalog.unnest(${sql.param(hers.map((c) => c.space))}::pg_catalog.text[]), pg_catalog.unnest(${sql.param(hers.map((c) => c.id))}::pg_catalog.text[])))`;
            const messages = await takeMessages(tx, w, at, sql`(o.cluster_id, o.conversation_id) IN ${locked}`, rows);
            if (messages < rows) await tx.execute(sql`DELETE FROM core.conversations o WHERE o.project_id = ${w.projectId} AND (o.cluster_id, o.conversation_id) IN ${locked}
                AND NOT EXISTS (SELECT 1 FROM core.conversation_messages m WHERE m.project_id = o.project_id AND m.cluster_id = o.cluster_id AND m.conversation_id = o.conversation_id)`);
            return hers.length;
        },
    },
    // A turn keeps who sent it: a person's, of her session, in a conversation that is none of hers, with the answer it was given; a Space at a time,
    // its counter first, so that a turn of the thread in flight, which reads hers, writes nothing.
    conversation_messages: {
        left: (_db, w) => sql`EXISTS (SELECT 1 FROM core.conversation_messages o WHERE ${sentBy(w)})`,
        async take(tx, w, at, rows) {
            const space = await counterMoved<{ cluster_id: string }>(tx, w.projectId, firstSpace(w));
            if (space === null) return 0;
            return takeMessages(tx, w, at, sql`(o.cluster_id, o.conversation_id, o.position) IN (SELECT t.cluster_id, t.conversation_id, t.position + n.past FROM (
            SELECT o.cluster_id, o.conversation_id, o.position FROM core.conversation_messages o WHERE ${sentBy(w)} AND o.cluster_id = ${space.cluster_id} LIMIT ${rows}) t
            CROSS JOIN (VALUES (0), (1)) AS n(past)) AND (o.role = 'answer' OR ${sentBy(w)})`, 2 * rows);
        },
    },
    // With an id, the namespaces of its writes no row names: a job's that wrote no row among them.
    memory_ids: {
        left: (_db, w) => sql`EXISTS (SELECT 1 FROM core.memory_ids o WHERE ${owned(w)})`,
        async take(tx, w, _at, rows) {
            const [gone] = await tx.execute<{ rows: number; namespaces: string[] | null }>(sql`WITH gone AS (
    DELETE FROM core.memory_ids x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.memory_ids o WHERE ${owned(w)} LIMIT ${rows})) RETURNING x.project_id, x.cluster_id, x.memory_id
)
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "rows",
    (SELECT pg_catalog.array_agg(n.ns) FROM gone g JOIN core.tier3_namespaces n ON n.project_id = g.project_id AND n.cluster_id = g.cluster_id AND n.memory_id = g.memory_id) AS "namespaces"`);
            await retireUnnamed(tx, w.projectId, gone?.namespaces ?? []);
            return gone?.rows ?? 0;
        },
    },
    person_requests: {
        left: (_db, w) => sql`EXISTS (SELECT 1 FROM core.person_requests o WHERE ${owned(w)})`,
        take: (tx, w) => counted(tx, sql`UPDATE core.person_requests o SET owner_id = NULL, asked_digest = NULL WHERE ${owned(w)}`),
    },
    // Her types' versions locked in their ids' order before they are written, as every taker of the catalog's versions takes them (createdTypes.ts).
    record_types: {
        left: (_db, w) => sql`EXISTS (SELECT 1 FROM core.record_types o WHERE o.project_id = ${w.projectId} AND o.created_by_kind = ${w.ownerKind} AND o.created_by = ${w.ownerId})`,
        take: (tx, w) => counted(tx, sql`UPDATE core.record_types o SET created_by = NULL WHERE (o.project_id, o.type_id, o.version) IN (
            SELECT t.project_id, t.type_id, t.version FROM core.record_types t WHERE t.project_id = ${w.projectId} AND t.created_by_kind = ${w.ownerKind}
                AND t.created_by = ${w.ownerId} ORDER BY t.type_id, t.version FOR NO KEY UPDATE)`),
    },
};

/** What is left of the writer's rows, the first part that holds one, in the parts' order: the part's name, or none. */
export function writerLeft(db: Executor, w: Writer): SQL {
    return sql`CASE ${sql.join(Object.entries(WRITER_PARTS).map(([name, part]) => sql`WHEN ${part.left(db, w)} THEN ${name}::pg_catalog.text`), sql`\n    `)} END`;
}

/** What is left of the writer's rows, read in a statement of its own (writerLeft). */
export async function readWriterLeft(db: Executor, w: Writer): Promise<string | null> {
    const [row] = await db.execute<{ left: string | null }>(sql`SELECT ${writerLeft(db, w)} AS "left"`);
    return row?.left ?? null;
}

/** The tables the parts write beside what a document's deletion asks for itself, the upkeep's roots, asked once the last part is done: their project's row among them, whose reach holds its batch. */
export const WRITER_ROOTS: readonly string[] = [...Object.keys(WRITER_PARTS), 'tier3_namespaces', 'identity_steps'];
