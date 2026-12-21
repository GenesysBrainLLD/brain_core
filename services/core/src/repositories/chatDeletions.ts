// The chat's deletions, each one transaction at READ COMMITTED: the Space's deletion counter moved first, alone in
// its statement, and held to the commit, so that a turn of the Space in flight writes no answer from what it takes (maskedIngest.ts, writeTurn);
// the conversation locked after it, in the order a turn's write takes them; the documents of the facts it takes locked as one set in their ids'
// order with the documents bound to them, as a stage takes one, and their types after them, before its thread's rows, as every deletion and a
// person's erasure take the catalog; its facts' documents deleted with every row of theirs as one set, what names them replaced cleared
// (storeErasure.ts, documentsDeleted); then, in one statement, its thread's rows and every answer derived from what it took, in any thread and any
// Space, locked as one set in their places' order (derivedAnswers.ts, walkOf), the answers retired, its rows taken, its facts' ids' rows after them;
// its project's rows, the step and the day's batch, then the upkeep, in its last statement. A fact's id is of the core's form, which no client's
// write names and the core mints anew. An administrator's deletion of another's conversation or turn writes its line, an author's none.

import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { retireUnnamed } from './documentStages.ts';
import { caughtUp, counterMoved, walkOf, type Behind } from './derivedAnswers.ts';
import { documents } from '../schema/index.ts';
import { instant } from './administration.ts';
import { tagEntity } from './clearMaterial.ts';
import { inTransaction } from './postgresError.ts';
import { batchAdded, keyed } from './stepAsks.ts';
import { bindingsSettled, boundOf, deleteSource, documentsDeleted, documentsTyped, heldWithBinders, memoriesAmong, type Binder, type BoundRow, type Bindings } from './storeErasure.ts';
import { upkeepAsk } from './upkeep.ts';

/** What a chat's deletion writes, the upkeep's roots: its thread's rows and theirs by cascade, its facts' documents and theirs and their ids' rows, the step it asks. */
const CHAT_ROOTS = ['conversations', 'documents', 'memory_ids', 'ingest_jobs', 'tier3_namespaces', 'vocabulary_counts', 'vocabulary_parts', 'identity_steps', 'document_changes'];

/** A conversation a deletion names, and when it is asked; who asks where an administrator takes another's, whose line it writes. */
export type ConversationDeletion = {
    readonly projectId: string; readonly spaceId: string; readonly conversationId: string; readonly at: Date; readonly audited: { readonly subject: string } | null;
};

/** What a deletion took: whether it found what it names, how many facts it took and how many answers derived from it it retired. */
export type ChatDeleted = { readonly deleted: boolean; readonly facts: number; readonly retired: number };

const NOTHING: ChatDeleted = Object.freeze({ deleted: false, facts: 0, retired: 0 });

/** The rollback of a deletion that found nothing to take after it moved its counter: the counter moved back with it. */
class NothingToTake extends Error {}

/** The Space's deletion counter moved by one, alone in its statement (derivedAnswers.ts, counterMoved): whether the Space has one. */
async function spaceCounterMoved(tx: Transaction, projectId: string, spaceId: string): Promise<boolean> {
    return (await counterMoved(tx, projectId, sql`SELECT ${spaceId}::pg_catalog.text AS cluster_id`))?.moved === true;
}

/**
 * The conversation locked FOR KEY SHARE, and the line of an administrator who takes another's written beside it, `kind` what it takes: whether it is there.
 * A turn's write of it, which takes it FOR UPDATE, waits; a walk that moves its generation does not (derivedAnswers.ts, walkOf), as its counter holds turns.
 */
