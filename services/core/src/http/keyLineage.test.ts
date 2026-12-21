// Stopping an agent by a credential: the revocation of any key of a lineage -- its first, a rotation's key during its overlap, the heir, an
// adoption's key -- ends every key of its app and lineage, in one statement and two round trips whatever the lineage, an audit line for each
// key, another lineage of the app untouched; a delegation of the lineage committed while the revocation waited on its rows answered by the
// revocation writing nothing, 503 to ask again, and asked again it ends the heir too, as another revocation, the holder's kill or the app's
// removal committed meanwhile is, asked again ending what was left; a refused caller locks nothing; a key of the lineage revoked so has its
// queued stage refused at commit. Through the real routes, the orders forced by rows this suite holds, seen in pg_locks.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaitsReach } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey, type TestKey } from '../../../../packages/seal/src/testing/signers.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { readApiKey } from '../repositories/apiKeys.ts';
import { deleteApp } from '../repositories/apps.ts';
import { killStatement, revokeKeyStatement } from '../repositories/delegation.ts';
import { readSpaceWriteFactsOfKeys } from '../repositories/spaceWriteFacts.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { proveApiKey } from '../keys/apiKeys.ts';
import type { SessionProof } from '../session/ports.ts';
import { ORIGIN, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
const PRJ = projectIdOf('lineage');
const S1 = spaceIdOf('s1');
const OWNER = 'owner-lineage';
const SECOND = 'second-lineage';
const MEMBER = 'member-lineage';
let app = '';

before(async () => {
    h = await startHarness({ relay: {} });
    const keys = apiKeyWorld(h.scratch);
    await rows(h).project(PRJ, OWNER);
    await rows(h).space(PRJ, S1);
    await rows(h).member(PRJ, S1, MEMBER);
    await keys.admin(PRJ, SECOND, OWNER);
    app = await keys.app(PRJ);
});
after(async () => { await h?.close(); });

const seconds = () => Math.floor(h.clock.now() / 1000);
const auth = (bearer: string, op?: string) => ({ authorization: `Bearer ${bearer}`, ...(op === undefined ? {} : { 'idempotency-key': op }) });
type Made = { readonly keyId: string; readonly apiKey: string; readonly key: TestKey };

async function issue(bearer: string, extra: Record<string, unknown> = {}): Promise<Made> {
    const target = `/v1/projects/${PRJ}/keys`;
    const key = newTestKey();
    const reply = await h.request('POST', target, {
        headers: auth(bearer, randomUUID()),
        body: { appId: app, spaces: [S1], operations: ['ingest', 'search'], clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }), ...extra },
    });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    const body = reply.body as { keyId: string; apiKey: string };
    return { keyId: body.keyId, apiKey: body.apiKey, key };
}

async function adopt(bearer: string, keyId: string): Promise<Made> {
    const target = `/v1/projects/${PRJ}/keys/${keyId}/adoptions`;
    const key = newTestKey();
    const reply = await h.request('POST', target, { headers: auth(bearer, randomUUID()), body: { clientKey: key.jwk, clientKeyProof: keyProofOf(key, { htu: `${ORIGIN}${target}`, iat: seconds(), bearer }) } });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    const body = reply.body as { keyId: string; apiKey: string };
    return { keyId: body.keyId, apiKey: body.apiKey, key };
}

const revoke = (bearer: string, keyId: string): Promise<Reply> => h.request('DELETE', `/v1/projects/${PRJ}/keys/${keyId}`, { headers: auth(bearer) });
const holdsNow = async (made: Made) => (await readApiKey(h.database.db, proveApiKey(made.apiKey, made.key.thumbprint, h.clock.now())!)).key !== null;
const revocationLines = async (keyIds: readonly string[]) => (await h.scratch.sql<Array<{ path: string }>>`SELECT target_doc_path AS path FROM core.audit_logs
    WHERE action = 'api_key_revoked' AND target_doc_path = ANY(${keyIds.map((id) => `api_keys:${id}`)}) ORDER BY target_doc_path`).map((r) => r.path);

