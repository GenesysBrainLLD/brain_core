// A Space's and a project's deletion as an administrator asks them: each marks its row deleted in the request, so that from its commit every
// reader and every writer reads it as none, and leaves its rows to the worker, which deletes them in steps of bounded work, each a
// transaction that takes the mark again and reads what is left: a Space's documents one a step, then its other rows a table at a time,
// then its row with its upkeep asked; a project's Spaces so, then its own rows, then its row (deletionRunner.ts, upkeep.ts). A step that
// fails loses its own rows alone, its mark put off on its row. The caller's read is carried beside the mark, the write conditioned on the
// administrator's session as its caller's row found it. A Space's mark waits for every writer and every delegation that holds its row FOR
// SHARE, so that its next statement, on a snapshot of its own, revokes every key whose spaces name it. A project's mark takes its row FOR
// UPDATE first: a change that holds it FOR KEY SHARE, as its policy's does, waits for it. An app's end user, whom her app's key marks
// (endUsers.ts), is purged alike: what she wrote by her namespace, a part a step (writerRows.ts), then her row with the upkeep of it all.

import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import type { SessionProof } from '../session/ports.ts';
import { ADMINISTERING_CALLER, administrationCallerCte, administrationCallerOf, CALLER_COLUMNS, type AdministrationCaller, type AdministrationCallerRow } from './administration.ts';
import { takeSpaceValues, type KeepNames } from './erasureMaterial.ts';
import { GENERATION_KEPT_MS } from './identityGenerations.ts';
import { errorChain, inTransaction, postgresError, putOffBy } from './postgresError.ts';
import { askedStep, batchAdded, batchLast, DELETIONS_CHANNEL, keyed, requestKeyed } from './stepAsks.ts';
import { documents, memories, type PURGE_FAILURES } from '../schema/index.ts';
import { boundOf, deleteDocuments, documentsWalked, heldWithBinders } from './storeErasure.ts';
import { NOTHING_TAKEN, caughtUp, retireDerived, walkCounting, walkOf, type Behind } from './derivedAnswers.ts';
import { tagEntity } from './clearMaterial.ts';
import { instant } from './administration.ts';
import { upkeepAsk } from './upkeep.ts';
import { mintedOwner } from './changeOwners.ts';
import { readWriterLeft, WRITER_PARTS, WRITER_ROOTS } from './writerRows.ts';

/** A deletion's statement failed, reduced to a code: the first a cause under the failure carries, else none. */
export class DeletionFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a deletion's statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'DeletionFailure';
        this.code = code;
    }
}

/** The statement's rows, or its failure as a DeletionFailure. */
async function rowsOf<T>(db: Executor, statement: ReturnType<typeof sql>): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new DeletionFailure(e.code);
        }
        throw new DeletionFailure(null);
    }
}

const iso = (at: number): string => new Date(at).toISOString();

/**
 * How long a Space or a project marked deleted keeps its rows and its partitions before the worker deletes them: a reader that found it live
 * before the mark names its partitions until its answer ends, which the bound a generation is kept for is past (identityGenerations.ts).
 */
export const DELETION_KEPT_MS = GENERATION_KEPT_MS;


/** What a Space's deletion came to: its caller, whether it marked the Space deleted, and how many keys it revoked. */
export type SpaceDeletion = { readonly caller: AdministrationCaller; readonly deleted: boolean; readonly keysRevoked: number };

/**
 * The live Space `spaceId` of `projectId` marked deleted at `at` for the administrator the session `proof` names, its audit line written
 * beside the mark (core.deletion_audits: who, the kind, when), and every key of the project whose spaces name it revoked at `at`, its
 * lineage with it, in two statements of one transaction; the runner told at its commit.
 */
export async function deleteSpace(db: Database, proof: SessionProof, projectId: string, spaceId: string, at: number): Promise<SpaceDeletion> {
    return inTransaction(db, async (tx) => {
        const [row] = await rowsOf<AdministrationCallerRow & { readonly deleted: number }>(tx, sql`WITH ${administrationCallerCte(tx, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
gone AS (
    UPDATE core.clusters c SET deleted_at = greatest(${iso(at)}::pg_catalog.timestamptz, c.created_at)
    FROM admin
    WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.deleted_at IS NULL
    RETURNING c.cluster_id
),
audited AS (
    INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind)
    SELECT p.project_id, p.incarnation_id, 'subject', a.subject, 'space' FROM gone, admin a JOIN core.projects p ON p.project_id = ${projectId}
    RETURNING 1
)
SELECT ${CALLER_COLUMNS}, (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "deleted"
FROM caller`);
        const caller = administrationCallerOf(row);
        if ((row?.deleted ?? 0) === 0 || caller.session === null) return { caller, deleted: false, keysRevoked: 0 };
        // On a snapshot taken once the mark held the Space's row: every key a delegation that held it committed is read, and none commits
        // after; each locked in its id's order, as every killer of keys locks them, an audit line for each key not ended yet.
        const [revoked] = await rowsOf<{ readonly revoked: number }>(tx, sql`WITH k AS (
    UPDATE core.api_keys k SET revoked_at = greatest(${iso(at)}::pg_catalog.timestamptz, k.created_at)
    WHERE k.key_id IN (SELECT o.key_id FROM core.api_keys o WHERE o.project_id = ${projectId} AND o.revoked_at IS NULL
        AND ${spaceId}::pg_catalog.text = ANY(o.space_ids) ORDER BY o.key_id FOR UPDATE)
    RETURNING k.key_id, k.expires_at
),
audit AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT ${projectId}, 'subject', ${caller.session.subject}, 'api_key_revoked', 'api_keys', 'api_keys:' || k.key_id FROM k
    WHERE k.expires_at > ${iso(at)}::pg_catalog.timestamptz ORDER BY k.key_id
    RETURNING id
)
SELECT (SELECT pg_catalog.count(*) FROM k)::pg_catalog.int4 AS "revoked", pg_catalog.pg_notify(${DELETIONS_CHANNEL}, '') IS NULL AS "told"`);
        return { caller, deleted: true, keysRevoked: revoked?.revoked ?? 0 };
    });
}

