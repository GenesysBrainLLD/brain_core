// The creation of projects and Spaces through the real boundary, the real masker and the real tables, each a test: a project made by an
// administrator's session, its id the server's, its caller its owner, its root minted by the masker and stored beside it, no Space with it;
// a Space made by whoever administers the project, its epoch key minted and stored beside it; the session's use and the caller's refusals
// before anything is minted; the operation held in the row, asked again the same, another request 422, another actor its own, and a
// project's and a Space's each its own under one key; two creations racing under one key; a COMMIT whose answer is lost, or never
// reached the server; the row and its wrap in one transaction, and a masker that does not answer, nothing written; an id outside the
// authority's grammar never minted, the CHECK refusing one written by hand; the caller changed while the masker mints, nothing written
// and the caller read again answered; a creation asked again once its project or Space is deleted, 422; the creations limited per
// credential; each creation counted -- its statements, its round trips, its one call to the masker --, asked again too (an executor of
// the suite's own, testing/world.ts).

import { test, type TestContext } from 'node:test';
import { heldWaiters, heldWaits } from '../../services/core/src/repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { PROJECT_ID } from '../../packages/masker-wire/src/index.ts';
import { createAccountsClient } from '../../services/core/src/accounts/client.ts';
import { accountServiceDouble, type Asked, type ServiceDouble } from '../../services/core/src/accounts/testing/service.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { idempotencyKeyDigest } from '../../services/core/src/http/ingestOperation.ts';
import { refusal, rows, type Reply } from '../../services/core/src/http/testing/harness.ts';
import { readSpaceCreation, writeProject } from '../../services/core/src/repositories/creations.ts';
import { EnclaveWrapStoreFailure } from '../../services/core/src/repositories/enclaveWraps.ts';
import { createSessionReader } from '../../services/core/src/session/sessions.ts';
import { PostgresSessionStore } from '../../services/core/src/repositories/authenticationSessions.ts';
import { creationWorld, type CreationWorld } from './testing/world.ts';

type Session = { readonly bearer: string };

const MINTED_PROJECT = /^prj_[a-f0-9]{24}$/;
const MINTED_SPACE = /^space_[a-f0-9]{24}$/;

const createProject = (w: CreationWorld, session: Session, body: unknown, key: string | null = randomUUID()) => w.h.request('POST', '/v1/projects', {
    headers: { authorization: `Bearer ${session.bearer}`, ...(key === null ? {} : { 'idempotency-key': key }) }, body,
});

const createSpace = (w: CreationWorld, session: Session, projectId: string, body: unknown, key: string = randomUUID()) => w.h.request('POST', `/v1/projects/${projectId}/spaces`, {
    headers: { authorization: `Bearer ${session.bearer}`, 'idempotency-key': key }, body,
});

/** What the tables hold of the creations: the projects, the Spaces, the wraps, the accounts. */
async function held(w: CreationWorld) {
    const sql = w.h.scratch.sql;
    return {
        projects: [...await sql<Array<{ project_id: string; owner_id: string; created_by: string | null }>>`SELECT project_id, owner_id, created_by FROM core.projects ORDER BY project_id`],
        spaces: [...await sql<Array<{ project_id: string; cluster_id: string }>>`SELECT project_id, cluster_id FROM core.clusters ORDER BY project_id, cluster_id`],
        wraps: [...await sql<Array<{ project_id: string; purpose: number; scope: string; counter: number; key_id: string; ciphertext: Buffer }>>`SELECT project_id, purpose, scope, counter, key_id, ciphertext FROM core.enclave_wraps ORDER BY project_id, scope`],
        users: (await sql<Array<{ subject: string }>>`SELECT subject FROM core.users ORDER BY subject`).map((r) => r.subject),
    };
}

/**
 * Waits, on the server's own word, until `n` statements of the suite's database wait on a lock, or until `settled` says none will:
 * never a sleep. Whether they waited.
 */
async function waiting(w: CreationWorld, n: number, settled: () => boolean = () => false): Promise<boolean> {
    for (;;) {
        const count = await heldWaits(w.h.scratch.sql, w.h.scratch.name);
        if (count >= n) return true;
        if (settled()) return false;
        await new Promise<void>((resolve) => { setImmediate(resolve); });
    }
}

/** What an answer says, for a table of them: its status, its problem's code, and its outcome. */
const said = (w: CreationWorld, answer: Reply) => [answer.status, (answer.body as { code?: string } | undefined)?.code ?? null, w.h.answered.at(-1)?.outcome ?? null];

test('a project made by an administrator\'s session: its id the server\'s, in the authority\'s grammar; its caller its owner, its account written with it; its root minted by the masker and stored beside it, which the masker opens under the project alone; no Space with it', async (t: TestContext) => {
    const w = await creationWorld(t);
    const session = await w.h.signIn('creator-new', { use: 'admin' });
    const before = await held(w);
    assert.ok(!before.users.includes('creator-new'), 'the creator has no account yet');
    const answer = await createProject(w, session, { name: 'Field notes' });
    assert.equal(answer.status, 201, JSON.stringify(answer.body));
    const project = answer.body as Record<string, string>;
    assert.match(project.projectId, MINTED_PROJECT);
    assert.match(project.projectId, PROJECT_ID);
    assert.deepEqual({ ...project, projectId: '', createdAt: '' }, { projectId: '', name: 'Field notes', role: 'owner', status: 'active', ownerId: 'creator-new', administrators: ['creator-new'], recordExtraction: true, masking: { version: 0, off: [] }, createdAt: '' });
    assert.equal(new Date(project.createdAt).toISOString(), project.createdAt);
    const after = await held(w);
    assert.deepEqual(after.projects, [{ project_id: project.projectId, owner_id: 'creator-new', created_by: 'creator-new' }]);
    assert.ok(after.users.includes('creator-new'), 'its account, written in the same transaction');
    assert.deepEqual(after.spaces, [], 'no default Space');
    // Its row of the erasure mark, made with it at its commit (core.erasure_mark_born): what every writer of it holds FOR SHARE.
    assert.deepEqual((await w.h.scratch.sql`SELECT mark FROM core.erasure_marks WHERE project_id = ${project.projectId}`).map((r) => Number(r.mark)), [0]);
    assert.equal(after.wraps.length, 1);
    const [wrap] = after.wraps;
    assert.deepEqual([wrap.project_id, wrap.purpose, wrap.scope, wrap.counter, wrap.key_id], [project.projectId, 1, '', 0, w.masker.custody.wrapKid()]);
    // The masker opens what it minted, under the project, and under no other: the wrap's associated data names the workspace.
    const stored = { purpose: 1 as const, space: null, counter: 0, kid: wrap.key_id, blob: new Uint8Array(wrap.ciphertext) };
    assert.equal(w.masker.custody.openRoot(project.projectId, stored).idem.length, 32);
    assert.throws(() => w.masker.custody.openRoot('prj_000000000000000000000000', stored), /wrap_unopenable/);
    assert.deepEqual(w.mints.map((m) => m.asked), [{ workspace: project.projectId, space: null }]);
    // What the stored wrap holds is what the masker answered, byte for byte: the core opens none of it.
    assert.equal(Buffer.from(wrap.ciphertext).toString('base64url'), w.mints[0].answer?.blob);
});

