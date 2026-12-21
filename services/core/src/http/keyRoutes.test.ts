// The keys' routes (keyRoutes.ts) through the real boundary, on the composition's public listener (testing/harness.ts), with the
// harness's real request proofs and refusals' check, on Postgres; a key's own worth read through the served route that answers a
// credential's state (GET /v1/credentials/current), its request proof signed by the client's key the key binds. What the keys hold,
// a test a case: the issue, by an administrator's administrator's session alone, bound to
// the client key it proves; nothing written by a stolen bearer without its proof or with another key's; the rotation by the
// key's holder alone, its scope inherited, once; the adoption under the adopter's custody, a captured one worth nothing; the
// revocations, of a key and of what a subject holds, a caller changed while it waited answered as the killer's statement read it;
// the reads, never a secret, a key of a removed app revoked. The delegation's races -- against the killers, of two replacements, a
// job's commit -- are delegation.test.ts's and delegationKillers.test.ts's; the counts on the socket are keyCounts.test.ts's.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey, type TestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { KEY_SCOPE_FIXED } from '../../../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { operationFingerprint } from './administrationOperation.ts';
import { ORIGIN, refusal, rows, startHarness, type Harness, type ProofChoice, type Reply } from './testing/harness.ts';
import { heldWaiters } from '../repositories/testing/waits.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const PRJ = projectIdOf('keys');
const OTHER = projectIdOf('keys-other');
const [S1, S2] = [spaceIdOf('s1'), spaceIdOf('s2')];
const OWNER = 'owner-keys';
const ADMIN = 'admin-keys';
const SECOND = 'second-keys';
const MEMBER = 'member-keys';
const OUTSIDER = 'outsider-keys';
let app = '';
let otherApp = '';
let secondApp = '';

before(async () => {
    h = await startHarness();
    keys = apiKeyWorld(h.scratch);
    const world = rows(h);
    await world.project(PRJ, OWNER);
    await world.project(OTHER, 'owner-keys-other');
    for (const space of [S1, S2]) await world.space(PRJ, space);
    await world.space(OTHER, S1);
    await world.member(PRJ, S1, MEMBER);
    await world.user(OUTSIDER);
    await keys.admin(PRJ, ADMIN, OWNER);
    await keys.admin(PRJ, SECOND, OWNER);
    app = await keys.app(PRJ);
    secondApp = await keys.app(PRJ);
    otherApp = await keys.app(OTHER);
});
after(async () => { await h?.close(); });

