// GET /v1/credentials/current through the whole binding over a live Postgres: what a session says of itself -- its kind, its subject,
// that its row binds it to a client's key, its end -- and what an API key says of itself, each off its row: its id, its app, its
// project, its two cones, its operations, the clear its three levels allow family by family and its read cone's, the names' families
// its project releases to a model, its end and its lineage, never its holder or anything of its secret. Every answer is the declared
// Credential. One statement, no lock; a credential holds only with its proof, signed here by the client's key (testing/harness.ts), and
// none is 401 client_proof_missing before any statement.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateClientKey } from '../../../../packages/client/src/index.ts';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import { EXIT_FAMILIES } from '../../../../packages/masker-wire/src/index.ts';
import { Credential } from '../../../../packages/surface/src/index.ts';
import { apiKeyWorld, newClientKey, type ClientKey, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { releaseNames } from '../repositories/testing/releaseSwitches.ts';
import { CREDENTIAL_LIMITS } from './credentialLimits.ts';
import { createCredentialRoute } from './credentialRoute.ts';
import { REQUEST_PROOF_HEADER, createRequestProofVerifier } from './requestProof.ts';
import { CONFIGURED_ORIGINS, refusal, rows, startHarness, type Harness, type HeldKey } from './testing/harness.ts';
import { checkRefusal } from './testing/refusals.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
let app = '';
let forbidding = '';
const PATH = '/v1/credentials/current';
const WAITS = { timeout: 30_000 };

before(async () => {
    h = await startHarness();
    const w = rows(h);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    await w.space('prj', 'second');
    keys = apiKeyWorld(h.scratch);
    await keys.admin('prj', 'admin', 'owner');
    app = await keys.app('prj');
    forbidding = await keys.app('prj', { clearPolicy: 'forbidden' });
});
after(async () => { await h?.close(); });

/** The product's statements since the log was cleared, the driver's own read of the array types aside. */
const statements = () => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

/** A key of the project, held by the administrator, created a second before the harness's instant. */
function key(spec: Partial<Parameters<typeof keys.key>[0]> = {}): Promise<WrittenKey> {
    return keys.key({ projectId: 'prj', appId: app, heldBy: 'admin', spaceIds: ['default'], operations: ['ingest'], createdAt: new Date(h.clock.now() - 1_000), ...spec });
}

/** The route, asked with the headers given: the reply, its statements and its outcome. */
async function ask(headers: Record<string, string>, signer?: ClientKey | null) {
    h.log.clear();
    const reply = await h.request('GET', PATH, { headers, ...(signer === undefined ? {} : { proof: signer === null ? false as const : { key: signer.privateJwk } }) });
    return { ...reply, statements: statements(), outcome: h.answered.at(-1)?.outcome };
}
const asKey = (k: WrittenKey, signer: ClientKey | null = k.client) => ask({ authorization: `Bearer ${k.bearer}` }, signer);

test('a session says it is a session, its own subject, that its row binds it to a client\'s key, and its end: one statement, the declared Credential', WAITS, async () => {
    const bearer = await h.bearerFor('owner');
    const reply = await ask({ authorization: `Bearer ${bearer}` });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    const body = reply.body as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), ['bound', 'expiresAt', 'kind', 'sessionUse', 'subject']);
    assert.deepEqual([body.kind, body.subject, body.bound, body.sessionUse], ['session', 'owner', true, 'data']);
    assert.deepEqual(reply.outcome, { kind: 'session' }, 'no line of the log names the subject');
    const admin = await h.signIn('owner', { use: 'admin' });
    const adminReply = await ask({ authorization: `Bearer ${admin.bearer}` });
    assert.equal((adminReply.body as Record<string, unknown>).sessionUse, 'admin', 'an administrator\'s says so');
    assert.ok(Credential.safeParse(body).success, 'the declared Credential takes it');
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    assert.match(reply.statements[0], /"authentication_sessions"/);
});

