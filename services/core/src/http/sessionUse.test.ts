// A session's use on every operation the composition's listeners serve that takes a session (x-gb-session-use,
// packages/surface/src/operations/), each through the real boundary with its proof. The table is the served document's: an operation
// this suite has no request for fails it. An administration write (`admin`) with the data plane's session: 403 admin_session_required,
// nothing written; the data plane (`data`) with an administrator's session: 403 data_session_required, nothing read -- a job's state
// and an edge token (the sealed ingest's is tools/sealed/'s); each beside its control. A read of the administration, a logout and a
// rotation (`any`) with either; and an exchange presented again with another use mints a session bound to the honest client's key,
// of no use without its private key (services/core/src/http/authenticationExchange.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey, type TestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { generateClientKey, generateReplyKey } from '../../../../packages/client/src/index.ts';
import { OPENED_TOOL_NAMES, toolOperationId } from '../../../../packages/masker-wire/src/tools.ts';
import { apiKeyWorld, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { servedDeclaration } from './surface.ts';
import { ORIGIN, refusal, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const PRJ = projectIdOf('session-use');
const SPACE = spaceIdOf('s1');
const OWNER = 'owner-session-use';
/** An identity of the project, which a proposal and a confirmation name, and an erasure of it confirmed, which its state's read finds. */
const IDENTITY = 'a'.repeat(16);
/** Another identity of the project, the other a veto's request names. */
const OTHER_IDENTITY = 'b'.repeat(16);
const ERASURE = `era_${'a'.repeat(32)}`;
let app = '';
let held: WrittenKey;
/** The Spaces and projects a deletion's request makes before it is sent, each its own. */
let made = 0;

before(async () => {
    h = await startHarness();
    keys = apiKeyWorld(h.scratch);
    const world = rows(h);
    await world.project(PRJ, OWNER);
    await world.space(PRJ, SPACE);
    await world.member(PRJ, SPACE, OWNER);
    app = await keys.app(PRJ);
    held = await keys.key({ projectId: PRJ, appId: app, heldBy: OWNER, spaceIds: [SPACE], createdAt: new Date(h.clock.now()) });
    for (const identity of [IDENTITY, OTHER_IDENTITY]) {
        await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${PRJ}, ${identity}, 'name', 'PERSON', ${identity.repeat(4)})`;
    }
    await h.scratch.sql`INSERT INTO core.person_erasures (project_id, erasure_id, generation, identity, identities, confirmed_by, confirmed_at, idempotency_key_digest,
        request_fingerprint, available_at) VALUES (${PRJ}, ${ERASURE}, 0, ${IDENTITY}, ${h.scratch.sql.json([IDENTITY])}, ${OWNER}, now(), ${'0'.repeat(64)}, ${'0'.repeat(64)}, now())`;
});
after(async () => { await h?.close(); });

const newOperation = () => randomUUID();
const seconds = () => Math.floor(h.clock.now() / 1000);
const auth = (bearer: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${bearer}`, ...extra });

/** A body that binds a new client key, with that key's proof over the request `bearer` makes to `target`. */
function bound(bearer: string, target: string, scope: Record<string, unknown> = {}): Record<string, unknown> {
    const key: TestKey = newTestKey();
    return { ...scope, clientKey: key.jwk, clientKeyProof: keyProofOf(key, { method: 'POST', htu: `${ORIGIN}${target}`, iat: seconds(), bearer }) };
}

type Driven = (bearer: string) => Promise<Reply>;

/** A request of each operation the listeners serve that takes a session, valid but for its session's use: what each would answer. */
const REQUESTS: Readonly<Record<string, Driven>> = {
    createApp: (bearer) => h.request('POST', `/v1/projects/${PRJ}/apps`, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { name: 'An app', kind: 'agent' } }),
    updateApp: (bearer) => h.request('PATCH', `/v1/projects/${PRJ}/apps/${app}`, { headers: auth(bearer, { 'if-match': '*' }), body: { name: 'Renamed' } }),
    updateProject: (bearer) => h.request('PATCH', `/v1/projects/${PRJ}`, { headers: auth(bearer), body: { recordExtraction: true } }),
    getPolicy: (bearer) => h.request('GET', `/v1/projects/${PRJ}/policy`, { headers: auth(bearer) }),
    putPolicy: (bearer) => h.request('PUT', `/v1/projects/${PRJ}/policy`, { headers: auth(bearer), body: { families: { EMAIL: 'forbidden' } } }),
    deleteApp: async (bearer) => h.request('DELETE', `/v1/projects/${PRJ}/apps/${await keys.app(PRJ)}`, { headers: auth(bearer) }),
    deleteDocument: (bearer) => h.request('DELETE', `/v1/projects/${PRJ}/spaces/${SPACE}/documents/doc_${'a'.repeat(32)}`, { headers: auth(bearer) }),
    deleteSpace: async (bearer) => {
        const space = spaceIdOf(`gone-${++made}`);
        await rows(h).space(PRJ, space);
        return h.request('DELETE', `/v1/projects/${PRJ}/spaces/${space}`, { headers: auth(bearer) });
    },
    deleteProject: async (bearer) => {
        const project = projectIdOf(`gone-${++made}`);
        await rows(h).project(project, OWNER);
        return h.request('DELETE', `/v1/projects/${project}`, { headers: auth(bearer) });
    },
    listApps: (bearer) => h.request('GET', `/v1/projects/${PRJ}/apps`, { headers: auth(bearer) }),
    createClosingGrant: (bearer) => h.request('POST', `/v1/projects/${PRJ}/closing-grants`, {
        headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { writers: [app, held.lineageId], spaceId: SPACE },
    }),
    listClosingGrants: (bearer) => h.request('GET', `/v1/projects/${PRJ}/closing-grants`, { headers: auth(bearer) }),
    deleteClosingGrant: (bearer) => h.request('DELETE', `/v1/projects/${PRJ}/closing-grants/grt_${'a'.repeat(24)}`, { headers: auth(bearer) }),
    declareType: (bearer) => h.request('POST', `/v1/projects/${PRJ}/types`, { headers: auth(bearer), body: {
        name: 'survey_item', description: 'An item of a survey.', fields: [{ name: 'berth', type: 'string', description: 'The berth.', required: true }],
        unitKey: ['berth'], subject: [['berth']], succession: 'state',
    } }),
    closeType: (bearer) => h.request('POST', `/v1/projects/${PRJ}/types/typ_${'a'.repeat(24)}/state`, { headers: auth(bearer), body: { version: 1, state: 'closed' } }),
    listTypes: (bearer) => h.request('GET', `/v1/projects/${PRJ}/types`, { headers: auth(bearer) }),
    listConversations: (bearer) => h.request('GET', `/v1/projects/${PRJ}/conversations`, { headers: auth(bearer) }),
    getApp: (bearer) => h.request('GET', `/v1/projects/${PRJ}/apps/${app}`, { headers: auth(bearer) }),
    createKey: (bearer) => {
        const target = `/v1/projects/${PRJ}/keys`;
        return h.request('POST', target, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: bound(bearer, target, { appId: app, spaces: [SPACE], operations: ['ingest'] }) });
    },
    revokeKey: async (bearer) => {
        const key = await keys.key({ projectId: PRJ, appId: app, heldBy: OWNER, spaceIds: [SPACE], createdAt: new Date(h.clock.now()) });
        return h.request('DELETE', `/v1/projects/${PRJ}/keys/${key.keyId}`, { headers: auth(bearer) });
    },
    adoptKey: async (bearer) => {
        const key = await keys.key({ projectId: PRJ, appId: app, heldBy: OWNER, spaceIds: [SPACE], createdAt: new Date(h.clock.now()) });
        const target = `/v1/projects/${PRJ}/keys/${key.keyId}/adoptions`;
        return h.request('POST', target, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: bound(bearer, target) });
    },
    revokeKeysHeldBy: (bearer) => h.request('POST', `/v1/projects/${PRJ}/key-revocations`, { headers: auth(bearer), body: { heldBy: 'nobody-session-use' } }),
    listKeys: (bearer) => h.request('GET', `/v1/projects/${PRJ}/keys`, { headers: auth(bearer) }),
    getKey: (bearer) => h.request('GET', `/v1/projects/${PRJ}/keys/${held.keyId}`, { headers: auth(bearer) }),
    createProject: (bearer) => h.request('POST', '/v1/projects', { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { name: 'A project' } }),
    createSpace: (bearer) => h.request('POST', `/v1/projects/${PRJ}/spaces`, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { name: 'A Space' } }),
    listProjects: (bearer) => h.request('GET', '/v1/projects', { headers: auth(bearer) }),
    listSpaces: (bearer) => h.request('GET', `/v1/projects/${PRJ}/spaces`, { headers: auth(bearer) }),
    readChanges: (bearer) => h.request('POST', `/v1/projects/${PRJ}/changes`, { headers: auth(bearer), body: { spaces: [SPACE] } }),
    listAdministrators: (bearer) => h.request('GET', `/v1/projects/${PRJ}/administrators`, { headers: auth(bearer) }),
    addAdministrator: (bearer) => h.request('POST', `/v1/projects/${PRJ}/administrators`, { headers: auth(bearer), body: { subject: 'added-session-use' } }),
    removeAdministrator: (bearer) => h.request('POST', `/v1/projects/${PRJ}/administrator-removals`, { headers: auth(bearer), body: { subject: 'added-session-use' } }),
    listMembers: (bearer) => h.request('GET', `/v1/projects/${PRJ}/spaces/${SPACE}/members`, { headers: auth(bearer) }),
    addMember: (bearer) => h.request('POST', `/v1/projects/${PRJ}/spaces/${SPACE}/members`, { headers: auth(bearer), body: { subject: 'added-session-use' } }),
    removeMember: (bearer) => h.request('POST', `/v1/projects/${PRJ}/spaces/${SPACE}/member-removals`, { headers: auth(bearer), body: { subject: 'added-session-use' } }),
    linkIdentities: (bearer) => h.request('POST', `/v1/projects/${PRJ}/identity-links`, {
        headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { identity: 'a'.repeat(16), other: 'b'.repeat(16) },
    }),
    vetoIdentities: (bearer) => h.request('POST', `/v1/projects/${PRJ}/identity-vetoes`, {
        headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { identity: 'a'.repeat(16), other: 'b'.repeat(16) },
    }),
    unmergeIdentities: (bearer) => h.request('POST', `/v1/projects/${PRJ}/identity-unmerges`, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { members: ['a'.repeat(16)], generation: 0 } }),
    removeUnmerge: (bearer) => h.request('POST', `/v1/projects/${PRJ}/identity-unmerge-removals`, { headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { unmerge: 1, generation: 0 } }),
    proposeErasure: async (bearer) => h.request('POST', `/v1/projects/${PRJ}/erasure-proposals`, {
        headers: auth(bearer), body: { identity: IDENTITY, replyKey: (await generateReplyKey()).publicJwk },
    }),
    confirmErasure: (bearer) => h.request('POST', `/v1/projects/${PRJ}/erasures`, {
        headers: auth(bearer, { 'idempotency-key': newOperation() }), body: { identity: IDENTITY, generation: 0, identities: [IDENTITY] },
    }),
    getErasure: (bearer) => h.request('GET', `/v1/projects/${PRJ}/erasures/${ERASURE}`, { headers: auth(bearer) }),
    getErasureRecipients: (bearer) => h.request('GET', `/v1/projects/${PRJ}/erasures/${ERASURE}/recipients`, { headers: auth(bearer) }),
    deleteConversation: (bearer) => h.request('DELETE', `/v1/projects/${PRJ}/spaces/${SPACE}/conversations/conv_${'c'.repeat(24)}`, { headers: auth(bearer) }),
    deleteMessage: (bearer) => h.request('DELETE', `/v1/projects/${PRJ}/spaces/${SPACE}/conversations/conv_${'c'.repeat(24)}/messages/${'4'.repeat(32)}`, { headers: auth(bearer) }),
    forgetFacts: (bearer) => h.request('POST', `/v1/projects/${PRJ}/spaces/${SPACE}/conversations/conv_${'c'.repeat(24)}/messages/${'4'.repeat(32)}/forget`, {
        headers: auth(bearer), body: { ids: [`8${'0'.repeat(31)}`] },
    }),
    askErasure: (bearer) => h.request('POST', `/v1/projects/${PRJ}/erasure-requests`, { headers: auth(bearer), body: { identity: IDENTITY } }),
    askVeto: (bearer) => h.request('POST', `/v1/projects/${PRJ}/veto-requests`, { headers: auth(bearer), body: { identity: IDENTITY, other: OTHER_IDENTITY } }),
    getPersonRequest: async (bearer) => {
        const asked = await h.request('POST', `/v1/projects/${PRJ}/erasure-requests`, { headers: auth(bearer), body: { identity: IDENTITY } });
        return h.request('GET', `/v1/projects/${PRJ}/person-requests/${(asked.body as { requestId?: string }).requestId ?? `req_${'a'.repeat(24)}`}`, { headers: auth(bearer) });
    },
    listPersonRequests: (bearer) => h.request('GET', `/v1/projects/${PRJ}/person-requests`, { headers: auth(bearer) }),
    closePersonRequest: (bearer) => h.request('POST', `/v1/projects/${PRJ}/person-request-closures`, { headers: auth(bearer), body: { requestId: `req_${'a'.repeat(24)}`, outcome: 'done' } }),
    getJob: (bearer) => h.request('GET', `/v1/projects/${PRJ}/jobs/job_${'a'.repeat(32)}`, { headers: auth(bearer) }),
    listIdentities: async (bearer) => h.request('POST', `/v1/projects/${PRJ}/identity-lists`, { headers: auth(bearer), body: { replyKey: (await generateReplyKey()).publicJwk } }),
    getCurrentCredential: (bearer) => h.request('GET', '/v1/credentials/current', { headers: auth(bearer) }),
    createEdgeToken: async (bearer) => h.request('POST', '/v1/edge-tokens', { headers: auth(bearer), body: { replyKey: (await generateReplyKey()).publicJwk } }),
};