async function conversationHeld(tx: Transaction, asked: ConversationDeletion, kind: 'conversation' | 'message'): Promise<boolean> {
    const { projectId, spaceId, conversationId } = asked;
    const audited = asked.audited === null ? sql`` : sql`,
audited AS (
    INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind)
    SELECT p.project_id, p.incarnation_id, 'subject', ${asked.audited.subject}, ${kind} FROM held, core.projects p WHERE p.project_id = ${projectId}
    RETURNING 1
)`;
    const [row] = await tx.execute<{ held: number }>(sql`WITH held AS (
    SELECT c.conversation_id FROM core.conversations c WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.conversation_id = ${conversationId} FOR KEY SHARE
)${audited}
SELECT (SELECT pg_catalog.count(*) FROM held)::pg_catalog.int4 AS "held"`);
    return (row?.held ?? 0) > 0;
}

/**
 * The documents of the facts bound to the conversation, or to its turn `message`, locked as one set in their ids' order with the documents bound to
 * them (storeErasure.ts, heldWithBinders): each fact's document is its writer's `mem_` and its id in its Space (documents_source_uq), its id bound to
 * the turn that remembered it (memory_ids_fact_idx).
 */
async function factsHeld(tx: Transaction, asked: ConversationDeletion, message: string | null): Promise<{ readonly held: BoundRow[]; readonly bindings: Bindings }> {
    const { projectId, spaceId, conversationId } = asked;
    const ofTurn = message === null ? sql`` : sql` AND m.turn_message = ${message}`;
    const facts = tx.select({ documentId: documents.documentId }).from(documents).where(and(eq(documents.projectId, projectId), eq(documents.clusterId, spaceId),
        sql`(${documents.ownerKind}, ${documents.ownerId}, ${documents.sourceDoc}) IN (
    SELECT m.owner_kind, m.owner_id, 'mem_' || m.memory_id FROM core.memory_ids m
    WHERE m.project_id = ${projectId} AND m.cluster_id = ${spaceId} AND m.conversation_id = ${conversationId}${ofTurn})`));
    return boundOf(await heldWithBinders(tx, projectId, facts.getSQL()));
}

/**
 * The identities the thread's `messages` name by their tags, each once, read before the deletion takes them: what it may leave born of what it took,
 * its candidates for the project's day's batch beside its facts' (storeErasure.ts, deleteDocuments).
 */
const bornOf = (messages: SQL): SQL => sql`(SELECT coalesce(pg_catalog.array_agg(DISTINCT ${tagEntity(sql`t.tag`)}), '{}'::pg_catalog.text[])
    FROM core.conversation_messages m, pg_catalog.unnest(m.tags) AS t(tag) WHERE ${messages})`;

/** The roots a chat's deletion asks the upkeep of: its own, and the record types where it changed one. */
const rootsOf = (typesChanged: readonly string[]): readonly string[] => (typesChanged.length > 0 ? [...CHAT_ROOTS, 'record_types'] : CHAT_ROOTS);

/**
 * The deletion's last statement, after its messages, as every deletion takes its project's rows last: the project's row, the step asked where it took
 * `facts`, the deletion counted among those of the project's texts where it took a key of them all the same (`keyed`), the identities `born` of what it
 * took added to the day's batch (stepAsks.ts, batchAdded); then, after them, the upkeep of its `roots` and its Space, whose words' index its facts' passages leave.
 */
async function upkeepAsked(tx: Transaction, asked: ConversationDeletion, roots: readonly string[], born: readonly string[], facts: boolean, keyed: boolean): Promise<void> {
    const { projectId, spaceId } = asked;
    const batch = batchAdded(projectId, instant(asked.at.getTime()), sql`SELECT pg_catalog.unnest(${sql.param([...born])}::pg_catalog.text[])`,
        { deletion: facts, counted: sql`${keyed}::pg_catalog.bool`, after: [] });
    const ask = upkeepAsk({ roots, spaces: [{ projectId, clusterId: spaceId }] }, sql`batch_added`);
    await tx.execute(sql`WITH ${batch.cte},
${ask.cte}
SELECT (SELECT pg_catalog.count(*) FROM upkeep_asked)::pg_catalog.int4 AS "asked", ${batch.told} AS "batchTold", ${ask.told} AS "told"`);
}

