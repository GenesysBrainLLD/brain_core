// @lesson: a transient failure of the statement a served route of a project's administration makes is answered 503 unavailable with its
// Retry-After (answers.ts, statementFailure), which its operation declares: the harness holds every refusal to the codes its operation
// declares (testing/refusals.ts, checkRefusal), as a client's SDK reads them in the served document. The failure is made, never timed: the route's
// statement waits on a lock this suite holds, seen in pg_locks, and is cancelled there, 57014, a code a retry may answer
// (services/core/src/repositories/statementFailures.ts). Each route that makes a statement is asked, the discovery and the two creations
// with them, and none writes anything; the masker's certificates make no statement, and the sealed ingest, whose statements follow its
// envelope's, declares it.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { generateReplyKey } from '../../../../packages/client/src/index.ts';
import { SERVICE_IDENTITY } from '../../../../packages/masker-wire/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { insertEdgeChild } from '../repositories/testing/edgeCredentials.ts';
import { RETRY_AFTER_SECONDS } from './problem.ts';
import { servedDeclaration } from './surface.ts';
import { ORIGIN, refusal, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';
import { heldWaiters } from '../repositories/testing/waits.ts';

let h: Harness;
const PRJ = projectIdOf('unavailable');
const SPACE = spaceIdOf('s1');
const OWNER = 'owner-unavailable';
let app = '';
let target = '';
let revoked = '';
let adopted = '';
let read = '';

before(async () => {
    h = await startHarness();
    const world = rows(h);
    const keys = apiKeyWorld(h.scratch);
    await world.project(PRJ, OWNER);
    await world.space(PRJ, SPACE);
    await world.member(PRJ, SPACE, OWNER);
    app = await keys.app(PRJ);
    target = await keys.app(PRJ);
    const key = async () => (await keys.key({ projectId: PRJ, appId: app, heldBy: OWNER, spaceIds: [SPACE], createdAt: new Date(h.clock.now()) })).keyId;
    read = await key();
    revoked = await key();
    adopted = await key();
});
after(async () => { await h?.close(); });

const newOperation = () => randomUUID();
const auth = (bearer: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${bearer}`, ...extra });

/** A delegation's body for `path`: a new client key, and its proof over the request of the session `bearer`. */
function bound(bearer: string, path: string, scope: Record<string, unknown> = {}): Record<string, unknown> {
    const client = newTestKey();
    return { ...scope, clientKey: client.jwk, clientKeyProof: keyProofOf(client, { method: 'POST', htu: `${ORIGIN}${path}`, iat: Math.floor(h.clock.now() / 1000), bearer }) };
}

/** A request of an operation, and the table of `core` its statement waits on while this suite holds it. */
type Asked = { readonly operationId: string; readonly table: string; readonly send: (bearer: string) => Promise<Reply> };

const get = (path: () => string) => (bearer: string) => h.request('GET', path(), { headers: auth(bearer) });
const named = (path: () => string) => (bearer: string) => h.request('POST', path(), { headers: auth(bearer), body: { subject: 'person-unavailable' } });
/** A proposal of `identity`'s erasure, its reply key a new one. */
const proposal = (identity: string) => async (bearer: string) => h.request('POST', `/v1/projects/${PRJ}/erasure-proposals`, {
    headers: auth(bearer), body: { identity, replyKey: (await generateReplyKey()).publicJwk },
});

/** The edge's list as the masker asks it, for a child of the owner's session made here: the caller's statement, then the page's. */
const edgeList = async () => {
    const { bearer: mother } = await h.signIn(OWNER);
    const [held] = await h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
    const bearer = `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;
    await insertEdgeChild(h.database.db, held!.session_id, { tokenHash: bearerSecretHash(bearer), subject: OWNER, createdAt: new Date(h.clock.now()), expiresAt: new Date(h.clock.now() + 900_000) });
    const credentialDigest = createHash('sha256').update(bearer, 'utf8').digest('hex');
    return h.request('POST', '/v1/edge/identity-list', {
        service: SERVICE_IDENTITY.masker, body: { credentialDigest, audience: 'edge-rest', projectId: PRJ, limit: null, cursor: null, clear: false, pairs: 0 },
    });
};

const READS: readonly Asked[] = [
    { operationId: 'listApps', table: 'apps', send: get(() => `/v1/projects/${PRJ}/apps`) },
    { operationId: 'getApp', table: 'apps', send: get(() => `/v1/projects/${PRJ}/apps/${app}`) },
    { operationId: 'listKeys', table: 'api_keys', send: get(() => `/v1/projects/${PRJ}/keys`) },
    { operationId: 'getKey', table: 'api_keys', send: get(() => `/v1/projects/${PRJ}/keys/${read}`) },
    { operationId: 'listProjects', table: 'project_admins', send: get(() => '/v1/projects') },
    { operationId: 'listAdministrators', table: 'project_admins', send: get(() => `/v1/projects/${PRJ}/administrators`) },
    { operationId: 'listMembers', table: 'cluster_members', send: get(() => `/v1/projects/${PRJ}/spaces/${SPACE}/members`) },
    { operationId: 'proposeErasure', table: 'entity_identity', send: proposal('a'.repeat(16)) },
    { operationId: 'listErasures', table: 'person_erasures', send: get(() => `/v1/projects/${PRJ}/erasures`) },
    { operationId: 'getErasure', table: 'person_erasures', send: get(() => `/v1/projects/${PRJ}/erasures/era_${'a'.repeat(32)}`) },
    { operationId: 'getErasureRecipients', table: 'person_erasures', send: get(() => `/v1/projects/${PRJ}/erasures/era_${'a'.repeat(32)}/recipients`) },
    { operationId: 'getPolicy', table: 'exit_switches', send: get(() => `/v1/projects/${PRJ}/policy`) },
    {
        operationId: 'listIdentities', table: 'entity_identity',
        send: async (bearer) => h.request('POST', `/v1/projects/${PRJ}/identity-lists`, { headers: auth(bearer), body: { replyKey: (await generateReplyKey()).publicJwk } }),
    },
    { operationId: 'internalEdgeListIdentities', table: 'entity_identity', send: () => edgeList() },
];

const WRITES: readonly Asked[] = [
    {
        operationId: 'createApp', table: 'apps',
        send: (bearer) => h.request('POST', `/v1/projects/${PRJ}/apps`, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { name: 'An app', kind: 'agent' } }),
    },
    { operationId: 'updateApp', table: 'apps', send: (bearer) => h.request('PATCH', `/v1/projects/${PRJ}/apps/${target}`, { headers: auth(bearer, { 'if-match': '*' }), body: { name: 'Renamed' } }) },
    { operationId: 'deleteApp', table: 'apps', send: (bearer) => h.request('DELETE', `/v1/projects/${PRJ}/apps/${target}`, { headers: auth(bearer) }) },
    { operationId: 'revokeKey', table: 'api_keys', send: (bearer) => h.request('DELETE', `/v1/projects/${PRJ}/keys/${revoked}`, { headers: auth(bearer) }) },
    {
        operationId: 'createKey', table: 'api_keys',
        send: (bearer) => h.request('POST', `/v1/projects/${PRJ}/keys`, {
            headers: auth(bearer, { 'idempotency-key': newOperation() }), body: bound(bearer, `/v1/projects/${PRJ}/keys`, { appId: app, spaces: [SPACE], operations: ['ingest'] }),
        }),
    },
    {
        operationId: 'adoptKey', table: 'api_keys',
        send: (bearer) => h.request('POST', `/v1/projects/${PRJ}/keys/${adopted}/adoptions`, {
            headers: auth(bearer, { 'idempotency-key': newOperation() }), body: bound(bearer, `/v1/projects/${PRJ}/keys/${adopted}/adoptions`),
        }),
    },
    { operationId: 'revokeKeysHeldBy', table: 'api_keys', send: (bearer) => h.request('POST', `/v1/projects/${PRJ}/key-revocations`, { headers: auth(bearer), body: { heldBy: OWNER } }) },
    {
        operationId: 'createProject', table: 'authentication_sessions',
        send: (bearer) => h.request('POST', '/v1/projects', { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { name: 'A project' } }),
    },
    {
        operationId: 'createSpace', table: 'project_admins',
        send: (bearer) => h.request('POST', `/v1/projects/${PRJ}/spaces`, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { name: 'A Space' } }),
    },
    { operationId: 'updateProject', table: 'projects', send: (bearer) => h.request('PATCH', `/v1/projects/${PRJ}`, { headers: auth(bearer), body: { recordExtraction: false } }) },
    { operationId: 'putPolicy', table: 'exit_switches', send: (bearer) => h.request('PUT', `/v1/projects/${PRJ}/policy`, { headers: auth(bearer), body: { families: { PHONE: 'forbidden' } } }) },
    { operationId: 'addAdministrator', table: 'project_admins', send: named(() => `/v1/projects/${PRJ}/administrators`) },
    // The caller's read, before the project's lock of identities: the classes' four writes.
    ...([['linkIdentities', 'identity-links', { identity: 'a'.repeat(16), other: 'b'.repeat(16) }], ['vetoIdentities', 'identity-vetoes', { identity: 'a'.repeat(16), other: 'b'.repeat(16) }],
        ['unmergeIdentities', 'identity-unmerges', { members: ['a'.repeat(16)], generation: 0 }], ['removeUnmerge', 'identity-unmerge-removals', { unmerge: 1, generation: 0 }]] as const).map(([operationId, path, body]) => ({
        operationId, table: 'project_admins', send: (bearer: string) => h.request('POST', `/v1/projects/${PRJ}/${path}`, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body }),
    })),
    // The killer's statement, which the caller's read before it is not: it alone writes the audit.
    { operationId: 'removeAdministrator', table: 'audit_logs', send: named(() => `/v1/projects/${PRJ}/administrator-removals`) },
    { operationId: 'addMember', table: 'cluster_members', send: named(() => `/v1/projects/${PRJ}/spaces/${SPACE}/members`) },
    { operationId: 'removeMember', table: 'cluster_members', send: named(() => `/v1/projects/${PRJ}/spaces/${SPACE}/member-removals`) },
    {
        operationId: 'confirmErasure', table: 'person_erasures',
        send: (bearer) => h.request('POST', `/v1/projects/${PRJ}/erasures`, {
            headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { identity: 'a'.repeat(16), generation: 0, identities: ['a'.repeat(16)] },
        }),
    },
];