test('a key says what it may do, each off its row: its id, app, project, Spaces, operations, clear, end and lineage, and nothing of its holder or its secret', WAITS, async () => {
    const k = await key({ spaceIds: ['second', 'default'], operations: ['search', 'ingest'], expiresAt: new Date(h.clock.now() + 86_400_000) });
    const reply = await asKey(k);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.deepEqual(reply.body, {
        kind: 'api_key', bound: true, keyId: k.keyId, appId: app, projectId: 'prj', spaces: ['second', 'default'], readSpaces: [], operations: ['search', 'ingest'],
        clear: 'on_request', readClear: 'forbidden', families: exitsBy(() => []), release: { PERSON: 'forbidden', ORGANIZATION: 'forbidden', LOCATION: 'forbidden' },
        expiresAt: new Date(h.clock.now() + 86_400_000).toISOString(), lineageId: k.keyId, sessionUse: null,
    });
    assert.ok(Credential.safeParse(reply.body).success, 'the declared Credential takes it');
    const text = JSON.stringify(reply.body);
    assert.ok(!text.includes('admin') && !text.includes(k.bearer.slice('gbk_'.length)), 'neither the holder nor the secret');
    assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
    assert.match(reply.statements[0], /"api_keys"/);
    assert.doesNotMatch(reply.statements[0], /\bfor (share|update|no key update|key share)\b/i);
    assert.deepEqual(reply.outcome, { kind: 'api_key', keyId: k.keyId });
});

// @lesson -- red with a key's answer silent on its read cone or its level (credentialRoute.ts, keyAnswer), and with the read cone's clear
// said as its own level alone: a key whose own level forbids the clear told on_request for what its read cone reads.
test('@lesson a key says its read cone and the clear of what it reads there, where its clear meets the cone\'s level: forbidden by either, on_request only where both let it out; one statement all the same', WAITS, async () => {
    const told = async (spec: Partial<Parameters<typeof keys.key>[0]>) => {
        const reply = await asKey(await key(spec));
        assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
        assert.ok(Credential.safeParse(reply.body).success, 'the declared Credential takes it');
        const { spaces, readSpaces, clear, readClear } = reply.body as Record<string, unknown>;
        return { spaces, readSpaces, clear, readClear };
    };
    assert.deepEqual(await told({ readSpaceIds: ['second', 'default'] }), { spaces: ['default'], readSpaces: ['second', 'default'], clear: 'on_request', readClear: 'forbidden' },
        'its read cone under its default level');
    assert.deepEqual(await told({ readSpaceIds: ['second'], readClearPolicy: 'on_request' }), { spaces: ['default'], readSpaces: ['second'], clear: 'on_request', readClear: 'on_request' },
        'given on_request, as its clear');
    assert.deepEqual(await told({ readSpaceIds: ['second'], readClearPolicy: 'on_request', clearPolicy: 'forbidden' }),
        { spaces: ['default'], readSpaces: ['second'], clear: 'forbidden', readClear: 'forbidden' }, 'its own level forbidding, the cone\'s clear held too');
    assert.deepEqual(await told({ appId: forbidding, readSpaceIds: ['second'], readClearPolicy: 'on_request' }),
        { spaces: ['default'], readSpaces: ['second'], clear: 'forbidden', readClear: 'forbidden' }, 'its app\'s forbidding');
});

/** Each family's exit, forbidden by the levels `by` names for it, else on request. */
const exitsBy = (by: (family: string) => readonly string[]) => Object.fromEntries(EXIT_FAMILIES.map((family) => [family,
    by(family).length === 0 ? { exit: 'on_request' } : { exit: 'forbidden', by: by(family) }]));