test('who may create: the data plane\'s session 403 admin_session_required, no bearer, an unknown one or another key\'s proof 401, no proof 401, the body\'s and the key\'s own 400s; none of them mints or writes anything', async (t: TestContext) => {
    const w = await creationWorld(t);
    const data = await w.h.signIn('creator-data');
    assert.deepEqual([(await createProject(w, data, { name: 'Field notes' })).status, (await createProject(w, data, { name: 'Field notes' })).body], [403, refusal('admin_session_required')]);
    const admin = await w.h.signIn('creator-admin', { use: 'admin' });
    const other = await w.h.signIn('creator-other', { use: 'admin' });
    const refusedAs = async (reply: Promise<{ status: number; body: unknown }>, status: number, code: Parameters<typeof refusal>[0]) => {
        const answer = await reply;
        assert.deepEqual([answer.status, answer.body], [status, refusal(code)]);
    };
    await refusedAs(w.h.request('POST', '/v1/projects', { headers: { 'idempotency-key': randomUUID() }, body: { name: 'Field notes' } }), 401, 'unauthorized');
    await refusedAs(w.h.request('POST', '/v1/projects', {
        headers: { authorization: `Bearer gbs_${'A'.repeat(43)}`, 'idempotency-key': randomUUID() }, body: { name: 'Field notes' }, proof: { key: admin.key },
    }), 401, 'unauthorized');
    // A proof of another client's key: the request alone verifies it, the row does not hold that key.
    await refusedAs(w.h.request('POST', '/v1/projects', {
        headers: { authorization: `Bearer ${admin.bearer}`, 'idempotency-key': randomUUID() }, body: { name: 'Field notes' }, proof: { key: other.key },
    }), 401, 'unauthorized');
    await refusedAs(w.h.request('POST', '/v1/projects', {
        headers: { authorization: `Bearer ${admin.bearer}`, 'idempotency-key': randomUUID() }, body: { name: 'Field notes' }, proof: false,
    }), 401, 'client_proof_missing');
    await refusedAs(createProject(w, admin, { name: 'Field notes' }, null), 400, 'idempotency_key_required');
    for (const body of [{ name: 'ab' }, { name: 'x'.repeat(201) }, { name: 'Field notes', projectId: 'prj_mine' }, {}, { name: 7 }]) {
        const answer = await createProject(w, admin, body);
        assert.deepEqual([answer.status, (answer.body as { code: string }).code], [400, 'invalid_request'], JSON.stringify(body));
    }
    assert.deepEqual(w.mints, [], 'no key minted for any of them');
    assert.deepEqual((await held(w)).projects, []);
    // The control: an administrator's session of the same subject, with its proof and its key, makes one -- another credential, whose
    // limit the requests above, refused once their proof verified, did not spend.
    const control = await w.h.signIn('creator-admin', { use: 'admin' });
    assert.equal((await createProject(w, control, { name: 'Field notes' })).status, 201);
});

test('the operation held in the row: asked again with its key, the same 201 and the same project, no second row nor wrap; another body under the key 422; the same key of another subject, a project of its own', async (t: TestContext) => {
    const w = await creationWorld(t);
    const session = await w.h.signIn('creator-again', { use: 'admin' });
    const key = randomUUID();
    const first = await createProject(w, session, { name: 'Field notes' }, key);
    assert.equal(first.status, 201);
    // The project as it is now: a masking profile its administrators set since, read off its row.
    await w.h.scratch.sql`UPDATE core.projects SET masking_off = ARRAY['city']::text[], masking_version = 1 WHERE project_id = ${(first.body as { projectId: string }).projectId}`;
    const again = await createProject(w, session, { name: 'Field notes' }, key);
    assert.deepEqual([again.status, again.body], [201, { ...(first.body as object), masking: { version: 1, off: ['city'] } }], 'the project of the first time, as it is now');
    assert.equal(w.h.answered.at(-1)?.outcome?.repeated, true);
    const reused = await createProject(w, session, { name: 'Other notes' }, key);
    assert.deepEqual([reused.status, reused.body], [422, refusal('idempotency_key_reused')]);
    const stranger = await w.h.signIn('creator-stranger', { use: 'admin' });
    const theirs = await createProject(w, stranger, { name: 'Field notes' }, key);
    assert.equal(theirs.status, 201);
    assert.notEqual((theirs.body as { projectId: string }).projectId, (first.body as { projectId: string }).projectId);
    const tables = await held(w);
    assert.equal(tables.projects.length, 2);
    assert.equal(tables.wraps.length, 2, 'one root a project: the wraps minted for the repetitions were never stored');
    assert.equal(w.mints.length, 4, 'each request was minted a key before the index said whose its operation was');
});

test('two creations racing under one key: both held at the gate of the creator\'s account, then let go together; the second to reach the operation\'s index waits on the first\'s row and writes nothing; one row and one wrap, the loser\'s minted wrap never stored, and both answered the winner', async (t: TestContext) => {
    const w = await creationWorld(t);
    const session = await w.h.signIn('creator-race', { use: 'admin' });
    const key = randomUUID();
    // The creator's account, written and not committed by the suite: each creation writes the account in its statement, and waits there.
    let first: Promise<{ status: number; body: unknown }> | null = null;
    let second: Promise<{ status: number; body: unknown }> | null = null;
    await w.h.scratch.sql.begin(async (tx) => {
        await tx`INSERT INTO core.users (subject) VALUES ('creator-race')`;
        first = createProject(w, session, { name: 'Field notes' }, key);
        second = createProject(w, session, { name: 'Field notes' }, key);
        await waiting(w, 2);
    });
    const [a, b] = await Promise.all([first!, second!]);
    assert.deepEqual([a.status, b.status], [201, 201], JSON.stringify([a.body, b.body]));
    assert.deepEqual(b.body, a.body, 'the loser answers the winner');
    // One made, one answered from the winner's row, which the loser met at the operation's index and not as a failed transaction: a loser
    // that tried to store its own wrap would fail on the wrap's foreign key and be answered the winner all the same, its failure in its outcome.
    assert.deepEqual(w.h.answered.slice(-2).map((x) => JSON.stringify(x.outcome)).sort(), ['{"repeated":false}', '{"repeated":true}'], 'one made, one answered from the winner\'s row, neither failed');
    const tables = await held(w);
    assert.equal(tables.projects.length, 1);
    assert.equal(tables.wraps.length, 1);
    assert.equal(w.mints.length, 2, 'two roots minted');
    const winnerId = (a.body as { projectId: string }).projectId;
    const winner = w.mints.find((m) => m.asked.workspace === winnerId);
    const loser = w.mints.find((m) => m.asked.workspace !== winnerId);
    assert.equal(Buffer.from(tables.wraps[0].ciphertext).toString('base64url'), winner?.answer?.blob, 'the winner\'s wrap stored');
    assert.ok(loser !== undefined && !tables.wraps.some((row) => row.project_id === loser.asked.workspace), 'the loser\'s minted wrap never stored');
});

test('a COMMIT whose answer is lost: the project committed, and the route reads its row again with its wrap and answers it; a transaction whose session went before its COMMIT, 503, nothing written, and the same request asked again makes it', async (t: TestContext) => {
    const w = await creationWorld(t);
    const relay = w.h.relay!;
    const session = await w.h.signIn('creator-unheard', { use: 'admin' });
    const key = randomUUID();
    const lost = relay.loseNextAnswer('COMMIT\u0000');
    const answer = await createProject(w, session, { name: 'Field notes' }, key);
    await lost;
    assert.equal(answer.status, 201, JSON.stringify(answer.body));
    const tables = await held(w);
    assert.deepEqual(tables.projects.map((p) => p.project_id), [(answer.body as { projectId: string }).projectId], 'the row the answer names');
    assert.equal(tables.wraps.length, 1);
    assert.equal(w.h.answered.at(-1)?.outcome?.repeated, true, 'answered from the row read again');
    // The other unknown: the session lost before the COMMIT, at the answer to the wrap's INSERT, which the server ran inside the
    // transaction and rolls back with the connection gone.
    const key2 = randomUUID();
    const reset = relay.loseNextAnswer('INSERT 0 1\u0000');
    const refused = await createProject(w, session, { name: 'Other notes' }, key2);
    await reset;
    assert.deepEqual([refused.status, (refused.body as { code: string }).code], [503, 'unavailable']);
    assert.equal((await held(w)).projects.length, 1, 'nothing of it written');
    const retried = await createProject(w, session, { name: 'Other notes' }, key2);
    assert.equal(retried.status, 201);
    assert.equal(w.h.answered.at(-1)?.outcome?.repeated, false, 'made now');
    assert.equal((await held(w)).projects.length, 2);
});

