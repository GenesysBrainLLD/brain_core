// The people of a project, in Postgres: who administers it -- its owner, and the holders of a live grant (core.project_admins) --, and the
// members of each of its Spaces (core.cluster_members), a person named by the subject the identity provider gives. Each list, each add and
// a member's removal is one statement, two round trips, its caller's read carried beside it (administration.ts, administrationCallerCte): a
// write is conditioned on the administrator's session, behind its caller's own lock (callerAgain), and its audit line is chained to the row
// it wrote, so that one that writes nothing audits nothing. The end of a grant is a killer's, behind its subject's exclusive lock
// (session/ports.ts, endGrant). A person need not have signed in: their account is written with the add. An add that finds the person there
// writes nothing and answers the row; one that waited on another add of the person, whose row its snapshot does not see, reads it in a
// statement of its own. The instant is the caller's, never the server's now(); a failure is reduced to its code, since the driver's error
// carries every parameter.

import { sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { AdministrationAuditAction } from '../schema/index.ts';
import type { AccountFollow, AccountFollowed, GrantEnded, KillAsked, SessionProof } from '../session/ports.ts';
import {
    ACCOUNTS_ACTOR, administrationCallerCte, administrationCallerOf, administratorOf, AGAIN_COLUMNS, CALLER_COLUMNS, callerAgain, instant, writeCallerOf,
    type AdministrationCaller, type AdministrationCallerRow, type WriteCallerRow,
} from './administration.ts';
import { errorChain } from './postgresError.ts';

/** A statement of a project's people failed, reduced to a code: the first a cause under the failure carries, else none. */
export class PeopleStoreFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a statement of a project's people failed${code === null ? '' : `: ${code}`}`);
        this.name = 'PeopleStoreFailure';
        this.code = code;
    }
}

/** The statement's rows, or its failure as a PeopleStoreFailure, its parameters left behind. */
async function rowsOf<T>(db: Executor, statement: SQL): Promise<T[]> {
    try {
        return await db.execute(statement) as unknown as T[];
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new PeopleStoreFailure(e.code);
        }
        throw new PeopleStoreFailure(null);
    }
}

/** Who administers a project: its owner, whom no one granted it; or the holder of a live grant, with who gave the grant in force and when. */
export type Administrator = { readonly subject: string; readonly role: 'owner' | 'admin'; readonly grantedBy: string | null; readonly grantedAt: Date | null };

/** A member of a Space, with who added the person, by the add in force, and when. */
export type Member = { readonly subject: string; readonly addedBy: string; readonly addedAt: Date };

type GrantJson = { readonly subject: string; readonly grantedBy: string; readonly grantedAt: string };
type MemberJson = { readonly subject: string; readonly addedBy: string; readonly addedAt: string };

const GRANT_JSON = sql.raw("pg_catalog.json_build_object('subject', g.subject, 'grantedBy', g.granted_by, 'grantedAt', g.granted_at)");
const MEMBER_JSON = sql.raw("pg_catalog.json_build_object('subject', m.subject, 'addedBy', m.added_by, 'addedAt', m.added_at)");

const ownerOf = (subject: string): Administrator => Object.freeze({ subject, role: 'owner' as const, grantedBy: null, grantedAt: null });
const grantOf = (json: GrantJson): Administrator => Object.freeze({ subject: json.subject, role: 'admin' as const, grantedBy: json.grantedBy, grantedAt: new Date(json.grantedAt) });
const memberOf = (json: MemberJson): Member => Object.freeze({ subject: json.subject, addedBy: json.addedBy, addedAt: new Date(json.addedAt) });

/**
 * The audit line of an act on a person, chained to the rows `from` holds: of whom `by` names, a person unless `kind` says the system, on the
 * row `collection` and `path` name. Its CTE is `name`.
 */
function auditOf(action: AdministrationAuditAction, collection: 'project_admins' | 'cluster_members' | 'projects', from: string, by: string, path: string,
    { kind = 'subject', name = 'audit' }: { readonly kind?: 'subject' | 'system'; readonly name?: string } = {}): SQL {
    return sql.raw(`${name} AS (
    INSERT INTO core.audit_logs (project_id, actor_kind, actor_id, action, target_collection, target_doc_path)
    SELECT w.project_id, '${kind}', ${by}, '${action}', '${collection}', '${collection}:' || ${path} FROM ${from} w
    RETURNING id
)`);
}

