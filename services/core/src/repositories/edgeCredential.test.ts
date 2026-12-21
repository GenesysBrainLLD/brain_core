// The one predicate of a live edge credential on Postgres (edgeCredential.ts): a session's child read through its mother, an MCP host's
// token through its family, each refusal beside the credential the same read admits; and what authentication_sessions_edge_chk refuses
// whoever writes the row.
//
// Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { bearerSecretHash, mintBearerSecret, type BearerSecretHash } from '../bearer/bearerSecret.ts';
import { EDGE_CREDENTIAL_LIFETIME_SECONDS, REFRESH_FAMILY_INACTIVITY_SECONDS } from '../schema/index.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { liveEdgeCredential, type EdgeAudience } from './edgeCredential.ts';
import { insertEdgeChild, insertEdgeMcpToken, insertRefreshFamily, TEST_CLIENT_ID, TEST_RESOURCE } from './testing/edgeCredentials.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase(); });
after(async () => { await s?.drop(); });
beforeEach(async () => { await s.sql`DELETE FROM core.authentication_sessions; DELETE FROM core.oauth_refresh_families`.simple(); });

const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
const at = (ms: number) => new Date(T0 + ms);
const SUBJECT = 'edge-subject-TEST';
const OTHER = 'edge-other-TEST';
const digest = (): BearerSecretHash => bearerSecretHash(`gbe_${mintBearerSecret()}`);
const read = async (tokenHash: BearerSecretHash, ms: number, audience: EdgeAudience) => (await liveEdgeCredential(s.db, { tokenHash, at: T0 + ms, audience }))[0] ?? null;

/** A bound session of `subject` and `use`, an hour long from T0, stored by the store's own step: the mother of a child; its id. */
async function mother(subject = SUBJECT, use: 'data' | 'admin' = 'data', lifetimeMs = 3_600_000): Promise<string> {
    const store = new PostgresSessionStore(s.db);
    return store.forSubject(subject, 'mint', (tx) => tx.insert({ use, key: SESSION_KEY, tokenHash: bearerSecretHash(`gbs_${mintBearerSecret()}`), createdAt: at(0), expiresAt: at(lifetimeMs) }));
}

const FIFTEEN = EDGE_CREDENTIAL_LIFETIME_SECONDS * 1000;

test("a session's child holds while it and its mother live, for the REST edge alone; revoked, ended, or read for the MCP's audience, it holds nowhere", async () => {
    const parent = await mother();
    const child = digest();
    const id = await insertEdgeChild(s.db, parent, { tokenHash: child, subject: SUBJECT, createdAt: at(0), expiresAt: at(FIFTEEN) });
    const live = await read(child, 1_000, 'edge-rest');
    assert.deepEqual(live && { sessionId: live.sessionId, subject: live.subject, audience: live.audience, family: live.refreshFamilyId }, { sessionId: id, subject: SUBJECT, audience: 'edge-rest', family: null }, 'the control: the live child is admitted');
    assert.equal(await read(child, 1_000, 'edge-mcp'), null, "the hosted MCP's audience refuses a REST child");
    assert.equal(await read(child, FIFTEEN, 'edge-rest'), null, 'at its end, the child holds nowhere');
    assert.equal(await read(digest(), 1_000, 'edge-rest'), null, 'a digest of no row');
    await s.sql`UPDATE core.authentication_sessions SET revoked_at = ${at(2_000)} WHERE session_id = ${id}`;
    assert.equal(await read(child, 3_000, 'edge-rest'), null, 'the child revoked');
});