test('the project and its root in one transaction: a wrap its constraint refuses takes the project with it, nothing written; the same write with its wrap whole writes both; a masker that does not answer, 503 masker_unavailable, nothing written', async (t: TestContext) => {
    const w = await creationWorld(t);
    const session = await w.h.signIn('creator-level', { use: 'admin' });
    const key = await w.h.keyOf(session.bearer);
    const proof = createSessionReader({ store: new PostgresSessionStore(w.h.database.db), now: w.h.clock.now }).prove(session.bearer, key.thumbprint);
    assert.ok(proof !== null);
    const minted = w.masker.custody.mintWorkspaceRoot('prj_00000000000000000000aaaa');
    const write = { proof, projectId: 'prj_00000000000000000000aaaa', incarnation: randomUUID(), name: 'Field notes', operation: { keyDigest: 'a'.repeat(64), fingerprint: 'b'.repeat(64) }, root: { keyId: minted.kid, ciphertext: minted.blob } };
    const cut = { ...write, root: { keyId: minted.kid, ciphertext: minted.blob.subarray(0, 59) } };
    await assert.rejects(w.h.database.db.transaction((tx) => writeProject(tx, cut)),
        (e: unknown) => e instanceof EnclaveWrapStoreFailure && e.constraint === 'enclave_wraps_ciphertext_len_chk');
    assert.deepEqual((await held(w)).projects, [], 'the project rolled back with the refused wrap');
    // The control: the same write with its wrap whole writes both.
    assert.deepEqual((await w.h.database.db.transaction((tx) => writeProject(tx, write))).kind, 'created');
    assert.deepEqual((await held(w)).wraps.map((r) => [r.project_id, r.purpose]), [['prj_00000000000000000000aaaa', 1]]);
    w.down = true;
    const unanswered = await createProject(w, session, { name: 'Other notes' });
    assert.deepEqual([unanswered.status, unanswered.body], [503, refusal('masker_unavailable')]);
    assert.equal(unanswered.headers.get('retry-after'), '5');
    assert.equal((await held(w)).projects.length, 1, 'nothing written without the masker');
});

test('an id outside the authority\'s grammar is never minted: no masker asked, no row; and the CHECK refuses one written by hand, its edges admitted', async (t: TestContext) => {
    const w = await creationWorld(t);
    const session = await w.h.signIn('creator-grammar', { use: 'admin' });
    for (const id of ['_prj_0123', '-prj', `p${'r'.repeat(115)}`, 'prj.0123']) {
        w.nextId = () => id;
        const answer = await createProject(w, session, { name: 'Field notes' });
        assert.deepEqual([answer.status, (answer.body as { code: string }).code], [500, 'internal'], id);
    }
    w.nextId = null;
    assert.deepEqual(w.mints, [], 'the masker was never asked');
    assert.deepEqual((await held(w)).projects, []);
    // The server's own ids, a thousand of them, in the grammar and in their shape.
    const { mintProjectId } = await import('../../services/core/src/http/creationRoutes.ts');
    for (let i = 0; i < 1000; i++) assert.match(mintProjectId(), MINTED_PROJECT);
    const sql = w.h.scratch.sql;
    await sql`INSERT INTO core.users (subject) VALUES ('creator-grammar') ON CONFLICT DO NOTHING`;
    for (const id of ['_x', '-x', `p${'r'.repeat(115)}`, 'x.y', '', 'x y']) {
        await assert.rejects(sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${id}, 'creator-grammar', 'Field notes')`,
            (error: { code?: string; constraint_name?: string }) => error.code === '23514' && error.constraint_name === 'projects_project_id_format', id);
    }
    for (const id of ['x', `P${'r'.repeat(114)}`, '0_-', 'prj_0123456789abcdef01234567']) {
        await sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${id}, 'creator-grammar', 'Field notes')`;
    }
    assert.equal((await held(w)).projects.length, 4);
});