/** The operations that end or rotate the session they are asked with: driven with a fresh session of each use, by `ONCE`. */
const ONCE: Readonly<Record<string, Driven>> = {
    deleteCurrentSession: (bearer) => h.request('DELETE', '/v1/sessions/current', { headers: auth(bearer) }),
    rotateClientKey: async (bearer) => h.request('POST', '/v1/sessions/current/rotations', { headers: auth(bearer), body: await h.rotationBody(bearer, await generateClientKey()), proof: false }),
};

/** The operations whose use is held in their own suites: they seal for the masker, which this harness does not run, or their suite drives them whole. */
const ELSEWHERE: Readonly<Record<string, string>> = {
    ingestMemory: "the sealed ingest, the data plane's: tools/sealed/sealedIngest.test.ts",
    search: "the sealed search, the data plane's: tools/sealed/searchRoute.test.ts",
    createConversation: "a conversation's creation, the data plane's: services/core/src/http/conversationRoutes.test.ts",
    sendMessage: "a turn, sealed, the data plane's: tools/sealed/turnRoute.test.ts",
    readMaskedHistory: "a conversation's masked history, the data plane's: tools/sealed/historyMasked.test.ts",
    readHistory: "a conversation's history, sealed, the data plane's: tools/sealed/historyClear.test.ts",
    ...Object.fromEntries(OPENED_TOOL_NAMES.map((name) => [toolOperationId(name), "an opened tool, sealed, the data plane's: tools/sealed/tools.test.ts"])),
};

