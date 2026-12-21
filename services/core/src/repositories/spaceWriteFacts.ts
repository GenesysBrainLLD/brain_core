// The facts a Space write is decided on, read from Postgres in ONE statement: data access only, the decision being
// packages/kernel-authorization's decideSpaceWrite. Every fact is a positive one -- a live project, a grant, a Space, a membership --,
// for a row that does not exist cannot be locked: read again under FOR SHARE in the commit's transaction, the read makes a removal, a
// revocation, a rekey or a tombstone wait for the write instead of slipping in between, and a grant or a membership given while it waits
// reads as the read found it when it started, the write refused for good (memberRemoval.test.ts). The locks are taken in the order
// project, grant, Space, membership, which a writer that changes more than one of these rows must take too, or it deadlocks with a
// write; the project is locked in a subquery of the FROM, which the planner keeps as a node of its own: the statement's FOR SHARE is taken
// above the select list, whose sub-SELECTs would otherwise lock first. A key's facts, its commit's, hold no subject's, for a key acts in
// nobody's name. The lessons, the plan that keeps the order among them and the two round trips a read costs: spaceWriteFacts.test.ts.

import { and, asc, eq, exists, isNull, sql, type AnyColumn, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { ApiKeyCaller, KeyOperation, SpaceWriteFacts } from '../../../../packages/kernel-authorization/src/index.ts';
import { holdsUnstorableCharacter } from '../ingest/contract.ts';
import type { KeyAtCommit, SpaceScope, SpaceWriteFactsOfKeys } from '../ingest/ports.ts';
import { apiKeys, apps, authenticationBarriers, clusterMembers, clusters, projectAdmins, projects } from '../schema/index.ts';
import { appLive, holdsAtCommit, keyNotRevoked } from './apiKeys.ts';
import { anyOf } from './listParameter.ts';
import { errorChain } from './postgresError.ts';

/**
 * The write facts could not be read, reduced to a code: the first a cause under the failure carries, the driver's for a
 * connection or Postgres' SQLSTATE, else none. Never the driver's error: Drizzle's message carries the statement and
 * every parameter -- the subject, the project, the Space --, and so would any log line that printed it.
 */
export class SpaceWriteFactsFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`the write facts could not be read${code === null ? '' : `: ${code}`}`);
        this.name = 'SpaceWriteFactsFailure';
        this.code = code;
    }
}

/** The statement's rows, or its failure as a SpaceWriteFactsFailure. */
export async function rowsOrFailure<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        let code: string | null = null;
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') {
                code = e.code;
                break;
            }
        }
        throw new SpaceWriteFactsFailure(code);
    }
}

/** A project's id, a Space's or a subject, as the statement may compare it: one no row can hold compares as none, which equals nothing. */
export function comparable(text: string): string | null {
    return holdsUnstorableCharacter(text) ? null : text;
}

/** The facts where there is no live project: nothing past it is read. */
export const NO_PROJECT: SpaceWriteFacts = Object.freeze({ project: null, cluster: null, subjectIsClusterMember: false });

/**
 * The parts both statements are built from, one copy of each predicate: the live project as a subquery of the FROM; the grant, the Space
 * (its state and its epoch) and the membership of the subject `subject` stands for, each a sub-SELECT correlated to the project, each with
 * its own FOR SHARE under `lock`. The subject a parameter or the session's column; a null subject, project or Space id equals nothing.
 */
export function factParts(db: Executor, projectId: string | null, spaceId: string | null, subject: string | null | SQLWrapper, lock: boolean) {
    const project = db.select({
        projectId: projects.projectId, status: projects.status, state: projects.state, ownerId: projects.ownerId,
        incarnationId: projects.incarnationId, maskingVersion: projects.maskingVersion, maskingOff: projects.maskingOff,
    }).from(projects).where(and(eq(projects.projectId, sql`${projectId}`), isNull(projects.deletedAt)));
    const live = lock ? project.for('share').as('project') : project.as('project');
    const grant = db.select({ one: sql`1` }).from(projectAdmins)
        .where(and(eq(projectAdmins.projectId, live.projectId), eq(projectAdmins.subject, sql`${subject}`), isNull(projectAdmins.revokedAt)));
    const ofTheSpace = and(eq(clusters.projectId, live.projectId), eq(clusters.clusterId, sql`${spaceId}`), isNull(clusters.deletedAt));
    const spaceState = db.select({ state: clusters.state }).from(clusters).where(ofTheSpace);
    const spaceEpoch = db.select({ currentEpoch: clusters.currentEpoch }).from(clusters).where(ofTheSpace);
    const membership = db.select({ one: sql`1` }).from(clusterMembers)
        .where(and(eq(clusterMembers.projectId, live.projectId), eq(clusterMembers.clusterId, sql`${spaceId}`),
            eq(clusterMembers.subject, sql`${subject}`), isNull(clusterMembers.deletedAt)));
    return {
        live,
        grant: lock ? grant.for('share') : grant,
        spaceState: lock ? spaceState.for('share') : spaceState,
        spaceEpoch: lock ? spaceEpoch.for('share') : spaceEpoch,
        membership: lock ? membership.for('share') : membership,
    };
}

