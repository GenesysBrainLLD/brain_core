// The sweep of the sign-ins' rows, the worker's maintenance (services/core/src/worker/ingestWorker.ts, its recovery), never a request's: flows,
// codes, refresh families with their tokens, and sessions, each deleted once nothing reads it past its end (readPastEnd), by the clock of the
// replicas that stamped it, never the server's. A CODE REDEEMED AND A REFRESH TOKEN go with their family and not at an end of their own: either
// presented again closes it while it lives. THE ROWS THAT NAME ANOTHER GO BEFORE IT, a family's tokens and credentials, a session's children, so
// that no cascade takes more than the batch; a family's one code is left to its key. A ROW ANOTHER TRANSACTION HOLDS is passed over: the sweep
// waits for none with rows of its own held, which a killer, holding one row of its subject's and waiting for the next, would deadlock with.

import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { instant } from './administration.ts';
import { sessionReadMs, type SessionReaders } from './authenticationSessions.ts';
import { flowAttemptMs } from './authorizationServer.ts';

/** What may read a row of the sign-ins past its end: what may read a session, and a request's life at the boundary, in milliseconds. */
export type SignInReaders = SessionReaders & { readonly requestMs: number };

/**
 * How long past its end a row is read, two clocks apart: a flow by the wait for the attempts it began (accountErasure.ts, attemptsOver); a code
 * or a family by the request that presented it at its last instant; a session by a closure of a compromise (sessionReadMs).
 */
const readPastEnd = (readers: SignInReaders) => ({
    flow: flowAttemptMs(readers.requestMs) + readers.clocksMs, code: readers.requestMs + readers.clocksMs, family: readers.requestMs + readers.clocksMs, session: sessionReadMs(readers),
});

/**
 * Deletes the rows past their reading at `at`, epoch milliseconds, the oldest end first, up to `limit` of each table; how many. One statement: a
 * row that one it deletes still named goes with the next. What names a row is read by a probe of its key's index -- LATERAL and its lock, OFFSET 0
 * --, where a join may read a table whole; the families looked at are the oldest `limit`, whose tokens a lot takes.
 */
export async function sweepSignIns(db: Executor, at: number, readers: SignInReaders, limit: number): Promise<number> {
    const kept = readPastEnd(readers);
    const [swept] = await db.execute<{ n: number }>(sql`WITH flows AS (
    DELETE FROM core.oauth_authorizations a WHERE a.authorization_id = ANY (ARRAY(SELECT e.authorization_id FROM core.oauth_authorizations e
        WHERE e.expires_at <= ${instant(at - kept.flow)} ORDER BY e.expires_at LIMIT ${limit} FOR UPDATE SKIP LOCKED)) RETURNING 1
),
codes AS (
    DELETE FROM core.oauth_codes c WHERE c.code_hash = ANY (ARRAY(SELECT e.code_hash FROM core.oauth_codes e
        WHERE e.consumed_at IS NULL AND e.expires_at <= ${instant(at - kept.code)} ORDER BY e.expires_at LIMIT ${limit} FOR UPDATE SKIP LOCKED)) RETURNING 1
),
tokens AS (
    DELETE FROM core.oauth_refresh_tokens t WHERE t.refresh_token_hash = ANY (ARRAY(SELECT o.refresh_token_hash FROM core.oauth_refresh_families e
        CROSS JOIN LATERAL (SELECT n.refresh_token_hash FROM core.oauth_refresh_tokens n WHERE n.refresh_family_id = e.refresh_family_id FOR UPDATE SKIP LOCKED) o
        WHERE e.expires_at <= ${instant(at - kept.family)} ORDER BY e.expires_at LIMIT ${limit})) RETURNING 1
),
families AS (
    DELETE FROM core.oauth_refresh_families f WHERE f.refresh_family_id = ANY (ARRAY(SELECT o.refresh_family_id FROM (
            SELECT e.refresh_family_id FROM core.oauth_refresh_families e WHERE e.expires_at <= ${instant(at - kept.family)} ORDER BY e.expires_at LIMIT ${limit} FOR UPDATE SKIP LOCKED) o
        WHERE NOT EXISTS (SELECT 1 FROM core.oauth_refresh_tokens n WHERE n.refresh_family_id = o.refresh_family_id OFFSET 0)
            AND NOT EXISTS (SELECT 1 FROM core.authentication_sessions n WHERE n.refresh_family_id = o.refresh_family_id OFFSET 0))) RETURNING 1
),
sessions AS (
    DELETE FROM core.authentication_sessions s WHERE s.session_id = ANY (ARRAY(SELECT e.session_id FROM core.authentication_sessions e
        WHERE e.expires_at <= ${instant(at - kept.session)} AND NOT EXISTS (SELECT 1 FROM core.authentication_sessions n WHERE n.parent_session_id = e.session_id OFFSET 0)
        ORDER BY e.expires_at LIMIT ${limit} FOR UPDATE SKIP LOCKED)) RETURNING 1
)
SELECT ((SELECT pg_catalog.count(*) FROM flows) + (SELECT pg_catalog.count(*) FROM codes) + (SELECT pg_catalog.count(*) FROM tokens)
    + (SELECT pg_catalog.count(*) FROM families) + (SELECT pg_catalog.count(*) FROM sessions))::pg_catalog.int4 AS n`);
    return swept?.n ?? 0;
}