/**
 * A conversation's deletion: the counter moved; the conversation locked; its facts' documents locked, then their types, and deleted as one set; its thread's
 * rows locked with every answer derived from what it took, which are retired, and the conversation deleted, its thread with it, its turns' writes retired
 * where no row names them; last, its project's rows and the upkeep (upkeepAsked). Tried again on a deadlock, up to ATTEMPTS; committed, its facts settled.
 */
export async function deleteConversation(db: Database, asked: ConversationDeletion): Promise<ChatDeleted> {
    const { projectId, spaceId, conversationId } = asked;
    let memories: string[] = [];
    try {
        const deleted = await inTransaction(db, async (tx) => {
            if (!await spaceCounterMoved(tx, projectId, spaceId)) throw new NothingToTake();
            if (!await conversationHeld(tx, asked, 'conversation')) throw new NothingToTake();
            const { held: facts, bindings } = await factsHeld(tx, asked, null);
            const { typesChanged, taken, born } = await documentsDeleted(tx, projectId, await documentsTyped(tx, projectId, facts), bindings, asked.at, facts.map((f) => f.documentId));
            const ofThread = sql`m.project_id = ${projectId} AND m.cluster_id = ${spaceId} AND m.conversation_id = ${conversationId}`;
            // Its thread's rows, each turn's write followed, locked with every row its walk writes; the conversation deleted, its rows with it at the
            // statement's end, and its facts' ids' rows once every row of the threads is held.
            const walk = walkOf(projectId, taken, sql`SELECT m.cluster_id, m.conversation_id, m.position, m.tier3_ns AS ns, false AS place, true AS going
    FROM core.conversation_messages m WHERE ${ofThread}`);
            const [thread] = await tx.execute<{ turns: string[] | null; retired: number; born: string[]; keyed: boolean; behind: Behind[] }>(sql`WITH RECURSIVE ${walk.cte('deleted')},
gone AS (DELETE FROM core.conversations c WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.conversation_id = ${conversationId} RETURNING 1),
ids AS (DELETE FROM core.memory_ids m WHERE ${ofThread} AND (SELECT pg_catalog.count(*) FROM held) >= 0 RETURNING 1)
SELECT (SELECT pg_catalog.count(*) FROM ids)::pg_catalog.int4 AS "ids", (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "gone",
    (SELECT pg_catalog.array_agg(o.ns ORDER BY o.ns) FROM own o WHERE o.ns IS NOT NULL) AS "turns", ${walk.told} AS "retired", ${bornOf(ofThread)} AS "born",
    ${walk.keyed} AS "keyed", ${walk.behind} AS "behind"`);
            const caught = await caughtUp(tx, projectId, thread?.behind ?? [], 'deleted');
            await retireUnnamed(tx, projectId, thread?.turns ?? []);
            await upkeepAsked(tx, asked, rootsOf(typesChanged), [...thread?.born ?? [], ...born], facts.length > 0, thread?.keyed === true);
            memories = memoriesAmong(facts);
            return { deleted: true, facts: facts.length, retired: (thread?.retired ?? 0) + caught };
        });
        await bindingsSettled(db, projectId, memories);
        return deleted;
    } catch (error) {
        if (error instanceof NothingToTake) return NOTHING;
        throw error;
    }
}

/** A turn a deletion names: its conversation's, and its own id, the client's memory id its envelope named. */
export type MessageDeletion = ConversationDeletion & { readonly message: string };

/**
 * A turn's deletion, a conversation's with a set of one: the counter, the conversation, its facts' documents locked with their types and deleted; the turn's row,
 * its answer's and every answer derived from what it took, in any thread, locked as one set in their places' order, those answers retired, its thread's later ones
 * among them; its row its tombstone, its id, its key's digest and its place alone; its write retired; the upkeep; committed, its facts settled. None where no turn is.
 */