test('a child is read through its mother: the mother revoked, ended, of the administration or of another subject, the child holds nowhere, live or not', async () => {
    const cases: Array<[string, () => Promise<string>, ((id: string) => Promise<unknown>) | null, number]> = [
        ['the mother revoked after the child was minted', () => mother(), (id) => s.sql`UPDATE core.authentication_sessions SET revoked_at = ${at(2_000)} WHERE session_id = ${id}`, 3_000],
        ['the mother ended before the child', () => mother(SUBJECT, 'data', 60_000), null, 61_000],
        ["an administrator's session as the mother", () => mother(SUBJECT, 'admin', 600_000), null, 1_000],
        ["another subject's session as the mother", () => mother(OTHER), null, 1_000],
    ];
    for (const [name, made, after, ms] of cases) {
        const parent = await made();
        const child = digest();
        await insertEdgeChild(s.db, parent, { tokenHash: child, subject: SUBJECT, createdAt: at(0), expiresAt: at(FIFTEEN) });
        if (after === null) {
            assert.equal(await read(child, ms, 'edge-rest'), null, name);
        } else {
            assert.notEqual(await read(child, 1_000, 'edge-rest'), null, `${name}: the control, the child admitted while its mother lives`);
            await after(parent);
            assert.equal(await read(child, ms, 'edge-rest'), null, name);
        }
    }
});

test("an MCP host's token holds while its family is open, for the MCP's audience alone; the family closed, past its life or idle, the token holds nowhere", async () => {
    const DAY = 86_400_000;
    const family = await insertRefreshFamily(s.db, { subject: SUBJECT, createdAt: at(0), expiresAt: at(7 * DAY) });
    const token = digest();
    const id = await insertEdgeMcpToken(s.db, family, { tokenHash: token, subject: SUBJECT, createdAt: at(0), expiresAt: at(FIFTEEN) });
    const live = await read(token, 1_000, 'edge-mcp');
    assert.deepEqual(live && { sessionId: live.sessionId, audience: live.audience, family: { refreshFamilyId: live.refreshFamilyId, clientId: live.clientId, redirectClass: live.redirectClass, resource: live.resource } },
        { sessionId: id, audience: 'edge-mcp', family: { refreshFamilyId: family, clientId: TEST_CLIENT_ID, redirectClass: 'https', resource: TEST_RESOURCE } },
        'the control: the live token is admitted, with what its family was authorized with');
    assert.equal(await read(token, 1_000, 'edge-rest'), null, "the REST edge's audience refuses an MCP host's token");
    await s.sql`UPDATE core.oauth_refresh_families SET closed_at = ${at(2_000)}, closed_reason = 'reuse' WHERE refresh_family_id = ${family}`;
    assert.equal(await read(token, 3_000, 'edge-mcp'), null, 'the family closed: its live token holds nowhere');

    const idle = await insertRefreshFamily(s.db, { subject: SUBJECT, createdAt: at(0), expiresAt: at(7 * DAY) });
    const late = digest();
    const lastBound = REFRESH_FAMILY_INACTIVITY_SECONDS * 1000;
    await insertEdgeMcpToken(s.db, idle, { tokenHash: late, subject: SUBJECT, createdAt: at(lastBound - 60_000), expiresAt: at(lastBound - 60_000 + FIFTEEN) });
    assert.notEqual(await read(late, lastBound - 1, 'edge-mcp'), null, 'the control: within the inactivity, admitted');
    assert.equal(await read(late, lastBound, 'edge-mcp'), null, 'a family not renewed for its inactivity: closed by it, its token holds nowhere');

    const short = await insertRefreshFamily(s.db, { subject: SUBJECT, createdAt: at(0), expiresAt: at(60_000) });
    const past = digest();
    await insertEdgeMcpToken(s.db, short, { tokenHash: past, subject: SUBJECT, createdAt: at(0), expiresAt: at(FIFTEEN) });
    assert.notEqual(await read(past, 59_999, 'edge-mcp'), null, "the control: within the family's life, admitted");
    assert.equal(await read(past, 60_000, 'edge-mcp'), null, "past the family's life, its token holds nowhere");

    const others = await insertRefreshFamily(s.db, { subject: OTHER, createdAt: at(0), expiresAt: at(7 * DAY) });
    const crossed = digest();
    await insertEdgeMcpToken(s.db, others, { tokenHash: crossed, subject: SUBJECT, createdAt: at(0), expiresAt: at(FIFTEEN) });
    assert.equal(await read(crossed, 1_000, 'edge-mcp'), null, "another subject's family holds no token of this one");
});

