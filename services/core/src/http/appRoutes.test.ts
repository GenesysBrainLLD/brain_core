// The apps' routes (appRoutes.ts) through the real boundary, on the composition's public listener (testing/harness.ts), with the harness's
// real request proofs and refusals' check, on Postgres:
//   - a creation: 201, its row and one audit line; asked again with its key, the same app; another request under the key 422; a dry run;
//   - the caller's refusals in their order; another key's proof, every write writing nothing, and its control;
//   - the reads: a page by its keyset, LIMIT n+1, the next cursor; an app read, a removed one absent;
//   - an update on If-Match: none 428, another revision 412, the revision moved by one, its audit line;
//   - a host's approval for the clear: its line in the statement that changes it, on the database's clock, none asked again, for an
//     agent's app or a caller that may not, two at once each their own; at a revision its app no longer holds 412, an agent's 400;
//   - a removal: a tombstone, its keys revoked in the same statement, asked again 204, a key of a removed app holding nowhere.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaitsReach, waitsOf } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readSpaceWriteFactsOfKeys } from '../repositories/spaceWriteFacts.ts';
import { createApp, updateApp } from '../repositories/apps.ts';
import { readApiKey } from '../repositories/apiKeys.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { generateClientKey } from '../../../../packages/client/src/index.ts';
import { projectIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { refusal, rows, startHarness, type Harness, type ProofChoice } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const PRJ = projectIdOf('apps');
const OTHER = projectIdOf('apps-other');
const OWNER = 'owner-apps';
const ADMIN = 'admin-apps';
const MEMBER = 'member-apps';
const OUTSIDER = 'outsider-apps';

before(async () => {
    h = await startHarness();
    keys = apiKeyWorld(h.scratch);
    const world = rows(h);
    await world.project(PRJ, OWNER);
    await world.project(OTHER, 'owner-apps-other');
    await world.space(PRJ, 's1');
    await world.member(PRJ, 's1', MEMBER);
    await world.user(OUTSIDER);
    await keys.admin(PRJ, ADMIN, OWNER);
});
after(async () => { await h?.close(); });

/** A new operation's key: a lowercase UUIDv4, as the clients mint it. */
const newOperation = () => randomUUID();

const bearerHeaders = (bearer: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${bearer}`, ...extra });

async function create(bearer: string, body: Record<string, unknown>, options: { readonly operation?: string; readonly project?: string; readonly query?: string; readonly proof?: ProofChoice } = {}) {
    return h.request('POST', `/v1/projects/${options.project ?? PRJ}/apps${options.query ?? ''}`, {
        headers: bearerHeaders(bearer, { 'idempotency-key': options.operation ?? newOperation() }), body,
        ...(options.proof === undefined ? {} : { proof: options.proof }),
    });
}

const counts = async () => {
    const [{ apps, audit }] = await h.scratch.sql<Array<{ apps: number; audit: number }>>`
        SELECT (SELECT count(*)::int FROM core.apps) AS apps, (SELECT count(*)::int FROM core.audit_logs WHERE target_collection = 'apps') AS audit`;
    return { apps, audit };
};

test('an administrator\'s session creates an app: 201, its row and one audit line; asked again with its key, the same app and nothing more; another request under the key, 422', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const before = await counts();
    const operation = newOperation();
    const body = { name: 'Agent one', kind: 'agent', limits: { requestsPerMinute: 120 } };
    const created = await create(bearer, body, { operation });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const app = created.body as Record<string, unknown>;
    assert.match(String(app.appId), /^app_[a-f0-9]{24}$/);
    assert.deepEqual({ ...app, appId: 'x', createdAt: 'x' }, {
        appId: 'x', name: 'Agent one', kind: 'agent', mcpClientId: null, clear: 'on_request', approval: null, limits: { requestsPerMinute: 120 }, revision: 1, createdAt: 'x',
    });
    assert.deepEqual(await counts(), { apps: before.apps + 1, audit: before.audit + 1 });
    const [line] = await h.scratch.sql`SELECT actor_kind, actor_id, action, target_doc_path FROM core.audit_logs WHERE target_doc_path = ${`apps:${String(app.appId)}`}`;
    assert.deepEqual({ ...line }, { actor_kind: 'subject', actor_id: OWNER, action: 'app_created', target_doc_path: `apps:${String(app.appId)}` });
    const again = await create(bearer, body, { operation });
    assert.deepEqual([again.status, again.body], [201, app], 'the same app');
    assert.deepEqual(await counts(), { apps: before.apps + 1, audit: before.audit + 1 }, 'nothing written twice');
    const another = await create(bearer, { ...body, name: 'Agent two' }, { operation });
    assert.deepEqual([another.status, another.body], [422, refusal('idempotency_key_reused')]);
    // The same key in another project is another request too.
    const elsewhere = await create((await h.signIn('owner-apps-other', { use: 'admin' })).bearer, body, { operation, project: OTHER });
    assert.equal(elsewhere.status, 201, 'another subject\'s operation is its own');
    // An MCP client names its client id; an agent none.
    const mcp = await create(bearer, { name: 'Host', kind: 'mcp_client', mcpClientId: 'https://host.example/client.json', clear: 'forbidden' });
    assert.equal(mcp.status, 201);
    assert.deepEqual([(mcp.body as Record<string, unknown>).mcpClientId, (mcp.body as Record<string, unknown>).clear, (mcp.body as Record<string, unknown>).approval],
        ['https://host.example/client.json', 'forbidden', 'unverified'], 'its host unverified from its registration');
    for (const wrong of [{ name: 'Host', kind: 'mcp_client' }, { name: 'Agent', kind: 'agent', mcpClientId: 'https://host.example/c.json' },
        { name: 'Host', kind: 'mcp_client', mcpClientId: 'http://host.example/c.json' }, { name: '', kind: 'agent' }, { name: 'A', kind: 'robot' },
        { name: 'A', kind: 'agent', limits: { requestsPerMinute: 0 } }, { name: 'A', kind: 'agent', limits: { burst: 3 } }]) {
        const refused = await create(bearer, wrong);
        assert.equal(refused.status, 400, JSON.stringify(wrong));
        assert.equal((refused.body as Record<string, unknown>).code, 'invalid_request');
    }
});

test('the caller\'s refusals, in their order: the data plane\'s session, a member, an outsider, no project, no operation\'s key; a dry run writes nothing', async () => {
    const before = await counts();
    const body = { name: 'Refused', kind: 'agent' };
    const data = await h.signIn(OWNER);
    assert.deepEqual(((r) => [r.status, r.body])(await create(data.bearer, body)), [403, refusal('admin_session_required')]);
    const member = await h.signIn(MEMBER, { use: 'admin' });
    assert.deepEqual(((r) => [r.status, r.body])(await create(member.bearer, body)), [403, refusal('operation_not_permitted')]);
    const outsider = await h.signIn(OUTSIDER, { use: 'admin' });
    assert.deepEqual(((r) => [r.status, r.body])(await create(outsider.bearer, body)), [403, refusal('not_a_member')]);
    const owner = await h.signIn(OWNER, { use: 'admin' });
    assert.deepEqual(((r) => [r.status, r.body])(await create(owner.bearer, body, { project: projectIdOf('apps-never') })), [404, refusal('project_not_found')]);
    const noKey = await h.request('POST', `/v1/projects/${PRJ}/apps`, { headers: bearerHeaders(owner.bearer), body });
    assert.deepEqual([noKey.status, noKey.body], [400, refusal('idempotency_key_required')]);
    const dry = await create(owner.bearer, body, { query: '?dryRun=true' });
    assert.deepEqual([dry.status, dry.body], [200, { wouldAccept: true }]);
    const dryRefused = await create(data.bearer, body, { query: '?dryRun=true' });
    assert.deepEqual([dryRefused.status, dryRefused.body], [403, refusal('admin_session_required')], 'a dry run is authorized as the write is');
    assert.deepEqual(await counts(), before, 'nothing written');
    // The control: the administrator's session, granted, writes.
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    assert.equal((await create(admin.bearer, body)).status, 201);
});

test('with another key\'s proof every write writes nothing, and no audit line -- a creation, an update, a removal; the control, the key left out of the statement, writes', async () => {
    const { bearer, key } = await h.signIn(OWNER, { use: 'admin' });
    const made = (await create(bearer, { name: 'Target', kind: 'agent' })).body as { appId: string };
    const thief = await generateClientKey();
    const before = await counts();
    const stolenCreate = await create(bearer, { name: 'Thief', kind: 'agent', clear: 'on_request' }, { proof: { key: thief } });
    assert.deepEqual([stolenCreate.status, stolenCreate.body], [401, refusal('unauthorized')]);
    const stolenUpdate = await h.request('PATCH', `/v1/projects/${PRJ}/apps/${made.appId}`, {
        headers: bearerHeaders(bearer, { 'if-match': '1' }), body: { clear: 'on_request', name: 'Thief' }, proof: { key: thief },
    });
    assert.deepEqual([stolenUpdate.status, stolenUpdate.body], [401, refusal('unauthorized')]);
    const stolenDelete = await h.request('DELETE', `/v1/projects/${PRJ}/apps/${made.appId}`, { headers: bearerHeaders(bearer), proof: { key: thief } });
    assert.deepEqual([stolenDelete.status, stolenDelete.body], [401, refusal('unauthorized')]);
    assert.deepEqual(await counts(), before, 'no app, no audit line');
    const [row] = await h.scratch.sql`SELECT name, revision, deleted_at FROM core.apps WHERE app_id = ${made.appId}`;
    assert.deepEqual({ ...row }, { name: 'Target', revision: 1, deleted_at: null });
    assert.equal(h.answered.filter((a) => a.status === 401).slice(-3).every((a) => a.outcome?.reason === 'client_proof_invalid'), true, 'the reason, the outcome\'s');
    // The control: the same statement, the key left out of the session's predicate -- the proof's verification after the statement --,
    // and the stolen bearer writes.
    const tokenHash = bearerSecretHash(bearer);
    const control = await createApp(h.database.db, { tokenHash, at: h.clock.now(), thumbprint: null }, {
        appId: `app_${'c'.repeat(24)}`, projectId: PRJ, name: 'Thief', kind: 'agent', mcpClientId: null, clear: 'on_request', requestsPerMinute: null, at: h.clock.now(),
        operation: { keyDigest: 'd'.repeat(64), fingerprint: 'e'.repeat(64) },
    });
    assert.ok(control.created !== null, 'without the key in the statement, a stolen bearer writes');
    assert.deepEqual(await counts(), { apps: before.apps + 1, audit: before.audit + 1 });
    assert.ok(key.thumbprint !== thief.thumbprint);
});

test('the reads: a page by its keyset, the next cursor; an app read; a removed one absent; a member is operation_not_permitted', async () => {
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    const project = projectIdOf('apps-reads');
    await rows(h).project(project, ADMIN);
    const made: string[] = [];
    for (let i = 0; i < 5; i++) made.push(((await create(bearer, { name: `Reader ${i}`, kind: 'agent' }, { project })).body as { appId: string }).appId);
    made.sort();
    const pages: string[][] = [];
    let cursor: string | null = null;
    do {
        const page = await h.request('GET', `/v1/projects/${project}/apps?limit=2${cursor === null ? '' : `&cursor=${cursor}`}`, { headers: bearerHeaders(bearer) });
        assert.equal(page.status, 200, JSON.stringify(page.body));
        const { data, nextCursor } = page.body as { data: Array<{ appId: string }>; nextCursor: string | null };
        pages.push(data.map((a) => a.appId));
        cursor = nextCursor;
    } while (cursor !== null);
    assert.deepEqual(pages, [made.slice(0, 2), made.slice(2, 4), made.slice(4)]);
    // A data session reads too: a read takes either use.
    const data = await h.signIn(ADMIN);
    const one = await h.request('GET', `/v1/projects/${project}/apps/${made[0]}`, { headers: bearerHeaders(data.bearer) });
    assert.deepEqual([one.status, (one.body as { appId: string }).appId], [200, made[0]]);
    const removed = await h.request('DELETE', `/v1/projects/${project}/apps/${made[0]}`, { headers: bearerHeaders(bearer) });
    assert.equal(removed.status, 204);
    const gone = await h.request('GET', `/v1/projects/${project}/apps/${made[0]}`, { headers: bearerHeaders(bearer) });
    assert.deepEqual([gone.status, gone.body], [404, refusal('app_not_found')]);
    const listed = await h.request('GET', `/v1/projects/${project}/apps`, { headers: bearerHeaders(bearer) });
    assert.deepEqual((listed.body as { data: Array<{ appId: string }> }).data.map((a) => a.appId), made.slice(1));
    const elsewhere = await h.request('GET', `/v1/projects/${PRJ}/apps/${made[1]}`, { headers: bearerHeaders((await h.signIn(OWNER, { use: 'admin' })).bearer) });
    assert.deepEqual([elsewhere.status, elsewhere.body], [404, refusal('app_not_found')], 'an app of another project is none of this one');
    const member = await h.signIn(MEMBER, { use: 'admin' });
    const memberRead = await h.request('GET', `/v1/projects/${PRJ}/apps`, { headers: bearerHeaders(member.bearer) });
    assert.deepEqual([memberRead.status, memberRead.body], [403, refusal('operation_not_permitted')]);
    const badCursor = await h.request('GET', `/v1/projects/${project}/apps?cursor=nothing`, { headers: bearerHeaders(bearer) });
    assert.equal(badCursor.status, 400);
});

test('an update on If-Match: none is 428, another revision 412, a revision moved by one, its audit line; a limit taken away by limits {}', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const made = (await create(bearer, { name: 'Updated', kind: 'agent', limits: { requestsPerMinute: 10 } })).body as { appId: string };
    const patch = (ifMatch: string | undefined, body: Record<string, unknown>) => h.request('PATCH', `/v1/projects/${PRJ}/apps/${made.appId}`, {
        headers: bearerHeaders(bearer, ifMatch === undefined ? {} : { 'if-match': ifMatch }), body,
    });
    assert.deepEqual(((r) => [r.status, r.body])(await patch(undefined, { name: 'x' })), [428, refusal('if_match_required')]);
    assert.deepEqual(((r) => [r.status, r.body])(await patch('2', { name: 'x' })), [412, refusal('revision_mismatch')]);
    assert.deepEqual(((r) => [r.status, r.body])(await patch('W/"1"', { name: 'x' })), [412, refusal('revision_mismatch')]);
    const moved = await patch('"1"', { clear: 'forbidden' });
    assert.equal(moved.status, 200);
    assert.deepEqual([(moved.body as Record<string, unknown>).revision, (moved.body as Record<string, unknown>).clear, (moved.body as Record<string, unknown>).name], [2, 'forbidden', 'Updated']);
    const limitsGone = await patch('2', { limits: {} });
    assert.deepEqual([(limitsGone.body as Record<string, unknown>).revision, (limitsGone.body as Record<string, unknown>).limits], [3, {}]);
    const any = await patch('*', { name: 'Renamed' });
    assert.deepEqual([(any.body as Record<string, unknown>).revision, (any.body as Record<string, unknown>).name], [4, 'Renamed']);
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.audit_logs WHERE action = 'app_updated' AND target_doc_path = ${`apps:${made.appId}`}`;
    assert.equal(n, 3);
    const absent = await h.request('PATCH', `/v1/projects/${PRJ}/apps/app_${'0'.repeat(24)}`, { headers: bearerHeaders(bearer, { 'if-match': '1' }), body: {} });
    assert.deepEqual([absent.status, absent.body], [404, refusal('app_not_found')]);
    const data = await h.signIn(OWNER);
    const dataPatch = await h.request('PATCH', `/v1/projects/${PRJ}/apps/${made.appId}`, { headers: bearerHeaders(data.bearer, { 'if-match': '4' }), body: { name: 'x' } });
    assert.deepEqual([dataPatch.status, dataPatch.body], [403, refusal('admin_session_required')]);
});