export async function deleteMessage(db: Database, asked: MessageDeletion): Promise<ChatDeleted> {
    const { projectId, spaceId, conversationId, message } = asked;
    let memories: string[] = [];
    try {
        const deleted = await inTransaction(db, async (tx) => {
            if (!await spaceCounterMoved(tx, projectId, spaceId)) throw new NothingToTake();
            if (!await conversationHeld(tx, asked, 'message')) throw new NothingToTake();
            // The turn read under the conversation's lock, which a turn's write takes first; its row and its answer's locked after its facts' documents
            // and types, as a person's erasure locks a document before the messages that name her, with the walk's in their places' order (walkOf).
            const [turn] = await tx.execute<{ position: number; ns: string }>(sql`SELECT m.position, m.tier3_ns AS ns FROM core.conversation_messages m
WHERE m.project_id = ${projectId} AND m.cluster_id = ${spaceId} AND m.conversation_id = ${conversationId} AND m.family_id = ${message} AND m.role = 'turn'`);
            if (turn === undefined) throw new NothingToTake();
            const { held: facts, bindings } = await factsHeld(tx, asked, message);
            const { typesChanged, taken, born } = await documentsDeleted(tx, projectId, await documentsTyped(tx, projectId, facts), bindings, asked.at, facts.map((f) => f.documentId));
            const ofTurn = sql`m.project_id = ${projectId} AND m.cluster_id = ${spaceId} AND m.conversation_id = ${conversationId}
        AND (m.position = ${turn.position}::pg_catalog.int4 OR (m.position = ${turn.position + 1}::pg_catalog.int4 AND m.role = 'answer'))`;
            // Its rows, every later answer of its thread going from the turn, held by the walk: its tombstone reads its row there, its answer's deletion
            // the next place, and its facts' ids' rows are taken after that deletion, once every row of the threads is held. Its answer deleted as the
            // tombstone is written, before the walk comes to its row, whether it held a key is read off the row it deletes.
            const walk = walkOf(projectId, taken, sql`SELECT m.cluster_id, m.conversation_id, m.position, m.tier3_ns AS ns, m.role = 'turn' AS place, true AS going
    FROM core.conversation_messages m WHERE ${ofTurn}`);
            const [taking] = await tx.execute<{ retired: number; born: string[]; keyed: boolean; behind: Behind[] }>(sql`WITH RECURSIVE ${walk.cte('deleted')},
gone AS (
    UPDATE core.conversation_messages m SET role = 'gone', speaker = NULL, actor_kind = NULL, actor_id = NULL, request_fingerprint = NULL, text = '', entries = '{}',
        tags = '{}', erasure_keys = '{}', piece_keys = '{}', mention_lookup = '[]'::pg_catalog.jsonb, value_subjects = NULL, tier3_ns = NULL, shown = NULL, answer = NULL,
        created_at = NULL
    FROM held h WHERE m.project_id = ${projectId} AND m.cluster_id = h.cluster_id AND m.conversation_id = h.conversation_id AND m.position = h.position AND h.kind = 'own'
        AND h.position = ${turn.position}::pg_catalog.int4
    RETURNING m.position
),
answer AS (
    DELETE FROM core.conversation_messages m USING gone g
    WHERE m.project_id = ${projectId} AND m.cluster_id = ${spaceId} AND m.conversation_id = ${conversationId} AND m.position = g.position + 1 AND m.role = 'answer'
    RETURNING ${keyed(sql`m.erasure_keys`, sql`m.piece_keys`)} AS keyed
),
ids AS (
    DELETE FROM core.memory_ids m WHERE m.project_id = ${projectId} AND m.cluster_id = ${spaceId} AND m.conversation_id = ${conversationId} AND m.turn_message = ${message}
        AND (SELECT pg_catalog.count(*) FROM answer) >= 0
    RETURNING 1
)
SELECT (SELECT pg_catalog.count(*) FROM ids)::pg_catalog.int4 AS "ids", (SELECT pg_catalog.count(*) FROM answer)::pg_catalog.int4 AS "answer", ${walk.told} AS "retired",
    ${bornOf(ofTurn)} AS "born", (${walk.keyed} OR EXISTS (SELECT 1 FROM answer a WHERE a.keyed)) AS "keyed", ${walk.behind} AS "behind"`);
            const caught = await caughtUp(tx, projectId, taking?.behind ?? [], 'deleted');
            await retireUnnamed(tx, projectId, [turn.ns]);
            await upkeepAsked(tx, asked, rootsOf(typesChanged), [...taking?.born ?? [], ...born], facts.length > 0, taking?.keyed === true);
            memories = memoriesAmong(facts);
            return { deleted: true, facts: facts.length, retired: (taking?.retired ?? 0) + caught };
        });
        await bindingsSettled(db, projectId, memories);
        return deleted;
    } catch (error) {
        if (error instanceof NothingToTake) return NOTHING;
        throw error;
    }
}