test('the clear a key says is its levels\' intersection, family by family: forbidden by its app, by itself, by its project\'s switches or, an mcp_client app\'s key, by its host no administrator approved, each family naming the levels that forbid it, and no family let out is forbidden; one statement all the same', WAITS, async () => {
    const byApp = await key({ appId: forbidding });
    const byKey = await key({ clearPolicy: 'forbidden' });
    const neither = await key();
    const told = async (k: WrittenKey) => {
        const reply = await asKey(k);
        assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
        assert.ok(Credential.safeParse(reply.body).success, 'the declared Credential takes it');
        const { clear, families } = reply.body as { clear: string; families: unknown };
        return { clear, families };
    };
    assert.deepEqual(await told(byApp), { clear: 'forbidden', families: exitsBy(() => ['app']) });
    assert.deepEqual(await told(byKey), { clear: 'forbidden', families: exitsBy(() => ['key']) });
    assert.deepEqual(await told(neither), { clear: 'on_request', families: exitsBy(() => []) }, 'the control');
    const host = await keys.app('prj');
    await h.scratch.sql`UPDATE core.apps SET kind = 'mcp_client', mcp_client_id = 'https://host.example/client.json', clear_approval = 'unverified' WHERE app_id = ${host}`;
    const byHost = await key({ appId: host });
    assert.deepEqual(await told(byHost), { clear: 'forbidden', families: exitsBy(() => ['host']) }, 'an mcp_client app\'s key, its host unapproved');
    await h.scratch.sql`UPDATE core.apps SET clear_approval = 'approved' WHERE app_id = ${host}`;
    assert.deepEqual(await told(byHost), { clear: 'on_request', families: exitsBy(() => []) }, 'its host approved');
    try {
        await h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES ('prj', 'PERSON', 'forbidden'), ('prj', 'CARD', 'on_request')`;
        assert.deepEqual(await told(neither), { clear: 'on_request', families: exitsBy((family) => (family === 'PERSON' ? ['project'] : [])) }, 'a family its switch forbids');
        assert.deepEqual(await told(byKey), { clear: 'forbidden', families: exitsBy((family) => (family === 'PERSON' ? ['project', 'key'] : ['key'])) });
        await h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy)
            SELECT 'prj', f, 'forbidden' FROM pg_catalog.unnest(${[...EXIT_FAMILIES]}::text[]) AS f ON CONFLICT (project_id, family) DO UPDATE SET clear_policy = 'forbidden'`;
        assert.deepEqual(await told(neither), { clear: 'forbidden', families: exitsBy(() => ['project']) }, 'every switch forbidding, no family let out');
    } finally {
        await h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = 'prj'`;
    }
});

// @lesson -- red with a key's answer silent on its project's release, or saying it of the exit switches (credentialRoute.ts, keyAnswer;
// repositories/apiKeys.ts, readApiKey): a client learns which marked name may pass only after it asked, from marksUnused.
test('@lesson a key says, name\'s family by name\'s family, whether its project releases it to a model: forbidden by default, on_request once its switch is set, whatever the exit switches say; one statement all the same', WAITS, async () => {
    const k = await key();
    const told = async () => {
        const reply = await asKey(k);
        assert.equal(reply.statements.length, 1, reply.statements.join('\n'));
        assert.ok(Credential.safeParse(reply.body).success, 'the declared Credential takes it');
        return (reply.body as { readonly release: unknown }).release;
    };
    assert.deepEqual(await told(), { PERSON: 'forbidden', ORGANIZATION: 'forbidden', LOCATION: 'forbidden' }, 'none released, the default');
    try {
        await releaseNames(h.scratch, 'prj', ['ORGANIZATION']);
        assert.deepEqual(await told(), { PERSON: 'forbidden', ORGANIZATION: 'on_request', LOCATION: 'forbidden' }, 'its switch set');
        await h.scratch.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy) VALUES ('prj', 'ORGANIZATION', 'forbidden')
            ON CONFLICT (project_id, family) DO UPDATE SET clear_policy = 'forbidden'`;
        assert.deepEqual(await told(), { PERSON: 'forbidden', ORGANIZATION: 'on_request', LOCATION: 'forbidden' }, 'its exit switched off: the release as set');
        await releaseNames(h.scratch, 'prj');
        assert.deepEqual(await told(), { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' }, 'every name\'s family released');
    } finally {
        await h.scratch.sql`DELETE FROM core.exit_switches WHERE project_id = 'prj'`;
    }
});

test('a key holds only with its proof: none is 401 client_proof_missing before any statement; another key\'s proof the uniform 401 after the one, its reason client_proof_invalid; a revoked key, an ended one, a holder whose grant is gone, no_live_key', WAITS, async (t: TestContext) => {
    const k = await key();
    const none = await asKey(k, null);
    assert.deepEqual([none.status, none.body, none.statements.length, none.outcome], [401, refusal('client_proof_missing'), 0, { reason: 'client_proof_missing' }]);
    const other = await key();
    const stolen = await asKey(k, other.client);
    assert.deepEqual([stolen.status, stolen.body, stolen.statements.length, stolen.outcome], [401, refusal('unauthorized'), 1, { reason: 'client_proof_invalid' }]);
    const ended = await key({ expiresAt: new Date(h.clock.now()) });
    assert.deepEqual((await asKey(ended)).outcome, { reason: 'no_live_key' });
    await keys.admin('prj', 'leaving', 'owner');
    const held = await key({ heldBy: 'leaving' });
    assert.equal((await asKey(held)).status, 200, 'the control, while the grant holds');
    await h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = 'owner' WHERE project_id = 'prj' AND subject = 'leaving'`;
    assert.deepEqual((await asKey(held)).outcome, { reason: 'no_live_key' });
    assert.equal((await asKey(k)).status, 200, 'the control, before the revocation');
    await keys.revoke(k.keyId, new Date(h.clock.now()));
    const revoked = await asKey(k);
    assert.deepEqual([revoked.status, revoked.outcome], [401, { reason: 'no_live_key' }]);
    t.diagnostic('each 401 is the one unauthorized, its reason the outcome\'s alone');
});

test('a bearer of no credential\'s shape is 401 before any statement, a stored digest presented as the bearer among them; an edge credential is its own 401', WAITS, async () => {
    const k = await key();
    const [{ token_hash: stored }] = await h.scratch.sql<Array<{ token_hash: string }>>`SELECT token_hash FROM core.api_keys WHERE key_id = ${k.keyId}`;
    for (const bearer of [stored, `gbk_${stored}`, `gbk_${'A'.repeat(42)}`, 'not a credential']) {
        const reply = await ask({ authorization: `Bearer ${bearer}` }, k.client);
        assert.deepEqual([reply.status, reply.body, reply.statements.length, reply.outcome], [401, refusal('unauthorized'), 0, { reason: 'malformed_bearer' }], bearer);
    }
    const edge = await ask({ authorization: `Bearer gbe_${'A'.repeat(43)}` });
    assert.deepEqual([edge.status, edge.body, edge.statements.length], [401, refusal('unbound_credential_edge_only'), 0]);
});

test('a statement that fails for a while is 503 unavailable with Retry-After, which the operation declares: a session\'s and a key\'s', async () => {
    // A client of a server that is not there: its connection refused, a failure that may clear.
    const unreachable = connectDatabase('postgresql://postgres@127.0.0.1:1/postgres', { max: 1 });
    try {
        const route = createCredentialRoute({ database: unreachable, verifyRequestProof: createRequestProofVerifier({ origins: CONFIGURED_ORIGINS, now: h.clock.now }), now: () => h.clock.now() });
        const signer = newClientKey();
        for (const bearer of [`gbs_${'A'.repeat(43)}`, `gbk_${'A'.repeat(43)}`]) {
            const headers = { authorization: `Bearer ${bearer}`, [REQUEST_PROOF_HEADER]: await h.proofFor(bearer, 'GET', PATH, { key: signer.privateJwk }) };
            const answer = await route.handle({ method: 'GET', target: PATH, headers, params: {}, query: {}, fields: null, body: undefined, peer: null, address: null, signal: new AbortController().signal, timeLeft: () => 20_000 });
            assert.deepEqual([answer.status, answer.headers?.['retry-after'], (answer.body as { code: string }).code], [503, '5', 'unavailable'], headers.authorization);
            // As the harness holds every refusal of the listeners: a problem of the table, a code its operation declares.
            checkRefusal('GET', PATH, answer.status, 'application/problem+json', answer.body);
        }
    } finally {
        await unreachable.close();
    }
});

test('a session\'s bearer without its client\'s key spends nothing of the session\'s limit: with another key\'s proof it spends that key\'s, and the holder\'s bucket stays whole', WAITS, async (t: TestContext) => {
    const limited = await startHarness();
    t.after(() => limited.close());
    await rows(limited).user('member');
    const { bearer, key } = await limited.signIn('member');
    const get = async (signer: HeldKey) => {
        const reply = await limited.request('GET', '/v1/credentials/current', { headers: { authorization: `Bearer ${bearer}` }, proof: { key: signer }, signal: t.signal });
        return [reply.status, limited.answered.at(-1)?.outcome];
    };
    const stranger = await generateClientKey();
    for (let i = 0; i < CREDENTIAL_LIMITS.credential.burst; i++) assert.deepEqual(await get(stranger), [401, { reason: 'client_proof_invalid' }], `another key ${i + 1}`);
    assert.deepEqual(await get(stranger), [429, { reason: 'rate_limited' }], 'another key, past its own burst');
    assert.deepEqual(await get(key), [200, { kind: 'session' }], 'the holder, at the same instant');
});

test('a key\'s bearer without its client\'s key spends nothing of the key\'s limit: with no proof it is refused before the limit, with another key\'s proof it spends that key\'s', WAITS, async (t: TestContext) => {
    const k = await key();
    const get = async (signer: ClientKey | null) => {
        const reply = await h.request('GET', PATH, { headers: { authorization: `Bearer ${k.bearer}` }, proof: signer === null ? false : { key: signer.privateJwk }, signal: t.signal });
        return [reply.status, h.answered.at(-1)?.outcome];
    };
    for (let i = 0; i <= CREDENTIAL_LIMITS.credential.burst; i++) assert.deepEqual(await get(null), [401, { reason: 'client_proof_missing' }], `unproved ${i + 1}`);
    const stranger = newClientKey();
    for (let i = 0; i < CREDENTIAL_LIMITS.credential.burst; i++) assert.deepEqual(await get(stranger), [401, { reason: 'client_proof_invalid' }], `another key ${i + 1}`);
    assert.deepEqual(await get(stranger), [429, { reason: 'rate_limited' }], 'another key, past its own burst');
    // The holder, with its own proof, at the same instant: its bucket whole.
    assert.equal((await get(k.client))[0], 200);
});
