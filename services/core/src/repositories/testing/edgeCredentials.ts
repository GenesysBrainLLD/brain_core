// TEST MATERIAL ONLY. Edge credentials, refresh families and what a host's grant leaves beside them -- its flow, its code, its refresh tokens
// -- written by hand, for suites that need a row of a state or an end of their own before the product mints it: the edge's admission and the
// hosted MCP's calls are tested against the rows the predicate reads (services/core/src/repositories/edgeCredential.ts) whatever mints them, and
// the sweep against each row's end. Plain INSERTs, each column the suite's; the end-to-end proofs mint through the product's routes alone.

import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../../packages/db/src/index.ts';
import { bearerSecretHash, mintBearerSecret, type BearerSecretHash } from '../../bearer/bearerSecret.ts';
import {
    authenticationSessions, oauthAuthorizations, oauthCodes, oauthRefreshFamilies, oauthRefreshTokens, type FAMILY_CLOSURES, type REDIRECT_CLASSES,
} from '../../schema/index.ts';
import { clockValue, epochRowWritten, logoutOrder } from '../logoutEpoch.ts';
import { erasureMarkColumn, ErasureMarkMissing, erasureMarkOf } from '../sealedIngestFacts.ts';

/** A refresh family as a suite writes it: what the grant was authorized with, and its life. */
export type FamilyRow = {
    readonly subject: string;
    readonly clientId?: string;
    readonly redirectClass?: typeof REDIRECT_CLASSES[number];
    readonly resource?: string;
    readonly scope?: string;
    readonly createdAt: Date;
    readonly renewedAt?: Date;
    readonly expiresAt: Date;
    readonly closedAt?: Date;
    readonly closedReason?: typeof FAMILY_CLOSURES[number];
};

/** The client a suite's family names by default: a TEST host's metadata document. */
export const TEST_CLIENT_ID = 'https://mcp-host.suite.example/client.json';

/** The hosted MCP's resource a suite's family is for by default. */
export const TEST_RESOURCE = 'https://edge.suite.example/mcp';

/** Writes a refresh family; its id. */
export async function insertRefreshFamily(db: Executor, row: FamilyRow): Promise<string> {
    const [written] = await db.insert(oauthRefreshFamilies).values({
        subject: row.subject,
        clientId: row.clientId ?? TEST_CLIENT_ID,
        redirectClass: row.redirectClass ?? 'https',
        resource: row.resource ?? TEST_RESOURCE,
        scope: row.scope ?? 'genesysbrain',
        createdAt: row.createdAt,
        renewedAt: row.renewedAt ?? row.createdAt,
        expiresAt: row.expiresAt,
        closedAt: row.closedAt ?? null,
        closedReason: row.closedReason ?? null,
    }).returning({ refreshFamilyId: oauthRefreshFamilies.refreshFamilyId });
    return written.refreshFamilyId;
}

/** What a flow and the code it mints name beside their subject: the suite's default client, its redirect, the resource and a challenge. */
const TEST_GRANT = {
    clientId: TEST_CLIENT_ID, redirectUri: 'https://mcp-host.suite.example/callback', redirectClass: 'https', resource: TEST_RESOURCE, scope: 'genesysbrain', codeChallenge: 'a'.repeat(43),
} as const;

/** A digest of a secret no one holds. */
const anyDigest = (): BearerSecretHash => bearerSecretHash(mintBearerSecret());

/** Writes an authorization in flight that ends at `expiresAt`, a minute long, signed in as `subject` at its request, or of no one yet where null; its id. */
export async function insertFlow(db: Executor, row: { readonly subject: string | null; readonly expiresAt: Date }): Promise<string> {
    const createdAt = new Date(row.expiresAt.getTime() - 60_000);
    const [written] = await db.insert(oauthAuthorizations).values({
        ...TEST_GRANT, stateHash: anyDigest(), clientName: 'TEST host', providerCodeVerifier: 'v'.repeat(43), providerNonce: 'n'.repeat(43),
        createdAt, expiresAt: row.expiresAt, logoutOrder: 0,
        ...(row.subject === null ? {} : { returnedAt: createdAt, subject: row.subject, signedInAt: createdAt, consentTokenHash: anyDigest(), consentCookieHash: anyDigest() }),
    }).returning({ authorizationId: oauthAuthorizations.authorizationId });
    return written.authorizationId;
}