/** What a project's deletion came to: its caller, whether the caller owns the project, and whether it marked the project deleted. */
export type ProjectDeletion = { readonly caller: AdministrationCaller; readonly owner: boolean; readonly deleted: boolean };

/**
 * The live project `projectId` marked deleted at `at` for its owner, the session `proof` naming an administrator who owns it, in one
 * statement: its row taken FOR UPDATE, the lock a change holding it FOR KEY SHARE waits for, then marked, its audit line written beside
 * the mark (core.deletion_audits, which its deletion leaves to its term); the runner told at its commit.
 */
export async function deleteProject(db: Executor, proof: SessionProof, projectId: string, at: number): Promise<ProjectDeletion> {
    const [row] = await rowsOf<AdministrationCallerRow & { readonly owner: boolean; readonly deleted: number }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
admin AS (${ADMINISTERING_CALLER}),
owner AS (SELECT a.subject FROM admin a JOIN core.projects o ON o.project_id = ${projectId} AND o.owner_id = a.subject),
locked AS (
    SELECT p.project_id FROM core.projects p, owner WHERE p.project_id = ${projectId} AND p.deleted_at IS NULL FOR UPDATE OF p
),
gone AS (
    UPDATE core.projects p SET deleted_at = greatest(${iso(at)}::pg_catalog.timestamptz, p.created_at)
    FROM locked l
    WHERE p.project_id = l.project_id
    RETURNING p.project_id, p.incarnation_id
),
audited AS (
    INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind)
    SELECT p.project_id, p.incarnation_id, 'subject', a.subject, 'project' FROM gone p, owner a
    RETURNING 1
)
SELECT ${CALLER_COLUMNS}, EXISTS (SELECT 1 FROM owner) AS "owner", (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "deleted",
    (SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${DELETIONS_CHANNEL}, '') FROM gone) AS n)::pg_catalog.int4 AS "told"
FROM caller`);
    return { caller: administrationCallerOf(row), owner: row?.owner === true, deleted: (row?.deleted ?? 0) > 0 };
}

/** Who a project's deletion the account service told is audited as: no person asked it here. */
export const ACCOUNTS_ACTOR = Object.freeze({ kind: 'system', id: 'accounts' } as const);

/**
 * The live project `projectId` of the incarnation `incarnation` marked deleted at `at` on the account service's word, as deleteProject marks
 * its owner's: its row taken, its audit line beside the mark, the runner told. Whether it marked it: none under another incarnation, a
 * project made anew under the same id, nor one marked already, so that the same word told again changes nothing.
 */
export async function deleteProjectGone(db: Executor, projectId: string, incarnation: string, at: number): Promise<boolean> {
    const [row] = await rowsOf<{ readonly deleted: number }>(db, sql`WITH locked AS (
    SELECT p.project_id FROM core.projects p WHERE p.project_id = ${projectId} AND p.incarnation_id = ${incarnation}::pg_catalog.uuid AND p.deleted_at IS NULL FOR UPDATE
),
gone AS (
    UPDATE core.projects p SET deleted_at = greatest(${iso(at)}::pg_catalog.timestamptz, p.created_at)
    FROM locked l
    WHERE p.project_id = l.project_id
    RETURNING p.project_id, p.incarnation_id
),
audited AS (
    INSERT INTO core.deletion_audits (project_ref, project_incarnation_id, actor_kind, actor_id, kind)
    SELECT g.project_id, g.incarnation_id, ${ACCOUNTS_ACTOR.kind}, ${ACCOUNTS_ACTOR.id}, 'project' FROM gone g
    RETURNING 1
)
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "deleted",
    (SELECT pg_catalog.count(*) FROM (SELECT pg_catalog.pg_notify(${DELETIONS_CHANNEL}, '') FROM gone) AS n)::pg_catalog.int4 AS "told"`);
    return (row?.deleted ?? 0) > 0;
}

/** A mark the worker deletes: a Space's, by its project and its id; an app's end user's, by her project and hers; or a project's, which names neither. */
export type PurgeMark = { readonly projectId: string; readonly spaceId: string | null; readonly endUserId: string | null };

/** What put a step off: the masker, which a Space's values and the names kept wait for (erasureMaterial.ts), down or refusing; or a statement, by its code. */
export const failureOf = (cause: unknown, code: string | null): typeof PURGE_FAILURES[number] =>
    (cause instanceof MaskerUnavailable ? 'masker_unavailable' : cause instanceof MaskerRefused ? 'masker_refused' : putOffBy(code));

/**
 * A step of the worker's that failed on the mark it took: the mark, its steps put off in a row before it, whether a step committed since its
 * upkeep was last asked (`owed`, as its claim read it, before the step), and what put it off, the code in its message.
 */
export class PurgeStepFailure extends Error {
    readonly mark: PurgeMark;
    readonly attempts: number;
    readonly owed: boolean;
    readonly failure: typeof PURGE_FAILURES[number];
    constructor(mark: PurgeMark, attempts: number, owed: boolean, cause: unknown) {
        const code = cause instanceof DeletionFailure ? cause.code : postgresError(cause)?.code ?? null;
        super(`a deletion's step failed on its mark${code === null ? '' : `: ${code}`}`, { cause });
        this.name = 'PurgeStepFailure';
        this.mark = mark;
        this.attempts = attempts;
        this.owed = owed;
        this.failure = failureOf(cause, code);
    }
}

/**
 * What a step of the worker's deletion of a mark did: the mark's project, the Space it worked on, none for the project's own rows or an end
 * user's; what it deleted -- a document, the rows of a table, or the row of the Space ('clusters'), of the project ('projects') or of the end
 * user ('end_user'), its last -- and how many.
 */
export type PurgeStep = { readonly projectId: string; readonly spaceId: string | null; readonly deleted: string; readonly rows: number };

/** Whether a step deleted the row of a Space, of a project or of an end user. */
export const deletedRow = (step: PurgeStep): boolean => step.deleted === 'clusters' || step.deleted === 'projects' || step.deleted === 'end_user';

