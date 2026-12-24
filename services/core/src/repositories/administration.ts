// The caller of an administration route, one copy: what every route of a project's administration reads first -- its apps', its keys', its
// people's, a Space's creation --, and what every write among them is conditioned on. Who administers is read, never remembered: the owner
// of the live project, or the holder of a live grant in it (apiKeys.ts, administersLiveProject). A member of a Space of the project who
// administers nothing knows the project exists, and is refused operation_not_permitted; one who is neither, not_a_member; an absent or
// tombstoned project is project_not_found. A write takes the session minted for the administrator's use, read in its row, in the statement
// the route makes anyway: an administrator under the data plane's session is refused admin_session_required, and one who is no
// administrator as above whatever session it presents. Two forms of one rule: the read a route makes first, `readAdministrationCaller`,
// which says why a caller is refused, and the condition a write carries: off the caller's row where its statement carries that read,
// decided once (ADMINISTERING_CALLER); else read again behind the write's lock (`administratorOf`), so that a session revoked or a role
// lost since the read writes nothing. With another key's proof nothing is written. The read takes no lock and writes nothing, two round trips.

import { and, eq, exists, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { AdministrationCaller, Session, SessionProof } from '../session/ports.ts';
import { authenticationSessions, clusterMembers, clusters, projects } from '../schema/index.ts';
import { administersLiveProject } from './apiKeys.ts';
import { live, liveSession, liveSessionOfUse, subjectLock, underAnotherKey } from './sessionPredicate.ts';
import { errorChain } from './postgresError.ts';

/** The caller's read failed, reduced to a code: the first a cause under the failure carries, else none. */
export class AdministrationReadFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`an administration caller's read failed${code === null ? '' : `: ${code}`}`);
        this.name = 'AdministrationReadFailure';
        this.code = code;
    }
}

/** The caller of a route of a project's administration, as a statement read it: the session layer's port holds its type (ports.ts). */
export type { AdministrationCaller };

/** What an administration route needs of its caller's session: the administrator's, for a write; either, for a read. */
export type AdministrationUse = 'admin' | 'any';

/** Why a caller may not go on, a code of the problem table; null when it may. */
export type AdministrationRefusal = 'unauthorized' | 'project_not_found' | 'not_a_member' | 'operation_not_permitted' | 'admin_session_required';

/** A subject's three facts of a project, as a caller's read says them: whether the project lives, whether it administers it, whether it is a member. */
export type ProjectFacts = { readonly projectLive: boolean; readonly administers: boolean; readonly member: boolean };

/** The refusal a subject's facts of the project meet, in the order a route answers it: no project, not an administrator (a member, or not). */
export function factsRefusal(facts: ProjectFacts): 'project_not_found' | 'not_a_member' | 'operation_not_permitted' | null {
    if (!facts.projectLive) return 'project_not_found';
    if (!facts.administers) return facts.member ? 'operation_not_permitted' : 'not_a_member';
    return null;
}

/**
 * The refusal a caller meets, in the order a route answers it: no session, then its facts of the project (factsRefusal), and last
 * the session's use. Null when the caller administers the live project with the session `use` asks for.
 */
export function administrationRefusal(caller: AdministrationCaller, use: AdministrationUse): AdministrationRefusal | null {
    if (caller.session === null) return 'unauthorized';
    const refusal = factsRefusal(caller);
    if (refusal !== null) return refusal;
    if (use === 'admin' && caller.session.use !== 'admin') return 'admin_session_required';
    return null;
}

/**
 * Of `subject`, the project's three facts as the columns of a statement that reads a caller, one copy so that no two such reads differ: a
 * session's, beside it (administrationCallerParts), and an edge credential's (identityList.ts). Read where the subject is: none for no caller.
 */
export function projectFactsColumns(db: Executor, projectId: string, subject: SQL) {
    const member = db.select({ one: sql`1` }).from(clusterMembers)
        .innerJoin(clusters, and(eq(clusters.projectId, clusterMembers.projectId), eq(clusters.clusterId, clusterMembers.clusterId), isNull(clusters.deletedAt)))
        .where(and(eq(clusterMembers.projectId, projectId), eq(clusterMembers.subject, subject), isNull(clusterMembers.deletedAt)));
    const live = db.select({ one: sql`1` }).from(projects).where(and(eq(projects.projectId, projectId), isNull(projects.deletedAt)));
    return {
        projectLive: sql<boolean>`${exists(live)}`.as('project_live'),
        administers: sql<boolean>`${exists(administersLiveProject(db, sql`${projectId}`, subject))}`.as('administers'),
        member: sql<boolean>`${exists(member)}`.as('member'),
    };
}