/** Why a memory a confirmation names was not forgotten: the answer proposed it not; no memory of the Space under it; another's. */
export type NotForgotten = { readonly id: string; readonly why: 'not_proposed' | 'not_found' | 'not_permitted' };

/** What a confirmation did: the ids it forgot, as the answer proposed them, and those it did not, each with why. */
export type Forgetting = { readonly forgotten: readonly string[]; readonly notForgotten: readonly NotForgotten[] };

/**
 * A confirmation: the turn whose answer proposed the ids, by its id in its conversation and Space; the asker's namespace, a memory of which it may
 * forget, and whether it owns or administers the project, which may forget any.
 */
export type ForgetConfirmed = {
    readonly projectId: string; readonly spaceId: string; readonly conversationId: string; readonly message: string; readonly ids: readonly string[];
    readonly owner: { readonly kind: string; readonly id: string }; readonly administers: boolean; readonly at: Date;
};

/** What a confirmation found of its turn: none; its answer retired, what it proposed gone with it; or what it forgot. */
export type Confirmed = { readonly found: 'no_turn' | 'answer_retired' } | { readonly found: 'answer'; readonly forgetting: Forgetting };

/** A confirmation that forgets nothing: rolled back where it moved its Space's counter, the counter moved back with it; what it found told after. */
class NothingForgotten extends Error {}

/** The ids of `ids` the answer to the turn `asked` names proposed (TurnMemory.forget), a subquery of one column. */
const proposedAmong = (asked: ForgetConfirmed, ids: readonly string[]): SQL => sql`(SELECT p.value ->> 'id' FROM core.conversation_messages t
    JOIN core.conversation_messages a ON a.project_id = t.project_id AND a.cluster_id = t.cluster_id AND a.conversation_id = t.conversation_id
        AND a.position = t.position + 1 AND a.role = 'answer'
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(CASE WHEN pg_catalog.jsonb_typeof(a.answer -> 'memory' -> 'forget') = 'array'
        THEN a.answer -> 'memory' -> 'forget' ELSE '[]'::pg_catalog.jsonb END) AS p(value)
    WHERE t.project_id = ${asked.projectId} AND t.cluster_id = ${asked.spaceId} AND t.conversation_id = ${asked.conversationId} AND t.family_id = ${asked.message}
        AND t.role = 'turn' AND p.value ->> 'id' = ANY (${sql.param([...ids])}::pg_catalog.text[]))`;

/**
 * A read of the memories of the confirmation's Space the ids `named` names, a fact's id or a document's, in their ids' order: each its document and
 * its source, and whether its asker may forget it -- its own, or any where it owns or administers the project.
 */
const memoriesNamed = (db: Executor, asked: ForgetConfirmed, named: SQL) => db.select({
    documentId: documents.documentId, sourceDoc: documents.sourceDoc,
    permitted: sql<boolean>`((${documents.ownerKind} = ${asked.owner.kind}::pg_catalog.text AND ${documents.ownerId} = ${asked.owner.id}::pg_catalog.text)
        OR ${asked.administers}::pg_catalog.bool)`.as('permitted'),
}).from(documents).where(and(eq(documents.projectId, asked.projectId), eq(documents.clusterId, asked.spaceId), sql`${documents.sourceDoc} LIKE 'mem\\_%'`,
    or(sql`${documents.documentId} IN ${named}`, sql`(${documents.ownerKind}, ${documents.ownerId}, ${documents.sourceDoc}) IN (
        SELECT m.owner_kind, m.owner_id, 'mem_' || m.memory_id FROM core.memory_ids m WHERE m.project_id = ${asked.projectId} AND m.cluster_id = ${asked.spaceId}
        AND m.memory_id IN ${named})`))).orderBy(asc(documents.documentId));