test('a Space made by whoever administers the project, its owner or a live grant\'s holder; its epoch key minted and stored beside it, epoch 0, opened by the masker under the project and the Space alone; refused to a member, an outsider, a project gone, a revoked grant and the data plane\'s session, nothing minted for any', async (t: TestContext) => {
    const w = await creationWorld(t);
    const owner = await w.h.signIn('space-owner', { use: 'admin' });
    const made = await createProject(w, owner, { name: 'Field notes' });
    const projectId = (made.body as { projectId: string }).projectId;
    const world = rows(w.h);
    await world.space(projectId, 'existing');
    await world.member(projectId, 'existing', 'space-member');
    await world.user('space-admin');
    await world.user('space-former');
    await w.h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${projectId}, 'space-admin', 'space-owner'), (${projectId}, 'space-former', 'space-owner')`;
    await w.h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE subject = 'space-former'`;
    const mintsBefore = w.mints.length;
    const byOwner = await createSpace(w, owner, projectId, { name: 'Operations', description: 'What the team does' });
    assert.equal(byOwner.status, 201, JSON.stringify(byOwner.body));
    const space = byOwner.body as Record<string, string>;
    assert.match(space.spaceId, MINTED_SPACE);
    assert.deepEqual({ ...space, spaceId: '', createdAt: '' }, { spaceId: '', projectId, name: 'Operations', description: 'What the team does', createdAt: '' });
    const admin = await w.h.signIn('space-admin', { use: 'admin' });
    const byGrant = await createSpace(w, admin, projectId, { name: 'Research' });
    assert.equal(byGrant.status, 201);
    assert.equal((byGrant.body as { description: unknown }).description, null);
    const wraps = (await held(w)).wraps.filter((r) => r.purpose === 2);
    assert.deepEqual(wraps.map((r) => [r.project_id, r.scope, r.counter]).sort(), [[projectId, space.spaceId, 0], [projectId, (byGrant.body as { spaceId: string }).spaceId, 0]].sort());
    const ownWrap = wraps.find((r) => r.scope === space.spaceId)!;
    const stored = { purpose: 2 as const, space: space.spaceId, counter: 0, kid: ownWrap.key_id, blob: new Uint8Array(ownWrap.ciphertext) };
    assert.equal(w.masker.custody.openEpochKey(projectId, space.spaceId, stored, 'encrypt').length, 32);
    assert.throws(() => w.masker.custody.openEpochKey(projectId, 'space_000000000000000000000000', { ...stored, space: 'space_000000000000000000000000' }, 'encrypt'), /wrap_unopenable/);
    assert.equal(w.mints.length - mintsBefore, 2);
    // The refusals, each in the administration's order, none of them minted.
    const mintsRefused = w.mints.length;
    const member = await w.h.signIn('space-member', { use: 'admin' });
    const former = await w.h.signIn('space-former', { use: 'admin' });
    const outsider = await w.h.signIn('space-outsider', { use: 'admin' });
    const ownerData = await w.h.signIn('space-owner');
    for (const [who, session, id, status, code] of [
        ['a member of a Space', member, projectId, 403, 'operation_not_permitted'],
        ['a revoked grant', former, projectId, 403, 'not_a_member'],
        ['an outsider', outsider, projectId, 403, 'not_a_member'],
        ['a project that is not', owner, 'prj_000000000000000000000000', 404, 'project_not_found'],
        ['the owner with the data plane\'s session', ownerData, projectId, 403, 'admin_session_required'],
    ] as const) {
        const answer = await createSpace(w, session, id, { name: 'Elsewhere' });
        assert.deepEqual([answer.status, answer.body], [status, refusal(code)], who);
    }
    // A path outside the authority's grammar names no project: the boundary's 400, before any statement.
    const malformed = await createSpace(w, owner, '_prj', { name: 'Elsewhere' });
    assert.deepEqual([malformed.status, (malformed.body as { code: string }).code], [400, 'invalid_request']);
    assert.equal(w.mints.length, mintsRefused, 'nothing minted for a refused caller');
    // A project tombstoned since: project_not_found for its owner too.
    await w.h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${projectId}`;
    assert.deepEqual((await createSpace(w, owner, projectId, { name: 'Elsewhere' })).body, refusal('project_not_found'));
});

test('a Space asked again with its key: the same Space; another request under the key, another project\'s among them, 422; one row and one wrap', async (t: TestContext) => {
    const w = await creationWorld(t);
    const owner = await w.h.signIn('space-again', { use: 'admin' });
    const projectA = ((await createProject(w, owner, { name: 'Field notes' })).body as { projectId: string }).projectId;
    const projectB = ((await createProject(w, owner, { name: 'Other notes' })).body as { projectId: string }).projectId;
    const key = randomUUID();
    const first = await createSpace(w, owner, projectA, { name: 'Operations' }, key);
    assert.equal(first.status, 201);
    const again = await createSpace(w, owner, projectA, { name: 'Operations' }, key);
    assert.deepEqual([again.status, again.body], [201, first.body]);
    for (const [projectId, body] of [[projectA, { name: 'Research' }], [projectA, { name: 'Operations', description: 'more' }], [projectB, { name: 'Operations' }]] as const) {
        const reused = await createSpace(w, owner, projectId, body, key);
        assert.deepEqual([reused.status, reused.body], [422, refusal('idempotency_key_reused')], JSON.stringify([projectId === projectA, body]));
    }
    const tables = await held(w);
    assert.equal(tables.spaces.length, 1);
    assert.equal(tables.wraps.filter((r) => r.purpose === 2).length, 1);
});

// @lesson -- red with a receipt read whatever it made (repositories/creations.ts, receipted, its `made`): the project's receipt kept the
// key from the same creator's Space, and the Space's from a project, each 422 and nothing made, where each creation is an operation of
// its own.
test('@lesson one key, a project\'s creation and a Space\'s each an operation of its own: a Space made under the key that made a project, and a project under the key that made a Space, each 201 and asked again the same; two projects and two Spaces', async (t: TestContext) => {
    const w = await creationWorld(t);
    const owner = await w.h.signIn('kinds-owner', { use: 'admin' });
    const [projectKey, spaceKey] = [randomUUID(), randomUUID()];
    const project = await createProject(w, owner, { name: 'Field notes' }, projectKey);
    assert.equal(project.status, 201, JSON.stringify(project.body));
    const projectId = (project.body as { projectId: string }).projectId;
    const space = await createSpace(w, owner, projectId, { name: 'Operations' }, spaceKey);
    assert.equal(space.status, 201, JSON.stringify(space.body));
    const spaceUnderProjectKey = await createSpace(w, owner, projectId, { name: 'Research' }, projectKey);
    const projectUnderSpaceKey = await createProject(w, owner, { name: 'Other notes' }, spaceKey);
    assert.deepEqual([spaceUnderProjectKey.status, projectUnderSpaceKey.status], [201, 201], JSON.stringify([spaceUnderProjectKey.body, projectUnderSpaceKey.body]));
    const again = [await createSpace(w, owner, projectId, { name: 'Research' }, projectKey), await createProject(w, owner, { name: 'Other notes' }, spaceKey)];
    assert.deepEqual(again.map((a) => [a.status, a.body]), [[201, spaceUnderProjectKey.body], [201, projectUnderSpaceKey.body]], 'each asked again, the same');
    const tables = await held(w);
    assert.deepEqual([tables.projects.length, tables.spaces.length], [2, 2]);
});

/** A session's rotation to a new key, as its client asks for it: what a key rotated while a creation waits on the masker is. */
async function rotateKey(w: CreationWorld, bearer: string): Promise<void> {
    const rotated = await w.h.request('POST', '/v1/sessions/current/rotations', { headers: { authorization: `Bearer ${bearer}` }, body: await w.h.rotationBody(bearer, await generateClientKey()), proof: false });
    assert.equal(rotated.status, 204);
}

test('the caller changed while the masker mints a Space\'s key: the write writes nothing, and the route answers the caller read again, as its first read answers that caller once the change is in -- a grant revoked 403 not_a_member, or operation_not_permitted to a member of a Space; the session revoked 401; its key rotated 401, client_proof_invalid; the project tombstoned 404', async (t: TestContext) => {
    const w = await creationWorld(t);
    const owner = await w.h.signIn('changed-owner', { use: 'admin' });
    const projectId = ((await createProject(w, owner, { name: 'Field notes' })).body as { projectId: string }).projectId;
    const world = rows(w.h);
    await world.space(projectId, 'existing');
    await world.member(projectId, 'existing', 'changed-member');
    for (const subject of ['changed-granted', 'changed-member', 'changed-revoked', 'changed-rotated']) {
        await world.user(subject);
        await w.h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${projectId}, ${subject}, 'changed-owner')`;
    }
    const revokeGrant = (subject: string) => async () => {
        await w.h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${projectId} AND subject = ${subject}`;
    };
    // Each change made while the masker mints, between the route's first read and its write; the project's tombstone last.
    const changes: ReadonlyArray<readonly [string, string, (bearer: string) => () => Promise<void>]> = [
        ['a grant revoked, its holder in no Space', 'changed-granted', () => revokeGrant('changed-granted')],
        ['a grant revoked, its holder a member of a Space', 'changed-member', () => revokeGrant('changed-member')],
        ['the session revoked', 'changed-revoked', (bearer) => async () => {
            await w.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${bearerSecretHash(bearer)}`;
        }],
        ['the session\'s key rotated', 'changed-rotated', (bearer) => () => rotateKey(w, bearer)],
        ['the project tombstoned, its owner asking', 'changed-owner', () => async () => {
            await w.h.scratch.sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${projectId}`;
        }],
    ];
    const before = await held(w);
    const mints = w.mints.length;
    const during: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [what, subject, change] of changes) {
        const session = subject === 'changed-owner' ? owner : await w.h.signIn(subject, { use: 'admin' });
        w.whileMinting = change(session.bearer);
        during[what] = said(w, await createSpace(w, session, projectId, { name: 'Operations' }));
        // The same caller asked again, the change in: the route's first read answers it, before any mint.
        after[what] = said(w, await createSpace(w, session, projectId, { name: 'Operations' }));
    }
    assert.deepEqual(during, {
        'a grant revoked, its holder in no Space': [403, 'not_a_member', { refusal: 'not_a_member' }],
        'a grant revoked, its holder a member of a Space': [403, 'operation_not_permitted', { refusal: 'operation_not_permitted' }],
        'the session revoked': [401, 'unauthorized', { reason: 'no_live_session' }],
        'the session\'s key rotated': [401, 'unauthorized', { reason: 'client_proof_invalid' }],
        'the project tombstoned, its owner asking': [404, 'project_not_found', { refusal: 'project_not_found' }],
    });
    assert.deepEqual(after, during, 'what the first read answers the same caller once the change is in');
    assert.equal(w.mints.length - mints, changes.length, 'one mint each, the change made during it; none for a caller asked again');
    assert.deepEqual(await held(w), before, 'nothing written: no Space, no epoch key');
});

test('a grant revoked while the masker mints and given back before the caller is read again: the write wrote nothing and the caller holds, 503 unavailable; the same request asked again makes it', async (t: TestContext) => {
    const w = await creationWorld(t);
    const owner = await w.h.signIn('again-owner', { use: 'admin' });
    const projectId = ((await createProject(w, owner, { name: 'Field notes' })).body as { projectId: string }).projectId;
    await rows(w.h).user('again-granted');
    await w.h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${projectId}, 'again-granted', 'again-owner')`;
    const admin = await w.h.signIn('again-granted', { use: 'admin' });
    const before = await held(w);
    // The grant revoked while the masker mints, and a table the caller's read reads and the write does not -- the members of the Spaces --
    // locked by the suite: the write meets the revocation and writes nothing, the caller's read after it waits on the lock, and the grant
    // is given back in the transaction that holds the lock, the read let go with its commit.
    const lock = await w.h.scratch.sql.reserve();
    w.whileMinting = async () => {
        await w.h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${projectId} AND subject = 'again-granted'`;
        await lock`BEGIN`;
        await lock`LOCK TABLE core.cluster_members IN ACCESS EXCLUSIVE MODE`;
    };
    const key = randomUUID();
    let answered = false;
    const pending = createSpace(w, admin, projectId, { name: 'Operations' }, key).finally(() => { answered = true; });
    let readAgain = false;
    try {
        readAgain = await waiting(w, 1, () => answered);
        await lock`UPDATE core.project_admins SET revoked_at = NULL, revoked_by = NULL WHERE project_id = ${projectId} AND subject = 'again-granted'`;
        await lock`COMMIT`;
    } finally {
        lock.release();
    }
    const answer = await pending;
    assert.deepEqual(said(w, answer), [503, 'unavailable', { failure: 'caller_changed' }]);
    assert.equal(answer.headers.get('retry-after'), '5');
    const line = w.h.lines.findLast((l) => l.message === 'http_answered' && l.status === 503);
    assert.deepEqual([line?.problem, line?.outcome], ['unavailable', { failure: 'caller_changed' }], 'the line names the failure, one of the closed set');
    assert.ok(readAgain, 'the caller read again after the write, waiting on the lock');
    assert.deepEqual(await held(w), before, 'nothing written');
    const retried = await createSpace(w, admin, projectId, { name: 'Operations' }, key);
    assert.deepEqual([retried.status, w.h.answered.at(-1)?.outcome], [201, { repeated: false }], 'the same request asked again: made now');
});

test('a project\'s caller changed while the masker mints its root: the write writes nothing, and the session read again answered as the first read answers it -- revoked 401 no_live_session, its key rotated 401 client_proof_invalid', async (t: TestContext) => {
    const w = await creationWorld(t);
    const revoked = await w.h.signIn('changed-creator', { use: 'admin' });
    const rotated = await w.h.signIn('changed-creator', { use: 'admin' });
    const before = await held(w);
    w.whileMinting = async () => {
        await w.h.scratch.sql`UPDATE core.authentication_sessions SET revoked_at = created_at WHERE token_hash = ${bearerSecretHash(revoked.bearer)}`;
    };
    const answers: Record<string, unknown> = { revoked: said(w, await createProject(w, revoked, { name: 'Field notes' })) };
    w.whileMinting = () => rotateKey(w, rotated.bearer);
    answers.rotated = said(w, await createProject(w, rotated, { name: 'Field notes' }));
    assert.deepEqual(answers, { revoked: [401, 'unauthorized', { reason: 'no_live_session' }], rotated: [401, 'unauthorized', { reason: 'client_proof_invalid' }] });
    assert.equal(w.mints.length, 2, 'each minted its root before the change');
    assert.deepEqual(await held(w), before, 'nothing written: no project, no root, no account');
});

test('a creation asked again once what it made is deleted: 422 idempotency_key_reused for any request under its key, the same body or another, every time, the key making it no more -- a project, a Space, a Space of a deleted project; none of what was minted for them stored', async (t: TestContext) => {
    const w = await creationWorld(t);
    const sql = w.h.scratch.sql;
    // A session a phase, each a bucket of its own of the creations' limits; the operations are the subject's, whichever session asks.
    const session = () => w.h.signIn('gone-owner', { use: 'admin' });
    const idOf = (answer: Reply, name: 'projectId' | 'spaceId') => (answer.body as Record<string, string>)[name];
    const answers: Record<string, unknown> = {};
    // A project, asked again while it lives, then once it is deleted.
    let s = await session();
    const projectKey = randomUUID();
    const made = await createProject(w, s, { name: 'Doomed notes' }, projectKey);
    const repeated = await createProject(w, s, { name: 'Doomed notes' }, projectKey);
    assert.deepEqual([repeated.status, repeated.body], [201, made.body], 'the control: the same project while it lives');
    answers['a project live, another body'] = said(w, await createProject(w, s, { name: 'Other notes' }, projectKey));
    await sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${idOf(made, 'projectId')}`;
    s = await session();
    answers['a project deleted, the same body'] = said(w, await createProject(w, s, { name: 'Doomed notes' }, projectKey));
    answers['a project deleted, another body'] = said(w, await createProject(w, s, { name: 'Other notes' }, projectKey));
    answers['a project deleted, the same body again'] = said(w, await createProject(w, s, { name: 'Doomed notes' }, projectKey));
    // A Space, asked again while it lives, then once it alone is deleted, its project live; and under its key for another project.
    s = await session();
    const projectA = idOf(await createProject(w, s, { name: 'Field notes A' }), 'projectId');
    const projectB = idOf(await createProject(w, s, { name: 'Field notes B' }), 'projectId');
    const projectC = idOf(await createProject(w, s, { name: 'Field notes C' }), 'projectId');
    const spaceKey = randomUUID();
    const space = await createSpace(w, s, projectA, { name: 'Operations' }, spaceKey);
    const again = await createSpace(w, s, projectA, { name: 'Operations' }, spaceKey);
    assert.deepEqual([space.status, again.status, again.body], [201, 201, space.body], 'the control: the same Space while it lives');
    answers['a Space live, another body'] = said(w, await createSpace(w, s, projectA, { name: 'Research' }, spaceKey));
    answers['a Space live, the same body for another project'] = said(w, await createSpace(w, s, projectB, { name: 'Operations' }, spaceKey));
    await sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${projectA} AND cluster_id = ${idOf(space, 'spaceId')}`;
    answers['a Space deleted, the same request'] = said(w, await createSpace(w, s, projectA, { name: 'Operations' }, spaceKey));
    answers['a Space deleted, the same request again'] = said(w, await createSpace(w, s, projectA, { name: 'Operations' }, spaceKey));
    answers['a Space deleted, another body'] = said(w, await createSpace(w, s, projectA, { name: 'Research' }, spaceKey));
    answers['a Space deleted, the same body for another project'] = said(w, await createSpace(w, s, projectB, { name: 'Operations' }, spaceKey));
    // A Space whose project alone is deleted: asked for that project, the caller's refusal first; for another, 422.
    s = await session();
    const orphanKey = randomUUID();
    assert.equal((await createSpace(w, s, projectC, { name: 'Operations' }, orphanKey)).status, 201);
    const liveKey = randomUUID();
    assert.equal((await createSpace(w, s, projectB, { name: 'Operations' }, liveKey)).status, 201);
    await sql`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${projectC}`;
    answers['a Space of a deleted project, asked for it'] = said(w, await createSpace(w, s, projectC, { name: 'Operations' }, orphanKey));
    answers['a Space of a deleted project, asked for another'] = said(w, await createSpace(w, s, projectB, { name: 'Operations' }, orphanKey));
    const reused = [422, 'idempotency_key_reused', { refusal: 'idempotency_key_reused' }];
    assert.deepEqual(answers, {
        'a project live, another body': reused,
        'a project deleted, the same body': reused,
        'a project deleted, another body': reused,
        'a project deleted, the same body again': reused,
        'a Space live, another body': reused,
        'a Space live, the same body for another project': reused,
        'a Space deleted, the same request': reused,
        'a Space deleted, the same request again': reused,
        'a Space deleted, another body': reused,
        'a Space deleted, the same body for another project': reused,
        'a Space of a deleted project, asked for it': [404, 'project_not_found', { refusal: 'project_not_found' }],
        'a Space of a deleted project, asked for another': reused,
    });
    // The operation's read says what is gone: a Space deleted, or of a project deleted; one that lives, not.
    const proof = createSessionReader({ store: new PostgresSessionStore(w.h.database.db), now: w.h.clock.now }).prove(s.bearer, (await w.h.keyOf(s.bearer)).thumbprint);
    assert.ok(proof !== null);
    const gone = async (key: string) => (await readSpaceCreation(w.h.database.db, proof, projectB, 'gone-owner', idempotencyKeyDigest(key))).found?.gone;
    assert.deepEqual([await gone(spaceKey), await gone(orphanKey), await gone(liveKey)], [true, true, false]);
    // One wrap a row made: every mint of a request asked again was discarded.
    const tables = await held(w);
    assert.deepEqual([tables.projects.length, tables.spaces.length, tables.wraps.length], [4, 3, 7]);
});

test('the creations limited per credential, on the suite\'s clock: five projects at once, the sixth 429 with Retry-After and nothing minted; a token back after twelve seconds; another session of the same user a bucket of its own', async (t: TestContext) => {
    const w = await creationWorld(t);
    const session = await w.h.signIn('creator-limited', { use: 'admin' });
    for (let i = 0; i < 5; i++) assert.equal((await createProject(w, session, { name: `Field notes ${i}` })).status, 201, `creation ${i + 1}`);
    const mints = w.mints.length;
    const sixth = await createProject(w, session, { name: 'Field notes 5' });
    assert.deepEqual([sixth.status, sixth.body], [429, refusal('rate_limited')]);
    assert.equal(sixth.headers.get('retry-after'), '12');
    assert.equal(w.mints.length, mints, 'nothing minted past the limit');
    w.h.clock.advance(11_999);
    assert.equal((await createProject(w, session, { name: 'Field notes 5' })).status, 429);
    w.h.clock.advance(1);
    assert.equal((await createProject(w, session, { name: 'Field notes 5' })).status, 201);
    const another = await w.h.signIn('creator-limited', { use: 'admin' });
    assert.equal((await createProject(w, another, { name: 'Field notes 6' })).status, 201);
});

test('each creation counted, warm, on the server\'s log and the relay: its statements, its round trips, and its one call to the masker', async (t: TestContext) => {
    const w = await creationWorld(t);
    const relay = w.h.relay!;
    const owner = await w.h.signIn('creator-counted', { use: 'admin' });
    const measure = async (send: () => Promise<{ status: number; body: unknown }>) => {
        const before = relay.counts().roundTrips;
        const mints = w.mints.length;
        w.h.log.clear();
        const answer = await send();
        assert.equal(answer.status, 201, JSON.stringify(answer.body));
        return { roundTrips: relay.counts().roundTrips - before, statements: w.h.log.statements().map((s) => s.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase().replace(/ from$/, '')), mints: w.mints.length - mints, body: answer.body as Record<string, string> };
    };
    // Cold, then warm: the counts are the warm ones, a connection's opening aside.
    const cold = await measure(() => createProject(w, owner, { name: 'Field notes 0' }));
    const project = await measure(() => createProject(w, owner, { name: 'Field notes 1' }));
    await measure(() => createSpace(w, owner, cold.body.projectId, { name: 'Operations 0' }));
    const space = await measure(() => createSpace(w, owner, cold.body.projectId, { name: 'Operations 1' }));
    t.diagnostic(JSON.stringify({ project: [project.statements.length, project.roundTrips], space: [space.statements.length, space.roundTrips] }));
    // The caller's read, then one transaction: BEGIN, the row conditioned on the caller, the minting's own -- its savepoint, its
    // parent locked, its counter read, the wrap -- and COMMIT. 8 statements, 13 round trips, 1 call to the masker.
    const shape = ['select "live_session"."session_id", "live_session"."subject",', 'begin isolation level', 'with admin as', 'savepoint "s0"',
        'select "project_id"', 'select "key_id"', 'insert into "core"."enclave_wraps"', 'commit'];
    for (const [name, counted] of [['project', project], ['space', space]] as const) {
        assert.deepEqual(counted.statements, shape, name);
        assert.equal(counted.roundTrips, 13, `${name}: 13 round trips`);
        assert.equal(counted.mints, 1, `${name}: one call to the masker`);
    }
});

test('each creation asked again counted, warm, on the server\'s log and the relay: the operation\'s row met at its index and read again (answerTaken), 5 statements and 8 round trips; the same with its COMMIT\'s answer lost (answerUnknown), 5 and 8, and a creation that made its row and lost that answer, 9 and 15; one call to the masker each', async (t: TestContext) => {
    const w = await creationWorld(t);
    const relay = w.h.relay!;
    const owner = await w.h.signIn('creator-again-counted', { use: 'admin' });
    const measure = async (send: () => Promise<{ status: number; body: unknown }>, lost: Promise<void> | null = null) => {
        const before = relay.counts().roundTrips;
        const mints = w.mints.length;
        w.h.log.clear();
        const answer = await send();
        if (lost !== null) await lost;
        assert.equal(answer.status, 201, JSON.stringify(answer.body));
        const statements = w.h.log.statements().map((s) => s.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase().replace(/ from$/, ''));
        return { statements: statements.length, roundTrips: relay.counts().roundTrips - before, mints: w.mints.length - mints, shape: statements, outcome: w.h.answered.at(-1)?.outcome };
    };
    // Cold, then warm: the counts are the warm ones, a connection's opening aside. Each repetition's operation the first time's.
    const projectKey = randomUUID();
    await measure(() => createProject(w, owner, { name: 'Field notes 0' }, projectKey));
    const projectId = ((await createProject(w, owner, { name: 'Field notes 1' })).body as { projectId: string }).projectId;
    const spaceKey = randomUUID();
    await measure(() => createSpace(w, owner, projectId, { name: 'Operations 0' }, spaceKey));
    const counted = {
        'a project asked again': await measure(() => createProject(w, owner, { name: 'Field notes 0' }, projectKey)),
        'a project asked again, its COMMIT\'s answer lost': await measure(() => createProject(w, owner, { name: 'Field notes 0' }, projectKey), w.loseNextCommit()),
        'a project made, its COMMIT\'s answer lost': await measure(() => createProject(w, owner, { name: 'Field notes 2' }), w.loseNextCommit()),
        'a Space asked again': await measure(() => createSpace(w, owner, projectId, { name: 'Operations 0' }, spaceKey)),
        'a Space asked again, its COMMIT\'s answer lost': await measure(() => createSpace(w, owner, projectId, { name: 'Operations 0' }, spaceKey), w.loseNextCommit()),
        'a Space made, its COMMIT\'s answer lost': await measure(() => createSpace(w, owner, projectId, { name: 'Operations 1' }), w.loseNextCommit()),
    };
    t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(counted).map(([what, c]) => [what, [c.statements, c.roundTrips, c.mints]]))));
    // The caller's read, then one transaction -- BEGIN, the row conditioned on the caller and on no receipt of its key, which the
    // receipt found empties, so that it writes nothing, COMMIT --, then the operation's row read again, after the COMMIT: 5 statements,
    // 8 round trips. A creation that made its row has the minting's own in its transaction too, as in the test above: 9 and 15. The read
    // again is read by its place.
    const taken = ['begin isolation level', 'with admin as', 'commit'];
    const made = ['begin isolation level', 'with admin as', 'savepoint "s0"', 'select "project_id"', 'select "key_id"', 'insert into "core"."enclave_wraps"', 'commit'];
    for (const [what, c] of Object.entries(counted)) {
        assert.deepEqual(c.shape.slice(1, -1), what.includes('made') ? made : taken, what);
        assert.match(c.shape.at(-1) ?? '', /^select /, `${what}: the operation's row read again, last`);
        assert.deepEqual([c.statements, c.roundTrips, c.mints], what.includes('made') ? [9, 15, 1] : [5, 8, 1], what);
        // The branch each took, by its answer's outcome: the row read again, after a COMMIT whose answer the route heard or lost.
        assert.deepEqual(c.outcome, what.includes('lost') ? { repeated: true, failure: 'CreationFailure', code: 'CONNECTION_CLOSED' } : { repeated: true }, what);
    }
});