/**
 * A table whose rows a step deletes, `rows` at most, by their row ids, so that one statement serves a table of any key: whether any is left, as a condition on
 * the row `s` (a Space's) or `p` (a project's) of the step's claim, and the statement that deletes them; and, of a table whose rows name identities, the columns
 * its delete returns, `keyed` among them -- whether a row held a key of a name in clear --, and a SELECT of those ids over `gone`, which holds them.
 */
type Rows<K> = { readonly left: SQL; readonly purged: (key: K, rows: number) => SQL; readonly named?: { readonly returning: SQL; readonly ids: SQL } };
type SpaceKey = { readonly projectId: string; readonly spaceId: string };

/**
 * The rows of a Space no deletion of its documents takes, deleted once they are gone, after its records with no document (spaceStep), each
 * table before every table it names, so that no step's cascade reaches another table's rows; and the values before the wraps, which open the
 * last value of a name the masker is to keep. spaceDeletion.test.ts holds the list to the catalog's keys from core.clusters, and to that order.
 */
export const SPACE_ROWS: { readonly [table: string]: Rows<SpaceKey> } = {
    // A lot of its threads' messages, the walk's own (spaceStep), deleted as the walk's statement holds them.
    conversation_messages: {
        left: sql`EXISTS (SELECT 1 FROM core.conversation_messages o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k) => sql`DELETE FROM core.conversation_messages x USING held h WHERE h.kind = 'own' AND x.project_id = ${k.projectId} AND x.cluster_id = h.cluster_id
    AND x.conversation_id = h.conversation_id AND x.position = h.position`,
        named: { returning: sql`x.tags, ${keyed(sql`x.erasure_keys`, sql`x.piece_keys`)} AS keyed`, ids: sql`SELECT ${tagEntity(sql`t.tag`)} FROM gone g, pg_catalog.unnest(g.tags) AS t(tag)` },
    },
    ingest_jobs: {
        left: sql`EXISTS (SELECT 1 FROM core.ingest_jobs o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.ingest_jobs x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.ingest_jobs o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
        named: { returning: sql`x.type_map, ${requestKeyed(sql`x.request`)} AS keyed`, ids: sql`SELECT pg_catalog.jsonb_object_keys(g.type_map) FROM gone g WHERE g.type_map IS NOT NULL` },
    },
    family_tier3_dictionaries: {
        left: sql`EXISTS (SELECT 1 FROM core.family_tier3_dictionaries o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.family_tier3_dictionaries x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.family_tier3_dictionaries o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    seen_together: {
        left: sql`EXISTS (SELECT 1 FROM core.seen_together o JOIN core.tier3_namespaces w ON w.project_id = o.project_id AND w.ns = o.ns
    WHERE w.project_id = s.project_id AND w.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.seen_together x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.seen_together o
    JOIN core.tier3_namespaces w ON w.project_id = o.project_id AND w.ns = o.ns WHERE w.project_id = ${k.projectId} AND w.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    url_writings: {
        left: sql`EXISTS (SELECT 1 FROM core.url_writings o JOIN core.tier3_namespaces w ON w.project_id = o.project_id AND w.ns = o.ns
    WHERE w.project_id = s.project_id AND w.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.url_writings x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.url_writings o
    JOIN core.tier3_namespaces w ON w.project_id = o.project_id AND w.ns = o.ns WHERE w.project_id = ${k.projectId} AND w.cluster_id = ${k.spaceId} LIMIT ${n}))`,
        named: { returning: sql`x.writing_id, x.stands_for, false AS keyed`, ids: sql`SELECT pg_catalog.unnest(ARRAY[g.writing_id, g.stands_for]) FROM gone g` },
    },
    tier3_namespaces: {
        left: sql`EXISTS (SELECT 1 FROM core.tier3_namespaces o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.tier3_namespaces x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.tier3_namespaces o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    entity_values: {
        left: sql`EXISTS (SELECT 1 FROM core.entity_values o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.entity_values x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.entity_values o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    memory_ids: {
        left: sql`EXISTS (SELECT 1 FROM core.memory_ids o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.memory_ids x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.memory_ids o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    cluster_members: {
        left: sql`EXISTS (SELECT 1 FROM core.cluster_members o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.cluster_members x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.cluster_members o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    closing_grants: {
        left: sql`EXISTS (SELECT 1 FROM core.closing_grants o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.closing_grants x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.closing_grants o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    enclave_wraps: {
        left: sql`EXISTS (SELECT 1 FROM core.enclave_wraps o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.enclave_wraps x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.enclave_wraps o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    document_fences: {
        left: sql`EXISTS (SELECT 1 FROM core.document_fences o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.document_fences x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.document_fences o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    // The tombstones of its documents deleted before it, its own deletion's rows gone with their documents: it leaves none, its followers refused by the read gate.
    document_changes: {
        left: sql`EXISTS (SELECT 1 FROM core.document_changes o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.document_changes x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.document_changes o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    conversations: {
        left: sql`EXISTS (SELECT 1 FROM core.conversations o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k, n) => sql`DELETE FROM core.conversations x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.conversations o
    WHERE o.project_id = ${k.projectId} AND o.cluster_id = ${k.spaceId} LIMIT ${n}))`,
    },
    deletion_counters: {
        left: sql`EXISTS (SELECT 1 FROM core.deletion_counters o WHERE o.project_id = s.project_id AND o.cluster_id = s.cluster_id)`,
        purged: (k) => sql`DELETE FROM core.deletion_counters x WHERE x.project_id = ${k.projectId} AND x.cluster_id = ${k.spaceId}`,
    },
};

/**
 * The rows of a project its Spaces' deletions leave, deleted once its Spaces are gone, each table before every table it names, so that no step's cascade
 * reaches another table's rows: its keys and its apps, its audit, its identities, its closing grants of a type, the names kept past their Spaces and the
 * archives, its catalog and its vocabulary, its namespaces of no Space. projectDeletion.test.ts holds the list to the catalog's keys from core.projects.
 */
export const PROJECT_ROWS: { readonly [table: string]: Rows<string> } = {
    api_keys: {
        left: sql`EXISTS (SELECT 1 FROM core.api_keys o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.api_keys x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.api_keys o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    end_users: {
        left: sql`EXISTS (SELECT 1 FROM core.end_users o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.end_users x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.end_users o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    apps: {
        left: sql`EXISTS (SELECT 1 FROM core.apps o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.apps x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.apps o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    audit_logs: {
        left: sql`EXISTS (SELECT 1 FROM core.audit_logs o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.audit_logs x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.audit_logs o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    enclave_wraps: {
        left: sql`EXISTS (SELECT 1 FROM core.enclave_wraps o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.enclave_wraps x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.enclave_wraps o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_links: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_links o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_links x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_links o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_names: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_names o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_names x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_names o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_roots: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_roots o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_roots x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_roots o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_vetoes: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_vetoes o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_vetoes x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_vetoes o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    seen_together: {
        left: sql`EXISTS (SELECT 1 FROM core.seen_together o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.seen_together x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.seen_together o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    url_writings: {
        left: sql`EXISTS (SELECT 1 FROM core.url_writings o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.url_writings x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.url_writings o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    entity_values: {
        left: sql`EXISTS (SELECT 1 FROM core.entity_values o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.entity_values x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.entity_values o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    entity_canonicals: {
        left: sql`EXISTS (SELECT 1 FROM core.entity_canonicals o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.entity_canonicals x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.entity_canonicals o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    entity_identity: {
        left: sql`EXISTS (SELECT 1 FROM core.entity_identity o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.entity_identity x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.entity_identity o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_generations: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_generations o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_generations x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_generations o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    erasure_marks: {
        left: sql`EXISTS (SELECT 1 FROM core.erasure_marks o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.erasure_marks x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.erasure_marks o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    exit_switches: {
        left: sql`EXISTS (SELECT 1 FROM core.exit_switches o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.exit_switches x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.exit_switches o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_judgments: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_judgments o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_judgments x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_judgments o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_keys: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_keys o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_keys x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_keys o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_operations: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_operations o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_operations x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_operations o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_proposals: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_proposals o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_proposals x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_proposals o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    retiring_identities: {
        left: sql`EXISTS (SELECT 1 FROM core.retiring_identities o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.retiring_identities x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.retiring_identities o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    identity_steps: {
        left: sql`EXISTS (SELECT 1 FROM core.identity_steps o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.identity_steps x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.identity_steps o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    person_erasures: {
        left: sql`EXISTS (SELECT 1 FROM core.person_erasures o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.person_erasures x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.person_erasures o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    person_requests: {
        left: sql`EXISTS (SELECT 1 FROM core.person_requests o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.person_requests x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.person_requests o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    project_admins: {
        left: sql`EXISTS (SELECT 1 FROM core.project_admins o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.project_admins x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.project_admins o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    closing_grants: {
        left: sql`EXISTS (SELECT 1 FROM core.closing_grants o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.closing_grants x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.closing_grants o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    vocabulary_units: {
        left: sql`EXISTS (SELECT 1 FROM core.vocabulary_units o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.vocabulary_units x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.vocabulary_units o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    record_types: {
        left: sql`EXISTS (SELECT 1 FROM core.record_types o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.record_types x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.record_types o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    family_tier3_dictionaries: {
        left: sql`EXISTS (SELECT 1 FROM core.family_tier3_dictionaries o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.family_tier3_dictionaries x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.family_tier3_dictionaries o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    tier3_namespaces: {
        left: sql`EXISTS (SELECT 1 FROM core.tier3_namespaces o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.tier3_namespaces x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.tier3_namespaces o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    vocabulary_counts: {
        left: sql`EXISTS (SELECT 1 FROM core.vocabulary_counts o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.vocabulary_counts x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.vocabulary_counts o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
    vocabulary_parts: {
        left: sql`EXISTS (SELECT 1 FROM core.vocabulary_parts o WHERE o.project_id = p.project_id)`,
        purged: (id, n) => sql`DELETE FROM core.vocabulary_parts x WHERE x.ctid = ANY (ARRAY(SELECT o.ctid FROM core.vocabulary_parts o WHERE o.project_id = ${id} LIMIT ${n}))`,
    },
};

/**
 * What is left of the Space `s` of a step's claim, the first that is, in the order the steps delete it: a document; a record with no
 * document; a table of SPACE_ROWS; none, and its row is the next step's.
 */
function spaceLeft(tx: Executor): SQL {
    const document = tx.select({ one: sql`1` }).from(documents).where(and(eq(documents.projectId, sql`s.project_id`), eq(documents.clusterId, sql`s.cluster_id`)));
    const record = tx.select({ one: sql`1` }).from(memories).where(and(eq(memories.projectId, sql`s.project_id`), eq(memories.clusterId, sql`s.cluster_id`)));
    return sql`CASE WHEN EXISTS (${document}) THEN 'documents'::pg_catalog.text WHEN EXISTS (${record}) THEN 'memories'
    ${sql.join(Object.entries(SPACE_ROWS).map(([table, rows]) => sql`WHEN ${rows.left} THEN ${table}::pg_catalog.text`), sql`\n    `)} END`;
}

/** What is left of the project `p` of a step's claim once its Spaces are gone: the first table of PROJECT_ROWS that holds a row of it; none. */
const projectLeft = (): SQL => sql`CASE ${sql.join(Object.entries(PROJECT_ROWS).map(([table, rows]) => sql`WHEN ${rows.left} THEN ${table}::pg_catalog.text`), sql`\n    `)} END`;

/** A statement that deletes rows, `purged`, with how many. */
async function rowsPurged(tx: Executor, purged: SQL): Promise<number> {
    const [gone] = await rowsOf<{ readonly rows: number }>(tx, sql`WITH gone AS (${purged} RETURNING 1) SELECT pg_catalog.count(*)::pg_catalog.int4 AS "rows" FROM gone`);
    return gone?.rows ?? 0;
}

/**
 * A statement that deletes rows naming identities, `purged`, with how many: the ids `named` reads of them added at `at` to the project's day's batch,
 * its row taken after them, the step counted among the deletions of the project's texts where a row it took held a key (stepAsks.ts, batchAdded).
 */
async function namedPurged(tx: Executor, projectId: string, at: number, purged: SQL, named: NonNullable<Rows<SpaceKey>['named']>): Promise<number> {
    const batch = batchAdded(projectId, instant(at), named.ids, { deletion: false, counted: sql`EXISTS (SELECT 1 FROM gone g WHERE g.keyed)`, after: ['gone'] });
    const [gone] = await rowsOf<{ readonly rows: number }>(tx, sql`WITH gone AS (${purged} RETURNING ${named.returning}),
${batch.cte}
SELECT pg_catalog.count(*)::pg_catalog.int4 AS "rows", ${batch.told} AS "told" FROM gone`);
    return gone?.rows ?? 0;
}

/**
 * What a Space's deletion writes, the upkeep's roots, asked at its last step, newer than every step before it: its row, whose delete
 * reaches every table its steps emptied; the keys its mark revoked; its project's identity step asked; the vocabulary's counts and parts,
 * which its units' trigger counts down at each step's commit. A step that withdraws a type asks the catalog's at its own commit.
 */
const SPACE_ROOTS = ['clusters', 'api_keys', 'identity_steps', 'vocabulary_counts', 'vocabulary_parts'];

/**
 * A step of the Space `space` on what its claim found left: a document (storeErasure.ts, deleteDocuments); `rows` records of no document, or rows of the first table of
 * SPACE_ROWS holding some; none, its row -- a document a page in flight wrote first --, its partitions dropped at that commit. A Space marked of its own has `keep`: its
 * names kept, each step's born added to the batch, counted where it took a key, so that one put off for good owes a check, its step and upkeep asked; a project's, none.
 */
async function spaceStep(tx: Transaction, space: SpaceKey, left: string | null, at: number, rows: number, keep: KeepNames | null): Promise<PurgeStep> {
    const { projectId, spaceId } = space;
    const step = (deleted: string, n: number): PurgeStep => ({ projectId, spaceId, deleted, rows: n });
    if (left === 'documents' || left === null) {
        // A document a step, the unit a request deletes under the pool's statement bound (storeErasure.ts, eraseDocument), so that a
        // document the request path can delete the worker can too, whatever its size: the step's own claim and commit cost a sixth of a
        // deletion of forty passages, all that a batch of documents would save. Locked with the documents bound to it, in their ids' order;
        // no tombstone, its change row deleted with it (documentChanges.ts, changesGone).
        const first = tx.select({ documentId: documents.documentId }).from(documents)
            .where(and(eq(documents.projectId, projectId), eq(documents.clusterId, spaceId))).orderBy(asc(documents.documentId)).limit(1);
        const { held: [held], bindings } = boundOf(await heldWithBinders(tx, projectId, first.getSQL()));
        if (held !== undefined) {
            const { typesChanged, taken, born, keyed: took } = await deleteDocuments(tx, projectId, [held], bindings, new Date(at), []);
            // Counted, where it took a key, by its walk, the last statement that takes its rows (derivedAnswers.ts, retireDerived).
            await documentsWalked(tx, projectId, [held], taken, keep === null ? 'never' : walkCounting(took));
            // Last, its project's rows, then the catalog's upkeep, its horizon this step's: the types it withdrew, and the text of those it wrote, are gone at its commit.
            await batchLast(tx, projectId, at, keep === null ? [] : born, typesChanged.length > 0 ? ['record_types'] : []);
            return step('documents', 1);
        }
        if (left === 'documents') return step('documents', 0);
    }
    if (left === 'memories') {
        const ofRecords = and(eq(memories.projectId, projectId), eq(memories.clusterId, spaceId));
        const first = tx.select({ memoryId: memories.memoryId }).from(memories).where(ofRecords).orderBy(asc(memories.memoryId)).limit(rows);
        const gone = tx.$with('gone').as(tx.delete(memories).where(and(ofRecords, inArray(memories.memoryId, first)))
            .returning({ memoryId: memories.memoryId, ns: memories.tier3Ns, tags: memories.tags, keyed: sql<boolean>`${keyed(memories.erasureKeys, memories.pieceKeys)}`.as('keyed') }));
        const [counted] = await tx.with(gone).select({ rows: sql<number>`pg_catalog.count(*)::pg_catalog.int4`, namespaces: sql<string[] | null>`pg_catalog.array_agg(DISTINCT ${gone.ns})`,
            born: sql<string[]>`ARRAY(SELECT DISTINCT ${tagEntity(sql`t.tag`)} FROM gone g, pg_catalog.unnest(g.tags) AS t(tag))`,
            keyed: sql<boolean>`coalesce(pg_catalog.bool_or(${gone.keyed}), false)` }).from(gone);
        // Counted, where it took a key, by the walk of their writes, the last statement that takes its rows.
        await retireDerived(tx, projectId, { writes: counted?.namespaces ?? [], versions: [], facts: [], copies: [] }, 'deleted', undefined,
            keep === null ? 'never' : walkCounting(counted?.keyed === true));
        await batchLast(tx, projectId, at, keep === null ? [] : counted?.born ?? []);
        return step('memories', counted?.rows ?? 0);
    }
    if (left === 'conversation_messages') {
        // A lot of its threads' messages, each thread's last first, so that no answer the Space keeps after it rests on a turn it took, held with every
        // answer of another Space resting on a turn's write of theirs, as one set in their places' order, and deleted in that statement (walkOf), before a
        // later lot takes their namespaces; last in that statement, the ids their tags hold added to the day's batch, its project's rows after its messages,
        // counted where one it took held a key; none of either for a project's own deletion.
        const { purged, named } = SPACE_ROWS.conversation_messages!;
        const walk = walkOf(projectId, NOTHING_TAKEN, sql`SELECT o.cluster_id, o.conversation_id, o.position, o.tier3_ns AS ns, false AS place, true AS going
    FROM core.conversation_messages o WHERE o.project_id = ${projectId} AND o.cluster_id = ${spaceId} ORDER BY o.conversation_id DESC, o.position DESC LIMIT ${rows}`);
        const batch = batchAdded(projectId, instant(at), sql`SELECT b.id FROM (${named!.ids}) AS b(id) WHERE ${keep !== null}::pg_catalog.bool`,
            { deletion: false, counted: sql`${keep !== null}::pg_catalog.bool AND ${walk.keyed}`, after: ['gone', 'retired', 'unbound'] });
        const [gone] = await rowsOf<{ readonly rows: number; readonly behind: Behind[] }>(tx, sql`WITH RECURSIVE ${walk.cte('deleted')},
gone AS (${purged(space, rows)} RETURNING ${named!.returning}),
${batch.cte}
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "rows", ${walk.told} AS "retired", ${walk.behind} AS "behind", ${batch.told} AS "told"`);
        await caughtUp(tx, projectId, gone?.behind ?? [], 'deleted');
        return step(left, gone?.rows ?? 0);
    }
    if (left === 'entity_values' && keep !== null) return step(left, await takeSpaceValues(tx, keep, projectId, spaceId, rows));
    const table = left === null ? undefined : SPACE_ROWS[left];
    if (left !== null && table !== undefined) {
        const { purged, named } = table;
        return step(left, keep === null || named === undefined ? await rowsPurged(tx, purged(space, rows)) : await namedPurged(tx, projectId, at, purged(space, rows), named));
    }
    if (keep === null) return step('clusters', await rowsPurged(tx, sql`DELETE FROM core.clusters c WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId}`));
    // Its row, its cascade empty: the step asked of its project and, after it, which the ask reads, the upkeep of every table its steps emptied.
    const asked = askedStep(projectId, at, { deletion: true });
    const upkeep = upkeepAsk({ roots: SPACE_ROOTS, spaces: [] }, sql`asked_step`);
    const [gone] = await rowsOf<{ readonly purged: number }>(tx, sql`WITH gone AS (
    DELETE FROM core.clusters c WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId}
    RETURNING c.cluster_id
),
${asked.cte},
${upkeep.cte}
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "purged", ${upkeep.told} AS "upkeep", ${asked.told} AS "told"`);
    return step('clusters', gone?.purged ?? 0);
}

/** The claim of a step: its mark, its steps put off in a row so far, whether a step committed since its upkeep was last asked, and what its step deletes. */
type Claim = { readonly projectId: string; readonly spaceId: string | null; readonly attempts: number; readonly owed: boolean; readonly left: string | null };

/**
 * A step of the Space marked longest ago, due and not put off at `at`, no other runner's: its mark taken FOR UPDATE SKIP LOCKED, its put-off
 * cleared and its upkeep owed in the claim, its row written where either moves, kept by the step's commit alone; what is left read again and its
 * next part deleted (spaceStep), its names kept by `keep`; none where none is due. A failure after the take names the mark (PurgeStepFailure).
 */
export async function purgeSpaceStep(db: Database, at: number, rows: number, keep: KeepNames): Promise<PurgeStep | null> {
    let claim: Claim | null = null;
    try {
        return await inTransaction(db, async (tx) => {
            claim = null;
            const [taken] = await rowsOf<Claim & { readonly spaceId: string }>(tx, sql`WITH s AS (
    SELECT c.project_id, c.cluster_id, c.purge_attempts, c.purge_owed FROM core.clusters c
    WHERE c.deleted_at <= ${iso(at - DELETION_KEPT_MS)}::pg_catalog.timestamptz
        AND (c.purge_available_at IS NULL OR c.purge_available_at <= ${iso(at)}::pg_catalog.timestamptz)
    ORDER BY c.deleted_at, c.project_id, c.cluster_id LIMIT 1 FOR UPDATE SKIP LOCKED
),
again AS (
    UPDATE core.clusters c SET purge_attempts = 0, purge_failure = NULL, purge_available_at = NULL, purge_owed = true FROM s
    WHERE c.project_id = s.project_id AND c.cluster_id = s.cluster_id AND (s.purge_attempts > 0 OR NOT s.purge_owed)
    RETURNING c.cluster_id
)
SELECT s.project_id AS "projectId", s.cluster_id AS "spaceId", s.purge_attempts AS "attempts", s.purge_owed AS "owed", ${spaceLeft(tx)} AS "left" FROM s`);
            if (taken === undefined) return null;
            claim = taken;
            return spaceStep(tx, taken, taken.left, at, rows, keep);
        });
    } catch (error) {
        if (claim === null) throw error;
        const failed: Claim = claim;
        throw new PurgeStepFailure({ projectId: failed.projectId, spaceId: failed.spaceId, endUserId: null }, failed.attempts, failed.owed, error);
    }
}

/**
 * A step of the project marked longest ago, due and not put off, FOR NO KEY UPDATE SKIP LOCKED, which a write holding it FOR KEY SHARE does
 * not stop, its put-off cleared and its upkeep owed as a Space's: a step of its first Space left; none, `rows` rows of the first table of
 * PROJECT_ROWS holding some; none, its row, its upkeep asked last. A failure after the take names the project (PurgeStepFailure).
 */
export async function purgeProjectStep(db: Database, at: number, rows: number): Promise<PurgeStep | null> {
    let claim: Claim | null = null;
    try {
        return await inTransaction(db, async (tx) => {
            claim = null;
            const [taken] = await rowsOf<Claim>(tx, sql`WITH p AS (
    SELECT o.project_id, o.purge_attempts, o.purge_owed FROM core.projects o
    WHERE o.deleted_at <= ${iso(at - DELETION_KEPT_MS)}::pg_catalog.timestamptz
        AND (o.purge_available_at IS NULL OR o.purge_available_at <= ${iso(at)}::pg_catalog.timestamptz)
    ORDER BY o.deleted_at, o.project_id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED
),
again AS (
    UPDATE core.projects o SET purge_attempts = 0, purge_failure = NULL, purge_available_at = NULL, purge_owed = true FROM p
    WHERE o.project_id = p.project_id AND (p.purge_attempts > 0 OR NOT p.purge_owed)
    RETURNING o.project_id
),
s AS (SELECT c.project_id, c.cluster_id FROM core.clusters c JOIN p ON c.project_id = p.project_id ORDER BY c.cluster_id LIMIT 1)
SELECT p.project_id AS "projectId", s.cluster_id AS "spaceId", p.purge_attempts AS "attempts", p.purge_owed AS "owed",
    CASE WHEN s.cluster_id IS NULL THEN ${projectLeft()} ELSE ${spaceLeft(tx)} END AS "left"
FROM p LEFT JOIN s ON true`);
            if (taken === undefined) return null;
            claim = taken;
            if (taken.spaceId !== null) return spaceStep(tx, { projectId: taken.projectId, spaceId: taken.spaceId }, taken.left, at, rows, null);
            const table = taken.left === null ? undefined : PROJECT_ROWS[taken.left];
            if (taken.left !== null && table !== undefined) {
                const purged = table.purged;
                return { projectId: taken.projectId, spaceId: null, deleted: taken.left, rows: await rowsPurged(tx, purged(taken.projectId, rows)) };
            }
            const upkeep = upkeepAsk({ roots: PROJECT_ROOTS, spaces: [] });
            const [gone] = await rowsOf<{ readonly purged: number }>(tx, sql`WITH gone AS (
    DELETE FROM core.projects p WHERE p.project_id = ${taken.projectId}
    RETURNING p.project_id
),
${upkeep.cte}
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "purged", ${upkeep.told} AS "upkeep"`);
            return { projectId: taken.projectId, spaceId: null, deleted: 'projects', rows: gone?.purged ?? 0 };
        });
    } catch (error) {
        if (claim === null) throw error;
        const failed: Claim = claim;
        throw new PurgeStepFailure({ projectId: failed.projectId, spaceId: null, endUserId: null }, failed.attempts, failed.owed, error);
    }
}

/**
 * What a project's deletion writes, the upkeep's roots, asked at its last step: its row, whose delete reaches every table its steps and its
 * Spaces' emptied; and the vocabulary's counts and parts, which its units' trigger counts down at each step's commit.
 */
const PROJECT_ROOTS = ['projects', 'vocabulary_counts', 'vocabulary_parts'];

/** What an end user's deletion writes, the upkeep's roots, asked at its last step, newer than every step before it, or where one is put off: her row and what she wrote (writerRows.ts). */
const END_USER_ROOTS = ['end_users', ...WRITER_ROOTS];

/**
 * A step of the end user deleted longest ago, `keptMs` after her mark, so that no request begun before it is in flight, not put off, no other runner's: her row taken
 * FOR UPDATE SKIP LOCKED, its put-off cleared and its upkeep owed in the claim, the next part of what she wrote taken, counted where it took a key (writerRows.ts); none
 * left, her row, its upkeep asked last. None where none is due. A failure after the take names her (PurgeStepFailure).
 */
export async function purgeEndUserStep(db: Database, at: number, rows: number, keptMs: number): Promise<PurgeStep | null> {
    type Taken = { readonly projectId: string; readonly appId: string; readonly endUserId: string; readonly attempts: number; readonly owed: boolean };
    let claim: Taken | null = null;
    try {
        return await inTransaction(db, async (tx) => {
            claim = null;
            const [taken] = await rowsOf<Taken>(tx, sql`WITH e AS (
    SELECT o.end_user_id, o.project_id, o.app_id, o.purge_attempts, o.purge_owed FROM core.end_users o
    WHERE o.deleted_at <= ${iso(at - keptMs)}::pg_catalog.timestamptz AND (o.purge_available_at IS NULL OR o.purge_available_at <= ${iso(at)}::pg_catalog.timestamptz)
    ORDER BY o.deleted_at, o.end_user_id LIMIT 1 FOR UPDATE SKIP LOCKED
),
again AS (
    UPDATE core.end_users o SET purge_attempts = 0, purge_failure = NULL, purge_available_at = NULL, purge_owed = true FROM e
    WHERE o.end_user_id = e.end_user_id AND (e.purge_attempts > 0 OR NOT e.purge_owed)
    RETURNING o.end_user_id
)
SELECT e.project_id AS "projectId", e.app_id AS "appId", e.end_user_id AS "endUserId", e.purge_attempts AS "attempts", e.purge_owed AS "owed" FROM e`);
            if (taken === undefined) return null;
            claim = taken;
            const ownerId = `${taken.appId}/${taken.endUserId}`;
            const writer = { projectId: taken.projectId, ownerKind: 'app_end_user', ownerId, changeOwner: mintedOwner({ kind: 'app_end_user', id: ownerId }) } as const;
            const step = (deleted: string, n: number): PurgeStep => ({ projectId: taken.projectId, spaceId: null, deleted, rows: n });
            const part = await readWriterLeft(tx, writer);
            if (part !== null) return step(part, await WRITER_PARTS[part]!.take(tx, writer, at, rows));
            const upkeep = upkeepAsk({ roots: END_USER_ROOTS, spaces: [] }, sql`gone`);
            const [gone] = await rowsOf<{ readonly purged: number }>(tx, sql`WITH gone AS (DELETE FROM core.end_users o WHERE o.end_user_id = ${taken.endUserId} RETURNING 1),
${upkeep.cte}
SELECT (SELECT pg_catalog.count(*) FROM gone)::pg_catalog.int4 AS "purged", ${upkeep.told} AS "upkeep"`);
            return step('end_user', gone?.purged ?? 0);
        });
    } catch (error) {
        if (claim === null) throw error;
        const failed: Taken = claim;
        throw new PurgeStepFailure({ projectId: failed.projectId, spaceId: null, endUserId: failed.endUserId }, failed.attempts, failed.owed, error);
    }
}

/** A Space whose rows the worker deleted: its project and its id. */
export type SpacePurged = { readonly projectId: string; readonly spaceId: string };

/** The Space marked longest ago and due, deleted with every row of it, a step a transaction until its row is, its names kept by `keep`: the Space; none where none is due. */
export async function purgeDeletedSpace(db: Database, at: number, rows: number, keep: KeepNames): Promise<SpacePurged | null> {
    for (;;) {
        const step = await purgeSpaceStep(db, at, rows, keep);
        if (step === null) return null;
        if (step.spaceId !== null && deletedRow(step)) return { projectId: step.projectId, spaceId: step.spaceId };
    }
}

/** A part of a project's deletion: the Space of it deleted, or none where none was left and its row was. */
export type ProjectPurged = { readonly projectId: string; readonly spaceId: string | null };

/** The project marked longest ago and due, its steps taken until one deletes a Space of it or its row: which; none where none is due. */
export async function purgeDeletedProject(db: Database, at: number, rows: number): Promise<ProjectPurged | null> {
    for (;;) {
        const step = await purgeProjectStep(db, at, rows);
        if (step === null) return null;
        if (deletedRow(step)) return { projectId: step.projectId, spaceId: step.spaceId };
    }
}

/**
 * The mark of a step that failed put off, in one statement after its rollback, on the Space's row, the end user's or the project's, nothing where
 * it is gone: its steps put off in a row counted, what put it off kept, taken again at `availableAt`; where its claim read a step committed since
 * the last ask (`owed`), the upkeep of what they deleted asked, last, and the debt cleared, so that no row waits dead and none is asked twice for it.
 */
export async function putOffPurge(db: Executor, failed: PurgeStepFailure, availableAt: number): Promise<void> {
    const { projectId, spaceId, endUserId } = failed.mark;
    const due = sql`${iso(availableAt)}::pg_catalog.timestamptz`;
    // Where nothing is owed, no root is asked, and the row's debt is kept as it is: a step another runner committed since the claim sets it.
    const upkeep = upkeepAsk({ roots: failed.owed ? (endUserId !== null ? END_USER_ROOTS : spaceId === null ? PROJECT_ROOTS : SPACE_ROOTS) : [], spaces: [] });
    const asked = sql`${failed.owed}::pg_catalog.bool`;
    await rowsOf(db, sql`WITH space AS (
    UPDATE core.clusters c SET purge_attempts = c.purge_attempts + 1, purge_failure = ${failed.failure}, purge_available_at = ${due},
        purge_owed = c.purge_owed AND NOT ${asked}
    WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId}::pg_catalog.text
    RETURNING c.cluster_id
),
project AS (
    UPDATE core.projects p SET purge_attempts = p.purge_attempts + 1, purge_failure = ${failed.failure}, purge_available_at = ${due},
        purge_owed = p.purge_owed AND NOT ${asked}
    WHERE p.project_id = ${projectId} AND ${spaceId}::pg_catalog.text IS NULL AND ${endUserId}::pg_catalog.text IS NULL
    RETURNING p.project_id
),
end_user AS (
    UPDATE core.end_users e SET purge_attempts = e.purge_attempts + 1, purge_failure = ${failed.failure}, purge_available_at = ${due},
        purge_owed = e.purge_owed AND NOT ${asked}
    WHERE e.end_user_id = ${endUserId}::pg_catalog.text AND e.deleted_at IS NOT NULL
    RETURNING e.end_user_id
),
${upkeep.cte}
SELECT (SELECT pg_catalog.count(*) FROM space)::pg_catalog.int4 + (SELECT pg_catalog.count(*) FROM project)::pg_catalog.int4
    + (SELECT pg_catalog.count(*) FROM end_user)::pg_catalog.int4 AS "put", ${upkeep.told} AS "told"`);
}

/**
 * When the marks of each kind are next due to the worker, epoch milliseconds: the earliest of each, none where none is; whether a project keeps a name's
 * canonical past its Spaces, which a deletion of its texts that wakes no runner, a document's at a request, may owe a check; and whether a project owes
 * one, its deletions counted past its last check's, read by the projects owed alone (erasureMaterial.ts, owedKeptCheck).
 */
export type DeletionsDue = {
    readonly endUsers: number | null; readonly spaces: number | null; readonly projects: number | null; readonly kept: boolean; readonly owed: boolean;
    /** The earliest instant a project's batch of identities falls due, its pause's end where one failed (identityRetirement.ts); none where none waits. */
    readonly retiring: number | null;
};

/**
 * The earliest instant a Space, a project and an end user marked deleted is due to the worker, each kind's apart, its pause's end where a step put it
 * off, an end user `endUserKeptMs` after her mark, and whether a canonical is kept or owed a check: one statement, which tells a pass the kinds it has to
 * claim and its timer when to wake it.
 */
export async function nextDeletionDue(db: Executor, endUserKeptMs: number): Promise<DeletionsDue> {
    const kept = sql`${`${DELETION_KEPT_MS} milliseconds`}::pg_catalog.interval`;
    const herKept = sql`${`${endUserKeptMs} milliseconds`}::pg_catalog.interval`;
    const [row] = await rowsOf<{
        readonly spaces: string | null; readonly projects: string | null; readonly endUsers: string | null; readonly kept: boolean; readonly owed: boolean; readonly retiring: string | null;
    }>(db, sql`SELECT
    (SELECT pg_catalog.min(GREATEST(c.deleted_at + ${kept}, c.purge_available_at)) FROM core.clusters c WHERE c.deleted_at IS NOT NULL)::pg_catalog.text AS "spaces",
    (SELECT pg_catalog.min(GREATEST(p.deleted_at + ${kept}, p.purge_available_at)) FROM core.projects p WHERE p.deleted_at IS NOT NULL)::pg_catalog.text AS "projects",
    (SELECT pg_catalog.min(GREATEST(e.deleted_at + ${herKept}, e.purge_available_at)) FROM core.end_users e WHERE e.deleted_at IS NOT NULL)::pg_catalog.text AS "endUsers",
    EXISTS (SELECT 1 FROM core.entity_canonicals k WHERE k.sealed IS NOT NULL) AS "kept",
    EXISTS (SELECT 1 FROM core.identity_steps s WHERE s.kept_owed) AS "owed",
    (SELECT pg_catalog.min(GREATEST(s.retire_due_at, s.retire_available_at)) FROM core.identity_steps s WHERE s.retire_due_at IS NOT NULL)::pg_catalog.text AS "retiring"`);
    const at = (due: string | null | undefined): number | null => (due == null ? null : new Date(due).getTime());
    return {
        endUsers: at(row?.endUsers), spaces: at(row?.spaces), projects: at(row?.projects), kept: row?.kept === true, owed: row?.owed === true, retiring: at(row?.retiring),
    };
}

/** The earliest instant any mark is due, none where none is. */
export function earliestDue(due: DeletionsDue): number | null {
    const all = [due.endUsers, due.spaces, due.projects, due.retiring].filter((at) => at !== null);
    return all.length === 0 ? null : Math.min(...all);
}