/**
 * The caller's read as the parts a statement carries (one copy): the columns of the session `proof` names with its use, or the probe telling
 * another key's proof apart, and its subject's three facts of the project; the session's subquery, LEFT JOINed to `(SELECT 1) AS presented` for a
 * row whatever it finds. Sent alone (readAdministrationCaller), or beside a write of one statement, on its snapshot (apps.ts, delegation.ts).
 */
export function administrationCallerParts(db: Executor, proof: SessionProof, projectId: string) {
    const session = liveSession(db, proof).as('live_session');
    return {
        session,
        columns: {
            sessionId: session.sessionId,
            subject: session.subject,
            expiresAt: session.expiresAt,
            use: session.use,
            anotherKey: underAnotherKey(db, proof, sql`${session.sessionId} IS NULL`).as('another_key'),
            ...projectFactsColumns(db, projectId, sql`${session.subject}`),
        },
    };
}

/**
 * The caller's read as the CTE `caller` of a statement that writes beside it, one row whatever it finds; CALLER_COLUMNS reads it
 * back under the names administrationCallerOf takes. So a route whose write is one statement reads its caller and writes on one
 * snapshot, at no statement more: the write conditioned on the caller's own row (ADMINISTERING_CALLER), which says why it wrote nothing.
 */
export function administrationCallerCte(db: Executor, proof: SessionProof, projectId: string): SQL {
    const { session, columns } = administrationCallerParts(db, proof, projectId);
    return sql`caller AS (${db.select(columns).from(sql`(SELECT 1) AS presented`).leftJoin(session, sql`true`)})`;
}

/** The caller's row of administrationCallerCte, under the names a row of administrationCallerParts' columns has. */
export const CALLER_COLUMNS: SQL = sql.raw(`caller.session_id AS "sessionId", caller.subject AS "subject", caller.expires_at AS "expiresAt",
    caller.session_use AS "use", caller.another_key AS "anotherKey", caller.project_live AS "projectLive", caller.administers AS "administers",
    caller.member AS "member"`);

/**
 * The administrator a write is made by, off the caller's row its statement read (administrationCallerCte), as a statement the write's CTE
 * selects from: the subject of the session the proof names, live and bound to its key, of the administrator's use, who administers the
 * live project -- what the caller's read verified, on the same snapshot, read no second time. No row, and the write writes nothing.
 */
export const ADMINISTERING_CALLER: SQL = sql.raw("SELECT caller.subject FROM caller WHERE caller.session_use = 'admin' AND caller.administers");

/** The row the caller's parts read, as its columns come back: each NULL where the left join found no session. */
export type AdministrationCallerRow = {
    readonly sessionId: string | null; readonly subject: string | null; readonly expiresAt: Date | string | null; readonly use: string | null;
    readonly anotherKey: boolean | null; readonly projectLive: boolean | null; readonly administers: boolean | null; readonly member: boolean | null;
};

/** The caller a row of administrationCallerParts' columns says, or none: no row, or no session in it. */
export function administrationCallerOf(row: AdministrationCallerRow | undefined): AdministrationCaller {
    if (row === undefined || row.sessionId === null || row.subject === null || row.expiresAt === null || row.use === null) {
        return Object.freeze({ session: null, reason: row?.anotherKey === true ? 'client_proof_invalid' as const : 'no_live_session' as const });
    }
    return Object.freeze({
        session: Object.freeze({ sessionId: row.sessionId, subject: row.subject, expiresAt: new Date(row.expiresAt), use: row.use as Session['use'] }),
        projectLive: row.projectLive === true,
        administers: row.administers === true,
        member: row.member === true,
    });
}

/** A failure of a statement that carries the caller's read, reduced to its code. */
export function administrationReadFailure(error: unknown): AdministrationReadFailure {
    for (const e of errorChain(error)) {
        if (typeof e.code === 'string') return new AdministrationReadFailure(e.code);
    }
    return new AdministrationReadFailure(null);
}

/**
 * The caller of a route of `projectId`'s administration, in one statement: the session `proof` names with its use, or the
 * probe that tells another key's proof apart; and of its subject, the project's three facts. No lock, no write.
 */
