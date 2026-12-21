// The discovery of the workspaces, GET /v1/projects, in Postgres. Data access only: the route reads it (http/discoveryRoute.ts).
//
// ONE STATEMENT: the session the proof names, live at its instant and bound to its key, and of its subject a page of the projects it may
// see -- those it owns, those it holds a live grant in, those of a live Space it is a member of, each read by the subject's index; a
// tombstoned project to none --, in their id's order past the cursor, LIMIT n + 1, so that the one past the page says whether there is a
// next. Who administers each is rebuilt, never stored: the owner, and the first holders of a live grant (ADMINISTRATORS_SHOWN), one
// sub-SELECT a row of the page. No session that holds: a row of its own with no project, so that the route answers 401 for it and an empty
// page for a subject who sees nothing. No lock and no write.

import { and, eq, exists, gt, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { clusterMembers, clusters, projectAdmins, projects } from '../schema/index.ts';
import type { SessionProof } from '../session/ports.ts';
import { errorChain } from './postgresError.ts';
import { liveSession, underAnotherKey } from './sessionPredicate.ts';
import { type MaskingProfile } from '../../../../packages/masker-wire/src/index.ts';
import { profileOf } from './maskingProfile.ts';

/** The discovery's read failed, reduced to a code: the first a cause under the failure carries, else none. */
export class DiscoveryReadFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the discovery's read failed${code === null ? '' : `: ${code}`}`);
        this.name = 'DiscoveryReadFailure';
        this.code = code;
    }
}

/** The most live grants a project's answer names, the first by their subject: a project may hold any number, whom a page's reader does not choose; people.ts pages through them all. */
const ADMINISTRATORS_SHOWN = 20;

/** The subjects of the live grants a project's answer names, of the project of the statement that carries it: the discovery's, and a creation's asked again. */
export function grantsShown(db: Executor) {
    const shown = db.select({ subject: projectAdmins.subject }).from(projectAdmins).where(and(eq(projectAdmins.projectId, projects.projectId), isNull(projectAdmins.revokedAt)))
        .orderBy(projectAdmins.subject).limit(ADMINISTRATORS_SHOWN).as('shown');
    return db.select({ subjects: sql<string[]>`coalesce(pg_catalog.array_agg(${shown.subject} ORDER BY ${shown.subject}), '{}')` }).from(shown);
}

/** A project as the discovery lists it, for its caller. */
export type DiscoveredProject = {
    readonly projectId: string;
    readonly name: string;
    readonly status: string;
    readonly ownerId: string;
    readonly createdAt: Date;
    /** Its records' switch (core.projects.record_extraction). */
    readonly recordExtraction: boolean;
    /** Its masking profile (core.projects.masking_off, masking_version). */
    readonly masking: MaskingProfile;
    readonly role: 'owner' | 'admin' | 'member';
    /** The owner, then the holders of a live grant by their subject, each once, of the first ADMINISTRATORS_SHOWN grants. */
    readonly administeredBy: readonly string[];
};

export type Discovery =
    | { readonly session: null; readonly reason: 'no_live_session' | 'client_proof_invalid' }
    | { readonly session: { readonly subject: string }; readonly projects: readonly DiscoveredProject[]; readonly more: boolean };

/**
 * The ids of the projects `subject` holds something in, a union a statement carries: those it owns, live; those it holds a live grant in;
 * those of a live Space it is a member of. The rule a project is seen by: the discovery lists them, each project live, and an account one of
 * them gives a right keeps its logout epoch (authenticationSessions.ts, holdsRight). `subject` is a column of the statement, or its parameter.
 */
