// @lesson: the hosted MCP's search admission reads its host's apps once (spaceReadFacts.ts, readEdgeSearchFacts; edgeAdmission.ts,
// hostAppsIn): one scan of core.apps in the plan of the very statement the read sends, whatever the host's apps, and from it both the app
// its limit takes -- the least limit, none counted as no limit, then the least id, hostAppIn's order -- and its levels of the clear, the
// narrowest of its apps; the REST edge's statement, whose credential has no host, reads no app. The plan is the server's, the text
// and parameters the driver's. Needs a server, as the other suites here (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { bearerSecretHash, mintBearerSecret, type BearerSecretHash } from '../bearer/bearerSecret.ts';
import { SESSION_KEY } from '../session/testing/boundClient.ts';
import { PostgresSessionStore } from './authenticationSessions.ts';
import { readEdgeSearchFacts, type EdgeSearchFacts } from './spaceReadFacts.ts';
import { insertEdgeChild, insertEdgeMcpToken, insertRefreshFamily, TEST_CLIENT_ID } from './testing/edgeCredentials.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-hosts';
const OWNER = 'owner-hosts';
const T0 = Date.UTC(2026, 9, 19, 12, 0, 0);
const AT = T0 + 1_000;
/** The host's apps by their ids, in the order every collation gives them. */
const [FIRST, SECOND, THIRD] = ['a1', 'b2', 'c3'].map((pair) => `app_${pair.repeat(12)}`) as [string, string, string];
const ANOTHER_CLIENT = 'https://another-host.suite.example/client.json';

let mcp: BearerSecretHash;
let rest: BearerSecretHash;

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${OWNER}, 'A project')`;
    mcp = bearerSecretHash(`gbe_${mintBearerSecret()}`);
    const family = await insertRefreshFamily(s.db, { subject: OWNER, createdAt: new Date(T0), expiresAt: new Date(T0 + 86_400_000), clientId: TEST_CLIENT_ID });
    await insertEdgeMcpToken(s.db, family, { tokenHash: mcp, subject: OWNER, createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
    rest = bearerSecretHash(`gbe_${mintBearerSecret()}`);
    const mother = await new PostgresSessionStore(s.db).forSubject(OWNER, 'mint', (tx) => tx.insert({
        use: 'data', key: SESSION_KEY, tokenHash: bearerSecretHash(mintBearerSecret()), createdAt: new Date(T0), expiresAt: new Date(T0 + 3_600_000),
    }));
    await insertEdgeChild(s.db, mother, { tokenHash: rest, subject: OWNER, createdAt: new Date(T0), expiresAt: new Date(T0 + 900_000) });
});
after(async () => { await s?.drop(); });

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** An app of the host, or of `client`, with its limit, level and approval. */
async function app(appId: string, limit: number | null, clear: string, approval: string, client: string = TEST_CLIENT_ID): Promise<void> {
    await s.sql`INSERT INTO core.apps (app_id, project_id, name, kind, mcp_client_id, requests_per_minute, clear_policy, clear_approval, created_by, idempotency_key_digest, request_fingerprint)
        VALUES (${appId}, ${PROJECT}, 'A host', 'mcp_client', ${client}, ${limit}, ${clear}, ${approval}, ${OWNER}, ${sha256(`op ${appId}`)}, ${sha256(`request ${appId}`)})`;
}

type PlanNode = { 'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Actual Loops': number; Plans?: PlanNode[] };

/** The admission read for `tokenHash` at `audience`, the one statement it sent, and every scan of core.apps the server's plan of it holds. */
async function admitted(tokenHash: BearerSecretHash, audience: 'edge-mcp' | 'edge-rest'): Promise<{ readonly read: EdgeSearchFacts; readonly text: string; readonly scans: string[] }> {
    const u = new URL(maintenanceUrl());
    u.pathname = `/${s.name}`;
    const sent: Array<{ text: string; params: unknown[] }> = [];
    const client = postgres(u.toString(), { max: 1, onnotice: () => {}, debug: (_connection, text, params) => { sent.push({ text, params: [...params] }); } });
    let read: EdgeSearchFacts;
    try {
        read = await readEdgeSearchFacts(drizzle(client), { projectId: PROJECT }, { tokenHash, at: AT, audience });
    } finally {
        await client.end({ timeout: 5 });
    }
    const statements = sent.filter((x) => !/pg_catalog\.pg_type/.test(x.text));
    assert.equal(statements.length, 1, 'one statement');
    const [{ text, params }] = statements as [{ text: string; params: unknown[] }];
    const [{ 'QUERY PLAN': [root] }] = await s.sql.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${text}`, params as never[]);
    const scans: string[] = [];
    const walk = (node: PlanNode) => {
        if (node['Relation Name'] === 'apps') scans.push(`${node['Node Type']} ${node['Index Name'] ?? '-'} ${node['Actual Loops']}`);
        for (const child of node.Plans ?? []) walk(child);
    };
    walk(root.Plan as PlanNode);
    return { read, text, scans };
}