const newOperation = () => randomUUID();
const seconds = () => Math.floor(h.clock.now() / 1000);
const auth = (bearer: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${bearer}`, ...extra });

/** The client key's proof at its issue, for the request to `target` by the session `bearer`. */
const proofOfKey = (key: TestKey, bearer: string, target: string, method = 'POST') => keyProofOf(key, { method, htu: `${ORIGIN}${target}`, iat: seconds(), bearer });

type Issued = { readonly reply: Reply; readonly key: TestKey; readonly body: Record<string, unknown> };

/** A key issued, or asked for, by the session `bearer`: its body the scope given, bound to `key`, a new one unless given, and its proof. */
async function issue(bearer: string, scope: Record<string, unknown> = {}, options: { readonly operation?: string; readonly project?: string; readonly query?: string; readonly key?: TestKey; readonly keyProof?: string; readonly proof?: ProofChoice } = {}): Promise<Issued> {
    const target = `/v1/projects/${options.project ?? PRJ}/keys${options.query ?? ''}`;
    const key = options.key ?? newTestKey();
    const body = { appId: app, spaces: [S1], operations: ['ingest', 'search'], clientKey: key.jwk, clientKeyProof: options.keyProof ?? proofOfKey(key, bearer, target), ...scope };
    const reply = await h.request('POST', target, {
        headers: auth(bearer, { 'idempotency-key': options.operation ?? newOperation() }), body, ...(options.proof === undefined ? {} : { proof: options.proof }),
    });
    return { reply, key, body };
}

/** An adoption of `keyId` by the session `bearer`, bound to `key`, a new one unless given. */
async function adopt(bearer: string, keyId: string, options: { readonly operation?: string; readonly key?: TestKey; readonly proof?: ProofChoice; readonly project?: string } = {}): Promise<Issued> {
    const target = `/v1/projects/${options.project ?? PRJ}/keys/${keyId}/adoptions`;
    const key = options.key ?? newTestKey();
    const body = { clientKey: key.jwk, clientKeyProof: proofOfKey(key, bearer, target) };
    const reply = await h.request('POST', target, {
        headers: auth(bearer, { 'idempotency-key': options.operation ?? newOperation() }), body, ...(options.proof === undefined ? {} : { proof: options.proof }),
    });
    return { reply, key, body };
}

/** A suite's key as the harness holds one: its private JWK. */
const held = (key: TestKey) => ({ ...key.jwk, d: key.d });

/** Whether a key's bearer holds, through the served route that answers a credential's state, its proof signed with `key`. */
async function holds(apiKey: string, key: TestKey): Promise<boolean> {
    h.holdKey(apiKey, held(key));
    const reply = await h.request('GET', '/v1/credentials/current', { headers: auth(apiKey) });
    return reply.status === 200;
}

const counts = async () => {
    const [{ keys: k, audit }] = await h.scratch.sql<Array<{ keys: number; audit: number }>>`
        SELECT (SELECT count(*)::int FROM core.api_keys) AS keys, (SELECT count(*)::int FROM core.audit_logs WHERE target_collection = 'api_keys') AS audit`;
    return { keys: k, audit };
};

const keyRow = async (keyId: string) => {
    const [row] = await h.scratch.sql<Array<{ held_by: string; revoked_at: Date | null; expires_at: Date; created_at: Date; replaces: string | null; replace_kind: string | null; lineage_id: string; client_key_thumbprint: string; token_hash: string }>>`
        SELECT held_by, revoked_at, expires_at, created_at, replaces, replace_kind, lineage_id, client_key_thumbprint, token_hash FROM core.api_keys WHERE key_id = ${keyId}`;
    return row;
};

const created = (reply: Reply) => reply.body as { keyId: string; apiKey: string | null; secretShown: boolean; lineageId: string; replaces: string | null; revokedAt: string | null; expiresAt: string; heldBy: string; clientKeyThumbprint: string; spaces: string[]; replaced?: { keyId: string; revokedAt: string } };

test('an administrator\'s session issues a key bound to the client key it presents and proves: the secret once, its digest alone stored; the key holds with that key\'s proof alone; asked again, the same 201 without the secret; another request under the operation, 422', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const before = await counts();
    const operation = newOperation();
    const first = await issue(bearer, { name: 'Agent', spaces: [S1, S2] }, { operation });
    assert.equal(first.reply.status, 201, JSON.stringify(first.reply.body));
    const key = created(first.reply);
    assert.match(String(key.apiKey), /^gbk_[A-Za-z0-9_-]{43}$/);
    assert.deepEqual([key.secretShown, key.clientKeyThumbprint, key.heldBy, key.lineageId, key.replaces, key.revokedAt, key.spaces],
        [true, first.key.thumbprint, OWNER, key.keyId, null, null, [S1, S2]]);
    assert.equal(Date.parse(key.expiresAt), h.clock.now() + 90 * 86_400_000, 'ninety days by default');
    const row = await keyRow(key.keyId);
    assert.equal(row.token_hash, bearerSecretHash(String(key.apiKey)), 'the digest of the whole bearer');
    const [{ whole }] = await h.scratch.sql<Array<{ whole: string }>>`SELECT row_to_json(k)::text AS whole FROM core.api_keys k WHERE key_id = ${key.keyId}`;
    assert.ok(!whole.includes(String(key.apiKey).slice(4)), 'no column holds the secret');
    assert.deepEqual(await counts(), { keys: before.keys + 1, audit: before.audit + 1 });
    assert.equal(await holds(String(key.apiKey), first.key), true, 'the key holds with its client key\'s proof');
    assert.equal(await holds(String(key.apiKey), newTestKey()), false, 'and with no other');
    const again = await issue(bearer, { name: 'Agent', spaces: [S1, S2] }, { operation, key: first.key });
    assert.equal(again.reply.status, 201);
    assert.deepEqual({ ...created(again.reply) }, { ...key, apiKey: null, secretShown: false }, 'the same key, without its secret');
    assert.deepEqual(await counts(), { keys: before.keys + 1, audit: before.audit + 1 }, 'nothing written twice');
    const another = await issue(bearer, { name: 'Agent', spaces: [S2] }, { operation, key: first.key });
    assert.deepEqual([another.reply.status, another.reply.body], [422, refusal('idempotency_key_reused')]);
});

// @lesson -- red with the read cone's two members in every issue's fingerprint (keyRoutes.ts, createKey): an operation of a body naming
// neither, stored under the fingerprint of the members it names, answered 422 idempotency_key_reused when asked again.
test('@lesson an issue or a rotation naming neither readSpaces nor readClear is fingerprinted by the members it names, and asked again under its operation answers its 201 without the secret; a body naming either is another request under it, 422', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const stored = async (keyId: string) => (await h.scratch.sql<Array<{ fingerprint: string }>>`
        SELECT request_fingerprint AS fingerprint FROM core.api_keys WHERE key_id = ${keyId}`)[0]!.fingerprint;
    const named = (thumbprint: string, replaces: string | null) => operationFingerprint('createKey', [PRJ, app, null, [S1], ['ingest', 'search'], null, thumbprint, null, replaces, null]);
    const operation = newOperation();
    const first = await issue(bearer, {}, { operation });
    const key = created(first.reply);
    assert.equal(await stored(key.keyId), named(first.key.thumbprint, null), 'an issue: the fingerprint of the members it names');
    const again = await issue(bearer, {}, { operation, key: first.key });
    assert.deepEqual([again.reply.status, created(again.reply).keyId, created(again.reply).apiKey], [201, key.keyId, null]);
    for (const readCone of [{ readSpaces: [] }, { readClear: 'forbidden' }]) {
        const other = await issue(bearer, readCone, { operation, key: first.key });
        assert.deepEqual([other.reply.status, other.reply.body], [422, refusal('idempotency_key_reused')], JSON.stringify(readCone));
    }
    const rotation = newOperation();
    const heir = await issue(bearer, { replaces: key.keyId }, { operation: rotation });
    assert.equal(heir.reply.status, 201, JSON.stringify(heir.reply.body));
    assert.equal(await stored(created(heir.reply).keyId), named(heir.key.thumbprint, key.keyId), 'a rotation: the same');
    const replayed = await issue(bearer, { replaces: key.keyId }, { operation: rotation, key: heir.key });
    assert.deepEqual([replayed.reply.status, created(replayed.reply).keyId, created(replayed.reply).apiKey], [201, created(heir.reply).keyId, null]);
    const coned = newOperation();
    const withCone = await issue(bearer, { readSpaces: [S2] }, { operation: coned });
    assert.notEqual(await stored(created(withCone.reply).keyId), operationFingerprint('createKey', [PRJ, app, null, [S1], ['ingest', 'search'], null, withCone.key.thumbprint, null, null, null]),
        'naming a read cone, another fingerprint');
    assert.deepEqual([(await issue(bearer, { readSpaces: [S2] }, { operation: coned, key: withCone.key })).reply.status], [201], 'asked again, its own 201');
});

test('the issue\'s refusals: the data plane\'s session, a member, an outsider; a key without its proof or with one for another request, another key\'s, or a proof of another form; an app of another project, a removed app; a dry run writes nothing', async () => {
    const before = await counts();
    const data = await h.signIn(OWNER);
    assert.deepEqual(((r) => [r.status, r.body])((await issue(data.bearer)).reply), [403, refusal('admin_session_required')]);
    assert.deepEqual(((r) => [r.status, r.body])((await issue((await h.signIn(MEMBER, { use: 'admin' })).bearer)).reply), [403, refusal('operation_not_permitted')]);
    assert.deepEqual(((r) => [r.status, r.body])((await issue((await h.signIn(OUTSIDER, { use: 'admin' })).bearer)).reply), [403, refusal('not_a_member')]);
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    const target = `/v1/projects/${PRJ}/keys`;
    const agent = newTestKey();
    const unproven = [
        'not a proof',
        proofOfKey(agent, bearer, `/v1/projects/${OTHER}/keys`),
        proofOfKey(agent, `gbs_${'x'.repeat(43)}`, target),
        proofOfKey(newTestKey(), bearer, target),
        keyProofOf(agent, { htu: `${ORIGIN}${target}`, iat: seconds() - 120, bearer }),
        keyProofOf(agent, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }, { header: (header) => ({ ...header, typ: 'gbexch-proof+jws' }) }),
    ];
    for (const keyProof of unproven) {
        const refused = await issue(bearer, {}, { key: agent, keyProof });
        assert.equal(refused.reply.status, 400, keyProof.slice(0, 30));
        assert.deepEqual((refused.reply.body as { issues: Array<{ path: string }> }).issues.map((i) => i.path), ['/clientKeyProof']);
    }
    assert.deepEqual(((r) => [r.status, r.body])((await issue(bearer, { appId: otherApp })).reply), [404, refusal('app_not_found')]);
    const removed = await keys.app(PRJ);
    await h.scratch.sql`UPDATE core.apps SET deleted_at = created_at, deleted_by = ${OWNER} WHERE app_id = ${removed}`;
    assert.deepEqual(((r) => [r.status, r.body])((await issue(bearer, { appId: removed })).reply), [404, refusal('app_not_found')]);
    const dry = await issue(bearer, {}, { query: '?dryRun=true' });
    assert.deepEqual([dry.reply.status, dry.reply.body], [200, { wouldAccept: true }]);
    for (const appId of [otherApp, removed]) {
        const dryRefused = await issue(bearer, { appId, spaces: [spaceIdOf('none')] }, { query: '?dryRun=true' });
        assert.deepEqual([dryRefused.reply.status, dryRefused.reply.body], [404, refusal('app_not_found')], 'a dry run refused as its issue is, the app before the Spaces');
    }
    const dryCaller = await issue(data.bearer, { appId: removed }, { query: '?dryRun=true' });
    assert.deepEqual([dryCaller.reply.status, dryCaller.reply.body], [403, refusal('admin_session_required')], 'and its caller first');
    const noKey = await h.request('POST', target, { headers: auth(bearer), body: { appId: app, spaces: [S1], operations: ['ingest'] } });
    assert.deepEqual([noKey.status, noKey.body], [400, refusal('idempotency_key_required')]);
    for (const scope of [{ spaces: [S1, S1] }, { operations: ['ingest', 'ingest'] }, { spaces: ['s/1'] }, { operations: ['admin'] }, { overlapSeconds: 10 }, { expiresAt: new Date(h.clock.now() + 400 * 86_400_000).toISOString() }, { name: '' }]) {
        assert.equal((await issue(bearer, scope)).reply.status, 400, JSON.stringify(scope));
    }
    assert.deepEqual(await counts(), before, 'nothing written');
    // The control: the same session issues.
    assert.equal((await issue(bearer)).reply.status, 201);
});

/** A refusal of a key's Spaces as a person or a model reads it: its code, the positions it names, and whether its detail says their form and no reply names a Space's id. */
const spacesRefusal = (reply: Reply) => {
    const body = reply.body as { code?: string; spacePositions?: number[]; detail?: string };
    return [reply.status, body.code, body.spacePositions, /spacePositions/.test(body.detail ?? '') && /the id the server minted/.test(body.detail ?? '')
        && !/space_[a-f0-9]{24}/.test(JSON.stringify(reply.body))];
};

// @lesson -- red with the issue's statement written without the condition on its Spaces: a key kept a Space no row holds, and so
// a name an administrator wrote stood in a key's Spaces; red with its dry run reading the caller alone, which promised the issue a
// refusal answers. Each refusal names the Spaces by their places in `spaces`, never by their ids.
test('@lesson a key names live Spaces of its project alone: a Space no row holds, another project\'s, one deleted, each beside the project\'s own or alone, 404 space_not_found naming their positions in spaces and their form, nothing written and no audit line, and so its dry run; the control, the project\'s own, issued and its dry run 200', async () => {
    const project = projectIdOf('keys-live');
    const elsewhere = projectIdOf('keys-else');
    const [live, second, gone, theirs, none] = ['live', 'second', 'gone', 'theirs', 'none'].map(spaceIdOf);
    const world = rows(h);
    await world.project(project, OWNER);
    await world.project(elsewhere, 'owner-keys-other');
    for (const space of [live, second, gone]) await world.space(project, space);
    await world.space(elsewhere, theirs);
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${project} AND cluster_id = ${gone}`;
    const appOf = await keys.app(project);
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const before = await counts();
    for (const [what, spaces, positions] of [
        ['a Space no row holds', [none], [0]], ['another project\'s Space', [theirs], [0]], ['a Space deleted', [gone], [0]],
        ['a Space no row holds beside the project\'s own', [live, none], [1]], ['another project\'s beside the project\'s own', [theirs, live], [0]],
        ['two of three', [none, live, gone], [0, 2]],
    ] as const) {
        for (const query of ['', '?dryRun=true']) {
            const refused = await issue(bearer, { appId: appOf, spaces }, { project, query });
            assert.deepEqual(spacesRefusal(refused.reply), [404, 'space_not_found', positions, true], `${what}${query}`);
        }
    }
    assert.deepEqual(await counts(), before, 'nothing written, no audit line');
    const dry = await issue(bearer, { appId: appOf, spaces: [live, second] }, { project, query: '?dryRun=true' });
    assert.deepEqual([dry.reply.status, dry.reply.body], [200, { wouldAccept: true }]);
    const issued = await issue(bearer, { appId: appOf, spaces: [live, second] }, { project });
    assert.equal(issued.reply.status, 201, JSON.stringify(issued.reply.body));
    assert.deepEqual(created(issued.reply).spaces, [live, second]);
});

