// The one predicate that says an edge credential is live, and the read that carries it: every statement that admits a gbe_ -- the edge's
// admission, the job's state it reads, the hosted MCP's calls -- takes it from here, so that no route reads one by a rule of its own; and
// the operator's bar counts by it what it left holding (delegation.ts, readBarAccount), so that a row unrevoked that holds nowhere is no
// session left. AN EDGE CREDENTIAL IS AN UNBOUND ROW of authentication_sessions (authentication_sessions_edge_chk): its audience, the edge
// routes it holds at, and what it is read through. A session's child, 'edge-rest', holds while its mother does; a mint reads the mother
// live and takes no lock (edgeTokens.ts), so a revocation of the mother that commits while the child is inserted leaves a child row
// unrevoked, which, read through its mother, holds nowhere. An MCP host's, 'edge-mcp', holds while its family, of the same subject, is open
// (familyOpen). A barrier needs no join: it revokes every row of the subject, and a credential minted after it reads through a mother it
// revoked or a family it closed. One form, the two audiences in one condition: an admission's check reads by the credential's digest, and adds
// to the statement that carries it no round trip, no lock and no write.

import { and, eq, exists, gt, isNull, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { BearerSecretHash } from '../bearer/bearerSecret.ts';
import { authenticationSessions, oauthRefreshFamilies, REFRESH_FAMILY_INACTIVITY_SECONDS, type EDGE_AUDIENCES } from '../schema/index.ts';

/** An edge route's audience: the REST edge's, or the hosted MCP's. */
export type EdgeAudience = typeof EDGE_AUDIENCES[number];

/** What an admission names an edge credential by: its bearer's digest, the instant it is read at, in epoch milliseconds, and the audience its route admits. */
export type EdgeCredentialProof = { readonly tokenHash: BearerSecretHash; readonly at: number; readonly audience: EdgeAudience };

/** A family's columns as a statement names them: the table's own, or an alias's. */
export type FamilyColumns = { readonly closedAt: SQLWrapper; readonly expiresAt: SQLWrapper; readonly renewedAt: SQLWrapper };

/**
 * A refresh family open at `at`, in epoch milliseconds: not closed, within its life, renewed within its inactivity
 * (REFRESH_FAMILY_INACTIVITY_SECONDS). The one copy of the rule: the predicate below reads it through a credential, and the
 * authorization server's renewal through a refresh token (services/core/src/repositories/authorizationServer.ts).
 */
export function familyOpen(family: FamilyColumns, at: number): SQL {
    const instant = new Date(at).toISOString();
    const renewedAfter = new Date(at - REFRESH_FAMILY_INACTIVITY_SECONDS * 1000).toISOString();
    return sql`${family.closedAt} IS NULL AND ${family.expiresAt} > ${instant}::pg_catalog.timestamptz AND ${family.renewedAt} > ${renewedAfter}::pg_catalog.timestamptz`;
}

/** The family's columns as the table names them, which the predicate reads it by. */
export const FAMILY: FamilyColumns = { closedAt: oauthRefreshFamilies.closedAt, expiresAt: oauthRefreshFamilies.expiresAt, renewedAt: oauthRefreshFamilies.renewedAt };

/** An edge credential's columns as a statement names them, the table's own or an alias's: its audience and what it is read through. */
export type CredentialColumns = { readonly audience: SQLWrapper; readonly subject: SQLWrapper; readonly parentSessionId: SQLWrapper };

/** The columns of the family an MCP host's credential names, as a statement names them: its subject, and what says it is open. */
export type HoldingFamilyColumns = FamilyColumns & { readonly subject: SQLWrapper };

/**
 * What holds an edge credential's row at `at`, in epoch milliseconds, beyond the row itself, its family left-joined: a session's child its
 * mother, live -- a bound session of the data plane, of the same subject, not revoked, not ended --; an MCP host's its family, of the same
 * subject, open (familyOpen). The mother read by the table's text under an alias: the index records a table's symbol in a builder's chain alone.
 */
export function heldThrough(credential: CredentialColumns, family: HoldingFamilyColumns, at: number): SQL {
    const instant = new Date(at).toISOString();
    return sql`((${credential.audience} = 'edge-rest' AND EXISTS (SELECT 1 FROM core.authentication_sessions AS edge_mother
                    WHERE edge_mother.session_id = ${credential.parentSessionId} AND edge_mother.subject = ${credential.subject}
                    AND edge_mother.profile = 'bound' AND edge_mother.session_use = 'data' AND edge_mother.revoked_at IS NULL
                    AND edge_mother.expires_at > ${instant}::pg_catalog.timestamptz))
                OR (${credential.audience} = 'edge-mcp' AND ${family.subject} = ${credential.subject}
                    AND ${familyOpen(family, at)}))`;
}

/** The credential's columns and its family's as the tables name them, which the admissions read them by. */
const CREDENTIAL: CredentialColumns = { audience: authenticationSessions.audience, subject: authenticationSessions.subject, parentSessionId: authenticationSessions.parentSessionId };
const HOLDING_FAMILY: HoldingFamilyColumns = { ...FAMILY, subject: oauthRefreshFamilies.subject };

/** An edge credential's row holds at `at` for `audience`: unbound, of that audience, not revoked, not ended, and held through (heldThrough). */
function rowHolds(audience: EdgeAudience, at: number): SQL {
    return and(eq(authenticationSessions.profile, 'unbound'), eq(authenticationSessions.audience, audience), isNull(authenticationSessions.revokedAt),
        gt(authenticationSessions.expiresAt, new Date(at)), heldThrough(CREDENTIAL, HOLDING_FAMILY, at)) as SQL;
}

/**
 * Whether the edge credential of `credential.sessionId`, by its primary key, still holds at `at` for its audience: the rule the admission
 * reads it by (liveEdgeCredential), which the levels of a request in clear read again (clearMaterial.ts).
 */
export function edgeCredentialHolds(db: Executor, credential: { readonly sessionId: string; readonly audience: EdgeAudience }, at: number): SQL {
    return exists(db.select({ one: sql`1` }).from(authenticationSessions)
        .leftJoin(oauthRefreshFamilies, eq(oauthRefreshFamilies.refreshFamilyId, authenticationSessions.refreshFamilyId))
        .where(and(eq(authenticationSessions.sessionId, credential.sessionId), rowHolds(credential.audience, at)))) as SQL;
}

/**
 * The edge credential `proof` names, live, as a statement another can carry: no row, or one, by the digest's unique index, with its id and
 * subject, and for an MCP host's its family and what that was authorized with -- the client, the redirect's class, the resource. What holds
 * it beyond its row is heldThrough's, the chain's own `from` and join recording the two tables it reads.
 */
export function liveEdgeCredential(db: Executor, proof: EdgeCredentialProof) {
    return db.select({
        sessionId: authenticationSessions.sessionId,
        subject: authenticationSessions.subject,
        expiresAt: authenticationSessions.expiresAt,
        audience: authenticationSessions.audience,
        refreshFamilyId: oauthRefreshFamilies.refreshFamilyId,
        clientId: oauthRefreshFamilies.clientId,
        redirectClass: oauthRefreshFamilies.redirectClass,
        resource: oauthRefreshFamilies.resource,
    }).from(authenticationSessions)
        .leftJoin(oauthRefreshFamilies, eq(oauthRefreshFamilies.refreshFamilyId, authenticationSessions.refreshFamilyId))
        .where(and(eq(authenticationSessions.tokenHash, proof.tokenHash), rowHolds(proof.audience, proof.at)) as SQL);
}
