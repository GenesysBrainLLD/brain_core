// What changed of a document, for its followers: its change row, one a document, upserted in the statement each writer already runs -- a
// stage's transition, the third stage's records -- from the document's row as that statement moved or read it, its owner the one the core
// derives (changeOwners.ts); moved by an erasure's rewrite, and turned into its tombstone in the statement that deletes the document. Ids,
// counts, closed words, a digest and instants: never a value or a name. Stamped at the commit (services/core/db/change_ticketed.sql).

import { and, eq, isNotNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import {
    decideMemoryRead, type MemoryReader, type MemoryReadScope, type Namespace, type SpacePublication, type StoredMemoryReadFacts,
} from '../../../../packages/kernel-authorization/src/index.ts';
import { FEED_PAGE_MOST } from '../../../../packages/surface/src/index.ts';
import { documentChanges, memories, type DOCUMENT_CHANGES } from '../schema/index.ts';
import { changeReaderOf, type ChangeOwners } from './changeOwners.ts';
import { instantOf } from './instants.ts';
import { anyOf } from './listParameter.ts';
import { checkNames, publishedInItsSpace, readRuleConditions, readsNothing, ruleNames, type ReadFactColumns, type ReadFilters } from './readRule.ts';
import { ReadRuleDisagreement } from './statementFailures.ts';

export type DocumentChange = typeof DOCUMENT_CHANGES[number];

/** The columns of a document's row a change row copies, as the statement that moved or read the row returns them (documentStages.ts, CHANGED_COLUMNS). */
export type ChangedColumn = 'projectId' | 'clusterId' | 'documentId' | 'ownerKind' | 'ownerId' | 'spacePublication' | 'version' | 'stage' | 'source' | 'speaker'
    | 'host' | 'versionAt' | 'replacesDocument';

/** A relation of a statement holding a document's row by those columns: the moved row's common table expression. */
export type ChangedRow = { readonly [K in ChangedColumn]: SQLWrapper } & SQLWrapper;

/** Every id of `lists`, each once, in their order: what a change row's lists are written as, its types' and the memories it replaced. */
export const idListOf = (...lists: SQL[]): SQL => sql`ARRAY(SELECT DISTINCT t.id FROM pg_catalog.unnest(${sql.join(lists, sql` || `)}) AS t(id)
    WHERE t.id IS NOT NULL ORDER BY t.id)`;

/** No type id: a version's types before its records. */
export const NO_TYPES: SQL = sql`'{}'::pg_catalog.text[]`;

/**
 * The catalog's types `types` names, each by its name and version, as a common table expression of the statement that writes a third stage's first
 * records, `types`: read once a version, its records' insert and its change row both reading it (documentStages.ts, insertRecords). Of records that a
 * text gave (`texts`), each with whether it takes them, `taking`: its row held FOR SHARE to the commit, in their ids' order as a deletion holds them
 * (createdTypes.ts), so that an administrator who closes the version or leaves its type to typed writes is answered before these records are written,
 * which it then refuses, or after their commit. A typed write's are taken as its door admitted them, no row held.
 */
export function typesNamed(db: Executor, projectId: string, types: ReadonlyArray<{ readonly memoryType?: string | null; readonly typeVersion?: number | null }>, texts: boolean) {
    const named = types.flatMap((t) => (typeof t.memoryType === 'string' && typeof t.typeVersion === 'number' ? [{ typeName: t.memoryType, typeVersion: t.typeVersion }] : []));
    return db.$with('types', {
        typeName: sql<string>`type_name`.as('type_name'), version: sql<number>`version`.as('version'), typeId: sql<string>`type_id`.as('type_id'), taking: sql<boolean>`taking`.as('taking'),
    }).as(sql`SELECT t.type_name, t.version, t.type_id, ${texts ? sql`t.state = 'open' AND NOT t.typed_writes_only` : sql`true`} AS taking FROM core.record_types AS t
        WHERE t.project_id = ${projectId} AND (t.type_name, t.version) IN (
            SELECT * FROM ROWS FROM (pg_catalog.unnest(${sql.param(named.map((t) => t.typeName))}::pg_catalog.text[]),
                pg_catalog.unnest(${sql.param(named.map((t) => t.typeVersion))}::pg_catalog.int4[])))${texts ? sql` ORDER BY t.type_id, t.version FOR SHARE OF t` : sql``}`);
}

/** A document's row as its transition returned it, carried to a later statement of its transaction: its publication's presence alone, its instant as text. */
export type MovedRow = {
    readonly projectId: string; readonly clusterId: string; readonly documentId: string; readonly ownerKind: string; readonly ownerId: string; readonly published: boolean;
    readonly version: number; readonly stage: number; readonly source: string; readonly speaker: string; readonly host: string | null; readonly versionAt: string;
    readonly replacesDocument: string | null;
};

/**
 * The row `moved` holds as a common table expression, `moved`, by its values: what changeWritten reads where the statement that writes the change row is
 * not the one that moved the row. Its publication read for its presence alone, as the change row's copy is (changeWritten).
 */
export function movedRowOf(db: Executor, moved: MovedRow) {
    return db.$with('moved', {
        projectId: sql<string>`project_id`.as('project_id'), clusterId: sql<string>`cluster_id`.as('cluster_id'),
        documentId: sql<string>`document_id`.as('document_id'), ownerKind: sql<string>`owner_kind`.as('owner_kind'), ownerId: sql<string>`owner_id`.as('owner_id'),
        spacePublication: sql<unknown>`space_publication`.as('space_publication'), version: sql<number>`version`.as('version'), stage: sql<number>`stage`.as('stage'),
        source: sql<string>`source`.as('source'), speaker: sql<string>`speaker`.as('speaker'), host: sql<string | null>`host`.as('host'),
        versionAt: sql<Date>`version_at`.as('version_at'), replacesDocument: sql<string | null>`replaces_document`.as('replaces_document'),
    }).as(sql`SELECT ${moved.projectId}::pg_catalog.text AS project_id, ${moved.clusterId}::pg_catalog.text AS cluster_id, ${moved.documentId}::pg_catalog.text AS document_id,
        ${moved.ownerKind}::pg_catalog.text AS owner_kind, ${moved.ownerId}::pg_catalog.text AS owner_id,
        CASE WHEN ${moved.published}::pg_catalog.bool THEN '{}'::pg_catalog.jsonb END AS space_publication, ${moved.version}::pg_catalog.int4 AS version,
        ${moved.stage}::pg_catalog.int4 AS stage, ${moved.source}::pg_catalog.text AS source, ${moved.speaker}::pg_catalog.text AS speaker, ${moved.host}::pg_catalog.text AS host,
        ${moved.versionAt}::pg_catalog.timestamptz AS version_at, ${moved.replacesDocument}::pg_catalog.text AS replaces_document`);
}

/**
 * The owner a change row names, as its writer holds it in memory: the document's namespace, the id the core derives of it (changeOwners.ts),
 * and the copy of a publication to the document's Space naming that id (ingest/contract.ts, spacePublicationFor), none where it is none.
 */
export type ChangeOwner = { readonly namespace: Namespace; readonly id: string; readonly publication: SpacePublication | null };

/**
 * The change row of the document `row` holds, as one common table expression of the statement that moved it: `change`, one more change folded by a transaction
 * -- once its ticket is taken --, its records' type ids now, `now`, and every one it ever held, its ticket taken at the commit; read facts, version, stage and
 * writing copied from the row, but its owner, `owner`'s, held to the row's (NULL, refused, where they differ), and its publication, `owner`'s copy.
 */
export function changeWritten(db: Executor, row: ChangedRow, change: Exclude<DocumentChange, 'deleted'>, now: SQL, owner: ChangeOwner) {
    // A row of no publication holds none: the copy, its JSON's `null` an owner no publication could name, is read only where the row has one.
    const copy = JSON.stringify(owner.publication);
    return db.$with('changed').as(db.insert(documentChanges).select(db.select({
        projectId: sql<string>`${row.projectId}`.as('project_id'), clusterId: sql<string>`${row.clusterId}`.as('cluster_id'),
        documentId: sql<string>`${row.documentId}`.as('document_id'), ownerKind: sql<string>`${row.ownerKind}`.as('owner_kind'),
        ownerId: sql<string>`CASE WHEN ${row.ownerKind} = ${owner.namespace.kind}::pg_catalog.text AND ${row.ownerId} = ${owner.namespace.id}::pg_catalog.text
            THEN ${owner.id}::pg_catalog.text END`.as('owner_id'),
        spacePublication: sql<unknown>`CASE WHEN ${row.spacePublication} IS NOT NULL THEN ${copy}::pg_catalog.jsonb END`.as('space_publication'),
        version: sql<number>`${row.version}`.as('version'), stage: sql<number>`${row.stage}`.as('stage'), change: sql<string>`${change}::pg_catalog.text`.as('change'),
        changes: sql<number>`1`.as('changes'), typeIds: sql<string[]>`${now}`.as('type_ids'), typeIdsEver: sql<string[]>`${now}`.as('type_ids_ever'),
        source: sql<string>`${row.source}`.as('source'), speaker: sql<string>`${row.speaker}`.as('speaker'), host: sql<string | null>`${row.host}`.as('host'),
        versionAt: sql<Date>`${row.versionAt}`.as('version_at'), replacesDocument: sql<string | null>`${row.replacesDocument}`.as('replaces_document'),
        replacedEver: sql<string[]>`${idListOf(sql`ARRAY[${row.replacesDocument}]::pg_catalog.text[]`)}`.as('replaced_ever'),
        changedAt: sql<Date>`pg_catalog.now()`.as('changed_at'), ticket: sql<number | null>`NULL::pg_catalog.int8`.as('ticket'),
    }).from(row as never)).onConflictDoUpdate({
        target: [documentChanges.projectId, documentChanges.documentId],
        set: {
            clusterId: sql`excluded.cluster_id`, ownerKind: sql`excluded.owner_kind`, ownerId: sql`excluded.owner_id`, spacePublication: sql`excluded.space_publication`,
            version: sql`excluded.version`, stage: sql`excluded.stage`, change: sql`excluded.change`,
            changes: sql`${documentChanges.changes} + CASE WHEN ${documentChanges.ticket} IS NULL THEN 0 ELSE 1 END`,
            typeIds: sql`excluded.type_ids`, typeIdsEver: idListOf(sql`${documentChanges.typeIdsEver}`, sql`excluded.type_ids`), source: sql`excluded.source`,
            speaker: sql`excluded.speaker`, host: sql`excluded.host`, versionAt: sql`excluded.version_at`, replacesDocument: sql`excluded.replaces_document`,
            replacedEver: idListOf(sql`${documentChanges.replacedEver}`, sql`excluded.replaced_ever`),
            changedAt: sql`excluded.changed_at`, ticket: sql`NULL`,
        },
    }).returning({ documentId: documentChanges.documentId }));
}

/**
 * The live change rows of the documents `documentIds` an erasure rewrote, `erased`, as a common table expression of the statement that ends its transaction,
 * every rewrite made: one more change folded by it, their records' types as they stand after it, read once a document, and every type they held, the ticket
 * taken at the commit. Owner, publication and writing as the stages wrote them, which no rewrite moves. None for a document never staged, which holds no row.
 */
export function changesRewritten(db: Executor, projectId: string, documentIds: readonly string[]): SQL {
    // Each document's records' types, read through the table's symbol, as every module that ships reads the records.
    const types = db.selectDistinct({ id: memories.typeId }).from(memories)
        .where(and(eq(memories.projectId, projectId), sql`${memories.documentId} = d.id`, isNotNull(memories.typeId))).orderBy(memories.typeId);
    return sql`changes_rewritten AS (UPDATE core.document_changes c SET change = 'erased', changes = c.changes + CASE WHEN c.ticket IS NULL THEN 0 ELSE 1 END,
    type_ids = t.ids, type_ids_ever = ${idListOf(sql`c.type_ids_ever`, sql`t.ids`)}, changed_at = pg_catalog.now(), ticket = NULL
FROM (SELECT d.id, ARRAY(${types}) AS ids FROM pg_catalog.unnest(${sql.param([...documentIds])}::pg_catalog.text[]) AS d(id)) AS t
WHERE c.project_id = ${projectId} AND c.document_id = t.id AND NOT ${tombstone('c')} RETURNING 1)`;
}

/**
 * The live change rows of the documents `binders` selects whose replacement of a memory of `taken` a deletion dissolves, as a common table expression of
 * the statement that clears their documents' bindings: the memory named no more, one change more folded by its transaction, its ticket at the commit. It
 * stays among the memories the row ever replaced, through which a follower by type meets the row moved (readChanges).
 */
export const unlinkedChanges = (projectId: string, binders: SQL, taken: SQL): SQL => sql`unlinked_changes AS (
    UPDATE core.document_changes c SET replaces_document = NULL, changes = c.changes + CASE WHEN c.ticket IS NULL THEN 0 ELSE 1 END, changed_at = pg_catalog.now(),
        ticket = NULL
    WHERE c.project_id = ${projectId} AND c.document_id IN (${binders}) AND c.replaces_document = ANY (${taken}) AND NOT ${tombstone('c')}
    RETURNING 1
)`;

/**
 * The tombstones of the documents `documentIds` of a project, as one common table expression of the statement that deletes them: each change
 * row turned `deleted`, one more change folded, its facts, version and types as its last change left them, its ticket to be taken at the
 * commit; none for a document never staged, which holds none.
 */
export function tombstonesOf(db: Executor, projectId: string, documentIds: readonly string[]) {
    return db.$with('tombstones').as(db.update(documentChanges).set({
        change: 'deleted', changes: sql`${documentChanges.changes} + 1` as unknown as number, changedAt: sql`pg_catalog.now()` as unknown as Date, ticket: null,
    }).where(and(eq(documentChanges.projectId, projectId), anyOf(documentChanges.documentId, documentIds))).returning({ documentId: documentChanges.documentId }));
}

/**
 * The change rows of the documents `documentIds` a deletion takes with no tombstone -- a Space's, whose followers its read gate refuses --, as a common
 * table expression of the statement that deletes them: no live row left standing for a document gone, which no writer's erasure would take as hers.
 */
export function changesGone(db: Executor, projectId: string, documentIds: readonly string[]) {
    return db.$with('changes_gone').as(db.delete(documentChanges).where(and(eq(documentChanges.projectId, projectId), anyOf(documentChanges.documentId, documentIds)))
        .returning({ documentId: documentChanges.documentId }));
}

/**
 * A change row of `alias` that is a tombstone, its document deleted: the one spelling the sweep, a writer's erasure and the reads hold, written inline
 * so that the tombstones' partial index answers it (core.document_changes_tombstone_idx).
 */
export const tombstone = (alias: string): SQL => sql.raw(`${alias}.change = 'deleted'`);

/** The tombstones among a writer's change rows `owned` names on `o`: what her erasure's part reads as left and takes, never a live row. */
export const writerTombstones = (owned: SQL): SQL => sql`${owned} AND ${tombstone('o')}`;

/**
 * A writer's tombstones `owned` names on `o` (writerTombstones), `rows` at most: each published to its Space, which its members read, kept for its followers
 * under an owner and a publication's digest drawn for it alone, so that it names her not, nor goes with her others, and still covers its row; the others,
 * which she alone read, deleted, each by the place its lot read it at: a row moved since, a document of hers received again, is left. How many.
 */
export async function writerChangesTaken(tx: Executor, owned: SQL, rows: number): Promise<number> {
    const [taken] = await tx.execute<{ n: number }>(sql`WITH lot AS (
    SELECT o.ctid AS at, ${publishedInItsSpace(factsOf('o'))} AS kept,
        pg_catalog.encode(pg_catalog.sha256(pg_catalog.uuid_send(pg_catalog.gen_random_uuid())), 'hex') AS no_one,
        pg_catalog.encode(pg_catalog.sha256(pg_catalog.uuid_send(pg_catalog.gen_random_uuid())), 'hex') AS digest
    FROM core.document_changes o WHERE ${writerTombstones(owned)} LIMIT ${rows}
),
renamed AS (
    UPDATE core.document_changes x SET owner_id = l.no_one, space_publication = x.space_publication
        || pg_catalog.jsonb_build_object('ownerId', l.no_one, 'sourceDigest', l.digest)
    FROM lot l WHERE x.ctid = l.at AND l.kept RETURNING 1
),
gone AS (DELETE FROM core.document_changes x WHERE x.ctid = ANY (ARRAY(SELECT l.at FROM lot l WHERE NOT l.kept)) RETURNING 1)
SELECT ((SELECT pg_catalog.count(*) FROM renamed) + (SELECT pg_catalog.count(*) FROM gone))::pg_catalog.int4 AS n`);
    return taken?.n ?? 0;
}

/** How long a deleted document's tombstone is kept, 30 days, which a cursor's age is held to (http/feedRoute.ts). */
export const TOMBSTONES_KEPT_MS = 30 * 86_400_000;

/** Deletes up to `limit` tombstones past their keep on the server's clock, which stamped them, the oldest first by their index; how many. */
export async function sweepTombstones(db: Executor, limit: number): Promise<number> {
    const [swept] = await db.execute<{ n: number }>(sql`WITH past AS (
    SELECT t.project_id, t.document_id FROM core.document_changes t
    WHERE ${tombstone('t')} AND t.changed_at < pg_catalog.now() - pg_catalog.make_interval(secs => ${TOMBSTONES_KEPT_MS / 1_000}::pg_catalog.float8)
    ORDER BY t.changed_at LIMIT ${limit}
),
swept AS (DELETE FROM core.document_changes c USING past p WHERE c.project_id = p.project_id AND c.document_id = p.document_id AND ${tombstone('c')} RETURNING 1)
SELECT pg_catalog.count(*)::pg_catalog.int4 AS n FROM swept`);
    return swept?.n ?? 0;
}

/** The changes a read examines past its cursor, in its reader's Spaces, in ticket order. */
export const CHANGES_WINDOW = 2_000;

/** The changes a reply hands a follower at most, the surface's page; a read asks one more, to know whether more matched past them. */
export const CHANGES_PAGE = FEED_PAGE_MOST;

/** What a follower narrows its read to, beside the read rule: the writers and the source of the rule's filters, and the types a document's records ever held. */
export type ChangeFilters = ReadFilters & { readonly typeIds?: readonly string[] };

/** A read of what changed: who reads, in which Spaces of which project, narrowed to what, past which ticket; and the owners the rows name (changeOwners.ts). */
export type ChangesRead = {
    readonly reader: MemoryReader; readonly scope: MemoryReadScope; readonly filters: ChangeFilters; readonly after: number; readonly owners: ChangeOwners;
};

/** A change as its read returns it, decided again by the kernel, with whether its reader reads it as its own and the memory it names replaced, where named. */
export type ChangeRow = {
    readonly documentId: string; readonly spaceId: string; readonly version: number; readonly stage: number; readonly change: DocumentChange; readonly changes: number;
    readonly typeIds: readonly string[]; readonly source: string; readonly speaker: string; readonly host: string | null; readonly ownerKind: string; readonly ownerId: string;
    readonly versionAt: string; readonly ticket: number; readonly replaces: string | null; readonly mine: boolean;
};

/** A read's window: the changes that matched, 101 at most, the last ticket it examined, none in an empty window, and how many it examined. */
export type ChangesWindow = { readonly rows: readonly ChangeRow[]; readonly last: number | null; readonly examined: number };

/** A change row's read facts, as the rule reads them, the window's, the replaced memory's, one it replaced before and a writer's by their aliases. */
const factsOf = (alias: 'w' | 'r' | 'p' | 'o'): ReadFactColumns => ({
    projectId: sql.raw(`${alias}.project_id`), clusterId: sql.raw(`${alias}.cluster_id`), ownerKind: sql.raw(`${alias}.owner_kind`), ownerId: sql.raw(`${alias}.owner_id`),
    spacePublication: sql.raw(`${alias}.space_publication`), id: sql.raw(`${alias}.document_id`), source: sql.raw(`${alias}.source`),
});

type WindowRow = {
    last: string | null; examined: number; document_id: string | null; cluster_id: string; version: number; stage: number; change: DocumentChange; changes: number;
    type_ids: string[]; source: string; speaker: string; host: string | null; owner_kind: string; owner_id: string; space_publication: unknown; version_at: string; ticket: string;
    replaced_id: string | null; replaced_cluster_id: string | null; replaced_owner_kind: string | null; replaced_owner_id: string | null; replaced_publication: unknown;
    ever_id: string | null; ever_cluster_id: string | null; ever_owner_kind: string | null; ever_owner_id: string | null; ever_publication: unknown;
};

/** The kernel's facts of a change row, as it would read its document: its own id, never deleted, so that a tombstone reaches whoever could read the document. */
const changeFacts = (row: { readonly projectId: string; readonly clusterId: string; readonly documentId: string; readonly ownerKind: string; readonly ownerId: string;
    readonly spacePublication: unknown }): StoredMemoryReadFacts => ({
    projectId: row.projectId, clusterId: row.clusterId, memoryId: row.documentId, ownerKind: row.ownerKind, ownerId: row.ownerId, deleted: false, deletionClaimed: false,
    spacePublication: row.spacePublication ?? null,
});

/**
 * What changed in the reader's Spaces past `after`, in one statement: a window of the CHANGES_WINDOW changes past it, each Space's by its index, merged; the rule and
 * the filters over it, `typeIds` against the types a document's records ever held and those every memory it replaced ever held, the one it replaces now among them,
 * each where its reader reads it; CHANGES_PAGE + 1 at most, each decided again by the kernel with what it matched through. A subject read by her derived owner.
 */
export async function readChanges(db: Executor, read: ChangesRead): Promise<ChangesWindow> {
    const { scope, filters, after } = read;
    const reader = changeReaderOf(read.reader, read.owners);
    const typeIds = filters.typeIds ?? [];
    checkNames([...ruleNames(reader, scope, filters), ...typeIds]);
    if (readsNothing(reader, scope)) return { rows: [], last: null, examined: 0 };
    const window = sql.join(scope.clusterIds.map((spaceId) => sql`(SELECT c.project_id, c.cluster_id, c.document_id, c.owner_kind, c.owner_id, c.space_publication,
        c.version, c.stage, c.change, c.changes, c.type_ids, c.type_ids_ever, c.source, c.speaker, c.host, c.version_at, c.replaces_document, c.replaced_ever, c.ticket
    FROM core.document_changes AS c WHERE c.project_id = ${scope.projectId} AND c.cluster_id = ${spaceId} AND c.ticket > ${after}::pg_catalog.int8
    ORDER BY c.ticket LIMIT ${CHANGES_WINDOW})`), sql`\n    UNION ALL `);
    // By type, the window's own condition beside the replaced memories', implied by it, so that the window's rows are narrowed before the joins; every memory it
    // replaced, the one it replaces now among them, live or a tombstone, matched by every type it held, so that a follower that met the row through it meets the link dropped.
    const types = () => sql`${sql.param([...typeIds])}::pg_catalog.text[]`;
    const typed = typeIds.length === 0 ? sql`true`
        : sql`(w.type_ids_ever && ${types()} OR w.replaced_ever <> '{}') AND (w.type_ids_ever && ${types()} OR p.document_id IS NOT NULL)`;
    const replaced = and(sql`r.project_id = w.project_id AND r.document_id = w.replaces_document AND NOT ${tombstone('r')}`, ...readRuleConditions(factsOf('r'), reader, scope));
    const ever = typeIds.length === 0 ? sql`` : sql`
    LEFT JOIN LATERAL (SELECT p.document_id, p.cluster_id, p.owner_kind, p.owner_id, p.space_publication FROM core.document_changes AS p
        WHERE ${and(sql`p.project_id = w.project_id AND p.document_id = ANY (w.replaced_ever) AND p.type_ids_ever && ${types()}`, ...readRuleConditions(factsOf('p'), reader, scope))}
        ORDER BY p.document_id LIMIT 1) AS p ON true`;
    const everColumns = typeIds.length === 0
        ? sql`NULL::pg_catalog.text AS ever_id, NULL::pg_catalog.text AS ever_cluster_id, NULL::pg_catalog.text AS ever_owner_kind, NULL::pg_catalog.text AS ever_owner_id,
        NULL::pg_catalog.jsonb AS ever_publication`
        : sql`p.document_id AS ever_id, p.cluster_id AS ever_cluster_id, p.owner_kind AS ever_owner_kind, p.owner_id AS ever_owner_id, p.space_publication AS ever_publication`;
    const rows = await db.execute<WindowRow>(sql`WITH win AS MATERIALIZED (SELECT * FROM (${window}) AS u ORDER BY u.ticket LIMIT ${CHANGES_WINDOW}),
edge AS (SELECT pg_catalog.max(w.ticket)::pg_catalog.text AS last, pg_catalog.count(*)::pg_catalog.int4 AS examined FROM win w),
hits AS (SELECT w.*, ${instantOf(sql.raw('w.version_at'))} AS version_at_text, ${idListOf(sql`w.type_ids`, sql`coalesce(r.type_ids, ${NO_TYPES})`)} AS told_types,
        r.document_id AS replaced_id, r.cluster_id AS replaced_cluster_id, r.owner_kind AS replaced_owner_kind, r.owner_id AS replaced_owner_id,
        r.space_publication AS replaced_publication, ${everColumns}
    FROM win w LEFT JOIN core.document_changes AS r ON ${replaced}${ever}
    WHERE ${and(...readRuleConditions(factsOf('w'), reader, scope, filters), typed)}
    ORDER BY w.ticket LIMIT ${CHANGES_PAGE + 1})
SELECT e.last, e.examined, h.document_id, h.cluster_id, h.version, h.stage, h.change, h.changes, h.told_types AS type_ids, h.source, h.speaker, h.host,
    h.owner_kind, h.owner_id, h.space_publication, h.version_at_text AS version_at, h.ticket::pg_catalog.text AS ticket, h.replaced_id, h.replaced_cluster_id,
    h.replaced_owner_kind, h.replaced_owner_id, h.replaced_publication, h.ever_id, h.ever_cluster_id, h.ever_owner_kind, h.ever_owner_id, h.ever_publication
FROM edge e LEFT JOIN hits h ON true ORDER BY h.ticket`);
    const [edge] = rows;
    const found = rows.filter((row) => row.document_id !== null).map((row): ChangeRow => {
        const decision = decideMemoryRead(changeFacts({ projectId: scope.projectId, clusterId: row.cluster_id, documentId: row.document_id!, ownerKind: row.owner_kind,
            ownerId: row.owner_id, spacePublication: row.space_publication }), reader, scope);
        if (!decision.readable) throw new ReadRuleDisagreement();
        if (row.replaced_id !== null && !decideMemoryRead(changeFacts({ projectId: scope.projectId, clusterId: row.replaced_cluster_id!, documentId: row.replaced_id,
            ownerKind: row.replaced_owner_kind!, ownerId: row.replaced_owner_id!, spacePublication: row.replaced_publication }), reader, scope).readable) throw new ReadRuleDisagreement();
        if (row.ever_id !== null && !decideMemoryRead(changeFacts({ projectId: scope.projectId, clusterId: row.ever_cluster_id!, documentId: row.ever_id,
            ownerKind: row.ever_owner_kind!, ownerId: row.ever_owner_id!, spacePublication: row.ever_publication }), reader, scope).readable) throw new ReadRuleDisagreement();
        return {
            documentId: row.document_id!, spaceId: row.cluster_id, version: row.version, stage: row.stage, change: row.change, changes: row.changes, typeIds: row.type_ids,
            source: row.source, speaker: row.speaker, host: row.host, ownerKind: row.owner_kind, ownerId: row.owner_id, versionAt: row.version_at, ticket: Number(row.ticket),
            replaces: row.replaced_id, mine: decision.as === 'own',
        };
    });
    return { rows: found, last: edge?.last == null ? null : Number(edge.last), examined: edge?.examined ?? 0 };
}

/** What a read hands its follower: its page of changes, the ticket its cursor moves to, and whether it reached the head of its Spaces' changes. */
export type ChangesPage = { readonly items: readonly ChangeRow[]; readonly ticket: number; readonly head: boolean };

/**
 * A window's page past `after`: where more than CHANGES_PAGE matched, the first of them, the cursor at the last it hands; else every match, the cursor at
 * the last change examined -- or where it was, an empty window --, at the head where the window held fewer than CHANGES_WINDOW changes.
 */
export function pageOf(window: ChangesWindow, after: number): ChangesPage {
    if (window.rows.length > CHANGES_PAGE) return { items: window.rows.slice(0, CHANGES_PAGE), ticket: window.rows[CHANGES_PAGE - 1]!.ticket, head: false };
    return { items: window.rows, ticket: window.last ?? after, head: window.examined < CHANGES_WINDOW };
}