// @lesson -- red with a rotation's or an adoption's statement copying the old key's Spaces with no condition on them, or answered without
// its refusal: a key written after one of its Spaces was gone still named it; red with the rotation's refusal naming the Spaces by their
// places in the old key's list, where the request writes them in another order.
test('@lesson a rotation and an adoption inherit the old key\'s Spaces only while each is a live Space of the project: one gone, 404 space_not_found naming its position, in the request\'s spaces for a rotation and in the key\'s for an adoption, nothing written and no audit line; the control, a key of live Spaces, rotated, then its heir adopted', async () => {
    const project = projectIdOf('keys-heirs');
    const [live, gone] = ['live', 'gone'].map(spaceIdOf);
    await rows(h).project(project, OWNER);
    for (const space of [live, gone]) await rows(h).space(project, space);
    await keys.admin(project, SECOND, OWNER);
    const appOf = await keys.app(project);
    const holder = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const adopter = (await h.signIn(SECOND, { use: 'admin' })).bearer;
    const both = created((await issue(holder, { appId: appOf, spaces: [live, gone] }, { project })).reply);
    const alone = created((await issue(holder, { appId: appOf, spaces: [live] }, { project })).reply);
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${project} AND cluster_id = ${gone}`;
    const before = await counts();
    const rotated = await issue(holder, { appId: appOf, spaces: [gone, live], replaces: both.keyId }, { project });
    assert.deepEqual(spacesRefusal(rotated.reply), [404, 'space_not_found', [0], true], 'the rotation, the Spaces in another order than the key\'s');
    const adopted = await adopt(adopter, both.keyId, { project });
    assert.deepEqual(spacesRefusal(adopted.reply), [404, 'space_not_found', [1], true], 'the adoption, by the key\'s own list');
    assert.deepEqual(await counts(), before, 'nothing written, no audit line');
    const heir = await issue(holder, { appId: appOf, spaces: [live], replaces: alone.keyId }, { project });
    assert.equal(heir.reply.status, 201, JSON.stringify(heir.reply.body));
    const taken = await adopt(adopter, created(heir.reply).keyId, { project });
    assert.deepEqual([taken.reply.status, created(taken.reply).spaces], [201, [live]], JSON.stringify(taken.reply.body));
});

// @lesson -- red with the Spaces gone named in the order of the Spaces' ids (repositories/delegation.ts, spacesGone), or with the
// rotation's places left in the old key's order or unsorted (keyRoutes.ts): two Spaces gone of a cone not in their ids' order named
// in another order, or by the key's list where the request writes the Spaces in its own.
test('@lesson two Spaces gone of three, the key\'s cone [s3, s1, s2] not in their ids\' order: the issue and its dry run 404 space_not_found at [0, 2]; a rotation asking [s1, s2, s3] and its dry run at [1, 2], their places in its request; the adoption at [0, 2], by the key\'s list; nothing written', async () => {
    const project = projectIdOf('keys-places');
    const [s1, s2, s3] = ['s1', 's2', 's3'].map(spaceIdOf);
    await rows(h).project(project, OWNER);
    for (const space of [s3!, s2!, s1!]) await rows(h).space(project, space);
    await keys.admin(project, SECOND, OWNER);
    const appOf = await keys.app(project);
    const holder = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const adopter = (await h.signIn(SECOND, { use: 'admin' })).bearer;
    const cone = [s3!, s1!, s2!];
    const rotating = created((await issue(holder, { appId: appOf, spaces: cone }, { project })).reply);
    const adopting = created((await issue(holder, { appId: appOf, spaces: cone }, { project })).reply);
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${project} AND cluster_id IN (${s3!}, ${s2!})`;
    const before = await counts();
    for (const query of ['', '?dryRun=true']) {
        const issued = await issue(holder, { appId: appOf, spaces: cone }, { project, query });
        assert.deepEqual(spacesRefusal(issued.reply), [404, 'space_not_found', [0, 2], true], `the issue${query}`);
        const rotated = await issue(holder, { appId: appOf, spaces: [s1!, s2!, s3!], replaces: rotating.keyId }, { project, query });
        assert.deepEqual(spacesRefusal(rotated.reply), [404, 'space_not_found', [1, 2], true], `the rotation, by its request's order${query}`);
    }
    const adopted = await adopt(adopter, adopting.keyId, { project });
    assert.deepEqual(spacesRefusal(adopted.reply), [404, 'space_not_found', [0, 2], true], 'the adoption, by the key\'s list');
    assert.deepEqual(await counts(), before, 'nothing written, no audit line');
});