/** The database's clock, which stamps an approval's line as it is written. */
const databaseNow = async () => (await h.scratch.sql<Array<{ now: Date }>>`SELECT pg_catalog.clock_timestamp() AS now`)[0]!.now.getTime();

/** An app's lines of its host's approval, the oldest first: who, the state before and after, when, and how long kept. */
async function approvalLines(appId: string) {
    const lines = await h.scratch.sql<Array<{ actor_id: string; before_state: string; after_state: string; occurred_at: Date; expires_at: string }>>`
        SELECT actor_id, before_state, after_state, occurred_at, expires_at::text AS expires_at FROM core.audit_logs
        WHERE action = 'host_approval_changed' AND target_doc_path = ${`apps:${appId}`} ORDER BY occurred_at`;
    return lines.map((line) => ({ ...line }));
}

test('@lesson an MCP host\'s app approved for the clear: by an administrator\'s session, its line in the same statement -- who, when, the state before and after, kept as long as the project --; asked again approved still and no line; taken back, its line; an agent\'s app 400 and nothing written; a key before any statement, the data plane\'s session and a member refused, nothing written', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const host = (await create(bearer, { name: 'Approved host', kind: 'mcp_client', mcpClientId: 'https://approved.example/client.json' })).body as { appId: string; approval: string };
    const agent = (await create(bearer, { name: 'No host', kind: 'agent' })).body as { appId: string; approval: unknown };
    assert.deepEqual([host.approval, agent.approval], ['unverified', null], 'a host unverified from its registration, an agent none');
    const patch = (who: string, appId: string, approval: string) => h.request('PATCH', `/v1/projects/${PRJ}/apps/${appId}`, {
        headers: bearerHeaders(who, { 'if-match': '*' }), body: { approval },
    });
    const told = (reply: { readonly status: number; readonly body: unknown }) => [reply.status, (reply.body as { approval?: string }).approval, (reply.body as { revision?: number }).revision];
    const from = await databaseNow();
    assert.deepEqual(told(await patch(bearer, host.appId, 'approved')), [200, 'approved', 2]);
    const to = await databaseNow();
    const [line] = await approvalLines(host.appId);
    assert.deepEqual({ ...line, occurred_at: undefined }, { actor_id: OWNER, before_state: 'unverified', after_state: 'approved', occurred_at: undefined, expires_at: 'infinity' });
    assert.ok(line!.occurred_at.getTime() >= from && line!.occurred_at.getTime() <= to, 'when, the database\'s clock as the line is written, within its request');
    assert.deepEqual(told(await patch(bearer, host.appId, 'approved')), [200, 'approved', 3]);
    assert.equal((await approvalLines(host.appId)).length, 1, 'asked again, approved still and no line');
    assert.deepEqual(told(await patch(bearer, host.appId, 'unverified')), [200, 'unverified', 4]);
    assert.deepEqual((await approvalLines(host.appId)).map((each) => [each.before_state, each.after_state]), [['unverified', 'approved'], ['approved', 'unverified']], 'taken back, its line');
    // An agent's app has no host to approve: 400, its row and the log as they were.
    const before = await counts();
    const noHost = await patch(bearer, agent.appId, 'approved');
    assert.deepEqual([noHost.status, (noHost.body as { code: string }).code, (noHost.body as { issues: Array<{ path: string }> }).issues.map((issue) => issue.path)],
        [400, 'invalid_request', ['/approval']]);
    const [{ revision, clear_approval: approval }] = await h.scratch.sql<Array<{ revision: number; clear_approval: string | null }>>`
        SELECT revision, clear_approval FROM core.apps WHERE app_id = ${agent.appId}`;
    assert.deepEqual([await counts(), revision, approval], [before, 1, null]);
    // A key's bearer before any statement; the data plane's session and a member by the statement, which writes nothing.
    h.log.clear();
    const keyed = await h.request('PATCH', `/v1/projects/${PRJ}/apps/${host.appId}`, { headers: bearerHeaders(`gbk_${'k'.repeat(43)}`, { 'if-match': '*' }), body: { approval: 'approved' }, proof: false });
    assert.deepEqual([keyed.status, keyed.body, h.log.statements()], [401, refusal('unauthorized'), []], 'an API key');
    const data = await patch((await h.signIn(OWNER)).bearer, host.appId, 'approved');
    const member = await patch((await h.signIn(MEMBER, { use: 'admin' })).bearer, host.appId, 'approved');
    assert.deepEqual([[data.status, data.body], [member.status, member.body]], [[403, refusal('admin_session_required')], [403, refusal('operation_not_permitted')]]);
    assert.deepEqual([await counts(), (await approvalLines(host.appId)).length], [before, 2], 'nothing written');
});