export function projectsHeldBy(db: Executor, subject: SQLWrapper): SQL {
    const owned = db.select({ projectId: projects.projectId }).from(projects).where(and(eq(projects.ownerId, subject), isNull(projects.deletedAt)));
    const granted = db.select({ projectId: projectAdmins.projectId }).from(projectAdmins).where(and(eq(projectAdmins.subject, subject), isNull(projectAdmins.revokedAt)));
    const membered = db.select({ projectId: clusterMembers.projectId }).from(clusterMembers)
        .innerJoin(clusters, and(eq(clusters.projectId, clusterMembers.projectId), eq(clusters.clusterId, clusterMembers.clusterId), isNull(clusters.deletedAt)))
        .where(and(eq(clusterMembers.subject, subject), isNull(clusterMembers.deletedAt)));
    return sql`${owned} UNION ${granted} UNION ${membered}`;
}

/**
 * The projects the session `proof` names may see, past `after` in their id's order, `limit` at most, in one statement; and whether there
 * are more. No live session: why, for the outcome.
 */
export async function discoverProjects(db: Executor, proof: SessionProof, page: { readonly after: string | null; readonly limit: number }): Promise<Discovery> {
    if (!Number.isSafeInteger(page.limit) || page.limit < 1) throw new RangeError('a page holds one project at least');
    const session = liveSession(db, proof).as('live_session');
    const subject = sql`${session.subject}`;
    const grantHeld = db.select({ one: sql`1` }).from(projectAdmins)
        .where(and(eq(projectAdmins.projectId, projects.projectId), eq(projectAdmins.subject, subject), isNull(projectAdmins.revokedAt)));
    const visible = db.select({
        projectId: projects.projectId,
        name: projects.projectName,
        status: projects.status,
        ownerId: projects.ownerId,
        createdAt: projects.createdAt,
        recordExtraction: projects.recordExtraction,
        maskingVersion: projects.maskingVersion,
        maskingOff: projects.maskingOff,
        administers: sql<boolean>`${exists(grantHeld)}`.as('administers'),
        grants: sql<string[]>`(${grantsShown(db)})`.as('grants'),
    }).from(projects)
        .where(and(
            sql`${projects.projectId} IN (${projectsHeldBy(db, subject)})`,
            isNull(projects.deletedAt),
            page.after === null ? undefined : gt(projects.projectId, page.after),
        ))
        .orderBy(projects.projectId)
        .limit(page.limit + 1)
        .as('visible');
    let rows;
    try {
        rows = await db.select({
            subject: session.subject,
            anotherKey: underAnotherKey(db, proof, sql`${session.subject} IS NULL`),
            projectId: visible.projectId,
            name: visible.name,
            status: visible.status,
            ownerId: visible.ownerId,
            createdAt: visible.createdAt,
            recordExtraction: visible.recordExtraction,
            maskingVersion: visible.maskingVersion,
            maskingOff: visible.maskingOff,
            administers: visible.administers,
            grants: visible.grants,
        }).from(sql`(SELECT 1) AS presented`)
            .leftJoin(session, sql`true`)
            .leftJoinLateral(visible, sql`true`)
            .orderBy(visible.projectId);
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new DiscoveryReadFailure(e.code);
        }
        throw new DiscoveryReadFailure(null);
    }
    const first = rows[0];
    if (first === undefined || first.subject === null) return { session: null, reason: first?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session' };
    const caller = first.subject;
    const found: DiscoveredProject[] = [];
    for (const row of rows) {
        if (row.projectId === null || row.name === null || row.status === null || row.ownerId === null || row.createdAt === null || row.recordExtraction === null) continue;
        found.push(Object.freeze({
            projectId: row.projectId, name: row.name, status: row.status, ownerId: row.ownerId, createdAt: row.createdAt, recordExtraction: row.recordExtraction,
            masking: profileOf(row.maskingVersion === null ? null : [row.maskingVersion, row.maskingOff]),
            role: row.ownerId === caller ? 'owner' : row.administers === true ? 'admin' : 'member',
            administeredBy: Object.freeze([row.ownerId, ...(row.grants ?? []).filter((granted) => granted !== row.ownerId)]),
        }));
    }
    return { session: { subject: caller }, projects: Object.freeze(found.slice(0, page.limit)), more: found.length > page.limit };
}