/** A row of the facts' columns, a live project's. */
type FactRow = {
    readonly status: string; readonly state: string; readonly subjectIsOwner: boolean; readonly subjectIsAdministrator: boolean;
    readonly spaceState: string | null; readonly currentEpoch: number | null; readonly subjectIsMember: boolean;
};

/** The facts a live project's row holds. */
export function factsOf(row: FactRow): SpaceWriteFacts {
    return {
        project: { status: row.status, state: row.state, subjectIsOwner: row.subjectIsOwner, subjectIsAdministrator: row.subjectIsAdministrator },
        cluster: row.spaceState === null || row.currentEpoch === null ? null : { state: row.spaceState, currentEpoch: row.currentEpoch },
        subjectIsClusterMember: row.subjectIsMember,
    };
}

/**
 * The facts of `subject` in the Space `scope` names, in one statement: plainly, or with `lock` under FOR SHARE, the
 * project's row, the grant's, the Space's and one membership's locked in that order until the transaction ends.
 */
export async function readSpaceWriteFacts(
    db: Executor, scope: SpaceScope, subject: string, lock: boolean,
): Promise<SpaceWriteFacts> {
    if (holdsUnstorableCharacter(scope.projectId)) return NO_PROJECT;
    const compared = comparable(subject);
    const { live, grant, spaceState, spaceEpoch, membership } = factParts(db, scope.projectId, comparable(scope.clusterId), compared, lock);
    // The select list's order is the order of the locks: the grant, the Space, the membership.
    const [row] = await rowsOrFailure(db.select({
        status: live.status,
        state: live.state,
        subjectIsOwner: sql<boolean>`coalesce(${live.ownerId} = ${compared}, false)`,
        subjectIsAdministrator: sql<boolean>`${exists(grant)}`,
        spaceState: sql<string | null>`${spaceState}`,
        currentEpoch: sql<number | null>`${spaceEpoch}`,
        subjectIsMember: sql<boolean>`${exists(membership)}`,
    }).from(live));
    return row === undefined ? NO_PROJECT : factsOf(row);
}

/** An instant of a row in epoch microseconds: a whole number, as Postgres keeps it (keyOpenAt). */
const micros = (at: AnyColumn) => sql<number>`(EXTRACT(EPOCH FROM ${at}) * 1000000)::pg_catalog.int8`;

/** A key's row as the commit's statement locked it, its creation and its end in epoch microseconds. */
type LockedKey = {
    readonly keyId: string; readonly heldBy: string; readonly projectId: string; readonly appId: string;
    readonly spaceIds: readonly string[]; readonly operations: readonly string[]; readonly madeAtMicros: number; readonly endsAtMicros: number;
};

/**
 * The commit's facts for the pages of `keyIds`, one statement whatever their number: its locks, FOR SHARE until the transaction ends,
 * taken project, holders' grants by subject, Space, apps, keys by id -- the order every killer of keys takes them in (delegation.ts,
 * apps.ts) --, and each key decided at the instant `clock` gives once the statement has returned (holdsAtCommit).
 */