/** What the host's read came to: its app's id and limit, and its levels. */
const hostOf = (read: EdgeSearchFacts) => (read.credential === null ? 'no credential' : { app: read.hostApp, clear: read.hostClear });

test('the hosted MCP\'s search admission scans its host\'s apps once, and takes from that scan the app its limit takes and the narrowest of their levels', async () => {
    await app(FIRST, 30, 'on_request', 'approved');
    await app(SECOND, 10, 'forbidden', 'approved');
    await app(THIRD, null, 'on_request', 'unverified');
    // Another client's app and a removed one of the host's, each of a lesser limit and of no level the host meets.
    await app(`app_${'d4'.repeat(12)}`, 1, 'forbidden', 'unverified', ANOTHER_CLIENT);
    await app(`app_${'e5'.repeat(12)}`, 1, 'forbidden', 'unverified');
    await s.sql`UPDATE core.apps SET deleted_at = created_at, deleted_by = ${OWNER} WHERE app_id = ${`app_${'e5'.repeat(12)}`}`;
    const cases: ReadonlyArray<readonly [string, string, unknown]> = [
        ['three apps', '', { app: { appId: SECOND, requestsPerMinute: 10 }, clear: { app: 'forbidden', host: 'unverified' } }],
        ['the least limit shared: the least id', `UPDATE core.apps SET requests_per_minute = 30 WHERE app_id = '${SECOND}'`,
            { app: { appId: FIRST, requestsPerMinute: 30 }, clear: { app: 'forbidden', host: 'unverified' } }],
        ['no limit at all: the least id', `UPDATE core.apps SET requests_per_minute = NULL WHERE project_id = '${PROJECT}'`,
            { app: { appId: FIRST, requestsPerMinute: null }, clear: { app: 'forbidden', host: 'unverified' } }],
        ['every app approved, none forbidding', `UPDATE core.apps SET clear_policy = 'on_request', clear_approval = 'approved' WHERE mcp_client_id = '${TEST_CLIENT_ID}'`,
            { app: { appId: FIRST, requestsPerMinute: null }, clear: { app: 'on_request', host: 'approved' } }],
        ['none left', `UPDATE core.apps SET deleted_at = created_at, deleted_by = '${OWNER}' WHERE mcp_client_id = '${TEST_CLIENT_ID}' AND deleted_at IS NULL`,
            { app: null, clear: { app: null, host: 'unverified' } }],
    ];
    for (const [what, change, host] of cases) {
        if (change !== '') await s.sql.unsafe(change);
        const { read, scans } = await admitted(mcp, 'edge-mcp');
        assert.deepEqual(hostOf(read), host, what);
        assert.equal(scans.length, 1, `${what}: one scan of core.apps, ${JSON.stringify(scans)}`);
    }
});

test('the REST edge\'s search admission reads no app: its statement names none, and its host\'s app and levels are none', async () => {
    const { read, text, scans } = await admitted(rest, 'edge-rest');
    assert.deepEqual(hostOf(read), { app: null, clear: null });
    assert.doesNotMatch(text, /core\.apps/, 'the REST edge\'s statement: no app read');
    assert.deepEqual(scans, [], 'and no scan of core.apps in its plan');
    const hosted = await admitted(mcp, 'edge-mcp');
    assert.match(hosted.text, /clear_approval/, 'the control: the hosted MCP\'s names its host\'s approval');
});
