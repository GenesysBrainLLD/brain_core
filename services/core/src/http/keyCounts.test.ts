// The cost of the administration's writes on the socket, counted with the relay and
// the server's statement log the suites use (services/core/src/repositories/testing/heldRelay.ts, statementLog.ts), each route driven
// through the real boundary, warm: the issue and the adoption, 5 statements and 8 round trips -- the caller's read (2), BEGIN (1), the
// subject's lock (2), the INSERT ... SELECT (2), COMMIT (1) --; the rotation, 6 and 10, the key it replaces locked and read before its
// instant in a statement of its own; the revocation of what a subject holds, 5 and 8, in the branch that commits and in the one whose
// re-read fails and rolls back, why it does read in that statement; a key's revocation and an app's creation, update or removal, one
// statement and two round trips, and the creation that lost the race to its operation two and four, the winner read again outside the
// snapshot that did not see it (`services/core/src/repositories/apps.ts` says why). A key's cost on the data plane, a session's, is held
// by the sealed search's suite (tools/sealed/searchRoute.test.ts). A delegation refused for a Space no live one of the project costs what
// its write costs, its statement saying why; one refused for its app, 6 and 10, its error branch's one read after; a dry run, 1 and 2.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters, heldWaitsReach } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { apiKeyWorld, newAppId } from '../repositories/testing/apiKeyWorld.ts';
import { ORIGIN, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
let keys: ReturnType<typeof apiKeyWorld>;
const PRJ = projectIdOf('counts');
const SPACE = spaceIdOf('s1');
const OWNER = 'owner-counts';
const ADMIN = 'admin-counts';
let app = '';

before(async () => {
    h = await startHarness({ relay: {} });
    keys = apiKeyWorld(h.scratch);
    await rows(h).project(PRJ, OWNER);
    await rows(h).space(PRJ, SPACE);
    await keys.admin(PRJ, ADMIN, OWNER);
    app = await keys.app(PRJ);
});
after(async () => { await h?.close(); });

const operation = () => randomUUID();
const auth = (bearer: string, op?: string) => ({ authorization: `Bearer ${bearer}`, ...(op === undefined ? {} : { 'idempotency-key': op }) });
const seconds = () => Math.floor(h.clock.now() / 1000);

/** A request's statements, as the server logged them, whole and by their first words, and its round trips on the relay. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<{ readonly reply: Reply; readonly statements: string[]; readonly texts: string[]; readonly roundTrips: number }> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const texts = h.log.statements();
    const statements = texts.map((text) => text.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase());
    t.diagnostic(`${what}: ${statements.length} statements, ${roundTrips} round trips: ${JSON.stringify(statements)}`);
    return { reply, statements, texts, roundTrips };
}

function issue(bearer: string, extra: Record<string, unknown> = {}): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys`;
    const key = newTestKey();
    return h.request('POST', target, {
        headers: auth(bearer, operation()),
        body: { appId: app, spaces: [SPACE], operations: ['ingest'], clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }), ...extra },
    });
}

test('the issue, the adoption: 5 statements and 8 round trips; the rotation, 6 and 10, its old key locked and read first', async (t) => {
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    await issue(bearer);
    const issued = await counted(t, 'issue', () => issue(bearer));
    assert.equal(issued.reply.status, 201);
    assert.deepEqual([issued.statements.length, issued.roundTrips], [5, 8]);
    assert.deepEqual([issued.statements[1], issued.statements[4]], ['begin isolation level', 'commit']);
    assert.match(issued.statements[2] ?? '', /pg_advisory_xact_lock_shared/);
    const old = (issued.reply.body as { keyId: string }).keyId;
    h.clock.advance(1_000);
    const rotated = await counted(t, 'rotation', () => issue(bearer, { replaces: old, overlapSeconds: 10 }));
    assert.equal(rotated.reply.status, 201);
    assert.deepEqual([rotated.statements.length, rotated.roundTrips], [6, 10]);
    const target = (keyId: string) => `/v1/projects/${PRJ}/keys/${keyId}/adoptions`;
    const adopter = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const fresh = newTestKey();
    const heir = (rotated.reply.body as { keyId: string }).keyId;
    const adopted = await counted(t, 'adoption', () => h.request('POST', target(heir), {
        headers: auth(adopter, operation()), body: { clientKey: fresh.jwk, clientKeyProof: keyProofOf(fresh, { htu: `${ORIGIN}${target(heir)}`, iat: seconds(), bearer: adopter }) },
    }));
    assert.equal(adopted.reply.status, 201);
    assert.deepEqual([adopted.statements.length, adopted.roundTrips], [5, 8]);
});

// @lesson -- red with the refusal of a key's Spaces read in a statement after the one that wrote nothing: an issue and an adoption refused
// so cost a statement and two round trips more than the same request written. The statement that would write says which Spaces held it
// back, and the route refuses by them: the same statements as the write, and no read after. A rotation's first statement holds its Spaces
// before its key, as a Space's deletion takes them (repositories/delegation.ts, lockReplacedStatement): a read in a statement it makes anyway.
test('@lesson an issue, a rotation and an adoption refused for a Space no live one of the project cost what each costs written, 5 and 8, 6 and 10, 5 and 8, the same statements; an issue refused for its app, 6 and 10, the read after; a dry run refused for a Space, 1 and 2', async (t) => {
    const { bearer } = await h.signIn(ADMIN, { use: 'admin' });
    const gone = spaceIdOf('gone');
    await rows(h).space(PRJ, gone);
    const old = (await issue(bearer, { spaces: [SPACE, gone] })).body as { keyId: string };
    const written = await counted(t, 'an issue written', () => issue(bearer));
    await h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${PRJ} AND cluster_id = ${gone}`;
    h.clock.advance(1_000);
    const noApp = await counted(t, 'an app no row holds', () => issue(bearer, { appId: newAppId() }));
    const noSpace = await counted(t, 'a Space no row holds', () => issue(bearer, { spaces: [SPACE, spaceIdOf('none')] }));
    const rotated = await counted(t, 'a rotation', () => issue(bearer, { spaces: [SPACE, gone], replaces: old.keyId, overlapSeconds: 10 }));
    const target = `/v1/projects/${PRJ}/keys/${old.keyId}/adoptions`;
    const adopter = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const fresh = newTestKey();
    const adopted = await counted(t, 'an adoption', () => h.request('POST', target, {
        headers: auth(adopter, operation()), body: { clientKey: fresh.jwk, clientKeyProof: keyProofOf(fresh, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer: adopter }) },
    }));
    const dry = await counted(t, 'a dry run', () => h.request('POST', `/v1/projects/${PRJ}/keys?dryRun=true`, {
        headers: auth(bearer, operation()),
        body: { appId: app, spaces: [gone], operations: ['ingest'], clientKey: fresh.jwk, clientKeyProof: keyProofOf(fresh, { htu: `${ORIGIN}/v1/projects/${PRJ}/keys?dryRun=true`, iat: seconds(), bearer }) },
    }));
    const codes = [written, noApp, noSpace, rotated, adopted, dry].map(({ reply }) => [reply.status, (reply.body as { code?: string }).code]);
    assert.deepEqual(codes, [[201, undefined], [404, 'app_not_found'], [404, 'space_not_found'], [404, 'space_not_found'], [404, 'space_not_found'], [404, 'space_not_found']]);
    assert.deepEqual([noSpace.statements, noSpace.roundTrips], [written.statements, written.roundTrips], 'an issue refused for its Spaces, as one written');
    assert.deepEqual([noApp.statements.length, noApp.roundTrips, rotated.statements.length, rotated.roundTrips], [6, 10, 6, 10]);
    assert.deepEqual([adopted.statements.length, adopted.roundTrips, dry.statements.length, dry.roundTrips], [5, 8, 1, 2]);
    assert.equal(rotated.texts.filter((text) => text.includes('core.clusters')).length, 2, 'the rotation\'s Spaces held in its first statement and read in its INSERT ... SELECT, no statement more');
});

/** What `statement` locks, held by a transaction of the suite's own -- on its own connection, which the relay does not count -- until released. */
async function holding(statement: (tx: typeof h.scratch.sql) => Promise<unknown>): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = h.scratch.sql.begin(async (tx) => {
        await statement(tx as unknown as typeof h.scratch.sql);
        taken();
        await released;
    });
    await held;
    return { release: async () => { release(); await done; } };
}