export async function readAdministrationCaller(db: Executor, proof: SessionProof, projectId: string): Promise<AdministrationCaller> {
    const { session, columns } = administrationCallerParts(db, proof, projectId);
    let row;
    try {
        [row] = await db.select(columns).from(sql`(SELECT 1) AS presented`).leftJoin(session, sql`true`);
    } catch (error) {
        throw administrationReadFailure(error);
    }
    return administrationCallerOf(row);
}

/**
 * The administrator a write is made by, as a statement the write's CTE selects from: the subject of the session `proof` names, live at its
 * instant, bound to its key and minted for the administrator's use, while that subject administers the live project `projectId` -- a value,
 * or a column of the statement that carries it. No row, and the write that selects from it writes nothing.
 */
export function administratorOf(db: Executor, proof: SessionProof, projectId: string | SQLWrapper) {
    const caller = liveSessionOfUse(db, proof, 'admin').as('admin_caller');
    return db.select({ subject: caller.subject, sessionId: caller.sessionId }).from(caller)
        .where(exists(administersLiveProject(db, typeof projectId === 'string' ? sql`${projectId}` : projectId, sql`${caller.subject}`)));
}

/** Who an act the account service told is audited as -- a project's deletion, its other owner, the end of what one who left held --: no person asked it here. */
export const ACCOUNTS_ACTOR = Object.freeze({ kind: 'system', id: 'accounts' } as const);

/** A write's instant, the caller's, never the server's now(). */
export const instant = (at: number): SQL => sql`${new Date(at).toISOString()}::pg_catalog.timestamptz`;

/** The caller's session on its row's last version, the one predicate read again, in its turn: a statement's, after the caller's lock (`turn`). */
const sessionAgain = (db: Executor, proof: SessionProof) => db.select({ one: sql`1` }).from(authenticationSessions)
    .where(and(live(proof), eq(authenticationSessions.sessionId, sql`t.session_id`))).for('no key update');

/**
 * The caller of a write, `admin`, behind their own lock, shared, which only one who may on the statement's snapshot takes (`turn`): their session
 * and their grant read again on their rows' last versions, so that the end of either commits before the write, which writes nothing, or after it.
 * The grants' rows are locked in their subjects' order, the added person's before the caller's where it comes first (`ahead`): no two adds wait on each other.
 */
export const callerAgain = (db: Executor, proof: SessionProof, projectId: string, person: string | null = null): SQL => sql`turn AS MATERIALIZED (
    SELECT a.subject, a.session_id, ${subjectLock(sql.raw('a.subject'), 'mint')} AS taken FROM (${administratorOf(db, proof, projectId)}) a
),
live AS MATERIALIZED (SELECT t.subject, EXISTS (${sessionAgain(db, proof)}) AS session_live FROM turn t),
ahead AS MATERIALIZED (
    SELECT g.subject FROM core.project_admins g JOIN live t ON g.subject < t.subject
    WHERE g.project_id = ${projectId} AND g.subject = ${person}::pg_catalog.text AND g.revoked_at IS NOT NULL FOR NO KEY UPDATE OF g
),
again AS MATERIALIZED (
    SELECT t.subject, t.session_live,
        EXISTS (SELECT 1 FROM core.projects p WHERE p.project_id = ${projectId} AND p.owner_id = t.subject)
            OR EXISTS (SELECT 1 FROM core.project_admins g WHERE g.project_id = ${projectId} AND g.subject = t.subject AND g.revoked_at IS NULL FOR SHARE) AS administers
    FROM live t, (SELECT pg_catalog.count(*) FROM ahead) a
),
admin AS (SELECT a.subject FROM again a WHERE a.session_live AND a.administers)`;

/** callerAgain's row beside CALLER_COLUMNS: the session and the grant as they were read again, NULL where the caller took no lock. */
export const AGAIN_COLUMNS: SQL = sql.raw('(SELECT session_live FROM again) AS "sessionAgain", (SELECT administers FROM again) AS "administersAgain"');
export type WriteCallerRow = AdministrationCallerRow & { readonly sessionAgain: boolean | null; readonly administersAgain: boolean | null };

/** A write's caller: as its snapshot read them, or, behind their lock, as they were read again. */
export function writeCallerOf(row: WriteCallerRow | undefined): AdministrationCaller {
    if (row === undefined || row.sessionAgain === null) return administrationCallerOf(row);
    return administrationCallerOf({ ...row, sessionId: row.sessionAgain ? row.sessionId : null, administers: row.administersAgain });
}