test('an approval at a revision its app no longer holds: an MCP host\'s 412 revision_mismatch, an agent\'s 400, which no revision mends; nothing written', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const host = (await create(bearer, { name: 'Stale host', kind: 'mcp_client', mcpClientId: 'https://stale.example/client.json' })).body as { appId: string };
    const agent = (await create(bearer, { name: 'Stale agent', kind: 'agent' })).body as { appId: string };
    const before = await counts();
    const stale = (appId: string) => h.request('PATCH', `/v1/projects/${PRJ}/apps/${appId}`, { headers: bearerHeaders(bearer, { 'if-match': '"9"' }), body: { approval: 'approved' } });
    const told = (reply: { readonly status: number; readonly body: unknown }) => [reply.status, (reply.body as { code: string }).code];
    assert.deepEqual([told(await stale(host.appId)), told(await stale(agent.appId))], [[412, 'revision_mismatch'], [400, 'invalid_request']]);
    assert.deepEqual(await counts(), before, 'nothing written');
});

// @lesson -- red with an approval's line stamped before it is written, at its statement's or its transaction's start: an update that
// waits on the app's row behind another's open transaction, which approves twice before it commits, would sort between that one's lines.
test('an approval\'s line is stamped on the database\'s clock as it is written: an update waiting on the app behind a transaction that changes its approval twice reads after both, its line from the state they left', { timeout: 60_000 }, async (t: TestContext) => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const host = (await create(bearer, { name: 'Stamped host', kind: 'mcp_client', mcpClientId: 'https://stamped.example/client.json' })).body as { appId: string };
    const proof = { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null };
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let first!: () => void;
    const approvedOnce = new Promise<void>((resolve) => { first = resolve; });
    const holder = h.database.db.transaction(async (tx) => {
        assert.equal((await updateApp(tx, proof, PRJ, host.appId, null, { approval: 'approved' })).updated?.approval, 'approved');
        first();
        await released;
        assert.equal((await updateApp(tx, proof, PRJ, host.appId, null, { approval: 'unverified' })).updated?.approval, 'unverified');
    });
    await approvedOnce;
    const waiting = h.request('PATCH', `/v1/projects/${PRJ}/apps/${host.appId}`, { headers: bearerHeaders(bearer, { 'if-match': '*' }), body: { approval: 'approved' } });
    await waitedOn(t, 1, waiting, 'the approval behind the open transaction');
    await new Promise((resolve) => setTimeout(resolve, 5));
    release();
    await holder;
    assert.equal((await waiting).status, 200);
    const lines = await approvalLines(host.appId);
    assert.deepEqual(lines.map((line) => [line.before_state, line.after_state]), [['unverified', 'approved'], ['approved', 'unverified'], ['unverified', 'approved']],
        'in their order, each from the state the one before left, the last the row\'s');
    const micros = (await h.scratch.sql<Array<{ at: string }>>`SELECT (extract(epoch FROM occurred_at) * 1000000)::pg_catalog.int8::pg_catalog.text AS at
        FROM core.audit_logs WHERE action = 'host_approval_changed' AND target_doc_path = ${`apps:${host.appId}`} ORDER BY occurred_at`).map((line) => BigInt(line.at));
    assert.ok(micros[0]! < micros[1]! && micros[1]! < micros[2]!, `each stamped after the one before, the two of one transaction too: ${micros.join(', ')}`);
});