/** The served operations that take a session, by their declared use. */
const USES: ReadonlyArray<{ readonly operationId: string; readonly use: string }> = (servedDeclaration().operations as Array<Record<string, unknown>>)
    .filter((o) => o['x-gb-stability'] !== 'planned' && typeof o['x-gb-session-use'] === 'string')
    .map((o) => ({ operationId: String(o.operationId), use: String(o['x-gb-session-use']) }));

const writes = async () => {
    const [counted] = await h.scratch.sql<Array<Record<string, number>>>`SELECT
        (SELECT count(*)::int FROM core.apps) AS apps, (SELECT count(*)::int FROM core.apps WHERE deleted_at IS NOT NULL) AS removed,
        (SELECT count(*)::int FROM core.api_keys) AS keys, (SELECT count(*)::int FROM core.api_keys WHERE revoked_at IS NOT NULL) AS revoked,
        (SELECT count(*)::int FROM core.projects) AS projects, (SELECT count(*)::int FROM core.clusters) AS spaces,
        (SELECT count(*)::int FROM core.project_admins WHERE revoked_at IS NULL) AS grants, (SELECT count(*)::int FROM core.cluster_members WHERE deleted_at IS NULL) AS members,
        (SELECT count(*)::int FROM core.users) AS accounts,
        (SELECT count(*)::int FROM core.audit_logs) AS audit, (SELECT max(revision)::int FROM core.apps) AS revision,
        (SELECT count(*)::int FROM core.exit_switches) AS switches,
        (SELECT count(*)::int FROM core.clusters WHERE deleted_at IS NOT NULL) + (SELECT count(*)::int FROM core.projects WHERE deleted_at IS NOT NULL) AS deleted`;
    return counted;
};