/** A list of ids as a subquery of one column, the ids `named` takes. */
const listed = (ids: readonly string[]): SQL => sql`(SELECT pg_catalog.unnest(${sql.param([...ids])}::pg_catalog.text[]))`;

/** A memory a confirmation's proposal names, as read: its document, its source, and whether its asker may forget it. */
type Named = { readonly documentId: string; readonly sourceDoc: string; readonly permitted: boolean };

/**
 * The turn the confirmation names, as read: whether its conversation holds it, whether its answer was retired, the ids of `ids` its answer
 * proposed, and the memories of the Space those name (memoriesNamed).
 */
async function proposalOf(db: Executor, asked: ForgetConfirmed, ids: readonly string[]) {
    const named = memoriesNamed(db, asked, proposedAmong(asked, ids));
    const [row] = await db.execute<{ turn: boolean; retired: boolean; proposed: string[]; named: Named[] }>(sql`SELECT EXISTS (SELECT 1 FROM core.conversation_messages t
    WHERE t.project_id = ${asked.projectId} AND t.cluster_id = ${asked.spaceId} AND t.conversation_id = ${asked.conversationId} AND t.family_id = ${asked.message} AND t.role = 'turn') AS "turn",
    EXISTS (SELECT 1 FROM core.conversation_messages t JOIN core.conversation_messages a ON a.project_id = t.project_id AND a.cluster_id = t.cluster_id
        AND a.conversation_id = t.conversation_id AND a.position = t.position + 1 AND a.role = 'answer'
        WHERE t.project_id = ${asked.projectId} AND t.cluster_id = ${asked.spaceId} AND t.conversation_id = ${asked.conversationId} AND t.family_id = ${asked.message}
            AND t.role = 'turn' AND a.answer = '{}'::pg_catalog.jsonb) AS "retired",
    ARRAY${proposedAmong(asked, ids)} AS "proposed",
    (SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_object('documentId', n.document_id, 'sourceDoc', n.source_doc, 'permitted', n.permitted)),
        '[]'::pg_catalog.json) FROM (${named}) n) AS "named"`);
    return row!;
}

/** Whether `id` names `memory`, its document's id or its fact's. */
const names = (id: string, memory: { readonly documentId: string; readonly sourceDoc: string }) => id === memory.documentId || `mem_${id}` === memory.sourceDoc;

/** Each id as a confirmation decides it, of those the answer proposed and the memories they name: forgotten, or not and why. */
function forgettingOf(ids: readonly string[], proposed: readonly string[], named: ReadonlyArray<{ readonly documentId: string; readonly sourceDoc: string; readonly permitted: boolean }>): Forgetting {
    const why = (id: string): NotForgotten['why'] | null => {
        if (!proposed.includes(id)) return 'not_proposed';
        const memories = named.filter((n) => names(id, n));
        if (memories.length === 0) return 'not_found';
        return memories.some((n) => n.permitted) ? null : 'not_permitted';
    };
    return { forgotten: ids.filter((id) => why(id) === null), notForgotten: ids.flatMap((id) => { const not = why(id); return not === null ? [] : [{ id, why: not }]; }) };
}

/**
 * The memories a turn's answer proposed and its asker confirms and may forget deleted as one set in one transaction: its Space's counter moved first, the
 * memories locked with the documents bound to them in their ids' order, another's audited as `document`, then deleted (storeErasure.ts, deleteSource), and
 * settled once committed (bindingsSettled). One that forgets nothing moves no counter, or rolls it back, and tells what it found after.
 */
