// The mint of a session's child: POST /v1/edge-tokens's one statement, an edge credential of the REST edge written from the live mother
// the request names. An unbound row of authentication_sessions, audience 'edge-rest', its mother in parent_session_id, the mother's
// subject, the data plane's use, its end the earlier of 15 minutes from the mint and the mother's own end: a child never outlives its
// mother, and whatever writes a row lives 15 minutes at most (authentication_sessions_edge_chk). The child's bearer is the route's to mint
// and to deliver; this reads its digest alone. THE MOTHER IS READ IN THE SAME STATEMENT, by the one predicate of a live session
// (sessionPredicate.ts, `live`): the bearer's digest, not revoked, not ended at the request's instant, bound to the key the request's
// proof verified with -- a stolen bearer with another key's proof writes nothing, the uniform 401 --, a bound session; and of the data
// plane's use, read in the row as every data-plane route reads it, an administrator's session writing nothing. NO LOCK: a mint that races
// the mother's revocation may write a child the revocation does not see; the child is read through its mother wherever it is admitted
// (edgeCredential.ts, liveEdgeCredential), so it holds nowhere. One statement, its two round trips.

import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import type { BearerSecretHash } from '../bearer/bearerSecret.ts';
import { authenticationSessions, EDGE_CREDENTIAL_LIFETIME_SECONDS } from '../schema/index.ts';
import type { SessionProof } from '../session/ports.ts';
import { SessionStoreFailure } from './authenticationSessions.ts';
import { failureCode } from './postgresError.ts';
import { live, underAnotherKey } from './sessionPredicate.ts';

/** What a mint is asked: the mother as the request names her, under the key its proof verified with; and the child's bearer's digest. */
export type EdgeChildMint = { readonly mother: SessionProof; readonly tokenHash: BearerSecretHash };

/**
 * What a mint came to: the child, its id and its end; or nothing written -- no live mother for this key, and why, the outcome's; or
 * a mother of the administration, whom no child is minted from.
 */
export type EdgeChildMinted =
    | { readonly minted: true; readonly sessionId: string; readonly expiresAt: Date }
    | { readonly minted: false; readonly reason: 'no_live_session' | 'client_proof_invalid' | 'admin_session' };

/** A failure reduced to its code, so that none of the parameters the driver's error carries goes further. */
function reduced(error: unknown): SessionStoreFailure {
    return new SessionStoreFailure(failureCode(error));
}

/** The child of the live mother `mint.mother` names, written in one statement, or why none was. */
export async function mintEdgeChild(db: Executor, mint: EdgeChildMint): Promise<EdgeChildMinted> {
    const { mother: proof } = mint;
    if (proof.thumbprint === null) throw new TypeError('a child is minted under the key the request proved, and no other');
    const at = new Date(proof.at).toISOString();
    const cap = new Date(proof.at + EDGE_CREDENTIAL_LIFETIME_SECONDS * 1000).toISOString();
    const mother = db.$with('edge_mother').as(db.select({
        sessionId: authenticationSessions.sessionId,
        subject: authenticationSessions.subject,
        expiresAt: authenticationSessions.expiresAt,
        use: authenticationSessions.sessionUse,
    }).from(authenticationSessions).where(and(live(proof), eq(authenticationSessions.profile, 'bound')) as SQL));
    // Every column of the table, in its order, as Drizzle's INSERT ... SELECT wants it -- a column added later fails here until it is
    // named --; the child's written from the mother alone, a bound session's columns none.
    const child = db.$with('edge_child').as(db.insert(authenticationSessions).select(db.select({
        sessionId: sql<string>`pg_catalog.gen_random_uuid()`.as('session_id'),
        tokenHash: sql<string>`${mint.tokenHash}::pg_catalog.text`.as('token_hash'),
        subject: mother.subject,
        createdAt: sql<Date>`${at}::pg_catalog.timestamptz`.as('created_at'),
        expiresAt: sql<Date>`least(${cap}::pg_catalog.timestamptz, ${mother.expiresAt})`.as('expires_at'),
        revokedAt: sql<Date | null>`NULL::pg_catalog.timestamptz`.as('revoked_at'),
        profile: sql<string>`'unbound'::pg_catalog.text`.as('profile'),
        clientKeyJwk: sql<null>`NULL::pg_catalog.jsonb`.as('client_key_jwk'),
        clientKeyThumbprint: sql<null>`NULL::pg_catalog.text`.as('client_key_thumbprint'),
        previousKeyJwk: sql<null>`NULL::pg_catalog.jsonb`.as('previous_key_jwk'),
        previousKeyThumbprint: sql<null>`NULL::pg_catalog.text`.as('previous_key_thumbprint'),
        mintedKeyThumbprint: sql<null>`NULL::pg_catalog.text`.as('minted_key_thumbprint'),
        previousKeyUntil: sql<null>`NULL::pg_catalog.timestamptz`.as('previous_key_until'),
        sessionUse: sql<string>`'data'::pg_catalog.text`.as('session_use'),
        audience: sql<string>`'edge-rest'::pg_catalog.text`.as('audience'),
        parentSessionId: sql<string>`${mother.sessionId}`.as('parent_session_id'),
        refreshFamilyId: sql<null>`NULL::pg_catalog.uuid`.as('refresh_family_id'),
    }).from(mother).where(eq(mother.use, 'data'))).returning({ sessionId: authenticationSessions.sessionId, expiresAt: authenticationSessions.expiresAt }));
    let rows;
    try {
        rows = await db.with(mother, child).select({
            use: mother.use,
            childId: child.sessionId,
            childExpiresAt: child.expiresAt,
            anotherKey: underAnotherKey(db, proof, sql`${mother.use} IS NULL`),
        }).from(sql`(SELECT 1) AS presented`).leftJoin(mother, sql`true`).leftJoin(child, sql`true`);
    } catch (error) {
        throw reduced(error);
    }
    const [row] = rows;
    if (row === undefined || row.use === null) return { minted: false, reason: row?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session' };
    if (row.use !== 'data') return { minted: false, reason: 'admin_session' };
    if (row.childId === null || row.childExpiresAt === null) throw new SessionStoreFailure(null);
    return { minted: true, sessionId: row.childId, expiresAt: row.childExpiresAt };
}