/** An app's lines but its approvals', the oldest first: the act, the state it keeps, and how long it lives -- a year from its instant, or as long as the project. */
async function appLines(appId: string) {
    const lines = await h.scratch.sql<Array<{ action: string; before_state: string | null; after_state: string | null; life: string }>>`
        SELECT action, before_state, after_state, CASE WHEN expires_at = occurred_at + interval '365 days' THEN 'a year'
            WHEN expires_at = 'infinity'::pg_catalog.timestamptz THEN 'the project''s' ELSE expires_at::pg_catalog.text END AS life
        FROM core.audit_logs WHERE target_doc_path = ${`apps:${appId}`} AND action <> 'host_approval_changed' ORDER BY occurred_at`;
    return lines.map((line) => ({ ...line }));
}

// @lesson -- red with an app's removal writing its line with no state, or ending it a year after its act (apps.ts, auditOf): the removal
// of the app that was its host's narrowest level, which widens the host's level, left nothing of that level in the log, or left it for a
// year where the approvals it widens live as long as the project.
test('@lesson an app\'s removal keeps in its line, written in the statement that removes it, the level and the approval it had: an MCP host\'s level and approval, an agent\'s level; its line lives as long as the project, as the approvals it widens do, its creation\'s and its update\'s a year from their instant', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const made = async (body: Record<string, unknown>) => ((await create(bearer, body)).body as { appId: string }).appId;
    const narrow = await made({ name: 'Narrow host', kind: 'mcp_client', mcpClientId: 'https://narrow.example/client.json', clear: 'forbidden' });
    const approved = await made({ name: 'Approved host', kind: 'mcp_client', mcpClientId: 'https://narrow.example/client.json' });
    const agent = await made({ name: 'Gone agent', kind: 'agent' });
    assert.equal((await h.request('PATCH', `/v1/projects/${PRJ}/apps/${approved}`, { headers: bearerHeaders(bearer, { 'if-match': '*' }), body: { approval: 'approved' } })).status, 200);
    for (const appId of [narrow, approved, agent]) assert.equal((await h.request('DELETE', `/v1/projects/${PRJ}/apps/${appId}`, { headers: bearerHeaders(bearer) })).status, 204);
    const line = (action: string, before: string | null) => ({ action, before_state: before, after_state: null, life: action === 'app_deleted' ? 'the project\'s' : 'a year' });
    assert.deepEqual(await appLines(narrow), [line('app_created', null), line('app_deleted', 'forbidden unverified')], 'the host\'s narrowest level, removed');
    assert.deepEqual(await appLines(approved), [line('app_created', null), line('app_updated', null), line('app_deleted', 'on_request approved')]);
    assert.deepEqual(await appLines(agent), [line('app_created', null), line('app_deleted', 'on_request')], 'an agent: its level alone');
});