/** Writes a code that ends at `expiresAt`, a minute long, not redeemed, or redeemed at its mint into the family `refreshFamilyId`; its digest. */
export async function insertCode(db: Executor, row: { readonly subject: string; readonly expiresAt: Date; readonly refreshFamilyId?: string }): Promise<string> {
    const createdAt = new Date(row.expiresAt.getTime() - 60_000);
    const [written] = await db.insert(oauthCodes).values({
        ...TEST_GRANT, codeHash: anyDigest(), subject: row.subject, createdAt, expiresAt: row.expiresAt, logoutOrder: 0,
        ...(row.refreshFamilyId === undefined ? {} : { consumedAt: createdAt, refreshFamilyId: row.refreshFamilyId }),
    }).returning({ codeHash: oauthCodes.codeHash });
    return written.codeHash;
}

/** Writes a refresh token of the family `refreshFamilyId`, consumed at its mint or not; its digest. */
export async function insertRefreshToken(db: Executor, refreshFamilyId: string, row: { readonly createdAt: Date; readonly consumed: boolean }): Promise<string> {
    const [written] = await db.insert(oauthRefreshTokens).values({
        refreshTokenHash: anyDigest(), refreshFamilyId, createdAt: row.createdAt, consumedAt: row.consumed ? row.createdAt : null,
    }).returning({ refreshTokenHash: oauthRefreshTokens.refreshTokenHash });
    return written.refreshTokenHash;
}

/** An edge credential as a suite writes it: its digest, its subject and its life. */
export type EdgeRow = { readonly tokenHash: BearerSecretHash; readonly subject: string; readonly createdAt: Date; readonly expiresAt: Date; readonly revokedAt?: Date };

/** Writes a session's child, 'edge-rest', under the mother `parentSessionId`; its id. */
export async function insertEdgeChild(db: Executor, parentSessionId: string, row: EdgeRow): Promise<string> {
    const [written] = await db.insert(authenticationSessions).values({
        tokenHash: row.tokenHash, subject: row.subject, createdAt: row.createdAt, expiresAt: row.expiresAt, revokedAt: row.revokedAt ?? null,
        profile: 'unbound', sessionUse: 'data', audience: 'edge-rest', parentSessionId,
    }).returning({ sessionId: authenticationSessions.sessionId });
    return written.sessionId;
}

/** Writes an MCP host's credential, 'edge-mcp', of the family `refreshFamilyId`; its id. */
export async function insertEdgeMcpToken(db: Executor, refreshFamilyId: string, row: EdgeRow): Promise<string> {
    const [written] = await db.insert(authenticationSessions).values({
        tokenHash: row.tokenHash, subject: row.subject, createdAt: row.createdAt, expiresAt: row.expiresAt, revokedAt: row.revokedAt ?? null,
        profile: 'unbound', sessionUse: 'data', audience: 'edge-mcp', refreshFamilyId,
    }).returning({ sessionId: authenticationSessions.sessionId });
    return written.sessionId;
}

/**
 * The order an admission of `subject` gives its ticket, by the admission's own fragments (logoutEpoch.ts): the subject's logout epoch's
 * row written at 0 where it has none, and the logout clock read, in one statement on `db`, a suite's own client -- never the product's,
 * so that no statement of it is counted as the product's.
 */
export async function admissionOrder(db: Executor, subject: string): Promise<number> {
    const presented = sql`(SELECT 1) AS presented`;
    const credential = db.select({ subject: sql<string>`${subject}::pg_catalog.text`.as('subject') }).from(presented).as('ticket_credential');
    const [read] = await db.with(epochRowWritten(db, credential)).select({ order: logoutOrder() }).from(presented);
    return clockValue(read?.order);
}

/**
 * The project's erasure mark an admission of a write in `projectId` gives its ticket, by the admission's own fragment
 * (sealedIngestFacts.ts, erasureMarkColumn), in one statement on `db`, a suite's own client: what the page's held job names.
 */
export async function admissionMark(db: Executor, projectId: string): Promise<number> {
    const [read] = await db.select({ mark: erasureMarkColumn(projectId) }).from(sql`(SELECT 1) AS presented`);
    const mark = erasureMarkOf(read?.mark ?? null);
    if (mark === null) throw new ErasureMarkMissing();
    return mark;
}