// @lesson -- red with the issue's statement written without the condition on the read cone, with a refusal naming the places of the wrong
// cone, with the cones' bound left to the database, and with an heir's read cone copied whole or its reply silent on what it dropped.
test('@lesson a key\'s read cone at the route: issued live Space by Space beside its write cone, readClear forbidden unless given; a read Space gone 404 space_not_found by readSpacePositions, both cones each by its own, its dry run the same, nothing written; both cones past 50 distinct 400 at /readSpaces; an heir drops a read Space gone since, readSpacesDropped naming its place, asked again the same; another read cone or level is another key, 400 scope_changed', async () => {
    const project = projectIdOf('keys-cones');
    const [live, read, gone, none] = ['live', 'read', 'gone', 'none'].map(spaceIdOf);
    await rows(h).project(project, OWNER);
    for (const space of [live, read, gone]) await rows(h).space(project, space);
    await keys.admin(project, SECOND, OWNER);
    const appOf = await keys.app(project);
    const holder = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const issued = await issue(holder, { appId: appOf, spaces: [live], readSpaces: [read, live] }, { project });
    assert.equal(issued.reply.status, 201, JSON.stringify(issued.reply.body));
    const body = issued.reply.body as { readSpaces: string[]; readClear: string; keyId: string };
    assert.deepEqual([body.readSpaces, body.readClear], [[read, live], 'forbidden'], 'a Space of both cones admitted; the level forbidden unless given');
    const before = await counts();
    for (const [what, scope, extras] of [
        ['a read Space no row holds', { spaces: [live], readSpaces: [read, none] }, { readSpacePositions: [1] }],
        ['both cones', { spaces: [none, live], readSpaces: [none] }, { spacePositions: [0], readSpacePositions: [0] }],
    ] as const) {
        for (const query of ['', '?dryRun=true']) {
            const refused = await issue(holder, { appId: appOf, ...scope }, { project, query });
            const b = refused.reply.body as Record<string, unknown>;
            assert.deepEqual([refused.reply.status, b.code, b.spacePositions, b.readSpacePositions], [404, 'space_not_found', 'spacePositions' in extras ? extras.spacePositions : undefined,
                extras.readSpacePositions], `${what}${query}`);
            assert.ok(String(b.detail).includes('readSpaces at readSpacePositions') && !JSON.stringify(b).includes(none), `${what}${query}: the cone named, never the Space`);
        }
    }
    assert.deepEqual(await counts(), before, 'nothing written, no audit line');
    const many = Array.from({ length: 50 }, (_, n) => spaceIdOf(`many${n}`));
    const past = await issue(holder, { appId: appOf, spaces: [live], readSpaces: many }, { project });
    assert.deepEqual([past.reply.status, (past.reply.body as { issues?: Array<{ path: string }> }).issues?.map((i) => i.path)], [400, ['/readSpaces']]);
    // The heirs: a read Space gone since dropped and said, by a rotation and by an adoption; a rotation naming another scope refused.
    const coned = created((await issue(holder, { appId: appOf, spaces: [live], readSpaces: [gone, read], readClear: 'on_request' }, { project })).reply);
    const kept = created((await issue(holder, { appId: appOf, spaces: [live], readSpaces: [read, gone] }, { project })).reply);
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${project} AND cluster_id = ${gone}`;
    const changed = await issue(holder, { appId: appOf, spaces: [live], readSpaces: [gone, read], readClear: 'forbidden', replaces: coned.keyId }, { project });
    assert.deepEqual([changed.reply.status, (changed.reply.body as { issues?: Array<{ code: string; message: string }> }).issues?.[0]?.code], [400, 'scope_changed']);
    assert.equal((changed.reply.body as { issues?: Array<{ message: string }> }).issues?.[0]?.message, KEY_SCOPE_FIXED, 'the next step the operations of a key declare');
    const operation = randomUUID();
    const rotated = await issue(holder, { appId: appOf, spaces: [live], readSpaces: [read, gone], readClear: 'on_request', replaces: coned.keyId }, { project, operation });
    assert.equal(rotated.reply.status, 201, JSON.stringify(rotated.reply.body));
    const heir = rotated.reply.body as { keyId: string; readSpaces: string[]; readClear: string; readSpacesDropped: number[] };
    assert.deepEqual([heir.readSpaces, heir.readClear, heir.readSpacesDropped], [[read], 'on_request', [0]], 'its place in the replaced key\'s read cone');
    const again = await issue(holder, { appId: appOf, spaces: [live], readSpaces: [read, gone], readClear: 'on_request', replaces: coned.keyId }, { project, operation, key: rotated.key });
    assert.deepEqual([again.reply.status, (again.reply.body as { readSpacesDropped?: number[] }).readSpacesDropped], [201, [0]], 'asked again, the same');
    const adopted = await adopt((await h.signIn(SECOND, { use: 'admin' })).bearer, heir.keyId, { project });
    assert.deepEqual([adopted.reply.status, (adopted.reply.body as { readSpaces: string[] }).readSpaces, (adopted.reply.body as { readSpacesDropped: number[] }).readSpacesDropped],
        [201, [read], []]);
    const taken = await adopt((await h.signIn(SECOND, { use: 'admin' })).bearer, kept.keyId, { project });
    assert.deepEqual([taken.reply.status, (taken.reply.body as { readSpaces: string[] }).readSpaces, (taken.reply.body as { readSpacesDropped: number[] }).readSpacesDropped],
        [201, [read], [1]], 'an adoption\'s heir drops the Space gone from its own read cone, and says its place');
});

// @lesson -- red with a list's repeat refused by the list alone (keyRoutes.ts, scopeIssues): a Space twice in spaces or in readSpaces, or an
// operation twice, answered at /spaces, /readSpaces or /operations and at no place. Its control: a Space of both cones, no repeat, issued.
test('@lesson a key\'s lists name each item once: a repeat in spaces, readSpaces or operations is 400 at its pointer, its place from 0, each repeat an issue of its own and never the Space, nothing written; a Space of both cones issued', async () => {
    const project = projectIdOf('keys-repeats');
    const [one, two] = ['one', 'two'].map(spaceIdOf);
    await rows(h).project(project, OWNER);
    for (const space of [one, two]) await rows(h).space(project, space);
    const appOf = await keys.app(project);
    const holder = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const before = await counts();
    for (const [what, scope, paths] of [
        ['a write Space twice', { spaces: [one, two, one] }, ['/spaces/2']],
        ['a read Space three times', { spaces: [one], readSpaces: [two, one, two, two] }, ['/readSpaces/2', '/readSpaces/3']],
        ['an operation twice', { spaces: [one], operations: ['search', 'ingest', 'search'] }, ['/operations/2']],
    ] as const) {
        const refused = await issue(holder, { appId: appOf, ...scope }, { project });
        const body = refused.reply.body as { code?: string; issues?: Array<{ path: string }> };
        assert.deepEqual([refused.reply.status, body.code, body.issues?.map((i) => i.path)], [400, 'invalid_request', paths], what);
        assert.ok(![one, two].some((space) => JSON.stringify(body).includes(space)), `${what}: never the Space`);
    }
    assert.deepEqual(await counts(), before, 'nothing written, no audit line');
    const both = await issue(holder, { appId: appOf, spaces: [one, two], readSpaces: [two] }, { project });
    assert.equal(both.reply.status, 201, JSON.stringify(both.reply.body));
});

test('a stolen bound bearer without its proof issues nothing; with another key\'s proof nothing is written, and no audit line -- a key, a revocation, a revocation of what a subject holds, a rotation that shortens nothing; the control, the key left out of the statement, writes', async () => {
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    const mine = await issue(bearer);
    const target = created(mine.reply);
    const thief = newTestKey();
    const before = await counts();
    const without = await issue(bearer, {}, { proof: false });
    assert.deepEqual([without.reply.status, without.reply.body], [401, refusal('client_proof_missing')]);
    const stolenIssue = await issue(bearer, {}, { proof: { key: held(thief) } });
    assert.deepEqual([stolenIssue.reply.status, stolenIssue.reply.body], [401, refusal('unauthorized')]);
    const stolenRotation = await issue(bearer, { replaces: target.keyId, overlapSeconds: 0 }, { proof: { key: held(thief) } });
    assert.deepEqual([stolenRotation.reply.status, stolenRotation.reply.body], [401, refusal('unauthorized')]);
    const stolenAdoption = await adopt(bearer, target.keyId, { proof: { key: held(thief) } });
    assert.deepEqual([stolenAdoption.reply.status, stolenAdoption.reply.body], [401, refusal('unauthorized')]);
    const stolenRevocation = await h.request('DELETE', `/v1/projects/${PRJ}/keys/${target.keyId}`, { headers: auth(bearer), proof: { key: held(thief) } });
    assert.deepEqual([stolenRevocation.status, stolenRevocation.body], [401, refusal('unauthorized')]);
    const stolenBulk = await h.request('POST', `/v1/projects/${PRJ}/key-revocations`, { headers: auth(bearer), body: { heldBy: ADMIN }, proof: { key: held(thief) } });
    assert.deepEqual([stolenBulk.status, stolenBulk.body], [401, refusal('unauthorized')]);
    assert.deepEqual(await counts(), before, 'no key, no audit line');
    const row = await keyRow(target.keyId);
    assert.deepEqual([row.revoked_at, row.expires_at.getTime()], [null, Date.parse(target.expiresAt)], 'the key neither revoked nor shortened');
    assert.ok(h.answered.filter((a) => a.status === 401).slice(-5).every((a) => a.outcome?.reason === 'client_proof_invalid'), 'the reason, the outcome\'s');
    // The control: the delegation's statement with the key left out of the session's predicate -- the proof verified after the
    // statement --, and the stolen bearer writes a key of the thief's.
    const control = await new PostgresSessionStore(h.database.db).forSubject(ADMIN, 'mint', (tx) => tx.delegate({
        kind: 'issue', proof: { tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null }, projectId: PRJ, keyId: `key_${'c'.repeat(24)}`,
        tokenHash: bearerSecretHash(`gbk_${'t'.repeat(43)}`), clientKey: { jwk: thief.jwk, thumbprint: thief.thumbprint }, at: h.clock.now(),
        operation: { keyDigest: 'c'.repeat(64), fingerprint: 'c'.repeat(64) }, appId: app, name: null, spaceIds: [S1], readSpaceIds: [], operations: ['ingest'], clear: 'on_request', readClear: 'forbidden',
        expiresAt: h.clock.now() + 86_400_000,
    }));
    assert.ok(control.written !== null, 'without the key in the statement, a stolen bearer issues');
    assert.deepEqual(await counts(), { keys: before.keys + 1, audit: before.audit + 1 });
});

test('@lesson a key\'s dry run answers as its write, in its one statement and writing nothing: the operation asked again, the same 201 without its secret or 422; an end no later than its holder\'s grant; a rotation\'s key of none, of another app, replaced, revoked, held by another, of another scope; the honest issue and rotation 200', async () => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const sameKey = newTestKey();
    /** The request as a dry run, then as its write: each answer, and the dry run's statements and what it wrote. */
    const asked = async (bearer: string, scope: Record<string, unknown>, operation: string = newOperation(), key: TestKey = newTestKey()) => {
        const before = await counts();
        h.log.clear();
        const dry = await issue(bearer, scope, { operation, query: '?dryRun=true', key });
        const statements = h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text)).length;
        const wrote = await counts();
        const write = await issue(bearer, scope, { operation, key });
        return { dry: [dry.reply.status, dry.reply.body], write: [write.reply.status, write.reply.body], statements, wroteNothing: JSON.stringify(wrote) === JSON.stringify(before) };
    };
    const same = async (what: string, bearer: string, scope: Record<string, unknown>, operation?: string, key?: TestKey) => {
        const read = await asked(bearer, scope, operation, key);
        assert.deepEqual(read.dry, read.write, `${what}: the dry run answers as the write`);
        assert.deepEqual([read.statements, read.wroteNothing], [1, true], `${what}: one statement, nothing written`);
        return read.dry;
    };
    // The operation asked again: the key it made, without its secret; another request under it, 422.
    const operation = newOperation();
    const made = await issue(admin.bearer, { spaces: [S1] }, { operation, key: sameKey });
    assert.equal(made.reply.status, 201);
    const again = await same('the operation asked again', admin.bearer, { spaces: [S1] }, operation, sameKey);
    assert.deepEqual([again[0], (again[1] as { keyId: string }).keyId, (again[1] as { apiKey: unknown }).apiKey], [201, created(made.reply).keyId, null]);
    assert.deepEqual(await same('another request under the operation', admin.bearer, { spaces: [S1, S2] }, operation, sameKey), [422, refusal('idempotency_key_reused')]);
    // An end no later than the holder's grant, which a replica's clock put after the request's instant.
    const late = 'late-grant-keys';
    await keys.admin(PRJ, late, OWNER);
    await h.scratch.sql`UPDATE core.project_admins SET granted_at = ${new Date(h.clock.now() + 3_600_000)} WHERE project_id = ${PRJ} AND subject = ${late}`;
    const ended = await same('an end before the holder\'s grant', (await h.signIn(late, { use: 'admin' })).bearer, { spaces: [S1], expiresAt: new Date(h.clock.now() + 600_000).toISOString() });
    assert.deepEqual([ended[0], ((ended[1] as { issues: Array<{ path: string }> }).issues).map((i) => i.path)], [400, ['/expiresAt']]);
    // A rotation's key: none, another app's, replaced, revoked, another administrator's, of another scope.
    const old = created((await issue(admin.bearer, { spaces: [S1, S2], operations: ['ingest'] })).reply);
    assert.deepEqual(await same('a key of none', admin.bearer, { spaces: [S1, S2], operations: ['ingest'], replaces: `key_${'0'.repeat(24)}` }), [404, refusal('key_not_found')]);
    assert.deepEqual(await same('a key of another app', admin.bearer, { appId: secondApp, spaces: [S1, S2], operations: ['ingest'], replaces: old.keyId }), [404, refusal('key_not_found')]);
    assert.deepEqual(await same('another scope', admin.bearer, { spaces: [S1], operations: ['ingest'], replaces: old.keyId }), [400, (await issue(admin.bearer, { spaces: [S1], operations: ['ingest'], replaces: old.keyId })).reply.body]);
    assert.deepEqual(await same('another administrator\'s key', (await h.signIn(SECOND, { use: 'admin' })).bearer, { spaces: [S1, S2], operations: ['ingest'], replaces: old.keyId }), [403, refusal('key_not_held')]);
    const revoked = created((await issue(admin.bearer, { spaces: [S1], operations: ['ingest'] })).reply);
    await keys.revoke(revoked.keyId, new Date(h.clock.now()));
    assert.deepEqual(await same('a revoked key', admin.bearer, { spaces: [S1], operations: ['ingest'], replaces: revoked.keyId }), [404, refusal('key_not_found')]);
    // The honest rotation: the dry run 200, nothing written; its write then replaces the key, and the dry run after it is the 409 the write meets.
    h.log.clear();
    const honest = await issue(admin.bearer, { spaces: [S2, S1], operations: ['ingest'], replaces: old.keyId }, { query: '?dryRun=true' });
    assert.deepEqual([honest.reply.status, honest.reply.body, (await keyRow(old.keyId)).revoked_at], [200, { wouldAccept: true }, null]);
    const heir = created((await issue(admin.bearer, { spaces: [S2, S1], operations: ['ingest'], replaces: old.keyId })).reply);
    assert.deepEqual(await same('a key replaced', admin.bearer, { spaces: [S1, S2], operations: ['ingest'], replaces: old.keyId }), [409, refusal('key_already_replaced', { heir: heir.keyId })]);
    const issueDry = await issue(admin.bearer, { spaces: [S1] }, { query: '?dryRun=true' });
    assert.deepEqual([issueDry.reply.status, issueDry.reply.body], [200, { wouldAccept: true }], 'the honest issue\'s dry run');
});

test('a rotation by the key\'s holder: the heir inherits the lineage and the scope, the old key shortened to the overlap\'s end in the same statement; asked again the same 201; once (409 with its heir); 403 key_not_held for another administrator; 400 for another scope; 404 for another project\'s or app\'s key', async () => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const first = await issue(admin.bearer, { spaces: [S1, S2], operations: ['ingest'] });
    const old = created(first.reply);
    h.clock.advance(1_000);
    const operation = newOperation();
    const rotated = await issue(admin.bearer, { spaces: [S2, S1], operations: ['ingest'], replaces: old.keyId, overlapSeconds: 30 }, { operation });
    assert.equal(rotated.reply.status, 201, JSON.stringify(rotated.reply.body));
    const heir = created(rotated.reply);
    assert.deepEqual([heir.lineageId, heir.replaces, heir.spaces, heir.secretShown], [old.keyId, old.keyId, [S1, S2], true], 'the lineage and the scope, the old key\'s');
    const oldRow = await keyRow(old.keyId);
    assert.deepEqual([oldRow.revoked_at, oldRow.expires_at.getTime()], [null, h.clock.now() + 30_000], 'shortened to the overlap\'s end, not revoked');
    const [{ rotations }] = await h.scratch.sql<Array<{ rotations: number }>>`SELECT count(*)::int AS rotations FROM core.audit_logs WHERE action = 'api_key_rotated' AND target_doc_path = ${`api_keys:${heir.keyId}`}`;
    assert.equal(rotations, 1);
    assert.equal(await holds(String(old.apiKey), first.key), true, 'the old key holds through the overlap');
    assert.equal(await holds(String(heir.apiKey), rotated.key), true);
    const again = await issue(admin.bearer, { spaces: [S2, S1], operations: ['ingest'], replaces: old.keyId, overlapSeconds: 30 }, { operation, key: rotated.key });
    assert.deepEqual([again.reply.status, created(again.reply).keyId, created(again.reply).apiKey], [201, heir.keyId, null], 'the first time\'s answer, decided before the 409');
    const second = await issue(admin.bearer, { spaces: [S1, S2], operations: ['ingest'], replaces: old.keyId });
    assert.deepEqual([second.reply.status, second.reply.body], [409, refusal('key_already_replaced', { heir: heir.keyId })]);
    const notHeld = await issue((await h.signIn(SECOND, { use: 'admin' })).bearer, { spaces: [S1, S2], operations: ['ingest'], replaces: heir.keyId });
    assert.deepEqual([notHeld.reply.status, notHeld.reply.body], [403, refusal('key_not_held')]);
    const scope = await issue(admin.bearer, { spaces: [S1], operations: ['ingest'], replaces: heir.keyId });
    assert.equal(scope.reply.status, 400);
    assert.equal((scope.reply.body as { issues: Array<{ code: string }> }).issues[0]?.code, 'scope_changed');
    const anotherApp = await issue(admin.bearer, { appId: secondApp, spaces: [S1, S2], operations: ['ingest'], replaces: heir.keyId });
    assert.deepEqual([anotherApp.reply.status, anotherApp.reply.body], [404, refusal('key_not_found')]);
    const elsewhere = await keys.key({ projectId: OTHER, appId: otherApp, heldBy: 'owner-keys-other', spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
    const anotherProject = await issue(admin.bearer, { appId: otherApp, spaces: [S1], operations: ['ingest', 'search'], replaces: elsewhere.keyId });
    assert.deepEqual([anotherProject.reply.status, anotherProject.reply.body], [404, refusal('key_not_found')]);
    assert.equal((await keyRow(elsewhere.keyId)).revoked_at, null, 'another project\'s key untouched');
    // With no overlap the old key ends at once.
    h.clock.advance(1_000);
    const atOnce = await issue(admin.bearer, { spaces: [S1, S2], operations: ['ingest'], replaces: heir.keyId, overlapSeconds: 0 });
    assert.equal(atOnce.reply.status, 201);
    assert.equal(await holds(String(heir.apiKey), rotated.key), false, 'no overlap: the heir it replaced ended');
});

test('an adoption: a new key under the adopter\'s custody, the old one revoked in the same statement, no overlap; the 201 with replaced and the new key\'s revokedAt null; the old material worth nothing after it, the new key worth something; the second replacement 409 with its heir; asked again the same 201 without its secret', async () => {
    const leaving = await h.signIn(SECOND, { use: 'admin' });
    const first = await issue(leaving.bearer, { spaces: [S1], operations: ['ingest', 'search'] });
    const old = created(first.reply);
    h.clock.advance(1_000);
    const adopter = await h.signIn(ADMIN, { use: 'admin' });
    const operation = newOperation();
    const adopted = await adopt(adopter.bearer, old.keyId, { operation });
    assert.equal(adopted.reply.status, 201, JSON.stringify(adopted.reply.body));
    const heir = created(adopted.reply);
    assert.deepEqual([heir.heldBy, heir.lineageId, heir.replaces, heir.revokedAt, heir.expiresAt, heir.secretShown, heir.replaced?.keyId],
        [ADMIN, old.keyId, old.keyId, null, old.expiresAt, true, old.keyId], 'the adopter\'s, the same lineage and end, its own revokedAt null');
    assert.equal(heir.replaced?.revokedAt, new Date(h.clock.now()).toISOString(), 'the old one revoked at the adoption\'s instant');
    assert.equal((await keyRow(old.keyId)).revoked_at?.getTime(), h.clock.now(), 'in the same statement');
    assert.equal(await holds(String(old.apiKey), first.key), false, 'the old secret and its private key worth nothing');
    assert.equal(await holds(String(heir.apiKey), adopted.key), true, 'the new key worth something');
    const again = await adopt(adopter.bearer, old.keyId, { operation, key: adopted.key });
    assert.deepEqual([again.reply.status, created(again.reply).apiKey, created(again.reply).keyId, created(again.reply).replaced?.keyId], [201, null, heir.keyId, old.keyId]);
    const second = await adopt((await h.signIn(OWNER, { use: 'admin' })).bearer, old.keyId);
    assert.deepEqual([second.reply.status, second.reply.body], [409, refusal('key_already_replaced', { heir: heir.keyId })], 'from the read after zero rows');
    const rotation = await issue(leaving.bearer, { spaces: [S1], operations: ['ingest', 'search'], replaces: old.keyId });
    assert.deepEqual([rotation.reply.status, rotation.reply.body], [409, refusal('key_already_replaced', { heir: heir.keyId })], 'a rotation after the adoption too');
    const absent = await adopt(adopter.bearer, `key_${'0'.repeat(24)}`);
    assert.deepEqual([absent.reply.status, absent.reply.body], [404, refusal('key_not_found')]);
    // Revoked with no heir: not found.
    const revokedAlone = created((await issue(leaving.bearer)).reply);
    await h.request('DELETE', `/v1/projects/${PRJ}/keys/${revokedAlone.keyId}`, { headers: auth(adopter.bearer) });
    assert.deepEqual(((r) => [r.status, r.body])((await adopt(adopter.bearer, revokedAlone.keyId)).reply), [404, refusal('key_not_found')]);
});

test('a captured adoption that arrives first gets a secret bound to a key whose private part it does not hold, worth nothing; the honest one, its answer without the secret, recovers with the heir\'s rotation', async () => {
    const holder = await h.signIn(SECOND, { use: 'admin' });
    const old = created((await issue(holder.bearer)).reply);
    h.clock.advance(1_000);
    const adopter = await h.signIn(ADMIN, { use: 'admin' });
    const fresh = newTestKey();
    const target = `/v1/projects/${PRJ}/keys/${old.keyId}/adoptions`;
    const body = JSON.stringify({ clientKey: fresh.jwk, clientKeyProof: proofOfKey(fresh, adopter.bearer, target) });
    const headers = { 'content-type': 'application/json', ...auth(adopter.bearer, { 'idempotency-key': newOperation() }) };
    const captured = { ...headers, 'gb-request-proof': await h.proofFor(adopter.bearer, 'POST', target, { body, headers }) };
    // The thief replays the very request, with its proofs, first; the honest one arrives second.
    const thiefs = await h.request('POST', target, { headers: captured, rawBody: body });
    const honest = await h.request('POST', target, { headers: captured, rawBody: body });
    const stolen = created(thiefs);
    assert.deepEqual([thiefs.status, stolen.secretShown, honest.status, created(honest).apiKey, created(honest).keyId], [201, true, 201, null, stolen.keyId]);
    assert.equal(await holds(String(stolen.apiKey), newTestKey()), false, 'the thief holds the secret and not the key it is bound to');
    // The recovery: the adopter rotates the heir with no overlap, and the secret the thief saw ends with it.
    h.clock.advance(1_000);
    const recovered = await issue(adopter.bearer, { spaces: stolen.spaces, operations: ['ingest', 'search'], replaces: stolen.keyId, overlapSeconds: 0 });
    assert.equal(recovered.reply.status, 201, JSON.stringify(recovered.reply.body));
    assert.equal(await holds(String(stolen.apiKey), fresh), false, 'the heir the thief saw ended');
    assert.equal(await holds(String(created(recovered.reply).apiKey), recovered.key), true, 'the recovered key holds');
});

// @lesson: a key is made no earlier than its holder's grant, and never ends later than it was asked to: where the grant was given by a clock
// ahead of the maker's, an end that comes first is no end of a key's, and a rotation with no overlap leaves the old key nowhere.
test('a holder whose grant was given by a clock a minute ahead: an issue or a rotation that ends by then, 400 at /expiresAt, an adoption of a key that does, 404, nothing written and the key named as it was; an operation asked again the same 201; a later end made as asked; rotated with no overlap, the old key refused at once', async () => {
    const holder = 'ahead-keys';
    const ahead = h.clock.now() + 60_000;
    await keys.admin(PRJ, holder, OWNER, new Date(ahead));
    const { bearer } = await h.signIn(holder, { use: 'admin' });
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const [by, after] = [new Date(ahead).toISOString(), new Date(ahead + 1_000).toISOString()];
    const operation = newOperation();
    const mine = await issue(bearer, {}, { operation });
    const theirs = await issue(owner.bearer, { expiresAt: by });
    const at = created(mine.reply) as ReturnType<typeof created> & { readonly createdAt: string };
    assert.deepEqual([mine.reply.status, at.createdAt, theirs.reply.status], [201, new Date(ahead).toISOString(), 201]);
    const before = await counts();
    const answered = ({ reply }: Issued) => [reply.status, (reply.body as { code: string }).code, ((reply.body as { issues?: Array<{ path: string }> }).issues ?? []).map((i) => i.path)];
    assert.deepEqual(answered(await issue(bearer, { expiresAt: by })), [400, 'invalid_request', ['/expiresAt']]);
    assert.deepEqual(answered(await issue(bearer, { replaces: at.keyId, expiresAt: by })), [400, 'invalid_request', ['/expiresAt']]);
    assert.deepEqual(answered(await adopt(bearer, created(theirs.reply).keyId)), [404, 'key_not_found', []]);
    assert.deepEqual(answered(await issue(bearer, { appId: otherApp, expiresAt: by })), [404, 'app_not_found', []], 'the app is answered first');
    assert.deepEqual([await counts(), await holds(String(at.apiKey), mine.key), await holds(String(created(theirs.reply).apiKey), theirs.key)], [before, true, true]);
    const again = created((await issue(bearer, {}, { operation, key: mine.key })).reply);
    assert.deepEqual([again.keyId, again.secretShown], [at.keyId, false], 'the operation that made one');
    const made = created((await issue(bearer, { expiresAt: after })).reply);
    assert.equal(Date.parse(made.expiresAt), ahead + 1_000);
    const heir = await issue(bearer, { replaces: at.keyId, overlapSeconds: 0 });
    assert.deepEqual([heir.reply.status, await holds(String(at.apiKey), mine.key), await holds(String(created(heir.reply).apiKey), heir.key)], [201, false, true], 'nowhere at once');
});

test('the revocation of a key: 204, again 204, the key holding no more; another project\'s key 404; its audit line', async () => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const issued = await issue(bearer);
    const key = created(issued.reply);
    const revoke = (keyId: string, project = PRJ) => h.request('DELETE', `/v1/projects/${project}/keys/${keyId}`, { headers: auth(bearer) });
    assert.equal((await revoke(key.keyId)).status, 204);
    assert.deepEqual(h.answered.at(-1)?.outcome, { revoked: true, rows: 1 });
    assert.equal((await revoke(key.keyId)).status, 204);
    assert.deepEqual(h.answered.at(-1)?.outcome, { revoked: false, rows: 0 });
    assert.equal(await holds(String(key.apiKey), issued.key), false);
    const elsewhere = await keys.key({ projectId: OTHER, appId: otherApp, heldBy: 'owner-keys-other', spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
    assert.deepEqual(((r) => [r.status, r.body])(await revoke(elsewhere.keyId)), [404, refusal('key_not_found')]);
    assert.equal((await keyRow(elsewhere.keyId)).revoked_at, null);
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.audit_logs WHERE action = 'api_key_revoked' AND target_doc_path = ${`api_keys:${key.keyId}`}`;
    assert.equal(n, 1);
});