type Sql = CreationWorld['h']['scratch']['sql'];

/** The backends of the suite's database that wait on a lock, each with the backends it waits for, as the server shows them. */
async function lockWaits(w: CreationWorld): Promise<Array<{ readonly pid: number; readonly blockedBy: number[]; readonly query: string }>> {
    const waiters = await heldWaiters(w.h.scratch.sql, w.h.scratch.name);
    const blockers = await w.h.scratch.sql<Array<{ pid: number; blockedBy: number[] }>>`SELECT pid, pg_catalog.pg_blocking_pids(pid) AS "blockedBy"
        FROM pg_catalog.pg_stat_activity WHERE pid = ANY (${waiters.map((x) => x.pid)}::int[])`;
    return waiters.map((x) => ({ pid: x.pid, blockedBy: blockers.find((b) => b.pid === x.pid)?.blockedBy ?? [], query: x.query.slice(0, 40) }));
}

/** Resolves with the waits once `n` backends wait on a lock, on the server's word; rejects if `pending` settles first. Never a sleep. */
async function waitedOn(w: CreationWorld, n: number, pending: Promise<unknown>, what: string): Promise<Awaited<ReturnType<typeof lockWaits>>> {
    let settled = false;
    pending.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const waits = await lockWaits(w);
        if (waits.length >= n) return waits;
        if (settled) throw new Error(`${what}: answered without waiting`);
        await new Promise<void>((resolve) => { setImmediate(resolve); });
    }
}