/**
 * An entry's position in a list, which a page's cursor names: the SHA-256 of its subject, in lowercase hex, so that no request's target
 * holds a person's subject. A row's position outlives its tombstone: a page after a person removed since starts where it did.
 */
export const POSITION = /^[a-f0-9]{64}$/;
const positionOf = (subject: string): SQL => sql.raw(`pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(${subject}, 'UTF8')), 'hex')`);
const isAt = (subject: string, position: string | null): SQL => sql`pg_catalog.sha256(pg_catalog.convert_to(${sql.raw(subject)}, 'UTF8')) = pg_catalog.decode(${position}::pg_catalog.text, 'hex')`;

/** A page of a list: its caller, its entries and the position of the last; `known` false where the position asked from is none of the list's. */
export type PeoplePage<T> = { readonly caller: AdministrationCaller; readonly known: boolean; readonly entries: readonly T[]; readonly last: string | null; readonly more: boolean };

function pageOf<J extends { readonly position: string }, T>(row: (AdministrationCallerRow & { readonly known: boolean; readonly page: readonly J[] | null }) | undefined, limit: number, entryOf: (json: J) => T): PeoplePage<T> {
    const read = row?.page ?? [];
    const shown = read.slice(0, limit);
    return { caller: administrationCallerOf(row), known: row?.known === true, entries: shown.map(entryOf), last: shown.at(-1)?.position ?? null, more: read.length > limit };
}

/**
 * Who administers `projectId`, `limit` at most past the position `after`: the owner, then each live grant by its subject, the owner's own
 * aside; read with the caller in one statement, and nothing for one that does not administer it.
 */