test('every operation the listeners serve that takes a session is driven here by its declared use, or named where it is', () => {
    const driven = new Set([...Object.keys(REQUESTS), ...Object.keys(ONCE), ...Object.keys(ELSEWHERE)]);
    assert.deepEqual(USES.map((o) => o.operationId).filter((id) => !driven.has(id)), [], 'a served operation with no request of this suite');
    assert.deepEqual([...driven].filter((id) => !USES.some((o) => o.operationId === id)), [], 'a request for no served operation');
    assert.deepEqual([...new Set(USES.map((o) => o.use))].sort(), ['admin', 'any', 'data']);
});

test('the data plane\'s session on each administration write: 403 admin_session_required, and nothing written; the administrator\'s session goes past it', async () => {
    const data = await h.signIn(OWNER);
    const admin = await h.signIn(OWNER, { use: 'admin' });
    for (const { operationId } of USES.filter((o) => o.use === 'admin')) {
        const drive = REQUESTS[operationId] as Driven;
        const before = await writes();
        const refused = await drive(data.bearer);
        assert.deepEqual([refused.status, refused.body], [403, refusal('admin_session_required')], operationId);
        const after = await writes();
        // The fixtures a request makes before it is sent -- an app to remove, a key to revoke or adopt -- are the suite's, not the route's.
        assert.deepEqual({
            ...after, apps: after.apps - (operationId === 'deleteApp' ? 1 : 0), keys: after.keys - (operationId === 'revokeKey' || operationId === 'adoptKey' ? 1 : 0),
            spaces: after.spaces - (operationId === 'deleteSpace' ? 1 : 0), projects: after.projects - (operationId === 'deleteProject' ? 1 : 0),
            deleted: after.deleted,
        }, { ...before, deleted: after.deleted }, `${operationId}: nothing written`);
        assert.equal(after.deleted, before.deleted, `${operationId}: nothing marked deleted`);
        const control = await drive(admin.bearer);
        assert.ok(control.status < 400 || (control.body as { code?: string }).code !== 'admin_session_required', `${operationId}: the administrator's session is not refused for its use: ${JSON.stringify(control.body)}`);
    }
});