/** The advisory lock a subject's transaction takes, held by a transaction of the suite's own until released: the store's key, composed here again. */
async function holdSubjectLock(subject: string): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await tx`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${JSON.stringify(['authentication', subject])}, 0))`;
        taken();
        await released;
    });
    await held;
    return { release: async () => { release(); await done; } };
}

/** How many backends of the scratch database wait for an advisory lock another holds. */
async function advisoryWaits(): Promise<number> {
    return (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.locktype === 'advisory').length;
}

/** 'waited' once a backend waits for an advisory lock, 'answered' once `reply` settles first; each look a statement, awaited before the next. */
async function waitedOrAnswered(t: TestContext, reply: Promise<unknown>): Promise<'waited' | 'answered'> {
    let settled = false;
    reply.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        if (settled) return 'answered';
        if (await advisoryWaits() > 0) return 'waited';
        if (t.signal.aborted) throw new Error('the test ran out of time waiting for a wait');
    }
}

test('a delegation that wrote nothing is answered by the read after it in one order, its caller first: an issue asked again under its operation, whose caller\'s grant went while it waited for the lock, is 403 -- not the first time\'s 201; the grant given back, that 201 without the secret', { timeout: 60_000 }, async (t) => {
    const caller = 'asks-again-keys';
    await keys.admin(PRJ, caller, OWNER);
    const { bearer } = await h.signIn(caller, { use: 'admin' });
    const operation = newOperation();
    const first = await issue(bearer, {}, { operation });
    assert.equal(first.reply.status, 201, JSON.stringify(first.reply.body));
    const sentinel = await holdSubjectLock(caller);
    let answer: Reply;
    try {
        const pending = issue(bearer, {}, { operation, key: first.key });
        assert.equal(await waitedOrAnswered(t, pending), 'waited', 'its caller read, the lock asked for');
        // The caller's grant revoked while it waits, and committed: the INSERT writes nothing, and the read after it says why.
        await h.scratch.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${OWNER} WHERE project_id = ${PRJ} AND subject = ${caller}`;
        await sentinel.release();
        answer = (await pending).reply;
    } finally {
        await sentinel.release();
    }
    assert.deepEqual([answer.status, answer.body], [403, refusal('not_a_member')], 'the caller, before the operation asked again');
    await h.scratch.sql`UPDATE core.project_admins SET revoked_at = NULL, revoked_by = NULL WHERE project_id = ${PRJ} AND subject = ${caller}`;
    const again = await issue(bearer, {}, { operation, key: first.key });
    assert.deepEqual([again.reply.status, created(again.reply).keyId, created(again.reply).apiKey], [201, created(first.reply).keyId, null], 'the control: its caller holding, the operation asked again');
});

// @lesson -- red with the statement's refusal of a key's Spaces answered whatever else held its INSERT back: an operation asked again after
// its Space went, an adoption of a key an heir replaced, a key ending no later than its holder's grant, each met the Spaces' 404 where every
// delegation answers the operation, the heir and the end first.
test('@lesson a key\'s Spaces are refused in every other refusal\'s order: an operation asked again after one of its Spaces went, the same 201 without its secret, and under another request 422; an adoption of a key an heir replaced while its overlap runs, 409 with the heir; an issue, a rotation and an adoption ending no later than the holder\'s grant, 400 at /expiresAt and 404 key_not_found; the Spaces\' 404 the control', async () => {
    const project = projectIdOf('keys-order');
    const [live, goes] = ['live', 'goes'].map(spaceIdOf);
    await rows(h).project(project, OWNER);
    for (const space of [live, goes]) await rows(h).space(project, space);
    const ahead = h.clock.now() + 60_000;
    const late = 'late-keys';
    await keys.admin(project, late, OWNER, new Date(ahead));
    const appOf = await keys.app(project);
    const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const lateBearer = (await h.signIn(late, { use: 'admin' })).bearer;
    const scope = { appId: appOf, spaces: [live, goes] };
    const operation = newOperation();
    const first = await issue(owner, scope, { project, operation });
    const replaced = created(first.reply);
    const heir = await issue(owner, { ...scope, replaces: replaced.keyId, overlapSeconds: 600 }, { project });
    const byGrant = new Date(ahead).toISOString();
    const endsByGrant = created((await issue(owner, { ...scope, expiresAt: byGrant }, { project })).reply);
    const lateKey = created((await issue(lateBearer, scope, { project })).reply);
    assert.deepEqual([first.reply.status, heir.reply.status, lateKey.spaces], [201, 201, [live, goes]]);
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${project} AND cluster_id = ${goes}`;
    const before = await counts();
    const answered = ({ reply }: Issued) => [reply.status, (reply.body as { code: string }).code, ((reply.body as { issues?: Array<{ path: string }> }).issues ?? []).map((i) => i.path)];
    const again = await issue(owner, scope, { project, operation, key: first.key });
    assert.deepEqual([again.reply.status, created(again.reply).keyId, created(again.reply).apiKey], [201, replaced.keyId, null], 'the operation asked again');
    assert.deepEqual(answered(await issue(owner, { ...scope, name: 'Another' }, { project, operation, key: first.key })), [422, 'idempotency_key_reused', []], 'another request under it');
    const lost = await adopt(owner, replaced.keyId, { project });
    assert.deepEqual([lost.reply.status, lost.reply.body], [409, refusal('key_already_replaced', { heir: created(heir.reply).keyId })], 'the heir');
    assert.deepEqual(answered(await issue(lateBearer, { ...scope, expiresAt: byGrant }, { project })), [400, 'invalid_request', ['/expiresAt']], 'an issue ending by the grant');
    assert.deepEqual(answered(await issue(lateBearer, { ...scope, replaces: lateKey.keyId, expiresAt: byGrant }, { project })), [400, 'invalid_request', ['/expiresAt']], 'a rotation ending by it');
    assert.deepEqual(answered(await adopt(lateBearer, endsByGrant.keyId, { project })), [404, 'key_not_found', []], 'an adoption of a key ending by it');
    assert.deepEqual(await counts(), before, 'nothing written, no audit line');
    // The controls: the rest holding, the Spaces' own refusal.
    assert.deepEqual(spacesRefusal((await issue(owner, scope, { project })).reply), [404, 'space_not_found', [1], true], 'an issue');
    assert.deepEqual(spacesRefusal((await adopt(lateBearer, created(heir.reply).keyId, { project })).reply), [404, 'space_not_found', [1], true], 'an adoption');
});

// @lesson -- red with a rotation that reads its key's Spaces before it reads its end against the instant after the lock: there an end the
// wait passed met 404 for a Space gone, where an issue met 400 at /expiresAt. The end first, at an issue and a rotation alike.
test('@lesson an end the wait for the subject\'s lock passed is refused before the key\'s Spaces, at an issue and at a rotation alike: 400 at /expiresAt, nothing written', { timeout: 60_000 }, async (t) => {
    const project = projectIdOf('keys-wait');
    const [live, goes] = ['live', 'goes'].map(spaceIdOf);
    await rows(h).project(project, OWNER);
    for (const space of [live, goes]) await rows(h).space(project, space);
    const waiter = 'waits-keys';
    await keys.admin(project, waiter, OWNER);
    const appOf = await keys.app(project);
    const { bearer } = await h.signIn(waiter, { use: 'admin' });
    const scope = { appId: appOf, spaces: [live, goes] };
    const old = created((await issue(bearer, scope, { project })).reply);
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${project} AND cluster_id = ${goes}`;
    const before = await counts();
    for (const [what, extra] of [['an issue', {}], ['a rotation', { replaces: old.keyId }]] as const) {
        const sentinel = await holdSubjectLock(waiter);
        let answer: Reply;
        try {
            const pending = issue(bearer, { ...scope, ...extra, expiresAt: new Date(h.clock.now() + 1_000).toISOString() }, { project });
            assert.equal(await waitedOrAnswered(t, pending), 'waited', what);
            h.clock.advance(2_000);
            await sentinel.release();
            answer = (await pending).reply;
        } finally {
            await sentinel.release();
        }
        assert.deepEqual([answer.status, ((answer.body as { issues?: Array<{ path: string }> }).issues ?? []).map((i) => i.path)], [400, ['/expiresAt']], what);
    }
    assert.deepEqual(await counts(), before, 'nothing written');
});

test('the revocation of what a subject holds: its keys in the project, none elsewhere, asked again revoked again; a subject no row can hold, 0 after the caller; an invented bearer refused and taking no lock, a caller that holds waiting for it', { timeout: 60_000 }, async (t) => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const target = 'target-keys';
    await keys.admin(PRJ, target, OWNER);
    await keys.admin(OTHER, target, 'owner-keys-other');
    const at = new Date(h.clock.now() - 1_000);
    const mine = [await keys.key({ projectId: PRJ, appId: app, heldBy: target, spaceIds: [S1], createdAt: at }), await keys.key({ projectId: PRJ, appId: secondApp, heldBy: target, spaceIds: [S1], createdAt: at })];
    const elsewhere = await keys.key({ projectId: OTHER, appId: otherApp, heldBy: target, spaceIds: [S1], createdAt: at });
    const bulk = (bearer: string, heldBy: string) => h.request('POST', `/v1/projects/${PRJ}/key-revocations`, { headers: auth(bearer), body: { heldBy } });
    const revoked = await bulk(owner.bearer, target);
    assert.deepEqual([revoked.status, revoked.body], [200, { revoked: 2 }]);
    for (const k of mine) assert.notEqual((await keyRow(k.keyId)).revoked_at, null);
    assert.equal((await keyRow(elsewhere.keyId)).revoked_at, null, 'another project\'s key of the subject untouched');
    const [{ lines }] = await h.scratch.sql<Array<{ lines: number }>>`SELECT count(*)::int AS lines FROM core.audit_logs WHERE action = 'api_keys_revoked_held_by' AND actor_id = ${OWNER}`;
    assert.equal(lines, 1);
    const later = await keys.key({ projectId: PRJ, appId: app, heldBy: target, spaceIds: [S1], createdAt: at });
    assert.deepEqual(((r) => [r.status, r.body])(await bulk(owner.bearer, target)), [200, { revoked: 1 }], 'asked again, it revokes again, the key issued since included');
    assert.notEqual((await keyRow(later.keyId)).revoked_at, null);
    // A subject no row can hold -- blank, or past SUBJECT_MAX_BYTES within the declared 2,048 characters -- holds no key: 0, after the caller.
    for (const unholdable of [' ', '\u00e9'.repeat(1_100)]) assert.deepEqual(((r) => [r.status, r.body])(await bulk(owner.bearer, unholdable)), [200, { revoked: 0 }]);
    // Past the declared length, or text no row can hold, refused before the route's statement.
    assert.equal((await bulk(owner.bearer, 'x'.repeat(2049))).status, 400);
    assert.deepEqual(((r) => [r.status, r.body])(await bulk(owner.bearer, `a${String.fromCharCode(0)}b`)), [400, refusal('unstorable_text')]);
    // An invented bearer: refused by its read, before the lock -- a sentinel holds the subject's lock all along, and the request answers.
    const sentinel = await holdSubjectLock(target);
    try {
        const invented = `gbs_${'i'.repeat(43)}`;
        h.holdKey(invented, held(newTestKey()));
        const inventedReply = bulk(invented, target);
        assert.equal(await waitedOrAnswered(t, inventedReply), 'answered', 'an invented bearer takes no lock');
        assert.deepEqual(((r) => [r.status, r.body])(await inventedReply), [401, refusal('unauthorized')]);
        // The control: a caller that holds waits for the sentinel, seen in pg_locks, and goes on once it is released.
        const honest = bulk(owner.bearer, target);
        assert.equal(await waitedOrAnswered(t, honest), 'waited');
        await sentinel.release();
        assert.equal((await honest).status, 200);
    } finally {
        await sentinel.release();
    }
    const data = await h.signIn(OWNER);
    assert.deepEqual(((r) => [r.status, r.body])(await bulk(data.bearer, target)), [403, refusal('admin_session_required')]);
    assert.deepEqual(((r) => [r.status, r.body])(await bulk((await h.signIn(MEMBER, { use: 'admin' })).bearer, target)), [403, refusal('operation_not_permitted')]);
});

test('@lesson the revocation of what a subject holds names it in its audit line only off the keys it revoked: a name no key holds, as it is written, reaches no row and no line; a holder of keys is named by their rows, once', async () => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const bulk = (heldBy: string) => h.request('POST', `/v1/projects/${PRJ}/key-revocations`, { headers: auth(owner.bearer), body: { heldBy } });
    const audit = async () => (await h.scratch.sql<Array<{ path: string }>>`SELECT target_doc_path AS path FROM core.audit_logs WHERE action = 'api_keys_revoked_held_by'`).map((r) => r.path).sort();
    const added = async (before: readonly string[]) => { const now = [...await audit()]; for (const path of before) now.splice(now.indexOf(path), 1); return now; };
    const everyRow = async () => (await h.scratch.sql<Array<{ rows: string }>>`SELECT coalesce(pg_catalog.string_agg(s.t, E'\n'), '') AS rows FROM (
        SELECT a::text AS t FROM core.audit_logs a UNION ALL SELECT k::text FROM core.api_keys k UNION ALL SELECT u::text FROM core.users u) s`)[0]?.rows ?? '';
    const before = await audit();
    const lines = h.lines.length;
    const names = ['tessa.coppervale', 'Tessa Coppervale', '12500 EUR', 'tessa_coppervale'.padEnd(43, 'x')];
    for (const name of names) assert.deepEqual(((r) => [r.status, r.body])(await bulk(name)), [200, { revoked: 0 }], name);
    assert.deepEqual(await added(before), [], 'no audit line where no key was revoked');
    const written = `${await everyRow()}\n${JSON.stringify(h.lines.slice(lines))}\n${JSON.stringify(h.answered.slice(-names.length))}`;
    for (const name of names) assert.ok(!written.includes(name) && !written.includes('coppervale'), `${name}: in no row, no line, no answer`);
    // The control: a subject that holds keys here, named once, off the rows of the keys revoked.
    const holder = 'holder-14b';
    await keys.admin(PRJ, holder, OWNER);
    for (let n = 0; n < 2; n++) await keys.key({ projectId: PRJ, appId: app, heldBy: holder, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
    assert.deepEqual(((r) => [r.status, r.body])(await bulk(holder)), [200, { revoked: 2 }]);
    assert.deepEqual(await added(before), [`api_keys:held_by:${holder}`]);
    assert.deepEqual(((r) => [r.status, r.body])(await bulk(holder)), [200, { revoked: 0 }], 'asked again, none left');
    assert.deepEqual(await added(before), [`api_keys:held_by:${holder}`], 'and no line more');
});

test('on the real writer: the revocation of what a subject holds whose caller changed while it waited for the lock -- the re-read fails, the transaction rolled back whole, no key revoked, no audit line -- is answered from its caller as the killer\'s own statement read it, as the route answers that caller from then on: 403 not_a_member, 403 operation_not_permitted for a member, 404 project_not_found, 401; the control, the caller kept, revokes', { timeout: 60_000 }, async (t) => {
    const project = projectIdOf('keys-f22');
    const owner = 'owner-f22';
    const target = 'target-f22';
    await rows(h).project(project, owner);
    await rows(h).space(project, S1);
    await rows(h).member(project, S1, 'member-f22');
    await keys.admin(project, target, owner);
    const f22App = await keys.app(project);
    const bulk = (bearer: string) => h.request('POST', `/v1/projects/${project}/key-revocations`, { headers: auth(bearer), body: { heldBy: target } });
    const cases = [
        ['its grant revoked, the caller a member of no Space', 'granted-f22', 'grant', [403, refusal('not_a_member')]],
        ['its grant revoked, the caller a member of a Space', 'member-f22', 'grant', [403, refusal('operation_not_permitted')]],
        ['the project tombstoned, the caller its owner', owner, 'project', [404, refusal('project_not_found')]],
        ['its session revoked', 'session-f22', 'session', [401, refusal('unauthorized')]],
    ] as const;
    const seen: Record<string, unknown> = {};
    const wanted: Record<string, unknown> = {};
    for (const [what, caller, change, expected] of cases) {
        if (caller !== owner) await keys.admin(project, caller, owner);
        const held = await keys.key({ projectId: project, appId: f22App, heldBy: target, spaceIds: [S1], createdAt: new Date(h.clock.now() - 1_000) });
        const session = await h.signIn(caller, { use: 'admin' });
        const sentinel = await holdSubjectLock(target);
        let answer: Reply;
        try {
            const pending = bulk(session.bearer);
            assert.equal(await waitedOrAnswered(t, pending), 'waited', `${what}: the caller read, the lock asked for`);
            // The change, committed while it waits.
            if (change === 'grant') await h.scratch.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${owner} WHERE project_id = ${project} AND subject = ${caller}`;
            else if (change === 'project') await h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${project}`;
            else await h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${bearerSecretHash(session.bearer)}`;
            await sentinel.release();
            answer = await pending;
        } finally {
            await sentinel.release();
        }
        // What the route's first read answers the same caller now: the one order, whichever read finds the change.
        const again = await bulk(session.bearer);
        seen[what] = { answered: [answer.status, answer.body], askedAgain: [again.status, again.body] };
        wanted[what] = { answered: expected, askedAgain: expected };
        assert.equal((await keyRow(held.keyId)).revoked_at, null, `${what}: no key half revoked`);
        const [{ lines }] = await h.scratch.sql<Array<{ lines: number }>>`SELECT count(*)::int AS lines FROM core.audit_logs WHERE project_id = ${project} AND action = 'api_keys_revoked_held_by'`;
        assert.equal(lines, 0, `${what}: no audit line, rolled back whole`);
        if (change === 'project') await h.scratch.sql`UPDATE core.projects SET deleted_at = NULL WHERE project_id = ${project}`;
    }
    assert.deepEqual(seen, wanted);
    // The control: the owner, its role kept, revokes every key the subject holds.
    const control = await bulk((await h.signIn(owner, { use: 'admin' })).bearer);
    assert.deepEqual([control.status, control.body], [200, { revoked: cases.length }]);
});