export async function listAdministrators(db: Executor, proof: SessionProof, projectId: string, after: string | null, limit: number): Promise<PeoplePage<Administrator>> {
    const [row] = await rowsOf<AdministrationCallerRow & { known: boolean; page: Array<GrantJson & { owner: boolean; position: string }> | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
people AS (
    SELECT true AS owner, p.owner_id AS subject, NULL::pg_catalog.text AS granted_by, NULL::pg_catalog.timestamptz AS granted_at, true AS live
    FROM core.projects p, caller WHERE p.project_id = ${projectId} AND caller.administers
    UNION ALL
    SELECT false, a.subject, a.granted_by, a.granted_at, a.revoked_at IS NULL
    FROM core.project_admins a JOIN core.projects p ON p.project_id = a.project_id, caller
    WHERE a.project_id = ${projectId} AND a.subject <> p.owner_id AND caller.administers
),
start AS (SELECT s.owner, s.subject FROM people s WHERE ${isAt('s.subject', after)})
SELECT ${CALLER_COLUMNS}, (${after}::pg_catalog.text IS NULL OR EXISTS (SELECT 1 FROM start)) AS "known",
    (SELECT pg_catalog.json_agg(pg_catalog.json_build_object('owner', g.owner, 'subject', g.subject, 'grantedBy', g.granted_by, 'grantedAt', g.granted_at,
        'position', ${positionOf('g.subject')}) ORDER BY g.owner DESC, g.subject) FROM (
        SELECT * FROM people e WHERE e.live AND (${after}::pg_catalog.text IS NULL OR EXISTS (SELECT 1 FROM start s WHERE NOT e.owner AND (s.owner OR e.subject > s.subject)))
        ORDER BY e.owner DESC, e.subject LIMIT ${limit + 1}
    ) g) AS "page"
FROM caller`);
    return pageOf(row, limit, (json) => (json.owner ? ownerOf(json.subject) : grantOf(json)));
}

/** What an add of an administrator came to: its caller, and the person's entry -- the owner's, the grant given or the one that is there --, or none where its snapshot holds none. */
export type AdministratorAdded = { readonly caller: AdministrationCaller; readonly administrator: Administrator | null };

/**
 * Grants `projectId`'s administration to `subject` at `at`, for the administrator the session `proof` names: the account, the grant -- or the
 * one a removal ended, given again from the instant it ended at, read off its row's last version -- and its audit line. Nothing for the owner,
 * who administers it always, nor where its snapshot holds a grant in force, whose row it leaves unlocked: another write may be reading it.
 */
export async function addAdministrator(db: Executor, proof: SessionProof, projectId: string, subject: string, at: number): Promise<AdministratorAdded> {
    const [row] = await rowsOf<WriteCallerRow & { owner: boolean | null; given: GrantJson | null; held: GrantJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId, subject)},
project AS (SELECT p.project_id, p.owner_id FROM core.projects p, admin WHERE p.project_id = ${projectId}),
account AS (
    INSERT INTO core.users (subject) SELECT ${subject} FROM project ON CONFLICT (subject) DO NOTHING
),
again_given AS (
    UPDATE core.project_admins g SET granted_by = admin.subject, granted_at = greatest(${instant(at)}, g.revoked_at), revoked_at = NULL, revoked_by = NULL
    FROM project p, admin WHERE g.project_id = p.project_id AND g.subject = ${subject} AND g.revoked_at IS NOT NULL AND p.owner_id <> ${subject}
    RETURNING g.project_id, g.subject, g.granted_by, g.granted_at
),
first_given AS (
    INSERT INTO core.project_admins AS g (project_id, subject, granted_by, granted_at)
    SELECT p.project_id, ${subject}, admin.subject, ${instant(at)} FROM project p, admin WHERE p.owner_id <> ${subject}
    ON CONFLICT (project_id, subject) DO NOTHING
    RETURNING g.project_id, g.subject, g.granted_by, g.granted_at
),
given AS (SELECT * FROM again_given UNION ALL SELECT * FROM first_given),
${auditOf('administrator_added', 'project_admins', 'given', 'w.granted_by', 'w.subject')}
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, (SELECT p.owner_id = ${subject} FROM project p) AS "owner",
    (SELECT ${GRANT_JSON} FROM given g) AS "given",
    (SELECT ${GRANT_JSON} FROM core.project_admins g, project p WHERE g.project_id = p.project_id AND g.subject = ${subject} AND g.revoked_at IS NULL) AS "held"
FROM caller`);
    const grant = row?.given ?? row?.held ?? null;
    return { caller: writeCallerOf(row), administrator: row?.owner === true ? ownerOf(subject) : grant === null ? null : grantOf(grant) };
}

/**
 * The grant of `subject` in `projectId`, in force or ended since, read with the caller in one statement: what an add that waited on
 * another add of the person found there, outside the snapshot that did not see it.
 */
export async function readGrant(db: Executor, proof: SessionProof, projectId: string, subject: string): Promise<AdministratorAdded> {
    const [row] = await rowsOf<AdministrationCallerRow & { held: GrantJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)}
SELECT ${CALLER_COLUMNS}, (SELECT ${GRANT_JSON} FROM core.project_admins g WHERE g.project_id = ${projectId} AND g.subject = ${subject} AND caller.administers) AS "held"
FROM caller`);
    return { caller: administrationCallerOf(row), administrator: row?.held == null ? null : grantOf(row.held) };
}

/**
 * Ends the grant of `subject`, whose exclusive lock the transaction holds: the caller read again, the tombstone from it -- never the owner's, who
 * administers by no grant --, and its audit line, in one snapshot. From the commit no key they hold in the project holds (apiKeys.ts,
 * administersLiveProject), and none is revoked; nor does one with the grant given again: it ends past each, all made behind the lock.
 */
export async function endGrantStatement(tx: Executor, subject: string, end: KillAsked): Promise<GrantEnded> {
    const [row] = await rowsOf<AdministrationCallerRow & { callerOk: number; owner: boolean; ended: number }>(tx, sql`WITH ${administrationCallerCte(tx, end.proof, end.projectId)},