// @lesson -- red with an app's update or removal stamped at its transaction's start (apps.ts, auditOf): either, waiting on the app's row
// behind a transaction that changes its host's approval twice, sorted between that transaction's two lines.
test('@lesson an app\'s update and its removal are stamped as their lines are written, as an approval is: each, waiting on the app behind a transaction that changes its approval twice, reads after both, the removal keeping the approval they left', { timeout: 60_000 }, async (t: TestContext) => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const { bearer: admin } = await h.signIn(ADMIN, { use: 'admin' });
    const host = ((await create(bearer, { name: 'Ordered host', kind: 'mcp_client', mcpClientId: 'https://ordered.example/client.json' })).body as { appId: string }).appId;
    const proof = { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null };
    const lines = async () => (await h.scratch.sql<Array<{ action: string; actor_id: string; before_state: string | null; after_state: string | null; at: string }>>`
        SELECT action, actor_id, before_state, after_state, (extract(epoch FROM occurred_at) * 1000000)::pg_catalog.int8::pg_catalog.text AS at
        FROM core.audit_logs WHERE target_doc_path = ${`apps:${host}`} ORDER BY occurred_at`).map((line) => ({ ...line, at: BigInt(line.at) }));
    for (const [what, send, approvals] of [
        ['an update', () => h.request('PATCH', `/v1/projects/${PRJ}/apps/${host}`, { headers: bearerHeaders(admin, { 'if-match': '*' }), body: { name: 'Renamed host' } }), ['approved', 'unverified']],
        ['a removal', () => h.request('DELETE', `/v1/projects/${PRJ}/apps/${host}`, { headers: bearerHeaders(admin) }), ['approved', 'unverified']],
    ] as const) {
        let release!: () => void;
        const released = new Promise<void>((resolve) => { release = resolve; });
        let first!: () => void;
        const approvedOnce = new Promise<void>((resolve) => { first = resolve; });
        const holder = h.database.db.transaction(async (tx) => {
            assert.equal((await updateApp(tx, proof, PRJ, host, null, { approval: approvals[0] })).updated?.approval, approvals[0]);
            first();
            await released;
            assert.equal((await updateApp(tx, proof, PRJ, host, null, { approval: approvals[1] })).updated?.approval, approvals[1]);
        });
        await approvedOnce;
        const waiting = send();
        await waitedOn(t, 1, waiting, `${what} behind the open transaction`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        release();
        await holder;
        assert.ok([200, 204].includes((await waiting).status), what);
        const read = await lines();
        const last = read.at(-1)!;
        const approval = read.filter((line) => line.action === 'host_approval_changed').at(-1)!;
        assert.deepEqual([last.action, last.actor_id], [what === 'an update' ? 'app_updated' : 'app_deleted', ADMIN], `${what}: its line the last written`);
        assert.ok(approval.at < last.at, `${what}: after the approval it waited for, ${approval.at} < ${last.at}`);
        if (what === 'a removal') assert.equal(last.before_state, 'on_request unverified', 'the removal keeps the approval the transaction left');
    }
});

/** A transaction of the suite's that holds the app's row with a write of its own until released: an update, or a removal. */
async function holdingTheApp(appId: string, write: 'update' | 'removal'): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await (write === 'update'
            ? tx`UPDATE core.apps SET revision = revision + 1, name = 'Moved' WHERE app_id = ${appId}`
            : tx`UPDATE core.apps SET deleted_at = greatest(now(), created_at), deleted_by = ${OWNER} WHERE app_id = ${appId}`);
        taken();
        await released;
    });
    await held;
    return { release: async () => { release(); await done; } };
}