export async function readSpaceWriteFactsOfKeys(db: Executor, scope: SpaceScope, keyIds: readonly string[], clock: () => number): Promise<SpaceWriteFactsOfKeys> {
    const asked = [...new Set(keyIds)].sort();
    const dead = () => new Map<string, KeyAtCommit>(asked.map((keyId) => [keyId, { holds: false }]));
    if (holdsUnstorableCharacter(scope.projectId)) return { facts: NO_PROJECT, keys: dead() };
    const ofTheKeys = anyOf(apiKeys.keyId, asked);
    // The holders and the apps read off the keys' rows with no lock: a key never changes hands, nor app.
    const holders = db.select({ heldBy: apiKeys.heldBy }).from(apiKeys).where(ofTheKeys);
    const keyApps = db.select({ projectId: apiKeys.projectId, appId: apiKeys.appId }).from(apiKeys).where(ofTheKeys);
    const { live, spaceState, spaceEpoch } = factParts(db, scope.projectId, comparable(scope.clusterId), null, true);
    // An aggregate takes no locking clause: each lock is its subquery's, below it, its rows locked in its ORDER BY's order.
    const grants = db.select({ subject: projectAdmins.subject, grantedAtMicros: micros(projectAdmins.grantedAt).as('granted_at_micros') }).from(projectAdmins)
        .where(and(eq(projectAdmins.projectId, live.projectId), sql`${projectAdmins.subject} IN (${holders})`, isNull(projectAdmins.revokedAt)))
        .orderBy(asc(projectAdmins.subject)).for('share').as('grants');
    const liveApps = db.select({ projectId: apps.projectId, appId: apps.appId }).from(apps)
        .where(and(sql`(${apps.projectId}, ${apps.appId}) IN (${keyApps})`, appLive()))
        .orderBy(asc(apps.projectId), asc(apps.appId)).for('share').as('live_apps');
    const liveKeys = db.select({
        keyId: apiKeys.keyId, heldBy: apiKeys.heldBy, projectId: apiKeys.projectId, appId: apiKeys.appId, spaceIds: apiKeys.spaceIds, operations: apiKeys.operations,
        madeAtMicros: micros(apiKeys.createdAt).as('made_at_micros'), endsAtMicros: micros(apiKeys.expiresAt).as('ends_at_micros'),
    }).from(apiKeys).where(and(ofTheKeys, keyNotRevoked())).orderBy(asc(apiKeys.keyId)).for('share').as('live_keys');
    const administrators = db.select({ grants: sql`pg_catalog.json_agg(pg_catalog.json_build_array(${grants.subject}, ${grants.grantedAtMicros}))` }).from(grants);
    const barred = db.select({ subjects: sql`pg_catalog.json_agg(${authenticationBarriers.subject})` }).from(authenticationBarriers)
        .where(sql`${authenticationBarriers.subject} IN (${holders})`);
    const appsLive = db.select({ apps: sql`pg_catalog.json_agg(pg_catalog.json_build_array(${liveApps.projectId}, ${liveApps.appId}))` }).from(liveApps);
    const keysLive = db.select({
        keys: sql`pg_catalog.json_agg(pg_catalog.json_build_object('keyId', ${liveKeys.keyId}, 'heldBy', ${liveKeys.heldBy}, 'projectId', ${liveKeys.projectId},
            'appId', ${liveKeys.appId}, 'spaceIds', ${liveKeys.spaceIds}, 'operations', ${liveKeys.operations}, 'madeAtMicros', ${liveKeys.madeAtMicros}, 'endsAtMicros', ${liveKeys.endsAtMicros}) ORDER BY ${liveKeys.keyId})`,
    }).from(liveKeys);
    // The select list's order is the order of the locks after the project's: the grants, the Space, the apps, the keys, last.
    const [row] = await rowsOrFailure(db.select({
        status: live.status,
        state: live.state,
        ownerId: live.ownerId,
        administrators: sql<Array<[string, number]> | null>`(${administrators})`,
        spaceState: sql<string | null>`${spaceState}`,
        currentEpoch: sql<number | null>`${spaceEpoch}`,
        barred: sql<string[] | null>`(${barred})`,
        apps: sql<Array<[string, string]> | null>`(${appsLive})`,
        keys: sql<LockedKey[] | null>`(${keysLive})`,
    }).from(live));
    if (row === undefined) return { facts: NO_PROJECT, keys: dead() };
    const facts = factsOf({
        status: row.status, state: row.state, subjectIsOwner: false, subjectIsAdministrator: false,
        spaceState: row.spaceState, currentEpoch: row.currentEpoch, subjectIsMember: false,
    });
    // The instant the keys are decided at: read now, their rows locked, so that a wait of the statement on any of them came before it.
    const at = clock();
    const granted = new Map(row.administrators ?? []);
    const bars = new Set(row.barred ?? []);
    const liveAppIds = new Set((row.apps ?? []).map(([projectId, appId]) => `${projectId}\u0000${appId}`));
    const keys = dead();
    for (const key of row.keys ?? []) {
        const holds = holdsAtCommit({
            key, holderIsOwner: key.heldBy === row.ownerId, holderGrantedAtMicros: granted.get(key.heldBy) ?? null,
            holderBarred: bars.has(key.heldBy), appLive: liveAppIds.has(`${key.projectId}\u0000${key.appId}`),
        }, at);
        if (!holds) continue;
        // The write gate's caller: its write cone, the commit reading none.
        const caller: ApiKeyCaller = Object.freeze({
            kind: 'api_key', projectId: key.projectId, spaceIds: Object.freeze([...key.spaceIds]), readSpaceIds: Object.freeze([]),
            operations: Object.freeze([...key.operations]) as readonly KeyOperation[],
        });
        keys.set(key.keyId, { holds: true, caller, endsAtMicros: key.endsAtMicros });
    }
    return { facts, keys };
}