/**
 * Two creations of one operation at once: the first held at its INSERT's foreign key by the suite's lock on `pause`'s row, uncommitted; the
 * second waits on that row at the operation's index, each wait read on the server; `change` runs in that wait; then the first commits. With
 * `lose`, the second's COMMIT's answer is lost: its outcome unknown. The two answers, the second's outcome, and the waits, the second's behind.
 */
async function raced(w: CreationWorld, race: {
    readonly pause: (tx: Sql) => Promise<unknown>; readonly first: () => Promise<Reply>; readonly second: () => Promise<Reply>;
    readonly change: (holder: Sql) => Promise<void>; readonly lose: boolean;
}): Promise<{ readonly winner: Reply; readonly loser: Reply; readonly outcome: unknown; readonly waitedBehindTheFirst: boolean }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: (holder: { readonly tx: Sql; readonly pid: number }) => void;
    const held = new Promise<{ readonly tx: Sql; readonly pid: number }>((resolve) => { taken = resolve; });
    const done = w.h.scratch.sql.begin(async (tx) => {
        await race.pause(tx as unknown as Sql);
        const [{ pid }] = await tx<Array<{ pid: number }>>`SELECT pg_catalog.pg_backend_pid() AS pid`;
        taken({ tx: tx as unknown as Sql, pid });
        await released;
    });
    const holder = await held;
    const answeredBefore = w.h.answered.length;
    let first!: Promise<Reply>;
    let second!: Promise<Reply>;
    let lost: Promise<void> | null = null;
    let waits: Awaited<ReturnType<typeof lockWaits>> = [];
    try {
        first = race.first();
        await waitedOn(w, 1, first, 'the first, at its foreign key');
        // Armed once the first has opened its transaction: the next a route opens is the second's.
        if (race.lose) lost = w.loseNextCommit();
        second = race.second();
        waits = await waitedOn(w, 2, second, 'the second, at the operation\'s index');
        await race.change(holder.tx);
    } finally {
        release();
        await done;
    }
    const [winner, loser] = [await first, await second];
    if (lost !== null) await lost;
    const atTheKey = waits.find((x) => x.blockedBy.includes(holder.pid));
    const atTheIndex = waits.find((x) => atTheKey !== undefined && x !== atTheKey && x.blockedBy.includes(atTheKey.pid));
    // The second's line: the creations answered since the race began, but the first's, which made its row.
    const lines = w.h.answered.slice(answeredBefore).filter((a) => a.method === 'POST' && a.outcome?.repeated !== false);
    assert.equal(lines.length, 1, JSON.stringify(w.h.answered.slice(answeredBefore)));
    return { winner, loser, outcome: lines[0]?.outcome, waitedBehindTheFirst: atTheIndex !== undefined };
}