eligible AS (${administratorOf(tx, end.proof, end.projectId)}),
project AS (SELECT p.project_id, p.owner_id FROM core.projects p WHERE p.project_id = ${end.projectId}),
ended AS (
    UPDATE core.project_admins g SET revoked_at = greatest(${instant(end.at)}, g.granted_at, (SELECT pg_catalog.max(k.created_at) + interval '1 microsecond'
        FROM core.api_keys k WHERE k.project_id = ${end.projectId} AND k.held_by = ${subject})), revoked_by = e.subject
    FROM eligible e, project p
    WHERE g.project_id = p.project_id AND g.subject = ${subject} AND g.revoked_at IS NULL AND p.owner_id <> ${subject}
    RETURNING g.project_id, g.subject, g.revoked_by
),
${auditOf('administrator_removed', 'project_admins', 'ended', 'w.revoked_by', 'w.subject')}
SELECT ${CALLER_COLUMNS}, (SELECT pg_catalog.count(*) FROM eligible)::pg_catalog.int4 AS "callerOk",
    EXISTS (SELECT 1 FROM project p WHERE p.owner_id = ${subject}) AS "owner", (SELECT pg_catalog.count(*) FROM ended)::pg_catalog.int4 AS "ended"
FROM caller`);
    return { callerOk: (row?.callerOk ?? 0) > 0, caller: administrationCallerOf(row), owner: row?.owner === true, ended: (row?.ended ?? 0) > 0 };
}

/**
 * What the account service says of `subject` in a live project, whose exclusive lock the transaction holds (session/ports.ts, followAccount):
 * the port's lease read again and held, the project's row locked, then in one snapshot the owner it names in the subject's place, their account
 * written where they never signed in; and, of one who left the account, the grant and the memberships in live Spaces given up to that instant,
 * read to its millisecond; an audit line each, the account service's. Twice the same changes nothing: each part is the row's state, never an event.
 */
export async function followAccountStatement(tx: Executor, subject: string, { leaseId, project, incarnation, owner, leftAt, at }: AccountFollow): Promise<AccountFollowed | null> {
    const past = leftAt === null ? sql`NULL::pg_catalog.timestamptz` : instant(leftAt + 1);
    const [row] = await rowsOf<{ held: boolean; owner: boolean; grant: boolean; memberships: number }>(tx, sql`WITH held AS (
    SELECT a.port_id FROM core.account_port a WHERE a.lease_id = ${leaseId}::pg_catalog.uuid FOR SHARE
),
project AS (
    SELECT p.project_id, p.owner_id FROM core.projects p, held
    WHERE p.project_id = ${project} AND p.incarnation_id = ${incarnation}::pg_catalog.uuid AND p.deleted_at IS NULL FOR NO KEY UPDATE OF p
),
follows AS (SELECT p.project_id, n.owner_id FROM project p, (SELECT ${owner}::pg_catalog.text AS owner_id) n WHERE p.owner_id = ${subject} AND n.owner_id <> p.owner_id),
account AS (
    INSERT INTO core.users (subject) SELECT f.owner_id FROM follows f ON CONFLICT (subject) DO NOTHING
),
moved AS (
    UPDATE core.projects p SET owner_id = f.owner_id FROM follows f WHERE p.project_id = f.project_id
    RETURNING p.project_id, p.owner_id
),
ended AS (
    UPDATE core.project_admins g SET revoked_at = greatest(${instant(at)}, g.granted_at, (SELECT pg_catalog.max(k.created_at) + interval '1 microsecond'
        FROM core.api_keys k WHERE k.project_id = ${project} AND k.held_by = ${subject})), revoked_by = ${ACCOUNTS_ACTOR.id}
    FROM project p
    WHERE g.project_id = p.project_id AND g.subject = ${subject} AND g.revoked_at IS NULL AND g.granted_at < ${past}
    RETURNING g.project_id, g.subject, g.revoked_by
),
removed AS (
    UPDATE core.cluster_members m SET deleted_at = greatest(${instant(at)}, m.added_at), deleted_by = ${ACCOUNTS_ACTOR.id}
    FROM project p, core.clusters c
    WHERE c.project_id = p.project_id AND c.deleted_at IS NULL AND m.project_id = c.project_id AND m.cluster_id = c.cluster_id
        AND m.subject = ${subject} AND m.deleted_at IS NULL AND m.added_at < ${past}
    RETURNING m.project_id, m.cluster_id, m.subject, m.deleted_by
),
${auditOf('owner_changed', 'projects', 'moved', `'${ACCOUNTS_ACTOR.id}'`, "w.project_id || ':' || w.owner_id", { kind: ACCOUNTS_ACTOR.kind, name: 'owner_audit' })},
${auditOf('administrator_removed', 'project_admins', 'ended', 'w.revoked_by', 'w.subject', { kind: ACCOUNTS_ACTOR.kind, name: 'grant_audit' })},
${auditOf('member_removed', 'cluster_members', 'removed', 'w.deleted_by', "w.cluster_id || ':' || w.subject", { kind: ACCOUNTS_ACTOR.kind, name: 'member_audit' })}
SELECT EXISTS (SELECT 1 FROM held) AS "held", EXISTS (SELECT 1 FROM moved) AS "owner", EXISTS (SELECT 1 FROM ended) AS "grant",
    (SELECT pg_catalog.count(*) FROM removed)::pg_catalog.int4 AS "memberships"`);
    return row?.held === true ? { owner: row.owner, grant: row.grant, memberships: row.memberships } : null;
}

/** A page of a Space's members, and whether the Space is live in the project: no member of one that is not. */
export type MembersPage = PeoplePage<Member> & { readonly space: boolean };

/**
 * The live members of the Space `spaceId` of `projectId` by their subject, `limit` at most past the position `after`, read with the caller
 * in one statement, a range of the membership's key; and nothing for a caller that does not administer the project.
 */
export async function listMembers(db: Executor, proof: SessionProof, projectId: string, spaceId: string, after: string | null, limit: number): Promise<MembersPage> {
    const [row] = await rowsOf<AdministrationCallerRow & { space: boolean; known: boolean; page: Array<MemberJson & { position: string }> | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
space AS (
    SELECT c.project_id, c.cluster_id FROM core.clusters c, caller
    WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.deleted_at IS NULL AND caller.administers
),
start AS (SELECT m.subject FROM core.cluster_members m JOIN space s ON s.project_id = m.project_id AND s.cluster_id = m.cluster_id WHERE ${isAt('m.subject', after)})
SELECT ${CALLER_COLUMNS}, EXISTS (SELECT 1 FROM space) AS "space", (${after}::pg_catalog.text IS NULL OR EXISTS (SELECT 1 FROM start)) AS "known",
    (SELECT pg_catalog.json_agg(pg_catalog.json_build_object('subject', m.subject, 'addedBy', m.added_by, 'addedAt', m.added_at,
        'position', ${positionOf('m.subject')}) ORDER BY m.subject) FROM (
        SELECT e.subject, e.added_by, e.added_at FROM core.cluster_members e JOIN space s ON s.project_id = e.project_id AND s.cluster_id = e.cluster_id
        WHERE e.deleted_at IS NULL AND e.subject > coalesce((SELECT subject FROM start), '')
        ORDER BY e.subject LIMIT ${limit + 1}
    ) m) AS "page"
FROM caller`);
    return { ...pageOf(row, limit, memberOf), space: row?.space === true };
}