test('the reads: a page by its keyset, never a secret nor a digest; a key read; a member 403', async () => {
    const project = projectIdOf('keys-reads');
    await rows(h).project(project, ADMIN);
    await rows(h).space(project, S1);
    const readsApp = await keys.app(project);
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    const made: string[] = [];
    for (let i = 0; i < 3; i++) made.push(created((await issue(bearer, { appId: readsApp }, { project })).reply).keyId);
    made.sort();
    const first = await h.request('GET', `/v1/projects/${project}/keys?limit=2`, { headers: auth(bearer) });
    const page = first.body as { data: Array<Record<string, unknown>>; nextCursor: string | null };
    assert.deepEqual([page.data.map((k) => k.keyId), page.nextCursor], [made.slice(0, 2), made[1]]);
    const text = JSON.stringify(page);
    assert.ok(!/gbk_|token_hash|tokenHash/.test(text), 'never a secret nor a digest');
    const second = await h.request('GET', `/v1/projects/${project}/keys?limit=2&cursor=${page.nextCursor}`, { headers: auth(bearer) });
    assert.deepEqual((second.body as { data: Array<{ keyId: string }>; nextCursor: null }).data.map((k) => k.keyId), made.slice(2));
    const one = await h.request('GET', `/v1/projects/${project}/keys/${made[0]}`, { headers: auth((await h.signIn(ADMIN)).bearer) });
    assert.deepEqual([one.status, (one.body as { keyId: string }).keyId], [200, made[0]], 'a read takes either session');
    const absent = await h.request('GET', `/v1/projects/${PRJ}/keys/${made[0]}`, { headers: auth(bearer) });
    assert.deepEqual([absent.status, absent.body], [404, refusal('key_not_found')], 'another project\'s key is none of this one');
    const member = await h.request('GET', `/v1/projects/${PRJ}/keys`, { headers: auth((await h.signIn(MEMBER, { use: 'admin' })).bearer) });
    assert.deepEqual([member.status, member.body], [403, refusal('operation_not_permitted')]);
});