/** The subject's lock, held by the suite. */
const holdSubjectLock = (subject: string) => holding((tx) => tx`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${JSON.stringify(['authentication', subject])}, 0))`);

/** Resolves once `n` backends of the scratch database wait on a lock, of any kind; rejects if `reply` settles first. */
const waitingOnLocks = (t: TestContext, n: number, reply: Promise<unknown>) => heldWaitsReach(t, h.scratch.sql, h.scratch.name, n, 'the request', reply);

/** Resolves once a backend of the scratch database waits for an advisory lock; rejects if `reply` settles first. Each look a statement of the suite's. */
async function waitingForTheLock(t: TestContext, reply: Promise<unknown>): Promise<void> {
    let settled = false;
    reply.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const n = (await heldWaiters(h.scratch.sql, h.scratch.name)).filter((w) => w.locktype === 'advisory').length;
        if (n > 0) return;
        if (settled) throw new Error('the request answered without waiting for the lock');
        if (t.signal.aborted) throw new Error('the test ran out of time waiting for a wait');
    }
}

test('the revocation of what a subject holds: 5 statements and 8 round trips, committed; and the same, rolled back when its caller\'s re-read fails, why it does read in the re-read\'s own statement', async (t) => {
    const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const bulk = (bearer: string) => h.request('POST', `/v1/projects/${PRJ}/key-revocations`, { headers: auth(bearer), body: { heldBy: ADMIN } });
    await bulk(owner);
    const committed = await counted(t, 'the revocation of what a subject holds', () => bulk(owner));
    assert.equal(committed.reply.status, 200);
    assert.deepEqual([committed.statements.length, committed.roundTrips, committed.statements.at(-1)], [5, 8, 'commit']);
    // A caller refused at its read: one statement, no lock.
    const caller = 'caller-counts';
    await keys.admin(PRJ, caller, OWNER);
    const bearer = (await h.signIn(caller, { use: 'admin' })).bearer;
    await bulk(bearer);
    await h.scratch.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${OWNER} WHERE project_id = ${PRJ} AND subject = ${caller}`;
    const refusedBefore = await counted(t, 'refused at the read', () => bulk(bearer));
    assert.deepEqual([refusedBefore.reply.status, refusedBefore.statements.length, refusedBefore.roundTrips], [403, 1, 2], 'refused before the lock: one statement');
    // The rollback's branch, through the route: the read passes, the lock waits on the suite's own transaction, the caller's grant
    // revoked meanwhile; the re-read fails, ROLLBACK, and why is the caller that same statement read: no statement more.
    await h.scratch.sql`UPDATE core.project_admins SET revoked_at = NULL, revoked_by = NULL WHERE project_id = ${PRJ} AND subject = ${caller}`;
    const sentinel = await holdSubjectLock(ADMIN);
    let rolledBack: Awaited<ReturnType<typeof counted>>;
    try {
        rolledBack = await counted(t, 'the rollback\'s branch', async () => {
            const pending = bulk(bearer);
            await waitingForTheLock(t, pending);
            await h.scratch.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = ${OWNER} WHERE project_id = ${PRJ} AND subject = ${caller}`;
            await sentinel.release();
            return pending;
        });
    } finally {
        await sentinel.release();
    }
    assert.deepEqual([rolledBack.reply.status, rolledBack.statements.length, rolledBack.roundTrips, rolledBack.statements.at(-1)], [403, 5, 8, 'rollback']);
});