/** What an add of a member came to: its caller, whether the Space is live, and the membership given or there, or none where its snapshot holds none. */
export type MemberAdded = { readonly caller: AdministrationCaller; readonly space: boolean; readonly member: Member | null };

/**
 * Adds `subject` to the live Space `spaceId` of `projectId` at `at`, for the administrator the session `proof` names: the account, the
 * membership -- or the one a removal ended, given again -- and its audit line. Nothing where the person is a member.
 */
export async function addMember(db: Executor, proof: SessionProof, projectId: string, spaceId: string, subject: string, at: number): Promise<MemberAdded> {
    const [row] = await rowsOf<WriteCallerRow & { space: boolean; added: MemberJson | null; held: MemberJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
space AS (SELECT c.project_id, c.cluster_id FROM core.clusters c, admin WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.deleted_at IS NULL),
account AS (
    INSERT INTO core.users (subject) SELECT ${subject} FROM space ON CONFLICT (subject) DO NOTHING
),
added AS (
    INSERT INTO core.cluster_members AS m (project_id, cluster_id, subject, added_by, added_at)
    SELECT s.project_id, s.cluster_id, ${subject}, admin.subject, ${instant(at)} FROM space s, admin
    ON CONFLICT (project_id, cluster_id, subject) DO UPDATE SET added_by = excluded.added_by, added_at = excluded.added_at, deleted_at = NULL, deleted_by = NULL
        WHERE m.deleted_at IS NOT NULL
    RETURNING m.project_id, m.cluster_id, m.subject, m.added_by, m.added_at
),
${auditOf('member_added', 'cluster_members', 'added', 'w.added_by', "w.cluster_id || ':' || w.subject")}
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, EXISTS (SELECT 1 FROM space) AS "space",
    (SELECT ${MEMBER_JSON} FROM added m) AS "added",
    (SELECT ${MEMBER_JSON} FROM core.cluster_members m, space s
        WHERE m.project_id = s.project_id AND m.cluster_id = s.cluster_id AND m.subject = ${subject} AND m.deleted_at IS NULL) AS "held"
FROM caller`);
    const member = row?.added ?? row?.held ?? null;
    return { caller: writeCallerOf(row), space: row?.space === true, member: member === null ? null : memberOf(member) };
}

/**
 * The membership of `subject` in the Space `spaceId` of `projectId`, in force or ended since, read with the caller in one statement: what an
 * add that waited on another add of the person found there, outside the snapshot that did not see it.
 */
export async function readMembership(db: Executor, proof: SessionProof, projectId: string, spaceId: string, subject: string): Promise<MemberAdded> {
    const [row] = await rowsOf<AdministrationCallerRow & { space: boolean; held: MemberJson | null }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
space AS (
    SELECT c.project_id, c.cluster_id FROM core.clusters c, caller
    WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.deleted_at IS NULL AND caller.administers
)
SELECT ${CALLER_COLUMNS}, EXISTS (SELECT 1 FROM space) AS "space",
    (SELECT ${MEMBER_JSON} FROM core.cluster_members m, space s WHERE m.project_id = s.project_id AND m.cluster_id = s.cluster_id AND m.subject = ${subject}) AS "held"
FROM caller`);
    return { caller: administrationCallerOf(row), space: row?.space === true, member: row?.held == null ? null : memberOf(row.held) };
}