test('a bound session read as an edge credential holds nowhere: the predicate takes unbound rows alone', async () => {
    const store = new PostgresSessionStore(s.db);
    const bearer = `gbs_${mintBearerSecret()}`;
    await store.forSubject(SUBJECT, 'mint', (tx) => tx.insert({ use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(bearer), createdAt: at(0), expiresAt: at(3_600_000) }));
    assert.equal(await read(bearerSecretHash(bearer), 1_000, 'edge-rest'), null);
    assert.equal(await read(bearerSecretHash(bearer), 1_000, 'edge-mcp'), null);
});

test('what authentication_sessions_edge_chk refuses, whoever writes the row: an unbound row of no audience, a child with no mother or past 15 minutes, a token with no family, a bound row with an audience; and use_chk an edge credential of the administration', async () => {
    const refusal = async (write: Promise<unknown>) => {
        try { await write; return 'written'; } catch (e) { return `${(e as { code?: string }).code} ${(e as { constraint_name?: string }).constraint_name}`; }
    };
    const parent = await mother();
    const family = await insertRefreshFamily(s.db, { subject: SUBJECT, createdAt: at(0), expiresAt: at(60_000) });
    const unbound = (extra: string) => s.sql.unsafe(`INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use${extra.split('|')[0]}) VALUES ($1, $2, $3, $4, 'unbound', 'data'${extra.split('|')[1] ?? ''})`,
        [digest(), SUBJECT, at(0).toISOString(), at(FIFTEEN).toISOString()]);
    assert.equal(await refusal(unbound(`, audience, parent_session_id|, 'edge-rest', '${parent}'`)), 'written', 'the control: a child as the mint writes it');
    assert.equal(await refusal(unbound('|')), '23514 authentication_sessions_edge_chk', 'an unbound row of no audience');
    assert.equal(await refusal(unbound(", audience|, 'edge-rest'")), '23514 authentication_sessions_edge_chk', 'a child with no mother');
    assert.equal(await refusal(unbound(`, audience, refresh_family_id|, 'edge-rest', '${family}'`)), '23514 authentication_sessions_edge_chk', 'a child of a family');
    assert.equal(await refusal(unbound(", audience|, 'edge-mcp'")), '23514 authentication_sessions_edge_chk', 'a token with no family');
    assert.equal(await refusal(unbound(", audience|, 'edge-elsewhere'")), '23514 authentication_sessions_edge_chk', 'an audience of no route');
    assert.equal(await refusal(s.sql`INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, audience, parent_session_id)
        VALUES (${digest()}, ${SUBJECT}, ${at(0)}, ${at(FIFTEEN + 1_000)}, 'unbound', 'data', 'edge-rest', ${parent})`), '23514 authentication_sessions_edge_chk', 'an edge credential past 15 minutes');
    assert.equal(await refusal(s.sql`INSERT INTO core.authentication_sessions (token_hash, subject, created_at, expires_at, profile, session_use, audience, parent_session_id)
        VALUES (${digest()}, ${SUBJECT}, ${at(0)}, ${at(FIFTEEN)}, 'unbound', 'admin', 'edge-rest', ${parent})`), '23514 authentication_sessions_use_chk', "an edge credential of the administration's use: an administrator's session is bound (use_chk)");
    assert.equal(await refusal(s.sql`UPDATE core.authentication_sessions SET audience = 'edge-rest', parent_session_id = session_id WHERE profile = 'bound'`), '23514 authentication_sessions_edge_chk', 'a bound session with an audience');
});