test('a key\'s revocation and an app\'s creation, update and removal: one statement, two round trips; the creation that lost the race to its operation, two statements and four round trips, the winner read again', async (t) => {
    const { bearer } = await h.signIn(OWNER, { use: 'admin' });
    const issued = await issue(bearer);
    const keyId = (issued.body as { keyId: string }).keyId;
    const revoked = await counted(t, 'a key\'s revocation', () => h.request('DELETE', `/v1/projects/${PRJ}/keys/${keyId}`, { headers: auth(bearer) }));
    assert.deepEqual([revoked.reply.status, revoked.statements.length, revoked.roundTrips], [204, 1, 2]);
    const created = await counted(t, 'an app\'s creation', () => h.request('POST', `/v1/projects/${PRJ}/apps`, { headers: auth(bearer, operation()), body: { name: 'Counted', kind: 'agent' } }));
    assert.deepEqual([created.reply.status, created.statements.length, created.roundTrips], [201, 1, 2]);
    const appId = (created.reply.body as { appId: string }).appId;
    const updated = await counted(t, 'an app\'s update', () => h.request('PATCH', `/v1/projects/${PRJ}/apps/${appId}`, { headers: { ...auth(bearer), 'if-match': '1' }, body: { name: 'Again' } }));
    assert.deepEqual([updated.reply.status, updated.statements.length, updated.roundTrips], [200, 1, 2]);
    const removed = await counted(t, 'an app\'s removal', () => h.request('DELETE', `/v1/projects/${PRJ}/apps/${appId}`, { headers: auth(bearer) }));
    assert.deepEqual([removed.reply.status, removed.statements.length, removed.roundTrips], [204, 1, 2]);
    // Two creations of one operation at once: the first held at its INSERT's foreign key, its row written and not committed (the suite
    // holds the project's row); the second waits on that row at the operation's index, and once the first commits inserts nothing, on a
    // snapshot that does not see it: the branch reads it again, a statement of its own. Raced twice, the counts the warm ones. The first's
    // statement is read off the log before the second's count opens: its notice reaches the suite on a socket of its own, which nothing
    // orders against the answer that showed the wait, and could be counted among the second's.
    const race = async (name: string) => {
        const op = operation();
        const create = () => h.request('POST', `/v1/projects/${PRJ}/apps`, { headers: auth(bearer, op), body: { name, kind: 'agent' } });
        const pause = await holding((tx) => tx`SELECT 1 FROM core.projects WHERE project_id = ${PRJ} FOR UPDATE`);
        let won: Promise<Reply>;
        let lost: Awaited<ReturnType<typeof counted>>;
        try {
            h.log.clear();
            won = create();
            await waitingOnLocks(t, 1, won);
            await h.log.until((statements) => statements.some((text) => /^\s*with caller as\b/i.test(text)));
            lost = await counted(t, `an app's creation that lost the race to its operation (${name})`, async () => {
                const pending = create();
                await waitingOnLocks(t, 2, pending);
                await pause.release();
                return pending;
            });
        } finally {
            await pause.release();
        }
        return { winner: await won, lost };
    };
    await race('Raced cold');
    const { winner, lost } = await race('Raced warm');
    assert.deepEqual([winner.status, lost.reply.status, (lost.reply.body as { appId: string }).appId, lost.statements.length, lost.roundTrips],
        [201, 201, (winner.body as { appId: string }).appId, 2, 4]);
    assert.equal(lost.statements[0], 'with caller as');
});