/** What a race's loser answered, for a table of them: its status, its problem's code or whether it is the winner's creation, and its outcome. */
const lostAs = (r: Awaited<ReturnType<typeof raced>>, id: 'projectId' | 'spaceId') => [r.loser.status,
    (r.loser.body as { code?: string }).code ?? ((r.loser.body as Record<string, unknown>)[id] === (r.winner.body as Record<string, unknown>)[id] ? 'the winner\'s' : 'another'), r.outcome];

/** The outcome a race's loser is answered with: its own, and with its COMMIT's answer lost, the failure beside it. */
const unknownOr = (lose: boolean, outcome: Record<string, unknown>) => (lose ? { ...outcome, failure: 'CreationFailure', code: 'CONNECTION_CLOSED' } : outcome);

// @lesson -- red with a creation whose operation another took reading the operation's row again and no caller, its caller read on a
// snapshot from before its wait, and so one whose COMMIT's answer was lost: a caller that logged out, lost its grant or saw its project
// tombstoned while it waited answered the winner's 201, or 422 where 404 is owed. The read again carries the administration's caller, and
// answers it first.
test('a Space\'s creation whose operation another took while it waited at the operation\'s index, its caller changed in that wait: answered as its first read would answer it now -- logged out 401, its grant revoked 403, its project tombstoned 404 --, for the same request and another, its COMMIT\'s answer heard (answerTaken) or lost (answerUnknown); unchanged, the winner\'s Space, and 422 for another request; the loser writes nothing; each wait read on the server', async (t: TestContext) => {
    const w = await creationWorld(t);
    const answers: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    let n = 0;
    for (const lose of [false, true]) {
        for (const change of ['unchanged', 'logged out', 'grant revoked', 'project tombstoned'] as const) {
            for (const request of ['the same request', 'another request'] as const) {
                // A project of its own, made through the route by its owner; the caller an administrator by a live grant.
                const owner = `raced-space-owner-${++n}`;
                const projectId = ((await createProject(w, await w.h.signIn(owner, { use: 'admin' }), { name: 'Field notes' })).body as { projectId: string }).projectId;
                const subject = `raced-space-admin-${n}`;
                await rows(w.h).user(subject);
                await w.h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${projectId}, ${subject}, ${owner})`;
                const caller = await w.h.signIn(subject, { use: 'admin' });
                const key = randomUUID();
                const before = await held(w);
                const r = await raced(w, {
                    pause: (tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${projectId} FOR UPDATE`,
                    first: () => createSpace(w, caller, projectId, { name: 'Operations' }, key),
                    second: () => createSpace(w, caller, projectId, { name: request === 'another request' ? 'Research' : 'Operations' }, key),
                    change: async (holder) => {
                        if (change === 'logged out') assert.equal((await w.h.request('DELETE', '/v1/sessions/current', { headers: { authorization: `Bearer ${caller.bearer}` } })).status, 204);
                        if (change === 'grant revoked') await w.h.scratch.sql`UPDATE core.project_admins SET revoked_at = granted_at, revoked_by = granted_by WHERE project_id = ${projectId} AND subject = ${subject}`;
                        // The tombstone written by the transaction that holds the project's row, committed with the release.
                        if (change === 'project tombstoned') await holder`UPDATE core.projects SET deleted_at = now() WHERE project_id = ${projectId}`;
                    },
                    lose,
                });
                const after = await held(w);
                const what = `${change}, ${request}, its COMMIT's answer ${lose ? 'lost' : 'heard'}`;
                answers[what] = { winner: r.winner.status, loser: lostAs(r, 'spaceId'), waited: r.waitedBehindTheFirst, written: [after.spaces.length - before.spaces.length, after.wraps.length - before.wraps.length] };
                const refusedAs = {
                    'unchanged': request === 'the same request' ? [201, 'the winner\'s', unknownOr(lose, { repeated: true })] : [422, 'idempotency_key_reused', unknownOr(lose, { refusal: 'idempotency_key_reused' })],
                    'logged out': [401, 'unauthorized', unknownOr(lose, { reason: 'no_live_session' })],
                    'grant revoked': [403, 'not_a_member', unknownOr(lose, { refusal: 'not_a_member' })],
                    'project tombstoned': [404, 'project_not_found', unknownOr(lose, { refusal: 'project_not_found' })],
                }[change];
                expected[what] = { winner: 201, loser: refusedAs, waited: true, written: [1, 1] };
            }
        }
    }
    assert.deepEqual(answers, expected);
});

// @lesson -- the same class for a project's creation, whose first read is the session the proof's key holds, with its use: red where a
// creator that logged out while its creation waited at the operation's index is answered 201 with the winner's project -- its role, its
// administrators -- where its 401 is owed. The read again carries that session.
test('a project\'s creation whose operation another took while it waited at the operation\'s index, its creator logged out in that wait: 401 as its first read would answer it now, for the same request and another, its COMMIT\'s answer heard (answerTaken) or lost (answerUnknown); unchanged, the winner\'s project, and 422 for another request; the loser writes nothing; each wait read on the server', async (t: TestContext) => {
    const w = await creationWorld(t);
    const answers: Record<string, unknown> = {};
    const expected: Record<string, unknown> = {};
    let n = 0;
    for (const lose of [false, true]) {
        for (const change of ['unchanged', 'logged out'] as const) {
            for (const request of ['the same request', 'another request'] as const) {
                // The creator's account first, which the suite's lock holds: each creation's row waits at its owner's foreign key.
                const subject = `raced-creator-${++n}`;
                await rows(w.h).user(subject);
                const creator = await w.h.signIn(subject, { use: 'admin' });
                const key = randomUUID();
                const before = await held(w);
                const r = await raced(w, {
                    pause: (tx) => tx`SELECT 1 FROM core.users WHERE subject = ${subject} FOR UPDATE`,
                    first: () => createProject(w, creator, { name: 'Field notes' }, key),
                    second: () => createProject(w, creator, { name: request === 'another request' ? 'Other notes' : 'Field notes' }, key),
                    change: async () => {
                        if (change === 'logged out') assert.equal((await w.h.request('DELETE', '/v1/sessions/current', { headers: { authorization: `Bearer ${creator.bearer}` } })).status, 204);
                    },
                    lose,
                });
                const after = await held(w);
                const what = `${change}, ${request}, its COMMIT's answer ${lose ? 'lost' : 'heard'}`;
                answers[what] = { winner: r.winner.status, loser: lostAs(r, 'projectId'), waited: r.waitedBehindTheFirst, written: [after.projects.length - before.projects.length, after.wraps.length - before.wraps.length] };
                const refusedAs = change === 'logged out' ? [401, 'unauthorized', unknownOr(lose, { reason: 'no_live_session' })]
                    : request === 'the same request' ? [201, 'the winner\'s', unknownOr(lose, { repeated: true })] : [422, 'idempotency_key_reused', unknownOr(lose, { refusal: 'idempotency_key_reused' })];
                expected[what] = { winner: 201, loser: refusedAs, waited: true, written: [1, 1] };
            }
        }
    }
    assert.deepEqual(answers, expected);
});

// ---- the account port on: the account service is asked for the project's place before anything is minted or written

/** A world whose installation answers to an account service, a double on the loopback that allows every project unless told otherwise. */
async function accountedWorld(t: TestContext): Promise<{ readonly w: CreationWorld; readonly double: ServiceDouble; readonly places: () => Asked[] }> {
    const double = await accountServiceDouble(() => ({ status: 201, body: { account: 'org_1' } }));
    t.after(() => double.close());
    const w = await creationWorld(t, { accounts: createAccountsClient({ service: double.service, callMs: 1_000 }) });
    return { w, double, places: () => double.asked.filter((each) => each.method === 'PUT') };
}