/** A lineage of three: a first key, its rotation's heir with the first in its overlap, the heir adopted by another administrator. */
async function lineage() {
    const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const second = (await h.signIn(SECOND, { use: 'admin' })).bearer;
    const first = await issue(owner);
    h.clock.advance(1_000);
    const heir = await issue(owner, { replaces: first.keyId, overlapSeconds: 3_600 });
    const adopted = await adopt(second, heir.keyId);
    return { owner, second, first, heir, adopted };
}

// @lesson -- red with the revocation's one row by its id (delegation.ts, revokeKeyStatement): a rotation's key in its overlap, or an
// adoption's, held after the key that began their lineage was revoked, and the agent was not stopped.
test('@lesson revoking any key of a lineage ends every key of it that still holds -- the first in its overlap, the heir, the adoption\'s key --, an audit line each, in one statement and two round trips; another lineage of the app and another app\'s key untouched; asked again, nothing written', async () => {
    for (const which of ['first', 'heir', 'adopted'] as const) {
        const made = await lineage();
        const other = await issue(made.owner);
        assert.deepEqual([await holdsNow(made.first), await holdsNow(made.heir), await holdsNow(made.adopted)], [true, false, true], `${which}: before, the first in its overlap and the adoption's key hold`);
        h.log.clear();
        const before = h.relay!.counts().roundTrips;
        const answer = await revoke(made.owner, made[which].keyId);
        const statements = h.log.statements().filter((s) => !s.includes('pg_catalog.pg_type'));
        assert.deepEqual([answer.status, statements.length, h.relay!.counts().roundTrips - before], [204, 1, 2], which);
        assert.deepEqual(h.answered.at(-1)?.outcome, { revoked: true, rows: 2 }, which);
        assert.deepEqual([await holdsNow(made.first), await holdsNow(made.heir), await holdsNow(made.adopted), await holdsNow(other)], [false, false, false, true], which);
        assert.deepEqual(await revocationLines([made.first.keyId, made.adopted.keyId]), [made.first.keyId, made.adopted.keyId].map((id) => `api_keys:${id}`).sort(), which);
        assert.equal((await revoke(made.owner, made[which].keyId)).status, 204);
        assert.deepEqual(h.answered.at(-1)?.outcome, { revoked: false, rows: 0 }, `${which}: asked again`);
    }
});

// @lesson -- red with the revocation counting a key of the lineage already ended (revokeKeyStatement's count and audit): the first key, past
// its overlap or at its end's very instant, counted among the keys it ended and given an audit line; and red with that key left unrevoked
// by the revoker's clock: it holds again on a clock behind.
test('@lesson a key of the lineage already ended is revoked on every clock, neither counted nor given an audit line: the first key past its overlap or at its very end, whichever key the revocation names, the ended one among them; the key that holds is ended', async () => {
    for (const [which, past] of [['first', 1_000], ['adopted', 1_000], ['first', 0]] as const) {
        const made = await lineage();
        const [first] = await h.scratch.sql<Array<{ expires_at: Date }>>`SELECT expires_at FROM core.api_keys WHERE key_id = ${made.first.keyId}`;
        const moved = first!.expires_at.getTime() + past - h.clock.now();
        const what = `${which}, ${past === 0 ? 'at the first key\'s end' : 'past it'}`;
        h.clock.advance(moved);
        const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
        assert.deepEqual([await holdsNow(made.first), await holdsNow(made.adopted)], [false, true], `${what}: the first ended, the adoption's key holding`);
        const answer = await revoke(owner, made[which].keyId);
        assert.deepEqual([answer.status, h.answered.at(-1)?.outcome], [204, { revoked: true, rows: 1 }], what);
        assert.deepEqual(await revocationLines([made.first.keyId, made.adopted.keyId]), [`api_keys:${made.adopted.keyId}`], what);
        assert.deepEqual([await holdsNow(made.first), await holdsNow(made.adopted)], [false, false], `${what}: the adoption's key ended`);
        h.clock.advance(-moved);
        const behind = [await holdsNow(made.first), await holdsNow(made.adopted)];
        h.clock.advance(moved);
        assert.deepEqual(behind, [false, false], `${what}: on a clock behind, inside the first key's overlap, neither holds`);
    }
});

/** A transaction of the suite's that holds what `statement` locks until released. */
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