test('an administrator\'s session on the data plane: 403 data_session_required; the data plane\'s session goes past it', async () => {
    const data = await h.signIn(OWNER);
    const admin = await h.signIn(OWNER, { use: 'admin' });
    const dataOps = USES.filter((o) => o.use === 'data' && o.operationId in REQUESTS).map((o) => o.operationId);
    assert.deepEqual(dataOps.sort(), ['createEdgeToken', 'deleteConversation', 'deleteMessage', 'forgetFacts', 'getJob', 'listConversations', 'listSpaces', 'listTypes', 'readChanges'], 'the data plane driven here');
    for (const operationId of dataOps) {
        const drive = REQUESTS[operationId] as Driven;
        const refused = await drive(admin.bearer);
        assert.deepEqual([refused.status, refused.body], [403, refusal('data_session_required')], operationId);
        const control = await drive(data.bearer);
        assert.notEqual((control.body as { code?: string } | null)?.code, 'data_session_required', `${operationId}: the data plane's session`);
    }
});

test('a read of the administration, a session\'s logout and its rotation take either session', async () => {
    const data = await h.signIn(OWNER);
    const admin = await h.signIn(OWNER, { use: 'admin' });
    for (const { operationId } of USES.filter((o) => o.use === 'any' && o.operationId in REQUESTS)) {
        const drive = REQUESTS[operationId] as Driven;
        for (const [which, session] of [['data', data], ['admin', admin]] as const) {
            const reply = await drive(session.bearer);
            assert.ok([200, 201].includes(reply.status), `${operationId} with the ${which} session: ${JSON.stringify(reply.body)}`);
        }
    }
    assert.deepEqual(USES.filter((o) => o.operationId in ONCE).map((o) => o.use), ['any', 'any']);
    for (const [operationId, drive] of Object.entries(ONCE)) {
        for (const use of ['data', 'admin'] as const) {
            const fresh = await h.signIn(OWNER, { use });
            const reply = await drive(fresh.bearer);
            assert.equal(reply.status, 204, `${operationId} with the ${use} session: ${JSON.stringify(reply.body)}`);
        }
    }
});