// @lesson -- red with an update that waited on its app's row behind another write answering from the snapshot it took before the wait:
// 412 revision_mismatch for an app a removal took meanwhile, whose revision was the one If-Match named. Its current revision is read
// under the row's lock, in the branch that wrote nothing, at no statement more.
test('an update that waited on its app\'s row: behind a removal, 404 app_not_found, never 412 for the revision it named; behind another update, 412 (the control); each wait read on the server', async (t) => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const answers: unknown[] = [];
    for (const write of ['update', 'removal'] as const) {
        const made = (await create(bearer, { name: `Raced ${write}`, kind: 'agent' })).body as { appId: string };
        const other = await holdingTheApp(made.appId, write);
        let pending: Promise<Awaited<ReturnType<typeof h.request>>>;
        try {
            pending = h.request('PATCH', `/v1/projects/${PRJ}/apps/${made.appId}`, { headers: bearerHeaders(bearer, { 'if-match': '"1"' }), body: { name: 'Mine' } });
            await heldWaitsReach(t, h.scratch.sql, h.scratch.name, 1, 'the update, on the app\'s row', pending);
        } finally {
            await other.release();
        }
        const reply = await pending;
        const [{ name }] = await h.scratch.sql<Array<{ name: string }>>`SELECT name FROM core.apps WHERE app_id = ${made.appId}`;
        answers.push([write, reply.status, (reply.body as { code: string }).code, name]);
    }
    // The answer, and the name the row keeps: the other write's, never this update's.
    assert.deepEqual(answers, [['update', 412, 'revision_mismatch', 'Moved'], ['removal', 404, 'app_not_found', 'Raced removal']]);
});

// What makes a removal repeatable (packages/surface/src/operations/administration.ts, deleteApp), the clients sending it again on a 503 or
// a lost answer: asked again it writes nothing -- no tombstone moved, no key revoked again, no second line.
test('a removal: a tombstone and its keys revoked in the same statement, asked again 204 and nothing written, its row, its keys and its one line as the first left them; its creation asked again 422; a key of a removed app holds nowhere, in the request\'s statement and at the commit, even one the removal did not revoke', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const operation = newOperation();
    const made = (await create(bearer, { name: 'Removed', kind: 'agent' }, { operation })).body as { appId: string };
    // The control: the creation asked again while the app lives, the same app.
    assert.deepEqual([(await create(bearer, { name: 'Removed', kind: 'agent' }, { operation })).status], [201]);
    const at = new Date(h.clock.now() - 60_000);
    const k1 = await keys.key({ projectId: PRJ, appId: made.appId, heldBy: ADMIN, spaceIds: ['s1'], createdAt: at });
    const k2 = await keys.key({ projectId: PRJ, appId: made.appId, heldBy: OWNER, spaceIds: ['s1'], createdAt: at });
    const other = await keys.key({ projectId: PRJ, appId: await keys.app(PRJ), heldBy: OWNER, spaceIds: ['s1'], createdAt: at });
    assert.ok((await readApiKey(h.database.db, k1.proof(h.clock.now()))).key !== null, 'live before');
    const removed = await h.request('DELETE', `/v1/projects/${PRJ}/apps/${made.appId}`, { headers: bearerHeaders(bearer) });
    assert.equal(removed.status, 204);
    assert.deepEqual(h.answered.at(-1)?.outcome, { revoked: true, rows: 2 });
    const revoked = await h.scratch.sql<Array<{ key_id: string; revoked: boolean }>>`SELECT key_id, revoked_at IS NOT NULL AS revoked FROM core.api_keys WHERE key_id IN (${k1.keyId}, ${k2.keyId}, ${other.keyId}) ORDER BY key_id`;
    assert.deepEqual(Object.fromEntries(revoked.map((r) => [r.key_id, r.revoked])), { [k1.keyId]: true, [k2.keyId]: true, [other.keyId]: false });
    const written = async () => ({
        app: await h.scratch.sql`SELECT xmin::text, deleted_at, deleted_by FROM core.apps WHERE app_id = ${made.appId}`,
        keys: await h.scratch.sql`SELECT key_id, xmin::text, revoked_at FROM core.api_keys WHERE app_id = ${made.appId} ORDER BY key_id`,
        lines: (await appLines(made.appId)).filter((line) => line.action === 'app_deleted').length,
    });
    const first = await written();
    assert.equal(first.lines, 1, 'the removal\'s line');
    const again = await h.request('DELETE', `/v1/projects/${PRJ}/apps/${made.appId}`, { headers: bearerHeaders(bearer) });
    assert.equal(again.status, 204);
    assert.deepEqual(h.answered.at(-1)?.outcome, { revoked: false, rows: 0 });
    assert.deepEqual(await written(), first, 'asked again, nothing written: its row, its keys and its one line as the first left them');
    // Its creation asked again, the same request under the same key: the app it named is gone, and the key can make it no more.
    const recreated = await create(bearer, { name: 'Removed', kind: 'agent' }, { operation });
    assert.deepEqual([recreated.status, recreated.body], [422, refusal('idempotency_key_reused')]);
    const absent = await h.request('DELETE', `/v1/projects/${PRJ}/apps/app_${'0'.repeat(24)}`, { headers: bearerHeaders(bearer) });
    assert.deepEqual([absent.status, absent.body], [404, refusal('app_not_found')]);
    // A key the removal did not see -- one issued while it ran, written here by hand after it --: no revocation, and it holds nowhere.
    const late = await keys.key({ projectId: PRJ, appId: made.appId, heldBy: OWNER, spaceIds: ['s1'], createdAt: at });
    const lateLive = await keys.key({ projectId: PRJ, appId: (await h.scratch.sql<Array<{ app_id: string }>>`SELECT app_id FROM core.apps WHERE app_id <> ${made.appId} AND project_id = ${PRJ} AND deleted_at IS NULL LIMIT 1`)[0]!.app_id, heldBy: OWNER, spaceIds: ['s1'], createdAt: at });
    assert.equal((await readApiKey(h.database.db, late.proof(h.clock.now()))).key, null, 'the request\'s statement: no key of a removed app holds');
    assert.ok((await readApiKey(h.database.db, lateLive.proof(h.clock.now()))).key !== null, 'the control: a key of a live app holds');
    const atCommit = async (keyId: string) => h.database.db.transaction(async (tx) => (await readSpaceWriteFactsOfKeys(tx, { projectId: PRJ, clusterId: 's1' }, [keyId], h.clock.now)).keys.get(keyId)!.holds);
    assert.equal(await atCommit(late.keyId), false, 'the commit: no key of a removed app holds');
    assert.equal(await atCommit(lateLive.keyId), true, 'the control at the commit');
});