/** Resolves once a backend of the scratch database waits on a lock; fails at once where `unless` settles first (waits.ts, heldWaitsReach). */
const waiting = (t: TestContext, unless: Promise<unknown>, what: string): Promise<void> => heldWaitsReach(t, h.scratch.sql, h.scratch.name, 1, what, unless);

// @lesson -- red with the revocation writing what its snapshot saw after waiting on a row a delegation changed (revokeKeyStatement's
// `moved`): the heir that delegation committed was no row of the snapshot, and held after its lineage was revoked.
test('@lesson a rotation or an adoption of the lineage committed while the revocation waited on its rows: the revocation writes nothing and answers 503 to ask again; asked again, it ends the heir too; a commit that only read the key does not move the lineage', async (t) => {
    for (const kind of ['rotation', 'adoption'] as const) {
        const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
        const first = await issue(owner);
        h.clock.advance(1_000);
        // The delegation's write, as a rotation's or an adoption's statement leaves it, on a row this suite holds until the revocation waits on it.
        const heirId = `key_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
        const delegation = await holding(async (tx) => {
            await tx`SELECT 1 FROM core.api_keys WHERE key_id = ${first.keyId} FOR NO KEY UPDATE`;
            await tx`INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids, operations, held_by, created_at, expires_at,
                    replaces, replace_kind, lineage_id, idempotency_key_digest, request_fingerprint)
                SELECT ${heirId}, project_id, app_id, ${randomBytes(32).toString('hex')}, client_key_jwk, client_key_thumbprint, space_ids, operations, ${kind === 'rotation' ? OWNER : SECOND},
                    created_at + interval '1 second', expires_at, key_id, ${kind}, lineage_id, ${randomBytes(32).toString('hex')}, ${randomBytes(32).toString('hex')}
                FROM core.api_keys WHERE key_id = ${first.keyId}`;
            await (kind === 'rotation' ? tx`UPDATE core.api_keys SET expires_at = expires_at WHERE key_id = ${first.keyId}`
                : tx`UPDATE core.api_keys SET revoked_at = created_at + interval '1 second' WHERE key_id = ${first.keyId}`);
        });
        const revoking = revoke(owner, first.keyId);
        await waiting(t, revoking, 'the revocation');
        await delegation.release();
        const answer = await revoking;
        assert.deepEqual([answer.status, (answer.body as { code?: string }).code, h.answered.at(-1)?.outcome], [503, 'unavailable', { refusal: 'lineage_moved' }], kind);
        const [held] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.api_keys WHERE lineage_id = ${first.keyId} AND revoked_at IS NULL`;
        assert.equal(held!.n, kind === 'rotation' ? 2 : 1, `${kind}: nothing written`);
        assert.equal((await revoke(owner, first.keyId)).status, 204, `${kind}: asked again`);
        const [none] = await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.api_keys WHERE lineage_id = ${first.keyId} AND revoked_at IS NULL`;
        assert.equal(none!.n, 0, `${kind}: no key of the lineage holds, its heir with it`);
    }
    // The control: a commit that only read the key, as a stage's commit does, FOR SHARE: the revocation waits and ends the lineage.
    const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const key = await issue(owner);
    const commit = await holding((tx) => tx`SELECT 1 FROM core.api_keys WHERE key_id = ${key.keyId} FOR SHARE`);
    const revoking = revoke(owner, key.keyId);
    await waiting(t, revoking, 'the revocation');
    await commit.release();
    assert.equal((await revoking).status, 204);
    assert.equal(await holdsNow(key), false);
});

/** A transaction on the core's own pool that runs one of its statements and holds what it locked until released. */
async function heldStatement(statement: (tx: Executor) => Promise<unknown>): Promise<{ readonly release: () => Promise<void> }> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let taken!: () => void;
    const held = new Promise<void>((resolve) => { taken = resolve; });
    const done = h.database.db.transaction(async (tx) => { await statement(tx); taken(); await released; });
    await held;
    return { release: async () => { release(); await done; } };
}

// @lesson -- red with a revocation that met another end of the lineage's keys answering at once on what its snapshot read (revokeKeyStatement's
// `moved`), or asked again leaving another holder's key of the lineage live.
test('@lesson a revocation that waited on another write ending keys of the lineage -- another revocation, the holder\'s kill, the app\'s removal -- writes nothing and answers 503 once; asked again it ends what was left: nothing, or another holder\'s key', async (t) => {
    const proofOf = (bearer: string): SessionProof => ({ tokenHash: bearerSecretHash(bearer), at: h.clock.now(), thumbprint: null });
    const live = async (lineageId: string) => (await h.scratch.sql<Array<{ held_by: string }>>`
        SELECT held_by FROM core.api_keys WHERE lineage_id = ${lineageId} AND revoked_at IS NULL ORDER BY key_id`).map((row) => row.held_by);
    const cases = [['another revocation', false], ['the holder\'s kill', false], ['the holder\'s kill, its heir adopted by another', true], ['the app\'s removal', false]] as const;
    for (const [what, adopted] of cases) {
        const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
        const second = (await h.signIn(SECOND, { use: 'admin' })).bearer;
        const appId = await apiKeyWorld(h.scratch).app(PRJ);
        const first = await issue(owner, { appId });
        h.clock.advance(1_000);
        const heir = await issue(owner, { appId, replaces: first.keyId, overlapSeconds: 3_600 });
        if (adopted) await adopt(second, heir.keyId);
        const other = await heldStatement((tx) => (what === 'another revocation' ? revokeKeyStatement(tx, proofOf(second), PRJ, first.keyId, h.clock.now())
            : what === 'the app\'s removal' ? deleteApp(tx, proofOf(second), PRJ, appId, h.clock.now())
            : killStatement(tx, OWNER, { proof: proofOf(second), projectId: PRJ, at: h.clock.now() })));
        const revoking = revoke(owner, first.keyId);
        await waiting(t, revoking, `${what}: the revocation`);
        await other.release();
        const answer = await revoking;
        assert.deepEqual([answer.status, (answer.body as { code?: string }).code, h.answered.at(-1)?.outcome], [503, 'unavailable', { refusal: 'lineage_moved' }], what);
        assert.deepEqual(await live(first.keyId), adopted ? [SECOND] : [], `${what}: what the other write left`);
        assert.equal((await revoke(owner, first.keyId)).status, 204, `${what}: asked again`);
        assert.deepEqual([h.answered.at(-1)?.outcome, await live(first.keyId)], [adopted ? { revoked: true, rows: 1 } : { revoked: false, rows: 0 }, []], what);
    }
});

// @lesson -- red with the lineage's rows chosen and locked whatever the caller (revokeKeyStatement's `lineage` without its EXISTS on the
// administrator): a member's or a data session's revocation waited behind a stage's commit, and locked the agent's keys.
test('@lesson a caller refused locks nothing of the lineage: a member\'s and a data session\'s revocation answered at once while a commit holds the key, nothing written; the key\'s queued stage, its lineage revoked, refused at its commit', { timeout: 60_000 }, async () => {
    const owner = (await h.signIn(OWNER, { use: 'admin' })).bearer;
    const made = await lineage();
    const commit = await holding((tx) => tx`SELECT 1 FROM core.api_keys WHERE key_id = ${made.first.keyId} FOR SHARE`);
    for (const bearer of [(await h.signIn(MEMBER, { use: 'admin' })).bearer, (await h.signIn(OWNER)).bearer]) {
        const answer = await revoke(bearer, made.first.keyId);
        assert.equal(answer.status, 403, JSON.stringify(answer.body));
    }
    await commit.release();
    assert.equal(await holdsNow(made.first), true, 'nothing written');
    assert.equal((await revoke(owner, made.adopted.keyId)).status, 204);
    // The rotation's key in its overlap, its lineage revoked: its stage's commit reads it, locked, and refuses it.
    const atCommit = await h.database.db.transaction((tx) => readSpaceWriteFactsOfKeys(tx, { projectId: PRJ, clusterId: S1 }, [made.first.keyId, made.adopted.keyId], () => h.clock.now()));
    assert.deepEqual([atCommit.keys.get(made.first.keyId)?.holds, atCommit.keys.get(made.adopted.keyId)?.holds], [false, false]);
});