test('an exchange presented again with another use mints a session bound to the honest client\'s key, of no use without its private key, in either order', async () => {
    const own = await generateClientKey();
    for (const order of ['captured first', 'honest first'] as const) {
        const subject = `exchanged-${order.split(' ')[0]}-session-use`;
        const captured = await h.exchangeBody(subject);
        const honest = async () => {
            const reply = await h.request('POST', '/v1/sessions', { body: captured.body });
            assert.equal(reply.status, 201, `${order}: the honest exchange, a session minted at each one`);
        };
        if (order === 'honest first') await honest();
        const replayed = await h.request('POST', '/v1/sessions', { body: { ...captured.body, use: 'admin' } });
        assert.equal(replayed.status, 201, JSON.stringify(replayed.body));
        const minted = replayed.body as { bearer: string; use: string };
        assert.equal(minted.use, 'admin', order);
        if (order === 'captured first') await honest();
        const sessions = await h.scratch.sql<Array<{ session_use: string; client_key_thumbprint: string }>>`
            SELECT session_use, client_key_thumbprint FROM core.authentication_sessions WHERE subject = ${subject} ORDER BY session_use`;
        assert.deepEqual(sessions.map((row) => [row.session_use, row.client_key_thumbprint]), [['admin', captured.key.thumbprint], ['data', captured.key.thumbprint]], `${order}: both bound to the honest client's key`);
        // Of no use to whoever holds the bearer and not that key's private half: its own key's proof, or none, 401; the honest key's, the control.
        for (const [what, proof, status] of [['its own key\'s proof', { key: own }, 401], ['no proof', false, 401], ['the honest key\'s proof', { key: captured.key }, 200]] as const) {
            const reply = await h.request('GET', '/v1/projects', { headers: auth(minted.bearer), proof });
            assert.equal(reply.status, status, `${order}: ${what}`);
        }
    }
});
