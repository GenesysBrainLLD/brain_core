// createEndUser and deleteEndUser through the whole binding over a live Postgres: an end user minted for the app of the key that asks, the row
// holding her id and her app alone; asked again with its Idempotency-Key, the end user of the first time; deleted by a key of her app, read
// as none by every request from then on, her creation's operation free, an audit line that names the key's lineage alone;
// each refused, by its code, for a session, a key of another project, of another app or that does not hold, nothing written; and what each
// costs on the socket, warm. What the worker purges of her after it is services/core/src/worker/endUserDeletion.test.ts's.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { END_USER_FORMAT } from '../../../../packages/kernel-authorization/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { markEndUserDeleted, readEndUserDeletion } from '../repositories/endUsers.ts';
import { askUnderKey, readAskUnderKey } from '../repositories/personRequests.ts';
import { apiKeyWorld, newClientKey, type WrittenKey } from '../repositories/testing/apiKeyWorld.ts';
import { CREDENTIAL_LIMITS } from './credentialLimits.ts';
import { maskerWith, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const WAITS = { timeout: 60_000 };
const [PRJ, OTHER] = [projectIdOf('endusers'), projectIdOf('elsewhere')];
const SPACE = spaceIdOf('notes');
const IDENTITY = '0a'.repeat(8);
let app = '';
let otherApp = '';

/** The workspaces the masker's double was told a deletion committed in: none by these routes, what she wrote being there until the worker takes it. */
const told: string[] = [];

before(async () => {
    h = await startHarness({ relay: {}, masker: maskerWith({ erasureForget: async (request) => {
        told.push(request.workspace);
        return { sessions: 0 };
    } }) });
    keys = apiKeyWorld(h.scratch);
    for (const project of [PRJ, OTHER]) {
        await rows(h).project(project, 'owner');
        await rows(h).space(project, SPACE);
    }
    app = await keys.app(PRJ);
    otherApp = await keys.app(PRJ);
    await h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${PRJ}, ${IDENTITY}, 'name', 'PERSON', ${IDENTITY.repeat(4)})`;
});
after(async () => { await h?.close(); });

/** A key of `appId`, held by the owner of its project, made a second before the harness's instant. */
function key(appId = app, spec: Partial<Parameters<typeof keys.key>[0]> = {}): Promise<WrittenKey> {
    return keys.key({ projectId: PRJ, appId, heldBy: 'owner', spaceIds: [SPACE], createdAt: new Date(h.clock.now() - 1_000), ...spec });
}

/** A mint as a client asks it: the key's bearer, its proof signed with the key's client key unless another is given, its operation. */
function mint(signer: WrittenKey, operation: string = randomUUID(), over: { readonly projectId?: string; readonly proofKey?: WrittenKey['client'] } = {}): Promise<Reply> {
    return h.request('POST', `/v1/projects/${over.projectId ?? PRJ}/end-users`, {
        headers: { authorization: `Bearer ${signer.bearer}`, 'idempotency-key': operation }, proof: { key: (over.proofKey ?? signer.client).privateJwk },
    });
}

/** A deletion as a client asks it: a key's bearer and its proof, or a session's bearer. */
function remove(by: WrittenKey | { readonly session: string }, endUserId: string, over: { readonly projectId?: string; readonly proofKey?: WrittenKey['client'] } = {}): Promise<Reply> {
    const path = `/v1/projects/${over.projectId ?? PRJ}/end-users/${endUserId}`;
    if ('session' in by) return h.request('DELETE', path, { headers: { authorization: `Bearer ${by.session}` } });
    return h.request('DELETE', path, { headers: { authorization: `Bearer ${by.bearer}` }, proof: { key: (over.proofKey ?? by.client).privateJwk } });
}

/** An end user's asking of her erasure through a key: what a request that names her is answered. */
const asHer = (signer: WrittenKey, endUserId: string): Promise<Reply> => h.request('POST', `/v1/projects/${PRJ}/erasure-requests`, {
    headers: { authorization: `Bearer ${signer.bearer}`, 'gb-end-user': endUserId }, body: { identity: IDENTITY }, proof: { key: signer.client.privateJwk },
});
const codeOf = (reply: Reply) => [reply.status, (reply.body as { code?: string } | null)?.code ?? null];

/** The end users the project's rows hold. */
const stored = async () => h.scratch.sql<Array<{ end_user_id: string; app_id: string; idempotency_key_digest: string }>>`
    SELECT end_user_id, app_id, idempotency_key_digest FROM core.end_users ORDER BY created_at, end_user_id`;

/** A request's statements, as the server logged them, and its round trips on the relay. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<{ readonly reply: Reply; readonly statements: number; readonly roundTrips: number }> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const statements = h.log.statements().length;
    t.diagnostic(`${what}: ${statements} statements, ${roundTrips} round trips`);
    return { reply, statements, roundTrips };
}

test('@lesson an end user is minted for the key\'s app, her row its id and her app alone; asked again with its Idempotency-Key, the end user of the first time, a key of another app another end user', WAITS, async () => {
    const writer = await key();
    const operation = randomUUID();
    const first = await mint(writer, operation);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const { endUserId } = first.body as { endUserId: string };
    assert.match(endUserId, END_USER_FORMAT);
    const [row] = (await stored()).filter((r) => r.end_user_id === endUserId);
    assert.deepEqual(row, { end_user_id: endUserId, app_id: app, idempotency_key_digest: createHash('sha256').update(operation).digest('hex') });
    const again = await mint(await key(), operation);
    assert.deepEqual([again.status, (again.body as { endUserId: string }).endUserId], [201, endUserId], 'another key of the app, the same operation: her');
    const another = await mint(writer);
    assert.equal(another.status, 201);
    assert.notEqual((another.body as { endUserId: string }).endUserId, endUserId, 'another operation, another end user');
    const ofAnotherApp = await mint(await key(otherApp), operation);
    assert.equal(ofAnotherApp.status, 201);
    assert.notEqual((ofAnotherApp.body as { endUserId: string }).endUserId, endUserId, 'another app\'s key under the same operation: its own end user');
    assert.deepEqual((await stored()).filter((r) => r.app_id === otherApp).length, 1);
});

test('@lesson a mint is refused, each by its code, for a session, a key of another project, a key revoked and a key presented with another client\'s key, and writes nothing', WAITS, async () => {
    const before = (await stored()).length;
    const session = await h.signIn('owner', { use: 'admin' });
    const bySession = await h.request('POST', `/v1/projects/${PRJ}/end-users`, { headers: { authorization: `Bearer ${session.bearer}`, 'idempotency-key': randomUUID() } });
    assert.deepEqual([bySession.status, (bySession.body as { code: string }).code], [403, 'api_key_required']);
    const outside = await mint(await key(), randomUUID(), { projectId: OTHER });
    assert.deepEqual([outside.status, (outside.body as { code: string }).code], [403, 'not_a_member']);
    const revoked = await key();
    await keys.revoke(revoked.keyId, new Date(h.clock.now() - 500));
    const byRevoked = await mint(revoked);
    assert.deepEqual([byRevoked.status, (byRevoked.body as { code: string }).code], [401, 'unauthorized']);
    const stolen = await mint(await key(), randomUUID(), { proofKey: newClientKey() });
    assert.deepEqual([stolen.status, (stolen.body as { code: string }).code], [401, 'unauthorized']);
    const noKey = await h.request('POST', `/v1/projects/${PRJ}/end-users`, { headers: { authorization: `Bearer ${(await key()).bearer}` }, proof: { key: newClientKey().privateJwk } });
    assert.deepEqual([noKey.status, (noKey.body as { code: string }).code], [400, 'idempotency_key_required']);
    assert.equal((await stored()).length, before, 'nothing written');
});

test('what a mint costs, warm: 2 statements and 4 round trips, asked again 1 and 2; refused before any statement for a session and an operation\'s key missing, at the first for a key of another project', WAITS, async (t) => {
    const writer = await key();
    await mint(writer);
    const operation = randomUUID();
    const minted = await counted(t, 'a mint', () => mint(writer, operation));
    assert.deepEqual([minted.reply.status, minted.statements, minted.roundTrips], [201, 2, 4]);
    const again = await counted(t, 'a mint asked again', () => mint(writer, operation));
    assert.deepEqual([again.reply.status, again.statements, again.roundTrips], [201, 1, 2]);
    const session = await h.signIn('owner', { use: 'admin' });
    const bySession = await counted(t, 'a session', () => h.request('POST', `/v1/projects/${PRJ}/end-users`, { headers: { authorization: `Bearer ${session.bearer}`, 'idempotency-key': randomUUID() } }));
    assert.deepEqual([bySession.reply.status, bySession.statements], [403, 0]);
    const outside = await counted(t, 'a key of another project', () => mint(writer, randomUUID(), { projectId: OTHER }));
    assert.deepEqual([outside.reply.status, outside.statements, outside.roundTrips], [403, 1, 2]);
});

test('@lesson a mint that meets another of its operation in flight answers the end user that one wrote: its write waits on the operation\'s index, inserts nothing, and the operation is read again', WAITS, async (t) => {
    const writer = await key();
    await mint(writer);
    const operation = randomUUID();
    const theirs = `eu_${'5a'.repeat(12)}`;
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const other = h.scratch.sql.begin(async (tx) => {
        await tx`INSERT INTO core.end_users (end_user_id, project_id, app_id, idempotency_key_digest)
            VALUES (${theirs}, ${PRJ}, ${app}, ${createHash('sha256').update(operation).digest('hex')})`;
        taken();
        await released;
    });
    await held;
    let raced: Awaited<ReturnType<typeof counted>>;
    try {
        raced = await counted(t, 'a mint that met another of its operation', async () => {
            const pending = mint(writer, operation);
            await heldWaitsReach(t, h.scratch.sql, h.scratch.name, 1, 'a mint that met another of its operation', pending);
            release();
            return pending;
        });
    } finally {
        release();
        await other;
    }
    assert.deepEqual([raced.reply.status, (raced.reply.body as { endUserId: string }).endUserId, raced.statements, raced.roundTrips], [201, theirs, 3, 6]);
});

// @lesson -- red with the mark left out of the row every request finds her by (endUsers.ts, namedEndUser): a request named her after her deletion; red with her
// creation's operation kept (markEndUserDeleted): the app's retry of a creation answered an end user deleted.
test('@lesson an end user is deleted by a key of her app that may write: 204, and no request names her from then on; asked again 404; her creation\'s operation mints another; the masker is told nothing yet, the audit says the key\'s lineage and the kind, never whom', WAITS, async () => {
    const writer = await key();
    const operation = randomUUID();
    const { endUserId } = (await mint(writer, operation)).body as { endUserId: string };
    const { endUserId: other } = (await mint(writer)).body as { endUserId: string };
    assert.deepEqual(codeOf(await asHer(writer, endUserId)), [201, null], 'the control: a request names her');
    const deleter = await key(app, { operations: ['ingest'] });
    const gone = await remove(deleter, endUserId);
    assert.equal(gone.status, 204, JSON.stringify(gone.body));
    assert.deepEqual(told, [], 'a tell puts down the project\'s identity step in flight, for nothing that went yet');
    for (const signer of [writer, await key(app, { operations: ['search'] })]) assert.deepEqual(codeOf(await asHer(signer, endUserId)), [404, 'end_user_not_found']);
    assert.deepEqual(codeOf(await asHer(writer, other)), [201, null], 'another end user of the app, as before');
    assert.deepEqual(codeOf(await remove(writer, endUserId)), [404, 'end_user_not_found'], 'asked again');
    const anew = await mint(writer, operation);
    assert.equal(anew.status, 201);
    assert.notEqual((anew.body as { endUserId: string }).endUserId, endUserId, 'the operation that made her is free: another end user');
    const lines = await h.scratch.sql`SELECT actor_kind, actor_id, kind, row_to_json(a)::text AS line FROM core.deletion_audits a WHERE project_ref = ${PRJ}`;
    assert.deepEqual(lines.map((l) => [l.actor_kind, l.actor_id, l.kind, String(l.line).includes(endUserId) || String(l.line).includes(app)]), [['api_key', deleter.lineageId, 'end_user', false]]);
});

// @lesson -- red with a key's operations read by no one (endUserRoutes.ts, createDeleteEndUserRoute, keyMayDo): a key given the search alone deleted an end user with all she wrote;
// red with them asked after the project or her row: such a key learns whose project it is, or whether she is there.
test('@lesson a deletion is refused, each by its code, for a session, a key that may not write, a key of another project, of another app, revoked or presented with another client\'s key, for an end user of none; nothing is marked', WAITS, async () => {
    const writer = await key();
    const { endUserId } = (await mint(writer)).body as { endUserId: string };
    const revoked = await key();
    await keys.revoke(revoked.keyId, new Date(h.clock.now() - 500));
    for (const [what, ask, answer] of [
        ['a session, the owner\'s', async () => remove({ session: (await h.signIn('owner', { use: 'admin' })).bearer }, endUserId), [403, 'api_key_required']],
        ...([['search'], ['chat'], ['history'], ['search', 'chat', 'history']] as const).map((operations) => [`a key given ${operations.join(' and ')} alone`,
            async () => remove(await key(app, { operations }), endUserId), [403, 'operation_not_permitted']] as const),
        ['such a key, another project\'s path', async () => remove(await key(app, { operations: ['search'] }), endUserId, { projectId: OTHER }), [403, 'operation_not_permitted']],
        ['such a key, an end user of none', async () => remove(await key(app, { operations: ['search'] }), `eu_${'0'.repeat(24)}`), [403, 'operation_not_permitted']],
        ['another project\'s path', async () => remove(writer, endUserId, { projectId: OTHER }), [403, 'not_a_member']],
        ['a key of another app', async () => remove(await key(otherApp), endUserId), [404, 'end_user_not_found']],
        ['a key revoked', async () => remove(revoked, endUserId), [401, 'unauthorized']],
        ['another client\'s key', async () => remove(writer, endUserId, { proofKey: newClientKey() }), [401, 'unauthorized']],
        ['an end user of none', async () => remove(writer, `eu_${'0'.repeat(24)}`), [404, 'end_user_not_found']],
        ['an id of another form', async () => remove(writer, 'eu_HER'), [400, 'invalid_request']],
    ] as const) assert.deepEqual(codeOf(await ask()), [...answer], what);
    const [row] = await h.scratch.sql`SELECT deleted_at FROM core.end_users WHERE end_user_id = ${endUserId}`;
    assert.equal(row?.deleted_at, null);
});

test('what a deletion costs, warm: 2 statements and 4 round trips; none for a session, 1 and 2 for an end user of another app; past the limit of its credential 429 before any statement', WAITS, async (t) => {
    const writer = await key();
    await mint(writer);
    const { endUserId } = (await mint(writer)).body as { endUserId: string };
    const gone = await counted(t, 'a deletion', () => remove(writer, endUserId));
    assert.deepEqual([gone.reply.status, gone.statements, gone.roundTrips], [204, 2, 4]);
    const again = await counted(t, 'a deletion asked again', () => remove(writer, endUserId));
    assert.deepEqual([again.reply.status, again.statements, again.roundTrips], [404, 1, 2]);
    const session = (await h.signIn('owner', { use: 'admin' })).bearer;
    assert.deepEqual((({ reply, statements }) => [reply.status, statements])(await counted(t, 'a session', () => remove({ session }, endUserId))), [403, 0]);
    // The harness's clock stands still: no token comes back while the burst is spent.
    for (let i = 2; i < CREDENTIAL_LIMITS.end_user_deletion.burst; i++) await remove(writer, endUserId);
    const limited = await counted(t, 'past its limit', () => remove(writer, endUserId));
    assert.deepEqual([codeOf(limited.reply), limited.statements], [[429, 'rate_limited'], 0]);
});

// Between a request's two statements, as its route sends them: the second reads the key, and her row, again.
// @lesson -- red with the deletion's write under the project and the app alone (endUsers.ts, markEndUserDeleted, held): a key revoked since deleted her; and red with
// an asking's write that takes her row as the first statement read it (personRequests.ts, askUnderKey, deleted_at): a request of hers written after her deletion.
test('@lesson the second statement reads again what the first one read: a key revoked between them deletes no one; an end user deleted between them asks nothing', WAITS, async () => {
    const writer = await key();
    const { endUserId } = (await mint(writer)).body as { endUserId: string };
    const dying = await key();
    const at = h.clock.now();
    const read = await readEndUserDeletion(h.scratch.db, dying.proof(at), endUserId);
    assert.ok(read.key !== null && read.minted, 'the control: the first statement finds the key and her');
    await keys.revoke(dying.keyId, new Date(at - 1));
    assert.deepEqual(await markEndUserDeleted(h.scratch.db, dying.proof(at), PRJ, endUserId, 'TEST_channel'), { admitted: false, deleted: false });
    assert.deepEqual(await markEndUserDeleted(h.scratch.db, (await key(otherApp)).proof(at), PRJ, endUserId, 'TEST_channel'), { admitted: true, deleted: false }, 'a key of another app');
    const asked = { kind: 'erasure', identity: IDENTITY, other: null } as const;
    const first = await readAskUnderKey(h.scratch.db, writer.proof(at), endUserId, PRJ, asked);
    assert.ok(first.key !== null && first.endUserMinted, 'the control: she is the app\'s, not deleted');
    assert.deepEqual(await markEndUserDeleted(h.scratch.db, writer.proof(at), PRJ, endUserId, 'TEST_channel'), { admitted: true, deleted: true });
    assert.deepEqual(await markEndUserDeleted(h.scratch.db, writer.proof(at), PRJ, endUserId, 'TEST_channel'), { admitted: true, deleted: false }, 'deleted once: one line, one instant');
    const written = await askUnderKey(h.scratch.db, writer.proof(at), endUserId, { projectId: PRJ, requestId: `req_${'ad'.repeat(12)}`, asked, at });
    assert.deepEqual([written.admitted, written.endUserMinted, written.made], [true, false, null]);
    assert.equal((await h.scratch.sql`SELECT 1 FROM core.person_requests WHERE request_id = ${`req_${'ad'.repeat(12)}`}`).length, 0);
});