export async function forgetProposed(db: Database, asked: ForgetConfirmed): Promise<Confirmed> {
    const { projectId } = asked;
    const ids = [...new Set(asked.ids)];
    let memories: string[] = [];
    try {
        const confirmed = await inTransaction(db, async (tx) => {
            // The counter moved where its asker may forget a memory its answer proposed, that alone read in its statement.
            const proposed = memoriesNamed(tx, asked, proposedAmong(asked, ids)).as('proposed');
            const may = tx.select({ cluster_id: sql<string>`${asked.spaceId}::pg_catalog.text`.as('cluster_id') }).from(proposed).where(sql`${proposed.permitted}`).limit(1);
            if ((await counterMoved(tx, projectId, may))?.moved !== true) throw new NothingForgotten();
            // Read again under the counter: its proposal and what it names; those its asker may forget locked with the documents bound to them,
            // in their ids' order (storeErasure.ts, heldWithBinders). A turn or a proposal gone meanwhile names none.
            const proposal = await proposalOf(tx, asked, ids);
            const mine = memoriesNamed(tx, asked, listed(proposal.proposed)).as('mine');
            const locked = heldWithBinders(tx, projectId, tx.select({ documentId: mine.documentId }).from(mine).where(sql`${mine.permitted}`).getSQL());
            const [lock] = await tx.execute<{ readonly held: BoundRow[] | null; readonly binders: Binder[] }>(sql`WITH held AS (${locked.getSQL()}),
audited AS (
    INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind)
    SELECT p.project_id, p.incarnation_id, 'subject', ${asked.owner.id}, 'document' FROM held h, core.projects p
    WHERE p.project_id = ${projectId} AND h.taken AND (h.owner_kind <> ${asked.owner.kind}::pg_catalog.text OR h.owner_id <> ${asked.owner.id}::pg_catalog.text)
    RETURNING 1
)
SELECT (SELECT pg_catalog.json_agg(pg_catalog.json_build_object('briefNs', h.brief_ns, 'version', h.version, 'clusterId', h.cluster_id, 'ownerKind', h.owner_kind,
    'ownerId', h.owner_id, 'sourceDoc', h.source_doc, 'openVersion', h.open_version, 'documentId', h.document_id, 'replaces', h.replaces_document, 'taken', h.taken,
    'bound', h.bound) ORDER BY h.document_id) FROM held h WHERE h.taken) AS "held",
    (SELECT coalesce(pg_catalog.json_agg(pg_catalog.json_build_object('documentId', h.document_id, 'replaces', h.replaces_document) ORDER BY h.document_id), '[]'::pg_catalog.json)
        FROM held h WHERE NOT h.taken) AS "binders",
    (SELECT pg_catalog.count(*) FROM audited)::pg_catalog.int4 AS "audited"`);
            const facts = lock?.held ?? [];
            if (facts.length === 0) throw new NothingForgotten();
            // Deleted as one set, what names them replaced cleared, every answer derived from them retired, the identities their rows named added to
            // the day's batch (storeErasure.ts, deleteSource).
            await deleteSource(tx, projectId, facts, asked.at, { bound: facts.some((f) => f.bound), binders: lock?.binders ?? [] });
            memories = memoriesAmong(facts);
            return { found: 'answer' as const, forgetting: forgettingOf(ids, proposal.proposed, [...facts.map((f) => ({ ...f, permitted: true })), ...proposal.named.filter((n) => !n.permitted)]) };
        });
        await bindingsSettled(db, projectId, memories);
        return confirmed;
    } catch (error) {
        if (!(error instanceof NothingForgotten)) throw error;
    }
    // Nothing its asker may forget, its counter not moved or moved back: what it asked told, read under no lock and no transaction.
    const proposal = await proposalOf(db, asked, ids);
    if (!proposal.turn || proposal.retired) return { found: proposal.turn ? 'answer_retired' : 'no_turn' };
    return { found: 'answer', forgetting: forgettingOf(ids, proposal.proposed, proposal.named) };
}