/** The backend of this suite's database that waits on a lock of `core.<table>`, once one does; bounded by the test. */
async function waitingOn(t: TestContext, table: string): Promise<number> {
    for (;;) {
        const found = (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.relation === `core.${table}`);
        if (found.length > 0) {
            assert.equal(found.length, 1, `one statement waits on core.${table}`);
            return found[0]!.pid;
        }
        if (t.signal.aborted) throw new Error(`no statement waited on core.${table}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/**
 * What `asked` is answered once its statement, waiting on the ACCESS EXCLUSIVE lock this suite holds on its table, is seen
 * waiting and cancelled; the lock let go once the answer is in, so that nothing of the request runs past it.
 */
async function cancelledWhileWaiting(t: TestContext, asked: Asked, bearer: string): Promise<Reply> {
    const held = await h.scratch.sql.reserve();
    try {
        await held`BEGIN`;
        await held.unsafe(`LOCK TABLE core.${asked.table} IN ACCESS EXCLUSIVE MODE`);
        const reply = asked.send(bearer);
        reply.catch(() => {});
        const pid = await waitingOn(t, asked.table);
        await h.scratch.sql`SELECT pg_catalog.pg_cancel_backend(${pid})`;
        return await reply;
    } finally {
        await held`ROLLBACK`;
        held.release();
    }
}

/** The answer each operation of `cases` gives once its statement is cancelled: 503 unavailable, its Retry-After, the cancel's code in its outcome. */
async function eachUnavailable(t: TestContext, cases: readonly Asked[]): Promise<void> {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    for (const asked of cases) {
        const reply = await cancelledWhileWaiting(t, asked, bearer);
        assert.deepEqual([reply.status, reply.body, reply.headers.get('retry-after')], [503, refusal('unavailable'), String(RETRY_AFTER_SECONDS)], asked.operationId);
        assert.equal((h.answered.at(-1)?.outcome as { code?: unknown } | undefined)?.code, '57014', `${asked.operationId}: the cancel's code`);
    }
}

test('a read whose statement is cancelled while it waits: 503 unavailable, its Retry-After, and the code declared -- the apps\', the keys\', the discovery, the people\'s, an erasure\'s', async (t) => {
    await eachUnavailable(t, READS);
});

test('a proposal\'s second statement, the masked passages\', cancelled while it waits: 503 unavailable and the code declared, as its first', async (t) => {
    const identity = 'b'.repeat(16);
    await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${PRJ}, ${identity}, 'name', 'PERSON', ${identity.repeat(4)})`;
    await eachUnavailable(t, [{ operationId: 'proposeErasure', table: 'passages', send: proposal(identity) }]);
});

/** What a write of this suite could have written. */
const written = async () => (await h.scratch.sql`SELECT
    (SELECT count(*)::int FROM core.apps) AS apps, (SELECT count(*)::int FROM core.apps WHERE deleted_at IS NOT NULL) AS removed,
    (SELECT count(*)::int FROM core.apps WHERE revision > 1) AS updated, (SELECT count(*)::int FROM core.api_keys) AS keys,
    (SELECT count(*)::int FROM core.api_keys WHERE revoked_at IS NOT NULL) AS revoked, (SELECT count(*)::int FROM core.projects) AS projects,
    (SELECT count(*)::int FROM core.clusters) AS spaces, (SELECT count(*)::int FROM core.users) AS accounts, (SELECT count(*)::int FROM core.audit_logs) AS audit,
    (SELECT count(*)::int FROM core.project_admins WHERE revoked_at IS NULL) AS grants, (SELECT count(*)::int FROM core.cluster_members WHERE deleted_at IS NULL) AS members,
    (SELECT count(*)::int FROM core.exit_switches) AS switches`)[0];

test('a write whose statement is cancelled while it waits: 503 unavailable, the code declared, and nothing written -- an app created, updated or removed; a key issued, revoked or adopted; the keys a subject holds; a project, a Space; a project\'s settings and its policy; an administrator or a member added or removed; an erasure confirmed', async (t) => {
    const before = await written();
    await eachUnavailable(t, WRITES);
    assert.deepEqual(await written(), before, 'nothing written');
});

test('every operation of the keys, the apps and the projects, of the settings, of the people, of the classes, of the erasure and of the policy served is asked here but three: the masker\'s certificates, which make no statement and declare no 503; the sealed ingest; and the edge\'s list, the masker\'s route, whose statements are its internal call\'s, asked here; the last two declare it', () => {
    const served = (servedDeclaration().operations as Array<Record<string, unknown>>).filter((o) => ['4-bis/1', 'IR-2', 'people', 'classes', 'erasure', 'policy'].includes(String(o['x-gb-unit'])) && o['x-gb-stability'] !== 'planned');
    const declared = (operationId: string) => (served.find((o) => o.operationId === operationId)?.['x-gb-errors'] as string[] | undefined) ?? [];
    const asked = [...READS, ...WRITES].map((a) => a.operationId);
    assert.deepEqual(served.map((o) => String(o.operationId)).sort(), [...asked, 'getMaskerCertificates', 'ingestMemory', 'edgeListIdentities'].sort());
    for (const operationId of [...asked, 'ingestMemory', 'edgeListIdentities']) assert.ok(declared(operationId).includes('unavailable'), `${operationId} declares 503 unavailable`);
    assert.ok(!declared('getMaskerCertificates').includes('unavailable'), 'no statement, no 503 of one');
});