// @lesson -- red with the update's read under lock taken for every caller the update does not write for -- one it refuses among them --,
// or FOR NO KEY UPDATE: a member's refused update locks the app's row and waits behind a key's issue or a job's commit, which hold it FOR
// SHARE. It is taken FOR SHARE, for an administrator alone.
test('an update the statement does not admit locks nothing, and no update that writes nothing waits behind a FOR SHARE of the app: a member and a data session 403, an administrator\'s stale If-Match 412, each answered while the share is held', async (t) => {
    const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const member = (await h.signIn(MEMBER, { use: 'admin' })).bearer;
    const data = (await h.signIn(OWNER)).bearer;
    const patch = (bearer: string, appId: string, ifMatch: string) => h.request('PATCH', `/v1/projects/${PRJ}/apps/${appId}`, { headers: bearerHeaders(bearer, { 'if-match': ifMatch }), body: { name: 'Not mine' } });
    // Refused: no lock on the row (its xmax untouched).
    const free = (await create(owner, { name: 'Unlocked', kind: 'agent' })).body as { appId: string };
    const refused = [await patch(member, free.appId, '"1"'), await patch(data, free.appId, '"1"')].map((r) => [r.status, (r.body as { code: string }).code]);
    const [{ xmax }] = await h.scratch.sql<Array<{ xmax: string }>>`SELECT xmax::text AS xmax FROM core.apps WHERE app_id = ${free.appId}`;
    assert.deepEqual([refused, xmax], [[[403, 'operation_not_permitted'], [403, 'admin_session_required']], '0']);
    // Behind a share: each answered while it is held, no wait read on the server.
    const shared = (await create(owner, { name: 'Shared', kind: 'agent' })).body as { appId: string };
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: (pid: number) => void;
    const held = new Promise<number>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await tx`SELECT 1 FROM core.apps WHERE app_id = ${shared.appId} FOR SHARE`;
        taken((await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`)[0]!.pid);
        await released;
    });
    const holder = await Promise.race([held, done.then(() => { throw new Error('the share ended before it was held'); })]);
    const answers: unknown[] = [];
    try {
        for (const [bearer, ifMatch] of [[member, '"1"'], [owner, '"9"']] as const) {
            const pending = patch(bearer, shared.appId, ifMatch);
            let settled = false;
            pending.then(() => { settled = true; }, () => { settled = true; });
            for (;;) {
                if (settled) break;
                const waits = await waitsOf(h.scratch.sql, [holder]);
                if (waits.length > 0) throw new Error(`an update that writes nothing waited behind a share of its app: ${JSON.stringify(waits)}`);
                if (t.signal.aborted) throw new Error('the test ran out of time');
            }
            const r = await pending;
            answers.push([r.status, (r.body as { code: string }).code]);
        }
    } finally {
        release();
        await done;
    }
    assert.deepEqual(answers, [[403, 'operation_not_permitted'], [412, 'revision_mismatch']]);
});

/** The backends of the scratch database that wait on a lock, each with the backends it waits for, as the server shows them. */
async function lockWaits(): Promise<Array<{ readonly pid: number; readonly blockedBy: number[]; readonly query: string }>> {
    const waiters = await heldWaiters(h.scratch.sql, h.scratch.name);
    const blockers = await h.scratch.sql<Array<{ pid: number; blockedBy: number[] }>>`SELECT pid, pg_catalog.pg_blocking_pids(pid) AS "blockedBy"
        FROM pg_catalog.pg_stat_activity WHERE pid = ANY (${waiters.map((w) => w.pid)}::int[])`;
    return waiters.map((w) => ({ pid: w.pid, blockedBy: blockers.find((b) => b.pid === w.pid)?.blockedBy ?? [], query: w.query.slice(0, 40) }));
}

/** Resolves with the waits once `n` backends wait on a lock, on the server's word; rejects if `pending` settles first. */
async function waitedOn(t: TestContext, n: number, pending: Promise<unknown>, what: string): Promise<Awaited<ReturnType<typeof lockWaits>>> {
    let settled = false;
    pending.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const waits = await lockWaits();
        if (waits.length >= n) return waits;
        if (settled) throw new Error(`${what}: answered without waiting`);
        if (t.signal.aborted) throw new Error(`${what}: the test ran out of time waiting for the wait`);
    }
}

test('@lesson two approvals at once, the second behind the first\'s lock on the app\'s row: the same asked twice, one line, the second reading the first\'s approval after its wait; opposite ones, a line each, each naming the state the other left, read in their order ending at the row; each wait read on the server', async (t) => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const host = (await create(bearer, { name: 'Raced host', kind: 'mcp_client', mcpClientId: 'https://raced.example/client.json' })).body as { appId: string };
    const patch = (approval: string) => h.request('PATCH', `/v1/projects/${PRJ}/apps/${host.appId}`, { headers: bearerHeaders(bearer, { 'if-match': '*' }), body: { approval } });
    const atOnce = async (first: string, second: string) => {
        const other = await holdingTheApp(host.appId, 'update');
        const pending: Array<Promise<Awaited<ReturnType<typeof h.request>>>> = [];
        try {
            pending.push(patch(first));
            await waitedOn(t, 1, pending[0]!, 'the first approval');
            pending.push(patch(second));
            await waitedOn(t, 2, pending[1]!, 'the second approval');
        } finally {
            await other.release();
        }
        return (await Promise.all(pending)).map((reply) => [reply.status, (reply.body as { approval: string }).approval]);
    };
    assert.deepEqual(await atOnce('approved', 'approved'), [[200, 'approved'], [200, 'approved']]);
    assert.deepEqual((await approvalLines(host.appId)).map((line) => [line.before_state, line.after_state]), [['unverified', 'approved']], 'the same twice, one line');
    assert.deepEqual(await atOnce('unverified', 'approved'), [[200, 'unverified'], [200, 'approved']]);
    assert.deepEqual((await approvalLines(host.appId)).map((line) => [line.before_state, line.after_state]),
        [['unverified', 'approved'], ['approved', 'unverified'], ['unverified', 'approved']], 'opposite ones, a line each, in the order they took the row');
    const [{ approval }] = await h.scratch.sql<Array<{ approval: string }>>`SELECT clear_approval AS approval FROM core.apps WHERE app_id = ${host.appId}`;
    assert.equal(approval, 'approved', 'the second\'s, the last to commit');
});

// @lesson -- red with a creation that lost the race to its operation reading the winner's row again and no caller, its caller read by the
// statement that met the conflict, on that statement's snapshot from before its wait at the operation's index: a caller that logged out,
// lost its grant or saw its project tombstoned in that wait answered the winner's app, 201, or 422 for another request. The read again
// carries the caller, the creation statement's own, and the caller is answered first.
test('a creation that lost the race to its operation, its caller changed while it waited at the operation\'s index: answered as its first read would answer it now -- logged out 401, its grant revoked 403, its project tombstoned 404 --, for the same request and another; unchanged, the winner\'s app, and 422 for another request; the loser writes nothing; each wait read on the server', async (t) => {
    const answers: Record<string, unknown> = {};
    let made = 0;
    for (const change of ['unchanged', 'logged out', 'grant revoked', 'project tombstoned'] as const) {
        for (const request of ['the same request', 'another request'] as const) {
            // A project of its own, its caller an administrator by a live grant, signed in for the administrator's use.
            const projectId = projectIdOf(`apps-raced-${++made}`);
            const owner = `owner-apps-raced-${made}`;
            const caller = `admin-apps-raced-${made}`;
            await rows(h).project(projectId, owner);
            await keys.admin(projectId, caller, owner);
            const { bearer } = await h.signIn(caller, { use: 'admin' });
            const operation = newOperation();
            // The first held at its INSERT's foreign key by the suite's lock on the project's row, its row written and not committed; the
            // second waits on that row at the operation's index; the caller changes; the first commits, the tombstone with it.
            let release!: () => void;
            const released = new Promise<void>((resolve) => { release = resolve; });
            let taken!: (holder: { readonly tx: typeof h.scratch.sql; readonly pid: number }) => void;
            const held = new Promise<{ readonly tx: typeof h.scratch.sql; readonly pid: number }>((resolve) => { taken = resolve; });
            const done = h.scratch.sql.begin(async (tx) => {
                await tx`SELECT 1 FROM core.projects WHERE project_id = ${projectId} FOR UPDATE`;
                const [{ pid }] = await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`;
                taken({ tx: tx as unknown as typeof h.scratch.sql, pid });
                await released;
            });
            const holder = await held;
            let winner!: ReturnType<typeof create>;
            let loser!: ReturnType<typeof create>;
            let waits: Awaited<ReturnType<typeof lockWaits>> = [];
            try {
                winner = create(bearer, { name: 'Raced', kind: 'agent' }, { operation, project: projectId });
                await waitedOn(t, 1, winner, 'the first, at its foreign key');
                loser = create(bearer, { name: request === 'another request' ? 'Raced again' : 'Raced', kind: 'agent' }, { operation, project: projectId });
                waits = await waitedOn(t, 2, loser, 'the second, at the operation\'s index');
                if (change === 'logged out') assert.equal((await h.request('DELETE', '/v1/sessions/current', { headers: bearerHeaders(bearer) })).status, 204);
                if (change === 'grant revoked') await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${projectId} AND subject = ${caller}`;
                if (change === 'project tombstoned') await holder.tx`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${projectId}`;
            } finally {
                release();
                await done;
            }
            const [won, lost] = [await winner, await loser];
            // The waits as the server showed them: the first behind the suite's lock, the second behind the first.
            const atTheKey = waits.find((w) => w.blockedBy.includes(holder.pid));
            const atTheIndex = waits.find((w) => atTheKey !== undefined && w.blockedBy.includes(atTheKey.pid));
            assert.ok(atTheKey !== undefined && atTheIndex !== undefined, `${change}, ${request}: ${JSON.stringify(waits)}`);
            const [{ apps, audit }] = await h.scratch.sql<Array<{ apps: number; audit: number }>>`SELECT
                (SELECT count(*)::int FROM core.apps WHERE project_id = ${projectId}) AS apps,
                (SELECT count(*)::int FROM core.audit_logs WHERE project_id = ${projectId} AND target_collection = 'apps') AS audit`;
            answers[`${change}, ${request}`] = {
                winner: won.status, loser: [lost.status, (lost.body as { code?: string }).code ?? ((lost.body as { appId?: string }).appId === (won.body as { appId?: string }).appId ? 'the winner\'s app' : 'another app')],
                written: [apps, audit],
            };
        }
    }
    const one = [1, 1];
    assert.deepEqual(answers, {
        'unchanged, the same request': { winner: 201, loser: [201, 'the winner\'s app'], written: one },
        'unchanged, another request': { winner: 201, loser: [422, 'idempotency_key_reused'], written: one },
        'logged out, the same request': { winner: 201, loser: [401, 'unauthorized'], written: one },
        'logged out, another request': { winner: 201, loser: [401, 'unauthorized'], written: one },
        'grant revoked, the same request': { winner: 201, loser: [403, 'not_a_member'], written: one },
        'grant revoked, another request': { winner: 201, loser: [403, 'not_a_member'], written: one },
        'project tombstoned, the same request': { winner: 201, loser: [404, 'project_not_found'], written: one },
        'project tombstoned, another request': { winner: 201, loser: [404, 'project_not_found'], written: one },
    });
});