test('the reads say what holds: a key of a removed app is revoked, at the later of the removal and its creation, whatever its row says -- one the removal did not see, one created after the removal\'s instant, one revoked since --; one revoked before the removal keeps its own instant; a live app\'s key as its row says', async () => {
    const project = projectIdOf('keys-removed');
    await rows(h).project(project, ADMIN);
    await rows(h).space(project, S1);
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    const at = h.clock.now();
    const removedApp = await keys.app(project);
    const liveApp = await keys.app(project);
    await h.scratch.sql`UPDATE core.apps SET created_at = ${new Date(at - 120_000).toISOString()}::timestamptz WHERE project_id = ${project}`;
    const key = (appId: string, createdAt: number) => keys.key({ projectId: project, appId, heldBy: ADMIN, spaceIds: [S1], createdAt: new Date(createdAt) });
    const before = await key(removedApp, at - 60_000);
    await keys.revoke(before.keyId, new Date(at - 30_000));
    assert.equal((await h.request('DELETE', `/v1/projects/${project}/apps/${removedApp}`, { headers: auth(bearer) })).status, 204);
    // Keys the removal's statement did not see, as a delegation that committed while it waited leaves them: their rows not revoked.
    const unseen = await key(removedApp, at - 60_000);
    const born = await key(removedApp, at + 10_000);
    const since = await key(removedApp, at - 60_000);
    await keys.revoke(since.keyId, new Date(at + 20_000));
    const live = await key(liveApp, at - 60_000);
    const iso = (ms: number) => new Date(ms).toISOString();
    const wanted = { [before.keyId]: iso(at - 30_000), [unseen.keyId]: iso(at), [born.keyId]: iso(at + 10_000), [since.keyId]: iso(at), [live.keyId]: null };
    const read: Record<string, unknown> = {};
    for (const id of Object.keys(wanted)) read[id] = ((await h.request('GET', `/v1/projects/${project}/keys/${id}`, { headers: auth(bearer) })).body as { revokedAt: string | null }).revokedAt;
    assert.deepEqual(read, wanted, 'getKey');
    const page = (await h.request('GET', `/v1/projects/${project}/keys`, { headers: auth(bearer) })).body as { data: Array<{ keyId: string; revokedAt: string | null }> };
    assert.deepEqual(Object.fromEntries(page.data.map((k) => [k.keyId, k.revokedAt])), wanted, 'listKeys');
    const [{ n }] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.api_keys WHERE app_id = ${removedApp} AND revoked_at IS NULL`;
    assert.equal(n, 2, 'the two rows not revoked stay as they are: the reads alone say it');
});