/** What a member's removal came to: its caller, whether the Space is live, and whether a membership ended. */
export type MemberRemoved = { readonly caller: AdministrationCaller; readonly space: boolean; readonly removed: boolean };

/**
 * Removes `subject` from the live Space `spaceId` of `projectId` at `at`, for the administrator the session `proof` names: the tombstone, and
 * its audit line. Nothing where the person is no member. It waits for a write of theirs whose commit holds the membership FOR SHARE.
 */
export async function removeMember(db: Executor, proof: SessionProof, projectId: string, spaceId: string, subject: string, at: number): Promise<MemberRemoved> {
    const [row] = await rowsOf<WriteCallerRow & { space: boolean; removed: number }>(db, sql`WITH ${administrationCallerCte(db, proof, projectId)},
${callerAgain(db, proof, projectId)},
space AS (SELECT c.project_id, c.cluster_id FROM core.clusters c, admin WHERE c.project_id = ${projectId} AND c.cluster_id = ${spaceId} AND c.deleted_at IS NULL),
removed AS (
    UPDATE core.cluster_members m SET deleted_at = greatest(${instant(at)}, m.added_at), deleted_by = admin.subject
    FROM space s, admin
    WHERE m.project_id = s.project_id AND m.cluster_id = s.cluster_id AND m.subject = ${subject} AND m.deleted_at IS NULL
    RETURNING m.project_id, m.cluster_id, m.subject, m.deleted_by
),
${auditOf('member_removed', 'cluster_members', 'removed', 'w.deleted_by', "w.cluster_id || ':' || w.subject")}
SELECT ${CALLER_COLUMNS}, ${AGAIN_COLUMNS}, EXISTS (SELECT 1 FROM space) AS "space", (SELECT pg_catalog.count(*) FROM removed)::pg_catalog.int4 AS "removed"
FROM caller`);
    return { caller: writeCallerOf(row), space: row?.space === true, removed: (row?.removed ?? 0) > 0 };
}