test('with the account port on, a project\'s place is asked under the id and the incarnation its row then holds, before its root is minted; the account named goes with it; asked again once made, the service is not asked', async (t: TestContext) => {
    const { w, double, places } = await accountedWorld(t);
    const session = await w.h.signIn('accounted-creator', { use: 'admin' });
    const mintsAtTheAsking: number[] = [];
    double.answer = () => { mintsAtTheAsking.push(w.mints.length); return { status: 201, body: { account: 'org_1' } }; };
    const key = randomUUID();
    const first = await createProject(w, session, { name: 'Field notes', account: 'org_1' }, key);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const [row] = await w.h.scratch.sql<Array<{ project_id: string; incarnation_id: string }>>`SELECT project_id, incarnation_id FROM core.projects`;
    assert.equal(row!.project_id, (first.body as { projectId: string }).projectId);
    assert.deepEqual(places().map(({ path, body }) => [path, body]), [[`/core/v1/projects/${row!.project_id}`, { incarnation: row!.incarnation_id, subject: 'accounted-creator', name: 'Field notes', account: 'org_1' }]]);
    assert.deepEqual(mintsAtTheAsking, [0], 'asked before anything was minted');
    const again = await createProject(w, session, { name: 'Field notes', account: 'org_1' }, key);
    assert.deepEqual([again.status, again.body], [201, first.body]);
    for (const other of [{ name: 'Field notes' }, { name: 'Field notes', account: 'org_2' }, { name: 'Other notes', account: 'org_1' }]) {
        const reused = await createProject(w, session, other, key);
        assert.deepEqual([reused.status, reused.body], [422, refusal('idempotency_key_reused')], JSON.stringify(other));
    }
    assert.deepEqual([places().length, w.mints.length], [1, 1], 'a request answered by its row asks and mints nothing');
});

test('with the account port on, a creation that failed once its place was given asks again for that very place: the masker away, then back; the operation\'s row deleted, the key asks for none', async (t: TestContext) => {
    const { w, places } = await accountedWorld(t);
    const session = await w.h.signIn('accounted-retry', { use: 'admin' });
    const key = randomUUID();
    w.down = true;
    const away = await createProject(w, session, { name: 'Field notes' }, key);
    assert.deepEqual([away.status, (away.body as { code: string }).code], [503, 'masker_unavailable']);
    assert.deepEqual((await held(w)).projects, []);
    w.down = false;
    const made = await createProject(w, session, { name: 'Field notes' }, key);
    assert.equal(made.status, 201);
    const [first, second] = places();
    assert.equal(places().length, 2);
    assert.deepEqual([second!.path, second!.body], [first!.path, first!.body], 'one place, asked twice');
    assert.equal(first!.path, `/core/v1/projects/${(made.body as { projectId: string }).projectId}`);
    await w.h.scratch.sql`UPDATE core.projects SET deleted_at = now()`;
    assert.equal((await createProject(w, session, { name: 'Field notes' }, key)).status, 422);
    assert.equal(places().length, 2, 'a key that makes nothing more asks for no place');
});

test('with the account port on, each refusal of the service is the creation\'s own, and a service away, silent, or answering outside its contract is 503 accounts_unavailable: nothing minted, nothing written, and the same request makes the project once the service allows it', async (t: TestContext) => {
    const { w, double } = await accountedWorld(t);
    const accounts = [{ id: 'org_1', name: 'TEST one' }, { id: 'org_2', name: 'TEST two' }];
    const refusals: Array<readonly [ReturnType<ServiceDouble['answer']>, number, unknown, Record<string, unknown>]> = [
        [{ status: 409, body: { error: { code: 'account_required', message: 'x' }, accounts } }, 409, { ...refusal('account_required'), accounts }, { refusal: 'account_required' }],
        [{ status: 403, body: { error: { code: 'not_a_member', message: 'x' } } }, 403, refusal('not_an_account_member'), { refusal: 'not_an_account_member' }],
        [{ status: 409, body: { error: { code: 'plan_limit', message: 'x' } } }, 409, refusal('plan_limit'), { refusal: 'plan_limit' }],
        [{ status: 403, body: { error: { code: 'account_suspended', message: 'x' } } }, 403, refusal('account_suspended'), { refusal: 'account_suspended' }],
        [{ status: 409, body: { error: { code: 'conflict', message: 'x' } } }, 503, refusal('accounts_unavailable'), { refusal: 'accounts_unavailable', accountsAnswer: 'another_status', status: 409 }],
        [{ status: 500 }, 503, refusal('accounts_unavailable'), { refusal: 'accounts_unavailable', accountsAnswer: 'another_status', status: 500 }],
        [{ status: 200, text: 'no json' }, 503, refusal('accounts_unavailable'), { refusal: 'accounts_unavailable', accountsAnswer: 'malformed_answer', status: 200 }],
        ['cut', 503, refusal('accounts_unavailable'), { refusal: 'accounts_unavailable', accountsAnswer: 'no_answer' }],
        ['silence', 503, refusal('accounts_unavailable'), { refusal: 'accounts_unavailable', accountsAnswer: 'timed_out' }],
    ];
    for (const [n, [answer, status, body, outcome]] of refusals.entries()) {
        // A creator each: the limit of a credential's creations is five at once.
        const session = await w.h.signIn(`accounted-refused-${n}`, { use: 'admin' });
        const key = randomUUID();
        double.answer = () => answer;
        const told = await createProject(w, session, { name: 'Field notes' }, key);
        assert.deepEqual([told.status, told.body, w.h.answered.at(-1)?.outcome], [status, body, outcome], JSON.stringify(answer));
        assert.equal(told.headers.get('retry-after') !== null, status === 503, 'when to ask again, of a 503 alone');
        assert.deepEqual([w.mints.length, (await held(w)).projects.length], [n, n], 'nothing minted, nothing written');
        double.answer = () => ({ status: 200, body: { account: 'org_1' } });
        assert.equal((await createProject(w, session, { name: 'Field notes' }, key)).status, 201);
    }
});

test('with the account port on, two creations racing under one key name one project: the second gives way at the row of the first and is answered it, neither failed; one row, one wrap', async (t: TestContext) => {
    const { w, places } = await accountedWorld(t);
    const session = await w.h.signIn('accounted-race', { use: 'admin' });
    const key = randomUUID();
    let both: Array<Promise<Reply>> = [];
    await w.h.scratch.sql.begin(async (tx) => {
        await tx`INSERT INTO core.users (subject) VALUES ('accounted-race')`;
        both = [createProject(w, session, { name: 'Field notes' }, key), createProject(w, session, { name: 'Field notes' }, key)];
        await waiting(w, 2);
    });
    const [a, b] = await Promise.all(both);
    assert.deepEqual([a!.status, b!.status, b!.body], [201, 201, a!.body]);
    assert.deepEqual(w.h.answered.slice(-2).map((x) => JSON.stringify(x.outcome)).sort(), ['{"repeated":false}', '{"repeated":true}']);
    assert.equal(new Set(places().map((each) => JSON.stringify([each.path, each.body]))).size, 1, 'both asked for one place');
    const tables = await held(w);
    assert.deepEqual([tables.projects.length, tables.wraps.length], [1, 1]);
});

test('with the account port off, a creation that names an account is refused as any member the body does not hold is; and one made with the port on is counted: a statement and two round trips more than with it off', async (t: TestContext) => {
    const off = await creationWorld(t);
    const alone = await off.h.signIn('unaccounted', { use: 'admin' });
    const named = await createProject(off, alone, { name: 'Field notes', account: 'org_1' });
    const unknown = await createProject(off, alone, { name: 'Field notes', another: 'org_1' });
    assert.deepEqual([named.status, named.body], [400, unknown.body]);
    assert.equal((named.body as { code: string }).code, 'invalid_request');
    const { w } = await accountedWorld(t);
    const session = await w.h.signIn('accounted-counted', { use: 'admin' });
    await createProject(w, session, { name: 'Field notes 0' });
    const before = w.h.relay!.counts().roundTrips;
    w.h.log.clear();
    assert.equal((await createProject(w, session, { name: 'Field notes 1' })).status, 201);
    assert.deepEqual([w.h.log.statements().length, w.h.relay!.counts().roundTrips - before], [9, 15]);
});
